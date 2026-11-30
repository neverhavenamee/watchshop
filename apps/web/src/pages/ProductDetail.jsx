import { Link, useParams } from 'react-router';
import OrderForm from '../components/OrderForm.jsx';
import { ErrorMessage, Loading } from '../components/Status.jsx';
import { formatPrice, genderLabels, movementLabels } from '../lib/format.js';
import { useApi } from '../lib/use-api.js';
import NotFound from './NotFound.jsx';

export default function ProductDetail() {
  const { productId } = useParams();

  // The id becomes part of an API path. Allowing only digits stops an address such
  // as "..%2Forders" from making the app call a different endpoint.
  if (!/^\d+$/.test(productId)) {
    return <NotFound />;
  }

  return <Product id={productId} />;
}

function Product({ id }) {
  const { data, error, loading } = useApi(`/products/${id}`);

  if (loading) {
    return <Loading />;
  }
  if (error?.status === 404) {
    return <NotFound />;
  }
  if (error) {
    return <ErrorMessage>Không tải được sản phẩm.</ErrorMessage>;
  }

  const { product } = data;

  return (
    <article>
      <p>
        <Link to="/">← Tất cả đồng hồ</Link>
      </p>
      <h1>{product.name}</h1>
      <p>{product.brand}</p>
      {product.imageUrl && (
        // The image is on another site, which does not need to know the page address.
        <img src={product.imageUrl} alt={product.name} referrerPolicy="no-referrer" />
      )}
      {product.description && <p>{product.description}</p>}
      <dl>
        <dt>Bộ máy</dt>
        <dd>{movementLabels[product.movement]}</dd>
        <dt>Dành cho</dt>
        <dd>{genderLabels[product.gender]}</dd>
        <dt>Chống nước</dt>
        <dd>{product.waterResistanceM} m</dd>
      </dl>

      <h2>Phiên bản</h2>
      {product.variants.length === 0 ? (
        <p>Sản phẩm chưa mở bán.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Mã</th>
                <th>Cỡ mặt</th>
                <th>Dây</th>
                <th>Giá</th>
                <th>Còn lại</th>
              </tr>
            </thead>
            <tbody>
              {product.variants.map((variant) => (
                <tr key={variant.id}>
                  <td>{variant.sku}</td>
                  <td>{Number(variant.caseSizeMm)} mm</td>
                  <td>
                    {variant.strapMaterial}, {variant.strapColor}
                  </td>
                  <td>{formatPrice(variant.price)}</td>
                  <td>{variant.stock > 0 ? variant.stock : 'Hết hàng'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {product.variants.length > 0 && <OrderForm variants={product.variants} />}
    </article>
  );
}
