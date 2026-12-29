/**
 * Right / Left / Both per radiology test on an investigation order.
 * Stored on InvestigationOrder.radLaterality as JSON: { "<radiologyId>": "Right" }.
 */
export const RADIOLOGY_SIDES = ['Right', 'Left', 'Both'] as const;
export type RadiologySide = (typeof RADIOLOGY_SIDES)[number];

/** Saved radLaterality (JSON text or object) → { id: side }; anything else → {}. */
export function parseRadiologySides(value: unknown): Record<string, string> {
  let o: unknown = value;
  if (typeof value === 'string') {
    if (!value.trim()) return {};
    try { o = JSON.parse(value); } catch { return {}; }
  }
  return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, string>) : {};
}

/** Side of one test on a saved order ('' when none). */
export function radiologySideOf(order: { radLaterality?: unknown } | null | undefined, testId: number | string): string {
  return parseRadiologySides(order?.radLaterality)[String(testId)] ?? '';
}

/** "X-Ray Knee" + "Right" → "X-Ray Knee – Right". */
export function withSide(name: string, side: string | null | undefined): string {
  return side ? `${name} – ${side}` : name;
}
