import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createApp } from '../server.js';
import { classify, hostedPlan, runAgent } from '../src/agent.js';
import { demoData } from '../src/demo.js';
import { affectedHandovers, schedule } from '../src/schedule.js';

const today = new Date('2026-12-11T08:00:00Z');
const now = () => today;
const demo = () => demoData(today);
const packaging = (projects) => projects.find(({ id }) => id === 'SF-102');

test('approved dieline slip propagates transitively and an earlier handover protects the promise', () => {
  const state = demo();
  const baseline = packaging(schedule(state, today));
  assert.equal(baseline.due, '2026-12-15');
  assert.equal(baseline.forecastDate, '2026-12-18');
  assert.equal(baseline.buffer, -3);
  assert.deepEqual(baseline.missed.map(({ id }) => id), ['H-201']);
  assert.deepEqual(affectedHandovers(state, 'H-201').map(({ id }) => id), ['H-202', 'H-203']);
  assert.deepEqual(baseline.handovers.map(({ expected }) => expected), ['2026-12-14', '2026-12-16', '2026-12-18']);
  assert.equal(packaging(schedule(state, today, { 'H-201': '2026-12-11' })).forecastDate, '2026-12-15');
  assert.equal(packaging(schedule(state, today)).forecastDate, '2026-12-18');
});

test('forecast preserves the latest of multiple predecessors and detects invalid cycles', () => {
  const state = demo();
  state.handovers.find(({ id }) => id === 'H-203').requires.push('H-302');
  assert.equal(packaging(schedule(state, today)).forecastDate, '2026-12-18');
  state.handovers.find(({ id }) => id === 'H-302').forecast = '2026-12-20';
  assert.equal(packaging(schedule(state, today)).forecastDate, '2026-12-22');
  state.handovers.find(({ id }) => id === 'H-201').requires.push('H-203');
  assert.throws(() => schedule(state, today), /Invalid handover dependency graph/);
});

test('local model invokes risk, impact, follow-up, capacity, and summary playbooks', () => {
  const cases = [
    ['What needs attention today?', 'risk', /Client forecast 3d late/],
    ['Who is waiting on SF-102?', 'impact', /H-202/],
    ['Draft a follow-up task for SF-102', 'followup', /H-201/],
    ['Who is over capacity?', 'capacity', /33\/28 h/],
    ['Summarize portfolio status', 'summary', /5|4 active projects/]
  ];
  for (const [prompt, intent, pattern] of cases) {
    assert.equal(classify(prompt), intent, prompt);
    const result = runAgent(demo(), prompt, today);
    assert.equal(result.intent, intent);
    assert.match([result.summary, ...result.evidence].join(' '), pattern);
  }
  assert.equal(runAgent(demo(), 'Draft a follow-up task for SF-999', today).proposal, undefined);
  assert.match(runAgent(demo(), 'What needs attention today?', today).evidence.join(' '), /Follow up with Aisha Rahman; Jordan Lee is waiting/);
  const conflictingPlan = { intent: 'followup', projectId: 'SF-101' };
  assert.equal(runAgent(demo(), 'Draft a follow-up task for SF-102', today, conflictingPlan).proposal.projectId, 'SF-102');
});

test('hosted planner uses structured output and rejects a model-provided project outside the workspace', async () => {
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'unit-test-placeholder';
  try {
    const response = (projectId) => async (endpoint, options) => {
      assert.equal(endpoint, 'https://api.openai.com/v1/responses');
      assert.equal(JSON.parse(options.body).store, false);
      assert.ok(!options.body.includes('Approved carton dieline'));
      return new Response(JSON.stringify({
        output: [{ content: [{ type: 'output_text', text: JSON.stringify({ intent: 'impact', projectId }) }] }]
      }));
    };
    assert.deepEqual(await hostedPlan(demo(), 'Trace packaging', response('SF-102')),
      { intent: 'impact', projectId: 'SF-102' });
    await assert.rejects(hostedPlan(demo(), 'Trace packaging', response('SF-999')), /invalid plan/);
  } finally {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  }
});

test('API completes the recovery workflow with guarded writes, evidence and persistence', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'studioflow-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const options = { path: join(dir, 'state.json'), now, planner: async () => { throw new Error('offline'); } };
  const start = async () => {
    const server = createApp(options).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const base = `http://127.0.0.1:${server.address().port}`;
    return async (route, payload, status = 200) => {
      const response = await fetch(`${base}${route}`, payload ? {
        method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' }
      } : {});
      assert.equal(response.status, status);
      return route.startsWith('/api/') ? response.json() : response.text();
    };
  };
  const call = await start();
  assert.match(await call('/'), /Delivery agent/);
  const snapshot = () => call('/api/state');
  const simulate = await call('/api/handovers/scenario', { id: 'H-201', date: '2026-12-11' });
  assert.equal(simulate.buffer, 0);
  assert.equal(simulate.impacts.length, 3);
  assert.equal((await snapshot()).revision, 0);
  const draft = await call('/api/agent', { prompt: 'Draft a follow-up task for SF-102' });
  assert.equal(draft.fallback, true);
  assert.equal(draft.proposal.handoverId, 'H-201');
  assert.equal((await snapshot()).tasks.length, 0);
  await call('/api/proposals/decision', { id: draft.proposal.id, decision: 'approve' });
  await call('/api/proposals/decision', { id: draft.proposal.id, decision: 'approve' }, 409);
  await call('/api/tasks/complete', { id: draft.proposal.id, note: 'Confirmed print slot and agreed same-day transfer.' });
  await call('/api/handovers/deliver', { id: 'H-202', revision: 0, evidence: 'too early' }, 409);
  await call('/api/handovers/revise', { id: 'H-201', revision: 0, date: '2026-12-11', note: 'Aisha and Jordan agreed' }, 422);
  await call('/api/handovers/revise', { id: 'H-201', revision: 0, date: '2026-02-30', note: 'Agreed', agreed: true }, 422);
  await call('/api/handovers/revise', { id: 'H-201', revision: 0, date: '2026-12-11',
    note: 'Aisha and Jordan confirmed the slot with the production lead.', agreed: true });
  await call('/api/handovers/deliver', { id: 'H-201', revision: 0, evidence: 'stale' }, 409);
  await call('/api/handovers/deliver', { id: 'H-201', revision: 1, evidence: 'Jordan verified the approved dieline.' });
  const newCall = await start();
  const after = await newCall('/api/state');
  assert.equal(packaging(after.projects).forecastDate, '2026-12-15');
  assert.equal(packaging(after.projects).handovers[0].delivered, '2026-12-11');
  assert.equal(after.tasks[0].status, 'Done');
  assert.equal(after.events[0].action, 'Delivery verified');
});
