// Live-ops engine: generates streaming incidents, auto-triages them with the
// trained model, and schedules smart retries at 09:00 customer-local time.
import { generateLiveIncident } from './generator.js';
import { recommend } from './recommend.js';
import { simulateOutcome } from './generator.js';
import { ACTION_META } from './features.js';

// Country -> UTC offset (approx, standard time). Good enough for scheduling.
const TZ = { US: -5, CA: -5, GB: 0, DE: 1, FR: 1, NL: 1, SE: 1, IN: 5.5, JP: 9, BR: -3 };

export function nextNineAmLocal(country, from = new Date()) {
  const offset = TZ[country] ?? 0;
  // 09:00 local expressed in UTC
  const utcHour = 9 - offset;
  const d = new Date(from);
  d.setUTCHours(Math.floor(utcHour), Math.round((utcHour % 1) * 60), 0, 0);
  if (d <= from) d.setUTCDate(d.getUTCDate() + 1);
  return d;
}

export class LiveEngine {
  constructor(db, model) {
    this.db = db;
    this.model = model;
    this.enabled = false;
    this.customers = null;
    this.listeners = new Set();
    this.timer = null;
    this.since = new Date();
    this.stats = { incidents: 0, autoActions: 0, recovered: 0, recoveredValue: 0 };
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(event) { for (const fn of this.listeners) { try { fn(event); } catch { /* listener died */ } } }

  start() {
    if (this.enabled) return;
    this.enabled = true;
    this.customers = this.db.prepare('SELECT * FROM customers').all();
    this.timer = setInterval(() => this.tick(), 2200);
  }

  stop() {
    this.enabled = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  getCust(id) { return this.customers?.find(c => c.id === id); }

  tick() {
    const cust = this.customers[Math.floor(Math.random() * this.customers.length)];
    const txn = generateLiveIncident(this.db, cust);
    this.stats.incidents++;
    this.emit({ type: 'incident', txn, cust: { id: cust.id, name: cust.name, segment: cust.segment, country: cust.country } });

    // Autopilot: model decides within 1s. Small cases resolve immediately;
    // everything else is triaged into the queue.
    setTimeout(() => this.autopilot(txn, cust), 600 + Math.random() * 800);
  }

  autopilot(txn, cust) {
    if (!this.enabled) return;
    const rec = recommend(this.model, txn, cust);

    if (rec.recommendedAction === 'no_action') {
      this.db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, note)
        VALUES (?,?,?,?,?,?,?)`)
        .run(txn.id, 'no_action', new Date().toISOString(), 0, 0, 'skipped', 'Live autopilot: not worth acting');
      this.emit({ type: 'triage', txnId: txn.id, action: 'no_action', note: 'Skipped — low recovery odds', rec });
      return;
    }

    const action = rec.recommendedAction;
    const takenAt = new Date().toISOString();

    if (action === 'delay_retry') {
      // Smart timing: retry lands at 09:00 in the customer's local morning.
      const scheduledAt = nextNineAmLocal(cust.country);
      this.db.prepare(`UPDATE transactions SET next_retry_scheduled_at = ?, attempt_count = attempt_count + 1, last_attempt_at = ? WHERE id = ?`)
        .run(scheduledAt.toISOString(), takenAt, txn.id);
      const sim = simulateOutcome(txn, cust, action, Math.random);
      if (sim.recovered) {
        const status = txn.type === 'checkout' ? 'converted_abandoned' : 'recovered';
        this.db.prepare('UPDATE transactions SET status = ? WHERE id = ?').run(status, txn.id);
        this.stats.recovered++; this.stats.recoveredValue += txn.amount;
      }
      this.db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, outcome_amount, outcome_at, note)
        VALUES (?,?,?,?,?,?,?,?,?)`)
        .run(txn.id, action, takenAt, rec.recommendedProbability, rec.expectedValue,
          sim.recovered ? 'recovered' : 'failed', sim.recovered ? txn.amount : 0, takenAt,
          `Live autopilot: scheduled for 09:00 customer-local (${cust.country})`);
      this.stats.autoActions++;
      this.emit({
        type: 'action', txnId: txn.id, action, recovered: sim.recovered, amount: txn.amount,
        note: `Scheduled at 09:00 ${cust.country} local time`, rec
      });
      if (sim.recovered) this.emit({ type: 'recovered', txnId: txn.id, amount: txn.amount, action });
      return;
    }

    const sim = simulateOutcome(txn, cust, action, Math.random);
    this.db.prepare(`UPDATE transactions SET attempt_count = attempt_count + 1, last_attempt_at = ? WHERE id = ?`).run(takenAt, txn.id);
    if (sim.recovered) {
      const status = txn.type === 'checkout' ? 'converted_abandoned' : 'recovered';
      this.db.prepare('UPDATE transactions SET status = ? WHERE id = ?').run(status, txn.id);
      this.stats.recovered++; this.stats.recoveredValue += txn.amount;
    }
    this.db.prepare(`INSERT INTO actions (transaction_id, action, taken_at, predicted_recovery_prob, estimated_value, outcome, outcome_amount, outcome_at, note)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(txn.id, action, takenAt, rec.recommendedProbability, rec.expectedValue,
        sim.recovered ? 'recovered' : 'failed', sim.recovered ? txn.amount : 0, takenAt,
        'Live autopilot executed model recommendation');
    this.stats.autoActions++;
    this.emit({ type: 'action', txnId: txn.id, action, recovered: sim.recovered, amount: txn.amount, rec });
    if (sim.recovered) this.emit({ type: 'recovered', txnId: txn.id, amount: txn.amount, action });
  }

  // SSE stream for the frontend feed
  handler(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive'
    });
    res.write(`data: ${JSON.stringify({ type: 'hello', enabled: this.enabled, stats: this.stats })}\n\n`);

    const send = (event) => {
      try { res.write(`data: ${JSON.stringify(event)}\n\n`); } catch { /* dropped */ }
    };
    const off = this.on(send);
    const heartbeat = setInterval(() => {
      try { res.write(': hb\n\n'); } catch { /* dropped */ }
    }, 15000);

    req.on('close', () => { off(); clearInterval(heartbeat); });
  }

  status() {
    return {
      enabled: this.enabled,
      stats: this.stats,
      incidentsLastSession: this.db.prepare(
        `SELECT COUNT(*) n, COALESCE(SUM(amount),0) v FROM transactions WHERE source = 'live'`
      ).get()
    };
  }
}
