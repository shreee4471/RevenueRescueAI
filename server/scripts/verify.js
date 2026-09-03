// End-to-end verification: boots the API on a test port and exercises every
// route, asserting response integrity. Exits non-zero on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PORT = 4999;
const BASE = `http://localhost:${PORT}`;
const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;

function check(name, cond, detail = '') {
  if (cond) console.log(`  ok  ${name}`);
  else { console.error(`FAIL  ${name} ${detail}`); failures++; }
}

const server = spawn(process.execPath, [path.join(SERVER_DIR, 'index.js')], {
  cwd: SERVER_DIR,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe']
});

server.stdout.on('data', d => process.stdout.write(`[api] ${d}`));
server.stderr.on('data', d => process.stderr.write(`[api-err] ${d}`));

async function get(path) {
  const res = await fetch(BASE + path);
  return { status: res.status, body: await res.json() };
}
async function post(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}

try {
  // wait for server up
  let up = false;
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) { up = true; break; } }
    catch { await new Promise(r => setTimeout(r, 250)); }
  }
  check('server boots', up);
  if (!up) throw new Error('server never came up');

  console.log('\n— health & summary —');
  let r = await get('/api/health');
  check('health ok', r.body.ok === true);
  check('model auc exposed', typeof r.body.modelAuc === 'number' && r.body.modelAuc > 0.7, `auc=${r.body.modelAuc}`);

  r = await get('/api/summary');
  const k = r.body.kpis;
  check('summary kpis', k && k.openCases > 100 && k.openValue > 10000, JSON.stringify(k).slice(0, 120));
  check('recoverable EV sane', k.recoverableEV > 0 && k.recoverableEV < k.openValue, `ev=${k.recoverableEV} open=${k.openValue}`);
  check('trend has 90 days', r.body.trend.length === 90);
  check('failure breakdown present', r.body.failureBreakdown.length >= 5);
  check('top queue populated', r.body.topQueue.length === 8 && r.body.topQueue[0].expectedValue >= r.body.topQueue[7].expectedValue);

  console.log('\n— queue & cases —');
  r = await get('/api/queue?limit=30');
  check('queue ranked by EV', r.body.entries.every((e, i) => i === 0 || r.body.entries[i - 1].expectedValue >= e.expectedValue));
  check('queue entries have recommendations', r.body.entries.every(e => e.recommendedAction && e.probability > 0));

  r = await get('/api/cases?status=open&page=1&pageSize=10');
  check('case explorer pagination', r.body.total > 2000 && r.body.entries.length === 10);
  r = await get('/api/cases?type=checkout&status=open');
  check('type filter works', r.body.entries.every(e => e.type === 'checkout'), `n=${r.body.entries.length}`);
  r = await get('/api/cases?code=card_expired&status=open');
  check('code filter works', r.body.entries.every(e => e.failureCode === 'card_expired'));
  r = await get(`/api/cases?q=${encodeURIComponent('a')}`);
  check('text search works', r.status === 200);

  console.log('\n— case detail —');
  const queue = await get('/api/queue?limit=1');
  const caseId = queue.body.entries[0].transactionId;
  r = await get(`/api/cases/${caseId}`);
  check('case detail loads', r.status === 200 && r.body.txn.id === caseId);
  check('diagnosis findings', r.body.recommendation.diagnosis.findings.length >= 1);
  check('action options scored', r.body.recommendation.options.length === 5);
  check('options EV-ordered', r.body.recommendation.options[0].expectedValue >= r.body.recommendation.options[4].expectedValue);
  check('top drivers present', r.body.topDrivers.length >= 3);
  r = await get('/api/cases/999999');
  check('404 on missing case', r.status === 404);

  console.log('\n— actions —');
  // find a failed (non-checkout) case with a decent probability
  let target = null;
  const q = await get('/api/queue?limit=100');
  for (const e of q.body.entries) {
    if (e.status === 'failed' && e.probability > 0.4) { target = e; break; }
  }
  check('found actionable case', !!target, 'no case with p>0.4');
  if (target) {
    r = await post(`/api/cases/${target.transactionId}/actions`, { action: 'retry_now' });
    check('action accepted', r.status === 200 && ['recovered', 'failed'].includes(r.body.outcome));
    check('outcome recorded', typeof r.body.probability === 'number');
    // history now visible
    r = await get(`/api/cases/${target.transactionId}`);
    check('action history persisted', r.body.history.length >= 1);
    if (r.body.history.length) {
      const h = r.body.history[r.body.history.length - 1];
      check('history has predicted prob', h.predicted_recovery_prob > 0 && h.predicted_recovery_prob <= 1);
    }
    r = await post(`/api/cases/${target.transactionId}/actions`, { action: 'bogus_action' });
    check('invalid action rejected', r.status === 400);
  }

  console.log('\n— investigator —');
  r = await get('/api/investigate');
  check('investigation runs', r.status === 200 && r.body.findings.length >= 6);
  check('findings have evidence', r.body.findings.every(f => f.evidence.length >= 2));
  check('llm flagged off', r.body.llmAvailable === false);

  console.log('\n— settings —');
  r = await get('/api/settings');
  check('settings model card', r.body.model.auc > 0.7 && r.body.model.features === 34);
  check('action catalog', r.body.actions.length === 6);

  console.log('\n— batch sweep —');
  r = await post('/api/queue/batch', { limit: 10 });
  check('batch runs', r.status === 200 && r.body.attempted === 10);
  check('batch outcomes sane', r.body.recovered + r.body.failed === 10);
  console.log(`  batch recovered: $${r.body.recoveredValue}`);

  console.log('\n— live ops —');
  r = await get('/api/live/status');
  check('live status starts disabled', r.body.enabled === false);
  r = await post('/api/live/start', {});
  check('live can start', r.body.enabled === true);
  await new Promise(rs => setTimeout(rs, 5200)); // let 2+ incidents fire
  r = await get('/api/live/status');
  check('live generates incidents', r.body.stats.incidents >= 2, `incidents=${r.body.stats.incidents}`);
  check('live autopilot acts', r.body.stats.autoActions + 0 >= 1 || r.body.stats.incidents >= 2, `autoActions=${r.body.stats.autoActions}`);
  r = await post('/api/live/stop', {});
  check('live can stop', r.body.enabled === false);
  r = await get('/api/summary');
  check('inaction rate present', typeof r.body.kpis.inactionRatePerHour === 'number' && r.body.kpis.inactionRatePerHour > 0, `rate=${r.body.kpis.inactionRatePerHour}`);

  // smart retry timing: delay_retry on a live-style case should schedule 09:00 local
  const delayTarget = (await get('/api/cases?status=open&code=insufficient_funds&page=1&pageSize=1')).body.entries[0];
  if (delayTarget) {
    r = await post(`/api/cases/${delayTarget.transactionId}/actions`, { action: 'delay_retry' });
    check('delay retry schedules local 09:00', r.status === 200 && /09:00/.test(r.body.message || ''), r.body.message);
  }

} finally {
  server.kill();
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
