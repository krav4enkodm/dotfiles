---
name: explain
description: Explain how something works or how it could be built, as a page with diagrams published as a private claude.ai artifact. Covers solution design (two to four real options with pros, cons and a recommendation), a work-plan plan and its solution, how an existing feature, flow or subsystem works, what a PR or branch changes, why a bug happens, a comparison of libraries or approaches, and a map of an unfamiliar repo or area. Every claim about code is checked in the code and cited. Use when asked to "explain", "walk me through", "how does X work", "how could we build X", "what are the options for X", "explain plan <slug>", or "/explain". Not for a quick question a few sentences answer.
argument-hint: "[what to explain | <plan slug> | PR number or branch]"
---

# Explain

The output is one page the user reads to understand something well enough to
decide or to work on it. It answers the question asked, conclusion first, and
shows the mechanism in diagrams rather than describing it. It is published as a
private artifact; the user decides whether to share it.

## Principles

- **Check, don't recall.** Every statement about the code comes from reading it
  in this session and carries `path:line`. Library behaviour comes from the
  installed source or its docs, never memory. What you inferred but couldn't
  confirm is marked as such on the page.
- **Draw the mechanism.** A diagram shows what moves where: the request path,
  the data, the boundary crossed, the one edge an option adds. A box per
  component with no labelled arrows explains nothing.
- **Answer at the depth asked.** A question about one flow gets that flow, not
  the whole system. Leave out what the reader doesn't need to follow it.
- **Options are real.** In solution design, each option is one you would defend
  to a senior engineer: no strawmen to make the recommendation look good. When
  the codebase already has a pattern for this, extending it is one option.
- **No secrets on the page.** No tokens, env values, credentials or personal
  data, even where the code shows them. Keep code excerpts short: the lines
  that make the point.

## 1. Pin down the question

Decide the kind from the argument and the request. If the subject or the kind
is unclear, ask once with the question tool; otherwise go.

| Kind | Asked as | Page shape |
|---|---|---|
| **options** | how could we build X, design options (for a plan, see below) | [options](references/page-shapes.md#options) |
| **how it works** | how does X work, walk me through X, what happens when… | [how it works](references/page-shapes.md#how-it-works) |
| **change** | what does PR 123 / this branch change, explain this diff | [change](references/page-shapes.md#change) |
| **why** | why does X happen, why is this slow, where does this value come from | [why](references/page-shapes.md#why) |
| **compare** | X vs Y, which library, should we use A or B | [compare](references/page-shapes.md#compare) |
| **map** | explain this repo, where does X live, I'm new to this area | [map](references/page-shapes.md#map) |

Then gather the input:

- **A plan slug** (or a path under `~/work-work/plans/`): read the plan's
  files as `~/.claude/skills/work-plan/references/plan-files.md` describes
  them; the repos to read are in `state.json`. A plan's approach is decided by
  its solution phase, not here:
  - asked how the plan will be built, and it has a `solution.md`: give the link
    in `explain/solution.json`, and answer follow-ups from `solution.md` and
    the code;
  - asked that, and it has none: tell the user to run `/work-plan <slug>`,
    which adds the solution phase to a plan started before it existed;
  - asked anything else about the plan (what the brief means, why the tickets
    are cut this way, how a contract is used): explain it from the plan files
    and the code.

  Never change a plan's files; write only under its `explain/` folder.
- **A PR or branch:** resolve base and head as the `pr-review` skill does, and
  read the code at head without checking it out.
- **A ticket id:** read it with the tracker tool if one is available; say so if
  not.
- **A description:** use it as given, in the current repo unless another is
  named. Ask for the path of a repo you can't find; never guess one.

## 2. Investigate

1. Find the entry points yourself: the route, the command, the component, the
   job where the thing starts. Read the closest files fully.
2. For a sweep across many files or naming conventions (every caller of a
   function, every place a field is written, how three other features did
   it), start `Explore` agents in parallel, one per independent question, each
   with the exact question and the paths you already know. Ask them for
   findings with `path:line`, not file dumps.
3. Follow the flow to its ends: where the data comes from, where it's stored,
   what reads it, what happens on failure.
4. For **options**: also read how the codebase solves the closest existing
   problem, the constraints the brief and contracts set, and the repo's
   conventions (`CLAUDE.md`, rules, the context files). Each option names the
   files and pieces it adds or changes, checked to exist.

Keep a list of what you couldn't settle. It goes on the page as open questions,
not as guesses.

## 3. Write the page

1. Call the artifacts server's `guide` with intent `other`, then its `pages`,
   `design` and `diagrams` topics, once per session. Follow them: the page must
   meet their rules.
2. Lay the page out by its kind, from [references/page-shapes.md](references/page-shapes.md).
3. Diagrams are inline SVG as the `diagrams` topic describes, one claim per
   figure, arrows labelled. Mermaid doesn't render there.
4. Show file references as `path:line` text in a monospace style; links to a
   local repo wouldn't open.
5. Write the HTML to a file:
   - for a plan: `<plan dir>/explain/<kind>.html` (never `solution.html`,
     which the solution phase owns);
   - otherwise: `~/work-work/explain/<slug>/index.html`, with a short slug for
     the subject.

## 4. Publish

Publish the file with `publish_files`, with a title naming the subject and an
icon. When it can't attach the file (it's outside the folders this session may
read, or files can't be sent), publish the HTML as content with
`publish_version` instead. Save the returned slug and link next to the HTML, in
a file of the same name ending `.json` (`{ "slug": "...", "url": "..." }`), so
a follow-up republishes the same page instead of making a new one: read the
live version with `get_artifact`, then republish with it as `base_version`.

If the artifacts server isn't connected, say so and give the path of the HTML
file instead. Don't publish anywhere else.

Never change who can see the page; the user shares it from claude.ai if they
want to.

## 5. Report

Give the link and, in at most five lines: the answer in one sentence, the
recommendation (for **options** and **compare**), and the open questions the
page lists.

When the user settles on an option and wants it built, suggest `/work-plan`
with the option named in the request; its solution phase will check the
choice against the brief. Don't run `work-plan` or start implementing
yourself.

## Follow-ups

When the user asks for more on the same subject ("go deeper on option B",
"what about the error path"), investigate the same way, update the HTML file
and republish the same artifact. A new subject gets a new page.
