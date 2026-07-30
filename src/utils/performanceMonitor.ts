/**
 * Quiet by default - set localStorage CODMAP_PERF=1 to enable timing logs.
 */
const enabled = () => {
  try {
    return window.localStorage?.getItem('CODMAP_PERF') === '1';
  } catch {
    return false;
  }
};

export function logRenderTime(componentName: string, ms: number) {
  if (enabled()) {
    // eslint-disable-next-line no-console
    console.info(`[${componentName}] Rendered in ${ms.toFixed(2)}ms`);
  }
}

export function logParseTime(format: string, size: number, ms: number) {
  if (enabled()) {
    // eslint-disable-next-line no-console
    console.info(`[${format} Parse] ${size} bytes in ${ms.toFixed(2)}ms`);
  }
}

export function logTiming(label: string, ms: number) {
  if (enabled()) {
    // eslint-disable-next-line no-console
    console.info(`[${label}] ${ms.toFixed(2)}ms`);
  }
}
