import { Link, Route, Routes } from 'react-router';
import NotFound from './pages/NotFound.jsx';
import ProductDetail from './pages/ProductDetail.jsx';
import ProductList from './pages/ProductList.jsx';

// The router itself is added by the caller, so tests can use an in-memory one.
export default function App() {
  return (
    <>
      <header>
        <Link to="/" className="brand">
          Watchshop
        </Link>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<ProductList />} />
          <Route path="/products/:productId" element={<ProductDetail />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}
