import { BadRequestException } from '@nestjs/common';

export const MAX_CONTENT_BYTES = 65_536; // 64 KB
export const MAX_MARKDOWN_FIELD_BYTES = 8_192; // 8 KB
export const MAX_SESSION_STEPS = 8;
export const SESSION_MINUTES_TOLERANCE = 5;

export const STUDY_STEP_MODES = [
  'read',
  'watch',
  'do',
  'explain',
  'test',
  'compare',
] as const;
export type StudySessionStepMode = (typeof STUDY_STEP_MODES)[number];

export const STUDY_DELIVERABLE_TYPES = ['link', 'text', 'none'] as const;
export type StudyDeliverableType = (typeof STUDY_DELIVERABLE_TYPES)[number];

export const STUDY_MATERIAL_KINDS = [
  'docs',
  'article',
  'video',
  'course',
  'exercise',
  'repo',
  'book',
  'note',
] as const;
export type StudyMaterialKind = (typeof STUDY_MATERIAL_KINDS)[number];

export const STUDY_SESSION_MATERIAL_ROLES = ['required', 'optional'] as const;
export type StudySessionMaterialRole =
  (typeof STUDY_SESSION_MATERIAL_ROLES)[number];

export interface StudyWarmupPrompt {
  q: string;
  a: string;
}

export interface StudyWarmupFromDeck {
  tags?: string[];
  max: number;
}

export interface StudySessionWarmup {
  minutes: number;
  prompts: StudyWarmupPrompt[];
  fromDeck?: StudyWarmupFromDeck;
}

export interface StudySessionStep {
  title: string;
  minutes: number;
  mode: StudySessionStepMode;
  body: string;
  hint?: string;
  materials?: number[];
}

export interface StudySessionDeliverable {
  type: StudyDeliverableType;
  prompt: string;
  required: boolean;
}

export interface StudySessionRubricItem {
  criterion: string;
  skill?: string;
}

export interface StudySessionCardSeed {
  front: string;
  back: string;
  tags?: string[];
}

export interface StudySessionContentV1 {
  v: 1;
  objectives: string[];
  doneWhen: string[];
  skills: string[];
  outOfScope?: string[];
  warmup?: StudySessionWarmup;
  primer?: string;
  steps: StudySessionStep[];
  deliverable?: StudySessionDeliverable;
  rubric?: StudySessionRubricItem[];
  reflection?: string[];
  reference?: string;
  cardSeeds?: StudySessionCardSeed[];
  draft?: boolean;
}

export interface StudyPlanSchedule {
  days: number[];
  time?: string;
}

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'v',
  'objectives',
  'doneWhen',
  'skills',
  'outOfScope',
  'warmup',
  'primer',
  'steps',
  'deliverable',
  'rubric',
  'reflection',
  'reference',
  'cardSeeds',
  'draft',
]);

function utf8Bytes(value: string): number {
  return Buffer.byteLength(value, 'utf8');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateStringList(
  raw: unknown,
  fieldName: string,
  minLen: number,
  maxLen: number,
  maxCharLen: number,
  errors: string[],
): string[] {
  if (!Array.isArray(raw)) {
    errors.push(`${fieldName} must be an array of strings`);
    return [];
  }
  if (raw.length < minLen || raw.length > maxLen) {
    errors.push(
      `${fieldName} must contain between ${minLen} and ${maxLen} items`,
    );
  }
  const cleaned: string[] = [];
  raw.forEach((item, idx) => {
    if (typeof item !== 'string') {
      errors.push(`${fieldName}[${idx}] must be a string`);
      return;
    }
    const trimmed = item.trim();
    if (!trimmed) {
      errors.push(`${fieldName}[${idx}] cannot be empty`);
      return;
    }
    if (trimmed.length > maxCharLen) {
      errors.push(
        `${fieldName}[${idx}] exceeds ${maxCharLen} characters (${trimmed.length})`,
      );
      return;
    }
    cleaned.push(trimmed);
  });
  return cleaned;
}

export function validateSessionContentSafe(
  raw: unknown,
  options?: {
    sessionMinutes?: number;
    materialsCount?: number;
  },
):
  | { valid: true; content: StudySessionContentV1; warnings: string[] }
  | { valid: false; errors: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sessionMinutes = options?.sessionMinutes ?? 60;
  const materialsCount = options?.materialsCount;

  if (
    !Number.isInteger(sessionMinutes) ||
    sessionMinutes < 1 ||
    sessionMinutes > 480
  ) {
    errors.push('session minutes must be an integer between 1 and 480');
  }

  if (!isPlainObject(raw)) {
    return { valid: false, errors: ['content must be a JSON object'] };
  }

  const serialized = JSON.stringify(raw);
  if (utf8Bytes(serialized) > MAX_CONTENT_BYTES) {
    return {
      valid: false,
      errors: [`content exceeds 64 KB limit (${utf8Bytes(serialized)} bytes)`],
    };
  }

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      errors.push(`Unknown top-level content key "${key}"`);
    }
  }

  if (raw.v !== 1) {
    errors.push('content.v must equal 1');
  }

  const objectives = validateStringList(
    raw.objectives,
    'content.objectives',
    1,
    5,
    500,
    errors,
  );

  const doneWhen = validateStringList(
    raw.doneWhen,
    'content.doneWhen',
    1,
    5,
    500,
    errors,
  );

  const skills = Array.from(
    new Set(
      validateStringList(raw.skills, 'content.skills', 0, 20, 80, errors),
    ),
  );
  if (skills.length === 0) {
    warnings.push('skills array is empty');
  }

  let outOfScope: string[] | undefined;
  if (raw.outOfScope !== undefined && raw.outOfScope !== null) {
    outOfScope = validateStringList(
      raw.outOfScope,
      'content.outOfScope',
      0,
      15,
      500,
      errors,
    );
  }

  let warmup: StudySessionWarmup | undefined;
  let warmupMinutes = 0;
  if (raw.warmup !== undefined && raw.warmup !== null) {
    if (!isPlainObject(raw.warmup)) {
      errors.push('content.warmup must be an object');
    } else {
      for (const k of Object.keys(raw.warmup)) {
        if (!['minutes', 'prompts', 'fromDeck'].includes(k)) {
          errors.push(`Unknown warmup key "${k}"`);
        }
      }
      const wm = raw.warmup.minutes;
      if (
        typeof wm !== 'number' ||
        !Number.isInteger(wm) ||
        wm < 0 ||
        wm > 60
      ) {
        errors.push('warmup.minutes must be an integer between 0 and 60');
      } else {
        warmupMinutes = wm;
      }

      const prompts: StudyWarmupPrompt[] = [];
      if (
        !Array.isArray(raw.warmup.prompts) ||
        raw.warmup.prompts.length > 10
      ) {
        errors.push('warmup.prompts must be an array of at most 10 items');
      } else {
        raw.warmup.prompts.forEach((p, idx) => {
          if (!isPlainObject(p)) {
            errors.push(`warmup.prompts[${idx}] must be an object`);
            return;
          }
          const q = typeof p.q === 'string' ? p.q.trim() : '';
          const a = typeof p.a === 'string' ? p.a.trim() : '';
          if (!q || !a) {
            errors.push(`warmup.prompts[${idx}] requires non-empty q and a`);
            return;
          }
          if (
            utf8Bytes(q) > MAX_MARKDOWN_FIELD_BYTES ||
            utf8Bytes(a) > MAX_MARKDOWN_FIELD_BYTES
          ) {
            errors.push(
              `warmup.prompts[${idx}] exceeds 8 KB markdown field limit`,
            );
            return;
          }
          prompts.push({ q, a });
        });
      }

      let fromDeck: StudyWarmupFromDeck | undefined;
      if (raw.warmup.fromDeck !== undefined && raw.warmup.fromDeck !== null) {
        if (!isPlainObject(raw.warmup.fromDeck)) {
          errors.push('warmup.fromDeck must be an object');
        } else {
          const max = raw.warmup.fromDeck.max;
          if (
            typeof max !== 'number' ||
            !Number.isInteger(max) ||
            max < 1 ||
            max > 50
          ) {
            errors.push(
              'warmup.fromDeck.max must be an integer between 1 and 50',
            );
          }
          let deckTags: string[] | undefined;
          if (
            raw.warmup.fromDeck.tags !== undefined &&
            raw.warmup.fromDeck.tags !== null
          ) {
            deckTags = validateStringList(
              raw.warmup.fromDeck.tags,
              'warmup.fromDeck.tags',
              0,
              20,
              80,
              errors,
            );
          }
          if (typeof max === 'number' && Number.isInteger(max)) {
            fromDeck = {
              max,
              ...(deckTags && deckTags.length > 0 ? { tags: deckTags } : {}),
            };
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
    if (typeof raw.primer !== 'string') {
      errors.push('content.primer must be a string');
    } else if (utf8Bytes(raw.primer) > MAX_MARKDOWN_FIELD_BYTES) {
      errors.push('content.primer exceeds 8 KB field limit');
    } else if (raw.primer.trim()) {
      primer = raw.primer.trim();
    }
  }

  const steps: StudySessionStep[] = [];
  let stepsMinutes = 0;
  if (!Array.isArray(raw.steps)) {
    errors.push('content.steps must be an array of 1 to 8 steps');
  } else {
    if (raw.steps.length < 1 || raw.steps.length > MAX_SESSION_STEPS) {
      errors.push(
        `content.steps must have between 1 and ${MAX_SESSION_STEPS} steps`,
      );
    }
    raw.steps.forEach((s, idx) => {
      const stepNum = idx + 1;
      if (!isPlainObject(s)) {
        errors.push(`Step ${stepNum} must be an object`);
        return;
      }
      for (const k of Object.keys(s)) {
        if (
          !['title', 'minutes', 'mode', 'body', 'hint', 'materials'].includes(k)
        ) {
          errors.push(`Unknown key "${k}" in step ${stepNum}`);
        }
      }

      const title = typeof s.title === 'string' ? s.title.trim() : '';
      if (!title || title.length > 200) {
        errors.push(
          `Step ${stepNum} title must be a non-empty string up to 200 characters`,
        );
      }

      const sm = s.minutes;
      let stepMin = 0;
      if (
        typeof sm !== 'number' ||
        !Number.isInteger(sm) ||
        sm < 1 ||
        sm > 240
      ) {
        errors.push(
          `Step ${stepNum} minutes must be an integer between 1 and 240`,
        );
      } else {
        stepMin = sm;
        stepsMinutes += sm;
      }

      const mode = s.mode;
      if (
        typeof mode !== 'string' ||
        !(STUDY_STEP_MODES as readonly string[]).includes(mode)
      ) {
        errors.push(`Step ${stepNum} has invalid mode "${String(mode)}"`);
      }

      const body = typeof s.body === 'string' ? s.body.trim() : '';
      if (!body) {
        errors.push(`Step ${stepNum} body must be non-empty markdown`);
      } else if (utf8Bytes(body) > MAX_MARKDOWN_FIELD_BYTES) {
        errors.push(`Step ${stepNum} body exceeds 8 KB field limit`);
      }

      let hint: string | undefined;
      if (s.hint !== undefined && s.hint !== null) {
        if (typeof s.hint !== 'string') {
          errors.push(`Step ${stepNum} hint must be a string`);
        } else if (utf8Bytes(s.hint) > MAX_MARKDOWN_FIELD_BYTES) {
          errors.push(`Step ${stepNum} hint exceeds 8 KB field limit`);
        } else if (s.hint.trim()) {
          hint = s.hint.trim();
        }
      }

      let stepMaterials: number[] | undefined;
      if (s.materials !== undefined && s.materials !== null) {
        if (!Array.isArray(s.materials)) {
          errors.push(`Step ${stepNum} materials must be an array of integers`);
        } else {
          const idxs: number[] = [];
          s.materials.forEach((mIdx) => {
            if (typeof mIdx !== 'number' || !Number.isInteger(mIdx)) {
              errors.push(`Step ${stepNum} material index must be an integer`);
              return;
            }
            if (mIdx < 0) {
              errors.push(
                `Step ${stepNum} material index ${mIdx} cannot be negative`,
              );
              return;
            }
            if (materialsCount !== undefined && mIdx >= materialsCount) {
              errors.push(
                `Step ${stepNum} material index ${mIdx} out of range (session has ${materialsCount} materials)`,
              );
              return;
            }
            if (!idxs.includes(mIdx)) {
              idxs.push(mIdx);
            }
          });
          if (idxs.length > 0) {
            stepMaterials = idxs;
          }
        }
      }

      if (
        title &&
        stepMin >= 1 &&
        typeof mode === 'string' &&
        (STUDY_STEP_MODES as readonly string[]).includes(mode) &&
        body
      ) {
        steps.push({
          title,
          minutes: stepMin,
          mode: mode as StudySessionStepMode,
          body,
          ...(hint ? { hint } : {}),
          ...(stepMaterials ? { materials: stepMaterials } : {}),
        });
      }
    });
  }

  const totalPlannedMinutes = warmupMinutes + stepsMinutes;
  if (totalPlannedMinutes > sessionMinutes + SESSION_MINUTES_TOLERANCE) {
    errors.push(
      `Warm-up + step minutes (${totalPlannedMinutes}) exceed session minutes + ${SESSION_MINUTES_TOLERANCE} (${sessionMinutes + SESSION_MINUTES_TOLERANCE})`,
    );
  } else if (totalPlannedMinutes < Math.max(0, sessionMinutes - 15)) {
    warnings.push(
      `planned minutes (${totalPlannedMinutes}) are well below session budget (${sessionMinutes})`,
    );
  }

  let deliverable: StudySessionDeliverable | undefined;
  if (raw.deliverable !== undefined && raw.deliverable !== null) {
    if (!isPlainObject(raw.deliverable)) {
      errors.push('content.deliverable must be an object');
    } else {
      const dtype = raw.deliverable.type;
      const dprompt = raw.deliverable.prompt;
      const dreq = raw.deliverable.required;
      if (
        typeof dtype !== 'string' ||
        !(STUDY_DELIVERABLE_TYPES as readonly string[]).includes(dtype) ||
        typeof dprompt !== 'string' ||
        dprompt.length > 1000 ||
        typeof dreq !== 'boolean'
      ) {
        errors.push(
          'content.deliverable requires type (link|text|none), prompt (<=1000 chars), and boolean required',
        );
      } else {
        deliverable = {
          type: dtype as StudyDeliverableType,
          prompt: dprompt.trim(),
          required: dreq,
        };
      }
    }
  }

  let rubric: StudySessionRubricItem[] | undefined;
  if (raw.rubric !== undefined && raw.rubric !== null) {
    if (!Array.isArray(raw.rubric) || raw.rubric.length > 20) {
      errors.push('content.rubric must be an array of at most 20 items');
    } else {
      const items: StudySessionRubricItem[] = [];
      raw.rubric.forEach((r, idx) => {
        if (!isPlainObject(r)) {
          errors.push(`rubric[${idx}] must be an object`);
          return;
        }
        const criterion =
          typeof r.criterion === 'string' ? r.criterion.trim() : '';
        if (!criterion || criterion.length > 500) {
          errors.push(
            `rubric[${idx}].criterion must be a non-empty string up to 500 chars`,
          );
          return;
        }
        let skill: string | undefined;
        if (r.skill !== undefined && r.skill !== null) {
          if (
            typeof r.skill !== 'string' ||
            !r.skill.trim() ||
            r.skill.trim().length > 80
          ) {
            errors.push(
              `rubric[${idx}].skill must be a non-empty string up to 80 chars`,
            );
            return;
          }
          skill = r.skill.trim();
        }
        items.push({ criterion, ...(skill ? { skill } : {}) });
      });
      rubric = items;
    }
  }

  let reflection: string[] | undefined;
  if (raw.reflection !== undefined && raw.reflection !== null) {
    reflection = validateStringList(
      raw.reflection,
      'content.reflection',
      0,
      10,
      500,
      errors,
    );
  }

  let reference: string | undefined;
  if (raw.reference !== undefined && raw.reference !== null) {
    if (typeof raw.reference !== 'string') {
      errors.push('content.reference must be a string');
    } else if (utf8Bytes(raw.reference) > MAX_MARKDOWN_FIELD_BYTES) {
      errors.push('content.reference exceeds 8 KB field limit');
    } else if (raw.reference.trim()) {
      reference = raw.reference.trim();
    }
  }

  let cardSeeds: StudySessionCardSeed[] | undefined;
  if (raw.cardSeeds !== undefined && raw.cardSeeds !== null) {
    if (!Array.isArray(raw.cardSeeds) || raw.cardSeeds.length > 30) {
      errors.push('content.cardSeeds must be an array of at most 30 items');
    } else {
      const seeds: StudySessionCardSeed[] = [];
      raw.cardSeeds.forEach((c, idx) => {
        if (!isPlainObject(c)) {
          errors.push(`cardSeeds[${idx}] must be an object`);
          return;
        }
        const front = typeof c.front === 'string' ? c.front.trim() : '';
        const back = typeof c.back === 'string' ? c.back.trim() : '';
        if (!front || !back) {
          errors.push(`cardSeeds[${idx}] requires non-empty front and back`);
          return;
        }
        if (
          utf8Bytes(front) > MAX_MARKDOWN_FIELD_BYTES ||
          utf8Bytes(back) > MAX_MARKDOWN_FIELD_BYTES
        ) {
          errors.push(`cardSeeds[${idx}] exceeds 8 KB field limit`);
          return;
        }
        let tags: string[] | undefined;
        if (c.tags !== undefined && c.tags !== null) {
          tags = validateStringList(
            c.tags,
            `cardSeeds[${idx}].tags`,
            0,
            20,
            80,
            errors,
          );
        }
        seeds.push({
          front,
          back,
          ...(tags && tags.length > 0 ? { tags } : {}),
        });
      });
      cardSeeds = seeds;
    }
  }

  let draft: boolean | undefined;
  if (raw.draft !== undefined && raw.draft !== null) {
    if (typeof raw.draft !== 'boolean') {
      errors.push('content.draft must be a boolean');
    } else {
      draft = raw.draft;
      if (draft) {
        warnings.push('content is marked as draft');
      }
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const normalized: StudySessionContentV1 = {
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
  };

  return { valid: true, content: normalized, warnings };
}

export function validateSessionContentV1(
  raw: unknown,
  options?: {
    sessionMinutes?: number;
    materialsCount?: number;
  },
): { content: StudySessionContentV1; warnings: string[] } {
  const result = validateSessionContentSafe(raw, options);
  if (!result.valid) {
    throw new BadRequestException(result.errors.join('; '));
  }
  return { content: result.content, warnings: result.warnings };
}

export function mergeSessionContentV1(
  existing: unknown,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const base = isPlainObject(existing) ? existing : {};
  return {
    ...base,
    ...patch,
    v: 1,
  };
}

export function validatePlanSchedule(raw: unknown): StudyPlanSchedule | null {
  if (raw === null || raw === undefined) return null;
  if (!isPlainObject(raw)) {
    throw new BadRequestException('schedule must be an object or null');
  }
  if (
    !Array.isArray(raw.days) ||
    raw.days.length === 0 ||
    raw.days.length > 7
  ) {
    throw new BadRequestException(
      'schedule.days must be an array of 1 to 7 weekday numbers (0=Sun..6=Sat)',
    );
  }
  const days = Array.from(
    new Set(
      raw.days.map((d) => {
        if (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 6) {
          throw new BadRequestException(
            'schedule.days entries must be integers 0..6',
          );
        }
        return d;
      }),
    ),
  ).sort((a, b) => a - b);

  let time: string | undefined;
  if (raw.time !== undefined && raw.time !== null && raw.time !== '') {
    if (
      typeof raw.time !== 'string' ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time.trim())
    ) {
      throw new BadRequestException(
        'schedule.time must be 24-hour HH:MM (e.g. "08:00")',
      );
    }
    time = raw.time.trim();
  }

  return {
    days,
    ...(time ? { time } : {}),
  };
}
