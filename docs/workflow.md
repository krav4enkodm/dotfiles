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
%%{init: {"theme": "base", "themeVariables": {"fontSize": "16px", "primaryTextColor": "#1f2328", "textColor": "#1f2328", "lineColor": "#8b949e", "edgeLabelBackground": "#f6f8fa"}, "flowchart": {"wrappingWidth": 280, "padding": 16, "rankSpacing": 45, "nodeSpacing": 40}}}%%
flowchart TD
  classDef you fill:#ffe4d2,stroke:#e8590c,stroke-width:2px,color:#1f2328
  classDef claude fill:#dbe7ff,stroke:#1e66f5,stroke-width:2px,color:#1f2328
  classDef agent fill:#eadcff,stroke:#7c3aed,stroke-width:2px,color:#1f2328

  idea(["Idea or rough ticket"]):::you
  recon["Recon<br/>map the repos and the design"]:::claude
  explore["Explore agent<br/>one per repo"]:::agent
  brief["Brief<br/>flows, rules, data map"]:::claude
  contracts["Contracts<br/>shared API, types, props"]:::claude
  split["Split<br/>tickets, waves, manual tests"]:::claude
  review["Review<br/>one readiness round"]:::claude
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
%%{init: {"theme": "base", "themeVariables": {"fontSize": "16px", "primaryTextColor": "#1f2328", "textColor": "#1f2328", "lineColor": "#8b949e", "edgeLabelBackground": "#f6f8fa"}, "flowchart": {"wrappingWidth": 280, "padding": 16, "rankSpacing": 45, "nodeSpacing": 40}}}%%
flowchart TD
  classDef you fill:#ffe4d2,stroke:#e8590c,stroke-width:2px,color:#1f2328
  classDef claude fill:#dbe7ff,stroke:#1e66f5,stroke-width:2px,color:#1f2328
  classDef agent fill:#eadcff,stroke:#7c3aed,stroke-width:2px,color:#1f2328
  classDef worker fill:#d9f2d0,stroke:#2f8a1f,stroke-width:2px,color:#1f2328

  start(["/work-work #lt;plan#gt;"]):::you
  gate["Gate opens<br/>worktree on its base"]:::claude
  implement["Implement<br/>tests first, commit"]:::worker
  validate["Validators in parallel<br/>ticket · rules · design"]:::agent
  fix["Fix<br/>every gap list, at most 2 rounds"]:::worker
  record["Record the manual test<br/>every case, on staging"]:::worker
  pr(["Draft PR with verdicts + video"]):::worker

  start --> gate --> implement
  implement -- "BLOCKED: you answer, into ticket.md" --> implement
  implement -- "DONE" --> validate
  validate -- "any FAIL" --> fix --> validate
  validate -- "all PASS" --> record --> pr
  record -- "a case fails: BLOCKED" --> implement
  validate -. "PASS opens the next gates" .-> gate
```

- Every ticket whose gate is open runs at the same time. A ticket with no open
  blockers starts at once; with one, when that blocker passes and stacks on its
  branch; with two or more, when all but one have merged.
- The design validator runs only for tickets with a Design section. It is the
  only validator that uses the browser.
- A worker that needs the single dev-server slot ends with `NEEDS-APP` and waits.

## 3 · Review, merge, clean up

```mermaid
%%{init: {"theme": "base", "themeVariables": {"fontSize": "16px", "primaryTextColor": "#1f2328", "textColor": "#1f2328", "lineColor": "#8b949e", "edgeLabelBackground": "#f6f8fa"}, "flowchart": {"wrappingWidth": 280, "padding": 16, "rankSpacing": 45, "nodeSpacing": 40}}}%%
flowchart TD
  classDef you fill:#ffe4d2,stroke:#e8590c,stroke-width:2px,color:#1f2328
  classDef claude fill:#dbe7ff,stroke:#1e66f5,stroke-width:2px,color:#1f2328
  classDef agent fill:#eadcff,stroke:#7c3aed,stroke-width:2px,color:#1f2328
  classDef worker fill:#d9f2d0,stroke:#2f8a1f,stroke-width:2px,color:#1f2328

  pr(["Draft PR"]):::worker
  reviewPr(["You review: diff, verdicts, video"]):::you
  second["/pr-review<br/>pr-reviewer agent, never posts"]:::agent
  amend["Amend ticket.md<br/>worker applies, validated again"]:::worker
  merge(["You mark it ready and merge"]):::you
  watch["Merge watch<br/>dependents rebase"]:::claude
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
