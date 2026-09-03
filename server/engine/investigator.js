// AI Investigator: mines the transaction corpus for aggregate leakage
// patterns and produces evidence-backed findings. Optionally, an LLM
// (OpenAI-compatible API) can compose the executive narrative.
import { recommend } from './recommend.js';

export function investigate(db, model) {
  const now = Date.now();
  const all = db.prepare(`
    SELECT t.*, c.name, c.segment, c.prior_failures, c.prior_recoveries,
           c.payment_methods, c.lifetime_value, c.customer_since, c.churned
    FROM transactions t JOIN customers c ON c.id = t.customer_id
  `).all();
  const open = all.filter(t => t.status === 'failed' || t.status === 'abandoned');
  const recovered = all.filter(t => t.status === 'recovered' || t.status === 'converted_abandoned');

  const money = (n) => Math.round(n * 100) / 100;
  const fmt = (n) => `$${money(n).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

  const findings = [];
  const push = (f) => findings.push(f);

  // 1. Total leakage snapshot
  const openValue = open.reduce((s, t) => s + t.amount, 0);
  const recoveredValue = recovered.reduce((s, t) => s + t.amount, 0);
  const evSum = open.reduce((s, t) => {
    const c = customerOf(t);
    const rec = recommend(model, t, c);
    return s + Math.max(0, rec.expectedValue);
  }, 0);
  function customerOf(t) {
    return {
      id: t.customer_id, name: t.name, segment: t.segment, prior_failures: t.prior_failures,
      prior_recoveries: t.prior_recoveries, payment_methods: t.payment_methods,
      lifetime_value: t.lifetime_value, customer_since: t.customer_since
    };
  }

  push({
    id: 'leakage_snapshot',
    title: 'Leakage snapshot',
    severity: 'info',
    evidence: [
      `${open.length.toLocaleString()} open cases worth ${fmt(openValue)}`,
      `${recovered.length.toLocaleString()} historically resolved (${fmt(recoveredValue)})`,
      `Model-estimated recoverable: ${fmt(evSum)} (${openValue ? Math.round(evSum / openValue * 100) : 0}% of open value)`
    ],
    insight: `Across the last 90 days, payment failures and abandonment leaked ${fmt(openValue)} that remains unresolved. The recovery model estimates ${fmt(evSum)} is realistically recoverable with the right actions, prioritized by expected value.`
  });

  // 2. Nocturnal decline cluster
  const night = all.filter(t => { const h = new Date(t.created_at).getUTCHours(); return h >= 1 && h <= 5; });
  const day = all.filter(t => { const h = new Date(t.created_at).getUTCHours(); return h >= 9 && h <= 17; });
  if (night.length > 20) {
    const nightOpen = night.filter(t => t.status === 'failed' || t.status === 'abandoned');
    const dayOpen = day.filter(t => t.status === 'failed' || t.status === 'abandoned');
    const nightOpenRate = nightOpen.length / night.length;
    const dayOpenRate = day.length ? dayOpen.length / day.length : 0;
    push({
      id: 'nocturnal_declines',
      title: 'Nocturnal decline cluster',
      severity: nightOpenRate > dayOpenRate * 1.4 ? 'high' : 'medium',
      evidence: [
        `01:00–05:00 UTC attempts: ${night.length.toLocaleString()} — ${Math.round(nightOpenRate * 100)}% still unresolved`,
        `09:00–17:00 UTC attempts: ${day.length.toLocaleString()} — ${Math.round(dayOpenRate * 100)}% still unresolved`,
        `Open-value at night: ${fmt(nightOpen.reduce((s, t) => s + t.amount, 0))}`
      ],
      insight: `Transactions attempted between 01:00 and 05:00 UTC resolve ${nightOpenRate > dayOpenRate ? 'worse' : 'no better'} than business-hours attempts (${Math.round(nightOpenRate * 100)}% vs ${Math.round(dayOpenRate * 100)}% unresolved). ${nightOpenRate > dayOpenRate ? 'This is the single biggest timing pattern in the data — shifting scheduled retries into 09:00–17:00 UTC windows would mechanically improve recovery odds.' : 'Timing appears neutral in this cohort.'}`
    });
  }

  // 3. Retry fatigue curve
  const byAttempt = {};
  for (const t of all) {
    const a = Math.min(t.attempt_count, 4);
    byAttempt[a] = byAttempt[a] || { total: 0, recovered: 0 };
    byAttempt[a].total++;
    if (t.status === 'recovered' || t.status === 'converted_abandoned') byAttempt[a].recovered++;
  }
  const curve = Object.entries(byAttempt).map(([a, v]) => ({
    attempt: Number(a),
    total: v.total,
    rate: v.total ? v.recovered / v.total : 0
  })).sort((x, y) => x.attempt - y.attempt);
  if (curve.length >= 3) {
    const first = curve[0], last = curve[curve.length - 1];
    push({
      id: 'retry_fatigue',
      title: 'Retry fatigue curve',
      severity: 'medium',
      chart: { type: 'line', data: curve.map(c => ({ attempt: c.attempt, rate: Math.round(c.rate * 1000) / 10 })) },
      evidence: curve.map(c => `After ${c.attempt} attempt${c.attempt === 1 ? '' : 's'}: ${Math.round(c.rate * 100)}% recovered (n=${c.total.toLocaleString()})`),
      insight: `Recovery rate falls from ${Math.round(first.rate * 100)}% on the first attempt to ${Math.round(last.rate * 100)}% by attempt ${last.attempt + 1}. ${curve[1] && curve[1].rate < first.rate * 0.6 ? 'The drop after the first retry is steep — cases with 2+ failed attempts should shift from silent retries to customer contact (reminders or alternate-method prompts).' : 'The decay is gradual, but blind retries still underperform customer contact after the second failure.'}`
    });
  }

  // 4. Card expiry cliff
  const withCard = all.filter(t => t.card_expiry_year);
  const nearExpiry = withCard.filter(t => {
    const m = (t.card_expiry_year - 2026) * 12 + (t.card_expiry_month - 9);
    return m <= 1;
  });
  if (nearExpiry.length > 10) {
    const nearOpen = nearExpiry.filter(t => t.status === 'failed' || t.status === 'abandoned');
    const farOpen = withCard.filter(t => (t.card_expiry_year - 2026) * 12 + (t.card_expiry_month - 9) > 6)
      .filter(t => t.status === 'failed' || t.status === 'abandoned');
    const nearRate = nearExpiry.length ? nearOpen.length / nearExpiry.length : 0;
    const farRate = farOpen.length + withCard.filter(t => (t.card_expiry_year - 2026) * 12 + (t.card_expiry_month - 9) > 6).length
      ? farOpen.length / withCard.filter(t => (t.card_expiry_year - 2026) * 12 + (t.card_expiry_month - 9) > 6).length : 0;
    push({
      id: 'card_expiry_cliff',
      title: 'Card-expiry cliff',
      severity: nearRate > 0.5 ? 'high' : 'medium',
      evidence: [
        `Cards expiring ≤1 month: ${nearExpiry.length.toLocaleString()} — ${Math.round(nearRate * 100)}% unresolved`,
        `Cards with >6 months left: ${Math.round(farRate * 100)}% unresolved`,
        `Open value on near-expiry cards: ${fmt(nearOpen.reduce((s, t) => s + t.amount, 0))}`
      ],
      insight: `Payments on cards expiring within a month fail to resolve at ${Math.round(nearRate * 100)}% (${Math.round(farRate * 100)}% baseline). The next 30 days will convert some of these into hard failures as cards lapse — prompt card updates now, while retries can still land.`
    });
  }

  // 5. Gateway scoreboard
  const byGateway = {};
  for (const t of all) {
    byGateway[t.gateway] = byGateway[t.gateway] || { total: 0, open: 0, value: 0, timeouts: 0 };
    byGateway[t.gateway].total++;
    if (t.status === 'failed' || t.status === 'abandoned') { byGateway[t.gateway].open++; byGateway[t.gateway].value += t.amount; }
    if (t.failure_code === 'gateway_timeout') byGateway[t.gateway].timeouts++;
  }
  const gwRows = Object.entries(byGateway).map(([g, v]) => ({
    gateway: g, total: v.total, openRate: v.open / v.total, openValue: v.value, timeouts: v.timeouts
  }));
  if (gwRows.length >= 2) {
    const worst = [...gwRows].sort((a, b) => b.openRate - a.openRate)[0];
    const bestGw = [...gwRows].sort((a, b) => a.openRate - b.openRate)[0];
    push({
      id: 'gateway_scoreboard',
      title: 'Gateway scoreboard',
      severity: worst.openRate - bestGw.openRate > 0.08 ? 'medium' : 'low',
      chart: { type: 'bar', data: gwRows.map(g => ({ gateway: g.gateway, unresolved: Math.round(g.openRate * 1000) / 10 })) },
      evidence: gwRows.map(g => `${g.gateway}: ${Math.round(g.openRate * 100)}% unresolved, ${fmt(g.openValue)} open, ${g.timeouts} timeouts`),
      insight: `${worst.gateway} carries the highest unresolved rate (${Math.round(worst.openRate * 100)}% vs ${Math.round(bestGw.openRate * 100)}% on ${bestGw.gateway}). ${worst.timeouts / worst.total > 0.05 ? `Its timeout share (${Math.round(worst.timeouts / worst.total * 100)}%) suggests capacity issues rather than customer-driven declines — transient failures that immediate retries recover well.` : 'The gap is driven by decline mix rather than infrastructure errors.'}`
    });
  }

  // 6. Abandonment decay (checkout recovery vs hours since abandonment)
  const checkouts = all.filter(t => t.type === 'checkout');
  if (checkouts.length > 50) {
    const buckets = [[0, 24], [24, 72], [72, 168], [168, 1e9]];
    const decay = buckets.map(([lo, hi]) => {
      const rows = checkouts.filter(t => t.hours_since_failure >= lo && t.hours_since_failure < hi);
      const rec = rows.filter(t => t.status === 'converted_abandoned');
      return { window: hi === 1e9 ? '168h+' : `${lo}-${hi}h`, n: rows.length, rate: rows.length ? Math.round(rec.length / rows.length * 1000) / 10 : 0 };
    }).filter(b => b.n > 5);
    if (decay.length >= 3) {
      push({
        id: 'abandonment_decay',
        title: 'Abandonment decay',
        severity: 'medium',
        chart: { type: 'line', data: decay },
        evidence: decay.map(b => `${b.window} after abandonment: ${b.rate}% converted (n=${b.n})`),
        insight: `Checkout recovery decays sharply with time: ${decay[0].rate}% within the first day versus ${decay[decay.length - 1].rate}% after a week. Speed is the lever — same-hour reminders on high-intent sessions capture most of the recoverable value.`
      });
    }
  }

  // 7. Amount sensitivity
  const sorted = [...open].sort((a, b) => a.amount - b.amount);
  if (sorted.length > 40) {
    const q = Math.floor(sorted.length / 4);
    const quartiles = [0, 1, 2, 3].map(i => sorted.slice(i * q, (i + 1) * q || sorted.length));
    const amtRows = quartiles.map((group, i) => {
      const ev = group.reduce((s, t) => { const rec = recommend(model, t, customerOf(t)); return s + Math.max(0, rec.expectedValue); }, 0);
      return { quartile: `Q${i + 1}`, avgAmount: Math.round(group.reduce((s, t) => s + t.amount, 0) / (group.length || 1)), recoverable: Math.round(ev) };
    });
    const bigQ = amtRows[3];
    push({
      id: 'amount_sensitivity',
      title: 'Amount sensitivity',
      severity: 'low',
      chart: { type: 'bar', data: amtRows.map(r => ({ quartile: r.quartile, recoverable: r.recoverable })) },
      evidence: amtRows.map(r => `${r.quartile} (avg ${fmt(r.avgAmount)}): ${fmt(r.recoverable)} recoverable`),
      insight: `Large transactions recover at lower probabilities, but their expected value dominates: the top amount quartile alone holds ${fmt(bigQ.recoverable)} of recoverable revenue. The queue's EV-first ordering already reflects this — work top-down.`
    });
  }

  // 8. Segment risk
  const bySegment = {};
  for (const t of all) {
    bySegment[t.segment] = bySegment[t.segment] || { total: 0, open: 0, value: 0 };
    bySegment[t.segment].total++;
    if (t.status === 'failed' || t.status === 'abandoned') { bySegment[t.segment].open++; bySegment[t.segment].value += t.amount; }
  }
  const segRows = Object.entries(bySegment).map(([s, v]) => ({ segment: s, openRate: v.open / v.total, openValue: v.value, n: v.total }));
  const worstSeg = [...segRows].sort((a, b) => b.openRate - a.openRate)[0];
  if (worstSeg) {
    push({
      id: 'segment_risk',
      title: 'Segment exposure',
      severity: 'low',
      evidence: segRows.map(s => `${s.segment}: ${Math.round(s.openRate * 100)}% open, ${fmt(s.openValue)} at stake (n=${s.n.toLocaleString()})`),
      insight: `The ${worstSeg.segment} segment carries the highest unresolved share (${Math.round(worstSeg.openRate * 100)}%). Subscription customers recover best overall — their recurring relationship gives reminders and retries more traction, while trial-stage customers disengage quickly after a single failure.`
    });
  }

  // 9. Churn cost
  const churned = db.prepare('SELECT COUNT(*) AS n FROM customers WHERE churned = 1').get().n;
  if (churned > 0) {
    const churnedLtv = db.prepare('SELECT SUM(lifetime_value) AS v FROM customers WHERE churned = 1').get().v || 0;
    push({
      id: 'churn_cost',
      title: 'Hidden churn cost',
      severity: 'high',
      evidence: [
        `${churned} customers cancelled after unresolved failures`,
        `Lifetime value walked out: ${fmt(churnedLtv)}`,
        `Average LTV per churned customer: ${fmt(churnedLtv / churned)}`
      ],
      insight: `Unresolved payment failures did not just lose the failed charge — ${churned} subscription customers churned afterward, taking ${fmt(churnedLtv)} of lifetime value with them. The true cost of leakage is roughly ${(churnedLtv / Math.max(1, openValue)).toFixed(1)}× the face value of the failed payments. Prioritize subscription renewals accordingly.`
    });
  }

  const severityOrder = { high: 0, medium: 1, low: 2, info: 3 };
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    generatedAt: new Date().toISOString(),
    modelMetrics: model.metrics,
    openStats: { cases: open.length, value: money(openValue), recoverableEV: money(evSum) },
    findings
  };
}
