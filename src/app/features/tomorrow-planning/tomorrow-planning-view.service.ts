import { computed, Injectable, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { getTomorrowPlanningContextId } from '../section/section-daypart.util';

/**
 * Narrow, replaceable view state for the opt-in Tomorrow planning view. The
 * view itself activates/deactivates it; global controls (timer shortcuts, the
 * add-task bar, header playback) only read the signals. Keeping this state out
 * of the router means the rest of the app can be tested without a Router.
 */
@Injectable({ providedIn: 'root' })
export class TomorrowPlanningViewService {
  private readonly _isActive = signal(false);
  private readonly _tomorrowStr = signal('');
  private readonly _openCustomizerRequest$ = new Subject<void>();
  readonly openCustomizerRequest$ = this._openCustomizerRequest$.asObservable();

  requestOpenCustomizer(): void {
    this._openCustomizerRequest$.next();
  }

  readonly isActive = this._isActive.asReadonly();
  readonly tomorrowStr = this._tomorrowStr.asReadonly();
  readonly tomorrowContextId = computed(() => {
    const dayStr = this._tomorrowStr();
    return dayStr ? getTomorrowPlanningContextId(dayStr) : '';
  });

  activate(tomorrowStr: string): void {
    this._tomorrowStr.set(tomorrowStr);
    this._isActive.set(!!tomorrowStr);
  }

  deactivate(): void {
    this._isActive.set(false);
    this._tomorrowStr.set('');
  }
}
