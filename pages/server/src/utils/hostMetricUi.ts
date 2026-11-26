/** 主机使用率的视觉分段，与监控仪表既有的 70 / 85 分段保持一致；不参与告警判定。 */
export function usageLevel(value: number | null | undefined): -1 | 0 | 1 | 2 {
  if (value == null || !Number.isFinite(value)) return -1;
  return value >= 85 ? 2 : value >= 70 ? 1 : 0;
}

/** 连续进度条及百分比统一引用 koi 使用率令牌。 */
export function usageColor(value: number | null | undefined): string {
  const level = usageLevel(value);
  return `var(--metric-usage-${level === 2 ? 'high' : level === 1 ? 'elevated' : level === 0 ? 'normal' : 'unknown'})`;
}

/** 无需只依赖颜色识别当前使用率区间。 */
export function usageLabel(value: number | null | undefined): string {
  return ['等待采集', '常态', '偏高', '高负载'][usageLevel(value) + 1];
}
