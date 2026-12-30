import { moveItemInArray } from '../../util/move-item-in-array';

/**
 * Move one task in the visible Planner row order. Used for drags and keyboard
 * moves, where CDK/DOM indexes describe the projected rows, never the raw
 * planner.days array.
 */
export const getVisiblePlannerIdsAfterMove = (
  visibleIds: readonly string[],
  taskId: string,
  targetIndex: number,
): string[] => {
  const result = [...visibleIds];
  const fromIndex = result.indexOf(taskId);
  if (fromIndex === -1) {
    const safeIndex = Math.max(0, Math.min(targetIndex, result.length));
    result.splice(safeIndex, 0, taskId);
    return result;
  }
  return moveItemInArray(result, fromIndex, targetIndex);
};

/**
 * Rebuild the full projected planner day after a visible move. Only the moved
 * task changes position; hidden/raw-only ids keep their relative order.
 */
export const applyPlannerVisibleOrder = (
  projectedIds: readonly string[],
  visibleIdsAfterMove: readonly string[],
  taskId: string,
): string[] => {
  const taskIndex = visibleIdsAfterMove.indexOf(taskId);
  if (taskIndex === -1) return [...projectedIds];

  const base = projectedIds.filter((id) => id !== taskId);
  let insertIndex: number | undefined;
  for (let i = taskIndex - 1; i >= 0; i--) {
    const index = base.indexOf(visibleIdsAfterMove[i]);
    if (index !== -1) {
      insertIndex = index + 1;
      break;
    }
  }
  if (insertIndex === undefined) {
    for (let i = taskIndex + 1; i < visibleIdsAfterMove.length; i++) {
      const index = base.indexOf(visibleIdsAfterMove[i]);
      if (index !== -1) {
        insertIndex = index;
        break;
      }
    }
  }

  const result = [...base];
  result.splice(insertIndex ?? result.length, 0, taskId);
  return result;
};
