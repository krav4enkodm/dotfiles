// Draws the model: the main screen and one ticket's details. A line is a list
// of [style, text] segments, so it can be cut to the width without counting
// escape codes; a segment may carry the key of the ticket it belongs to, which
// is how the selected ticket is highlighted and kept in view.

import { STAGES, age, prNumber, validatorsText } from './model.mjs';

const CODES = { bold: '1', dim: '2', reverse: '7', red: '31', green: '32', yellow: '33', blue: '34', magenta: '35', cyan: '36' };

// ------------------------------------------------------------------ segments

const seg = (style, text, key) => (key ? [style, text, key] : [style, text]);
const len = (line) => line.reduce((n, [, t]) => n + [...t].length, 0);

function cut(line, width) {
  const out = [];
  let left = width;
  for (const [style, text, key] of line) {
    if (left <= 0) break;
    const chars = [...text];
    out.push(seg(style, chars.length > left ? `${chars.slice(0, Math.max(left - 1, 0)).join('')}…` : text, key));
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
  return gap >= 2 ? [...left, seg('', ' '.repeat(gap)), ...right] : left;
}

// Chips laid out after a label, wrapping onto indented lines.
function chipLines(label, chips, width) {
  const indent = '  ' + ' '.repeat(LABEL_W);
  const lines = [];
  let line = [seg('', '  '), seg('dim', fit(label, LABEL_W))];
  chips.forEach((chip, i) => {
    const sep = i ? [seg('dim', ' · ')] : [];
    if (i && len(line) + len(sep) + len(chip) > width) {
      lines.push(line);
      line = [seg('', indent), ...chip];
    } else {
      line.push(...sep, ...chip);
    }
  });
  lines.push(line);
  return lines;
}

const tildify = (p) => {
  const home = process.env.HOME;
  return home && p.startsWith(home) ? `~${p.slice(home.length)}` : p;
};

// --------------------------------------------------------------------- parts

const LABEL_W = 11;
const STRIP_W = 29;
const AGENT_W = 11;
const STAGE_MARK = { done: ['green', '✓'], current: ['yellow bold', '●'], todo: ['dim', '○'], unknown: ['yellow', '?'] };
const PHASE_BAR = {
  merged: ['green', '█'], review: ['blue', '▓'], working: ['yellow', '▒'], paused: ['red', '▒'],
  stopped: ['red', '▒'], waiting: ['dim', '░'], todo: ['dim', '░'], closed: ['dim', '·'],
};
const AGENT_STYLE = { working: 'yellow', blocked: 'red bold', idle: 'dim', done: 'green' };
const NEED_STYLE = { '?': 'yellow bold', '!': 'red bold', '✗': 'red bold', '»': 'blue bold', '⚠': 'yellow bold' };

function strip(t) {
  const line = [];
  STAGES.forEach((stage, i) => {
    const [style, mark] = STAGE_MARK[t.stages[i]];
    line.push(seg(t.stages[i] === 'current' ? 'bold' : 'dim', `${i ? ' ' : ''}${stage} `), seg(style, mark));
  });
  return [...line, seg('', ' '.repeat(Math.max(STRIP_W - len(line), 1)))];
}

function agentCell(t) {
  if (t.live) return seg(AGENT_STYLE[t.live.status] ?? '', fit(`● ${t.live.status}`, AGENT_W));
  return seg('dim', fit(t.worker ? '○ gone' : '', AGENT_W));
}

const counts = (tickets) => {
  const by = (phase) => tickets.filter((t) => t.phase === phase).length;
  const merged = by('merged');
  const review = by('review');
  const working = by('working');
  const held = by('paused') + by('stopped');
  const toGo = tickets.length - merged - review - working - held - by('closed');
  return [
    merged && `${merged} merged`, review && `${review} in review`, working && `${working} working`,
    held && `${held} held`, toGo && `${toGo} to go`,
  ].filter(Boolean).join(' · ');
};

const bar = (tickets) => tickets.map((t) => seg(...PHASE_BAR[t.phase]));

function unmetBlockers(tickets, all) {
  const byId = new Map(all.flatMap((t) => [[t.id, t], [t.planId, t]]));
  const blockers = new Set(tickets.flatMap((t) => t.blockedBy));
  return [...blockers].filter((b) => byId.get(b)?.phase !== 'merged').map((b) => byId.get(b)?.id ?? b);
}

function groupLines(g, width) {
  const lines = [];
  const title = g.kind === 'plan' ? [seg('magenta bold', 'PLAN '), seg('bold', g.label)] : [seg('cyan bold', 'RUN  '), seg('bold', g.label)];
  if (g.error) return [[...title, seg('red', `  ${g.error}`)]];
  const repos = g.kind === 'plan' && g.repos?.length ? [seg('dim', ` · ${g.repos.join(', ')}`)] : [];
  lines.push(spread([...title, ...repos], [...bar(g.tickets), seg('', '  '), seg('bold', counts(g.tickets))], width));

  if (g.untrackedRepos?.length) {
    lines.push([seg('', '  '), seg('yellow', `⚠ ${g.untrackedRepos.join(', ')}: run${g.untrackedRepos.length === 1 ? '' : 's'} not tracked yet (only batch.md), so the counts below leave out that work`)]);
  }
  if (g.planning) {
    const open = g.planning.open ? `${g.planning.open} open question${g.planning.open === 1 ? '' : 's'}` : 'no open questions';
    lines.push([seg('', '  '), seg('dim', fit('planning', LABEL_W)), seg('green', '✓ done '), seg('dim', `${g.planning.at.slice(0, 10)} · ${open}`)]);
  }
  for (const { wave, tickets } of g.waves) {
    const started = tickets.some((t) => t.phase !== 'todo' && t.phase !== 'waiting');
    const waiting = unmetBlockers(tickets.filter((t) => t.phase === 'todo' || t.phase === 'waiting'), g.tickets)
      .filter((id) => !tickets.some((t) => t.id === id));
    const text = started ? counts(tickets)
      : `${tickets.length} ticket${tickets.length === 1 ? '' : 's'}${waiting.length ? `, waiting on ${waiting.join(', ')}` : ', ready to start'}`;
    const now = tickets.some((t) => t.phase === 'working') ? [seg('yellow', '  ← now')] : [];
    lines.push([seg('', '  '), seg('dim', fit(wave ? `wave ${wave}` : 'tickets', LABEL_W)), ...bar(tickets), seg('', '  '), seg('', text), ...now]);
  }

  const working = g.tickets.filter((t) => t.phase === 'working');
  if (working.length) {
    lines.push([], [seg('', '  '), seg('bold', 'WORKING NOW')]);
    const titleW = Math.min(Math.max(...working.map((t) => [...`${t.id} ${t.title}`].length)) + 2, 40);
    for (const t of working) {
      const doingW = Math.max(width - 2 - titleW - STRIP_W - AGENT_W, 10);
      lines.push([
        seg('', '  '), seg('', fit(`${t.id} ${t.title}`, titleW), t.key), ...strip(t),
        seg(t.need ? 'yellow' : '', fit(t.doing, doingW)), agentCell(t),
      ]);
    }
  }

  const chip = (t, extra = []) => [seg('', t.id, t.key), ...extra];
  const review = g.tickets.filter((t) => t.phase === 'review');
  const held = g.tickets.filter((t) => t.phase === 'paused' || t.phase === 'stopped');
  const next = g.tickets.filter((t) => t.phase === 'todo' || t.phase === 'waiting');
  const merged = g.tickets.filter((t) => t.phase === 'merged');
  if (review.length || held.length || next.length || merged.length) lines.push([]);
  if (review.length) {
    lines.push(...chipLines('IN REVIEW', review.map((t) => chip(t, [
      ...(t.pr ? [seg('dim', ` #${prNumber(t.pr)}`)] : []),
      ...(t.gh?.ci.total ? [seg(t.gh.ci.failed ? 'red' : t.gh.ci.running ? 'yellow' : 'green', ` ${t.gh.ci.failed ? 'CI ✗' : t.gh.ci.running ? 'CI ●' : 'CI ✓'}`)] : []),
      ...(t.gh?.comments ? [seg('yellow', ` ${t.gh.comments} comment${t.gh.comments === 1 ? '' : 's'}`)] : []),
    ])), width));
  }
  if (held.length) lines.push(...chipLines('HELD', held.map((t) => chip(t, [seg('red', ` ${t.phase}`)])), width));
  if (next.length) {
    const byBlockers = new Map();
    for (const t of next) {
      const after = unmetBlockers([t], g.tickets).join(', ');
      if (!byBlockers.has(after)) byBlockers.set(after, []);
      byBlockers.get(after).push(t);
    }
    const chips = [...byBlockers].flatMap(([after, list]) => list.map((t, i) => chip(t,
      i === list.length - 1 ? [seg('dim', after ? ` after ${after}` : ' ready')] : [])));
    lines.push(...chipLines('UP NEXT', chips, width));
  }
  if (merged.length) lines.push(...chipLines('MERGED', merged.map((t) => chip(t)), width));
  return lines;
}

function planningLine(plan, width) {
  const name = [seg('', '  '), seg('bold', plan.name)];
  if (plan.error) return [...name, seg('red', `  ${plan.error}`)];
  const phases = [];
  plan.status.phases.forEach((p, i) => {
    if (i) phases.push(seg('dim', ' ─ '));
    if (p.status === 'done') phases.push(seg('green', `✓ ${p.phase}`));
    else if (p.status === 'stale') phases.push(seg('yellow', `! ${p.phase}`));
    else if (p.phase === plan.status.next) phases.push(seg('blue bold', `● ${p.phase}`));
    else phases.push(seg('dim', `○ ${p.phase}`));
  });
  const open = plan.status.open;
  const right = open.length
    ? [seg(open.some((q) => q.severity === 'blocker' && q.status === 'open') ? 'yellow' : 'dim', `${open.map((q) => `${q.id} ${q.status}`).join(', ')}`)]
    : [seg('dim', `next: ${plan.status.next}`)];
  return spread([...name, seg('dim', fit(` · ${plan.status.size}`, 12)), ...phases], right, width);
}

// ---------------------------------------------------------------- main screen

export function renderMain(model, { width, height = Infinity, selected = null, showSelection = true, color = true, now = Date.now(), root }) {
  const clock = new Date(now).toTimeString().slice(0, 8);
  const head = spread([seg('bold', 'work-status '), seg('dim', tildify(root))],
    [seg('dim', `${clock}  ↑↓ select · enter details · r refresh · q close`)], width);

  const body = [];
  if (model.needs.length) {
    body.push([], [seg('bold', 'NEEDS YOU')]);
    for (const n of model.needs) {
      const where = [n.ticket?.repo ?? n.plan ?? n.repo, n.since ? age(now - n.since) : null].filter(Boolean).join(' · ');
      body.push(spread([
        seg('', '  '), seg(NEED_STYLE[n.mark], fit(n.mark, 3)),
        seg('bold', fit(n.ticket?.id ?? '', 10), n.ticket?.key), seg('', n.text),
      ], [seg('dim', where)], width));
    }
  }
  for (const g of model.building) body.push([], ...groupLines(g, width));
  if (model.finished.length) {
    body.push([], ...chipLines('FINISHED', model.finished.map((g) => [seg('green', '✓ '), seg('dim', g.label)]), width));
  }
  if (model.untrackedEarlier.length) {
    const n = model.untrackedEarlier.length;
    body.push([seg('', '  '), seg('dim', fit('', LABEL_W)), seg('dim', `${n} earlier run${n === 1 ? '' : 's'} from before the event log (batch-*.md), not shown`)]);
  }
  if (model.planning.length) {
    body.push([], [seg('bold', 'PLANNING')], ...model.planning.map((p) => planningLine(p, width)));
  }
  if (body.length === 0) {
    body.push([], [seg('dim', `Nothing in ${tildify(root)} yet: plans and runs show up here once work-plan or work-work starts.`)]);
  }

  // Selectable tickets in screen order; the selection falls back to the first.
  const order = [];
  body.forEach((line, i) => line.forEach(([, , key]) => { if (key && !order.some((o) => o.key === key)) order.push({ key, line: i }); }));
  const current = order.find((o) => o.key === selected) ?? order[0] ?? null;

  const room = Math.max(height - 1, 0);
  const top = current ? Math.min(Math.max(current.line - Math.floor(room / 2), 0), Math.max(body.length - room, 0)) : 0;
  const shown = [head, ...body.slice(top, top + room)];
  const highlighted = showSelection ? current?.key : null;
  return { lines: shown.map((l) => paint(cut(l, width), { color, selected: highlighted })), order: order.map((o) => o.key), selected: current?.key ?? null };
}

// ------------------------------------------------------------------- details

const CHECK_MARK = { pass: ['green', '✓'], fail: ['red', '✗'], running: ['yellow', '●'] };

export function renderDetail(t, { width, color = true, now = Date.now() }) {
  const row = (label, ...parts) => [seg('', '  '), seg('dim', fit(label, LABEL_W)), ...parts];
  const where = [t.repo, t.wave && `wave ${t.wave}`, t.worker && `worker ${t.worker}`].filter(Boolean).join(' · ');
  const lines = [[seg('bold', fit(`${t.id} ${t.title}`, Math.max(width - [...where].length - 1, 10))), seg('dim', where)], []];

  lines.push(row('stage', ...strip(t), seg('', t.doing)));
  const since = t.since ? ` since ${age(now - t.since)} ago` : '';
  lines.push(row('state', seg('', `${t.state ?? 'not in a run yet'}${t.round ? ` · round ${t.round}` : ''}${since}`),
    seg('dim', t.live ? `  agent ${t.live.status}` : t.worker ? '  agent gone' : '')));
  if (t.question) lines.push(row('question', seg('yellow', t.question)));
  if (t.reason) lines.push(row('reason', seg('yellow', t.reason)));
  if (t.note) lines.push(row('note', seg('', t.note)));
  if (t.marker) lines.push(row('worker', seg('', `ended its turn with ${t.marker.marker} ${age(now - Date.parse(t.marker.at))} ago`)));

  const checks = Object.entries(t.checks);
  if (checks.length) {
    lines.push(row('checks', ...checks.flatMap(([name, c], i) => {
      const [style, mark] = CHECK_MARK[c.status] ?? ['dim', '○'];
      const took = c.status === 'running' ? ` (${age(now - Date.parse(c.at))})` : c.durationMs ? ` (${Math.round(c.durationMs / 1000)}s)` : '';
      return [seg('', i ? '  ' : ''), seg(style, mark), seg('', ` ${name}${took}`)];
    })));
  }
  if (Object.keys(t.validators).length) lines.push(row('validators', seg('', validatorsText(t.validators)), seg('dim', t.round ? `   round ${t.round + 1}` : '')));
  if (t.video) {
    const [style, mark] = CHECK_MARK[t.video.status] ?? ['dim', '○'];
    lines.push(row('video', seg(style, mark), seg('', ` ${t.video.status === 'running' ? 'recording' : t.video.status === 'pass' ? 'recorded' : 'recording failed'} ${age(now - Date.parse(t.video.at))} ago`)));
  }
  if (t.pr) {
    const gh = t.gh;
    const parts = gh ? [
      gh.state === 'open' ? (gh.draft ? 'draft' : 'open') : gh.state,
      gh.ci.total ? `CI ${gh.ci.passed}/${gh.ci.total} passed${gh.ci.failed ? `, ${gh.ci.failed} failed` : ''}${gh.ci.running ? `, ${gh.ci.running} running` : ''}` : 'no CI checks',
      `${gh.comments} comment${gh.comments === 1 ? '' : 's'}`,
      gh.reviewDecision && gh.reviewDecision.toLowerCase().replace('_', ' '),
    ].filter(Boolean) : ['not checked on GitHub yet'];
    lines.push(row('PR', seg('blue', `#${prNumber(t.pr)}`), seg('', ` ${parts.join(' · ')}`)), row('', seg('dim', t.pr)));
  }
  if (t.blockedBy.length) lines.push(row('blocked by', seg('', t.blockedBy.join(', '))));
  if (t.branch) lines.push(row('branch', seg('', t.branch), seg('dim', t.pane ? `  pane ${t.pane}` : '')));
  if (t.run) lines.push(row('log', seg('dim', `${t.run.file.split('/').pop()}, last event ${age(now - t.run.mtime)} ago`)));
  lines.push([], [seg('dim', '  esc back · q close')]);
  return { lines: lines.map((l) => paint(cut(l, width), { color })) };
}

function paint(line, { color, selected }) {
  return line.map(([style, text, key]) => {
    const styles = [...(style ? style.split(' ') : []), ...(key && key === selected ? ['reverse'] : [])];
    if (!styles.length) return text;
    if (!color) return key && key === selected ? `[${text}]` : text;
    return `\x1b[${styles.map((s) => CODES[s]).join(';')}m${text}\x1b[0m`;
  }).join('');
}
