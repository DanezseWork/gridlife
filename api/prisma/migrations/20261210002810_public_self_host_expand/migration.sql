-- AlterTable
ALTER TABLE "DailyCheckin" ADD COLUMN     "noSpend" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "values" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "Deck" ADD COLUMN     "completionHabitId" TEXT;

-- AlterTable
ALTER TABLE "UserSettings" ADD COLUMN     "budgetPeriod" TEXT NOT NULL DEFAULT 'monthly',
ADD COLUMN     "budgetTarget" DECIMAL(12,2),
ADD COLUMN     "floorDayLabel" TEXT NOT NULL DEFAULT 'Rest day',
ADD COLUMN     "onboardedAt" TIMESTAMP(3),
ADD COLUMN     "periodAnchors" JSONB NOT NULL DEFAULT '[1]',
ALTER COLUMN "currency" SET DEFAULT 'USD';

-- AlterTable
ALTER TABLE "Wallet" ALTER COLUMN "currency" SET DEFAULT 'USD';

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'expense',
    "color" TEXT NOT NULL DEFAULT '#00ffff',
    "icon" TEXT NOT NULL DEFAULT 'tag',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "countsTowardBudget" BOOLEAN NOT NULL DEFAULT true,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Area" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#00ffff',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Area_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CheckinField" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "unit" TEXT,
    "min" DOUBLE PRECISION,
    "max" DOUBLE PRECISION,
    "placeholder" TEXT,
    "group" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckinField_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Category_userId_archivedAt_sortOrder_idx" ON "Category"("userId", "archivedAt", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Category_userId_slug_key" ON "Category"("userId", "slug");

-- CreateIndex
CREATE INDEX "Area_userId_archivedAt_sortOrder_idx" ON "Area"("userId", "archivedAt", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "Area_userId_slug_key" ON "Area"("userId", "slug");

-- CreateIndex
CREATE INDEX "CheckinField_userId_archivedAt_sortOrder_idx" ON "CheckinField"("userId", "archivedAt", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "CheckinField_userId_key_key" ON "CheckinField"("userId", "key");

-- CreateIndex
CREATE INDEX "Deck_completionHabitId_idx" ON "Deck"("completionHabitId");

-- AddForeignKey
ALTER TABLE "Category" ADD CONSTRAINT "Category_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Area" ADD CONSTRAINT "Area_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CheckinField" ADD CONSTRAINT "CheckinField_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deck" ADD CONSTRAINT "Deck_completionHabitId_fkey" FOREIGN KEY ("completionHabitId") REFERENCES "Habit"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ============================================================================
-- Part 2: Generic Data-Driven Expand Backfill (no personal names in SQL)
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS gridlife;

CREATE OR REPLACE FUNCTION gridlife._backfill_expand_data()
RETURNS void
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_palette text[] := ARRAY[
    '#00ffff', '#34d399', '#60a5fa', '#a855f7', '#ec4899',
    '#fb923c', '#f59e0b', '#84cc16', '#14b8a6', '#818cf8'
  ];
BEGIN
  -- Normalize any existing transaction category and task area slugs
  UPDATE gridlife."Transaction"
  SET "category" = COALESCE(NULLIF(LOWER(TRIM("category")), ''), 'other')
  WHERE "category" <> COALESCE(NULLIF(LOWER(TRIM("category")), ''), 'other');

  UPDATE gridlife."Task"
  SET "area" = NULLIF(LOWER(TRIM("area")), '')
  WHERE "area" IS DISTINCT FROM NULLIF(LOWER(TRIM("area")), '');

  -- Ensure every existing user has a UserSettings row
  INSERT INTO gridlife."UserSettings" (
    "id", "userId", "baseColor", "accentColor", "currency", "timezone",
    "budgetPeriod", "periodAnchors", "budgetTarget", "floorDayLabel", "onboardedAt",
    "paydays", "flexTargetPerHalf"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    '#000000',
    '#ffffff',
    'USD',
    'UTC',
    'semi_monthly',
    '[15, "last"]'::jsonb,
    NULL,
    'Rest day',
    CURRENT_TIMESTAMP,
    '[15, "last"]'::jsonb,
    NULL
  FROM gridlife."User" u
  WHERE NOT EXISTS (
    SELECT 1 FROM gridlife."UserSettings" s WHERE s."userId" = u."id"
  );

  -- Migrate existing UserSettings rows to semi_monthly + their current paydays/flexTargetPerHalf
  UPDATE gridlife."UserSettings"
  SET
    "budgetPeriod" = 'semi_monthly',
    "periodAnchors" = COALESCE("paydays", '[15, "last"]'::jsonb),
    "budgetTarget" = "flexTargetPerHalf",
    "onboardedAt" = CURRENT_TIMESTAMP
  WHERE "onboardedAt" IS NULL;

  -- 1a. Insert default 14 categories for every existing user
  INSERT INTO gridlife."Category" (
    "id", "userId", "slug", "name", "kind", "color", "icon", "sortOrder", "countsTowardBudget"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    d.slug,
    d.name,
    d.kind,
    d.color,
    d.icon,
    d.sort_order,
    d.counts_toward_budget
  FROM gridlife."User" u
  CROSS JOIN (
    VALUES
      ('food',          'Food & Dining',     'expense', '#fb923c', 'utensils',     0,  true),
      ('groceries',     'Groceries',         'expense', '#84cc16', 'shopping-bag', 1,  true),
      ('transport',     'Transport',         'expense', '#60a5fa', 'car',          2,  true),
      ('housing',       'Housing',           'expense', '#a855f7', 'home',         3,  true),
      ('bills',         'Bills & Utilities', 'expense', '#f59e0b', 'zap',          4,  true),
      ('health',        'Health',            'expense', '#ef4444', 'heart',        5,  true),
      ('personal',      'Personal',          'expense', '#06b6d4', 'smile',        6,  true),
      ('entertainment', 'Entertainment',     'expense', '#ec4899', 'film',         7,  true),
      ('gifts',         'Gifts',             'expense', '#fb7185', 'gift',         8,  true),
      ('giving',        'Giving',            'expense', '#14b8a6', 'handshake',    9,  true),
      ('savings',       'Savings',           'both',    '#10b981', 'piggy-bank',   10, true),
      ('investment',    'Investment',        'both',    '#6366f1', 'coins',        11, true),
      ('income',        'Income',            'income',  '#22c55e', 'wallet',       12, false),
      ('other',         'Other',             'both',    '#94a3b8', 'sparkles',     13, true)
  ) AS d(slug, name, kind, color, icon, sort_order, counts_toward_budget)
  ON CONFLICT ("userId", "slug") DO NOTHING;

  -- 1b. Insert any extra distinct category slugs already used in each user's transactions
  INSERT INTO gridlife."Category" (
    "id", "userId", "slug", "name", "kind", "color", "icon", "sortOrder", "countsTowardBudget"
  )
  SELECT
    gen_random_uuid()::text,
    extra."userId",
    extra.slug,
    INITCAP(REPLACE(extra.slug, '_', ' ')),
    'both',
    v_palette[1 + ((extra.rn - 1) % array_length(v_palette, 1))],
    'sparkles',
    13 + extra.rn,
    true
  FROM (
    SELECT
      t."userId",
      t."category" AS slug,
      ROW_NUMBER() OVER (PARTITION BY t."userId" ORDER BY t."category" ASC)::int AS rn
    FROM (
      SELECT DISTINCT tx."userId", tx."category"
      FROM gridlife."Transaction" tx
      WHERE tx."category" IS NOT NULL AND TRIM(tx."category") <> ''
    ) t
    WHERE NOT EXISTS (
      SELECT 1
      FROM gridlife."Category" c
      WHERE c."userId" = t."userId" AND c."slug" = t."category"
    )
  ) extra
  ON CONFLICT ("userId", "slug") DO NOTHING;

  -- 2a. Insert default 6 areas for every existing user
  INSERT INTO gridlife."Area" (
    "id", "userId", "slug", "name", "color", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    d.slug,
    d.name,
    d.color,
    d.sort_order
  FROM gridlife."User" u
  CROSS JOIN (
    VALUES
      ('work',          'Work',          '#60a5fa', 0),
      ('health',        'Health',        '#34d399', 1),
      ('money',         'Money',         '#f59e0b', 2),
      ('relationships', 'Relationships', '#ec4899', 3),
      ('personal',      'Personal',      '#06b6d4', 4),
      ('learning',      'Learning',      '#a855f7', 5)
  ) AS d(slug, name, color, sort_order)
  ON CONFLICT ("userId", "slug") DO NOTHING;

  -- 2b. Insert any extra distinct area slugs already used in each user's tasks
  INSERT INTO gridlife."Area" (
    "id", "userId", "slug", "name", "color", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    extra."userId",
    extra.slug,
    INITCAP(REPLACE(extra.slug, '_', ' ')),
    v_palette[1 + ((extra.rn - 1) % array_length(v_palette, 1))],
    5 + extra.rn
  FROM (
    SELECT
      t."userId",
      t."area" AS slug,
      ROW_NUMBER() OVER (PARTITION BY t."userId" ORDER BY t."area" ASC)::int AS rn
    FROM (
      SELECT DISTINCT tk."userId", tk."area"
      FROM gridlife."Task" tk
      WHERE tk."area" IS NOT NULL AND TRIM(tk."area") <> ''
    ) t
    WHERE NOT EXISTS (
      SELECT 1
      FROM gridlife."Area" a
      WHERE a."userId" = t."userId" AND a."slug" = t."area"
    )
  ) extra
  ON CONFLICT ("userId", "slug") DO NOTHING;

  -- 3a. Create CheckinField rows only for legacy columns that have non-null / true data per user
  INSERT INTO gridlife."CheckinField" (
    "id", "userId", "key", "label", "type", "unit", "min", "max", "placeholder", "group", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    'bible_recap_day',
    'Bible Recap day',
    'integer',
    NULL,
    1,
    366,
    'Day #',
    NULL,
    0
  FROM gridlife."User" u
  WHERE EXISTS (
    SELECT 1 FROM gridlife."DailyCheckin" dc
    WHERE dc."userId" = u."id" AND dc."bibleRecapDay" IS NOT NULL
  )
  ON CONFLICT ("userId", "key") DO NOTHING;

  INSERT INTO gridlife."CheckinField" (
    "id", "userId", "key", "label", "type", "unit", "min", "max", "placeholder", "group", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    'study_session',
    'Study session',
    'text',
    NULL,
    NULL,
    NULL,
    'Session label',
    NULL,
    1
  FROM gridlife."User" u
  WHERE EXISTS (
    SELECT 1 FROM gridlife."DailyCheckin" dc
    WHERE dc."userId" = u."id"
      AND dc."studySession" IS NOT NULL
      AND TRIM(dc."studySession") <> ''
  )
  ON CONFLICT ("userId", "key") DO NOTHING;

  INSERT INTO gridlife."CheckinField" (
    "id", "userId", "key", "label", "type", "unit", "min", "max", "placeholder", "group", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    'run_km',
    'Run distance',
    'decimal',
    'km',
    0,
    NULL,
    '0.0',
    'run',
    2
  FROM gridlife."User" u
  WHERE EXISTS (
    SELECT 1 FROM gridlife."DailyCheckin" dc
    WHERE dc."userId" = u."id" AND dc."runKm" IS NOT NULL
  )
  ON CONFLICT ("userId", "key") DO NOTHING;

  INSERT INTO gridlife."CheckinField" (
    "id", "userId", "key", "label", "type", "unit", "min", "max", "placeholder", "group", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    'run_seconds',
    'Run time',
    'duration',
    NULL,
    0,
    NULL,
    '27:30',
    'run',
    3
  FROM gridlife."User" u
  WHERE EXISTS (
    SELECT 1 FROM gridlife."DailyCheckin" dc
    WHERE dc."userId" = u."id" AND dc."runSeconds" IS NOT NULL
  )
  ON CONFLICT ("userId", "key") DO NOTHING;

  INSERT INTO gridlife."CheckinField" (
    "id", "userId", "key", "label", "type", "unit", "min", "max", "placeholder", "group", "sortOrder"
  )
  SELECT
    gen_random_uuid()::text,
    u."id",
    'phone_out',
    'Phone out',
    'boolean',
    NULL,
    NULL,
    NULL,
    NULL,
    NULL,
    4
  FROM gridlife."User" u
  WHERE EXISTS (
    SELECT 1 FROM gridlife."DailyCheckin" dc
    WHERE dc."userId" = u."id" AND dc."phoneOut" = true
  )
  ON CONFLICT ("userId", "key") DO NOTHING;

  -- 3b. Copy legacy DailyCheckin column values into values JSONB & set noSpend where notes match
  UPDATE gridlife."DailyCheckin" c
  SET
    "values" = jsonb_strip_nulls(
      jsonb_build_object(
        'bible_recap_day', c."bibleRecapDay",
        'run_km', CASE WHEN c."runKm" IS NOT NULL THEN trim_scale(c."runKm") ELSE NULL END,
        'run_seconds', c."runSeconds",
        'study_session', NULLIF(TRIM(c."studySession"), ''),
        'phone_out', CASE WHEN c."phoneOut" = true THEN true ELSE NULL END
      )
    ) || COALESCE(c."values", '{}'::jsonb),
    "noSpend" = (c."noSpend" OR COALESCE(c."notes" ILIKE '%no spend%', false));

  -- 5. Link each deck to the user's habit named "anki" (case-insensitive) if exactly one exists
  WITH single_anki AS (
    SELECT h."userId", MIN(h."id") AS habit_id
    FROM gridlife."Habit" h
    WHERE h."archivedAt" IS NULL
      AND LOWER(TRIM(h."name")) = 'anki'
    GROUP BY h."userId"
    HAVING COUNT(*) = 1
  )
  UPDATE gridlife."Deck" d
  SET "completionHabitId" = sa.habit_id
  FROM single_anki sa
  WHERE d."userId" = sa."userId"
    AND d."completionHabitId" IS NULL;
END;
$$;

SELECT gridlife._backfill_expand_data();


-- ============================================================================
-- Part 3: Budget Period Bounds & Updated Claude Compact SQL Interface
-- ============================================================================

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
    COALESCE(NULLIF(TRIM(s."currency"), ''), 'USD'),
    COALESCE(NULLIF(TRIM(s."timezone"), ''), 'UTC'),
    COALESCE(NULLIF(TRIM(s."budgetPeriod"), ''), 'monthly'),
    COALESCE(s."periodAnchors", '[1]'::jsonb),
    s."budgetTarget",
    COALESCE(NULLIF(TRIM(s."floorDayLabel"), ''), 'Rest day'),
    s."flexTargetPerHalf",
    COALESCE(s."paydays", '[15, "last"]'::jsonb),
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

CREATE OR REPLACE FUNCTION gridlife._budget_period_bounds(
  p_date date DEFAULT NULL,
  p_period text DEFAULT NULL,
  p_anchors jsonb DEFAULT NULL,
  OUT period text,
  OUT curr_start date,
  OUT curr_end date,
  OUT prev_start date,
  OUT prev_end date
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  v_period text;
  v_anchors jsonb;
  v_days jsonb;
  v_next_start date;
  v_anchor_str text;
  v_anchor_date date;
  v_diff int;
  v_k int;
  v_week_start int;
  v_dow int;
  v_off int;
BEGIN
  IF p_date IS NULL OR p_period IS NULL THEN
    SELECT * INTO ctx FROM gridlife._claude_context();
    v_date := COALESCE(p_date, ctx.today);
    v_period := COALESCE(LOWER(NULLIF(TRIM(p_period), '')), ctx.budget_period, 'monthly');
    v_anchors := COALESCE(p_anchors, ctx.period_anchors);
  ELSE
    v_date := p_date;
    v_period := LOWER(TRIM(p_period));
    v_anchors := p_anchors;
  END IF;

  period := v_period;

  IF v_period = 'none' THEN
    curr_start := NULL;
    curr_end := NULL;
    prev_start := NULL;
    prev_end := NULL;
    RETURN;
  END IF;

  IF v_period = 'weekly' THEN
    IF v_anchors IS NOT NULL
       AND jsonb_typeof(v_anchors) = 'object'
       AND (v_anchors ? 'weekStart')
       AND (v_anchors->>'weekStart') ~ '^-?\d+$' THEN
      v_week_start := (v_anchors->>'weekStart')::int;
    ELSE
      v_week_start := 1;
    END IF;

    IF v_week_start < 0 OR v_week_start > 6 THEN
      RAISE EXCEPTION 'Invalid weekly weekStart anchor: % (expected 0..6)', v_week_start;
    END IF;

    v_dow := EXTRACT(DOW FROM v_date)::int;
    v_off := ((v_dow - v_week_start) % 7 + 7) % 7;
    curr_start := v_date - v_off;
    curr_end := curr_start + 6;
    prev_start := curr_start - 7;
    prev_end := curr_start - 1;
    RETURN;
  END IF;

  IF v_period = 'biweekly' THEN
    IF v_anchors IS NULL
       OR jsonb_typeof(v_anchors) <> 'object'
       OR NOT (v_anchors ? 'anchor') THEN
      RAISE EXCEPTION 'Invalid biweekly periodAnchors (expected {"anchor":"YYYY-MM-DD"}): %', v_anchors;
    END IF;

    v_anchor_str := TRIM(COALESCE(v_anchors->>'anchor', ''));
    IF v_anchor_str !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION 'Invalid biweekly anchor date "%"', v_anchor_str;
    END IF;

    v_anchor_date := v_anchor_str::date;
    v_diff := v_date - v_anchor_date;
    v_k := FLOOR(v_diff::numeric / 14.0)::int;
    curr_start := v_anchor_date + (v_k * 14);
    curr_end := curr_start + 13;
    prev_start := curr_start - 14;
    prev_end := curr_start - 1;
    RETURN;
  END IF;

  IF v_period NOT IN ('monthly', 'semi_monthly') THEN
    RAISE EXCEPTION 'Invalid budgetPeriod "%". Valid periods: monthly, semi_monthly, biweekly, weekly, none', v_period;
  END IF;

  v_days := CASE
    WHEN v_anchors IS NULL OR jsonb_typeof(v_anchors) <> 'array' OR jsonb_array_length(v_anchors) = 0 THEN
      CASE WHEN v_period = 'monthly' THEN '[1]'::jsonb ELSE '[1, 15]'::jsonb END
    ELSE v_anchors
  END;

  WITH months AS (
    SELECT
      (date_trunc('month', v_date) + (m_off || ' months')::interval)::date AS m_start,
      ((date_trunc('month', v_date) + ((m_off + 1) || ' months')::interval) - interval '1 day')::date AS m_last
    FROM generate_series(-3, 2) AS m_off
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
      END AS boundary
    FROM months m
    CROSS JOIN LATERAL jsonb_array_elements(v_days) AS elem
  )
  SELECT
    MAX(boundary) FILTER (WHERE boundary <= v_date),
    MIN(boundary) FILTER (WHERE boundary > v_date)
  INTO curr_start, v_next_start
  FROM resolved
  WHERE boundary IS NOT NULL;

  IF curr_start IS NULL OR v_next_start IS NULL THEN
    RAISE EXCEPTION 'Invalid periodAnchors configuration for %: %', v_period, v_days;
  END IF;

  curr_end := v_next_start - 1;

  WITH months AS (
    SELECT
      (date_trunc('month', v_date) + (m_off || ' months')::interval)::date AS m_start,
      ((date_trunc('month', v_date) + ((m_off + 1) || ' months')::interval) - interval '1 day')::date AS m_last
    FROM generate_series(-4, 1) AS m_off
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
      END AS boundary
    FROM months m
    CROSS JOIN LATERAL jsonb_array_elements(v_days) AS elem
  )
  SELECT MAX(boundary)
  INTO prev_start
  FROM resolved
  WHERE boundary IS NOT NULL AND boundary < curr_start;

  prev_end := curr_start - 1;
END;
$$;

-- Compatibility wrapper: keep _half_month_bounds delegating to _budget_period_bounds
CREATE OR REPLACE FUNCTION gridlife._half_month_bounds(
  p_date date,
  p_paydays jsonb,
  OUT curr_start date,
  OUT curr_end date,
  OUT prev_start date,
  OUT prev_end date
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  b record;
BEGIN
  SELECT * INTO b
  FROM gridlife._budget_period_bounds(
    p_date,
    'semi_monthly',
    CASE
      WHEN p_paydays IS NULL OR jsonb_typeof(p_paydays) <> 'array' OR jsonb_array_length(p_paydays) = 0
        THEN '[15, "last"]'::jsonb
      ELSE p_paydays
    END
  );
  curr_start := b.curr_start;
  curr_end := b.curr_end;
  prev_start := b.prev_start;
  prev_end := b.prev_end;
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._resolve_category(
  p_user_id text,
  p_category text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_slug text := COALESCE(LOWER(NULLIF(TRIM(p_category), '')), 'other');
  v_valid text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM gridlife."Category" c
    WHERE c."userId" = p_user_id
      AND c."archivedAt" IS NULL
      AND c."slug" = v_slug
  ) THEN
    RETURN v_slug;
  END IF;

  SELECT string_agg(c."slug", ', ' ORDER BY c."sortOrder" ASC, c."slug" ASC)
  INTO v_valid
  FROM gridlife."Category" c
  WHERE c."userId" = p_user_id
    AND c."archivedAt" IS NULL;

  RAISE EXCEPTION 'Unknown category "%". Valid categories: %',
    v_slug,
    COALESCE(v_valid, '(none)');
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._resolve_area(
  p_user_id text,
  p_area text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_slug text := LOWER(NULLIF(TRIM(p_area), ''));
  v_valid text;
BEGIN
  IF v_slug IS NULL THEN
    RETURN NULL;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM gridlife."Area" a
    WHERE a."userId" = p_user_id
      AND a."archivedAt" IS NULL
      AND a."slug" = v_slug
  ) THEN
    RETURN v_slug;
  END IF;

  SELECT string_agg(a."slug", ', ' ORDER BY a."sortOrder" ASC, a."slug" ASC)
  INTO v_valid
  FROM gridlife."Area" a
  WHERE a."userId" = p_user_id
    AND a."archivedAt" IS NULL;

  RAISE EXCEPTION 'Unknown area "%". Valid areas: %',
    v_slug,
    COALESCE(v_valid, '(none)');
END;
$$;

CREATE OR REPLACE FUNCTION gridlife._validate_checkin_value(
  p_key text,
  p_type text,
  p_min double precision,
  p_max double precision,
  p_val jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_raw text;
  v_num numeric;
  v_sec int;
  v_parts text[];
  v_eff_min double precision;
  v_eff_max double precision;
BEGIN
  IF p_val IS NULL OR jsonb_typeof(p_val) = 'null' THEN
    RETURN NULL;
  END IF;

  IF p_type = 'text' THEN
    IF jsonb_typeof(p_val) <> 'string' THEN
      RAISE EXCEPTION 'Check-in field "%" expects text', p_key;
    END IF;
    v_raw := TRIM(p_val #>> '{}');
    IF v_raw = '' THEN
      RETURN NULL;
    END IF;
    IF char_length(v_raw) > 2000 THEN
      RAISE EXCEPTION 'Check-in field "%" exceeds 2000 characters', p_key;
    END IF;
    RETURN to_jsonb(v_raw);
  END IF;

  IF p_type = 'boolean' THEN
    IF jsonb_typeof(p_val) <> 'boolean' THEN
      RAISE EXCEPTION 'Check-in field "%" expects a boolean', p_key;
    END IF;
    RETURN p_val;
  END IF;

  IF p_type = 'integer' THEN
    IF jsonb_typeof(p_val) <> 'number' OR (p_val #>> '{}') !~ '^-?\d+$' THEN
      RAISE EXCEPTION 'Check-in field "%" expects an integer', p_key;
    END IF;
    v_num := (p_val #>> '{}')::numeric;
    IF p_min IS NOT NULL AND v_num < p_min THEN
      RAISE EXCEPTION 'Check-in field "%" must be >= %', p_key, p_min;
    END IF;
    IF p_max IS NOT NULL AND v_num > p_max THEN
      RAISE EXCEPTION 'Check-in field "%" must be <= %', p_key, p_max;
    END IF;
    RETURN to_jsonb(v_num::bigint);
  END IF;

  IF p_type = 'rating' THEN
    IF jsonb_typeof(p_val) <> 'number' OR (p_val #>> '{}') !~ '^-?\d+$' THEN
      RAISE EXCEPTION 'Check-in field "%" expects an integer rating', p_key;
    END IF;
    v_num := (p_val #>> '{}')::numeric;
    v_eff_min := COALESCE(p_min, 1);
    v_eff_max := COALESCE(p_max, 5);
    IF v_num < v_eff_min OR v_num > v_eff_max THEN
      RAISE EXCEPTION 'Check-in field "%" rating must be between % and %', p_key, v_eff_min, v_eff_max;
    END IF;
    RETURN to_jsonb(v_num::int);
  END IF;

  IF p_type = 'decimal' THEN
    IF jsonb_typeof(p_val) <> 'number' THEN
      RAISE EXCEPTION 'Check-in field "%" expects a number', p_key;
    END IF;
    v_num := ROUND((p_val #>> '{}')::numeric, 4);
    IF p_min IS NOT NULL AND v_num < p_min THEN
      RAISE EXCEPTION 'Check-in field "%" must be >= %', p_key, p_min;
    END IF;
    IF p_max IS NOT NULL AND v_num > p_max THEN
      RAISE EXCEPTION 'Check-in field "%" must be <= %', p_key, p_max;
    END IF;
    RETURN to_jsonb(trim_scale(v_num));
  END IF;

  IF p_type = 'duration' THEN
    IF jsonb_typeof(p_val) = 'number' THEN
      IF (p_val #>> '{}') !~ '^-?\d+$' THEN
        RAISE EXCEPTION 'Check-in field "%" duration must be integer seconds or mm:ss', p_key;
      END IF;
      v_sec := (p_val #>> '{}')::int;
    ELSIF jsonb_typeof(p_val) = 'string' THEN
      v_raw := TRIM(p_val #>> '{}');
      IF v_raw = '' THEN
        RETURN NULL;
      END IF;
      IF v_raw ~ '^\d+:[0-5]\d$' THEN
        v_parts := string_to_array(v_raw, ':');
        v_sec := (v_parts[1]::int * 60) + v_parts[2]::int;
      ELSIF v_raw ~ '^\d+:[0-5]\d:[0-5]\d$' THEN
        v_parts := string_to_array(v_raw, ':');
        v_sec := (v_parts[1]::int * 3600) + (v_parts[2]::int * 60) + v_parts[3]::int;
      ELSE
        RAISE EXCEPTION 'Check-in field "%" duration must be integer seconds, mm:ss, or h:mm:ss', p_key;
      END IF;
    ELSE
      RAISE EXCEPTION 'Check-in field "%" duration must be integer seconds or mm:ss', p_key;
    END IF;

    v_eff_min := COALESCE(p_min, 0);
    IF v_sec < v_eff_min THEN
      RAISE EXCEPTION 'Check-in field "%" duration must be >= %', p_key, v_eff_min;
    END IF;
    IF p_max IS NOT NULL AND v_sec > p_max THEN
      RAISE EXCEPTION 'Check-in field "%" duration must be <= %', p_key, p_max;
    END IF;
    RETURN to_jsonb(v_sec);
  END IF;

  RAISE EXCEPTION 'Unsupported check-in field type "%" on field "%"', p_type, p_key;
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
  v_raw_target numeric;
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
  v_raw_target := COALESCE(
    ctx.budget_target,
    CASE WHEN ctx.budget_period = 'semi_monthly' THEN ctx.flex_target ELSE NULL END
  );

  IF v_raw_target IS NOT NULL THEN
    v_target := ROUND(v_raw_target, 2);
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
    'spending_logged', (v_tx_exists OR c."noSpend" OR COALESCE(c."notes" ILIKE '%no spend%', false))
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

  SELECT COALESCE(
    NULLIF(TRIM(c."values"->>'study_session'), ''),
    NULLIF(TRIM(c."studySession"), '')
  )
  INTO v_latest_study
  FROM gridlife."DailyCheckin" c
  WHERE c."userId" = ctx.user_id
    AND c."date" <= v_date
    AND COALESCE(
      NULLIF(TRIM(c."values"->>'study_session'), ''),
      NULLIF(TRIM(c."studySession"), '')
    ) IS NOT NULL
  ORDER BY c."date" DESC
  LIMIT 1;

  IF v_latest_study IS NULL THEN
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
  END IF;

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
-- Read Function: gridlife.claude_config()
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_config()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_categories jsonb;
  v_areas jsonb;
  v_fields jsonb;
  v_wallets jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'slug', c."slug",
        'name', c."name",
        'kind', c."kind",
        'counts_toward_budget', c."countsTowardBudget"
      )
      ORDER BY c."sortOrder" ASC, c."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_categories
  FROM gridlife."Category" c
  WHERE c."userId" = ctx.user_id
    AND c."archivedAt" IS NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'slug', a."slug",
        'name', a."name"
      )
      ORDER BY a."sortOrder" ASC, a."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_areas
  FROM gridlife."Area" a
  WHERE a."userId" = ctx.user_id
    AND a."archivedAt" IS NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        jsonb_build_object(
          'key', f."key",
          'label', f."label",
          'type', f."type",
          'unit', f."unit",
          'min', f."min",
          'max', f."max",
          'group', f."group"
        )
      )
      ORDER BY f."sortOrder" ASC, f."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_fields
  FROM gridlife."CheckinField" f
  WHERE f."userId" = ctx.user_id
    AND f."archivedAt" IS NULL;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', w."name",
        'currency', w."currency"
      )
      ORDER BY w."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_wallets
  FROM gridlife."Wallet" w
  WHERE w."userId" = ctx.user_id;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'settings', jsonb_build_object(
        'currency', ctx.currency,
        'timezone', ctx.timezone,
        'budget_period', ctx.budget_period,
        'period_anchors', CASE WHEN ctx.budget_period = 'none' THEN NULL ELSE ctx.period_anchors END,
        'budget_target', CASE WHEN ctx.budget_target IS NOT NULL THEN ROUND(ctx.budget_target, 2) ELSE NULL END,
        'savings_floor', CASE WHEN ctx.savings_floor IS NOT NULL THEN ROUND(ctx.savings_floor, 2) ELSE NULL END,
        'study_sessions_per_week', ctx.study_sessions_per_week,
        'default_spend_wallet', ctx.default_spend_wallet,
        'floor_day_label', ctx.floor_day_label
      ),
      'categories', v_categories,
      'areas', v_areas,
      'checkin_fields', v_fields,
      'wallets', v_wallets
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.log_spend(p_items jsonb, p_date date default null)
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

    v_cat := gridlife._resolve_category(ctx.user_id, v_item->>'category');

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
-- Write Function: gridlife.add_task(title, due, kind, area, notes)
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
  v_area text;
  v_notes text := NULLIF(TRIM(notes), '');
  v_allowed_kinds text[] := ARRAY['task', 'decision', 'waiting'];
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

  v_area := gridlife._resolve_area(ctx.user_id, area);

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
  v_has_bible boolean := false;
  v_has_run_km boolean := false;
  v_has_run_sec boolean := false;
  v_has_study boolean := false;
  v_has_phone boolean := false;
  v_bible int;
  v_run_km numeric;
  v_run_sec int;
  v_study text;
  v_phone boolean;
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

  -- 1a. Top-level keys matching user's active CheckinField keys (or legacy camelCase aliases)
  FOR v_raw_key IN SELECT jsonb_object_keys(v_payload) LOOP
    IF v_raw_key = ANY(v_reserved_keys) THEN
      CONTINUE;
    END IF;

    v_lookup_key := CASE v_raw_key
      WHEN 'bibleRecapDay' THEN 'bible_recap_day'
      WHEN 'runKm'         THEN 'run_km'
      WHEN 'runSeconds'    THEN 'run_seconds'
      WHEN 'studySession'  THEN 'study_session'
      WHEN 'phoneOut'      THEN 'phone_out'
      ELSE LOWER(TRIM(v_raw_key))
    END;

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
      v_lookup_key := CASE v_raw_key
        WHEN 'bibleRecapDay' THEN 'bible_recap_day'
        WHEN 'runKm'         THEN 'run_km'
        WHEN 'runSeconds'    THEN 'run_seconds'
        WHEN 'studySession'  THEN 'study_session'
        WHEN 'phoneOut'      THEN 'phone_out'
        ELSE LOWER(TRIM(v_raw_key))
      END;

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

    -- Dual-write legacy columns when their field keys are updated
    v_has_bible := ('bible_recap_day' = ANY(v_staged_keys));
    v_has_run_km := ('run_km' = ANY(v_staged_keys));
    v_has_run_sec := ('run_seconds' = ANY(v_staged_keys));
    v_has_study := ('study_session' = ANY(v_staged_keys));
    v_has_phone := ('phone_out' = ANY(v_staged_keys));

    IF v_has_bible AND jsonb_typeof(v_staged_values->'bible_recap_day') <> 'null' THEN
      v_bible := (v_staged_values->>'bible_recap_day')::int;
    END IF;
    IF v_has_run_km AND jsonb_typeof(v_staged_values->'run_km') <> 'null' THEN
      v_run_km := ROUND((v_staged_values->>'run_km')::numeric, 2);
    END IF;
    IF v_has_run_sec AND jsonb_typeof(v_staged_values->'run_seconds') <> 'null' THEN
      v_run_sec := (v_staged_values->>'run_seconds')::int;
    END IF;
    IF v_has_study AND jsonb_typeof(v_staged_values->'study_session') <> 'null' THEN
      v_study := v_staged_values->>'study_session';
    END IF;
    IF v_has_phone AND jsonb_typeof(v_staged_values->'phone_out') <> 'null' THEN
      v_phone := (v_staged_values->>'phone_out')::boolean;
    ELSE
      v_phone := false;
    END IF;

    v_floor := COALESCE((v_payload->>'floor_day')::boolean, (v_payload->>'floorDay')::boolean, false);
    v_no_spend := COALESCE((v_payload->>'no_spend')::boolean, (v_payload->>'noSpend')::boolean, false);
    v_notes := NULLIF(TRIM(v_payload->>'notes'), '');

    INSERT INTO gridlife."DailyCheckin" (
      "id", "userId", "date", "values", "noSpend",
      "bibleRecapDay", "runKm", "runSeconds", "studySession",
      "floorDay", "phoneOut", "notes", "updatedAt"
    ) VALUES (
      gen_random_uuid()::text,
      ctx.user_id,
      v_date,
      v_merged_values,
      CASE WHEN v_has_no_spend THEN COALESCE(v_no_spend, false) ELSE false END,
      v_bible,
      v_run_km,
      v_run_sec,
      v_study,
      CASE WHEN v_has_floor THEN COALESCE(v_floor, false) ELSE false END,
      CASE WHEN v_has_phone THEN COALESCE(v_phone, false) ELSE false END,
      v_notes,
      CURRENT_TIMESTAMP
    )
    ON CONFLICT ("userId", "date") DO UPDATE SET
      "values"        = EXCLUDED."values",
      "noSpend"       = CASE WHEN v_has_no_spend THEN COALESCE(v_no_spend, false) ELSE gridlife."DailyCheckin"."noSpend" END,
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
