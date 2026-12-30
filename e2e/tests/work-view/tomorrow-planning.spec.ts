import { expect, test } from '../../fixtures/test.fixture';
import type { Locator, Page } from '@playwright/test';
import {
  ensureSettingState,
  isSettingChecked,
  navigateToMiscSettings,
} from '../../utils/config-helpers';
import { waitForMenuSettled } from '../../utils/waits';

const SETTING_LABEL = 'More detailed planning for tomorrow';
const TOMORROW_LINK = 'magic-side-nav a[href="#/tomorrow"]';
const TODAY_MORNING = 'Morning (before 12:00)';
const TODAY_AFTERNOON = 'Afternoon (before 18:00)';
const TODAY_EVENING = 'Evening (before 24:00)';
const DAY_ONE_LATE = new Date('2026-06-15T23:55:00');
const DAY_TWO_EARLY = new Date('2026-06-16T00:05:00');

const sectionByTitle = (page: Page, title: string): Locator =>
  page.locator('.section-container').filter({
    has: page.locator('.collapsible-title').filter({ hasText: title }),
  });

const enableTomorrowPlanning = async (page: Page): Promise<void> => {
  await navigateToMiscSettings(page);
  await ensureSettingState(page, SETTING_LABEL, true);
  await expect(page.locator(TOMORROW_LINK)).toBeVisible({ timeout: 10000 });
};

const goToToday = async (
  page: Page,
  workViewPage: import('../../pages/work-view.page').WorkViewPage,
): Promise<void> => {
  await page.goto('/#/tag/TODAY/tasks');
  await page.waitForURL(/tag\/TODAY/);
  await workViewPage.waitForTaskList();
};

const goToTomorrow = async (
  page: Page,
  workViewPage: import('../../pages/work-view.page').WorkViewPage,
): Promise<void> => {
  await page.goto('/#/tomorrow');
  await page.waitForURL(/\/tomorrow$/);
  await expect(page.locator('tomorrow-planning')).toBeVisible({ timeout: 10000 });
  await workViewPage.waitForTaskList();
};

const createDaypartSections = async (page: Page, isTomorrow: boolean): Promise<void> => {
  const trigger = isTomorrow
    ? page.locator('.tomorrow-toolbar .project-settings-btn')
    : page.locator('.project-settings-btn');
  await trigger.click();
  await page
    .getByRole('menuitem', { name: 'Create morning / afternoon / evening sections' })
    .click();
  await expect(page.locator('.section-container')).toHaveCount(3);
};

const renameSection = async (
  page: Page,
  fromTitle: string,
  toTitle: string,
): Promise<void> => {
  const section = sectionByTitle(page, fromTitle);
  await section.locator('button[mat-icon-button]').click();
  await page.getByRole('menuitem', { name: 'Edit' }).click();
  const dialog = page.locator('mat-dialog-container');
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  const input = dialog.locator('input[type="text"]').first();
  await input.fill(toTitle);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  await expect(sectionByTitle(page, toTitle)).toBeVisible();
};

const addCustomSection = async (
  page: Page,
  title: string,
  isTomorrow = false,
): Promise<void> => {
  const trigger = isTomorrow
    ? page.locator('.tomorrow-toolbar .project-settings-btn')
    : page.locator('.project-settings-btn');
  await trigger.click();
  await page.getByRole('menuitem', { name: 'Add Section' }).click();
  const dialog = page.locator('mat-dialog-container');
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  await dialog.locator('input[type="text"]').first().fill(title);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await dialog.waitFor({ state: 'hidden', timeout: 5000 });
  await expect(sectionByTitle(page, title)).toBeVisible();
};

const stableBoundingBox = async (
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> => {
  await locator.waitFor({ state: 'visible', timeout: 10000 });
  let box: { x: number; y: number; width: number; height: number } | null = null;
  await expect
    .poll(
      async () => {
        const b = await locator.boundingBox();
        if (b && b.width > 0 && b.height > 0) {
          box = b;
          return true;
        }
        return false;
      },
      { timeout: 10000 },
    )
    .toBe(true);
  if (!box) throw new Error('drag source/target has no bounding box');
  return box;
};

/** Angular CDK ignores HTML5 drag events, so drive the pointer gesture by hand. */
const cdkDragTo = async (page: Page, source: Locator, target: Locator): Promise<void> => {
  const sBox = await stableBoundingBox(source);
  const tBox = await stableBoundingBox(target);
  /* eslint-disable no-mixed-operators */
  const sx = sBox.x + sBox.width / 2;
  const sy = sBox.y + sBox.height / 2;
  const tx = tBox.x + tBox.width / 2;
  const ty = tBox.y + tBox.height / 2;
  /* eslint-enable no-mixed-operators */

  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 10, sy + 10, { steps: 5 });
  await page.mouse.move(tx, ty, { steps: 20 });
  await page.mouse.up();
};

const dragTaskIntoSection = async (
  page: Page,
  taskTitle: string,
  sectionTitle: string,
): Promise<void> => {
  const task = page.locator('task').filter({ hasText: taskTitle }).first();
  const section = sectionByTitle(page, sectionTitle);
  // Target the actual CDK drop list, not only the task-list host. An empty
  // Tomorrow list must have a real hit area like Today's (50px min-height).
  const dropList = section.locator('task-list .task-list-inner').first();
  await expect(dropList).toBeVisible({ timeout: 10000 });
  await expect
    .poll(async () => (await dropList.boundingBox())?.height ?? 0, { timeout: 10000 })
    .toBeGreaterThanOrEqual(40);
  await cdkDragTo(page, task.locator('done-toggle').first(), dropList);
  await expect(section.locator('task').filter({ hasText: taskTitle })).toBeVisible({
    timeout: 10000,
  });
};

const advanceToNextDay = async (page: Page): Promise<void> => {
  await page.clock.setSystemTime(DAY_TWO_EARLY);
  // Exercise the focus-based day-change detection alongside the 1s interval tick.
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
};

test.describe('Tomorrow planning', () => {
  test('is off by default and adds Tomorrow immediately after Today when enabled', async ({
    page,
    workViewPage,
  }) => {
    await workViewPage.waitForTaskList();

    await navigateToMiscSettings(page);
    expect(await isSettingChecked(page, SETTING_LABEL)).toBe(false);
    await expect(page.locator(TOMORROW_LINK)).toHaveCount(0);

    await ensureSettingState(page, SETTING_LABEL, true);
    expect(await isSettingChecked(page, SETTING_LABEL)).toBe(true);

    const tomorrowLink = page.locator(TOMORROW_LINK);
    await expect(tomorrowLink).toBeVisible();
    const navOrder = await page
      .locator('magic-side-nav nav-item')
      .evaluateAll((items) =>
        items
          .map((el) =>
            el.hasAttribute('data-tag-id') && el.getAttribute('data-tag-id') === 'TODAY'
              ? 'today'
              : el.hasAttribute('data-tomorrow-planning')
                ? 'tomorrow'
                : null,
          )
          .filter((id) => id !== null),
      );
    expect(navOrder.indexOf('tomorrow')).toBe(navOrder.indexOf('today') + 1);

    await tomorrowLink.click();
    await page.waitForURL(/\/tomorrow$/);
    await expect(page.locator('tomorrow-planning')).toBeVisible();
  });

  test('rolls unfinished Tomorrow daypart and custom section tasks into Today across a day change', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    await page.clock.setSystemTime(DAY_ONE_LATE);
    await page.reload();
    await workViewPage.waitForTaskList();
    await enableTomorrowPlanning(page);

    await goToToday(page, workViewPage);
    await expect(page.locator('.section-container')).toHaveCount(0);
    await goToTomorrow(page, workViewPage);
    await createDaypartSections(page, true);
    // An empty source section must not create its Today counterpart on restart.
    await addCustomSection(page, 'Empty Tomorrow', true);
    // An empty custom section must receive a real pointer drop and carry over.
    await addCustomSection(page, 'Custom Tomorrow', true);
    await expect(page.locator('.section-container')).toHaveCount(5);

    const morningTitle = `${testPrefix}-Tomorrow morning`;
    const afternoonTitle = `${testPrefix}-Tomorrow afternoon`;
    const eveningTitle = `${testPrefix}-Tomorrow evening`;
    const completedTitle = `${testPrefix}-Completed tomorrow`;
    const rescheduledTitle = `${testPrefix}-Rescheduled tomorrow`;
    const customTitle = `${testPrefix}-Custom tomorrow task`;

    await workViewPage.addTask(morningTitle);
    await workViewPage.addTask(afternoonTitle);
    await workViewPage.addTask(eveningTitle);
    await workViewPage.addTask(completedTitle);
    await workViewPage.addTask(`${rescheduledTitle} @tomorrow 12:00`, false, null);
    await workViewPage.addTask(customTitle);
    await expect(taskPage.getTaskByText(rescheduledTitle).first()).toBeVisible({
      timeout: 10000,
    });

    await dragTaskIntoSection(page, morningTitle, TODAY_MORNING);
    await dragTaskIntoSection(page, afternoonTitle, TODAY_AFTERNOON);
    await dragTaskIntoSection(page, eveningTitle, TODAY_EVENING);
    await dragTaskIntoSection(page, completedTitle, TODAY_MORNING);
    await dragTaskIntoSection(page, rescheduledTitle, TODAY_MORNING);
    await dragTaskIntoSection(page, customTitle, 'Custom Tomorrow');

    // Completed in Tomorrow: it must not be carried over.
    await taskPage.getTaskByText(completedTitle).first().locator('done-toggle').click();
    await expect(taskPage.getTaskByText(completedTitle)).toHaveCount(0, {
      timeout: 10000,
    });

    // Rescheduled away (Tomorrow's quick access menu no longer starts with Today).
    const rescheduledTask = taskPage.getTaskByText(rescheduledTitle).first();
    await rescheduledTask.click({ button: 'right' });
    await waitForMenuSettled(page);
    const quickAccess = page.locator('.mat-mdc-menu-content .quick-access button');
    await expect(quickAccess.first()).toBeVisible();
    await quickAccess.nth(1).click(); // Next week
    await expect(taskPage.getTaskByText(rescheduledTitle)).toHaveCount(0, {
      timeout: 10000,
    });

    await advanceToNextDay(page);
    await goToToday(page, workViewPage);

    // Today had no presets: rollover creates the three presets and the
    // populated custom target, but not the empty source's counterpart.
    const morning = sectionByTitle(page, TODAY_MORNING);
    const afternoon = sectionByTitle(page, TODAY_AFTERNOON);
    const evening = sectionByTitle(page, TODAY_EVENING);
    const customTarget = sectionByTitle(page, 'Custom Tomorrow');
    await expect(morning).toBeVisible({ timeout: 60000 });
    await expect(morning.locator('task').filter({ hasText: morningTitle })).toBeVisible({
      timeout: 60000,
    });
    await expect(
      afternoon.locator('task').filter({ hasText: afternoonTitle }),
    ).toBeVisible({
      timeout: 60000,
    });
    await expect(evening.locator('task').filter({ hasText: eveningTitle })).toBeVisible({
      timeout: 60000,
    });
    await expect(customTarget).toBeVisible({ timeout: 60000 });
    await expect(
      customTarget.locator('task').filter({ hasText: customTitle }),
    ).toBeVisible({
      timeout: 60000,
    });
    await expect(page.locator('.section-container')).toHaveCount(4);
    await expect(sectionByTitle(page, 'Empty Tomorrow')).toHaveCount(0);
    await expect(morning.locator('task').filter({ hasText: completedTitle })).toHaveCount(
      0,
    );
    await expect(
      morning.locator('task').filter({ hasText: rescheduledTitle }),
    ).toHaveCount(0);

    // The old plan does not linger in the new day's Tomorrow view.
    await goToTomorrow(page, workViewPage);
    await expect(page.locator('tomorrow-planning task')).toHaveCount(0);
    await expect(page.locator('.section-container')).toHaveCount(0);
  });

  test('preserves existing renamed Today daypart sections and custom sections', async ({
    page,
    workViewPage,
    testPrefix,
  }) => {
    await page.clock.setSystemTime(DAY_ONE_LATE);
    await page.reload();
    await workViewPage.waitForTaskList();
    await enableTomorrowPlanning(page);

    await goToToday(page, workViewPage);
    await createDaypartSections(page, false);
    await renameSection(page, TODAY_MORNING, 'My morning');
    await addCustomSection(page, 'Custom Today');

    await goToTomorrow(page, workViewPage);
    await createDaypartSections(page, true);
    const taskTitle = `${testPrefix}-Into existing section`;
    await workViewPage.addTask(taskTitle);
    await dragTaskIntoSection(page, taskTitle, TODAY_MORNING);

    await advanceToNextDay(page);
    await goToToday(page, workViewPage);

    const myMorning = sectionByTitle(page, 'My morning');
    await expect(myMorning).toBeVisible({ timeout: 60000 });
    await expect(myMorning.locator('task').filter({ hasText: taskTitle })).toBeVisible({
      timeout: 60000,
    });
    await expect(sectionByTitle(page, 'Custom Today')).toBeVisible();
    // No duplicate target was created from the source title.
    await expect(sectionByTitle(page, TODAY_MORNING)).toHaveCount(0);
    await expect(page.locator('.section-container')).toHaveCount(4);
  });

  test('does not start or stop timers or complete a running task in Tomorrow, while Today still works', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    await page.clock.setSystemTime(new Date('2026-06-15T10:00:00'));
    await page.reload();
    await workViewPage.waitForTaskList();
    await enableTomorrowPlanning(page);
    await goToToday(page, workViewPage);

    const runningTitle = `${testPrefix}-Running tomorrow`;
    await workViewPage.addTask(runningTitle);
    const runningTask = taskPage.getTaskByText(runningTitle).first();
    await expect(runningTask).toBeVisible();

    // Today's original timer entry still works.
    await runningTask.hover();
    await expect(runningTask.locator('.start-task-btn')).toBeVisible();
    await runningTask.locator('.start-task-btn').click();
    await expect(runningTask).toHaveClass(/isCurrent/);

    // Today's quick-access menu still starts with Today, then moves it to Tomorrow.
    await runningTask.click({ button: 'right' });
    await waitForMenuSettled(page);
    const todayQuickLabels = await page
      .locator('.mat-mdc-menu-content .quick-access .quick-access-label')
      .allTextContents();
    expect(todayQuickLabels[0]).toBe('Today');
    await page.locator('.mat-mdc-menu-content .quick-access button').nth(1).click();
    await expect(taskPage.getTaskByText(runningTitle)).toHaveCount(0, {
      timeout: 10000,
    });

    await goToTomorrow(page, workViewPage);
    const tomorrowTask = taskPage.getTaskByText(runningTitle).first();
    await expect(tomorrowTask).toBeVisible({ timeout: 10000 });
    await expect(tomorrowTask).toHaveClass(/isCurrent/);
    await expect(page.locator('play-button .play-btn')).toBeDisabled();

    // Timer controls are absent even on hover.
    await tomorrowTask.hover();
    await expect(tomorrowTask.locator('.start-task-btn')).toHaveCount(0);
    await expect(tomorrowTask.locator('button[title*="tracking time"]')).toHaveCount(0);
    await expect(tomorrowTask.locator('button[title*="Add to Today"]')).toHaveCount(0);

    // An idle task's context menu also has no timer/Today entry.
    const idleTitle = `${testPrefix}-Idle tomorrow`;
    await workViewPage.addTask(idleTitle);
    const idleTask = taskPage.getTaskByText(idleTitle).first();
    await expect(idleTask).toBeVisible({ timeout: 10000 });
    await idleTask.click({ button: 'right' });
    await waitForMenuSettled(page);
    const tomorrowQuickLabels = await page
      .locator('.mat-mdc-menu-content .quick-access .quick-access-label')
      .allTextContents();
    expect(tomorrowQuickLabels).not.toContain('Today');
    await expect(
      page
        .locator('.mat-mdc-menu-content')
        .getByRole('menuitem', { name: 'Start tracking time' }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Keyboard toggle-play must not stop the running task.
    await tomorrowTask.focus();
    await expect(tomorrowTask).toBeFocused();
    await page.keyboard.press('Y');
    await expect(tomorrowTask).toHaveClass(/isCurrent/);

    // Completing the running task via its checkbox must not stop its timer.
    await tomorrowTask.locator('done-toggle').click();
    await page.waitForTimeout(500);
    await expect(tomorrowTask).not.toHaveClass(/isDone/);
    await expect(tomorrowTask).toHaveClass(/isCurrent/);

    // Bulk completion from multi-select skips the running task too.
    await tomorrowTask.locator('done-toggle').click({ modifiers: ['Control'] });
    const bar = page.locator('task-multi-select-bar .bar');
    await expect(bar).toContainText('1 selected');
    await tomorrowTask.focus();
    await page.keyboard.press('d');
    await page.waitForTimeout(500);
    await expect(tomorrowTask).not.toHaveClass(/isDone/);
    await expect(tomorrowTask).toHaveClass(/isCurrent/);

    // Today's normal completion entry still works with the feature enabled.
    await page.keyboard.press('Escape');
    await goToToday(page, workViewPage);
    const todayTitle = `${testPrefix}-Today completion`;
    await workViewPage.addTask(todayTitle);
    const todayTask = taskPage.getTaskByText(todayTitle).first();
    await expect(todayTask).toBeVisible({ timeout: 10000 });
    await taskPage.markTaskAsDone(todayTask);
    await expect(todayTask).toHaveClass(/isDone/);
  });
});
