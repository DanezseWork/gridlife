-- ============================================================================
-- Part 1: Pre-Drop Safety Assertions (abort transaction if any legacy value
--         has not been migrated into DailyCheckin.values / UserSettings)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "DailyCheckin" c
    WHERE c."bibleRecapDay" IS NOT NULL
      AND (
        c."values" IS NULL
        OR jsonb_typeof(c."values") IS DISTINCT FROM 'object'
        OR NOT (c."values" ? 'bible_recap_day')
        OR jsonb_typeof(c."values"->'bible_recap_day') IS DISTINCT FROM 'number'
        OR (c."values"->>'bible_recap_day')::numeric IS DISTINCT FROM c."bibleRecapDay"::numeric
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated DailyCheckin.bibleRecapDay value is missing from DailyCheckin.values. Apply 20261210002810_public_self_host_expand first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "DailyCheckin" c
    WHERE c."runKm" IS NOT NULL
      AND (
        c."values" IS NULL
        OR jsonb_typeof(c."values") IS DISTINCT FROM 'object'
        OR NOT (c."values" ? 'run_km')
        OR jsonb_typeof(c."values"->'run_km') IS DISTINCT FROM 'number'
        OR ROUND((c."values"->>'run_km')::numeric, 2) IS DISTINCT FROM c."runKm"
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated DailyCheckin.runKm value is missing from DailyCheckin.values. Apply 20261210002810_public_self_host_expand first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "DailyCheckin" c
    WHERE c."runSeconds" IS NOT NULL
      AND (
        c."values" IS NULL
        OR jsonb_typeof(c."values") IS DISTINCT FROM 'object'
        OR NOT (c."values" ? 'run_seconds')
        OR jsonb_typeof(c."values"->'run_seconds') IS DISTINCT FROM 'number'
        OR (c."values"->>'run_seconds')::numeric IS DISTINCT FROM c."runSeconds"::numeric
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated DailyCheckin.runSeconds value is missing from DailyCheckin.values. Apply 20261210002810_public_self_host_expand first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "DailyCheckin" c
    WHERE c."studySession" IS NOT NULL
      AND TRIM(c."studySession") <> ''
      AND (
        c."values" IS NULL
        OR jsonb_typeof(c."values") IS DISTINCT FROM 'object'
        OR NOT (c."values" ? 'study_session')
        OR jsonb_typeof(c."values"->'study_session') IS DISTINCT FROM 'string'
        OR NULLIF(TRIM(c."values"->>'study_session'), '') IS DISTINCT FROM TRIM(c."studySession")
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated DailyCheckin.studySession value is missing from DailyCheckin.values. Apply 20261210002810_public_self_host_expand first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "DailyCheckin" c
    WHERE c."phoneOut" = true
      AND (
        c."values" IS NULL
        OR jsonb_typeof(c."values") IS DISTINCT FROM 'object'
        OR c."values"->'phone_out' IS DISTINCT FROM 'true'::jsonb
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated DailyCheckin.phoneOut=true value is missing from DailyCheckin.values. Apply 20261210002810_public_self_host_expand first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "UserSettings" s
    WHERE s."flexTargetPerHalf" IS NOT NULL
      AND (
        s."budgetTarget" IS NULL
        OR s."budgetTarget" IS DISTINCT FROM s."flexTargetPerHalf"
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated UserSettings.flexTargetPerHalf value is missing from UserSettings.budgetTarget. Apply 20261210002810_public_self_host_expand first.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "UserSettings" s
    WHERE s."paydays" IS NOT NULL
      AND jsonb_typeof(s."paydays") IS DISTINCT FROM 'null'
      AND (
        s."periodAnchors" IS NULL
        OR jsonb_typeof(s."periodAnchors") = 'null'
        OR (s."budgetPeriod" = 'semi_monthly' AND s."periodAnchors" IS DISTINCT FROM s."paydays")
        OR (
          s."paydays" IS DISTINCT FROM '[15, "last"]'::jsonb
          AND s."budgetPeriod" = 'monthly'
          AND s."periodAnchors" = '[1]'::jsonb
        )
      )
  ) THEN
    RAISE EXCEPTION 'Contract migration aborted: unmigrated UserSettings.paydays value is missing from UserSettings.periodAnchors. Apply 20261210002810_public_self_host_expand first.';
  END IF;
END
$$;

-- Archive any auto-backfilled free-text study_session check-in field
-- (finished StudySessionAttempt titles now drive the read-only study badge)
UPDATE "CheckinField"
SET "archivedAt" = COALESCE("archivedAt", CURRENT_TIMESTAMP)
WHERE "key" = 'study_session'
  AND "archivedAt" IS NULL;

-- ============================================================================
-- Part 2: Drop Legacy Columns
-- ============================================================================

-- AlterTable
ALTER TABLE "DailyCheckin" DROP COLUMN "bibleRecapDay",
DROP COLUMN "phoneOut",
DROP COLUMN "runKm",
DROP COLUMN "runSeconds",
DROP COLUMN "studySession";

-- AlterTable
ALTER TABLE "UserSettings" DROP COLUMN "flexTargetPerHalf",
DROP COLUMN "paydays";


-- ============================================================================
-- Part 3: Remove Legacy Helpers & Dual-Write Paths from gridlife.* SQL Functions
-- ============================================================================

DROP FUNCTION IF EXISTS gridlife._backfill_expand_data();
DROP FUNCTION IF EXISTS gridlife._half_month_bounds(date, jsonb);
DROP FUNCTION IF EXISTS gridlife._claude_context();

CREATE OR REPLACE FUNCTION gridlife._claude_context(
  OUT user_id text,
  OUT currency text,
  OUT timezone text,
  OUT today date,
  OUT budget_period text,
  OUT period_anchors jsonb,
  OUT budget_target numeric,
  OUT floor_day_label text,
  OUT savings_floor numeric,
  OUT study_sessions_per_week int,
  OUT default_spend_wallet text
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_count int;
BEGIN
  SELECT COUNT(*)::int INTO v_count FROM gridlife."User";
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly 1 user in gridlife.User, found %', v_count;
  END IF;

  SELECT
    u."id",
    COALESCE(NULLIF(TRIM(s."currency"), ''), 'USD'),
    COALESCE(NULLIF(TRIM(s."timezone"), ''), 'UTC'),
    COALESCE(NULLIF(TRIM(s."budgetPeriod"), ''), 'monthly'),
    COALESCE(s."periodAnchors", '[1]'::jsonb),
    s."budgetTarget",
    COALESCE(NULLIF(TRIM(s."floorDayLabel"), ''), 'Rest day'),
    s."savingsFloor",
    s."studySessionsPerWeek",
    NULLIF(TRIM(s."defaultSpendWallet"), '')
  INTO
    user_id,
    currency,
    timezone,
    budget_period,
    period_anchors,
    budget_target,
    floor_day_label,
    savings_floor,
    study_sessions_per_week,
    default_spend_wallet
  FROM gridlife."User" u
  LEFT JOIN gridlife."UserSettings" s ON s."userId" = u."id";

  today := (pg_catalog.now() AT TIME ZONE timezone)::date;
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_flex(p_date date default null)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_flex(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  bounds record;
  v_spent numeric;
  v_prev_spent numeric;
  v_target numeric;
  v_left numeric;
  v_days_left int;
  v_per_day_left numeric;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  IF ctx.budget_period = 'none' THEN
    RETURN NULL;
  END IF;

  v_date := COALESCE(p_date, ctx.today);
  SELECT * INTO bounds FROM gridlife._budget_period_bounds(v_date, ctx.budget_period, ctx.period_anchors);

  SELECT COALESCE(ROUND(SUM(t."amount"), 2), 0)
  INTO v_spent
  FROM gridlife."Transaction" t
  LEFT JOIN gridlife."Category" cat
    ON cat."userId" = t."userId" AND cat."slug" = t."category"
  WHERE t."userId" = ctx.user_id
    AND t."type" = 'expense'
    AND t."excludeFromFlex" = false
    AND COALESCE(cat."countsTowardBudget", true) = true
    AND t."date" BETWEEN bounds.curr_start AND bounds.curr_end
    AND NOT EXISTS (
      SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
    );

  SELECT COALESCE(ROUND(SUM(t."amount"), 2), 0)
  INTO v_prev_spent
  FROM gridlife."Transaction" t
  LEFT JOIN gridlife."Category" cat
    ON cat."userId" = t."userId" AND cat."slug" = t."category"
  WHERE t."userId" = ctx.user_id
    AND t."type" = 'expense'
    AND t."excludeFromFlex" = false
    AND COALESCE(cat."countsTowardBudget", true) = true
    AND t."date" BETWEEN bounds.prev_start AND bounds.prev_end
    AND NOT EXISTS (
      SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
    );

  v_days_left := (bounds.curr_end - v_date) + 1;

  IF ctx.budget_target IS NOT NULL THEN
    v_target := ROUND(ctx.budget_target, 2);
    v_left := ROUND(v_target - v_spent, 2);
    v_per_day_left := ROUND(GREATEST(v_left, 0) / GREATEST(v_days_left, 1), 2);
  END IF;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'period', bounds.period,
      'start', bounds.curr_start,
      'end', bounds.curr_end,
      'target', v_target,
      'spent', v_spent,
      'left', v_left,
      'days_left', v_days_left,
      'per_day_left', v_per_day_left,
      'prev', jsonb_build_object(
        'start', bounds.prev_start,
        'end', bounds.prev_end,
        'spent', v_prev_spent,
        'target', v_target
      )
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_today(p_date date default null)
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
  v_tx_exists boolean;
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
  INTO v_tx_exists;

  SELECT jsonb_build_object(
    'values', COALESCE(c."values", '{}'::jsonb),
    'floor_day', c."floorDay",
    'no_spend', c."noSpend",
    'notes', c."notes",
    'spending_logged', (v_tx_exists OR COALESCE(c."noSpend", false))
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

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_payday(p_date date default null)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_payday(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  v_flex jsonb;
  v_habit_study_done int;
  v_attempt_study_done int;
  v_study_done int;
  v_study_target int;
  v_latest_study text;
  v_overdue jsonb;
  v_bills_items jsonb;
  v_bills_total numeric;
  v_wallets jsonb;
  v_is_last_day boolean;
  v_month_start date;
  v_month_by_cat jsonb;
  v_next_month_start date;
  v_next_month_end date;
  v_next_month_bills numeric;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);
  v_flex := gridlife.claude_flex(v_date);

  SELECT COUNT(*)::int
  INTO v_habit_study_done
  FROM gridlife."HabitLog" hl
  JOIN gridlife."Habit" h ON h."id" = hl."habitId"
  WHERE h."userId" = ctx.user_id
    AND h."archivedAt" IS NULL
    AND (
      h."name" ILIKE '%study%'
      OR EXISTS (
        SELECT 1 FROM gridlife."StudyPlan" pl
        WHERE pl."userId" = ctx.user_id
          AND pl."linkedHabitId" = h."id"
      )
    )
    AND hl."completedDate" BETWEEN (v_date - 13) AND v_date
    AND hl."count" >= h."targetCount";

  SELECT COUNT(*)::int
  INTO v_attempt_study_done
  FROM gridlife."StudySessionAttempt" a
  JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = ctx.user_id
    AND a."status" = 'finished'
    AND a."finishedAt" IS NOT NULL
    AND ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date
        BETWEEN (v_date - 13) AND v_date;

  v_study_done := GREATEST(v_habit_study_done, v_attempt_study_done);

  IF ctx.study_sessions_per_week IS NOT NULL THEN
    v_study_target := ctx.study_sessions_per_week * 2;
  END IF;

  SELECT ss."title"
  INTO v_latest_study
  FROM gridlife."StudySessionAttempt" a
  JOIN gridlife."StudySession" ss ON ss."id" = a."sessionId"
  JOIN gridlife."StudyPhase" ph ON ph."id" = ss."phaseId"
  JOIN gridlife."StudyPlan" pl ON pl."id" = ph."planId"
  WHERE pl."userId" = ctx.user_id
    AND a."status" = 'finished'
    AND a."finishedAt" IS NOT NULL
    AND ((a."finishedAt" AT TIME ZONE 'UTC') AT TIME ZONE ctx.timezone)::date <= v_date
  ORDER BY a."finishedAt" DESC
  LIMIT 1;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id8', LEFT(t."id", 8),
        'title', t."title",
        'due', t."date",
        'status', t."status",
        'kind', t."kind",
        'area', t."area"
      )
      ORDER BY t."date" ASC, t."sortOrder" ASC, t."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_overdue
  FROM gridlife."Task" t
  WHERE t."userId" = ctx.user_id
    AND t."habitId" IS NULL
    AND t."status" IN ('todo', 'doing')
    AND t."date" < v_date;

  SELECT
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'due', b.due_date,
          'amount', ROUND(b.amount, 2),
          'note', b.note,
          'wallet', b.wallet_name
        )
        ORDER BY b.due_date ASC
      ),
      '[]'::jsonb
    ),
    COALESCE(ROUND(SUM(b.amount), 2), 0)
  INTO v_bills_items, v_bills_total
  FROM gridlife._planned_bill_occurrences(ctx.user_id, v_date, v_date, v_date + 14, true) b;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', w."name",
        'currency', w."currency",
        'balance', ROUND(COALESCE(inc.total, 0) - COALESCE(outg.total, 0), 2)
      )
      ORDER BY w."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_wallets
  FROM gridlife."Wallet" w
  LEFT JOIN (
    SELECT t."toWalletId" AS wid, SUM(t."amount") AS total
    FROM gridlife."Transaction" t
    WHERE t."userId" = ctx.user_id AND t."toWalletId" IS NOT NULL
    GROUP BY t."toWalletId"
  ) inc ON inc.wid = w."id"
  LEFT JOIN (
    SELECT t."fromWalletId" AS wid, SUM(t."amount") AS total
    FROM gridlife."Transaction" t
    WHERE t."userId" = ctx.user_id AND t."fromWalletId" IS NOT NULL
    GROUP BY t."fromWalletId"
  ) outg ON outg.wid = w."id"
  WHERE w."userId" = ctx.user_id;

  v_is_last_day := (v_date = (date_trunc('month', v_date) + interval '1 month - 1 day')::date);

  IF v_is_last_day THEN
    v_month_start := date_trunc('month', v_date)::date;

    SELECT COALESCE(jsonb_object_agg(cat, total), '{}'::jsonb)
    INTO v_month_by_cat
    FROM (
      SELECT
        COALESCE(NULLIF(t."category", ''), 'other') AS cat,
        ROUND(SUM(t."amount"), 2) AS total
      FROM gridlife."Transaction" t
      WHERE t."userId" = ctx.user_id
        AND t."type" = 'expense'
        AND t."date" BETWEEN v_month_start AND v_date
      GROUP BY COALESCE(NULLIF(t."category", ''), 'other')
      ORDER BY total DESC, cat ASC
    ) s;

    v_next_month_start := v_date + 1;
    v_next_month_end := (date_trunc('month', v_next_month_start) + interval '1 month - 1 day')::date;

    SELECT COALESCE(ROUND(SUM(b.amount), 2), 0)
    INTO v_next_month_bills
    FROM gridlife._planned_bill_occurrences(
      ctx.user_id,
      v_date,
      v_next_month_start,
      v_next_month_end,
      false
    ) b;
  END IF;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'prev_flex', CASE WHEN v_flex IS NOT NULL THEN v_flex->'prev' ELSE NULL END,
      'study', jsonb_build_object(
        'done', v_study_done,
        'target', v_study_target,
        'latest_session', v_latest_study
      ),
      'overdue_tasks', v_overdue,
      'upcoming_bills', jsonb_build_object(
        'items', v_bills_items,
        'total', v_bills_total
      ),
      'wallets', v_wallets,
      'savings_floor', CASE WHEN ctx.savings_floor IS NOT NULL THEN ROUND(ctx.savings_floor, 2) ELSE NULL END,
      'month_spend_by_category', v_month_by_cat,
      'next_month_bills_total', v_next_month_bills
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.checkin(p jsonb, p_date date default null)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.checkin(
  p jsonb,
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
  v_payload jsonb := COALESCE(p, '{}'::jsonb);
  v_reserved_keys text[] := ARRAY[
    'fields', 'floor_day', 'floorDay', 'no_spend', 'noSpend',
    'notes', 'habits', 'done', 'spend'
  ];

  v_raw_key text;
  v_lookup_key text;
  v_field record;
  v_validated jsonb;
  v_staged_values jsonb := '{}'::jsonb;
  v_staged_keys text[] := ARRAY[]::text[];
  v_unknown_fields jsonb := '[]'::jsonb;

  v_has_floor boolean;
  v_has_no_spend boolean;
  v_has_notes boolean;
  v_floor boolean;
  v_no_spend boolean;
  v_notes text;

  v_existing record;
  v_merged_values jsonb;
  v_k text;
  v_checkin_saved boolean := false;

  v_q text;
  v_exact_cnt int;
  v_prefix_cnt int;
  v_habit record;
  v_habits_done jsonb := '[]'::jsonb;
  v_unmatched_habits jsonb := '[]'::jsonb;
  v_candidates jsonb;

  v_match_cnt int;
  v_task record;
  v_tasks_done jsonb := '[]'::jsonb;
  v_unmatched_tasks jsonb := '[]'::jsonb;

  v_spend_res jsonb;
  v_unmatched jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  IF jsonb_typeof(v_payload) <> 'object' THEN
    RAISE EXCEPTION 'checkin payload must be a JSON object';
  END IF;

  -- 1a. Top-level keys matching any active CheckinField key
  FOR v_raw_key IN SELECT jsonb_object_keys(v_payload) LOOP
    IF v_raw_key = ANY(v_reserved_keys) THEN
      CONTINUE;
    END IF;

    v_lookup_key := LOWER(TRIM(v_raw_key));

    SELECT f."key", f."type", f."min", f."max"
    INTO v_field
    FROM gridlife."CheckinField" f
    WHERE f."userId" = ctx.user_id
      AND f."archivedAt" IS NULL
      AND (f."key" = v_raw_key OR f."key" = v_lookup_key)
    LIMIT 1;

    IF NOT FOUND THEN
      v_unknown_fields := v_unknown_fields || to_jsonb(v_raw_key);
      CONTINUE;
    END IF;

    v_validated := gridlife._validate_checkin_value(
      v_field."key", v_field."type", v_field."min", v_field."max", v_payload->v_raw_key
    );
    v_staged_values := jsonb_set(
      v_staged_values,
      ARRAY[v_field."key"],
      COALESCE(v_validated, 'null'::jsonb),
      true
    );
    IF NOT (v_field."key" = ANY(v_staged_keys)) THEN
      v_staged_keys := array_append(v_staged_keys, v_field."key");
    END IF;
  END LOOP;

  -- 1b. Explicit fields: { key: value } map
  IF (v_payload ? 'fields') AND jsonb_typeof(v_payload->'fields') <> 'null' THEN
    IF jsonb_typeof(v_payload->'fields') <> 'object' THEN
      RAISE EXCEPTION 'checkin.fields must be a JSON object';
    END IF;

    FOR v_raw_key IN SELECT jsonb_object_keys(v_payload->'fields') LOOP
      v_lookup_key := LOWER(TRIM(v_raw_key));

      SELECT f."key", f."type", f."min", f."max"
      INTO v_field
      FROM gridlife."CheckinField" f
      WHERE f."userId" = ctx.user_id
        AND f."archivedAt" IS NULL
        AND (f."key" = v_raw_key OR f."key" = v_lookup_key)
      LIMIT 1;

      IF NOT FOUND THEN
        IF NOT (v_unknown_fields ? v_raw_key) THEN
          v_unknown_fields := v_unknown_fields || to_jsonb(v_raw_key);
        END IF;
        CONTINUE;
      END IF;

      v_validated := gridlife._validate_checkin_value(
        v_field."key", v_field."type", v_field."min", v_field."max", (v_payload->'fields')->v_raw_key
      );
      v_staged_values := jsonb_set(
        v_staged_values,
        ARRAY[v_field."key"],
        COALESCE(v_validated, 'null'::jsonb),
        true
      );
      IF NOT (v_field."key" = ANY(v_staged_keys)) THEN
        v_staged_keys := array_append(v_staged_keys, v_field."key");
      END IF;
    END LOOP;
  END IF;

  v_has_floor := (v_payload ? 'floor_day') OR (v_payload ? 'floorDay');
  v_has_no_spend := (v_payload ? 'no_spend') OR (v_payload ? 'noSpend');
  v_has_notes := (v_payload ? 'notes');

  IF COALESCE(array_length(v_staged_keys, 1), 0) > 0 OR v_has_floor OR v_has_no_spend OR v_has_notes THEN
    SELECT *
    INTO v_existing
    FROM gridlife."DailyCheckin" c
    WHERE c."userId" = ctx.user_id AND c."date" = v_date;

    IF FOUND THEN
      v_merged_values := COALESCE(v_existing."values", '{}'::jsonb);
    ELSE
      v_merged_values := '{}'::jsonb;
    END IF;

    FOREACH v_k IN ARRAY v_staged_keys LOOP
      IF jsonb_typeof(v_staged_values->v_k) = 'null' THEN
        v_merged_values := v_merged_values - v_k;
      ELSE
        v_merged_values := jsonb_set(v_merged_values, ARRAY[v_k], v_staged_values->v_k, true);
      END IF;
    END LOOP;

    v_floor := COALESCE((v_payload->>'floor_day')::boolean, (v_payload->>'floorDay')::boolean, false);
    v_no_spend := COALESCE((v_payload->>'no_spend')::boolean, (v_payload->>'noSpend')::boolean, false);
    v_notes := NULLIF(TRIM(v_payload->>'notes'), '');

    INSERT INTO gridlife."DailyCheckin" (
      "id", "userId", "date", "values", "noSpend",
      "floorDay", "notes", "updatedAt"
    ) VALUES (
      gen_random_uuid()::text,
      ctx.user_id,
      v_date,
      v_merged_values,
      CASE WHEN v_has_no_spend THEN COALESCE(v_no_spend, false) ELSE false END,
      CASE WHEN v_has_floor THEN COALESCE(v_floor, false) ELSE false END,
      v_notes,
      CURRENT_TIMESTAMP
    )
    ON CONFLICT ("userId", "date") DO UPDATE SET
      "values"    = EXCLUDED."values",
      "noSpend"   = CASE WHEN v_has_no_spend THEN COALESCE(v_no_spend, false) ELSE gridlife."DailyCheckin"."noSpend" END,
      "floorDay"  = CASE WHEN v_has_floor THEN COALESCE(v_floor, false) ELSE gridlife."DailyCheckin"."floorDay" END,
      "notes"     = CASE WHEN v_has_notes THEN v_notes ELSE gridlife."DailyCheckin"."notes" END,
      "updatedAt" = CURRENT_TIMESTAMP;

    v_checkin_saved := true;
  END IF;

  -- 2. Habits: case-insensitive unique prefix match, log up to targetCount
  IF (v_payload ? 'habits') AND jsonb_typeof(v_payload->'habits') = 'array' THEN
    FOR v_q IN SELECT TRIM(val) FROM jsonb_array_elements_text(v_payload->'habits') AS val LOOP
      IF v_q = '' THEN
        v_unmatched_habits := v_unmatched_habits || jsonb_build_array(
          jsonb_build_object('query', v_q, 'reason', 'not_found')
        );
        CONTINUE;
      END IF;

      SELECT COUNT(*)::int
      INTO v_exact_cnt
      FROM gridlife."Habit" h
      WHERE h."userId" = ctx.user_id
        AND h."archivedAt" IS NULL
        AND h."trackingEnabled" = true
        AND LOWER(h."name") = LOWER(v_q);

      IF v_exact_cnt = 1 THEN
        SELECT h."id", h."name", h."targetCount"
        INTO v_habit
        FROM gridlife."Habit" h
        WHERE h."userId" = ctx.user_id
          AND h."archivedAt" IS NULL
          AND h."trackingEnabled" = true
          AND LOWER(h."name") = LOWER(v_q);
        v_prefix_cnt := 1;
      ELSE
        SELECT COUNT(*)::int
        INTO v_prefix_cnt
        FROM gridlife."Habit" h
        WHERE h."userId" = ctx.user_id
          AND h."archivedAt" IS NULL
          AND h."trackingEnabled" = true
          AND starts_with(LOWER(h."name"), LOWER(v_q));

        IF v_prefix_cnt = 1 THEN
          SELECT h."id", h."name", h."targetCount"
          INTO v_habit
          FROM gridlife."Habit" h
          WHERE h."userId" = ctx.user_id
            AND h."archivedAt" IS NULL
            AND h."trackingEnabled" = true
            AND starts_with(LOWER(h."name"), LOWER(v_q));
        END IF;
      END IF;

      IF v_prefix_cnt = 1 THEN
        INSERT INTO gridlife."HabitLog" ("id", "habitId", "completedDate", "count")
        VALUES (gen_random_uuid()::text, v_habit.id, v_date, v_habit."targetCount")
        ON CONFLICT ("habitId", "completedDate") DO UPDATE
        SET "count" = GREATEST(gridlife."HabitLog"."count", EXCLUDED."count");

        UPDATE gridlife."Task" t
        SET "status" = 'done',
            "completedAt" = COALESCE(t."completedAt", CURRENT_TIMESTAMP)
        WHERE t."habitId" = v_habit.id AND t."date" = v_date;

        v_habits_done := v_habits_done || to_jsonb(v_habit.name);
      ELSIF v_prefix_cnt = 0 THEN
        v_unmatched_habits := v_unmatched_habits || jsonb_build_array(
          jsonb_build_object('query', v_q, 'reason', 'not_found')
        );
      ELSE
        SELECT jsonb_agg(h."name" ORDER BY h."sortOrder" ASC, h."name" ASC)
        INTO v_candidates
        FROM gridlife."Habit" h
        WHERE h."userId" = ctx.user_id
          AND h."archivedAt" IS NULL
          AND h."trackingEnabled" = true
          AND starts_with(LOWER(h."name"), LOWER(v_q));

        v_unmatched_habits := v_unmatched_habits || jsonb_build_array(
          jsonb_build_object('query', v_q, 'reason', 'ambiguous', 'matches', v_candidates)
        );
      END IF;
    END LOOP;
  END IF;

  -- 3. Done tasks: unique match by id8 or case-insensitive title substring
  IF (v_payload ? 'done') AND jsonb_typeof(v_payload->'done') = 'array' THEN
    FOR v_q IN SELECT TRIM(val) FROM jsonb_array_elements_text(v_payload->'done') AS val LOOP
      IF v_q = '' THEN
        v_unmatched_tasks := v_unmatched_tasks || jsonb_build_array(
          jsonb_build_object('query', v_q, 'reason', 'not_found')
        );
        CONTINUE;
      END IF;

      SELECT COUNT(*)::int
      INTO v_match_cnt
      FROM gridlife."Task" t
      WHERE t."userId" = ctx.user_id
        AND t."habitId" IS NULL
        AND t."status" IN ('todo', 'doing')
        AND (
          LOWER(LEFT(t."id", 8)) = LOWER(v_q)
          OR strpos(LOWER(t."title"), LOWER(v_q)) > 0
        );

      IF v_match_cnt = 1 THEN
        SELECT t."id", t."title"
        INTO v_task
        FROM gridlife."Task" t
        WHERE t."userId" = ctx.user_id
          AND t."habitId" IS NULL
          AND t."status" IN ('todo', 'doing')
          AND (
            LOWER(LEFT(t."id", 8)) = LOWER(v_q)
            OR strpos(LOWER(t."title"), LOWER(v_q)) > 0
          );

        UPDATE gridlife."Task" t
        SET "status" = 'done',
            "completedAt" = COALESCE(t."completedAt", CURRENT_TIMESTAMP)
        WHERE t."id" = v_task.id;

        v_tasks_done := v_tasks_done || jsonb_build_array(
          jsonb_build_object('id8', LEFT(v_task.id, 8), 'title', v_task.title)
        );
      ELSIF v_match_cnt = 0 THEN
        v_unmatched_tasks := v_unmatched_tasks || jsonb_build_array(
          jsonb_build_object('query', v_q, 'reason', 'not_found')
        );
      ELSE
        SELECT jsonb_agg(
          jsonb_build_object('id8', LEFT(t."id", 8), 'title', t."title", 'due', t."date")
          ORDER BY t."date" ASC, t."sortOrder" ASC
        )
        INTO v_candidates
        FROM gridlife."Task" t
        WHERE t."userId" = ctx.user_id
          AND t."habitId" IS NULL
          AND t."status" IN ('todo', 'doing')
          AND (
            LOWER(LEFT(t."id", 8)) = LOWER(v_q)
            OR strpos(LOWER(t."title"), LOWER(v_q)) > 0
          );

        v_unmatched_tasks := v_unmatched_tasks || jsonb_build_array(
          jsonb_build_object('query', v_q, 'reason', 'ambiguous', 'matches', v_candidates)
        );
      END IF;
    END LOOP;
  END IF;

  -- 4. Spend items: reuse log_spend
  IF (v_payload ? 'spend') AND jsonb_typeof(v_payload->'spend') = 'array' AND jsonb_array_length(v_payload->'spend') > 0 THEN
    v_spend_res := gridlife.log_spend(v_payload->'spend', v_date);
  END IF;

  IF jsonb_array_length(v_unknown_fields) > 0
     OR jsonb_array_length(v_unmatched_habits) > 0
     OR jsonb_array_length(v_unmatched_tasks) > 0 THEN
    v_unmatched := jsonb_build_object(
      'fields', CASE WHEN jsonb_array_length(v_unknown_fields) > 0 THEN v_unknown_fields ELSE NULL END,
      'habits', CASE WHEN jsonb_array_length(v_unmatched_habits) > 0 THEN v_unmatched_habits ELSE NULL END,
      'tasks', CASE WHEN jsonb_array_length(v_unmatched_tasks) > 0 THEN v_unmatched_tasks ELSE NULL END
    );
  END IF;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'checkin_saved', CASE WHEN v_checkin_saved THEN true ELSE NULL END,
      'habits_done', CASE WHEN jsonb_array_length(v_habits_done) > 0 THEN v_habits_done ELSE NULL END,
      'tasks_done', CASE WHEN jsonb_array_length(v_tasks_done) > 0 THEN v_tasks_done ELSE NULL END,
      'spend', CASE
        WHEN v_spend_res IS NOT NULL THEN jsonb_build_object(
          'logged', v_spend_res->'logged',
          'total', v_spend_res->'total'
        )
        ELSE NULL
      END,
      'unmatched', v_unmatched,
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
