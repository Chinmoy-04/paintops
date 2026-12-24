# PaintOps — project instructions

PaintOps is a learning project built phase by phase. These rules apply in every chat.

## UI phases (U1 to U8)

The master plan is complete. The UI overhaul has its own plan. For a `U` phase:

- Read `docs/UI_PLAN.md` and `docs/UI_PROGRESS.md` **instead of** the master plan and its
  progress log, and record progress and agreed changes there.
- No labs and no lesson notes.
- Load the skills the phase lists, and show stills of the key view before building in depth.
- Follow the plan's colour and consistency rules on every page.
- Everything else below still applies: one phase per chat, check that the previous phase is
  merged, tests, finishing a phase, no attribution.

## Before doing anything

1. Read `docs/MASTER_PLAN.md` (the approved plan) and `docs/PROGRESS.md` (what is done,
   known gaps, and "Next phase: start here").
2. Build **only the one phase** the user asks for.
3. Check out `main`, pull, and verify that `main` contains the previous phase's merged PR.
   If it does not, stop and tell the user. Then confirm in one short message what this
   phase will build before starting.

## Follow the plan strictly

- Do not add, drop, reorder, or substitute features, libraries, or services.
- If something is wrong or impossible, stop and ask. Record any agreed change in
  `docs/MASTER_PLAN.md` and `docs/PROGRESS.md`.
- Each phase: branch from `main` with the branch name in the plan, write and verify the
  basics lab first, then the phase scope, then the lesson note in `docs/learn/`.
- `docs/learn/` is git-ignored: labs and lessons stay on disk and are never committed.

## Tests

```bash
.venv/Scripts/python.exe -m pytest -q
```

All tests must pass before a commit. Before saying something works, run it.

## Finishing a phase

- The phase's final commit updates `docs/PROGRESS.md` (status, what was built, decisions,
  known gaps, and the next phase's "start here" notes).
- Push, then open the PR with `gh pr create` (installed and signed in).
- Then **stop**. Never continue into the next phase in the same chat, even if asked to
  "keep going": tell the user to open a new chat.

## No attribution

Never add `Co-Authored-By` lines for Claude, "Generated with Claude Code" lines, or list
Claude as a collaborator anywhere (commits, PRs, docs, code).
