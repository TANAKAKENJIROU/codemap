/** Ease the displayed load percent toward the real byte percent without jumping 0 Å® 100. */
export function nextDisplayedPercent(displayed: number, target: number, dtMs: number): number {
  const clampedTarget = Math.max(0, Math.min(100, target));
  if (clampedTarget <= displayed) return displayed;
  const tau = 110;
  const alpha = 1 - Math.exp(-Math.max(8, dtMs) / tau);
  const step = Math.max(0.35, (clampedTarget - displayed) * alpha);
  return Math.min(clampedTarget, displayed + step);
}

export function loadPercentFromBytes(completedBytes: number, totalBytes: number): number {
  if (totalBytes <= 0) return 0;
  return Math.max(0, Math.min(100, (completedBytes / totalBytes) * 100));
}
