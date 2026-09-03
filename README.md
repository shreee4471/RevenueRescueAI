# Revenue Rescue AI

An AI-powered revenue recovery system. Instead of just telling you a payment failed, Revenue Rescue AI shows **where revenue is leaking, why it was lost, whether it can be recovered, how much is recoverable, and what to do about it** — prioritized by expected financial impact.

## What it does

- **Detects leakage** across failed payments, recurring renewal failures, and abandoned checkouts (90-day corpus, ~5,200 transactions, ~$346K open leakage).
- **Diagnoses root causes** with a transparent rule engine: expired cards, insufficient-funds timing, nocturnal decline windows, retry fatigue, gateway timeouts, fraud blocks, mobile checkout friction, and more.
- **Predicts recovery probability** with a real machine-learning model: per-action logistic regression trained from scratch (gradient descent, L2 regularization) on historical retry outcomes. Current model: **AUC 0.951** on 5,200 labeled outcomes.
- **Recommends the best action** for each case by expected value — `P(recovery | action) × amount − action cost` — across retry now, payment reminder, alternate-method prompt, delayed retry, dunning escalation, or no action.
- **Explains every score**: case pages show signed per-feature contributions (SHAP-style driver bars) and evidence-backed diagnosis narratives.
- **Live incident feed with autopilot**: press *Go live* and streaming payment failures are triaged by the trained model in real time — recovered amounts flash on screen, scheduled retries land at 09:00 customer-local time (SSE stream, no polling).
- **Cost-of-inaction ticker**: the dashboard quantifies how much recoverable revenue decays away per hour, derived from the abandonment-decay curve.
- **Smart retry timing**: "delay retry" schedules at 09:00 in the customer's local timezone — the nocturnal-decline finding productized into a feature.
- **AI Investigator** mines aggregate patterns — nocturnal decline clusters, retry-fatigue curves, card-expiry cliffs, gateway scoreboards, abandonment decay, amount sensitivity, hidden churn cost — each with supporting evidence and inline charts. Optionally composes an executive brief via any OpenAI-compatible LLM.
- **Plain-English view**: a persisted sidebar toggle translates all ML jargon for non-technical buyers (AUC → "Prediction accuracy: High", P(recovery) → "Recovery odds") while keeping the full technical detail one click away.
- **Works the queue**: take actions on cases (outcomes are simulated from the model's calibrated probabilities) or run batch sweeps on the top-N EV cases and watch recovered revenue climb on the dashboard.

## Architecture

```
├── server/                  Node.js 24 + Express + node:sqlite (zero native deps)
│   ├── db.js                SQLite schema & connection
│   ├── index.js             REST API + static SPA serving
│   ├── engine/
│   │   ├── generator.js     Seeded synthetic corpus with latent recovery patterns
│   │   ├── features.js      Shared feature extraction (12 numeric + 22 binary)
│   │   ├── model.js         Logistic regression training & per-action scoring
│   │   ├── diagnosis.js     Root-cause rule engine
│   │   ├── recommend.js     Expected-value recommender & queue ranking
│   │   ├── investigator.js  Pattern mining (9 finding types + charts)
│   │   └── llm.js           Optional OpenAI-compatible narrative layer
│   └── scripts/             seed.js · train.js · verify.js (e2e suite)
├── client/                  React 19 + Vite + Recharts, dark fintech theme
│   └── src/pages/           Dashboard · Queue · Case Explorer · Case Detail · Investigator · Settings
└── data/                    revenue.db + model.json (generated, gitignored)
```

## Quick start

**No command line needed (Windows):** double-click **`Start RevenueRescueAI.bat`** (or the *"Revenue Rescue AI"* desktop shortcut). It self-heals the first run — installs dependencies, builds the client, generates data, trains the model — then starts the app and opens your browser. Keep its window open while using the app; close it (or run `Stop RevenueRescueAI.bat`) to quit. `Reset Demo Data.bat` regenerates a fresh corpus + model.

**From the command line:**

```bash
npm run install:all   # install server + client deps
npm run seed          # generate the 90-day transaction corpus
npm run train         # train the per-action recovery models
npm run build         # build the React client
npm run api           # serve app + API on http://localhost:4000
```

Or `npm start` to seed + train + serve in one go.

**Development mode** (hot reload): `npm run api` in one terminal, `npm --prefix client run dev` in another (Vite proxies `/api` to :4000).

## The ML model — genuinely real

Every open case is scored by six independent logistic models (one per action). Training data is the historical corpus where each row carries the action applied and its observed outcome. Features include retry count, amount, hours since failure, failure code, card expiry proximity, attempt hour (night windows), customer segment, engagement events, and payment-method breadth — 34 features, standardized.

The synthetic corpus is generated with latent recovery patterns (retry fatigue, card-expiry cliffs, nocturnal declines, insufficient-funds timing effects), so the model must genuinely learn structure to score well — and does (AUC 0.951). Action outcomes in the app are simulated from the same latent process, so the model's calibration is honest: when it says 60%, cases recover ~60% of the time.

## Optional LLM enhancement

The investigator is fully statistical. To add an LLM-composed executive brief:

```bash
RRAI_LLM_API_KEY=sk-...        # any OpenAI-compatible key
RRAI_LLM_BASE_URL=https://api.openai.com/v1
RRAI_LLM_MODEL=gpt-4o-mini
```

A "Generate LLM executive brief" button then appears on the Investigator page.

## API overview

| Endpoint | Purpose |
|---|---|
| `GET /api/summary` | KPIs, 90-day trend, leakage breakdown, top queue, inaction rate |
| `GET /api/queue?limit=N` | EV-ranked recovery queue |
| `GET /api/cases?status&type&code&q&page` | Filterable case explorer |
| `GET /api/cases/:id` | Full case: diagnosis, action options, drivers, history |
| `POST /api/cases/:id/actions` | Take an action (simulated outcome; delay_retry → 09:00 local) |
| `POST /api/queue/batch` | Sweep top-N cases with recommended actions |
| `GET /api/investigate` | Pattern-mined findings (+ `?llm=1` narrative) |
| `GET /api/settings` | Model card, action catalog, LLM config |
| `GET/POST /api/live/*` | Live feed control (`status`, `start`, `stop`) + SSE `stream` |

Run `npm run verify` for the 39-check end-to-end suite.

## Data note

The corpus is synthetic (seeded, reproducible — see `generator.js`). To run against real payment data, replace `scripts/seed.js` with an importer mapping your schema to the `transactions`/`customers` tables and re-run `npm run train`.
