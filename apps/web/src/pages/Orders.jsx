import { Navigate, useLocation, useSearchParams } from 'react-router';
import { useAuth } from '../auth/auth-context.js';
import { ErrorMessage, Loading } from '../components/Status.jsx';
import { formatPrice, statusLabels } from '../lib/format.js';
import { useApi } from '../lib/use-api.js';

const PAGE_SIZE = 10;

export default function Orders() {
  const { user } = useAuth();

  // This only decides what to show. The API checks the token on every request.
  if (!user) {
    return <Navigate to="/login" replace state={{ from: '/orders' }} />;
  }

  return <OrderList isAdmin={user.role === 'ADMIN'} />;
}

function OrderList({ isAdmin }) {
  const { request } = useAuth();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const { data, error, loading } = useApi(`/orders?page=${page}&pageSize=${PAGE_SIZE}`, request);
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <h1>{isAdmin ? 'Tất cả đơn hàng' : 'Đơn hàng của bạn'}</h1>
      {state?.createdId && <p role="status">Đặt hàng thành công: đơn #{state.createdId}.</p>}

      {loading && <Loading />}
      {error && <ErrorMessage>Không tải được đơn hàng.</ErrorMessage>}
      {data && data.items.length === 0 && <p>Chưa có đơn hàng nào.</p>}

      {data && data.items.length > 0 && (
        <>
          <ul className="orders">
            {data.items.map((order) => (
              <li key={order.id}>
                <h2>
                  Đơn #{order.id} — {statusLabels[order.status]}
                </h2>
                <p>
                  {new Date(order.createdAt).toLocaleString('vi-VN')}
                  {isAdmin && ` · Khách hàng #${order.userId}`}
                </p>
                <ul>
                  {order.items.map((item) => (
                    <li key={item.variantId}>
                      {item.variant.product.brand} {item.variant.product.name} ({item.variant.sku}):{' '}
                      {item.quantity} × {formatPrice(item.unitPrice)}
                    </li>
                  ))}
                </ul>
                <p>
                  <strong>Tổng: {formatPrice(order.totalPrice)}</strong>
                </p>
              </li>
            ))}
          </ul>

          <nav className="pagination" aria-label="Phân trang">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setParams({ page: String(page - 1) })}
            >
              Trang trước
            </button>
            <span>
              Trang {page} / {lastPage}
            </span>
            <button
              type="button"
              disabled={page >= lastPage}
              onClick={() => setParams({ page: String(page + 1) })}
            >
              Trang sau
            </button>
          </nav>
        </>
      )}
    </>
  );
}
