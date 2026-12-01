// Joins plans, replayed run logs, herdr and GitHub into what the view shows:
// what needs the user, each plan with its waves and tickets, and the plans
// still being planned. Pure: everything it reads is passed in. It never fills
// a gap with a guess: where the log and the live agents disagree, it says so.

import os from 'node:os';
import path from 'node:path';

export const STAGES = ['build', 'check', 'video', 'PR'];
const ACTIVE = new Set(['working', 'needs-app', 'blocked', 'validating', 'fixing', 'finishing']);
const FINISHED_PHASES = new Set(['merged', 'closed']);

const expandHome = (p) => (p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p);

// work-work labels each worker's workspace "<ticket-id> <title>".
const titleFromLabel = (label, id) => {
  const prefix = `${id} `;
  return label?.toLowerCase().startsWith(prefix.toLowerCase()) ? label.slice(prefix.length) : null;
};

export const prNumber = (url) => url.match(/(\d+)\/?$/)?.[1] ?? url;

export function age(ms) {
  const minutes = Math.max(Math.round(ms / 60_000), 0);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)}d`;
}

// ---------------------------------------------------------------- one ticket

// The log says nobody is working on the ticket, yet its worker is busy: the
// coordinator missed recording a transition.
const isOutOfStep = (t) => t.live?.status === 'working' && !ACTIVE.has(t.state) && t.phase !== 'merged';

function phaseOf(t) {
  if (t.gh?.state === 'merged') return 'merged';
  if (t.gh?.state === 'closed') return 'closed';
  if (ACTIVE.has(t.state) || t.live?.status === 'working' || t.live?.status === 'blocked') return 'working';
  if (t.state === 'paused') return 'paused';
  if (t.state === 'stopped') return 'stopped';
  if (t.state === 'done') return 'review';
  if (t.state === 'waiting') return 'waiting';
  return 'todo';
}

function stageIndex(t) {
  if (t.phase === 'merged' || t.state === 'done') return STAGES.length;
  if (t.state === 'validating') return 1;
  if (t.state === 'finishing') {
    if (t.pr) return STAGES.length;
    return t.video?.status === 'pass' ? 3 : 2;
  }
  return ACTIVE.has(t.state) ? 0 : -1;
}

// Each stage as done, current, todo, or unknown when the log is out of step.
function stagesOf(t) {
  if (t.isOutOfStep) return STAGES.map((stage) => (stage === 'PR' && t.pr ? 'done' : 'unknown'));
  const at = stageIndex(t);
  return STAGES.map((stage, i) => {
    if (stage === 'PR' && t.pr && i > at) return 'done';
    if (i < at) return 'done';
    return i === at ? 'current' : 'todo';
  });
}

const VALIDATOR_MARK = { pass: '✓', fail: '✗', running: '●' };

export const validatorsText = (validators) =>
  Object.entries(validators).map(([name, v]) => `${name} ${VALIDATOR_MARK[v.status] ?? '○'}`).join(' ');

const checksWith = (t, status) => Object.entries(t.checks).filter(([, c]) => c.status === status);

function doingOf(t, now) {
  if (t.live?.status === 'blocked') return 'waiting on a permission prompt';
  if (t.state === 'blocked') return `asks: ${t.question}`;
  if (t.state === 'needs-app') return 'waiting for the app slot';
  if (t.isOutOfStep) return `worker is working, but the log says ${t.state}`;
  const parts = [];
  if (t.marker && t.marker.at > (t.sinceIso ?? '')) parts.push(`worker ended ${t.marker.marker}, waiting for the coordinator`);
  if (t.state === 'validating') parts.push(`validators: ${validatorsText(t.validators) || 'starting'}${t.round ? ` · round ${t.round + 1}` : ''}`);
  if (t.state === 'fixing') parts.push(`fix round ${t.round}`);
  const running = checksWith(t, 'running');
  if (running.length) {
    const since = Math.min(...running.map(([, c]) => Date.parse(c.at)));
    parts.push(`${running.map(([name]) => name).join(', ')} running ${age(now - since)}`);
  } else if (t.state === 'working' || t.state === 'fixing') {
    const failed = checksWith(t, 'fail');
    if (failed.length) parts.push(`${failed.map(([name]) => name).join(', ')} failed`);
  }
  if (t.video?.status === 'running') parts.push('recording the video');
  if (t.video?.status === 'fail' && t.state === 'finishing') parts.push('video recording failed');
  if (t.note) parts.push(t.note);
  return parts.join(' · ') || t.state;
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
  if (t.state === 'blocked') return { mark: '?', text: `worker asks: "${t.question}"` };
  if (t.isOutOfStep) return { mark: '⚠', text: `the log says ${t.state}, but its worker is working: the coordinator didn't record a transition` };
  if (t.phase === 'paused') return { mark: '!', text: `paused: ${t.reason}` };
  if (t.phase === 'stopped') return { mark: '✗', text: `stopped: ${t.reason}` };
  if (t.phase !== 'review' || t.gh?.state !== 'open') return null;
  if (t.gh.ci.failed) return { mark: '✗', text: `PR #${prNumber(t.pr)}: ${ciText(t.gh.ci)} failing` };
  const extras = [ciText(t.gh.ci), t.gh.comments ? `${t.gh.comments} comment${t.gh.comments === 1 ? '' : 's'}` : null].filter(Boolean);
  return { mark: '»', text: `PR #${prNumber(t.pr)} ready for your review${extras.length ? ` (${extras.join(', ')})` : ''}` };
}

function ticketView({ group, row, match, sources, now }) {
  const rt = match?.ticket;
  const run = match?.run;
  const id = String(rt?.id ?? row.id);
  const live = rt?.worker ? sources.herdr?.get(rt.worker) : undefined;
  const pr = rt?.pr ?? null;
  const t = {
    key: `${group}:${id}`, id, planId: row?.id ?? null,
    title: row?.title || rt?.title || titleFromLabel(live?.workspaceLabel, id) || '',
    wave: String(row?.wave ?? rt?.wave ?? ''), repo: row?.repo ?? run?.repo ?? null,
    blockedBy: row?.blockedBy ?? (rt?.blockedBy ?? []).map(String),
    state: rt?.state ?? null, sinceIso: rt?.since ?? null, since: Date.parse(rt?.since) || null,
    round: rt?.round ?? 0, question: rt?.question ?? null, reason: rt?.reason ?? null, note: rt?.note ?? null,
    validators: rt?.validators ?? {}, checks: rt?.checks ?? {}, video: rt?.video ?? null, marker: rt?.marker ?? null,
    worker: rt?.worker ?? null, pane: rt?.pane ?? null, branch: rt?.branch ?? null,
    run, live, pr, gh: pr ? sources.github.get(pr) : null,
  };
  t.phase = phaseOf(t);
  t.isOutOfStep = isOutOfStep(t);
  t.stages = stagesOf(t);
  t.doing = doingOf(t, now);
  t.need = needOf(t);
  t.waitingSince = t.since ?? t.gh?.updatedAt ?? run?.mtime ?? null;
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
  return run.tickets.some((t) => ids.has(String(t.planTicket ?? t.id)));
}

// Pairs each plan row with the latest run ticket for it, by plan_ticket or id;
// run tickets the plan doesn't list are kept as extras.
function matchTickets(rows, runs) {
  const byRow = new Map();
  const extras = [];
  const ids = new Set(rows.map((r) => r.id));
  for (const run of [...runs].sort((a, b) => a.mtime - b.mtime)) {
    for (const t of run.tickets) {
      const rowId = String(t.planTicket ?? t.id);
      if (ids.has(rowId)) byRow.set(rowId, { ticket: t, run });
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

// An earlier run (events-<name>.jsonl) was superseded by a later one: what it
// left unfinished moved there or was dropped, so it counts as finished unless
// a worker of it is still running or GitHub says one of its PRs is still open.
const isStillOpen = (t) => t.phase === 'working' || t.gh?.state === 'open';

function groupView({ kind, name, label, repos, planning, tickets, mtime, isArchive = false }) {
  const isFinished = tickets.length > 0
    && (isArchive ? !tickets.some(isStillOpen) : tickets.every((t) => FINISHED_PHASES.has(t.phase)));
  return { kind, name, label, repos, planning, tickets, waves: wavesOf(tickets), mtime, isFinished };
}

const isPlanned = (plan) => !plan.error && plan.status.phases.at(-1).at != null;

export function buildModel({ plans, runs, sources, now = Date.now() }) {
  const tracked = runs.filter((r) => !r.untracked);
  const claimed = new Set();
  const groups = [];
  const planning = [];

  for (const plan of plans) {
    if (!isPlanned(plan)) { planning.push(plan); continue; }
    const planRuns = tracked.filter((r) => !claimed.has(r) && runBelongsToPlan(r, plan));
    planRuns.forEach((r) => claimed.add(r));
    const { byRow, extras } = matchTickets(plan.tickets, planRuns);
    const tickets = [
      ...plan.tickets.map((row) => ticketView({ group: plan.name, row, match: byRow.get(row.id), sources, now })),
      ...extras.map((match) => ticketView({ group: plan.name, match, sources, now })),
    ];
    // A repo of the plan whose current run has no log: its tickets can't be counted.
    const untrackedRepos = runs.filter((r) => r.untracked && r.name == null && plan.repos.includes(r.repo)).map((r) => r.repo);
    groups.push({
      ...groupView({
        kind: 'plan', name: plan.name, label: plan.name, repos: plan.repos, tickets,
        planning: { at: plan.status.phases.at(-1).at, open: plan.status.open.length },
        mtime: Math.max(plan.mtime, ...planRuns.map((r) => r.mtime)),
      }),
      untrackedRepos,
    });
  }

  for (const run of tracked.filter((r) => !claimed.has(r))) {
    const group = `${run.repo}${run.name ? `/${run.name}` : ''}`;
    const tickets = run.tickets.map((ticket) => ticketView({ group, match: { ticket, run }, sources, now }));
    groups.push(groupView({
      kind: 'run', name: group, label: `${run.repo}${run.name ? ` · ${run.name}` : ''} (no plan)`,
      repos: [run.repo], tickets, mtime: run.mtime, isArchive: run.name != null,
    }));
  }
  groups.sort((a, b) => b.mtime - a.mtime);

  const needs = [];
  for (const run of runs) {
    if (run.untracked && run.name == null) {
      needs.push({ mark: '⚠', repo: run.repo, since: run.mtime, text: `${run.repo}: its run has only ${path.basename(run.file)}, no event log; its coordinator runs the old work-work` });
    }
    if (run.oldFileNewer) {
      needs.push({ mark: '⚠', repo: run.repo, since: run.mtime, text: `${run.repo}: the coordinator still writes ${run.oldFileNewer} after the log's last event: it runs the old work-work` });
    }
  }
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
    untrackedEarlier: runs.filter((r) => r.untracked && r.name != null),
    planning: planning.sort((a, b) => b.mtime - a.mtime),
    prs: groups.flatMap((g) => g.tickets.map((t) => t.pr).filter(Boolean)),
  };
}
