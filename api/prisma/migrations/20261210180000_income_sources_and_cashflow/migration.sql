-- ============================================================================
-- Part 1: Expand-Only Schema Additions & Adjustment Backfill (gridlife schema)
-- ============================================================================

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "isAdjustment" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PlannedTransaction" ADD COLUMN     "autoPost" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "category" TEXT;

-- AlterTable
ALTER TABLE "PlannedOccurrence" ADD COLUMN     "skippedAt" TIMESTAMP(3);

-- Backfill existing wallet opening balance and opening debt rows as adjustments
UPDATE "Transaction"
SET "isAdjustment" = true
WHERE "note" IN ('Initial balance', 'Opening debt');


-- ============================================================================
-- Part 2: SQL Helpers & Updated gridlife.* Assistant Interface
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS gridlife;

-- Replace 2-argument _resolve_category cleanly with single 4-argument overload
DROP FUNCTION IF EXISTS gridlife._resolve_category(text, text);

CREATE OR REPLACE FUNCTION gridlife._resolve_category(
  p_user_id text,
  p_category text,
  p_kind text DEFAULT NULL,
  p_default text DEFAULT 'other'
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_raw text := LOWER(NULLIF(TRIM(p_category), ''));
  v_slug text := COALESCE(v_raw, p_default);
  v_valid text;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM gridlife."Category" c
    WHERE c."userId" = p_user_id
      AND c."archivedAt" IS NULL
      AND c."slug" = v_slug
      AND (
        p_kind IS NULL
        OR (p_kind = 'income' AND c."kind" IN ('income', 'both'))
        OR (p_kind = 'expense' AND c."kind" IN ('expense', 'both'))
        OR (p_kind NOT IN ('income', 'expense') AND c."kind" = p_kind)
      )
  ) THEN
    RETURN v_slug;
  END IF;

  IF v_raw IS NULL THEN
    SELECT c."slug"
    INTO v_slug
    FROM gridlife."Category" c
    WHERE c."userId" = p_user_id
      AND c."archivedAt" IS NULL
      AND (
        p_kind IS NULL
        OR (p_kind = 'income' AND c."kind" IN ('income', 'both'))
        OR (p_kind = 'expense' AND c."kind" IN ('expense', 'both'))
      )
    ORDER BY (c."slug" = 'other') DESC, c."sortOrder" ASC, c."slug" ASC
    LIMIT 1;

    IF v_slug IS NOT NULL THEN
      RETURN v_slug;
    END IF;
    v_slug := p_default;
  END IF;

  SELECT string_agg(c."slug", ', ' ORDER BY c."sortOrder" ASC, c."slug" ASC)
  INTO v_valid
  FROM gridlife."Category" c
  WHERE c."userId" = p_user_id
    AND c."archivedAt" IS NULL
    AND (
      p_kind IS NULL
      OR (p_kind = 'income' AND c."kind" IN ('income', 'both'))
      OR (p_kind = 'expense' AND c."kind" IN ('expense', 'both'))
      OR (p_kind NOT IN ('income', 'expense') AND c."kind" = p_kind)
    );

  RAISE EXCEPTION 'Unknown category "%". Valid categories: %',
    v_slug,
    COALESCE(v_valid, '(none)');
END;
$$;

-- Helper: generate occurrence dates for active PlannedTransaction rows by type
CREATE OR REPLACE FUNCTION gridlife._planned_occurrences(
  p_user_id text,
  p_type text,
  p_from date,
  p_to date
)
RETURNS TABLE (
  planned_id text,
  due_date date,
  amount numeric,
  note text,
  category text,
  auto_post boolean,
  from_wallet_id text,
  to_wallet_id text,
  wallet_name text,
  wallet_currency text,
  created_at timestamp(3)
)
LANGUAGE sql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
  WITH active_rules AS (
    SELECT
      pt."id",
      pt."type",
      pt."kind",
      pt."amount",
      pt."note",
      pt."category",
      pt."autoPost",
      pt."fromWalletId",
      pt."toWalletId",
      pt."scheduledDate",
      pt."frequency",
      pt."scheduleDays",
      GREATEST(
        COALESCE(pt."startDate", (pt."createdAt" AT TIME ZONE 'UTC')::date),
        p_from
      ) AS eff_start,
      LEAST(COALESCE(pt."endDate", p_to), p_to) AS eff_end,
      pt."createdAt",
      CASE WHEN pt."type" = 'income' THEN tw."name" ELSE fw."name" END AS wallet_name,
      CASE WHEN pt."type" = 'income' THEN tw."currency" ELSE fw."currency" END AS wallet_currency
    FROM gridlife."PlannedTransaction" pt
    LEFT JOIN gridlife."Wallet" fw ON fw."id" = pt."fromWalletId"
    LEFT JOIN gridlife."Wallet" tw ON tw."id" = pt."toWalletId"
    WHERE pt."userId" = p_user_id
      AND pt."active" = true
      AND (p_type IS NULL OR pt."type" = p_type)
  ),
  occurrences AS (
    -- One-off scheduled rules
    SELECT
      r."id" AS planned_id,
      r."scheduledDate" AS due_date,
      r."amount",
      r."note",
      r."category",
      r."autoPost" AS auto_post,
      r."fromWalletId" AS from_wallet_id,
      r."toWalletId" AS to_wallet_id,
      r.wallet_name,
      r.wallet_currency,
      r."createdAt" AS created_at
    FROM active_rules r
    WHERE r."kind" = 'scheduled'
      AND r."scheduledDate" IS NOT NULL
      AND r."scheduledDate" BETWEEN p_from AND p_to

    UNION ALL

    -- Weekly recurring rules
    SELECT
      r."id" AS planned_id,
      gs::date AS due_date,
      r."amount",
      r."note",
      r."category",
      r."autoPost" AS auto_post,
      r."fromWalletId" AS from_wallet_id,
      r."toWalletId" AS to_wallet_id,
      r.wallet_name,
      r.wallet_currency,
      r."createdAt" AS created_at
    FROM active_rules r
    CROSS JOIN LATERAL generate_series(r.eff_start, r.eff_end, interval '1 day') AS gs
    WHERE r."kind" = 'recurring'
      AND r."frequency" = 'weekly'
      AND r.eff_start <= r.eff_end
      AND COALESCE(r."scheduleDays"->'weekly', '[]'::jsonb) @> jsonb_build_array(EXTRACT(DOW FROM gs)::int)

    UNION ALL

    -- Monthly recurring rules (clamped to month length, distinct per month)
    SELECT
      r."id" AS planned_id,
      occ.candidate AS due_date,
      r."amount",
      r."note",
      r."category",
      r."autoPost" AS auto_post,
      r."fromWalletId" AS from_wallet_id,
      r."toWalletId" AS to_wallet_id,
      r.wallet_name,
      r.wallet_currency,
      r."createdAt" AS created_at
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

    -- Yearly recurring rules (clamped to month length, distinct per year)
    SELECT
      r."id" AS planned_id,
      occ.candidate AS due_date,
      r."amount",
      r."note",
      r."category",
      r."autoPost" AS auto_post,
      r."fromWalletId" AS from_wallet_id,
      r."toWalletId" AS to_wallet_id,
      r.wallet_name,
      r.wallet_currency,
      r."createdAt" AS created_at
    FROM active_rules r
    CROSS JOIN LATERAL generate_series(
      EXTRACT(YEAR FROM r.eff_start)::int,
      EXTRACT(YEAR FROM r.eff_end)::int
    ) AS yr
    CROSS JOIN LATERAL (
      SELECT DISTINCT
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
    o."category",
    o.auto_post,
    o.from_wallet_id,
    o.to_wallet_id,
    o.wallet_name,
    o.wallet_currency,
    o.created_at
  FROM occurrences o
  ORDER BY o.due_date ASC, o.created_at ASC, o.planned_id ASC;
$$;

-- Helper: normalize a recurring PlannedTransaction rule to a monthly amount
-- (Parity with TypeScript normalizeRuleToMonthly in finance.utils.ts)
CREATE OR REPLACE FUNCTION gridlife._normalize_rule_monthly(
  p_kind text,
  p_amount numeric,
  p_frequency text,
  p_schedule_days jsonb
)
RETURNS numeric
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_cnt int;
BEGIN
  IF p_kind IS DISTINCT FROM 'recurring' OR p_frequency IS NULL OR p_schedule_days IS NULL THEN
    RETURN 0;
  END IF;

  IF p_frequency = 'weekly' THEN
    SELECT COUNT(DISTINCT (val::int))::int
    INTO v_cnt
    FROM jsonb_array_elements_text(COALESCE(p_schedule_days->'weekly', '[]'::jsonb)) AS val;
    RETURN COALESCE(v_cnt, 0) * p_amount * (52.0 / 12.0);
  END IF;

  IF p_frequency = 'monthly' THEN
    SELECT COUNT(DISTINCT (val::int))::int
    INTO v_cnt
    FROM jsonb_array_elements_text(COALESCE(p_schedule_days->'monthly', '[]'::jsonb)) AS val;
    RETURN COALESCE(v_cnt, 0) * p_amount;
  END IF;

  IF p_frequency = 'yearly' THEN
    v_cnt := jsonb_array_length(COALESCE(p_schedule_days->'yearly', '[]'::jsonb));
    RETURN COALESCE(v_cnt, 0) * p_amount / 12.0;
  END IF;

  RETURN 0;
END;
$$;

-- Helper: compact human/assistant schedule label for claude_config()
CREATE OR REPLACE FUNCTION gridlife._format_planned_schedule(
  p_kind text,
  p_scheduled_date date,
  p_frequency text,
  p_schedule_days jsonb
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_weekdays text[] := ARRAY['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  v_parts text;
BEGIN
  IF p_kind = 'scheduled' THEN
    RETURN 'once ' || COALESCE(p_scheduled_date::text, '?');
  END IF;

  IF p_frequency = 'weekly' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'weekly') THEN
    SELECT string_agg(
      COALESCE(v_weekdays[(val::int) + 1], val),
      ', '
      ORDER BY (val::int) ASC
    )
    INTO v_parts
    FROM (
      SELECT DISTINCT d_txt AS val
      FROM jsonb_array_elements_text(p_schedule_days->'weekly') AS d_txt
    ) s;
    RETURN 'weekly ' || COALESCE(v_parts, '');
  END IF;

  IF p_frequency = 'monthly' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'monthly') THEN
    SELECT string_agg(val, ', ' ORDER BY (val::int) ASC)
    INTO v_parts
    FROM (
      SELECT DISTINCT d_txt AS val
      FROM jsonb_array_elements_text(p_schedule_days->'monthly') AS d_txt
    ) s;
    RETURN 'monthly ' || COALESCE(v_parts, '');
  END IF;

  IF p_frequency = 'yearly' AND p_schedule_days IS NOT NULL AND (p_schedule_days ? 'yearly') THEN
    SELECT string_agg(
      (entry->>'month') || '/' || (entry->>'day'),
      ', '
      ORDER BY ((entry->>'month')::int) ASC, ((entry->>'day')::int) ASC
    )
    INTO v_parts
    FROM jsonb_array_elements(p_schedule_days->'yearly') AS entry;
    RETURN 'yearly ' || COALESCE(v_parts, '');
  END IF;

  RETURN 'recurring';
END;
$$;

-- Helper: ±7-day auto-link of new non-adjustment income to earliest expected occurrence
-- (Parity with TypeScript PlannedTransactionsService.autoLinkExpectedIncome)
CREATE OR REPLACE FUNCTION gridlife._auto_link_income(
  p_user_id text,
  p_tx_id text,
  p_tx_date date,
  p_category text,
  p_to_wallet_id text,
  OUT linked boolean,
  OUT rule_note text,
  OUT due_date date
)
LANGUAGE plpgsql
VOLATILE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_cand record;
BEGIN
  linked := false;
  rule_note := NULL;
  due_date := NULL;

  IF p_tx_id IS NULL OR p_tx_date IS NULL OR p_category IS NULL OR p_to_wallet_id IS NULL THEN
    RETURN;
  END IF;

  SELECT
    o.planned_id,
    o.due_date,
    o.note
  INTO v_cand
  FROM gridlife._planned_occurrences(
    p_user_id,
    'income',
    p_tx_date - 7,
    p_tx_date + 7
  ) o
  WHERE o.auto_post = false
    AND o.to_wallet_id = p_to_wallet_id
    AND COALESCE(NULLIF(TRIM(o.category), ''), 'income') = p_category
    AND NOT EXISTS (
      SELECT 1
      FROM gridlife."PlannedOccurrence" po
      WHERE po."plannedTransactionId" = o.planned_id
        AND po."dueDate" = o.due_date
        AND (po."transactionId" IS NOT NULL OR po."skippedAt" IS NOT NULL)
    )
  ORDER BY o.due_date ASC, o.created_at ASC, o.planned_id ASC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  INSERT INTO gridlife."PlannedOccurrence" (
    "id", "plannedTransactionId", "dueDate", "transactionId", "skippedAt"
  ) VALUES (
    gen_random_uuid()::text,
    v_cand.planned_id,
    v_cand.due_date,
    p_tx_id,
    NULL
  )
  ON CONFLICT ("plannedTransactionId", "dueDate") DO UPDATE
  SET "transactionId" = EXCLUDED."transactionId",
      "skippedAt" = NULL
  WHERE gridlife."PlannedOccurrence"."transactionId" IS NULL
    AND gridlife."PlannedOccurrence"."skippedAt" IS NULL;

  IF FOUND THEN
    linked := true;
    rule_note := v_cand.note;
    due_date := v_cand.due_date;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_flex(p_date date default null)
-- Excludes isAdjustment = true (output shape unchanged)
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
    AND t."isAdjustment" = false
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
    AND t."isAdjustment" = false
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
-- Read Function: gridlife.claude_payday(p_date date default null)
-- Excludes isAdjustment = true from month_spend_by_category (output shape unchanged)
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
        AND t."isAdjustment" = false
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
-- Write Function: gridlife.log_income(amount, wallet, note, p_date, category)
-- Drop 4-arg overload first so there is exactly 1 overload and 2-5 arg calls work
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS gridlife.log_income(numeric, text, text, date);

CREATE OR REPLACE FUNCTION gridlife.log_income(
  amount numeric,
  wallet text,
  note text DEFAULT NULL,
  p_date date DEFAULT NULL,
  category text DEFAULT NULL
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
  v_cat text;
  v_note text := NULLIF(TRIM(note), '');
  v_tx_id text := gen_random_uuid()::text;
  v_link record;
  v_balance numeric;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  IF v_amount IS NULL OR v_amount < 0.01 THEN
    RAISE EXCEPTION 'Income amount must be at least 0.01';
  END IF;

  SELECT * INTO v_wallet FROM gridlife._resolve_wallet(ctx.user_id, wallet);
  v_cat := gridlife._resolve_category(ctx.user_id, category, 'income', 'income');

  INSERT INTO gridlife."Transaction" (
    "id", "userId", "toWalletId", "amount", "type",
    "category", "excludeFromFlex", "isAdjustment", "note", "date"
  ) VALUES (
    v_tx_id,
    ctx.user_id,
    v_wallet.wallet_id,
    v_amount,
    'income',
    v_cat,
    false,
    false,
    v_note,
    v_date
  );

  SELECT * INTO v_link
  FROM gridlife._auto_link_income(
    ctx.user_id,
    v_tx_id,
    v_date,
    v_cat,
    v_wallet.wallet_id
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
      'category', v_cat,
      'wallet', v_wallet.wallet_name,
      'balance', v_balance,
      'received', CASE
        WHEN v_link.linked THEN jsonb_build_object(
          'note', v_link.rule_note,
          'due', v_link.due_date
        )
        ELSE NULL
      END,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_config()
-- Additive keys: income_sources, expected_income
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
  v_income_sources jsonb;
  v_expected_income jsonb;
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
        'slug', c."slug",
        'name', c."name"
      )
      ORDER BY (c."kind" = 'income') DESC, c."sortOrder" ASC, c."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_income_sources
  FROM gridlife."Category" c
  WHERE c."userId" = ctx.user_id
    AND c."archivedAt" IS NULL
    AND c."kind" IN ('income', 'both');

  SELECT COALESCE(
    jsonb_agg(
      jsonb_strip_nulls(
        jsonb_build_object(
          'note', pt."note",
          'category', COALESCE(NULLIF(TRIM(pt."category"), ''), 'income'),
          'amount', ROUND(pt."amount", 2),
          'schedule', gridlife._format_planned_schedule(
            pt."kind",
            pt."scheduledDate",
            pt."frequency",
            pt."scheduleDays"
          ),
          'wallet', tw."name",
          'auto_post', pt."autoPost"
        )
      )
      ORDER BY pt."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_expected_income
  FROM gridlife."PlannedTransaction" pt
  LEFT JOIN gridlife."Wallet" tw ON tw."id" = pt."toWalletId"
  WHERE pt."userId" = ctx.user_id
    AND pt."active" = true
    AND pt."type" = 'income'
    AND (pt."endDate" IS NULL OR pt."endDate" >= ctx.today)
    AND (
      pt."kind" = 'recurring'
      OR (
        pt."kind" = 'scheduled'
        AND pt."scheduledDate" IS NOT NULL
        AND (
          (pt."autoPost" = true AND pt."scheduledDate" > ctx.today)
          OR (
            pt."autoPost" = false
            AND NOT EXISTS (
              SELECT 1
              FROM gridlife."PlannedOccurrence" po
              WHERE po."plannedTransactionId" = pt."id"
                AND po."dueDate" = pt."scheduledDate"
                AND (po."transactionId" IS NOT NULL OR po."skippedAt" IS NOT NULL)
            )
          )
        )
      )
    );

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
      'income_sources', v_income_sources,
      'expected_income', v_expected_income,
      'areas', v_areas,
      'checkin_fields', v_fields,
      'wallets', v_wallets
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_cashflow(p_date date default null)
-- Compact cash-flow summary matching GET /finance/summary
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_cashflow(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  v_month_str text;
  v_month_start date;
  v_month_end date;
  v_balance numeric;
  v_received numeric;
  v_by_source jsonb;
  v_expected numeric;
  v_spent_planned numeric;
  v_spent_everyday numeric;
  v_spent_total numeric;
  v_mtd_net numeric;
  v_pm_income numeric;
  v_pm_bills numeric;
  v_pm_discretionary numeric;
  v_pm_net numeric;
  v_savings_rate numeric;
  v_other_currencies jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);
  v_month_str := to_char(v_date, 'YYYY-MM');
  v_month_start := date_trunc('month', v_date)::date;
  v_month_end := (date_trunc('month', v_date) + interval '1 month - 1 day')::date;

  -- Current base-currency balance across all base-currency wallets
  SELECT COALESCE(ROUND(SUM(COALESCE(inc.total, 0) - COALESCE(outg.total, 0)), 2), 0)
  INTO v_balance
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
  WHERE w."userId" = ctx.user_id
    AND w."currency" = ctx.currency;

  -- Month received income & per-source breakdown (excluding adjustments and transfers)
  SELECT
    COALESCE(ROUND(SUM(s.total), 2), 0),
    CASE WHEN COUNT(*) > 0 THEN jsonb_object_agg(s.src, s.total) ELSE NULL END
  INTO v_received, v_by_source
  FROM (
    SELECT
      COALESCE(NULLIF(TRIM(t."category"), ''), 'income') AS src,
      ROUND(SUM(t."amount"), 2) AS total
    FROM gridlife."Transaction" t
    LEFT JOIN gridlife."Wallet" tw ON tw."id" = t."toWalletId"
    WHERE t."userId" = ctx.user_id
      AND t."type" = 'income'
      AND t."isAdjustment" = false
      AND COALESCE(tw."currency", ctx.currency) = ctx.currency
      AND t."date" BETWEEN v_month_start AND v_month_end
    GROUP BY COALESCE(NULLIF(TRIM(t."category"), ''), 'income')
    ORDER BY total DESC, src ASC
  ) s;

  -- Month still-expected income (unreceived/unskipped autoPost=false + future unposted autoPost=true)
  SELECT COALESCE(ROUND(SUM(o.amount), 2), 0)
  INTO v_expected
  FROM gridlife._planned_occurrences(ctx.user_id, 'income', v_month_start, v_month_end) o
  WHERE COALESCE(o.wallet_currency, ctx.currency) = ctx.currency
    AND (
      (
        o.auto_post = false
        AND NOT EXISTS (
          SELECT 1
          FROM gridlife."PlannedOccurrence" po
          WHERE po."plannedTransactionId" = o.planned_id
            AND po."dueDate" = o.due_date
            AND (po."transactionId" IS NOT NULL OR po."skippedAt" IS NOT NULL)
        )
      )
      OR (
        o.auto_post = true
        AND o.due_date > v_date
        AND NOT EXISTS (
          SELECT 1
          FROM gridlife."PlannedOccurrence" po
          WHERE po."plannedTransactionId" = o.planned_id
            AND po."dueDate" = o.due_date
        )
      )
    );

  -- Month expenses split into planned (linked to PlannedOccurrence) and everyday (excluding adjustments)
  SELECT
    COALESCE(
      ROUND(
        SUM(t."amount") FILTER (
          WHERE EXISTS (
            SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
          )
        ),
        2
      ),
      0
    ),
    COALESCE(
      ROUND(
        SUM(t."amount") FILTER (
          WHERE NOT EXISTS (
            SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
          )
        ),
        2
      ),
      0
    )
  INTO v_spent_planned, v_spent_everyday
  FROM gridlife."Transaction" t
  LEFT JOIN gridlife."Wallet" fw ON fw."id" = t."fromWalletId"
  WHERE t."userId" = ctx.user_id
    AND t."type" = 'expense'
    AND t."isAdjustment" = false
    AND COALESCE(fw."currency", ctx.currency) = ctx.currency
    AND t."date" BETWEEN v_month_start AND v_month_end;

  v_spent_total := ROUND(v_spent_planned + v_spent_everyday, 2);
  v_mtd_net := ROUND(v_received - v_spent_total, 2);

  -- Normalized monthly amounts from active recurring rules
  SELECT COALESCE(
    ROUND(
      SUM(gridlife._normalize_rule_monthly(pt."kind", pt."amount", pt."frequency", pt."scheduleDays")),
      2
    ),
    0
  )
  INTO v_pm_income
  FROM gridlife."PlannedTransaction" pt
  LEFT JOIN gridlife."Wallet" tw ON tw."id" = pt."toWalletId"
  WHERE pt."userId" = ctx.user_id
    AND pt."active" = true
    AND pt."type" = 'income'
    AND pt."kind" = 'recurring'
    AND (pt."endDate" IS NULL OR pt."endDate" >= v_date)
    AND COALESCE(tw."currency", ctx.currency) = ctx.currency;

  SELECT COALESCE(
    ROUND(
      SUM(gridlife._normalize_rule_monthly(pt."kind", pt."amount", pt."frequency", pt."scheduleDays")),
      2
    ),
    0
  )
  INTO v_pm_bills
  FROM gridlife."PlannedTransaction" pt
  LEFT JOIN gridlife."Wallet" fw ON fw."id" = pt."fromWalletId"
  WHERE pt."userId" = ctx.user_id
    AND pt."active" = true
    AND pt."type" = 'expense'
    AND pt."kind" = 'recurring'
    AND (pt."endDate" IS NULL OR pt."endDate" >= v_date)
    AND COALESCE(fw."currency", ctx.currency) = ctx.currency;

  IF ctx.budget_period <> 'none' AND ctx.budget_target IS NOT NULL THEN
    v_pm_discretionary := ROUND(
      ctx.budget_target * CASE ctx.budget_period
        WHEN 'monthly' THEN 1.0
        WHEN 'semi_monthly' THEN 2.0
        WHEN 'biweekly' THEN (26.0 / 12.0)
        WHEN 'weekly' THEN (52.0 / 12.0)
        ELSE 1.0
      END,
      2
    );
  ELSE
    SELECT COALESCE(ROUND(SUM(t."amount") / 3.0, 2), 0)
    INTO v_pm_discretionary
    FROM gridlife."Transaction" t
    LEFT JOIN gridlife."Wallet" fw ON fw."id" = t."fromWalletId"
    LEFT JOIN gridlife."Category" cat
      ON cat."userId" = t."userId" AND cat."slug" = t."category"
    WHERE t."userId" = ctx.user_id
      AND t."type" = 'expense'
      AND t."isAdjustment" = false
      AND t."excludeFromFlex" = false
      AND COALESCE(fw."currency", ctx.currency) = ctx.currency
      AND COALESCE(cat."countsTowardBudget", true) = true
      AND t."date" BETWEEN (v_date - 89) AND v_date
      AND NOT EXISTS (
        SELECT 1 FROM gridlife."PlannedOccurrence" po WHERE po."transactionId" = t."id"
      );
  END IF;

  v_pm_net := ROUND(v_pm_income - v_pm_bills - v_pm_discretionary, 2);
  IF v_pm_income > 0 THEN
    v_savings_rate := ROUND(v_pm_net / v_pm_income, 2);
  END IF;

  -- Non-base currencies listed separately (never mixed without FX)
  WITH other_curs AS (
    SELECT DISTINCT w."currency" AS cur
    FROM gridlife."Wallet" w
    WHERE w."userId" = ctx.user_id
      AND w."currency" <> ctx.currency
  ),
  other_stats AS (
    SELECT
      oc.cur,
      (
        SELECT COALESCE(ROUND(SUM(COALESCE(inc.total, 0) - COALESCE(outg.total, 0)), 2), 0)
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
        WHERE w."userId" = ctx.user_id AND w."currency" = oc.cur
      ) AS bal,
      (
        SELECT COALESCE(ROUND(SUM(t."amount"), 2), 0)
        FROM gridlife."Transaction" t
        JOIN gridlife."Wallet" tw ON tw."id" = t."toWalletId"
        WHERE t."userId" = ctx.user_id
          AND t."type" = 'income'
          AND t."isAdjustment" = false
          AND tw."currency" = oc.cur
          AND t."date" BETWEEN v_month_start AND v_month_end
      ) AS rec,
      (
        SELECT COALESCE(ROUND(SUM(t."amount"), 2), 0)
        FROM gridlife."Transaction" t
        JOIN gridlife."Wallet" fw ON fw."id" = t."fromWalletId"
        WHERE t."userId" = ctx.user_id
          AND t."type" = 'expense'
          AND t."isAdjustment" = false
          AND fw."currency" = oc.cur
          AND t."date" BETWEEN v_month_start AND v_month_end
      ) AS sp
    FROM other_curs oc
    ORDER BY oc.cur ASC
  )
  SELECT CASE
    WHEN COUNT(*) > 0 THEN jsonb_object_agg(
      os.cur,
      jsonb_strip_nulls(
        jsonb_build_object(
          'balance', os.bal,
          'received', NULLIF(os.rec, 0),
          'spent', NULLIF(os.sp, 0)
        )
      )
    )
    ELSE NULL
  END
  INTO v_other_currencies
  FROM other_stats os;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'month', v_month_str,
      'currency', ctx.currency,
      'balance', v_balance,
      'mtd', jsonb_build_object(
        'received', v_received,
        'by_source', v_by_source,
        'expected', v_expected,
        'spent', jsonb_build_object(
          'planned', v_spent_planned,
          'everyday', v_spent_everyday,
          'total', v_spent_total
        ),
        'net', v_mtd_net
      ),
      'per_month', jsonb_build_object(
        'income', v_pm_income,
        'bills', v_pm_bills,
        'discretionary', v_pm_discretionary,
        'net', v_pm_net,
        'savings_rate', v_savings_rate
      ),
      'projected', jsonb_build_object(
        'm3', ROUND(v_balance + (3 * v_pm_net), 2),
        'm6', ROUND(v_balance + (6 * v_pm_net), 2),
        'm12', ROUND(v_balance + (12 * v_pm_net), 2)
      ),
      'other_currencies', v_other_currencies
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
