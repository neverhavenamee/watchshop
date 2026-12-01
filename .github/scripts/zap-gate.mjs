// Fails for every High risk alert in a ZAP JSON report, unless it has a written
// exception that has not expired. Lower risks are listed but do not block. See
// docs/security-policy.md.
//
// Usage: node zap-gate.mjs <report.json> <scanned site> <exceptions.json>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// ZAP risk codes.
const RISKS = { 0: 'Informational', 1: 'Low', 2: 'Medium', 3: 'High' };

function checkException(entry) {
  const { id, reason, expires } = entry;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(expires ?? '') && !Number.isNaN(Date.parse(expires));

  if (!/^\d+(-\d+)?$/.test(id ?? '') || !reason?.trim() || !validDate) {
    throw new Error(
      `An exception needs "id" (ZAP alert id), "reason" and "expires" (YYYY-MM-DD): ${JSON.stringify(entry)}`,
    );
  }
}

export function evaluate(report, target, exceptions, today) {
  // A report about nothing, or about another address, must never read as a pass.
  const sites = Array.isArray(report?.site) ? report.site : [];
  const site = sites.find((entry) => entry['@name'] === target);
  if (!Array.isArray(site?.alerts)) {
    throw new Error(`The ZAP report has no results for ${target}`);
  }
  exceptions.forEach(checkException);

  const alerts = site.alerts.map((alert) => {
    const risk = RISKS[alert.riskcode];
    // An unknown value could be a High one that this script no longer recognizes.
    if (!risk || !alert.pluginid) {
      throw new Error(`Cannot read the risk of an alert: ${alert.name ?? 'unnamed'}`);
    }
    // alertRef tells apart the variants of one rule, such as 10055-4.
    return {
      id: String(alert.alertRef ?? alert.pluginid),
      pluginId: String(alert.pluginid),
      risk,
      name: alert.name,
      count: Number(alert.count),
      example: alert.instances?.[0]?.uri ?? '',
    };
  });

  const blocked = [];
  const excepted = [];
  for (const alert of alerts.filter((entry) => entry.risk === 'High')) {
    const exception = exceptions.find((e) => e.id === alert.id || e.id === alert.pluginId);

    // An exception is valid through the day it names.
    if (exception && today <= exception.expires) {
      excepted.push({ ...alert, reason: exception.reason, expires: exception.expires });
    } else {
      blocked.push({ ...alert, expired: exception?.expires });
    }
  }

  return { alerts, blocked, excepted };
}

function main([reportFile, target, exceptionsFile]) {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const { alerts, blocked, excepted } = evaluate(
    read(reportFile),
    target,
    read(exceptionsFile),
    today,
  );

  for (const a of alerts) {
    console.log(`${a.risk.padEnd(13)} ${a.id.padEnd(8)} ${a.name} (x${a.count}) ${a.example}`);
  }
  for (const a of alerts.filter((entry) => entry.risk === 'Medium')) {
    console.log(`::warning::ZAP Medium ${a.id}: ${a.name}`);
  }
  for (const a of excepted) {
    console.log(`::warning::ZAP ${a.id} is excepted until ${a.expires}: ${a.reason}`);
  }
  for (const a of blocked) {
    const expired = a.expired ? ` (exception expired on ${a.expired})` : '';
    console.log(`::error::ZAP High ${a.id}: ${a.name} at ${a.example}${expired}`);
  }
  console.log(`${blocked.length} blocking, ${excepted.length} excepted, ${alerts.length} alerts`);

  return blocked.length === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.log(`::error::${error.message}`);
    process.exitCode = 2;
  }
}
