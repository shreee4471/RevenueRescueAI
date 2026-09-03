import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, money, timeAgo, CODE_LABELS, TYPE_LABELS } from '../api.js';
import { Spinner, StatusBadge, ActionBadge, ProbBar, PageHeader } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { usePlain } from '../simple.js';

export default function Cases() {
  const navigate = useNavigate();
  const toast = useToast();
  const plain = usePlain();
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({ status: 'open', type: '', code: '', q: '', sort: 'expectedValue', dir: 'desc' });
  const [page, setPage] = useState(1);

  useEffect(() => {
    setData(null);
    const params = {
      status: filters.status, page, pageSize: 25,
      sort: filters.sort, dir: filters.dir
    };
    if (filters.type) params.type = filters.type;
    if (filters.code) params.code = filters.code;
    if (filters.q) params.q = filters.q;
    api.cases(params).then(setData).catch(e => toast(e.message, 'error'));
  }, [filters, page]);

  const set = (k, v) => { setPage(1); setFilters(f => ({ ...f, [k]: v })); };

  if (!data) return <Spinner label="Filtering cases…" />;

  const totalPages = Math.ceil(data.total / data.pageSize);

  return (
    <>
      <PageHeader
        title="Case Explorer"
        sub={`Search and filter all incidents · ${data.total.toLocaleString()} matching`}
      />

      <div className="filter-bar">
        <select className="input" value={filters.status} onChange={e => set('status', e.target.value)}>
          <option value="open">Open cases</option>
          <option value="all">All (incl. resolved)</option>
        </select>
        <select className="input" value={filters.type} onChange={e => set('type', e.target.value)}>
          <option value="">All types</option>
          <option value="subscription_renewal">Subscription</option>
          <option value="one_time">One-time</option>
          <option value="installment">Installment</option>
          <option value="checkout">Checkout</option>
        </select>
        <select className="input" value={filters.code} onChange={e => set('code', e.target.value)}>
          <option value="">All causes</option>
          {Object.entries(CODE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input
          className="input" style={{ width: 200 }} placeholder="Search name, ID, amount…"
          value={filters.q} onChange={e => set('q', e.target.value)}
        />
        <select className="input" value={`${filters.sort}:${filters.dir}`} onChange={e => {
          const [sort, dir] = e.target.value.split(':');
          setFilters(f => ({ ...f, sort, dir }));
        }}>
          <option value="expectedValue:desc">Sort: Expected value ↓</option>
          <option value="expectedValue:asc">Sort: Expected value ↑</option>
          <option value="amount:desc">Sort: Amount ↓</option>
          <option value="amount:asc">Sort: Amount ↑</option>
          <option value="probability:desc">Sort: P(recovery) ↓</option>
          <option value="probability:asc">Sort: P(recovery) ↑</option>
        </select>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Case</th><th>Customer</th><th>Type</th><th>Status</th><th>Cause</th>
                <th className="right">Amount</th><th>{plain ? 'Recovery odds' : 'P(recovery)'}</th><th>Recommended</th>
                <th className="right">{plain ? 'Worth' : 'Exp. value'}</th><th>Age</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map(q => (
                <tr key={q.transactionId} className="clickable" onClick={() => navigate(`/cases/${q.transactionId}`)}>
                  <td className="mono">#{q.transactionId}</td>
                  <td>
                    <div>{q.customerName}</div>
                    <div className="small faint">{q.customerSegment}</div>
                  </td>
                  <td className="small">{TYPE_LABELS[q.type] || q.type}</td>
                  <td><StatusBadge status={q.status} /></td>
                  <td className="small">{q.failureCode ? CODE_LABELS[q.failureCode] : 'Abandonment'}</td>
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
          <div className="empty-state"><div className="big">∅</div>No cases match these filters.</div>
        )}
        <div className="pagination">
          <button className="btn sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>← Prev</button>
          <span>Page {data.page} of {totalPages || 1}</span>
          <button className="btn sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next →</button>
        </div>
      </div>
    </>
  );
}
