/**
 * 首字母色块取色（软件管理 / 提供商管理共用）。
 *
 * <p>同一软件名要稳定落到同一个颜色，因此用名称散列取模；颜色只走令牌
 * （`--el-color-*` 由 koi 主题映射，明暗两套自动跟随），<b>不得在页面里写 hex 调色板</b>
 * ——2026-12-18 之前软件管理用的是硬编码色值，暗色主题不跟随主题，已按
 * `AGENTS.md` §十五 收敛到此。（提供商视图同期已有同口径实现，两处合并成这一份。）</p>
 */

/** 可选令牌：顺序变化会改变既有卡片的取色，不要随手调换 */
export const TILE_TOKENS = [
  "--el-color-primary",
  "--el-color-success",
  "--el-color-warning",
  "--el-color-danger",
  "--el-color-info",
] as const;

/** 名称 -> CSS 变量引用（形如 `var(--el-color-success)`） */
export function tileColor(name: string): string {
  const key = (name ?? "").trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return `var(${TILE_TOKENS[hash % TILE_TOKENS.length]})`;
}
