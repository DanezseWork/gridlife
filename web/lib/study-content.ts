import {
  STUDY_MATERIAL_KINDS,
  STUDY_STEP_MODES,
  type StudySessionContentV1,
  type StudySessionKind,
  type StudySessionRubricItem,
  type StudySessionStepMode,
} from "./api";

const MAX_CONTENT_BYTES = 65_536;
const MAX_MARKDOWN_BYTES = 8_192;
const MAX_STEPS = 8;
const MINUTES_TOLERANCE = 5;

const ALLOWED_KEYS = new Set([
  "v",
  "objectives",
  "doneWhen",
  "skills",
  "outOfScope",
  "warmup",
  "primer",
  "steps",
  "deliverable",
  "rubric",
  "reflection",
  "reference",
  "cardSeeds",
  "draft",
]);

function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function extractUrlDomain(url?: string | null): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "");
  } catch {
    return null;
  }
}

export function validateSessionContentClient(
  raw: unknown,
  options?: { sessionMinutes?: number; materialsCount?: number },
):
  | { valid: true; content: StudySessionContentV1; warnings: string[] }
  | { valid: false; errors: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sessionMinutes = options?.sessionMinutes ?? 60;
  const materialsCount = options?.materialsCount;

  if (!isPlainObject(raw)) {
    return { valid: false, errors: ["Content must be a JSON object"] };
  }

  const serialized = JSON.stringify(raw);
  if (utf8ByteLength(serialized) > MAX_CONTENT_BYTES) {
    return {
      valid: false,
      errors: [`Content exceeds 64 KB limit (${utf8ByteLength(serialized)} B)`],
    };
  }

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.has(key)) {
      errors.push(`Unknown top-level key "${key}"`);
    }
  }

  if (raw.v !== 1) {
    errors.push("content.v must equal 1");
  }

  const checkStringList = (
    val: unknown,
    name: string,
    min: number,
    max: number,
    maxChars: number,
  ): string[] => {
    if (!Array.isArray(val)) {
      errors.push(`${name} must be an array of strings`);
      return [];
    }
    if (val.length < min || val.length > max) {
      errors.push(`${name} must have ${min}..${max} items`);
    }
    const out: string[] = [];
    val.forEach((item, idx) => {
      if (typeof item !== "string" || !item.trim()) {
        errors.push(`${name}[${idx}] must be a non-empty string`);
        return;
      }
      if (item.trim().length > maxChars) {
        errors.push(`${name}[${idx}] exceeds ${maxChars} characters`);
        return;
      }
      out.push(item.trim());
    });
    return out;
  };

  const objectives = checkStringList(raw.objectives, "objectives", 1, 5, 500);
  const doneWhen = checkStringList(raw.doneWhen, "doneWhen", 1, 5, 500);
  const skills = Array.from(
    new Set(checkStringList(raw.skills, "skills", 0, 20, 80)),
  );
  if (skills.length === 0) warnings.push("skills array is empty");

  const outOfScope =
    raw.outOfScope !== undefined && raw.outOfScope !== null
      ? checkStringList(raw.outOfScope, "outOfScope", 0, 15, 500)
      : undefined;

  let warmupMinutes = 0;
  let warmup: StudySessionContentV1["warmup"] | undefined;
  if (raw.warmup !== undefined && raw.warmup !== null) {
    if (!isPlainObject(raw.warmup)) {
      errors.push("warmup must be an object");
    } else {
      const wm = raw.warmup.minutes;
      if (typeof wm !== "number" || !Number.isInteger(wm) || wm < 0 || wm > 60) {
        errors.push("warmup.minutes must be an integer 0..60");
      } else {
        warmupMinutes = wm;
      }
      const prompts: Array<{ q: string; a: string }> = [];
      if (!Array.isArray(raw.warmup.prompts) || raw.warmup.prompts.length > 10) {
        errors.push("warmup.prompts must be an array of 0..10 items");
      } else {
        raw.warmup.prompts.forEach((p, idx) => {
          if (
            !isPlainObject(p) ||
            typeof p.q !== "string" ||
            typeof p.a !== "string" ||
            !p.q.trim() ||
            !p.a.trim()
          ) {
            errors.push(`warmup.prompts[${idx}] requires non-empty q and a`);
            return;
          }
          if (
            utf8ByteLength(p.q) > MAX_MARKDOWN_BYTES ||
            utf8ByteLength(p.a) > MAX_MARKDOWN_BYTES
          ) {
            errors.push(`warmup.prompts[${idx}] exceeds 8 KB limit`);
            return;
          }
          prompts.push({ q: p.q.trim(), a: p.a.trim() });
        });
      }

      let fromDeck: { tags?: string[]; max: number } | undefined;
      if (raw.warmup.fromDeck !== undefined && raw.warmup.fromDeck !== null) {
        if (!isPlainObject(raw.warmup.fromDeck)) {
          errors.push("warmup.fromDeck must be an object");
        } else {
          const max = raw.warmup.fromDeck.max;
          if (
            typeof max !== "number" ||
            !Number.isInteger(max) ||
            max < 1 ||
            max > 50
          ) {
            errors.push("warmup.fromDeck.max must be an integer 1..50");
          } else {
            const tags =
              raw.warmup.fromDeck.tags !== undefined &&
              raw.warmup.fromDeck.tags !== null
                ? checkStringList(
                    raw.warmup.fromDeck.tags,
                    "warmup.fromDeck.tags",
                    0,
                    20,
                    80,
                  )
                : undefined;
            fromDeck = { max, ...(tags && tags.length > 0 ? { tags } : {}) };
          }
        }
      }

      warmup = {
        minutes: warmupMinutes,
        prompts,
        ...(fromDeck ? { fromDeck } : {}),
      };
    }
  }

  let primer: string | undefined;
  if (raw.primer !== undefined && raw.primer !== null) {
    if (typeof raw.primer !== "string") {
      errors.push("primer must be a string");
    } else if (utf8ByteLength(raw.primer) > MAX_MARKDOWN_BYTES) {
      errors.push("primer exceeds 8 KB limit");
    } else if (raw.primer.trim()) {
      primer = raw.primer.trim();
    }
  }

  const steps: StudySessionContentV1["steps"] = [];
  let stepsMinutes = 0;
  if (!Array.isArray(raw.steps)) {
    errors.push("steps must be an array of 1..8 steps");
  } else {
    if (raw.steps.length < 1 || raw.steps.length > MAX_STEPS) {
      errors.push(`steps must have between 1 and ${MAX_STEPS} items`);
    }
    raw.steps.forEach((s, idx) => {
      if (!isPlainObject(s)) {
        errors.push(`steps[${idx}] must be an object`);
        return;
      }
      const title = typeof s.title === "string" ? s.title.trim() : "";
      if (!title || title.length > 200) {
        errors.push(`Step ${idx + 1} requires a title (max 200 chars)`);
      }
      const sm = s.minutes;
      let stepMin = 0;
      if (typeof sm !== "number" || !Number.isInteger(sm) || sm < 1 || sm > 240) {
        errors.push(`Step ${idx + 1} minutes must be an integer 1..240`);
      } else {
        stepMin = sm;
        stepsMinutes += sm;
      }
      const mode = s.mode;
      if (
        typeof mode !== "string" ||
        !(STUDY_STEP_MODES as readonly string[]).includes(mode)
      ) {
        errors.push(`Step ${idx + 1} mode must be one of ${STUDY_STEP_MODES.join(", ")}`);
      }
      const body = typeof s.body === "string" ? s.body.trim() : "";
      if (!body) {
        errors.push(`Step ${idx + 1} body is required`);
      } else if (utf8ByteLength(body) > MAX_MARKDOWN_BYTES) {
        errors.push(`Step ${idx + 1} body exceeds 8 KB limit`);
      }
      let hint: string | undefined;
      if (s.hint !== undefined && s.hint !== null) {
        if (typeof s.hint !== "string") {
          errors.push(`Step ${idx + 1} hint must be a string`);
        } else if (utf8ByteLength(s.hint) > MAX_MARKDOWN_BYTES) {
          errors.push(`Step ${idx + 1} hint exceeds 8 KB limit`);
        } else if (s.hint.trim()) {
          hint = s.hint.trim();
        }
      }
      let materials: number[] | undefined;
      if (s.materials !== undefined && s.materials !== null) {
        if (!Array.isArray(s.materials)) {
          errors.push(`Step ${idx + 1} materials must be integer indexes`);
        } else {
          const idxs: number[] = [];
          s.materials.forEach((m) => {
            if (typeof m !== "number" || !Number.isInteger(m) || m < 0) {
              errors.push(`Step ${idx + 1} has invalid material index ${String(m)}`);
              return;
            }
            if (materialsCount !== undefined && m >= materialsCount) {
              errors.push(
                `Step ${idx + 1} material index ${m} out of range (session has ${materialsCount} materials)`,
              );
              return;
            }
            if (!idxs.includes(m)) idxs.push(m);
          });
          if (idxs.length > 0) materials = idxs;
        }
      }
      if (
        title &&
        stepMin >= 1 &&
        typeof mode === "string" &&
        (STUDY_STEP_MODES as readonly string[]).includes(mode) &&
        body
      ) {
        steps.push({
          title,
          minutes: stepMin,
          mode: mode as StudySessionStepMode,
          body,
          ...(hint ? { hint } : {}),
          ...(materials ? { materials } : {}),
        });
      }
    });
  }

  const totalMinutes = warmupMinutes + stepsMinutes;
  if (totalMinutes > sessionMinutes + MINUTES_TOLERANCE) {
    errors.push(
      `Warm-up + step minutes (${totalMinutes}m) exceed session minutes + 5 (${sessionMinutes + MINUTES_TOLERANCE}m)`,
    );
  }

  let deliverable: StudySessionContentV1["deliverable"] | undefined;
  if (raw.deliverable !== undefined && raw.deliverable !== null) {
    if (
      !isPlainObject(raw.deliverable) ||
      !["link", "text", "none"].includes(String(raw.deliverable.type)) ||
      typeof raw.deliverable.prompt !== "string" ||
      typeof raw.deliverable.required !== "boolean"
    ) {
      errors.push(
        "deliverable requires type (link|text|none), prompt, and boolean required",
      );
    } else {
      deliverable = {
        type: raw.deliverable.type as "link" | "text" | "none",
        prompt: raw.deliverable.prompt.trim(),
        required: raw.deliverable.required,
      };
    }
  }

  let rubric: StudySessionRubricItem[] | undefined;
  if (raw.rubric !== undefined && raw.rubric !== null) {
    if (!Array.isArray(raw.rubric) || raw.rubric.length > 20) {
      errors.push("rubric must be an array of at most 20 items");
    } else {
      const items: StudySessionRubricItem[] = [];
      raw.rubric.forEach((r, idx) => {
        if (
          !isPlainObject(r) ||
          typeof r.criterion !== "string" ||
          !r.criterion.trim()
        ) {
          errors.push(`rubric[${idx}] requires a criterion`);
          return;
        }
        const skill =
          typeof r.skill === "string" && r.skill.trim()
            ? r.skill.trim()
            : undefined;
        items.push({
          criterion: r.criterion.trim(),
          ...(skill ? { skill } : {}),
        });
      });
      rubric = items;
    }
  }

  const reflection =
    raw.reflection !== undefined && raw.reflection !== null
      ? checkStringList(raw.reflection, "reflection", 0, 10, 500)
      : undefined;

  let reference: string | undefined;
  if (raw.reference !== undefined && raw.reference !== null) {
    if (typeof raw.reference !== "string") {
      errors.push("reference must be a string");
    } else if (utf8ByteLength(raw.reference) > MAX_MARKDOWN_BYTES) {
      errors.push("reference exceeds 8 KB limit");
    } else if (raw.reference.trim()) {
      reference = raw.reference.trim();
    }
  }

  let cardSeeds: StudySessionContentV1["cardSeeds"] | undefined;
  if (raw.cardSeeds !== undefined && raw.cardSeeds !== null) {
    if (!Array.isArray(raw.cardSeeds) || raw.cardSeeds.length > 30) {
      errors.push("cardSeeds must be an array of at most 30 cards");
    } else {
      const list: NonNullable<StudySessionContentV1["cardSeeds"]> = [];
      raw.cardSeeds.forEach((c, idx) => {
        if (
          !isPlainObject(c) ||
          typeof c.front !== "string" ||
          typeof c.back !== "string" ||
          !c.front.trim() ||
          !c.back.trim()
        ) {
          errors.push(`cardSeeds[${idx}] requires non-empty front and back`);
          return;
        }
        const tags =
          c.tags !== undefined && c.tags !== null
            ? checkStringList(c.tags, `cardSeeds[${idx}].tags`, 0, 20, 80)
            : undefined;
        list.push({
          front: c.front.trim(),
          back: c.back.trim(),
          ...(tags && tags.length > 0 ? { tags } : {}),
        });
      });
      cardSeeds = list;
    }
  }

  const draft = typeof raw.draft === "boolean" ? raw.draft : undefined;

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return {
    valid: true,
    warnings,
    content: {
      v: 1,
      objectives,
      doneWhen,
      skills,
      ...(outOfScope && outOfScope.length > 0 ? { outOfScope } : {}),
      ...(warmup ? { warmup } : {}),
      ...(primer ? { primer } : {}),
      steps,
      ...(deliverable ? { deliverable } : {}),
      ...(rubric && rubric.length > 0 ? { rubric } : {}),
      ...(reflection && reflection.length > 0 ? { reflection } : {}),
      ...(reference ? { reference } : {}),
      ...(cardSeeds && cardSeeds.length > 0 ? { cardSeeds } : {}),
      ...(draft !== undefined ? { draft } : {}),
    },
  };
}

export function buildClientKindTemplate(
  kind: StudySessionKind,
  minutes = 60,
  phaseSkills: string[] = [],
): StudySessionContentV1 {
  const scale = (base: number) =>
    minutes === 60 ? base : Math.max(1, Math.round((base * minutes) / 60));

  if (kind === "checkpoint") {
    const skills = Array.from(new Set(phaseSkills.map((s) => s.trim()).filter(Boolean)));
    return {
      v: 1,
      objectives: [
        "Demonstrate phase skills independently under closed-book, AI-off conditions",
      ],
      doneWhen: [
        "Timed checkpoint task completed and submitted without notes, hints, or AI",
        "At least 80% of rubric criteria rated Solo and none rated Not yet",
      ],
      skills,
      steps: [
        {
          title: "Timed checkpoint task",
          minutes,
          mode: "test",
          body: "Complete an integrated task covering all skills in this phase. Keep materials closed and AI off.",
        },
      ],
      deliverable: {
        type: "text",
        prompt: "Submit your completed checkpoint work.",
        required: true,
      },
      rubric:
        skills.length > 0
          ? skills.map((skill) => ({
              criterion: `Apply ${skill} accurately without notes, hints, or AI`,
              skill,
            }))
          : [
              {
                criterion:
                  "Completed the integrated checkpoint task solo without notes or AI",
              },
            ],
      reflection: [
        "Which phase skill felt weakest under timed, closed-book conditions?",
      ],
      draft: true,
    };
  }

  if (kind === "rebuild") {
    return {
      v: 1,
      objectives: [
        "Reconstruct the target solution from memory without notes",
        "Close gaps identified against the reference in a timed second pass",
      ],
      doneWhen: [
        "Cold attempt completed strictly without notes or AI",
        "Gap list written and clean timed second attempt completed",
      ],
      skills: [],
      warmup: {
        minutes: scale(5),
        prompts: [
          {
            q: "Outline the high-level structure and invariants before touching code.",
            a: "Inputs, core transformation, and the edge cases most likely to break.",
          },
        ],
      },
      steps: [
        {
          title: "Cold attempt from a blank file, no notes",
          minutes: scale(25),
          mode: "do",
          body: "Start from an empty file with all notes, docs, and AI closed. Push as far as you can from memory.",
        },
        {
          title: "Compare with reference, list the gaps",
          minutes: scale(10),
          mode: "compare",
          body: "Compare your cold attempt against the reference. Write a bulleted list of every gap or bug.",
        },
        {
          title: "Second clean attempt, timed",
          minutes: scale(12),
          mode: "do",
          body: "Close the reference again and write a clean second attempt from scratch.",
        },
        {
          title: "Rubric; misses become cards",
          minutes: scale(8),
          mode: "test",
          body: "Verify the clean attempt and convert every gap into a flashcard.",
        },
      ],
      deliverable: {
        type: "text",
        prompt: "Paste your clean second attempt and the gaps you fixed.",
        required: true,
      },
      rubric: [
        { criterion: "Completed the second attempt cleanly with no reference open" },
      ],
      reflection: ["Which gap showed up during the cold attempt?"],
      draft: true,
    };
  }

  if (kind === "explain") {
    return {
      v: 1,
      objectives: [
        "Explain the concept clearly in plain language without leaning on jargon",
        "Identify and repair gaps by checking against an authoritative source",
      ],
      doneWhen: [
        "Spoken or written 3-minute explanation completed before re-checking notes",
        "Every missed checklist point re-explained and captured as cards",
      ],
      skills: [],
      steps: [
        {
          title: "Brain dump",
          minutes: scale(5),
          mode: "explain",
          body: "Write down everything you already know about this topic before opening any material.",
        },
        {
          title: "Targeted reading",
          minutes: scale(15),
          mode: "read",
          body: "Read the assigned material actively, pausing to summarize each mechanism in one sentence.",
        },
        {
          title: "Explain out loud for 3 minutes",
          minutes: scale(10),
          mode: "explain",
          body: "Close the source and explain the mechanism out loud (or type continuously) for 3 minutes.",
        },
        {
          title: "Check against a checklist from the source",
          minutes: scale(10),
          mode: "compare",
          body: "Re-open the source and compare your explanation against its key claims and trade-offs.",
        },
        {
          title: "Re-explain the gaps",
          minutes: scale(10),
          mode: "explain",
          body: "Close the source again and re-explain only the parts that were missing or inaccurate.",
        },
        {
          title: "Cards",
          minutes: scale(10),
          mode: "do",
          body: "Draft concise question-and-answer flashcards for the distinctions that took a second pass.",
        },
      ],
      deliverable: {
        type: "text",
        prompt: "Write your final concise explanation.",
        required: true,
      },
      rubric: [
        { criterion: "Explained the core mechanism and trade-offs accurately from memory" },
      ],
      reflection: ["Where did your explanation stall or turn hand-wavy?"],
      draft: true,
    };
  }

  return {
    v: 1,
    objectives: [
      "Write a working implementation of the target concept from a blank file",
      "Explain why each part of the solution is needed",
    ],
    doneWhen: [
      "Guided modification runs and passes your quick check",
      "Independent implementation works from a blank file without copying",
    ],
    skills: [],
    warmup: {
      minutes: scale(5),
      prompts: [
        {
          q: "Recall one concept from the previous session that connects to today.",
          a: "State the core rule and one concrete example in your own words.",
        },
      ],
    },
    primer:
      "Add a short explanation and **one worked example** here before running the session.",
    steps: [
      {
        title: "Predict before reading",
        minutes: scale(3),
        mode: "explain",
        body: "Before reading the primer, predict how you would solve a small instance of this problem.",
      },
      {
        title: "Primer and one worked example",
        minutes: scale(10),
        mode: "read",
        body: "Study the primer and trace the worked example line by line.",
      },
      {
        title: "Guided: modify the example",
        minutes: scale(12),
        mode: "do",
        body: "Adapt the worked example to handle one new constraint or variation.",
        hint: "Change one input or condition at a time and verify the intermediate output.",
      },
      {
        title: "Independent: make it from blank",
        minutes: scale(20),
        mode: "do",
        body: "Close the example and build the full solution from an empty file.",
      },
      {
        title: "Proof, rubric, and cards",
        minutes: scale(10),
        mode: "test",
        body: "Verify your output against the done-when criteria and note any slip to turn into a card.",
      },
    ],
    deliverable: {
      type: "text",
      prompt: "Paste your independent implementation or link to the artifact.",
      required: true,
    },
    rubric: [
      { criterion: "Built the independent solution from blank without copying" },
    ],
    reflection: ["Where did you hesitate when starting from a blank file?"],
    draft: true,
  };
}

export function buildSessionAiPrompt(params: {
  planTitle: string;
  planGoal?: string | null;
  phaseTitle: string;
  sessionTitle: string;
  kind: StudySessionKind;
  details?: string | null;
  minutes: number;
  previousSessionTitle?: string | null;
  nextSessionTitle?: string | null;
  earlierSkills?: string[];
}): string {
  const prevLine = params.previousSessionTitle
    ? `Previous session: "${params.previousSessionTitle}"`
    : "Previous session: (first session in phase)";
  const nextLine = params.nextSessionTitle
    ? `Next session: "${params.nextSessionTitle}"`
    : "Next session: (last session in phase)";
  const earlierSkillsLine =
    params.earlierSkills && params.earlierSkills.length > 0
      ? `Skills covered in earlier phase sessions: ${params.earlierSkills.join(", ")}`
      : "";

  return `Design a structured study session as a single valid JSON object (no surrounding markdown prose outside one \`\`\`json block).

CONTEXT
- Study plan: "${params.planTitle}"${params.planGoal ? ` — Goal: ${params.planGoal}` : ""}
- Phase: "${params.phaseTitle}"
- This session: "${params.sessionTitle}"
- Session kind: "${params.kind}"
- Target duration: ${params.minutes} minutes
${params.details ? `- Summary / intent: ${params.details}` : ""}
- ${prevLine}
- ${nextLine}
${earlierSkillsLine ? `- ${earlierSkillsLine}` : ""}

OUTPUT JSON SCHEMA
{
  "content": {
    "v": 1,
    "objectives": ["1-5 observable action-verb outcomes, e.g. 'Write...', 'Explain...', 'Debug...'"],
    "doneWhen": ["1-5 checkable success criteria"],
    "skills": ["short dot-namespaced keys like 'sql.joins'"],
    "outOfScope": ["optional topics intentionally deferred to later sessions"],
    "warmup": {
      "minutes": 5,
      "prompts": [{ "q": "markdown question", "a": "markdown answer" }],
      "fromDeck": { "tags": ["optional-tag"], "max": 4 }
    },
    "primer": "short markdown explanation + ONE worked example (omit on checkpoint)",
    "steps": [
      {
        "title": "Step title",
        "minutes": 15,
        "mode": "read | watch | do | explain | test | compare",
        "body": "markdown instructions for this step",
        "hint": "optional nudge revealed only on request",
        "materials": [0]
      }
    ],
    "deliverable": {
      "type": "link | text | none",
      "prompt": "What concrete proof to submit",
      "required": true
    },
    "rubric": [{ "criterion": "Specific self-check criterion", "skill": "sql.joins" }],
    "reflection": ["1-3 metacognitive reflection questions"],
    "reference": "complete model answer / reference solution in markdown (unlocked only after proof)",
    "cardSeeds": [{ "front": "markdown Q", "back": "markdown A", "tags": ["tag"] }],
    "draft": false
  },
  "materials": [
    {
      "title": "Official documentation or free resource title",
      "url": "https://...",
      "kind": "${STUDY_MATERIAL_KINDS.join(" | ")}",
      "role": "required | optional",
      "scope": "e.g. Sections 2.1-2.4",
      "minutes": 15
    }
  ]
}

STRICT AUTHORING RULES
1. Observable objectives: start every objective with an observable verb ("Write", "Trace", "Explain", "Debug", "Benchmark"), never "Understand" or "Learn about".
2. Checkable doneWhen: concrete, verifiable completion checks.
3. Time budget: warmup.minutes + sum(steps[*].minutes) MUST equal ${params.minutes} (max 8 steps).
4. Free materials only: cite only free, publicly accessible resources with real, canonical URLs (official docs, MDN, PostgreSQL docs, RFCs, etc.). Ensure every index in step.materials exists in the top-level materials array (0-indexed).
5. Retrieval & spacing in warm-up: warm-up questions MUST test recall of EARLIER sessions (or foundational prerequisites if this is session 1), never give away today's answer.${params.kind === "checkpoint" ? " Since kind is 'checkpoint', omit warmup and primer, and use 1 timed 'test' step." : ""}
6. Include a complete "reference" model answer so I can compare after submitting my deliverable.
7. Include 3 to 6 atomic "cardSeeds" covering key distinctions and common failure modes.
8. NO answers inside step bodies: step bodies state the task, constraints, and inputs — keep full solutions strictly inside "reference".`;
}
