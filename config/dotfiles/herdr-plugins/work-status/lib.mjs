// Reads ~/work-work and renders where each plan and run is in its pipeline.
//
// Plans: ~/work-work/plans/<slug>/, read through `plan.mjs status --json`, so
// the phase list comes from the plan itself, not from here.
// Runs:  ~/work-work/<repo>/batch.json, written by the work-work coordinator.
// Live:  `herdr agent list`, for what each run's workers are doing right now;
//        without herdr (agents is null) the column stays empty.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Where a ticket's state puts it on the work › check › finish › PR strip.
// -1 is before the strip (not started), 4 is past its end (PR open).
const STAGES = ['work', 'check', 'finish', 'PR'];
const STAGE_OF = {
  waiting: -1, paused: -1,
  working: 0, 'needs-app': 0, blocked: 0, fixing: 0,
  validating: 1, finishing: 2, done: 4, stopped: -1,
};
const FINISHED = new Set(['done', 'stopped']);

// ---------------------------------------------------------------- collecting

const list = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };

function latestMtime(dir) {
  let t = 0;
  for (const f of list(dir)) {
    try { t = Math.max(t, fs.statSync(path.join(dir, f)).mtimeMs); } catch { /* removed meanwhile */ }
  }
  return t;
}

// plan.mjs runs once per plan, so its result is kept until a file in the plan changes.
const planCache = new Map();

function readPlan(dir, planScript) {
  const mtime = latestMtime(dir);
  const hit = planCache.get(dir);
  if (hit && hit.mtime === mtime) return hit.plan;
  let plan;
  if (!isFile(planScript)) {
    plan = { error: `plan.mjs not found at ${planScript}` };
  } else {
    const r = spawnSync(process.execPath, [planScript, 'status', dir, '--json'], { encoding: 'utf8' });
    try { plan = JSON.parse(r.stdout); } catch {
      plan = { error: (r.stderr || r.stdout || 'plan.mjs status failed').trim().split('\n')[0] };
    }
  }
  plan = { name: path.basename(dir), mtime, ...plan };
  // Once its last phase has been approved the plan is being built: later edits
  // are amendments from the run, not phases to redo, so it shows on one line.
  plan.active = Boolean(plan.error) || plan.phases.at(-1).at == null;
  planCache.set(dir, { mtime, plan });
  return plan;
}

function readRun(dir) {
  const name = path.basename(dir);
  const file = path.join(dir, 'batch.json');
  if (!isFile(file)) {
    return isFile(path.join(dir, 'batch.md')) ? { name, mtime: latestMtime(dir), legacy: true, active: false } : null;
  }
  const mtime = fs.statSync(file).mtimeMs;
  try {
    const b = JSON.parse(fs.readFileSync(file, 'utf8'));
    const tickets = Array.isArray(b.tickets) ? b.tickets : [];
    return {
      name: b.repo || name, plan: b.plan ?? null, mtime, tickets,
      appSlot: b.app_slot ?? null, watching: b.watching ?? [],
      active: tickets.some((t) => !FINISHED.has(t.state)),
    };
  } catch (e) {
    return { name, mtime, error: `batch.json: ${e.message}`, active: true };
  }
}

function readAgents(herdr) {
  const r = spawnSync(herdr, ['agent', 'list'], { encoding: 'utf8', timeout: 3000 });
  try {
    const named = JSON.parse(r.stdout).result.agents.filter((a) => a.name);
    return new Map(named.map((a) => [a.name, a.agent_status]));
  } catch {
    return null;
  }
}

export function collect({ root, planScript, herdr }) {
  const byRecent = (a, b) => b.mtime - a.mtime;
  const plansDir = path.join(root, 'plans');
  const plans = list(plansDir)
    .map((n) => path.join(plansDir, n))
    .filter((d) => isFile(path.join(d, 'state.json')))
    .map((d) => readPlan(d, planScript))
    .sort(byRecent);
  const runs = list(root)
    .filter((n) => n !== 'plans')
    .map((n) => readRun(path.join(root, n)))
    .filter(Boolean)
    .sort(byRecent);
  return { root, plans, runs, agents: herdr ? readAgents(herdr) : null };
}

// ----------------------------------------------------------------- rendering
// A line is a list of [style, text] segments, so it can be cut to the width
// without counting escape codes.

const CODES = { bold: '1', dim: '2', red: '31', green: '32', yellow: '33', blue: '34', magenta: '35', cyan: '36' };
const len = (line) => line.reduce((n, [, t]) => n + [...t].length, 0);

function cut(line, width) {
  const out = [];
  let left = width;
  for (const [style, text] of line) {
    if (left <= 0) break;
    const chars = [...text];
    out.push([style, chars.length > left ? chars.slice(0, Math.max(left - 1, 0)).join('') + '…' : text]);
    left -= chars.length;
  }
  return out;
}

// A column of width w: the text, cut to leave at least one space before the next column.
const fit = (text, w) => {
  const chars = [...String(text ?? '')];
  const shown = chars.length > w - 1 ? `${chars.slice(0, Math.max(w - 2, 0)).join('')}…` : chars.join('');
  return shown + ' '.repeat(w - [...shown].length);
};

function spread(left, right, width) {
  const gap = width - len(left) - len(right);
  return gap >= 2 ? [...left, ['', ' '.repeat(gap)], ...right] : left;
}

const prRef = (pr) => (pr ? `#${String(pr).match(/(\d+)\/?$/)?.[1] ?? pr}` : '');

function phaseStrip(plan) {
  const line = [['', '  ']];
  plan.phases.forEach((p, i) => {
    if (i) line.push(['dim', ' ─ ']);
    if (p.status === 'done') line.push(['green', `✓ ${p.phase}`]);
    else if (p.status === 'stale') line.push(['yellow', `! ${p.phase}`]);
    else if (p.phase === plan.next) line.push(['blue bold', `● ${p.phase}`]);
    else line.push(['dim', `○ ${p.phase}`]);
  });
  return line;
}

function renderPlan(plan, width) {
  const title = [['magenta bold', 'PLAN '], ['bold', plan.name]];
  if (plan.error) return [[...title, ['red', `  ${plan.error}`]]];
  if (!plan.active) {
    const edited = new Set(plan.phases.flatMap((p) => p.changed)).size;
    const since = [
      `planned ${plan.phases.at(-1).at.slice(0, 10)}`,
      ...(edited ? [`${edited} file${edited === 1 ? '' : 's'} edited since`] : []),
      ...(plan.open.length ? [`${plan.open.length} open question${plan.open.length === 1 ? '' : 's'}`] : []),
    ];
    return [[['green', '✓ '], ['dim', `PLAN ${plan.name}  ${since.join(' · ')}`]]];
  }
  const lines = [
    spread([...title, ['dim', `  ${plan.size}`]], [['dim', 'next: '], ['bold', plan.next]], width),
    phaseStrip(plan),
  ];
  for (const p of plan.phases.filter((s) => s.status === 'stale')) {
    const why = p.changed.length ? `${p.changed.join(', ')} changed since` : 'an earlier phase was approved after it';
    lines.push([['yellow', `  ${p.phase} is stale: `], ['dim', why]]);
  }
  if (plan.open.length) {
    const qs = plan.open.flatMap((q, i) => [
      ...(i ? [['dim', ' · ']] : []),
      [q.severity === 'blocker' ? 'red' : 'yellow', `${q.id} ${q.status}`],
      ['dim', ` ${q.severity}`],
    ]);
    lines.push([['', '  questions: '], ...qs]);
  }
  return lines;
}

function stageStrip(state) {
  const at = STAGE_OF[state] ?? -1;
  const line = [];
  STAGES.forEach((s, i) => {
    if (i) line.push(['dim', ' › ']);
    if (state === 'stopped') line.push(['dim', s]);
    else if (i < at) line.push(['green', s]);
    else if (i === at) line.push([state === 'blocked' ? 'red bold' : 'yellow bold', s]);
    else line.push(['dim', s]);
  });
  return line;
}

const STATE_STYLE = {
  waiting: 'dim', paused: 'yellow', working: 'yellow', 'needs-app': 'cyan', blocked: 'red bold',
  validating: 'blue', fixing: 'yellow', finishing: 'blue', done: 'green', stopped: 'red',
};
const AGENT_STYLE = { working: 'yellow', blocked: 'red', idle: 'dim', done: 'green' };

function renderRun(run, agents, width) {
  const title = [['cyan bold', 'RUN  '], ['bold', run.name]];
  if (run.legacy) {
    return [[['yellow', `! RUN  ${run.name}  `], ['dim', 'only batch.md: its coordinator runs the old work-work; ask it to re-read the skill and switch to batch.json']]];
  }
  if (run.error) return [[...title, ['red', `  ${run.error}`]]];
  const done = run.tickets.filter((t) => t.state === 'done').length;
  const stopped = run.tickets.filter((t) => t.state === 'stopped').length;
  const tally = `${done}/${run.tickets.length} done${stopped ? `, ${stopped} stopped` : ''}`;
  if (!run.active) return [[['green', '✓ '], ['dim', `RUN  ${run.name}  ${tally}`]]];

  const lines = [spread([...title, ['dim', run.plan ? `  ${run.plan}` : '']], [['bold', tally]], width)];
  // Columns: wave, ticket, stage strip, state, live agent, info. Info (the PR,
  // the blockers or the open question) gets its full length first; the ticket
  // title takes what is left.
  const fixed = { wave: 3, stage: 27, state: 12, agent: 11 };
  const byId = new Map(run.tickets.map((t) => [String(t.id), t]));
  const infoOf = (t) => {
    if (t.pr) return prRef(t.pr);
    const waitingOn = (t.blocked_by ?? []).map(String).filter((b) => byId.get(b)?.state !== 'done');
    if (t.state === 'waiting' && waitingOn.length) return `on ${waitingOn.join(', ')}`;
    return t.note ?? '';
  };
  const infoW = Math.max(...run.tickets.map((t) => [...infoOf(t)].length), 4);
  const ticketW = Math.max(width - 2 - Object.values(fixed).reduce((a, b) => a + b, 0) - infoW, 20);
  lines.push([['dim', `  ${fit('W', fixed.wave)}${fit('Ticket', ticketW)}${fit('Stage', fixed.stage)}${fit('State', fixed.state)}${fit('Agent', fixed.agent)}Info`]]);
  for (const t of run.tickets) {
    const label = t.state === 'fixing' && t.round ? `fixing r${t.round}` : t.state;
    const live = t.worker && agents?.get(t.worker);
    const strip = stageStrip(t.state);
    lines.push([
      ['', '  '], ['dim', fit(t.wave ?? '', fixed.wave)],
      ['', fit(`${t.id} ${t.title ?? ''}`, ticketW)],
      ...strip, ['', ' '.repeat(Math.max(fixed.stage - len(strip), 1))],
      [STATE_STYLE[t.state] ?? '', fit(label, fixed.state)],
      live ? [AGENT_STYLE[live] ?? '', fit(`● ${live}`, fixed.agent)] : ['dim', fit(t.worker && agents ? '○ gone' : '', fixed.agent)],
      [t.pr ? 'green' : 'dim', infoOf(t)],
    ]);
  }
  const extra = [];
  if (run.appSlot?.holder) extra.push(`app: ${run.appSlot.holder}${run.appSlot.queue?.length ? `, queued ${run.appSlot.queue.join(', ')}` : ''}`);
  if (run.watching.length) extra.push(`watching merges of ${run.watching.join(', ')}`);
  if (extra.length) lines.push([['dim', `  ${extra.join(' · ')}`]]);
  return lines;
}

export function render(model, { width, color = true, now = new Date(), scroll = 0, height = Infinity }) {
  const home = process.env.HOME;
  const root = home && model.root.startsWith(home) ? `~${model.root.slice(home.length)}` : model.root;
  const clock = now.toTimeString().slice(0, 8);
  const head = spread([['bold', 'work-status '], ['dim', root]], [['dim', `${clock}  j/k scroll · r refresh · q close`]], width);

  const body = [];
  const blocks = [
    ...model.plans.filter((p) => p.active).map((p) => renderPlan(p, width)),
    ...model.runs.filter((r) => r.active).map((r) => renderRun(r, model.agents, width)),
  ];
  for (const b of blocks) body.push([], ...b);
  const finished = [
    ...model.plans.filter((p) => !p.active).map((p) => renderPlan(p, width)),
    ...model.runs.filter((r) => !r.active).map((r) => renderRun(r, model.agents, width)),
  ].flat();
  if (finished.length) body.push([], ...finished);
  if (!blocks.length && !finished.length) body.push([], [['dim', `Nothing in ${root} yet: plans and runs show up here once work-plan or work-work starts.`]]);

  const room = Math.max(height - 1, 0);
  const top = Math.min(Math.max(scroll, 0), Math.max(body.length - room, 0));
  const shown = [head, ...body.slice(top, top + room)];
  const paint = ([style, text]) =>
    color && style ? `\x1b[${style.split(' ').map((s) => CODES[s]).join(';')}m${text}\x1b[0m` : text;
  return { lines: shown.map((l) => cut(l, width).map(paint).join('')), top, total: body.length };
}
