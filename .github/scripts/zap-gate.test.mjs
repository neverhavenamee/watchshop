// Run with: node --test .github/scripts/*.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluate } from './zap-gate.mjs';

const TARGET = 'http://staging:30080';
const alert = (pluginid, riskcode, alertRef = pluginid) => ({
  pluginid,
  alertRef,
  riskcode,
  name: `Test alert ${pluginid}`,
  count: '1',
  instances: [{ uri: `${TARGET}/api` }],
});
const report = (alerts, name = TARGET) => ({ site: [{ '@name': name, alerts }] });
const run = (input, exceptions = [], today = '2030-06-01') =>
  evaluate(input, TARGET, exceptions, today);
const ids = (alerts) => alerts.map((entry) => entry.id);

const high = report([alert('40018', '3')]);
const exception = { id: '40018', reason: 'False positive', expires: '2030-06-15' };

describe('zap gate', () => {
  it('blocks high risk only', () => {
    const result = run(
      report([alert('1', '0'), alert('2', '1'), alert('3', '2'), alert('4', '3')]),
    );

    assert.deepEqual(ids(result.blocked), ['4']);
    assert.equal(result.alerts.length, 4);
  });

  it('passes a site without alerts', () => {
    assert.deepEqual(run(report([])).blocked, []);
  });

  it('accepts an exception through its last day', () => {
    const result = run(high, [exception], '2030-06-15');

    assert.deepEqual(ids(result.excepted), ['40018']);
    assert.deepEqual(result.blocked, []);
  });

  it('blocks again after the exception expired', () => {
    const result = run(high, [exception], '2030-06-16');

    assert.deepEqual(ids(result.blocked), ['40018']);
    assert.equal(result.blocked[0].expired, '2030-06-15');
  });

  it('can limit an exception to one variant of a rule', () => {
    const both = report([alert('10055', '3', '10055-4'), alert('10055', '3', '10055-6')]);
    const result = run(both, [{ ...exception, id: '10055-4' }]);

    assert.deepEqual(ids(result.blocked), ['10055-6']);
  });

  for (const field of ['id', 'reason', 'expires']) {
    it(`rejects an exception without ${field}`, () => {
      const incomplete = { ...exception, [field]: undefined };

      assert.throws(() => run(report([]), [incomplete]), /An exception needs/);
    });
  }

  it('rejects an empty report', () => {
    for (const input of [undefined, {}, { site: [] }, { site: [{ '@name': TARGET }] }]) {
      assert.throws(() => run(input), /no results/);
    }
  });

  it('rejects a report about another address', () => {
    assert.throws(() => run(report([], 'http://example.com')), /no results/);
  });

  it('rejects a risk it does not know', () => {
    assert.throws(() => run(report([alert('1', '4')])), /Cannot read the risk/);
    assert.throws(() => run(report([alert('1', undefined)])), /Cannot read the risk/);
  });
});
