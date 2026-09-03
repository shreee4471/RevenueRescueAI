import { useEffect, useState } from 'react';
import { api, pct } from '../api.js';
import { Spinner, PageHeader } from '../components/ui.jsx';
import { useToast } from '../components/Toast.jsx';
import { usePlain, accuracyWord } from '../simple.js';

export default function Settings() {
  const [data, setData] = useState(null);
  const toast = useToast();
  const plain = usePlain();

  useEffect(() => {
    api.settings().then(setData).catch(e => toast(e.message, 'error'));
  }, []);

  if (!data) return <Spinner label="Loading model card…" />;

  return (
    <>
      <PageHeader
        title={plain ? 'Settings' : 'Model & Settings'}
        sub={plain ? 'How the app works — in plain terms' : 'How the recovery engine works and how to extend it'}
      />

      <div className="card">
        <h3 className="card-title">{plain ? 'About the predictions' : 'Recovery model card'}</h3>
        {plain ? (
          <>
            <div style={{ fontSize: 14, lineHeight: 1.8 }}>
              This app learns from your own history: it studies thousands of past failed payments and
              what actually brought them back, then applies those lessons to today's cases. Every
              recommendation you see — "retry now", "send a reminder" — is the option that recovered
              the most money in similar past situations.
            </div>
            <div className="kv mt16" style={{ gridTemplateColumns: '170px 1fr' }}>
              <dt>Prediction accuracy</dt><dd><strong style={{ color: 'var(--accent)' }}>{accuracyWord(data.model.auc)} ✓</strong> (tested against past outcomes)</dd>
              <dt>Learned from</dt><dd>{data.model.trainingRows.toLocaleString()} past payment outcomes</dd>
              <dt>What it looks at</dt><dd>34 signals per case — failure reason, amount, timing, customer history, and more</dd>
              <dt>Last refreshed</dt><dd className="small">{data.model.trainedAt.slice(0, 10)}</dd>
            </div>
          </>
        ) : (
          <>
            <dl className="kv" style={{ gridTemplateColumns: '220px 1fr' }}>
              <dt>Architecture</dt><dd>{data.model.type}</dd>
              <dt>Features</dt><dd>{data.model.features} (12 numeric standardized + 22 binary indicators)</dd>
              <dt>Training rows</dt><dd>{data.model.trainingRows.toLocaleString()} historical outcomes</dd>
              <dt>Log loss</dt><dd>{data.model.logLoss}</dd>
              <dt>AUC</dt><dd style={{ color: 'var(--accent)', fontWeight: 700 }}>{data.model.auc}</dd>
              <dt>Trained at</dt><dd className="small">{data.model.trainedAt.replace('T', ' ').slice(0, 19)} UTC</dd>
            </dl>
            <div className="small muted mt16" style={{ lineHeight: 1.7 }}>
              One logistic model per candidate action. Each model is trained by batch gradient descent
              (400 epochs, L2-regularized) on the historical corpus, where every row carries the action
              taken and its observed outcome. Scores are calibrated probabilities; expected value =
              probability × amount − action cost. Case pages expose per-feature signed contributions
              for full explainability.
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{plain ? 'Recovery actions the app can take' : 'Action catalog'}</h3>
        <table className="data">
          <thead><tr><th>Action</th><th>{plain ? 'Rough cost' : 'Est. cost'}</th><th>{plain ? 'When it works best' : 'Hint'}</th></tr></thead>
          <tbody>
            {data.actions.map(a => (
              <tr key={a.key}>
                <td style={{ fontWeight: 600 }}>{a.label} {!plain && <span className="mono faint">{a.key}</span>}</td>
                <td>{money0(a.cost)}</td>
                <td className="small muted">{a.hint}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3 className="card-title">{plain ? 'Smart summary (optional add-on)' : 'LLM enhancement (optional)'}</h3>
        <div style={{ marginBottom: 12 }}>
          Status: {data.llm.configured
            ? <span className="badge green">Configured</span>
            : <span className="badge gray">{plain ? 'Off' : 'Not configured'}</span>}
        </div>
        {plain ? (
          <div className="small muted" style={{ lineHeight: 1.7 }}>
            The app already works fully without it. This add-on simply asks an AI writing assistant to
            summarize the investigator's findings into a short executive summary for leadership. Your
            numbers and recommendations never depend on it.
          </div>
        ) : (
          <>
            <div className="small muted" style={{ lineHeight: 1.7 }}>
              The AI Investigator runs entirely on statistical pattern mining — no LLM required.
              To add an LLM-composed executive brief on the Investigator page, set these environment
              variables before starting the API:
            </div>
            <pre className="mono" style={{
              background: 'var(--bg-elev)', border: '1px solid var(--border)', borderRadius: 8,
              padding: '12px 14px', marginTop: 10, fontSize: 12, overflowX: 'auto'
            }}>
{`RRAI_LLM_API_KEY=sk-...        # any OpenAI-compatible key
RRAI_LLM_BASE_URL=https://api.openai.com/v1   # or your proxy
RRAI_LLM_MODEL=gpt-4o-mini`}
            </pre>
            <div className="small faint mt8">
              Env var: <span className="mono">{data.llm.envVar}</span> · base URL: <span className="mono">{data.llm.baseUrlEnv}</span> · model: <span className="mono">{data.llm.modelEnv}</span>
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">{plain ? 'Start fresh with new sample data' : 'Rebuild the data & model'}</h3>
        <pre className="mono" style={{
          background: 'var(--bg-elev)', border: '1px solid var(--border)', borderRadius: 8,
          padding: '12px 14px', fontSize: 12, overflowX: 'auto', margin: 0
        }}>
{`npm run seed     # regenerate the 90-day transaction corpus (SQLite)
npm run train    # retrain the per-action logistic models
npm run api      # start the API on :4000`}
        </pre>
        {plain && <div className="small faint mt8">For technical users — same commands, just run them from the project folder.</div>}
      </div>
    </>
  );
}

function money0(n) {
  return n === 0 ? '—' : `$${n.toFixed(2)}`;
}
