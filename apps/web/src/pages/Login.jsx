import { useState } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from '../auth/auth-context.js';
import { ErrorMessage } from '../components/Status.jsx';

const messages = {
  400: 'Email hoặc mật khẩu không hợp lệ.',
  401: 'Email hoặc mật khẩu không đúng.',
  429: 'Bạn đã thử quá nhiều lần. Hãy thử lại sau.',
};

export default function Login() {
  const { user, expired, login } = useAuth();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  // The return address comes from router state, which only this app can set. Taking
  // it from the URL would let a crafted link choose where the user ends up.
  if (user) {
    return <Navigate to={location.state?.from ?? '/'} replace />;
  }

  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError(null);
    setPending(true);

    try {
      await login(form.get('email'), form.get('password'));
    } catch (failure) {
      setError(messages[failure.status] ?? 'Không đăng nhập được. Hãy thử lại sau.');
      setPending(false);
    }
  }

  return (
    <>
      <h1>Đăng nhập</h1>
      {expired && <p role="status">Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.</p>}
      {error && <ErrorMessage>{error}</ErrorMessage>}
      <form className="stack" onSubmit={submit}>
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Mật khẩu
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        <button type="submit" disabled={pending}>
          {pending ? 'Đang đăng nhập…' : 'Đăng nhập'}
        </button>
      </form>
    </>
  );
}
