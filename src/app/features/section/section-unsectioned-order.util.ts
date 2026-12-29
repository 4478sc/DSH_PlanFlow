import { Section, SectionUnsectionedOrderHint } from './section.model';
import { WorkContextType } from '../work-context/work-context.model';
import { getTomorrowPlanningContextId } from './section-daypart.util';

export interface SectionUnsectionedHintTask {
  id: string;
  dueDay?: string | null;
  dueWithTime?: number | null;
}

export interface ProjectPlannerDayOrderParams {
  /** Planner day key, e.g. 2026-12-21. */
  day: string;
  /** The raw PLANNER day order. It is also the hint base fingerprint. */
  rawDayIds: readonly string[];
  sections?: readonly Section[];
  getTask: (id: string) => SectionUnsectionedHintTask | undefined;
  /** Raw TODAY_TAG.taskIds — tasks whose Today position is already saved. */
  todayTaskIds?: readonly string[];
  /** Current ordinary no-section reorder generation from PlannerState. */
  orderToken?: string;
}

interface EffectiveHint {
  sectionId: string;
  taskId: string;
  hint: SectionUnsectionedOrderHint;
}

const isStringOrNull = (value: unknown): value is string | null =>
  value === null || typeof value === 'string';

export const isSectionUnsectionedOrderHint = (
  value: unknown,
): value is SectionUnsectionedOrderHint => {
  if (!value || typeof value !== 'object') return false;
  const hint = value as Partial<SectionUnsectionedOrderHint>;
  return (
    isStringOrNull(hint.afterTaskId) &&
    Array.isArray(hint.visibleTaskIds) &&
    hint.visibleTaskIds.every((id) => typeof id === 'string') &&
    Array.isArray(hint.baseDayIds) &&
    hint.baseDayIds.every((id) => typeof id === 'string') &&
    typeof hint.createdAt === 'number' &&
    Number.isFinite(hint.createdAt) &&
    (hint.baseOrderToken === undefined || typeof hint.baseOrderToken === 'string')
  );
};

const sameIds = (first: readonly string[], second: readonly string[]): boolean =>
  first.length === second.length && first.every((id, index) => id === second[index]);

const compareHints = (first: EffectiveHint, second: EffectiveHint): number =>
  first.hint.createdAt - second.hint.createdAt ||
  first.sectionId.localeCompare(second.sectionId) ||
  first.taskId.localeCompare(second.taskId);

const getVisibleFallbackIndex = (
  order: readonly string[],
  visibleTaskIds: readonly string[],
  taskId: string,
): number | undefined => {
  const taskIndex = visibleTaskIds.indexOf(taskId);
  if (taskIndex === -1) return undefined;
  for (let i = taskIndex - 1; i >= 0; i--) {
    const index = order.indexOf(visibleTaskIds[i]);
    if (index !== -1) return index + 1;
  }
  for (let i = taskIndex + 1; i < visibleTaskIds.length; i++) {
    const index = order.indexOf(visibleTaskIds[i]);
    if (index !== -1) return index;
  }
  return undefined;
};

/**
 * Pure planner-day order projection for Tomorrow's unsectioned return hints.
 *
 * Hints live only on their source SECTION and are merged deterministically by
 * (createdAt, sourceSectionId, taskId). A hint applies only while its base day
 * order still matches the raw planner day, its task is still an ordinary
 * dueDay task for that day, it is not back in any section, and it is not in the
 * saved Today order. Hints never write section membership or work-context
 * order themselves.
 *
 * The full projected order keeps sectioned rows in their raw slots and only
 * reorders the unsectioned subsequence. This makes Tomorrow (no-section),
 * Planner (flat day order) and the cross-day handoff read the same order.
 */
export const projectPlannerDayOrder = ({
  day,
  rawDayIds,
  sections = [],
  getTask,
  todayTaskIds = [],
  orderToken,
}: ProjectPlannerDayOrderParams): string[] => {
  const tomorrowContextId = getTomorrowPlanningContextId(day);
  const todaySet = new Set(todayTaskIds);
  const allSectionTaskIds = new Set<string>();
  const daySectionTaskIds = new Set<string>();

  for (const section of sections) {
    const isDaySection =
      section.contextId === tomorrowContextId &&
      section.contextType === WorkContextType.TAG;
    for (const id of section.taskIds) {
      allSectionTaskIds.add(id);
      if (isDaySection) daySectionTaskIds.add(id);
    }
  }

  const isOrdinaryDueToday = (taskId: string): boolean => {
    const task = getTask(taskId);
    return (
      !!task &&
      !task.dueWithTime &&
      task.dueDay === day &&
      !todaySet.has(taskId) &&
      !allSectionTaskIds.has(taskId)
    );
  };

  const rawNormalPresentIds = [
    ...new Set(
      rawDayIds.filter((id) => {
        const task = getTask(id);
        return !!task && !task.dueWithTime;
      }),
    ),
  ];

  const eligibleByTask = new Map<string, EffectiveHint>();
  for (const section of sections) {
    if (
      section.contextId !== tomorrowContextId ||
      section.contextType !== WorkContextType.TAG
    ) {
      continue;
    }
    for (const [taskId, hint] of Object.entries(section.unsectionedOrderHints ?? {})) {
      if (
        !isSectionUnsectionedOrderHint(hint) ||
        hint.baseOrderToken !== orderToken ||
        !isOrdinaryDueToday(taskId) ||
        !sameIds(hint.baseDayIds, rawDayIds)
      ) {
        continue;
      }
      const candidate: EffectiveHint = { sectionId: section.id, taskId, hint };
      const current = eligibleByTask.get(taskId);
      if (!current || compareHints(current, candidate) < 0) {
        eligibleByTask.set(taskId, candidate);
      }
    }
  }
  if (eligibleByTask.size === 0) return rawNormalPresentIds;

  const effectiveHints = [...eligibleByTask.values()].sort(compareHints);
  const rawUnsectionedIds = rawNormalPresentIds.filter(
    (id) => !daySectionTaskIds.has(id),
  );
  const unsectionedOrder = [...rawUnsectionedIds];

  // Rebuild missing dueDay-only anchors/tasks from the latest visible lists.
  // Older concurrent hints fill their own missing rows deterministically.
  for (const { hint } of [...effectiveHints].reverse()) {
    const visible = hint.visibleTaskIds;
    for (let i = 0; i < visible.length; i++) {
      const id = visible[i];
      if (unsectionedOrder.includes(id) || !isOrdinaryDueToday(id)) continue;
      let insertIndex: number | undefined;
      for (let j = i - 1; j >= 0; j--) {
        const index = unsectionedOrder.indexOf(visible[j]);
        if (index !== -1) {
          insertIndex = index + 1;
          break;
        }
      }
      if (insertIndex === undefined) {
        for (let j = i + 1; j < visible.length; j++) {
          const index = unsectionedOrder.indexOf(visible[j]);
          if (index !== -1) {
            insertIndex = index;
            break;
          }
        }
      }
      unsectionedOrder.splice(insertIndex ?? unsectionedOrder.length, 0, id);
    }
  }

  // Apply the per-task anchors in the same fixed order. A later hint with the
  // same anchor lands nearest the anchor; null means the start of no-section.
  for (const { taskId, hint } of effectiveHints) {
    const currentIndex = unsectionedOrder.indexOf(taskId);
    if (currentIndex !== -1) {
      unsectionedOrder.splice(currentIndex, 1);
    } else if (!isOrdinaryDueToday(taskId)) {
      continue;
    }

    let insertIndex: number;
    if (hint.afterTaskId === null) {
      insertIndex = 0;
    } else {
      const anchorIndex = unsectionedOrder.indexOf(hint.afterTaskId);
      insertIndex =
        anchorIndex !== -1
          ? anchorIndex + 1
          : (getVisibleFallbackIndex(unsectionedOrder, hint.visibleTaskIds, taskId) ??
            unsectionedOrder.length);
    }
    unsectionedOrder.splice(insertIndex, 0, taskId);
  }

  // Keep section slots fixed and fill only unsectioned slots.
  const template: Array<string | undefined> = rawNormalPresentIds.map((id) =>
    daySectionTaskIds.has(id) ? id : undefined,
  );
  const addedCount = unsectionedOrder.length - rawUnsectionedIds.length;
  for (let i = 0; i < addedCount; i++) template.push(undefined);

  let unsectionedIndex = 0;
  for (let i = 0; i < template.length; i++) {
    if (template[i] === undefined) {
      const next = unsectionedOrder[unsectionedIndex++];
      if (next !== undefined) template[i] = next;
    }
  }
  if (unsectionedIndex < unsectionedOrder.length) {
    template.push(...unsectionedOrder.slice(unsectionedIndex));
  }

  return template.filter((id): id is string => id !== undefined);
};

/** True when any section for this Tomorrow day still carries return hints. */
export const hasSectionUnsectionedOrderHints = (
  sections: readonly Section[] | undefined,
  day: string,
): boolean => {
  const tomorrowContextId = getTomorrowPlanningContextId(day);
  return (sections ?? []).some(
    (section) =>
      section.contextId === tomorrowContextId &&
      section.contextType === WorkContextType.TAG &&
      Object.keys(section.unsectionedOrderHints ?? {}).length > 0,
  );
};
