import { expect, test } from '../../fixtures/test.fixture';
import type { Page } from '@playwright/test';
import type { WorkViewPage } from '../../pages/work-view.page';
import { ensureSettingState, navigateToMiscSettings } from '../../utils/config-helpers';
import { ensureGlobalAddTaskBarOpen } from '../../utils/element-helpers';

const SETTING_LABEL = 'More detailed planning for tomorrow';
const TOMORROW_LINK = 'magic-side-nav a[href="#/tomorrow"]';
const DAY_MORNING = new Date('2026-06-15T10:00:00');
const ADD_TASK_BAR = 'add-task-bar.global';
const DUE_BUTTON = `${ADD_TASK_BAR} [data-test="add-task-bar-due-btn"]`;
const CLEAR_DUE_BUTTON = `${ADD_TASK_BAR} [data-test="add-task-bar-clear-due-btn"]`;
const DEADLINE_BUTTON = `${ADD_TASK_BAR} [data-test="add-task-bar-deadline-btn"]`;
const SCHEDULE_DIALOG = 'dialog-schedule-task';
const DEADLINE_DIALOG = 'dialog-deadline';
const QUICK_ACCESS_BTN = '.quick-access button';

const enableTomorrowPlanning = async (page: Page): Promise<void> => {
  await navigateToMiscSettings(page);
  await ensureSettingState(page, SETTING_LABEL, true);
  await expect(page.locator(TOMORROW_LINK)).toBeVisible({ timeout: 10000 });
};

const goToToday = async (page: Page, workViewPage: WorkViewPage): Promise<void> => {
  await page.goto('/#/tag/TODAY/tasks');
  await page.waitForURL(/tag\/TODAY/);
  await workViewPage.waitForTaskList();
};

const goToTomorrow = async (page: Page, workViewPage: WorkViewPage): Promise<void> => {
  await page.goto('/#/tomorrow');
  await page.waitForURL(/\/tomorrow$/);
  await expect(page.locator('tomorrow-planning')).toBeVisible({ timeout: 10000 });
  await workViewPage.waitForTaskList();
};

const goToTomorrowFromToday = async (
  page: Page,
  workViewPage: WorkViewPage,
): Promise<void> => {
  await goToToday(page, workViewPage);
  await page.locator(TOMORROW_LINK).click();
  await page.waitForURL(/\/tomorrow$/);
  await expect(page.locator('tomorrow-planning')).toBeVisible({ timeout: 10000 });
  await workViewPage.waitForTaskList();
};

const closeGlobalBar = async (page: Page): Promise<void> => {
  const bar = page.locator(ADD_TASK_BAR);
  if (!(await bar.isVisible().catch(() => false))) {
    return;
  }
  await page.keyboard.press('Escape');
  if (await bar.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
  }
  await expect(bar).toHaveCount(0);
};

/** Wait until the add has painted: the bar clears its input or closes. */
const waitForAddToSettle = async (page: Page): Promise<void> => {
  await expect
    .poll(
      async () => {
        const bar = page.locator(ADD_TASK_BAR);
        if ((await bar.count()) === 0) {
          return true;
        }
        return (
          (await bar
            .locator('.main-input')
            .inputValue()
            .catch(() => '')) === ''
        );
      },
      { timeout: 10000 },
    )
    .toBe(true);
};

test.describe('Tomorrow quick add', () => {
  test.beforeEach(async ({ page, workViewPage }) => {
    await page.clock.setSystemTime(DAY_MORNING);
    await page.reload();
    await workViewPage.waitForTaskList();
  });

  test('defaults the schedule to logical tomorrow and keeps Today toolbar controls', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    await enableTomorrowPlanning(page);
    await goToTomorrowFromToday(page, workViewPage);
    const input = await ensureGlobalAddTaskBarOpen(page);
    const dueButton = page.locator(DUE_BUTTON).first();

    await expect(dueButton).toBeVisible();
    await expect(dueButton).toContainText(/tomorrow/i);
    await expect(page.locator(CLEAR_DUE_BUTTON)).toBeVisible();
    await expect(page.locator(DEADLINE_BUTTON)).toBeVisible();
    await expect(page.locator(`${ADD_TASK_BAR} .estimate-btn`)).toBeVisible();
    await expect(
      page.locator(`${ADD_TASK_BAR} [data-test="add-task-bar-repeat-btn"]`),
    ).toBeVisible();
    await expect(page.locator(`${ADD_TASK_BAR} .search-toggle-btn`)).toBeVisible();
    await expect(page.locator(`${ADD_TASK_BAR} .note-toggle-btn`)).toBeVisible();
    await expect(page.locator(`${ADD_TASK_BAR} .switch-add-to-bot-btn`)).toBeVisible();
    await expect(
      page.locator(`${ADD_TASK_BAR} .action-btn`).filter({ hasText: 'Inbox' }),
    ).toBeVisible();

    const title = `${testPrefix}-tomorrow-default`;
    await input.fill(title);
    await page.keyboard.press('Enter');
    await waitForAddToSettle(page);
    await closeGlobalBar(page);
    await expect(taskPage.getTaskByText(title)).toBeVisible({ timeout: 10000 });
  });

  test('keeps a changed schedule date instead of overwriting it with Tomorrow', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    await enableTomorrowPlanning(page);
    await goToTomorrowFromToday(page, workViewPage);
    const input = await ensureGlobalAddTaskBarOpen(page);
    const dueButton = page.locator(DUE_BUTTON).first();
    const title = `${testPrefix}-changed-date`;

    await page.locator(DUE_BUTTON).click();
    const scheduleDialog = page.locator(SCHEDULE_DIALOG);
    await scheduleDialog.waitFor({ state: 'visible', timeout: 10000 });
    await scheduleDialog.locator(QUICK_ACCESS_BTN).first().click();
    await scheduleDialog.waitFor({ state: 'hidden', timeout: 10000 });
    await expect(dueButton).toContainText(/today/i);

    await input.fill(title);
    await page.keyboard.press('Enter');
    await waitForAddToSettle(page);
    await closeGlobalBar(page);

    await goToToday(page, workViewPage);
    await expect(taskPage.getTaskByText(title)).toBeVisible({ timeout: 10000 });
  });

  test('keeps a cleared schedule empty after entering Tomorrow from Today', async ({
    page,
    workViewPage,
    taskPage,
    testPrefix,
  }) => {
    await enableTomorrowPlanning(page);
    await goToTomorrowFromToday(page, workViewPage);
    const input = await ensureGlobalAddTaskBarOpen(page);
    const dueButton = page.locator(DUE_BUTTON).first();
    const title = `${testPrefix}-cleared-date`;

    await expect(page.locator(CLEAR_DUE_BUTTON)).toBeVisible();
    await page.locator(CLEAR_DUE_BUTTON).first().click();
    await expect(dueButton).not.toHaveClass(/has-value/);
    await expect(page.locator(CLEAR_DUE_BUTTON)).toHaveCount(0);

    await input.fill(title);
    await page.keyboard.press('Enter');
    await waitForAddToSettle(page);
    await closeGlobalBar(page);

    await goToToday(page, workViewPage);
    await expect(taskPage.getTaskByText(title)).toHaveCount(0);
    await goToTomorrow(page, workViewPage);
    await expect(taskPage.getTaskByText(title)).toHaveCount(0);

    await page.goto('/#/project/INBOX_PROJECT/tasks');
    await workViewPage.waitForTaskList();
    await expect(taskPage.getTaskByText(title)).toBeVisible({ timeout: 10000 });
  });

  test('saves tags and an independent deadline with the default Tomorrow plan date', async ({
    page,
    workViewPage,
    taskPage,
    tagPage,
    testPrefix,
  }) => {
    const tagName = `${testPrefix} Tomorrow tag`;
    await enableTomorrowPlanning(page);
    await goToTomorrowFromToday(page, workViewPage);
    await tagPage.createTag(tagName);
    const input = await ensureGlobalAddTaskBarOpen(page);
    const dueButton = page.locator(DUE_BUTTON).first();
    const title = `${testPrefix}-tagged-deadline`;

    const tagsButton = page
      .locator(`${ADD_TASK_BAR} .action-btn`)
      .filter({ hasText: 'Tags' });
    await expect(tagsButton).toBeVisible({ timeout: 10000 });
    await tagsButton.click();
    const tagOption = page
      .locator('.mat-mdc-menu-content button')
      .filter({ hasText: tagName });
    await expect(tagOption).toBeVisible({ timeout: 5000 });
    await tagOption.click();
    // The tag menu stays open for multi-select. Focus it before Escape so the
    // add bar's own Escape handler (which closes the bar) does not run.
    await page.locator('.mat-mdc-menu-panel').focus();
    await page.keyboard.press('Escape');
    await expect(page.locator('.mat-mdc-menu-panel')).toHaveCount(0);

    await page.locator(DEADLINE_BUTTON).click();
    const deadlineDialog = page.locator(DEADLINE_DIALOG);
    await deadlineDialog.waitFor({ state: 'visible', timeout: 10000 });
    await deadlineDialog.locator(QUICK_ACCESS_BTN).first().click();
    await deadlineDialog.waitFor({ state: 'hidden', timeout: 10000 });
    await expect(dueButton).toContainText(/tomorrow/i);

    await input.fill(title);
    await page.keyboard.press('Enter');
    await waitForAddToSettle(page);
    await closeGlobalBar(page);

    const task = taskPage.getTaskByText(title);
    await expect(task).toBeVisible({ timeout: 10000 });
    await expect(tagPage.getTagOnTask(task, tagName)).toBeVisible({ timeout: 5000 });
    await expect(task.locator('.deadline-btn')).toBeVisible();
  });
});
