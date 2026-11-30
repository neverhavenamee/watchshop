// Vitest finds no tests on Windows when the working directory has a lowercase drive
// letter (d:\ instead of D:\), as some terminals do. Normalize it before starting.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const upperDrive = (path) => path.replace(/^[a-z]:/, (drive) => drive.toUpperCase());

const require = createRequire(import.meta.url);
const vitestPackage = require.resolve('vitest/package.json');
const vitestBin = upperDrive(join(dirname(vitestPackage), 'vitest.mjs'));

const result = spawnSync(process.execPath, [vitestBin, 'run', ...process.argv.slice(2)], {
  cwd: upperDrive(process.cwd()),
  stdio: 'inherit',
});

process.exit(result.status ?? 1);
