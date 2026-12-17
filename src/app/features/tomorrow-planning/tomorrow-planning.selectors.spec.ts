import { SchedulingSnapshot } from '../tasks/store/task.selectors';
import { getTomorrowDateStr } from './tomorrow-planning.util';
import { selectTomorrowPlanningTaskIds } from './tomorrow-planning.selectors';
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
): string[] =>
  selectTomorrowPlanningTaskIds.projector(
    { days: { [TOMORROW]: plannerIds }, addPlannedTasksDialogLastShown: undefined },
    snapshot,
    todayStr,
    0,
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
});
