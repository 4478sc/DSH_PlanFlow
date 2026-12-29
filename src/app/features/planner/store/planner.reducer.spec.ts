import { plannerInitialState, plannerReducer } from './planner.reducer';
import { PlannerActions } from './planner.actions';
import { DEFAULT_TASK } from '../../tasks/task.model';

describe('Planner Reducer', () => {
  describe('an unknown action', () => {
    it('should return the previous state', () => {
      const action = {} as any;
      const result = plannerReducer(plannerInitialState, action);
      expect(result).toBe(plannerInitialState);
    });
  });

  describe('moveBeforeTask', () => {
    it('should do nothing when the target does not exist', () => {
      const action = PlannerActions.moveBeforeTask({
        fromTask: { ...DEFAULT_TASK, id: '1', projectId: 'test' },
        toTaskId: '2',
      });
      const result = plannerReducer(
        {
          ...plannerInitialState,
          days: {
            someDay: [],
          },
        },
        action,
      );
      expect(result).toEqual({
        ...plannerInitialState,
        days: {
          someDay: [],
        },
      });
    });

    it('should move to index before target task', () => {
      const action = PlannerActions.moveBeforeTask({
        fromTask: { ...DEFAULT_TASK, id: '1', projectId: 'test' },
        toTaskId: '2',
      });
      const result = plannerReducer(
        {
          ...plannerInitialState,
          days: {
            someDay: ['2'],
          },
        },
        action,
      );
      expect(result).toEqual({
        ...plannerInitialState,
        days: {
          someDay: ['1', '2'],
        },
      });
    });
  });

  describe('upsertPlannerDay hint generation', () => {
    it('stores the new ordinary-order token carried by the action', () => {
      const result = plannerReducer(
        {
          ...plannerInitialState,
          days: { day: ['a'] },
          unsectionedOrderToken: 'old',
        },
        PlannerActions.upsertPlannerDay({
          day: 'day',
          taskIds: ['a', 'b'],
          unsectionedOrderToken: 'new',
        }),
      );

      expect(result.unsectionedOrderToken).toBe('new');
      expect(result.days.day).toEqual(['a', 'b']);
    });
  });

  describe('cleanupOldAndUndefinedPlannerTasks', () => {
    const today = '2026-12-21';
    const state = {
      ...plannerInitialState,
      days: {
        ['2026-12-20']: ['past'],
        [today]: ['unsaved'],
        ['2026-12-22']: ['future'],
      },
    };

    it('keeps the historical delete-today behavior without the order payload', () => {
      const result = plannerReducer(
        state,
        PlannerActions.cleanupOldAndUndefinedPlannerTasks({
          today,
          allTaskIds: ['past', 'unsaved', 'future'],
        }),
      );
      expect(result.days).toEqual({ ['2026-12-22']: ['future'] });
    });

    it('keeps today while it holds order not saved in the raw Today order', () => {
      const result = plannerReducer(
        state,
        PlannerActions.cleanupOldAndUndefinedPlannerTasks({
          today,
          allTaskIds: ['past', 'unsaved', 'future'],
          todayOrderedTaskIds: [],
        }),
      );
      expect(result.days[today]).toEqual(['unsaved']);
      expect(result.days['2026-12-20']).toBeUndefined();
      expect(result.days['2026-12-22']).toEqual(['future']);
    });

    it('deletes today once every kept task has a saved Today position', () => {
      const result = plannerReducer(
        state,
        PlannerActions.cleanupOldAndUndefinedPlannerTasks({
          today,
          allTaskIds: ['past', 'unsaved', 'future'],
          todayOrderedTaskIds: ['unsaved'],
        }),
      );
      expect(result.days[today]).toBeUndefined();
    });
  });

  // NOTE: planTaskForDay is now tested in planner-shared.reducer.spec.ts
});
