/** Calls to the server's HTTP API. Paths are relative so the app works in a subdirectory. */
import { getKey } from './identity.js';

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function api(method, route, body) {
  let response;
  try {
    response = await fetch(new URL(`api/${route}`, document.baseURI), {
      method,
      headers: { Authorization: `Bearer ${getKey()}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, result.error ?? 'Something went wrong on the server.');
  return result;
}
