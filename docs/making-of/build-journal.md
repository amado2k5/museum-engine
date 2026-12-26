# Build journal of the eight country museums

One dated entry per completed set: the museum or museums it touched, the decisions it took, what went wrong, and
counts read from tools. Times are UTC. There is no screen recording of this run.

## Set 1 · The engine contract · 26 December 2026

**Touched:** the engine (`amado2k5/museum-engine`), created on this day. No museum repository yet.

**What was done.**
- The plan folder, the ground-work entry files of Turkey, Iraq and Syria, Indonesia's decisions, islam.museum's
  content-safety rule on `origin/main` (`c497f919d7e`), Morocco's architecture, pitfalls and plan, and the core
  of its generator were read.
- The build image `/Volumes/country-build` (600 GB, APFS, sparse) was made on the LaCie. Fresh clones: the eight
  country repositories (five are empty), the engine, and Egypt (`a4127757`) and Morocco (`f00275f`) as read-only
  references.
- The contract of the engine was written: `registry/countries.json`, `tools/lib/config.mjs`, `tools/lib/paths.ts`,
  the architecture, the pitfalls, the plan and the decisions E1 to E9.
- Five helpers were started: two port the engine in their own worktrees (the generator side and the deploy side),
  three map the ground work of Turkey, Iraq and Syria.

**Decisions.** E1 (the engine is a checkout in `.engine/`), E2 (start from Morocco's engine), E3 (the engine
decides nothing a visitor sees), E4 (hosting follows from the slug), E5 (rate-limit namespaces and heartbeat
minutes), E6 (a class has an id and a path), E7 (one home museum per shared subject), E8 (no default number of one
museum in the engine), E9 (the blocked list, and the stricter reading until the founder answers).

**What went wrong.**
- Attaching the new disk image took longer than two minutes on the busy drive; the command went on in the
  background and ended well.
- The founder sent Egypt's handover after the helpers had started. The contract was changed (commit `d4ea088`)
  and each helper was sent the rules that bind its part (lesson `a-helper-starts-before-the-brief-changes`).
- Free swap on the Mac stood at 1,046 MB of 6,144 MB from the start (other sessions' jobs). Heavy steps are kept
  to one at a time.

**Counts read from tools.**
- `tests/config.test.js`: 8 tests, 8 pass.
- Wikidata, read back on this day: Q43 Turkey (TR), Q796 Iraq (IQ), Q858 Syria (SY), Q252 Indonesia (ID), Q843
  Pakistan (PK), Q805 Yemen (YE), Q1049 Sudan (SD), Q262 Algeria (DZ).
- Rate-limit namespaces computed for the eight: 7331 to 7402; none equals Egypt's (7311, 7312) or Morocco's (7321,
  7322).
- Secrets set in the nine repositories: none yet.
