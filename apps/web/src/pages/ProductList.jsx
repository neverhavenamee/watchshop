import { Link, useSearchParams } from 'react-router';
import { ErrorMessage, Loading } from '../components/Status.jsx';
import { formatPrice, genderLabels, movementLabels } from '../lib/format.js';
import { useApi } from '../lib/use-api.js';

const PAGE_SIZE = 12;
// The API rejects unknown query parameters, so only these are passed on.
const filterNames = ['search', 'movement', 'gender'];

function readFilters(params) {
  return Object.fromEntries(
    filterNames.map((name) => [name, params.get(name)?.trim()]).filter(([, value]) => value),
  );
}

const lowestPrice = (variants) => Math.min(...variants.map((variant) => Number(variant.price)));

export default function ProductList() {
  // The filters live in the address, so a result page can be reloaded or shared.
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const query = new URLSearchParams({ ...filters, page, pageSize: PAGE_SIZE });
  const { data, error, loading } = useApi(`/products?${query}`);

  function applyFilters(event) {
    event.preventDefault();
    // A new search starts again at the first page.
    setParams(readFilters(new URLSearchParams(new FormData(event.currentTarget))));
  }

  const goToPage = (target) => setParams({ ...filters, page: String(target) });
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <>
      <h1>Đồng hồ</h1>

      {/* The key resets the fields when the address changes, such as on "back". */}
      <form key={params.toString()} className="filters" role="search" onSubmit={applyFilters}>
        <label>
          Tìm kiếm
          <input name="search" type="search" maxLength={100} defaultValue={filters.search} />
        </label>
        <Select name="movement" label="Bộ máy" options={movementLabels} value={filters.movement} />
        <Select name="gender" label="Dành cho" options={genderLabels} value={filters.gender} />
        <button type="submit">Lọc</button>
      </form>

      {loading && <Loading />}
      {error && <ErrorMessage>Không tải được danh sách sản phẩm.</ErrorMessage>}
      {data && data.items.length === 0 && <p>Không có sản phẩm phù hợp.</p>}

      {data && data.items.length > 0 && (
        <>
          <ul className="cards">
            {data.items.map((product) => (
              <li key={product.id}>
                <h2>
                  <Link to={`/products/${product.id}`}>{product.name}</Link>
                </h2>
                <p>
                  {product.brand} · {movementLabels[product.movement]}
                </p>
                <p>
                  {product.variants.length > 0
                    ? `Từ ${formatPrice(lowestPrice(product.variants))}`
                    : 'Chưa mở bán'}
                </p>
              </li>
            ))}
          </ul>

          <nav className="pagination" aria-label="Phân trang">
            <button type="button" disabled={page <= 1} onClick={() => goToPage(page - 1)}>
              Trang trước
            </button>
            <span>
              Trang {page} / {lastPage}
            </span>
            <button type="button" disabled={page >= lastPage} onClick={() => goToPage(page + 1)}>
              Trang sau
            </button>
          </nav>
        </>
      )}
    </>
  );
}

function Select({ name, label, options, value = '' }) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={value}>
        <option value="">Tất cả</option>
        {Object.entries(options).map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
