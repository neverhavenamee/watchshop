import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  customer,
  fakeApi,
  json,
  loginRoute,
  page,
  product,
  renderApp,
  signIn,
} from './helpers.jsx';

const order = {
  id: 41,
  userId: customer.id,
  status: 'PENDING',
  totalPrice: '18000000',
  createdAt: '2026-01-02T03:04:05.000Z',
  items: [
    {
      variantId: 11,
      quantity: 2,
      unitPrice: '9000000',
      variant: { sku: 'EX-11', product: { id: 7, name: 'Test Diver', brand: 'Examplia' } },
    },
  ],
};

const routes = (extra) => ({
  'GET /api/products/7': () => json(200, { product }),
  ...loginRoute(),
  ...extra,
});

// Signs in from the product page, which also covers returning to it.
async function openOrderForm(extra) {
  const fetch = fakeApi(routes(extra));
  const user = renderApp('/products/7');
  await user.click(await screen.findByRole('link', { name: 'Đăng nhập để đặt hàng' }));
  await signIn(user);
  await screen.findByRole('button', { name: 'Đặt hàng' });

  return { fetch, user };
}

const orderRequests = (fetch) =>
  fetch.mock.calls.filter(([url, options]) => url === '/api/orders' && options.method === 'POST');

describe('signing in', () => {
  it('shows a message for wrong credentials and stays on the form', async () => {
    fakeApi({ 'POST /api/auth/login': () => json(401, { error: 'Invalid email or password' }) });
    const user = renderApp('/login');

    await signIn(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('Email hoặc mật khẩu không đúng');
    expect(screen.getByRole('button', { name: 'Đăng nhập' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Đăng xuất' })).not.toBeInTheDocument();
  });

  it('explains when there were too many attempts', async () => {
    fakeApi({ 'POST /api/auth/login': () => json(429, { error: 'Too many requests' }) });
    const user = renderApp('/login');

    await signIn(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('quá nhiều lần');
  });

  it('never writes the token to browser storage or cookies', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');

    await openOrderForm();

    expect(setItem).not.toHaveBeenCalled();
    expect(document.cookie).toBe('');
    setItem.mockRestore();
  });
});

describe('ordering', () => {
  it('offers only variants in stock and limits the quantity', async () => {
    const { user } = await openOrderForm();
    const quantity = screen.getByLabelText('Số lượng');

    expect(screen.getAllByRole('option').map((option) => option.value)).toEqual(['11', '12']);
    expect(quantity).toHaveAttribute('max', '3');

    await user.selectOptions(screen.getByLabelText('Phiên bản'), '12');
    expect(quantity).toHaveAttribute('max', '10');
  });

  it('sends the token and the items but no price, then shows the order', async () => {
    const { fetch, user } = await openOrderForm({
      'POST /api/orders': () => json(201, { order }),
      'GET /api/orders': () => json(200, page([order])),
    });

    await user.clear(screen.getByLabelText('Số lượng'));
    await user.type(screen.getByLabelText('Số lượng'), '2');
    await user.click(screen.getByRole('button', { name: 'Đặt hàng' }));

    expect(await screen.findByText(/Đặt hàng thành công: đơn #41/)).toBeInTheDocument();
    expect(await screen.findByText(/^Tổng:/)).toHaveTextContent('18.000.000');

    const [[, options]] = orderRequests(fetch);
    expect(options.headers.Authorization).toBe('Bearer token-for-tests');
    expect(JSON.parse(options.body)).toEqual({ items: [{ variantId: 11, quantity: 2 }] });
  });

  it('sends one order when the button is clicked twice', async () => {
    const { fetch, user } = await openOrderForm({
      // Never answers, so the first order is still in progress at the second click.
      'POST /api/orders': () => new Promise(() => {}),
    });
    const button = screen.getByRole('button', { name: 'Đặt hàng' });

    await user.dblClick(button);

    expect(button).toBeDisabled();
    expect(orderRequests(fetch)).toHaveLength(1);
  });

  it.each([
    ['stock ran out', () => json(409, { error: 'Insufficient stock' }), 'Không đủ hàng'],
    ['the server failed', () => json(500, { error: 'Internal server error' }), 'Chưa rõ đơn'],
    [
      'the connection dropped',
      () => Promise.reject(new TypeError('Failed to fetch')),
      'Chưa rõ đơn',
    ],
  ])('explains when %s', async (_case, answer, message) => {
    const { user } = await openOrderForm({ 'POST /api/orders': answer });

    await user.click(screen.getByRole('button', { name: 'Đặt hàng' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Đặt hàng' })).toBeEnabled();
  });
});

describe('sessions', () => {
  it('asks for a login before showing orders, then returns to them', async () => {
    const fetch = fakeApi({ ...loginRoute(), 'GET /api/orders': () => json(200, page([])) });
    const user = renderApp('/orders');

    expect(fetch).not.toHaveBeenCalled();
    await signIn(user);

    expect(await screen.findByText('Chưa có đơn hàng nào.')).toBeInTheDocument();
  });

  it('signs out with an explanation when the API rejects the token', async () => {
    fakeApi(
      routes({
        'GET /api/orders': () => json(401, { error: 'Authentication required' }),
      }),
    );
    const user = renderApp('/login');
    await signIn(user);

    await user.click(await screen.findByRole('link', { name: 'Đơn hàng' }));

    expect(await screen.findByText(/Phiên đăng nhập đã hết hạn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Đăng xuất' })).not.toBeInTheDocument();
  });

  it('forgets the user after signing out', async () => {
    const { user } = await openOrderForm();

    await user.click(screen.getByRole('button', { name: 'Đăng xuất' }));

    await waitFor(() =>
      expect(screen.getByRole('link', { name: 'Đăng nhập để đặt hàng' })).toBeInTheDocument(),
    );
    expect(screen.queryByRole('link', { name: 'Đơn hàng' })).not.toBeInTheDocument();
  });
});
