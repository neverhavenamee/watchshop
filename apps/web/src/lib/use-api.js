import { useEffect, useState } from 'react';
import { apiRequest } from './api.js';

// Loads one GET resource and reloads it when the path changes.
export function useApi(path) {
  const [result, setResult] = useState({});

  useEffect(() => {
    // Cancels the request when the path changes, so a slow earlier answer can never
    // replace a newer one.
    const controller = new AbortController();
    const save = (next) => {
      if (!controller.signal.aborted) {
        setResult({ path, ...next });
      }
    };

    apiRequest(path, { signal: controller.signal }).then(
      (data) => save({ data }),
      (error) => save({ error }),
    );

    return () => controller.abort();
  }, [path]);

  // A result for another path is out of date, so it counts as still loading.
  return result.path === path
    ? { data: result.data, error: result.error, loading: false }
    : { loading: true };
}
