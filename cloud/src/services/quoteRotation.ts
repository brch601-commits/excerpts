import type { SQLiteDatabase } from 'expo-sqlite';

import { DISCIPLINE_QUOTES, getQuoteById } from '@/data/disciplineQuotes';
import { getQuoteHistoryForDate, insertQuoteHistory } from '@/db/repositories/quotes';
import { loadSettings, saveSettings } from '@/db/repositories/settings';
import type { DateKey, Quote } from '@/types';
import { addDays } from '@/utils/dates';

/** Unbiased Fisher–Yates shuffle (returns a new array). */
export function fisherYatesShuffle<T>(input: readonly T[]): T[] {
  const arr = input.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function parseQueue(json: string): number[] {
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter((v) => typeof v === 'number' && getQuoteById(v) !== undefined);
    // A queue is only trustworthy if it still covers the whole library exactly once.
    if (ids.length !== DISCIPLINE_QUOTES.length || new Set(ids).size !== ids.length) return [];
    return ids;
  } catch {
    return [];
  }
}

function buildFreshQueue(avoidFirstId: number | null): number[] {
  const queue = fisherYatesShuffle(DISCIPLINE_QUOTES.map((q) => q.id));
  // Never show the same quote two days in a row when a new cycle begins.
  if (avoidFirstId !== null && queue.length > 1 && queue[0] === avoidFirstId) {
    const swapWith = 1 + Math.floor(Math.random() * (queue.length - 1));
    const tmp = queue[0];
    queue[0] = queue[swapWith];
    queue[swapWith] = tmp;
  }
  return queue;
}

/**
 * Returns the quote locked to `today`, assigning the next one from the
 * persisted shuffle queue when the day has not been assigned yet.
 *
 * Invariants:
 *  - the same date always resolves to the same quote (history row is the source of truth)
 *  - no quote repeats until all 370 have been shown, then the queue reshuffles
 *  - works entirely offline and survives app restarts (state lives in SQLite)
 */
let inFlight: Promise<Quote> | null = null;
let inFlightDay: DateKey = '';

export function getTodaysQuote(db: SQLiteDatabase, today: DateKey): Promise<Quote> {
  // The dashboard and the post-unlock chores can ask at the same moment on a
  // fresh day; serialise so the queue is only advanced once.
  if (inFlight && inFlightDay === today) return inFlight;
  inFlightDay = today;
  inFlight = assignTodaysQuote(db, today).finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function assignTodaysQuote(db: SQLiteDatabase, today: DateKey): Promise<Quote> {
  const existing = await getQuoteHistoryForDate(db, today);
  if (existing) {
    const quote = getQuoteById(existing.quote_id);
    if (quote) return quote;
  }

  const settings = await loadSettings(db);
  let queue = parseQueue(settings.quote_shuffle_queue_json);
  let index = Math.max(0, Math.floor(settings.quote_queue_index));

  if (queue.length === 0 || index >= queue.length) {
    const yesterday = await getQuoteHistoryForDate(db, addDays(today, -1));
    queue = buildFreshQueue(yesterday?.quote_id ?? null);
    index = 0;
  }

  const quoteId = queue[index];
  const quote = getQuoteById(quoteId) ?? DISCIPLINE_QUOTES[0];

  // Plain statements rather than a nested transaction: saveSettings opens its
  // own, and SQLite rejects BEGIN inside BEGIN.
  await insertQuoteHistory(db, today, quote.id);
  await saveSettings(db, {
    quote_shuffle_queue_json: JSON.stringify(queue),
    quote_queue_index: index + 1,
  });

  // Another caller could have assigned today's quote between our read and
  // write (INSERT OR IGNORE keeps the first). Re-read so every caller agrees.
  const committed = await getQuoteHistoryForDate(db, today);
  return (committed && getQuoteById(committed.quote_id)) || quote;
}

/** How many quotes remain before the current cycle reshuffles. */
export async function remainingInCycle(db: SQLiteDatabase): Promise<number> {
  const settings = await loadSettings(db);
  const queue = parseQueue(settings.quote_shuffle_queue_json);
  if (queue.length === 0) return DISCIPLINE_QUOTES.length;
  return Math.max(0, queue.length - settings.quote_queue_index);
}
