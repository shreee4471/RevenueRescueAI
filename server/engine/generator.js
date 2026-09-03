// Deterministic RNG so every dataset is reproducible and the trained model
// can be validated against the same latent patterns on every run.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Box-Muller normal
function gauss(rand) {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function pickWeighted(rand, entries) {
  // entries: [ [value, weight], ... ]
  const total = entries.reduce((s, e) => s + e[1], 0);
  let r = rand() * total;
  for (const [value, weight] of entries) {
    r -= weight;
    if (r <= 0) return value;
  }
  return entries[entries.length - 1][0];
}

function isoDaysAgo(now, days, hour) {
  const d = new Date(now - days * 86400000);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function isoHoursAgo(now, hours) {
  return new Date(now - hours * 3600000).toISOString();
}

function daysBetween(isoA, isoB) {
  return Math.abs(new Date(isoB) - new Date(isoA)) / 86400000;
}

const FIRST = ['Ava', 'Liam', 'Noah', 'Emma', 'Olivia', 'Mia', 'Sophia', 'Ethan', 'Lucas', 'Aiden',
  'Isabella', 'Harper', 'Evelyn', 'James', 'Benjamin', 'Henry', 'Theodore', 'Nora', 'Luna', 'Elena',
  'Mateo', 'Sofia', 'Daniel', 'Yuki', 'Kenji', 'Aiko', 'Wei', 'Lin', 'Priya', 'Arjun', 'Rahul',
  'Fatima', 'Omar', 'Layla', 'Hassan', 'Ingrid', 'Lars', 'Freya', 'Marco', 'Giulia', 'Chloe',
  'Gabriel', 'Camille', 'Louis', 'Amelie', 'Hugo', 'Sanne', 'Daan', 'Nadia', 'Kofi'];
const LAST = ['Nguyen', 'Silva', 'Kowalski', 'Okafor', 'Marino', 'Vasquez', 'Kim', 'Chen', 'Patel',
  'Novak', 'Weber', 'Rossi', 'Lefevre', 'Hansen', 'Berg', 'Costa', 'Dubois', 'Haddad', 'Tanaka',
  'Sato', 'Yamamoto', 'Wang', 'Li', 'Sharma', 'Iyer', 'Ali', 'Rahman', 'Larsen', 'Nilsson',
  'Moreau', 'Fischer', 'Keller', 'Conti', 'Ricci', 'Dupont', 'Mercier', 'Ivanov', 'Petrov',
  'Kaur', 'Singh', 'Mensah', 'Osei', 'Adeyemi', 'Torres', 'Flores', 'Rios', 'Mora'];
const SEGMENTS = [
  ['subscription', 0.42], ['ecommerce', 0.28], ['saas-trial', 0.18], ['retail', 0.12]
];
const COUNTRIES = [
  ['US', 0.45], ['DE', 0.1], ['GB', 0.1], ['IN', 0.08], ['BR', 0.07],
  ['JP', 0.05], ['FR', 0.05], ['NL', 0.04], ['CA', 0.03], ['SE', 0.03]
];
const GATEWAYS = [['northpay', 0.4], ['meridian', 0.35], ['globalbridge', 0.25]];

export function generateDataset({ totalTransactions = 5200, now = Date.now(), seed = 20260903 } = {}) {
  const rand = mulberry32(seed);

  // --- customers -----------------------------------------------------------
  const customerCount = Math.round(totalTransactions / 2.4);
  const customers = [];
  for (let i = 1; i <= customerCount; i++) {
    const segment = pickWeighted(rand, SEGMENTS);
    const country = pickWeighted(rand, COUNTRIES);
    const tenureDays = Math.round(30 + rand() * 1600);
    const base = segment === 'subscription' ? 180 : segment === 'saas-trial' ? 60 : segment === 'ecommerce' ? 120 : 70;
    customers.push({
      id: i,
      name: `${FIRST[Math.floor(rand() * FIRST.length)]} ${LAST[Math.floor(rand() * LAST.length)]}`,
      email: `user${i}@${['example.com', 'acme.io', 'mailbox.net', 'corp.co'][Math.floor(rand() * 4)]}`,
      country,
      segment,
      customer_since: isoDaysAgo(now, tenureDays, 10),
      lifetime_value: Math.round(base * (0.4 + rand() * 2.2) * 100) / 100,
      prior_failures: Math.floor(rand() * 4),
      prior_recoveries: Math.floor(rand() * 3),
      payment_methods: Math.min(3, 1 + Math.floor(rand() * 2.2)),
      churned: 0
    });
  }

  // Latent recovery propensities used to generate both historical outcomes
  // (training data) and open-case ground truth (evaluation data).
  function latentRecoveryLogit(txn, cust, attempt) {
    const f = [];
    f.retryCountPenalty = -0.55 * attempt;                               // retry fatigue
    f.amountSensitivity = -Math.log10(txn.amount / 25 + 1) * 0.7;        // larger txns harder
    const hs = Math.log1p(txn.hours_since_failure);
    f.freshness = attempt === 0 ? 1.15 * (hs / (1 + hs)) : 0.25 * (hs / (1 + hs));
    f.subscriberTrust = cust.segment === 'subscription' ? 0.55 : cust.segment === 'saas-trial' ? -0.25 : 0;
    f.priorRecoveryHabit = 0.5 * cust.prior_recoveries - 0.22 * cust.prior_failures;
    f.methodsOnFile = 0.35 * (cust.payment_methods - 1);
    const hour = new Date(txn.created_at).getUTCHours();
    f.nightEffect = hour >= 1 && hour <= 5 ? -0.85 : 0;                  // nocturnal decline cluster
    f.ltvLoyalty = Math.log1p(cust.lifetime_value / 100) * 0.2;
    const monthsToExpiry = ((txn.card_expiry_year - 2026) * 12 + (txn.card_expiry_month - 9));
    f.cardFresh = txn.card_expiry_year ? Math.max(-0.9, 0.03 * monthsToExpiry) : 0;
    f.cardExpiryCliff = txn.card_expiry_year && monthsToExpiry <= 1 ? -0.75 : 0;
    if (txn.failure_code === 'insufficient_funds') f.insufficient = 0.35;       // payroll timing: often recoverable
    if (txn.failure_code === 'card_expired') f.cardExpired = -1.15;             // needs new card: hard
    if (txn.failure_code === 'auth_declined') f.authDeclined = -0.4;
    if (txn.failure_code === 'gateway_timeout') f.gatewayTimeout = 0.55;        // transient: retry-friendly
    if (txn.failure_code === 'three_ds_failed') f.threeDS = -0.25;
    if (txn.failure_code === 'fraud_block') f.fraudBlock = -1.4;
    if (txn.type === 'checkout') f.checkoutIntent = 0.3 + 0.08 * (txn.session_depth || 0) - (txn.device_type === 'mobile' ? 0.35 : 0);
    const sum = Object.values(f).reduce((s, v) => s + v, 0);
    return { logit: sum + 0.35, features: f };
  }

  const sigmoid = (z) => 1 / (1 + Math.exp(-z));

  // --- transactions --------------------------------------------------------
  const TXN_TYPES = [
    ['subscription_renewal', 0.38], ['one_time', 0.24], ['installment', 0.16], ['checkout', 0.22]
  ];
  const FAILURE_CODES = [
    ['insufficient_funds', 0.26], ['card_expired', 0.2], ['auth_declined', 0.18],
    ['gateway_timeout', 0.14], ['three_ds_failed', 0.12], ['fraud_block', 0.06],
    ['no_method_on_file', 0.04]
  ];

  const transactions = [];
  const historicalActions = [];

  // ~65% of rows are historical: the business already attempted some action and
  // observed an outcome. These train the model.
  const nHistorical = Math.round(totalTransactions * 0.65);
  // ~35% are open cases: unresolved leakage the user will work in the app.
  const nOpen = totalTransactions - nHistorical;

  const BASE_INTERCEPT = 0.0;
  let cidSeq = 0;
  for (let i = 1; i <= totalTransactions; i++) {
    const cust = customers[Math.floor(rand() * customers.length)];
    const type = pickWeighted(rand, TXN_TYPES);
    const daysAgo = Math.round(rand() * 89) + 1;                     // last 90 days
    const hour = pickWeighted(rand, [[0, .3], [1, .3], [2, .3], [3, .3], [4, .3], [5, .3], [6, .6], [7, 1], [8, 1.4], [9, 1.5], [10, 1.6], [11, 1.6], [12, 1.5], [13, 1.5], [14, 1.6], [15, 1.6], [16, 1.4], [17, 1.4], [18, 1.3], [19, 1.2], [20, 1.1], [21, .9], [22, .7], [23, .5]].map(([h, w]) => [h, w]));
    const created_at = isoDaysAgo(now, daysAgo, hour);

    const amountBase = type === 'subscription_renewal' ? 15 + rand() * 85
      : type === 'installment' ? 40 + rand() * 260
      : type === 'checkout' ? 25 + rand() * 320
      : 12 + rand() * 480;
    const amount = Math.round(amountBase * 100) / 100;

    const gateway = pickWeighted(rand, GATEWAYS);
    const device = pickWeighted(rand, [['mobile', 0.48], ['desktop', 0.42], ['tablet', 0.1]]);

    const isCheckout = type === 'checkout';
    const failure_code = isCheckout ? null : pickWeighted(rand, FAILURE_CODES);
    let status = isCheckout ? 'abandoned' : 'failed';
    let hours_since_failure = Math.round(rand() * 24 + rand() * 400);  // 0–424h

    let card_expiry_year = null, card_expiry_month = null, card_last4 = null;
    if (!isCheckout || rand() < 0.7) {
      card_last4 = String(1000 + Math.floor(rand() * 9000));
      // expiry between 1 month ago and 4 years out; ~8% land on the near-expiry cliff
      const nearExpiry = rand() < 0.08;
      const expMonths = nearExpiry ? Math.floor(rand() * 2) : 2 + Math.floor(rand() * 46);
      const absMonth = 9 + expMonths - 1; // from 2026-09 (current month)
      card_expiry_month = (absMonth % 12) + 1;
      card_expiry_year = 2026 + Math.floor(absMonth / 12);
    }

    const txn = {
      id: i,
      customer_id: cust.id,
      type,
      status,
      amount,
      currency: 'USD',
      created_at,
      failure_code,
      failure_stage: isCheckout ? 'checkout' : (failure_code === 'gateway_timeout' ? 'gateway' : failure_code === 'fraud_block' ? 'fraud' : 'payment'),
      gateway,
      card_last4,
      card_expiry_month,
      card_expiry_year,
      attempt_count: 0,
      last_attempt_at: null,
      next_retry_scheduled_at: null,
      hours_since_failure,
      session_depth: isCheckout ? Math.floor(2 + rand() * 9) : null,
      cart_items: isCheckout ? Math.floor(1 + rand() * 6) : null,
      discount_code: isCheckout && rand() < 0.25 ? `SAVE${Math.floor(rand() * 20 + 5)}` : null,
      device_type: device,
      events_snapshot: JSON.stringify({
        emails_opened_30d: Math.floor(rand() * 12),
        support_tickets_90d: Math.floor(rand() * 3),
        logins_30d: Math.floor(rand() * 20),
        subscription_renewals_90d: cust.segment === 'subscription' ? Math.floor(rand() * 4) : 0
      })
    };

    if (i <= nHistorical) {
      // Historical: simulate 0-3 prior retry attempts with observed outcomes.
      const attempts = Math.floor(rand() * 3.2);    // 0,1,2,3
      let recovered = false;
      let attempt_count = 0;
      for (let a = 0; a <= attempts; a++) {
        const { logit } = latentRecoveryLogit(txn, cust, a);
        const p = sigmoid(logit + BASE_INTERCEPT);
        attempt_count = a + 1;
        if (rand() < p) { recovered = true; break; }
      }
      txn.attempt_count = attempt_count;
      txn.last_attempt_at = isoHoursAgo(now, Math.max(1, hours_since_failure - a0(attempts)));
      if (recovered) {
        txn.status = isCheckout ? 'converted_abandoned' : 'recovered';
        historicalActions.push({ txn, recovered: true });
      } else {
        historicalActions.push({ txn, recovered: false });
      }
      if (cust.segment === 'subscription' && !recovered && rand() < 0.18) {
        cust.churned = 1;   // unresolved failures sometimes cost the customer entirely
      }
    }

    transactions.push(txn);
  }

  function a0(n) { return n * 24; }

  // Rejection sampling for open cases: reject if the latent model would
  // already have recovered them with no action (keeps open cases plausible).
  const open = transactions.filter(t => t.status === 'failed' || t.status === 'abandoned');

  return { customers, transactions, open, historicalActions };
}

// Ground-truth simulator shared by seeding and action simulation: given a case
// and an action, draw the outcome from the SAME latent distribution the model
// must learn from historical data.
export function simulateOutcome(txn, cust, action, rand) {
  const attempt = txn.attempt_count || 0;
  const { logit, features } = latentRecoveryLogitFor(txn, cust, attempt, action);
  const p = 1 / (1 + Math.exp(-logit));
  const recovered = rand() < p;
  return { recovered, probability: p, features };
}

export function latentRecoveryLogitFor(txn, cust, attempt, action) {
  const f = [];
  f.retryCountPenalty = -0.55 * attempt;
  f.amountSensitivity = -Math.log10((txn.amount || 25) / 25 + 1) * 0.7;
  const hs = Math.log1p(txn.hours_since_failure || 0);
  f.freshness = attempt === 0 ? 1.15 * (hs / (1 + hs)) : 0.25 * (hs / (1 + hs));
  f.subscriberTrust = cust.segment === 'subscription' ? 0.55 : cust.segment === 'saas-trial' ? -0.25 : 0;
  f.priorRecoveryHabit = 0.5 * (cust.prior_recoveries ?? 0) - 0.22 * (cust.prior_failures ?? 0);
  f.methodsOnFile = 0.35 * ((cust.payment_methods ?? 1) - 1);
  const hour = new Date(txn.created_at).getUTCHours();
  f.nightEffect = hour >= 1 && hour <= 5 ? -0.85 : 0;
  f.ltvLoyalty = Math.log1p((cust.lifetime_value ?? 0) / 100) * 0.2;
  const monthsToExpiry = ((txn.card_expiry_year ?? 2029) - 2026) * 12 + ((txn.card_expiry_month ?? 12) - 9);
  f.cardFresh = txn.card_expiry_year ? Math.max(-0.9, 0.03 * monthsToExpiry) : 0;
  f.cardExpiryCliff = txn.card_expiry_year && monthsToExpiry <= 1 ? -0.75 : 0;
  const code = txn.failure_code;
  if (code === 'insufficient_funds') f.insufficient = 0.35;
  if (code === 'card_expired') f.cardExpired = -1.15;
  if (code === 'auth_declined') f.authDeclined = -0.4;
  if (code === 'gateway_timeout') f.gatewayTimeout = 0.55;
  if (code === 'three_ds_failed') f.threeDS = -0.25;
  if (code === 'fraud_block') f.fraudBlock = -1.4;
  if (code === 'no_method_on_file') f.noMethod = -0.6;
  if (txn.type === 'checkout') f.checkoutIntent = 0.3 + 0.08 * (txn.session_depth || 0) - (txn.device_type === 'mobile' ? 0.35 : 0);

  // action modifiers — the treatment effect the model learns per action
  let actionMod = 0;
  if (action === 'retry_now') actionMod = code === 'gateway_timeout' ? 0.9 : 0.15;
  if (action === 'send_reminder') actionMod = code === 'insufficient_funds' ? 0.85 : 0.35;
  if (action === 'alt_method_prompt') actionMod = code === 'card_expired' || code === 'no_method_on_file' ? 1.1 : 0.1;
  if (action === 'delay_retry') actionMod = code === 'insufficient_funds' ? 0.55 : 0.05;  // waiting helps funds arrive
  if (action === 'dunning_escalate') actionMod = 0.45;
  if (action === 'no_action') actionMod = -0.2;

  const sum = Object.values(f).reduce((s, v) => s + v, 0);
  return { logit: sum + 0.35 + actionMod, features: f };
}

// Generates and inserts one fresh incident (live mode). Non-deterministic by
// design: live traffic is the present, not history.
export function generateLiveIncident(db, cust) {
  const rand = Math.random;
  const type = pickWeighted(rand, [['subscription_renewal', 0.35], ['one_time', 0.25], ['installment', 0.15], ['checkout', 0.25]]);
  const amountBase = type === 'subscription_renewal' ? 15 + rand() * 85
    : type === 'installment' ? 40 + rand() * 260
    : type === 'checkout' ? 25 + rand() * 320
    : 12 + rand() * 480;
  const amount = Math.round(amountBase * 100) / 100;
  const gateway = pickWeighted(rand, GATEWAYS);
  const device = pickWeighted(rand, [['mobile', 0.48], ['desktop', 0.42], ['tablet', 0.10]]);
  const isCheckout = type === 'checkout';
  const FAILURE_CODES = [
    ['insufficient_funds', 0.26], ['card_expired', 0.20], ['auth_declined', 0.18],
    ['gateway_timeout', 0.14], ['three_ds_failed', 0.12], ['fraud_block', 0.06],
    ['no_method_on_file', 0.04]
  ];
  const failure_code = isCheckout ? null : pickWeighted(rand, FAILURE_CODES);
  const now = new Date();

  let card_expiry_year = null, card_expiry_month = null, card_last4 = null;
  if (!isCheckout || rand() < 0.7) {
    card_last4 = String(1000 + Math.floor(rand() * 9000));
    const nearExpiry = rand() < 0.08;
    const expMonths = nearExpiry ? Math.floor(rand() * 2) : 2 + Math.floor(rand() * 46);
    const absMonth = 9 + expMonths - 1;
    card_expiry_month = (absMonth % 12) + 1;
    card_expiry_year = 2026 + Math.floor(absMonth / 12);
  }

  const txn = {
    customer_id: cust.id,
    type,
    status: isCheckout ? 'abandoned' : 'failed',
    amount,
    currency: 'USD',
    created_at: now.toISOString(),
    failure_code,
    failure_stage: isCheckout ? 'checkout' : (failure_code === 'gateway_timeout' ? 'gateway' : failure_code === 'fraud_block' ? 'fraud' : 'payment'),
    gateway,
    card_last4,
    card_expiry_month,
    card_expiry_year,
    attempt_count: 0,
    last_attempt_at: null,
    next_retry_scheduled_at: null,
    hours_since_failure: 0,
    session_depth: isCheckout ? Math.floor(2 + rand() * 9) : null,
    cart_items: isCheckout ? Math.floor(1 + rand() * 6) : null,
    discount_code: isCheckout && rand() < 0.25 ? `SAVE${Math.floor(rand() * 20 + 5)}` : null,
    device_type: device,
    events_snapshot: JSON.stringify({
      emails_opened_30d: Math.floor(rand() * 12),
      support_tickets_90d: Math.floor(rand() * 3),
      logins_30d: Math.floor(rand() * 20),
      subscription_renewals_90d: cust.segment === 'subscription' ? Math.floor(rand() * 4) : 0
    }),
    source: 'live'
  };

  const info = db.prepare(`INSERT INTO transactions
    (customer_id, type, status, amount, currency, created_at, failure_code, failure_stage,
     gateway, card_last4, card_expiry_month, card_expiry_year, attempt_count, last_attempt_at,
     next_retry_scheduled_at, hours_since_failure, session_depth, cart_items, discount_code,
     device_type, events_snapshot, source)
    VALUES (@customer_id, @type, @status, @amount, @currency, @created_at, @failure_code, @failure_stage,
     @gateway, @card_last4, @card_expiry_month, @card_expiry_year, @attempt_count, @last_attempt_at,
     @next_retry_scheduled_at, @hours_since_failure, @session_depth, @cart_items, @discount_code,
     @device_type, @events_snapshot, @source)`).run(txn);
  return { ...txn, id: Number(info.lastInsertRowid) };
}

// Wrapper for seeding only: expose the same generator function used above.
export { generateDataset as default };
