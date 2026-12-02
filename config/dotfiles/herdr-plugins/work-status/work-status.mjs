#!/usr/bin/env node
// Live view of ~/work-work in a herdr pane: what needs you, each plan with its
// waves and the tickets being worked on, and the plans still being planned.
//
//   work-status.mjs                 full-screen view, refreshed every 2 s
//   work-status.mjs --once          print one frame and exit
//     [--root <dir>] [--width <n>] [--no-color] [--detail <ticket-id> | <plan>:<ticket-id>]
//
// WORK_WORK_DIR, WORK_STATUS_PLAN_SCRIPT, WORK_STATUS_STATE_SCRIPT,
// WORK_STATUS_GH and HERDR_BIN_PATH override where it reads from.

import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createGitHub, readHerdr, readPlans, readRuns } from './sources.mjs';
import { buildModel } from './model.mjs';
import { renderDetail, renderMain } from './view.mjs';

const REFRESH_MS = 2000;

const { values: args } = parseArgs({
  options: {
    once: { type: 'boolean' },
    root: { type: 'string', default: process.env.WORK_WORK_DIR ?? path.join(os.homedir(), 'work-work') },
    width: { type: 'string' },
    'no-color': { type: 'boolean' },
    detail: { type: 'string' },
  },
});

const root = path.resolve(args.root);
const planScript = process.env.WORK_STATUS_PLAN_SCRIPT ?? path.join(os.homedir(), '.claude/skills/work-plan/scripts/plan.mjs');
// herdr's CLI reaches the running server from any terminal, so the view also
// works in a window of its own; without a server, readHerdr gives null.
const herdr = process.env.HERDR_BIN_PATH ?? 'herdr';
const github = createGitHub(process.env.WORK_STATUS_GH ?? 'gh');
// Run logs are replayed with work-work's own code, so the pane and the
// coordinator's `work-state.mjs show` can't disagree about a run.
const stateScript = process.env.WORK_STATUS_STATE_SCRIPT ?? path.join(os.homedir(), '.claude/skills/work-work/scripts/work-state.mjs');
const runLog = await import(stateScript).catch(() => {
  console.error(`work-status: can't load ${stateScript}; install the work-work skill first`);
  process.exit(1);
});

function collect() {
  return buildModel({
    plans: readPlans(root, planScript),
    runs: readRuns(root, runLog),
    sources: { herdr: readHerdr(herdr), github },
  });
}

const ticketByKey = (model, key) =>
  [...model.building, ...model.finished].flatMap((g) => g.tickets).find((t) => t.key === key) ?? null;

if (args.once) {
  await github.refresh(collect().prs);
  const model = collect();
  const width = Number(args.width ?? process.stdout.columns ?? 120);
  const color = !args['no-color'] && process.stdout.isTTY;
  const tickets = [...model.building, ...model.finished].flatMap((g) => g.tickets);
  const ticket = args.detail && (tickets.find((t) => t.key === args.detail) ?? tickets.find((t) => t.id === args.detail));
  if (args.detail && !ticket) {
    console.error(`no ticket ${args.detail}`);
    process.exit(1);
  }
  const { lines } = ticket ? renderDetail(ticket, { width, color }) : renderMain(model, { width, color, root, showSelection: false });
  console.log(lines.join('\n'));
  process.exit(0);
}

const out = process.stdout;
let model = collect();
let selected = null;
let order = [];
let detailKey = null;

function draw() {
  const ticket = detailKey && ticketByKey(model, detailKey);
  if (detailKey && !ticket) detailKey = null;
  let lines;
  if (ticket) {
    ({ lines } = renderDetail(ticket, { width: out.columns, color: !args['no-color'] }));
  } else {
    const frame = renderMain(model, { width: out.columns, height: out.rows, selected, color: !args['no-color'], root });
    ({ lines, order, selected } = frame);
  }
  // Clear before writing: after a full-width line the cursor sits on its last
  // column, so clearing after would erase that character.
  const visible = lines.slice(0, out.rows);
  const clearBelow = visible.length < out.rows ? `\x1b[${visible.length + 1};1H\x1b[J` : '';
  out.write(`\x1b[H${visible.map((l) => `\x1b[2K${l}`).join('\r\n')}${clearBelow}`);
}

function refresh({ force = false } = {}) {
  model = collect();
  draw();
  github.refresh(model.prs, { force }).then((fetched) => {
    if (!fetched) return;
    model = collect();
    draw();
  });
}

function move(step) {
  if (detailKey || !order.length) return;
  const at = Math.max(order.indexOf(selected), 0);
  selected = order[Math.min(Math.max(at + step, 0), order.length - 1)];
  draw();
}

function quit() {
  out.write('\x1b[?25h\x1b[?1049l');
  process.exit(0);
}

const back = () => { detailKey = null; draw(); };

const KEYS = {
  q: quit, '\x03': quit,
  '\x1b': () => (detailKey ? back() : quit()), '\x7f': back,
  '\r': () => { if (detailKey) back(); else if (selected) { detailKey = selected; draw(); } },
  r: () => refresh({ force: true }),
  j: () => move(1), '\x1b[B': () => move(1),
  k: () => move(-1), '\x1b[A': () => move(-1),
};

out.write('\x1b[?1049h\x1b[?25l');
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (key) => KEYS[key]?.());
out.on('resize', draw);
process.on('SIGTERM', quit);
setInterval(refresh, REFRESH_MS);
refresh();
