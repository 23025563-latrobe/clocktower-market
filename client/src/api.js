import { useCallback, useEffect, useState } from 'react';

const TIMEOUT_MS = 20000;

export async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeout ?? TIMEOUT_MS);
  const forwardAbort = () => controller.abort();
  if (options.signal) options.signal.addEventListener('abort', forwardAbort, { once: true });
  try {
    const response = await fetch(path, {
      method: options.method ?? 'GET',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    let data = null;
    try { data = await response.json(); } catch { /* handled below */ }
    if (!response.ok) {
      const error = new Error(data?.message ?? `The API returned HTTP ${response.status}.`);
      error.status = response.status;
      throw error;
    }
    if (data === null) throw new Error('The API returned a response that was not JSON.');
    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      if (options.signal?.aborted) throw error;
      throw new Error(`The request timed out after ${Math.round((options.timeout ?? TIMEOUT_MS) / 1000)} seconds.`);
    }
    if (error instanceof TypeError) throw new Error('Could not reach the API. Check that the server is running (npm run dev or npm start) and try again.');
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', forwardAbort);
  }
}

/**
 * Loads a GET resource.
 * Data from a previous request is only kept on screen (marked stale) while the next
 * request loads if both belong to the same `context`, for example two pages of one
 * day's transactions. When the context changes (another run, day, product or record)
 * the old data is dropped at once, so evidence is never shown under the wrong heading.
 */
export function useApi(path, { context = path } = {}) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null, path: null, context: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!path) return undefined;
    const controller = new AbortController();
    setState((previous) => (previous.context === context
      ? { ...previous, status: 'loading', error: null }
      : { status: 'loading', data: null, error: null, path: null, context }));
    request(path, { signal: controller.signal })
      .then((data) => setState({ status: 'ready', data, error: null, path, context }))
      .catch((error) => { if (!controller.signal.aborted) setState({ status: 'error', data: null, error, path, context }); });
    return () => controller.abort();
  }, [path, context, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // Guard the render that happens before the effect above runs for a new context.
  const current = state.context === context;
  const data = current ? state.data : null;
  const status = current ? state.status : 'loading';
  return { status, data, error: current ? state.error : null, stale: status === 'loading' && data !== null, retry };
}
