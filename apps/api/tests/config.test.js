import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config/index.js';

const DATABASE_URL = 'postgresql://user:secret-password@127.0.0.1:5432/watchshop';
const JWT_SECRET = 'test-only-secret-that-is-long-enough-0123';
const validEnv = { NODE_ENV: 'test', DATABASE_URL, JWT_SECRET };

describe('loadConfig', () => {
  it('applies defaults to optional variables', () => {
    expect(loadConfig(validEnv)).toEqual({
      nodeEnv: 'test',
      port: 3000,
      databaseUrl: DATABASE_URL,
      logLevel: 'info',
      jwtSecret: JWT_SECRET,
      jwtTtlSeconds: 3600,
      authRateLimit: 10,
      trustProxy: 0,
      corsOrigins: [],
    });
  });

  it('converts PORT to a number', () => {
    expect(loadConfig({ ...validEnv, PORT: '8080' }).port).toBe(8080);
  });

  it('splits CORS_ORIGINS into a list', () => {
    const config = loadConfig({
      ...validEnv,
      CORS_ORIGINS: 'https://shop.example.test, http://localhost:5173',
    });

    expect(config.corsOrigins).toEqual(['https://shop.example.test', 'http://localhost:5173']);
  });

  it.each([
    ['NODE_ENV is missing', { NODE_ENV: undefined }, 'NODE_ENV'],
    ['NODE_ENV is unknown', { NODE_ENV: 'staging' }, 'NODE_ENV'],
    ['DATABASE_URL is missing', { DATABASE_URL: undefined }, 'DATABASE_URL'],
    ['DATABASE_URL is not PostgreSQL', { DATABASE_URL: 'mysql://localhost/db' }, 'DATABASE_URL'],
    ['JWT_SECRET is missing', { JWT_SECRET: undefined }, 'JWT_SECRET'],
    ['JWT_SECRET is too short', { JWT_SECRET: 'too-short' }, 'JWT_SECRET'],
    ['JWT_TTL_SECONDS is too long', { JWT_TTL_SECONDS: '999999' }, 'JWT_TTL_SECONDS'],
    ['CORS_ORIGINS is a wildcard', { CORS_ORIGINS: '*' }, 'CORS_ORIGINS'],
    ['CORS_ORIGINS has a path', { CORS_ORIGINS: 'https://a.example.test/shop' }, 'CORS_ORIGINS'],
    ['TRUST_PROXY is not a count', { TRUST_PROXY: 'true' }, 'TRUST_PROXY'],
    ['AUTH_RATE_LIMIT is zero', { AUTH_RATE_LIMIT: '0' }, 'AUTH_RATE_LIMIT'],
    ['PORT is not a number', { PORT: 'abc' }, 'PORT'],
    ['PORT is out of range', { PORT: '70000' }, 'PORT'],
    ['LOG_LEVEL is unknown', { LOG_LEVEL: 'loud' }, 'LOG_LEVEL'],
  ])('rejects the environment when %s', (_case, overrides, variable) => {
    expect(() => loadConfig({ ...validEnv, ...overrides })).toThrow(variable);
  });

  it.each([
    ['LOG_LEVEL', 'private-value'],
    ['JWT_SECRET', 'private-value'],
    ['DATABASE_URL', 'mysql://user:private-value@localhost/db'],
  ])('does not print a rejected %s value', (variable, value) => {
    expect(() => loadConfig({ ...validEnv, [variable]: value })).toThrow(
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
