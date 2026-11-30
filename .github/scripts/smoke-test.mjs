// Checks a freshly deployed shop from the outside, through the ingress, the way a
// visitor reaches it. Needs the demo catalog and creates two throwaway customers
// and one order, so only run it against a disposable environment.
//
// Usage: node .github/scripts/smoke-test.mjs <base url>
//
// SMOKE_WAIT_SECONDS changes how long to wait for the routes (default 120).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const base = process.argv[2]?.replace(/\/$/, '');
if (!base) {
  console.error('Usage: node .github/scripts/smoke-test.mjs <base url>');
  process.exit(2);
}
const waitSeconds = Number(process.env.SMOKE_WAIT_SECONDS ?? 120);

async function request(path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body) headers['content-type'] = 'application/json';

  const response = await fetch(base + path, {
    method,
    headers,
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await response.text();
  const isJson = response.headers.get('content-type')?.includes('application/json');

  return {
    status: response.status,
    headers: response.headers,
    text,
    // An unexpected empty answer should be reported by its status, not as bad JSON.
    json: isJson && text ? JSON.parse(text) : null,
  };
}

// Response bodies are left out of the message: some of them contain a token.
function expectStatus(response, status, what) {
  const reason = response.json?.error ? `: ${response.json.error}` : '';
  assert.equal(response.status, status, `${what} answered ${response.status}${reason}`);
  return response;
}

// Only this part is retried. Right after an installation the ingress controller can
// answer 503 for a few seconds. Several successes in a row are required, because
// one route can be ready before another.
async function waitForRoutes() {
  const deadline = Date.now() + waitSeconds * 1000;
  let successes = 0;
  let last = 'no answer';

  while (successes < 5) {
    try {
      const page = await request('/');
      const ready = await request('/api/health/ready');
      if (page.status === 200 && ready.status === 200) {
        successes += 1;
      } else {
        successes = 0;
        last = `/ answered ${page.status}, /api/health/ready answered ${ready.status}`;
      }
    } catch (error) {
      successes = 0;
      last = error.cause?.message ?? error.message;
    }
    if (successes < 5) {
      assert.ok(Date.now() < deadline, `Not ready after ${waitSeconds}s (${last})`);
      await sleep(1000);
    }
  }
}

const state = {};

function newCustomer() {
  return {
    email: `smoke-${randomBytes(8).toString('hex')}@example.com`,
    password: randomBytes(18).toString('base64url'),
    firstName: 'Smoke',
    lastName: 'Test',
  };
}

async function registerAndLogin() {
  const customer = newCustomer();
  const registered = expectStatus(
    await request('/api/auth/register', { method: 'POST', body: customer }),
    201,
    'Registration',
  );
  assert.equal(registered.json.user.role, 'CUSTOMER');
  assert.ok(!/passwordhash/i.test(registered.text), 'Registration returned the password hash');

  const session = expectStatus(
    await request('/api/auth/login', {
      method: 'POST',
      body: { email: customer.email, password: customer.password },
    }),
    200,
    'Login',
  );
  assert.ok(!/passwordhash/i.test(session.text), 'Login returned the password hash');
  return { ...customer, token: session.json.token };
}

async function variantOf(productId, variantId) {
  const response = expectStatus(await request(`/api/products/${productId}`), 200, 'The product');
  return response.json.product.variants.find((variant) => variant.id === variantId);
}

const checks = [
  [
    'the web page is served with its security policy',
    async () => {
      const page = expectStatus(await request('/'), 200, 'The web page');
      assert.match(page.text, /<div id="root">/);
      assert.ok(page.headers.get('content-security-policy'), 'No Content-Security-Policy header');
    },
  ],
  [
    'the catalog has watches in stock',
    async () => {
      const catalog = expectStatus(await request('/api/products'), 200, 'The catalog');
      for (const product of catalog.json.items) {
        const variant = product.variants.find((item) => item.stock > 0);
        if (variant) {
          state.productId = product.id;
          state.variant = variant;
          return;
        }
      }
      assert.fail('No watch in stock; was the demo catalog seeded?');
    },
  ],
  [
    'orders need a token',
    async () => {
      expectStatus(await request('/api/orders'), 401, 'Orders without a token');
    },
  ],
  [
    'nobody can register as an administrator',
    async () => {
      expectStatus(
        await request('/api/auth/register', {
          method: 'POST',
          body: { ...newCustomer(), role: 'ADMIN' },
        }),
        400,
        'Registration with a role',
      );
    },
  ],
  [
    'a customer can register and log in',
    async () => {
      state.customer = await registerAndLogin();
      const me = expectStatus(
        await request('/api/auth/me', { token: state.customer.token }),
        200,
        '/api/auth/me',
      );
      assert.equal(me.json.user.email, state.customer.email);
    },
  ],
  [
    'a wrong password is rejected',
    async () => {
      expectStatus(
        await request('/api/auth/login', {
          method: 'POST',
          body: { email: state.customer.email, password: 'not-the-password' },
        }),
        401,
        'Login with a wrong password',
      );
    },
  ],
  [
    'a customer cannot change the catalog',
    async () => {
      expectStatus(
        await request(`/api/products/${state.productId}`, {
          method: 'DELETE',
          token: state.customer.token,
        }),
        403,
        'Deleting a product as a customer',
      );
    },
  ],
  [
    'an order uses the server price and reduces the stock',
    async () => {
      const created = expectStatus(
        await request('/api/orders', {
          method: 'POST',
          token: state.customer.token,
          body: { items: [{ variantId: state.variant.id, quantity: 1 }] },
        }),
        201,
        'Ordering',
      );
      state.orderId = created.json.order.id;
      assert.equal(Number(created.json.order.totalPrice), Number(state.variant.price));

      const after = await variantOf(state.productId, state.variant.id);
      assert.equal(after.stock, state.variant.stock - 1, 'The stock did not go down by one');

      expectStatus(
        await request(`/api/orders/${state.orderId}`, { token: state.customer.token }),
        200,
        'Reading the own order',
      );
    },
  ],
  [
    "another customer cannot read someone else's order",
    async () => {
      const other = await registerAndLogin();
      expectStatus(
        await request(`/api/orders/${state.orderId}`, { token: other.token }),
        404,
        "Reading another customer's order",
      );
    },
  ],
];

// The checks build on each other, so the first failure ends the run.
for (const [name, check] of [['the routes become ready', waitForRoutes], ...checks]) {
  try {
    await check();
    console.log(`ok   ${name}`);
  } catch (error) {
    console.log(`FAIL ${name}`);
    console.error(`::error::Smoke test failed (${name}): ${error.message}`);
    process.exit(1);
  }
}
console.log(`All ${checks.length + 1} smoke checks passed`);
