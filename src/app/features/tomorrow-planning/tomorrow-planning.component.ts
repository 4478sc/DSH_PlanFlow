import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { toObservable, toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CdkDrag,
  CdkDropList,
  CdkDropListGroup,
  CdkDragDrop,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { of, switchMap } from 'rxjs';
import { T } from '../../t.const';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { TaskListComponent } from '../tasks/task-list/task-list.component';
import { CollapsibleComponent } from '../../ui/collapsible/collapsible.component';
import { DialogPromptComponent } from '../../ui/dialog-prompt/dialog-prompt.component';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { DIALOG_AUTO_FOCUS_TYPING } from '../../util/dialog-auto-focus';
import { dragDelayForTouch } from '../../util/input-intent';
import { SectionService } from '../section/section.service';
import { Section } from '../section/section.model';
import { groupTasksBySection } from '../section/section.util';
import { getTomorrowPlanningContextId } from '../section/section-daypart.util';
import { selectTomorrowPlanningTasksWithSubTasks } from './tomorrow-planning.selectors';
import { TomorrowPlanningViewService } from './tomorrow-planning-view.service';
import { DateService } from '../../core/date/date.service';
import { selectTodayStr } from '../../root-store/app-state/app-state.selectors';
import { getTomorrowDateStr } from './tomorrow-planning.util';

@Component({
  selector: 'tomorrow-planning',
  templateUrl: './tomorrow-planning.component.html',
  styleUrls: ['./tomorrow-planning.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CdkDropListGroup,
    CdkDropList,
    CdkDrag,
    TaskListComponent,
    CollapsibleComponent,
    MatMenuModule,
    MatIcon,
    MatIconButton,
    MatButton,
    MatTooltip,
    TranslatePipe,
  ],
})
export class TomorrowPlanningComponent {
  private readonly _store = inject(Store);
  private readonly _matDialog = inject(MatDialog);
  private readonly _translateService = inject(TranslateService);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _tomorrowPlanningView = inject(TomorrowPlanningViewService);
  private readonly _dateService = inject(DateService);
  readonly sectionService = inject(SectionService);
  readonly layoutService = inject(LayoutService);

  private readonly _todayStr = toSignal(this._store.select(selectTodayStr), {
    initialValue: this._dateService.todayStr(),
  });
  readonly tomorrowStr = computed(() => getTomorrowDateStr(this._todayStr()));

  readonly T = T;
  protected readonly dragDelayForTouch = dragDelayForTouch;

  tasks = toSignal(this._store.select(selectTomorrowPlanningTasksWithSubTasks), {
    initialValue: [],
  });

  sections = toSignal(
    toObservable(this.tomorrowStr).pipe(
      switchMap((dayStr) =>
        dayStr
          ? this.sectionService.getSectionsByContextId$(
              getTomorrowPlanningContextId(dayStr),
            )
          : of([] as readonly Section[]),
      ),
    ),
    { initialValue: [] as readonly Section[] },
  );

  tasksBySection = computed(() => groupTasksBySection(this.tasks(), this.sections()));

  constructor() {
    // Activate synchronously so children that inject the view state (task
    // rows, the drag layer) see the planning-only mode on their first render.
    this._tomorrowPlanningView.activate(this.tomorrowStr());
    effect(() => {
      const dayStr = this.tomorrowStr();
      if (dayStr) {
        this._tomorrowPlanningView.activate(dayStr);
      } else {
        this._tomorrowPlanningView.deactivate();
      }
    });
    this._destroyRef.onDestroy(() => this._tomorrowPlanningView.deactivate());
  }

  // The section list is also a drop list (for section reordering); only sections
  // may be dragged there, never tasks.
  acceptSectionDragOnly = (drag: CdkDrag): boolean => {
    const data = drag.data as Section | undefined;
    return !!data && 'contextType' in data;
  };

  showAddTaskBar(): void {
    this.layoutService.showAddTaskBar();
  }

  createDaypartSections(): void {
    const dayStr = this.tomorrowStr();
    if (!dayStr) return;
    this.sectionService.createTomorrowDaypartSections(dayStr, [
      this._translateService.instant(T.MH.DAYPART_MORNING),
      this._translateService.instant(T.MH.DAYPART_AFTERNOON),
      this._translateService.instant(T.MH.DAYPART_EVENING),
    ]);
  }

  addSection(): void {
    const dayStr = this.tomorrowStr();
    if (!dayStr) return;
    this._matDialog
      .open(DialogPromptComponent, {
        data: { placeholder: T.WW.ADD_SECTION_TITLE },
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe((title: string | undefined) => {
        if (typeof title === 'string' && title.trim()) {
          this.sectionService.addTomorrowSection(title, dayStr);
        }
      });
  }

  editSection(section: Section): void {
    this._matDialog
      .open(DialogPromptComponent, {
        autoFocus: DIALOG_AUTO_FOCUS_TYPING,
        data: {
          placeholder: T.WW.ADD_SECTION_TITLE,
          txtValue: section.title,
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe((newTitle: string | undefined) => {
        if (newTitle?.trim()) {
          this.sectionService.updateSection(section.id, { title: newTitle });
        }
      });
  }

  deleteSection(id: string): void {
    this._matDialog
      .open(DialogConfirmComponent, { data: { message: T.CONFIRM.DELETE_SECTION } })
      .afterClosed()
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe((isConfirm: boolean) => {
        if (isConfirm) this.sectionService.deleteSection(id);
      });
  }

  dropSection(event: CdkDragDrop<Section[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    const contextId = this._tomorrowPlanningView.tomorrowContextId();
    if (!contextId) return;
    const ids = this.sections().map((section) => section.id);
    moveItemInArray(ids, event.previousIndex, event.currentIndex);
    this.sectionService.updateSectionOrder(contextId, ids);
  }
}
