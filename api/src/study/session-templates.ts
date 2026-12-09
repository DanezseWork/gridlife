import type { StudySessionKind } from './dto/study.dto';
import type {
  StudySessionContentV1,
  StudySessionRubricItem,
  StudySessionStepMode,
} from './session-content.validator';

export interface SessionKindTemplateDefinition {
  kind: StudySessionKind;
  defaultMinutes: number;
  objectives: string[];
  doneWhen: string[];
  warmup?: {
    minutes: number;
    prompts: Array<{ q: string; a: string }>;
  };
  primer?: string;
  steps: Array<{
    title: string;
    minutes: number;
    mode: StudySessionStepMode;
    body: string;
    hint?: string;
  }>;
  deliverable?: {
    type: 'link' | 'text' | 'none';
    prompt: string;
    required: boolean;
  };
  defaultRubric: StudySessionRubricItem[];
  reflection: string[];
}

export const SESSION_KIND_TEMPLATES: Record<
  StudySessionKind,
  SessionKindTemplateDefinition
> = {
  build: {
    kind: 'build',
    defaultMinutes: 60,
    objectives: [
      'Write a working implementation of the target concept from a blank file',
      'Explain why each part of the solution is needed',
    ],
    doneWhen: [
      'Guided modification runs and passes your quick check',
      'Independent implementation works from a blank file without copying',
    ],
    warmup: {
      minutes: 5,
      prompts: [
        {
          q: 'Recall one concept from the previous session that connects to today.',
          a: 'State the core rule and one concrete example in your own words.',
        },
      ],
    },
    primer:
      'Add a short explanation and **one worked example** here before running the session.',
    steps: [
      {
        title: 'Predict before reading',
        minutes: 3,
        mode: 'explain',
        body: 'Before reading the primer, predict how you would solve a small instance of this problem and where it might fail.',
      },
      {
        title: 'Primer and one worked example',
        minutes: 10,
        mode: 'read',
        body: 'Study the primer and trace the worked example line by line, explaining each step to yourself.',
      },
      {
        title: 'Guided: modify the example',
        minutes: 12,
        mode: 'do',
        body: 'Adapt the worked example to handle one new constraint or variation.',
        hint: 'Change one input or condition at a time and verify the intermediate output.',
      },
      {
        title: 'Independent: make it from blank',
        minutes: 20,
        mode: 'do',
        body: 'Close the example and build the full solution from an empty file.',
        hint: 'Write the input/output contract first, then fill in the core step.',
      },
      {
        title: 'Proof, rubric, and cards',
        minutes: 10,
        mode: 'test',
        body: 'Verify your output against the done-when criteria, prepare your proof, and note any slip to turn into a flashcard.',
      },
    ],
    deliverable: {
      type: 'text',
      prompt: 'Paste your independent implementation or link to the artifact.',
      required: true,
    },
    defaultRubric: [
      {
        criterion: 'Built the independent solution from blank without copying',
      },
      { criterion: 'Can explain why each step works and its edge cases' },
    ],
    reflection: [
      'Where did you hesitate when starting from a blank file?',
      'Which single mistake or distinction deserves a flashcard?',
    ],
  },

  rebuild: {
    kind: 'rebuild',
    defaultMinutes: 60,
    objectives: [
      'Reconstruct the target solution from memory without notes',
      'Close gaps identified against the reference in a timed second pass',
    ],
    doneWhen: [
      'Cold attempt completed strictly without notes or AI',
      'Gap list written and clean timed second attempt completed',
    ],
    warmup: {
      minutes: 5,
      prompts: [
        {
          q: 'Outline the high-level structure and invariants before touching code.',
          a: 'Inputs, core transformation, and the edge cases most likely to break.',
        },
      ],
    },
    steps: [
      {
        title: 'Cold attempt from a blank file, no notes',
        minutes: 25,
        mode: 'do',
        body: 'Start from an empty file with all notes, docs, and AI closed. Push as far as you can from memory.',
      },
      {
        title: 'Compare with reference, list the gaps',
        minutes: 10,
        mode: 'compare',
        body: 'Compare your cold attempt against the reference or prior solution. Write a bulleted list of every gap or bug.',
      },
      {
        title: 'Second clean attempt, timed',
        minutes: 12,
        mode: 'do',
        body: 'Close the reference again and write a clean second attempt from scratch, targeting zero gaps.',
      },
      {
        title: 'Rubric; misses become cards',
        minutes: 8,
        mode: 'test',
        body: 'Verify the clean attempt and convert every gap from the first pass into a retrieval card.',
      },
    ],
    deliverable: {
      type: 'text',
      prompt: 'Paste your clean second attempt and the gaps you fixed.',
      required: true,
    },
    defaultRubric: [
      {
        criterion:
          'Completed the second attempt cleanly with no reference open',
      },
    ],
    reflection: [
      'Which gap showed up during the cold attempt?',
      'Did the second timed pass feel automatic or still effortful?',
    ],
  },

  explain: {
    kind: 'explain',
    defaultMinutes: 60,
    objectives: [
      'Explain the concept clearly in plain language without leaning on jargon',
      'Identify and repair gaps by checking against an authoritative source',
    ],
    doneWhen: [
      'Spoken or written 3-minute explanation completed before re-checking notes',
      'Every missed checklist point re-explained and captured as cards',
    ],
    steps: [
      {
        title: 'Brain dump',
        minutes: 5,
        mode: 'explain',
        body: 'Write down everything you already know or suspect about this topic before opening any material.',
      },
      {
        title: 'Targeted reading',
        minutes: 15,
        mode: 'read',
        body: 'Read the assigned material actively, pausing after each section to summarize the mechanism in one sentence.',
      },
      {
        title: 'Explain out loud for 3 minutes',
        minutes: 10,
        mode: 'explain',
        body: 'Close the source and explain the mechanism out loud (or type continuously) for 3 minutes as if teaching a peer.',
      },
      {
        title: 'Check against a checklist from the source',
        minutes: 10,
        mode: 'compare',
        body: 'Re-open the source and compare your explanation against its key claims, invariants, and trade-offs.',
      },
      {
        title: 'Re-explain the gaps',
        minutes: 10,
        mode: 'explain',
        body: 'Close the source again and re-explain only the parts that were vague, missing, or inaccurate.',
      },
      {
        title: 'Cards',
        minutes: 10,
        mode: 'do',
        body: 'Draft concise question-and-answer flashcards for the distinctions that took a second pass.',
      },
    ],
    deliverable: {
      type: 'text',
      prompt:
        'Write your final concise explanation (5-10 sentences or diagram notes).',
      required: true,
    },
    defaultRubric: [
      {
        criterion:
          'Explained the core mechanism and trade-offs accurately from memory',
      },
    ],
    reflection: [
      'Where did your explanation stall or turn hand-wavy?',
      'What concrete example best anchors this concept?',
    ],
  },

  checkpoint: {
    kind: 'checkpoint',
    defaultMinutes: 60,
    objectives: [
      'Demonstrate phase skills independently under closed-book, AI-off conditions',
    ],
    doneWhen: [
      'Timed checkpoint task completed and submitted without notes, hints, or AI',
      'At least 80% of rubric criteria rated Solo and none rated Not yet',
    ],
    steps: [
      {
        title: 'Timed checkpoint task',
        minutes: 60,
        mode: 'test',
        body: 'Complete an integrated task covering all skills in this phase. Keep materials closed and AI off for the full timer.',
      },
    ],
    deliverable: {
      type: 'text',
      prompt: 'Submit your completed checkpoint work.',
      required: true,
    },
    defaultRubric: [
      {
        criterion:
          'Completed the integrated checkpoint task solo without notes or AI',
      },
    ],
    reflection: [
      'Which phase skill felt weakest under timed, closed-book conditions?',
    ],
  },
};

function scaleDuration(
  rawMinutes: number,
  targetTotal: number,
  baseTotal: number,
): number {
  if (targetTotal === baseTotal) return rawMinutes;
  return Math.max(1, Math.round((rawMinutes * targetTotal) / baseTotal));
}

export function buildKindTemplateContent(
  kind: StudySessionKind,
  options?: {
    minutes?: number;
    phaseSkills?: readonly string[];
    prefillSkills?: readonly string[];
  },
): StudySessionContentV1 {
  const def = SESSION_KIND_TEMPLATES[kind];
  const targetMinutes = Math.max(
    10,
    Math.min(480, Math.round(options?.minutes ?? def.defaultMinutes)),
  );

  const uniqueSkills = Array.from(
    new Set(
      (kind === 'checkpoint'
        ? (options?.phaseSkills ?? options?.prefillSkills ?? [])
        : (options?.prefillSkills ?? [])
      )
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ).slice(0, 20);

  let warmupMinutes = def.warmup
    ? scaleDuration(def.warmup.minutes, targetMinutes, def.defaultMinutes)
    : 0;
  if (warmupMinutes >= targetMinutes) {
    warmupMinutes = Math.max(0, Math.floor(targetMinutes * 0.15));
  }

  const remainingForSteps = Math.max(
    def.steps.length,
    targetMinutes - warmupMinutes,
  );
  const baseStepSum = def.steps.reduce((sum, s) => sum + s.minutes, 0);

  const scaledSteps = def.steps.map((step) => ({
    title: step.title,
    minutes: scaleDuration(step.minutes, remainingForSteps, baseStepSum),
    mode: step.mode,
    body: step.body,
    ...(step.hint ? { hint: step.hint } : {}),
  }));

  // Adjust last step so total matches targetMinutes cleanly
  const currentStepSum = scaledSteps.reduce((sum, s) => sum + s.minutes, 0);
  const delta = remainingForSteps - currentStepSum;
  const lastIdx = scaledSteps.length - 1;
  if (lastIdx >= 0 && scaledSteps[lastIdx].minutes + delta >= 1) {
    scaledSteps[lastIdx].minutes += delta;
  }

  const rubric: StudySessionRubricItem[] =
    uniqueSkills.length > 0
      ? uniqueSkills.map((skill) => ({
          criterion:
            kind === 'checkpoint'
              ? `Apply ${skill} accurately without notes, hints, or AI`
              : `Demonstrate ${skill} independently`,
          skill,
        }))
      : def.defaultRubric.map((r) => ({ ...r }));

  return {
    v: 1,
    objectives: [...def.objectives],
    doneWhen: [...def.doneWhen],
    skills: uniqueSkills,
    ...(def.warmup
      ? {
          warmup: {
            minutes: warmupMinutes,
            prompts: def.warmup.prompts.map((p) => ({ ...p })),
          },
        }
      : {}),
    ...(def.primer ? { primer: def.primer } : {}),
    steps: scaledSteps,
    ...(def.deliverable ? { deliverable: { ...def.deliverable } } : {}),
    rubric,
    reflection: [...def.reflection],
    draft: true,
  };
}
