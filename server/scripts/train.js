// Trains the recovery model on historical outcomes and persists it to JSON.
import fs from 'node:fs';
import { openDb, MODEL_PATH } from '../db.js';
import { trainModel } from '../engine/model.js';

const db = openDb();

const rows = db.prepare(`
  SELECT t.*, c.name, c.segment, c.prior_failures, c.prior_recoveries,
         c.payment_methods, c.lifetime_value, c.customer_since
  FROM transactions t JOIN customers c ON c.id = t.customer_id
  WHERE t.status IN ('recovered', 'converted_abandoned', 'failed', 'abandoned')
`).all();

// Historical rows already carry the outcome of past actions. We approximate the
// action label from the failure type and attempt number — mirroring how a real
// dunning system logs which treatment was applied at each attempt.
function actionLabelFor(txn) {
  const code = txn.failure_code;
  if (txn.type === 'checkout') {
    // abandoned checkouts historically received a reminder email
    return txn.attempt_count === 0 ? 'send_reminder' : 'retry_now';
  }
  if (code === 'gateway_timeout') return 'retry_now';
  if (code === 'insufficient_funds') return txn.attempt_count >= 1 ? 'delay_retry' : 'retry_now';
  if (code === 'card_expired' || code === 'no_method_on_file') return txn.attempt_count >= 1 ? 'alt_method_prompt' : 'send_reminder';
  return txn.attempt_count >= 2 ? 'dunning_escalate' : 'send_reminder';
}

const trainingRows = rows.map(t => ({
  txn: t,
  cust: t,
  action: actionLabelFor(t),
  // historical outcome: recovered rows are positive; still-open rows are negative
  // (censored but informative — standard practice for this kind of queue model)
  outcome: t.status === 'recovered' || t.status === 'converted_abandoned' ? 1 : 0
}));

console.log(`Training on ${trainingRows.length} historical rows...`);
const model = trainModel(trainingRows);

console.log(`Log loss: ${model.metrics.logLoss.toFixed(4)}`);
console.log(`AUC: ${model.metrics.auc.toFixed(3)}`);
console.log(`Model saved: ${MODEL_PATH}`);

fs.writeFileSync(MODEL_PATH, JSON.stringify(model));
db.close();
