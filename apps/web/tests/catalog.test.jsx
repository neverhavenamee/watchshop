import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fakeApi, json, page, product, renderApp } from './helpers.jsx';

const calledUrl = (fetch, index = 0) => new URL(fetch.mock.calls[index][0], 'http://test.invalid');

describe('product list', () => {
  it('shows each product with its lowest price', async () => {
    fakeApi({ 'GET /api/products': () => json(200, page([product])) });

    renderApp('/');

    expect(await screen.findByRole('link', { name: 'Test Diver' })).toHaveAttribute(
      'href',
      '/products/7',
    );
    // 850.000 is lowest as a number, but highest when compared as text.
    expect(screen.getByText(/^Từ/)).toHaveTextContent('850.000');
  });

  it('calls a relative path and passes on only the filters the API accepts', async () => {
    const fetch = fakeApi({ 'GET /api/products': () => json(200, page([])) });

    renderApp('/?search=diver&gender=MEN&utm_source=mail&pageSize=1000&page=-4');

    expect(await screen.findByText('Không có sản phẩm phù hợp.')).toBeInTheDocument();
    expect(fetch.mock.calls[0][0]).toMatch(/^\/api\/products\?/);
    expect(Object.fromEntries(calledUrl(fetch).searchParams)).toEqual({
      search: 'diver',
      gender: 'MEN',
      page: '1',
      pageSize: '12',
    });
  });

  it('applies the filters chosen in the form', async () => {
    const fetch = fakeApi({ 'GET /api/products': () => json(200, page([])) });
    const user = renderApp('/?page=3');

    await user.type(screen.getByLabelText('Tìm kiếm'), '  slim ');
    await user.selectOptions(screen.getByLabelText('Bộ máy'), 'QUARTZ');
    await user.click(screen.getByRole('button', { name: 'Lọc' }));

    await screen.findByText('Không có sản phẩm phù hợp.');
    expect(Object.fromEntries(calledUrl(fetch, fetch.mock.calls.length - 1).searchParams)).toEqual({
      search: 'slim',
      movement: 'QUARTZ',
      page: '1',
      pageSize: '12',
    });
  });

  it('reports a failure, including an answer that is not JSON', async () => {
    fakeApi({ 'GET /api/products': () => new Response('<h1>Bad gateway</h1>', { status: 502 }) });

    renderApp('/');

    expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được danh sách');
  });
});

describe('product detail', () => {
  it('shows the variants and marks one that is sold out', async () => {
    fakeApi({ 'GET /api/products/7': () => json(200, { product }) });

    renderApp('/products/7');

    expect(await screen.findByRole('heading', { name: 'Test Diver' })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /EX-13/ })).toHaveTextContent('Hết hàng');
    expect(screen.getByRole('link', { name: 'Đăng nhập để đặt hàng' })).toBeInTheDocument();
  });

  it('shows markup from the API as plain text', async () => {
    const description = '<img src=x onerror="alert(1)">';
    fakeApi({
      'GET /api/products/7': () => json(200, { product: { ...product, description } }),
    });

    renderApp('/products/7');

    expect(await screen.findByText(description)).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows a not found page for a missing product', async () => {
    fakeApi({ 'GET /api/products/99': () => json(404, { error: 'Product not found' }) });

    renderApp('/products/99');

    expect(await screen.findByRole('heading', { name: 'Không tìm thấy' })).toBeInTheDocument();
  });

  it.each(['..%2Forders', '7%3Fsearch=1', 'abc'])(
    'does not call the API for the id %s',
    (productId) => {
      const fetch = fakeApi({});

      renderApp(`/products/${productId}`);

      expect(screen.getByRole('heading', { name: 'Không tìm thấy' })).toBeInTheDocument();
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
