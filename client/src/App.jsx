import { Routes, Route, NavLink } from 'react-router-dom';
import { useState, useEffect } from 'react';
import Dashboard from './pages/Dashboard.jsx';
import Queue from './pages/Queue.jsx';
import Cases from './pages/Cases.jsx';
import CaseDetail from './pages/CaseDetail.jsx';
import Investigator from './pages/Investigator.jsx';
import Settings from './pages/Settings.jsx';
import { ToastContext } from './components/Toast.jsx';
import { PlainModeContext, usePlainMode, accuracyWord } from './simple.js';

export default function App() {
  const [toasts, setToasts] = useState([]);
  const [auc, setAuc] = useState(null);
  const { plain, toggle } = usePlainMode();

  const pushToast = (message, type = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts(t => [...t, { id, message, type }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 5200);
  };

  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(h => setAuc(h.modelAuc)).catch(() => {});
  }, []);

  return (
    <PlainModeContext.Provider value={plain}>
      <ToastContext.Provider value={pushToast}>
        <div className="shell">
          <aside className="sidebar">
            <div className="brand">
              <div className="brand-mark">R</div>
              <div className="brand-name">Revenue<span>Rescue</span> AI</div>
            </div>
            <div className="nav-section">Recovery</div>
            <NavLink to="/" end className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span className="icon">◧</span> Dashboard
            </NavLink>
            <NavLink to="/queue" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span className="icon">⚡</span> Recovery Queue
            </NavLink>
            <NavLink to="/cases" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span className="icon">☰</span> Case Explorer
            </NavLink>
            <div className="nav-section">Intelligence</div>
            <NavLink to="/investigator" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span className="icon">◎</span> AI Investigator
            </NavLink>
            <NavLink to="/settings" className={({ isActive }) => `nav-item${isActive ? ' active' : ''}`}>
              <span className="icon">⚙</span> {plain ? 'Settings' : 'Model & Settings'}
            </NavLink>
            <button className={`plain-toggle ${plain ? 'on' : ''}`} onClick={toggle} title="Hide technical terms and show plain business language">
              <span className="switch" />
              {plain ? 'Plain-English view: ON' : 'Plain-English view'}
            </button>
            <div className="sidebar-footer">
              {auc != null && (
                plain ? (
                  <div>Prediction accuracy<br /><strong style={{ color: 'var(--accent)' }}>{accuracyWord(auc)} ✓</strong></div>
                ) : (
                  <div>Recovery model AUC<br /><strong style={{ color: 'var(--accent)' }}>{auc.toFixed(3)}</strong></div>
                )
              )}
              <div style={{ marginTop: 8 }}>{plain ? 'Sample data · last 90 days' : '90-day corpus · simulated data'}</div>
            </div>
          </aside>
          <main className="main">
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/queue" element={<Queue />} />
              <Route path="/cases" element={<Cases />} />
              <Route path="/cases/:id" element={<CaseDetail />} />
              <Route path="/investigator" element={<Investigator />} />
              <Route path="/settings" element={<Settings />} />
            </Routes>
          </main>
        </div>
        <div className="toast-wrap">
          {toasts.map(t => (
            <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>
          ))}
        </div>
      </ToastContext.Provider>
    </PlainModeContext.Provider>
  );
}
