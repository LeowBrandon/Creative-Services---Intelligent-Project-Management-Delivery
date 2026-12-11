const workspace = document.querySelector('#workspace');
const form = document.querySelector('#agent-form');
const question = document.querySelector('#question');
const result = document.querySelector('#agent-result');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => entities[char]);
const pretty = (date) => new Intl.DateTimeFormat('en', {
  month: 'short', day: 'numeric', timeZone: 'UTC'
}).format(new Date(date));
const tag = (label, tone = '') => `<span class="tag ${tone}">${esc(label)}</span>`;
let state;
let portfolioFilter = 'all';
let noticeTimer;

function flash(message) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = false;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
}

async function request(path, payload) {
  const response = await fetch(`/api/${path}`, payload === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

const statusTag = (project) => project.stage === 'Delivered' ? tag('Delivered', 'good') :
  project.buffer < 0 || project.missed.length > 0 ? tag('Needs attention', 'risk') : tag(project.stage);
const projectLink = (id, label) => `<a href="#project/${esc(id)}">${esc(label)}</a>`;

function portfolio() {
  const active = state.projects.filter(({ stage }) => stage !== 'Delivered');
  const urgent = state.risks.filter(({ level }) => level === 'High');
  const visible = state.projects.filter((project) => portfolioFilter === 'all' ||
    (portfolioFilter === 'active' && project.stage !== 'Delivered') ||
    (portfolioFilter === 'risk' && state.risks.some(({ project: item }) => item.id === project.id)));
  const top = urgent[0];
  return `
    <h1>Delivery overview</h1>
    <p class="lead">See what’s due, who is waiting, and where to intervene today.</p>
    <div class="stats">
      <div class="stat"><strong>${active.length}</strong><span>Active projects</span></div>
      <div class="stat hot"><strong>${active.reduce((sum, item) => sum + item.missed.length, 0)}</strong><span>Missed handovers</span></div>
      <div class="stat hot"><strong>${active.filter(({ buffer }) => buffer < 0).length}</strong><span>Client dates at risk</span></div>
    </div>
    ${top ? `<section class="alert">
      <h2>${esc(top.project.title)}</h2><p>${esc(top.flags.join(' · '))}</p>
      ${projectLink(top.project.id, 'Inspect handover impact →')}</section>` : ''}
    <section class="panel">
      <div class="section-heading"><h2>Projects</h2>
      <label class="visually-hidden" for="filter">Filter projects</label>
      <select id="filter">
        ${[['all','All projects'],['active','Active'],['risk','Flagged']].map(([value, label]) =>
          `<option value="${value}" ${portfolioFilter === value ? 'selected' : ''}>${label}</option>`).join('')}
      </select></div>
      <div class="project-list">
      ${visible.length ? visible.map((project) => `<a class="project" href="#project/${esc(project.id)}">
        <span class="project-icon ${esc(project.color)}" aria-hidden="true">${esc(project.title.slice(0, 2).toUpperCase())}</span>
        <span><strong>${esc(project.title)}</strong><small>${esc(project.client)} · ${esc(project.owner)}</small></span>
        <span>${statusTag(project)}</span><span class="due"><small>Client due</small>${pretty(project.due)}</span>
        <span class="arrow" aria-hidden="true">›</span>
      </a>`).join('') : '<p>No projects match this filter.</p>'}
      </div>
    </section>
    <section class="panel">
      <h2>Team workload</h2>
      <div class="workload">${state.workload.map(({ name, hours, capacity }) => `
        <div><div class="meter-label"><strong>${esc(name)}</strong><span>${hours}/${capacity} h</span></div>
        <progress aria-label="${esc(name)} weekly planning hours" class="${hours > capacity ? 'over' : ''}" value="${Math.min(hours, capacity)}" max="${capacity}"></progress>
        <small class="meta">${hours > capacity ? `Over capacity by ${hours - capacity} h` : esc(state.people.find((item) => item.name === name)?.role)}</small></div>
      `).join('')}</div>
    </section>`;
}

function projectView(project) {
  return `
    <a class="back" href="#portfolio">← Portfolio</a>
    <h1>${esc(project.title)}</h1>
    <p class="lead">${esc(project.client)} · ${esc(project.owner)} · ${esc(project.stage)}<br>${esc(project.description)}</p>
    <div class="stats">
      <div class="stat"><strong>${pretty(project.due)}</strong><span>Client promise</span></div>
      <div class="stat ${project.buffer < 0 ? 'hot' : ''}"><strong>${pretty(project.forecastDate)}</strong><span>Client forecast</span></div>
      <div class="stat ${project.buffer < 0 ? 'hot' : ''}"><strong>${Math.abs(project.buffer)}d</strong><span>${project.buffer < 0 ? 'Forecast slip' : 'Calendar buffer'}</span></div>
    </div>
    ${project.blocker && project.open.length ? `<div class="alert"><h3>Intake blocker</h3><p>${esc(project.blocker)}</p></div>` : ''}
    <section class="panel"><h2>Commitments and handovers</h2>
    <div class="cards">${project.handovers.map((item) => {
      const waiting = item.waiting.map((id) => project.handovers.find((entry) => entry.id === id)?.title ?? id);
      return `<article class="card">
        <div class="card-header"><h3>${esc(item.title)}</h3>
        ${item.delivered ? tag('Verified', 'good') : item.committed < state.today ? tag('Missed', 'risk') :
          item.late ? tag('Forecast slip', 'risk') : tag(waiting.length ? 'Waiting' : 'Open')}</div>
        <span class="meta">${esc(item.id)} · ${esc(item.from)} → ${esc(item.to)}</span>
        <p>Agreed ${pretty(item.committed)} · ${item.delivered ? 'Delivered' : 'Forecast'} ${pretty(item.expected)}${item.requires.length ? ` · ${item.duration}d after prerequisites` : ''}</p>
        ${waiting.length ? `<p><strong>Waiting for</strong> ${esc(waiting.join(', '))}</p>` : ''}
        ${item.revisionNote ? `<p><strong>Agreement</strong> ${esc(item.revisionNote.note)}</p>` : ''}
        ${item.delivered ? `<p><strong>Evidence</strong> ${esc(item.evidence)}</p>` : `
          <div class="buttons">
            <button data-handover="${esc(item.id)}" data-action="scenario">Simulate a date</button>
            <button data-handover="${esc(item.id)}" data-action="revise">Record agreement</button>
            <button data-handover="${esc(item.id)}" data-action="deliver" ${waiting.length ? 'disabled title="Verify prerequisites first"' : ''}>Verify delivery</button>
          </div>`}
      </article>`;
    }).join('')}</div></section>`;
}

function actions() {
  const pending = state.proposals.filter(({ status }) => status === 'Pending');
  return `<h1>Follow-ups</h1><p class="lead">Review agent drafts, assign the next action, and track completion.</p>
    <section class="panel"><h2>Pending approval</h2><div class="cards">
    ${pending.length ? pending.map((item) => `<article class="card">
      <h3>${esc(item.title)}</h3><span class="meta">${esc(item.owner)} · due ${pretty(item.due)} · ${projectLink(item.projectId, item.projectId)}</span>
      <p>${esc(item.detail)}</p><div class="buttons">
        <button class="primary" data-decision="approve" data-id="${esc(item.id)}">Approve and assign</button>
        <button data-decision="dismiss" data-id="${esc(item.id)}">Dismiss</button></div></article>`).join('') : '<p>No pending drafts. Ask the agent to draft a follow-up.</p>'}
    </div></section>
    <section class="panel"><h2>Assigned actions</h2><div class="cards">
      ${state.tasks.length ? state.tasks.map((item) => `<article class="card">
        <div class="card-header"><h3>${esc(item.title)}</h3>${tag(item.status, item.status === 'Done' ? 'good' : '')}</div>
        <span class="meta">${esc(item.owner)} · due ${pretty(item.due)} · ${projectLink(item.projectId, item.projectId)}</span>
        <p>${esc(item.completionNote || item.detail)}</p>
        ${item.status === 'Open' ? `<div class="buttons"><button data-task="${esc(item.id)}">Complete action</button></div>` : ''}
      </article>`).join('') : '<p>No assigned actions yet.</p>'}
    </div></section>`;
}

function activity() {
  return `<h1>Activity</h1><p class="lead">Review task decisions, revised handovers, and evidence recorded in the workspace.</p>
    <section class="panel"><h2>Recent activity</h2><div class="cards">
    ${state.events.length ? state.events.map((item) => `<article class="card"><h3>${esc(item.action)}</h3>
      <span class="meta">${pretty(item.at)} · ${esc(item.subject)}</span>${item.note ? `<p>${esc(item.note)}</p>` : ''}</article>`).join('') :
      '<p>No changes recorded yet.</p>'}
    </div></section>`;
}

function render() {
  if (!state) return;
  const route = location.hash.slice(1) || 'portfolio';
  const project = state.projects.find(({ id }) => route === `project/${id}`);
  workspace.innerHTML = project ? projectView(project) : route === 'actions' ? actions() : route === 'activity' ? activity() : portfolio();
  workspace.setAttribute('aria-busy', 'false');
  document.querySelector('#today').textContent = `${pretty(state.today)} · Demo data`;
  document.querySelector('#mode').textContent = state.hostedEnabled ? 'OpenAI planner enabled' : 'Offline AI · intent classifier';
  const section = project ? 'portfolio' : route;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === `#${section}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

async function refresh() {
  state = await request('state');
  render();
}

function launchDialog(title, body, submitLabel, submit) {
  dialog.innerHTML = `<h2 id="dialog-title">${esc(title)}</h2><form>
    ${body}<div id="dialog-feedback" role="status"></div>
    <div class="buttons"><button type="button" data-close>Close</button><button class="primary" type="submit">${esc(submitLabel)}</button></div>
  </form>`;
  const dialogForm = dialog.querySelector('form');
  const feedback = dialog.querySelector('#dialog-feedback');
  const submitButton = dialog.querySelector('[type=submit]');
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialogForm.onsubmit = async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    feedback.className = '';
    feedback.textContent = '';
    try {
      await submit(new FormData(dialogForm), feedback);
    } catch (error) {
      feedback.className = 'error';
      feedback.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  };
  dialog.showModal();
}

function handoverDialog(id, action) {
  const item = state.handovers.find((entry) => entry.id === id);
  const dateField = `<label for="date">Handover date</label><input name="date" id="date" type="date" min="${esc(state.today)}" value="${esc(state.today)}" required>`;
  if (action === 'scenario') {
    launchDialog('Simulate a handover date', `<p>Compare the client forecast and downstream dates for ${esc(item.title)}.</p>${dateField}`, 'Simulate', async (data, target) => {
      const scenario = await request('handovers/scenario', { id, date: data.get('date') });
      target.innerHTML = `<div class="scenario"><h3>Client forecast ${pretty(scenario.before)} → ${pretty(scenario.after)}</h3>
        <p>Promise ${pretty(scenario.due)} · ${Math.abs(scenario.buffer)}d ${scenario.buffer < 0 ? 'late' : 'buffer'}</p>
        <ul>${scenario.impacts.map((item) =>
          `<li>${esc(item.title)} · ${esc(item.from)} → ${esc(item.to)} · ${pretty(item.before)} → ${pretty(item.after)}</li>`).join('')}</ul></div>`;
    });
    return;
  }
  if (action === 'revise') {
    launchDialog('Record revised handover', `<p>Record the date agreed for ${esc(item.title)}.</p>${dateField}
      <label for="note">Who agreed and what did they confirm?</label>
      <textarea id="note" name="note" rows="3" maxlength="280" required></textarea>
      <label><input type="checkbox" name="agreed" required> I confirmed the date with the sender, recipient and affected downstream owners.</label>`,
      'Save agreement', async (data) => {
        await request('handovers/revise', { id, revision: item.revision, date: data.get('date'),
          note: data.get('note'), agreed: data.has('agreed') });
        dialog.close();
        await refresh();
        flash('Revised handover recorded.');
      });
    return;
  }
  launchDialog('Verify delivery', `<p>Record recipient confirmation for ${esc(item.title)}.</p>
    <label for="evidence">Delivery evidence</label><textarea id="evidence" name="evidence" rows="3" maxlength="280" required></textarea>`,
    'Verify delivery', async (data) => {
      await request('handovers/deliver', { id, revision: item.revision, evidence: data.get('evidence') });
      dialog.close();
      await refresh();
      flash('Delivery evidence saved.');
    });
}

workspace.addEventListener('change', ({ target }) => {
  if (target.id === 'filter') {
    portfolioFilter = target.value;
    render();
    document.querySelector('#filter').focus();
  }
});

workspace.addEventListener('click', async ({ target }) => {
  const button = target.closest('button');
  if (!button) return;
  const { handover, action, decision, id, task } = button.dataset;
  try {
    if (handover) handoverDialog(handover, action);
    if (decision) {
      button.disabled = true;
      await request('proposals/decision', { decision, id });
      await refresh();
      flash(decision === 'approve' ? 'Follow-up assigned.' : 'Draft dismissed.');
    }
    if (task) {
      launchDialog('Complete action',
        '<label for="completion">What was done?</label><textarea id="completion" name="note" maxlength="280" required></textarea>',
        'Complete action', async (data) => {
          await request('tasks/complete', { id: task, note: data.get('note') });
          dialog.close();
          await refresh();
          flash('Action completed.');
        });
    }
  } catch (error) {
    flash(error.message);
    await refresh().catch(() => {});
  } finally {
    button.disabled = false;
  }
});

document.querySelector('.prompts').addEventListener('click', (event) => {
  const prompt = event.target.closest('button')?.dataset.question;
  if (!prompt || form.querySelector('button').disabled) return;
  question.value = prompt;
  form.requestSubmit();
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  result.textContent = 'Checking studio commitments…';
  try {
    const data = await request('agent', { prompt: question.value });
    result.innerHTML = `<h3>${esc(data.summary)}</h3>
      ${data.evidence.length ? `<ul>${data.evidence.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}
      <p>${esc(data.mode)}${data.fallback ? ' · Hosted planner unavailable' : ''}</p>
      ${data.proposal ? '<a href="#actions">Review pending draft →</a>' : ''}`;
    if (data.proposal) await refresh();
  } catch (error) {
    result.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

window.addEventListener('hashchange', () => {
  render();
  window.scrollTo(0, 0);
});
refresh().catch((error) => { workspace.textContent = error.message; });
