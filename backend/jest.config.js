/** @type {import('jest').Config} */
const base = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.json' }] },
  testEnvironment: 'node',
};
module.exports = {
  watchman: false,
  // Measure all source files, not only the ones a test happens to load (otherwise untested workers are invisible).
  collectCoverageFrom: ['src/**/*.ts', '!src/main.ts', '!src/worker.ts', '!src/**/*.d.ts'],
  testTimeout: 30000,
  projects: [
    { ...base, displayName: 'unit', testMatch: ['<rootDir>/test/unit/**/*.spec.ts', '<rootDir>/src/**/*.spec.ts'] },
    // Live checks against real external services (opt-in; skipped unless credentials are set). Not part of `jest` default runs.
    ...(process.env.JEST_LIVE === '1' ? [{ ...base, displayName: 'live', testMatch: ['<rootDir>/test/live/**/*.live-spec.ts'], testTimeout: 120000 }] : []),
    {
      ...base,
      displayName: 'integration',
      testMatch: ['<rootDir>/test/integration/**/*.int-spec.ts'],
      setupFiles: ['<rootDir>/test/setup/env.ts'],
      globalSetup: '<rootDir>/test/setup/global-setup.ts',
    },
  ],
};
