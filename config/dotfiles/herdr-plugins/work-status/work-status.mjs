#!/usr/bin/env node
// Live view of ~/work-work in a herdr pane: where each plan is in work-plan's
// phases and each work-work ticket in work › check › finish › PR.
//
//   work-status.mjs                 full-screen view, refreshed every 2 s
//   work-status.mjs --once          print one frame and exit (no herdr needed)
//     [--root <dir>] [--width <n>] [--no-color]

import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { collect, render } from './lib.mjs';

const REFRESH_MS = 2000;

const { values: args } = parseArgs({
  options: {
    once: { type: 'boolean' },
    root: { type: 'string', default: process.env.WORK_WORK_DIR ?? path.join(os.homedir(), 'work-work') },
    width: { type: 'string' },
    'no-color': { type: 'boolean' },
  },
});

const sources = {
  root: path.resolve(args.root),
  planScript: process.env.WORK_STATUS_PLAN_SCRIPT ?? path.join(os.homedir(), '.claude/skills/work-plan/scripts/plan.mjs'),
  herdr: process.env.HERDR_BIN_PATH ?? 'herdr',
};

if (args.once) {
  const { lines } = render(collect({ ...sources, herdr: process.env.HERDR_ENV === '1' ? sources.herdr : null }), {
    width: Number(args.width ?? process.stdout.columns ?? 100),
    color: !args['no-color'] && process.stdout.isTTY,
  });
  console.log(lines.join('\n'));
  process.exit(0);
}

const out = process.stdout;
let scroll = 0;
let model = collect(sources);

function draw() {
  const frame = render(model, { width: out.columns, height: out.rows, scroll, color: !args['no-color'] });
  scroll = frame.top;
  // Clear before writing: after a full-width line the cursor sits on its last
  // column, so clearing after would erase that character.
  const clearBelow = frame.lines.length < out.rows ? `\x1b[${frame.lines.length + 1};1H\x1b[J` : '';
  out.write(`\x1b[H${frame.lines.map((l) => `\x1b[2K${l}`).join('\r\n')}${clearBelow}`);
}

function refresh() {
  model = collect(sources);
  draw();
}

function quit() {
  out.write('\x1b[?25h\x1b[?1049l');
  process.exit(0);
}

const KEYS = {
  q: quit, '\x1b': quit, '\x03': quit,
  r: refresh,
  j: () => { scroll += 1; draw(); }, '\x1b[B': () => { scroll += 1; draw(); },
  k: () => { scroll -= 1; draw(); }, '\x1b[A': () => { scroll -= 1; draw(); },
  g: () => { scroll = 0; draw(); },
  G: () => { scroll = Infinity; draw(); },
};

out.write('\x1b[?1049h\x1b[?25l');
process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (key) => KEYS[key]?.());
out.on('resize', draw);
process.on('SIGTERM', quit);
setInterval(refresh, REFRESH_MS);
draw();
