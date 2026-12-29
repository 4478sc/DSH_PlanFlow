import { createReducer, on } from '@ngrx/store';
import { PlannerActions } from './planner.actions';
import { moveItemInArray } from '../../../util/move-item-in-array';
import { loadAllData } from '../../../root-store/meta/load-all-data.action';
import { TaskSharedActions } from '../../../root-store/meta/task-shared.actions';
import { Log } from '../../../core/log';

export const plannerFeatureKey = 'planner';

export interface PlannerState {
  days: {
    [dayDate: string]: string[];
  };
  addPlannedTasksDialogLastShown: string | undefined;
  /**
   * Per-day generation of ordinary reorders (Tomorrow no-section, Planner drag
   * and keyboard moves). Section return hints store the generation for their
   * own day; a later reorder of that day sets a new one, even when the resulting
   * order happens to equal the old base. Other days are untouched.
   */
  unsectionedOrderTokens?: Record<string, string>;
}

/** Deterministic per-day generation bump used by planner order actions. */
export const bumpUnsectionedOrderToken = (
  tokens: Record<string, string> | undefined,
  day: string,
): Record<string, string> => {
  const previous = tokens?.[day];
  const previousNumber = previous && /^\d+$/.test(previous) ? Number(previous) : 0;
  return { ...(tokens ?? {}), [day]: String(previousNumber + 1) };
};

export const plannerInitialState: PlannerState = {
  days: {},
  addPlannedTasksDialogLastShown: undefined,
  // addPlannedTasksDialogLastShown: undefined,
};

// NOTE: PlannerState has optional persisted fields, so the feature is
// registered with StoreModule.forFeature(key, reducer) instead of
// createFeature, which rejects optional state properties.
export const plannerReducer = createReducer(
  plannerInitialState,

  // META ACTIONS
  // ------------
  on(loadAllData, (state, { appDataComplete }) =>
    appDataComplete.planner ? appDataComplete.planner : state,
  ),

  on(TaskSharedActions.scheduleTaskWithTime, (state, action) => {
    const daysCopy = { ...state.days };
    Object.keys(daysCopy).forEach((day) => {
      const filtered = daysCopy[day].filter((id) => id !== action.task.id);
      if (filtered.length !== daysCopy[day].length) {
        daysCopy[day] = filtered;
      }
    });
    return {
      ...state,
      days: {
        ...daysCopy,
      },
    };
  }),

  on(TaskSharedActions.unscheduleTask, (state, action) => {
    const daysCopy = { ...state.days };
    Object.keys(daysCopy).forEach((day) => {
      const filtered = daysCopy[day].filter((id) => id !== action.id);
      if (filtered.length !== daysCopy[day].length) {
        daysCopy[day] = filtered;
      }
    });
    return {
      ...state,
      days: {
        ...daysCopy,
      },
    };
  }),

  // STANDARD_ACTIONS
  // ------------

  on(PlannerActions.upsertPlannerDay, (state, action) => ({
    ...state,
    days: {
      ...state.days,
      [action.day]: action.taskIds,
    },
    unsectionedOrderTokens: bumpUnsectionedOrderToken(
      state.unsectionedOrderTokens,
      action.day,
    ),
  })),

  on(
    PlannerActions.cleanupOldAndUndefinedPlannerTasks,
    (state, { today, allTaskIds, todayOrderedTaskIds }) => {
      const daysCopy = { ...state.days };
      const todayTime = new Date(today).getTime();
      // Use Set for O(1) lookup instead of O(n) .includes() in filter
      const allTaskIdSet = new Set(allTaskIds);
      const todayOrderedSet = todayOrderedTaskIds
        ? new Set(todayOrderedTaskIds)
        : undefined;
      let wasChanged = false;
      Object.keys(daysCopy).forEach((day) => {
        const dayTime = new Date(day).getTime();
        const dayVal = daysCopy[day];
        const definedDayVal = dayVal.filter((id) => allTaskIdSet.has(id));
        // Keep today's day only while it still carries explicit order that the
        // Today tag has not saved yet. Without the optional payload we keep the
        // historical delete-today behavior.
        const hasUnsavedTodayOrder =
          !!todayOrderedSet &&
          dayTime === todayTime &&
          definedDayVal.some((id) => !todayOrderedSet.has(id));
        if (dayTime <= todayTime && !hasUnsavedTodayOrder) {
          delete daysCopy[day];
          wasChanged = true;
          return;
        }
        // remove all deleted tasks if day was kept
        if (definedDayVal.length !== dayVal.length) {
          daysCopy[day] = definedDayVal;
          wasChanged = true;
        }
      });
      if (!wasChanged) {
        return state;
      }

      return {
        ...state,
        days: {
          ...daysCopy,
        },
      };
    },
  ),

  // NOTE: transferTask is now handled in planner-shared.reducer.ts

  on(PlannerActions.moveInList, (state, action) => {
    const targetDays = state.days[action.targetDay] || [];
    return {
      ...state,
      days: {
        ...state.days,
        [action.targetDay]: moveItemInArray(targetDays, action.fromIndex, action.toIndex),
      },
      unsectionedOrderTokens: bumpUnsectionedOrderToken(
        state.unsectionedOrderTokens,
        action.targetDay,
      ),
    };
  }),

  on(PlannerActions.moveBeforeTask, (state, action) => {
    // TODO check if we can mutate less
    const daysCopy = { ...state.days };
    // filter out from other days
    const mutatedDays = new Set<string>();
    Object.keys(daysCopy).forEach((dayI) => {
      // Use indexOf once instead of includes + filter (avoids double scan)
      const fromIndex = daysCopy[dayI].indexOf(action.fromTask.id);
      if (fromIndex !== -1) {
        daysCopy[dayI] = [
          ...daysCopy[dayI].slice(0, fromIndex),
          ...daysCopy[dayI].slice(fromIndex + 1),
        ];
        mutatedDays.add(dayI);
      }
      const toIndex = daysCopy[dayI].indexOf(action.toTaskId);
      if (toIndex > -1) {
        Log.log('toIndex', toIndex);
        const tidsForDay = [...daysCopy[dayI]];
        tidsForDay.splice(toIndex, 0, action.fromTask.id);
        daysCopy[dayI] = tidsForDay;
        mutatedDays.add(dayI);
      }
    });
    if (mutatedDays.size === 0) {
      return state;
    }

    let tokens = state.unsectionedOrderTokens;
    mutatedDays.forEach((day) => {
      tokens = bumpUnsectionedOrderToken(tokens, day);
    });

    return {
      ...state,
      days: {
        ...daysCopy,
      },
      unsectionedOrderTokens: tokens,
    };
  }),

  // NOTE: planTaskForDay is now handled in planner-shared.reducer.ts

  on(PlannerActions.updatePlannerDialogLastShown, (state, { today }) => ({
    ...state,
    addPlannedTasksDialogLastShown: today,
  })),
);
