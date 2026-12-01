/**
 * 分组配色（唯一来源）。
 *
 * <p>节点填充 / 分组轮廓 / combo 描边 / 工具面板色点全从这里取，
 * 所以「同组同色」在全图各处一致；业务要画图例、头像底色、
 * 自定义面板时也应该用 {@link groupColorOf}，不要自己再抄一套调色板
 * （抄一套就得跟着这里改，实际做过的项目里几乎都抄歪了）。</p>
 *
 * <p>取色是「组名 hash → 调色板下标」，跟数据顺序无关：
 * 加节点、换布局、改分组顺序都不会让颜色跳变。</p>
 */

/**
 * 分组调色板（沿用 G6 官方 bubble-sets 示例的六色）。
 *
 * <p><b>唯一权威来源是 koi 令牌 {@code --graph-group-1..6}（tokens.css）</b>，
 * 本数组只作为「无令牌环境」的回落：非 koi 宿主、SSR、单元测试。
 * Canvas / WebGL 不接受 CSS 变量，产品环境请用 {@link resolveGroupPalette}
 * 在运行时解析令牌，不要直接依赖这里的字面值。</p>
 */
export const GROUP_PALETTE = [
  "#1783FF",
  "#00C9C9",
  "#F08F56",
  "#D580FF",
  "#786CFF",
  "#FF85C0",
] as const;

/** 组名 hash → 稳定色（同组同色，跨渲染稳定） */
export const groupColorOf = (group: string, palette: readonly string[] = GROUP_PALETTE): string => {
  let hash = 0;
  for (let i = 0; i < group.length; i++) hash = (hash * 31 + group.charCodeAt(i)) >>> 0;
  return palette[hash % palette.length] ?? GROUP_PALETTE[0];
};

/** koi 分组色令牌，顺序与 {@link GROUP_PALETTE} 一致（唯一来源：tokens.css） */
export const GROUP_COLOR_TOKENS = [
  "--graph-group-1",
  "--graph-group-2",
  "--graph-group-3",
  "--graph-group-4",
  "--graph-group-5",
  "--graph-group-6",
] as const;

/**
 * 解析当前主题下的分组调色板。
 *
 * <p>Canvas / WebGL 不接受 CSS 变量，必须先经 {@code getComputedStyle} 解析成具体色值
 * 再交给图形库。令牌缺失时（非 koi 宿主、SSR、单元测试）回落到
 * {@link GROUP_PALETTE}，保证无令牌环境仍能渲染；产品环境以 koi 令牌为准。</p>
 */
export const resolveGroupPalette = (el?: Element | null): readonly string[] => {
  if (typeof window === "undefined" || typeof getComputedStyle === "undefined") {
    return GROUP_PALETTE;
  }
  const style = getComputedStyle(el ?? document.documentElement);
  const colors = GROUP_COLOR_TOKENS.map((name) => style.getPropertyValue(name).trim());
  return colors.every(Boolean) ? colors : GROUP_PALETTE;
};
