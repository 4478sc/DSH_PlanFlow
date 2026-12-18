import {
  getTomorrowPlanningContextId,
  getTomorrowPlanningSectionId,
  TODAY_DAYPART_SECTION_IDS,
} from '../section/section-daypart.util';
import { Section, SectionState } from '../section/section.model';
import { TODAY_TAG } from '../tag/tag.const';
import { WorkContextType } from '../work-context/work-context.model';
import {
  addSection,
  addTaskToSection,
  removeTaskFromSection,
} from '../section/store/section.actions';
import { initialSectionState, sectionReducer } from '../section/store/section.reducer';
import {
  type TomorrowSectionRolloverSourceRemoval,
  planTomorrowSectionRollover,
} from './tomorrow-planning-rollover.util';

const TODAY = '2026-05-02';
const makeSection = (
  id: string,
  taskIds: string[],
  title = 'Section',
  contextId = TODAY_TAG.id,
): Section => ({
  id,
  contextId,
  contextType: WorkContextType.TAG,
  title,
  isExpanded: true,
  taskIds,
});

const makeTomorrowSection = (
  day: string,
  slot: string,
  taskIds: string[],
  title = slot,
): Section =>
  makeSection(
    getTomorrowPlanningSectionId(day, slot),
    taskIds,
    title,
    getTomorrowPlanningContextId(day),
  );

const makeSourceRemoval = (
  sectionId: string,
  taskId: string,
): TomorrowSectionRolloverSourceRemoval => ({
  sectionId,
  taskId,
  workContextId: getTomorrowPlanningContextId(TODAY),
  workContextType: WorkContextType.TAG,
  workContextAfterTaskId: null,
});

const applyPlan = (
  sections: Section[],
  plan: ReturnType<typeof planTomorrowSectionRollover>,
): Section[] => {
  let state: SectionState = {
    ...initialSectionState,
    ids: sections.map((section) => section.id),
    entities: Object.fromEntries(sections.map((section) => [section.id, section])),
  };
  for (const section of plan.sectionsToAdd) {
    state = sectionReducer(state, addSection({ section }));
  }
  for (const move of plan.moves) {
    state = sectionReducer(state, addTaskToSection(move));
  }
  for (const removal of plan.sourceRemovals) {
    state = sectionReducer(state, removeTaskFromSection(removal));
  }
  return state.ids.map((id) => state.entities[id]!) as Section[];
};

const emptyPlan = {
  sectionsToAdd: [],
  moves: [],
  sourceRemovals: [],
};

describe('planTomorrowSectionRollover', () => {
  it('creates only missing Today targets that have a valid move', () => {
    const sections = [
      makeTomorrowSection(TODAY, 'morning', ['m1', 'm2'], 'Morning'),
      makeTomorrowSection(TODAY, 'afternoon', ['a1'], 'Afternoon'),
      makeTomorrowSection(TODAY, 'evening', [], 'Evening'),
    ];
    const plan = planTomorrowSectionRollover(sections, ['m1', 'm2', 'a1'], TODAY);

    // The empty evening source must not resurrect a deleted Today section.
    expect(plan.sectionsToAdd.map((section) => section.id)).toEqual([
      TODAY_DAYPART_SECTION_IDS.morning,
      TODAY_DAYPART_SECTION_IDS.afternoon,
    ]);
    expect(plan.moves).toEqual([
      {
        sourceSectionId: getTomorrowPlanningSectionId(TODAY, 'morning'),
        sectionId: TODAY_DAYPART_SECTION_IDS.morning,
        taskId: 'm1',
        afterTaskId: null,
      },
      {
        sourceSectionId: getTomorrowPlanningSectionId(TODAY, 'morning'),
        sectionId: TODAY_DAYPART_SECTION_IDS.morning,
        taskId: 'm2',
        afterTaskId: 'm1',
      },
      {
        sourceSectionId: getTomorrowPlanningSectionId(TODAY, 'afternoon'),
        sectionId: TODAY_DAYPART_SECTION_IDS.afternoon,
        taskId: 'a1',
        afterTaskId: null,
      },
    ]);

    const result = applyPlan(sections, plan);
    const today = (id: string): Section | undefined =>
      result.find((section) => section.id === id);
    expect(today(TODAY_DAYPART_SECTION_IDS.morning)!.taskIds).toEqual(['m1', 'm2']);
    expect(today(TODAY_DAYPART_SECTION_IDS.afternoon)!.taskIds).toEqual(['a1']);
    expect(today(TODAY_DAYPART_SECTION_IDS.evening)).toBeUndefined();
    // Source sections are emptied by the same atomic move.
    expect(result.find((s) => s.id.includes('morning'))!.taskIds).toEqual([]);
  });

  it('reuses existing renamed Today presets and preserves their title and tasks', () => {
    const sections = [
      makeSection(TODAY_DAYPART_SECTION_IDS.morning, ['today-1'], 'My morning'),
      makeSection('custom-today', ['keep-me'], 'Custom'),
      makeTomorrowSection(TODAY, 'morning', ['t1', 't2'], 'Renamed tomorrow'),
    ];
    const plan = planTomorrowSectionRollover(
      sections,
      ['today-1', 't1', 't2', 'keep-me'],
      TODAY,
    );

    expect(plan.sectionsToAdd).toEqual([]);
    expect(plan.sourceRemovals).toEqual([]);
    const result = applyPlan(sections, plan);
    const morning = result.find(
      (section) => section.id === TODAY_DAYPART_SECTION_IDS.morning,
    )!;
    expect(morning.title).toBe('My morning');
    expect(morning.taskIds).toEqual(['today-1', 't1', 't2']);
    expect(result.find((s) => s.id === 'custom-today')!.taskIds).toEqual(['keep-me']);
  });

  it('does not create Today sections when no task has a valid move', () => {
    const sections = [
      makeTomorrowSection(TODAY, 'morning', [], 'Empty'),
      makeTomorrowSection(TODAY, 'afternoon', ['completed-task'], 'Completed'),
      makeTomorrowSection(TODAY, 'evening', ['not-in-today-anymore'], 'Rescheduled'),
    ];
    expect(planTomorrowSectionRollover(sections, [], TODAY)).toEqual(emptyPlan);
  });

  it('never migrates a plan scoped to another date', () => {
    const oldDay = '2026-05-01';
    const sections = [makeTomorrowSection(oldDay, 'morning', ['t1'])];
    const plan = planTomorrowSectionRollover(sections, ['t1'], TODAY);
    expect(plan).toEqual(emptyPlan);
  });

  it('does not move rescheduled or completed tasks that are no longer in Today', () => {
    const sections = [makeTomorrowSection(TODAY, 'morning', ['kept', 'gone'])];
    const plan = planTomorrowSectionRollover(sections, ['kept'], TODAY);
    expect(plan.moves.map((move) => move.taskId)).toEqual(['kept']);
    expect(plan.sectionsToAdd.map((section) => section.id)).toEqual([
      TODAY_DAYPART_SECTION_IDS.morning,
    ]);
  });

  it('does not duplicate a task already in the matching Today section and consumes its source', () => {
    const todayMorningId = TODAY_DAYPART_SECTION_IDS.morning;
    const sections = [
      makeSection(todayMorningId, ['t1']),
      makeTomorrowSection(TODAY, 'morning', ['t1', 't2']),
    ];
    const plan = planTomorrowSectionRollover(sections, ['t1', 't2'], TODAY);
    expect(plan.moves).toEqual([
      {
        sourceSectionId: getTomorrowPlanningSectionId(TODAY, 'morning'),
        sectionId: todayMorningId,
        taskId: 't2',
        afterTaskId: 't1',
      },
    ]);
    expect(plan.sourceRemovals).toEqual([
      makeSourceRemoval(getTomorrowPlanningSectionId(TODAY, 'morning'), 't1'),
    ]);
    const result = applyPlan(sections, plan);
    expect(result.find((s) => s.id === todayMorningId)!.taskIds).toEqual(['t1', 't2']);
    expect(
      result.find((s) => s.id === getTomorrowPlanningSectionId(TODAY, 'morning'))!
        .taskIds,
    ).toEqual([]);
  });

  it('keeps a task already owned by a different Today section in place and consumes its source', () => {
    const customTodayId = 'custom-today';
    const sections = [
      makeSection(customTodayId, ['t1'], 'User section'),
      makeTomorrowSection(TODAY, 'morning', ['t1', 't2']),
    ];
    const plan = planTomorrowSectionRollover(sections, ['t1', 't2'], TODAY);
    expect(plan.moves.map((move) => move.taskId)).toEqual(['t2']);
    expect(plan.sourceRemovals).toEqual([
      makeSourceRemoval(getTomorrowPlanningSectionId(TODAY, 'morning'), 't1'),
    ]);
    const result = applyPlan(sections, plan);
    expect(result.find((s) => s.id === customTodayId)!.taskIds).toEqual(['t1']);
    expect(
      result.find((s) => s.id === TODAY_DAYPART_SECTION_IDS.morning)!.taskIds,
    ).toEqual(['t2']);
  });

  it('deduplicates a task listed in multiple source sections and consumes the other source', () => {
    const sections = [
      makeTomorrowSection(TODAY, 'morning', ['t1'], 'Morning'),
      makeTomorrowSection(TODAY, 'afternoon', ['t1'], 'Afternoon'),
    ];
    const plan = planTomorrowSectionRollover(sections, ['t1'], TODAY);
    expect(plan.moves).toEqual([
      {
        sourceSectionId: getTomorrowPlanningSectionId(TODAY, 'morning'),
        sectionId: TODAY_DAYPART_SECTION_IDS.morning,
        taskId: 't1',
        afterTaskId: null,
      },
    ]);
    expect(plan.sectionsToAdd.map((section) => section.id)).toEqual([
      TODAY_DAYPART_SECTION_IDS.morning,
    ]);
    expect(plan.sourceRemovals).toEqual([
      makeSourceRemoval(getTomorrowPlanningSectionId(TODAY, 'afternoon'), 't1'),
    ]);
  });

  it('maps a custom Tomorrow section without relying on its title', () => {
    const sections = [makeTomorrowSection(TODAY, 'my-key', ['t1'], 'Evening?')];
    const plan = planTomorrowSectionRollover(sections, ['t1'], TODAY);
    expect(plan.sectionsToAdd[0].id).toBe('today-from-tomorrow:my-key');
    expect(plan.sectionsToAdd[0].title).toBe('Evening?');
  });

  it('does not merge into a Today section that only shares the same title', () => {
    const sections = [
      makeSection('custom-today', ['keep-me'], 'Morning'),
      makeTomorrowSection(TODAY, 'morning', ['t1'], 'Morning'),
    ];
    const plan = planTomorrowSectionRollover(sections, ['keep-me', 't1'], TODAY);
    expect(plan.sectionsToAdd.map((section) => section.id)).toEqual([
      TODAY_DAYPART_SECTION_IDS.morning,
    ]);
    expect(plan.moves[0].sectionId).toBe(TODAY_DAYPART_SECTION_IDS.morning);
    const result = applyPlan(sections, plan);
    expect(result.find((s) => s.id === 'custom-today')!.taskIds).toEqual(['keep-me']);
  });

  it('is idempotent after its actions are applied', () => {
    const sections = [
      makeTomorrowSection(TODAY, 'morning', ['t1']),
      makeTomorrowSection(TODAY, 'afternoon', ['t2']),
    ];
    const firstPlan = planTomorrowSectionRollover(sections, ['t1', 't2'], TODAY);
    const after = applyPlan(sections, firstPlan);
    expect(after.map((s) => s.taskIds)).toEqual([[], [], ['t1'], ['t2']]);
    const secondPlan = planTomorrowSectionRollover(after, ['t1', 't2'], TODAY);
    expect(secondPlan).toEqual(emptyPlan);
  });

  it('does not recreate a Today section deleted after its source was consumed', () => {
    const sections = [makeTomorrowSection(TODAY, 'morning', ['t1'])];
    const afterMigration = applyPlan(
      sections,
      planTomorrowSectionRollover(sections, ['t1'], TODAY),
    );
    const afterDelete = afterMigration.filter(
      (section) => section.id !== TODAY_DAYPART_SECTION_IDS.morning,
    );
    expect(planTomorrowSectionRollover(afterDelete, ['t1'], TODAY)).toEqual(emptyPlan);
  });
});
