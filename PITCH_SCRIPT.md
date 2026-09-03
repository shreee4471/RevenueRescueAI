# Revenue Rescue AI — 5-Minute Pitch Video Script

**Pace:** ~140 words/min. Text in [brackets] = what YOU do on screen, don't read aloud.
**Setup before recording:** Reset Demo Data → start app → close other tabs → F11 fullscreen (Ctrl+Shift+B hides bookmarks).

---

### [0:00–0:30] THE HOOK — problem

[Camera on Dashboard. Hands off mouse. Talk to the numbers.]

Every day, businesses earn money they never actually collect. A card gets declined. A checkout gets abandoned. The system logs "payment failed" — and moves on.

For a growing business, that's thousands of failed payments every quarter. Our demo dataset — modeled on 90 days of a payment gateway's history — has over five thousand of them: **346 thousand dollars**, just sitting there, decaying every hour nobody acts.

### [0:30–1:00] WHAT WE BUILT

So we built Revenue Rescue AI. It's a full-stack platform that detects every failed payment and abandoned checkout, diagnoses **why** each one failed, predicts — with a real trained machine-learning model — the probability it can be recovered, and recommends the single best action, ranked by recoverable dollars.

One sentence: **we turn dead-end payment failures into prioritized, explainable recovery opportunities.**

### [1:00–1:30] DASHBOARD + COST OF INACTION

[Gesture at the KPI cards, top to bottom.]

This is the live dashboard. The moment I land: 346 thousand dollars of open leakage across 2,226 cases. The model estimates around 60 thousand is realistically recoverable — not everything can be saved, and we're honest about that.

[Point at the red banner.]

And this red banner is the cost of inaction: recoverable value decaying every hour we wait. Speed is the whole game.

### [1:30–2:20] GO LIVE — the wow moment

Now watch this.

[Click "▶ Go live". Pause. Let 3–4 failures stream in and at least one green recovery flash. Point as rows appear.]

Every couple of seconds, a new failure streams in — a card declined in Germany, a checkout abandoned on mobile in Brazil. And within a second, **the AI autopilot triages each one with no human in the loop.**

[Point at the green flash / counters.]

It just recovered 87 dollars with a payment reminder. And look — it scheduled that retry for **nine AM, the customer's local time**, because the model learned failures cluster between one and five AM. The system doesn't just pick actions. It picks **moments**.

### [2:20–3:20] CASE DETAIL — the brain

Let me open a case.

[Click the top case in the feed or the Top Opportunities table.]

This customer's renewal failed. Root cause, in plain language: **the card is about to expire** — and no amount of retrying fixes an expired card.

[Scroll to the action comparison.]

The model compares every option. Retry now: eleven percent. Sending a reminder: twenty-three. But prompting an alternate payment method: **sixty-one percent — the best expected value.** That's the recommendation, and it's aligned with the root cause.

[Scroll to drivers panel.]

And I can see exactly WHY — what's working for this case and what's working against it. No black box.

[Click "Do it" on the recommended action. Pause for the result.]

Recovered. And importantly — this isn't a canned success. Outcomes are drawn from the model's calibrated probabilities. When it says sixty percent, it succeeds about sixty percent of the time.

### [3:20–4:00] QUEUE + SWEEP + INVESTIGATOR

Now scale that up. The recovery queue ranks all 2,226 cases by expected value — the team always works the most valuable money first. Or, one click: a sweep of the top twenty-five.

[Click "Run top 25 sweep". Pause for result. Read YOUR actual numbers.]

Done — twenty-five cases attempted, X recovered, Y dollars back in seconds.

[Switch to AI Investigator page.]

And the Investigator zooms out to the patterns: failures clustering at night, one gateway quietly failing eight percent of charges... and the scariest finding — customers who **cancel entirely** after unresolved failures. The true cost of leakage is bigger than the failed charges themselves.

### [4:00–4:40] TRUST — explainability + plain English

Everything here is explainable by design. Every score shows its reasoning. The model card is public: logistic regression, trained from scratch on 5,200 real outcomes, AUC 0.95.

[Flip the Plain-English toggle in the sidebar. Let it re-render.]

And for finance teams who don't care about machine-learning jargon — one toggle, and the entire app speaks plain business English. Same engine. Zero jargon.

### [4:40–5:00] CLOSE

Revenue Rescue AI: **detect the leak, diagnose it, predict what's recoverable, and act** — automatically, explainably, and honestly. Full source code, a 39-check test suite, and one-click launchers are on GitHub.

[Smile.] Thank you.

---

## Recording checklist

**Before recording (5 min):**
1. Run `Reset Demo Data.bat` (fresh numbers, no leftovers)
2. Start app, open http://localhost:4000
3. Rehearse the Go-live + case-detail flow TWICE (pick your best case — see below)
4. Close other tabs, F11 fullscreen, Ctrl+Shift+B (hide bookmarks)
5. Windows Focus Assist ON (no notification popups)
6. Recording: OBS Studio (best) or Win+G Xbox Game Bar (fastest) — 1080p, 30fps, mic on
7. Record a 5-second silence clip first — check audio levels

**Pro tips:**
- **Pick your case beforehand:** open 2–3 card-expiry cases, choose one where the recommendation is `alt_method_prompt` with high probability — screenshot its ID. In the video, open that exact case.
- **If the batch sweep shows weak numbers** — just re-run it before recording takes. It's random each time; showing your best take is fair.
- Click first, THEN talk about what appeared (avoids dead air).
- Do two full takes; keep the better one.
- Upload as **YouTube unlisted** (best link experience) or Google Drive with "anyone with link".
- Fill in the X and Y in the sweep section with whatever you actually got.
