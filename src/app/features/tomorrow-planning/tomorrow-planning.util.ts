import { getDbDateStr } from '../../util/get-db-date-str';
import { parseDbDateStr } from '../../util/parse-db-date-str';

/** Logical tomorrow as YYYY-MM-DD, derived from the logical today string. */
export const getTomorrowDateStr = (todayStr: string): string => {
  if (!todayStr) return '';
  const date = parseDbDateStr(todayStr);
  date.setDate(date.getDate() + 1);
  return getDbDateStr(date);
};

/**
 * Completing a task stops its timer. The planning-only Tomorrow view therefore
 * refuses only that transition while that task is running; all other views and
 * all non-running tasks are unchanged.
 */
export const isTaskCompletionAllowed = (
  isTomorrowPlanning: boolean,
  isRunning: boolean,
): boolean => !(isTomorrowPlanning && isRunning);
