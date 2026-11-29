import { readFileSync } from 'node:fs';
import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { createApp } from '../src/app.js';
import { createLogger } from '../src/lib/logger.js';
import { createAuthRouter } from '../src/routes/auth.js';
import { createHealthRouter } from '../src/routes/health.js';
import { createOrdersRouter } from '../src/routes/orders.js';
import { createProductsRouter } from '../src/routes/products.js';

const text = readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8');
const spec = parse(text);

const methods = ['get', 'post', 'put', 'patch', 'delete'];
const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  methods
    .filter((method) => item[method])
    .map((method) => ({
      name: `${method.toUpperCase()} ${path}`,
      method,
      path,
      secured: Boolean(item[method].security ?? spec.security),
    })),
);

// The routes the code really has, read from each router.
function implementedRoutes() {
  const deps = { db: {}, tokens: {}, rateLimit: 10 };
  const routers = {
    '/api/health': createHealthRouter(deps),
    '/api/auth': createAuthRouter(deps),
    '/api/products': createProductsRouter(deps),
    '/api/orders': createOrdersRouter(deps),
  };

  return Object.entries(routers).flatMap(([prefix, router]) =>
    router.stack
      .filter((layer) => layer.route)
      .flatMap(({ route }) => {
        const path = `${prefix}${route.path === '/' ? '' : route.path}`;
        return Object.keys(route.methods).map(
          (method) => `${method.toUpperCase()} ${path.replace(/:(\w+)/g, '{$1}')}`,
        );
      }),
  );
}

describe('openapi.yaml', () => {
  it('is a valid OpenAPI document', async () => {
    // validate() changes the object it is given, so it gets its own copy.
    await expect(SwaggerParser.validate(parse(text))).resolves.toBeDefined();
  });

  it('documents exactly the routes that exist', () => {
    expect(operations.map(({ name }) => name).sort()).toEqual(implementedRoutes().sort());
  });

  it.each(operations)(
    '$name matches its documented authentication',
    async ({ method, path, secured }) => {
      const db = {
        $queryRaw: async () => [],
        user: { findUnique: async () => null },
        product: { findMany: async () => [], count: async () => 0, findUnique: async () => null },
      };
      const app = createApp({ logger: createLogger({ level: 'silent' }), db });

      // Sent without a token and without a body.
      const response = await request(app)[method](path.replace(/\{\w+\}/g, '1'));

      if (secured) {
        expect(response.status).toBe(401);
      } else {
        expect([401, 403, 500]).not.toContain(response.status);
      }
    },
  );
});
