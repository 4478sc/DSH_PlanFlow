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

export interface TomorrowSectionRolloverSourceRemoval {
  sectionId: string;
  taskId: string;
  workContextId: string;
  workContextType: WorkContextType;
  workContextAfterTaskId: string | null;
}

export interface TomorrowSectionRolloverPlan {
  sectionsToAdd: Section[];
  moves: TomorrowSectionRolloverMove[];
  sourceRemovals: TomorrowSectionRolloverSourceRemoval[];
}

/**
 * Pure decision for carrying today's date-scoped Tomorrow sections into Today.
 *
 * - Only today's source context is considered, and only unfinished tasks that
 *   are in Today's list are carried over.
 * - Source -> Today section identity comes only from stable IDs. Titles are
 *   copied onto a newly created Today section but never used for matching, so
 *   a renamed or translated existing Today section is never rewritten.
 * - Missing Today sections are created only when at least one valid task move
 *   targets them. Empty source sections (or sections whose tasks are already
 *   in Today) do not resurrect a deleted Today section on restart.
 * - A task already present in any Today section keeps that ownership and is
 *   not moved into a second section. Each task is moved at most once per plan.
 * - Consumed source memberships are explicit: a valid move consumes its own
 *   source in the same atomic action, while duplicate/already-owned source
 *   memberships are reported as sourceRemovals so later runs cannot move the
 *   task again after the user rearranges or deletes Today sections.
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
  const todaySections = sections.filter(
    (section) =>
      section.contextId === TODAY_TAG.id && section.contextType === WorkContextType.TAG,
  );
  const todaySectionsById = new Map(
    todaySections.map((section) => [section.id, section]),
  );
  const ownedTodayTaskIds = new Set<string>();
  const targetTaskIds = new Map<string, string[]>();

  for (const section of todaySections) {
    for (const taskId of section.taskIds) {
      ownedTodayTaskIds.add(taskId);
    }
    targetTaskIds.set(section.id, [...section.taskIds]);
  }

  const sectionsToAdd: Section[] = [];
  const moves: TomorrowSectionRolloverMove[] = [];
  const processedTaskIds = new Set<string>();
  const moveSourceByTaskId = new Map<string, string>();
  const existingSectionIds = new Set(sections.map((section) => section.id));

  for (const source of sourceSections) {
    const targetId = getTodaySectionIdForTomorrowSectionId(source.id);
    const hasTargetCollision =
      !!targetId && existingSectionIds.has(targetId) && !todaySectionsById.has(targetId);

    for (const taskId of source.taskIds) {
      if (!todayTaskIds.has(taskId) || processedTaskIds.has(taskId)) continue;

      if (ownedTodayTaskIds.has(taskId)) {
        processedTaskIds.add(taskId);
        continue;
      }
      if (!targetId || hasTargetCollision) continue;

      if (!todaySectionsById.has(targetId) && !targetTaskIds.has(targetId)) {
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

      const targetIds = targetTaskIds.get(targetId) ?? [];
      moves.push({
        sourceSectionId: source.id,
        sectionId: targetId,
        taskId,
        afterTaskId: targetIds.length ? targetIds[targetIds.length - 1] : null,
      });
      targetIds.push(taskId);
      targetTaskIds.set(targetId, targetIds);
      processedTaskIds.add(taskId);
      moveSourceByTaskId.set(taskId, source.id);
    }
  }

  // Duplicate source memberships and source tasks that were already owned by
  // another Today section are consumed without moving or reordering anything.
  const sourceRemovals: TomorrowSectionRolloverSourceRemoval[] = [];
  const removalKeys = new Set<string>();
  for (const source of sourceSections) {
    for (const taskId of source.taskIds) {
      if (!processedTaskIds.has(taskId)) continue;
      if (moveSourceByTaskId.get(taskId) === source.id) continue;
      const key = JSON.stringify([source.id, taskId]);
      if (removalKeys.has(key)) continue;
      removalKeys.add(key);
      sourceRemovals.push({
        sectionId: source.id,
        taskId,
        workContextId: source.contextId,
        workContextType: source.contextType,
        workContextAfterTaskId: null,
      });
    }
  }

  return { sectionsToAdd, moves, sourceRemovals };
};
