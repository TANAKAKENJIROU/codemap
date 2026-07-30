export function measureComponentRender(componentName: string, fn: () => void): number {
  const start = performance.now();
  fn();
  const end = performance.now();
  const ms = end - start;
  if (typeof console !== 'undefined') {
    console.log(`[${componentName}] Rendered in ${ms.toFixed(2)}ms`);
  }
  return ms;
}

export function measureParse(format: string, size: number, fn: () => void): number {
  const start = performance.now();
  fn();
  const end = performance.now();
  const ms = end - start;
  if (typeof console !== 'undefined') {
    console.log(`[${format} Parse] ${size} bytes in ${ms.toFixed(2)}ms`);
  }
  return ms;
}

export function measureAsync<T>(label: string, fn: () => Promise<T>): Promise<{ result: T; ms: number }> {
  const start = performance.now();
  return fn().then((result) => {
    const ms = performance.now() - start;
    console.log(`[${label}] ${ms.toFixed(2)}ms`);
    return { result, ms };
  });
}
