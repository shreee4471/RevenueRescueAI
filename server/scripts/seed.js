// Seeds SQLite with a reproducible 90-day transaction corpus.
import fs from 'node:fs';
import { openDb, DB_PATH } from '../db.js';
import { generateDataset } from '../engine/generator.js';

const TOTAL = 5200;

console.log('Generating dataset...');
const { customers, transactions } = generateDataset({ totalTransactions: TOTAL });

if (fs.existsSync(DB_PATH)) {
  fs.rmSync(DB_PATH);
  console.log('Removed existing database.');
}
const db = openDb();

const insCust = db.prepare(`INSERT INTO customers
  (id, name, email, country, segment, customer_since, lifetime_value, prior_failures, prior_recoveries, payment_methods, churned)
  VALUES (@id, @name, @email, @country, @segment, @customer_since, @lifetime_value, @prior_failures, @prior_recoveries, @payment_methods, @churned)`);

const insTxn = db.prepare(`INSERT INTO transactions
  (id, customer_id, type, status, amount, currency, created_at, failure_code, failure_stage,
   gateway, card_last4, card_expiry_month, card_expiry_year, attempt_count, last_attempt_at,
   next_retry_scheduled_at, hours_since_failure, session_depth, cart_items, discount_code,
   device_type, events_snapshot)
  VALUES (@id, @customer_id, @type, @status, @amount, @currency, @created_at, @failure_code, @failure_stage,
   @gateway, @card_last4, @card_expiry_month, @card_expiry_year, @attempt_count, @last_attempt_at,
   @next_retry_scheduled_at, @hours_since_failure, @session_depth, @cart_items, @discount_code,
   @device_type, @events_snapshot)`);

db.exec('BEGIN');
for (const c of customers) insCust.run(c);
for (const t of transactions) insTxn.run(t);
db.exec('COMMIT');

const open = transactions.filter(t => t.status === 'failed' || t.status === 'abandoned');
const openValue = open.reduce((s, t) => s + t.amount, 0);
console.log(`Seeded ${customers.length} customers, ${transactions.length} transactions.`);
console.log(`Open leakage: ${open.length} cases, $${Math.round(openValue).toLocaleString('en-US')}`);
console.log(`Database: ${DB_PATH}`);
db.close();
