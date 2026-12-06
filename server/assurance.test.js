import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildAssurance } from './reports/assurance.js';
import { buildFixture, runScenario, SCENARIOS } from './reports/drill.js';

// Failure detection is exercised only against an isolated in-memory fixture.
const { db, runId } = buildFixture();

test('the untampered fixture passes every check', () => {
  const result = buildAssurance(db, runId);
  assert.equal(result.status, 'PASS', JSON.stringify(result.exceptions.slice(0, 3)));
});

for (const scenario of SCENARIOS) {
  test(`assurance detects: ${scenario.title}`, () => {
    const outcome = runScenario(db, runId, scenario);
    assert.ok(outcome.detected, `expected ${scenario.expects.join(', ')} to fail; failed: ${outcome.failedChecks.join(', ') || 'none'}`);
    assert.ok(outcome.firstException, 'a failing check must explain itself');
  });
}

test('each scenario is rolled back: the fixture passes again afterwards', () => {
  assert.equal(buildAssurance(db, runId).status, 'PASS');
});
