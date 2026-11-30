import { Link } from 'react-router';

export default function NotFound() {
  return (
    <>
      <h1>Không tìm thấy</h1>
      <p>
        <Link to="/">Về trang chủ</Link>
      </p>
    </>
  );
}
