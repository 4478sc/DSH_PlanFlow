'use strict';

const baseConfig = require('../../src/karma.conf.js');
const planflowFailureReporter = require('./planflow-failure-reporter.cjs');

const REPORTER_NAME = 'planflow-failure';

module.exports = function (config) {
  baseConfig(config);
  if (!Array.isArray(config.plugins) || !Array.isArray(config.reporters)) {
    throw new Error(
      'planflow Karma config requires the base config to define plugins and reporters arrays',
    );
  }
  config.set({
    plugins: [...config.plugins, planflowFailureReporter],
    reporters: [...config.reporters, REPORTER_NAME],
  });
};
