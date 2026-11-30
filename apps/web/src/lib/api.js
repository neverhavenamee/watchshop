export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// The base is always the relative "/api". No server address is built into the
// bundle, so the same build can be promoted from one environment to the next.
export async function apiRequest(path, { method = 'GET', body, token, signal } = {}) {
  const headers = {};

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  // A proxy in front of the API may answer with HTML, for example during an outage.
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(response.status, data?.error ?? 'Request failed', data?.details);
  }
  if (data === null) {
    throw new ApiError(response.status, 'Invalid response');
  }

  return data;
}
