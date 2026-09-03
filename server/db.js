import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'revenue.db');
export const MODEL_PATH = path.join(DATA_DIR, 'model.json');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  country TEXT NOT NULL,
  segment TEXT NOT NULL,              -- 'subscription' | 'ecommerce' | 'saas-trial' | 'retail'
  customer_since TEXT NOT NULL,       -- ISO date
  lifetime_value REAL NOT NULL,       -- total historical revenue
  prior_failures INTEGER NOT NULL,    -- failed payments before the current incident
  prior_recoveries INTEGER NOT NULL,  -- previously recovered payments
  payment_methods INTEGER NOT NULL,   -- number of payment methods on file
  churned INTEGER NOT NULL DEFAULT 0  -- customer cancelled after incident
);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers(id),
  type TEXT NOT NULL,                 -- 'subscription_renewal' | 'one_time' | 'installment' | 'checkout'
  status TEXT NOT NULL,              -- 'failed' | 'recovered' | 'abandoned' | 'recovered_abandoned' | 'converted_abandoned'
  amount REAL NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL,           -- ISO datetime the transaction was attempted
  failure_code TEXT,                 -- 'insufficient_funds' | 'card_expired' | 'auth_declined' | 'gateway_timeout' | 'three_ds_failed' | 'fraud_block' | 'no_method_on_file' | null
  failure_stage TEXT,                -- 'payment' | 'authorization' | 'gateway' | 'fraud' | 'checkout' | null
  gateway TEXT,                      -- 'northpay' | 'meridian' | 'globalbridge'
  card_last4 TEXT,
  card_expiry_month INTEGER,
  card_expiry_year INTEGER,
  attempt_count INTEGER NOT NULL DEFAULT 1,   -- retries attempted so far
  last_attempt_at TEXT,
  next_retry_scheduled_at TEXT,
  hours_since_failure INTEGER NOT NULL,        -- hours elapsed since failure/abandonment
  session_depth INTEGER,                      -- checkout: pages viewed
  cart_items INTEGER,                          -- checkout: items in cart
  discount_code TEXT,
  device_type TEXT,                            -- 'mobile' | 'desktop' | 'tablet'
  events_snapshot TEXT,                        -- JSON: recent customer events
  source TEXT NOT NULL DEFAULT 'seed'          -- 'seed' | 'live'
);

CREATE TABLE IF NOT EXISTS actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  transaction_id INTEGER NOT NULL REFERENCES transactions(id),
  action TEXT NOT NULL,               -- 'retry_now' | 'send_reminder' | 'alt_method_prompt' | 'delay_retry' | 'no_action' | 'dunning_escalate'
  taken_at TEXT NOT NULL,
  predicted_recovery_prob REAL NOT NULL, -- model probability at time of action
  estimated_value REAL NOT NULL,      -- expected value at time of action
  outcome TEXT,                       -- 'recovered' | 'failed' | 'pending' | 'skipped'
  outcome_amount REAL,                -- actual money recovered if successful
  outcome_at TEXT,
  note TEXT
);

CREATE INDEX IF NOT EXISTS idx_txn_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_txn_customer ON transactions(customer_id);
CREATE INDEX IF NOT EXISTS idx_act_txn ON actions(transaction_id);
`;

export function openDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(SCHEMA);
  // migrate older databases created before the source column existed
  const cols = db.prepare('PRAGMA table_info(transactions)').all().map(c => c.name);
  if (!cols.includes('source')) {
    db.exec("ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT 'seed'");
  }
  return db;
}

export function dbExists() {
  return fs.existsSync(DB_PATH);
}
