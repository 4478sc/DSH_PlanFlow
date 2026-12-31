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
import {
  selectAllSections,
  selectAllSectionsOrEmpty,
} from '../section/store/section.selectors';
import { projectPlannerDayOrder } from '../section/section-unsectioned-order.util';
import { selectTodayTagTaskIds } from '../tag/store/tag.reducer';
import { selectUndoneTodayTaskIds } from '../work-context/store/work-context.selectors';
import { planTomorrowSectionRollover } from './tomorrow-planning-rollover.util';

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
  selectAllSectionsOrEmpty,
  selectTodayTagTaskIds,
  (
    plannerState,
    snapshot,
    todayStr,
    startOfNextDayDiffMs,
    sections,
    todayOrderedTaskIds,
  ): string[] => {
    if (!todayStr || !plannerState) return [];
    const tomorrowStr = getTomorrowDateStr(todayStr);
    if (!tomorrowStr) return [];

    const byId = new Map(snapshot.map((task) => [task.id, task]));
    // Section return hints fold into the same explicit day order Planner and
    // the cross-day handoff read. Timed rows stay in their own start-time list.
    const plannerIds = projectPlannerDayOrder({
      day: tomorrowStr,
      rawDayIds: plannerState.days?.[tomorrowStr] ?? [],
      sections,
      getTask: (id) => byId.get(id),
      todayTaskIds: todayOrderedTaskIds,
      orderToken: plannerState.unsectionedOrderTokens?.[tomorrowStr],
    });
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

/**
 * Bulk unplan includes explicitly planned nested subtasks too. Don't let a
 * stale planner row clear a task actually scheduled for another day.
 */
export const selectTomorrowUnplannableTasks = createSelector(
  selectPlannerState,
  selectTaskSchedulingSnapshot,
  selectTodayStr,
  selectStartOfNextDayDiffMs,
  selectTodayTagTaskIds,
  (planner, tasks, today, offset, todayOrder) => {
    const day = getTomorrowDateStr(today);
    if (!day) return { day, taskIds: [] };
    const planned = new Set(planner?.days?.[day] ?? []);
    const todayIds = new Set(todayOrder);
    const taskIds = tasks
      .filter((task) => {
        if (task.isDone) return false;
        if (task.dueWithTime) return isTodayWithOffset(task.dueWithTime, day, offset);
        if (task.dueDay) return task.dueDay === day;
        return planned.has(task.id) && !todayIds.has(task.id);
      })
      .map((task) => task.id);
    return { day, taskIds };
  },
);

/**
 * True while today's date-scoped Tomorrow plan still has a target section,
 * task move, or consumed-source cleanup waiting for Today. Drives a sync-aware
 * reconciliation effect so a plan that
 * arrives late over sync (after the initial date-change rollover) is still
 * carried across, without polling or blind retries.
 */
export const selectHasPendingTomorrowSectionRollover = createSelector(
  selectAllSections,
  selectUndoneTodayTaskIds,
  selectTodayStr,
  (sections, undoneTodayIds, todayStr): boolean => {
    if (!todayStr) return false;
    const plan = planTomorrowSectionRollover(sections, undoneTodayIds, todayStr);
    return (
      plan.sectionsToAdd.length > 0 ||
      plan.moves.length > 0 ||
      plan.sourceRemovals.length > 0
    );
  },
);
