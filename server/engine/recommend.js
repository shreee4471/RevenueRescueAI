// Recommender: converts per-action probabilities into an expected-value
// prioritized recommendation with SHAP-style contributions.
import { scoreCase } from './model.js';
import { ACTIONS, ACTION_META } from './features.js';
import { diagnose } from './diagnosis.js';

// Cost of taking an action (support burden, email fatigue, gateway fees).
export function recommend(model, txn, cust) {
  const scored = scoreCase(model, txn, cust);
  const diagnosis = diagnose(txn, cust);
  let best = null;
  const options = [];
  for (const a of ACTIONS) {
    if (a === 'no_action') continue;
    const { probability, contributions, logit } = scored.byAction[a];
    const ev = probability * txn.amount - ACTION_META[a].cost;
    const option = { action: a, probability, expectedValue: ev, logit, contributions };
    if (!best || ev > best.expectedValue) best = option;
    options.push(option);
  }
  options.sort((x, y) => y.expectedValue - x.expectedValue);
  const noActionEV = 0;
  const worthActing = best && best.expectedValue > noActionEV;
  const recommendedAction = worthActing ? best.action : 'no_action';
  const confidence = Math.abs(best ? best.expectedValue : 0) / Math.max(1, txn.amount);

  // Diagnosis-preferred actions get a gentle boost in the rationale (not in EV):
  const diagnosisAlignment = diagnosis.findings.flatMap(f => f.bestActions).includes(recommendedAction);

  return {
    recommendedAction,
    recommendedProbability: recommendedAction === 'no_action' ? scored.byAction.no_action.probability : best.probability,
    expectedValue: recommendedAction === 'no_action' ? 0 : best.expectedValue,
    confidence: Math.min(0.99, 0.35 + confidence),
    diagnosisAlignment,
    options,
    diagnosis
  };
}

// The ranked queue entry for a case.
export function queueEntry(model, txn, cust) {
  const rec = recommend(model, txn, cust);
  const top = rec.options[0];
  return {
    transactionId: txn.id,
    customerId: cust.id,
    customerName: cust.name,
    customerSegment: cust.segment,
    type: txn.type,
    status: txn.status,
    amount: txn.amount,
    failureCode: txn.failure_code,
    hoursSinceFailure: txn.hours_since_failure,
    attemptCount: txn.attempt_count,
    createdAt: txn.created_at,
    recommendedAction: rec.recommendedAction,
    probability: top ? top.probability : 0,
    expectedValue: rec.expectedValue,
    severity: rec.diagnosis.severity,
    primaryCause: rec.diagnosis.primaryCause
  };
}
