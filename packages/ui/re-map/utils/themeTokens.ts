/**
 * 读取 koi 主题令牌的运行时值。
 *
 * Leaflet 图层、内联 SVG、DOM 字符串模板等场景需要「真实色值字符串」，
 * 不能直接写 `var(--x)`（Leaflet 会把它当非法颜色、SVG 内联到 canvas 时也解析不了）。
 * 这些地方统一经本工具从 `document.documentElement` 的计算样式取令牌，
 * 业务代码里因此不需要写任何 hex/rgb 字面量。
 *
 * 令牌不存在时返回 `fallback`（例如宿主未加载 koi 主题），
 * 调用方应按空串处理并回退到组件自身的默认行为，不要把 fallback 写成硬编码色值。
 */
export function readToken(name: string, fallback = ""): string {
  if (typeof document === "undefined") return fallback;
  try {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

/** 品牌主色 */
export const brandColor = (): string => readToken("--brand-500");

/** 反色（品牌底上的文字/图标） */
export const inverseColor = (): string => readToken("--text-inverse");

/** 告警色 */
export const alarmColor = (): string => readToken("--pulse-alarm");
