import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { nanoid } from 'nanoid';
import { Observable } from 'rxjs';
import { map, take } from 'rxjs/operators';
import { TODAY_TAG } from '../tag/tag.const';
import { Section, SectionUnsectionedOrderHint } from './section.model';
import { isValidSectionContext, sanitizeSectionTitle } from './section.util';
import {
  DAYPART_SLOTS,
  TODAY_DAYPART_SECTION_IDS,
  DaypartSlot,
  getTomorrowPlanningContextId,
  getTomorrowPlanningSectionId,
} from './section-daypart.util';
import { WorkContextType } from '../work-context/work-context.model';
import {
  addSection,
  addTaskToSection,
  deleteSection,
  removeTaskFromSection,
  updateSection,
  updateSectionOrder,
} from './store/section.actions';
import { selectSectionsByContextIdMap } from './store/section.selectors';

const EMPTY_SECTIONS: readonly Section[] = Object.freeze([]);

@Injectable({
  providedIn: 'root',
})
export class SectionService {
  private _store = inject(Store);

  getSectionsByContextId$(contextId: string): Observable<readonly Section[]> {
    return this._store
      .select(selectSectionsByContextIdMap)
      .pipe(map((m) => m.get(contextId) ?? EMPTY_SECTIONS));
  }

  /**
   * Sections are only valid for projects and the singleton TODAY tag;
   * other tags are silently rejected. Returns the new id synchronously
   * so callers can wire tasks into the just-created section without
   * awaiting.
   */
  addSection(
    title: string,
    contextId: string,
    contextType: WorkContextType,
  ): string | null {
    if (!isValidSectionContext(contextId, contextType)) return null;
    const id = nanoid();
    this._store.dispatch(
      addSection({
        section: {
          id,
          contextId,
          contextType,
          title: sanitizeSectionTitle(title),
          isExpanded: true,
          taskIds: [],
        },
      }),
    );
    return id;
  }

  /**
   * A template of ordinary, independently editable sections. Stable IDs keep a
   * second click (even after renaming or changing language) from creating copies.
   * Reuse the existing single-section create operation: partial delivery is safe
   * and retrying creates only missing sections, without touching tasks or order.
   */
  createTodayDaypartSections(titles: readonly [string, string, string]): void {
    this._createDaypartSections(
      TODAY_TAG.id,
      (slot) => TODAY_DAYPART_SECTION_IDS[slot],
      titles,
      true,
    );
  }

  /**
   * Adds the three daypart slots for the date-scoped Tomorrow plan. Only the
   * stable slot ID dedupes here: a matching translated title is display text,
   * not the slot's identity.
   */
  createTomorrowDaypartSections(
    dayStr: string,
    titles: readonly [string, string, string],
  ): void {
    this._createDaypartSections(
      getTomorrowPlanningContextId(dayStr),
      (slot) => getTomorrowPlanningSectionId(dayStr, slot),
      titles,
      false,
    );
  }

  /** Creates one custom date-scoped Tomorrow section with a stable slot key. */
  addTomorrowSection(title: string, dayStr: string): string | null {
    const contextId = getTomorrowPlanningContextId(dayStr);
    if (!isValidSectionContext(contextId, WorkContextType.TAG)) return null;
    const id = getTomorrowPlanningSectionId(dayStr, nanoid());
    this._store.dispatch(
      addSection({
        section: {
          id,
          contextId,
          contextType: WorkContextType.TAG,
          title: sanitizeSectionTitle(title),
          isExpanded: true,
          taskIds: [],
        },
      }),
    );
    return id;
  }

  private _createDaypartSections(
    contextId: string,
    idForSlot: (slot: DaypartSlot) => string,
    titles: readonly [string, string, string],
    isDedupeByTitle: boolean,
  ): void {
    this.getSectionsByContextId$(contextId)
      .pipe(take(1))
      .subscribe((sections) => {
        DAYPART_SLOTS.forEach((slot, index) => {
          const id = idForSlot(slot);
          const title = sanitizeSectionTitle(titles[index]);
          if (
            sections.some(
              (section) =>
                section.id === id ||
                (isDedupeByTitle && sanitizeSectionTitle(section.title) === title),
            )
          )
            return;
          this._store.dispatch(
            addSection({
              section: {
                id,
                contextId,
                contextType: WorkContextType.TAG,
                title,
                isExpanded: true,
                taskIds: [],
              },
            }),
          );
        });
      });
  }

  deleteSection(id: string): void {
    this._store.dispatch(deleteSection({ id }));
  }

  updateSection(id: string, changes: Partial<Section>): void {
    this._store.dispatch(updateSection({ section: { id, changes } }));
  }

  updateSectionOrder(contextId: string, ids: string[]): void {
    this._store.dispatch(updateSectionOrder({ contextId, ids }));
  }

  /**
   * Atomic: places `taskId` into `targetSectionId` at the position
   * implied by `afterTaskId`. `sourceSectionId` MUST reflect the task's
   * current section (or `null` if it isn't in one) so replay strips
   * from the explicit source rather than searching state.
   */
  addTaskToSection(
    targetSectionId: string,
    taskId: string,
    afterTaskId: string | null,
    sourceSectionId: string | null,
  ): void {
    this._store.dispatch(
      addTaskToSection({
        sectionId: targetSectionId,
        taskId,
        afterTaskId,
        sourceSectionId,
      }),
    );
  }

  /**
   * Atomic: strips `taskId` from `sourceSectionId` AND repositions it in
   * the work-context's `taskIds` so the task lands at the dropped slot
   * in the no-section bucket. Single op, both stores updated by the
   * section-shared meta-reducer.
   */
  removeTaskFromSection(
    sourceSectionId: string,
    taskId: string,
    workContextId: string,
    workContextType: WorkContextType,
    workContextAfterTaskId: string | null,
    unsectionedOrderHint?: SectionUnsectionedOrderHint,
  ): void {
    this._store.dispatch(
      removeTaskFromSection({
        sectionId: sourceSectionId,
        taskId,
        workContextId,
        workContextType,
        workContextAfterTaskId,
        ...(unsectionedOrderHint ? { unsectionedOrderHint } : {}),
      }),
    );
  }
}
