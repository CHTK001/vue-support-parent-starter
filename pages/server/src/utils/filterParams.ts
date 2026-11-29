/** Compare plugin parameter maps using the same missing/null/empty-string semantics. */
export function sameFilterParams(
  left: Record<string, unknown> | null | undefined,
  right: Record<string, unknown> | null | undefined,
): boolean {
  const keys = new Set([...Object.keys(left ?? {}), ...Object.keys(right ?? {})]);
  return [...keys].every(key => String(left?.[key] ?? '') === String(right?.[key] ?? ''));
}
