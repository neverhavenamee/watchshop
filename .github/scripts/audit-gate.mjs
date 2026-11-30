// Fails the build for every HIGH or CRITICAL advisory in an "npm audit --json" report,
// unless it has a written exception that has not expired. See
// docs/security-policy.md.
//
// npm's "fixAvailable" is shown but does not decide anything: it is false when a
// patched version exists and a parent package only holds this one back.
//
// Usage: node audit-gate.mjs <report.json> <exceptions.json> <project directory>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BLOCKING = new Set(['high', 'critical']);

function checkException(entry) {
  const { id, project, reason, expires } = entry;
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(expires ?? '') && !Number.isNaN(Date.parse(expires));

  if (!/^GHSA(-[0-9a-z]{4}){3}$/.test(id ?? '') || !project || !reason?.trim() || !validDate) {
    throw new Error(
      `An exception needs "id" (GHSA-…), "project", "reason" and "expires" (YYYY-MM-DD): ${JSON.stringify(entry)}`,
    );
  }
}

export function evaluate(report, exceptions, project, today) {
  // "No result" must never read as "no problem". When the registry cannot be
  // reached, npm prints JSON with an error and without these fields.
  const counts = report?.metadata?.vulnerabilities;
  if (report?.auditReportVersion !== 2 || !counts || !report.vulnerabilities || report.error) {
    throw new Error(`npm audit did not produce a report: ${report?.message ?? 'unknown format'}`);
  }
  exceptions.forEach(checkException);

  // One advisory can appear under several packages. "via" entries that are plain
  // names only point at another package in the same report.
  const advisories = new Map();
  for (const [name, entry] of Object.entries(report.vulnerabilities)) {
    for (const via of entry.via) {
      if (typeof via === 'object' && BLOCKING.has(via.severity)) {
        const id = via.url.split('/').pop();
        advisories.set(id, {
          id,
          package: name,
          severity: via.severity,
          title: via.title,
          fixAvailable: Boolean(entry.fixAvailable),
        });
      }
    }
  }

  // If npm counts serious problems but none could be read, the format has changed.
  if (counts.high + counts.critical > 0 && advisories.size === 0) {
    throw new Error('The report counts high or critical problems that could not be read');
  }

  const blocked = [];
  const excepted = [];
  for (const advisory of advisories.values()) {
    const exception = exceptions.find((e) => e.id === advisory.id && e.project === project);

    // An exception is valid through the day it names.
    if (exception && today <= exception.expires) {
      excepted.push({ ...advisory, ...exception });
    } else {
      blocked.push({ ...advisory, expired: exception?.expires });
    }
  }

  return { blocked, excepted };
}

function main([reportFile, exceptionsFile, project]) {
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const { blocked, excepted } = evaluate(read(reportFile), read(exceptionsFile), project, today);

  for (const a of excepted) {
    console.log(`::warning::${a.id} ${a.package} is excepted until ${a.expires}: ${a.reason}`);
  }
  for (const a of blocked) {
    const fix = a.fixAvailable ? 'npm offers a fix' : 'npm offers no automatic fix';
    const expired = a.expired ? `, exception expired on ${a.expired}` : '';
    console.log(`::error::${a.severity} ${a.id} in ${a.package}: ${a.title} (${fix}${expired})`);
  }
  console.log(`${project}: ${blocked.length} blocking, ${excepted.length} excepted`);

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
