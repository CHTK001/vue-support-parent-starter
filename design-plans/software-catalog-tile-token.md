# 软件管理卡片色块改用令牌（去掉硬编码调色板）

Written against: 972c87ae4（`vue-support-parent-starter`，2026-12-18）

## Evidence chain

- Surface: `apps/vue-support-monitor-starter` → `#/software/catalog`（软件管理列表卡片的首字母色块）与 `#/software/providers`（提供商卡片的首字母色块）
- Problem: 软件管理的 `tileColor()` 返回**硬编码 hex 调色板**，提供商同名函数则返回 `var(--el-color-*)`；同一任务内两套口径，且 hex 在暗色主题下不随主题变化
- Design evidence: `AGENTS.md` §十五「业务与组件样式（含 `<style>`、内联 `style`、动态 style 绑定…）不得写 hex / rgb / hsl 字面色值，不得自造局部颜色变量」；`packages/theme/src/styles/tokens.css` 是唯一令牌来源；同仓范例 `pages/software/src/views/SoftwareProvidersView.vue:330-343`
- Owner: `pages/software`（`SoftwareCatalogView.vue` 131-136、`SoftwareProvidersView.vue` 330-343）
- Scope and affected surfaces: 软件管理卡片 `sw-soft-item__monogram`（`SoftwareCatalogView.vue:521` 的内联 `background`）、提供商卡片 `sw-provider-card__monogram`（`SoftwareProvidersView.vue:412`）；不影响版本弹窗（不含色块）
- Uncertainty: none（令牌与范例均已在库内，无需新增颜色值）

## Design decision

把「按名称散列取色」收敛成**一份**实现并改用令牌取色：新建 `pages/software/src/utils/tile.ts` 导出 `tileColor(name)`，返回值取自 `--el-color-primary / success / warning / danger / info`（koi 主题已映射这五个 EP 颜色变量，明暗两套自动跟随）。两处视图删除各自实现与 hex 调色板。散列算法沿用提供商现有实现（`*31 + charCodeAt >>> 0` 取模），保证同名软件得到稳定颜色。

## Reuse

- `--el-color-primary`、`--el-color-success`、`--el-color-warning`、`--el-color-danger`、`--el-color-info`（`packages/theme` 的 koi 主题已映射）
- Exemplar: `pages/software/src/views/SoftwareProvidersView.vue:330-343`（`TILE_TOKENS` + `tileColor`）

## Changes

1. `pages/software/src/utils/tile.ts`（新建）
   - Change: 导出 `TILE_TOKENS = ["--el-color-primary","--el-color-success","--el-color-warning","--el-color-danger","--el-color-info"]` 与 `export function tileColor(name: string): string`，返回 `var(${TILE_TOKENS[hash % TILE_TOKENS.length]})`，散列与提供商现实现逐字一致（32 位无符号、`*31`、`charCodeAt`）；空名回落首个令牌
   - Preserve: 同名取色稳定、缺 logo 时仍显示有色首字母块
   - Verify: 返回值形如 `var(--el-color-success)`，不含 `#`
2. `pages/software/src/views/SoftwareCatalogView.vue`
   - Change: 删除 131-136 的本地 `tileColor` 与 `palette`，改 `import { tileColor } from "../utils/tile";`；模板 521 行的 `:style="{ background: tileColor(...) }"` 保持不变
   - Preserve: 卡片布局、首字母大小写、logo 存在时仍优先渲染图片
   - Verify: 页面内 `rg "palette|#4a9bd9"` 无命中；卡片色块 computed `background-color` 非 `rgba(0,0,0,0)`
3. `pages/software/src/views/SoftwareProvidersView.vue`
   - Change: 删除 330-343 的 `TILE_TOKENS`/`tileColor`，改 `import { tileColor } from "../utils/tile";`
   - Preserve: 提供商卡片色块观感与现在一致（同一令牌集、同一散列）
   - Verify: 卡片色块颜色与改动前逐卡相同（同算法同令牌顺序）

## Scope

- Inherit: 软件管理、提供商管理两页的卡片色块（后续任何页面 `import { tileColor }` 即复用）
- Verify: 版本弹窗、配置管理、软件任务三页（均无色块，确认无构建/渲染回退）
- Exclude: `packages/theme` 令牌定义（不新增令牌）、其它应用与预览站

## Validation

- Product: 打开 `#/software/catalog` 与 `#/software/providers`，每个卡片左侧/左上首字母块有颜色且互不相同，图标加载成功的卡片仍显示真实图标
- Interface: 明暗主题各看一次（色块随主题变化）；长名称（如 `%` 修复后的「谷哥地球-天地图(360专版)」）、空名称、60+ 行的列表
- System: 全仓 `rg "#[0-9a-fA-F]{3,8}" pages/software/src` → **0 命中**；`rg "function tileColor" pages/software/src` → 1 处（`utils/tile.ts`）
- Repository: `cd D:\ch\project\vue-support-parent-starter\apps\vue-support-monitor-starter; npx vite build` → `built in …`；`mvn` 不涉及

## Stop conditions

- Stop if 仓库要求「koi 语义令牌」而非 `--el-*`（例如新增 §十五 细则），此时先确认应映射到 `--proto-*`/`--metric-*` 还是新增 `--sw-tile-*`，不要自选色值
- Stop if 某页面依赖「每个名字必须得到不同颜色」（令牌仅 5 个，60+ 行必有重复）——需用户确认接受重复再继续

## Design documentation

- After acceptance and validation: 在 `pages/software/docs/MODULE.md` §7 记一行「卡片色块取色统一走 `utils/tile.ts` 的 `var(--el-color-*)`，禁止页面内写 hex」；`AGENTS.md` 不新增条目（已有 §十五 覆盖）
