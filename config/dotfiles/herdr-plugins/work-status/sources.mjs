// Everything the view reads, and nothing it decides.
//
// Plans:   ~/work-work/plans/<slug>/: phases through `plan.mjs status --json`,
//          tickets from the README wave table, question text from questions.md.
// Runs:    ~/work-work/<repo>/batch*.json written by the work-work coordinator,
//          or the ticket table of batch*.md from coordinators started before it.
//          batch-<name>.* files are earlier runs in the same repo.
// Workers: ~/work-work/<repo>/<ticket-id>/status.json, written by each worker.
// Live:    `herdr agent list` and `herdr workspace list`; for a worker without
//          status.json, its latest message from `herdr agent read`.
// GitHub:  `gh pr view` per PR, at most once a minute each, in the background.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';

export const STATES = ['waiting', 'working', 'needs-app', 'blocked', 'validating', 'fixing', 'finishing', 'done', 'stopped', 'paused'];

const list = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };
const isFile = (f) => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const mtimeOf = (f) => fs.statSync(f).mtimeMs;

function latestMtime(dir) {
  let t = 0;
  for (const f of list(dir)) {
    try { t = Math.max(t, fs.statSync(path.join(dir, f)).mtimeMs); } catch { /* removed meanwhile */ }
  }
  return t;
}

// ------------------------------------------------------------- markdown tables

const cells = (line) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
const cellValue = (cell) => (cell === '' || cell === '—' || cell === '-' ? null : cell);
// "KEY-1899 (merged), 03" → ["KEY-1899", "03"]
const idList = (cell) => (cellValue(cell ?? '') ?? '').replace(/\([^)]*\)/g, '').split(/[,\s]+/).filter(Boolean);

// The first table whose header's first cell matches, as rows keyed by lower-case header.
function readTable(text, firstHeader) {
  const lines = text.split('\n');
  const start = lines.findIndex((l) => new RegExp(`^\\|\\s*${firstHeader}\\s*\\|`, 'i').test(l));
  if (start < 0) return null;
  const header = cells(lines[start]).map((h) => h.toLowerCase());
  const rows = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.trim().startsWith('|')) break;
    const row = cells(line);
    rows.push(Object.fromEntries(header.map((h, i) => [h, row[i] ?? ''])));
  }
  return rows;
}

// ---------------------------------------------------------------------- plans

export function parseWaveTable(text) {
  return (readTable(text, 'Wave') ?? []).map((row) => {
    const [id, ...title] = row.ticket.replace(/`/g, '').split(/\s+/);
    return {
      id, title: title.join(' '), wave: cellValue(row.wave),
      repo: cellValue(row.repo ?? ''), blockedBy: idList(row['blocked by']),
    };
  });
}

function questionTexts(dir) {
  const texts = new Map();
  const file = path.join(dir, 'questions.md');
  if (!isFile(file)) return texts;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const id = line.match(/^##\s+(\S+)\s+·/)?.[1];
    if (id) texts.set(id, lines.slice(i + 1).find((l) => l.trim())?.trim() ?? '');
  });
  return texts;
}

// plan.mjs runs once per plan, so its result is kept until a file in the plan changes.
const planCache = new Map();

function readPlan(dir, planScript) {
  const mtime = latestMtime(dir);
  const hit = planCache.get(dir);
  if (hit?.mtime === mtime) return hit.plan;
  const plan = { dir, name: path.basename(dir), mtime, repos: (readJson(path.join(dir, 'state.json'))?.repos ?? []).map((r) => r.name) };
  if (!isFile(planScript)) {
    plan.error = `plan.mjs not found at ${planScript}`;
  } else {
    const r = spawnSync(process.execPath, [planScript, 'status', dir, '--json'], { encoding: 'utf8' });
    try {
      plan.status = JSON.parse(r.stdout);
    } catch {
      plan.error = (r.stderr || r.stdout || 'plan.mjs status failed').trim().split('\n')[0];
    }
  }
  const readme = path.join(dir, 'README.md');
  plan.tickets = isFile(readme) ? parseWaveTable(fs.readFileSync(readme, 'utf8')) : [];
  plan.questions = questionTexts(dir);
  planCache.set(dir, { mtime, plan });
  return plan;
}

export function readPlans(root, planScript) {
  const plansDir = path.join(root, 'plans');
  return list(plansDir)
    .map((n) => path.join(plansDir, n))
    .filter((d) => isFile(path.join(d, 'state.json')))
    .map((d) => readPlan(d, planScript));
}

// ----------------------------------------------------------------------- runs

// batch.md's state cells start with a state and may go on in prose:
// "fixing round 2", "done (no demo: …)", "paused: waiting for the login file".
// Runs from before the pane also wrote "merged" once a PR had merged.
const STATE_CELL = new RegExp(`^(${[...STATES, 'merged'].join('|')})\\b(?:\\s+round\\s+(\\d+))?[\\s:,(—-]*(.*?)\\)?$`, 'i');

export function parseBatchMarkdown(text) {
  const rows = readTable(text, 'Ticket');
  if (!rows) return null;
  const tickets = rows.map((row) => {
    const state = cellValue(row.state ?? '') ?? '';
    const match = state.match(STATE_CELL);
    return {
      id: cellValue(row.ticket), wave: cellValue(row.wave ?? ''), blocked_by: idList(row['blocked by']),
      worker: cellValue(row.worker ?? ''), pane: cellValue(row.pane ?? ''), branch: cellValue(row.branch ?? ''),
      state: match ? match[1].toLowerCase() : state,
      round: match?.[2] ? Number(match[2]) : null,
      note: match?.[3] || null,
      // A URL, or "#1276" / "repo#100" from older runs, which GitHub can't be asked about.
      pr: (row.pr ?? '').match(/^https?:\/\/\S+|^[\w.-]*#\d+/)?.[0] ?? null,
    };
  });
  return { plan: text.match(/\bPlan:\s*(\S+)/)?.[1]?.replace(/[.,]$/, '') ?? null, tickets };
}

function readRunFile(repoDir, file) {
  const full = path.join(repoDir, file);
  const run = {
    repo: path.basename(repoDir), dir: repoDir, file: full, mtime: mtimeOf(full),
    name: file.replace(/^batch-?|\.(json|md)$/g, '') || null,
  };
  if (file.endsWith('.json')) {
    const b = readJson(full);
    if (!b) return { ...run, error: `${file} doesn't parse`, tickets: [] };
    return {
      ...run, repo: b.repo || run.repo, plan: b.plan ?? null, tickets: Array.isArray(b.tickets) ? b.tickets : [],
      appSlot: b.app_slot ?? null, watching: b.watching ?? [],
    };
  }
  const parsed = parseBatchMarkdown(fs.readFileSync(full, 'utf8'));
  if (!parsed) return { ...run, error: `${file} has no ticket table`, tickets: [] };
  return { ...run, ...parsed, fromMarkdown: true, appSlot: null, watching: [] };
}

export function readRuns(root) {
  const runs = [];
  for (const repo of list(root).filter((n) => n !== 'plans')) {
    const repoDir = path.join(root, repo);
    const files = list(repoDir).filter((f) => /^batch(-.+)?\.(json|md)$/.test(f));
    // A run that has moved to batch.json leaves no batch.md behind it to read twice.
    const names = new Set(files.map((f) => f.replace(/\.(json|md)$/, '')));
    for (const name of names) {
      const file = files.includes(`${name}.json`) ? `${name}.json` : `${name}.md`;
      runs.push(readRunFile(repoDir, file));
    }
  }
  return runs;
}

export function readWorkerStatus(runDir, ticketId) {
  const file = path.join(runDir, ticketId, 'status.json');
  const status = isFile(file) ? readJson(file) : null;
  return status && { ...status, mtime: mtimeOf(file) };
}

// ---------------------------------------------------------------------- herdr

function herdrJson(herdr, args) {
  const r = spawnSync(herdr, args, { encoding: 'utf8', timeout: 3000 });
  try { return JSON.parse(r.stdout).result; } catch { return null; }
}

// Map of agent name → { status, pane, workspaceLabel }, or null without herdr.
export function readHerdr(herdr) {
  const agents = herdrJson(herdr, ['agent', 'list'])?.agents;
  if (!agents) return null;
  const labels = new Map((herdrJson(herdr, ['workspace', 'list'])?.workspaces ?? []).map((w) => [w.workspace_id, w.label]));
  return new Map(agents.filter((a) => a.name).map((a) => [
    a.name, { status: a.agent_status, pane: a.pane_id, workspaceLabel: labels.get(a.workspace_id) ?? null },
  ]));
}

// Claude Code marks each message and each tool call with "● "; tool calls read
// "● Running 1 shell command…", "● Read 2 files", and aren't what it's doing.
const TOOL_LINE = /^\w+ \d+ \w+|…$/;
const LAST_MESSAGE_EVERY_MS = 10_000;
const lastMessages = new Map();

export function readLastMessage(herdr, agent) {
  const hit = lastMessages.get(agent);
  if (hit && Date.now() - hit.at < LAST_MESSAGE_EVERY_MS) return hit.text;
  // herdr can only read a busy agent's visible screen, where long messages wrap
  // onto lines indented by two spaces.
  const r = spawnSync(herdr, ['agent', 'read', agent, '--source', 'visible'], { encoding: 'utf8', timeout: 3000 });
  const messages = [];
  for (const line of (r.stdout ?? '').split('\n')) {
    const start = line.match(/^● (.+)/)?.[1];
    if (start) messages.push(start.trim());
    else if (messages.at(-1) && /^ {2}[^\s⎿]/.test(line)) messages[messages.length - 1] += ` ${line.trim()}`;
    else if (messages.length && line.trim() === '') messages.push('');
  }
  const text = messages
    .map((m) => m.replace(/\s+·\s+summary$/, ''))
    .filter((m) => m && !TOOL_LINE.test(m))
    .at(-1) ?? null;
  lastMessages.set(agent, { at: Date.now(), text });
  return text;
}

// --------------------------------------------------------------------- GitHub

const PR_FIELDS = 'state,isDraft,mergedAt,updatedAt,reviewDecision,statusCheckRollup,comments,reviews';
const GITHUB_EVERY_MS = 60_000;
const GITHUB_CONCURRENCY = 4;

export function summarizePr(pr) {
  const checks = (pr.statusCheckRollup ?? []).map((c) => {
    const result = (c.conclusion || c.state || '').toUpperCase();
    if (c.status && c.status !== 'COMPLETED') return 'running';
    if (result === 'PENDING' || result === 'EXPECTED') return 'running';
    if (['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(result)) return 'pass';
    return 'fail';
  });
  return {
    state: pr.state === 'MERGED' ? 'merged' : pr.state === 'CLOSED' ? 'closed' : 'open',
    draft: Boolean(pr.isDraft),
    reviewDecision: pr.reviewDecision || null,
    updatedAt: Date.parse(pr.updatedAt) || null,
    comments: (pr.comments ?? []).length + (pr.reviews ?? []).filter((r) => r.body?.trim()).length,
    ci: {
      total: checks.length,
      passed: checks.filter((c) => c === 'pass').length,
      failed: checks.filter((c) => c === 'fail').length,
      running: checks.filter((c) => c === 'running').length,
    },
  };
}

export function createGitHub(gh) {
  const cache = new Map();
  const fetchedAt = new Map();

  let isRefreshing = false;

  const fetchOne = (url) => new Promise((resolve) => {
    execFile(gh, ['pr', 'view', url, '--json', PR_FIELDS], { timeout: 20_000 }, (err, stdout) => {
      fetchedAt.set(url, Date.now());
      if (!err) {
        try { cache.set(url, summarizePr(JSON.parse(stdout))); } catch { /* keep the last good answer */ }
      }
      resolve();
    });
  });

  // Fetches the PRs not asked about in the last minute; merged ones never change
  // again. A refresh that starts while one is still running does nothing, so
  // slow gh calls don't pile up.
  async function refresh(urls, { force = false } = {}) {
    if (isRefreshing) return false;
    const due = [...new Set(urls)].filter((u) => /^https?:/.test(u) && cache.get(u)?.state !== 'merged'
      && (force || Date.now() - (fetchedAt.get(u) ?? 0) >= GITHUB_EVERY_MS));
    isRefreshing = true;
    try {
      for (let i = 0; i < due.length; i += GITHUB_CONCURRENCY) {
        await Promise.all(due.slice(i, i + GITHUB_CONCURRENCY).map(fetchOne));
      }
    } finally {
      isRefreshing = false;
    }
    return due.length > 0;
  }

  return { get: (url) => cache.get(url) ?? null, refresh };
}
