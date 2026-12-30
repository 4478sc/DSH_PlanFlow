import { createSelector } from '@ngrx/store';
import { selectTodayTagRepair } from './work-context.selectors';
import { selectTagFeatureState } from '../../tag/store/tag.reducer';
import { TODAY_TAG } from '../../tag/tag.const';
import { selectPlannerState } from '../../planner/store/planner.selectors';
import { selectTaskFeatureState } from '../../tasks/store/task.selectors';
import { selectAllSectionsOrEmpty } from '../../section/store/section.selectors';
import { selectTodayStr } from '../../../root-store/app-state/app-state.selectors';
import { projectPlannerDayOrder } from '../../section/section-unsectioned-order.util';

/**
 * Today-tag repair can run before the due-day effects. Persist the missing
 * tasks in the same planner-day projection order the handoff uses, rather than
 * in task-state order. Valid stored ids keep their relative order; missing ids
 * are prepended because planTasksForToday prepends its taskIds.
 */
export const selectTodayTagRepairWithPlannerOrder = createSelector(
  selectTodayTagRepair,
  selectTagFeatureState,
  selectPlannerState,
  selectTaskFeatureState,
  selectAllSectionsOrEmpty,
  selectTodayStr,
  (repair, tagState, plannerState, taskState, sections, todayStr) => {
    if (!repair || !repair.needsRepair) {
      return repair;
    }

    const storedIds = tagState?.entities?.[TODAY_TAG.id]?.taskIds;
    const plannerDay = plannerState?.days?.[todayStr];
    const taskEntities = taskState?.entities;
    if (!storedIds || !plannerDay || !taskEntities || !todayStr) {
      return repair;
    }

    const storedSet = new Set(storedIds);
    const repairedOrder = repair.repairedTaskIds;
    const repairedStored = repairedOrder.filter((id) => storedSet.has(id));
    const missing = repairedOrder.filter((id) => !storedSet.has(id));
    if (missing.length === 0) {
      return repair;
    }

    const projected = projectPlannerDayOrder({
      day: todayStr,
      rawDayIds: plannerDay,
      sections,
      getTask: (id) => taskEntities[id],
      todayTaskIds: storedIds,
      orderToken: plannerState.unsectionedOrderTokens?.[todayStr],
    });
    const missingSet = new Set(missing);
    const projectedSet = new Set(projected);
    const orderedMissing = [
      ...projected.filter((id) => missingSet.has(id)),
      ...missing.filter((id) => !projectedSet.has(id)),
    ];
    const repairedTaskIds = [...orderedMissing, ...repairedStored];

    const unchanged =
      repairedTaskIds.length === repairedOrder.length &&
      repairedTaskIds.every((id, index) => id === repairedOrder[index]);
    return unchanged ? repair : { ...repair, repairedTaskIds };
  },
);
