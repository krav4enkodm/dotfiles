---
name: work-plan-solution
description: Solution phase of work-plan; run only by the work-plan skill, with the plan folder as its argument. Decides how the approved brief will be built and how it fits the existing architecture — today's architecture of the area, two to four approaches with pros and cons, then, once the user picks one, the target components and architecture decisions that contracts, split and review build on. Draws it as a page. Never asks the user.
argument-hint: "<plan dir>"
user-invocable: false
context: fork
---

# Solution

Plan folder: `$ARGUMENTS`. File formats: `~/.claude/skills/work-plan/references/plan-files.md`.

Read `state.json`, `input/concept.md`, `brief.md`, `decisions.md`, `questions.md` and everything in `context/`. Write only `solution.md`, `questions.md`, `decisions.md` and the page under `explain/`.

The brief says what will be built; this phase says how. That means which components carry each rule, where the state lives, the path a request takes, and what is new or reused. Contracts, tickets and reviews all build on it, so this is the cheapest point to change the approach. The user reads the page to choose an approach and to check the target before any contract is written.

## If answers are waiting

If `questions.md` has `answered` questions from phase `solution`, apply each one first and set it to `applied`. When the approach question is answered, mark that approach `(chosen)` and write the target (steps 3 and 4). Other answers go into the target or the architecture decisions they settle. Add any follow-up an answer opens.

## 1. Today

Map the part of the system the work lands in, from the repo context files and the code:

- the components involved and their boundaries (services, modules, packages, screens);
- where the state lives, and who writes and reads it;
- how a request, job or event flows through them today;
- the closest existing feature that solves a similar problem.

Check every claim in the code and cite it as `path:line`. Read library behaviour from the installed source, not memory. Leave out parts the work doesn't touch.

## 2. Approaches

Write two to four approaches. Each one should be an approach you would defend to a senior engineer. Don't add a weak option to make another look good. When the codebase already has a pattern for this kind of work, extending it is one of the approaches. First name the criteria that decide between them for this problem, such as consistency of the data, repos touched, reuse of an existing pattern, cost under known volume, or what the next feature needs. For each approach:

- the idea in one sentence;
- what it adds, changes or reroutes, by repo and path, checked to exist;
- how the main flow and the failure path run through it;
- pros and cons specific to this codebase ("reuses the retry wrapper in `jobs/`", not "more maintainable");
- risks, and what it rules out or makes expensive later;
- size (S, M or L) and roughly how many tickets.

**If only one approach makes sense**, write it as `(chosen)` with one line on why no alternative is worth weighing, for example "the repo has one way to add an endpoint and this is it". Then go to step 3.

**Otherwise**, add a question to `questions.md` in phase `solution`, status `open`, severity `blocker`. Ask "Which approach builds <goal>?". `Checked:` says what you read, and `Affects:` lists the rules it decides. `Options:` lists each approach with its one-line trade-off, the recommended one first with its reason. Draw the page (step 5) and return: the target is written after the user picks.

## 3. Target

Once an approach is chosen, list one **K** item for each component the work adds or changes. A component is a piece someone builds and reviews as a unit, such as an endpoint, a job, a table, a screen section, a page or a shared helper; not every file. For each one, give its name, its repo and path, and what it does for which rules, examples or inventory elements. Components reused unchanged belong in Today, not here.

`plan.mjs check` fails while a K item is built by no ticket. Mark a component `[out]` only with its reason.

## 4. Architecture decisions

List one **A** item for each choice about how it is built. Start with the chosen approach, then the choices it leaves: where logic lives, what is computed where, sync or async, storage, indexes and migrations, caching, paging, how errors reach the caller, what is reused and what is new. Write each as `- **A1** <decision> — <why; what it costs>`.

Architecture decisions go here, not in `decisions.md`. That file keeps the brief's small, reversible decisions. If the brief left an architecture choice in `decisions.md` or under "For the solution", move it here with a new A id and note the move. When a choice is real and neither the code nor the chosen approach settles it, raise a question in phase `solution` (`blocker`, or `gap` when a sensible default exists).

Then write **Fit with the architecture**: the conventions the target follows, and any it breaks, with the reason.

**Task-sized plans:** Today in a paragraph, an approach question only when there is a real choice, and a target of usually one to three components.

Ids are stable across runs: keep the ids that are still there and give new items new numbers.

## 5. Draw the page

Write `explain/solution.html` in the plan folder. Follow the `explain` skill's "Write the page" step (`~/.claude/skills/explain/SKILL.md`) and the options shape in `~/.claude/skills/explain/references/page-shapes.md`:

- **Before the pick:** Today, the approaches, side by side, the recommendation.
- **After the pick:** the target leads the page: Today's diagram with the chosen approach's changes highlighted and the K ids on the drawing, then the architecture decisions and the fit. The approaches stay below, under "Considered".

Publish it as that skill's "Publish" step says, and keep the slug and link in `explain/solution.json`, so the second run updates the same page. If the artifacts server isn't connected, keep the HTML and return its path.

## Return

Exactly one line, then at most five lines: the page link (or the HTML path), the chosen approach or the approaches on offer, the number of K and A items, and anything that changes the brief:

- `PHASE solution: NEEDS-ANSWERS <n>` when any question from phase `solution` is `open`;
- `PHASE solution: DONE` otherwise;
- `PHASE solution: FAILED <reason>` when `brief.md` or the context files are missing.
