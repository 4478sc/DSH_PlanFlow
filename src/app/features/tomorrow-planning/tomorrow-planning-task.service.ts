import { Injectable, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { DateService } from '../../core/date/date.service';
import { GlobalConfigService } from '../config/global-config.service';
import { DEFAULT_GLOBAL_CONFIG } from '../config/default-global-config.const';
import { PlannerActions } from '../planner/store/planner.actions';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { TaskCopy, TaskWithSubTasks } from '../tasks/task.model';
import { combineDateAndTime } from '../../util/combine-date-and-time';
import { getDbDateStr } from '../../util/get-db-date-str';
import {
  millisecondsDiffToRemindOption,
  remindOptionToMilliseconds,
} from '../tasks/util/remind-option-to-milliseconds';

/**
 * Schedules a task for logical tomorrow without going through Today's list.
 * Timed tasks keep their clock time; untimed tasks join the planner day.
 */
@Injectable({ providedIn: 'root' })
export class TomorrowPlanningTaskService {
  private readonly _store = inject(Store);
  private readonly _dateService = inject(DateService);
  private readonly _globalConfigService = inject(GlobalConfigService);

  scheduleForTomorrow(task: TaskWithSubTasks | TaskCopy): void {
    const tomorrowDate = this._dateService.getLogicalTodayDate();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const day = getDbDateStr(tomorrowDate);
    if (task.dueWithTime) {
      const newDue = combineDateAndTime(tomorrowDate, new Date(task.dueWithTime));
      const remindCfg =
        task.reminderId && task.remindAt
          ? millisecondsDiffToRemindOption(task.dueWithTime, task.remindAt)
          : (this._globalConfigService.cfg()?.reminder.defaultTaskRemindOption ??
            DEFAULT_GLOBAL_CONFIG.reminder.defaultTaskRemindOption!);
      this._store.dispatch(
        TaskSharedActions.scheduleTaskWithTime({
          task,
          dueWithTime: newDue.getTime(),
          remindAt: remindOptionToMilliseconds(newDue.getTime(), remindCfg),
          isMoveToBacklog: false,
        }),
      );
      return;
    }
    this._store.dispatch(PlannerActions.planTaskForDay({ task: task as TaskCopy, day }));
  }
}
