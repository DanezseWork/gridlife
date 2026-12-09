-- AlterTable
ALTER TABLE "StudyPlan" ADD COLUMN     "schedule" JSONB;

-- AlterTable
ALTER TABLE "StudySession" ADD COLUMN     "content" JSONB,
ADD COLUMN     "minutes" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "StudyMaterial" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "kind" TEXT NOT NULL,
    "source" TEXT,
    "minutes" INTEGER,
    "notes" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudySessionMaterial" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "materialId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'required',
    "scope" TEXT,
    "order" INTEGER NOT NULL,

    CONSTRAINT "StudySessionMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudySessionAttempt" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "minutesSpent" INTEGER,
    "stepState" JSONB NOT NULL DEFAULT '[]',
    "warmupResults" JSONB,
    "aiUsed" BOOLEAN NOT NULL DEFAULT false,
    "deliverable" JSONB,
    "rubricScores" JSONB,
    "confidenceBefore" INTEGER,
    "confidenceAfter" INTEGER,
    "reflection" TEXT,
    "cardsCreated" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StudySessionAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudyMaterial_userId_archivedAt_idx" ON "StudyMaterial"("userId", "archivedAt");

-- CreateIndex
CREATE INDEX "StudyMaterial_userId_url_idx" ON "StudyMaterial"("userId", "url");

-- CreateIndex
CREATE INDEX "StudySessionMaterial_sessionId_order_idx" ON "StudySessionMaterial"("sessionId", "order");

-- CreateIndex
CREATE UNIQUE INDEX "StudySessionMaterial_sessionId_materialId_key" ON "StudySessionMaterial"("sessionId", "materialId");

-- CreateIndex
CREATE INDEX "StudySessionAttempt_sessionId_status_idx" ON "StudySessionAttempt"("sessionId", "status");

-- CreateIndex
CREATE INDEX "StudySessionAttempt_finishedAt_idx" ON "StudySessionAttempt"("finishedAt");

-- AddForeignKey
ALTER TABLE "StudyMaterial" ADD CONSTRAINT "StudyMaterial_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySessionMaterial" ADD CONSTRAINT "StudySessionMaterial_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StudySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySessionMaterial" ADD CONSTRAINT "StudySessionMaterial_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "StudyMaterial"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySessionAttempt" ADD CONSTRAINT "StudySessionAttempt_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "StudySession"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Part 2: Partial Unique Indexes, Attempt Backfill & Claude Study SQL v2
-- ============================================================================

-- Unique (userId, url) when url is not null
CREATE UNIQUE INDEX "StudyMaterial_userId_url_key"
  ON "StudyMaterial"("userId", "url")
  WHERE "url" IS NOT NULL;

-- At most one in_progress attempt per session
CREATE UNIQUE INDEX "StudySessionAttempt_sessionId_in_progress_key"
  ON "StudySessionAttempt"("sessionId")
  WHERE "status" = 'in_progress';

-- Backfill minimal finished attempts for any pre-existing completed sessions
INSERT INTO "StudySessionAttempt" (
  "id",
  "sessionId",
  "startedAt",
  "finishedAt",
  "status",
  "stepState",
  "reflection"
)
SELECT
  gen_random_uuid()::text,
  ss."id",
  ss."completedAt",
  ss."completedAt",
  'finished',
  '[]'::jsonb,
  ss."notes"
FROM "StudySession" ss
WHERE ss."completedAt" IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM "StudySessionAttempt" a
    WHERE a."sessionId" = ss."id"
  );

-- ----------------------------------------------------------------------------
-- Content v1 Validator: gridlife._validate_session_content(...)
-- Can be called with 1 arg (jsonb) or with (jsonb, session_minutes, mat_count)
-- Returns jsonb array of soft warnings; raises EXCEPTION on invalid content.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife._validate_session_content(
  p_content jsonb,
  p_minutes int DEFAULT 60,
  p_materials_count int DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_allowed_keys text[] := ARRAY[
    'v', 'objectives', 'doneWhen', 'skills', 'outOfScope',
    'warmup', 'primer', 'steps', 'deliverable', 'rubric',
    'reflection', 'reference', 'cardSeeds', 'draft'
  ];
  v_allowed_modes text[] := ARRAY['read', 'watch', 'do', 'explain', 'test', 'compare'];
  v_allowed_deliv_types text[] := ARRAY['link', 'text', 'none'];
  v_key text;
  v_elem jsonb;
  v_sub jsonb;
  v_str text;
  v_idx int;
  v_step_idx int := 0;
  v_warmup_minutes int := 0;
  v_steps_minutes int := 0;
  v_step_min int;
  v_mat_idx int;
  v_budget int := COALESCE(p_minutes, 60);
  v_warnings jsonb := '[]'::jsonb;
BEGIN
  IF p_content IS NULL OR jsonb_typeof(p_content) <> 'object' THEN
    RAISE EXCEPTION 'content must be a JSON object';
  END IF;

  IF octet_length(p_content::text) > 65536 THEN
    RAISE EXCEPTION 'content exceeds 64 KB limit (% bytes)', octet_length(p_content::text);
  END IF;

  IF v_budget < 1 OR v_budget > 480 THEN
    RAISE EXCEPTION 'session minutes must be between 1 and 480';
  END IF;

  FOR v_key IN SELECT jsonb_object_keys(p_content) LOOP
    IF NOT (v_key = ANY(v_allowed_keys)) THEN
      RAISE EXCEPTION 'Unknown top-level content key "%"', v_key;
    END IF;
  END LOOP;

  IF NOT (p_content ? 'v')
     OR jsonb_typeof(p_content->'v') <> 'number'
     OR (p_content->>'v')::numeric <> 1 THEN
    RAISE EXCEPTION 'content.v must equal 1';
  END IF;

  -- objectives: 1..5 non-empty strings
  IF NOT (p_content ? 'objectives') OR jsonb_typeof(p_content->'objectives') <> 'array' THEN
    RAISE EXCEPTION 'content.objectives must be an array of 1 to 5 strings';
  END IF;
  IF jsonb_array_length(p_content->'objectives') < 1
     OR jsonb_array_length(p_content->'objectives') > 5 THEN
    RAISE EXCEPTION 'content.objectives must have between 1 and 5 items';
  END IF;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'objectives') LOOP
    IF jsonb_typeof(v_elem) <> 'string' THEN
      RAISE EXCEPTION 'Each objective must be a string';
    END IF;
    v_str := TRIM(v_elem #>> '{}');
    IF v_str = '' OR char_length(v_str) > 500 THEN
      RAISE EXCEPTION 'Each objective must be 1..500 characters';
    END IF;
  END LOOP;

  -- doneWhen: 1..5 non-empty strings
  IF NOT (p_content ? 'doneWhen') OR jsonb_typeof(p_content->'doneWhen') <> 'array' THEN
    RAISE EXCEPTION 'content.doneWhen must be an array of 1 to 5 strings';
  END IF;
  IF jsonb_array_length(p_content->'doneWhen') < 1
     OR jsonb_array_length(p_content->'doneWhen') > 5 THEN
    RAISE EXCEPTION 'content.doneWhen must have between 1 and 5 items';
  END IF;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'doneWhen') LOOP
    IF jsonb_typeof(v_elem) <> 'string' THEN
      RAISE EXCEPTION 'Each doneWhen item must be a string';
    END IF;
    v_str := TRIM(v_elem #>> '{}');
    IF v_str = '' OR char_length(v_str) > 500 THEN
      RAISE EXCEPTION 'Each doneWhen item must be 1..500 characters';
    END IF;
  END LOOP;

  -- skills: string[] (0..20 short skill keys)
  IF NOT (p_content ? 'skills') OR jsonb_typeof(p_content->'skills') <> 'array' THEN
    RAISE EXCEPTION 'content.skills must be an array of skill keys';
  END IF;
  IF jsonb_array_length(p_content->'skills') > 20 THEN
    RAISE EXCEPTION 'content.skills may contain at most 20 skills';
  END IF;
  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'skills') LOOP
    IF jsonb_typeof(v_elem) <> 'string' THEN
      RAISE EXCEPTION 'Each skill must be a string';
    END IF;
    v_str := TRIM(v_elem #>> '{}');
    IF v_str = '' OR char_length(v_str) > 80 THEN
      RAISE EXCEPTION 'Each skill key must be 1..80 characters';
    END IF;
  END LOOP;
  IF jsonb_array_length(p_content->'skills') = 0 THEN
    v_warnings := v_warnings || to_jsonb('skills array is empty'::text);
  END IF;

  -- outOfScope?: string[]
  IF (p_content ? 'outOfScope') AND jsonb_typeof(p_content->'outOfScope') <> 'null' THEN
    IF jsonb_typeof(p_content->'outOfScope') <> 'array'
       OR jsonb_array_length(p_content->'outOfScope') > 15 THEN
      RAISE EXCEPTION 'content.outOfScope must be an array of at most 15 strings';
    END IF;
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'outOfScope') LOOP
      IF jsonb_typeof(v_elem) <> 'string'
         OR TRIM(v_elem #>> '{}') = ''
         OR char_length(TRIM(v_elem #>> '{}')) > 500 THEN
        RAISE EXCEPTION 'Each outOfScope item must be a non-empty string up to 500 chars';
      END IF;
    END LOOP;
  END IF;

  -- warmup?: { minutes: int, prompts: [{q, a}], fromDeck?: { tags?: string[], max: int } }
  IF (p_content ? 'warmup') AND jsonb_typeof(p_content->'warmup') <> 'null' THEN
    IF jsonb_typeof(p_content->'warmup') <> 'object' THEN
      RAISE EXCEPTION 'content.warmup must be an object';
    END IF;
    FOR v_key IN SELECT jsonb_object_keys(p_content->'warmup') LOOP
      IF NOT (v_key = ANY(ARRAY['minutes', 'prompts', 'fromDeck'])) THEN
        RAISE EXCEPTION 'Unknown warmup key "%"', v_key;
      END IF;
    END LOOP;
    IF NOT ((p_content->'warmup') ? 'minutes')
       OR jsonb_typeof(p_content->'warmup'->'minutes') <> 'number'
       OR (p_content->'warmup'->>'minutes') !~ '^\d+$' THEN
      RAISE EXCEPTION 'warmup.minutes must be a non-negative integer';
    END IF;
    v_warmup_minutes := (p_content->'warmup'->>'minutes')::int;
    IF v_warmup_minutes < 0 OR v_warmup_minutes > 60 THEN
      RAISE EXCEPTION 'warmup.minutes must be between 0 and 60';
    END IF;

    IF NOT ((p_content->'warmup') ? 'prompts')
       OR jsonb_typeof(p_content->'warmup'->'prompts') <> 'array'
       OR jsonb_array_length(p_content->'warmup'->'prompts') > 10 THEN
      RAISE EXCEPTION 'warmup.prompts must be an array of at most 10 items';
    END IF;
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'warmup'->'prompts') LOOP
      IF jsonb_typeof(v_elem) <> 'object'
         OR jsonb_typeof(v_elem->'q') <> 'string'
         OR jsonb_typeof(v_elem->'a') <> 'string'
         OR TRIM(v_elem->>'q') = ''
         OR TRIM(v_elem->>'a') = '' THEN
        RAISE EXCEPTION 'Each warmup prompt requires non-empty q and a strings';
      END IF;
      IF octet_length(v_elem->>'q') > 8192 OR octet_length(v_elem->>'a') > 8192 THEN
        RAISE EXCEPTION 'Warmup prompt markdown exceeds 8 KB field limit';
      END IF;
    END LOOP;

    IF ((p_content->'warmup') ? 'fromDeck')
       AND jsonb_typeof(p_content->'warmup'->'fromDeck') <> 'null' THEN
      v_sub := p_content->'warmup'->'fromDeck';
      IF jsonb_typeof(v_sub) <> 'object'
         OR NOT (v_sub ? 'max')
         OR jsonb_typeof(v_sub->'max') <> 'number'
         OR (v_sub->>'max') !~ '^\d+$'
         OR (v_sub->>'max')::int < 1
         OR (v_sub->>'max')::int > 50 THEN
        RAISE EXCEPTION 'warmup.fromDeck.max must be an integer between 1 and 50';
      END IF;
      IF (v_sub ? 'tags') AND jsonb_typeof(v_sub->'tags') <> 'null' THEN
        IF jsonb_typeof(v_sub->'tags') <> 'array'
           OR jsonb_array_length(v_sub->'tags') > 20 THEN
          RAISE EXCEPTION 'warmup.fromDeck.tags must be an array of at most 20 strings';
        END IF;
        FOR v_elem IN SELECT * FROM jsonb_array_elements(v_sub->'tags') LOOP
          IF jsonb_typeof(v_elem) <> 'string' OR TRIM(v_elem #>> '{}') = '' THEN
            RAISE EXCEPTION 'Each warmup.fromDeck tag must be a non-empty string';
          END IF;
        END LOOP;
      END IF;
    END IF;
  END IF;

  -- primer?: md <= 8 KB
  IF (p_content ? 'primer') AND jsonb_typeof(p_content->'primer') <> 'null' THEN
    IF jsonb_typeof(p_content->'primer') <> 'string' THEN
      RAISE EXCEPTION 'content.primer must be a string';
    END IF;
    IF octet_length(p_content->>'primer') > 8192 THEN
      RAISE EXCEPTION 'content.primer exceeds 8 KB field limit';
    END IF;
  END IF;

  -- steps: 1..8 steps
  IF NOT (p_content ? 'steps') OR jsonb_typeof(p_content->'steps') <> 'array' THEN
    RAISE EXCEPTION 'content.steps must be an array of 1 to 8 steps';
  END IF;
  IF jsonb_array_length(p_content->'steps') < 1
     OR jsonb_array_length(p_content->'steps') > 8 THEN
    RAISE EXCEPTION 'content.steps must have between 1 and 8 steps';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'steps') LOOP
    v_step_idx := v_step_idx + 1;
    IF jsonb_typeof(v_elem) <> 'object' THEN
      RAISE EXCEPTION 'Step % must be an object', v_step_idx;
    END IF;
    FOR v_key IN SELECT jsonb_object_keys(v_elem) LOOP
      IF NOT (v_key = ANY(ARRAY['title', 'minutes', 'mode', 'body', 'hint', 'materials'])) THEN
        RAISE EXCEPTION 'Unknown key "%" in step %', v_key, v_step_idx;
      END IF;
    END LOOP;

    IF jsonb_typeof(v_elem->'title') <> 'string'
       OR TRIM(v_elem->>'title') = ''
       OR char_length(TRIM(v_elem->>'title')) > 200 THEN
      RAISE EXCEPTION 'Step % title must be a non-empty string up to 200 chars', v_step_idx;
    END IF;

    IF jsonb_typeof(v_elem->'minutes') <> 'number'
       OR (v_elem->>'minutes') !~ '^\d+$' THEN
      RAISE EXCEPTION 'Step % minutes must be a positive integer', v_step_idx;
    END IF;
    v_step_min := (v_elem->>'minutes')::int;
    IF v_step_min < 1 OR v_step_min > 240 THEN
      RAISE EXCEPTION 'Step % minutes must be between 1 and 240', v_step_idx;
    END IF;
    v_steps_minutes := v_steps_minutes + v_step_min;

    IF jsonb_typeof(v_elem->'mode') <> 'string'
       OR NOT ((v_elem->>'mode') = ANY(v_allowed_modes)) THEN
      RAISE EXCEPTION 'Step % has invalid mode "%"', v_step_idx, COALESCE(v_elem->>'mode', '');
    END IF;

    IF jsonb_typeof(v_elem->'body') <> 'string' OR TRIM(v_elem->>'body') = '' THEN
      RAISE EXCEPTION 'Step % body must be a non-empty markdown string', v_step_idx;
    END IF;
    IF octet_length(v_elem->>'body') > 8192 THEN
      RAISE EXCEPTION 'Step % body exceeds 8 KB field limit', v_step_idx;
    END IF;

    IF (v_elem ? 'hint') AND jsonb_typeof(v_elem->'hint') <> 'null' THEN
      IF jsonb_typeof(v_elem->'hint') <> 'string' THEN
        RAISE EXCEPTION 'Step % hint must be a string', v_step_idx;
      END IF;
      IF octet_length(v_elem->>'hint') > 8192 THEN
        RAISE EXCEPTION 'Step % hint exceeds 8 KB field limit', v_step_idx;
      END IF;
    END IF;

    IF (v_elem ? 'materials') AND jsonb_typeof(v_elem->'materials') <> 'null' THEN
      IF jsonb_typeof(v_elem->'materials') <> 'array' THEN
        RAISE EXCEPTION 'Step % materials must be an array of integer indexes', v_step_idx;
      END IF;
      FOR v_sub IN SELECT * FROM jsonb_array_elements(v_elem->'materials') LOOP
        IF jsonb_typeof(v_sub) <> 'number' OR (v_sub #>> '{}') !~ '^-?\d+$' THEN
          RAISE EXCEPTION 'Step % material index must be an integer', v_step_idx;
        END IF;
        v_mat_idx := (v_sub #>> '{}')::int;
        IF v_mat_idx < 0 THEN
          RAISE EXCEPTION 'Step % material index % cannot be negative', v_step_idx, v_mat_idx;
        END IF;
        IF p_materials_count IS NOT NULL AND v_mat_idx >= p_materials_count THEN
          RAISE EXCEPTION 'Step % material index % out of range (session has % materials)',
            v_step_idx, v_mat_idx, p_materials_count;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  -- Warm-up + step minutes <= session minutes + 5
  IF (v_warmup_minutes + v_steps_minutes) > (v_budget + 5) THEN
    RAISE EXCEPTION 'Warm-up + step minutes (%) exceed session minutes + 5 (%)',
      (v_warmup_minutes + v_steps_minutes), (v_budget + 5);
  END IF;

  IF (v_warmup_minutes + v_steps_minutes) < GREATEST(0, v_budget - 15) THEN
    v_warnings := v_warnings || to_jsonb(
      format('planned minutes (%s) are well below session budget (%s)',
        v_warmup_minutes + v_steps_minutes, v_budget)
    );
  END IF;

  -- deliverable?: { type: link|text|none, prompt: string, required: bool }
  IF (p_content ? 'deliverable') AND jsonb_typeof(p_content->'deliverable') <> 'null' THEN
    v_sub := p_content->'deliverable';
    IF jsonb_typeof(v_sub) <> 'object'
       OR jsonb_typeof(v_sub->'type') <> 'string'
       OR NOT ((v_sub->>'type') = ANY(v_allowed_deliv_types))
       OR jsonb_typeof(v_sub->'prompt') <> 'string'
       OR char_length(v_sub->>'prompt') > 1000
       OR jsonb_typeof(v_sub->'required') <> 'boolean' THEN
      RAISE EXCEPTION 'content.deliverable must have valid type (link|text|none), prompt, and boolean required';
    END IF;
  END IF;

  -- rubric?: [{ criterion: string, skill?: string }]
  IF (p_content ? 'rubric') AND jsonb_typeof(p_content->'rubric') <> 'null' THEN
    IF jsonb_typeof(p_content->'rubric') <> 'array'
       OR jsonb_array_length(p_content->'rubric') > 20 THEN
      RAISE EXCEPTION 'content.rubric must be an array of at most 20 items';
    END IF;
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'rubric') LOOP
      IF jsonb_typeof(v_elem) <> 'object'
         OR jsonb_typeof(v_elem->'criterion') <> 'string'
         OR TRIM(v_elem->>'criterion') = ''
         OR char_length(TRIM(v_elem->>'criterion')) > 500 THEN
        RAISE EXCEPTION 'Each rubric item requires a non-empty criterion up to 500 chars';
      END IF;
      IF (v_elem ? 'skill') AND jsonb_typeof(v_elem->'skill') <> 'null' THEN
        IF jsonb_typeof(v_elem->'skill') <> 'string'
           OR TRIM(v_elem->>'skill') = ''
           OR char_length(TRIM(v_elem->>'skill')) > 80 THEN
          RAISE EXCEPTION 'Each rubric.skill must be a non-empty string up to 80 chars';
        END IF;
      END IF;
    END LOOP;
  END IF;

  -- reflection?: string[]
  IF (p_content ? 'reflection') AND jsonb_typeof(p_content->'reflection') <> 'null' THEN
    IF jsonb_typeof(p_content->'reflection') <> 'array'
       OR jsonb_array_length(p_content->'reflection') > 10 THEN
      RAISE EXCEPTION 'content.reflection must be an array of at most 10 strings';
    END IF;
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'reflection') LOOP
      IF jsonb_typeof(v_elem) <> 'string'
         OR TRIM(v_elem #>> '{}') = ''
         OR char_length(TRIM(v_elem #>> '{}')) > 500 THEN
        RAISE EXCEPTION 'Each reflection prompt must be a non-empty string up to 500 chars';
      END IF;
    END LOOP;
  END IF;

  -- reference?: md <= 8 KB
  IF (p_content ? 'reference') AND jsonb_typeof(p_content->'reference') <> 'null' THEN
    IF jsonb_typeof(p_content->'reference') <> 'string' THEN
      RAISE EXCEPTION 'content.reference must be a string';
    END IF;
    IF octet_length(p_content->>'reference') > 8192 THEN
      RAISE EXCEPTION 'content.reference exceeds 8 KB field limit';
    END IF;
  END IF;

  -- cardSeeds?: [{ front: md, back: md, tags?: string[] }]
  IF (p_content ? 'cardSeeds') AND jsonb_typeof(p_content->'cardSeeds') <> 'null' THEN
    IF jsonb_typeof(p_content->'cardSeeds') <> 'array'
       OR jsonb_array_length(p_content->'cardSeeds') > 30 THEN
      RAISE EXCEPTION 'content.cardSeeds must be an array of at most 30 cards';
    END IF;
    FOR v_elem IN SELECT * FROM jsonb_array_elements(p_content->'cardSeeds') LOOP
      IF jsonb_typeof(v_elem) <> 'object'
         OR jsonb_typeof(v_elem->'front') <> 'string'
         OR jsonb_typeof(v_elem->'back') <> 'string'
         OR TRIM(v_elem->>'front') = ''
         OR TRIM(v_elem->>'back') = '' THEN
        RAISE EXCEPTION 'Each cardSeed requires non-empty front and back strings';
      END IF;
      IF octet_length(v_elem->>'front') > 8192 OR octet_length(v_elem->>'back') > 8192 THEN
        RAISE EXCEPTION 'cardSeed markdown exceeds 8 KB field limit';
      END IF;
      IF (v_elem ? 'tags') AND jsonb_typeof(v_elem->'tags') <> 'null' THEN
        IF jsonb_typeof(v_elem->'tags') <> 'array'
           OR jsonb_array_length(v_elem->'tags') > 20 THEN
          RAISE EXCEPTION 'cardSeed.tags must be an array of at most 20 strings';
        END IF;
        FOR v_sub IN SELECT * FROM jsonb_array_elements(v_elem->'tags') LOOP
          IF jsonb_typeof(v_sub) <> 'string' OR TRIM(v_sub #>> '{}') = '' THEN
            RAISE EXCEPTION 'Each cardSeed tag must be a non-empty string';
          END IF;
        END LOOP;
      END IF;
    END LOOP;
  END IF;

  -- draft?: bool
  IF (p_content ? 'draft') AND jsonb_typeof(p_content->'draft') <> 'null' THEN
    IF jsonb_typeof(p_content->'draft') <> 'boolean' THEN
      RAISE EXCEPTION 'content.draft must be a boolean';
    END IF;
    IF (p_content->>'draft')::boolean THEN
      v_warnings := v_warnings || to_jsonb('content is marked as draft'::text);
    END IF;
  END IF;

  RETURN v_warnings;
END;
$$;

-- ----------------------------------------------------------------------------
-- Updated Progression Helper: gridlife._study_progression
-- +20 XP per finished session/attempt, +5 XP if deliverable submitted,
-- streak includes finished attempt dates.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife._study_progression(
  p_user_id text,
  p_tz text,
  p_date date,
  OUT xp int,
  OUT level int,
  OUT streak int
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_rev_xp int := 0;
  v_attempt_xp int := 0;
  v_legacy_sess_xp int := 0;
  v_cp_xp int := 0;
  v_studied_dates date[];
  v_floor_dates date[];
  v_min_date date;
  v_cursor date;
BEGIN
  SELECT COALESCE(SUM(LEAST(day_cnt, 100)), 0)::int
  INTO v_rev_xp
  FROM (
    SELECT
      ((rl."reviewedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date AS d,
      COUNT(*)::int AS day_cnt
    FROM gridlife."ReviewLog" rl
    JOIN gridlife."Card" c ON c."id" = rl."cardId"
    JOIN gridlife."Deck" dk ON dk."id" = c."deckId"
    WHERE dk."userId" = p_user_id
      AND ((rl."reviewedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date
    GROUP BY 1
  ) rev_days;

  SELECT COALESCE(
    SUM(
      20 + CASE
        WHEN a."deliverable" IS NOT NULL
          AND jsonb_typeof(a."deliverable") = 'object'
          AND (
            NULLIF(TRIM(COALESCE(a."deliverable"->>'url', '')), '') IS NOT NULL
            OR NULLIF(TRIM(COALESCE(a."deliverable"->>'text', '')), '') IS NOT NULL
          )
        THEN 5
        ELSE 0
      END
    ),
    0
  )::int
  INTO v_attempt_xp
  FROM gridlife."StudySessionAttempt" a
  JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND a."status" = 'finished'
    AND a."finishedAt" IS NOT NULL
    AND ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date;

  -- Fallback for any completed session row with zero finished attempts
  SELECT (COUNT(*) * 20)::int
  INTO v_legacy_sess_xp
  FROM gridlife."StudySession" ss
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND ss."completedAt" IS NOT NULL
    AND ((ss."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date
    AND NOT EXISTS (
      SELECT 1
      FROM gridlife."StudySessionAttempt" a
      WHERE a."sessionId" = ss."id"
        AND a."status" = 'finished'
    );

  SELECT (COUNT(*) * 100)::int
  INTO v_cp_xp
  FROM gridlife."StudyPhase" ph
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND ph."endsWithCheckpoint" = true
    AND ph."checkpointPassedAt" IS NOT NULL
    AND ((ph."checkpointPassedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date;

  xp := v_rev_xp + v_attempt_xp + v_legacy_sess_xp + v_cp_xp;
  SELECT l.level INTO level FROM gridlife._study_level(xp) l;

  SELECT COALESCE(ARRAY_AGG(DISTINCT d), ARRAY[]::date[])
  INTO v_studied_dates
  FROM (
    SELECT ((rl."reviewedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date AS d
    FROM gridlife."ReviewLog" rl
    JOIN gridlife."Card" c ON c."id" = rl."cardId"
    JOIN gridlife."Deck" dk ON dk."id" = c."deckId"
    WHERE dk."userId" = p_user_id
      AND ((rl."reviewedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date
    UNION
    SELECT ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date AS d
    FROM gridlife."StudySessionAttempt" a
    JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = p_user_id
      AND a."status" = 'finished'
      AND a."finishedAt" IS NOT NULL
      AND ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date
    UNION
    SELECT ((ss."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date AS d
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = p_user_id
      AND ss."completedAt" IS NOT NULL
      AND ((ss."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date
  ) s;

  IF COALESCE(array_length(v_studied_dates, 1), 0) = 0 THEN
    streak := 0;
    RETURN;
  END IF;

  SELECT COALESCE(ARRAY_AGG(dc."date"), ARRAY[]::date[])
  INTO v_floor_dates
  FROM gridlife."DailyCheckin" dc
  WHERE dc."userId" = p_user_id
    AND dc."floorDay" = true
    AND dc."date" <= p_date;

  SELECT MIN(d) INTO v_min_date FROM unnest(v_studied_dates) AS d;
  IF COALESCE(array_length(v_floor_dates, 1), 0) > 0 THEN
    SELECT LEAST(v_min_date, MIN(d)) INTO v_min_date FROM unnest(v_floor_dates) AS d;
  END IF;

  streak := 0;
  IF p_date = ANY(v_studied_dates) THEN
    streak := 1;
  END IF;

  v_cursor := p_date - 1;
  WHILE v_cursor >= v_min_date LOOP
    IF v_cursor = ANY(v_studied_dates) THEN
      streak := streak + 1;
      v_cursor := v_cursor - 1;
    ELSIF v_cursor = ANY(v_floor_dates) THEN
      v_cursor := v_cursor - 1;
    ELSE
      EXIT;
    END IF;
  END LOOP;
END;
$$;

-- ----------------------------------------------------------------------------
-- Material Library Upsert Helper: gridlife._upsert_material(p_user_id, p_item)
-- Upserts by (userId, url) when url is present, or by title when url is null.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife._upsert_material(
  p_user_id text,
  p_item jsonb,
  OUT material_id text,
  OUT material_title text,
  OUT material_kind text,
  OUT material_url text,
  OUT was_created boolean
)
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_allowed_kinds text[] := ARRAY[
    'docs', 'article', 'video', 'course', 'exercise', 'repo', 'book', 'note'
  ];
  v_title text;
  v_url text;
  v_kind text;
  v_source text;
  v_minutes int;
  v_notes text;
  v_existing_id text;
BEGIN
  IF p_item IS NULL OR jsonb_typeof(p_item) <> 'object' THEN
    RAISE EXCEPTION 'Each material must be a JSON object';
  END IF;

  v_title := NULLIF(TRIM(COALESCE(p_item->>'title', '')), '');
  v_url := NULLIF(TRIM(COALESCE(p_item->>'url', '')), '');
  v_kind := LOWER(NULLIF(TRIM(COALESCE(p_item->>'kind', '')), ''));
  v_source := NULLIF(TRIM(COALESCE(p_item->>'source', '')), '');
  v_notes := NULLIF(TRIM(COALESCE(p_item->>'notes', '')), '');

  IF v_title IS NULL OR char_length(v_title) > 300 THEN
    RAISE EXCEPTION 'Material title is required (max 300 chars)';
  END IF;

  IF v_kind IS NULL OR NOT (v_kind = ANY(v_allowed_kinds)) THEN
    RAISE EXCEPTION 'Invalid material kind "%". Valid kinds: %',
      COALESCE(v_kind, ''), array_to_string(v_allowed_kinds, ', ');
  END IF;

  IF (p_item ? 'minutes') AND jsonb_typeof(p_item->'minutes') <> 'null' THEN
    IF jsonb_typeof(p_item->'minutes') <> 'number' OR (p_item->>'minutes') !~ '^\d+$' THEN
      RAISE EXCEPTION 'Material minutes must be a positive integer';
    END IF;
    v_minutes := (p_item->>'minutes')::int;
  END IF;

  IF v_url IS NOT NULL THEN
    SELECT sm."id"
    INTO v_existing_id
    FROM gridlife."StudyMaterial" sm
    WHERE sm."userId" = p_user_id
      AND sm."url" = v_url
    LIMIT 1;
  ELSE
    SELECT sm."id"
    INTO v_existing_id
    FROM gridlife."StudyMaterial" sm
    WHERE sm."userId" = p_user_id
      AND sm."url" IS NULL
      AND LOWER(TRIM(sm."title")) = LOWER(v_title)
    ORDER BY sm."createdAt" ASC
    LIMIT 1;
  END IF;

  IF v_existing_id IS NOT NULL THEN
    UPDATE gridlife."StudyMaterial"
    SET "title" = v_title,
        "kind" = v_kind,
        "source" = CASE WHEN (p_item ? 'source') THEN v_source ELSE "source" END,
        "minutes" = CASE WHEN (p_item ? 'minutes') THEN v_minutes ELSE "minutes" END,
        "notes" = CASE WHEN (p_item ? 'notes') THEN v_notes ELSE "notes" END,
        "archivedAt" = NULL
    WHERE "id" = v_existing_id;

    material_id := v_existing_id;
    material_title := v_title;
    material_kind := v_kind;
    material_url := v_url;
    was_created := false;
  ELSE
    material_id := gen_random_uuid()::text;
    material_title := v_title;
    material_kind := v_kind;
    material_url := v_url;
    was_created := true;

    INSERT INTO gridlife."StudyMaterial" (
      "id", "userId", "title", "url", "kind", "source", "minutes", "notes"
    ) VALUES (
      material_id, p_user_id, v_title, v_url, v_kind, v_source, v_minutes, v_notes
    );
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- Session Materials Linker Helper: gridlife._replace_session_materials
-- Upserts each material into library and links in order (0..N-1).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife._replace_session_materials(
  p_user_id text,
  p_session_id text,
  p_materials jsonb
)
RETURNS int
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_item jsonb;
  v_up record;
  v_role text;
  v_scope text;
  v_order int := 0;
BEGIN
  IF p_materials IS NULL OR jsonb_typeof(p_materials) <> 'array' THEN
    RAISE EXCEPTION 'materials must be a JSON array';
  END IF;

  DELETE FROM gridlife."StudySessionMaterial"
  WHERE "sessionId" = p_session_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_materials) LOOP
    SELECT * INTO v_up FROM gridlife._upsert_material(p_user_id, v_item);
    v_role := LOWER(COALESCE(NULLIF(TRIM(v_item->>'role'), ''), 'required'));
    IF v_role NOT IN ('required', 'optional') THEN
      RAISE EXCEPTION 'Invalid session material role "%"', v_role;
    END IF;
    v_scope := NULLIF(TRIM(COALESCE(v_item->>'scope', '')), '');

    INSERT INTO gridlife."StudySessionMaterial" (
      "id", "sessionId", "materialId", "role", "scope", "order"
    ) VALUES (
      gen_random_uuid()::text, p_session_id, v_up.material_id, v_role, v_scope, v_order
    )
    ON CONFLICT ("sessionId", "materialId") DO UPDATE
    SET "role" = EXCLUDED."role",
        "scope" = EXCLUDED."scope";

    v_order := v_order + 1;
  END LOOP;

  SELECT COUNT(*)::int
  INTO v_order
  FROM gridlife."StudySessionMaterial"
  WHERE "sessionId" = p_session_id;

  RETURN v_order;
END;
$$;

-- ----------------------------------------------------------------------------
-- Unique Session Matcher Helper: gridlife._match_active_session
-- Matches uniquely by id8 (or full id), then exact title, then title substring
-- across active plans (unlocked phases preferred on substring ties? No: strict
-- unique match so ambiguous titles never touch the wrong session).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife._match_active_session(
  p_user_id text,
  p_id_or_text text,
  OUT matched_id text,
  OUT unmatched jsonb
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_q text := NULLIF(TRIM(p_id_or_text), '');
  v_cnt int := 0;
  v_candidates jsonb;
BEGIN
  IF v_q IS NULL THEN
    RAISE EXCEPTION 'id_or_text is required';
  END IF;

  -- 1. Exact id or id8 match
  SELECT COUNT(*)::int
  INTO v_cnt
  FROM gridlife."StudySession" ss
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND pl."archivedAt" IS NULL
    AND (LOWER(ss."id") = LOWER(v_q) OR LOWER(LEFT(ss."id", 8)) = LOWER(v_q));

  IF v_cnt = 1 THEN
    SELECT ss."id"
    INTO matched_id
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = p_user_id
      AND pl."archivedAt" IS NULL
      AND (LOWER(ss."id") = LOWER(v_q) OR LOWER(LEFT(ss."id", 8)) = LOWER(v_q));
    RETURN;
  ELSIF v_cnt > 1 THEN
    SELECT jsonb_agg(
      jsonb_build_object(
        'id8', LEFT(ss."id", 8),
        'title', ss."title",
        'kind', ss."kind",
        'phase', ph."title",
        'plan', pl."title"
      )
      ORDER BY pl."createdAt" ASC, ph."order" ASC, ss."order" ASC
    )
    INTO v_candidates
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = p_user_id
      AND pl."archivedAt" IS NULL
      AND (LOWER(ss."id") = LOWER(v_q) OR LOWER(LEFT(ss."id", 8)) = LOWER(v_q));

    unmatched := jsonb_build_object('query', v_q, 'reason', 'ambiguous', 'matches', v_candidates);
    RETURN;
  END IF;

  -- 2. Substring match across active plans
  SELECT COUNT(*)::int
  INTO v_cnt
  FROM gridlife."StudySession" ss
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND pl."archivedAt" IS NULL
    AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;

  IF v_cnt = 1 THEN
    SELECT ss."id"
    INTO matched_id
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = p_user_id
      AND pl."archivedAt" IS NULL
      AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;
    RETURN;
  ELSIF v_cnt = 0 THEN
    unmatched := jsonb_build_object('query', v_q, 'reason', 'not_found');
    RETURN;
  ELSE
    SELECT jsonb_agg(
      jsonb_build_object(
        'id8', LEFT(ss."id", 8),
        'title', ss."title",
        'kind', ss."kind",
        'phase', ph."title",
        'plan', pl."title"
      )
      ORDER BY pl."createdAt" ASC, ph."order" ASC, ss."order" ASC
    )
    INTO v_candidates
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = p_user_id
      AND pl."archivedAt" IS NULL
      AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;

    unmatched := jsonb_build_object('query', v_q, 'reason', 'ambiguous', 'matches', v_candidates);
    RETURN;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.get_session(id_or_text text)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.get_session(id_or_text text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_match record;
  v_sess record;
  v_materials jsonb;
  v_attempts jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  SELECT * INTO v_match FROM gridlife._match_active_session(ctx.user_id, id_or_text);

  IF v_match.unmatched IS NOT NULL THEN
    RETURN jsonb_strip_nulls(jsonb_build_object('unmatched', v_match.unmatched));
  END IF;

  SELECT
    ss."id",
    ss."title",
    ss."kind",
    ss."minutes",
    ss."details",
    ss."notes",
    ss."content",
    ss."completedAt",
    ph."title" AS phase_title,
    pl."title" AS plan_title
  INTO v_sess
  FROM gridlife."StudySession" ss
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE ss."id" = v_match.matched_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        jsonb_build_object(
          'id8', LEFT(sm."id", 8),
          'title', sm."title",
          'url', sm."url",
          'kind', sm."kind",
          'role', ssm."role",
          'scope', ssm."scope",
          'minutes', sm."minutes"
        )
      )
      ORDER BY ssm."order" ASC
    ),
    '[]'::jsonb
  )
  INTO v_materials
  FROM gridlife."StudySessionMaterial" ssm
  JOIN gridlife."StudyMaterial" sm ON sm."id" = ssm."materialId"
  WHERE ssm."sessionId" = v_sess."id";

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        jsonb_build_object(
          'id8', LEFT(a."id", 8),
          'status', a."status",
          'date', ((COALESCE(a."finishedAt", a."startedAt") AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date,
          'minutes_spent', a."minutesSpent",
          'ai_used', CASE WHEN a."aiUsed" THEN true ELSE NULL END,
          'deliverable_submitted', CASE
            WHEN a."deliverable" IS NOT NULL
              AND jsonb_typeof(a."deliverable") = 'object'
              AND (
                NULLIF(TRIM(COALESCE(a."deliverable"->>'url', '')), '') IS NOT NULL
                OR NULLIF(TRIM(COALESCE(a."deliverable"->>'text', '')), '') IS NOT NULL
              )
            THEN true
            ELSE NULL
          END,
          'rubric_summary', CASE
            WHEN a."rubricScores" IS NOT NULL
              AND jsonb_typeof(a."rubricScores") = 'array'
              AND jsonb_array_length(a."rubricScores") > 0
            THEN (
              SELECT jsonb_build_object(
                'solo', COUNT(*) FILTER (WHERE (r->>'score')::int = 2)::int,
                'with_help', COUNT(*) FILTER (WHERE (r->>'score')::int = 1)::int,
                'not_yet', COUNT(*) FILTER (WHERE (r->>'score')::int = 0)::int,
                'total', COUNT(*)::int
              )
              FROM jsonb_array_elements(a."rubricScores") AS r
            )
            ELSE NULL
          END
        )
      )
      ORDER BY a."startedAt" DESC
    ),
    '[]'::jsonb
  )
  INTO v_attempts
  FROM gridlife."StudySessionAttempt" a
  WHERE a."sessionId" = v_sess."id";

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'session', jsonb_build_object(
        'id8', LEFT(v_sess."id", 8),
        'title', v_sess."title",
        'kind', v_sess."kind",
        'minutes', v_sess."minutes",
        'phase', v_sess.phase_title,
        'plan', v_sess.plan_title,
        'details', v_sess."details",
        'notes', v_sess."notes",
        'completed_date', CASE
          WHEN v_sess."completedAt" IS NOT NULL
          THEN ((v_sess."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date
          ELSE NULL
        END,
        'content', v_sess."content"
      ),
      'materials', v_materials,
      'attempts', v_attempts
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.set_session_content(id_or_text, content, materials, p_mode)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.set_session_content(
  id_or_text text,
  content jsonb,
  materials jsonb DEFAULT NULL,
  p_mode text DEFAULT 'replace'
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_match record;
  v_mode text := LOWER(COALESCE(NULLIF(TRIM(p_mode), ''), 'replace'));
  v_sess record;
  v_incoming jsonb;
  v_minutes int;
  v_final_content jsonb;
  v_mat_count int;
  v_warnings jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  IF v_mode NOT IN ('replace', 'merge') THEN
    RAISE EXCEPTION 'Invalid p_mode "%". Expected "replace" or "merge"', v_mode;
  END IF;

  IF content IS NULL OR jsonb_typeof(content) <> 'object' THEN
    RAISE EXCEPTION 'content must be a JSON object';
  END IF;

  SELECT * INTO v_match FROM gridlife._match_active_session(ctx.user_id, id_or_text);
  IF v_match.unmatched IS NOT NULL THEN
    RETURN jsonb_strip_nulls(jsonb_build_object('unmatched', v_match.unmatched));
  END IF;

  SELECT ss."id", ss."title", ss."minutes", ss."content"
  INTO v_sess
  FROM gridlife."StudySession" ss
  WHERE ss."id" = v_match.matched_id;

  v_minutes := v_sess."minutes";
  v_incoming := content;

  IF (v_incoming ? 'minutes') THEN
    IF jsonb_typeof(v_incoming->'minutes') <> 'number'
       OR (v_incoming->>'minutes') !~ '^\d+$' THEN
      RAISE EXCEPTION 'content.minutes must be a positive integer';
    END IF;
    v_minutes := (v_incoming->>'minutes')::int;
    v_incoming := v_incoming - 'minutes';
  END IF;

  IF v_mode = 'merge' AND v_sess."content" IS NOT NULL AND jsonb_typeof(v_sess."content") = 'object' THEN
    v_final_content := (jsonb_build_object('v', 1) || v_sess."content") || v_incoming;
  ELSE
    v_final_content := jsonb_build_object('v', 1) || v_incoming;
  END IF;

  IF materials IS NOT NULL THEN
    v_mat_count := gridlife._replace_session_materials(ctx.user_id, v_sess."id", materials);
  ELSE
    SELECT COUNT(*)::int
    INTO v_mat_count
    FROM gridlife."StudySessionMaterial" ssm
    WHERE ssm."sessionId" = v_sess."id";
  END IF;

  v_warnings := gridlife._validate_session_content(v_final_content, v_minutes, v_mat_count);

  UPDATE gridlife."StudySession"
  SET "content" = v_final_content,
      "minutes" = v_minutes
  WHERE "id" = v_sess."id";

  RETURN jsonb_build_object(
    'session', jsonb_build_object(
      'id8', LEFT(v_sess."id", 8),
      'title', v_sess."title",
      'minutes', v_minutes
    ),
    'warnings', v_warnings
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.add_materials(items jsonb)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.add_materials(items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_item jsonb;
  v_up record;
  v_added int := 0;
  v_updated int := 0;
  v_results jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  IF items IS NULL OR jsonb_typeof(items) <> 'array' THEN
    RAISE EXCEPTION 'items must be a JSON array';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(items) LOOP
    SELECT * INTO v_up FROM gridlife._upsert_material(ctx.user_id, v_item);
    IF v_up.was_created THEN
      v_added := v_added + 1;
    ELSE
      v_updated := v_updated + 1;
    END IF;

    v_results := v_results || jsonb_build_array(
      jsonb_strip_nulls(
        jsonb_build_object(
          'id8', LEFT(v_up.material_id, 8),
          'title', v_up.material_title,
          'kind', v_up.material_kind,
          'url', v_up.material_url
        )
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'added', v_added,
    'updated', v_updated,
    'materials', v_results
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Extended Write Function: gridlife.add_sessions(plan_title, phase_title, sessions)
-- Accepts optional minutes, content, and materials per session item.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.add_sessions(
  plan_title text,
  phase_title text,
  sessions jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_plan_req text := NULLIF(TRIM(plan_title), '');
  v_phase_req text := NULLIF(TRIM(phase_title), '');
  v_plan_id text;
  v_plan_name text;
  v_plan_created boolean := false;
  v_phase_id text;
  v_phase_name text;
  v_phase_created boolean := false;
  v_phase_order int;
  v_sess_order int;
  v_allowed_kinds text[] := ARRAY['build', 'rebuild', 'explain', 'checkpoint'];
  v_item jsonb;
  v_title text;
  v_kind text;
  v_details text;
  v_minutes int;
  v_content jsonb;
  v_mat_count int;
  v_sess_id text;
  v_added jsonb := '[]'::jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  IF v_plan_req IS NULL THEN
    RAISE EXCEPTION 'plan_title is required';
  END IF;

  IF v_phase_req IS NULL THEN
    RAISE EXCEPTION 'phase_title is required';
  END IF;

  IF sessions IS NULL OR jsonb_typeof(sessions) <> 'array' THEN
    RAISE EXCEPTION 'sessions must be a JSON array';
  END IF;

  SELECT pl."id", pl."title"
  INTO v_plan_id, v_plan_name
  FROM gridlife."StudyPlan" pl
  WHERE pl."userId" = ctx.user_id
    AND pl."archivedAt" IS NULL
    AND LOWER(TRIM(pl."title")) = LOWER(v_plan_req)
  ORDER BY pl."createdAt" ASC
  LIMIT 1;

  IF v_plan_id IS NULL THEN
    v_plan_id := gen_random_uuid()::text;
    v_plan_name := v_plan_req;
    v_plan_created := true;

    INSERT INTO gridlife."StudyPlan" ("id", "userId", "title", "goal", "color", "icon")
    VALUES (v_plan_id, ctx.user_id, v_plan_name, '', '#00ffff', 'graduation-cap');
  END IF;

  SELECT ph."id", ph."title"
  INTO v_phase_id, v_phase_name
  FROM gridlife."StudyPhase" ph
  WHERE ph."planId" = v_plan_id
    AND LOWER(TRIM(ph."title")) = LOWER(v_phase_req)
  ORDER BY ph."order" ASC, ph."createdAt" ASC
  LIMIT 1;

  IF v_phase_id IS NULL THEN
    SELECT COALESCE(MAX(ph."order"), 0) + 1
    INTO v_phase_order
    FROM gridlife."StudyPhase" ph
    WHERE ph."planId" = v_plan_id;

    v_phase_id := gen_random_uuid()::text;
    v_phase_name := v_phase_req;
    v_phase_created := true;

    INSERT INTO gridlife."StudyPhase" ("id", "planId", "title", "order", "endsWithCheckpoint")
    VALUES (v_phase_id, v_plan_id, v_phase_name, v_phase_order, false);
  END IF;

  SELECT COALESCE(MAX(ss."order"), 0) + 1
  INTO v_sess_order
  FROM gridlife."StudySession" ss
  WHERE ss."phaseId" = v_phase_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(sessions) LOOP
    v_title := NULLIF(TRIM(COALESCE(v_item->>'title', '')), '');
    v_kind := LOWER(NULLIF(TRIM(COALESCE(v_item->>'kind', '')), ''));
    v_details := NULLIF(TRIM(COALESCE(v_item->>'details', '')), '');
    v_minutes := 60;
    v_content := NULL;
    v_mat_count := 0;

    IF v_title IS NULL THEN
      RAISE EXCEPTION 'Each session requires a title';
    END IF;

    IF v_kind IS NULL OR NOT (v_kind = ANY(v_allowed_kinds)) THEN
      RAISE EXCEPTION 'Invalid session kind "%". Valid kinds: %',
        COALESCE(v_kind, ''), array_to_string(v_allowed_kinds, ', ');
    END IF;

    IF (v_item ? 'minutes') AND jsonb_typeof(v_item->'minutes') <> 'null' THEN
      IF jsonb_typeof(v_item->'minutes') <> 'number' OR (v_item->>'minutes') !~ '^\d+$' THEN
        RAISE EXCEPTION 'Session minutes must be a positive integer';
      END IF;
      v_minutes := (v_item->>'minutes')::int;
    END IF;

    v_sess_id := gen_random_uuid()::text;

    INSERT INTO gridlife."StudySession" (
      "id", "phaseId", "order", "title", "details", "kind", "minutes"
    ) VALUES (
      v_sess_id, v_phase_id, v_sess_order, v_title, v_details, v_kind, v_minutes
    );

    IF (v_item ? 'materials') AND jsonb_typeof(v_item->'materials') <> 'null' THEN
      v_mat_count := gridlife._replace_session_materials(
        ctx.user_id,
        v_sess_id,
        v_item->'materials'
      );
    END IF;

    IF (v_item ? 'content') AND jsonb_typeof(v_item->'content') <> 'null' THEN
      v_content := v_item->'content';
      PERFORM gridlife._validate_session_content(v_content, v_minutes, v_mat_count);
      UPDATE gridlife."StudySession"
      SET "content" = v_content
      WHERE "id" = v_sess_id;
    END IF;

    v_added := v_added || jsonb_build_array(
      jsonb_build_object(
        'id8', LEFT(v_sess_id, 8),
        'title', v_title,
        'kind', v_kind,
        'minutes', v_minutes,
        'order', v_sess_order
      )
    );

    v_sess_order := v_sess_order + 1;
  END LOOP;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'plan', v_plan_name,
      'phase', v_phase_name,
      'plan_created', CASE WHEN v_plan_created THEN true ELSE NULL END,
      'phase_created', CASE WHEN v_phase_created THEN true ELSE NULL END,
      'added', jsonb_array_length(v_added),
      'sessions', v_added
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.session_report(p_days int default 28)
-- Finished attempts in window, weakest skills, and per-phase boss readiness.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.session_report(p_days int DEFAULT 28)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_days int := GREATEST(COALESCE(p_days, 28), 1);
  v_start_date date;
  v_attempts jsonb;
  v_weak_skills jsonb;
  v_phase_readiness jsonb := '[]'::jsonb;
  v_phase record;
  v_total_skills int;
  v_solo_skills int;
  v_checkpoint_ready boolean;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_start_date := ctx.today - (v_days - 1);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        jsonb_build_object(
          'id8', LEFT(ss."id", 8),
          'attempt_id8', LEFT(a."id", 8),
          'title', ss."title",
          'kind', ss."kind",
          'date', ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date,
          'minutes_spent', a."minutesSpent",
          'minutes_est', ss."minutes",
          'hints', (
            SELECT COUNT(*)::int
            FROM jsonb_array_elements(
              CASE WHEN jsonb_typeof(a."stepState") = 'array' THEN a."stepState" ELSE '[]'::jsonb END
            ) AS st
            WHERE COALESCE((st->>'hintShown')::boolean, false) = true
          ),
          'ai_used', CASE WHEN a."aiUsed" THEN true ELSE NULL END,
          'rubric_summary', CASE
            WHEN a."rubricScores" IS NOT NULL
              AND jsonb_typeof(a."rubricScores") = 'array'
              AND jsonb_array_length(a."rubricScores") > 0
            THEN (
              SELECT jsonb_build_object(
                'solo', COUNT(*) FILTER (WHERE (r->>'score')::int = 2)::int,
                'with_help', COUNT(*) FILTER (WHERE (r->>'score')::int = 1)::int,
                'not_yet', COUNT(*) FILTER (WHERE (r->>'score')::int = 0)::int,
                'total', COUNT(*)::int
              )
              FROM jsonb_array_elements(a."rubricScores") AS r
            )
            ELSE NULL
          END
        )
      )
      ORDER BY a."finishedAt" DESC
    ),
    '[]'::jsonb
  )
  INTO v_attempts
  FROM gridlife."StudySessionAttempt" a
  JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = ctx.user_id
    AND a."status" = 'finished'
    AND a."finishedAt" IS NOT NULL
    AND ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date
        BETWEEN v_start_date AND ctx.today;

  -- Weakest skills across finished attempts (most Not yet / With help)
  WITH scored AS (
    SELECT
      TRIM(r->>'skill') AS skill,
      (r->>'score')::int AS score
    FROM gridlife."StudySessionAttempt" a
    JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE
        WHEN a."rubricScores" IS NOT NULL AND jsonb_typeof(a."rubricScores") = 'array'
        THEN a."rubricScores"
        ELSE '[]'::jsonb
      END
    ) AS r
    WHERE pl."userId" = ctx.user_id
      AND a."status" = 'finished'
      AND NULLIF(TRIM(COALESCE(r->>'skill', '')), '') IS NOT NULL
      AND (r->>'score') ~ '^[012]$'
  ),
  agg AS (
    SELECT
      skill,
      COUNT(*) FILTER (WHERE score = 0)::int AS not_yet,
      COUNT(*) FILTER (WHERE score = 1)::int AS with_help,
      COUNT(*) FILTER (WHERE score = 2)::int AS solo,
      MAX(score)::int AS best_score
    FROM scored
    GROUP BY skill
    HAVING COUNT(*) FILTER (WHERE score IN (0, 1)) > 0
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'skill', agg.skill,
        'not_yet', agg.not_yet,
        'with_help', agg.with_help,
        'solo', agg.solo,
        'best_score', agg.best_score
      )
      ORDER BY (agg.not_yet * 2 + agg.with_help) DESC, agg.best_score ASC, agg.skill ASC
    ),
    '[]'::jsonb
  )
  INTO v_weak_skills
  FROM (SELECT * FROM agg ORDER BY (not_yet * 2 + with_help) DESC, skill ASC LIMIT 15) agg;

  -- Per-phase boss readiness across active plans
  FOR v_phase IN
    SELECT
      pl."title" AS plan_title,
      ph."id" AS phase_id,
      ph."title" AS phase_title,
      ph."endsWithCheckpoint" AS ends_with_checkpoint,
      (ph."checkpointPassedAt" IS NOT NULL) AS checkpoint_passed
    FROM gridlife."StudyPlan" pl
    JOIN gridlife."StudyPhase" ph ON ph."planId" = pl."id"
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
    ORDER BY pl."createdAt" ASC, ph."order" ASC
  LOOP
    WITH phase_skills AS (
      SELECT DISTINCT TRIM(sk) AS skill
      FROM gridlife."StudySession" ss
      CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE
          WHEN ss."content" IS NOT NULL
            AND jsonb_typeof(ss."content"->'skills') = 'array'
          THEN ss."content"->'skills'
          ELSE '[]'::jsonb
        END
      ) AS sk
      WHERE ss."phaseId" = v_phase.phase_id
        AND TRIM(sk) <> ''
      UNION
      SELECT DISTINCT TRIM(rb->>'skill') AS skill
      FROM gridlife."StudySession" ss
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE
          WHEN ss."content" IS NOT NULL
            AND jsonb_typeof(ss."content"->'rubric') = 'array'
          THEN ss."content"->'rubric'
          ELSE '[]'::jsonb
        END
      ) AS rb
      WHERE ss."phaseId" = v_phase.phase_id
        AND NULLIF(TRIM(COALESCE(rb->>'skill', '')), '') IS NOT NULL
    ),
    skill_best AS (
      SELECT
        ps.skill,
        COALESCE(MAX((r->>'score')::int), -1) AS best_score
      FROM phase_skills ps
      LEFT JOIN (
        gridlife."StudySessionAttempt" a
        JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE
            WHEN a."rubricScores" IS NOT NULL AND jsonb_typeof(a."rubricScores") = 'array'
            THEN a."rubricScores"
            ELSE '[]'::jsonb
          END
        ) AS r
      ) ON ss."phaseId" = v_phase.phase_id
        AND a."status" = 'finished'
        AND TRIM(COALESCE(r->>'skill', '')) = ps.skill
        AND (r->>'score') ~ '^[012]$'
      GROUP BY ps.skill
    )
    SELECT
      COUNT(*)::int,
      COUNT(*) FILTER (WHERE best_score = 2)::int
    INTO v_total_skills, v_solo_skills
    FROM skill_best;

    SELECT EXISTS (
      SELECT 1
      FROM gridlife."StudySessionAttempt" a
      JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
      WHERE ss."phaseId" = v_phase.phase_id
        AND ss."kind" = 'checkpoint'
        AND a."status" = 'finished'
        AND (
          (
            a."rubricScores" IS NOT NULL
            AND jsonb_typeof(a."rubricScores") = 'array'
            AND jsonb_array_length(a."rubricScores") > 0
            AND (
              SELECT
                COUNT(*) FILTER (WHERE (r->>'score')::int = 0) = 0
                AND (COUNT(*) FILTER (WHERE (r->>'score')::int = 2))::numeric
                    / COUNT(*)::numeric >= 0.8
              FROM jsonb_array_elements(a."rubricScores") AS r
            )
          )
          OR (
            v_total_skills = 0
            AND (
              ss."content" IS NULL
              OR NOT (ss."content" ? 'rubric')
              OR jsonb_typeof(ss."content"->'rubric') <> 'array'
              OR jsonb_array_length(ss."content"->'rubric') = 0
            )
          )
        )
    )
    INTO v_checkpoint_ready;

    v_phase_readiness := v_phase_readiness || jsonb_build_array(
      jsonb_strip_nulls(
        jsonb_build_object(
          'plan', v_phase.plan_title,
          'phase', v_phase.phase_title,
          'skills_solo', v_solo_skills,
          'skills_total', v_total_skills,
          'ends_with_checkpoint', CASE WHEN v_phase.ends_with_checkpoint THEN true ELSE NULL END,
          'checkpoint_passed', CASE WHEN v_phase.checkpoint_passed THEN true ELSE NULL END,
          'checkpoint_ready', CASE WHEN v_phase.ends_with_checkpoint THEN v_checkpoint_ready ELSE NULL END
        )
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'window_days', v_days,
    'attempts', v_attempts,
    'weakest_skills', v_weak_skills,
    'phases', v_phase_readiness
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Updated Read Function: gridlife.claude_study(p_date date default null)
-- next_session now includes minutes and objectives (max 3).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_study(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  prog record;
  v_total_due int := 0;
  v_total_new int := 0;
  v_unlinked_due int := 0;
  v_unlinked_new int := 0;
  v_plans jsonb := '[]'::jsonb;
  v_plan record;
  v_curr_phase record;
  v_has_curr_phase boolean;
  v_next_sess jsonb;
  v_sess_14d int;
  v_plan_due int;
  v_plan_new int;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);
  SELECT * INTO prog FROM gridlife._study_progression(ctx.user_id, ctx.timezone, v_date);

  SELECT
    COALESCE(SUM(dc.reviews_due), 0)::int,
    COALESCE(SUM(dc.new_left), 0)::int,
    COALESCE(SUM(dc.reviews_due) FILTER (WHERE dc.plan_id IS NULL), 0)::int,
    COALESCE(SUM(dc.new_left) FILTER (WHERE dc.plan_id IS NULL), 0)::int
  INTO v_total_due, v_total_new, v_unlinked_due, v_unlinked_new
  FROM gridlife._deck_counts(ctx.user_id, ctx.timezone, v_date) dc;

  FOR v_plan IN
    SELECT pl."id", pl."title"
    FROM gridlife."StudyPlan" pl
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
    ORDER BY pl."createdAt" ASC
  LOOP
    v_has_curr_phase := false;
    v_next_sess := NULL;

    SELECT *
    INTO v_curr_phase
    FROM gridlife._plan_phase_states(v_plan."id") ps
    WHERE ps.is_unlocked = true
      AND ps.is_complete = false
    ORDER BY ps.phase_order ASC
    LIMIT 1;

    IF FOUND THEN
      v_has_curr_phase := true;
      SELECT jsonb_strip_nulls(
        jsonb_build_object(
          'id8', LEFT(ss."id", 8),
          'title', ss."title",
          'kind', ss."kind",
          'minutes', ss."minutes",
          'objectives', CASE
            WHEN ss."content" IS NOT NULL
              AND jsonb_typeof(ss."content"->'objectives') = 'array'
              AND jsonb_array_length(ss."content"->'objectives') > 0
            THEN (
              SELECT jsonb_agg(obj.val ORDER BY obj.ord)
              FROM jsonb_array_elements(ss."content"->'objectives') WITH ORDINALITY AS obj(val, ord)
              WHERE obj.ord <= 3
            )
            ELSE NULL
          END
        )
      )
      INTO v_next_sess
      FROM gridlife."StudySession" ss
      WHERE ss."phaseId" = v_curr_phase.phase_id
        AND ss."completedAt" IS NULL
      ORDER BY ss."order" ASC, ss."createdAt" ASC
      LIMIT 1;
    END IF;

    SELECT COUNT(*)::int
    INTO v_sess_14d
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    WHERE ph."planId" = v_plan."id"
      AND ss."completedAt" IS NOT NULL
      AND ((ss."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date
          BETWEEN (v_date - 13) AND v_date;

    SELECT
      COALESCE(SUM(dc.reviews_due), 0)::int,
      COALESCE(SUM(dc.new_left), 0)::int
    INTO v_plan_due, v_plan_new
    FROM gridlife._deck_counts(ctx.user_id, ctx.timezone, v_date) dc
    WHERE dc.plan_id = v_plan."id";

    v_plans := v_plans || jsonb_build_array(
      jsonb_build_object(
        'id8', LEFT(v_plan."id", 8),
        'title', v_plan."title",
        'current_phase', CASE WHEN v_has_curr_phase THEN v_curr_phase.phase_title ELSE NULL END,
        'awaiting_checkpoint', CASE
          WHEN v_has_curr_phase
            AND v_curr_phase.done_sessions = v_curr_phase.total_sessions
            AND v_curr_phase.ends_with_checkpoint
            AND NOT v_curr_phase.checkpoint_passed
          THEN true
          ELSE NULL
        END,
        'next_session', v_next_sess,
        'sessions_14d', v_sess_14d,
        'cards_due', v_plan_due,
        'new_left', v_plan_new
      )
    );
  END LOOP;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'streak', prog.streak,
      'level', prog.level,
      'xp', prog.xp,
      'cards_due', v_total_due,
      'new_left', v_total_new,
      'unlinked_cards_due', CASE WHEN v_unlinked_due > 0 THEN v_unlinked_due ELSE NULL END,
      'unlinked_new_left', CASE WHEN v_unlinked_new > 0 THEN v_unlinked_new ELSE NULL END,
      'plans', v_plans
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Updated Write Function: gridlife.complete_session(id_or_text, notes, p_date)
-- Creates a minimal finished StudySessionAttempt in addition to completedAt.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.complete_session(
  id_or_text text,
  notes text DEFAULT NULL,
  p_date date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  v_q text := NULLIF(TRIM(id_or_text), '');
  v_notes text := NULLIF(TRIM(notes), '');
  v_match_cnt int;
  v_unlocked_only boolean := false;
  v_sess record;
  v_candidates jsonb;
  v_is_unlocked boolean;
  v_completed_at timestamp(3);
  v_final_notes text;
  v_attempt_id text;
  v_habit record;
  v_habit_done text;
  v_next_sess jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  IF v_q IS NULL THEN
    RAISE EXCEPTION 'id_or_text is required';
  END IF;

  -- 1. Prefer exact id8 match among incomplete sessions of active plans
  SELECT COUNT(*)::int
  INTO v_match_cnt
  FROM gridlife."StudySession" ss
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = ctx.user_id
    AND pl."archivedAt" IS NULL
    AND ss."completedAt" IS NULL
    AND LOWER(LEFT(ss."id", 8)) = LOWER(v_q);

  IF v_match_cnt = 1 THEN
    SELECT
      ss."id", ss."title", ss."kind", ss."notes",
      ph."id" AS phase_id, ph."title" AS phase_title,
      pl."id" AS plan_id, pl."title" AS plan_title, pl."linkedHabitId" AS linked_habit_id
    INTO v_sess
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
      AND ss."completedAt" IS NULL
      AND LOWER(LEFT(ss."id", 8)) = LOWER(v_q);
  ELSE
    -- 2. Otherwise try substring match among incomplete sessions in unlocked phases first
    SELECT COUNT(*)::int
    INTO v_match_cnt
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    JOIN LATERAL gridlife._plan_phase_states(pl."id") ps ON ps.phase_id = ph."id"
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
      AND ss."completedAt" IS NULL
      AND ps.is_unlocked = true
      AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;

    IF v_match_cnt >= 1 THEN
      v_unlocked_only := true;
      IF v_match_cnt = 1 THEN
        SELECT
          ss."id", ss."title", ss."kind", ss."notes",
          ph."id" AS phase_id, ph."title" AS phase_title,
          pl."id" AS plan_id, pl."title" AS plan_title, pl."linkedHabitId" AS linked_habit_id
        INTO v_sess
        FROM gridlife."StudySession" ss
        JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
        JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
        JOIN LATERAL gridlife._plan_phase_states(pl."id") ps ON ps.phase_id = ph."id"
        WHERE pl."userId" = ctx.user_id
          AND pl."archivedAt" IS NULL
          AND ss."completedAt" IS NULL
          AND ps.is_unlocked = true
          AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;
      END IF;
    ELSE
      -- 3. Fallback across all incomplete sessions to report locked phase vs not_found
      SELECT COUNT(*)::int
      INTO v_match_cnt
      FROM gridlife."StudySession" ss
      JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
      JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
      WHERE pl."userId" = ctx.user_id
        AND pl."archivedAt" IS NULL
        AND ss."completedAt" IS NULL
        AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;

      IF v_match_cnt = 1 THEN
        SELECT
          ss."id", ss."title", ss."kind", ss."notes",
          ph."id" AS phase_id, ph."title" AS phase_title,
          pl."id" AS plan_id, pl."title" AS plan_title, pl."linkedHabitId" AS linked_habit_id
        INTO v_sess
        FROM gridlife."StudySession" ss
        JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
        JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
        WHERE pl."userId" = ctx.user_id
          AND pl."archivedAt" IS NULL
          AND ss."completedAt" IS NULL
          AND strpos(LOWER(ss."title"), LOWER(v_q)) > 0;
      END IF;
    END IF;
  END IF;

  IF v_match_cnt = 0 THEN
    RETURN jsonb_strip_nulls(
      jsonb_build_object(
        'date', v_date,
        'unmatched', jsonb_build_object('query', v_q, 'reason', 'not_found'),
        'flex', gridlife.claude_flex(v_date)
      )
    );
  END IF;

  IF v_match_cnt > 1 THEN
    SELECT jsonb_agg(
      jsonb_build_object(
        'id8', LEFT(ss."id", 8),
        'title', ss."title",
        'kind', ss."kind",
        'phase', ph."title",
        'plan', pl."title"
      )
      ORDER BY pl."createdAt" ASC, ph."order" ASC, ss."order" ASC
    )
    INTO v_candidates
    FROM gridlife."StudySession" ss
    JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
    JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
    JOIN LATERAL gridlife._plan_phase_states(pl."id") ps ON ps.phase_id = ph."id"
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
      AND ss."completedAt" IS NULL
      AND (NOT v_unlocked_only OR ps.is_unlocked = true)
      AND (
        LOWER(LEFT(ss."id", 8)) = LOWER(v_q)
        OR strpos(LOWER(ss."title"), LOWER(v_q)) > 0
      );

    RETURN jsonb_strip_nulls(
      jsonb_build_object(
        'date', v_date,
        'unmatched', jsonb_build_object('query', v_q, 'reason', 'ambiguous', 'matches', v_candidates),
        'flex', gridlife.claude_flex(v_date)
      )
    );
  END IF;

  SELECT ps.is_unlocked
  INTO v_is_unlocked
  FROM gridlife._plan_phase_states(v_sess.plan_id) ps
  WHERE ps.phase_id = v_sess.phase_id;

  IF NOT COALESCE(v_is_unlocked, false) THEN
    RETURN jsonb_strip_nulls(
      jsonb_build_object(
        'date', v_date,
        'unmatched', jsonb_build_object(
          'query', v_q,
          'reason', 'phase_locked',
          'phase', v_sess.phase_title,
          'plan', v_sess.plan_title
        ),
        'flex', gridlife.claude_flex(v_date)
      )
    );
  END IF;

  IF v_date = ctx.today THEN
    v_completed_at := (pg_catalog.now() AT TIME ZONE 'UTC')::timestamp(3);
  ELSE
    v_completed_at := (((v_date::timestamp + interval '12 hours') AT TIME ZONE ctx.timezone) AT TIME ZONE 'UTC')::timestamp(3);
  END IF;

  v_final_notes := COALESCE(v_notes, v_sess."notes");

  UPDATE gridlife."StudySession"
  SET "completedAt" = v_completed_at,
      "notes" = v_final_notes
  WHERE "id" = v_sess."id";

  -- Abandon any open in_progress attempt and record a minimal finished attempt
  UPDATE gridlife."StudySessionAttempt"
  SET "status" = 'abandoned',
      "finishedAt" = v_completed_at
  WHERE "sessionId" = v_sess."id"
    AND "status" = 'in_progress';

  v_attempt_id := gen_random_uuid()::text;
  INSERT INTO gridlife."StudySessionAttempt" (
    "id",
    "sessionId",
    "startedAt",
    "finishedAt",
    "status",
    "stepState",
    "reflection"
  ) VALUES (
    v_attempt_id,
    v_sess."id",
    v_completed_at,
    v_completed_at,
    'finished',
    '[]'::jsonb,
    v_final_notes
  );

  IF v_sess.linked_habit_id IS NOT NULL THEN
    SELECT h."id", h."name", h."targetCount"
    INTO v_habit
    FROM gridlife."Habit" h
    WHERE h."id" = v_sess.linked_habit_id
      AND h."userId" = ctx.user_id
      AND h."archivedAt" IS NULL;

    IF FOUND THEN
      INSERT INTO gridlife."HabitLog" ("id", "habitId", "completedDate", "count")
      VALUES (gen_random_uuid()::text, v_habit."id", v_date, v_habit."targetCount")
      ON CONFLICT ("habitId", "completedDate") DO UPDATE
      SET "count" = GREATEST(gridlife."HabitLog"."count", EXCLUDED."count");

      UPDATE gridlife."Task" t
      SET "status" = 'done',
          "completedAt" = COALESCE(t."completedAt", (pg_catalog.now() AT TIME ZONE 'UTC')::timestamp(3))
      WHERE t."habitId" = v_habit."id" AND t."date" = v_date;

      v_habit_done := v_habit."name";
    END IF;
  END IF;

  SELECT jsonb_build_object(
    'id8', LEFT(ss."id", 8),
    'title', ss."title",
    'kind', ss."kind"
  )
  INTO v_next_sess
  FROM gridlife._plan_phase_states(v_sess.plan_id) ps
  JOIN gridlife."StudySession" ss ON ss."phaseId" = ps.phase_id
  WHERE ps.is_unlocked = true
    AND ps.is_complete = false
    AND ss."completedAt" IS NULL
  ORDER BY ps.phase_order ASC, ss."order" ASC, ss."createdAt" ASC
  LIMIT 1;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'session', jsonb_build_object(
        'id8', LEFT(v_sess."id", 8),
        'title', v_sess."title",
        'kind', v_sess."kind",
        'phase', v_sess.phase_title,
        'plan', v_sess.plan_title,
        'notes', v_final_notes,
        'attempt_id8', LEFT(v_attempt_id, 8)
      ),
      'habit_done', v_habit_done,
      'next_session', v_next_sess,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ============================================================================
-- Security: Keep gridlife isolated from Supabase Data API (anon / authenticated)
-- ============================================================================

REVOKE USAGE ON SCHEMA gridlife FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA gridlife FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA gridlife REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $$
DECLARE
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE USAGE ON SCHEMA gridlife FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL TABLES IN SCHEMA gridlife FROM %I', r);
      EXECUTE format('REVOKE ALL ON ALL SEQUENCES IN SCHEMA gridlife FROM %I', r);
      EXECUTE format('REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA gridlife FROM %I', r);
    END IF;
  END LOOP;
END
$$;
