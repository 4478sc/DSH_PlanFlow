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
        unsectionedOrderTokens: { someDay: '1' },
      });
    });
  });

  describe('per-day hint generations', () => {
    it('bumps only the changed day on upsert, even when its order is unchanged', () => {
      const state = {
        ...plannerInitialState,
        days: { day: ['a'], otherDay: ['x'] },
        unsectionedOrderTokens: { day: '1', otherDay: '7' },
      };
      const first = plannerReducer(
        state,
        PlannerActions.upsertPlannerDay({ day: 'day', taskIds: ['a', 'b'] }),
      );
      expect(first.days.day).toEqual(['a', 'b']);
      expect(first.unsectionedOrderTokens).toEqual({ day: '2', otherDay: '7' });

      const sameOrder = plannerReducer(
        first,
        PlannerActions.upsertPlannerDay({ day: 'day', taskIds: ['a', 'b'] }),
      );
      expect(sameOrder.unsectionedOrderTokens).toEqual({ day: '3', otherDay: '7' });
      expect(sameOrder.unsectionedOrderTokens?.otherDay).toBe('7');
    });

    it('bumps only the target day on moveInList', () => {
      const result = plannerReducer(
        {
          ...plannerInitialState,
          days: { day: ['a', 'b'], otherDay: ['x'] },
          unsectionedOrderTokens: { day: '2', otherDay: '4' },
        },
        PlannerActions.moveInList({ targetDay: 'day', fromIndex: 0, toIndex: 1 }),
      );

      expect(result.unsectionedOrderTokens).toEqual({ day: '3', otherDay: '4' });
      expect(result.days.day).toEqual(['b', 'a']);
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
