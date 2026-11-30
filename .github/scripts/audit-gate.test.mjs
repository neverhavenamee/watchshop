// A gate that silently lets everything through looks exactly like a passing one, so
// it is tested like any other code. Run with: node --test .github/scripts/*.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluate } from './audit-gate.mjs';

const advisory = (id, severity) => ({
  url: `https://github.com/advisories/${id}`,
  severity,
  title: `Test advisory ${id}`,
});

function report(vulnerabilities, { high = 0, critical = 0 } = {}) {
  return {
    auditReportVersion: 2,
    vulnerabilities,
    metadata: { vulnerabilities: { high, critical } },
  };
}

const HIGH = 'GHSA-aaaa-bbbb-cccc';
const oneHigh = report({ pkg: { via: [advisory(HIGH, 'high')], fixAvailable: true } }, { high: 1 });
const exception = { id: HIGH, project: 'apps/api', reason: 'Not reachable', expires: '2030-06-15' };
const run = (input, exceptions = [], today = '2030-06-01') =>
  evaluate(input, exceptions, 'apps/api', today);

describe('audit gate', () => {
  it('passes a clean report', () => {
    assert.deepEqual(run(report({})), { blocked: [], excepted: [] });
  });

  it('blocks high and critical, but not lower severities', () => {
    const result = run(
      report(
        {
          a: { via: [advisory('GHSA-1111-1111-1111', 'critical')], fixAvailable: true },
          b: { via: [advisory('GHSA-2222-2222-2222', 'moderate'), 'a'], fixAvailable: true },
          c: { via: [advisory('GHSA-3333-3333-3333', 'low')], fixAvailable: true },
        },
        { critical: 1 },
      ),
    );

    assert.deepEqual(
      result.blocked.map((a) => a.id),
      ['GHSA-1111-1111-1111'],
    );
  });

  it('blocks even when npm offers no fix', () => {
    const input = report(
      { pkg: { via: [advisory(HIGH, 'high')], fixAvailable: false } },
      { high: 1 },
    );

    assert.equal(run(input).blocked.length, 1);
  });

  it('accepts an exception through its last day', () => {
    const result = run(oneHigh, [exception], '2030-06-15');

    assert.equal(result.blocked.length, 0);
    assert.equal(result.excepted[0].reason, 'Not reachable');
  });

  it('blocks again the day after an exception expires', () => {
    const result = run(oneHigh, [exception], '2030-06-16');

    assert.equal(result.blocked[0].expired, '2030-06-15');
  });

  it('does not apply an exception to another project or advisory', () => {
    assert.equal(run(oneHigh, [{ ...exception, project: 'apps/web' }]).blocked.length, 1);
    assert.equal(run(oneHigh, [{ ...exception, id: 'GHSA-zzzz-zzzz-zzzz' }]).blocked.length, 1);
  });

  for (const [name, change] of [
    ['no reason', { reason: '  ' }],
    ['no expiry', { expires: undefined }],
    ['an expiry that is not a date', { expires: 'never' }],
    ['an impossible date', { expires: '2030-99-99' }],
    ['no project', { project: undefined }],
    ['a wildcard id', { id: '*' }],
  ]) {
    it(`rejects an exception with ${name}`, () => {
      assert.throws(() => run(oneHigh, [{ ...exception, ...change }]), /An exception needs/);
    });
  }

  for (const [name, input] of [
    ['a network error', { message: 'request failed', error: { summary: '' } }],
    ['an empty object', {}],
    ['another report version', { ...report({}), auditReportVersion: 3 }],
  ]) {
    it(`fails on ${name} instead of passing`, () => {
      assert.throws(() => run(input), /did not produce a report/);
    });
  }

  it('fails when counted problems cannot be read', () => {
    assert.throws(() => run(report({}, { high: 2 })), /could not be read/);
  });
});
