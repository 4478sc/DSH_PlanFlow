import { TODAY_TAG } from '../tag/tag.const';
import { WorkContextType } from '../work-context/work-context.model';
import {
  getTodaySectionIdForTomorrowSectionId,
  getTomorrowPlanningContextId,
} from '../section/section-daypart.util';
import { Section } from '../section/section.model';

export interface TomorrowSectionRolloverMove {
  sourceSectionId: string;
  sectionId: string;
  taskId: string;
  afterTaskId: string | null;
}

export interface TomorrowSectionRolloverPlan {
  sectionsToAdd: Section[];
  moves: TomorrowSectionRolloverMove[];
}

/**
 * Pure decision for carrying today's date-scoped Tomorrow sections into Today.
 * Only today's source context is considered, only unfinished tasks that are in
 * Today's list move, missing Today sections are added under stable IDs, and
 * existing Today sections/titles/tasks are never overwritten.
 */
export const planTomorrowSectionRollover = (
  sections: readonly Section[],
  undoneTodayIds: readonly string[],
  todayStr: string,
): TomorrowSectionRolloverPlan => {
  const sourceContextId = getTomorrowPlanningContextId(todayStr);
  const sourceSections = sections.filter(
    (section) =>
      section.contextId === sourceContextId &&
      section.contextType === WorkContextType.TAG,
  );
  const todayTaskIds = new Set(undoneTodayIds);
  const targetTaskIds = new Map<string, string[]>();
  const sourceToTarget = new Map<string, string>();
  const sectionsToAdd: Section[] = [];

  for (const source of sourceSections) {
    const targetId = getTodaySectionIdForTomorrowSectionId(source.id);
    if (!targetId) continue;
    const existing = sections.find((section) => section.id === targetId);
    if (existing) {
      if (
        existing.contextId !== TODAY_TAG.id ||
        existing.contextType !== WorkContextType.TAG
      ) {
        continue;
      }
      targetTaskIds.set(targetId, [...existing.taskIds]);
    } else {
      sectionsToAdd.push({
        id: targetId,
        contextId: TODAY_TAG.id,
        contextType: WorkContextType.TAG,
        title: source.title,
        isExpanded: true,
        taskIds: [],
      });
      targetTaskIds.set(targetId, []);
    }
    sourceToTarget.set(source.id, targetId);
  }

  const moves: TomorrowSectionRolloverMove[] = [];
  for (const source of sourceSections) {
    const targetId = sourceToTarget.get(source.id);
    if (!targetId) continue;
    const targetIds = targetTaskIds.get(targetId) ?? [];
    for (const taskId of source.taskIds) {
      if (!todayTaskIds.has(taskId) || targetIds.includes(taskId)) continue;
      moves.push({
        sourceSectionId: source.id,
        sectionId: targetId,
        taskId,
        afterTaskId: targetIds.length ? targetIds[targetIds.length - 1] : null,
      });
      targetIds.push(taskId);
    }
    targetTaskIds.set(targetId, targetIds);
  }

  return { sectionsToAdd, moves };
};
