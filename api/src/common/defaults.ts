export interface DefaultCategoryDef {
  slug: string;
  name: string;
  kind: 'expense' | 'income' | 'both';
  color: string;
  icon: string;
  sortOrder: number;
  countsTowardBudget: boolean;
}

export interface DefaultAreaDef {
  slug: string;
  name: string;
  color: string;
  sortOrder: number;
}

export const DEFAULT_CATEGORIES: readonly DefaultCategoryDef[] = [
  {
    slug: 'food',
    name: 'Food & Dining',
    kind: 'expense',
    color: '#fb923c',
    icon: 'utensils',
    sortOrder: 0,
    countsTowardBudget: true,
  },
  {
    slug: 'groceries',
    name: 'Groceries',
    kind: 'expense',
    color: '#84cc16',
    icon: 'shopping-bag',
    sortOrder: 1,
    countsTowardBudget: true,
  },
  {
    slug: 'transport',
    name: 'Transport',
    kind: 'expense',
    color: '#60a5fa',
    icon: 'car',
    sortOrder: 2,
    countsTowardBudget: true,
  },
  {
    slug: 'housing',
    name: 'Housing',
    kind: 'expense',
    color: '#a855f7',
    icon: 'home',
    sortOrder: 3,
    countsTowardBudget: true,
  },
  {
    slug: 'bills',
    name: 'Bills & Utilities',
    kind: 'expense',
    color: '#f59e0b',
    icon: 'zap',
    sortOrder: 4,
    countsTowardBudget: true,
  },
  {
    slug: 'health',
    name: 'Health',
    kind: 'expense',
    color: '#ef4444',
    icon: 'heart',
    sortOrder: 5,
    countsTowardBudget: true,
  },
  {
    slug: 'personal',
    name: 'Personal',
    kind: 'expense',
    color: '#06b6d4',
    icon: 'smile',
    sortOrder: 6,
    countsTowardBudget: true,
  },
  {
    slug: 'entertainment',
    name: 'Entertainment',
    kind: 'expense',
    color: '#ec4899',
    icon: 'film',
    sortOrder: 7,
    countsTowardBudget: true,
  },
  {
    slug: 'gifts',
    name: 'Gifts',
    kind: 'expense',
    color: '#fb7185',
    icon: 'gift',
    sortOrder: 8,
    countsTowardBudget: true,
  },
  {
    slug: 'giving',
    name: 'Giving',
    kind: 'expense',
    color: '#14b8a6',
    icon: 'handshake',
    sortOrder: 9,
    countsTowardBudget: true,
  },
  {
    slug: 'savings',
    name: 'Savings',
    kind: 'both',
    color: '#10b981',
    icon: 'piggy-bank',
    sortOrder: 10,
    countsTowardBudget: true,
  },
  {
    slug: 'investment',
    name: 'Investment',
    kind: 'both',
    color: '#6366f1',
    icon: 'coins',
    sortOrder: 11,
    countsTowardBudget: true,
  },
  {
    slug: 'income',
    name: 'Income',
    kind: 'income',
    color: '#22c55e',
    icon: 'wallet',
    sortOrder: 12,
    countsTowardBudget: false,
  },
  {
    slug: 'other',
    name: 'Other',
    kind: 'both',
    color: '#94a3b8',
    icon: 'sparkles',
    sortOrder: 13,
    countsTowardBudget: true,
  },
];

export const DEFAULT_AREAS: readonly DefaultAreaDef[] = [
  { slug: 'work', name: 'Work', color: '#60a5fa', sortOrder: 0 },
  { slug: 'health', name: 'Health', color: '#34d399', sortOrder: 1 },
  { slug: 'money', name: 'Money', color: '#f59e0b', sortOrder: 2 },
  {
    slug: 'relationships',
    name: 'Relationships',
    color: '#ec4899',
    sortOrder: 3,
  },
  { slug: 'personal', name: 'Personal', color: '#06b6d4', sortOrder: 4 },
  { slug: 'learning', name: 'Learning', color: '#a855f7', sortOrder: 5 },
];

export function slugifyIdentifier(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
}
