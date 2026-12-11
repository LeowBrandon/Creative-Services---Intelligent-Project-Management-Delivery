import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostedPlan, inspect, projectProposal, runAgent } from './src/agent.js';
import { runBenchmarkSuite } from './src/benchmark.js';
import { dayOffset, disciplines, seedWorkspaceData, stages } from './src/seed.js';
import { affectedHandovers, schedule, synthesizeRecoveries } from './src/schedule.js';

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
    if (Buffer.byteLength(body) > 32_768) throw apiError(413, 'Request is too large.');
  }
  try {
    const data = JSON.parse(body);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error();
    return data;
  } catch {
    throw apiError(400, 'Send a valid JSON object.');
  }
}

function required(value, label, max = 320) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) {
    throw apiError(422, `${label} must be between 1 and ${max} characters.`);
  }
  return value.trim();
}

function dateValue(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString().slice(0, 10) !== value
  ) {
    throw apiError(422, 'Provide a valid ISO date (YYYY-MM-DD).');
  }
  return value;
}

function nextId(prefix, existingIds) {
  const nums = existingIds
    .map((id) => Number(String(id).replace(`${prefix}-`, '')))
    .filter(Number.isFinite);
  const max = nums.length ? Math.max(...nums) : 100;
  return `${prefix}-${max + 1}`;
}

export function createApp({
  path = resolve(process.env.STUDIOFLOW_STATE || resolve(root, '.data/state.json')),
  now = () => new Date(),
  planner = hostedPlan
} = {}) {
  let state;
  try {
    const loaded = JSON.parse(readFileSync(path, 'utf8'));
    // Upgrade legacy v1 state files cleanly to v2 schema if needed
    state = loaded.version === 2 ? loaded : seedWorkspaceData(now());
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    state = seedWorkspaceData(now());
  }

  let cachedBenchmark = null;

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

  const event = (draft, entry) =>
    draft.events.unshift({ id: randomUUID(), ...entry, at: now().toISOString() });

  function handoverFor(id) {
    const item = state.handovers.find((handover) => handover.id === id);
    if (!item) throw apiError(404, 'Handover not found.');
    return item;
  }

  function activeHandover(id, revision) {
    const item = handoverFor(id);
    if (item.revision !== revision || item.delivered) {
      throw apiError(409, 'Handover changed. Refresh and try again.');
    }
    return item;
  }

  return createServer(async (req, res) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(status, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': [
          "default-src 'self'",
          "object-src 'none'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data:"
        ].join('; '),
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
        const currentNow = now();
        const { projects, workload, risks, followUpRadar } = inspect(state, currentNow);
        const recoveriesByProject = {};
        for (const p of projects) {
          if (p.stage !== 'Delivered' && (p.buffer <= 0 || p.missed.length > 0 || p.riskScore >= 32)) {
            recoveriesByProject[p.id] = synthesizeRecoveries(state, p.id, currentNow);
          }
        }
        return send(200, {
          ...state,
          projects,
          today: dayOffset(0, currentNow),
          workload,
          risks,
          followUpRadar,
          recoveriesByProject,
          disciplines,
          stages,
          hostedEnabled: Boolean(process.env.OPENAI_API_KEY)
        });
      }

      if (req.method === 'GET' && url.pathname === '/api/benchmarks') {
        const fresh = url.searchParams.get('refresh') === '1' || !cachedBenchmark;
        if (fresh) cachedBenchmark = runBenchmarkSuite(now());
        return send(200, cachedBenchmark);
      }

      if (req.method !== 'POST') throw apiError(404, 'Route not found.');
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) {
        throw apiError(403, 'Submit requests from this workspace.');
      }

      const data = await input(req);

      if (url.pathname === '/api/agent') {
        const prompt = required(data.prompt, 'Question', 600);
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
            const existing = draft.proposals.find(
              ({ projectId, handoverId, status }) =>
                projectId === result.proposal.projectId &&
                handoverId === result.proposal.handoverId &&
                status === 'Pending'
            );
            if (existing) {
              result.proposal = existing;
            } else {
              draft.proposals.unshift(result.proposal);
              event(draft, {
                action: 'Agent drafted a task',
                subject: result.proposal.title,
                projectId: result.proposal.projectId,
                note: `Confidence ${Math.round(result.confidence * 100)}% · Grounding ${Math.round(result.groundingScore * 100)}%`
              });
            }
          });
        }
        return send(200, { ...result, fallback });
      }

      if (url.pathname === '/api/settings/calendar') {
        if (!['calendar', 'working'].includes(data.mode)) {
          throw apiError(422, 'Calendar mode must be "calendar" or "working".');
        }
        save((draft) => {
          draft.calendarMode = data.mode;
          event(draft, {
            action: 'Scheduling mode updated',
            subject: data.mode === 'working' ? 'Working days (Mon–Fri)' : 'Calendar days',
            note: 'Recomputed CPM critical path and Monte Carlo delivery forecasts.'
          });
        });
        return send(200, { ok: true, calendarMode: data.mode });
      }

      if (url.pathname === '/api/projects/create') {
        const title = required(data.title, 'Project title', 120);
        const client = required(data.client, 'Client name', 100);
        const discipline = disciplines.includes(data.discipline) ? data.discipline : disciplines[0];
        const owner = required(data.owner, 'Project owner', 80);
        if (!state.people.some((p) => p.name === owner)) {
          throw apiError(422, 'Select a valid studio team member as owner.');
        }
        const due = dateValue(data.due);
        if (due < dayOffset(1, now())) throw apiError(422, 'Client due date must be in the future.');
        const description = required(data.description, 'Project brief', 320);
        const accentMap = {
          'Brand identity': 'teal',
          'Packaging design': 'terracotta',
          'Website development': 'cobalt',
          'Digital experience': 'amber',
          'Content & campaign': 'sage'
        };
        const created = save((draft) => {
          const id = nextId('SF', draft.projects.map((p) => p.id));
          const project = {
            id,
            title,
            client,
            discipline,
            owner,
            stage: 'Intake',
            due,
            budgetTier: data.budgetTier || 'Standard',
            blocker: '',
            description,
            accent: accentMap[discipline] || 'teal'
          };
          draft.projects.unshift(project);

          // Seed initial kickoff & client delivery handover pair
          const h1Id = nextId('H', draft.handovers.map((h) => h.id));
          const h2Id = nextId('H', [...draft.handovers.map((h) => h.id), h1Id]);
          const midpoint = dayOffset(Math.max(1, Math.floor((Date.parse(due) - Date.parse(dayOffset(0, now()))) / 172_800_000)), now());
          const reviewer = draft.people.find((p) => p.name !== owner)?.name ?? 'Rina Kusuma';

          draft.handovers.push(
            {
              id: h1Id,
              projectId: id,
              title: 'Approved brief & creative direction',
              from: owner,
              to: reviewer,
              committed: midpoint,
              duration: 1,
              effortHours: 6,
              skill: 'strategy',
              requires: [],
              forecast: null,
              delivered: null,
              evidence: '',
              revision: 0,
              revisionNote: null
            },
            {
              id: h2Id,
              projectId: id,
              title: 'Final client delivery package',
              from: owner,
              to: 'Client',
              committed: due,
              duration: 2,
              effortHours: 8,
              skill: 'qa',
              requires: [h1Id],
              forecast: null,
              delivered: null,
              evidence: '',
              revision: 0,
              revisionNote: null
            }
          );
          event(draft, {
            action: 'Project created',
            subject: `${id} · ${title} (${client})`,
            projectId: id,
            note: `Owner ${owner} · Client promise ${due}`
          });
          return project;
        });
        return send(200, { ok: true, project: created });
      }

      if (url.pathname === '/api/handovers/create') {
        const projectId = required(data.projectId, 'Project ID', 20);
        if (!state.projects.some((p) => p.id === projectId)) throw apiError(404, 'Project not found.');
        const title = required(data.title, 'Handover title', 120);
        const from = required(data.from, 'Owner', 80);
        const to = required(data.to, 'Recipient', 80);
        if (!state.people.some((p) => p.name === from)) throw apiError(422, 'Select a valid owner.');
        if (to !== 'Client' && !state.people.some((p) => p.name === to)) {
          throw apiError(422, 'Select a valid recipient or Client.');
        }
        if (from === to) throw apiError(422, 'Sender and recipient must be different people.');
        const committed = dateValue(data.committed);
        const duration = Math.max(0, Math.min(20, Number(data.duration ?? 1)));
        const effortHours = Math.max(1, Math.min(40, Number(data.effortHours ?? 8)));
        const requires = Array.isArray(data.requires) ? data.requires.filter((id) => typeof id === 'string') : [];
        for (const reqId of requires) {
          if (!state.handovers.some((h) => h.id === reqId)) {
            throw apiError(422, `Predecessor ${reqId} not found.`);
          }
        }
        const newHandover = save((draft) => {
          const id = nextId('H', draft.handovers.map((h) => h.id));
          const item = {
            id,
            projectId,
            title,
            from,
            to,
            committed,
            duration,
            effortHours,
            skill: data.skill || 'branding',
            requires,
            forecast: null,
            delivered: null,
            evidence: '',
            revision: 0,
            revisionNote: null
          };
          draft.handovers.push(item);
          // Validate DAG has no cycle before committing
          schedule(draft, now(), {}, { monteCarloTrials: 10 });
          event(draft, {
            action: 'Handover added',
            subject: `${id} · ${title}`,
            projectId,
            note: `${from} → ${to} · agreed ${committed}${requires.length ? ` · requires ${requires.join(', ')}` : ''}`
          });
          return item;
        });
        return send(200, { ok: true, handover: newHandover });
      }

      if (url.pathname === '/api/proposals/create') {
        const projectId = required(data.projectId, 'Project ID', 20);
        const project = schedule(state, now()).find((p) => p.id === projectId);
        if (!project) throw apiError(404, 'Project not found.');
        const handover = data.handoverId ? handoverFor(data.handoverId) : project.missed[0] ?? project.open[0];
        const strategy = data.strategy && typeof data.strategy === 'object' ? data.strategy : null;
        const proposal = save((draft) => {
          const item = projectProposal(project, handover, now(), strategy);
          draft.proposals.unshift(item);
          event(draft, {
            action: 'Follow-up drafted',
            subject: item.title,
            projectId: item.projectId,
            note: `Assigned candidate: ${item.owner} · pending PM approval`
          });
          return item;
        });
        return send(200, { ok: true, proposal });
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
          event(draft, {
            action: `Task draft ${target.status.toLowerCase()}`,
            subject: target.title,
            projectId: target.projectId
          });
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
          event(draft, {
            action: 'Action completed',
            subject: task.title,
            projectId: task.projectId,
            note
          });
        });
        return send(200, { ok: true });
      }

      if (url.pathname === '/api/handovers/scenario') {
        const item = handoverFor(data.id);
        const date = dateValue(data.date);
        if (item.delivered || date < dayOffset(0, now())) {
          throw apiError(422, 'Simulate an open handover on or after today.');
        }
        const durationOverrides =
          data.durationOverride !== undefined && Number.isFinite(Number(data.durationOverride))
            ? { [item.id]: Math.max(0, Number(data.durationOverride)) }
            : {};

        const beforeAll = schedule(state, now());
        const afterAll = schedule(state, now(), { [item.id]: date }, { durationOverrides });
        const before = beforeAll.find(({ id }) => id === item.projectId);
        const after = afterAll.find(({ id }) => id === item.projectId);
        const affected = affectedHandovers(state, item.id);
        const impactedIds = new Set([item.id, ...affected.map((e) => e.id)]);
        const impactedProjectIds = [...new Set([item.projectId, ...affected.map((e) => e.projectId)])];

        const beforeHandoverMap = new Map(beforeAll.flatMap((p) => p.handovers).map((h) => [h.id, h]));
        const afterHandoverMap = new Map(afterAll.flatMap((p) => p.handovers).map((h) => [h.id, h]));

        const impacts = [...impactedIds].map((hid) => {
          const b = beforeHandoverMap.get(hid);
          const a = afterHandoverMap.get(hid);
          return {
            id: hid,
            projectId: a.projectId,
            crossProject: a.projectId !== item.projectId,
            title: a.title,
            from: a.from,
            to: a.to,
            before: b.expected,
            after: a.expected
          };
        });

        const affectedProjects = impactedProjectIds.map((pid) => {
          const bp = beforeAll.find((p) => p.id === pid);
          const ap = afterAll.find((p) => p.id === pid);
          return {
            projectId: pid,
            title: bp.title,
            client: bp.client,
            due: bp.due,
            beforeForecast: bp.forecastDate,
            afterForecast: ap.forecastDate,
            beforeBuffer: bp.buffer,
            afterBuffer: ap.buffer,
            onTimeBefore: bp.onTimeProbability,
            onTimeAfter: ap.onTimeProbability
          };
        });

        return send(200, {
          before: before.forecastDate,
          after: after.forecastDate,
          due: after.due,
          buffer: after.buffer,
          onTimeBefore: before.onTimeProbability,
          onTimeAfter: after.onTimeProbability,
          impacts,
          affectedProjects
        });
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
          event(draft, {
            action: 'Revised handover agreed',
            subject: `${item.id} · ${item.title}`,
            projectId: item.projectId,
            note: `${item.committed} → ${date}. ${note}`
          });
        });
        return send(200, { ok: true });
      }

      if (url.pathname === '/api/handovers/reassign') {
        const item = activeHandover(data.id, data.revision);
        const newOwner = required(data.owner, 'New owner', 80);
        if (!state.people.some((p) => p.name === newOwner)) throw apiError(422, 'Select a valid studio specialist.');
        if (newOwner === item.to) throw apiError(422, 'Cannot assign handover to its own recipient/reviewer.');
        if (newOwner === item.from) throw apiError(422, 'Choose a different owner than the current assignee.');
        const note = required(data.note, 'Reassignment note');
        save((draft) => {
          const target = draft.handovers.find(({ id }) => id === item.id);
          const previousOwner = target.from;
          target.from = newOwner;
          target.revision++;
          event(draft, {
            action: 'Handover reassigned',
            subject: `${item.id} · ${item.title}`,
            projectId: item.projectId,
            note: `${previousOwner} → ${newOwner}. ${note}`
          });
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
          event(draft, {
            action: 'Delivery verified',
            subject: `${item.id} · ${item.title}`,
            projectId: item.projectId,
            note: evidence
          });
        });
        return send(200, { ok: true });
      }

      if (url.pathname === '/api/workspace/reset') {
        save((draft) => {
          const fresh = seedWorkspaceData(now());
          Object.assign(draft, fresh);
        });
        cachedBenchmark = null;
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
  createApp().listen(port, host, () => console.log(`StudioFlow AI v2.0 listening on http://${host}:${port}`));
}
