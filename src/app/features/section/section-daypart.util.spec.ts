import {
  getTodaySectionIdForTomorrowSectionId,
  getTomorrowPlanningContextId,
  getTomorrowPlanningSectionId,
  isTomorrowPlanningContextId,
  parseTomorrowPlanningSectionId,
  TODAY_DAYPART_SECTION_IDS,
} from './section-daypart.util';

describe('section daypart identifiers', () => {
  it('parses a date-scoped section id and maps preset slots to stable Today ids', () => {
    const id = getTomorrowPlanningSectionId('2026-05-02', 'morning');
    expect(parseTomorrowPlanningSectionId(id)).toEqual({
      dayStr: '2026-05-02',
      slotKey: 'morning',
    });
    expect(getTodaySectionIdForTomorrowSectionId(id)).toBe(
      TODAY_DAYPART_SECTION_IDS.morning,
    );
  });

  it('accepts only date-scoped tomorrow contexts', () => {
    expect(
      isTomorrowPlanningContextId(getTomorrowPlanningContextId('2026-05-02')),
    ).toBeTrue();
    expect(isTomorrowPlanningContextId('tomorrow-planning:not-a-date')).toBeFalse();
    expect(isTomorrowPlanningContextId('TODAY')).toBeFalse();
  });

  it('maps custom slots deterministically instead of using the title', () => {
    const id = getTomorrowPlanningSectionId('2026-05-02', 'custom-key');
    expect(getTodaySectionIdForTomorrowSectionId(id)).toBe(
      'today-from-tomorrow:custom-key',
    );
    expect(getTodaySectionIdForTomorrowSectionId('not-a-plan-section')).toBeNull();
  });
});
