#!/usr/bin/env node
// The state of a work-work run, kept as an append-only event log.
//
// ~/work-work/<repo>/events.jsonl holds one JSON event per line. Two kinds of
// writers append to it, and nothing else may:
//   - the coordinator, through the commands below, for its decisions;
//   - the work-events hook (`hook`), for what workers and validators did.
// `show` replays the log into the current state; the work-status pane uses
// reduce() from this file, so both read the same thing.
//
// Coordinator commands (run from anywhere; --repo names ~/work-work/<repo>/):
//   init      --repo <r> --plan <plan folder | tracker container | none>
//   ticket    --repo <r> <id> [--title t] [--wave n] [--blocked-by a,b] [--plan-ticket n]
//                             [--branch b] [--base b] [--base-commit c] [--port p]
//   register  --repo <r> <id> --worker <name> --pane <pane> --cwd <worktree>
//                             [--check "<name>=<command>"]...
//   coordinator --repo <r> --pane <pane> --cwd <repo checkout>
//   set       --repo <r> <id> <state> [--question q] [--reason r] [--note n] [--round n]
//   pr        --repo <r> <id> <url>
//   app-slot  --repo <r> [--holder id] [--queue a,b]
//   watch     --repo <r> [ids...]
//   note      --repo <r> <text>
//   show      --repo <r> [--json]
//   import    <batch.md> [--map KEY-1=01,...]   once, for runs from before this log
//   hook      <registration file>                (the hook script calls this)

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

export const STATES = ['waiting', 'working', 'needs-app', 'blocked', 'validating', 'fixing', 'finishing', 'done', 'stopped', 'paused'];
export const VALIDATORS = { 'ticket-validator': 'ticket', 'rules-reviewer': 'rules', 'design-validator': 'design' };
const MARKERS = ['DONE', 'BLOCKED', 'NEEDS-APP'];
// A video run is the agent-video-recorder CLI, directly or through npx.
const VIDEO_COMMAND = /\b(avr|agent-video-recorder)\b/;

const root = () => process.env.WORK_WORK_DIR ?? path.join(os.homedir(), 'work-work');
const runDir = (repo) => path.join(root(), repo);
const logOf = (dir) => path.join(dir, 'events.jsonl');
const panesDir = () => path.join(root(), '.panes');

// ----------------------------------------------------------------------- log

export function readEvents(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).flatMap((line) => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
}

// One write per event, each a single line, so concurrent writers never mix.
function append(dir, event) {
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(logOf(dir), `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`);
}

// -------------------------------------------------------------------- reduce

const emptyTicket = (id) => ({
  id, title: null, wave: null, blockedBy: [], planTicket: null, branch: null, base: null, baseCommit: null,
  port: null, worker: null, pane: null, state: 'waiting', since: null, round: 0, question: null, reason: null,
  note: null, validators: {}, checks: {}, video: null, pr: null, marker: null,
});

export function reduce(events) {
  const run = { repo: null, plan: null, tickets: new Map(), appSlot: null, watching: [], notes: [], updatedAt: null };
  const ticket = (id) => {
    if (!run.tickets.has(id)) run.tickets.set(id, emptyTicket(id));
    return run.tickets.get(id);
  };
  const validatorTicket = new Map();
  for (const e of events) {
    run.updatedAt = e.at;
    switch (e.type) {
      case 'run': Object.assign(run, { repo: e.repo, plan: e.plan }); break;
      case 'ticket': {
        const t = ticket(e.id);
        for (const [from, to] of [['title', 'title'], ['wave', 'wave'], ['blocked_by', 'blockedBy'], ['plan_ticket', 'planTicket'],
          ['branch', 'branch'], ['base', 'base'], ['base_commit', 'baseCommit'], ['port', 'port']]) {
          if (e[from] !== undefined) t[to] = e[from];
        }
        break;
      }
      case 'worker': Object.assign(ticket(e.id), { worker: e.worker, pane: e.pane }); break;
      case 'state': {
        const t = ticket(e.id);
        Object.assign(t, { state: e.state, since: e.at, question: e.question ?? null, reason: e.reason ?? null, note: e.note ?? null });
        if (e.round != null) t.round = e.round;
        break;
      }
      case 'pr': ticket(e.id).pr = e.url; break;
      case 'check': ticket(e.id).checks[e.name] = { status: e.status, at: e.at, durationMs: e.duration_ms ?? null }; break;
      case 'video': ticket(e.id).video = { status: e.status, at: e.at }; break;
      case 'marker': ticket(e.id).marker = { marker: e.marker, at: e.at }; break;
      case 'validator': {
        const id = e.id ?? validatorTicket.get(e.agent_id);
        if (!id) break;
        if (e.agent_id) validatorTicket.set(e.agent_id, id);
        ticket(id).validators[e.validator] = { status: e.status, at: e.at };
        break;
      }
      case 'app_slot': run.appSlot = { holder: e.holder ?? null, queue: e.queue ?? [] }; break;
      case 'watch': run.watching = e.ids ?? []; break;
      case 'note': run.notes.push({ at: e.at, text: e.text }); break;
      default: break; // an event type from a newer version of this script
    }
  }
  return run;
}

// --------------------------------------------------------------------- hooks

const verdictOf = (text) => text?.match(/\b(PASS|FAIL)\b/)?.[1]?.toLowerCase() ?? null;
const textOf = (content) => (Array.isArray(content) ? content.map((c) => c.text ?? '').join('\n') : String(content ?? ''));
const isInside = (dir, cwd) => Boolean(cwd) && path.resolve(cwd).startsWith(path.resolve(dir));

function checkFor(registration, command) {
  return (registration.checks ?? []).find((c) => command.includes(c.command))?.name ?? null;
}

// Turns one hook payload into the events it means, for a registered session.
export function eventsFromHook(registration, payload) {
  // A pane can be reused by an unrelated session; only the registered checkout counts.
  if (!isInside(registration.cwd, payload.cwd)) return [];
  const event = payload.hook_event_name;
  const tool = payload.tool_name;

  if (registration.role === 'worker') {
    if (payload.agent_id) return [];
    const id = registration.ticket;
    if (event === 'Stop') {
      const marker = payload.last_assistant_message?.match(/WORK-WORK:\s*(DONE|BLOCKED|NEEDS-APP)\s*$/)?.[1];
      return MARKERS.includes(marker) ? [{ type: 'marker', id, marker }] : [];
    }
    if (tool !== 'Bash') return [];
    const command = payload.tool_input?.command ?? '';
    const result = event === 'PostToolUseFailure' ? 'fail' : event === 'PostToolUse' ? 'pass' : 'running';
    const out = [];
    const check = checkFor(registration, command);
    if (check) out.push({ type: 'check', id, name: check, status: result, ...(payload.duration_ms ? { duration_ms: payload.duration_ms } : {}) });
    if (VIDEO_COMMAND.test(command)) out.push({ type: 'video', id, status: result });
    if (event === 'PostToolUse' && /\bgh\s+(pr\s+create|stack\s+submit)\b/.test(command)) {
      const url = payload.tool_response?.stdout?.match(/https:\/\/github\.com\/\S+?\/pull\/\d+/)?.[0];
      if (url) out.push({ type: 'pr', id, url, source: 'hook' });
    }
    return out;
  }

  if (registration.role === 'coordinator') {
    if (event === 'PostToolUse' && tool === 'Agent') {
      const validator = VALIDATORS[payload.tool_input?.subagent_type];
      const id = payload.tool_input?.prompt?.match(/^Ticket:\s*(\S+)/m)?.[1];
      if (!validator || !id) return [];
      const response = payload.tool_response ?? {};
      const started = { type: 'validator', id, validator, status: 'running', agent_id: response.agentId };
      const verdict = response.status === 'completed' ? verdictOf(textOf(response.content)) : null;
      return verdict ? [started, { ...started, status: verdict }] : [started];
    }
    // A background validator hands its answer back through SubagentHandback;
    // SubagentStop carries it too on versions that send last_assistant_message.
    const validator = VALIDATORS[payload.agent_type];
    if (!validator || !payload.agent_id) return [];
    const answer = event === 'PostToolUse' && tool === 'SubagentHandback' ? payload.tool_input?.message
      : event === 'SubagentStop' ? payload.last_assistant_message : null;
    const verdict = verdictOf(answer);
    return verdict ? [{ type: 'validator', validator, status: verdict, agent_id: payload.agent_id }] : [];
  }
  return [];
}

function runHook(registrationFile) {
  // A hook must never disturb the session it runs in: every error goes to a log.
  try {
    const registration = JSON.parse(fs.readFileSync(registrationFile, 'utf8'));
    const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
    for (const e of eventsFromHook(registration, payload)) append(registration.runDir, e);
  } catch (err) {
    try { fs.appendFileSync(path.join(panesDir(), 'hook-errors.log'), `${new Date().toISOString()} ${err.stack}\n`); } catch { /* nowhere left to report */ }
  }
}

// -------------------------------------------------------------------- import

// batch.md's state cells start with a state and may go on in prose:
// "fixing round 2", "done (no demo: …)", "paused: waiting for the login file".
const STATE_CELL = new RegExp(`^(${[...STATES, 'merged'].join('|')})\\b(?:\\s+round\\s+(\\d+))?[\\s:,(—-]*(.*?)\\)?$`, 'i');
const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const cellValue = (cell) => (cell === '' || cell === '—' || cell === '-' ? null : cell);
// "KEY-1899 (merged), 03" → ["KEY-1899", "03"]
const idList = (cell) => (cellValue(cell ?? '') ?? '').replace(/\([^)]*\)/g, '').split(/[,\s]+/).filter(Boolean);

export function eventsFromBatchMarkdown(text, { at, repo, map = {} }) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => /^\|\s*Ticket\s*\|/i.test(l));
  if (start < 0) throw new Error('no ticket table');
  const header = cells(lines[start]).map((h) => h.toLowerCase());
  const events = [{ at, type: 'run', repo, plan: text.match(/\bPlan:\s*(\S+)/)?.[1]?.replace(/[.,]$/, '') ?? null }];
  for (const line of lines.slice(start + 2)) {
    if (!line.trim().startsWith('|')) break;
    const row = Object.fromEntries(header.map((h, i) => [h, cells(line)[i] ?? '']));
    const id = cellValue(row.ticket);
    const match = (cellValue(row.state ?? '') ?? '').match(STATE_CELL);
    events.push({
      at, type: 'ticket', id, wave: cellValue(row.wave ?? ''), blocked_by: idList(row['blocked by']),
      branch: cellValue(row.branch ?? ''), ...(map[id] ? { plan_ticket: map[id] } : {}),
    });
    if (cellValue(row.worker ?? '')) events.push({ at, type: 'worker', id, worker: cellValue(row.worker), pane: cellValue(row.pane ?? '') });
    if (match) {
      // A merged ticket's PR is open no longer; the log keeps it as done, and GitHub says merged.
      const state = match[1].toLowerCase() === 'merged' ? 'done' : match[1].toLowerCase();
      events.push({ at, type: 'state', id, state, ...(match[2] ? { round: Number(match[2]) } : {}), ...(match[3] ? { note: match[3] } : {}) });
    }
    const pr = (row.pr ?? '').match(/^https?:\/\/\S+/)?.[0];
    if (pr) events.push({ at, type: 'pr', id, url: pr, source: 'import' });
  }
  return events;
}

// ------------------------------------------------------------------------ CLI

function die(message) {
  console.error(`work-state: ${message}`);
  process.exit(1);
}

const list = (value) => (value ? value.split(',').map((s) => s.trim()).filter(Boolean) : undefined);

function show(dir, { json }) {
  const run = reduce(readEvents(logOf(dir)));
  if (json) {
    console.log(JSON.stringify({ ...run, tickets: [...run.tickets.values()] }, null, 2));
    return;
  }
  console.log(`${run.repo} · plan ${run.plan ?? 'none'} · updated ${run.updatedAt ?? 'never'}`);
  for (const t of run.tickets.values()) {
    const validators = Object.entries(t.validators).map(([name, v]) => `${name} ${v.status}`).join(', ');
    const checks = Object.entries(t.checks).map(([name, c]) => `${name} ${c.status}`).join(', ');
    console.log([
      `${t.id}`, `wave ${t.wave ?? '?'}`, `${t.state}${t.round ? ` r${t.round}` : ''} since ${t.since ?? '-'}`,
      t.question && `question: ${t.question}`, t.reason && `reason: ${t.reason}`, t.note && `note: ${t.note}`,
      validators && `validators: ${validators}`, checks && `checks: ${checks}`, t.video && `video ${t.video.status}`,
      t.marker && `worker ended ${t.marker.marker} ${t.marker.at}`, t.pr && `PR ${t.pr}`,
    ].filter(Boolean).join(' · '));
  }
  if (run.appSlot?.holder) console.log(`app slot: ${run.appSlot.holder}${run.appSlot.queue.length ? `, queue ${run.appSlot.queue.join(', ')}` : ''}`);
  if (run.watching.length) console.log(`watching merges of ${run.watching.join(', ')}`);
  for (const n of run.notes) console.log(`note ${n.at}: ${n.text}`);
}

function register(file, registration) {
  fs.mkdirSync(panesDir(), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(registration, null, 2)}\n`);
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { values: o, positionals: p } = parseArgs({
    args: rest, allowPositionals: true,
    options: {
      repo: { type: 'string' }, plan: { type: 'string' }, title: { type: 'string' }, wave: { type: 'string' },
      'blocked-by': { type: 'string' }, 'plan-ticket': { type: 'string' }, branch: { type: 'string' },
      base: { type: 'string' }, 'base-commit': { type: 'string' }, port: { type: 'string' },
      worker: { type: 'string' }, pane: { type: 'string' }, cwd: { type: 'string' }, check: { type: 'string', multiple: true },
      question: { type: 'string' }, reason: { type: 'string' }, note: { type: 'string' }, round: { type: 'string' },
      holder: { type: 'string' }, queue: { type: 'string' }, json: { type: 'boolean' }, map: { type: 'string' },
    },
  });
  if (command === 'hook') return runHook(p[0] ?? die('hook needs the registration file'));
  if (command === 'import') {
    const file = path.resolve(p[0] ?? die('import needs a batch.md file'));
    const out = path.join(path.dirname(file), path.basename(file).replace(/^batch/, 'events').replace(/\.md$/, '.jsonl'));
    if (fs.existsSync(out)) die(`${out} already exists`);
    const map = Object.fromEntries((list(o.map) ?? []).map((pair) => pair.split('=')));
    const events = eventsFromBatchMarkdown(fs.readFileSync(file, 'utf8'), {
      at: new Date(fs.statSync(file).mtimeMs).toISOString(), repo: path.basename(path.dirname(file)), map,
    });
    fs.writeFileSync(out, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
    console.log(`wrote ${out} (${events.length} events)`);
    return;
  }

  const repo = o.repo ?? die('--repo is required');
  const dir = runDir(repo);
  const hasLog = fs.existsSync(logOf(dir));
  const id = p[0];
  const needTicket = () => id ?? die(`${command} needs a ticket id`);

  switch (command) {
    case 'init': {
      const plan = o.plan === 'none' ? null : o.plan ?? die('init needs --plan (or --plan none)');
      if (hasLog) {
        const current = reduce(readEvents(logOf(dir)));
        if (current.plan === plan) { console.log(`run already started in ${dir}; continuing it`); return; }
        // A new run in the same repo keeps the earlier one as events-<slug or date>.jsonl.
        const name = (current.plan ? path.basename(current.plan) : current.updatedAt?.slice(0, 10)) ?? 'earlier';
        fs.renameSync(logOf(dir), path.join(dir, `events-${name}.jsonl`));
      }
      append(dir, { type: 'run', repo, plan });
      console.log(`run started in ${dir}`);
      return;
    }
    case 'show': return show(dir, { json: o.json });
    default: break;
  }
  if (!hasLog) die(`no run in ${dir}: run init first`);

  switch (command) {
    case 'ticket':
      append(dir, Object.fromEntries(Object.entries({
        type: 'ticket', id: needTicket(), title: o.title, wave: o.wave, blocked_by: list(o['blocked-by']),
        plan_ticket: o['plan-ticket'], branch: o.branch, base: o.base, base_commit: o['base-commit'], port: o.port,
      }).filter(([, v]) => v !== undefined)));
      break;
    case 'register': {
      const ticketId = needTicket();
      const worker = o.worker ?? die('register needs --worker');
      const pane = o.pane ?? die('register needs --pane');
      const checks = (o.check ?? []).map((c) => {
        const at = c.indexOf('=');
        if (at < 1) die(`--check must be "<name>=<command>", got "${c}"`);
        return { name: c.slice(0, at), command: c.slice(at + 1) };
      });
      register(path.join(panesDir(), `${pane}.json`), { role: 'worker', runDir: dir, ticket: ticketId, cwd: o.cwd ?? die('register needs --cwd'), checks });
      append(dir, { type: 'worker', id: ticketId, worker, pane });
      break;
    }
    case 'coordinator': {
      const pane = o.pane ?? die('coordinator needs --pane');
      register(path.join(panesDir(), `${pane}.json`), { role: 'coordinator', runDir: dir, cwd: o.cwd ?? die('coordinator needs --cwd') });
      break;
    }
    case 'set': {
      const ticketId = needTicket();
      const state = p[1] ?? die('set needs a state');
      if (!STATES.includes(state)) die(`state must be one of ${STATES.join(', ')}`);
      if (state === 'blocked' && !o.question) die('blocked needs --question, the worker\'s question word for word');
      if ((state === 'paused' || state === 'stopped') && !o.reason) die(`${state} needs --reason`);
      if (o.round != null && !/^\d+$/.test(o.round)) die('--round must be a number');
      append(dir, Object.fromEntries(Object.entries({
        type: 'state', id: ticketId, state, question: o.question, reason: o.reason, note: o.note,
        round: o.round == null ? undefined : Number(o.round),
      }).filter(([, v]) => v !== undefined)));
      break;
    }
    case 'pr': {
      const url = p[1] ?? die('pr needs a URL');
      if (!/^https:\/\/github\.com\/\S+\/pull\/\d+$/.test(url)) die('pr needs a GitHub pull request URL');
      append(dir, { type: 'pr', id: needTicket(), url, source: 'coordinator' });
      break;
    }
    case 'app-slot': append(dir, { type: 'app_slot', holder: o.holder ?? null, queue: list(o.queue) ?? [] }); break;
    case 'watch': append(dir, { type: 'watch', ids: p }); break;
    case 'note': append(dir, { type: 'note', text: p.join(' ') || die('note needs text') }); break;
    default: die(`unknown command "${command}"`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
