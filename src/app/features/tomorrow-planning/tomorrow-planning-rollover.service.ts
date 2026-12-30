import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { DateService } from '../../core/date/date.service';
import { selectUndoneTodayTaskIds } from '../work-context/store/work-context.selectors';
import { selectAllSections } from '../section/store/section.selectors';
import {
  addSection,
  addTaskToSection,
  removeTaskFromSection,
} from '../section/store/section.actions';
import { planTomorrowSectionRollover } from './tomorrow-planning-rollover.util';

/**
 * Carries a date-scoped Tomorrow plan into Today's matching sections when that
 * day arrives. Uses only existing Section actions: a missing Today section is
 * created under its stable ID, and each unfinished task is moved with one
 * addTaskToSection op (source + target in that single synced operation).
 * Duplicate or already-owned source memberships are consumed separately so a
 * later run cannot move a task again after the user rearranges Today.
 *
 * Date-scoped sources are chosen by the current logical day, so a plan from an
 * older day never lands in a later Today, and a task rescheduled away is not
 * selected because it is no longer in Today's undone list.
 */
@Injectable({ providedIn: 'root' })
export class TomorrowPlanningRolloverService {
  private readonly _store = inject(Store);
  private readonly _dateService = inject(DateService);
  private _isRunning = false;

  async rolloverToToday(todayStr: string = this._dateService.todayStr()): Promise<void> {
    if (!todayStr || this._isRunning) return;
    this._isRunning = true;
    try {
      await this._rollover(todayStr);
    } finally {
      this._isRunning = false;
    }
  }

  private async _rollover(todayStr: string): Promise<void> {
    const [sections, undoneTodayIds] = await Promise.all([
      firstValueFrom(this._store.select(selectAllSections)),
      firstValueFrom(this._store.select(selectUndoneTodayTaskIds)),
    ]);
    const plan = planTomorrowSectionRollover(sections, undoneTodayIds, todayStr);
    for (const section of plan.sectionsToAdd) {
      this._store.dispatch(addSection({ section }));
    }
    for (const move of plan.moves) {
      this._store.dispatch(addTaskToSection(move));
    }
    for (const removal of plan.sourceRemovals) {
      this._store.dispatch(removeTaskFromSection(removal));
    }
  }
}
