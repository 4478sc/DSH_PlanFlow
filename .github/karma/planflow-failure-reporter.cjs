'use strict';

/**
 * Karma reporter that records only failed specs and their assertion logs.
 * The report stays in the workspace; run-focused-unit.mjs sanitizes and bounds
 * the fields before writing anything to the public step log.
 */
const fs = require('node:fs');
const path = require('node:path');

const TOOL_NAME = 'planflow-karma-failure-reporter';
const REPORT_VERSION = 1;
const REPORT_FILE = path.resolve(
  __dirname,
  '..',
  '..',
  '.tmp',
  'unit-ci',
  'karma-failure-report.json',
);
const MAX_FAILURES = 50;
const MAX_LOG_ENTRIES = 4;
const MAX_LOG_CHARS = 2000;
const MAX_SUITE_ENTRIES = 8;

const boundedString = (value, maxLength) => String(value ?? '').slice(0, maxLength);

function PlanflowFailureReporter() {
  const failures = [];

  const writeReport = (completed, results) => {
    let counts = null;
    if (results && typeof results === 'object') {
      counts = {
        success: Number(results.success) || 0,
        failed: Number(results.failed) || 0,
        error: Boolean(results.error),
        disconnected: Boolean(results.disconnected),
      };
    }
    try {
      fs.mkdirSync(path.dirname(REPORT_FILE), { recursive: true });
      fs.writeFileSync(
        REPORT_FILE,
        JSON.stringify(
          { tool: TOOL_NAME, version: REPORT_VERSION, completed, counts, failures },
          null,
          2,
        ),
        'utf8',
      );
    } catch {
      // Diagnostic reporting must not change the unit-test outcome.
    }
  };

  this.onSpecComplete = function (_browser, result) {
    if (!result || result.success !== false || result.skipped) return;
    if (failures.length < MAX_FAILURES) {
      failures.push({
        fullName: boundedString(result.fullName, 400),
        description: boundedString(result.description, 240),
        suite: Array.isArray(result.suite)
          ? result.suite
              .slice(0, MAX_SUITE_ENTRIES)
              .map((part) => boundedString(part, 240))
          : [],
        logs: Array.isArray(result.log)
          ? result.log
              .slice(0, MAX_LOG_ENTRIES)
              .map((entry) => boundedString(entry, MAX_LOG_CHARS))
          : [],
      });
    }
    // Keep partial failures available if Karma terminates before onRunComplete.
    writeReport(false, null);
  };

  this.onRunComplete = function (_browsers, results) {
    writeReport(true, results);
  };
}

module.exports = {
  'reporter:planflow-failure': ['type', PlanflowFailureReporter],
};
