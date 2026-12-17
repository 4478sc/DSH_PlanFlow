import {
  getTomorrowPlanningContextId,
  getTomorrowPlanningSectionId,
  TODAY_DAYPART_SECTION_IDS,
} from '../section/section-daypart.util';
import { Section, SectionState } from '../section/section.model';
import { TODAY_TAG } from '../tag/tag.const';
import { WorkContextType } from '../work-context/work-context.model';
import { addSection, addTaskToSection } from '../section/store/section.actions';
import { initialSectionState, sectionReducer } from '../section/store/section.reducer';
import { planTomorrowSectionRollover } from './tomorrow-planning-rollover.util';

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
  return state.ids.map((id) => state.entities[id]!) as Section[];
};

describe('planTomorrowSectionRollover', () => {
  it('creates missing Today presets and moves unfinished tasks into matching slots', () => {
    const sections = [
      makeTomorrowSection(TODAY, 'morning', ['m1', 'm2'], 'Morning'),
      makeTomorrowSection(TODAY, 'afternoon', ['a1'], 'Afternoon'),
      makeTomorrowSection(TODAY, 'evening', [], 'Evening'),
    ];
    const plan = planTomorrowSectionRollover(sections, ['m1', 'm2', 'a1'], TODAY);

    expect(plan.sectionsToAdd.map((section) => section.id)).toEqual([
      TODAY_DAYPART_SECTION_IDS.morning,
      TODAY_DAYPART_SECTION_IDS.afternoon,
      TODAY_DAYPART_SECTION_IDS.evening,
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
    const today = (id: string): Section => result.find((section) => section.id === id)!;
    expect(today(TODAY_DAYPART_SECTION_IDS.morning).taskIds).toEqual(['m1', 'm2']);
    expect(today(TODAY_DAYPART_SECTION_IDS.afternoon).taskIds).toEqual(['a1']);
    expect(today(TODAY_DAYPART_SECTION_IDS.evening).taskIds).toEqual([]);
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

    expect(plan.sectionsToAdd.map((section) => section.id)).toEqual([
      TODAY_DAYPART_SECTION_IDS.afternoon,
      TODAY_DAYPART_SECTION_IDS.evening,
    ]);
    const result = applyPlan(sections, plan);
    const morning = result.find(
      (section) => section.id === TODAY_DAYPART_SECTION_IDS.morning,
    )!;
    expect(morning.title).toBe('My morning');
    expect(morning.taskIds).toEqual(['today-1', 't1', 't2']);
    expect(result.find((s) => s.id === 'custom-today')!.taskIds).toEqual(['keep-me']);
  });

  it('never migrates a plan scoped to another date', () => {
    const oldDay = '2026-05-01';
    const sections = [makeTomorrowSection(oldDay, 'morning', ['t1'])];
    const plan = planTomorrowSectionRollover(sections, ['t1'], TODAY);
    expect(plan).toEqual({ sectionsToAdd: [], moves: [] });
  });

  it('does not move rescheduled or completed tasks that are no longer in Today', () => {
    const sections = [makeTomorrowSection(TODAY, 'morning', ['kept', 'gone'])];
    const plan = planTomorrowSectionRollover(sections, ['kept'], TODAY);
    expect(plan.moves.map((move) => move.taskId)).toEqual(['kept']);
  });

  it('does not duplicate a task already in the matching Today section', () => {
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
  });

  it('maps a custom Tomorrow section without relying on its title', () => {
    const sections = [makeTomorrowSection(TODAY, 'my-key', ['t1'], 'Evening?')];
    const plan = planTomorrowSectionRollover(sections, ['t1'], TODAY);
    expect(plan.sectionsToAdd[0].id).toBe('today-from-tomorrow:my-key');
    expect(plan.sectionsToAdd[0].title).toBe('Evening?');
  });

  it('is idempotent after its actions are applied', () => {
    const sections = [
      makeTomorrowSection(TODAY, 'morning', ['t1']),
      makeTomorrowSection(TODAY, 'afternoon', ['t2']),
    ];
    const firstPlan = planTomorrowSectionRollover(sections, ['t1', 't2'], TODAY);
    const after = applyPlan(sections, firstPlan);
    const secondPlan = planTomorrowSectionRollover(after, ['t1', 't2'], TODAY);
    expect(secondPlan).toEqual({ sectionsToAdd: [], moves: [] });
  });
});
