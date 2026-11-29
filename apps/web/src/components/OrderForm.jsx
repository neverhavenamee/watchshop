import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth/auth-context.js';
import { formatPrice } from '../lib/format.js';
import { ErrorMessage } from './Status.jsx';

// The same limit as the API, which is what actually enforces it.
const MAX_QUANTITY = 10;

function orderErrorMessage(status) {
  if (status === 409) {
    return 'Không đủ hàng trong kho. Tải lại trang để xem số lượng còn lại.';
  }
  if (status === 404) {
    return 'Phiên bản này không còn được bán.';
  }
  if (status >= 400 && status < 500) {
    return 'Không đặt được hàng với thông tin này.';
  }
  // No answer or a server error: the order may or may not have been saved, and
  // sending it again could create a second one.
  return 'Chưa rõ đơn đã được tạo hay chưa. Hãy kiểm tra mục Đơn hàng trước khi đặt lại.';
}

export default function OrderForm({ variants }) {
  const { user, request } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const available = variants.filter((variant) => variant.stock > 0);
  const [variantId, setVariantId] = useState(available[0]?.id);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  if (available.length === 0) {
    return <p>Hiện đã hết hàng.</p>;
  }
  if (!user) {
    return (
      <p>
        <Link to="/login" state={{ from: location.pathname }}>
          Đăng nhập để đặt hàng
        </Link>
      </p>
    );
  }

  const selected = available.find((variant) => variant.id === variantId) ?? available[0];

  async function submit(event) {
    event.preventDefault();
    const quantity = Number(new FormData(event.currentTarget).get('quantity'));
    setError(null);
    // Disabling the button stops a double click from ordering twice.
    setPending(true);

    try {
      // No price is sent: the server calculates what the order costs.
      const { order } = await request('/orders', {
        method: 'POST',
        body: { items: [{ variantId: selected.id, quantity }] },
      });
      navigate('/orders', { state: { createdId: order.id } });
    } catch (failure) {
      setError(orderErrorMessage(failure.status));
      setPending(false);
    }
  }

  return (
    <>
      <h2>Đặt hàng</h2>
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <form className="filters" onSubmit={submit}>
        <label>
          Phiên bản
          <select value={selected.id} onChange={(e) => setVariantId(Number(e.target.value))}>
            {available.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.sku} — {formatPrice(variant.price)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Số lượng
          <input
            name="quantity"
            type="number"
            min={1}
            max={Math.min(MAX_QUANTITY, selected.stock)}
            defaultValue={1}
            required
          />
        </label>
        <button type="submit" disabled={pending}>
          {pending ? 'Đang đặt…' : 'Đặt hàng'}
        </button>
      </form>
    </>
  );
}
