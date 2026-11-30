import type { AppSettings, DayStats } from '@/types';

export interface DayVerdict {
  success: boolean;
  completionPct: number | null;
  metThreshold: boolean | null; // null => no tasks to judge
  withinBudget: boolean | null; // null => no budget set
  headline: string;
  detail: string;
  wins: string[];
}

/**
 * A day counts as successful when:
 *   • task completion % ≥ success_threshold (if any tasks were planned), and
 *   • spending stayed within the daily budget (if a budget exists and
 *     success_requires_budget is on).
 * A day with nothing tracked is encouraged, not graded.
 */
export function evaluateDay(
  stats: DayStats,
  settings: Pick<AppSettings, 'success_threshold' | 'success_requires_budget'>,
  displayName: string,
): DayVerdict {
  const pct = stats.completion_pct;
  const metThreshold = pct === null ? null : pct >= settings.success_threshold;
  const withinBudget =
    stats.budget_amount === null ? null : stats.spent_amount <= stats.budget_amount + 0.000001;

  const budgetRelevant = settings.success_requires_budget && withinBudget !== null;
  const nothingTracked = metThreshold === null && !budgetRelevant;

  const wins: string[] = [];
  if (stats.completed_tasks > 0) {
    wins.push(`${stats.completed_tasks} of ${stats.total_tasks} task${stats.total_tasks === 1 ? '' : 's'} done`);
  }
  if (stats.time_spent_seconds > 0) {
    const mins = Math.round(stats.time_spent_seconds / 60);
    wins.push(`${mins} focused minute${mins === 1 ? '' : 's'} logged`);
  }
  if (withinBudget === true) wins.push('Stayed within budget');
  if (stats.overtime_seconds === 0 && stats.time_spent_seconds > 0) wins.push('No overtime');

  const name = displayName.trim() || 'friend';

  if (nothingTracked) {
    return {
      success: false,
      completionPct: pct,
      metThreshold,
      withinBudget,
      headline: `Quiet day, ${name}.`,
      detail: 'Nothing was tracked today. Plan one small task for tomorrow and let the streak begin.',
      wins,
    };
  }

  const success = (metThreshold ?? true) && (!budgetRelevant || withinBudget === true);

  if (success) {
    return {
      success: true,
      completionPct: pct,
      metThreshold,
      withinBudget,
      headline: `Congratulations, ${name}! You had a successful day!`,
      detail:
        pct !== null
          ? `${Math.round(pct)}% of today's tasks completed. Discipline like this compounds.`
          : 'You kept your spending in check today. Discipline like this compounds.',
      wins,
    };
  }

  const reasons: string[] = [];
  if (metThreshold === false && pct !== null) {
    reasons.push(`${Math.round(pct)}% of tasks finished (goal ${settings.success_threshold}%)`);
  }
  if (budgetRelevant && withinBudget === false) reasons.push('spending went over budget');

  return {
    success: false,
    completionPct: pct,
    metThreshold,
    withinBudget,
    headline: `Keep going, ${name}.`,
    detail: `Today fell short: ${reasons.join(' and ')}. Every win you logged still counts — carry it into a strong start tomorrow.`,
    wins,
  };
}
