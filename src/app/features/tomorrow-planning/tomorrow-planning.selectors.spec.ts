import { SchedulingSnapshot } from '../tasks/store/task.selectors';
import { getTomorrowDateStr } from './tomorrow-planning.util';
import {
  selectHasPendingTomorrowSectionRollover,
  selectTomorrowPlanningTaskIds,
  selectTomorrowUnplannableTasks,
} from './tomorrow-planning.selectors';
import {
  getTomorrowPlanningContextId,
  getTomorrowPlanningSectionId,
  TODAY_DAYPART_SECTION_IDS,
} from '../section/section-daypart.util';
import { Section } from '../section/section.model';
import { WorkContextType } from '../work-context/work-context.model';
import { parseDbDateStr } from '../../util/parse-db-date-str';

const TODAY = '2026-05-01';
const TOMORROW = getTomorrowDateStr(TODAY);
const NINE_HOURS_MS = 9 * 60 * 60 * 1000;
const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;
const SIXTEEN_HOURS_MS = 16 * 60 * 60 * 1000;

const snap = (
  id: string,
  partial: Partial<SchedulingSnapshot> = {},
): SchedulingSnapshot => ({
  id,
  isDone: false,
  dueDay: null,
  dueWithTime: null,
  deadlineDay: null,
  deadlineWithTime: null,
  parentId: null,
  subTaskIds: [],
  ...partial,
});

const idsFor = (
  plannerIds: string[],
  snapshot: SchedulingSnapshot[],
  todayStr = TODAY,
  sections: Section[] = [],
  todayTaskIds: string[] = [],
): string[] =>
  selectTomorrowPlanningTaskIds.projector(
    { days: { [TOMORROW]: plannerIds }, addPlannedTasksDialogLastShown: undefined },
    snapshot,
    todayStr,
    0,
    sections,
    todayTaskIds,
  );

describe('selectTomorrowPlanningTaskIds', () => {
  it('includes planner-day, due-day and timed tasks for logical tomorrow', () => {
    const timed = parseDbDateStr(TOMORROW).getTime() + NINE_HOURS_MS;
    const ids = idsFor(
      ['planned'],
      [
        snap('today-task', { dueDay: TODAY }),
        snap('planned'),
        snap('due-tomorrow', { dueDay: TOMORROW }),
        snap('timed-tomorrow', { dueWithTime: timed }),
        snap('next-week', { dueDay: '2026-05-08' }),
      ],
    );
    expect(ids).toEqual(['planned', 'timed-tomorrow', 'due-tomorrow']);
  });

  it('excludes done tasks and nested subtasks whose parent is also planned', () => {
    const ids = idsFor(
      ['parent', 'done'],
      [
        snap('parent', { subTaskIds: ['child'] }),
        snap('child', { parentId: 'parent', dueDay: TOMORROW }),
        snap('done', { isDone: true, dueDay: TOMORROW }),
        snap('solo-sub', { parentId: 'other', dueDay: TOMORROW }),
      ],
    );
    expect(ids).toEqual(['parent', 'solo-sub']);
  });

  it('follows the planner order and appends timed tasks by start time', () => {
    const base = parseDbDateStr(TOMORROW).getTime();
    const ids = idsFor(
      ['b', 'a'],
      [
        snap('timed-2', { dueWithTime: base + SIXTEEN_HOURS_MS }),
        snap('timed-1', { dueWithTime: base + EIGHT_HOURS_MS }),
        snap('b'),
        snap('a'),
      ],
    );
    expect(ids).toEqual(['b', 'a', 'timed-1', 'timed-2']);
  });

  it('returns nothing without a logical today string', () => {
    expect(idsFor(['x'], [snap('x')], '')).toEqual([]);
  });

  it('projects a tomorrow section return hint before timed rows', () => {
    const timer = parseDbDateStr(TOMORROW).getTime() + NINE_HOURS_MS;
    const ids = idsFor(
      ['u1', 'u2'],
      [
        snap('u1', { dueDay: TOMORROW }),
        snap('u2', { dueDay: TOMORROW }),
        snap('x', { dueDay: TOMORROW }),
        snap('timed', { dueWithTime: timer }),
      ],
      TODAY,
      [
        {
          id: 'sec-1',
          contextId: getTomorrowPlanningContextId(TOMORROW),
          contextType: WorkContextType.TAG,
          title: 'Section',
          taskIds: [],
          unsectionedOrderHints: {
            x: {
              afterTaskId: 'u1',
              visibleTaskIds: ['u1', 'x', 'u2'],
              baseDayIds: ['u1', 'u2'],
              createdAt: 1,
            },
          },
        },
      ],
    );

    expect(ids).toEqual(['u1', 'x', 'u2', 'timed']);
  });
});

describe('selectTomorrowUnplannableTasks', () => {
  it('targets only unfinished logical Tomorrow tasks, including explicitly planned children', () => {
    const timed = parseDbDateStr(TOMORROW).getTime() + NINE_HOURS_MS;
    const result = selectTomorrowUnplannableTasks.projector(
      {
        days: { [TOMORROW]: ['today', 'legacy-today', 'planner-only', 'other'] },
        addPlannedTasksDialogLastShown: undefined,
      },
      [
        snap('today', { dueDay: TODAY }),
        snap('legacy-today'),
        snap('planner-only'),
        snap('parent', { dueDay: TOMORROW }),
        snap('child', { parentId: 'parent', dueDay: TOMORROW }),
        snap('timed', { dueWithTime: timed }),
        snap('other', { dueDay: '2026-05-03' }),
        snap('done', { dueDay: TOMORROW, isDone: true }),
      ],
      TODAY,
      0,
      ['today', 'legacy-today'],
    );
    expect(result).toEqual({
      day: TOMORROW,
      taskIds: ['planner-only', 'parent', 'child', 'timed'],
    });
  });
});

describe('selectHasPendingTomorrowSectionRollover', () => {
  const source: Section = {
    id: getTomorrowPlanningSectionId(TODAY, 'morning'),
    contextId: getTomorrowPlanningContextId(TODAY),
    contextType: WorkContextType.TAG,
    title: 'Morning',
    taskIds: ['t1'],
  };

  it('is true while today has a source section or task to carry over', () => {
    expect(
      selectHasPendingTomorrowSectionRollover.projector([source], ['t1'], TODAY),
    ).toBeTrue();
    expect(
      selectHasPendingTomorrowSectionRollover.projector([], ['t1'], TODAY),
    ).toBeFalse();
  });

  it('is false for empty source sections or tasks that are no longer in Today', () => {
    expect(
      selectHasPendingTomorrowSectionRollover.projector(
        [{ ...source, taskIds: [] }],
        ['t1'],
        TODAY,
      ),
    ).toBeFalse();
    expect(
      selectHasPendingTomorrowSectionRollover.projector([source], [], TODAY),
    ).toBeFalse();
  });

  it('stays pending until a task already owned by Today is consumed from its source', () => {
    const target: Section = {
      id: TODAY_DAYPART_SECTION_IDS.morning,
      contextId: 'TODAY',
      contextType: WorkContextType.TAG,
      title: 'My morning',
      taskIds: ['t1'],
    };
    expect(
      selectHasPendingTomorrowSectionRollover.projector([target, source], ['t1'], TODAY),
    ).toBeTrue();
    expect(
      selectHasPendingTomorrowSectionRollover.projector(
        [target, { ...source, taskIds: [] }],
        ['t1'],
        TODAY,
      ),
    ).toBeFalse();
  });
});
