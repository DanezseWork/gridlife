-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "area" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'task',
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'todo';

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'other',
ADD COLUMN     "excludeFromFlex" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "UserSettings" ADD COLUMN     "defaultSpendWallet" TEXT,
ADD COLUMN     "flexTargetPerHalf" DECIMAL(12,2),
ADD COLUMN     "paydays" JSONB NOT NULL DEFAULT '[15, "last"]',
ADD COLUMN     "savingsFloor" DECIMAL(12,2),
ADD COLUMN     "studySessionsPerWeek" INTEGER,
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'UTC';

-- CreateTable
CREATE TABLE "DailyCheckin" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "bibleRecapDay" INTEGER,
    "runKm" DECIMAL(6,2),
    "runSeconds" INTEGER,
    "studySession" TEXT,
    "floorDay" BOOLEAN NOT NULL DEFAULT false,
    "phoneOut" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyCheckin_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyCheckin_userId_date_idx" ON "DailyCheckin"("userId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "DailyCheckin_userId_date_key" ON "DailyCheckin"("userId", "date");

-- CreateIndex
CREATE INDEX "Task_userId_status_date_idx" ON "Task"("userId", "status", "date");

-- AddForeignKey
ALTER TABLE "DailyCheckin" ADD CONSTRAINT "DailyCheckin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Data Backfills
-- ============================================================================

UPDATE "Task" SET "status" = 'done' WHERE "completedAt" IS NOT NULL;
UPDATE "Task" SET "status" = 'todo' WHERE "completedAt" IS NULL;

UPDATE "Transaction" SET "category" = 'income' WHERE "type" = 'income';
UPDATE "Transaction" t
SET "category" = 'bills'
WHERE t."type" = 'expense'
  AND EXISTS (
    SELECT 1 FROM "PlannedOccurrence" po WHERE po."transactionId" = t."id"
  );

-- ============================================================================
-- Part 2: Claude Compact SQL Interface (gridlife schema only)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS gridlife;

CREATE OR REPLACE FUNCTION gridlife._claude_context(
  OUT user_id text,
  OUT timezone text,
  OUT today date,
  OUT flex_target numeric,
  OUT paydays jsonb,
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
    COALESCE(NULLIF(TRIM(s."timezone"), ''), 'UTC'),
    s."flexTargetPerHalf",
    COALESCE(s."paydays", '[15, "last"]'::jsonb),
    s."savingsFloor",
    s."studySessionsPerWeek",
    NULLIF(TRIM(s."defaultSpendWallet"), '')
  INTO
    user_id,
    timezone,
    flex_target,
    paydays,
    savings_floor,
    study_sessions_per_week,
    default_spend_wallet
  FROM gridlife."User" u
  LEFT JOIN gridlife."UserSettings" s ON s."userId" = u."id";

  today := (pg_catalog.now() AT TIME ZONE timezone)::date;
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._half_month_bounds(
  p_date date,
  p_paydays jsonb,
  OUT curr_start date,
  OUT curr_end date,
  OUT prev_start date,
  OUT prev_end date
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_paydays jsonb := CASE
    WHEN p_paydays IS NULL OR jsonb_typeof(p_paydays) <> 'array' OR jsonb_array_length(p_paydays) = 0
      THEN '[15, "last"]'::jsonb
    ELSE p_paydays
  END;
  v_next_payday date;
BEGIN
  WITH months AS (
    SELECT
      (date_trunc('month', p_date) + (m_off || ' months')::interval)::date AS m_start,
      ((date_trunc('month', p_date) + ((m_off + 1) || ' months')::interval) - interval '1 day')::date AS m_last
    FROM generate_series(-2, 2) AS m_off
  ),
  resolved AS (
    SELECT DISTINCT
      CASE
        WHEN LOWER(elem #>> '{}') = 'last' THEN m.m_last
        WHEN (elem #>> '{}') ~ '^\d+$' THEN
          make_date(
            EXTRACT(YEAR FROM m.m_start)::int,
            EXTRACT(MONTH FROM m.m_start)::int,
            GREATEST(1, LEAST((elem #>> '{}')::int, EXTRACT(DAY FROM m.m_last)::int))
          )
        ELSE NULL
      END AS payday
    FROM months m
    CROSS JOIN LATERAL jsonb_array_elements(v_paydays) AS elem
  )
  SELECT
    MAX(payday) FILTER (WHERE payday <= p_date),
    MIN(payday) FILTER (WHERE payday > p_date)
  INTO curr_start, v_next_payday
  FROM resolved
  WHERE payday IS NOT NULL;

  IF curr_start IS NULL OR v_next_payday IS NULL THEN
    RAISE EXCEPTION 'Invalid paydays configuration: %', v_paydays;
  END IF;

  curr_end := v_next_payday - 1;

  WITH months AS (
    SELECT
      (date_trunc('month', p_date) + (m_off || ' months')::interval)::date AS m_start,
      ((date_trunc('month', p_date) + ((m_off + 1) || ' months')::interval) - interval '1 day')::date AS m_last
    FROM generate_series(-3, 1) AS m_off
  ),
  resolved AS (
    SELECT DISTINCT
      CASE
        WHEN LOWER(elem #>> '{}') = 'last' THEN m.m_last
        WHEN (elem #>> '{}') ~ '^\d+$' THEN
          make_date(
            EXTRACT(YEAR FROM m.m_start)::int,
            EXTRACT(MONTH FROM m.m_start)::int,
            GREATEST(1, LEAST((elem #>> '{}')::int, EXTRACT(DAY FROM m.m_last)::int))
          )
        ELSE NULL
      END AS payday
    FROM months m
    CROSS JOIN LATERAL jsonb_array_elements(v_paydays) AS elem
  )
  SELECT MAX(payday)
  INTO prev_start
  FROM resolved
  WHERE payday IS NOT NULL AND payday < curr_start;

  prev_end := curr_start - 1;
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._resolve_wallet(
  p_user_id text,
  p_wallet_name text,
  OUT wallet_id text,
  OUT wallet_name text,
  OUT wallet_currency text
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_trimmed text := NULLIF(TRIM(p_wallet_name), '');
  v_valid text;
  v_matches int;
BEGIN
  IF v_trimmed IS NOT NULL THEN
    SELECT COUNT(*)::int
    INTO v_matches
    FROM gridlife."Wallet" w
    WHERE w."userId" = p_user_id
      AND LOWER(TRIM(w."name")) = LOWER(v_trimmed);

    IF v_matches = 1 THEN
      SELECT w."id", w."name", w."currency"
      INTO wallet_id, wallet_name, wallet_currency
      FROM gridlife."Wallet" w
      WHERE w."userId" = p_user_id
        AND LOWER(TRIM(w."name")) = LOWER(v_trimmed);
      RETURN;
    END IF;
  END IF;

  SELECT string_agg(w."name", ', ' ORDER BY w."createdAt" ASC, w."name" ASC)
  INTO v_valid
  FROM gridlife."Wallet" w
  WHERE w."userId" = p_user_id;

  RAISE EXCEPTION 'Unknown wallet "%". Valid wallets: %',
    COALESCE(v_trimmed, ''),
    COALESCE(v_valid, '(none)');
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._is_habit_due(
  p_frequency text,
  p_schedule_days jsonb,
  p_date date,
  p_anchor_date date
)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_interval int;
BEGIN
  IF p_frequency = 'daily' THEN
    RETURN true;
  END IF;

  IF p_frequency = 'weekly' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'weekly') THEN
    RETURN COALESCE(
      (p_schedule_days->'weekly') @> jsonb_build_array(EXTRACT(DOW FROM p_date)::int),
      false
    );
  END IF;

  IF p_frequency = 'monthly' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'monthly') THEN
    RETURN COALESCE(
      (p_schedule_days->'monthly') @> jsonb_build_array(EXTRACT(DAY FROM p_date)::int),
      false
    );
  END IF;

  IF p_frequency = 'yearly' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'yearly') THEN
    RETURN EXISTS (
      SELECT 1
      FROM jsonb_array_elements(p_schedule_days->'yearly') AS entry
      WHERE (entry->>'month')::int = EXTRACT(MONTH FROM p_date)::int
        AND (entry->>'day')::int = EXTRACT(DAY FROM p_date)::int
    );
  END IF;

  IF p_frequency = 'custom' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'intervalDays') THEN
    v_interval := COALESCE((p_schedule_days->>'intervalDays')::int, 0);
    IF v_interval > 0 THEN
      RETURN (p_date - p_anchor_date) >= 0 AND ((p_date - p_anchor_date) % v_interval) = 0;
    END IF;
  END IF;

  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._planned_bill_occurrences(
  p_user_id text,
  p_ref_date date,
  p_from date,
  p_to date,
  p_exclude_posted boolean DEFAULT true
)
RETURNS TABLE (
  planned_id text,
  due_date date,
  amount numeric,
  note text,
  wallet_name text
)
LANGUAGE sql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
  WITH active_rules AS (
    SELECT
      pt."id",
      pt."kind",
      pt."amount",
      pt."note",
      pt."scheduledDate",
      pt."frequency",
      pt."scheduleDays",
      GREATEST(COALESCE(pt."startDate", p_ref_date), p_from) AS eff_start,
      LEAST(COALESCE(pt."endDate", p_to), p_to) AS eff_end,
      pt."createdAt",
      w."name" AS wallet_name
    FROM gridlife."PlannedTransaction" pt
    LEFT JOIN gridlife."Wallet" w ON w."id" = pt."fromWalletId"
    WHERE pt."userId" = p_user_id
      AND pt."active" = true
      AND pt."type" = 'expense'
  ),
  occurrences AS (
    -- One-off scheduled bills
    SELECT
      r."id" AS planned_id,
      r."scheduledDate" AS due_date,
      r."amount",
      r."note",
      r.wallet_name,
      r."createdAt"
    FROM active_rules r
    WHERE r."kind" = 'scheduled'
      AND r."scheduledDate" IS NOT NULL
      AND r."scheduledDate" BETWEEN p_from AND p_to

    UNION ALL

    -- Weekly recurring bills
    SELECT
      r."id" AS planned_id,
      gs::date AS due_date,
      r."amount",
      r."note",
      r.wallet_name,
      r."createdAt"
    FROM active_rules r
    CROSS JOIN LATERAL generate_series(r.eff_start, r.eff_end, interval '1 day') AS gs
    WHERE r."kind" = 'recurring'
      AND r."frequency" = 'weekly'
      AND r.eff_start <= r.eff_end
      AND COALESCE(r."scheduleDays"->'weekly', '[]'::jsonb) @> jsonb_build_array(EXTRACT(DOW FROM gs)::int)

    UNION ALL

    -- Monthly recurring bills (clamped to month length)
    SELECT
      r."id" AS planned_id,
      occ.candidate AS due_date,
      r."amount",
      r."note",
      r.wallet_name,
      r."createdAt"
    FROM active_rules r
    CROSS JOIN LATERAL generate_series(
      date_trunc('month', r.eff_start)::date,
      date_trunc('month', r.eff_end)::date,
      interval '1 month'
    ) AS ms
    CROSS JOIN LATERAL (
      SELECT DISTINCT
        make_date(
          EXTRACT(YEAR FROM ms)::int,
          EXTRACT(MONTH FROM ms)::int,
          GREATEST(
            1,
            LEAST(
              d_txt::int,
              EXTRACT(DAY FROM (ms + interval '1 month - 1 day'))::int
            )
          )
        ) AS candidate
      FROM jsonb_array_elements_text(COALESCE(r."scheduleDays"->'monthly', '[]'::jsonb)) AS d_txt
    ) AS occ
    WHERE r."kind" = 'recurring'
      AND r."frequency" = 'monthly'
      AND r.eff_start <= r.eff_end
      AND occ.candidate BETWEEN r.eff_start AND r.eff_end

    UNION ALL

    -- Yearly recurring bills (clamped to month length)
    SELECT
      r."id" AS planned_id,
      occ.candidate AS due_date,
      r."amount",
      r."note",
      r.wallet_name,
      r."createdAt"
    FROM active_rules r
    CROSS JOIN LATERAL generate_series(
      EXTRACT(YEAR FROM r.eff_start)::int,
      EXTRACT(YEAR FROM r.eff_end)::int
    ) AS yr
    CROSS JOIN LATERAL (
      SELECT
        make_date(
          yr,
          (entry->>'month')::int,
          GREATEST(
            1,
            LEAST(
              (entry->>'day')::int,
              EXTRACT(DAY FROM (make_date(yr, (entry->>'month')::int, 1) + interval '1 month - 1 day'))::int
            )
          )
        ) AS candidate
      FROM jsonb_array_elements(COALESCE(r."scheduleDays"->'yearly', '[]'::jsonb)) AS entry
    ) AS occ
    WHERE r."kind" = 'recurring'
      AND r."frequency" = 'yearly'
      AND r.eff_start <= r.eff_end
      AND occ.candidate BETWEEN r.eff_start AND r.eff_end
  )
  SELECT
    o.planned_id,
    o.due_date,
    o."amount",
    o."note",
    o.wallet_name
  FROM occurrences o
  WHERE NOT p_exclude_posted
     OR NOT EXISTS (
       SELECT 1
       FROM gridlife."PlannedOccurrence" po
       WHERE po."plannedTransactionId" = o.planned_id
         AND po."dueDate" = o.due_date
     )
  ORDER BY o.due_date ASC, o."createdAt" ASC;
$$;

-- ----------------------------------------------------------------------------
-- Read Function 1: gridlife.claude_flex(p_date date default null)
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
  v_date := COALESCE(p_date, ctx.today);
  SELECT * INTO bounds FROM gridlife._half_month_bounds(v_date, ctx.paydays);

  SELECT COALESCE(ROUND(SUM(t."amount"), 2), 0)
  INTO v_spent
  FROM gridlife."Transaction" t
  WHERE t."userId" = ctx.user_id
    AND t."type" = 'expense'
    AND t."excludeFromFlex" = false
    AND t."date" BETWEEN bounds.curr_start AND bounds.curr_end
    AND NOT EXISTS (
      SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
    );

  SELECT COALESCE(ROUND(SUM(t."amount"), 2), 0)
  INTO v_prev_spent
  FROM gridlife."Transaction" t
  WHERE t."userId" = ctx.user_id
    AND t."type" = 'expense'
    AND t."excludeFromFlex" = false
    AND t."date" BETWEEN bounds.prev_start AND bounds.prev_end
    AND NOT EXISTS (
      SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
    );

  v_days_left := (bounds.curr_end - v_date) + 1;

  IF ctx.flex_target IS NOT NULL THEN
    v_target := ROUND(ctx.flex_target, 2);
    v_left := ROUND(v_target - v_spent, 2);
    v_per_day_left := ROUND(GREATEST(v_left, 0) / GREATEST(v_days_left, 1), 2);
  END IF;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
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
-- Read Function 2: gridlife.claude_today(p_date date default null)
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
        (h."createdAt" AT TIME ZONE ctx.timezone)::date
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

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'habits', v_habits,
      'tasks', v_tasks,
      'checkin', v_checkin,
      'tx', v_tx,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function 3: gridlife.claude_payday(p_date date default null)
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
  INTO v_study_done
  FROM gridlife."HabitLog" hl
  JOIN gridlife."Habit" h ON h."id" = hl."habitId"
  WHERE h."userId" = ctx.user_id
    AND h."archivedAt" IS NULL
    AND h."name" ILIKE '%study%'
    AND hl."completedDate" BETWEEN (v_date - 13) AND v_date
    AND hl."count" >= h."targetCount";

  IF ctx.study_sessions_per_week IS NOT NULL THEN
    v_study_target := ctx.study_sessions_per_week * 2;
  END IF;

  SELECT c."studySession"
  INTO v_latest_study
  FROM gridlife."DailyCheckin" c
  WHERE c."userId" = ctx.user_id
    AND c."date" <= v_date
    AND c."studySession" IS NOT NULL
    AND TRIM(c."studySession") <> ''
  ORDER BY c."date" DESC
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
      'prev_flex', v_flex->'prev',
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
-- Write Function 1: gridlife.log_spend(p_items jsonb, p_date date default null)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.log_spend(
  p_items jsonb,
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
  v_allowed_cats text[] := ARRAY[
    'food', 'transport', 'relationship', 'church', 'personal', 'treat',
    'care', 'bills', 'savings', 'investment', 'income', 'other'
  ];
  v_item jsonb;
  v_amount numeric;
  v_cat text;
  v_wallet_req text;
  v_wallet record;
  v_excl boolean;
  v_note text;
  v_count int := 0;
  v_total numeric := 0;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'p_items must be a JSON array';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    IF NOT (v_item ? 'amount') OR jsonb_typeof(v_item->'amount') = 'null' THEN
      RAISE EXCEPTION 'Each spend item requires an amount';
    END IF;

    v_amount := ROUND((v_item->>'amount')::numeric, 2);
    IF v_amount < 0 THEN
      RAISE EXCEPTION 'Expense amount must be >= 0 (got %)', v_amount;
    END IF;

    v_cat := COALESCE(LOWER(NULLIF(TRIM(v_item->>'category'), '')), 'other');
    IF NOT (v_cat = ANY(v_allowed_cats)) THEN
      RAISE EXCEPTION 'Invalid category "%". Valid categories: %',
        v_cat, array_to_string(v_allowed_cats, ', ');
    END IF;

    v_wallet_req := COALESCE(NULLIF(TRIM(v_item->>'wallet'), ''), ctx.default_spend_wallet);
    SELECT * INTO v_wallet FROM gridlife._resolve_wallet(ctx.user_id, v_wallet_req);

    v_excl := COALESCE(
      (v_item->>'exclude_flex')::boolean,
      (v_item->>'excludeFromFlex')::boolean,
      false
    );
    v_note := NULLIF(TRIM(v_item->>'note'), '');

    INSERT INTO gridlife."Transaction" (
      "id", "userId", "fromWalletId", "amount", "type",
      "category", "excludeFromFlex", "note", "date"
    ) VALUES (
      gen_random_uuid()::text,
      ctx.user_id,
      v_wallet.wallet_id,
      v_amount,
      'expense',
      v_cat,
      v_excl,
      v_note,
      v_date
    );

    v_count := v_count + 1;
    v_total := v_total + v_amount;
  END LOOP;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'logged', v_count,
      'total', ROUND(v_total, 2),
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function 2: gridlife.log_income(amount, wallet, note, p_date)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.log_income(
  amount numeric,
  wallet text,
  note text DEFAULT NULL,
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
  v_amount numeric := ROUND(amount, 2);
  v_wallet record;
  v_note text := NULLIF(TRIM(note), '');
  v_balance numeric;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  IF v_amount IS NULL OR v_amount < 0.01 THEN
    RAISE EXCEPTION 'Income amount must be at least 0.01';
  END IF;

  SELECT * INTO v_wallet FROM gridlife._resolve_wallet(ctx.user_id, wallet);

  INSERT INTO gridlife."Transaction" (
    "id", "userId", "toWalletId", "amount", "type",
    "category", "excludeFromFlex", "note", "date"
  ) VALUES (
    gen_random_uuid()::text,
    ctx.user_id,
    v_wallet.wallet_id,
    v_amount,
    'income',
    'income',
    false,
    v_note,
    v_date
  );

  SELECT ROUND(
    COALESCE(SUM(CASE WHEN t."toWalletId" = v_wallet.wallet_id THEN t."amount" ELSE 0 END), 0) -
    COALESCE(SUM(CASE WHEN t."fromWalletId" = v_wallet.wallet_id THEN t."amount" ELSE 0 END), 0),
    2
  )
  INTO v_balance
  FROM gridlife."Transaction" t
  WHERE t."userId" = ctx.user_id
    AND (t."toWalletId" = v_wallet.wallet_id OR t."fromWalletId" = v_wallet.wallet_id);

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'type', 'income',
      'amount', v_amount,
      'wallet', v_wallet.wallet_name,
      'balance', v_balance,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function 3: gridlife.log_transfer(amount, from_wallet, to_wallet, note, p_date)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.log_transfer(
  amount numeric,
  from_wallet text,
  to_wallet text,
  note text DEFAULT NULL,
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
  v_amount numeric := ROUND(amount, 2);
  v_from record;
  v_to record;
  v_note text := NULLIF(TRIM(note), '');
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  IF v_amount IS NULL OR v_amount < 0.01 THEN
    RAISE EXCEPTION 'Transfer amount must be at least 0.01';
  END IF;

  SELECT * INTO v_from FROM gridlife._resolve_wallet(ctx.user_id, from_wallet);
  SELECT * INTO v_to FROM gridlife._resolve_wallet(ctx.user_id, to_wallet);

  IF v_from.wallet_id = v_to.wallet_id THEN
    RAISE EXCEPTION 'Cannot transfer to the same wallet (%)', v_from.wallet_name;
  END IF;

  IF v_from.wallet_currency <> v_to.wallet_currency THEN
    RAISE EXCEPTION 'Transfers require wallets with the same currency (% vs %)',
      v_from.wallet_currency, v_to.wallet_currency;
  END IF;

  INSERT INTO gridlife."Transaction" (
    "id", "userId", "fromWalletId", "toWalletId", "amount", "type",
    "category", "excludeFromFlex", "note", "date"
  ) VALUES (
    gen_random_uuid()::text,
    ctx.user_id,
    v_from.wallet_id,
    v_to.wallet_id,
    v_amount,
    'transfer',
    'other',
    false,
    v_note,
    v_date
  );

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'type', 'transfer',
      'amount', v_amount,
      'from_wallet', v_from.wallet_name,
      'to_wallet', v_to.wallet_name,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function 4: gridlife.checkin(p jsonb, p_date date default null)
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

  v_has_bible boolean;
  v_has_run_km boolean;
  v_has_run_sec boolean;
  v_has_study boolean;
  v_has_floor boolean;
  v_has_phone boolean;
  v_has_notes boolean;
  v_checkin_saved boolean := false;

  v_bible int;
  v_run_km numeric;
  v_run_sec int;
  v_study text;
  v_floor boolean;
  v_phone boolean;
  v_notes text;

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

  -- 1. Upsert DailyCheckin fields that are present (snake_case or camelCase)
  v_has_bible := (v_payload ? 'bible_recap_day') OR (v_payload ? 'bibleRecapDay');
  v_has_run_km := (v_payload ? 'run_km') OR (v_payload ? 'runKm');
  v_has_run_sec := (v_payload ? 'run_seconds') OR (v_payload ? 'runSeconds');
  v_has_study := (v_payload ? 'study_session') OR (v_payload ? 'studySession');
  v_has_floor := (v_payload ? 'floor_day') OR (v_payload ? 'floorDay');
  v_has_phone := (v_payload ? 'phone_out') OR (v_payload ? 'phoneOut');
  v_has_notes := (v_payload ? 'notes');

  IF v_has_bible OR v_has_run_km OR v_has_run_sec OR v_has_study OR v_has_floor OR v_has_phone OR v_has_notes THEN
    v_bible := COALESCE((v_payload->>'bible_recap_day')::int, (v_payload->>'bibleRecapDay')::int);
    v_run_km := ROUND(COALESCE((v_payload->>'run_km')::numeric, (v_payload->>'runKm')::numeric), 2);
    v_run_sec := COALESCE((v_payload->>'run_seconds')::int, (v_payload->>'runSeconds')::int);
    v_study := NULLIF(TRIM(COALESCE(v_payload->>'study_session', v_payload->>'studySession')), '');
    v_floor := COALESCE((v_payload->>'floor_day')::boolean, (v_payload->>'floorDay')::boolean, false);
    v_phone := COALESCE((v_payload->>'phone_out')::boolean, (v_payload->>'phoneOut')::boolean, false);
    v_notes := NULLIF(TRIM(v_payload->>'notes'), '');

    INSERT INTO gridlife."DailyCheckin" (
      "id", "userId", "date", "bibleRecapDay", "runKm", "runSeconds",
      "studySession", "floorDay", "phoneOut", "notes", "updatedAt"
    ) VALUES (
      gen_random_uuid()::text,
      ctx.user_id,
      v_date,
      v_bible,
      v_run_km,
      v_run_sec,
      v_study,
      COALESCE(v_floor, false),
      COALESCE(v_phone, false),
      v_notes,
      CURRENT_TIMESTAMP
    )
    ON CONFLICT ("userId", "date") DO UPDATE SET
      "bibleRecapDay" = CASE WHEN v_has_bible THEN v_bible ELSE gridlife."DailyCheckin"."bibleRecapDay" END,
      "runKm"         = CASE WHEN v_has_run_km THEN v_run_km ELSE gridlife."DailyCheckin"."runKm" END,
      "runSeconds"    = CASE WHEN v_has_run_sec THEN v_run_sec ELSE gridlife."DailyCheckin"."runSeconds" END,
      "studySession"  = CASE WHEN v_has_study THEN v_study ELSE gridlife."DailyCheckin"."studySession" END,
      "floorDay"      = CASE WHEN v_has_floor THEN COALESCE(v_floor, false) ELSE gridlife."DailyCheckin"."floorDay" END,
      "phoneOut"      = CASE WHEN v_has_phone THEN COALESCE(v_phone, false) ELSE gridlife."DailyCheckin"."phoneOut" END,
      "notes"         = CASE WHEN v_has_notes THEN v_notes ELSE gridlife."DailyCheckin"."notes" END,
      "updatedAt"     = CURRENT_TIMESTAMP;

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

  IF jsonb_array_length(v_unmatched_habits) > 0 OR jsonb_array_length(v_unmatched_tasks) > 0 THEN
    v_unmatched := jsonb_build_object(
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

-- ----------------------------------------------------------------------------
-- Write Function 5: gridlife.add_task(title, due, kind, area, notes)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.add_task(
  title text,
  due date,
  kind text DEFAULT 'task',
  area text DEFAULT NULL,
  notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_title text := NULLIF(TRIM(title), '');
  v_kind text := COALESCE(LOWER(NULLIF(TRIM(kind), '')), 'task');
  v_area text := LOWER(NULLIF(TRIM(area), ''));
  v_notes text := NULLIF(TRIM(notes), '');
  v_allowed_kinds text[] := ARRAY['task', 'decision', 'waiting'];
  v_allowed_areas text[] := ARRAY['church', 'career', 'money', 'relationship', 'personal'];
  v_sort_order int;
  v_id text := gen_random_uuid()::text;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  IF v_title IS NULL THEN
    RAISE EXCEPTION 'Task title is required';
  END IF;

  IF due IS NULL THEN
    RAISE EXCEPTION 'Task due date is required';
  END IF;

  IF NOT (v_kind = ANY(v_allowed_kinds)) THEN
    RAISE EXCEPTION 'Invalid task kind "%". Valid kinds: %',
      v_kind, array_to_string(v_allowed_kinds, ', ');
  END IF;

  IF v_area IS NOT NULL AND NOT (v_area = ANY(v_allowed_areas)) THEN
    RAISE EXCEPTION 'Invalid task area "%". Valid areas: %',
      v_area, array_to_string(v_allowed_areas, ', ');
  END IF;

  SELECT COALESCE(MAX(t."sortOrder"), -1) + 1
  INTO v_sort_order
  FROM gridlife."Task" t
  WHERE t."userId" = ctx.user_id
    AND t."date" = due
    AND t."completedAt" IS NULL;

  INSERT INTO gridlife."Task" (
    "id", "userId", "title", "details", "date",
    "status", "kind", "area", "completedAt", "sortOrder"
  ) VALUES (
    v_id, ctx.user_id, v_title, v_notes, due,
    'todo', v_kind, v_area, NULL, v_sort_order
  );

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'task', jsonb_build_object(
        'id8', LEFT(v_id, 8),
        'title', v_title,
        'due', due,
        'status', 'todo',
        'kind', v_kind,
        'area', v_area
      ),
      'flex', gridlife.claude_flex(ctx.today)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function 6: gridlife.set_task(id_or_text, status, due, reason)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.set_task(
  id_or_text text,
  status text,
  due date DEFAULT NULL,
  reason text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_q text := NULLIF(TRIM(id_or_text), '');
  v_status text := LOWER(NULLIF(TRIM(status), ''));
  v_reason text := NULLIF(TRIM(reason), '');
  v_allowed_statuses text[] := ARRAY['todo', 'doing', 'done', 'dropped'];
  v_match_cnt int;
  v_use_open_only boolean := false;
  v_task record;
  v_new_details text;
  v_candidates jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  IF v_q IS NULL THEN
    RAISE EXCEPTION 'id_or_text is required';
  END IF;

  IF v_status IS NULL OR NOT (v_status = ANY(v_allowed_statuses)) THEN
    RAISE EXCEPTION 'Invalid status "%". Valid statuses: %',
      COALESCE(v_status, ''), array_to_string(v_allowed_statuses, ', ');
  END IF;

  -- Prefer exact id8 match across all standalone tasks
  SELECT COUNT(*)::int
  INTO v_match_cnt
  FROM gridlife."Task" t
  WHERE t."userId" = ctx.user_id
    AND t."habitId" IS NULL
    AND LOWER(LEFT(t."id", 8)) = LOWER(v_q);

  IF v_match_cnt = 1 THEN
    SELECT t."id", t."title", t."details", t."date", t."kind", t."area", t."completedAt"
    INTO v_task
    FROM gridlife."Task" t
    WHERE t."userId" = ctx.user_id
      AND t."habitId" IS NULL
      AND LOWER(LEFT(t."id", 8)) = LOWER(v_q);
  ELSE
    -- Otherwise match open tasks by case-insensitive substring
    v_use_open_only := true;
    SELECT COUNT(*)::int
    INTO v_match_cnt
    FROM gridlife."Task" t
    WHERE t."userId" = ctx.user_id
      AND t."habitId" IS NULL
      AND t."status" IN ('todo', 'doing')
      AND strpos(LOWER(t."title"), LOWER(v_q)) > 0;

    IF v_match_cnt = 1 THEN
      SELECT t."id", t."title", t."details", t."date", t."kind", t."area", t."completedAt"
      INTO v_task
      FROM gridlife."Task" t
      WHERE t."userId" = ctx.user_id
        AND t."habitId" IS NULL
        AND t."status" IN ('todo', 'doing')
        AND strpos(LOWER(t."title"), LOWER(v_q)) > 0;
    END IF;
  END IF;

  IF v_match_cnt = 0 THEN
    RETURN jsonb_strip_nulls(
      jsonb_build_object(
        'unmatched', jsonb_build_object('query', v_q, 'reason', 'not_found'),
        'flex', gridlife.claude_flex(ctx.today)
      )
    );
  END IF;

  IF v_match_cnt > 1 THEN
    SELECT jsonb_agg(
      jsonb_build_object('id8', LEFT(t."id", 8), 'title', t."title", 'due', t."date", 'status', t."status")
      ORDER BY t."date" ASC, t."sortOrder" ASC
    )
    INTO v_candidates
    FROM gridlife."Task" t
    WHERE t."userId" = ctx.user_id
      AND t."habitId" IS NULL
      AND (NOT v_use_open_only OR t."status" IN ('todo', 'doing'))
      AND (
        LOWER(LEFT(t."id", 8)) = LOWER(v_q)
        OR strpos(LOWER(t."title"), LOWER(v_q)) > 0
      );

    RETURN jsonb_strip_nulls(
      jsonb_build_object(
        'unmatched', jsonb_build_object('query', v_q, 'reason', 'ambiguous', 'matches', v_candidates),
        'flex', gridlife.claude_flex(ctx.today)
      )
    );
  END IF;

  v_new_details := CASE
    WHEN v_reason IS NULL THEN v_task.details
    WHEN v_task.details IS NULL OR TRIM(v_task.details) = '' THEN v_reason
    ELSE v_task.details || E'\n' || v_reason
  END;

  UPDATE gridlife."Task" t
  SET "status" = v_status,
      "completedAt" = CASE
        WHEN v_status = 'done' THEN COALESCE(v_task."completedAt", CURRENT_TIMESTAMP)
        ELSE NULL
      END,
      "date" = COALESCE(due, v_task.date),
      "details" = v_new_details
  WHERE t."id" = v_task.id;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'task', jsonb_build_object(
        'id8', LEFT(v_task.id, 8),
        'title', v_task.title,
        'due', COALESCE(due, v_task.date),
        'status', v_status,
        'kind', v_task.kind,
        'area', v_task.area,
        'details', v_new_details
      ),
      'flex', gridlife.claude_flex(ctx.today)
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
