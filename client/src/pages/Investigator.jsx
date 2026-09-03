import { useEffect, useState } from 'react';
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid,
  BarChart, Bar
} from 'recharts';
import { api, money } from '../api.js';
import { Spinner, SeverityBadge, PageHeader } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { usePlain, accuracyWord } from '../simple.js';

function MiniChart({ chart }) {
  if (!chart) return null;
  const isLine = chart.type === 'line';
  const data = chart.data;
  return (
    <div style={{ height: 130, marginTop: 12 }}>
      <ResponsiveContainer width="100%" height="100%">
        {isLine ? (
          <LineChart data={data} margin={{ top: 5, right: 10, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey={Object.keys(data[0])[0]} stroke="#5d7291" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="#5d7291" fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ background: '#101b30', border: '1px solid #2a3c5e', borderRadius: 8, fontSize: 12 }} />
            <Line type="monotone" dataKey={Object.keys(data[0])[1]} stroke="#60a5fa" strokeWidth={2} dot={{ r: 3, fill: '#60a5fa' }} />
          </LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 5, right: 10, left: -18, bottom: 0 }}>
            <CartesianGrid stroke="#1e2d4a" strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey={Object.keys(data[0])[0]} stroke="#5d7291" fontSize={11} tickLine={false} axisLine={false} />
            <YAxis stroke="#5d7291" fontSize={11} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ background: '#101b30', border: '1px solid #2a3c5e', borderRadius: 8, fontSize: 12 }} />
            <Bar dataKey={Object.keys(data[0])[1]} fill="#a78bfa" radius={[4, 4, 0, 0]} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export default function Investigator() {
  const [data, setData] = useState(null);
  const [llmLoading, setLlmLoading] = useState(false);
  const toast = useToast();
  const plain = usePlain();

  useEffect(() => {
    api.investigate().then(setData).catch(e => toast(e.message, 'error'));
  }, []);

  const runLlm = async () => {
    setLlmLoading(true);
    try {
      const res = await api.investigate(true);
      setData(res);
      if (res.llmNarrative?.error) toast(res.llmNarrative.error, 'error');
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setLlmLoading(false);
    }
  };

  if (!data) return <Spinner label="Investigating leakage patterns…" />;

  return (
    <>
      <PageHeader
        title={plain ? 'AI Investigator' : 'AI Investigator'}
        sub={plain
          ? `Patterns behind your lost revenue · ${money(data.openStats.value)} at stake`
          : `Pattern-mined findings from ${data.openStats.cases.toLocaleString()} open cases · ${money(data.openStats.value)} at stake`}
      >
        {data.llmAvailable && !data.llmNarrative && (
          <button className="btn primary" disabled={llmLoading} onClick={runLlm}>
            {llmLoading ? 'Composing brief…' : plain ? '✦ Write my executive summary' : '✦ Generate LLM executive brief'}
          </button>
        )}
      </PageHeader>

      <div className="stat-grid">
        <div className="stat danger">
          <div className="label">{plain ? 'Money sitting unresolved' : 'Open leakage'}</div>
          <div className="value">{money(data.openStats.value, { compact: true })}</div>
          <div className="sub">{data.openStats.cases.toLocaleString()} cases</div>
        </div>
        <div className="stat accent">
          <div className="label">{plain ? 'Can likely be recovered' : 'Estimated recoverable'}</div>
          <div className="value">{money(data.openStats.recoverableEV, { compact: true })}</div>
          <div className="sub">{plain ? 'With the right actions' : 'Model-expected value of optimal actions'}</div>
        </div>
        <div className="stat info">
          <div className="label">{plain ? 'Prediction accuracy' : 'Model AUC'}</div>
          <div className="value">{plain ? `${accuracyWord(data.modelMetrics.auc)} ✓` : data.modelMetrics.auc.toFixed(3)}</div>
          <div className="sub">{plain ? `Based on ${data.modelMetrics.n.toLocaleString()} past outcomes` : `Trained on ${data.modelMetrics.n.toLocaleString()} outcomes`}</div>
        </div>
      </div>

      {data.llmNarrative && typeof data.llmNarrative === 'string' && (
        <div className="card mb16" style={{ borderColor: 'rgba(167,139,250,0.4)' }}>
          <h3 className="card-title">✦ {plain ? 'Executive summary' : 'LLM executive brief'}</h3>
          <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.7, fontSize: 13.5 }}>
            {data.llmNarrative}
          </div>
        </div>
      )}

      {data.findings.map(f => (
        <div key={f.id} className="finding">
          <div className="finding-header">
            <span className="finding-title">{f.title}</span>
            <SeverityBadge severity={f.severity} />
          </div>
          <div className="finding-insight">{f.insight}</div>
          <div className="grid-2">
            <div>
              <div className="small faint" style={{ marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{plain ? 'Facts' : 'Evidence'}</div>
              <ul className="evidence-list">
                {f.evidence.map((e, i) => <li key={i}>{e}</li>)}
              </ul>
            </div>
            <div>
              {f.chart && (
                <>
                  <div className="small faint" style={{ marginBottom: 0, textTransform: 'uppercase', letterSpacing: '0.06em' }}>Pattern</div>
                  <MiniChart chart={f.chart} />
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </>
  );
}
