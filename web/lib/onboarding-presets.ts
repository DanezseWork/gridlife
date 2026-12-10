import type {
  CategoryKind,
  CheckinFieldType,
  HabitFrequency,
} from "./api";

export interface CategoryPreset {
  slug: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  countsTowardBudget: boolean;
}

export interface AreaPreset {
  slug: string;
  name: string;
  color: string;
}

export interface CheckinFieldPresetItem {
  key: string;
  label: string;
  type: CheckinFieldType;
  unit?: string;
  min?: number;
  max?: number;
  placeholder?: string;
  group?: string;
}

export interface CheckinPresetGroup {
  id: string;
  title: string;
  description: string;
  fields: CheckinFieldPresetItem[];
}

export interface StarterHabitPreset {
  id: string;
  name: string;
  color: string;
  icon: string;
  targetCount: number;
  frequency: HabitFrequency;
  weeklyDays?: number[];
  isFlashcardHabit?: boolean;
}

export const CATEGORY_PRESETS: readonly CategoryPreset[] = [
  { slug: "food", name: "Food & Dining", kind: "expense", color: "#fb923c", icon: "utensils", countsTowardBudget: true },
  { slug: "groceries", name: "Groceries", kind: "expense", color: "#84cc16", icon: "shopping-bag", countsTowardBudget: true },
  { slug: "transport", name: "Transport", kind: "expense", color: "#60a5fa", icon: "car", countsTowardBudget: true },
  { slug: "housing", name: "Housing", kind: "expense", color: "#a855f7", icon: "home", countsTowardBudget: true },
  { slug: "bills", name: "Bills & Utilities", kind: "expense", color: "#f59e0b", icon: "zap", countsTowardBudget: true },
  { slug: "health", name: "Health", kind: "expense", color: "#ef4444", icon: "heart", countsTowardBudget: true },
  { slug: "personal", name: "Personal", kind: "expense", color: "#06b6d4", icon: "smile", countsTowardBudget: true },
  { slug: "entertainment", name: "Entertainment", kind: "expense", color: "#ec4899", icon: "film", countsTowardBudget: true },
  { slug: "gifts", name: "Gifts", kind: "expense", color: "#fb7185", icon: "gift", countsTowardBudget: true },
  { slug: "giving", name: "Giving", kind: "expense", color: "#14b8a6", icon: "handshake", countsTowardBudget: true },
  { slug: "savings", name: "Savings", kind: "both", color: "#10b981", icon: "piggy-bank", countsTowardBudget: false },
  { slug: "investment", name: "Investment", kind: "both", color: "#6366f1", icon: "coins", countsTowardBudget: false },
  { slug: "income", name: "Income", kind: "income", color: "#22c55e", icon: "wallet", countsTowardBudget: false },
  { slug: "other", name: "Other", kind: "both", color: "#94a3b8", icon: "sparkles", countsTowardBudget: true },
];

export const AREA_PRESETS: readonly AreaPreset[] = [
  { slug: "work", name: "Work", color: "#60a5fa" },
  { slug: "health", name: "Health", color: "#34d399" },
  { slug: "money", name: "Money", color: "#f59e0b" },
  { slug: "relationships", name: "Relationships", color: "#ec4899" },
  { slug: "personal", name: "Personal", color: "#06b6d4" },
  { slug: "learning", name: "Learning", color: "#a855f7" },
];

export const CHECKIN_PRESETS: readonly CheckinPresetGroup[] = [
  {
    id: "mood",
    title: "Mood (1–5)",
    description: "Quick daily 1 to 5 rating",
    fields: [{ key: "mood", label: "Mood", type: "rating", min: 1, max: 5 }],
  },
  {
    id: "sleep_hours",
    title: "Sleep hours",
    description: "Hours slept last night",
    fields: [
      {
        key: "sleep_hours",
        label: "Sleep",
        type: "decimal",
        unit: "h",
        min: 0,
        max: 24,
        placeholder: "7.5",
      },
    ],
  },
  {
    id: "steps",
    title: "Steps",
    description: "Daily step count",
    fields: [
      {
        key: "steps",
        label: "Steps",
        type: "integer",
        min: 0,
        placeholder: "8000",
      },
    ],
  },
  {
    id: "workout_minutes",
    title: "Workout minutes",
    description: "Active training time",
    fields: [
      {
        key: "workout_minutes",
        label: "Workout",
        type: "integer",
        unit: "min",
        min: 0,
        placeholder: "45",
      },
    ],
  },
  {
    id: "run",
    title: "Run distance + time",
    description: "Shows live min/km pace automatically",
    fields: [
      {
        key: "run_km",
        label: "Run distance",
        type: "decimal",
        unit: "km",
        min: 0,
        placeholder: "5.0",
        group: "run",
      },
      {
        key: "run_seconds",
        label: "Run time",
        type: "duration",
        min: 0,
        placeholder: "27:30",
        group: "run",
      },
    ],
  },
  {
    id: "reading_pages",
    title: "Reading pages",
    description: "Pages read today",
    fields: [
      {
        key: "reading_pages",
        label: "Reading",
        type: "integer",
        unit: "pages",
        min: 0,
        placeholder: "20",
      },
    ],
  },
  {
    id: "reading_plan_day",
    title: "365-day reading plan",
    description: "Day 1–366 annual reading plan progress",
    fields: [
      {
        key: "reading_plan_day",
        label: "Reading day",
        type: "integer",
        min: 1,
        max: 366,
        placeholder: "Day #",
      },
    ],
  },
  {
    id: "phone_free_evening",
    title: "Phone-free evening",
    description: "Toggle when phone stays out of the bedroom",
    fields: [
      {
        key: "phone_free_evening",
        label: "Phone-free evening",
        type: "boolean",
      },
    ],
  },
];

export const STARTER_HABIT_PRESETS: readonly StarterHabitPreset[] = [
  {
    id: "exercise",
    name: "Move 30 min",
    color: "#34d399",
    icon: "activity",
    targetCount: 1,
    frequency: "daily",
  },
  {
    id: "reading",
    name: "Read 20 min",
    color: "#60a5fa",
    icon: "book-open",
    targetCount: 1,
    frequency: "daily",
  },
  {
    id: "flashcards",
    name: "Review flashcards",
    color: "#a855f7",
    icon: "brain",
    targetCount: 1,
    frequency: "daily",
    isFlashcardHabit: true,
  },
  {
    id: "water",
    name: "Drink water",
    color: "#22d3ee",
    icon: "glass-water",
    targetCount: 8,
    frequency: "daily",
  },
  {
    id: "plan_day",
    name: "Plan tomorrow",
    color: "#f59e0b",
    icon: "list-checks",
    targetCount: 1,
    frequency: "daily",
  },
];

// Exact mirror of examples/study-packs/sql-fundamentals.json (parity-tested in study.spec.ts)
export const EXAMPLE_SQL_STUDY_PACK: Record<string, unknown> = {
  version: 1,
  plan: {
    title: "SQL fundamentals",
    goal: "Write, debug, and verify relational queries with joins, grouping, and NULL-safe filtering.",
    color: "#38bdf8",
    icon: "database",
    schedule: {
      days: [1, 4],
      time: "08:00",
    },
  },
  materials: [
    {
      title: "PostgreSQL Documentation — Joins Between Tables",
      url: "https://www.postgresql.org/docs/current/tutorial-join.html",
      kind: "docs",
      source: "PostgreSQL Global Development Group",
      minutes: 15,
      notes: "Covers INNER JOIN, LEFT OUTER JOIN, and self-joins.",
    },
    {
      title: "PostgreSQL Documentation — Aggregate Functions and HAVING",
      url: "https://www.postgresql.org/docs/current/tutorial-agg.html",
      kind: "docs",
      source: "PostgreSQL Global Development Group",
      minutes: 15,
      notes:
        "Contrast WHERE row filtering before grouping with HAVING group filtering.",
    },
    {
      title: "PostgreSQL Exercises — Joins and Subqueries",
      url: "https://pgexercises.com/questions/joins/",
      kind: "exercise",
      source: "pgexercises.com",
      minutes: 25,
      notes: "Interactive practice drills on a generic club booking schema.",
    },
  ],
  phases: [
    {
      title: "Joins & Aggregations",
      order: 1,
      endsWithCheckpoint: true,
      sessions: [
        {
          title: "Build multi-table JOIN and GROUP BY reports",
          kind: "build",
          minutes: 60,
          details:
            "Combine customers, orders, and line items with LEFT JOIN and HAVING.",
          order: 1,
          materials: [
            { materialIndex: 0, role: "required", scope: "Section 2.6" },
            { materialIndex: 1, role: "required", scope: "Section 2.7" },
            { materialIndex: 2, role: "optional", scope: "Exercises 1-4" },
          ],
          content: {
            v: 1,
            objectives: [
              "Write a LEFT JOIN query that preserves zero-order customers without losing rows to a WHERE predicate",
              "Aggregate joined rows with GROUP BY and filter groups with HAVING",
              "Explain why COUNT(*) and COUNT(column) differ after an outer join",
            ],
            doneWhen: [
              "Zero-order customers appear with order_count = 0 in the output",
              "Filtering on the right-hand table inside ON vs WHERE is demonstrated on sample rows",
            ],
            skills: ["sql.joins", "sql.null-filtering", "sql.group-by"],
            outOfScope: [
              "Window functions (OVER / PARTITION BY)",
              "Recursive CTEs",
            ],
            warmup: {
              minutes: 5,
              prompts: [
                {
                  q: "In SQL three-valued logic, what does `NULL = NULL` evaluate to inside a `WHERE` clause?",
                  a: "`UNKNOWN` (which `WHERE` treats as not true, filtering the row out). Use `IS NULL` or `IS DISTINCT FROM`.",
                },
              ],
              fromDeck: { tags: ["sql"], max: 3 },
            },
            primer:
              "An `INNER JOIN` keeps only matching pairs, whereas `LEFT JOIN` keeps every left row and fills unmatched right columns with `NULL`.\n\n```sql\nSELECT c.id, c.name, COUNT(o.id) AS order_count\nFROM customers c\nLEFT JOIN orders o\n  ON o.customer_id = c.id\n AND o.status = 'paid'\nGROUP BY c.id, c.name;\n```\n\nNotice `o.status = 'paid'` is placed in `ON` (before preserving unmatched left rows) and `COUNT(o.id)` counts non-null order IDs rather than `COUNT(*)`.",
            steps: [
              {
                title: "Predict before running",
                minutes: 5,
                mode: "explain",
                body: "Given 3 customers (1 with two paid orders, 1 with only a cancelled order, 1 with zero orders), predict the exact rows returned if `o.status = 'paid'` is moved from `ON` into `WHERE`.",
              },
              {
                title: "Read join & aggregate sections",
                minutes: 10,
                mode: "read",
                body: "Read the linked PostgreSQL tutorial pages on joins and aggregates, noting logical evaluation order (`FROM/JOIN` → `WHERE` → `GROUP BY` → `HAVING` → `SELECT`).",
                materials: [0, 1],
              },
              {
                title: "Guided: add spend totals to the example",
                minutes: 15,
                mode: "do",
                body: "Create temporary `customers` and `orders` tables in a scratch database. Extend the primer query to also return `total_cents` (defaulting to `0` instead of `NULL` for zero-order customers).",
                hint: "Wrap `SUM(o.amount_cents)` with `COALESCE(..., 0)`.",
              },
              {
                title: "Independent: inactive & high-value customer report",
                minutes: 20,
                mode: "do",
                body: "From a blank file, write two queries:\n1. Find customers with **zero** orders in the last 30 days.\n2. List customers with **at least 2 paid orders** whose average paid order exceeds `5000` cents, ordered by total spend descending.",
                hint: "For query 1, either filter the date range inside the `LEFT JOIN ... ON` condition and check `WHERE o.id IS NULL`, or use `NOT EXISTS`.",
                materials: [2],
              },
              {
                title: "Verify edge cases",
                minutes: 5,
                mode: "test",
                body: "Test both queries against a customer who has only an older order (45 days ago) and a customer with zero orders ever.",
              },
            ],
            deliverable: {
              type: "text",
              prompt: "Paste your two independent SQL queries.",
              required: true,
            },
            rubric: [
              {
                criterion:
                  "Preserved unmatched left rows by keeping right-table filters in ON (or using NOT EXISTS)",
                skill: "sql.null-filtering",
              },
              {
                criterion:
                  "Used COUNT(right.id) and COALESCE(SUM(...), 0) accurately across outer joins",
                skill: "sql.joins",
              },
              {
                criterion:
                  "Filtered aggregated groups with HAVING rather than WHERE",
                skill: "sql.group-by",
              },
            ],
            reflection: [
              "Did you catch the difference between `COUNT(*)` and `COUNT(o.id)` on the first try?",
              "When is `NOT EXISTS` clearer than `LEFT JOIN ... WHERE right.id IS NULL`?",
            ],
            reference:
              "```sql\n-- 1. Customers with zero orders in the last 30 days\nSELECT c.id, c.name\nFROM customers c\nLEFT JOIN orders o\n  ON o.customer_id = c.id\n AND o.placed_at >= CURRENT_DATE - INTERVAL '30 days'\nWHERE o.id IS NULL;\n\n-- 2. Customers with >= 2 paid orders and avg > 5000 cents\nSELECT\n  c.id,\n  c.name,\n  COUNT(o.id) AS paid_orders,\n  SUM(o.amount_cents) AS total_cents\nFROM customers c\nJOIN orders o\n  ON o.customer_id = c.id\nWHERE o.status = 'paid'\nGROUP BY c.id, c.name\nHAVING COUNT(o.id) >= 2\n   AND AVG(o.amount_cents) > 5000\nORDER BY total_cents DESC;\n```",
            cardSeeds: [
              {
                front:
                  "In `SELECT c.id, COUNT(*) FROM customers c LEFT JOIN orders o ON o.customer_id = c.id GROUP BY c.id`, what count does a zero-order customer get?",
                back: "`1` — because `LEFT JOIN` emits one NULL-padded row. Use `COUNT(o.id)` to get `0`.",
                tags: ["sql"],
              },
              {
                front:
                  "What happens when you put `WHERE o.status = 'paid'` on the right table of a `LEFT JOIN`?",
                back: "Unmatched rows have `o.status IS NULL`, so `WHERE` discards them and silently turns the `LEFT JOIN` into an `INNER JOIN`.",
                tags: ["sql"],
              },
              {
                front: "Why can't `WHERE` filter on `SUM(amount)`?",
                back: "`WHERE` runs before `GROUP BY` forms groups; use `HAVING` to filter aggregated groups.",
                tags: ["sql"],
              },
            ],
            draft: false,
          },
        },
        {
          title: "Rebuild anti-joins and multi-table rollups from blank",
          kind: "rebuild",
          minutes: 60,
          details:
            "Cold reconstruction of outer-join rollups and anti-joins without notes.",
          order: 2,
          materials: [
            { materialIndex: 2, role: "optional", scope: "Exercises 5-8" },
          ],
          content: {
            v: 1,
            objectives: [
              "Reconstruct a three-table rollup query without Fan-out double counting",
              "Write an anti-join (`NOT EXISTS` or `LEFT JOIN ... IS NULL`) cleanly from memory",
            ],
            doneWhen: [
              "Cold attempt finished with zero docs or AI open",
              "Second timed attempt fixes every fan-out or NULL bug found during comparison",
            ],
            skills: ["sql.joins", "sql.null-filtering", "sql.group-by"],
            warmup: {
              minutes: 5,
              prompts: [
                {
                  q: "State the SQL logical query execution order from `FROM` through `ORDER BY`.",
                  a: "`FROM / JOIN` → `WHERE` → `GROUP BY` → `HAVING` → `SELECT` → `DISTINCT` → `ORDER BY` → `LIMIT`.",
                },
              ],
              fromDeck: { max: 4 },
            },
            steps: [
              {
                title: "Cold attempt from a blank file, no notes",
                minutes: 25,
                mode: "do",
                body: "Given `products(id, category, price_cents)` and `order_items(id, order_id, product_id, qty)`:\n1. Return every `category`, number of distinct products in that category, and total units sold (`0` if none sold).\n2. Return products that have **never** been ordered.",
              },
              {
                title: "Compare with reference, list the gaps",
                minutes: 10,
                mode: "compare",
                body: "Check whether joining `order_items` inflated `COUNT(products.id)` when a product appeared in multiple orders (`COUNT(DISTINCT p.id)` vs pre-aggregating).",
              },
              {
                title: "Second clean attempt, timed",
                minutes: 12,
                mode: "do",
                body: "Close your comparison notes and write both queries cleanly from scratch.",
              },
              {
                title: "Rubric; misses become cards",
                minutes: 8,
                mode: "test",
                body: "Verify row counts on categories with 0 sales and products with multiple order items.",
              },
            ],
            deliverable: {
              type: "text",
              prompt:
                "Paste your clean second attempt and list any gap caught after the cold pass.",
              required: true,
            },
            rubric: [
              {
                criterion:
                  "Avoided join fan-out double counting using COUNT(DISTINCT p.id) or a pre-aggregated subquery",
                skill: "sql.joins",
              },
              {
                criterion:
                  "Returned 0 units sold for unsold categories via LEFT JOIN + COALESCE",
                skill: "sql.null-filtering",
              },
              {
                criterion: "Grouped and ordered category rollups accurately",
                skill: "sql.group-by",
              },
            ],
            reflection: ["Did join fan-out catch you on the cold attempt?"],
            reference:
              "```sql\n-- 1. Category rollup without fan-out inflation\nSELECT\n  p.category,\n  COUNT(DISTINCT p.id) AS product_count,\n  COALESCE(SUM(oi.qty), 0) AS units_sold\nFROM products p\nLEFT JOIN order_items oi\n  ON oi.product_id = p.id\nGROUP BY p.category\nORDER BY units_sold DESC;\n\n-- 2. Products never ordered\nSELECT p.id, p.category\nFROM products p\nWHERE NOT EXISTS (\n  SELECT 1\n  FROM order_items oi\n  WHERE oi.product_id = p.id\n);\n```",
            cardSeeds: [
              {
                front:
                  "What causes join fan-out inflation when aggregating across a 1-to-many join?",
                back: "Each parent row is duplicated once per child row, inflating `SUM(parent.col)` and `COUNT(parent.id)`. Pre-aggregate the child table or use `COUNT(DISTINCT parent.id)`.",
                tags: ["sql"],
              },
            ],
            draft: false,
          },
        },
        {
          title: "Checkpoint: Joins & Aggregations exam",
          kind: "checkpoint",
          minutes: 45,
          details:
            "Closed-book timed assessment across sql.joins, sql.null-filtering, and sql.group-by.",
          order: 3,
          materials: [],
          content: {
            v: 1,
            objectives: [
              "Solve an integrated 3-table reporting problem solo without notes, hints, or AI",
            ],
            doneWhen: [
              "All three queries run cleanly and match expected edge-case counts",
              "At least 80% of criteria rated Solo and none rated Not yet",
            ],
            skills: ["sql.joins", "sql.null-filtering", "sql.group-by"],
            steps: [
              {
                title: "Timed closed-book checkpoint task",
                minutes: 45,
                mode: "test",
                body: "With docs and AI closed, use `authors(id, name)`, `books(id, author_id, title)`, and `loans(id, book_id, loaned_at, returned_at)`:\n1. List every author with their distinct book count and total loans (`0` when none).\n2. Find books that are currently checked out (`returned_at IS NULL`) for more than 14 days.\n3. List authors who have **at least 2 books** and **zero overdue loans**.",
              },
            ],
            deliverable: {
              type: "text",
              prompt: "Paste all three checkpoint SQL queries.",
              required: true,
            },
            rubric: [
              {
                criterion:
                  "Joined 3 tables without fan-out double-counting book totals",
                skill: "sql.joins",
              },
              {
                criterion:
                  "Handled NULL returned_at and zero-loan authors accurately",
                skill: "sql.null-filtering",
              },
              {
                criterion:
                  "Used GROUP BY and HAVING accurately for multi-condition group filters",
                skill: "sql.group-by",
              },
            ],
            reflection: [
              "Which query took the longest to verify without documentation?",
            ],
            reference:
              "```sql\n-- 1. Author book & loan counts\nSELECT\n  a.id,\n  a.name,\n  COUNT(DISTINCT b.id) AS book_count,\n  COUNT(l.id) AS loan_count\nFROM authors a\nLEFT JOIN books b ON b.author_id = a.id\nLEFT JOIN loans l ON l.book_id = b.id\nGROUP BY a.id, a.name;\n\n-- 2. Books currently checked out > 14 days\nSELECT b.id, b.title, l.loaned_at\nFROM loans l\nJOIN books b ON b.id = l.book_id\nWHERE l.returned_at IS NULL\n  AND l.loaned_at < CURRENT_DATE - INTERVAL '14 days';\n\n-- 3. Authors with >= 2 books and 0 overdue loans\nSELECT a.id, a.name\nFROM authors a\nJOIN books b ON b.author_id = a.id\nLEFT JOIN loans od\n  ON od.book_id = b.id\n AND od.returned_at IS NULL\n AND od.loaned_at < CURRENT_DATE - INTERVAL '14 days'\nGROUP BY a.id, a.name\nHAVING COUNT(DISTINCT b.id) >= 2\n   AND COUNT(od.id) = 0;\n```",
            draft: false,
          },
        },
      ],
    },
  ],
  decks: [
    {
      title: "SQL fundamentals",
      newPerDay: 10,
      cards: [
        {
          front: "What does `COALESCE(a, b)` return?",
          back: "The first non-`NULL` argument (`a` if `a IS NOT NULL`, else `b`).",
          tags: ["sql", "sql.null-filtering"],
        },
        {
          front: "How do you test for `NULL` in a SQL predicate?",
          back: "Use `IS NULL` or `IS NOT NULL` (never `= NULL` or `<> NULL`).",
          tags: ["sql", "sql.null-filtering"],
        },
      ],
    },
  ],
};
