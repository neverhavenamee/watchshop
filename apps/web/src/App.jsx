import { Link, Route, Routes } from 'react-router';
import { useAuth } from './auth/auth-context.js';
import Login from './pages/Login.jsx';
import NotFound from './pages/NotFound.jsx';
import Orders from './pages/Orders.jsx';
import ProductDetail from './pages/ProductDetail.jsx';
import ProductList from './pages/ProductList.jsx';

// The router and the auth provider are added by the caller, so tests can use an
// in-memory router.
export default function App() {
  const { user, logout } = useAuth();

  return (
    <>
      <header>
        <Link to="/" className="brand">
          Watchshop
        </Link>
        {user ? (
          <>
            <Link to="/orders">Đơn hàng</Link>
            <span>
              {user.firstName} {user.lastName}
            </span>
            <button type="button" onClick={logout}>
              Đăng xuất
            </button>
          </>
        ) : (
          <Link to="/login">Đăng nhập</Link>
        )}
      </header>
      <main>
        <Routes>
          <Route path="/" element={<ProductList />} />
          <Route path="/products/:productId" element={<ProductDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}
