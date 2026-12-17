import { createSelector } from '@ngrx/store';
import {
  selectStartOfNextDayDiffMs,
  selectTodayStr,
} from '../../root-store/app-state/app-state.selectors';
import { selectPlannerState } from '../planner/store/planner.selectors';
import {
  mapSubTasksToTask,
  selectTaskFeatureState,
  selectTaskSchedulingSnapshot,
} from '../tasks/store/task.selectors';
import { TaskWithSubTasks } from '../tasks/task.model';
import { isTodayWithOffset } from '../../util/is-today.util';
import { getTomorrowDateStr } from './tomorrow-planning.util';

/**
 * Happens to be planned for (logical) tomorrow: on the planner day, due that
 * day, or timed for that day. Done tasks are excluded and a subtask of another
 * member is left nested under its parent, mirroring Today's top-level rule.
 */
export const selectTomorrowPlanningTaskIds = createSelector(
  selectPlannerState,
  selectTaskSchedulingSnapshot,
  selectTodayStr,
  selectStartOfNextDayDiffMs,
  (plannerState, snapshot, todayStr, startOfNextDayDiffMs): string[] => {
    if (!todayStr || !plannerState) return [];
    const tomorrowStr = getTomorrowDateStr(todayStr);
    if (!tomorrowStr) return [];

    const plannerIds = plannerState.days?.[tomorrowStr] ?? [];
    const plannerIdSet = new Set(plannerIds);
    const memberIds = new Set<string>();
    for (const task of snapshot) {
      if (task.isDone) continue;
      if (plannerIdSet.has(task.id)) {
        memberIds.add(task.id);
        continue;
      }
      if (task.dueWithTime && task.dueWithTime > 0) {
        if (isTodayWithOffset(task.dueWithTime, tomorrowStr, startOfNextDayDiffMs)) {
          memberIds.add(task.id);
        }
      } else if (task.dueDay === tomorrowStr) {
        memberIds.add(task.id);
      }
    }

    const byId = new Map(snapshot.map((task) => [task.id, task]));
    const topLevelIds = new Set<string>();
    for (const id of memberIds) {
      const task = byId.get(id);
      if (task && !(task.parentId && memberIds.has(task.parentId))) {
        topLevelIds.add(id);
      }
    }

    const ordered: string[] = [];
    const seen = new Set<string>();
    const addIfMember = (id: string): void => {
      if (seen.has(id) || !topLevelIds.has(id)) return;
      seen.add(id);
      ordered.push(id);
    };

    // Keep the planner's own order first; it is the user's arrangement.
    for (const id of plannerIds) addIfMember(id);
    // Then timed tasks on that day by their start time.
    snapshot
      .filter(
        (task) =>
          !!task.dueWithTime &&
          task.dueWithTime > 0 &&
          !seen.has(task.id) &&
          topLevelIds.has(task.id),
      )
      .sort((a, b) => (a.dueWithTime ?? 0) - (b.dueWithTime ?? 0))
      .forEach((task) => addIfMember(task.id));
    // Anything else (legacy dueDay without a planner entry) in state order.
    snapshot.forEach((task) => addIfMember(task.id));

    return ordered;
  },
);

export const selectTomorrowPlanningTasksWithSubTasks = createSelector(
  selectTomorrowPlanningTaskIds,
  selectTaskFeatureState,
  (ids, taskState): TaskWithSubTasks[] => {
    const result: TaskWithSubTasks[] = [];
    for (const id of ids) {
      const task = mapSubTasksToTask(taskState.entities[id] ?? null, taskState);
      if (task) result.push(task);
    }
    return result;
  },
);
