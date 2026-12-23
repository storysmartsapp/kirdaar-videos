// backend/fetchWithTimeout.js — shared timeout wrapper for every outbound
// API call in the pipeline. Plain fetch() has no timeout at all: if a
// provider accepts the connection but never actually responds, the call
// hangs forever instead of failing — which stalls that pipeline step
// indefinitely and defeats any retry logic wrapped around it (a retry loop
// never gets a turn if the first attempt never settles).
const DEFAULT_TIMEOUT_MS = 30000;

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (e) {
    if (e.name === 'AbortError') throw new Error(`Timed out after ${timeoutMs / 1000}s: ${url}`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { fetchWithTimeout, DEFAULT_TIMEOUT_MS };
