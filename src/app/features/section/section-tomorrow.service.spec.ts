import { TestBed } from '@angular/core/testing';
import { provideStore, Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { SectionService } from './section.service';
import { Section } from './section.model';
import { sectionReducer } from './store/section.reducer';
import { WorkContextType } from '../work-context/work-context.model';
import { isValidSectionContext } from './section.util';
import {
  getTomorrowPlanningContextId,
  getTomorrowPlanningSectionId,
} from './section-daypart.util';

const DAY = '2026-05-02';
const TITLES = ['Morning', 'Afternoon', 'Evening'] as const;

describe('SectionService Tomorrow daypart template', () => {
  let service: SectionService;
  let store: Store;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideStore({ section: sectionReducer })],
    });
    service = TestBed.inject(SectionService);
    store = TestBed.inject(Store);
  });

  const tomorrowSections = (): Promise<readonly Section[]> =>
    firstValueFrom(service.getSectionsByContextId$(getTomorrowPlanningContextId(DAY)));

  it('creates date-scoped sections with stable slot ids', async () => {
    const dispatch = spyOn(store, 'dispatch').and.callThrough();
    service.createTomorrowDaypartSections(DAY, TITLES);
    const sections = await tomorrowSections();
    expect(sections.map((section) => section.id)).toEqual(
      ['morning', 'afternoon', 'evening'].map((slot) =>
        getTomorrowPlanningSectionId(DAY, slot),
      ),
    );
    expect(
      sections.every(
        (section) =>
          section.contextId === getTomorrowPlanningContextId(DAY) &&
          section.contextType === WorkContextType.TAG &&
          section.isExpanded &&
          section.taskIds.length === 0,
      ),
    ).toBeTrue();
    expect(dispatch.calls.count()).toBe(3);
  });

  it('dedupes by stable id across titles and languages', async () => {
    service.createTomorrowDaypartSections(DAY, TITLES);
    const dispatch = spyOn(store, 'dispatch').and.callThrough();
    service.createTomorrowDaypartSections(DAY, ['上午', '下午', '晚上']);
    service.createTomorrowDaypartSections(DAY, TITLES);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('does not reuse an unrelated same-titled section', async () => {
    service.addTomorrowSection('Morning', DAY);
    service.createTomorrowDaypartSections(DAY, TITLES);
    expect((await tomorrowSections()).length).toBe(4);
  });

  it('allows only Tomorrow date contexts in addition to Today and projects', () => {
    expect(
      isValidSectionContext(getTomorrowPlanningContextId(DAY), WorkContextType.TAG),
    ).toBeTrue();
    expect(
      isValidSectionContext('tomorrow-planning:nope', WorkContextType.TAG),
    ).toBeFalse();
    expect(isValidSectionContext('some-tag', WorkContextType.TAG)).toBeFalse();
  });
});
