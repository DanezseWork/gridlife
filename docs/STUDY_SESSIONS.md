# Structured Study Sessions

How Gridlife structures, runs, and evaluates study sessions — and the cognitive-science evidence behind every design choice.

---

## 1. Data Model

All tables live inside the `gridlife` PostgreSQL schema:

- **`StudySession`**:
  - `minutes` (`Int`, default `60`): target time budget for the session.
  - `content` (`Json?`): versioned structured session payload (`v: 1`). Legacy rows with `content = null` continue to display `details` and offer a one-tap **Add structure** template upgrade.
  - `details` (`String?`) and `notes` (`String?`): preserved for compact one-line summaries and quick-complete notes.
- **`StudyMaterial`**: reusable library item (`title`, `url?`, `kind` ∈ `docs | article | video | course | exercise | repo | book | note`, `source?`, `minutes?`, `notes?`, `archivedAt?`). Unique on `(userId, url)` when `url IS NOT NULL`.
- **`StudySessionMaterial`**: ordered link between a session and a material (`role` ∈ `required | optional`, optional `scope` like `"Section 2.6"`, `order`), unique on `(sessionId, materialId)`.
- **`StudySessionAttempt`**: per-run execution record (`startedAt`, `finishedAt?`, `status` ∈ `in_progress | finished | abandoned`, `minutesSpent?`, `stepState`, `warmupResults?`, `aiUsed`, `deliverable?`, `rubricScores?`, `confidenceBefore?` 1–5, `confidenceAfter?` 1–5, `reflection?`, `cardsCreated`). A partial unique index enforces at most one `in_progress` attempt per session so runs resume cleanly across phone and laptop.
- **`StudyPlan.schedule`**: optional `{ "days": [1, 4], "time": "08:00" }` (`0 = Sun .. 6 = Sat`) used purely to surface the next slot label (e.g. `"Mon 8:00"`) on the Study home card.

### `content` Shape (`v: 1`)

Validated identically in the NestJS API (`api/src/study/session-content.validator.ts`) and in PostgreSQL (`gridlife._validate_session_content(jsonb)`):

```json
{
  "v": 1,
  "objectives": ["Write a LEFT JOIN query that preserves unmatched rows"],
  "doneWhen": ["Zero-order rows appear with count = 0"],
  "skills": ["sql.joins", "sql.null-filtering"],
  "outOfScope": ["Window functions"],
  "warmup": {
    "minutes": 5,
    "prompts": [{ "q": "What does `NULL = NULL` return?", "a": "`UNKNOWN`." }],
    "fromDeck": { "tags": ["sql"], "max": 4 }
  },
  "primer": "Short explanation + **one worked example**.",
  "steps": [
    {
      "title": "Independent task",
      "minutes": 25,
      "mode": "do",
      "body": "Write the query from a blank file.",
      "hint": "Keep right-table predicates inside ON.",
      "materials": [0]
    }
  ],
  "deliverable": { "type": "text", "prompt": "Paste your final SQL.", "required": true },
  "rubric": [{ "criterion": "Preserved unmatched left rows", "skill": "sql.null-filtering" }],
  "reflection": ["Where did you hesitate when starting from blank?"],
  "reference": "```sql\nSELECT ...\n```",
  "cardSeeds": [{ "front": "Question", "back": "Answer", "tags": ["sql"] }],
  "draft": false
}
```

**Hard validation limits:**
- `v === 1`; total JSON size ≤ 64 KB; each Markdown field ≤ 8 KB.
- `objectives`: 1–5 items; `doneWhen`: 1–5 items; `steps`: 1–8 items.
- `(warmup.minutes ?? 0) + sum(steps[*].minutes) <= session.minutes + 5`.
- Every index in `steps[*].materials` must point to a valid `0..N-1` index in the session's ordered `materials`.

---

## 2. Kind Templates

Creating a session without `content` prefills an editable `draft: true` skeleton tuned to its `kind` (`api/src/study/session-templates.ts`):

| Kind | Default flow (60m) | Pedagogical role |
|------|--------------------|------------------|
| **`build`** | Warm-up `5m` → Predict `3m` → Primer + 1 worked example `10m` → Guided modification `12m` → Independent from blank `20m` → Proof, rubric & cards `10m` | First encounter: pretest prediction, worked example, faded guidance into independent construction (PRIMM). |
| **`rebuild`** | Warm-up `5m` → Cold attempt from blank, no notes `25m` → Compare with reference & list gaps `10m` → Second clean timed attempt `12m` → Rubric & turn misses into cards `8m` | Consolidation & repair: pure retrieval reconstruction followed by targeted gap closure. |
| **`explain`** | Brain dump `5m` → Targeted reading `15m` → Explain out loud for 3 min `10m` → Check against source checklist `10m` → Re-explain gaps `10m` → Cards `10m` | Conceptual depth: Feynman / self-explanation loop exposing illusions of competence. |
| **`checkpoint`** | No warm-up · Materials hidden · AI-off banner · 1 timed `test` step `60m` · Rubric = union of phase `skills` | Mastery gate: closed-book transfer exam gating the phase's Boss Checkpoint. |

---

## 3. Session Sheet, Runner & Checkpoint Gating

1. **Session Sheet**: mobile-first bottom sheet showing kind, minutes, phase, *"You'll be able to"*, *"Done when"*, *"Materials"* (required first, scope chip, client-parsed domain — zero server-side link fetches), *"Plan"* (step timings), collapsed *"Out of scope"*, and past attempts.
2. **Session Runner**: full-screen stepper persisted to `StudySessionAttempt` after every action so you can start on a laptop and finish or inspect on an iPhone:
   - **Brief**: objectives, success criteria, materials, pre-session confidence (`1–5`).
   - **Warm-up**: retrieval prompts (think/speak → reveal → *Got it* / *Missed*) plus up to `fromDeck.max` due/eligible FSRS cards from the plan's linked deck(s), **preferring cards tagged from earlier sessions in the same phase** (`s:<id8>` or earlier phase skills). Rating a warm-up card records a real FSRS `ReviewLog`.
   - **Steps**: one step per screen with a non-blocking countdown timer (shows overrun without locking you out), primer drawer, `"Show hint"` button (recorded in `stepState`), and an honest `"I used AI for this"` toggle (`aiUsed`).
   - **Proof & Reference**: submitting (or explicitly skipping) the deliverable unlocks `reference`. Submitting a real link or text awards `+5 XP` on top of the `20 XP` session completion (`25 XP` total); skipping unlocks the reference without the `+5 XP` bonus.
   - **Self-assessment**: each rubric criterion rated `0 Not yet` / `1 With help` / `2 Solo` (*Solo = no notes, hints, or AI*) plus post-session confidence (`1–5`). Self-ratings never alter XP so there is zero incentive to inflate scores.
   - **Reflection & Cards**: reflection prompts, `"+ Card"` quick-add, and one-tap `"Add the N suggested cards"` (`cardSeeds`, deduplicated by `front`), automatically tagged `s:<id8>` and with the session's `skills`.
3. **Boss Checkpoint Readiness**:
   - The phase map displays `<solo>/<total> skills Solo` (best rubric score per skill across finished attempts in the phase).
   - **Mark passed (+100 XP)** remains manual, but is enabled only after a finished `checkpoint` attempt where **≥ 80% of rubric criteria are rated `Solo` and none are rated `Not yet`** (`CHECKPOINT_SOLO_THRESHOLD = 0.8`).
   - If a checkpoint attempt falls short, the phase map lists the weak skills and offers **Create fix session**, which appends a prefilled `rebuild` session targeting those skills.

---

## 4. Writing Good Content (Zero Paid APIs)

1. **Observable objectives**: begin every objective with a concrete verb (*Write*, *Trace*, *Explain*, *Debug*, *Benchmark*) rather than *Understand* or *Familiarize*.
2. **Keep answers out of step bodies**: step bodies specify constraints, inputs, and edge cases to test; put full solutions in `reference` so retrieval effort happens before inspection.
3. **Warm-up from earlier sessions**: write warm-up prompts on *prior* sessions' skills rather than previewing today's solution.
4. **Authoring workflows**:
   - **Copy AI prompt → Import content**: copy a context-aware prompt (includes plan goal, adjacent session titles, and the v1 schema), run it in any free assistant, paste the JSON into **Import content**, preview the rendered sheet, and replace or merge.
   - **Plan Packs**: export or import a complete plan (phases, sessions, materials, and flashcards) as portable JSON. See [examples/study-packs/sql-fundamentals.json](../examples/study-packs/sql-fundamentals.json) for a complete 3-session reference pack.

---

## 5. Why This Design (Research Basis)

Every stage of a Gridlife study session maps directly to replicated findings in learning science and computing education:

- **Retrieval practice & the testing effect**: actively reconstructing answers from memory produces far stronger long-term retention and transfer than re-reading or highlighting — [Dunlosky, Rawson, Marsh, Nathan & Willingham (2013), *Psychological Science in the Public Interest*](https://doi.org/10.1177/1529100612453266); [Roediger & Karpicke (2006), *Psychological Science*](https://doi.org/10.1111/j.1467-9280.2006.01693.x). Used in **Warm-up**, **Rebuild** cold attempts, closed-book **Checkpoints**, and **Card seeds**.
- **Distributed practice (spacing)**: spreading retrieval episodes across expanding intervals prevents rapid forgetting curves — [Cepeda, Vul, Rohrer, Wixted & Pashler (2008), *Psychological Science*](https://doi.org/10.1111/j.1467-9280.2008.02209.x). Enforced by server-side **FSRS** scheduling, plan schedules, and warm-ups targeting *earlier* sessions.
- **Interleaving related skills**: mixing previously learned problem types improves discrimination between strategies compared to pure blocked drills — [Brunmair & Richter (2019), *Psychological Bulletin*](https://doi.org/10.1037/bul0000209). Implemented by warm-up `fromDeck` prioritizing cards tagged from earlier sessions in the phase.
- **Pretesting & productive failure**: attempting prediction or problem generation *before* reading instruction deepens encoding of the subsequent explanation — [Pan & Carpenter (2023), *Educational Psychology Review*](https://doi.org/10.1007/s10648-023-09814-5); [Sinha & Kapur (2021), *Review of Educational Research*](https://doi.org/10.3102/00346543211019105). Built into the **Predict** step of `build` and the **Brain dump** step of `explain`.
- **Self-explanation**: prompting learners to articulate *why* steps work and where their mental model has gaps reliably outperforms passive reading — [Bisra, Liu, Nesbit, Salimi & Winne (2018), *Educational Psychology Review*](https://doi.org/10.1007/s10648-018-9434-x). Built into `explain` sessions and `mode: "explain"` / `"compare"` steps.
- **Worked examples & the expertise-reversal effect**: novices learn faster from studying a worked example before solving problems, whereas advancing learners need scaffolding to fade into unassisted practice — [Kalyuga, Ayres, Chandler & Sweller (2003), *Educational Psychologist*](https://doi.org/10.1207/S15326985EP3801_4). Reflected in `primer` → *Guided* → *Independent* (`build`) fading into cold `rebuild` and `checkpoint` sessions.
- **PRIMM for programming**: structuring code learning as *Predict → Run → Investigate → Modify → Make* lowers cognitive overload while building accurate program models — [Sentance, Waite & Kallia (2019), *SIGCSE '19*](https://doi.org/10.1145/3287324.3287477). Directly shapes the `build` session ladder.
- **Small steps & ~80% mastery threshold**: breaking complex skills into timed steps and requiring ~80% independent mastery before advancing prevents compounding gaps — [Rosenshine (2012), *Principles of Instruction*, *American Educator*](https://www.aft.org/sites/default/files/Rosenshine.pdf). Implemented via ≤8 timed steps and `CHECKPOINT_SOLO_THRESHOLD = 0.8`.
- **Metacognitive planning, monitoring & evaluation**: explicit goals before starting, confidence calibration, criteria-based self-assessment, and structured reflection build self-regulated learning and counter fluency illusions — [EEF *Metacognition and Self-Regulated Learning* Guidance Report](https://educationendowmentfoundation.org.uk/education-evidence/guidance-reports/metacognition); [Bjork, Dunlosky & Kornell (2013), *Annual Review of Psychology*](https://doi.org/10.1146/annurev-psych-113011-143823).
- **Guardrails against AI-induced skill offloading**: unrestricted generative-AI assistance during practice boosts immediate task completion while harming unassisted exam performance when removed — [Bastani, Bastani, Sungu, Ge, Kabakcı & Mariman (2025), *PNAS*](https://doi.org/10.1073/pnas.2422633122). Addressed by locking `reference` behind deliverable submission, logging hints and `aiUsed` per attempt, defining `Solo` strictly as *no notes, hints, or AI*, and running `checkpoint` exams with materials hidden and AI off.
