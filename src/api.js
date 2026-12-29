// Talks to the Apps Script web app. The body goes as text/plain so the browser
// sends it without a CORS preflight, which Apps Script cannot answer.
const KNOWN = ['bad_pin', 'busy', 'bad_request', 'server'];

export class ApiError extends Error {
  constructor(code) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
  }
}

export function createApi({ url, pin, fetchImpl, timeoutMs = 20000 }) {
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  const pinOf = typeof pin === 'function' ? pin : () => pin;

  async function call(action, payload = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await doFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, pin: pinOf(), ...payload }),
        redirect: 'follow',
        signal: controller.signal,
      });
    } catch (err) {
      throw new ApiError('network');
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) throw new ApiError('server');
    let data;
    try {
      data = await response.json();
    } catch (err) {
      throw new ApiError('server');
    }
    if (!data || data.ok !== true) throw new ApiError(data && KNOWN.includes(data.error) ? data.error : 'server');
    return data;
  }

  return { call };
}
