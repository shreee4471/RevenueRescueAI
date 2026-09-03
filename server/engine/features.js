// Features shared by training, scoring, and simulation. One source of truth so
// the model scores exactly what the data expresses.
export const NUMERIC_FEATURES = [
  'attempt_count',
  'amount',
  'hours_since_failure',
  'session_depth',
  'customer_prior_failures',
  'customer_prior_recoveries',
  'customer_payment_methods',
  'customer_lifetime_value',
  'customer_tenure_days',
  'events_emails_opened_30d',
  'events_logins_30d',
  'months_to_card_expiry'
];

export const BINARY_FEATURES = [
  'is_subscription_renewal',
  'is_checkout',
  'is_installment',
  'segment_subscription',
  'segment_saas_trial',
  'segment_retail',
  'device_mobile',
  'failure_insufficient_funds',
  'failure_card_expired',
  'failure_auth_declined',
  'failure_gateway_timeout',
  'failure_three_ds_failed',
  'failure_fraud_block',
  'failure_no_method_on_file',
  'hour_night',
  'hour_morning',
  'hour_business',
  'hour_evening',
  'has_discount_code',
  'gateway_northpay',
  'gateway_meridian',
  'gateway_globalbridge'
];

export const ACTIONS = ['retry_now', 'send_reminder', 'alt_method_prompt', 'delay_retry', 'dunning_escalate', 'no_action'];

export const ACTION_META = {
  retry_now: { label: 'Retry payment now', cost: 0.15, icon: '↻', hint: 'Re-attempt charge immediately' },
  send_reminder: { label: 'Send payment reminder', cost: 0.3, hint: 'Email customer asking to update/complete payment' },
  alt_method_prompt: { label: 'Prompt alternate payment method', cost: 0.35, hint: 'Ask customer to use another card or method' },
  delay_retry: { label: 'Delay retry (schedule)', cost: 0.1, hint: 'Schedule retry after funds likely arrive' },
  dunning_escalate: { label: 'Escalate dunning', cost: 0.5, hint: 'Stronger dunning sequence with deadline' },
  no_action: { label: 'Take no action', cost: 0, hint: 'Leave case unresolved (baseline)' }
};

export function extractFeatures(txn, cust) {
  const ev = txn.events_snapshot ? JSON.parse(txn.events_snapshot) : {};
  const created = new Date(txn.created_at);
  const hour = created.getUTCHours();
  const tenureDays = Math.max(0, (Date.now() - new Date(cust.customer_since).getTime()) / 86400000);
  const monthsToExpiry = txn.card_expiry_year
    ? (txn.card_expiry_year - 2026) * 12 + (txn.card_expiry_month - 9)
    : null;
  return {
    attempt_count: txn.attempt_count ?? 0,
    amount: txn.amount,
    hours_since_failure: Math.min(txn.hours_since_failure ?? 0, 500),
    session_depth: txn.session_depth ?? 0,
    customer_prior_failures: cust.prior_failures,
    customer_prior_recoveries: cust.prior_recoveries,
    customer_payment_methods: cust.payment_methods,
    customer_lifetime_value: cust.lifetime_value,
    customer_tenure_days: tenureDays,
    events_emails_opened_30d: ev.emails_opened_30d ?? 0,
    events_logins_30d: ev.logins_30d ?? 0,
    months_to_card_expiry: monthsToExpiry,
    // binary
    is_subscription_renewal: txn.type === 'subscription_renewal' ? 1 : 0,
    is_checkout: txn.type === 'checkout' ? 1 : 0,
    is_installment: txn.type === 'checkout' ? 0 : txn.type === 'installment' ? 1 : 0,
    segment_subscription: cust.segment === 'subscription' ? 1 : 0,
    segment_saas_trial: cust.segment === 'saas-trial' ? 1 : 0,
    segment_retail: cust.segment === 'retail' ? 1 : 0,
    device_mobile: txn.device_type === 'mobile' ? 1 : 0,
    failure_insufficient_funds: txn.failure_code === 'insufficient_funds' ? 1 : 0,
    failure_card_expired: txn.failure_code === 'card_expired' ? 1 : 0,
    failure_auth_declined: txn.failure_code === 'auth_declined' ? 1 : 0,
    failure_gateway_timeout: txn.failure_code === 'gateway_timeout' ? 1 : 0,
    failure_three_ds_failed: txn.failure_code === 'three_ds_failed' ? 1 : 0,
    failure_fraud_block: txn.failure_code === 'fraud_block' ? 1 : 0,
    failure_no_method_on_file: txn.failure_code === 'no_method_on_file' ? 1 : 0,
    hour_night: (hour >= 1 && hour <= 5) ? 1 : 0,
    hour_morning: (hour >= 6 && hour <= 11) ? 1 : 0,
    hour_business: (hour >= 12 && hour <= 17) ? 1 : 0,
    hour_evening: (hour >= 18 || hour === 0) ? 1 : 0,
    has_discount_code: txn.discount_code ? 1 : 0,
    gateway_northpay: txn.gateway === 'northpay' ? 1 : 0,
    gateway_meridian: txn.gateway === 'meridian' ? 1 : 0,
    gateway_globalbridge: txn.gateway === 'globalbridge' ? 1 : 0
  };
}

// Standardization stats for numeric features (fit on training rows).
export function fitScaler(rows) {
  const stats = {};
  for (const f of NUMERIC_FEATURES) {
    const vals = rows.map(r => r.x[f]).filter(v => v != null);
    const mean = vals.reduce((s, v) => s + v, 0) / (vals.length || 1);
    const variance = vals.reduce((s, v) => s + (v - mean) ** 2, 0) / (vals.length || 1);
    stats[f] = { mean, std: Math.sqrt(variance) || 1 };
  }
  return stats;
}

export function applyScaler(x, stats) {
  const out = { ...x };
  for (const f of NUMERIC_FEATURES) {
    const v = x[f] == null ? stats[f].mean : x[f];
    out[f] = (v - stats[f].mean) / stats[f].std;
  }
  // missing months_to_card_expiry -> imputed to 0 after scaling (the mean)
  if (x.months_to_card_expiry == null) out.months_to_card_expiry = 0;
  return out;
}
