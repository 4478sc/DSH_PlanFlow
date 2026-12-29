#!/usr/bin/env node
/**
 * Focused Tomorrow-planning unit-test runner for a temporary public CI branch.
 *
 * The manifest is intentionally fixed and small. It is updated only together with
 * the final reviewed candidate, never from pull-request or user-controlled input.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const GROUPS = [
  {
    name: 'add-tasks-for-tomorrow',
    specs: [
      'src/app/features/add-tasks-for-tomorrow/add-tasks-for-tomorrow.service.spec.ts',
    ],
  },
  {
    name: 'planner-selectors',
    specs: ['src/app/features/planner/store/planner.selectors.spec.ts'],
  },
  {
    name: 'planner-reducer',
    specs: [
      'src/app/features/planner/store/planner.reducer.spec.ts',
      'src/app/features/planner/store/planner.reducer.transferTask.spec.ts',
      'src/app/features/planner/store/planner.bug-10894.spec.ts',
      'src/app/features/planner/store/planner.bug-11212.spec.ts',
      'src/app/features/planner/store/planner.bug-8220.spec.ts',
      'src/app/features/planner/store/planner.bug-8232.spec.ts',
      'src/app/features/planner/planner.component.spec.ts',
    ],
  },
  {
    name: 'task-list',
    specs: ['src/app/features/tasks/task-list/task-list.component.spec.ts'],
  },
  {
    name: 'tomorrow-planning-component',
    specs: ['src/app/features/tomorrow-planning/tomorrow-planning.component.spec.ts'],
  },
  {
    name: 'tomorrow-planning-util',
    specs: ['src/app/features/tomorrow-planning/tomorrow-planning.util.spec.ts'],
  },
  {
    name: 'section-shared-reducer',
    specs: [
      'src/app/root-store/meta/task-shared-meta-reducers/section-shared.reducer.spec.ts',
    ],
  },
  {
    name: 'section-reducer-hints',
    specs: [
      'src/app/features/section/store/section.reducer.spec.ts',
      'src/app/features/section/section-unsectioned-order.util.spec.ts',
    ],
  },
  {
    name: 'cross-day',
    specs: [
      'src/app/features/tasks/store/task-due.effects.spec.ts',
      'src/app/features/work-context/store/work-context.selectors.spec.ts',
      'src/app/features/tomorrow-planning/tomorrow-planning.effects.spec.ts',
      'src/app/features/tomorrow-planning/tomorrow-planning.selectors.spec.ts',
      'src/app/features/tomorrow-planning/tomorrow-planning-rollover.util.spec.ts',
      'src/app/features/tag/store/tag.reducer.spec.ts',
    ],
  },
  {
    name: 'sync-replay',
    specs: [
      'src/app/root-store/meta/task-shared-meta-reducers/task-shared-scheduling.reducer.spec.ts',
      'src/app/op-log/sync/section-conflict-commutativity.util.spec.ts',
      'src/app/op-log/sync/reorder-conflict.util.spec.ts',
      'src/app/root-store/meta/task-shared-meta-reducers/day-change-sync-race.integration.spec.ts',
    ],
  },
  {
    name: 'planner-day',
    specs: [
      'src/app/features/planner/planner-day/planner-day.component.spec.ts',
      'src/app/features/planner/planner-task/planner-task.component.spec.ts',
      'src/app/features/planner/planner-visible-order.util.spec.ts',
    ],
  },
  {
    name: 'planner-shared-reducer',
    specs: [
      'src/app/root-store/meta/task-shared-meta-reducers/planner-shared.reducer.spec.ts',
    ],
  },
  {
    name: 'today-repair',
    specs: [
      'src/app/features/work-context/store/today-tag-repair.selectors.spec.ts',
      'src/app/features/tag/store/tag.effects.spec.ts',
    ],
  },
  {
    name: 'task-create-entrypoints',
    specs: [
      'src/app/features/tasks/task.service.spec.ts',
      'src/app/features/tasks/assistant-capture/assistant-capture.service.spec.ts',
      'src/app/features/project/project.service.spec.ts',
      'src/app/features/task-repeat-cfg/task-repeat-cfg.service.spec.ts',
      'src/app/core/example-tasks/example-tasks.service.spec.ts',
      'src/app/features/android/android-capture-import.service.spec.ts',
      'src/app/features/tasks/agent-capture/super-sync-capture-source.spec.ts',
      'src/app/features/tasks/ios-share/ios-share.service.spec.ts',
    ],
  },
  {
    name: 'add-task-replay',
    specs: [
      'src/app/op-log/apply/operation-converter.util.spec.ts',
      'src/app/root-store/meta/task-shared.reducer.spec.ts',
      'src/app/root-store/meta/task-shared-meta-reducers/task-shared-crud.reducer.spec.ts',
    ],
  },
];

const ANSI_RE = /\u001b\[[0-?]*[ -/]*[@-~]/g;

const stripAnsi = (value) => String(value ?? '').replace(ANSI_RE, '').replace(/\r\n?/g, '\n');

const sanitize = (value) =>
  stripAnsi(value)
    .replace(/\t/g, '  ')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\u001b/g, '')
    .replace(/\s+$/gm, '')
    .trim();

// Failure details come from the controlled Karma reporter. Public output receives
// only sanitized, bounded fields under fixed labels; raw output is never printed.
// Strip ANSI and control/format characters, collapse whitespace, and cap length.
const stripDiagnosticControls = (value) =>
  String(value ?? '')
    .replace(ANSI_RE, '')
    .replace(/\u001b/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g,
      '',
    );

const diagnosticText = (value, maxLength) => {
  const text = stripDiagnosticControls(value)
    .replace(/::/g, ': :')
    .replace(/##\[/g, '## [')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > maxLength ? `${text.slice(0, maxLength)}...[truncated]` : text;
};

const diagnosticLines = (raw) =>
  stripDiagnosticControls(raw)
    .replace(/\t/g, '  ')
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''));

/** Parse the final Karma summary line. */
export const parseKarmaOutput = (raw) => {
  const text = stripAnsi(raw);
  const matches = [
    ...text.matchAll(/TOTAL:\s*(?:(\d+)\s+FAILED,\s*)?(\d+)\s+SUCCESS/g),
  ];
  if (!matches.length) {
    return { foundTotal: false, passed: 0, failed: 0 };
  }
  const match = matches[matches.length - 1];
  return {
    foundTotal: true,
    failed: Number(match[1] ?? 0),
    passed: Number(match[2]),
  };
};

const STRUCTURED_REPORTER_TOOL = 'planflow-karma-failure-reporter';
const STRUCTURED_REPORT_VERSION = 1;
const STACK_LINE_RE = /^\s*(?:at\s+|.+@.+:\d+)/;

const asBoundedString = (value) => (typeof value === 'string' ? value : '');

/** Read only the first failed spec from the controlled Karma reporter's JSON. */
export const extractFailingSpec = (report) => {
  if (
    !report ||
    report.tool !== STRUCTURED_REPORTER_TOOL ||
    report.version !== STRUCTURED_REPORT_VERSION ||
    !Array.isArray(report.failures) ||
    report.failures.length === 0
  ) {
    return null;
  }

  const failure = report.failures[0] ?? {};
  const suite = Array.isArray(failure.suite)
    ? failure.suite
        .filter((part) => typeof part === 'string' && part.trim())
        .map((part) => part.trim())
    : [];
  const description = asBoundedString(failure.description).trim();
  const fallbackName = asBoundedString(failure.fullName).trim();
  const testName = [...suite, description].filter(Boolean).join(' > ') || fallbackName;

  const detailLines = [];
  const logs = Array.isArray(failure.logs) ? failure.logs : [];
  for (const log of logs) {
    for (const rawLine of diagnosticLines(asBoundedString(log))) {
      const line = rawLine.trim();
      if (!line) continue;
      if (STACK_LINE_RE.test(line)) {
        if (detailLines.length) break;
        continue;
      }
      detailLines.push(line);
      if (detailLines.length >= 3) break;
    }
    if (detailLines.length) break;
  }

  return {
    testName: diagnosticText(testName || '(test name unavailable)', 240),
    expectedActual:
      diagnosticText(detailLines.join(' '), 600) ||
      'No structured assertion detail was captured.',
  };
};

const readStructuredReport = (reportFile) => {
  if (!existsSync(reportFile)) return null;
  try {
    return JSON.parse(readFileSync(reportFile, 'utf8'));
  } catch {
    return null;
  }
};

/** Build bounded, fixed-label step-log lines from the structured report. */
export const buildFailureDiagnosticLines = (report) => {
  const failure = extractFailingSpec(report);
  if (!failure) {
    return [
      '  failing test: (structured Karma report unavailable)',
      '  expected/actual: The custom Karma reporter did not capture a failing spec for this group.',
    ];
  }
  return [
    `  failing test: ${failure.testName}`,
    `  expected/actual: ${failure.expectedActual}`,
  ];
};

const buildStructuredFirstError = (report) => {
  const failure = extractFailingSpec(report);
  if (!failure) return null;
  return `Failing test: ${failure.testName}\nExpected/actual: ${failure.expectedActual}`;
};

const escapeHtml = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const safeMeta = (value) => sanitize(value).replace(/[\r\n]/g, ' ').replace(/\x60/g, '').slice(0, 160);

/** Build a public job summary without passing through raw runner stdout. */
export const buildSummary = ({ results, commit, branch }) => {
  const totalPassed = results.reduce((sum, result) => sum + result.passed, 0);
  const totalFailed = results.reduce((sum, result) => sum + result.failed, 0);
  const totalSpecs = results.reduce((sum, result) => sum + result.specCount, 0);
  const overallPassed = results.length > 0 && results.every((result) => result.ok);
  const lines = [
    '## PlanFlow Tomorrow focused unit tests',
    '',
    `- Commit: \`${safeMeta(commit)}\``,
    `- Branch: \`${safeMeta(branch)}\``,
    `- Overall result: **${overallPassed ? 'PASS' : 'FAIL'}**`,
    '',
    '| Group | Specs | Executed | Passed | Failed | Result |',
    '| --- | ---: | ---: | ---: | ---: | --- |',
  ];

  for (const result of results) {
    lines.push(
      `| ${result.name} | ${result.specCount} | ${result.passed + result.failed} | ${result.passed} | ${result.failed} | ${result.ok ? 'PASS' : 'FAIL'} |`,
    );
  }
  lines.push(
    `| **Total** | **${totalSpecs}** | **${totalPassed + totalFailed}** | **${totalPassed}** | **${totalFailed}** | **${overallPassed ? 'PASS' : 'FAIL'}** |`,
  );

  const failures = results.filter((result) => !result.ok);
  if (failures.length) {
    lines.push('', '### First error per failing group');
    for (const failure of failures) {
      lines.push('', `#### \`${failure.name}\``, '<pre>');
      lines.push(escapeHtml(failure.firstError || 'No error output was captured.'));
      lines.push('</pre>');
    }
  }

  return `${lines.join('\n')}\n`;
};

const isDirectRun = () => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return path.resolve(entry) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
};

const run = () => {
  const root = process.cwd();
  const logDir = path.join(root, '.tmp', 'unit-ci');
  const summaryFile = path.join(logDir, 'summary.md');
  const karmaReportFile = path.join(logDir, 'karma-failure-report.json');
  const ngBin = path.join(
    root,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'ng.cmd' : 'ng',
  );
  const results = [];
  mkdirSync(logDir, { recursive: true });

  if (!existsSync(ngBin)) {
    for (const group of GROUPS) {
      results.push({
        name: group.name,
        specCount: group.specs.length,
        passed: 0,
        failed: 0,
        ok: false,
        firstError: `Angular CLI binary not found at ${ngBin}. Run npm ci before this script.`,
      });
    }
  } else {
    for (const group of GROUPS) {
      const missing = group.specs.filter((spec) => !existsSync(path.join(root, spec)));
      if (missing.length) {
        const result = {
          name: group.name,
          specCount: group.specs.length,
          passed: 0,
          failed: 0,
          ok: false,
          firstError: `Missing spec file(s): ${missing.join(', ')}`,
        };
        results.push(result);
        console.log(`FAIL ${group.name}: missing spec file(s)`);
        continue;
      }

      const args = [
        'test',
        '--watch=false',
        '--browsers=ChromeHeadless',
        '--karma-config=.github/karma/karma.ci.conf.cjs',
        ...group.specs.map((spec) => `--include=${spec}`),
      ];
      rmSync(karmaReportFile, { force: true });
      const startedAt = Date.now();
      const child = spawnSync(ngBin, args, {
        cwd: root,
        env: process.env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        maxBuffer: 64 * 1024 * 1024,
      });
      const output = [child.stdout ?? '', child.stderr ?? ''].filter(Boolean).join('\n');
      writeFileSync(path.join(logDir, `${group.name}.log`), output, 'utf8');
      const report = readStructuredReport(karmaReportFile);

      const parsed = parseKarmaOutput(output);
      const launchError = child.error
        ? `Failed to start or complete ng test: ${child.error.message}`
        : null;
      const ok =
        !launchError &&
        child.status === 0 &&
        parsed.foundTotal &&
        parsed.passed >= 1 &&
        parsed.failed === 0;
      const structuredFirstError = buildStructuredFirstError(report);
      let firstError = null;
      if (!ok) {
        if (launchError) {
          firstError = launchError;
        } else if (!parsed.foundTotal) {
          firstError = 'No Karma TOTAL line was found (build/browser failure or no tests executed).';
          if (structuredFirstError) firstError += `\n${structuredFirstError}`;
        } else if (parsed.passed < 1) {
          firstError = 'Karma recorded zero successful tests.';
          if (structuredFirstError) firstError += `\n${structuredFirstError}`;
        } else {
          firstError =
            structuredFirstError ||
            'Structured Karma failure report did not contain a failing spec for this group.';
        }
      }
      const status =
        child.status === null
          ? child.signal
            ? `signal ${child.signal}`
            : 'no exit code'
          : `exit ${child.status}`;
      const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      console.log(
        `${ok ? 'PASS' : 'FAIL'} ${group.name}: ${parsed.passed} passed, ${parsed.failed} failed (${status}, ${seconds}s)`,
      );
      if (!ok) {
        for (const line of buildFailureDiagnosticLines(report)) {
          console.log(line);
        }
      }
      results.push({
        name: group.name,
        specCount: group.specs.length,
        passed: parsed.passed,
        failed: parsed.failed,
        ok,
        firstError,
      });
    }
  }

  const summary = buildSummary({
    results,
    commit: process.env.GITHUB_SHA || 'local',
    branch: process.env.GITHUB_REF_NAME || 'local',
  });
  writeFileSync(summaryFile, summary, 'utf8');
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary, 'utf8');
  }

  const passedGroups = results.filter((result) => result.ok).length;
  const overallPassed = results.length > 0 && passedGroups === results.length;
  console.log(
    `Focused unit summary: ${passedGroups}/${results.length} groups passed. Counts and first errors are in the run summary.`,
  );
  process.exitCode = overallPassed ? 0 : 1;
};

if (isDirectRun()) {
  try {
    run();
  } catch (error) {
    console.error(
      `Focused unit runner crashed: ${sanitize(error instanceof Error ? error.message : String(error)).replace(/\n/g, ' ')}`,
    );
    process.exitCode = 1;
  }
}
