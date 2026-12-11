import { dayOffset, workDayGap, workDayOffset } from './demo.js';

export const dayGap = (earlier, later) => Math.round((Date.parse(later) - Date.parse(earlier)) / 86_400_000);

function addDays(baseDate, days, mode = 'calendar') {
  return mode === 'working' ? workDayOffset(days, baseDate) : dayOffset(days, baseDate);
}

function diffDays(earlier, later, mode = 'calendar') {
  return mode === 'working' ? workDayGap(earlier, later) : dayGap(earlier, later);
}

/**
 * Deterministic fast PRNG (Mulberry32) so Monte Carlo P(On-Time) & P90 forecasts
 * are 100% reproducible across runs and benchmark evaluations.
 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Compute handover-level workload, utilization, active project spread,
 * and cross-project date collisions for every studio specialist.
 */
export function computeWorkload(state, now = new Date(), scheduledHandovers = null) {
  const activeProjectIds = new Set(
    state.projects.filter((p) => p.stage !== 'Delivered').map((p) => p.id)
  );
  const openHandovers = (scheduledHandovers ?? state.handovers).filter(
    (h) => !h.delivered && activeProjectIds.has(h.projectId)
  );
  const today = dayOffset(0, now);

  return state.people.map((person) => {
    const owned = openHandovers.filter((h) => h.from === person.name);
    const waitingOn = openHandovers.filter((h) => h.to === person.name);
    const hours = owned.reduce((sum, h) => sum + (h.effortHours ?? 8), 0);
    const projects = [...new Set(owned.map((h) => h.projectId))];
    const utilization = person.capacity > 0 ? Math.round((hours / person.capacity) * 100) : 0;

    // Detect cross-project date collisions (two open handovers in different projects within <= 2 calendar days)
    const collisions = [];
    for (let i = 0; i < owned.length; i++) {
      for (let j = i + 1; j < owned.length; j++) {
        if (owned[i].projectId !== owned[j].projectId) {
          const d1 = owned[i].expected ?? owned[i].forecast ?? owned[i].committed;
          const d2 = owned[j].expected ?? owned[j].forecast ?? owned[j].committed;
          if (Math.abs(dayGap(d1, d2)) <= 2) {
            collisions.push({
              handovers: [owned[i].id, owned[j].id],
              projects: [owned[i].projectId, owned[j].projectId],
              window: [d1, d2].sort()
            });
          }
        }
      }
    }

    const missedCount = owned.filter((h) => h.committed < today).length;
    return {
      name: person.name,
      role: person.role,
      capacity: person.capacity,
      reliability: person.reliability ?? 0.9,
      skills: person.skills ?? [],
      hours,
      spareHours: Math.max(0, person.capacity - hours),
      overloadHours: Math.max(0, hours - person.capacity),
      utilization,
      activeProjects: projects,
      openCommitments: owned.length,
      waitingCount: waitingOn.length,
      missedCount,
      collisions,
      status: hours > person.capacity ? 'Overloaded' : utilization >= 85 ? 'Tight' : 'Balanced'
    };
  });
}

/**
 * Find all downstream handovers reachable from rootId across the ENTIRE studio
 * (both within the same project and across linked projects).
 */
export function affectedHandovers(state, rootId) {
  const affected = new Set([rootId]);
  const depths = new Map([[rootId, 0]]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of state.handovers) {
      for (const parent of item.requires) {
        if (affected.has(parent) && !affected.has(item.id)) {
          affected.add(item.id);
          depths.set(item.id, (depths.get(parent) ?? 0) + 1);
          changed = true;
        }
      }
    }
  }
  const root = state.handovers.find((h) => h.id === rootId);
  return state.handovers
    .filter(({ id }) => id !== rootId && affected.has(id))
    .map((h) => ({
      ...h,
      hopDistance: depths.get(h.id) ?? 1,
      crossProject: root ? h.projectId !== root.projectId : false
    }));
}

/**
 * Full Critical Path Method (CPM) + Cross-Project Dependency Propagation +
 * Seeded Monte Carlo Probabilistic Delivery Forecast.
 *
 * @param {object} state - Studio workspace state
 * @param {Date} now - Reference timestamp
 * @param {object} scenario - Optional map of { [handoverId]: ISO date } overrides
 * @param {object} options - { mode?: 'calendar'|'working', durationOverrides?: {}, ownerOverrides?: {}, monteCarloTrials?: number }
 */
export function schedule(state, now = new Date(), scenario = {}, options = {}) {
  const mode = options.mode ?? state.calendarMode ?? 'calendar';
  const durationOverrides = options.durationOverrides ?? {};
  const ownerOverrides = options.ownerOverrides ?? {};
  const trials = options.monteCarloTrials ?? 300;
  const today = dayOffset(0, now);

  const index = new Map(state.handovers.map((h) => [h.id, h]));
  const childrenMap = new Map(state.handovers.map((h) => [h.id, []]));
  for (const h of state.handovers) {
    for (const parentId of h.requires) {
      if (!index.has(parentId)) throw new Error(`Invalid handover dependency graph: missing predecessor ${parentId}`);
      childrenMap.get(parentId).push(h.id);
    }
  }

  // Forward pass with cycle detection
  const forwardCache = new Map();
  const visiting = new Set();

  function forward(id) {
    if (forwardCache.has(id)) return forwardCache.get(id);
    const item = index.get(id);
    if (!item || visiting.has(id)) {
      throw new Error(`Invalid handover dependency graph: cycle detected involving ${id}`);
    }
    visiting.add(id);

    const effDuration = durationOverrides[id] ?? item.duration;
    const effFrom = ownerOverrides[id] ?? item.from;
    const parents = item.requires.map(forward);
    const latestParentFinish = parents.map((p) => p.expected).sort().at(-1) ?? null;
    const predecessorLimit = latestParentFinish ? addDays(latestParentFinish, effDuration, mode) : null;
    const baselineDate = scenario[id] ?? item.forecast ?? item.committed;
    const expected = item.delivered ?? [baselineDate, today, predecessorLimit].filter(Boolean).sort().at(-1);

    const earlyStart = item.delivered
      ? item.delivered
      : latestParentFinish ?? addDays(expected, -Math.max(effDuration, 0), mode);

    const waiting = parents.filter((p) => !p.delivered).map((p) => p.id);
    const crossProjectParents = parents.filter((p) => p.projectId !== item.projectId).map((p) => p.id);
    const children = childrenMap.get(id) ?? [];
    const crossProjectChildren = children
      .map((cid) => index.get(cid))
      .filter((c) => c && c.projectId !== item.projectId)
      .map((c) => c.id);

    const node = {
      ...item,
      from: effFrom,
      duration: effDuration,
      earlyStart,
      expected,
      late: item.delivered ? 0 : Math.max(0, diffDays(item.committed, expected, mode)),
      waiting,
      dependents: children,
      crossProjectParents,
      crossProjectChildren,
      isCrossProjectBridge: crossProjectParents.length > 0 || crossProjectChildren.length > 0
    };
    forwardCache.set(id, node);
    visiting.delete(id);
    return node;
  }

  const allNodes = state.handovers.map((h) => forward(h.id));
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const projectMap = new Map(state.projects.map((p) => [p.id, p]));

  // Backward pass (CPM Late Finish / Late Start / Total Float / Critical Path)
  const backwardCache = new Map();
  function backward(id) {
    if (backwardCache.has(id)) return backwardCache.get(id);
    const node = nodeMap.get(id);
    const project = projectMap.get(node.projectId);
    const kids = childrenMap.get(id) ?? [];

    let lateFinish;
    if (kids.length === 0) {
      // Terminal node constrained by client due date (or its own expected date if already delivered)
      lateFinish = node.delivered ?? (project?.due ?? node.expected);
    } else {
      const childLateStarts = kids.map((kidId) => {
        const kidBack = backward(kidId);
        return kidBack.lateStart;
      });
      lateFinish = childLateStarts.sort()[0];
      if (node.to === 'Client' && project?.due && project.due < lateFinish) {
        lateFinish = project.due;
      }
    }

    const lateStart = node.delivered
      ? node.delivered
      : addDays(lateFinish, -Math.max(node.duration, 0), mode);
    const totalFloat = node.delivered ? 0 : diffDays(node.expected, lateFinish, mode);

    let freeFloat = totalFloat;
    if (!node.delivered && kids.length > 0) {
      const minChildES = kids.map((kidId) => nodeMap.get(kidId).earlyStart).sort()[0];
      freeFloat = diffDays(node.expected, minChildES, mode);
    }

    const info = {
      lateFinish,
      lateStart,
      totalFloat,
      freeFloat,
      isCritical: !node.delivered && totalFloat <= 0
    };
    backwardCache.set(id, info);
    return info;
  }

  for (const node of allNodes) {
    const cpm = backward(node.id);
    Object.assign(node, cpm);
  }

  // Compute handover-level workload once using scheduled expected dates
  const workload = computeWorkload(state, now, allNodes);
  const workloadByName = new Map(workload.map((w) => [w.name, w]));

  // Fast seeded Monte Carlo simulation per project using pure integer day offsets
  // (avoids per-trial Date object & ISO string allocations -> ~30x speedup)
  function simulateProjectProbabilities(project, projectHandovers) {
    if (project.stage === 'Delivered' || projectHandovers.every((h) => h.delivered)) {
      const finish = projectHandovers
        .filter((h) => h.to === 'Client')
        .map((h) => h.expected)
        .sort()
        .at(-1) ?? project.due;
      return {
        onTimeProbability: finish <= project.due ? 1 : 0,
        p50Date: finish,
        p90Date: finish,
        expectedSlipDays: Math.max(0, diffDays(project.due, finish, mode))
      };
    }

    // Collect relevant ancestor graph for this project (including cross-project predecessors)
    const relevantIds = new Set();
    const queue = projectHandovers.map((h) => h.id);
    while (queue.length) {
      const id = queue.shift();
      if (relevantIds.has(id)) continue;
      relevantIds.add(id);
      const node = nodeMap.get(id);
      for (const req of node.requires) queue.push(req);
    }

    // Topological order of relevantIds
    const topo = [];
    const seen = new Set();
    const visitTopo = (id) => {
      if (seen.has(id) || !relevantIds.has(id)) return;
      seen.add(id);
      for (const req of nodeMap.get(id).requires) visitTopo(req);
      topo.push(id);
    };
    for (const id of relevantIds) visitTopo(id);

    // Precompute integer index tables for O(1) array access inside trials
    const topoIdx = new Map(topo.map((id, i) => [id, i]));
    const dueInt = diffDays(today, project.due, mode);
    const nNodes = topo.length;
    const isDelivered = new Uint8Array(nNodes);
    const isOverdue = new Uint8Array(nNodes);
    const baseExpInt = new Int16Array(nNodes);
    const durInt = new Int16Array(nNodes);
    const slipProbArr = new Float32Array(nNodes);
    const parentIdxs = topo.map((id) => nodeMap.get(id).requires.map((pid) => topoIdx.get(pid)));

    for (let i = 0; i < nNodes; i++) {
      const node = nodeMap.get(topo[i]);
      if (node.delivered) {
        isDelivered[i] = 1;
        baseExpInt[i] = diffDays(today, node.delivered, mode);
      } else {
        baseExpInt[i] = diffDays(today, node.expected, mode);
        durInt[i] = node.duration;
        const person = workloadByName.get(node.from);
        const reliability = person?.reliability ?? 0.9;
        const overloadRatio = person ? Math.max(0, (person.utilization - 85) / 100) : 0;
        const overdue = node.committed < today ? 1 : 0;
        isOverdue[i] = overdue;
        slipProbArr[i] = Math.min(0.85, (1 - reliability) + overloadRatio * 0.45 + (overdue ? 0.18 : 0));
      }
    }

    const clientIdxs = projectHandovers
      .filter((h) => h.to === 'Client')
      .map((h) => topoIdx.get(h.id))
      .filter((idx) => idx !== undefined);

    const rng = mulberry32(hashSeed(`${project.id}|${today}|${JSON.stringify(scenario)}|${mode}`));
    const simExp = new Int16Array(nNodes);
    const finishGaps = new Int16Array(trials);
    let onTimeCount = 0;
    let totalLate = 0;

    for (let t = 0; t < trials; t++) {
      for (let i = 0; i < nNodes; i++) {
        if (isDelivered[i]) {
          simExp[i] = baseExpInt[i];
          continue;
        }
        const u = rng();
        let delta = 0;
        if (u < slipProbArr[i]) {
          const mag = rng();
          delta = mag < 0.62 ? 1 : mag < 0.9 ? 2 : 3;
        } else if (u > 0.92 && durInt[i] >= 2 && !isOverdue[i]) {
          delta = -1;
        }

        const pids = parentIdxs[i];
        let predVal = -32000;
        for (let p = 0; p < pids.length; p++) {
          const v = simExp[pids[p]];
          if (v > predVal) predVal = v;
        }
        const predLimit = pids.length > 0 ? predVal + Math.max(0, durInt[i] + delta) : -32000;
        const baseNode = baseExpInt[i] + delta;
        let exp = baseNode > 0 ? baseNode : 0;
        if (predLimit > exp) exp = predLimit;
        simExp[i] = exp;
      }

      let simFinish = dueInt;
      if (clientIdxs.length > 0) {
        simFinish = -32000;
        for (let c = 0; c < clientIdxs.length; c++) {
          const v = simExp[clientIdxs[c]];
          if (v > simFinish) simFinish = v;
        }
      }
      const gap = simFinish - dueInt; // >0 means late
      finishGaps[t] = gap;
      if (gap <= 0) onTimeCount++;
      else totalLate += gap;
    }

    finishGaps.sort();
    const p50Gap = finishGaps[Math.floor(trials * 0.5)] ?? 0;
    const p90Gap = finishGaps[Math.floor(trials * 0.9)] ?? 0;

    return {
      onTimeProbability: Number((onTimeCount / trials).toFixed(3)),
      p50Date: addDays(project.due, p50Gap, mode),
      p90Date: addDays(project.due, p90Gap, mode),
      expectedSlipDays: Number((totalLate / trials).toFixed(2))
    };
  }

  return state.projects.map((project) => {
    const handovers = state.handovers
      .filter(({ projectId }) => projectId === project.id)
      .map(({ id }) => nodeMap.get(id));
    const clientHandoffs = handovers.filter(({ to }) => to === 'Client');
    const forecastDate = clientHandoffs.map(({ expected }) => expected).sort().at(-1) ?? project.due;
    const missed = handovers.filter(({ delivered, committed }) => !delivered && committed < today);
    const open = handovers.filter(({ delivered }) => !delivered);
    const buffer = diffDays(forecastDate, project.due, mode);

    // Cross-project exposure (incoming external predecessors OR outgoing external dependents)
    const incomingExternal = [...new Set(
      handovers.flatMap((h) => h.crossProjectParents).map((pid) => nodeMap.get(pid)?.projectId).filter(Boolean)
    )];
    const outgoingExternal = [...new Set(
      handovers.flatMap((h) => h.crossProjectChildren).map((cid) => nodeMap.get(cid)?.projectId).filter(Boolean)
    )];

    const criticalPath = handovers.filter((h) => h.isCritical).map((h) => h.id);
    const blocker = handovers[0]?.delivered ? '' : project.blocker;
    const allocatedHours = open.reduce((sum, h) => sum + (h.effortHours ?? 8), 0);

    const prob = simulateProjectProbabilities(project, handovers);

    // Composite risk score (0-100)
    const slipPenalty = buffer < 0 ? Math.min(48, Math.abs(buffer) * 18) : buffer === 0 ? 18 : 0;
    const missedPenalty = Math.min(24, missed.length * 14);
    const probPenalty = Math.round((1 - prob.onTimeProbability) * 28);
    const crossPenalty = (incomingExternal.length + outgoingExternal.length) > 0 && (buffer <= 0 || missed.length > 0) ? 10 : 0;
    const riskScore = project.stage === 'Delivered'
      ? 0
      : Math.min(100, slipPenalty + missedPenalty + probPenalty + crossPenalty);

    const riskLevel = project.stage === 'Delivered'
      ? 'Delivered'
      : (buffer < 0 || riskScore >= 60)
        ? 'Critical'
        : (missed.length > 0 || buffer === 0 || riskScore >= 32)
          ? 'Watch'
          : 'Healthy';

    return {
      ...project,
      blocker,
      allocatedHours,
      handovers,
      forecastDate,
      buffer,
      missed,
      open,
      criticalPath,
      incomingExternal,
      outgoingExternal,
      onTimeProbability: prob.onTimeProbability,
      p50Date: prob.p50Date,
      p90Date: prob.p90Date,
      expectedSlipDays: prob.expectedSlipDays,
      riskScore,
      riskLevel
    };
  });
}

/**
 * Build Today's Follow-Up Priority Radar:
 * Scores every open handover by urgency, downstream blast radius, cross-project impact,
 * critical-path membership, and owner overload, plus generates a ready-to-send check-in message.
 */
export function buildFollowUpRadar(state, now = new Date(), scheduledProjects = null) {
  const projects = scheduledProjects ?? schedule(state, now);
  const allHandovers = projects.flatMap((p) => p.handovers);
  const workload = computeWorkload(state, now, allHandovers);
  const loadMap = new Map(workload.map((w) => [w.name, w]));
  const today = dayOffset(0, now);

  const items = [];
  for (const project of projects) {
    if (project.stage === 'Delivered') continue;
    for (const h of project.handovers) {
      if (h.delivered) continue;
      const downstream = affectedHandovers(state, h.id);
      const crossProjects = [...new Set(downstream.filter((d) => d.crossProject).map((d) => d.projectId))];
      const daysUntilCommitted = dayGap(today, h.committed);
      const overdueDays = Math.max(0, -daysUntilCommitted);
      const ownerLoad = loadMap.get(h.from);

      // Priority scoring formula (0-100)
      let score = 0;
      if (overdueDays > 0) score += Math.min(40, 22 + overdueDays * 8);
      else if (daysUntilCommitted <= 1) score += 20;
      else if (daysUntilCommitted <= 2) score += 12;

      if (h.isCritical) score += 22;
      if (project.buffer < 0) score += Math.min(18, Math.abs(project.buffer) * 7);
      score += Math.min(15, downstream.length * 3.5);
      if (crossProjects.length > 0) score += 14;
      if (ownerLoad && ownerLoad.overloadHours > 0) score += 8;
      if (h.waiting.length === 0) score += 6; // Actionable immediately (not blocked upstream)
      else score -= 10; // Upstream still pending

      const urgencyScore = Math.max(5, Math.min(100, Math.round(score)));
      const tier = urgencyScore >= 72 ? 'Urgent today' : urgencyScore >= 45 ? 'Check in soon' : 'Monitor';

      const waitingPeople = [...new Set([
        h.to,
        ...downstream.map((d) => d.to).filter((t) => t !== 'Client')
      ])];

      const impactSummary = crossProjects.length
        ? `Blocks ${downstream.length} downstream handover(s) across ${project.id} and ${crossProjects.join(', ')}`
        : downstream.length
          ? `Blocks ${downstream.length} downstream handover(s) before ${project.client} delivery (${project.due})`
          : `Final client delivery milestone for ${project.client} (${project.due})`;

      const messageTemplate = overdueDays > 0
        ? `Hi ${h.from.split(' ')[0]} — quick check on "${h.title}" (${h.id} for ${project.client}). It was agreed for ${h.committed} and ${h.to} is waiting to start downstream work${crossProjects.length ? ` (also impacting ${crossProjects.join(', ')})` : ''}. Can we align on a confirmed handoff time today so we protect the ${project.due} client date?`
        : `Hi ${h.from.split(' ')[0]} — checking in ahead of "${h.title}" (${h.id} for ${project.client}, due ${h.committed}). ${h.to} is lined up next. Are you on track or do you need anything unblocked today?`;

      items.push({
        handoverId: h.id,
        projectId: project.id,
        projectTitle: project.title,
        client: project.client,
        title: h.title,
        from: h.from,
        to: h.to,
        committed: h.committed,
        expected: h.expected,
        overdueDays,
        daysUntilCommitted,
        isCritical: h.isCritical,
        actionableNow: h.waiting.length === 0,
        blockedBy: h.waiting,
        downstreamCount: downstream.length,
        crossProjects,
        waitingPeople,
        ownerUtilization: ownerLoad?.utilization ?? 0,
        urgencyScore,
        tier,
        impactSummary,
        messageTemplate,
        projectBuffer: project.buffer
      });
    }
  }

  return items.sort((a, b) => b.urgencyScore - a.urgencyScore || a.committed.localeCompare(b.committed));
}

/**
 * Automatically synthesize, simulate, and rank counterfactual recovery strategies
 * for an at-risk or watched project.
 */
export function synthesizeRecoveries(state, projectId, now = new Date()) {
  const baselineProjects = schedule(state, now, {}, { monteCarloTrials: 180 });
  const target = baselineProjects.find((p) => p.id === projectId);
  if (!target || target.stage === 'Delivered') return [];

  const today = dayOffset(0, now);
  const crossProjectBlocked = target.handovers.find(
    (h) => !h.delivered && h.isCritical && h.crossProjectParents.length > 0
  );
  const bottleneck =
    target.missed[0] ??
    crossProjectBlocked ??
    target.handovers.find((h) => !h.delivered && h.isCritical && h.waiting.length === 0) ??
    target.open[0];
  if (!bottleneck) return [];

  // Walk upstream if bottleneck is triggered by an unresolved cross-project predecessor
  let rootHandover = bottleneck;
  if (bottleneck.crossProjectParents.length > 0) {
    const extParent = state.handovers.find((h) => h.id === bottleneck.crossProjectParents[0] && !h.delivered);
    if (extParent) {
      let cursor = extParent;
      while (cursor.requires.length > 0) {
        const openReq = cursor.requires
          .map((rid) => state.handovers.find((h) => h.id === rid))
          .find((h) => h && !h.delivered);
        if (!openReq) break;
        cursor = openReq;
      }
      rootHandover = cursor;
    }
  }

  const strategies = [];
  const allBaseHandovers = baselineProjects.flatMap((p) => p.handovers);
  const baseWorkload = computeWorkload(state, now, allBaseHandovers);

  const countSavedProjects = (simProjects) =>
    simProjects.filter((sp) => {
      const bp = baselineProjects.find((p) => p.id === sp.id);
      return bp && bp.buffer < 0 && sp.buffer >= 0;
    }).map((p) => p.id);

  // Strategy 1: Expedite / Crash Bottleneck to Today
  const crashSim = schedule(state, now, { [rootHandover.id]: today }, { monteCarloTrials: 180 });
  const crashProject = crashSim.find((p) => p.id === projectId);
  const crashDelta = crashProject.buffer - target.buffer;
  if (crashDelta > 0 || target.buffer < 0) {
    const saved = countSavedProjects(crashSim);
    const ownerLoad = baseWorkload.find((w) => w.name === rootHandover.from);
    const feasibility = Math.max(
      0.52,
      Math.min(0.92, 0.84 - (ownerLoad?.overloadHours ?? 0) * 0.025 - (crashProject.buffer === 0 ? 0.08 : 0))
    );
    strategies.push({
      id: `crash-${rootHandover.id}`,
      type: 'Expedite handover',
      title: `Expedite ${rootHandover.title} (${rootHandover.id}) to today`,
      targetHandoverId: rootHandover.id,
      targetProjectId: rootHandover.projectId,
      owner: rootHandover.from,
      recipient: rootHandover.to,
      proposedDate: today,
      beforeForecast: target.forecastDate,
      afterForecast: crashProject.forecastDate,
      beforeBuffer: target.buffer,
      afterBuffer: crashProject.buffer,
      bufferRestored: crashDelta,
      onTimeProbabilityAfter: crashProject.onTimeProbability,
      crossProjectsSaved: saved,
      feasibilityConfidence: Number(feasibility.toFixed(2)),
      rationale: `Same-day transfer of ${rootHandover.id} (${rootHandover.from} → ${rootHandover.to}) moves ${projectId} forecast from ${target.forecastDate} to ${crashProject.forecastDate} (${crashProject.buffer >= 0 ? `${crashProject.buffer}d buffer` : `${Math.abs(crashProject.buffer)}d late`})${saved.length > 1 ? ` and protects ${saved.join(' + ')}` : ''}.`,
      tradeoff: crashProject.buffer === 0
        ? 'Restores deadline with 0d remaining buffer; requires confirming press/downstream availability.'
        : 'Restores positive schedule cushion with minimal workflow disruption.'
    });
  }

  // Strategy 2: Fast-Track / Parallelize Downstream Successor (Overlap by 1d)
  const downstream = affectedHandovers(state, rootHandover.id).find((h) => !h.delivered && h.duration >= 2);
  if (downstream) {
    const reducedDuration = Math.max(1, downstream.duration - 1);
    const tomorrow = dayOffset(1, now);
    const fastSim = schedule(
      state,
      now,
      { [rootHandover.id]: tomorrow },
      { durationOverrides: { [downstream.id]: reducedDuration }, monteCarloTrials: 180 }
    );
    const fastProject = fastSim.find((p) => p.id === projectId);
    const saved = countSavedProjects(fastSim);
    strategies.push({
      id: `fasttrack-${downstream.id}`,
      type: 'Fast-track overlap',
      title: `Parallelize ${downstream.title} (${downstream.id}) on preliminary spec`,
      targetHandoverId: downstream.id,
      targetProjectId: downstream.projectId,
      owner: downstream.from,
      recipient: downstream.to,
      proposedDate: tomorrow,
      beforeForecast: target.forecastDate,
      afterForecast: fastProject.forecastDate,
      beforeBuffer: target.buffer,
      afterBuffer: fastProject.buffer,
      bufferRestored: fastProject.buffer - target.buffer,
      onTimeProbabilityAfter: fastProject.onTimeProbability,
      crossProjectsSaved: saved,
      feasibilityConfidence: 0.78,
      rationale: `Start ${downstream.from} on ${downstream.id} using a locked preliminary spec while ${rootHandover.id} finalizes by tomorrow (${tomorrow}), compressing sequential duration from ${downstream.duration}d to ${reducedDuration}d.`,
      tradeoff: 'Higher feasibility than same-day crash if vendor sign-off lands tomorrow morning; minor rework risk if spec changes.'
    });
  }

  // Strategy 3: Skill-Matched Reassignment to Relieve Overloaded Specialist
  const projectOwners = [...new Set(target.open.map((h) => h.from))];
  const overloadedOwners = baseWorkload
    .filter((w) => projectOwners.includes(w.name) && (w.overloadHours > 0 || w.collisions.length > 0))
    .sort((a, b) => b.utilization - a.utilization);

  let bestReassign = null;
  for (const overloadedOwner of overloadedOwners) {
    // Search all open handovers of that overloaded person (preferring non-target-project tasks first to free capacity!)
    const candidates = allBaseHandovers
      .filter((h) => !h.delivered && h.from === overloadedOwner.name)
      .sort((a, b) => Number(a.projectId === projectId) - Number(b.projectId === projectId));

    for (const candidateTask of candidates) {
      const helper = baseWorkload
        .filter((w) =>
          w.name !== overloadedOwner.name &&
          w.name !== candidateTask.to &&
          w.skills.includes(candidateTask.skill) &&
          w.hours + (candidateTask.effortHours ?? 8) <= w.capacity + 2
        )
        .sort((a, b) => a.utilization - b.utilization)[0];
      if (helper) {
        bestReassign = { overloadedOwner, candidateTask, helper };
        break;
      }
    }
    if (bestReassign) break;
  }

  if (bestReassign) {
    const { overloadedOwner, candidateTask, helper } = bestReassign;
    const reassignSim = schedule(
      state,
      now,
      {},
      { ownerOverrides: { [candidateTask.id]: helper.name }, monteCarloTrials: 180 }
    );
    const reassignProject = reassignSim.find((p) => p.id === projectId);
    strategies.push({
      id: `reassign-${candidateTask.id}`,
      type: 'Resource rebalance',
      title: `Reassign ${candidateTask.title} (${candidateTask.id}) from ${overloadedOwner.name} to ${helper.name}`,
      targetHandoverId: candidateTask.id,
      targetProjectId: candidateTask.projectId,
      owner: helper.name,
      previousOwner: overloadedOwner.name,
      recipient: candidateTask.to,
      proposedDate: candidateTask.committed,
      beforeForecast: target.forecastDate,
      afterForecast: reassignProject.forecastDate,
      beforeBuffer: target.buffer,
      afterBuffer: reassignProject.buffer,
      bufferRestored: reassignProject.buffer - target.buffer,
      onTimeProbabilityAfter: reassignProject.onTimeProbability,
      crossProjectsSaved: countSavedProjects(reassignSim),
      feasibilityConfidence: 0.87,
      rationale: `${overloadedOwner.name} is at ${overloadedOwner.utilization}% utilization (${overloadedOwner.hours}/${overloadedOwner.capacity}h). ${helper.name} holds matching "${candidateTask.skill}" skill at ${helper.utilization}% load (${helper.hours}/${helper.capacity}h) and can absorb ${candidateTask.effortHours}h cleanly.`,
      tradeoff: `Frees ${candidateTask.effortHours}h for ${overloadedOwner.name} to focus on ${projectId} critical-path delivery without pushing ${helper.name} into burnout.`
    });
  }

  // Strategy 4: Proactive High-Confidence Client Re-baseline (when buffer < 0)
  if (target.buffer < 0) {
    strategies.push({
      id: `rebaseline-${projectId}`,
      type: 'Proactive client alignment',
      title: `Proactively re-baseline ${target.client} delivery to ${target.p90Date}`,
      targetHandoverId: target.handovers.find((h) => h.to === 'Client')?.id ?? bottleneck.id,
      targetProjectId: projectId,
      owner: target.owner,
      recipient: 'Client',
      proposedDate: target.p90Date,
      beforeForecast: target.forecastDate,
      afterForecast: target.p90Date,
      beforeBuffer: target.buffer,
      afterBuffer: dayGap(target.forecastDate, target.p90Date),
      bufferRestored: Math.max(0, dayGap(target.due, target.p90Date)),
      onTimeProbabilityAfter: 0.92,
      crossProjectsSaved: [],
      feasibilityConfidence: 0.94,
      rationale: `If internal crash/fast-track is rejected by the team, notify ${target.client} today — ${Math.max(1, dayGap(today, target.due))}d BEFORE the ${target.due} deadline — proposing P90 high-confidence date ${target.p90Date}.`,
      tradeoff: 'Protects studio credibility and print quality by avoiding surprise post-deadline escalations.'
    });
  }

  return strategies.sort((a, b) => {
    const aProtects = a.afterBuffer >= 0 && a.type !== 'Proactive client alignment' ? 1 : 0;
    const bProtects = b.afterBuffer >= 0 && b.type !== 'Proactive client alignment' ? 1 : 0;
    return (
      bProtects - aProtects ||
      b.crossProjectsSaved.length - a.crossProjectsSaved.length ||
      b.bufferRestored - a.bufferRestored ||
      b.feasibilityConfidence - a.feasibilityConfidence
    );
  });
}
