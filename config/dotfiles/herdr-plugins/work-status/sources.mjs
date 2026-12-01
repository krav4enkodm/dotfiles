// Everything the view reads, and nothing it decides.
//
// Plans:   ~/work-work/plans/<slug>/: phases through `plan.mjs status --json`,
//          tickets from the README wave table, question text from questions.md.
// Runs:    ~/work-work/<repo>/events.jsonl, the event log work-work's
//          work-state.mjs and its hook write, replayed with work-state.mjs's own
//          reduce(). events-<name>.jsonl files are earlier runs in the same repo.
//          A batch*.md with no log is a run from before the log: it is listed,
//          not read.
// Live:    `herdr agent list` and `herdr workspace list`.
// GitHub:  `gh pr view` per PR, at most once a minute each, in the background.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';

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

const LOG_FILE = /^events(?:-(.+))?\.jsonl$/;
const OLD_RUN_FILE = /^batch(?:-(.+))?\.(?:md|json)$/;

// One entry per run log, plus one per old-style run that has no log.
export function readRuns(root, { readEvents, reduce }) {
  const runs = [];
  for (const repo of list(root).filter((n) => n !== 'plans' && !n.startsWith('.'))) {
    const dir = path.join(root, repo);
    const files = list(dir);
    const logs = new Map(files.flatMap((f) => { const m = f.match(LOG_FILE); return m ? [[m[1] ?? null, f]] : []; }));
    for (const [name, file] of logs) {
      const full = path.join(dir, file);
      const state = reduce(readEvents(full));
      const lastEvent = Date.parse(state.updatedAt) || mtimeOf(full);
      // The coordinator of the current run still writing batch.md means it runs the old skill.
      const oldFile = name == null && ['batch.md', 'batch.json'].find((f) => files.includes(f) && mtimeOf(path.join(dir, f)) > lastEvent);
      runs.push({
        repo: state.repo ?? repo, dir, file: full, name, mtime: lastEvent, plan: state.plan,
        tickets: [...state.tickets.values()], appSlot: state.appSlot, watching: state.watching,
        oldFileNewer: oldFile || null,
      });
    }
    for (const file of files) {
      const m = file.match(OLD_RUN_FILE);
      if (m && !logs.has(m[1] ?? null)) runs.push({ repo, dir, file: path.join(dir, file), name: m[1] ?? null, mtime: mtimeOf(path.join(dir, file)), untracked: true, tickets: [] });
    }
  }
  return runs;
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
