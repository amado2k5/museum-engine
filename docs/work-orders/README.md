# Work orders

A work order is one piece of phase B, written so that a model that knows nothing of phase A can do it and prove
that it is done. The engine's orders are in this folder (`E-…`). Each museum's orders are in its own
`docs/work-orders/` (`T-…` Turkey, `I-…` Iraq, `S-…` Syria, `N-…` Indonesia, `P-…` Pakistan, `Y-…` Yemen,
`D-…` Sudan, `A-…` Algeria). `docs/HANDOFF-PHASE-B.md` says in which order to take them.

## The rules of every order

1. **Read before you start:** `docs/plan.md` and `docs/HANDOFF-PHASE-B.md` of the engine, the order itself, and the
   files it names under "Read". Nothing else is needed. If the order seems to need a decision, it is a fault of the
   order: stop that order, write the question into `docs/work-orders/QUESTIONS.md` of the same repository, and take
   the next order that does not depend on it. Do not decide for the founder, and do not guess.
2. **One order, one branch, one pull request.** Branch `wo/<id>-<short-name>` from `main`. Fetch and merge `main`
   before every push. The pull request names the order, shows the proof the order asks for, and is merged when its
   checks pass. Never merge into `amado2k5/islam-museum`: the founder merges there.
3. **Never weaken, skip or delete a check or a test.** A check that fails is right until a person says otherwise.
   If you think a check is wrong, write the case into `QUESTIONS.md` with the file and the line.
4. **No deploy.** Only the founder starts a deploy, a media upload or a graph sync, plan-only runs and dry runs
   included. An order that ends in a deploy ends for you with the table of fields the founder needs.
5. **No harvest.** The ground-work session downloads and reads scans (OCR). If an order needs material that is
   not in `/Volumes/LaCie/<country>-museum-raw/`, send a message to `ground-work` through the mailbox
   (`/Volumes/LaCie/country-museums/messages/README.md`) and take another order. A single page opened to cite a fact
   needs no request, but its host's `robots.txt` is read first and obeyed.
6. **The rules of content bind every order.** They are in `docs/engineering/08-editorial-method.md`,
   `docs/engineering/03-data-and-ingest.md` (section 7) and the museum's `docs/engineering/05-editorial-frames.md`.
   The shortest form: every fact has a source; nothing is invented; only open licences are copied; no figurative
   picture of a prophet or a Companion; no picture of the modern dead, wounded or detained; human remains only as
   the museum's design says; no name, text or material of an organisation on the blocked list, in any language;
   painful history as labelled perspectives without a verdict; the privacy of the living.
7. **Sensitive orders end with a second reader.** Where an order says "second reader", a fresh agent that did not
   write the work, and has no stake in it, reads the result against the sources and the rules, and its findings
   are checked against the files and repaired before the merge. The pull request names what it found. A
   protective flag (never shown, human remains, contested, the modern dead) is never removed by the agent that would
   gain from its removal: an independent check does it. The engine holds the flags in a lock (`museum flags:lock`, the
   check `flags`): a flag leaves a record only with a line of two readers in `content/reviews/flags.json`, and neither
   reader is the author or the importer of the record. The same holds for a look at a picture
   (`content/reviews/media.json`): the importer does not answer for its own picture.
8. **This machine is shared.** One full build at a time; at most four heavy processes; never Apple Vision OCR; set
   `PLAYWRIGHT_SKIP_BROWSER_GC=1`; a scratch folder for each helper; no only-copy of anything on a memory disk; look
   inside a disk in one command and eject or delete in a later one. Measure before you say how long something
   takes.
9. **Say what a tool showed.** A report gives numbers from commands that ran. "Should work" is not a result.
10. **Secrets.** Never print, log, commit or ask for a secret, and never open the founder's key folder. Workflows
    read secrets from GitHub.

## The form of an order

```markdown
# <ID> · <Title>

| | |
|---|---|
| Museum | <engine, or the museum> |
| Needs | <ids of orders that must be merged first, or "nothing"> |
| May run beside | <ids of orders that touch other files, or "any"> |
| Model | <the lowest model that can do it well> |
| Size | <measured or estimated count: records, pages, files> |
| Second reader | <yes: what it reads | no> |

## Goal
<Two or three sentences: what exists when the order is done, and why a visitor needs it.>

## Read
<The files to read, each with what to take from it.>

## Inputs
<Exact paths, manifests sources, record classes. What must not be touched.>

## Steps
<Numbered. Each step is a command or an act with one right result.>

## Rules of this order
<Only what is special here. The rules above always apply.>

## Done when
<A list of proofs: commands and the result each must give, counts, pages that must exist.>

## Hand back
<What the pull request and the report must hold, and which file gets the numbers.>
```

## States

`docs/work-orders/STATE.md` in each repository has one line for each order: open, taken (by whom, since when),
in review, merged (pull request), blocked (the question). The agent that takes an order writes its line first, in
a commit of its own on `main` through a pull request, so that two agents never take the same order.
