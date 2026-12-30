import { Component, NO_ERRORS_SCHEMA, input, signal, viewChild } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MatDialog } from '@angular/material/dialog';
import { MatMenu, MatMenuModule, MatMenuTrigger } from '@angular/material/menu';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { TranslateModule, TranslatePipe, TranslateService } from '@ngx-translate/core';
import { BehaviorSubject, of } from 'rxjs';
import { DateAdapter } from '@angular/material/core';
import { GlobalConfigService } from '../config/global-config.service';
import { TaskViewCustomizerService } from '../task-view-customizer/task-view-customizer.service';
import {
  OPTIONS,
  FILTER_OPTION_TYPE,
  GROUP_OPTION_TYPE,
  SORT_OPTION_TYPE,
} from '../task-view-customizer/types';
import { WorkContextService } from '../work-context/work-context.service';
import { ProjectService } from '../project/project.service';
import { TagService } from '../tag/tag.service';
import { MenuTreeService } from '../menu-tree/menu-tree.service';
import { LanguageService } from '../../core/language/language.service';
import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';
import { ScheduledDateGroupPipe } from '../../ui/pipes/scheduled-date-group.pipe';
import { CollapsibleComponent } from '../../ui/collapsible/collapsible.component';
import { selectAllProjects } from '../project/store/project.selectors';
import { selectStartOfNextDayDiffMs } from '../../root-store/app-state/app-state.selectors';
import { DateService } from '../../core/date/date.service';
import { LayoutService } from '../../core-ui/layout/layout.service';
import { selectTodayStr } from '../../root-store/app-state/app-state.selectors';
import { MsToStringPipe } from '../../ui/duration/ms-to-string.pipe';
import { RoundDurationPipe } from '../../ui/pipes/round-duration.pipe';
import { PlannerDay } from '../planner/planner.model';
import { PlannerService } from '../planner/planner.service';
import { selectPlannerDays } from '../planner/store/planner.selectors';
import { getTomorrowPlanningContextId } from '../section/section-daypart.util';
import { Section } from '../section/section.model';
import { SectionService } from '../section/section.service';
import { Task, TaskWithSubTasks } from '../tasks/task.model';
import { WorkContextType } from '../work-context/work-context.model';
import { selectTomorrowPlanningTasksWithSubTasks } from './tomorrow-planning.selectors';
import { TomorrowPlanningComponent } from './tomorrow-planning.component';
import { getTomorrowDateStr } from './tomorrow-planning.util';
import { TaskViewCustomizerState } from '../task-view-customizer/task-view-customizer-state';
import { TomorrowPlanningViewService } from './tomorrow-planning-view.service';

@Component({
  selector: 'work-context-menu',
  imports: [MatMenuModule],
  template: '<mat-menu />',
})
class WorkContextMenuStubComponent {
  readonly tomorrowDay = input<string>();
  readonly menu = viewChild.required(MatMenu);
}

@Component({
  selector: 'task-view-customizer-panel',
  imports: [MatMenuModule],
  template: '<mat-menu><button mat-menu-item>Filter</button></mat-menu>',
})
class CustomizerPanelStubComponent {
  readonly displayOptions = input<TaskViewCustomizerState>();
  private readonly _menu = viewChild(MatMenu);
  get menu(): MatMenu | undefined {
    return this._menu();
  }
}

const TODAY = '2026-12-19';
const TOMORROW = '2026-12-20';
const HOUR = 60 * 60 * 1000;
const EIGHT_HOURS = 8 * HOUR;
const NO_TASKS_IN_MAIN_LIST = 'All tasks are organized into sections';

@Component({
  selector: 'task-list',
  template: `
    <div class="task-list-inner"></div>
    @if (noTasksMsg() && !tasks().length) {
      <div class="no-tasks">{{ noTasksMsg() }}</div>
    }
  `,
})
class TaskListStubComponent {
  readonly tasks = input<readonly unknown[]>([]);
  readonly noTasksMsg = input<string | undefined>(undefined);
  readonly listId = input<string>('');
  readonly listModelId = input<string>('');
  readonly isSortingDisabled = input(false);
  readonly isDragDisabled = input(false);
}

const makeTask = (
  id: string,
  overrides: Partial<TaskWithSubTasks> = {},
): TaskWithSubTasks =>
  ({
    id,
    title: id,
    tagIds: [],
    subTasks: [],
    ...overrides,
  }) as unknown as TaskWithSubTasks;

const makeSection = (id: string, taskIds: string[]): Section => ({
  id,
  contextId: getTomorrowPlanningContextId(TOMORROW),
  contextType: WorkContextType.TAG,
  title: id,
  taskIds,
});

const makePlannerTask = (overrides: Partial<Task> & { id: string }): Task => {
  const { id, ...rest } = overrides;
  return {
    id,
    title: `Task ${id}`,
    created: 0,
    isDone: false,
    subTaskIds: [],
    tagIds: [],
    projectId: 'project1',
    timeSpentOnDay: {},
    timeEstimate: 0,
    timeSpent: 0,
    attachments: [],
    ...rest,
  } as Task;
};

const makePlannerDay = (timeEstimate: number, availableHours?: number): PlannerDay => ({
  dayDate: TOMORROW,
  timeEstimate,
  timeLimit: 0,
  itemsTotal: 0,
  tasks: [],
  deadlineTasks: [],
  noStartTimeRepeatProjections: [],
  allDayEvents: [],
  scheduledIItems: [],
  ...(availableHours !== undefined ? { availableHours } : {}),
});

interface SetupOptions {
  tasks?: TaskWithSubTasks[];
  sections?: readonly Section[];
  plannerDays?: PlannerDay[];
}

interface SetupResult {
  fixture: ComponentFixture<TomorrowPlanningComponent>;
  store: MockStore;
  sections$: BehaviorSubject<readonly Section[]>;
  plannerDays$: BehaviorSubject<PlannerDay[]>;
  sectionService: jasmine.SpyObj<SectionService>;
  plannerService: jasmine.SpyObj<PlannerService>;
  settle: () => Promise<void>;
}

const setup = async (options: SetupOptions = {}): Promise<SetupResult> => {
  const sections$ = new BehaviorSubject<readonly Section[]>(options.sections ?? []);
  const plannerDays$ = new BehaviorSubject<PlannerDay[]>(
    options.plannerDays ?? [makePlannerDay(0, EIGHT_HOURS)],
  );

  const sectionService = jasmine.createSpyObj<SectionService>('SectionService', [
    'getSectionsByContextId$',
    'updateSection',
  ]);
  sectionService.getSectionsByContextId$.and.callFake(() => sections$.asObservable());

  const plannerService = jasmine.createSpyObj<PlannerService>('PlannerService', [
    'getDays$',
  ]);
  plannerService.getDays$.and.callFake(() => plannerDays$.asObservable());

  TestBed.configureTestingModule({
    imports: [TomorrowPlanningComponent, TranslateModule.forRoot()],
    providers: [
      provideNoopAnimations(),
      provideMockStore({
        selectors: [
          { selector: selectTodayStr, value: TODAY },
          { selector: selectStartOfNextDayDiffMs, value: 0 },
          { selector: selectAllProjects, value: [] },
          {
            selector: selectTomorrowPlanningTasksWithSubTasks,
            value: options.tasks ?? [],
          },
        ],
      }),
      {
        provide: MatDialog,
        useValue: jasmine.createSpyObj<MatDialog>('MatDialog', ['open']),
      },
      { provide: DateService, useValue: { todayStr: () => TODAY } },
      { provide: SectionService, useValue: sectionService },
      {
        provide: LayoutService,
        useValue: { showAddTaskBar: jasmine.createSpy('showAddTaskBar') },
      },
      { provide: PlannerService, useValue: plannerService },
      {
        provide: GlobalConfigService,
        useValue: { cfg: () => ({ keyboard: { toggleTaskViewCustomizerPanel: 'C' } }) },
      },
      {
        provide: WorkContextService,
        useValue: {
          isActiveWorkContextProject$: of(false),
          activeWorkContextTypeAndId$: of({
            activeType: WorkContextType.TAG,
            activeId: 'TODAY',
          }),
        },
      },
      { provide: DateAdapter, useValue: { getFirstDayOfWeek: () => 1 } },
      { provide: ProjectService, useValue: {} },
      { provide: TagService, useValue: { tagsInTreeOrder: signal([]) } },
      { provide: MenuTreeService, useValue: {} },
      { provide: LanguageService, useValue: { detect: () => 'en' } },
      { provide: DateTimeFormatService, useValue: { textLocale: () => 'en' } },
    ],
  });

  TestBed.overrideComponent(TomorrowPlanningComponent, {
    set: {
      imports: [
        MatMenuModule,
        TaskListStubComponent,
        TranslatePipe,
        MsToStringPipe,
        RoundDurationPipe,
        ScheduledDateGroupPipe,
        CollapsibleComponent,
        WorkContextMenuStubComponent,
        CustomizerPanelStubComponent,
      ],
      schemas: [NO_ERRORS_SCHEMA],
      styles: [''],
    },
  });

  const translate = TestBed.inject(TranslateService);
  translate.setTranslation('en', {
    F: {
      PLANNER: {
        DAY_LOAD: 'Planned: {{planned}} / Available: {{available}}',
        PLANNED_LOAD: 'Planned: {{planned}}',
      },
    },
    WW: {
      NO_TASKS_IN_MAIN_LIST,
      NO_PLANNED_TASKS: 'No tasks planned',
    },
  });
  translate.use('en');

  const store = TestBed.inject(MockStore);
  const fixture = TestBed.createComponent(TomorrowPlanningComponent);

  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  await settle();

  return {
    fixture,
    store,
    sections$,
    plannerDays$,
    sectionService,
    plannerService,
    settle,
  };
};

describe('TomorrowPlanningComponent', () => {
  it('opens the same visible filter menu from the global shortcut request', async () => {
    const { fixture } = await setup();
    const trigger = fixture.debugElement
      .query(By.css('.task-filter-btn'))
      .injector.get(MatMenuTrigger);
    const openMenu = spyOn(trigger, 'openMenu');
    TestBed.inject(TomorrowPlanningViewService).requestOpenCustomizer();
    expect(openMenu).toHaveBeenCalledTimes(1);
  });
  it('applies independent sorting, grouping and filtering, then returns to section order', async () => {
    const z = makeTask('z', { priority: 1 });
    const a = makeTask('a', { priority: 3 });
    const m = makeTask('m', { priority: 3 });
    const { fixture, settle } = await setup({
      tasks: [z, a, m],
      sections: [makeSection('section', ['m', 'a'])],
    });
    const lists = (): TaskListStubComponent[] =>
      fixture.debugElement
        .queryAll(By.directive(TaskListStubComponent))
        .map((el) => el.componentInstance);
    const order = (): unknown[][] => lists().map((list) => [...list.tasks()]);
    const local = fixture.componentInstance['customizer'];
    const today = TestBed.inject(TaskViewCustomizerService);
    const nameSort = OPTIONS.sort.list.find(
      (option) => option.type === SORT_OPTION_TYPE.name,
    )!;
    // A change on the previous context must neither drive Tomorrow nor be reset by it.
    today.setSort(nameSort);
    expect(order()).toEqual([[z], [m, a]]);
    local.setSort(nameSort);
    await settle();
    expect(order()).toEqual([[a, m, z]]);
    expect(lists()[0].isDragDisabled()).toBeTrue();
    local.setFilter({
      ...OPTIONS.filter.list.find(
        (option) => option.type === FILTER_OPTION_TYPE.priority,
      )!,
      preset: '3',
    });
    local.setGroup(
      OPTIONS.group.list.find((option) => option.type === GROUP_OPTION_TYPE.project)!,
    );
    await settle();
    expect(order()).toEqual([[a, m]]);
    expect(fixture.nativeElement.querySelector('collapsible.is-group')).not.toBeNull();
    local.resetAll();
    await settle();
    expect(order()).toEqual([[z], [m, a]]);
    expect(lists()[0].isDragDisabled()).toBeFalse();
    expect(today.selectedSort()).toBe(nameSort);
  });
  describe('planner day load', () => {
    it('shows Planned / Available for the logical tomorrow from the planner day', async () => {
      const { fixture, plannerService, sectionService } = await setup({
        plannerDays: [makePlannerDay(2 * HOUR, EIGHT_HOURS)],
      });

      expect(plannerService.getDays$).toHaveBeenCalledWith([TOMORROW]);
      expect(sectionService.getSectionsByContextId$).toHaveBeenCalledWith(
        getTomorrowPlanningContextId(TOMORROW),
      );
      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 2h / Available: 8h');
    });

    it('uses the planner duration formatting for zero and omits Available when schedule hours are off', async () => {
      const { fixture } = await setup({
        plannerDays: [makePlannerDay(0)],
      });

      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 0m');
    });

    it('still shows Available when the planner reports zero availability', async () => {
      const { fixture } = await setup({
        plannerDays: [makePlannerDay(0, 0)],
      });

      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 0m / Available: 0m');
    });

    it('uses the planner selector date scope and subtask dedup for the tomorrow load', async () => {
      const MIN_20 = 20 * 60 * 1000;
      const DAY_AFTER = getTomorrowDateStr(TOMORROW);
      const sub = makePlannerTask({
        id: 'sub',
        parentId: 'parent',
        timeEstimate: MIN_20,
        dueDay: TOMORROW,
      });
      const parent = makePlannerTask({
        id: 'parent',
        subTaskIds: ['sub'],
        timeEstimate: MIN_20,
        dueDay: TOMORROW,
      });
      const nextDayTask = makePlannerTask({
        id: 'next-day',
        timeEstimate: 2 * HOUR,
        dueDay: DAY_AFTER,
      });
      const day = selectPlannerDays([TOMORROW], [], [], [], [], TODAY).projector(
        new Map([parent, sub, nextDayTask].map((task) => [task.id, task])),
        {
          days: { [TOMORROW]: ['parent', 'sub'], [DAY_AFTER]: ['next-day'] },
          addPlannedTasksDialogLastShown: undefined,
        },
        [],
        {
          isWorkStartEndEnabled: true,
          workStart: '09:00',
          workEnd: '17:00',
          isLunchBreakEnabled: false,
          lunchBreakStart: '12:00',
          lunchBreakEnd: '13:00',
        },
        0,
      )[0];

      expect(day.timeEstimate).toBe(MIN_20);
      expect(day.availableHours).toBe(8 * HOUR);

      const { fixture } = await setup({ plannerDays: [day] });
      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 20m / Available: 8h');
    });

    it('uses the subtask-deduplicated estimate from the planner day instead of summing visible tasks', async () => {
      const child = makeTask('child', { parentId: 'parent', timeEstimate: HOUR });
      const { fixture } = await setup({
        tasks: [
          makeTask('parent', {
            timeEstimate: 3 * HOUR,
            subTasks: [child],
          }),
        ],
        sections: [makeSection('section', ['parent'])],
        plannerDays: [makePlannerDay(HOUR, EIGHT_HOURS)],
      });

      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 1h / Available: 8h');
    });

    it('updates the load when the planner day recomputes', async () => {
      const { fixture, plannerDays$, settle } = await setup({
        plannerDays: [makePlannerDay(HOUR, EIGHT_HOURS)],
      });
      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 1h / Available: 8h');

      plannerDays$.next([makePlannerDay(3 * HOUR, 7 * HOUR)]);
      await settle();

      expect(
        fixture.nativeElement.querySelector('.tomorrow-load')?.textContent.trim(),
      ).toBe('Planned: 3h / Available: 7h');
    });

    it('re-requests planner and section data for the new logical tomorrow after midnight', async () => {
      const { plannerService, sectionService, store, settle } = await setup();

      store.overrideSelector(selectTodayStr, '2026-12-20');
      store.refreshState();
      await settle();

      expect(plannerService.getDays$).toHaveBeenCalledWith(['2026-12-21']);
      expect(sectionService.getSectionsByContextId$).toHaveBeenCalledWith(
        getTomorrowPlanningContextId('2026-12-21'),
      );
    });
  });

  describe('no-section ordering', () => {
    it('leaves the no-section drop list sortable and identifies it as UNDONE', async () => {
      const { fixture } = await setup({ tasks: [makeTask('a'), makeTask('b')] });

      const noSection = fixture.debugElement
        .queryAll(By.directive(TaskListStubComponent))
        .find((el) => el.componentInstance.listModelId() === 'UNDONE');

      expect(noSection).toBeTruthy();
      expect(noSection!.componentInstance.isSortingDisabled()).toBeFalse();
    });
  });

  describe('all planned tasks organized into sections hint', () => {
    it('does not show the hint when there are no planned tasks', async () => {
      const { fixture } = await setup({ tasks: [], sections: [] });

      expect(fixture.nativeElement.querySelector('.no-section .no-tasks')).toBeNull();
      expect(fixture.nativeElement.querySelector('.empty-state')).not.toBeNull();
    });

    it('does not show the hint while a planned task is still unpartitioned', async () => {
      const { fixture } = await setup({
        tasks: [makeTask('a'), makeTask('b')],
        sections: [makeSection('section', ['a'])],
      });

      expect(fixture.nativeElement.querySelector('.empty-state')).toBeNull();
      expect(fixture.nativeElement.querySelector('.no-section .no-tasks')).toBeNull();
      expect(
        fixture.nativeElement.querySelector('.no-section .task-list-inner'),
      ).not.toBeNull();
    });

    it('shows the hint once all planned tasks are in sections and leaves the empty drop list mounted', async () => {
      const { fixture, sections$, settle } = await setup({
        tasks: [makeTask('a'), makeTask('b')],
        sections: [makeSection('section', ['a'])],
      });
      expect(fixture.nativeElement.querySelector('.no-section .no-tasks')).toBeNull();

      sections$.next([makeSection('section', ['a', 'b'])]);
      await settle();

      const hint = fixture.nativeElement.querySelector('.no-section .no-tasks');
      expect(hint?.textContent.trim()).toBe(NO_TASKS_IN_MAIN_LIST);
      const noSectionDropList = fixture.nativeElement.querySelector(
        '.no-section .task-list-inner',
      );
      expect(noSectionDropList).not.toBeNull();
      expect(noSectionDropList.querySelector('.no-tasks')).toBeNull();
    });

    it('updates the hint as tasks move in and out of sections', async () => {
      const { fixture, sections$, settle } = await setup({
        tasks: [makeTask('a'), makeTask('b')],
        sections: [makeSection('section', ['a', 'b'])],
      });
      expect(
        fixture.nativeElement.querySelector('.no-section .no-tasks')?.textContent.trim(),
      ).toBe(NO_TASKS_IN_MAIN_LIST);

      sections$.next([makeSection('section', ['a'])]);
      await settle();
      expect(fixture.nativeElement.querySelector('.no-section .no-tasks')).toBeNull();

      sections$.next([makeSection('section', ['a', 'b'])]);
      await settle();
      expect(
        fixture.nativeElement.querySelector('.no-section .no-tasks')?.textContent.trim(),
      ).toBe(NO_TASKS_IN_MAIN_LIST);
    });

    it('hides the hint again when the last planned task disappears', async () => {
      const { fixture, store, settle } = await setup({
        tasks: [makeTask('a')],
        sections: [makeSection('section', ['a'])],
      });
      expect(fixture.nativeElement.querySelector('.no-section .no-tasks')).not.toBeNull();

      store.overrideSelector(selectTomorrowPlanningTasksWithSubTasks, []);
      store.refreshState();
      await settle();

      expect(fixture.nativeElement.querySelector('.no-section .no-tasks')).toBeNull();
      expect(fixture.nativeElement.querySelector('.empty-state')).not.toBeNull();
    });
  });
});
