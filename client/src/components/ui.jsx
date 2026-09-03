export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="loading">
      <div className="spinner" /> {label}
    </div>
  );
}

export function StatCard({ label, value, sub, tone = '', badge }) {
  return (
    <div className={`stat ${tone}`}>
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {sub && <div className="sub">{sub}</div>}
      {badge && <div className={`trend-badge badge ${badge.tone || 'gray'}`}>{badge.text}</div>}
    </div>
  );
}

export function SeverityBadge({ severity }) {
  const map = { high: ['red', 'High'], medium: ['amber', 'Medium'], low: ['blue', 'Low'], info: ['blue', 'Info'] };
  const [tone, label] = map[severity] || ['gray', severity];
  return (
    <span className={`badge ${tone}`}>
      <span className={`severity-dot ${severity}`} /> {label}
    </span>
  );
}

export function StatusBadge({ status }) {
  const map = {
    failed: ['red', 'Failed'],
    abandoned: ['amber', 'Abandoned'],
    recovered: ['green', 'Recovered'],
    converted_abandoned: ['green', 'Recovered'],
    pending: ['gray', 'Pending']
  };
  const [tone, label] = map[status] || ['gray', status];
  return <span className={`badge ${tone}`}>{label}</span>;
}

export function ActionBadge({ action }) {
  const map = {
    retry_now: 'green', send_reminder: 'blue', alt_method_prompt: 'purple',
    delay_retry: 'amber', dunning_escalate: 'red', no_action: 'gray'
  };
  const icons = {
    retry_now: '↻', send_reminder: '✉', alt_method_prompt: '⇄',
    delay_retry: '⏱', dunning_escalate: '▲', no_action: '–'
  };
  const labels = {
    retry_now: 'Retry now', send_reminder: 'Remind', alt_method_prompt: 'Alt method',
    delay_retry: 'Delay retry', dunning_escalate: 'Escalate', no_action: 'No action'
  };
  return <span className={`badge ${map[action] || 'gray'}`}>{icons[action]} {labels[action] || action}</span>;
}

export function ProbBar({ value }) {
  const pctVal = Math.round((value || 0) * 100);
  const color = pctVal >= 55 ? 'var(--accent)' : pctVal >= 25 ? 'var(--warn)' : 'var(--danger)';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div className="pbar" style={{ flex: 1 }}>
        <div style={{ width: `${pctVal}%`, background: color }} />
      </div>
      <span className="mono" style={{ width: 38 }}>{pctVal}%</span>
    </div>
  );
}

export function PageHeader({ title, sub, children }) {
  return (
    <div className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        <div className="page-sub">{sub}</div>
      </div>
      {children}
    </div>
  );
}
