import type { SQLiteDatabase } from 'expo-sqlite';

import { nowIso } from '@/db/client';
import type { DailyBudget, DateKey, Expense, ExpenseCategory } from '@/types';

/* ----------------------------- Budgets ----------------------------- */

export async function getBudget(db: SQLiteDatabase, date: DateKey): Promise<DailyBudget | null> {
  return db.getFirstAsync<DailyBudget>('SELECT * FROM daily_budgets WHERE date = ?', [date]);
}

export async function setBudget(
  db: SQLiteDatabase,
  date: DateKey,
  amount: number,
  currency: string,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO daily_budgets (date, budget_amount, currency_code) VALUES (?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET budget_amount = excluded.budget_amount, currency_code = excluded.currency_code`,
    [date, Math.max(0, amount), currency],
  );
}

export async function clearBudget(db: SQLiteDatabase, date: DateKey): Promise<void> {
  await db.runAsync('DELETE FROM daily_budgets WHERE date = ?', [date]);
}

export async function budgetsByDateRange(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<DailyBudget[]> {
  return db.getAllAsync<DailyBudget>(
    'SELECT * FROM daily_budgets WHERE date BETWEEN ? AND ? ORDER BY date ASC',
    [from, to],
  );
}

/* ----------------------------- Expenses ---------------------------- */

export async function listExpenses(db: SQLiteDatabase, date: DateKey): Promise<Expense[]> {
  return db.getAllAsync<Expense>('SELECT * FROM expenses WHERE date = ? ORDER BY created_at DESC', [
    date,
  ]);
}

export async function addExpense(
  db: SQLiteDatabase,
  input: { date: DateKey; amount: number; description: string; category: ExpenseCategory },
): Promise<Expense> {
  const result = await db.runAsync(
    'INSERT INTO expenses (date, amount, description, category, created_at) VALUES (?, ?, ?, ?, ?)',
    [input.date, Math.max(0, input.amount), input.description.trim(), input.category, nowIso()],
  );
  const row = await db.getFirstAsync<Expense>('SELECT * FROM expenses WHERE id = ?', [
    result.lastInsertRowId,
  ]);
  if (!row) throw new Error('Expense insert failed');
  return row;
}

export async function updateExpense(
  db: SQLiteDatabase,
  id: number,
  patch: { amount?: number; description?: string; category?: ExpenseCategory; date?: DateKey },
): Promise<void> {
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (patch.amount !== undefined) {
    sets.push('amount = ?');
    params.push(Math.max(0, patch.amount));
  }
  if (patch.description !== undefined) {
    sets.push('description = ?');
    params.push(patch.description.trim());
  }
  if (patch.category !== undefined) {
    sets.push('category = ?');
    params.push(patch.category);
  }
  if (patch.date !== undefined) {
    sets.push('date = ?');
    params.push(patch.date);
  }
  if (!sets.length) return;
  params.push(id);
  await db.runAsync(`UPDATE expenses SET ${sets.join(', ')} WHERE id = ?`, params);
}

export async function deleteExpense(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM expenses WHERE id = ?', [id]);
}

export async function totalSpent(db: SQLiteDatabase, date: DateKey): Promise<number> {
  const row = await db.getFirstAsync<{ total: number | null }>(
    'SELECT SUM(amount) AS total FROM expenses WHERE date = ?',
    [date],
  );
  return row?.total ?? 0;
}

export interface DateSpendRow {
  date: DateKey;
  spent: number;
  count: number;
}

export async function spendByDateRange(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<DateSpendRow[]> {
  return db.getAllAsync<DateSpendRow>(
    'SELECT date, SUM(amount) AS spent, COUNT(*) AS count FROM expenses WHERE date BETWEEN ? AND ? GROUP BY date ORDER BY date ASC',
    [from, to],
  );
}

export interface CategorySpendRow {
  category: ExpenseCategory;
  spent: number;
  count: number;
}

export async function spendByCategory(
  db: SQLiteDatabase,
  from: DateKey,
  to: DateKey,
): Promise<CategorySpendRow[]> {
  return db.getAllAsync<CategorySpendRow>(
    'SELECT category, SUM(amount) AS spent, COUNT(*) AS count FROM expenses WHERE date BETWEEN ? AND ? GROUP BY category ORDER BY spent DESC',
    [from, to],
  );
}
