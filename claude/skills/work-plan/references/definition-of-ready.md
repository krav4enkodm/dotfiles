# Definition of Ready and ticket template

## Definition of Ready

A ticket is ready when all of these hold:

- [ ] **One clear outcome.** The title names it; the first line says its wave and blockers (e.g. "Wave 2 · blocked by PROJ-12").
- [ ] **Scope is concrete.** Names the files, modules, fields, endpoints, or config it changes. A new data model lists every field with type and required/optional.
- [ ] **Scope says what, not how.** Each listed change names the requirement it serves; a change no requirement needs is cut. Code shape (types, wrappers, abstractions, timeouts, caching) is prescribed only where the codebase forces it; otherwise the worker picks the simplest code that meets Done when. The approach itself comes from the plan's solution, not from the ticket: see "Follows the solution".
- [ ] **Out of scope is explicit**, naming which sibling ticket owns each excluded part.
- [ ] **Safe to ship alone.** Merging and deploying it without the tickets above it breaks nothing and exposes nothing.
- [ ] **No open questions**, or each remaining one is explicitly deferred with a default.
- [ ] **Done when** is testable: named tests, plus a manual check in a named environment.
- [ ] **Manual test is decided.** Either the use cases the PR's video must show, or `none` with the reason (e.g. "refactor, no behaviour change", "backend only, covered by tests"). Each case has an ID (M1, M2, …), a start state (who is signed in, and the data it needs; the worker creates what's missing in the shared non-production environment), the steps, and the result a viewer sees. Cases come from the brief's examples and cover what a user would try: the main flow, plus the empty, error and permission states the ticket changes.
- [ ] **Verification environment is stated**, e.g. staging by hand, unit tests only, or production after a manual trigger.
- [ ] **Setup outside the code is a checklist**: accounts, secrets, variables, feature flags, infra, data backfills. Each item says who or where.
- [ ] **Dependencies are real.** "Blocked by" links reflect what the ticket needs to work, not the order of the plan. The wave follows from them.
- [ ] **Traceable** (tickets from a plan with a brief). `Covers:` lists the brief's rules and examples, the inventory elements, the solution's components and the contracts the ticket delivers, and "Done when" proves the examples it covers. A plan over several repos also names the ticket's `Repo:`.
- [ ] **Follows the solution** (tickets from a plan with a solution). `Covers:` names the components (K ids) the ticket builds, Scope builds them where `solution.md` puts them, and the architecture decisions that shape it are quoted under Decisions by id. Nothing in it contradicts an architecture decision.
- [ ] **Parallel-safe.** No file in its Scope is changed by another ticket in the same wave, and a contract it shares with a parallel ticket comes from a ticket in an earlier wave.
- [ ] **Claims about the code are verified**, including library behaviour, against the installed version.
- [ ] **A bug reproduces.** Steps to reproduce, expected vs actual, and where it was seen (environment, version). The first "Done when" item is a regression test that fails before the fix.
- [ ] **UI work has a Design section** per [design.md](design.md): every element the ticket adds or changes points to its design node, and everything the design can't show is written down.

## Ticket template

```markdown
<Wave and blockers, e.g. "Wave 2 · blocked by PROJ-12." or "Wave 1."> <One sentence on what this delivers.>

Repo: <name, for a plan over several repos>
Covers: <brief, inventory, solution and contract ids, e.g. R1, E2, U3, K2, C1>

## Reproduce

<Bugs only.>
1. <Step>

Expected: <what should happen>. Actual: <what happens>. Seen in: <environment, version>.

## Scope

- <Concrete change, with paths>
- <Data model as a table if there is one: field | type | notes>

## Design

<UI tickets only, per design.md: element map, what the design can't show, allowed deviations. Node IDs and decisions only; no copied values.>

## Out of scope

<What's excluded and which ticket owns it.>

## Decisions

<The architecture decisions that shape this ticket, by id ("A2: derived numbers on the server"), then decisions made during planning, or later during implementation (marked with where they came from): the decision and a short reason.>

## Done when

- Tests: <what they prove>
- Design (UI tickets): every element in the Design section matches its design node or mockup in the running app.
- <Environment>: <manual check>

## Manual test

<The cases the PR's video shows, or "none: <reason>".>

- **M1** <What the user does, in one line>
  - Start: <signed in as …; the data it needs>
  - Steps: <…>
  - Expect: <what is on screen afterwards>

## Setup (outside the diff)

- [ ] <Account / secret / variable / infra step, and where>
```

Leave out "Reproduce", "Design", "Decisions" and "Setup" when they're empty (never "Manual test": it says `none` and why instead), and the `Repo:` and `Covers:` lines when there's nothing to put in them (a single-repo plan, tickets checked without a brief). Security-relevant tickets say so on the first line and ask for the PR description to call it out.
