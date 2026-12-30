import { Injectable, inject } from '@angular/core';
import { createEffect } from '@ngrx/effects';
import { Store } from '@ngrx/store';
import { EMPTY, from } from 'rxjs';
import { catchError, exhaustMap, filter, first, switchMap } from 'rxjs/operators';
import { Log } from '../../core/log';
import { HydrationStateService } from '../../op-log/apply/hydration-state.service';
import { SyncTriggerService } from '../../imex/sync/sync-trigger.service';
import { waitForSyncWindow } from '../../util/wait-for-sync-window.operator';
import { selectHasPendingTomorrowSectionRollover } from './tomorrow-planning.selectors';
import { TomorrowPlanningRolloverService } from './tomorrow-planning-rollover.service';

/**
 * Reconciles a date-scoped Tomorrow plan whenever today's sections still have
 * a pending carry-over. Besides the day-change path, this covers a plan that
 * arrives late over sync: the selector turns true when remote ops add today's
 * source sections/tasks, waits for the sync window to close, then runs the same
 * idempotent rollover. It only reacts to actual pending work, not a timer or a
 * blind retry, so converged devices dispatch nothing on later syncs. The
 * effect's own section dispatches clear the derived pending selector; an
 * in-flight reconciliation is also non-reentrant, so those intermediate store
 * emissions cannot start a second pass.
 */
@Injectable()
export class TomorrowPlanningEffects {
  private readonly _store = inject(Store);
  private readonly _hydrationState = inject(HydrationStateService);
  private readonly _syncTriggerService = inject(SyncTriggerService);
  private readonly _rolloverService = inject(TomorrowPlanningRolloverService);

  reconcileTomorrowSections$ = createEffect(
    () =>
      this._syncTriggerService.afterInitialSyncDoneStrict$.pipe(
        first(),
        switchMap(() =>
          this._store.select(selectHasPendingTomorrowSectionRollover).pipe(
            waitForSyncWindow(
              this._hydrationState,
              'TomorrowPlanningEffects:reconcileTomorrowSections$',
            ),
            filter((hasPending) => hasPending),
            exhaustMap(() =>
              from(this._rolloverService.rolloverToToday()).pipe(
                catchError((err) => {
                  Log.err('Tomorrow planning rollover failed', err);
                  return EMPTY;
                }),
              ),
            ),
          ),
        ),
      ),
    { dispatch: false },
  );
}
