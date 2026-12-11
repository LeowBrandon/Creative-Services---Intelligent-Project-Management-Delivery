import { dayOffset } from './demo.js';

export const dayGap = (earlier, later) => (Date.parse(later) - Date.parse(earlier)) / 86_400_000;

export function schedule(state, now = new Date(), scenario = {}) {
  const today = dayOffset(0, now);
  const index = new Map(state.handovers.map((handover) => [handover.id, handover]));
  const cache = new Map();
  const visiting = new Set();

  function forecast(id) {
    if (cache.has(id)) return cache.get(id);
    const item = index.get(id);
    if (!item || visiting.has(id)) throw new Error('Invalid handover dependency graph');
    visiting.add(id);
    const parents = item.requires.map(forecast);
    const latest = parents.map(({ expected }) => expected).sort().at(-1);
    const predecessorLimit = latest ? dayOffset(item.duration, latest) : null;
    const promised = scenario[id] ?? item.forecast ?? item.committed;
    const expected = item.delivered ?? [promised, today, predecessorLimit].filter(Boolean).sort().at(-1);
    const result = {
      ...item, expected, late: item.delivered ? 0 : Math.max(0, dayGap(item.committed, expected)),
      waiting: parents.filter(({ delivered }) => !delivered).map(({ id }) => id)
    };
    cache.set(id, result);
    visiting.delete(id);
    return result;
  }

  return state.projects.map((project) => {
    const handovers = state.handovers.filter(({ projectId }) => projectId === project.id).map(({ id }) => forecast(id));
    const clientHandoffs = handovers.filter(({ to }) => to === 'Client');
    const forecastDate = clientHandoffs.map(({ expected }) => expected).sort().at(-1) ?? project.due;
    const missed = handovers.filter(({ delivered, committed }) => !delivered && committed < today);
    const open = handovers.filter(({ delivered }) => !delivered);
    const buffer = dayGap(forecastDate, project.due);
    const blocker = handovers[0]?.delivered ? '' : project.blocker;
    return { ...project, blocker, handovers, forecastDate, buffer, missed, open };
  });
}

export function affectedHandovers(state, rootId) {
  const affected = new Set([rootId]);
  let previousSize;
  do {
    previousSize = affected.size;
    for (const item of state.handovers) {
      if (item.requires.some((parent) => affected.has(parent))) affected.add(item.id);
    }
  } while (previousSize !== affected.size);

  return state.handovers.filter(({ id }) => id !== rootId && affected.has(id));
}
