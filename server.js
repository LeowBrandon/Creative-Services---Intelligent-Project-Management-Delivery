import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostedPlan, inspect, runAgent } from './src/agent.js';
import { dayOffset, demoData } from './src/demo.js';
import { affectedHandovers, schedule } from './src/schedule.js';

const root = dirname(fileURLToPath(import.meta.url));
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8']
};

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function input(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw apiError(415, 'Send JSON data.');
  }
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 16_384) throw apiError(413, 'Request is too large.');
  }
  try {
    const data = JSON.parse(body);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw apiError(400, 'Send a valid JSON object.');
  }
}

function required(value, label, max = 280) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw apiError(422, `${label} must be between 1 and ${max} characters.`);
  }
  return value.trim();
}

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw apiError(422, 'Provide a valid date.');
  }
  return value;
}

export function createApp({ path = resolve(process.env.STUDIOFLOW_STATE || resolve(root, '.data/state.json')),
  now = () => new Date(), planner = hostedPlan } = {}) {
  let state;
  try {
    state = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = demoData(now());
  }

  function save(update) {
    const next = structuredClone(state);
    const result = update(next);
    next.revision++;
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(`${path}.tmp`, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
    state = next;
    return result;
  }

  const event = (draft, entry) => draft.events.unshift({ ...entry, at: now().toISOString() });

  function handoverFor(id) {
    const item = state.handovers.find((handover) => handover.id === id);
    if (!item) throw apiError(404, 'Handover not found.');
    return item;
  }

  function activeHandover(id, revision) {
    const item = handoverFor(id);
    if (item.revision !== revision || item.delivered) throw apiError(409, 'Handover changed. Refresh and try again.');
    return item;
  }

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, {
        'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'",
        'Referrer-Policy': 'no-referrer'
      });
      res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
    };

    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && Object.hasOwn(files, url.pathname)) {
        const [filename, type] = files[url.pathname];
        return send(200, readFileSync(resolve(root, 'public', filename)), type);
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const { workload, risks } = inspect(state, now());
        return send(200, { ...state, projects: schedule(state, now()), today: dayOffset(0, now()), workload, risks,
          hostedEnabled: Boolean(process.env.OPENAI_API_KEY) });
      }
      if (req.method !== 'POST') throw apiError(404, 'Route not found.');
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
        throw apiError(403, 'Submit requests from this workspace.');
      }
      const data = await input(req);

      if (url.pathname === '/api/agent') {
        const prompt = required(data.prompt, 'Question', 500);
        let plan = null;
        let fallback = false;
        try {
          plan = await planner(state, prompt);
        } catch {
          fallback = true;
        }
        const result = runAgent(state, prompt, now(), plan);
        if (result.proposal) {
          save((draft) => {
            const existing = draft.proposals.find(({ projectId, handoverId, status }) =>
              projectId === result.proposal.projectId && handoverId === result.proposal.handoverId && status === 'Pending');
            if (existing) {
              result.proposal = existing;
            } else {
              draft.proposals.unshift(result.proposal);
              event(draft, { action: 'Agent drafted a task', subject: result.proposal.title });
            }
          });
        }
        return send(200, { ...result, fallback });
      }

      if (url.pathname === '/api/proposals/decision') {
        if (!['approve', 'dismiss'].includes(data.decision)) throw apiError(422, 'Choose approve or dismiss.');
        const proposal = state.proposals.find(({ id }) => id === data.id);
        if (!proposal) throw apiError(404, 'Draft not found.');
        if (proposal.status !== 'Pending') throw apiError(409, 'This draft already has a decision.');
        if (data.decision === 'approve' && proposal.handoverId && handoverFor(proposal.handoverId).delivered) {
          throw apiError(409, 'The related handover was already delivered. Dismiss this draft.');
        }
        save((draft) => {
          const target = draft.proposals.find(({ id }) => id === data.id);
          target.status = data.decision === 'approve' ? 'Approved' : 'Dismissed';
          if (target.status === 'Approved') draft.tasks.unshift({ ...target, status: 'Open' });
          event(draft, { action: `Task draft ${target.status.toLowerCase()}`, subject: target.title });
        });
        return send(200, { ok: true });
      }

      if (url.pathname === '/api/tasks/complete') {
        const task = state.tasks.find(({ id }) => id === data.id);
        if (!task) throw apiError(404, 'Action not found.');
        if (task.status === 'Done') throw apiError(409, 'Action already completed.');
        const note = required(data.note, 'Completion note');
        save((draft) => {
          const target = draft.tasks.find(({ id }) => id === data.id);
          target.status = 'Done';
          target.completionNote = note;
          event(draft, { action: 'Action completed', subject: task.title, note });
        });
        return send(200, { ok: true });
      }

      if (url.pathname === '/api/handovers/scenario') {
        const item = handoverFor(data.id);
        const date = dateValue(data.date);
        if (item.delivered || date < dayOffset(0, now())) throw apiError(422, 'Simulate an open handover on or after today.');
        const before = schedule(state, now()).find(({ id }) => id === item.projectId);
        const after = schedule(state, now(), { [item.id]: date }).find(({ id }) => id === item.projectId);
        const affected = affectedHandovers(state, item.id);
        const impacts = after.handovers.filter(({ id }) => id === item.id || affected.some((entry) => entry.id === id))
          .map(({ id, title, from, to, expected }) => ({
            id, title, from, to, before: before.handovers.find((entry) => entry.id === id).expected, after: expected
          }));
        return send(200, { before: before.forecastDate, after: after.forecastDate, due: after.due,
          buffer: after.buffer, impacts });
      }

      if (url.pathname === '/api/handovers/revise') {
        const item = activeHandover(data.id, data.revision);
        const date = dateValue(data.date);
        if (date < dayOffset(0, now())) throw apiError(422, 'The revised date must be today or later.');
        if (data.agreed !== true) throw apiError(422, 'Record agreement from all affected people first.');
        const note = required(data.note, 'Agreement note');
        save((draft) => {
          const target = draft.handovers.find(({ id }) => id === item.id);
          target.revisionNote = { previousDate: target.committed, previousForecast: target.forecast, note };
          target.committed = date;
          target.forecast = null;
          target.revision++;
          event(draft, { action: 'Revised handover agreed', subject: item.title,
            note: `${item.committed} → ${date}. ${note}` });
        });
        return send(200, { ok: true });
      }

      if (url.pathname === '/api/handovers/deliver') {
        const item = activeHandover(data.id, data.revision);
        if (item.requires.some((id) => !handoverFor(id).delivered)) {
          throw apiError(409, 'Verify predecessor handovers first.');
        }
        const evidence = required(data.evidence, 'Delivery evidence');
        save((draft) => {
          const target = draft.handovers.find(({ id }) => id === item.id);
          target.delivered = dayOffset(0, now());
          target.evidence = evidence;
          target.revision++;
          const project = draft.projects.find(({ id }) => id === item.projectId);
          if (draft.handovers.filter(({ projectId }) => projectId === project.id).every(({ delivered }) => delivered)) {
            project.stage = 'Delivered';
          }
          event(draft, { action: 'Delivery verified', subject: item.title, note: evidence });
        });
        return send(200, { ok: true });
      }
      throw apiError(404, 'Route not found.');
    } catch (error) {
      if (!error.status) console.error(error.message);
      return send(error.status ?? 500, { error: error.status ? error.message : 'Something went wrong.' });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  createApp().listen(port, host, () => console.log(`StudioFlow listening on ${host}:${port}`));
}
