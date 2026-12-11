# Page shapes

What each kind of page holds, in order. Every page opens with the answer in a
sentence or two and the one diagram that carries it, then the detail. Headings
state their point ("Writes go through the queue, reads don't"), not a topic
("Architecture"). Leave out a section that would be empty.

Every page ends with:

- **Open questions:** what the code didn't settle, each with what was checked.
- **Sources:** the files read, as `path:line`, grouped by repo; the plan files,
  PR or ticket the page was built from.

## Options

Solution design: how the thing could be built, so the user can choose before
tickets are cut. A plan's solution phase draws its page with this shape.

1. **What we're building:** the goal and the constraints that decide between
   options (from the brief, the contracts, the existing code), in a few lines.
   Name the criteria the options are judged on here, from this problem: data
   consistency, number of repos touched, reuse of an existing pattern, what a
   later feature needs. Not a generic list.
2. **Today:** the part of the system the work lands in, as a diagram, with the
   closest existing feature that solves a similar problem.
3. **One section per option** (two to four):
   - the idea in one sentence;
   - a diagram of the same system as "Today", showing what this option adds,
     removes or reroutes, highlighted, so options can be compared by eye;
   - what it touches: new and changed pieces, by repo and path;
   - how the main flow runs through it, including the failure path;
   - pros and cons, each concrete to this codebase ("reuses the existing
     `jobs/` retry wrapper", not "more maintainable");
   - risks and what it rules out or makes expensive later;
   - relative size (S / M / L) and roughly how many tickets.
4. **Side by side:** a table, options as columns, the criteria from 1 as rows,
   a short phrase per cell.
5. **Recommendation:** the option, why, and what would change the
   recommendation (a fact the user might know that tips it).
6. **Decisions this leaves:** the questions any option still needs answered
   (who owns a field, what an error shows), so they reach the brief.

Once an option is chosen (a plan's solution after the user's pick), the page
turns around: the **target** leads, as Today's diagram with the chosen
option's changes highlighted and each component's id on the drawing, then the
components one line each, the architecture decisions, and how it fits the
existing architecture. The options follow under "Considered", unchanged.

## How it works

1. **In one paragraph:** what it does, for whom, and where it starts.
2. **The flow:** a sequence or flow diagram from the trigger to the end state,
   each hop labelled with what moves (a request, an event, a row).
3. **Step by step:** one short entry per hop: what runs, where (`path:line`),
   what it reads and writes, what can fail and what happens then.
4. **Data:** where the state lives (tables, caches, stores, client state), who
   writes and who reads each piece.
5. **Edges and surprises:** retries, caching, feature flags, permissions,
   anything a newcomer would get wrong.
6. **Where to change it:** for the common changes, the file to start in.

## Change

What a PR or branch does to the system.

1. **In one paragraph:** what changes for a user or a caller.
2. **Before and after:** the same diagram twice, or one diagram with the
   changed edges highlighted.
3. **The pieces:** each changed area, what it did and what it does now,
   `path:line` at head.
4. **What it doesn't change:** callers and paths left alone that one might
   expect to move.
5. **Rollout:** migrations, flags, order of deploy, if any.

## Why

A bug, a slowdown or a surprising value, traced to its cause.

1. **The answer:** the cause in a sentence.
2. **The chain:** a diagram from the trigger to the symptom, each link with its
   evidence (code, log line, query plan, data).
3. **Ruled out:** the other likely causes and what excluded each.
4. **Ways to fix it:** one to three, each with its trade-off; mark the one you
   would pick.

## Compare

Libraries, tools or approaches, for this codebase.

1. **The verdict:** which to pick here and the one reason that decides it.
2. **Criteria:** what matters for this use, from the code and the request.
3. **Side by side:** a table, one row per criterion, with evidence (installed
   versions, bundle size, the API you'd call, what the repo already uses).
4. **What each looks like here:** a short code sketch of the same task in each.
5. **Switching cost:** what moving from the current choice takes.

## Map

Orientation in an unfamiliar repo or area.

1. **What it is:** purpose, stack and versions, how it runs.
2. **The layout:** a diagram of the main parts and how they depend on each
   other, with the folder each lives in.
3. **The main flows:** two or three, each a few hops with `path:line`.
4. **Conventions:** how a feature is laid out here, with the best example to
   copy; the check commands.
5. **Where to start** for the user's stated goal, if they gave one.
