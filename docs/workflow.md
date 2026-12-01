# Plan to merge

How an idea becomes merged code with `work-plan` and its phase skills,
`work-work`, `pr-review` and `work-clean`. Node colours say who acts: you,
Claude in your session, an independent agent that never edits, or a worker
Claude with its own worktree. Only you start a run, approve the gates, answer
decisions and merge.

```mermaid
flowchart TD
  classDef you fill:#f5a97f33,stroke:#fe640b,color:#4c4f69
  classDef claude fill:#8aadf433,stroke:#1e66f5,color:#4c4f69
  classDef agent fill:#c6a0f633,stroke:#8839ef,color:#4c4f69
  classDef worker fill:#a6da9533,stroke:#40a02b,color:#4c4f69

  subgraph plan ["1 · Plan: /work-plan"]
    idea([Idea, rough ticket or ticket ids]):::you
    size[Size it: task · feature · project · tickets]:::claude
    recon[Recon<br/>work-plan-recon]:::claude
    explore[Explore × repo]:::agent
    brief[Brief<br/>work-plan-brief]:::claude
    okBrief{{Approve the brief ✋}}:::you
    contracts[Contracts<br/>work-plan-contracts<br/><i>feature · project only</i>]:::claude
    okContracts{{Approve contracts ✋}}:::you
    split[Split into waves<br/>work-plan-split<br/>Done when + Manual test per ticket]:::claude
    review[Review<br/>work-plan-review]:::claude
    readiness[readiness-reviewer<br/>per ticket + cross]:::agent
    okPublish{{Approve and publish ✋}}:::you
    publish[Publish tickets, links, wave table]:::claude

    idea --> size --> recon
    recon <--> explore
    recon --> brief --> okBrief --> contracts --> okContracts --> split
    split -- "until plan.mjs check passes" --> split
    split --> review
    review <--> readiness
    review --> okPublish --> publish
  end

  subgraph build ["2 · Build: /work-work, every ticket whose gate is open at once"]
    start(["/work-work &lt;plan&gt;"]):::you
    load[Load this repo's tickets into ticket.md]:::claude
    gate[Gate opens: herdr worktree, base commit]:::claude
    reready[readiness-reviewer<br/>only if its Scope moved]:::agent
    send[Send brief.md, start the worker]:::claude
    implement[Implement: tests first, in Scope, commit]:::worker
    route{Route the marker}:::claude
    answer{{Answer the question}}:::you
    validate[Validate on the diff, without the worker's report]:::claude
    tv[ticket-validator]:::agent
    rr[rules-reviewer]:::agent
    dv[design-validator<br/>tickets with a Design]:::agent
    fix[Fix every gap list<br/>≤ 2 rounds]:::worker
    finish[Finish]:::claude
    record[Record the Manual test cases on staging<br/>open-pr: draft PR]:::worker

    start --> load --> gate
    gate -. "Scope moved" .-> reready
    gate --> send --> implement -- "ends with a marker" --> route
    route -- "BLOCKED" --> answer -- "written into ticket.md" --> implement
    route -- "NEEDS-APP" --> implement
    route -- "DONE" --> validate
    validate --> tv & rr
    validate -.-> dv
    tv & rr & dv --> verdict{All PASS?}:::claude
    verdict -- "FAIL: every gap list" --> fix --> route
    verdict -- "PASS" --> finish --> record
    record -- "a case fails: BLOCKED" --> route
    finish -- "PASS opens the next gates" --> gate
  end

  subgraph ship ["3 · Review, merge, clean up"]
    prs{{Review draft PRs: diff, verdicts, manual-test video}}:::you
    prreview["/pr-review &lt;n&gt;"]:::claude
    reviewer[pr-reviewer]:::agent
    changes{{Ask for changes}}:::you
    amend[Amend ticket.md, validate again]:::claude
    apply[Apply the changes, update the PR]:::worker
    merge{{Mark ready, merge}}:::you
    watch[Merge watch: dependents rebase]:::claude
    clean(["/work-clean"]):::you
    remove[Remove merged worktrees, workspaces, local branches]:::claude

    prs -. "second opinion, never posts" .-> prreview <--> reviewer
    prs --> changes --> amend --> apply
    prs --> merge --> watch
    merge --> clean --> remove
  end

  publish -- "ready tickets + wave table" --> start
  record -- "draft PRs" --> prs
  watch -- "back to Gate opens" --> gate
```

## What the diagram leaves out

- **Which phases run.** A task (one PR) skips contracts. Existing tickets go
  straight to review, and publishing patches them instead of creating new ones.
  The size can change later with `plan.mjs resize`.
- **Questions.** Phases never ask you anything. They write their questions to
  the plan folder, and `work-plan` asks them and runs the phase again, for up
  to 3 rounds.
- **Start gates.** A ticket with no open blockers starts at once. With one
  blocker, it starts when that blocker passes validation and stacks on its
  branch. With two or more, it starts when all but one have merged.
- **Manual test.** Each ticket lists cases M1, M2, … (start state, steps,
  expected result), or says `none` with the reason. The worker records exactly
  those cases in one video against the shared non-production environment and
  creates the data they need. A failing case is never recorded around.

The skills, agents and rules are listed in the [README](../README.md).
