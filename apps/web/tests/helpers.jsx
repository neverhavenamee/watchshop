import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import App from '../src/App.jsx';
import AuthProvider from '../src/auth/AuthProvider.jsx';

export const product = {
  id: 7,
  name: 'Test Diver',
  brand: 'Examplia',
  description: 'A watch that only exists in tests.',
  imageUrl: null,
  movement: 'AUTOMATIC',
  gender: 'UNISEX',
  waterResistanceM: 200,
  variants: [
    {
      id: 11,
      sku: 'EX-11',
      caseSizeMm: '40',
      strapMaterial: 'steel',
      strapColor: 'silver',
      price: '9000000',
      stock: 3,
    },
    {
      id: 12,
      sku: 'EX-12',
      caseSizeMm: '42',
      strapMaterial: 'rubber',
      strapColor: 'black',
      price: '10000000',
      stock: 25,
    },
    {
      id: 13,
      sku: 'EX-13',
      caseSizeMm: '42',
      strapMaterial: 'nylon',
      strapColor: 'green',
      price: '850000',
      stock: 0,
    },
  ],
};

export const customer = { id: 3, firstName: 'An', lastName: 'Thu', role: 'CUSTOMER' };

export const page = (items) => ({ items, page: 1, pageSize: 12, total: items.length });

export const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

// Replaces fetch with a table of answers keyed by "METHOD /path" without the query.
// An unexpected request fails the test instead of silently getting an empty answer.
export function fakeApi(routes) {
  const fetch = vi.fn(async (url, { method = 'GET' } = {}) => {
    const key = `${method} ${url.split('?')[0]}`;
    if (!routes[key]) {
      throw new Error(`Unexpected request: ${key}`);
    }
    return routes[key]();
  });
  vi.stubGlobal('fetch', fetch);

  return fetch;
}

export const loginRoute = (user = customer, token = 'token-for-tests') => ({
  'POST /api/auth/login': () => json(200, { token, user }),
});

export function renderApp(path = '/') {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

  return user;
}

export async function signIn(user) {
  await user.type(await screen.findByLabelText('Email'), 'an@example.test');
  await user.type(screen.getByLabelText('Mật khẩu'), 'not-a-real-password');
  await user.click(screen.getByRole('button', { name: 'Đăng nhập' }));
}
