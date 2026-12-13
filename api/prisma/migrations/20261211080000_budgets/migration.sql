-- ============================================================================
-- Part 1: Expand-Only Schema Additions for Layered Budgets (gridlife schema)
-- ============================================================================

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "budgetId" TEXT;

-- CreateTable
CREATE TABLE "Budget" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "period" TEXT NOT NULL,
    "startDate" DATE,
    "endDate" DATE,
    "categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "color" TEXT NOT NULL DEFAULT '#00ffff',
    "icon" TEXT NOT NULL DEFAULT 'target',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Budget_userId_archivedAt_sortOrder_idx" ON "Budget"("userId", "archivedAt", "sortOrder");

-- CreateIndex: Unique (userId, name) among non-archived budgets (case-insensitive)
CREATE UNIQUE INDEX "Budget_userId_name_active_key"
  ON "Budget"("userId", LOWER("name"))
  WHERE "archivedAt" IS NULL;

-- CreateIndex
CREATE INDEX "Transaction_budgetId_idx" ON "Transaction"("budgetId");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_budgetId_fkey" FOREIGN KEY ("budgetId") REFERENCES "Budget"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Budget" ADD CONSTRAINT "Budget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ============================================================================
-- Part 2: SQL Budget Helpers & Updated gridlife.* Assistant Interface
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS gridlife;

-- Helper: resolve window bounds and remaining days for a Budget row
-- (Parity with TypeScript resolveBudgetWindow in api/src/budgets/budgets.utils.ts)
CREATE OR REPLACE FUNCTION gridlife._budget_window(
  p_date date,
  p_budget_period text,
  p_start_date date,
  p_end_date date,
  p_user_budget_period text,
  p_user_period_anchors jsonb,
  OUT win_start date,
  OUT win_end date,
  OUT days_left int
)
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  v_bounds record;
BEGIN
  IF p_budget_period = 'once' THEN
    win_start := p_start_date;
    win_end := p_end_date;
    IF win_start IS NULL OR win_end IS NULL THEN
      days_left := 0;
      RETURN;
    END IF;
    IF p_date > win_end THEN
      days_left := 0;
    ELSE
      days_left := (win_end - GREATEST(p_date, win_start)) + 1;
    END IF;
    RETURN;
  END IF;

  IF p_budget_period = 'weekly' THEN
    SELECT * INTO v_bounds
    FROM gridlife._budget_period_bounds(p_date, 'weekly', '{"weekStart": 1}'::jsonb);
    win_start := v_bounds.curr_start;
    win_end := v_bounds.curr_end;
    days_left := (win_end - p_date) + 1;
    RETURN;
  END IF;

  IF p_budget_period = 'monthly' THEN
    win_start := date_trunc('month', p_date)::date;
    win_end := (date_trunc('month', p_date) + interval '1 month - 1 day')::date;
    days_left := (win_end - p_date) + 1;
    RETURN;
  END IF;

  -- 'budget_period' (uses flex bounds; falls back to calendar month when overall budgetPeriod = 'none')
  IF COALESCE(p_user_budget_period, 'monthly') = 'none' THEN
    win_start := date_trunc('month', p_date)::date;
    win_end := (date_trunc('month', p_date) + interval '1 month - 1 day')::date;
  ELSE
    SELECT * INTO v_bounds
    FROM gridlife._budget_period_bounds(
      p_date,
      COALESCE(p_user_budget_period, 'monthly'),
      p_user_period_anchors
    );
    win_start := v_bounds.curr_start;
    win_end := v_bounds.curr_end;
  END IF;
  days_left := (win_end - p_date) + 1;
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_budgets(p_date date default null)
-- Returns active budgets sorted by pct desc (compact, zero UUIDs, zero nulls)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION gridlife.claude_budgets(p_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = gridlife, pg_catalog
AS $$
DECLARE
  ctx record;
  v_date date;
  v_res jsonb;
BEGIN
  SELECT * INTO ctx FROM gridlife._claude_context();
  v_date := COALESCE(p_date, ctx.today);

  WITH active_budgets AS (
    SELECT
      b."id",
      b."name",
      b."amount",
      b."categories",
      b."sortOrder",
      b."createdAt",
      w.win_start,
      w.win_end,
      w.days_left
    FROM gridlife."Budget" b
    CROSS JOIN LATERAL gridlife._budget_window(
      v_date,
      b."period",
      b."startDate",
      b."endDate",
      ctx.budget_period,
      ctx.period_anchors
    ) w
    WHERE b."userId" = ctx.user_id
      AND b."archivedAt" IS NULL
      AND w.win_start IS NOT NULL
      AND w.win_end IS NOT NULL
  ),
  computed AS (
    SELECT
      ab."name",
      ROUND(ab."amount", 2) AS amt,
      COALESCE(
        ROUND(
          (
            SELECT SUM(t."amount")
            FROM gridlife."Transaction" t
            WHERE t."userId" = ctx.user_id
              AND t."type" = 'expense'
              AND t."isAdjustment" = false
              AND t."date" BETWEEN ab.win_start AND ab.win_end
              AND (
                t."budgetId" = ab."id"
                OR (
                  t."budgetId" IS NULL
                  AND t."category" = ANY(COALESCE(ab."categories", ARRAY[]::text[]))
                )
              )
          ),
          2
        ),
        0
      ) AS sp,
      ab.win_start,
      ab.win_end,
      ab.days_left,
      ab."sortOrder",
      ab."createdAt"
    FROM active_budgets ab
  ),
  metrics AS (
    SELECT
      c."name",
      c.amt,
      c.sp,
      ROUND(c.amt - c.sp, 2) AS lft,
      CASE WHEN c.amt > 0 THEN ROUND((c.sp / c.amt) * 100.0, 2) ELSE 0 END AS pct,
      CASE WHEN c.amt > 0 THEN (c.sp / c.amt) ELSE 0 END AS raw_ratio,
      CASE
        WHEN c.sp > c.amt THEN 'over'
        WHEN c.sp * 100 >= c.amt * 80 THEN 'warning'
        ELSE 'ok'
      END AS st,
      c.win_start,
      c.win_end,
      CASE
        WHEN c.days_left > 0 THEN ROUND(GREATEST(c.amt - c.sp, 0) / c.days_left, 2)
        ELSE 0
      END AS per_day_lft,
      c."sortOrder",
      c."createdAt"
    FROM computed c
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'name', m."name",
        'amount', trim_scale(m.amt),
        'spent', trim_scale(m.sp),
        'left', trim_scale(m.lft),
        'pct', trim_scale(m.pct),
        'status', m.st,
        'window', jsonb_build_object(
          'start', m.win_start,
          'end', m.win_end
        ),
        'per_day_left', trim_scale(m.per_day_lft)
      )
      ORDER BY m.raw_ratio DESC, m."sortOrder" ASC, m."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_res
  FROM metrics m;

  RETURN v_res;
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.log_spend(p_items jsonb, p_date date default null)
-- Additive: optional item "budget" (case-insensitive; unknown -> unmatched)
-- and top-level "budgets" [{name, left, status}] only when a budget was hit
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
  v_budget_req text;
  v_budget_id text;
  v_tx_id text;
  v_inserted_ids text[] := ARRAY[]::text[];
  v_unmatched_budgets jsonb := '[]'::jsonb;
  v_hit_budgets jsonb;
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

    v_cat := gridlife._resolve_category(ctx.user_id, v_item->>'category', 'expense', 'other');

    v_wallet_req := COALESCE(NULLIF(TRIM(v_item->>'wallet'), ''), ctx.default_spend_wallet);
    SELECT * INTO v_wallet FROM gridlife._resolve_wallet(ctx.user_id, v_wallet_req);

    v_excl := COALESCE(
      (v_item->>'exclude_flex')::boolean,
      (v_item->>'excludeFromFlex')::boolean,
      false
    );
    v_note := NULLIF(TRIM(v_item->>'note'), '');

    v_budget_id := NULL;
    IF (v_item ? 'budget') AND jsonb_typeof(v_item->'budget') <> 'null' THEN
      v_budget_req := NULLIF(TRIM(v_item->>'budget'), '');
      IF v_budget_req IS NOT NULL THEN
        SELECT b."id"
        INTO v_budget_id
        FROM gridlife."Budget" b
        WHERE b."userId" = ctx.user_id
          AND b."archivedAt" IS NULL
          AND LOWER(b."name") = LOWER(v_budget_req)
        LIMIT 1;

        IF v_budget_id IS NULL THEN
          IF NOT (v_unmatched_budgets @> jsonb_build_array(v_budget_req)) THEN
            v_unmatched_budgets := v_unmatched_budgets || jsonb_build_array(v_budget_req);
          END IF;
        END IF;
      END IF;
    END IF;

    v_tx_id := gen_random_uuid()::text;

    INSERT INTO gridlife."Transaction" (
      "id", "userId", "fromWalletId", "budgetId", "amount", "type",
      "category", "excludeFromFlex", "isAdjustment", "note", "date"
    ) VALUES (
      v_tx_id,
      ctx.user_id,
      v_wallet.wallet_id,
      v_budget_id,
      v_amount,
      'expense',
      v_cat,
      v_excl,
      false,
      v_note,
      v_date
    );

    v_inserted_ids := array_append(v_inserted_ids, v_tx_id);
    v_count := v_count + 1;
    v_total := v_total + v_amount;
  END LOOP;

  IF COALESCE(array_length(v_inserted_ids, 1), 0) > 0 THEN
    WITH hit AS (
      SELECT
        b."id",
        b."name",
        ROUND(b."amount", 2) AS amt,
        b."categories",
        b."sortOrder",
        b."createdAt",
        w.win_start,
        w.win_end
      FROM gridlife."Budget" b
      CROSS JOIN LATERAL gridlife._budget_window(
        v_date,
        b."period",
        b."startDate",
        b."endDate",
        ctx.budget_period,
        ctx.period_anchors
      ) w
      WHERE b."userId" = ctx.user_id
        AND b."archivedAt" IS NULL
        AND w.win_start IS NOT NULL
        AND w.win_end IS NOT NULL
        AND v_date BETWEEN w.win_start AND w.win_end
        AND EXISTS (
          SELECT 1
          FROM gridlife."Transaction" it
          WHERE it."id" = ANY(v_inserted_ids)
            AND (
              it."budgetId" = b."id"
              OR (
                it."budgetId" IS NULL
                AND it."category" = ANY(COALESCE(b."categories", ARRAY[]::text[]))
              )
            )
        )
    ),
    totals AS (
      SELECT
        h."name",
        h.amt,
        COALESCE(
          ROUND(
            (
              SELECT SUM(t."amount")
              FROM gridlife."Transaction" t
              WHERE t."userId" = ctx.user_id
                AND t."type" = 'expense'
                AND t."isAdjustment" = false
                AND t."date" BETWEEN h.win_start AND h.win_end
                AND (
                  t."budgetId" = h."id"
                  OR (
                    t."budgetId" IS NULL
                    AND t."category" = ANY(COALESCE(h."categories", ARRAY[]::text[]))
                  )
                )
            ),
            2
          ),
          0
        ) AS sp,
        h."sortOrder",
        h."createdAt"
      FROM hit h
    )
    SELECT jsonb_agg(
      jsonb_build_object(
        'name', tot."name",
        'left', trim_scale(ROUND(tot.amt - tot.sp, 2)),
        'status', CASE
          WHEN tot.sp > tot.amt THEN 'over'
          WHEN tot.sp * 100 >= tot.amt * 80 THEN 'warning'
          ELSE 'ok'
        END
      )
      ORDER BY (CASE WHEN tot.amt > 0 THEN tot.sp / tot.amt ELSE 0 END) DESC, tot."sortOrder" ASC, tot."createdAt" ASC
    )
    INTO v_hit_budgets
    FROM totals tot;
  END IF;

  RETURN jsonb_strip_nulls(
    jsonb_build_object(
      'date', v_date,
      'logged', v_count,
      'total', trim_scale(ROUND(v_total, 2)),
      'budgets', v_hit_budgets,
      'unmatched', CASE
        WHEN jsonb_array_length(v_unmatched_budgets) > 0 THEN v_unmatched_budgets
        ELSE NULL
      END,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Write Function: gridlife.checkin(p jsonb, p_date date default null)
-- Passes spend items through log_spend; forwards additive "budgets" & unmatched.budgets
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
  v_unmatched_budgets jsonb := '[]'::jsonb;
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

  -- 4. Spend items: reuse log_spend (forwarding budgets and unmatched budgets)
  IF (v_payload ? 'spend') AND jsonb_typeof(v_payload->'spend') = 'array' AND jsonb_array_length(v_payload->'spend') > 0 THEN
    v_spend_res := gridlife.log_spend(v_payload->'spend', v_date);
    IF v_spend_res IS NOT NULL AND (v_spend_res ? 'unmatched') AND jsonb_typeof(v_spend_res->'unmatched') = 'array' THEN
      v_unmatched_budgets := v_spend_res->'unmatched';
    END IF;
  END IF;

  IF jsonb_array_length(v_unknown_fields) > 0
     OR jsonb_array_length(v_unmatched_habits) > 0
     OR jsonb_array_length(v_unmatched_tasks) > 0
     OR jsonb_array_length(v_unmatched_budgets) > 0 THEN
    v_unmatched := jsonb_build_object(
      'fields', CASE WHEN jsonb_array_length(v_unknown_fields) > 0 THEN v_unknown_fields ELSE NULL END,
      'habits', CASE WHEN jsonb_array_length(v_unmatched_habits) > 0 THEN v_unmatched_habits ELSE NULL END,
      'tasks', CASE WHEN jsonb_array_length(v_unmatched_tasks) > 0 THEN v_unmatched_tasks ELSE NULL END,
      'budgets', CASE WHEN jsonb_array_length(v_unmatched_budgets) > 0 THEN v_unmatched_budgets ELSE NULL END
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
      'budgets', CASE
        WHEN v_spend_res IS NOT NULL THEN v_spend_res->'budgets'
        ELSE NULL
      END,
      'unmatched', v_unmatched,
      'flex', gridlife.claude_flex(v_date)
    )
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- Read Function: gridlife.claude_config()
-- Additive key: budgets [{name, amount, period, categories}]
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
  v_budgets jsonb;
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
        'name', b."name",
        'amount', trim_scale(ROUND(b."amount", 2)),
        'period', b."period",
        'categories', to_jsonb(COALESCE(b."categories", ARRAY[]::text[]))
      )
      ORDER BY b."sortOrder" ASC, b."createdAt" ASC
    ),
    '[]'::jsonb
  )
  INTO v_budgets
  FROM gridlife."Budget" b
  WHERE b."userId" = ctx.user_id
    AND b."archivedAt" IS NULL;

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
      'budgets', v_budgets,
      'areas', v_areas,
      'checkin_fields', v_fields,
      'wallets', v_wallets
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
