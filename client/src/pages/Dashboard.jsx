import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar, Cell
} from 'recharts';
import { api, money } from '../api.js';
import { Spinner, StatCard, ActionBadge, ProbBar, PageHeader } from '../components/ui.jsx';
import { InactionTicker, LiveFeed } from '../components/Live.jsx';
import { usePlain, accuracyWord } from '../simple.js';

const CODE_COLORS = ['#f87171', '#fbbf24', '#60a5fa', '#a78bfa', '#34d399', '#f472b6', '#38bdf8', '#94a3b8'];

function ChartTooltip({ active, payload, label, fmt }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{
      background: 'var(--bg-elev)', border: '1px solid var(--border-strong)',
      borderRadius: 10, padding: '10px 13px', fontSize: 12.5, boxShadow: 'var(--shadow)'
    }}>
      <div className="faint" style={{ marginBottom: 5 }}>{label}</div>
      {payload.map(p => (
        <div key={p.dataKey} style={{ color: p.color, fontWeight: 600 }}>
          {p.name}: {fmt ? fmt(p.value) : p.value}
        </div>
      ))}
    </div>
  );
}

export default function Dashboard() {
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState(null);
  const navigate = useNavigate();
  const plain = usePlain();

  useEffect(() => {
    api.summary().then(setSummary).catch(e => setError(e.message));
  }, []);

  if (error) return <div className="empty-state"><div className="big">⚠</div>{error}<div className="small mt8">Is the API server running on port 4000?</div></div>;
  if (!summary) return <Spinner label="Crunching recovery model…" />;

  const { kpis, trend, failureBreakdown, topQueue, recommendedMix } = summary;
  const chartData = trend.filter((_, i) => i % 3 === 0).map(d => ({
    ...d,
    label: new Date(d.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }));

  return (
    <>
      <PageHeader
        title="Dashboard"
        sub="Revenue leakage and recovery intelligence · last 90 days"
      />

      <InactionTicker ratePerHour={kpis.inactionRatePerHour} plain={plain} />

      <div className="stat-grid">
        <StatCard
          label="Open leakage" tone="danger"
          value={money(kpis.openValue, { compact: true })}
          sub={`${kpis.openCases.toLocaleString()} unresolved cases`}
          badge={{ tone: 'red', text: 'at risk' }}
        />
        <StatCard
          label={plain ? 'Recoverable (estimated)' : 'Recoverable (model est.)'} tone="accent"
          value={money(kpis.recoverableEV, { compact: true })}
          sub={plain ? 'Money the right actions can likely bring back' : 'Expected value of optimal actions'}
          badge={{ tone: 'green', text: 'actionable' }}
        />
        <StatCard
          label="Recovered historically" tone="info"
          value={money(kpis.recoveredHistorical, { compact: true })}
          sub={`${kpis.recoveryRate}% of all incidents resolved`}
        />
        <StatCard
          label="Recovered via app" tone="accent"
          value={money(kpis.recoveredViaApp.value, { compact: true })}
          sub={`${kpis.recoveredViaApp.cases} cases · ${kpis.recoveredViaApp.actions} actions taken`}
          badge={kpis.recoveredViaApp.cases > 0 ? { tone: 'green', text: 'live' } : null}
        />
        <StatCard
          label={plain ? 'Prediction accuracy' : 'Model quality'} tone="warn"
          value={plain ? `${accuracyWord(kpis.modelAuc)} ✓` : kpis.modelAuc.toFixed(3)}
          sub={plain
            ? `Learns from ${kpis.modelN ? kpis.modelN.toLocaleString() : 'thousands of'} past outcomes`
            : 'AUC · per-action logistic regression'}
        />
      </div>

      <div className="grid-2" style={{ gridTemplateColumns: '1.1fr 1fr', alignItems: 'stretch' }}>
        <div className="card" style={{ margin: 0 }}>
          <h3 className="card-title">Leakage trend · new failed/abandoned value per day</h3>
          <div className="chart-box" style={{ height: 230 }}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="leakFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f87171" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="#f87171" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="recFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#34d399" stopOpacity={0.3} />
                    <stop offset="100%" stopColor="#34d399" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" stroke="#5d7291" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis stroke="#5d7291" fontSize={11} tickLine={false} axisLine={false}
                  tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} width={46} />
                <Tooltip content={<ChartTooltip fmt={v => `$${Number(v).toLocaleString()}`} />} />
                <Area type="monotone" dataKey="leakedMA" name="Leaked (7d avg)" stroke="#f87171" strokeWidth={2} fill="url(#leakFill)" />
                <Area type="monotone" dataKey="recovered" name="Recovered" stroke="#34d399" strokeWidth={2} fill="url(#recFill)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div style={{ margin: 0 }}>
          <LiveFeed />
        </div>
      </div>

      <div className="grid-2 mt16">
        <div className="card">
          <h3 className="card-title">Where revenue leaks · open value by cause</h3>
          <div style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={failureBreakdown} layout="vertical" margin={{ top: 0, right: 20, left: 40, bottom: 0 }}>
                <XAxis type="number" stroke="#5d7291" fontSize={11} tickFormatter={v => `$${(v / 1000).toFixed(0)}k`} />
                <YAxis type="category" dataKey="code" stroke="#8fa3c0" fontSize={11.5} width={128}
                  tickFormatter={c => c.replace(/_/g, ' ')} />
                <Tooltip content={<ChartTooltip fmt={v => `$${Number(v).toLocaleString()}`} />} cursor={{ fill: 'rgba(143,163,192,0.06)' }} />
                <Bar dataKey="value" name="Open value" radius={[0, 5, 5, 0]}>
                  {failureBreakdown.map((_, i) => <Cell key={i} fill={CODE_COLORS[i % CODE_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">{plain ? 'Top recovery opportunities · best first' : 'Top recovery opportunities · EV-ranked'}</h3>
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>Case</th><th>Cause</th><th className="right">Amount</th><th>{plain ? 'Recovery odds' : 'P(recovery)'}</th><th className="right">{plain ? 'Worth' : 'Exp. value'}</th></tr>
              </thead>
              <tbody>
                {topQueue.map(q => (
                  <tr key={q.transactionId} className="clickable" onClick={() => navigate(`/cases/${q.transactionId}`)}>
                    <td>
                      <Link to={`/cases/${q.transactionId}`} className="mono" onClick={e => e.stopPropagation()}>#{q.transactionId}</Link>
                      <div className="small muted">{q.customerName}</div>
                    </td>
                    <td>
                      <div className="small"><ActionBadge action={q.recommendedAction} /></div>
                      <div className="small faint mt8" style={{ marginTop: 3 }}>{q.primaryCause}</div>
                    </td>
                    <td className="right">{money(q.amount)}</td>
                    <td style={{ minWidth: 110 }}><ProbBar value={q.probability} /></td>
                    <td className="right" style={{ color: 'var(--accent)', fontWeight: 700 }}>{money(q.expectedValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 12 }}>
            <Link to="/queue" className="btn sm">Open full queue →</Link>
          </div>
        </div>
      </div>

      <div className="card mt16">
        <h3 className="card-title">Recommended action mix · across all open cases</h3>
        <div className="btn-row">
          {Object.entries(recommendedMix).sort((a, b) => b[1] - a[1]).map(([action, n]) => (
            <div key={action} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ActionBadge action={action} />
              <span className="mono muted">{n.toLocaleString()}</span>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
