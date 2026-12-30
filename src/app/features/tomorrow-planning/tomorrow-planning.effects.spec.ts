import { fakeAsync, flushMicrotasks, TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { BehaviorSubject, of } from 'rxjs';
import { TomorrowPlanningEffects } from './tomorrow-planning.effects';
import { selectHasPendingTomorrowSectionRollover } from './tomorrow-planning.selectors';
import { TomorrowPlanningRolloverService } from './tomorrow-planning-rollover.service';
import { SyncTriggerService } from '../../imex/sync/sync-trigger.service';
import { HydrationStateService } from '../../op-log/apply/hydration-state.service';

describe('TomorrowPlanningEffects', () => {
  let effects: TomorrowPlanningEffects;
  let store: MockStore;
  let rolloverSpy: jasmine.SpyObj<TomorrowPlanningRolloverService>;
  let hydration: {
    isInSyncWindow: jasmine.Spy;
    isInSyncWindow$: BehaviorSubject<boolean>;
  };

  beforeEach(() => {
    rolloverSpy = jasmine.createSpyObj('TomorrowPlanningRolloverService', [
      'rolloverToToday',
    ]);
    rolloverSpy.rolloverToToday.and.resolveTo();
    hydration = {
      isInSyncWindow: jasmine.createSpy('isInSyncWindow').and.returnValue(false),
      isInSyncWindow$: new BehaviorSubject(false),
    };

    TestBed.configureTestingModule({
      providers: [
        TomorrowPlanningEffects,
        provideMockStore(),
        {
          provide: SyncTriggerService,
          useValue: { afterInitialSyncDoneStrict$: of(true) },
        },
        { provide: HydrationStateService, useValue: hydration },
        { provide: TomorrowPlanningRolloverService, useValue: rolloverSpy },
      ],
    });
    effects = TestBed.inject(TomorrowPlanningEffects);
    store = TestBed.inject(MockStore);
  });

  it('rolls over when a late-synced plan leaves pending work', fakeAsync(() => {
    store.overrideSelector(selectHasPendingTomorrowSectionRollover, true);
    store.refreshState();
    const sub = effects.reconcileTomorrowSections$.subscribe();
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  }));

  it('does nothing when there is no pending work', fakeAsync(() => {
    store.overrideSelector(selectHasPendingTomorrowSectionRollover, false);
    store.refreshState();
    const sub = effects.reconcileTomorrowSections$.subscribe();
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).not.toHaveBeenCalled();
    sub.unsubscribe();
  }));

  it('does not re-enter while its own reconciliation is in flight', fakeAsync(() => {
    let resolveRollover!: () => void;
    rolloverSpy.rolloverToToday.and.returnValue(
      new Promise<void>((resolve) => {
        resolveRollover = resolve;
      }),
    );
    store.overrideSelector(selectHasPendingTomorrowSectionRollover, true);
    store.refreshState();
    const sub = effects.reconcileTomorrowSections$.subscribe();
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).toHaveBeenCalledTimes(1);

    // Simulate intermediate store emissions caused by the rollover's own
    // section actions, ending back at pending=true while the first pass runs.
    store.overrideSelector(selectHasPendingTomorrowSectionRollover, false);
    store.refreshState();
    flushMicrotasks();
    store.overrideSelector(selectHasPendingTomorrowSectionRollover, true);
    store.refreshState();
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).toHaveBeenCalledTimes(1);

    resolveRollover();
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  }));

  it('defers a pending rollover until the sync window closes', fakeAsync(() => {
    hydration.isInSyncWindow.and.returnValue(true);
    hydration.isInSyncWindow$.next(true);
    store.overrideSelector(selectHasPendingTomorrowSectionRollover, true);
    store.refreshState();
    const sub = effects.reconcileTomorrowSections$.subscribe();
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).not.toHaveBeenCalled();

    hydration.isInSyncWindow.and.returnValue(false);
    hydration.isInSyncWindow$.next(false);
    flushMicrotasks();
    expect(rolloverSpy.rolloverToToday).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  }));
});
