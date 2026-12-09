-- CreateTable
CREATE TABLE "StudyPlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "goal" TEXT NOT NULL DEFAULT '',
    "targetDate" DATE,
    "color" TEXT NOT NULL DEFAULT '#00ffff',
    "icon" TEXT NOT NULL DEFAULT 'graduation-cap',
    "archivedAt" TIMESTAMP(3),
    "linkedHabitId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudyPhase" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "endsWithCheckpoint" BOOLEAN NOT NULL DEFAULT false,
    "checkpointPassedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudyPhase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudySession" (
    "id" TEXT NOT NULL,
    "phaseId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "kind" TEXT NOT NULL,
    "completedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deck" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "planId" TEXT,
    "newPerDay" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Deck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Card" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "front" TEXT NOT NULL,
    "back" TEXT NOT NULL,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "due" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "stability" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "difficulty" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "elapsed_days" INTEGER NOT NULL DEFAULT 0,
    "scheduled_days" INTEGER NOT NULL DEFAULT 0,
    "learning_steps" INTEGER NOT NULL DEFAULT 0,
    "reps" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "state" INTEGER NOT NULL DEFAULT 0,
    "last_review" TIMESTAMP(3),
    "suspended" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Card_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReviewLog" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" INTEGER NOT NULL,
    "due" TIMESTAMP(3) NOT NULL,
    "stability" DOUBLE PRECISION NOT NULL,
    "difficulty" DOUBLE PRECISION NOT NULL,
    "elapsed_days" INTEGER NOT NULL,
    "last_elapsed_days" INTEGER NOT NULL,
    "scheduled_days" INTEGER NOT NULL,
    "learning_steps" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReviewLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StudyPlan_userId_archivedAt_idx" ON "StudyPlan"("userId", "archivedAt");

-- CreateIndex
CREATE INDEX "StudyPhase_planId_order_idx" ON "StudyPhase"("planId", "order");

-- CreateIndex
CREATE INDEX "StudySession_phaseId_order_idx" ON "StudySession"("phaseId", "order");

-- CreateIndex
CREATE INDEX "StudySession_completedAt_idx" ON "StudySession"("completedAt");

-- CreateIndex
CREATE INDEX "Deck_userId_idx" ON "Deck"("userId");

-- CreateIndex
CREATE INDEX "Deck_planId_idx" ON "Deck"("planId");

-- CreateIndex
CREATE INDEX "Card_deckId_suspended_state_due_idx" ON "Card"("deckId", "suspended", "state", "due");

-- CreateIndex
CREATE INDEX "ReviewLog_cardId_reviewedAt_idx" ON "ReviewLog"("cardId", "reviewedAt");

-- CreateIndex
CREATE INDEX "ReviewLog_reviewedAt_idx" ON "ReviewLog"("reviewedAt");

-- AddForeignKey
ALTER TABLE "StudyPlan" ADD CONSTRAINT "StudyPlan_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyPlan" ADD CONSTRAINT "StudyPlan_linkedHabitId_fkey" FOREIGN KEY ("linkedHabitId") REFERENCES "Habit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudyPhase" ADD CONSTRAINT "StudyPhase_planId_fkey" FOREIGN KEY ("planId") REFERENCES "StudyPlan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudySession" ADD CONSTRAINT "StudySession_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "StudyPhase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_planId_fkey" FOREIGN KEY ("planId") REFERENCES "StudyPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Card" ADD CONSTRAINT "Card_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "Deck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReviewLog" ADD CONSTRAINT "ReviewLog_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "Card"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Part 2: Study Progression Helpers & Claude Compact SQL Interface
-- ============================================================================

CREATE OR REPLACE FUNCTION gridlife._study_level(
  p_xp int,
  OUT level int,
  OUT current_level_xp int,
  OUT next_level_xp int
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_xp int := GREATEST(COALESCE(p_xp, 0), 0);
  v_lvl int;
  v_floor_xp int;
BEGIN
  v_lvl := 1 + FLOOR((-7.0 + SQRT(49.0 + (8.0 * v_xp::numeric) / 25.0)) / 2.0)::int;

  WHILE ((25 * v_lvl * (v_lvl + 7)) / 2) <= v_xp LOOP
    v_lvl := v_lvl + 1;
  END LOOP;

  WHILE v_lvl > 1 AND ((25 * (v_lvl - 1) * (v_lvl + 6)) / 2) > v_xp LOOP
    v_lvl := v_lvl - 1;
  END LOOP;

  v_floor_xp := (25 * (v_lvl - 1) * (v_lvl + 6)) / 2;
  level := v_lvl;
  current_level_xp := v_xp - v_floor_xp;
  next_level_xp := 100 + 25 * (v_lvl - 1);
END;
$$;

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
  v_sess_xp int := 0;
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

  SELECT (COUNT(*) * 20)::int
  INTO v_sess_xp
  FROM gridlife."StudySession" ss
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND ss."completedAt" IS NOT NULL
    AND ((ss."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date;

  SELECT (COUNT(*) * 100)::int
  INTO v_cp_xp
  FROM gridlife."StudyPhase" ph
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = p_user_id
    AND ph."endsWithCheckpoint" = true
    AND ph."checkpointPassedAt" IS NOT NULL
    AND ((ph."checkpointPassedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date;

  xp := v_rev_xp + v_sess_xp + v_cp_xp;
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

CREATE OR REPLACE FUNCTION gridlife._deck_counts(
  p_user_id text,
  p_tz text,
  p_date date
)
RETURNS TABLE (
  deck_id text,
  plan_id text,
  reviews_due int,
  new_left int
)
LANGUAGE sql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
  SELECT
    dk."id" AS deck_id,
    dk."planId" AS plan_id,
    COALESCE(cs.reviews_due, 0)::int AS reviews_due,
    LEAST(
      COALESCE(cs.new_available, 0),
      GREATEST(0, dk."newPerDay" - COALESCE(ni.introduced_today, 0))
    )::int AS new_left
  FROM gridlife."Deck" dk
  LEFT JOIN (
    SELECT
      c."deckId",
      COUNT(*) FILTER (
        WHERE c."suspended" = false
          AND c."state" <> 0
          AND ((c."due" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date <= p_date
      )::int AS reviews_due,
      COUNT(*) FILTER (
        WHERE c."suspended" = false
          AND c."state" = 0
      )::int AS new_available
    FROM gridlife."Card" c
    GROUP BY c."deckId"
  ) cs ON cs."deckId" = dk."id"
  LEFT JOIN (
    SELECT
      c."deckId",
      COUNT(DISTINCT rl."cardId")::int AS introduced_today
    FROM gridlife."ReviewLog" rl
    JOIN gridlife."Card" c ON c."id" = rl."cardId"
    WHERE rl."state" = 0
      AND ((rl."reviewedAt" AT TIME ZONE 'UTC') AT TIME ZONE p_tz)::date = p_date
    GROUP BY c."deckId"
  ) ni ON ni."deckId" = dk."id"
  WHERE dk."userId" = p_user_id;
$$;

CREATE OR REPLACE FUNCTION gridlife._plan_phase_states(p_plan_id text)
RETURNS TABLE (
  phase_id text,
  phase_title text,
  phase_order int,
  ends_with_checkpoint boolean,
  checkpoint_passed boolean,
  total_sessions int,
  done_sessions int,
  is_complete boolean,
  is_unlocked boolean
)
LANGUAGE sql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
  WITH base AS (
    SELECT
      ph."id" AS phase_id,
      ph."title" AS phase_title,
      ph."order" AS phase_order,
      ph."createdAt" AS phase_created_at,
      ph."endsWithCheckpoint" AS ends_with_checkpoint,
      (ph."checkpointPassedAt" IS NOT NULL) AS checkpoint_passed,
      COUNT(ss."id")::int AS total_sessions,
      COUNT(ss."id") FILTER (WHERE ss."completedAt" IS NOT NULL)::int AS done_sessions
    FROM gridlife."StudyPhase" ph
    LEFT JOIN gridlife."StudySession" ss ON ss."phaseId" = ph."id"
    WHERE ph."planId" = p_plan_id
    GROUP BY ph."id"
  ),
  with_complete AS (
    SELECT
      b.*,
      (
        (b.total_sessions > 0 OR b.ends_with_checkpoint)
        AND b.done_sessions = b.total_sessions
        AND (NOT b.ends_with_checkpoint OR b.checkpoint_passed)
      ) AS is_complete
    FROM base b
  )
  SELECT
    wc.phase_id,
    wc.phase_title,
    wc.phase_order,
    wc.ends_with_checkpoint,
    wc.checkpoint_passed,
    wc.total_sessions,
    wc.done_sessions,
    wc.is_complete,
    COALESCE(
      BOOL_AND(wc.is_complete) OVER (
        ORDER BY wc.phase_order ASC, wc.phase_created_at ASC
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
      ),
      true
    ) AS is_unlocked
  FROM with_complete wc
  ORDER BY wc.phase_order ASC, wc.phase_created_at ASC;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_study(p_date date default null)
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
      SELECT jsonb_build_object(
        'id8', LEFT(ss."id", 8),
        'title', ss."title",
        'kind', ss."kind"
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
-- Write Function: gridlife.add_cards(deck_title text, cards jsonb)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.add_cards(
  deck_title text,
  cards jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_deck_req text := NULLIF(TRIM(deck_title), '');
  v_deck_id text;
  v_deck_name text;
  v_deck_created boolean := false;
  v_linked_plan_id text;
  v_item jsonb;
  v_front text;
  v_back text;
  v_tags text[];
  v_added int := 0;
  v_skipped int := 0;
  v_skipped_fronts jsonb := '[]'::jsonb;
  v_now_utc timestamp(3) := (pg_catalog.now() AT TIME ZONE 'UTC')::timestamp(3);
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  IF v_deck_req IS NULL THEN
    RAISE EXCEPTION 'deck_title is required';
  END IF;

  IF cards IS NULL OR jsonb_typeof(cards) <> 'array' THEN
    RAISE EXCEPTION 'cards must be a JSON array';
  END IF;

  SELECT dk."id", dk."title"
  INTO v_deck_id, v_deck_name
  FROM gridlife."Deck" dk
  WHERE dk."userId" = ctx.user_id
    AND LOWER(TRIM(dk."title")) = LOWER(v_deck_req)
  ORDER BY dk."createdAt" ASC
  LIMIT 1;

  IF v_deck_id IS NULL THEN
    SELECT pl."id"
    INTO v_linked_plan_id
    FROM gridlife."StudyPlan" pl
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
      AND LOWER(TRIM(pl."title")) = LOWER(v_deck_req)
    ORDER BY pl."createdAt" ASC
    LIMIT 1;

    v_deck_id := gen_random_uuid()::text;
    v_deck_name := v_deck_req;
    v_deck_created := true;

    INSERT INTO gridlife."Deck" ("id", "userId", "title", "planId", "newPerDay")
    VALUES (v_deck_id, ctx.user_id, v_deck_name, v_linked_plan_id, 10);
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(cards) LOOP
    v_front := NULLIF(TRIM(COALESCE(v_item->>'front', '')), '');
    v_back := NULLIF(TRIM(COALESCE(v_item->>'back', '')), '');

    IF v_front IS NULL OR v_back IS NULL THEN
      RAISE EXCEPTION 'Each card requires non-empty front and back';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM gridlife."Card" c
      WHERE c."deckId" = v_deck_id
        AND TRIM(c."front") = v_front
    ) THEN
      v_skipped := v_skipped + 1;
      v_skipped_fronts := v_skipped_fronts || to_jsonb(v_front);
      CONTINUE;
    END IF;

    v_tags := ARRAY[]::text[];
    IF (v_item ? 'tags') THEN
      IF jsonb_typeof(v_item->'tags') = 'array' THEN
        SELECT COALESCE(ARRAY_AGG(t), ARRAY[]::text[])
        INTO v_tags
        FROM (
          SELECT NULLIF(TRIM(val), '') AS t
          FROM jsonb_array_elements_text(v_item->'tags') AS val
        ) sub
        WHERE sub.t IS NOT NULL;
      ELSIF jsonb_typeof(v_item->'tags') = 'string' THEN
        SELECT COALESCE(ARRAY_AGG(t), ARRAY[]::text[])
        INTO v_tags
        FROM (
          SELECT NULLIF(TRIM(tok), '') AS t
          FROM regexp_split_to_table(v_item->>'tags', '[\s,]+') AS tok
        ) sub
        WHERE sub.t IS NOT NULL;
      END IF;
    END IF;

    INSERT INTO gridlife."Card" (
      "id", "deckId", "front", "back", "tags",
      "due", "stability", "difficulty", "elapsed_days", "scheduled_days",
      "learning_steps", "reps", "lapses", "state", "last_review",
      "suspended", "createdAt", "updatedAt"
    ) VALUES (
      gen_random_uuid()::text, v_deck_id, v_front, v_back, v_tags,
      v_now_utc, 0, 0, 0, 0,
      0, 0, 0, 0, NULL,
      false, v_now_utc, v_now_utc
    );

    v_added := v_added + 1;
  END LOOP;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'deck', v_deck_name,
      'deck_created', CASE WHEN v_deck_created THEN true ELSE NULL END,
      'added', v_added,
      'duplicates_skipped', v_skipped,
      'skipped', CASE WHEN v_skipped > 0 THEN v_skipped_fronts ELSE NULL END
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.add_sessions(plan_title text, phase_title text, sessions jsonb)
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

    IF v_title IS NULL THEN
      RAISE EXCEPTION 'Each session requires a title';
    END IF;

    IF v_kind IS NULL OR NOT (v_kind = ANY(v_allowed_kinds)) THEN
      RAISE EXCEPTION 'Invalid session kind "%". Valid kinds: %',
        COALESCE(v_kind, ''), array_to_string(v_allowed_kinds, ', ');
    END IF;

    v_sess_id := gen_random_uuid()::text;

    INSERT INTO gridlife."StudySession" (
      "id", "phaseId", "order", "title", "details", "kind"
    ) VALUES (
      v_sess_id, v_phase_id, v_sess_order, v_title, v_details, v_kind
    );

    v_added := v_added || jsonb_build_array(
      jsonb_build_object(
        'id8', LEFT(v_sess_id, 8),
        'title', v_title,
        'kind', v_kind,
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
-- Write Function: gridlife.complete_session(id_or_text, notes default null, p_date default null)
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
        'notes', v_final_notes
      ),
      'habit_done', v_habit_done,
      'next_session', v_next_sess,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Extend Read Function: gridlife.claude_today(p_date date default null)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_today(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  v_habits jsonb;
  v_tasks jsonb;
  v_checkin jsonb;
  v_tx jsonb;
  v_spending_logged boolean;
  v_has_study boolean;
  v_cards_due int;
  v_next_session_title text;
  v_study jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', h."name",
        'done', COALESCE(hl."count", 0) >= h."targetCount",
        'count', CASE WHEN h."targetCount" > 1 THEN COALESCE(hl."count", 0) ELSE NULL END,
        'target', CASE WHEN h."targetCount" > 1 THEN h."targetCount" ELSE NULL END
      )
      ORDER BY h."sortOrder" ASC, h."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_habits
  FROM gridlife."Habit" h
  LEFT JOIN gridlife."HabitLog" hl
    ON hl."habitId" = h."id" AND hl."completedDate" = v_date
  WHERE h."userId" = ctx.user_id
    AND h."archivedAt" IS NULL
    AND h."trackingEnabled" = true
    AND NOT EXISTS (
      SELECT 1 FROM gridlife."HabitDaySkip" s
      WHERE s."habitId" = h."id" AND s."date" = v_date
    )
    AND (
      gridlife._is_habit_due(
        h."frequency",
        h."scheduleDays",
        v_date,
        ((h."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date
      )
      OR EXISTS (
        SELECT 1 FROM gridlife."Task" mt
        WHERE mt."habitId" = h."id"
          AND mt."date" = v_date
          AND mt."manuallyAdded" = true
      )
    );

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id8', LEFT(t."id", 8),
        'title', t."title",
        'due', t."date",
        'status', t."status",
        'kind', t."kind",
        'area', t."area",
        'overdue', CASE WHEN t."date" < v_date THEN true ELSE NULL END
      )
      ORDER BY (t."date" < v_date) DESC, t."date" ASC, t."sortOrder" ASC, t."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_tasks
  FROM gridlife."Task" t
  WHERE t."userId" = ctx.user_id
    AND t."habitId" IS NULL
    AND t."status" IN ('todo', 'doing')
    AND t."date" <= v_date;

  SELECT
    EXISTS (
      SELECT 1 FROM gridlife."Transaction" tx
      WHERE tx."userId" = ctx.user_id AND tx."date" = v_date
    )
  INTO v_spending_logged;

  SELECT jsonb_build_object(
    'bible_recap_day', c."bibleRecapDay",
    'run_km', CASE WHEN c."runKm" IS NOT NULL THEN ROUND(c."runKm", 2) ELSE NULL END,
    'run_seconds', c."runSeconds",
    'study_session', c."studySession",
    'floor_day', c."floorDay",
    'phone_out', c."phoneOut",
    'notes', c."notes",
    'spending_logged', (v_spending_logged OR COALESCE(c."notes" ILIKE '%no spend%', false))
  )
  INTO v_checkin
  FROM gridlife."DailyCheckin" c
  WHERE c."userId" = ctx.user_id AND c."date" = v_date;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'type', CASE WHEN t."type" <> 'expense' THEN t."type" ELSE NULL END,
        'amount', ROUND(t."amount", 2),
        'category', t."category",
        'wallet', CASE
          WHEN t."type" = 'transfer' THEN COALESCE(fw."name", '?') || ' -> ' || COALESCE(tw."name", '?')
          WHEN t."type" = 'income' THEN tw."name"
          ELSE fw."name"
        END,
        'note', t."note",
        'exclude_flex', CASE WHEN t."excludeFromFlex" THEN true ELSE NULL END
      )
      ORDER BY t."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_tx
  FROM gridlife."Transaction" t
  LEFT JOIN gridlife."Wallet" fw ON fw."id" = t."fromWalletId"
  LEFT JOIN gridlife."Wallet" tw ON tw."id" = t."toWalletId"
  WHERE t."userId" = ctx.user_id AND t."date" = v_date;

  SELECT
    (
      EXISTS (SELECT 1 FROM gridlife."StudyPlan" pl WHERE pl."userId" = ctx.user_id AND pl."archivedAt" IS NULL)
      OR EXISTS (SELECT 1 FROM gridlife."Deck" dk WHERE dk."userId" = ctx.user_id)
    )
  INTO v_has_study;

  IF v_has_study THEN
    SELECT COALESCE(SUM(dc.reviews_due + dc.new_left), 0)::int
    INTO v_cards_due
    FROM gridlife._deck_counts(ctx.user_id, ctx.timezone, v_date) dc;

    SELECT ss."title"
    INTO v_next_session_title
    FROM gridlife."StudyPlan" pl
    CROSS JOIN LATERAL gridlife._plan_phase_states(pl."id") ps
    JOIN gridlife."StudySession" ss ON ss."phaseId" = ps.phase_id
    WHERE pl."userId" = ctx.user_id
      AND pl."archivedAt" IS NULL
      AND ps.is_unlocked = true
      AND ps.is_complete = false
      AND ss."completedAt" IS NULL
    ORDER BY pl."createdAt" ASC, ps.phase_order ASC, ss."order" ASC, ss."createdAt" ASC
    LIMIT 1;

    v_study := jsonb_build_object(
      'cards_due', v_cards_due,
      'next_session', v_next_session_title
    );
  END IF;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'habits', v_habits,
      'tasks', v_tasks,
      'checkin', v_checkin,
      'tx', v_tx,
      'study', v_study,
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
