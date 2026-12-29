import { selectTodayTagRepairWithPlannerOrder } from './today-tag-repair.selectors';
import { getTomorrowPlanningContextId } from '../../section/section-daypart.util';
import { WorkContextType } from '../work-context.model';

describe('selectTodayTagRepairWithPlannerOrder', () => {
  const DAY = '2026-12-21';
  const CONTEXT_ID = getTomorrowPlanningContextId(DAY);
  const hintDaySection = {
    id: 'sec-1',
    contextId: CONTEXT_ID,
    contextType: WorkContextType.TAG,
    title: 'Alpha',
    taskIds: ['a2'],
    unsectionedOrderHints: {
      a1: {
        afterTaskId: null,
        visibleTaskIds: ['a1', 'u1', 'u2', 'u3'],
        baseDayIds: ['u1', 'u2', 'u3', 'a1', 'a2'],
        createdAt: 1,
        baseOrderToken: '1',
      },
    },
  };
  const plannerState = {
    days: { [DAY]: ['u1', 'u2', 'u3', 'a1', 'a2'] },
    addPlannedTasksDialogLastShown: undefined,
    unsectionedOrderTokens: { [DAY]: '1' },
  };
  const taskEntities = Object.fromEntries(
    ['u1', 'u2', 'u3', 'a1', 'a2'].map((id) => [id, { id, dueDay: DAY }]),
  );

  it('orders missing due tasks by the planner projection and prepends them', () => {
    const result = selectTodayTagRepairWithPlannerOrder.projector(
      { needsRepair: true, repairedTaskIds: ['u3', 'u1', 'u2', 'a1', 'a2'] } as never,
      { entities: { TODAY: { id: 'TODAY', taskIds: [] } } } as never,
      plannerState as never,
      { entities: taskEntities } as never,
      [hintDaySection] as never,
      DAY,
    ) as { needsRepair: boolean; repairedTaskIds: string[] };

    expect(result.repairedTaskIds).toEqual(['a1', 'u1', 'u2', 'u3', 'a2']);
  });

  it('keeps stored valid Today order while moving missing tasks in front', () => {
    const result = selectTodayTagRepairWithPlannerOrder.projector(
      {
        needsRepair: true,
        repairedTaskIds: ['storedA', 'storedB', 'u3', 'u1'],
      } as never,
      { entities: { TODAY: { id: 'TODAY', taskIds: ['storedA', 'storedB'] } } } as never,
      {
        ...plannerState,
        days: { [DAY]: ['u1', 'u3'] },
      } as never,
      {
        entities: { u1: { id: 'u1', dueDay: DAY }, u3: { id: 'u3', dueDay: DAY } },
      } as never,
      [] as never,
      DAY,
    ) as { needsRepair: boolean; repairedTaskIds: string[] };

    expect(result.repairedTaskIds).toEqual(['u1', 'u3', 'storedA', 'storedB']);
  });

  it('falls back to the old repair order without a planner day', () => {
    const repair = { needsRepair: true, repairedTaskIds: ['u2', 'u1'] };
    const result = selectTodayTagRepairWithPlannerOrder.projector(
      repair as never,
      { entities: { TODAY: { id: 'TODAY', taskIds: [] } } } as never,
      { ...plannerState, days: {} } as never,
      { entities: taskEntities } as never,
      [hintDaySection] as never,
      DAY,
    );

    expect(result).toBe(repair);
  });
});
