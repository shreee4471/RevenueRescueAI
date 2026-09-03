// Logistic regression trained from scratch with batch gradient descent.
// One model per action (treatment-effect aware): each historical attempt is
// labeled with the action taken, and we learn P(recovery | action, features).
import { extractFeatures, fitScaler, applyScaler, NUMERIC_FEATURES, BINARY_FEATURES, ACTIONS } from './features.js';

const FEATURE_KEYS = [...NUMERIC_FEATURES, ...BINARY_FEATURES];

function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }

export function buildTrainingRows(historicalRows) {
  // historicalRows: [{ txn, cust, action, outcome }]
  const raw = historicalRows.map(r => ({ x: extractFeatures(r.txn, r.cust), y: r.outcome ? 1 : 0, action: r.action }));
  const scaler = fitScaler(raw);
  const scaled = raw.map(r => ({ x: applyScaler(r.x, scaler), y: r.y, action: r.action }));
  return { scaler, rows: scaled };
}

export function trainModel(historicalRows, { epochs = 400, lr = 0.12, l2 = 0.004 } = {}) {
  const { scaler, rows } = buildTrainingRows(historicalRows);
  const weights = {};
  for (const a of ACTIONS) weights[a] = Object.fromEntries(FEATURE_KEYS.map(k => [k, 0]));
  const bias = Object.fromEntries(ACTIONS.map(a => [a, 0]));

  // one-hot action index for fast lookup
  const actionIndex = Object.fromEntries(ACTIONS.map((a, i) => [a, i]));
  const n = rows.length || 1;

  let lastLoss = Infinity;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const gradW = {}; const gradB = {};
    for (const a of ACTIONS) {
      gradW[a] = Object.fromEntries(FEATURE_KEYS.map(k => [k, 0]));
      gradB[a] = 0;
    }
    let loss = 0;
    for (const row of rows) {
      const w = weights[row.action];
      let z = bias[row.action];
      for (const k of FEATURE_KEYS) z += w[k] * row.x[k];
      const p = Math.min(1 - 1e-9, Math.max(1e-9, sigmoid(z)));
      loss += -(row.y * Math.log(p) + (1 - row.y) * Math.log(1 - p));
      const err = p - row.y;
      const gw = gradW[row.action];
      for (const k of FEATURE_KEYS) gw[k] += err * row.x[k];
      gradB[row.action] += err;
    }
    for (const a of ACTIONS) {
      const w = weights[a];
      for (const k of FEATURE_KEYS) {
        w[k] -= lr * (gradW[a][k] / n + l2 * w[k]);
      }
      bias[a] -= lr * (gradB[a] / n);
    }
    lastLoss = loss / n;
  }

  // AUC for honest model reporting
  const preds = rows.map(r => {
    const w = weights[r.action]; let z = bias[r.action];
    for (const k of FEATURE_KEYS) z += w[k] * r.x[k];
    return { p: sigmoid(z), y: r.y };
  });

  return { weights, bias, scaler, featureKeys: FEATURE_KEYS, metrics: { logLoss: lastLoss, auc: computeAUC(preds), n: rows.length } };
}

export function computeAUC(preds) {
  const pos = preds.filter(p => p.y === 1).map(p => p.p);
  const neg = preds.filter(p => p.y === 0).map(p => p.p);
  if (!pos.length || !neg.length) return 0.5;
  let wins = 0, ties = 0;
  for (const a of pos) for (const b of neg) {
    if (a > b) wins++;
    else if (a === b) ties++;
  }
  return (wins + 0.5 * ties) / (pos.length * neg.length);
}

// Score one case for every candidate action.
export function scoreCase(model, txn, cust) {
  const raw = extractFeatures(txn, cust);
  const x = applyScaler(raw, model.scaler);
  const results = {};
  for (const a of ACTIONS) {
    const w = model.weights[a];
    let z = model.bias[a];
    const contributions = {};
    for (const k of FEATURE_KEYS) {
      const c = w[k] * x[k];
      contributions[k] = c;
      z += c;
    }
    // clip extreme logits: a linear model extrapolates badly outside its
    // training distribution, and EV math breaks on p=0.9999 spam rows
    z = Math.max(-5.3, Math.min(5.3, z));
    const p = sigmoid(z);
    results[a] = { probability: p, logit: z, contributions };
  }
  return { features: raw, scaled: x, byAction: results };
}

export { sigmoid };
