import { z } from 'zod';

// A comma separated list of exact origins such as https://shop.example.com.
// A wildcard is rejected because it would allow every website.
const originList = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .pipe(
    z.array(
      z
        .string()
        .refine(
          (origin) => URL.canParse(origin) && new URL(origin).origin === origin,
          'must be an origin like https://shop.example.com',
        ),
    ),
  );

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // 32 characters is the minimum for an HS256 key to resist guessing.
  JWT_SECRET: z.string().min(32),
  JWT_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
  AUTH_RATE_LIMIT: z.coerce.number().int().min(1).max(1000).default(10),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  CORS_ORIGINS: originList,
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

// Takes the environment as an argument so tests do not depend on process.env.
export function loadConfig(env) {
  const result = schema.safeParse(env);

  if (!result.success) {
    // The message names the invalid variables without printing their values.
    throw new Error(`Invalid configuration:\n${z.prettifyError(result.error)}`);
  }

  return Object.freeze({
    nodeEnv: result.data.NODE_ENV,
    port: result.data.PORT,
    databaseUrl: result.data.DATABASE_URL,
    logLevel: result.data.LOG_LEVEL,
    jwtSecret: result.data.JWT_SECRET,
    jwtTtlSeconds: result.data.JWT_TTL_SECONDS,
    authRateLimit: result.data.AUTH_RATE_LIMIT,
    trustProxy: result.data.TRUST_PROXY,
    corsOrigins: result.data.CORS_ORIGINS,
  });
}
