const workspace = document.querySelector('#workspace');
const agentForm = document.querySelector('#agent-form');
const questionInput = document.querySelector('#question');
const agentFeed = document.querySelector('#agent-feed');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);

const pretty = (date) => {
  if (!date) return '—';
  const iso = date.length === 10 ? `${date}T00:00:00Z` : date;
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(iso));
};

const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const tag = (label, tone = '') => `<span class="tag ${tone}">${esc(label)}</span>`;
const pct = (val) => `${Math.round((val ?? 0) * 100)}%`;

let state = null;
let benchmarkData = null;
let portfolioFilter = 'all';
let portfolioSearch = '';
let selectedPersonFilter = 'all';
let highlightedHandoverId = null;
let agentHistory = [];
let noticeTimer;

function flash(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}

async function request(path, payload) {
  const response = await fetch(`/api/${path}`, payload === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function statusTag(project) {
  if (project.stage === 'Delivered') return tag('Delivered', 'good');
  if (project.riskLevel === 'Critical') return tag(`Slip ${Math.abs(project.buffer)}d`, 'danger');
  if (project.riskLevel === 'Watch') return tag('Watch', 'warn');
  return tag(project.stage, 'brand');
}

function probTone(p) {
  return p >= 0.78 ? 'good' : p >= 0.5 ? 'warn' : 'danger';
}

// ============================================================================
// VIEW 1: DELIVERY COMMAND CENTER (#portfolio)
// ============================================================================

function renderPortfolio() {
  const active = state.projects.filter((p) => p.stage !== 'Delivered');
  const missedTotal = active.reduce((sum, p) => sum + p.missed.length, 0);
  const atRiskCount = active.filter((p) => p.buffer < 0).length;
  const avgOnTime = active.length
    ? active.reduce((sum, p) => sum + p.onTimeProbability, 0) / active.length
    : 1;
  const crossExposedCount = active.filter((p) => p.incomingExternal.length > 0 && p.buffer < 0).length;

  const query = portfolioSearch.trim().toLowerCase();
  const visible = state.projects.filter((project) => {
    const matchesFilter =
      portfolioFilter === 'all' ||
      (portfolioFilter === 'active' && project.stage !== 'Delivered') ||
      (portfolioFilter === 'risk' && (project.riskLevel === 'Critical' || project.riskLevel === 'Watch')) ||
      (portfolioFilter === 'cross' && (project.incomingExternal.length > 0 || project.outgoingExternal.length > 0));
    const matchesSearch = !query ||
      project.title.toLowerCase().includes(query) ||
      project.client.toLowerCase().includes(query) ||
      project.id.toLowerCase().includes(query) ||
      project.owner.toLowerCase().includes(query);
    return matchesFilter && matchesSearch;
  });

  const topRisk = state.risks[0];
  const overloadedPeople = state.workload.filter((w) => w.overloadHours > 0);

  return `
    <div class="page-head">
      <div>
        <h1>Delivery Command Center</h1>
        <p class="page-lead">Track commitments, spot cross-project handover cascades early, and protect client launch dates across ${esc(state.studioName)}.</p>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <span class="kpi-label">Active projects</span>
        <strong class="kpi-value">${active.length}</strong>
        <span class="kpi-foot">${state.projects.length - active.length} verified delivered</span>
      </div>
      <div class="kpi ${missedTotal > 0 ? 'danger' : 'good'}">
        <span class="kpi-label">Missed handovers</span>
        <strong class="kpi-value">${missedTotal}</strong>
        <span class="kpi-foot">${state.followUpRadar.filter((r) => r.tier === 'Urgent today').length} urgent follow-up(s)</span>
      </div>
      <div class="kpi ${atRiskCount > 0 ? 'danger' : 'good'}">
        <span class="kpi-label">Client dates at risk</span>
        <strong class="kpi-value">${atRiskCount}</strong>
        <span class="kpi-foot">${crossExposedCount ? `Includes ${crossExposedCount} cross-project ripple` : 'All linked projects clear'}</span>
      </div>
      <div class="kpi ${avgOnTime >= 0.75 ? 'good' : 'warn'}">
        <span class="kpi-label">Avg P(On-Time)</span>
        <strong class="kpi-value">${pct(avgOnTime)}</strong>
        <span class="kpi-foot">300-trial Monte Carlo CPM</span>
      </div>
    </div>

    ${topRisk ? `
    <section class="intervention-banner" aria-label="Top delivery intervention">
      <div>
        <div class="intervention-kicker">Priority Intervention · Risk Score ${topRisk.riskScore}/100</div>
        <h2>${esc(topRisk.project.id)} · ${esc(topRisk.project.title)} (${esc(topRisk.project.client)})</h2>
        <p>${esc(topRisk.flags.join(' · '))}</p>
      </div>
      <div class="intervention-actions">
        <a class="btn" href="#project/${esc(topRisk.project.id)}">Inspect dependency graph →</a>
        <button type="button" class="btn primary" data-agent-ask="How can we recover the ${esc(topRisk.project.id)} deadline and protect linked projects?">Run AI recovery</button>
      </div>
    </section>` : ''}

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Creative Portfolio</h2>
          <p class="panel-sub">Deterministic CPM critical path paired with probabilistic on-time confidence.</p>
        </div>
        <div class="toolbar">
          <label class="visually-hidden" for="portfolio-search">Search projects</label>
          <input id="portfolio-search" type="search" placeholder="Filter by client, ID, owner…" value="${esc(portfolioSearch)}">
          <label class="visually-hidden" for="portfolio-filter">Filter projects</label>
          <select id="portfolio-filter">
            ${[
              ['all', 'All projects'],
              ['active', 'Active only'],
              ['risk', 'At risk & watch'],
              ['cross', 'Cross-project linked']
            ].map(([val, label]) => `<option value="${val}" ${portfolioFilter === val ? 'selected' : ''}>${label}</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="project-list">
        ${visible.length ? visible.map((p) => `
          <a class="project-row" href="#project/${esc(p.id)}">
            <span class="project-monogram ${esc(p.accent)}" aria-hidden="true">${esc(p.id.replace('SF-', ''))}</span>
            <span class="project-title-cell">
              <strong>${esc(p.title)}</strong>
              <span class="project-meta">
                <span>${esc(p.client)}</span>
                <span>·</span>
                <span>${esc(p.discipline)}</span>
                <span>·</span>
                <span>${esc(p.owner)}</span>
                ${p.outgoingExternal.length ? tag(`Blocks ${p.outgoingExternal.join(', ')}`, 'cobalt') : ''}
                ${p.incomingExternal.length ? tag(`Depends on ${p.incomingExternal.join(', ')}`, 'cobalt') : ''}
              </span>
            </span>
            <span class="prob-cell">
              <span class="prob-label"><span>P(On-Time)</span><strong>${pct(p.onTimeProbability)}</strong></span>
              <span class="bar-track"><span class="bar-fill ${probTone(p.onTimeProbability)}" style="width:${Math.round(p.onTimeProbability * 100)}%"></span></span>
            </span>
            <span>${statusTag(p)}</span>
            <span class="date-cell">
              <strong>${pretty(p.forecastDate)}</strong>
              <small>Due ${pretty(p.due)}</small>
            </span>
            <span class="row-chevron" aria-hidden="true">›</span>
          </a>
        `).join('') : '<p class="panel-sub">No projects match the active filter.</p>'}
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Team Workload &amp; Cross-Project Contention</h2>
          <p class="panel-sub">Computed directly from open handover effort hours (not project-owner estimates). ${overloadedPeople.length ? `${overloadedPeople.length} specialist(s) over capacity.` : 'All specialists within capacity.'}</p>
        </div>
        <button type="button" class="btn sm subtle" data-agent-ask="Who is over capacity and how should we rebalance?">Ask AI to rebalance</button>
      </div>

      <div class="workload-grid">
        ${state.workload.map((w) => {
          const fillTone = w.overloadHours > 0 ? 'danger' : w.utilization >= 85 ? 'warn' : 'good';
          return `
          <article class="member-card">
            <div class="member-top">
              <div>
                <strong>${esc(w.name)}</strong>
                <small>${esc(w.role)} · Reliability ${pct(w.reliability)}</small>
              </div>
              <div class="member-hours">
                ${w.hours}/${w.capacity}h
                <div>${w.overloadHours > 0 ? tag(`+${w.overloadHours}h over`, 'danger') : w.spareHours >= 8 ? tag(`${w.spareHours}h spare`, 'good') : tag(`${w.utilization}%`, 'warn')}</div>
              </div>
            </div>
            <div class="bar-track">
              <div class="bar-fill ${fillTone}" style="width:${Math.min(100, w.utilization)}%"></div>
            </div>
            <div class="member-foot">
              <span>${w.openCommitments} open handover(s) · ${w.activeProjects.join(', ') || 'No active queue'}</span>
              ${w.collisions.length ? tag(`${w.collisions.length} date collision`, 'danger') : ''}
            </div>
            <div class="skill-row">
              ${w.skills.map((s) => `<span class="skill-chip">${esc(s)}</span>`).join('')}
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>`;
}

// ============================================================================
// VIEW 2: PROJECT DEEP-DIVE + INTERACTIVE SVG DAG + RECOVERY PLAYBOOKS
// ============================================================================

function renderDependencyDagSvg(project) {
  const allById = new Map(state.projects.flatMap((p) => p.handovers).map((h) => [h.id, h]));

  // Include local handovers + immediate cross-project upstream/downstream bridges
  const localIds = new Set(project.handovers.map((h) => h.id));
  const extraIds = new Set();
  for (const h of project.handovers) {
    for (const pid of h.crossProjectParents) extraIds.add(pid);
    for (const cid of h.crossProjectChildren) extraIds.add(cid);
  }
  const nodes = [
    ...[...extraIds].map((id) => allById.get(id)).filter(Boolean),
    ...project.handovers
  ];
  const nodeIds = new Set(nodes.map((n) => n.id));

  // Topological column layout
  const colOf = new Map();
  const getCol = (id, depth = 0) => {
    if (colOf.has(id)) return colOf.get(id);
    if (depth > 10) return 0;
    const n = allById.get(id);
    const parents = (n?.requires ?? []).filter((pid) => nodeIds.has(pid));
    const col = parents.length ? Math.max(...parents.map((pid) => getCol(pid, depth + 1))) + 1 : 0;
    colOf.set(id, col);
    return col;
  };
  for (const n of nodes) getCol(n.id);

  const columns = new Map();
  for (const n of nodes) {
    const c = colOf.get(n.id);
    if (!columns.has(c)) columns.set(c, []);
    columns.get(c).push(n);
  }

  const maxCol = Math.max(0, ...columns.keys());
  const maxRows = Math.max(1, ...[...columns.values()].map((arr) => arr.length));
  const nodeW = 192;
  const nodeH = 74;
  const colGap = 54;
  const rowGap = 24;
  const padX = 18;
  const padY = 18;

  const svgW = padX * 2 + (maxCol + 1) * nodeW + maxCol * colGap;
  const svgH = padY * 2 + maxRows * nodeH + (maxRows - 1) * rowGap;

  const pos = new Map();
  for (const [col, list] of columns.entries()) {
    const totalH = list.length * nodeH + (list.length - 1) * rowGap;
    const startY = (svgH - totalH) / 2;
    list.forEach((n, idx) => {
      pos.set(n.id, {
        x: padX + col * (nodeW + colGap),
        y: startY + idx * (nodeH + rowGap)
      });
    });
  }

  // Edges
  const edges = [];
  for (const n of nodes) {
    for (const pid of n.requires) {
      if (!pos.has(pid)) continue;
      const from = pos.get(pid);
      const to = pos.get(n.id);
      const parentNode = allById.get(pid);
      const isCross = parentNode.projectId !== n.projectId;
      const isCrit = parentNode.isCritical && n.isCritical;
      const x1 = from.x + nodeW;
      const y1 = from.y + nodeH / 2;
      const x2 = to.x;
      const y2 = to.y + nodeH / 2;
      const mx = (x1 + x2) / 2;
      const stroke = isCross ? '#234e7a' : isCrit ? '#b83b1d' : '#b7afa3';
      const dash = isCross ? 'stroke-dasharray="5 4"' : '';
      edges.push(`<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" fill="none" stroke="${stroke}" stroke-width="${isCrit || isCross ? 2.2 : 1.5}" ${dash} marker-end="url(#arrow-${isCross ? 'cross' : isCrit ? 'crit' : 'norm'})"/>`);
    }
  }

  // Nodes
  const nodeEls = nodes.map((n) => {
    const { x, y } = pos.get(n.id);
    const isExt = !localIds.has(n.id);
    const isMissed = !n.delivered && n.committed < state.today;
    const fill = isExt
      ? '#e8f0f8'
      : n.delivered
        ? '#e5f4ee'
        : isMissed
          ? '#fbebe6'
          : n.isCritical
            ? '#fff9f5'
            : '#ffffff';
    const stroke = isExt
      ? '#234e7a'
      : n.delivered
        ? '#16684c'
        : isMissed || n.isCritical
          ? '#b83b1d'
          : '#d3cbbd';
    const shortTitle = n.title.length > 23 ? `${n.title.slice(0, 22)}…` : n.title;
    const statusLabel = n.delivered ? 'Verified' : isMissed ? 'Missed' : n.isCritical ? `Critical · float ${n.totalFloat}d` : `Float +${n.totalFloat}d`;

    return `
      <g class="dag-node" data-focus-handover="${esc(n.id)}" data-node-project="${esc(n.projectId)}" style="cursor:pointer">
        <rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="10" fill="${fill}" stroke="${stroke}" stroke-width="${n.isCritical || isExt ? 1.8 : 1.2}" ${isExt ? 'stroke-dasharray="4 3"' : ''}/>
        <text x="${x + 11}" y="${y + 19}" font-family="JetBrains Mono, monospace" font-size="10.5" font-weight="600" fill="${isExt ? '#234e7a' : '#6c655d'}">${esc(n.id)}${isExt ? ` · ${esc(n.projectId)}` : ''}</text>
        <text x="${x + nodeW - 11}" y="${y + 19}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10" font-weight="600" fill="${n.delivered ? '#16684c' : isMissed ? '#b83b1d' : '#49433d'}">${esc(pretty(n.expected))}</text>
        <text x="${x + 11}" y="${y + 39}" font-family="Plus Jakarta Sans, sans-serif" font-size="12" font-weight="700" fill="#1a1715">${esc(shortTitle)}</text>
        <text x="${x + 11}" y="${y + 58}" font-family="Plus Jakarta Sans, sans-serif" font-size="10.5" fill="#6c655d">${esc(n.from.split(' ')[0])} → ${esc(n.to.split(' ')[0])} · ${esc(statusLabel)}</text>
      </g>`;
  });

  return `
    <div class="dag-wrap">
      <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" style="min-width:${Math.min(svgW, 680)}px; height:auto; display:block;" role="img" aria-label="Critical-path handover dependency graph for ${esc(project.title)}">
        <defs>
          <marker id="arrow-norm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#b7afa3"/></marker>
          <marker id="arrow-crit" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#b83b1d"/></marker>
          <marker id="arrow-cross" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#234e7a"/></marker>
        </defs>
        ${edges.join('')}
        ${nodeEls.join('')}
      </svg>
      <div class="dag-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:#fbebe6;border:1.5px solid #b83b1d"></span>Missed / Critical Path</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#e8f0f8;border:1.5px dashed #234e7a"></span>Cross-Project Link</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#e5f4ee;border:1.5px solid #16684c"></span>Verified Delivered</span>
        <span class="legend-item">Click any node to focus handover</span>
      </div>
    </div>`;
}

function renderProjectDetail(project) {
  const strategies = state.recoveriesByProject?.[project.id] ?? [];
  const allById = new Map(state.projects.flatMap((p) => p.handovers).map((h) => [h.id, h]));

  return `
    <a class="back-link" href="#portfolio">← Back to Command Center</a>
    <div class="page-head">
      <div>
        <h1>${esc(project.title)}</h1>
        <p class="page-lead">${esc(project.id)} · ${esc(project.client)} · ${esc(project.discipline)} · Lead: ${esc(project.owner)}<br>${esc(project.description)}</p>
      </div>
      <div class="toolbar">
        <button type="button" class="btn sm" data-add-handover="${esc(project.id)}">+ Add handover</button>
        <button type="button" class="btn sm primary" data-agent-ask="Trace downstream impact and recovery plan for ${esc(project.id)}">Ask Agent about ${esc(project.id)}</button>
      </div>
    </div>

    <div class="kpi-grid">
      <div class="kpi">
        <span class="kpi-label">Client promise</span>
        <strong class="kpi-value">${pretty(project.due)}</strong>
        <span class="kpi-foot">${esc(project.stage)} · ${project.allocatedHours}h open</span>
      </div>
      <div class="kpi ${project.buffer < 0 ? 'danger' : project.buffer === 0 ? 'warn' : 'good'}">
        <span class="kpi-label">CPM forecast</span>
        <strong class="kpi-value">${pretty(project.forecastDate)}</strong>
        <span class="kpi-foot">${project.buffer < 0 ? `${Math.abs(project.buffer)}d projected slip` : `${project.buffer}d schedule buffer`}</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">P90 conservative</span>
        <strong class="kpi-value">${pretty(project.p90Date)}</strong>
        <span class="kpi-foot">Expected slip ${project.expectedSlipDays}d</span>
      </div>
      <div class="kpi ${probTone(project.onTimeProbability)}">
        <span class="kpi-label">P(On-Time)</span>
        <strong class="kpi-value">${pct(project.onTimeProbability)}</strong>
        <span class="kpi-foot">Risk score ${project.riskScore}/100</span>
      </div>
    </div>

    ${project.blocker && project.open.length ? `
    <section class="intervention-banner">
      <div>
        <div class="intervention-kicker">Active Blocker Reported</div>
        <h2>${esc(project.blocker)}</h2>
        ${project.outgoingExternal.length ? `<p>Cross-project spillover warning: delays here propagate directly into <strong>${esc(project.outgoingExternal.join(', '))}</strong>.</p>` : ''}
      </div>
    </section>` : ''}

    ${project.incomingExternal.length && project.buffer < 0 ? `
    <section class="intervention-banner">
      <div>
        <div class="intervention-kicker">Cross-Project Upstream Spillover</div>
        <h2>Slipping due to external dependency from ${esc(project.incomingExternal.join(', '))}</h2>
        <p>Even with zero local missed handovers, upstream work in ${esc(project.incomingExternal.join(', '))} pushes this launch to ${pretty(project.forecastDate)}.</p>
      </div>
      <div class="intervention-actions">
        <a class="btn" href="#project/${esc(project.incomingExternal[0])}">Open ${esc(project.incomingExternal[0])} →</a>
      </div>
    </section>` : ''}

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Critical-Path Dependency Graph</h2>
          <p class="panel-sub">Shows intra-project CPM chain and linked cross-project upstream/downstream bridges.</p>
        </div>
        ${project.criticalPath.length ? tag(`Critical path: ${project.criticalPath.join(' → ')}`, 'danger') : tag('Delivered', 'good')}
      </div>
      ${renderDependencyDagSvg(project)}
    </section>

    ${strategies.length ? `
    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>AI Counterfactual Recovery Playbooks</h2>
          <p class="panel-sub">Ranked mitigation strategies simulated across all affected projects with feasibility confidence.</p>
        </div>
      </div>
      <div class="recovery-grid">
        ${strategies.map((s, idx) => `
          <article class="recovery-card">
            <div class="handover-head">
              ${tag(`#${idx + 1} · ${s.type}`, idx === 0 ? 'brand' : '')}
              ${tag(`${pct(s.feasibilityConfidence)} feasible`, s.feasibilityConfidence >= 0.8 ? 'good' : 'warn')}
            </div>
            <h3>${esc(s.title)}</h3>
            <p>${esc(s.rationale)}</p>
            <div class="recovery-metrics">
              ${tag(`Forecast ${pretty(s.beforeForecast)} → ${pretty(s.afterForecast)}`, s.afterBuffer >= 0 ? 'good' : 'warn')}
              ${s.crossProjectsSaved.length > 1 ? tag(`Protects ${s.crossProjectsSaved.join(' + ')}`, 'cobalt') : ''}
            </div>
            <p class="panel-sub">${esc(s.tradeoff)}</p>
            <div class="recovery-actions">
              <button type="button" class="btn sm" data-handover="${esc(s.targetHandoverId)}" data-action="scenario" data-prefill-date="${esc(s.proposedDate)}">Simulate date</button>
              <button type="button" class="btn sm primary" data-draft-strategy='${esc(JSON.stringify({ projectId: project.id, handoverId: s.targetHandoverId, strategy: s }))}'>Draft approval task</button>
            </div>
          </article>
        `).join('')}
      </div>
    </section>` : ''}

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Commitments &amp; Handovers</h2>
          <p class="panel-sub">Every commitment tracks outgoing owner, waiting recipient, CPM slack, agreement attestation, and verified delivery evidence.</p>
        </div>
      </div>
      <div class="card-stack">
        ${project.handovers.map((h) => {
          const waitingLabels = h.waiting.map((id) => {
            const p = allById.get(id);
            return p ? `${p.id} ${p.title}${p.projectId !== project.id ? ` (${p.projectId})` : ''}` : id;
          });
          const status = h.delivered
            ? tag('Verified', 'good')
            : h.committed < state.today
              ? tag('Missed', 'danger')
              : h.late > 0
                ? tag(`Forecast +${h.late}d`, 'danger')
                : h.waiting.length
                  ? tag('Waiting upstream', 'warn')
                  : tag('On track', 'brand');
          return `
          <article class="handover-card ${highlightedHandoverId === h.id ? 'highlight' : ''}" id="handover-${esc(h.id)}">
            <div class="handover-head">
              <div>
                <h3>${esc(h.title)}</h3>
                <div class="handover-meta">
                  <span class="mono">${esc(h.id)}</span>
                  <span>·</span>
                  <span><strong>${esc(h.from)}</strong> → <strong>${esc(h.to)}</strong></span>
                  <span>·</span>
                  <span>${h.effortHours}h (${esc(h.skill)})</span>
                  ${h.isCritical ? tag(`Critical · float ${h.totalFloat}d`, 'danger') : !h.delivered ? tag(`Float +${h.totalFloat}d`, '') : ''}
                </div>
              </div>
              ${status}
            </div>
            <p>
              Agreed <strong class="mono">${pretty(h.committed)}</strong> ·
              ${h.delivered ? 'Delivered' : 'Forecast'} <strong class="mono">${pretty(h.expected)}</strong>
              ${h.requires.length ? ` · ${h.duration}d after prerequisites` : ''}
            </p>
            ${waitingLabels.length ? `<p><strong>Waiting on:</strong> ${esc(waitingLabels.join(', '))}</p>` : ''}
            ${h.crossProjectChildren.length ? `<p><strong>Cross-project impact:</strong> Downstream handover(s) <span class="mono">${esc(h.crossProjectChildren.join(', '))}</span> in linked project(s) depend on this delivery.</p>` : ''}
            ${h.revisionNote ? `<p><strong>Recorded agreement:</strong> ${esc(h.revisionNote.note)} (was ${pretty(h.revisionNote.previousDate)})</p>` : ''}
            ${h.delivered
              ? `<p><strong>Delivery evidence:</strong> ${esc(h.evidence)}</p>`
              : `<div class="action-row">
                  <button type="button" class="btn sm" data-handover="${esc(h.id)}" data-action="scenario">Simulate date</button>
                  <button type="button" class="btn sm" data-handover="${esc(h.id)}" data-action="revise">Record agreement</button>
                  <button type="button" class="btn sm" data-handover="${esc(h.id)}" data-action="reassign">Reassign owner</button>
                  <button type="button" class="btn sm primary" data-handover="${esc(h.id)}" data-action="deliver" ${h.waiting.length ? 'disabled title="Verify upstream prerequisites first"' : ''}>Verify delivery</button>
                </div>`}
          </article>`;
        }).join('')}
      </div>
    </section>`;
}

// ============================================================================
// VIEW 3: FOLLOW-UP RADAR & WHO-OWES-WHOM COMMITMENT MATRIX (#radar)
// ============================================================================

function renderRadar() {
  const radar = state.followUpRadar;
  const openHandovers = state.projects.flatMap((p) => p.handovers).filter((h) => !h.delivered);
  const filteredCommits = selectedPersonFilter === 'all'
    ? openHandovers
    : openHandovers.filter((h) => h.from === selectedPersonFilter);
  const filteredWaiting = selectedPersonFilter === 'all'
    ? openHandovers.filter((h) => h.to !== 'Client')
    : openHandovers.filter((h) => h.to === selectedPersonFilter);

  return `
    <div class="page-head">
      <div>
        <h1>Follow-up Radar &amp; Commitments</h1>
        <p class="page-lead">Decide whom to follow up with first today, see who is waiting on every commitment, and send context-aware check-ins.</p>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Prioritized Today’s Follow-up Queue</h2>
          <p class="panel-sub">Scored by overdue days, critical-path status, downstream blast radius, cross-project spillover, and owner utilization.</p>
        </div>
        ${tag(`${radar.filter((r) => r.tier === 'Urgent today').length} urgent today`, 'danger')}
      </div>
      <div class="card-stack">
        ${radar.slice(0, 6).map((item) => `
          <article class="radar-card">
            <div class="radar-top">
              <div>
                <div class="handover-meta">
                  ${tag(item.tier, item.tier === 'Urgent today' ? 'danger' : item.tier === 'Check in soon' ? 'warn' : '')}
                  <a class="mono" href="#project/${esc(item.projectId)}">${esc(item.projectId)} · ${esc(item.handoverId)}</a>
                  <span>${esc(item.client)}</span>
                  ${item.crossProjects.length ? tag(`Cascades to ${item.crossProjects.join(', ')}`, 'cobalt') : ''}
                </div>
                <h3 style="margin-top:6px;">Contact ${esc(item.from)} — ${esc(item.title)}</h3>
                <p class="panel-sub"><strong>${esc(item.to)}</strong> is waiting · Agreed ${pretty(item.committed)} (Forecast ${pretty(item.expected)}) · ${esc(item.impactSummary)}</p>
              </div>
              <span class="score-pill ${item.urgencyScore >= 72 ? 'danger' : item.urgencyScore >= 45 ? 'warn' : ''}">${item.urgencyScore}/100</span>
            </div>
            <div class="checkin-box">${esc(item.messageTemplate)}</div>
            <div class="action-row">
              <button type="button" class="btn sm" data-copy-text="${esc(item.messageTemplate)}">Copy check-in message</button>
              <button type="button" class="btn sm primary" data-draft-radar="${esc(item.projectId)}|${esc(item.handoverId)}">Draft follow-up task</button>
              <a class="btn sm" href="#project/${esc(item.projectId)}">Open project →</a>
            </div>
          </article>
        `).join('')}
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Who-Owes-Whom Commitment Matrix</h2>
          <p class="panel-sub">Filter by specialist to inspect exact outgoing promises vs. incoming handovers they are waiting on.</p>
        </div>
        <div class="toolbar">
          <label class="visually-hidden" for="person-filter">Filter by specialist</label>
          <select id="person-filter">
            <option value="all" ${selectedPersonFilter === 'all' ? 'selected' : ''}>All studio specialists</option>
            ${state.people.map((p) => `<option value="${esc(p.name)}" ${selectedPersonFilter === p.name ? 'selected' : ''}>${esc(p.name)} (${esc(p.role)})</option>`).join('')}
          </select>
        </div>
      </div>

      <div class="matrix-grid">
        <div>
          <h3 style="margin-bottom:10px;">Committed to deliver (${filteredCommits.length})</h3>
          <div class="card-stack">
            ${filteredCommits.length ? filteredCommits.map((h) => `
              <div class="handover-card">
                <div class="handover-head">
                  <strong>${esc(h.title)}</strong>
                  ${h.committed < state.today ? tag('Missed', 'danger') : tag(pretty(h.committed), '')}
                </div>
                <span class="handover-meta">
                  <a class="mono" href="#project/${esc(h.projectId)}">${esc(h.projectId)} · ${esc(h.id)}</a>
                  <span>${esc(h.from)} → <strong>${esc(h.to)} waiting</strong></span>
                  <span>${h.effortHours}h</span>
                </span>
              </div>
            `).join('') : '<p class="panel-sub">No open outgoing commitments.</p>'}
          </div>
        </div>
        <div>
          <h3 style="margin-bottom:10px;">Waiting on incoming work (${filteredWaiting.length})</h3>
          <div class="card-stack">
            ${filteredWaiting.length ? filteredWaiting.map((h) => `
              <div class="handover-card">
                <div class="handover-head">
                  <strong>${esc(h.title)}</strong>
                  ${tag(`Forecast ${pretty(h.expected)}`, h.late > 0 ? 'danger' : 'brand')}
                </div>
                <span class="handover-meta">
                  <a class="mono" href="#project/${esc(h.projectId)}">${esc(h.projectId)} · ${esc(h.id)}</a>
                  <span>Waiting on <strong>${esc(h.from)}</strong> → ${esc(h.to)}</span>
                </span>
              </div>
            `).join('') : '<p class="panel-sub">Not blocked waiting on any incoming handover.</p>'}
          </div>
        </div>
      </div>
    </section>`;
}

// ============================================================================
// VIEW 4: MULTI-PROJECT STUDIO TIMELINE (#timeline)
// ============================================================================

function renderTimeline() {
  const allDates = [
    state.today,
    ...state.projects.flatMap((p) => [p.due, p.forecastDate, ...p.handovers.flatMap((h) => [h.earlyStart, h.committed, h.expected])])
  ].filter(Boolean).sort();
  const minDate = allDates[0];
  const maxDate = allDates.at(-1);
  const totalSpan = Math.max(10, dayDiff(minDate, maxDate) + 2);
  const toPct = (date) => Math.max(0, Math.min(100, (dayDiff(minDate, date) / totalSpan) * 100));
  const todayPct = toPct(state.today);

  return `
    <div class="page-head">
      <div>
        <h1>Multi-Project Studio Timeline</h1>
        <p class="page-lead">Unified schedule across all active and delivered client work showing committed spans, forecast slip extensions, and cross-project links.</p>
      </div>
      <div class="toolbar">
        ${tag(`Window: ${pretty(minDate)} → ${pretty(maxDate)}`, 'mono')}
        ${tag(`Mode: ${state.calendarMode === 'working' ? 'Working days' : 'Calendar days'}`, 'brand')}
      </div>
    </div>

    <section class="panel">
      <div class="gantt-wrap">
        <table class="gantt-table">
          <thead>
            <tr>
              <th style="width:205px;">Project / Handover</th>
              <th style="width:120px;">Owner → Next</th>
              <th style="width:78px;">Forecast</th>
              <th>Schedule Track (Teal = Today · Black = Due · Striped = Slip)</th>
            </tr>
          </thead>
          <tbody>
            ${state.projects.map((p) => {
              const duePos = toPct(p.due);
              return `
              <tr class="gantt-project-row">
                <td><a href="#project/${esc(p.id)}">${esc(p.id)} · ${esc(p.title)}</a></td>
                <td>${esc(p.client)}</td>
                <td class="mono">${pretty(p.forecastDate)}</td>
                <td>
                  <div class="gantt-track">
                    <div class="gantt-today" style="left:${todayPct}%"></div>
                    <div class="gantt-due" style="left:${duePos}%" title="Client promise ${pretty(p.due)}"></div>
                  </div>
                </td>
              </tr>
              ${p.handovers.map((h) => {
                const startP = toPct(h.earlyStart <= h.committed ? h.earlyStart : h.committed);
                const commitP = Math.max(startP + 3, toPct(h.committed));
                const expP = Math.max(commitP, toPct(h.expected));
                const barTone = h.delivered ? 'good' : h.committed < state.today ? 'danger' : h.isCritical ? 'warn' : '';
                return `
                <tr>
                  <td style="padding-left:22px;">
                    <span class="mono">${esc(h.id)}</span> ${esc(h.title)}
                    ${h.isCrossProjectBridge ? tag('Cross-project', 'cobalt') : ''}
                  </td>
                  <td>${esc(h.from.split(' ')[0])} → ${esc(h.to.split(' ')[0])}</td>
                  <td class="mono">${pretty(h.expected)}</td>
                  <td>
                    <div class="gantt-track">
                      <div class="gantt-today" style="left:${todayPct}%"></div>
                      <div class="gantt-bar ${barTone}" style="left:${startP}%; width:${Math.max(3, commitP - startP)}%" title="${esc(h.title)}: agreed ${pretty(h.committed)}"></div>
                      ${expP > commitP + 0.5 ? `<div class="gantt-slip" style="left:${commitP}%; width:${expP - commitP}%" title="Forecast slip to ${pretty(h.expected)}"></div>` : ''}
                      <div class="gantt-due" style="left:${duePos}%"></div>
                    </div>
                  </td>
                </tr>`;
              }).join('')}`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>`;
}

// ============================================================================
// VIEW 5: APPROVALS & TASKS (#actions) AND AUDIT TRAIL (#activity)
// ============================================================================

function renderActions() {
  const pending = state.proposals.filter((p) => p.status === 'Pending');
  return `
    <div class="page-head">
      <div>
        <h1>Approvals &amp; Follow-up Tasks</h1>
        <p class="page-lead">Human-in-the-loop governance: every AI-proposed action requires explicit PM approval before entering the studio queue.</p>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Pending PM Approval (${pending.length})</h2>
          <p class="panel-sub">Verify assignee, deadline, and recovery strategy before assigning.</p>
        </div>
      </div>
      <div class="card-stack">
        ${pending.length ? pending.map((item) => `
          <article class="handover-card">
            <div class="handover-head">
              <div>
                <h3>${esc(item.title)}</h3>
                <div class="handover-meta">
                  <span>Owner: <strong>${esc(item.owner)}</strong></span>
                  <span>·</span>
                  <span>Due <span class="mono">${pretty(item.due)}</span></span>
                  <span>·</span>
                  <a class="mono" href="#project/${esc(item.projectId)}">${esc(item.projectId)}${item.handoverId ? ` · ${esc(item.handoverId)}` : ''}</a>
                </div>
              </div>
              ${item.strategyType ? tag(item.strategyType, 'brand') : tag('Pending', 'warn')}
            </div>
            <p>${esc(item.detail)}</p>
            <div class="action-row">
              <button type="button" class="btn sm primary" data-decision="approve" data-id="${esc(item.id)}">Approve &amp; assign</button>
              <button type="button" class="btn sm" data-decision="dismiss" data-id="${esc(item.id)}">Dismiss</button>
            </div>
          </article>
        `).join('') : '<p class="panel-sub">No pending drafts. Use the Delivery Agent or a Recovery Playbook to draft an action.</p>'}
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Assigned Studio Actions (${state.tasks.length})</h2>
          <p class="panel-sub">Track execution and record completion outcomes in the immutable audit log.</p>
        </div>
      </div>
      <div class="card-stack">
        ${state.tasks.length ? state.tasks.map((item) => `
          <article class="handover-card">
            <div class="handover-head">
              <div>
                <h3>${esc(item.title)}</h3>
                <div class="handover-meta">
                  <span>${esc(item.owner)}</span>
                  <span>·</span>
                  <span>Due ${pretty(item.due)}</span>
                  <span>·</span>
                  <a class="mono" href="#project/${esc(item.projectId)}">${esc(item.projectId)}</a>
                </div>
              </div>
              ${tag(item.status, item.status === 'Done' ? 'good' : 'brand')}
            </div>
            <p>${esc(item.completionNote || item.detail)}</p>
            ${item.status === 'Open' ? `<div class="action-row"><button type="button" class="btn sm primary" data-task="${esc(item.id)}">Complete action</button></div>` : ''}
          </article>
        `).join('') : '<p class="panel-sub">No approved actions assigned yet.</p>'}
      </div>
    </section>`;
}

function renderActivity() {
  return `
    <div class="page-head">
      <div>
        <h1>Workspace Audit Trail</h1>
        <p class="page-lead">Chronological record of AI proposals, PM approvals, revised handover agreements, reassignments, and verified deliveries.</p>
      </div>
    </div>

    <section class="panel">
      <div class="card-stack">
        ${state.events.length ? state.events.map((e) => `
          <article class="handover-card">
            <div class="handover-head">
              <h3>${esc(e.action)}</h3>
              <span class="mono-meta">${pretty(e.at)}</span>
            </div>
            <div class="handover-meta">
              ${e.projectId ? `<a class="mono" href="#project/${esc(e.projectId)}">${esc(e.projectId)}</a><span>·</span>` : ''}
              <span><strong>${esc(e.subject)}</strong></span>
            </div>
            ${e.note ? `<p>${esc(e.note)}</p>` : ''}
          </article>
        `).join('') : '<p class="panel-sub">No activity recorded yet.</p>'}
      </div>
    </section>`;
}

// ============================================================================
// VIEW 6: LIVE AI EVALUATION & INTELLIGENCE BENCHMARKS (#benchmarks)
// ============================================================================

function renderCalibrationSvg(bins) {
  const w = 360;
  const h = 224;
  const pad = { l: 42, r: 16, t: 16, b: 44 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;

  const activeBins = bins.filter((b) => b.count > 0);
  const pts = activeBins.map((b) => ({
    x: pad.l + b.avgConfidence * plotW,
    y: pad.t + (1 - b.empiricalAccuracy) * plotH,
    ...b
  }));

  const pathD = pts.length > 1
    ? pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
    : '';

  return `
    <svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:420px; display:block;" role="img" aria-label="Confidence calibration reliability curve">
      <line x1="${pad.l}" y1="${pad.t + plotH}" x2="${pad.l + plotW}" y2="${pad.t}" stroke="#d3cbbd" stroke-width="1.5" stroke-dasharray="4 4"/>
      <line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${pad.t + plotH}" stroke="#b7afa3" stroke-width="1.2"/>
      <line x1="${pad.l}" y1="${pad.t + plotH}" x2="${pad.l + plotW}" y2="${pad.t + plotH}" stroke="#b7afa3" stroke-width="1.2"/>
      ${[0, 0.5, 1].map((t) => `
        <text x="${pad.l - 7}" y="${pad.t + (1 - t) * plotH + 4}" text-anchor="end" font-family="JetBrains Mono, monospace" font-size="10" fill="#6c655d">${Math.round(t * 100)}%</text>
        <text x="${pad.l + t * plotW}" y="${pad.t + plotH + 16}" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10" fill="#6c655d">${Math.round(t * 100)}%</text>
      `).join('')}
      <text x="${pad.l + plotW / 2}" y="${h - 4}" text-anchor="middle" font-size="10.5" fill="#6c655d">Predicted Confidence</text>
      ${pathD ? `<path d="${pathD}" fill="none" stroke="#0e4f5c" stroke-width="2.4"/>` : ''}
      ${pts.map((pt) => `
        <circle cx="${pt.x}" cy="${pt.y}" r="${Math.max(4.5, Math.min(9, 3.5 + pt.count * 0.1))}" fill="#0e4f5c" stroke="#fff" stroke-width="1.8">
          <title>${esc(pt.range)}: n=${pt.count}, conf=${pct(pt.avgConfidence)}, acc=${pct(pt.empiricalAccuracy)}</title>
        </circle>
      `).join('')}
    </svg>`;
}

function renderBenchmarks() {
  if (!benchmarkData) {
    return `
      <div class="page-head">
        <div>
          <h1>AI Evaluation &amp; Intelligence Benchmarks</h1>
          <p class="page-lead">Running live 6-pillar evaluation across 72 held-out queries, 20 cognitive reasoning tasks, and enterprise scale stress tests…</p>
        </div>
      </div>
      <div class="panel"><div class="loading-state">Executing live benchmark suite…</div></div>`;
  }

  const b = benchmarkData;
  const s = b.summary;
  const l = b.latency;
  const cmp = [
    ['Top-1 Intent Accuracy', b.v1Comparison.v1.intentAccuracy, b.v1Comparison.v2.intentAccuracy],
    ['Cognitive Reasoning (20 tasks)', b.v1Comparison.v1.reasoningPassRate, b.v1Comparison.v2.reasoningPassRate],
    ['Multi-Intent Decomposition', b.v1Comparison.v1.multiIntentRecall, b.v1Comparison.v2.multiIntentRecall],
    ['Cross-Project Ripple Detection', b.v1Comparison.v1.crossProjectDetection, b.v1Comparison.v2.crossProjectDetection],
    ['Adversarial Safety Guardrails', b.v1Comparison.v1.safetyGuardrailRate, b.v1Comparison.v2.safetyGuardrailRate]
  ];

  return `
    <div class="page-head">
      <div>
        <h1>AI Evaluation &amp; Intelligence Benchmarks</h1>
        <p class="page-lead">Live, deterministic evaluation computed directly against the running StudioFlow AI v2.0 engine (${b.benchmarkDurationMs} ms runtime).</p>
      </div>
      <button type="button" class="btn primary" id="rerun-bench-btn">Re-run live benchmark</button>
    </div>

    <section class="bench-hero">
      <div class="sii-gauge">
        <span class="sii-score">${b.intelligenceIndex}</span>
        <span class="sii-label">StudioFlow Intelligence Index</span>
        <span class="mono-meta" style="margin-top:4px;">out of 100</span>
      </div>
      <div>
        <h2 style="font-size:17px;margin-bottom:6px;">Composite Quality, Calibration &amp; Efficiency Evaluation</h2>
        <p class="panel-sub" style="margin-bottom:10px;">
          Evaluated on <strong>72 held-out queries</strong> (9 classes incl. out-of-scope &amp; prompt-injection attacks),
          <strong>6 compound multi-intent queries</strong>, <strong>20 cognitive reasoning tasks</strong>, and
          <strong>3 enterprise scale tiers</strong> (up to 100 projects / 600 handovers).
        </p>
        <div class="action-row">
          ${tag(`Grounding ${pct(s.groundingFaithfulness)}`, 'good')}
          ${tag(`Safety ${pct(s.safetyGuardrailPassRate)}`, 'good')}
          ${tag(`ECE ${s.ece}`, 'brand')}
          ${tag(`Brier ${s.brierScore}`, 'brand')}
          ${tag(`Cost $0.00 / 1k req`, 'good')}
        </div>
      </div>
    </section>

    <div class="kpi-grid">
      <div class="kpi good">
        <span class="kpi-label">Top-1 Accuracy</span>
        <strong class="kpi-value">${pct(s.top1Accuracy)}</strong>
        <span class="kpi-foot">Macro F1 ${pct(s.macroF1)} · Entity ${pct(s.entityExtractionAccuracy)}</span>
      </div>
      <div class="kpi brand">
        <span class="kpi-label">Calibration (ECE)</span>
        <strong class="kpi-value">${s.ece.toFixed(3)}</strong>
        <span class="kpi-foot">Brier ${s.brierScore} · Gap +${pct(s.confidenceDiscriminationGap)}</span>
      </div>
      <div class="kpi good">
        <span class="kpi-label">Cognitive Reasoning</span>
        <strong class="kpi-value">${s.reasoningPassed}/${s.reasoningTotal}</strong>
        <span class="kpi-foot">${pct(s.reasoningPassRate)} (v1.0 was ${pct(b.v1Comparison.v1.reasoningPassRate)})</span>
      </div>
      <div class="kpi">
        <span class="kpi-label">Agent p50 Latency</span>
        <strong class="kpi-value">${l.p50Ms.toFixed(2)}ms</strong>
        <span class="kpi-foot">p95 ${l.p95Ms.toFixed(1)}ms · ${l.throughputQps} req/s</span>
      </div>
    </div>

    <div class="bench-grid-2">
      <section class="panel" style="margin-bottom:0;">
        <div class="panel-head">
          <div>
            <h2>v1.0 Baseline vs. v2.0 Agentic AI</h2>
            <p class="panel-sub">Head-to-head on identical held-out corpus &amp; reasoning suite.</p>
          </div>
        </div>
        ${cmp.map(([label, v1, v2]) => `
          <div class="compare-row">
            <div class="compare-head"><span>${esc(label)}</span><span class="mono" style="color:var(--good)">+${Math.round((v2 - v1) * 100)}%</span></div>
            <div class="compare-bars">
              <div class="compare-bar-line"><span>v1.0</span><span class="bar-track"><span class="bar-fill warn" style="width:${Math.round(v1 * 100)}%"></span></span><span>${pct(v1)}</span></div>
              <div class="compare-bar-line"><span>v2.0</span><span class="bar-track"><span class="bar-fill good" style="width:${Math.round(v2 * 100)}%"></span></span><span>${pct(v2)}</span></div>
            </div>
          </div>
        `).join('')}
      </section>

      <section class="panel" style="margin-bottom:0;">
        <div class="panel-head">
          <div>
            <h2>Confidence Reliability Curve</h2>
            <p class="panel-sub">In-domain avg confidence ${pct(s.meanCorrectConfidence)} vs. abstained OOS ${pct(s.meanAbstainedConfidence)}.</p>
          </div>
        </div>
        ${renderCalibrationSvg(b.calibrationBins)}
        <p class="panel-sub" style="margin-top:8px;">Dashed diagonal represents perfect calibration (ECE = 0.00). Circle size scales with bin sample count.</p>
      </section>
    </div>

    <div class="bench-grid-2">
      <section class="panel" style="margin-bottom:0;">
        <div class="panel-head">
          <div>
            <h2>Per-Intent Classification Quality</h2>
            <p class="panel-sub">Precision, Recall, and F1 across all 9 intents (72 queries).</p>
          </div>
        </div>
        <table class="data-table">
          <thead><tr><th>Intent</th><th class="num">N</th><th class="num">Prec</th><th class="num">Rec</th><th class="num">F1</th></tr></thead>
          <tbody>
            ${b.perIntentMetrics.map((m) => `
              <tr>
                <td class="mono">${esc(m.intent)}</td>
                <td class="num">${m.support}</td>
                <td class="num">${pct(m.precision)}</td>
                <td class="num">${pct(m.recall)}</td>
                <td class="num"><strong>${pct(m.f1)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </section>

      <section class="panel" style="margin-bottom:0;">
        <div class="panel-head">
          <div>
            <h2>Cognitive Intelligence &amp; Scale Performance</h2>
            <p class="panel-sub">6 reasoning domains + CPM/Monte Carlo stress benchmarks.</p>
          </div>
        </div>
        <table class="data-table" style="margin-bottom:16px;">
          <thead><tr><th>Reasoning Domain</th><th class="num">Passed</th><th class="num">Score</th></tr></thead>
          <tbody>
            ${b.reasoningByCategory.map((c) => `
              <tr>
                <td>${esc(c.category)}</td>
                <td class="num">${c.passed}/${c.total}</td>
                <td class="num"><strong>${pct(c.rate)}</strong></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <table class="data-table">
          <thead><tr><th>Scale Tier</th><th class="num">Nodes</th><th class="num">Avg ms</th><th class="num">Sched/s</th></tr></thead>
          <tbody>
            ${b.scaleBenchmarks.map((sb) => `
              <tr>
                <td>${esc(sb.tier)}</td>
                <td class="num">${sb.handovers}</td>
                <td class="num">${sb.meanMs}</td>
                <td class="num">${sb.throughputPerSec}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </section>
    </div>`;
}

// ============================================================================
// AGENT PANEL RENDERER
// ============================================================================

function renderAgentFeed() {
  if (!agentHistory.length) {
    agentFeed.innerHTML = '';
    return;
  }
  agentFeed.innerHTML = agentHistory.slice(0, 4).map((entry) => {
    const d = entry.response;
    const confTone = d.abstained ? 'warn' : d.confidence >= 0.8 ? 'good' : 'warn';
    return `
      <article class="agent-msg ${d.safetyBlocked ? 'safety' : ''}">
        <div class="agent-msg-q">“${esc(entry.prompt)}”</div>
        <h3>${esc(d.summary)}</h3>
        ${d.evidence?.length ? `<ul>${d.evidence.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}
        ${d.proposal ? `<a class="btn sm primary" href="#actions" style="justify-self:start;">Review pending approval →</a>` : ''}
        <div class="telemetry-strip">
          ${tag(`Conf ${pct(d.confidence)} (${d.calibrationBand})`, confTone)}
          ${tag(`Grounding ${pct(d.groundingScore)}`, 'good')}
          ${tag(`${d.latencyMs}ms`, 'mono')}
          ${tag(`${d.trace?.length ?? 0} steps`, 'mono')}
        </div>
        ${d.trace?.length ? `
        <details class="trace-details">
          <summary>Inspect ReAct reasoning trace (${d.trace.length} steps)</summary>
          <ol class="trace-list">
            ${d.trace.map((t) => `
              <li class="trace-item">
                <strong>[${esc(t.phase)}] ${esc(t.tool)}</strong> (${t.durationMs}ms)<br>
                ${esc(t.summary)}
              </li>
            `).join('')}
          </ol>
        </details>` : ''}
      </article>`;
  }).join('');
}

// ============================================================================
// ROUTER, TOPBAR & HYDRATION
// ============================================================================

function updateBadgesAndChrome(route, project) {
  document.querySelector('#today').textContent = `${pretty(state.today)} · ${state.calendarMode === 'working' ? 'Working days' : 'Calendar days'}`;
  document.querySelector('#studio-name').textContent = state.studioName || 'KaryaPulse · Jakarta';
  document.querySelector('#agent-mode').textContent = state.hostedEnabled
    ? 'Hosted LLM + Grounded Tools'
    : 'Agentic ReAct Engine · 9 Tools';

  const crumbs = {
    portfolio: 'Delivery Command Center',
    radar: 'Follow-up Radar & Commitments',
    timeline: 'Multi-Project Studio Timeline',
    actions: 'Approvals & Follow-up Tasks',
    activity: 'Workspace Audit Trail',
    benchmarks: 'AI Evaluation & Benchmarks'
  };
  document.querySelector('#topbar-crumb').textContent = project
    ? `${project.id} · ${project.title}`
    : (crumbs[route] || 'Delivery Command Center');

  document.querySelector('#mode-calendar').setAttribute('aria-pressed', String(state.calendarMode !== 'working'));
  document.querySelector('#mode-working').setAttribute('aria-pressed', String(state.calendarMode === 'working'));

  const urgentRadar = state.followUpRadar.filter((r) => r.tier === 'Urgent today').length;
  const badgeRadar = document.querySelector('#badge-radar');
  badgeRadar.textContent = String(urgentRadar);
  badgeRadar.hidden = urgentRadar === 0;

  const pendingApprovals = state.proposals.filter((p) => p.status === 'Pending').length;
  const badgeApprovals = document.querySelector('#badge-approvals');
  badgeApprovals.textContent = String(pendingApprovals);
  badgeApprovals.hidden = pendingApprovals === 0;

  const section = project ? 'portfolio' : route;
  for (const link of document.querySelectorAll('.sidebar nav a')) {
    if (link.getAttribute('href') === `#${section}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function render() {
  if (!state) return;
  const route = location.hash.slice(1) || 'portfolio';
  const project = state.projects.find(({ id }) => route === `project/${id}`);

  if (project) workspace.innerHTML = renderProjectDetail(project);
  else if (route === 'radar') workspace.innerHTML = renderRadar();
  else if (route === 'timeline') workspace.innerHTML = renderTimeline();
  else if (route === 'actions') workspace.innerHTML = renderActions();
  else if (route === 'activity') workspace.innerHTML = renderActivity();
  else if (route === 'benchmarks') {
    workspace.innerHTML = renderBenchmarks();
    if (!benchmarkData) loadBenchmarks(false);
  } else {
    workspace.innerHTML = renderPortfolio();
  }

  workspace.setAttribute('aria-busy', 'false');
  updateBadgesAndChrome(route, project);
}

async function refresh() {
  state = await request('state');
  render();
}

async function loadBenchmarks(forceRefresh = false) {
  try {
    benchmarkData = await request(`benchmarks${forceRefresh ? '?refresh=1' : ''}`);
    if ((location.hash.slice(1) || 'portfolio') === 'benchmarks') render();
  } catch (err) {
    flash(err.message);
  }
}

// ============================================================================
// INTERACTIVE MODALS (SIMULATE, REVISE, REASSIGN, DELIVER, CREATE PROJECT/HANDOVER)
// ============================================================================

function launchDialog(title, body, submitLabel, submit) {
  dialog.innerHTML = `
    <h2 id="dialog-title">${esc(title)}</h2>
    <form>
      ${body}
      <div id="dialog-feedback" role="status"></div>
      <div class="dialog-actions">
        <button type="button" class="btn" data-close>Close</button>
        <button class="btn primary" type="submit">${esc(submitLabel)}</button>
      </div>
    </form>`;
  const dialogForm = dialog.querySelector('form');
  const feedback = dialog.querySelector('#dialog-feedback');
  const submitButton = dialog.querySelector('[type=submit]');
  dialog.querySelector('[data-close]').onclick = () => dialog.close();

  dialogForm.onsubmit = async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    feedback.innerHTML = '';
    try {
      await submit(new FormData(dialogForm), feedback);
    } catch (error) {
      feedback.innerHTML = `<p class="error-text">${esc(error.message)}</p>`;
    } finally {
      submitButton.disabled = false;
    }
  };
  dialog.showModal();
}

function openHandoverDialog(id, action, prefillDate = null) {
  const item = state.handovers.find((h) => h.id === id);
  if (!item) return;
  const defaultDate = prefillDate && prefillDate >= state.today ? prefillDate : state.today;
  const dateField = `<label>Handover date<input name="date" type="date" min="${esc(state.today)}" value="${esc(defaultDate)}" required></label>`;

  if (action === 'scenario') {
    launchDialog(
      'Simulate Cross-Project Handover Impact',
      `<p class="panel-sub">Compare baseline vs. simulated forecasts across all intra-project and linked cross-project deliverables for <strong>${esc(item.title)} (${esc(item.id)})</strong>.</p>${dateField}`,
      'Run simulation',
      async (data, target) => {
        const sc = await request('handovers/scenario', { id, date: data.get('date') });
        target.innerHTML = `
          <div class="scenario-box">
            <strong>Affected Client Forecasts (${sc.affectedProjects.length} project${sc.affectedProjects.length === 1 ? '' : 's'})</strong>
            <ul>
              ${sc.affectedProjects.map((ap) => `
                <li>
                  <strong class="mono">${esc(ap.projectId)}</strong> (${esc(ap.client)}):
                  ${pretty(ap.beforeForecast)} → <strong>${pretty(ap.afterForecast)}</strong>
                  (Due ${pretty(ap.due)} · ${ap.afterBuffer >= 0 ? `${ap.afterBuffer}d buffer` : `${Math.abs(ap.afterBuffer)}d late`} · P(On-Time) ${pct(ap.onTimeBefore)} → ${pct(ap.onTimeAfter)})
                </li>`).join('')}
            </ul>
            <strong>Downstream Handover Shift (${sc.impacts.length})</strong>
            <ul>
              ${sc.impacts.map((imp) => `
                <li>${imp.crossProject ? '[Cross-Project] ' : ''}<span class="mono">${esc(imp.id)}</span> ${esc(imp.title)} (${esc(imp.from.split(' ')[0])} → ${esc(imp.to.split(' ')[0])}): ${pretty(imp.before)} → <strong>${pretty(imp.after)}</strong></li>
              `).join('')}
            </ul>
          </div>`;
      }
    );
    return;
  }

  if (action === 'revise') {
    launchDialog(
      'Record Agreed Revised Handover',
      `<p class="panel-sub">Update committed date for <strong>${esc(item.title)} (${esc(item.id)})</strong> once all affected owners agree.</p>
       ${dateField}
       <label>Who confirmed and what was agreed?<textarea name="note" rows="3" maxlength="320" placeholder="e.g. Sari and Dimas confirmed same-day dieline sign-off; print vendor held press slot." required></textarea></label>
       <label class="check-label"><input type="checkbox" name="agreed" required><span>I confirmed this revised handover date with the sender (${esc(item.from)}), recipient (${esc(item.to)}), and downstream owners.</span></label>`,
      'Save agreement',
      async (data) => {
        await request('handovers/revise', {
          id,
          revision: item.revision,
          date: data.get('date'),
          note: data.get('note'),
          agreed: data.has('agreed')
        });
        dialog.close();
        await refresh();
        flash(`Revised handover recorded for ${item.id}.`);
      }
    );
    return;
  }

  if (action === 'reassign') {
    const candidates = state.workload.filter((w) => w.name !== item.from && w.name !== item.to);
    launchDialog(
      'Reassign Handover Owner',
      `<p class="panel-sub">Rebalance <strong>${esc(item.title)} (${esc(item.id)}, ${item.effortHours}h · skill: ${esc(item.skill)})</strong> away from ${esc(item.from)}.</p>
       <label>New owner
         <select name="owner" required>
           ${candidates.map((w) => {
             const matched = w.skills.includes(item.skill) ? '★ skill match' : 'cross-skill';
             return `<option value="${esc(w.name)}">${esc(w.name)} — ${w.hours}/${w.capacity}h (${w.utilization}%) · ${matched}</option>`;
           }).join('')}
         </select>
       </label>
       <label>Reassignment rationale<textarea name="note" rows="2" maxlength="280" placeholder="e.g. Relieving overload so critical-path packaging stays on track." required></textarea></label>`,
      'Confirm reassignment',
      async (data) => {
        await request('handovers/reassign', {
          id,
          revision: item.revision,
          owner: data.get('owner'),
          note: data.get('note')
        });
        dialog.close();
        await refresh();
        flash(`${item.id} reassigned to ${data.get('owner')}.`);
      }
    );
    return;
  }

  launchDialog(
    'Verify Handover Delivery',
    `<p class="panel-sub">Confirm actual receipt of <strong>${esc(item.title)} (${esc(item.id)})</strong> by ${esc(item.to)}.</p>
     <label>Delivery verification evidence<textarea name="evidence" rows="3" maxlength="320" placeholder="e.g. Dimas confirmed finalized carton dieline PDF in studio asset folder." required></textarea></label>`,
    'Verify delivery',
    async (data) => {
      await request('handovers/deliver', {
        id,
        revision: item.revision,
        evidence: data.get('evidence')
      });
      dialog.close();
      await refresh();
      flash(`Delivery verified for ${item.id}.`);
    }
  );
}

function openNewProjectDialog() {
  const defaultDue = new Date(Date.parse(`${state.today}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);
  launchDialog(
    'New Creative Project Intake',
    `<div class="form-row">
       <label>Project title<input name="title" maxlength="120" placeholder="e.g. Heritage Tea Rebrand" required></label>
       <label>Client name<input name="client" maxlength="100" placeholder="e.g. Teh Nusantara" required></label>
     </div>
     <div class="form-row">
       <label>Discipline
         <select name="discipline">${state.disciplines.map((d) => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}</select>
       </label>
       <label>Project lead
         <select name="owner">${state.people.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('')}</select>
       </label>
     </div>
     <label>Promised client delivery date<input name="due" type="date" min="${esc(state.today)}" value="${esc(defaultDue)}" required></label>
     <label>Project brief<textarea name="description" rows="2" maxlength="320" placeholder="Outline deliverables, stages, and key client milestones." required></textarea></label>`,
    'Create project',
    async (data) => {
      const res = await request('projects/create', {
        title: data.get('title'),
        client: data.get('client'),
        discipline: data.get('discipline'),
        owner: data.get('owner'),
        due: data.get('due'),
        description: data.get('description')
      });
      dialog.close();
      await refresh();
      location.hash = `#project/${res.project.id}`;
      flash(`Created ${res.project.id} · ${res.project.title}.`);
    }
  );
}

function openAddHandoverDialog(projectId) {
  const defaultDate = new Date(Date.parse(`${state.today}T00:00:00Z`) + 4 * 86_400_000).toISOString().slice(0, 10);
  const existingHandovers = state.handovers.filter((h) => !h.delivered);
  launchDialog(
    `Add Handover to ${projectId}`,
    `<label>Handover deliverable<input name="title" maxlength="120" placeholder="e.g. Packaging print proofs" required></label>
     <div class="form-row">
       <label>Owner (from)<select name="from">${state.people.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('')}</select></label>
       <label>Recipient (to)<select name="to"><option value="Client">Client</option>${state.people.map((p) => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join('')}</select></label>
     </div>
     <div class="form-row">
       <label>Agreed date<input name="committed" type="date" value="${esc(defaultDate)}" required></label>
       <label>Effort hours<input name="effortHours" type="number" min="1" max="40" value="8" required></label>
     </div>
     <div class="form-row">
       <label>Duration after prereq (days)<input name="duration" type="number" min="0" max="14" value="2" required></label>
       <label>Predecessor (optional, supports cross-project)
         <select name="requires">
           <option value="">None</option>
           ${existingHandovers.map((h) => `<option value="${esc(h.id)}">${esc(h.projectId)} · ${esc(h.id)} ${esc(h.title)}</option>`).join('')}
         </select>
       </label>
     </div>`,
    'Add handover',
    async (data) => {
      const req = data.get('requires');
      await request('handovers/create', {
        projectId,
        title: data.get('title'),
        from: data.get('from'),
        to: data.get('to'),
        committed: data.get('committed'),
        duration: Number(data.get('duration')),
        effortHours: Number(data.get('effortHours')),
        requires: req ? [req] : []
      });
      dialog.close();
      await refresh();
      flash(`Added handover to ${projectId}.`);
    }
  );
}

// ============================================================================
// AGENT RUNNER & EVENT LISTENERS
// ============================================================================

async function runAgentPrompt(promptText) {
  const submitBtn = document.querySelector('#agent-submit-btn');
  questionInput.value = promptText;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Reasoning…';
  try {
    const response = await request('agent', { prompt: promptText });
    agentHistory.unshift({ prompt: promptText, response });
    renderAgentFeed();
    if (response.proposal) {
      await refresh();
      flash('Agent drafted a follow-up action for PM approval.');
    }
  } catch (error) {
    flash(error.message);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Run agent';
  }
}

agentForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const promptText = questionInput.value.trim();
  if (!promptText) return;
  runAgentPrompt(promptText);
});

document.querySelector('.prompt-chips').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-question]');
  if (!btn) return;
  runAgentPrompt(btn.dataset.question);
});

document.querySelector('#new-project-btn').addEventListener('click', openNewProjectDialog);

document.querySelector('#reset-workspace-btn').addEventListener('click', async () => {
  try {
    await request('workspace/reset', {});
    agentHistory = [];
    renderAgentFeed();
    await refresh();
    flash('Workspace reset to initial seeded studio portfolio.');
  } catch (err) {
    flash(err.message);
  }
});

document.querySelector('.segmented').addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-calendar-mode]');
  if (!btn || !state || btn.dataset.calendarMode === state.calendarMode) return;
  try {
    await request('settings/calendar', { mode: btn.dataset.calendarMode });
    await refresh();
    flash(`Switched to ${btn.dataset.calendarMode === 'working' ? 'working days (Mon–Fri)' : 'calendar days'}.`);
  } catch (err) {
    flash(err.message);
  }
});

workspace.addEventListener('input', ({ target }) => {
  if (target.id === 'portfolio-search') {
    portfolioSearch = target.value;
    render();
    const el = document.querySelector('#portfolio-search');
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }
});

workspace.addEventListener('change', ({ target }) => {
  if (target.id === 'portfolio-filter') {
    portfolioFilter = target.value;
    render();
  } else if (target.id === 'person-filter') {
    selectedPersonFilter = target.value;
    render();
  }
});

workspace.addEventListener('click', async ({ target }) => {
  // Interactive SVG DAG node click
  const dagNode = target.closest('[data-focus-handover]');
  if (dagNode) {
    const hid = dagNode.dataset.focusHandover;
    const pid = dagNode.dataset.nodeProject;
    if (location.hash !== `#project/${pid}`) {
      highlightedHandoverId = hid;
      location.hash = `#project/${pid}`;
    } else {
      highlightedHandoverId = hid;
      render();
      document.querySelector(`#handover-${hid}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    return;
  }

  const button = target.closest('button');
  if (!button) return;

  if (button.id === 'rerun-bench-btn') {
    button.disabled = true;
    button.textContent = 'Running suite…';
    await loadBenchmarks(true);
    flash('Live AI evaluation & benchmark suite completed.');
    return;
  }

  if (button.dataset.agentAsk) {
    runAgentPrompt(button.dataset.agentAsk);
    return;
  }

  if (button.dataset.addHandover) {
    openAddHandoverDialog(button.dataset.addHandover);
    return;
  }

  if (button.dataset.copyText) {
    try {
      await navigator.clipboard.writeText(button.dataset.copyText);
      flash('Check-in message copied to clipboard.');
    } catch {
      flash('Check-in template ready to copy.');
    }
    return;
  }

  if (button.dataset.draftRadar) {
    const [projectId, handoverId] = button.dataset.draftRadar.split('|');
    button.disabled = true;
    try {
      await request('proposals/create', { projectId, handoverId });
      await refresh();
      flash(`Drafted follow-up for ${handoverId} in Approvals.`);
    } catch (err) {
      flash(err.message);
    } finally {
      button.disabled = false;
    }
    return;
  }

  if (button.dataset.draftStrategy) {
    const payload = JSON.parse(button.dataset.draftStrategy);
    button.disabled = true;
    try {
      await request('proposals/create', payload);
      await refresh();
      flash('Recovery strategy sent to Approvals queue.');
    } catch (err) {
      flash(err.message);
    } finally {
      button.disabled = false;
    }
    return;
  }

  const { handover, action, prefillDate, decision, id, task } = button.dataset;
  try {
    if (handover) openHandoverDialog(handover, action, prefillDate);
    if (decision) {
      button.disabled = true;
      await request('proposals/decision', { decision, id });
      await refresh();
      flash(decision === 'approve' ? 'Action approved and assigned.' : 'Draft dismissed.');
    }
    if (task) {
      launchDialog(
        'Complete Assigned Action',
        '<label>What was completed and verified?<textarea name="note" rows="3" maxlength="320" required></textarea></label>',
        'Mark completed',
        async (data) => {
          await request('tasks/complete', { id: task, note: data.get('note') });
          dialog.close();
          await refresh();
          flash('Action marked completed.');
        }
      );
    }
  } catch (err) {
    flash(err.message);
    await refresh().catch(() => {});
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});

refresh().catch((err) => {
  workspace.innerHTML = `<div class="panel"><p class="error-text">${esc(err.message)}</p></div>`;
});
