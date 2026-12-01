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
flowchart TD
  classDef you fill:#fe640b22,stroke:#fe640b,stroke-width:2px
  classDef claude fill:#1e66f522,stroke:#1e66f5,stroke-width:2px
  classDef agent fill:#8839ef22,stroke:#8839ef,stroke-width:2px

  idea(["Idea or rough ticket"]):::you
  recon["Recon<br/>map repos and design"]:::claude
  explore["Explore agent<br/>one per repo"]:::agent
  brief["Brief<br/>flows, rules, data map"]:::claude
  okBrief{{"✋ Approve the brief"}}:::you
  contracts["Contracts<br/>shared API, types, props"]:::claude
  okContracts{{"✋ Approve contracts"}}:::you
  split["Split<br/>tickets, waves, manual tests"]:::claude
  review["Review<br/>one readiness round"]:::claude
  readiness["readiness-reviewer<br/>per ticket + across"]:::agent
  okPublish{{"✋ Approve and publish"}}:::you
  published(["Tickets + wave table<br/>in the tracker"]):::claude

  idea --> recon --> brief --> okBrief --> contracts --> okContracts --> split
  recon <-.-> explore
  split -- "until plan.mjs check passes" --> split
  split --> review --> okPublish --> published
  review <-.-> readiness
```

- A task (one PR) skips contracts. Existing tickets go straight to review.
- Phases never ask you anything themselves: they write questions to the plan
  folder, `work-plan` asks them, and the phase runs again, for up to 3 rounds.
- Each ticket gets "Done when" (named tests) and a "Manual test" section:
  cases M1, M2, … with a start state, steps and expected result, or `none`
  with the reason.

## 2 · Build: `/work-work`, per ticket

```mermaid
flowchart TD
  classDef you fill:#fe640b22,stroke:#fe640b,stroke-width:2px
  classDef claude fill:#1e66f522,stroke:#1e66f5,stroke-width:2px
  classDef agent fill:#8839ef22,stroke:#8839ef,stroke-width:2px
  classDef worker fill:#40a02b22,stroke:#40a02b,stroke-width:2px

  start(["/work-work &lt;plan&gt;"]):::you
  gate["Gate opens<br/>worktree on its base"]:::claude
  implement["Implement<br/>tests first, commit"]:::worker
  marker{"Worker's marker"}:::claude
  answer{{"✋ Answer the question"}}:::you
  validate["Validators in parallel<br/>ticket · rules · design"]:::agent
  verdict{"All PASS?"}:::claude
  fix["Fix every gap list<br/>at most 2 rounds"]:::worker
  record["Record the manual test<br/>every case, on staging"]:::worker
  pr(["Draft PR<br/>verdicts + video"]):::worker

  start --> gate --> implement --> marker
  marker -- "BLOCKED" --> answer
  answer -- "written into ticket.md" --> implement
  marker -- "DONE" --> validate --> verdict
  verdict -- "FAIL" --> fix --> validate
  verdict -- "PASS" --> record --> pr
  record -- "a case fails" --> answer
  verdict -. "PASS opens dependents' gates" .-> gate
```

- Every ticket whose gate is open runs at the same time. A ticket with no open
  blockers starts at once; with one, when that blocker passes and stacks on its
  branch; with two or more, when all but one have merged.
- The design validator runs only for tickets with a Design section. It is the
  only validator that uses the browser.
- A worker that needs the single dev-server slot ends with `NEEDS-APP` and waits.

## 3 · Review, merge, clean up

```mermaid
flowchart TD
  classDef you fill:#fe640b22,stroke:#fe640b,stroke-width:2px
  classDef claude fill:#1e66f522,stroke:#1e66f5,stroke-width:2px
  classDef agent fill:#8839ef22,stroke:#8839ef,stroke-width:2px
  classDef worker fill:#40a02b22,stroke:#40a02b,stroke-width:2px

  pr(["Draft PR"]):::worker
  reviewPr{{"✋ Review the PR<br/>diff, verdicts, video"}}:::you
  second["/pr-review<br/>pr-reviewer agent"]:::agent
  amend["Amend ticket.md<br/>worker applies, validated again"]:::worker
  merge{{"✋ Mark ready, merge"}}:::you
  watch["Merge watch<br/>dependents rebase"]:::claude
  clean(["/work-clean<br/>remove merged worktrees"]):::you

  pr --> reviewPr
  reviewPr -. "second opinion, never posts" .-> second
  reviewPr -- "ask for changes" --> amend --> pr
  reviewPr -- "approve" --> merge
  merge --> watch
  merge --> clean
```

- Claude is denied `gh pr merge` and `gh pr ready`; merging is yours.
- `/work-clean` keeps any worktree that could lose work and never forces a removal.

The skills, agents and rules are listed in the [README](../README.md).
