import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { money, ACTION_LABELS, CODE_LABELS } from '../api.js';
import { usePlain } from '../simple.js';

// ---- Cost-of-inaction ticker ----------------------------------------------
export function InactionTicker({ ratePerHour, plain }) {
  const [elapsedMin, setElapsedMin] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setElapsedMin(m => m + 1), 3000); // 1 "minute" per 3s for demo pace
    return () => clearInterval(t);
  }, []);
  const ratePerMin = (ratePerHour || 0) / 60;
  const lost = ratePerMin * elapsedMin;

  return (
    <div className="ticker-banner" role="status">
      <span className="ticker-icon">⏳</span>
      <div>
        <div className="ticker-main">
          {plain
            ? <>Every hour you wait, about <strong>{money(ratePerHour, { compact: true })}</strong> of recoverable revenue slips away for good.</>
            : <>Cost of inaction: <strong>{money(ratePerHour, { compact: true })}/hour</strong> of expected recoverable value is decaying to zero.</>}
        </div>
        <div className="ticker-sub">
          {plain ? 'Since you opened this page' : 'Session decay'}: <span className="mono">−{money(Math.max(lost, 0.01))}</span> · driven by the abandonment-decay curve
        </div>
      </div>
    </div>
  );
}

// ---- Live incident feed ------------------------------------------------------
export function LiveFeed() {
  const [enabled, setEnabled] = useState(false);
  const [events, setEvents] = useState([]);
  const [stats, setStats] = useState(null);
  const [recoveredFlash, setRecoveredFlash] = useState(null);
  const esRef = useRef(null);
  const plain = usePlain();

  const pushEvent = (e) => {
    setEvents(prev => [e, ...prev].slice(0, 14));
  };

  const connect = () => {
    esRef.current = new EventSource('/api/live/stream');
    esRef.current.onmessage = (msg) => {
      const e = JSON.parse(msg.data);
      if (e.type === 'hello') { setStats(e.stats); return; }
      if (e.type === 'incident') {
        pushEvent({ ...e, key: `${e.txn.id}-inc`, at: Date.now() });
      } else if (e.type === 'triage') {
        pushEvent({ ...e, key: `${e.txnId}-tri`, at: Date.now() });
      } else if (e.type === 'action') {
        pushEvent({ ...e, key: `${e.txnId}-act-${Date.now()}`, at: Date.now() });
        if (e.recovered) {
          setRecoveredFlash({ amount: e.amount, action: e.action, key: Date.now() });
          setTimeout(() => setRecoveredFlash(null), 3800);
        }
      } else if (e.type === 'recovered') {
        setStats(s => s ? { ...s, recovered: (s.recovered || 0) + 1, recoveredValue: (s.recoveredValue || 0) + e.amount } : s);
      }
      setStats(s => (e.type === 'incident' && s) ? { ...s, incidents: (s.incidents || 0) + 1 } : s);
    };
    esRef.current.onerror = () => { /* stream drops are fine; heartbeat keeps it warm */ };
  };

  const toggle = async () => {
    if (enabled) {
      await fetch('/api/live/stop', { method: 'POST' });
      esRef.current?.close();
      setEnabled(false);
    } else {
      await fetch('/api/live/start', { method: 'POST' });
      connect();
      setEnabled(true);
    }
  };

  useEffect(() => {
    fetch('/api/live/status').then(r => r.json()).then(s => {
      setStats(s.stats);
      if (s.enabled) { setEnabled(true); connect(); }
    }).catch(() => {});
    return () => esRef.current?.close();
  }, []);

  return (
    <div className={`card live-card ${enabled ? 'live-on' : ''}`}>
      <div className="live-head">
        <h3 className="card-title" style={{ marginBottom: 0 }}>
          {enabled && <span className="live-dot" />}
          {plain ? 'Live payment feed' : 'Live incident feed'}
        </h3>
        <div className="live-stats">
          {stats && (
            <>
              <span className="live-stat"><strong>{stats.incidents || 0}</strong> {plain ? 'new failures' : 'incidents'}</span>
              <span className="live-stat"><strong>{stats.autoActions || 0}</strong> {plain ? 'auto-handled' : 'auto-actions'}</span>
              <span className="live-stat recovered"><strong>{money(stats.recoveredValue || 0)}</strong> {plain ? 'recovered live' : 'recovered'}</span>
            </>
          )}
        </div>
        <button className={`btn sm ${enabled ? 'danger-outline' : 'primary'}`} onClick={toggle}>
          {enabled ? '■ Stop live' : '▶ Go live'}
        </button>
      </div>
      <div className="small muted" style={{ margin: '10px 0 6px' }}>
        {plain
          ? 'Realistic payment failures stream in. The AI instantly picks the best response for each one — no human needed.'
          : 'Streaming synthetic payment failures; autopilot triages each with the trained per-action model. Scheduled retries land at 09:00 customer-local time.'}
      </div>

      {recoveredFlash && (
        <div className="recovered-flash">
          ✓ Recovered {money(recoveredFlash.amount)} — {ACTION_LABELS[recoveredFlash.action]}
        </div>
      )}

      <div className="feed-list">
        {events.length === 0 && !enabled && (
          <div className="small faint" style={{ padding: '14px 4px' }}>
            Press <strong>Go live</strong> to stream payment traffic and watch the autopilot work.
          </div>
        )}
        {events.length === 0 && enabled && (
          <div className="small faint" style={{ padding: '14px 4px' }}>Waiting for incidents…</div>
        )}
        {events.map(e => {
          if (e.type === 'incident') {
            return (
              <div className="feed-row" key={e.key}>
                <span className="badge red">FAILED</span>
                <span className="feed-who">
                  <Link to={`/cases/${e.txn.id}`}>#{e.txn.id}</Link> · {e.cust.name}
                </span>
                <span className="small muted feed-what">
                  {e.txn.type === 'checkout' ? 'Checkout abandoned' : CODE_LABELS[e.txn.failure_code] || 'Payment failed'} · {money(e.txn.amount)}
                </span>
                <span className="small faint">{e.cust.country}</span>
              </div>
            );
          }
          if (e.type === 'triage') {
            return (
              <div className="feed-row dim" key={e.key}>
                <span className="badge gray">SKIP</span>
                <span className="feed-who"><Link to={`/cases/${e.txnId}`}>#{e.txnId}</Link></span>
                <span className="small muted feed-what">{e.note}</span>
              </div>
            );
          }
          if (e.type === 'action') {
            return (
              <div className="feed-row" key={e.key}>
                <span className={`badge ${e.recovered ? 'green' : 'amber'}`}>{e.recovered ? '✓ REC' : 'AI'}</span>
                <span className="feed-who"><Link to={`/cases/${e.txnId}`}>#{e.txnId}</Link></span>
                <span className="small muted feed-what">
                  {ACTION_LABELS[e.action]}{e.note ? ` · ${e.note}` : ''}{e.recovered ? ` · +${money(e.amount)}` : ''}
                </span>
              </div>
            );
          }
          return null;
        })}
      </div>
    </div>
  );
}
