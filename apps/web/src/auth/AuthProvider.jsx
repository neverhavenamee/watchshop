import { useCallback, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api.js';
import { AuthContext } from './auth-context.js';

const signedOut = { token: null, user: null, expired: false };

// The token lives only in memory: it is never written to localStorage,
// sessionStorage or a cookie, and a page reload signs the user out. See
// docs/threat-model.md for the reasons and for what this does not protect against.
export default function AuthProvider({ children }) {
  const [session, setSession] = useState(signedOut);
  const { token, user, expired } = session;

  const login = useCallback(async (email, password) => {
    const data = await apiRequest('/auth/login', { method: 'POST', body: { email, password } });
    setSession({ token: data.token, user: data.user, expired: false });
  }, []);

  const logout = useCallback(() => setSession(signedOut), []);

  const request = useCallback(
    async (path, options) => {
      try {
        return await apiRequest(path, { ...options, token });
      } catch (error) {
        if (error.status === 401) {
          // A late answer to an old token must not end a newer session.
          setSession((current) =>
            current.token === token ? { ...signedOut, expired: true } : current,
          );
        }
        throw error;
      }
    },
    [token],
  );

  const value = useMemo(
    () => ({ user, expired, login, logout, request }),
    [user, expired, login, logout, request],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
