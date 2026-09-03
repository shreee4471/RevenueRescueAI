import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, money, pct, timeAgo, CODE_LABELS, TYPE_LABELS, ACTION_LABELS } from '../api.js';
import { Spinner, StatusBadge, SeverityBadge, ActionBadge, PageHeader } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { usePlain } from '../simple.js';

const DRIVER_LABELS = {
  attempt_count: 'Retry attempts so far', amount: 'Transaction amount',
  hours_since_failure: 'Time since failure', session_depth: 'Checkout session depth',
  customer_prior_failures: 'Customer failure history', customer_prior_recoveries: 'Past recoveries',
  customer_payment_methods: 'Payment methods on file', customer_lifetime_value: 'Customer lifetime value',
  customer_tenure_days: 'Customer tenure', events_emails_opened_30d: 'Email engagement',
  events_logins_30d: 'Recent logins', months_to_card_expiry: 'Months to card expiry',
  is_subscription_renewal: 'Subscription renewal', is_checkout: 'Checkout flow',
  is_installment: 'Installment plan', segment_subscription: 'Subscriber segment',
  segment_saas_trial: 'Trial segment', segment_retail: 'Retail segment',
  device_mobile: 'Mobile device', failure_insufficient_funds: 'Insufficient funds',
  failure_card_expired: 'Card expired', failure_auth_declined: 'Auth declined',
  failure_gateway_timeout: 'Gateway timeout', failure_three_ds_failed: '3-DS failure',
  failure_fraud_block: 'Fraud block', failure_no_method_on_file: 'No method on file',
  hour_night: 'Night attempt (01–05 UTC)', hour_morning: 'Morning attempt',
  hour_business: 'Business hours', hour_evening: 'Evening attempt',
  has_discount_code: 'Discount applied', gateway_northpay: 'Northpay gateway',
  gateway_meridian: 'Meridian gateway', gateway_globalbridge: 'Globalbridge gateway'
};

function DriverBar({ feature, value }) {
  const width = Math.min(50, Math.abs(value) * 45);
  return (
    <div className="driver-row">
      <div>
        <div>{DRIVER_LABELS[feature] || feature}</div>
        <div className="small faint">{value > 0 ? 'increases' : 'decreases'} recovery odds</div>
      </div>
      <div className="driver-bar-wrap">
        <div className="driver-center" />
        <div className={`driver-bar ${value > 0 ? 'pos' : 'neg'}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}

export default function CaseDetail() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [acting, setActing] = useState(null);
  const [result, setResult] = useState(null);
  const toast = useToast();
  const plain = usePlain();

  const load = () => api.case(id).then(d => { setData(d); setResult(null); }).catch(e => toast(e.message, 'error'));
  useEffect(() => { load(); }, [id]);

  if (!data) return <Spinner label="Scoring case…" />;

  const { txn, cust, recommendation: rec, topDrivers, history } = data;
  const isResolved = txn.status === 'recovered' || txn.status === 'converted_abandoned';

  const act = async (action) => {
    setActing(action);
    try {
      const res = await api.act(id, action);
      setResult(res);
      toast(res.message, res.outcome === 'recovered' ? 'success' : 'error');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setActing(null);
    }
  };

  return (
    <>
      <PageHeader
        title={`Case #${txn.id}`}
        sub={`${TYPE_LABELS[txn.type] || txn.type} · ${CODE_LABELS[txn.failure_code] || 'Checkout abandonment'} · ${timeAgo(txn.hours_since_failure)}`}
      >
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <StatusBadge status={txn.status} />
          <Link to="/cases" className="btn sm">← All cases</Link>
        </div>
      </PageHeader>

      {result && (
        <div className="card mb16" style={{
          borderColor: result.outcome === 'recovered' ? 'rgba(52,211,153,0.5)' : 'rgba(248,113,113,0.4)',
          background: result.outcome === 'recovered' ? 'rgba(52,211,153,0.06)' : 'rgba(248,113,113,0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 26 }}>{result.outcome === 'recovered' ? '✓' : result.outcome === 'skipped' ? '–' : '✕'}</div>
            <div>
              <div style={{ fontWeight: 700 }}>{result.message}</div>
              {result.scheduledFor && <div className="small muted mt8">Scheduled: {result.scheduledFor.replace('T', ' ').slice(0, 16)} UTC</div>}
            </div>
          </div>
        </div>
      )}

      <div className="case-grid">
        <div>
          {/* ---- recommendation card ---- */}
          <div className="card">
            <h3 className="card-title">Recommended action</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
              <ActionBadge action={rec.recommendedAction} />
              <div style={{ fontSize: 20, fontWeight: 700 }}>{ACTION_LABELS[rec.recommendedAction]}</div>
              {rec.recommendedAction !== 'no_action' && (
                <div className="badge green">{plain ? 'Est. recovery' : 'Expected value'} {money(rec.expectedValue)}</div>
              )}
              <div className="badge blue">{plain ? `How sure: ${pct(rec.confidence)}` : `Confidence ${pct(rec.confidence)}`}</div>
              {rec.diagnosisAlignment && <div className="badge purple">{plain ? 'Matches the root cause' : 'Aligned with root cause'}</div>}
            </div>
            {!isResolved ? (
              <div className="btn-row">
                {rec.options.slice(0, 5).map(o => (
                  <button
                    key={o.action}
                    className={`btn sm ${o.action === rec.recommendedAction ? 'primary' : ''}`}
                    disabled={acting != null}
                    onClick={() => act(o.action)}
                  >
                    {acting === o.action ? 'Working…' : `${ACTION_LABELS[o.action]} · ${pct(o.probability)}`}
                  </button>
                ))}
                <button className="btn sm danger-outline" disabled={acting != null} onClick={() => act('no_action')}>
                  Skip case
                </button>
              </div>
            ) : (
              <div className="muted">Case resolved — no further actions available.</div>
            )}

            <div className="mt16">
              <h3 className="card-title">{plain ? 'Compare your options' : 'Action comparison · model-scored'}</h3>
              {rec.options.map(o => (
                <div key={o.action} className={`action-option ${o.action === rec.recommendedAction ? 'recommended' : ''}`}>
                  <div>
                    <div className="action-name">{ACTION_LABELS[o.action]} {o.action === rec.recommendedAction && <span className="badge green" style={{ marginLeft: 6 }}>{plain ? 'best bet' : 'best EV'}</span>}</div>
                    <div className="action-hint">{plain ? `Recovery odds: ${pct(o.probability)}` : `P(recovery) = ${pct(o.probability)}`}</div>
                  </div>
                  <div className="action-metrics">
                    <div className="m"><div className="l">{plain ? 'Odds' : 'Prob.'}</div><div className="v">{pct(o.probability)}</div></div>
                    <div className="m"><div className="l">{plain ? 'Worth' : 'Exp. value'}</div><div className="v" style={{ color: o.expectedValue > 0 ? 'var(--accent)' : 'var(--danger)' }}>{money(o.expectedValue)}</div></div>
                    <button className="btn sm" disabled={acting != null || isResolved} onClick={() => act(o.action)}>{plain ? 'Do it' : 'Take action'}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ---- diagnosis ---- */}
          <div className="card">
            <h3 className="card-title">Root-cause diagnosis</h3>
            {rec.diagnosis.findings.map((f, i) => (
              <div key={i} style={{ padding: '10px 0', borderBottom: i < rec.diagnosis.findings.length - 1 ? '1px solid var(--border)' : 'none' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6, flexWrap: 'wrap' }}>
                  <strong>{f.title}</strong>
                  <SeverityBadge severity={f.severity} />
                </div>
                <div className="small" style={{ lineHeight: 1.6, color: 'var(--text-dim)' }}>{f.narrative}</div>
                <ul className="evidence-list mt8">
                  {f.evidence.map((e, j) => <li key={j}>{e}</li>)}
                </ul>
              </div>
            ))}
          </div>

          {/* ---- model drivers (technical view only) ---- */}
          {!plain && (
            <div className="card">
              <h3 className="card-title">Why this score · feature contributions</h3>
              <div className="small muted mb8">
                Signed contribution to the model's log-odds for the recommended action. Green pushes recovery odds up; red pushes them down.
              </div>
              {topDrivers.map((d, i) => <DriverBar key={i} feature={d.feature} value={d.value} />)}
            </div>
          )}
          {plain && (
            <div className="card">
              <h3 className="card-title">What's working for and against this case</h3>
              {topDrivers.slice(0, 5).map((d, i) => {
                const label = DRIVER_LABELS[d.feature] || d.feature;
                return (
                  <div key={i} className="driver-row" style={{ gridTemplateColumns: '1fr auto' }}>
                    <div>
                      <div>{label}</div>
                      <div className="small faint">{d.value > 0 ? 'Works in your favor' : 'Works against you'}</div>
                    </div>
                    <span className={`badge ${d.value > 0 ? 'green' : 'red'}`}>{d.value > 0 ? '✓ helps' : '✕ hurts'}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ---- right column ---- */}
        <div>
          <div className="card">
            <h3 className="card-title">Transaction</h3>
            <dl className="kv">
              <dt>Amount</dt><dd style={{ fontSize: 18, fontWeight: 700 }}>{money(txn.amount)}</dd>
              <dt>Type</dt><dd>{TYPE_LABELS[txn.type]}</dd>
              <dt>Status</dt><dd><StatusBadge status={txn.status} /></dd>
              <dt>Created</dt><dd className="small">{txn.created_at.replace('T', ' ').slice(0, 16)} UTC</dd>
              <dt>Failure code</dt><dd>{txn.failure_code ? CODE_LABELS[txn.failure_code] : '— (abandonment)'}</dd>
              <dt>Failure stage</dt><dd className="small">{txn.failure_stage}</dd>
              <dt>Gateway</dt><dd>{txn.gateway}</dd>
              {txn.card_last4 && <>
                <dt>Card</dt><dd className="mono">•••• {txn.card_last4}</dd>
                <dt>Expires</dt><dd className="mono">{String(txn.card_expiry_month).padStart(2, '0')}/{txn.card_expiry_year}</dd>
              </>}
              <dt>Attempts so far</dt><dd>{txn.attempt_count}</dd>
              <dt>Device</dt><dd>{txn.device_type}</dd>
              {txn.type === 'checkout' && <>
                <dt>Session depth</dt><dd>{txn.session_depth} screens</dd>
                <dt>Cart</dt><dd>{txn.cart_items} item(s)</dd>
                {txn.discount_code && <><dt>Discount</dt><dd className="mono">{txn.discount_code}</dd></>}
              </>}
            </dl>
          </div>

          <div className="card">
            <h3 className="card-title">Customer</h3>
            <dl className="kv">
              <dt>Name</dt><dd>{cust.name}</dd>
              <dt>Segment</dt><dd>{cust.segment}</dd>
              <dt>Country</dt><dd>{cust.country}</dd>
              <dt>Customer since</dt><dd className="small">{cust.customer_since.slice(0, 10)}</dd>
              <dt>Lifetime value</dt><dd>{money(cust.lifetime_value)}</dd>
              <dt>Prior failures</dt><dd>{cust.prior_failures}</dd>
              <dt>Prior recoveries</dt><dd style={{ color: 'var(--accent)' }}>{cust.prior_recoveries}</dd>
              <dt>Methods on file</dt><dd>{cust.payment_methods}</dd>
              {cust.churned ? <><dt>Churned</dt><dd className="badge red">Yes</dd></> : null}
            </dl>
            <div className="small faint mt16">
              Engagement: {txn.events?.emails_opened_30d ?? 0} emails opened · {txn.events?.logins_30d ?? 0} logins (30d)
            </div>
          </div>

          <div className="card">
            <h3 className="card-title">Action history</h3>
            {history.length === 0 && <div className="small muted">No actions taken on this case yet.</div>}
            {history.map(h => (
              <div key={h.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '9px 0', borderBottom: '1px solid var(--border)' }}>
                <ActionBadge action={h.action} />
                <div className="small" style={{ flex: 1 }}>
                  <div>
                    {h.outcome === 'recovered' && <span style={{ color: 'var(--accent)', fontWeight: 700 }}>Recovered {money(h.outcome_amount)}</span>}
                    {h.outcome === 'failed' && <span style={{ color: 'var(--danger)' }}>Failed</span>}
                    {h.outcome === 'skipped' && <span className="muted">Skipped</span>}
                  </div>
                  <div className="faint">{h.taken_at.replace('T', ' ').slice(0, 16)} UTC · {plain ? 'odds were' : 'predicted'} {pct(h.predicted_recovery_prob)}</div>
                  {h.note && <div className="faint mt8" style={{ marginTop: 3 }}>{h.note}</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
