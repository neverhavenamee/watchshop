import { useEffect, useState } from 'react';
import { apiRequest } from './api.js';

// Loads one GET resource and reloads it when the path changes. Pages that need a
// signed-in user pass the request function from useAuth().
export function useApi(path, request = apiRequest) {
  const [result, setResult] = useState({});

  useEffect(() => {
    // Cancels the request when the path changes, so a slow earlier answer can never
    // replace a newer one.
    const controller = new AbortController();
    const save = (next) => {
      if (!controller.signal.aborted) {
        setResult({ path, request, ...next });
      }
    };

    request(path, { signal: controller.signal }).then(
      (data) => save({ data }),
      (error) => save({ error }),
    );

    return () => controller.abort();
  }, [path, request]);

  // A result for another path or another session is out of date, so it counts as
  // still loading. This also keeps one user's data from being shown to the next.
  return result.path === path && result.request === request
    ? { data: result.data, error: result.error, loading: false }
    : { loading: true };
}
