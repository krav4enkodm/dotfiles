# Plan to merge

How an idea becomes merged code with `work-plan`, `work-work`, `pr-review` and
`work-clean`, in three stages. Colours say who acts:

- **Orange:** you. Only you start a run, approve the gates (✋), answer
  decisions and merge.
- **Blue:** Claude in your session, coordinating.
- **Purple:** an independent agent. It never edits and never sees the worker's report.
- **Green:** a worker Claude, one per ticket, in its own herdr worktree.

## 1 · Plan: `/work-plan`

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 260, "rankSpacing": 40, "nodeSpacing": 40}}}%%
flowchart TD
  classDef you fill:#fe640b22,stroke:#fe640b,stroke-width:2px
  classDef claude fill:#1e66f522,stroke:#1e66f5,stroke-width:2px
  classDef agent fill:#8839ef22,stroke:#8839ef,stroke-width:2px

  idea(["Idea or rough ticket"]):::you
  recon["<b>Recon</b><br/>map the repos and the design"]:::claude
  explore["Explore agent<br/>one per repo"]:::agent
  brief["<b>Brief</b><br/>flows, rules, data map"]:::claude
  contracts["<b>Contracts</b><br/>shared API, types, props"]:::claude
  split["<b>Split</b><br/>tickets, waves, manual tests"]:::claude
  review["<b>Review</b><br/>one readiness round"]:::claude
  readiness["readiness-reviewer<br/>per ticket + across"]:::agent
  published(["Tickets + wave table in the tracker"]):::claude

  idea --> recon --> brief
  recon <-.-> explore
  brief -- "✋ you approve" --> contracts
  contracts -- "✋ you approve" --> split
  split -- "until plan.mjs check passes" --> split
  split --> review
  review <-.-> readiness
  review -- "✋ you approve and publish" --> published
```

- A task (one PR) skips contracts. Existing tickets go straight to review.
- Phases never ask you anything themselves: they write questions to the plan
  folder, `work-plan` asks them, and the phase runs again, for up to 3 rounds.
- Each ticket gets "Done when" (named tests) and a "Manual test" section:
  cases M1, M2, … with a start state, steps and expected result, or `none`
  with the reason.

## 2 · Build: `/work-work`, per ticket

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 260, "rankSpacing": 40, "nodeSpacing": 40}}}%%
flowchart TD
  classDef you fill:#fe640b22,stroke:#fe640b,stroke-width:2px
  classDef claude fill:#1e66f522,stroke:#1e66f5,stroke-width:2px
  classDef agent fill:#8839ef22,stroke:#8839ef,stroke-width:2px
  classDef worker fill:#40a02b22,stroke:#40a02b,stroke-width:2px

  start(["/work-work &lt;plan&gt;"]):::you
  gate["<b>Gate opens</b><br/>worktree on its base"]:::claude
  implement["<b>Implement</b><br/>tests first, commit"]:::worker
  answer(["You answer the question"]):::you
  validate["<b>Validators in parallel</b><br/>ticket · rules · design"]:::agent
  fix["<b>Fix</b><br/>every gap list, at most 2 rounds"]:::worker
  record["<b>Record the manual test</b><br/>every case, on staging"]:::worker
  pr(["Draft PR with verdicts + video"]):::worker

  start --> gate --> implement
  implement -- "BLOCKED" --> answer
  answer -- "into ticket.md" --> implement
  implement -- "DONE" --> validate
  validate -- "any FAIL" --> fix --> validate
  validate -- "all PASS" --> record --> pr
  record -- "a case fails" --> answer
  validate -. "PASS opens dependents' gates" .-> gate
```

- Every ticket whose gate is open runs at the same time. A ticket with no open
  blockers starts at once; with one, when that blocker passes and stacks on its
  branch; with two or more, when all but one have merged.
- The design validator runs only for tickets with a Design section. It is the
  only validator that uses the browser.
- A worker that needs the single dev-server slot ends with `NEEDS-APP` and waits.

## 3 · Review, merge, clean up

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 260, "rankSpacing": 40, "nodeSpacing": 40}}}%%
flowchart TD
  classDef you fill:#fe640b22,stroke:#fe640b,stroke-width:2px
  classDef claude fill:#1e66f522,stroke:#1e66f5,stroke-width:2px
  classDef agent fill:#8839ef22,stroke:#8839ef,stroke-width:2px
  classDef worker fill:#40a02b22,stroke:#40a02b,stroke-width:2px

  pr(["Draft PR"]):::worker
  reviewPr(["You review: diff, verdicts, video"]):::you
  second["<b>/pr-review</b><br/>pr-reviewer agent, never posts"]:::agent
  amend["<b>Amend ticket.md</b><br/>worker applies, validated again"]:::worker
  merge(["You mark it ready and merge"]):::you
  watch["<b>Merge watch</b><br/>dependents rebase"]:::claude
  clean(["/work-clean: remove merged worktrees"]):::you

  pr --> reviewPr
  reviewPr -. "second opinion" .-> second
  reviewPr -- "ask for changes" --> amend --> pr
  reviewPr -- "✋ approve" --> merge
  merge --> watch
  merge --> clean
```

- Claude is denied `gh pr merge` and `gh pr ready`; merging is yours.
- `/work-clean` keeps any worktree that could lose work and never forces a removal.

The skills, agents and rules are listed in the [README](../README.md).
