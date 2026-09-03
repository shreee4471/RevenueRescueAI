import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, money, timeAgo, CODE_LABELS, TYPE_LABELS } from '../api.js';
import { Spinner, ActionBadge, ProbBar, SeverityBadge, PageHeader } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { usePlain } from '../simple.js';

export default function Queue() {
  const [data, setData] = useState(null);
  const [limit, setLimit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [batchResult, setBatchResult] = useState(null);
  const navigate = useNavigate();
  const toast = useToast();
  const plain = usePlain();

  const load = (l = limit) => api.queue(l).then(setData).catch(e => toast(e.message, 'error'));
  useEffect(() => { load(); }, []);

  const runBatch = async (n) => {
    setBusy(true);
    setBatchResult(null);
    try {
      const res = await api.batch(n);
      setBatchResult(res);
      toast(`Batch sweep: recovered $${res.recoveredValue.toLocaleString()} across ${res.recovered} cases`, res.recovered > 0 ? 'success' : 'error');
      await load();
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (!data) return <Spinner label="Ranking cases by expected value…" />;

  return (
    <>
      <PageHeader
        title="Recovery Queue"
        sub={plain
          ? `${data.total.toLocaleString()} open cases · most valuable first`
          : `${data.total.toLocaleString()} open cases · ordered by expected recoverable value`}
      >
        <div className="btn-row">
          <select className="input" value={limit} onChange={e => { const v = Number(e.target.value); setLimit(v); load(v); }}>
            <option value={25}>Top 25</option>
            <option value={50}>Top 50</option>
            <option value={100}>Top 100</option>
            <option value={200}>Top 200</option>
          </select>
          <button className="btn" disabled={busy} onClick={() => runBatch(10)}>Run top 10 sweep</button>
          <button className="btn primary" disabled={busy} onClick={() => runBatch(25)}>Run top 25 sweep</button>
        </div>
      </PageHeader>

      {batchResult && (
        <div className="card mb16" style={{ borderColor: 'rgba(52,211,153,0.35)' }}>
          <h3 className="card-title">Batch sweep result</h3>
          <div className="btn-row" style={{ gap: 24 }}>
            <div><div className="small faint">ATTEMPTED</div><div style={{ fontSize: 20, fontWeight: 700 }}>{batchResult.attempted}</div></div>
            <div><div className="small faint">RECOVERED</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>{batchResult.recovered}</div></div>
            <div><div className="small faint">FAILED</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--danger)' }}>{batchResult.failed}</div></div>
            <div><div className="small faint">REVENUE RECOVERED</div><div style={{ fontSize: 20, fontWeight: 700, color: 'var(--accent)' }}>{money(batchResult.recoveredValue)}</div></div>
          </div>
          <div className="small muted mt8">
            {plain
              ? 'Each case got the recommended treatment — results are realistic simulations based on past recovery patterns.'
              : 'Each case received its model-recommended action; outcomes simulated from the model\u2019s calibrated probabilities.'}
          </div>
        </div>
      )}

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Rank</th><th>Case</th><th>Type</th><th>Cause</th><th>Severity</th>
                <th className="right">Amount</th><th>{plain ? 'Recovery odds' : 'P(recovery)'}</th><th>Recommended</th>
                <th className="right">{plain ? 'Worth' : 'Exp. value'}</th><th>Age</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((q, i) => (
                <tr key={q.transactionId} className="clickable" onClick={() => navigate(`/cases/${q.transactionId}`)}>
                  <td className="mono faint">{i + 1}</td>
                  <td>
                    <Link to={`/cases/${q.transactionId}`} className="mono" onClick={e => e.stopPropagation()}>#{q.transactionId}</Link>
                    <div className="small muted">{q.customerName}</div>
                  </td>
                  <td className="small">{TYPE_LABELS[q.type] || q.type}</td>
                  <td className="small">{q.failureCode ? CODE_LABELS[q.failureCode] : 'Abandonment'}</td>
                  <td><SeverityBadge severity={q.severity} /></td>
                  <td className="right">{money(q.amount)}</td>
                  <td style={{ minWidth: 110 }}><ProbBar value={q.probability} /></td>
                  <td><ActionBadge action={q.recommendedAction} /></td>
                  <td className="right" style={{ color: 'var(--accent)', fontWeight: 700 }}>{money(q.expectedValue)}</td>
                  <td className="small muted">{timeAgo(q.hoursSinceFailure)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data.entries.length === 0 && (
          <div className="empty-state"><div className="big">✓</div>Queue is empty — all cases resolved. Impressive.</div>
        )}
      </div>
    </>
  );
}
