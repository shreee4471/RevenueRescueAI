import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, MODEL_PATH } from './db.js';
import { recommend, queueEntry } from './engine/recommend.js';
import { simulateOutcome } from './engine/generator.js';
import { investigate } from './engine/investigator.js';
import { llmConfigured, llmNarrative } from './engine/llm.js';
import { ACTION_META } from './engine/features.js';
import { LiveEngine, nextNineAmLocal } from './engine/live.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLIENT_DIST = path.join(__dirname, '..', 'client', 'dist');

const PORT = process.env.PORT || 4000;

if (!fs.existsSync(MODEL_PATH)) {
  console.error('Model not found. Run: npm run train');
  process.exit(1);
}
const model = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8'));
const db = openDb();
const live = new LiveEngine(db, model);

const app = express();
app.use(cors());
app.use(express.json());

// ---- helpers -------------------------------------------------------------
const OPEN_STATUSES = ['failed', 'abandoned'];

function custOf(row) {
  return {
    id: row.customer_id, name: row.name, email: row.email, segment: row.segment,
    country: row.country, customer_since: row.customer_since,
    lifetime_value: row.lifetime_value, prior_failures: row.prior_failures,
    prior_recoveries: row.prior_recoveries, payment_methods: row.payment_methods,
    churned: row.churned
  };
}

function getCaseFull(id) {
  const row = db.prepare(`
    SELECT t.*, c.name, c.email, c.country, c.segment, c.customer_since,
           c.lifetime_value, c.prior_failures, c.prior_recoveries,
           c.payment_methods, c.churned
    FROM transactions t JOIN customers c ON c.id = t.customer_id
    WHERE t.id = ?`).get(id);
  if (!row) return null;
  const txn = { ...row };
  const cust = custOf(row);
  const rec = recommend(model, txn, cust);
  const history = db.prepare('SELECT * FROM actions WHERE transaction_id = ? ORDER BY taken_at').all(id);
  return { txn, cust, recommendation: rec, history };
}

function friendlyAction(a) {
  return ACTION_META[a]?.label || a;
}

// ---- routes ---------------------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({ ok: true, modelAuc: model.metrics.auc, modelN: model.metrics.n, llm: llmConfigured() });
});

app.get('/api/summary', (req, res) => {
  const all = db.prepare(`
    SELECT t.id, t.status, t.amount, t.type, t.failure_code, t.created_at,
           t.attempt_count, t.hours_since_failure, t.device_type, t.session_depth,
           t.card_expiry_month, t.card_expiry_year, t.card_last4, t.discount_code,
           t.cart_items, t.gateway, t.customer_id, c.segment, c.prior_failures,
           c.prior_recoveries, c.payment_methods, c.lifetime_value, c.customer_since, c.name
    FROM transactions t JOIN customers c ON c.id = t.customer_id`).all();

  const open = all.filter(t => OPEN_STATUSES.includes(t.status));
  const resolved = all.filter(t => t.status === 'recovered' || t.status === 'converted_abandoned');

  const openValue = open.reduce((s, t) => s + t.amount, 0);
  const recoveredValue = resolved.reduce((s, t) => s + t.amount, 0);

  const actionStats = db.prepare(`
    SELECT outcome, COUNT(*) n, COALESCE(SUM(outcome_amount),0) v FROM actions GROUP BY outcome`).all();
  const manualRecovered = actionStats.find(a => a.outcome === 'recovered') || { n: 0, v: 0 };
  const manualActions = actionStats.reduce((s, a) => s + a.n, 0);

  // Expected recoverable value across open cases
  let evTotal = 0;
  const recMix = {};
  for (const t of open) {
    const c = custOf(t);
    const rec = recommend(model, t, c);
    if (rec.recommendedAction !== 'no_action') evTotal += rec.expectedValue;
    recMix[rec.recommendedAction] = (recMix[rec.recommendedAction] || 0) + 1;
  }

  // daily leakage / recovery trend (last 90 days)
  const days = 90;
  const dayMap = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    dayMap.set(d.toISOString().slice(0, 10), { date: d.toISOString().slice(0, 10), leaked: 0, openNow: 0, recovered: 0 });
  }
  for (const t of all) {
    const key = t.created_at.slice(0, 10);
    const bucket = dayMap.get(key);
    if (!bucket) continue;
    if (OPEN_STATUSES.includes(t.status)) { bucket.leaked += t.amount; bucket.openNow += t.amount; }
    else bucket.recovered += t.amount;
  }
  const trend = [...dayMap.values()];
  // 7-day moving average for smooth charting
  const trendMA = trend.map((d, i) => {
    const window = trend.slice(Math.max(0, i - 6), i + 1);
    return {
      date: d.date,
      leaked: Math.round(d.leaked),
      leakedMA: Math.round(window.reduce((s, w) => s + w.leaked, 0) / window.length),
      openNow: Math.round(d.openNow),
      recovered: Math.round(d.recovered)
    };
  });

  // failure code breakdown on open cases
  const codeBreak = {};
  for (const t of open) {
    const key = t.failure_code || (t.type === 'checkout' ? 'checkout_abandonment' : 'unknown');
    codeBreak[key] = codeBreak[key] || { cases: 0, value: 0 };
    codeBreak[key].cases++;
    codeBreak[key].value += t.amount;
  }

  const topQueue = db.prepare(`SELECT id FROM transactions WHERE status IN ('failed','abandoned') LIMIT 400`).all()
    .map(r => {
      const full = getCaseFull(r.id);
      return queueEntry(model, full.txn, full.cust);
    })
    .sort((a, b) => b.expectedValue - a.expectedValue)
    .slice(0, 8);

  // Cost of inaction: recovery odds decay with age (from the abandonment-decay
  // pattern). Fraction of currently-open value slipping away per hour.
  const decayedPerHour = open.reduce((s, t) => {
    const c = custOf(t);
    const rec = recommend(model, t, c);
    if (rec.recommendedAction === 'no_action') return s;
    const hours = Math.min(t.hours_since_failure || 0, 500);
    const decay = hours < 24 ? 0.002 : hours < 72 ? 0.0012 : 0.0005;
    return s + rec.expectedValue * decay;
  }, 0);

  res.json({
    kpis: {
      openCases: open.length,
      openValue: Math.round(openValue * 100) / 100,
      recoverableEV: Math.round(evTotal * 100) / 100,
      recoveredHistorical: Math.round(recoveredValue * 100) / 100,
      recoveredViaApp: { actions: manualActions, cases: manualRecovered.n, value: Math.round(manualRecovered.v * 100) / 100 },
      recoveryRate: all.length ? Math.round(resolved.length / (resolved.length + open.length) * 1000) / 10 : 0,
      modelAuc: Math.round(model.metrics.auc * 1000) / 1000,
      modelN: model.metrics.n,
      inactionRatePerHour: Math.round(decayedPerHour * 100) / 100
    },
    recommendedMix: recMix,
    trend: trendMA,
    failureBreakdown: Object.entries(codeBreak)
      .map(([code, v]) => ({ code, cases: v.cases, value: Math.round(v.value) }))
      .sort((a, b) => b.value - a.value),
    topQueue
  });
});

app.get('/api/queue', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 50, 400);
  const rows = db.prepare(`SELECT id FROM transactions WHERE status IN ('failed','abandoned')`).all();
  const entries = rows.map(r => {
    const full = getCaseFull(r.id);
    return queueEntry(model, full.txn, full.cust);
  });
  entries.sort((a, b) => b.expectedValue - a.expectedValue);
  res.json({ total: entries.length, entries: entries.slice(0, limit) });
});

app.get('/api/cases', (req, res) => {
  const { status, type, code, q, page = 1, pageSize: ps = 25, sort = 'expectedValue', dir = 'desc' } = req.query;
  const pageSize = Math.min(parseInt(ps) || 25, 100);
  const pageNum = Math.max(1, parseInt(page) || 1);

  let sql = `
    SELECT t.*, c.name, c.segment, c.prior_failures, c.prior_recoveries,
           c.payment_methods, c.lifetime_value, c.customer_since
    FROM transactions t JOIN customers c ON c.id = t.customer_id WHERE 1=1`;
  const params = [];
  if (status === 'open') sql += ` AND t.status IN ('failed','abandoned')`;
  else if (status === 'all') { /* no filter */ }
  if (type) { sql += ` AND t.type = ?`; params.push(type); }
  if (code) { sql += ` AND (t.failure_code = ? OR (? = 'checkout_abandonment' AND t.type = 'checkout'))`; params.push(code, code); }
  if (q) {
    sql += ` AND (c.name LIKE ? OR CAST(t.id AS TEXT) LIKE ? OR CAST(t.amount AS TEXT) LIKE ?)`;
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  const countRow = db.prepare(`SELECT COUNT(*) n FROM (${sql})`).get(...params);
  const offset = (pageNum - 1) * pageSize;
  const rows = db.prepare(`${sql} LIMIT ? OFFSET ?`).all(...params, pageSize, offset);

  const entries = rows.map(t => queueEntry(model, t, custOf(t)));
  if (sort === 'expectedValue') entries.sort((a, b) => dir === 'desc' ? b.expectedValue - a.expectedValue : a.expectedValue - b.expectedValue);
  else if (sort === 'amount') entries.sort((a, b) => dir === 'desc' ? b.amount - a.amount : a.amount - b.amount);
  else if (sort === 'probability') entries.sort((a, b) => dir === 'desc' ? b.probability - a.probability : a.probability - b.probability);

  res.json({ total: countRow.n, page: pageNum, pageSize, entries });
});

app.get('/api/cases/:id', (req, res) => {
  const full = getCaseFull(req.params.id);
  if (!full) return res.status(404).json({ error: 'Case not found' });

  const { txn, cust, recommendation, history } = full;

  // top positive/negative feature contributions for the recommended action
  const actionKey = recommendation.recommendedAction === 'no_action' ? 'send_reminder' : recommendation.recommendedAction;
  const contribs = recommendation.options.find(o => o.action === actionKey)?.contributions || {};
  const topDrivers = Object.entries(contribs)
    .filter(([, v]) => Math.abs(v) > 0.02)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 8)
    .map(([feature, value]) => ({ feature, value: Math.round(value * 1000) / 1000, direction: value > 0 ? 'increases' : 'decreases' }));

  const historyDetailed = history.map(h => ({
    ...h,
    label: friendlyAction(h.action),
    actionMeta: ACTION_META[h.action]
  }));

  res.json({
    txn: {
      id: txn.id, type: txn.type, status: txn.status, amount: txn.amount, created_at: txn.created_at,
      failure_code: txn.failure_code, failure_stage: txn.failure_stage, gateway: txn.gateway,
      card_last4: txn.card_last4, card_expiry_month: txn.card_expiry_month, card_expiry_year: txn.card_expiry_year,
      attempt_count: txn.attempt_count, hours_since_failure: txn.hours_since_failure,
      session_depth: txn.session_depth, cart_items: txn.cart_items, discount_code: txn.discount_code,
      device_type: txn.device_type, events: txn.events_snapshot ? JSON.parse(txn.events_snapshot) : {}
    },
    cust,
    recommendation: {
      recommendedAction: recommendation.recommendedAction,
      recommendedProbability: recommendation.recommendedProbability,
      expectedValue: recommendation.expectedValue,
      confidence: recommendation.confidence,
      diagnosisAlignment: recommendation.diagnosisAlignment,
      options: recommendation.options.map(o => ({
        action: o.action, label: friendlyAction(o.action), probability: Math.round(o.probability * 1000) / 1000,
        expectedValue: Math.round(o.expectedValue * 100) / 100
      })),
      diagnosis: recommendation.diagnosis
    },
    topDrivers,
    history: historyDetailed
  });
});

app.post('/api/cases/:id/actions', (req, res) => {
  const { action } = req.body || {};
  if (!action || !ACTION_META[action]) return res.status(400).json({ error: 'Invalid action' });
  const full = getCaseFull(req.params.id);
  if (!full) return res.status(404).json({ error: 'Case not found' });
  const { txn, cust, recommendation } = full;
  if (!OPEN_STATUSES.includes(txn.status)) return res.status(409).json({ error: 'Case already resolved' });

  const takenAt = new Date().toISOString();
  const predProb = recommendation.options.find(o => o.action === action)?.probability
    ?? recommendation.recommendedProbability;

  if (action === 'no_action') {
    db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, note)
      VALUES (?,?,?,?,?,?,?)`)
      .run(txn.id, action, takenAt, predProb, 0, 'skipped', 'Marked as no-action');
    return res.json({ action, outcome: 'skipped', message: 'Case left unresolved.' });
  }

  // Ground-truth simulation drawn from the same latent process the model
  // approximates: the model's probability is the prediction; this is reality.
  const sim = simulateOutcome(txn, cust, action, Math.random);

  if (action === 'delay_retry') {
    // Smart timing: retry lands at 09:00 in the customer's local morning —
    // the nocturnal-decline finding productized.
    const scheduledAt = nextNineAmLocal(cust.country || 'US');
    db.prepare(`UPDATE transactions SET next_retry_scheduled_at = ?, attempt_count = attempt_count + 1,
      last_attempt_at = ? WHERE id = ?`).run(scheduledAt.toISOString(), takenAt, txn.id);
    // Resolve the scheduled retry immediately so the loop stays interactive.
    if (sim.recovered) {
      const newStatus = txn.type === 'checkout' ? 'converted_abandoned' : 'recovered';
      db.prepare(`UPDATE transactions SET status = ? WHERE id = ?`).run(newStatus, txn.id);
    }
    db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, outcome_amount, outcome_at, note)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(txn.id, action, takenAt, predProb, predProb * txn.amount - ACTION_META[action].cost,
        sim.recovered ? 'recovered' : 'failed', sim.recovered ? txn.amount : 0, takenAt,
        `Retry scheduled for 09:00 customer-local time (${scheduledAt.toISOString().slice(0, 16).replace('T', ' ')} UTC)`);
    return res.json({
      action, outcome: sim.recovered ? 'recovered' : 'failed',
      recoveredAmount: sim.recovered ? txn.amount : 0,
      scheduledFor: scheduledAt.toISOString(),
      probability: Math.round(sim.probability * 1000) / 1000,
      message: sim.recovered
        ? `Scheduled retry at 09:00 ${cust.country || 'local'} time succeeded — $${txn.amount.toFixed(2)} recovered.`
        : `Retry scheduled for 09:00 ${cust.country || 'local'} time. It failed this time — try another approach.`
    });
  }

  db.prepare(`UPDATE transactions SET attempt_count = attempt_count + 1, last_attempt_at = ? WHERE id = ?`).run(takenAt, txn.id);

  if (sim.recovered) {
    const newStatus = txn.type === 'checkout' ? 'converted_abandoned' : 'recovered';
    db.prepare(`UPDATE transactions SET status = ? WHERE id = ?`).run(newStatus, txn.id);
  }

  db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, outcome_amount, outcome_at, note)
    VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(txn.id, action, takenAt, predProb, predProb * txn.amount - ACTION_META[action].cost,
      sim.recovered ? 'recovered' : 'failed', sim.recovered ? txn.amount : 0, takenAt, null);

  res.json({
    action, outcome: sim.recovered ? 'recovered' : 'failed',
    recoveredAmount: sim.recovered ? txn.amount : 0,
    probability: Math.round(sim.probability * 1000) / 1000,
    message: sim.recovered
      ? `Recovered $${txn.amount.toFixed(2)}! (${friendlyAction(action)})`
      : `${friendlyAction(action)} did not recover the payment. The case stays open for the next approach.`
  });
});

app.post('/api/queue/batch', (req, res) => {
  const { limit = 10 } = req.body || {};
  const n = Math.min(parseInt(limit) || 10, 50);
  const rows = db.prepare(`SELECT id FROM transactions WHERE status IN ('failed','abandoned')`).all();
  const entries = rows.map(r => {
    const full = getCaseFull(r.id);
    return queueEntry(model, full.txn, full.cust);
  }).sort((a, b) => b.expectedValue - a.expectedValue)
    .filter(e => e.recommendedAction !== 'no_action')
    .slice(0, n);

  let recovered = 0, recoveredValue = 0, failed = 0;
  const details = [];
  for (const e of entries) {
    const full = getCaseFull(e.transactionId);
    const { txn, cust, recommendation } = full;
    const action = recommendation.recommendedAction;
    const predProb = recommendation.recommendedProbability;
    const sim = simulateOutcome(txn, cust, action, Math.random);
    const takenAt = new Date().toISOString();
    if (sim.recovered) {
      const newStatus = txn.type === 'checkout' ? 'converted_abandoned' : 'recovered';
      db.prepare(`UPDATE transactions SET status = ?, attempt_count = attempt_count + 1, last_attempt_at = ? WHERE id = ?`)
        .run(newStatus, takenAt, txn.id);
      recovered++; recoveredValue += txn.amount;
    } else {
      failed++;
      db.prepare(`UPDATE transactions SET attempt_count = attempt_count + 1, last_attempt_at = ? WHERE id = ?`).run(takenAt, txn.id);
    }
    db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, outcome_amount, outcome_at, note)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(txn.id, action, takenAt, predProb, recommendation.expectedValue,
        sim.recovered ? 'recovered' : 'failed', sim.recovered ? txn.amount : 0, takenAt, 'Batch recovery sweep');
    details.push({ caseId: txn.id, action, outcome: sim.recovered ? 'recovered' : 'failed', amount: txn.amount });
  }

  res.json({
    attempted: entries.length, recovered, failed,
    recoveredValue: Math.round(recoveredValue * 100) / 100,
    details
  });
});

app.get('/api/investigate', async (req, res) => {
  const investigation = investigate(db, model);
  if (req.query.llm === '1' && llmConfigured()) {
    const narrative = await llmNarrative(investigation);
    if (narrative) investigation.llmNarrative = narrative;
  }
  investigation.llmAvailable = llmConfigured();
  res.json(investigation);
});

app.get('/api/settings', (req, res) => {
  res.json({
    model: {
      type: 'Logistic regression (per-action, gradient descent)',
      features: model.featureKeys.length,
      trainingRows: model.metrics.n,
      logLoss: Math.round(model.metrics.logLoss * 10000) / 10000,
      auc: Math.round(model.metrics.auc * 1000) / 1000,
      trainedAt: fs.statSync(MODEL_PATH).mtime.toISOString()
    },
    llm: {
      configured: llmConfigured(),
      envVar: 'RRAI_LLM_API_KEY',
      baseUrlEnv: 'RRAI_LLM_BASE_URL',
      modelEnv: 'RRAI_LLM_MODEL'
    },
    actions: Object.entries(ACTION_META).map(([k, v]) => ({ key: k, ...v }))
  });
});

// ---- live ops -------------------------------------------------------------
app.get('/api/live/status', (req, res) => {
  res.json(live.status());
});

app.post('/api/live/start', (req, res) => {
  live.start();
  res.json(live.status());
});

app.post('/api/live/stop', (req, res) => {
  live.stop();
  res.json(live.status());
});

app.get('/api/live/stream', (req, res) => {
  live.handler(req, res);
});

// Serve the built SPA (if present) so one process runs the whole app.
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(path.join(CLIENT_DIST, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Revenue Rescue AI API listening on http://localhost:${PORT}`);
  console.log(`Model AUC: ${model.metrics.auc.toFixed(3)} on ${model.metrics.n} rows | LLM enhancement: ${llmConfigured() ? 'ON' : 'off'}`);
});
