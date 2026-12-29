#!/usr/bin/env node
/**
 * Focused Tomorrow-planning unit-test runner for a temporary public CI branch.
 *
 * The manifest is intentionally fixed and small. It is updated only together with
 * the final reviewed candidate, never from pull-request or user-controlled input.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

const clip = (text, maxLength = 600) => {
  const value = sanitize(text);
  return value.length > maxLength ? `${value.slice(0, maxLength)}…[truncated]` : value;
};

// Diagnostic text is written directly to the public step log on failure only.
// Strip ANSI and control/format characters, collapse whitespace, and cap length.
// Callers add fixed labels so captured test text cannot become a workflow command.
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

const collectErrorBlock = (lines, start) => {
  const block = [];
  for (let i = start; i < lines.length && block.length < 5; i++) {
    const line = lines[i];
    if (i > start && /^\s*\d+\)\s+/.test(line)) break;
    if (!line.trim()) {
      if (block.length) break;
      continue;
    }
    block.push(line);
  }
  return block.join('\n');
};

/** Extract a bounded, sanitized first error from captured ng test output. */
export const extractFirstError = (raw) => {
  const allLines = sanitize(raw).split('\n');
  // Karma's spec reporter prints the numbered failure blocks after TOTAL.
  // Search there first so incidental numbered lines from build output cannot win.
  const totalIndex = allLines.reduce(
    (last, line, index) => (/^\s*TOTAL:/.test(line) ? index : last),
    -1,
  );
  const lines = totalIndex >= 0 ? allLines.slice(totalIndex + 1) : allLines;
  const numbered = lines.findIndex((line) => /^\s*\d+\)\s+/.test(line));
  if (numbered >= 0) {
    return clip(collectErrorBlock(lines, numbered));
  }
  const failed = lines.findIndex((line) => /(?:^|\s)FAILED(?:\s|$)/.test(line));
  if (failed >= 0) {
    return clip(collectErrorBlock(lines, failed));
  }
  const error = lines.findIndex((line) =>
    /\b(?:Error|TypeError|ReferenceError|Uncaught|Expected)\b/.test(line),
  );
  if (error >= 0) {
    return clip(collectErrorBlock(lines, error));
  }
  const fallbackLines = lines.filter((line) => line.trim());
  const tail = (fallbackLines.length ? fallbackLines : allLines.filter((line) => line.trim()))
    .slice(-8)
    .join('\n');
  return clip(tail || 'No error output was captured.');
};

const looksLikeFailureLine = (line) =>
  /^(?:[A-Za-z]*Error):/.test(line) || /^(?:Uncaught|Expected|Failed)\b/.test(line);
const STACK_LINE_RE = /^\s*(?:at\s+|.+@.+:\d+)/;

/**
 * Extract only the first Karma failure's test name and assertion/error detail.
 * The returned strings contain no line breaks or control characters.
 */
export const extractFailureDiagnostic = (raw) => {
  const lines = diagnosticLines(raw);
  const totalIndex = lines.reduce(
    (last, line, index) => (/^\s*TOTAL:/.test(line) ? index : last),
    -1,
  );
  const afterTotal = totalIndex >= 0 ? lines.slice(totalIndex + 1) : lines;
  const numbered = afterTotal.findIndex((line) => /^\s*\d+\)\s+/.test(line));
  if (numbered < 0) {
    return {
      testName: '(test name unavailable)',
      expectedActual:
        diagnosticText(extractFirstError(raw), 600) || 'No bounded Karma error detail was captured.',
    };
  }

  const description = afterTotal[numbered]
    .trim()
    .replace(/^\d+\)\s+/, '');
  const block = [];
  for (let i = numbered + 1; i < afterTotal.length && block.length < 8; i++) {
    if (/^\s*\d+\)\s+/.test(afterTotal[i])) break;
    const line = afterTotal[i].trim();
    if (line) block.push(line);
  }

  const errorIndex = block.findIndex(looksLikeFailureLine);
  const suite = errorIndex > 0 ? block.slice(0, errorIndex).join(' ') : '';
  const errorLines = errorIndex >= 0 ? block.slice(errorIndex) : block.slice(1);
  const detailLines = errorLines.filter((line) => !STACK_LINE_RE.test(line)).slice(0, 3);
  return {
    testName: diagnosticText(
      [suite, description].filter(Boolean).join(' > ') || '(test name unavailable)',
      240,
    ),
    expectedActual:
      diagnosticText(detailLines.join(' '), 600) ||
      diagnosticText(extractFirstError(raw), 600) ||
      'No bounded Karma error detail was captured.',
  };
};

/** Build bounded step-log lines; only called for failed groups. */
export const buildFailureDiagnosticLines = (raw) => {
  const diagnostic = extractFailureDiagnostic(raw);
  return [
    `  failing test: ${diagnostic.testName}`,
    `  expected/actual: ${diagnostic.expectedActual}`,
  ];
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
        ...group.specs.map((spec) => `--include=${spec}`),
      ];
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
      let firstError = null;
      if (!ok) {
        if (launchError) {
          firstError = launchError;
        } else if (!parsed.foundTotal) {
          firstError = `No Karma TOTAL line was found (build/browser failure or no tests executed).\n${extractFirstError(output)}`;
        } else if (parsed.passed < 1) {
          firstError = `Karma recorded zero successful tests.\n${extractFirstError(output)}`;
        } else {
          firstError = extractFirstError(output);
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
        for (const line of buildFailureDiagnosticLines(output)) {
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
