import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAuth } from '../src/auth/auth-context.js';
import AuthProvider from '../src/auth/AuthProvider.jsx';
import { useApi } from '../src/lib/use-api.js';
import { customer, json } from './helpers.jsx';

// A promise that the test answers when it chooses.
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe('useApi', () => {
  it('ignores a slow answer for a path that is no longer shown', async () => {
    const first = deferred();
    const second = deferred();
    const request = vi.fn((path) => (path === '/first' ? first.promise : second.promise));
    const { result, rerender } = renderHook(({ path }) => useApi(path, request), {
      initialProps: { path: '/first' },
    });

    rerender({ path: '/second' });
    await act(async () => second.resolve('newer'));
    await act(async () => first.resolve('older'));

    expect(result.current.data).toBe('newer');
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('does not show the data of one session to another', async () => {
    const firstUser = async () => 'first user data';
    const nextUser = () => new Promise(() => {});
    const { result, rerender } = renderHook(({ request }) => useApi('/orders', request), {
      initialProps: { request: firstUser },
    });
    await waitFor(() => expect(result.current.data).toBe('first user data'));

    rerender({ request: nextUser });

    expect(result.current).toEqual({ loading: true });
  });
});

describe('AuthProvider', () => {
  it('keeps the new session when the old token is rejected late', async () => {
    const lateAnswer = deferred();
    let logins = 0;
    vi.stubGlobal('fetch', async (url) => {
      if (url === '/api/auth/login') {
        logins += 1;
        return json(200, { token: `token-${logins}`, user: customer });
      }
      return lateAnswer.promise;
    });
    const { result } = renderHook(useAuth, { wrapper: AuthProvider });

    await act(() => result.current.login('an@example.test', 'not-a-real-password'));
    const pending = result.current.request('/orders').catch((error) => error);
    act(() => result.current.logout());
    await act(() => result.current.login('an@example.test', 'not-a-real-password'));
    await act(async () => {
      lateAnswer.resolve(json(401, { error: 'Authentication required' }));
      await pending;
    });

    expect(result.current.user).toEqual(customer);
    expect(result.current.expired).toBe(false);
  });
});
