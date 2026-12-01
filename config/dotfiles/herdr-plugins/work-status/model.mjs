// Joins plans, runs, worker status, herdr and GitHub into what the view shows:
// what needs the user, each plan with its waves and tickets, and the plans
// still being planned. Pure: everything it reads is passed in.

import os from 'node:os';
import path from 'node:path';

export const STAGES = ['build', 'check', 'video', 'PR'];
const ACTIVE = new Set(['working', 'needs-app', 'blocked', 'validating', 'fixing', 'finishing']);
// Where the worker's own status.json step puts it on the strip.
const STAGE_OF_STEP = { build: 0, checks: 0, design: 0, rebase: 0, revise: 0, blocked: 0, video: 2, pr: 3 };
const FINISHED_PHASES = new Set(['merged', 'closed']);

const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

// work-work labels each worker's workspace "<ticket-id> <title>".
const titleFromLabel = (label, id) => {
  const prefix = `${id} `;
  return label?.toLowerCase().startsWith(prefix.toLowerCase()) ? label.slice(prefix.length) : null;
};

export const prNumber = (url) => url.match(/(\d+)\/?$/)?.[1] ?? url;

// ---------------------------------------------------------------- one ticket

function phaseOf(t) {
  if (t.gh?.state === 'merged' || t.state === 'merged') return 'merged';
  if (t.gh?.state === 'closed') return 'closed';
  if (ACTIVE.has(t.state) || t.live?.status === 'working' || t.live?.status === 'blocked') return 'working';
  if (t.state === 'paused') return 'paused';
  if (t.state === 'stopped') return 'stopped';
  if (t.state === 'done') return 'review';
  if (t.state === 'waiting') return 'waiting';
  return 'todo';
}

function stageIndex(t) {
  if (t.phase === 'merged') return STAGES.length;
  if (t.state === 'validating') return 1;
  if (t.live?.status === 'working' && t.status?.step in STAGE_OF_STEP) return STAGE_OF_STEP[t.status.step];
  if (t.state === 'finishing') return t.status?.step === 'pr' ? 3 : 2;
  if (t.state === 'done') return STAGES.length;
  return t.phase === 'working' ? 0 : -1;
}

// The batch says the ticket isn't being worked on, yet its worker is busy, and
// no status.json says on what: the stage can't be known, only guessed.
const isStageUnknown = (t) => !t.status && t.live?.status === 'working' && !ACTIVE.has(t.state);

// Each stage as done, current, todo, skip (no manual test to record) or unknown.
function stagesOf(t) {
  if (isStageUnknown(t)) return STAGES.map((stage) => (stage === 'PR' && t.pr ? 'done' : 'unknown'));
  const at = stageIndex(t);
  return STAGES.map((stage, i) => {
    if (stage === 'video' && t.status?.manual_test === 'none') return 'skip';
    if (stage === 'PR' && t.pr && i > at) return 'done';
    if (i < at) return 'done';
    return i === at ? 'current' : 'todo';
  });
}

const VALIDATOR_MARK = { pass: '✓', fail: '✗', running: '●' };

export function validatorsText(validators) {
  return Object.entries(validators)
    .filter(([, result]) => result !== undefined)
    .map(([name, result]) => `${name} ${VALIDATOR_MARK[result] ?? '○'}`)
    .join(' ');
}

const manualCases = (status) => (Array.isArray(status?.manual_test) ? status.manual_test : []);

function doingOf(t, now) {
  if (t.live?.status === 'blocked') return 'waiting on a permission prompt';
  if (t.state === 'blocked') return `asks: ${t.question ?? t.note ?? 'see report.md'}`;
  if (t.state === 'needs-app') return 'waiting for the app slot';
  if (t.state === 'validating' && !(t.live?.status === 'working')) {
    const round = t.round ? ` · round ${t.round + 1}` : '';
    return t.validators ? `validators: ${validatorsText(t.validators)}${round}` : `validating${round}`;
  }
  const parts = [];
  if (t.state === 'fixing' && t.round) parts.push(`fix round ${t.round}`);
  const cases = manualCases(t.status);
  const recording = cases.find((c) => c.status === 'running');
  if (recording) parts.push(`recording manual test ${recording.id} of ${cases.length}`);
  else if (t.status?.doing) parts.push(t.status.doing);
  const running = (t.status?.checks ?? []).filter((c) => c.status === 'running');
  if (running.length) {
    const since = Math.min(...running.map((c) => Date.parse(c.since) || now));
    parts.push(`${running.map((c) => c.name).join(', ')} running ${age(now - since)}`);
  }
  if (!parts.length && t.lastMessage) parts.push(t.lastMessage);
  if (!parts.length && t.note) parts.push(t.note);
  return parts.join(' · ') || t.state || '';
}

export function age(ms) {
  const minutes = Math.max(Math.round(ms / 60_000), 0);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

function ciText(ci) {
  if (!ci?.total) return null;
  if (ci.failed) return `CI ✗ ${ci.failed}/${ci.total}`;
  if (ci.running) return `CI ● ${ci.passed}/${ci.total}`;
  return 'CI ✓';
}

// What, if anything, this ticket is waiting on the user for.
function needOf(t) {
  if (t.live?.status === 'blocked') return { mark: '!', text: `waiting on a permission prompt${t.live.pane ? ` in pane ${t.live.pane}` : ''}` };
  if (t.state === 'blocked') return { mark: '?', text: `worker asks: "${t.question ?? t.note ?? 'see report.md'}"` };
  if (t.phase === 'paused') return { mark: '!', text: `paused${t.note ? `: ${t.note}` : ''}` };
  if (t.phase === 'stopped') return { mark: '✗', text: `stopped${t.note ? `: ${t.note}` : ''}` };
  if (t.phase !== 'review' || t.gh?.state !== 'open') return null;
  if (t.gh.ci.failed) return { mark: '✗', text: `PR #${prNumber(t.pr)}: ${ciText(t.gh.ci)} failing` };
  const extras = [ciText(t.gh.ci), t.gh.comments ? `${t.gh.comments} comment${t.gh.comments === 1 ? '' : 's'}` : null].filter(Boolean);
  return { mark: '»', text: `PR #${prNumber(t.pr)} ready for your review${extras.length ? ` (${extras.join(', ')})` : ''}` };
}

function ticketView({ group, row, match, sources, now }) {
  const rt = match?.ticket ?? {};
  const run = match?.run;
  const id = String(rt.id ?? row.id);
  const live = rt.worker ? sources.herdr?.get(rt.worker) : undefined;
  const status = run ? sources.statusOf(run.dir, id) : null;
  const pr = rt.pr ?? status?.pr ?? null;
  const lastMessage = !status && live?.status === 'working' ? sources.lastMessageOf(rt.worker) : null;
  const t = {
    key: `${group}:${id}`, id, planId: row?.id ?? null,
    title: row?.title || rt.title || titleFromLabel(live?.workspaceLabel, id) || '',
    wave: String(row?.wave ?? rt.wave ?? ''), repo: row?.repo ?? run?.repo ?? null,
    blockedBy: row?.blockedBy ?? (rt.blocked_by ?? []).map(String),
    state: rt.state ?? null, round: rt.round ?? null, note: rt.note ?? null, question: rt.question ?? null,
    validators: rt.validators ?? null, worker: rt.worker ?? null, pane: rt.pane ?? null, branch: rt.branch ?? null,
    since: Date.parse(rt.since) || null, run, live, status, lastMessage, pr, gh: pr ? sources.github.get(pr) : null,
  };
  t.phase = phaseOf(t);
  t.stages = stagesOf(t);
  t.doing = doingOf(t, now);
  t.need = needOf(t);
  t.waitingSince = t.since ?? status?.mtime ?? t.gh?.updatedAt ?? run?.mtime ?? null;
  return t;
}

// ------------------------------------------------------------------- grouping

// A run that names its plan belongs to that plan only: plans number their
// tickets from 01, so ids alone would match it to every plan.
function runBelongsToPlan(run, plan) {
  if (run.plan) {
    const runPlan = expandHome(run.plan);
    return path.resolve(runPlan) === path.resolve(plan.dir) || path.basename(runPlan) === plan.name;
  }
  const ids = new Set(plan.tickets.map((t) => t.id));
  return run.tickets.some((t) => ids.has(String(t.plan_ticket ?? t.id)));
}

// Pairs each plan row with the latest run ticket for it. A batch.md from before
// plan_ticket names tickets by tracker id while the plan's table numbers them,
// so those are paired by order within their wave.
function matchTickets(rows, runs) {
  const byRow = new Map();
  const extras = [];
  const ids = new Set(rows.map((r) => r.id));
  for (const run of [...runs].sort((a, b) => a.mtime - b.mtime)) {
    const direct = run.tickets.filter((t) => ids.has(String(t.plan_ticket ?? t.id)));
    direct.forEach((t) => byRow.set(String(t.plan_ticket ?? t.id), { ticket: t, run }));
    const rest = run.tickets.filter((t) => !direct.includes(t));
    const pairByOrder = run.fromMarkdown && direct.length === 0;
    for (const t of rest) {
      const row = pairByOrder && rows.find((r) => r.wave === String(t.wave) && !byRow.has(r.id));
      if (row) byRow.set(row.id, { ticket: t, run });
      else extras.push({ ticket: t, run });
    }
  }
  return { byRow, extras };
}

function wavesOf(tickets) {
  const waves = new Map();
  for (const t of tickets) {
    if (!waves.has(t.wave)) waves.set(t.wave, []);
    waves.get(t.wave).push(t);
  }
  return [...waves].sort(([a], [b]) => Number(a) - Number(b)).map(([wave, list]) => ({ wave, tickets: list }));
}

// An earlier run (batch-<name>.*) was superseded by a later one: what it left
// unfinished moved there or was dropped, so it counts as finished unless a
// worker of it is still running or GitHub says one of its PRs is still open.
const isStillOpen = (t) => t.phase === 'working' || t.gh?.state === 'open';

function groupView({ kind, name, label, repos, planning, tickets, mtime, isArchive = false }) {
  const isFinished = tickets.length > 0
    && (isArchive ? !tickets.some(isStillOpen) : tickets.every((t) => FINISHED_PHASES.has(t.phase)));
  return { kind, name, label, repos, planning, tickets, waves: wavesOf(tickets), mtime, isFinished };
}

const isPlanned = (plan) => !plan.error && plan.status.phases.at(-1).at != null;

export function buildModel({ plans, runs, sources, now = Date.now() }) {
  const claimed = new Set();
  const groups = [];
  const planning = [];

  for (const plan of plans) {
    if (!isPlanned(plan)) { planning.push(plan); continue; }
    const planRuns = runs.filter((r) => !claimed.has(r) && runBelongsToPlan(r, plan));
    planRuns.forEach((r) => claimed.add(r));
    const { byRow, extras } = matchTickets(plan.tickets, planRuns);
    const tickets = [
      ...plan.tickets.map((row) => ticketView({ group: plan.name, row, match: byRow.get(row.id), sources, now })),
      ...extras.map((match) => ticketView({ group: plan.name, match, sources, now })),
    ];
    groups.push(groupView({
      kind: 'plan', name: plan.name, label: plan.name, repos: plan.repos, tickets,
      planning: { at: plan.status.phases.at(-1).at, open: plan.status.open.length },
      mtime: Math.max(plan.mtime, ...planRuns.map((r) => r.mtime)),
    }));
  }

  for (const run of runs.filter((r) => !claimed.has(r))) {
    const group = `${run.repo}${run.name ? `/${run.name}` : ''}`;
    if (run.error) {
      groups.push({ kind: 'run', name: group, label: group, error: run.error, tickets: [], waves: [], mtime: run.mtime, isFinished: false });
      continue;
    }
    const tickets = run.tickets.map((ticket) => ticketView({ group, match: { ticket, run }, sources, now }));
    groups.push(groupView({
      kind: 'run', name: group, label: `${run.repo}${run.name ? ` · ${run.name}` : ''} (no plan)`,
      repos: [run.repo], tickets, mtime: run.mtime, isArchive: run.name != null,
    }));
  }
  groups.sort((a, b) => b.mtime - a.mtime);

  const needs = [];
  for (const g of groups) for (const t of g.tickets) if (t.need) needs.push({ ...t.need, ticket: t, group: g, since: t.waitingSince });
  for (const plan of [...plans].sort((a, b) => b.mtime - a.mtime)) {
    for (const q of plan.status?.open ?? []) {
      if (q.status !== 'open') continue;
      needs.push({ mark: '?', plan: plan.name, text: `${plan.name} ${q.id} (${q.severity}): ${plan.questions.get(q.id) ?? ''}`, since: plan.mtime });
    }
  }
  needs.sort((a, b) => (a.since ?? now) - (b.since ?? now));

  return {
    needs,
    building: groups.filter((g) => !g.isFinished),
    finished: groups.filter((g) => g.isFinished),
    planning: planning.sort((a, b) => b.mtime - a.mtime),
    prs: groups.flatMap((g) => g.tickets.map((t) => t.pr).filter(Boolean)),
  };
}
