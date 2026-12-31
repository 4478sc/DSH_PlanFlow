import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { Store } from '@ngrx/store';
import { toObservable, toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CdkDrag,
  CdkDropList,
  CdkDropListGroup,
  CdkDragDrop,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { map, of, switchMap } from 'rxjs';
import { T } from '../../t.const';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { TaskListComponent } from '../tasks/task-list/task-list.component';
import { CollapsibleComponent } from '../../ui/collapsible/collapsible.component';
import { WorkContextMenuComponent } from '../../core-ui/work-context-menu/work-context-menu.component';
import { GlobalConfigService } from '../config/global-config.service';
import { TaskViewCustomizerPanelComponent } from '../task-view-customizer/task-view-customizer-panel/task-view-customizer-panel.component';
import { TaskViewCustomizerService } from '../task-view-customizer/task-view-customizer.service';
import { TaskViewCustomizerState } from '../task-view-customizer/task-view-customizer-state';
import { ScheduledDateGroupPipe } from '../../ui/pipes/scheduled-date-group.pipe';
import { DialogPromptComponent } from '../../ui/dialog-prompt/dialog-prompt.component';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { DIALOG_AUTO_FOCUS_TYPING } from '../../util/dialog-auto-focus';
import { dragDelayForTouch } from '../../util/input-intent';
import { SectionService } from '../section/section.service';
import { Section } from '../section/section.model';
import { groupTasksBySection } from '../section/section.util';
import { getTomorrowPlanningContextId } from '../section/section-daypart.util';
import { PlannerDay } from '../planner/planner.model';
import { PlannerService } from '../planner/planner.service';
import { MsToStringPipe } from '../../ui/duration/ms-to-string.pipe';
import { RoundDurationPipe } from '../../ui/pipes/round-duration.pipe';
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
    MsToStringPipe,
    RoundDurationPipe,
    WorkContextMenuComponent,
    TaskViewCustomizerPanelComponent,
    ScheduledDateGroupPipe,
  ],
})
export class TomorrowPlanningComponent {
  private readonly _store = inject(Store);
  private readonly _matDialog = inject(MatDialog);
  private readonly _destroyRef = inject(DestroyRef);
  private readonly _tomorrowPlanningView = inject(TomorrowPlanningViewService);
  private readonly _dateService = inject(DateService);
  private readonly _plannerService = inject(PlannerService);
  readonly sectionService = inject(SectionService);
  readonly layoutService = inject(LayoutService);

  protected readonly todayStr = toSignal(this._store.select(selectTodayStr), {
    initialValue: this._dateService.todayStr(),
  });
  readonly tomorrowStr = computed(() => getTomorrowDateStr(this.todayStr()));

  readonly plannerDay = toSignal(
    toObservable(this.tomorrowStr).pipe(
      switchMap((dayStr) =>
        dayStr ? this._plannerService.getDays$([dayStr]) : of([] as PlannerDay[]),
      ),
      map((days): PlannerDay | null => days[0] ?? null),
    ),
    { initialValue: null as PlannerDay | null },
  );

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

  protected readonly customizer = new TaskViewCustomizerState();
  private readonly _customizerService = inject(TaskViewCustomizerService);
  private readonly _customizerMenuTrigger = viewChild('customizerMenuTrigger', {
    read: MatMenuTrigger,
  });
  protected readonly customizerKey = computed(
    () => this._configService.cfg()?.keyboard.toggleTaskViewCustomizerPanel,
  );
  private readonly _configService = inject(GlobalConfigService);
  protected readonly customizedTasks = computed(() =>
    this._customizerService.projectIndependentTasks(this.tasks(), this.customizer),
  );

  // In the default view, retain the section drop target even when it is empty.
  readonly isAllPlannedTasksInSections = computed(
    () => this.tasks().length > 0 && this.tasksBySection().noSection.length === 0,
  );

  constructor() {
    // Activate synchronously so children that inject the view state (task
    // rows, the drag layer) see the planning-only mode on their first render.
    this._tomorrowPlanningView.activate(this.tomorrowStr());
    this._tomorrowPlanningView.openCustomizerRequest$
      .pipe(takeUntilDestroyed())
      .subscribe(() => this._customizerMenuTrigger()?.openMenu());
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
