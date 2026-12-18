// Tiny API client. The access token lives only in memory; the refresh token is an
// httpOnly cookie and every refresh/logout call echoes the readable CSRF cookie.

let accessToken = null;
let refreshInFlight = null;

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export function readCookie(name) {
  const parts = document.cookie ? document.cookie.split('; ') : [];
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (part.slice(0, idx) === name) return decodeURIComponent(part.slice(idx + 1));
  }
  return '';
}

export class ApiError extends Error {
  constructor(status, message, data = null) {
    super(message || 'Something went wrong');
    this.status = status;
    this.data = data;
  }
}

function emitSessionExpired() {
  try {
    window.dispatchEvent(new CustomEvent('ciq:session-expired'));
  } catch {
    /* ignore */
  }
}

async function parseResponse(res) {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function refreshSession() {
  if (refreshInFlight) return refreshInFlight;
  const csrf = readCookie('ciq_csrf');
  if (!csrf) return null;
  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'x-csrf-token': csrf },
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          accessToken = null;
          emitSessionExpired();
        }
        return null;
      }
      const data = await parseResponse(res);
      accessToken = data?.accessToken || null;
      return data;
    } catch {
      return null;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

export async function api(path, { method = 'GET', body, headers = {}, auth = true, retry = true, signal } = {}) {
  const url = path.startsWith('/api') ? path : `/api${path}`;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const reqHeaders = { ...headers };
  if (body !== undefined && !isForm) reqHeaders['Content-Type'] = 'application/json';
  if (auth && accessToken) reqHeaders.Authorization = `Bearer ${accessToken}`;
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase())) {
    const csrf = readCookie('ciq_csrf');
    if (csrf) reqHeaders['x-csrf-token'] = csrf;
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      credentials: 'include',
      headers: reqHeaders,
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(0, 'Cannot reach the server. Check that the API is running and try again.');
  }

  if (res.status === 401 && retry && auth) {
    const refreshed = await refreshSession();
    if (refreshed?.accessToken) {
      return api(path, { method, body, headers, auth, retry: false, signal });
    }
    if (!path.startsWith('/auth/')) emitSessionExpired();
  }

  const data = await parseResponse(res);
  if (!res.ok) {
    const message = data?.error || (res.status === 403 ? 'You do not have access to this action.' : res.status === 404 ? 'Not found.' : res.status >= 500 ? 'Something went wrong on the server. Please try again.' : 'Request failed.');
    throw new ApiError(res.status, message, data);
  }
  return data;
}

export const get = (path, opts = {}) => api(path, { ...opts, method: 'GET' });
export const post = (path, body = {}, opts = {}) => api(path, { ...opts, method: 'POST', body });
export const put = (path, body = {}, opts = {}) => api(path, { ...opts, method: 'PUT', body });
export const patch = (path, body = {}, opts = {}) => api(path, { ...opts, method: 'PATCH', body });
export const del = (path, body = {}, opts = {}) => api(path, { ...opts, method: 'DELETE', body });

export async function downloadFile(path, filename) {
  const url = path.startsWith('/api') ? path : `/api${path}`;
  const doFetch = () =>
    fetch(url, { credentials: 'include', headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {} });
  let res = await doFetch();
  if (res.status === 401) {
    const refreshed = await refreshSession();
    if (refreshed?.accessToken) res = await doFetch();
  }
  if (!res.ok) throw new ApiError(res.status, 'Could not download the file');
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

export function errorMessage(err) {
  if (!err) return 'Something went wrong';
  if (err instanceof ApiError) return err.message;
  if (typeof err === 'string') return err;
  return err.message || 'Something went wrong';
}
