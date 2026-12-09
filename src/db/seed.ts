import type { Category } from '../types/domain';

export const DEFAULT_EXPENSE_CATEGORIES: Array<Omit<Category, 'createdAt' | 'updatedAt' | 'deletedAt'>> = [
  { id: 'cat_dining', name: 'Dining', kind: 'expense', icon: 'utensils', color: '#E07A5F', sortOrder: 1 },
  { id: 'cat_coffee', name: 'Coffee & Drinks', kind: 'expense', icon: 'coffee', color: '#B45309', sortOrder: 2 },
  { id: 'cat_groceries', name: 'Groceries', kind: 'expense', icon: 'shopping-basket', color: '#10B981', sortOrder: 3 },
  { id: 'cat_transport', name: 'Transport', kind: 'expense', icon: 'car', color: '#3B82F6', sortOrder: 4 },
  { id: 'cat_shopping', name: 'Shopping', kind: 'expense', icon: 'shopping-bag', color: '#EC4899', sortOrder: 5 },
  { id: 'cat_bills', name: 'Bills & Utilities', kind: 'expense', icon: 'zap', color: '#F59E0B', sortOrder: 6 },
  { id: 'cat_housing', name: 'Housing & Rent', kind: 'expense', icon: 'home', color: '#6366F1', sortOrder: 7 },
  { id: 'cat_health', name: 'Health & Wellness', kind: 'expense', icon: 'heart-pulse', color: '#EF4444', sortOrder: 8 },
  { id: 'cat_entertainment', name: 'Entertainment', kind: 'expense', icon: 'film', color: '#8B5CF6', sortOrder: 9 },
  { id: 'cat_travel', name: 'Travel', kind: 'expense', icon: 'plane', color: '#06B6D4', sortOrder: 10 },
  { id: 'cat_subscriptions', name: 'Subscriptions', kind: 'expense', icon: 'repeat', color: '#14B8A6', sortOrder: 11 },
  { id: 'cat_other_exp', name: 'Other', kind: 'expense', icon: 'more-horizontal', color: '#64748B', sortOrder: 12 },
];

export const DEFAULT_INCOME_CATEGORIES: Array<Omit<Category, 'createdAt' | 'updatedAt' | 'deletedAt'>> = [
  { id: 'cat_salary', name: 'Salary', kind: 'income', icon: 'briefcase', color: '#059669', sortOrder: 1 },
  { id: 'cat_freelance', name: 'Freelance & Side Hustle', kind: 'income', icon: 'laptop', color: '#2563EB', sortOrder: 2 },
  { id: 'cat_dividends', name: 'Investments & Dividends', kind: 'income', icon: 'trending-up', color: '#7C3AED', sortOrder: 3 },
  { id: 'cat_gift', name: 'Gifts & Bonus', kind: 'income', icon: 'gift', color: '#DB2777', sortOrder: 4 },
  { id: 'cat_other_inc', name: 'Other Income', kind: 'income', icon: 'plus-circle', color: '#64748B', sortOrder: 5 },
];

export const ALL_DEFAULT_CATEGORIES = [
  ...DEFAULT_EXPENSE_CATEGORIES,
  ...DEFAULT_INCOME_CATEGORIES,
];
