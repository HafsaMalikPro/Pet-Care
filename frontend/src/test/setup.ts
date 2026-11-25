import { afterEach } from 'vitest';

// jsdom lacks ResizeObserver; Radix primitives (checkbox, switch) measure themselves with it.
if (typeof window !== 'undefined' && !('ResizeObserver' in window)) {
  class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
  (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
}

afterEach(async () => {
  if (typeof document === 'undefined') return; // node-environment tests (e.g. the route proxy)
  const { cleanup } = await import('@testing-library/react');
  cleanup();
  document.cookie.split(';').forEach((c) => { document.cookie = `${c.split('=')[0].trim()}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`; });
});
