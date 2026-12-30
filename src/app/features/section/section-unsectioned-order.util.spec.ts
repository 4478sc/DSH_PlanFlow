import { Section, SectionUnsectionedOrderHint } from './section.model';
import { projectPlannerDayOrder } from './section-unsectioned-order.util';
import { WorkContextType } from '../work-context/work-context.model';
import { getTomorrowPlanningContextId } from './section-daypart.util';

const DAY = '2026-12-21';
const CONTEXT_ID = getTomorrowPlanningContextId(DAY);
const TIMED = 123;

const task = (
  id: string,
  dueDay: string | null = DAY,
): { id: string; dueDay: string | null } => ({ id, dueDay });
const timedTask = (id: string): { id: string; dueDay: null; dueWithTime: number } => ({
  id,
  dueDay: null,
  dueWithTime: TIMED,
});
const section = (
  id: string,
  taskIds: string[],
  hints?: Record<string, SectionUnsectionedOrderHint>,
): Section => ({
  id,
  contextId: CONTEXT_ID,
  contextType: WorkContextType.TAG,
  title: id,
  taskIds,
  ...(hints ? { unsectionedOrderHints: hints } : {}),
});
const hint = (
  partial: Partial<SectionUnsectionedOrderHint> = {},
): SectionUnsectionedOrderHint => ({
  afterTaskId: null,
  visibleTaskIds: [],
  baseDayIds: [],
  createdAt: 1,
  ...partial,
});

const project = (
  rawDayIds: string[],
  sections: Section[],
  tasksById: Record<
    string,
    ReturnType<typeof task> | ReturnType<typeof timedTask> | undefined
  >,
  todayTaskIds: string[] = [],
  orderToken?: string,
): string[] =>
  projectPlannerDayOrder({
    day: DAY,
    rawDayIds,
    sections,
    getTask: (id) => tasksById[id],
    todayTaskIds,
    orderToken,
  });

describe('projectPlannerDayOrder', () => {
  it('returns the raw order without timed/missing rows when there are no hints', () => {
    expect(
      project(
        ['u1', 'timed', 'sec-task', 'u2', 'missing'],
        [section('alpha', ['sec-task'])],
        {
          u1: task('u1'),
          timed: timedTask('timed'),
          ['sec-task']: task('sec-task'),
          u2: task('u2'),
        },
      ),
    ).toEqual(['u1', 'sec-task', 'u2']);
  });

  it('drops duplicate raw day memberships without inventing order', () => {
    expect(project(['a', 'a', 'b', 'a'], [], { a: task('a'), b: task('b') })).toEqual([
      'a',
      'b',
    ]);
  });

  it('inserts a returned task after its anchor while keeping section slots fixed', () => {
    const result = project(
      ['u1', 'sec-task', 'u2', 'u3'],
      [
        section('alpha', ['sec-task'], {
          x: hint({
            afterTaskId: 'u2',
            visibleTaskIds: ['u1', 'u2', 'x', 'u3'],
            baseDayIds: ['u1', 'sec-task', 'u2', 'u3'],
          }),
        }),
      ],
      {
        u1: task('u1'),
        u2: task('u2'),
        u3: task('u3'),
        x: task('x'),
        ['sec-task']: task('sec-task'),
      },
    );

    expect(result).toEqual(['u1', 'sec-task', 'u2', 'x', 'u3']);
  });

  it('creates [p, x] when the day is missing and p is a dueDay-only anchor', () => {
    const result = project(
      [],
      [
        section('alpha', [], {
          x: hint({
            afterTaskId: 'p',
            visibleTaskIds: ['p', 'x'],
            baseDayIds: [],
          }),
        }),
      ],
      {
        p: task('p'),
        x: task('x'),
      },
    );

    expect(result).toEqual(['p', 'x']);
  });

  it('ignores a hint after the task re-enters any section', () => {
    const result = project(
      ['u1', 'x', 'u2'],
      [
        section('alpha', ['x'], {
          x: hint({
            afterTaskId: 'u2',
            visibleTaskIds: ['u1', 'u2', 'x'],
            baseDayIds: ['u1', 'x', 'u2'],
          }),
        }),
      ],
      {
        u1: task('u1'),
        u2: task('u2'),
        x: task('x'),
      },
    );

    expect(result).toEqual(['u1', 'x', 'u2']);
  });

  it('ignores a hint when the task was rescheduled to another day', () => {
    const result = project(
      ['u1', 'x', 'u2'],
      [
        section('alpha', [], {
          x: hint({
            afterTaskId: 'u2',
            visibleTaskIds: ['u1', 'u2', 'x'],
            baseDayIds: ['u1', 'x', 'u2'],
          }),
        }),
      ],
      {
        u1: task('u1'),
        u2: task('u2'),
        x: task('x', '2026-12-22'),
      },
    );

    expect(result).toEqual(['u1', 'x', 'u2']);
  });

  it('ignores a hint for a deleted task or a stale base day', () => {
    const base = {
      u1: task('u1'),
      u2: task('u2'),
    };
    expect(
      project(
        ['u1', 'u2'],
        [
          section('alpha', [], {
            gone: hint({ afterTaskId: 'u2', baseDayIds: ['u1', 'u2'] }),
          }),
        ],
        base,
      ),
    ).toEqual(['u1', 'u2']);
    expect(
      project(
        ['u2', 'u1'],
        [
          section('alpha', [], {
            x: hint({
              afterTaskId: 'u1',
              visibleTaskIds: ['u2', 'x', 'u1'],
              baseDayIds: ['u1', 'u2'],
            }),
          }),
        ],
        { ...base, x: task('x') },
      ),
    ).toEqual(['u2', 'u1']);
  });

  it('ignores hints for tasks already ordered in Today', () => {
    const result = project(
      [],
      [
        section('alpha', [], {
          x: hint({
            afterTaskId: 'p',
            visibleTaskIds: ['p', 'x'],
            baseDayIds: [],
          }),
        }),
      ],
      { p: task('p'), x: task('x') },
      ['x'],
    );

    expect(result).toEqual([]);
  });

  it('ignores a hint from an older ordinary-order generation even when the order returns', () => {
    const result = project(
      ['u1', 'x', 'u2'],
      [
        section('alpha', [], {
          x: hint({
            afterTaskId: 'u2',
            visibleTaskIds: ['u1', 'u2', 'x'],
            baseDayIds: ['u1', 'x', 'u2'],
            baseOrderToken: 'old-token',
          }),
        }),
      ],
      { u1: task('u1'), u2: task('u2'), x: task('x') },
      [],
      'new-token',
    );

    expect(result).toEqual(['u1', 'x', 'u2']);
  });

  it('merges same-anchor hints deterministically regardless of section order', () => {
    const buildSections = (reverse: boolean): Section[] => {
      const list = [
        section('alpha', [], {
          x: hint({
            afterTaskId: null,
            visibleTaskIds: ['x'],
            baseDayIds: ['u1', 'u2'],
            createdAt: 2,
          }),
        }),
        section('beta', [], {
          y: hint({
            afterTaskId: null,
            visibleTaskIds: ['y'],
            baseDayIds: ['u1', 'u2'],
            createdAt: 2,
          }),
        }),
      ];
      return reverse ? list.reverse() : list;
    };
    const tasks = { u1: task('u1'), u2: task('u2'), x: task('x'), y: task('y') };

    const forward = project(['u1', 'u2'], buildSections(false), tasks);
    const reverse = project(['u1', 'u2'], buildSections(true), tasks);

    expect(forward).toEqual(reverse);
    expect(forward).toEqual(['y', 'x', 'u1', 'u2']);
  });
});
