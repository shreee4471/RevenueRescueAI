// Root-cause diagnosis: rule-based, transparent explanations for WHY a
// transaction failed or a checkout was abandoned, with supporting evidence.
const RULES = [
  {
    id: 'expired_card',
    match: t => t.failure_code === 'card_expired',
    severity: 'high',
    title: 'Card expired',
    narrative: t => `The card ending ${t.card_last4 || '••••'} expired before the charge. Automatic retries cannot succeed until a new card is provided.`,
    evidence: t => [`Failure code: card_expired`, `Card expiry: ${String(t.card_expiry_month).padStart(2, '0')}/${t.card_expiry_year}`],
    bestActions: ['alt_method_prompt', 'send_reminder']
  },
  {
    id: 'near_expiry',
    match: t => t.card_expiry_year && ((t.card_expiry_year - new Date().getFullYear()) * 12 + (t.card_expiry_month - (new Date().getMonth() + 1))) <= 1,
    severity: 'medium',
    title: 'Card near expiry',
    narrative: t => `Card •••• ${t.card_last4 || ''} expires within a month. Upcoming renewals on this card are at elevated risk — recover now and prompt a card update.`,
    evidence: t => [`Expiry: ${String(t.card_expiry_month).padStart(2, '0')}/${t.card_expiry_year}`, `${t.type === 'subscription_renewal' ? 'Recurring renewal' : 'Transaction'} affected`],
    bestActions: ['send_reminder', 'alt_method_prompt']
  },
  {
    id: 'insufficient_funds_payroll',
    match: t => t.failure_code === 'insufficient_funds',
    severity: 'medium',
    title: 'Insufficient funds (timing)',
    narrative: t => {
      const hour = new Date(t.created_at).getUTCHours();
      const payrollHint = (hour >= 1 && hour <= 6) ? ' The early-morning attempt time suggests the charge ran before payroll or funds settled.' : ' Funds are likely available after the customer\'s next inflow.';
      return `The charge was declined for insufficient funds.${payrollHint} These failures frequently self-resolve on retry after funds arrive.`;
    },
    evidence: t => [`Failure code: insufficient_funds`, `Attempt hour (UTC): ${new Date(t.created_at).getUTCHours()}:00`, `Prior retries: ${t.attempt_count}`],
    bestActions: ['delay_retry', 'retry_now', 'send_reminder']
  },
  {
    id: 'gateway_transient',
    match: t => t.failure_code === 'gateway_timeout',
    severity: 'low',
    title: 'Transient gateway error',
    narrative: t => `Payment gateway ${t.gateway} returned a timeout rather than a decline. The issuer never saw the charge — an immediate retry often succeeds.`,
    evidence: t => [`Failure stage: gateway`, `Gateway: ${t.gateway}`, `Timeouts on this gateway cluster near capacity windows`],
    bestActions: ['retry_now']
  },
  {
    id: 'auth_declined',
    match: t => t.failure_code === 'auth_declined',
    severity: 'medium',
    title: 'Issuer authorization declined',
    narrative: t => `The issuing bank declined authorization without a specific reason code. Common drivers: unusual amount, travel/geo mismatch, or bank risk rules. A reminder asking the customer to approve the charge or use another method works best.`,
    evidence: t => [`Failure stage: authorization`, `Amount: $${t.amount.toFixed(2)}`, `Gateway: ${t.gateway}`],
    bestActions: ['send_reminder', 'alt_method_prompt']
  },
  {
    id: 'three_ds_friction',
    match: t => t.failure_code === 'three_ds_failed',
    severity: 'low',
    title: '3-D Secure verification failed',
    narrative: t => `The customer started 3-D Secure verification but did not complete it — ${t.device_type === 'mobile' ? 'mobile 3-DS flows lose significantly more users than desktop' : 'often an abandoned OTP prompt'}. A low-friction reminder recovers many of these.`,
    evidence: t => [`Failure code: three_ds_failed`, `Device: ${t.device_type}`],
    bestActions: ['send_reminder', 'retry_now']
  },
  {
    id: 'fraud_block',
    match: t => t.failure_code === 'fraud_block',
    severity: 'high',
    title: 'Blocked by fraud controls',
    narrative: t => `The transaction was blocked by fraud rules (${t.gateway} risk engine). Retries will keep failing while the block is active. Escalating dunning or asking the customer to verify rarely pays off quickly — deprioritize unless the amount is large.`,
    evidence: t => [`Failure stage: fraud`, `Blocked by: ${t.gateway} risk engine`],
    bestActions: ['no_action', 'dunning_escalate']
  },
  {
    id: 'no_method_on_file',
    match: t => t.failure_code === 'no_method_on_file',
    severity: 'high',
    title: 'No payment method on file',
    narrative: t => `The renewal found no valid payment method on file — the card was likely removed or expired out. Only customer intervention can recover this.`,
    evidence: t => [`Failure code: no_method_on_file`, `Customer has ${'methods on file flagged invalid'}`],
    bestActions: ['alt_method_prompt', 'send_reminder']
  },
  {
    id: 'checkout_mobile_friction',
    match: t => t.type === 'checkout' && t.device_type === 'mobile',
    severity: 'medium',
    title: 'Mobile checkout friction',
    narrative: t => `A ${t.session_depth}-page mobile session with ${t.cart_items} item(s) was abandoned${t.discount_code ? ` after applying code ${t.discount_code}` : ''}. Mobile payment-entry steps show the highest abandonment in the funnel — a single, well-timed reminder converts best.`,
    evidence: t => [`Device: mobile`, `Session depth: ${t.session_depth} screens`, `Cart: ${t.cart_items} item(s)`, t.discount_code ? `Discount used: ${t.discount_code}` : `No discount applied`],
    bestActions: ['send_reminder', 'alt_method_prompt']
  },
  {
    id: 'checkout_high_intent',
    match: t => t.type === 'checkout' && t.device_type !== 'mobile' && (t.session_depth || 0) >= 6,
    severity: 'low',
    title: 'High-intent abandonment',
    narrative: t => `A deep ${t.session_depth}-screen ${t.device_type} session reached the payment step before abandonment. Long sessions signal high purchase intent — these convert at the best rates with immediate reminders.`,
    evidence: t => [`Session depth: ${t.session_depth} screens`, `Device: ${t.device_type}`, `Cart value: $${t.amount.toFixed(2)}`],
    bestActions: ['send_reminder', 'retry_now']
  },
  {
    id: 'checkout_low_intent',
    match: t => t.type === 'checkout' && (t.session_depth || 0) < 4,
    severity: 'low',
    title: 'Early-session abandonment',
    narrative: t => `The session ended after only ${t.session_depth} screens — the customer left before serious payment friction. This pattern looks like browsing or price-checking rather than a lost payment.`,
    evidence: t => [`Session depth: ${t.session_depth} screens`, `Cart: ${t.cart_items} item(s)`],
    bestActions: ['no_action', 'send_reminder']
  },
  {
    id: 'retry_fatigue',
    match: t => (t.attempt_count || 0) >= 2,
    severity: 'medium',
    title: 'Retry fatigue',
    narrative: t => `${t.attempt_count} retries have already failed. Each additional blind retry lowers success odds and risks issuer penalties. Change the approach: customer contact or a new method, not another silent retry.`,
    evidence: t => [`Attempts so far: ${t.attempt_count}`, `Hours since failure: ${t.hours_since_failure}h`],
    bestActions: ['alt_method_prompt', 'send_reminder', 'delay_retry']
  },
  {
    id: 'night_attempt',
    match: t => { const h = new Date(t.created_at).getUTCHours(); return h >= 1 && h <= 5; },
    severity: 'low',
    title: 'Off-hours attempt',
    narrative: t => `The charge was attempted at ${new Date(t.created_at).getUTCHours()}:00 UTC — inside the 01:00–05:00 window where decline and abandonment rates cluster highest. Scheduling retries into business hours improves odds.`,
    evidence: t => [`Attempt hour (UTC): ${new Date(t.created_at).getUTCHours()}:00`, `Window: 01:00–05:00 UTC shows elevated declines`],
    bestActions: ['delay_retry', 'send_reminder']
  },
  {
    id: 'generic_failure',
    match: () => true,
    severity: 'low',
    title: 'Payment failure',
    narrative: t => `Payment of $${t.amount.toFixed(2)} failed with code ${t.failure_code || 'unknown'}. Recovery prospects depend mostly on customer history and amount.`,
    evidence: t => [`Type: ${t.type}`, `Amount: $${t.amount.toFixed(2)}`],
    bestActions: ['send_reminder', 'retry_now']
  }
];

export function diagnose(txn, cust) {
  const matched = RULES.filter(r => r.match(txn, cust));
  const primary = matched[0] || matched[matched.length - 1];
  const contributing = matched.slice(0, 4).map(r => ({
    id: r.id, severity: r.severity, title: r.title,
    narrative: r.narrative(txn),
    evidence: r.evidence(txn),
    bestActions: r.bestActions
  }));
  return {
    primaryCause: primary.title,
    severity: matched.reduce((m, r) => (r.severity === 'high' ? 'high' : r.severity === 'medium' && m !== 'high' ? 'medium' : m), 'low'),
    findings: contributing
  };
}
