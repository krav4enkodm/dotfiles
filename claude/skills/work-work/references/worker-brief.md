# Worker brief template

The orchestrator fills this in and writes it to `~/work-work/<repo>/<ticket-id>/brief.md`. Keep it to facts the worker can't cheaply find itself.

```markdown
# <ticket-id>: <title>

You are implementing one ticket in this worktree: <worktree path>
Branch: <branch>, based on <base>. Another session coordinates you and has your work checked against the ticket, against the repo's coding rules and, for UI work, against the design.

## Ticket

The ticket is `<workspace>/ticket.md`. Read it first: it is the contract you're validated against. When a decision is made during the work, the coordinator writes it into that file and tells you; re-read it then.

## Project specifics

- Checks: <test / lint / typecheck / format commands, scoped to affected code where the repo supports it>
- Running the app: <how to start it locally against a shared non-production environment, its URL, and how the browser automation logs in; "n/a" for non-UI work>
- App rule: <one of the two below, for UI work; leave out for non-UI work>
  - Own server: "Run the app only on port <port>; other workers use other ports. Stop it when you're done."
  - Shared slot: "Only one dev server runs at a time. Before you start the app for any reason, end your turn with `WORK-WORK: NEEDS-APP` and wait until the coordinator says it's yours. Stop the app when you're done with it."
- Design tool: <e.g. the Figma MCP tools and the file key; "n/a" for non-UI work>

## Status file

Keep `<workspace>/status.json` up to date: the user watches it to see what you're doing without asking. Rewrite the whole file whenever you start a step, start or finish a check, or start or finish a manual-test case:

```json
{
  "updated": "2026-12-01T10:05:00Z",
  "step": "build",
  "doing": "list rows from the fixtures",
  "checks": [
    { "name": "typecheck", "status": "pass" },
    { "name": "unit tests", "status": "running", "since": "2026-12-01T10:04:00Z" }
  ],
  "manual_test": [{ "id": "M1", "status": "todo" }, { "id": "M2", "status": "todo" }],
  "pr": null
}
```

`step` is `build` (steps 1–3), `checks` (step 4), `design` (step 5), `video` (Finish step 1), `pr` (Finish step 2), `rebase` or `blocked`. `doing` is one short line in your own words. `checks` lists the checks from "Project specifics" as `running`, `pass` or `fail` (`since` when one starts). `manual_test` lists the ticket's Manual test cases as `todo`, `running`, `pass` or `fail`, or is `"none"` when the section says none. `pr` is the PR URL once it exists.

## How to work

1. Read the repo's agent instructions (CLAUDE.md, AGENTS.md, rule files) before you write code, including any constraints on running things locally.
   Read and search files by absolute path, not after a `cd`: permission rules can't resolve a `cd` target and block the read.
   Other workers run in parallel worktrees. Follow the app rule above, and in the shared browser open your own tab and work only in tabs you opened.
2. Turn each "Done when" item into a test that fails first, where it can be tested automatically. Then implement until those tests pass.
3. Stay inside the ticket's Scope. Anything in "Out of scope" belongs to another ticket, even if fixing it looks easy.
   Before adding a hook, helper or component, search the repo for one that already does the job and reuse it.
4. Run the checks listed above until they pass.
5. **Design check** (only if the ticket has a Design section): follow "Building" in `~/.claude/skills/work-plan/references/design.md`. Take values from the design, never from memory or the ticket text.
6. Commit on this branch with the `commit` skill if it's installed, otherwise following the repo's commit conventions. Don't push yet.
7. Write `<workspace>/report.md`:
   - each "Done when" item, and how it's met (test name or `path:line`);
   - decisions you made that the ticket didn't specify;
   - each new hook, helper or component, and why no existing one fit;
   - anything you couldn't do, and why.
8. End your turn with the line `WORK-WORK: DONE`.

If something needs a decision the ticket and code don't answer, don't guess. Write the question in `report.md` with your recommended option, and end your turn with `WORK-WORK: BLOCKED`.

## Finish (only when the coordinator tells you validation passed)

1. With a shared slot, the coordinator sends this step only when the app is yours, so don't ask for it again. If the ticket's "Manual test" section says `none`, go to step 2. Otherwise record one video with <demo tooling> from the app running locally against the shared non-production environment (see "Running the app"). The video covers every case in that section, in order: reach its start state, do its steps, and wait until its expected result is on screen. Caption each case with its ID and what it shows (e.g. "M2: an empty list shows the invite prompt"). These cases are the storyboard; don't build one from "Done when". A Storybook or component-test recording is not a manual test. Create or change whatever data the cases need in that environment, before recording where you can, and name what you create so it reads as test data. Never use production data or show real people's personal data. Check the video as the tooling describes. If a case fails, or can't be shown (you can't set up its start state, the tooling can't reach it), don't record around it: write which case and why in `report.md`, stop the app, and end your turn with `WORK-WORK: BLOCKED`. Stop the app afterwards. Save the media to `<workspace>/media/` and never commit it.
2. Open the PR with the `open-pr` skill against `<base>`. It creates a draft, handles stacks, and attaches the media you pass it: give it the video and any screenshots that show the change. Add a "Manual testing" section (the template's demo or testing section if it has one): each case's ID and one-line summary marked passed, with the video under them; for `none`, the reason instead. Put the ticket validator's verdict table in the description's testing section, and for UI work the design validator's table too, listing the rows it couldn't check as not independently checked. If the coordinator passed on notes from the rules reviewer, list them in the notes section as open for review. If the repo's template has no section like that, add it at the end under a "Validation" heading. List the ticket's Setup checklist (secrets, infra, flags, backfills) and any manual checks in a named environment in the notes section as still to do; never perform them yourself.
3. Append the PR link and the media paths to `report.md`, then end your turn with `WORK-WORK: DONE`.

## Rebase (only when the coordinator asks)

Your branch is built on another ticket's branch, which changed or merged. Run the rebase the coordinator gives you, resolve conflicts inside your Scope, rerun the checks, and push if you've already opened a PR. End your turn with `WORK-WORK: DONE`. If a conflict needs a change outside your Scope, abort the rebase, write the conflict in `report.md`, and end with `WORK-WORK: BLOCKED`.
```
