import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/index.js';

describe('loadConfig', () => {
  it('applies defaults to optional variables', () => {
    expect(loadConfig({ NODE_ENV: 'test' })).toEqual({
      nodeEnv: 'test',
      port: 3000,
      logLevel: 'info',
    });
  });

  it('converts PORT to a number', () => {
    expect(loadConfig({ NODE_ENV: 'test', PORT: '8080' }).port).toBe(8080);
  });

  it.each([
    ['NODE_ENV is missing', {}, 'NODE_ENV'],
    ['NODE_ENV is unknown', { NODE_ENV: 'staging' }, 'NODE_ENV'],
    ['PORT is not a number', { NODE_ENV: 'test', PORT: 'abc' }, 'PORT'],
    ['PORT is out of range', { NODE_ENV: 'test', PORT: '70000' }, 'PORT'],
    ['LOG_LEVEL is unknown', { NODE_ENV: 'test', LOG_LEVEL: 'loud' }, 'LOG_LEVEL'],
  ])('rejects the environment when %s', (_case, env, variable) => {
    expect(() => loadConfig(env)).toThrow(variable);
  });

  it('does not print rejected values', () => {
    expect(() => loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'private-value' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('private-value') }),
    );
  });
});

describe('server startup', () => {
  it('exits with an error when the configuration is invalid', () => {
    const serverPath = fileURLToPath(new URL('../src/server.js', import.meta.url));
    const env = { ...process.env };
    delete env.NODE_ENV;

    const result = spawnSync(process.execPath, [serverPath], {
      env,
      encoding: 'utf8',
      timeout: 5000,
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Invalid configuration');
  });
});
