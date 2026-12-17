# ReTree 吸顶行悬停保持实底

Written against: `27e61463f`（vue-support-parent-starter，`packages/ui/src/components/ReTree/ReTree.vue`）

## Evidence chain

- Surface：`apps/vue-support-template-starter`（文档宿主）`#/?component=ReTree` 的树预览——`layout="el"` / `layout="koi"` 两种外观，`stickyParent`（吸顶父级）+ `maxHeight` 开启态。
- Problem：吸顶的父级行在鼠标悬停时底色由不透明变成半透明，滚动到它下面的行（文件名、图标）从字下透出，两行文字叠在一起。未悬停时是正常的实底。
- Design evidence：
  - `vue-support-parent-starter/AGENTS.md` 的「ReTree 吸顶父级三条口径」③：**吸顶行必须给不透明底（`--bg-container`），否则下方行会透上来**。
  - `packages/ui/src/components/ReTree/ReTree.vue:1216-1217`（当前提交行号）：`.re-tree--sticky :deep(.el-tree-node__content:hover) { background: var(--ws-hover, var(--el-fill-color-light)); }`——它用「换掉背景」而不是「叠一层」，把同块上方 `.re-tree--sticky :deep(.el-tree-node__content)`（0,3,0）设的 `background: var(--bg-container)`（实底）整体覆盖。
  - `packages/theme/src/styles/tokens.css:84`：`--ws-hover: rgba(0, 0, 0, 0.045)`（半透明）。
  - 真实浏览器实测（Chromium，`deviceScaleFactor` 3，吸顶根行）：悬停前 `getComputedStyle(row).backgroundColor = rgb(255, 255, 255)`；悬停后 `rgba(0, 0, 0, 0.043)`。取证脚本与截图：`vue-support-parent-starter/temp/retree-sticky/{probe-hover.cjs,shots/12-hover-before.png,shots/13-hover-after.png}`。
- Owner：`packages/ui/src/components/ReTree/ReTree.vue` 的 `.re-tree--sticky` 规则块（吸顶行的底与悬停态）。
- Scope and affected surfaces：所有开启 `stickyParent` 的 ReTree（`el` / `koi` 两种 layout 共用同一规则）。当前仓内使用到吸顶的只有文档示例与该组件的验收宿主；其它沿用 ReTree 的页面（`pages/logger/TraceView`、`pages/ai/knowledge-base/KBFileTree`、`pages/datasource/DatabaseManagerView`、`pages/collect/CategoryDialog`）都没有开 `stickyParent`、也不受这条规则选择器命中。
- Uncertainty：无。「悬停仍要能看出 hover 反馈」由叠层保证，不需要视觉取舍。

## Design decision

把吸顶行的悬停从「背景替换」改为「实底 + 叠层」：底色继续是 `--bg-container`，悬停用同色 `linear-gradient` 叠在实底之上。这样行始终不透明（滚动内容透不出来），悬停仍有可见的浅灰反馈。只作用于 `stickyParent` 树，`is-current` 选中态的不透明底保持不变。

## Reuse

- `--bg-container`：吸顶行实底色，`packages/theme/src/styles/tokens.css` 已定义（明暗两套都有），`ReTree.vue` 的吸顶基础规则也在用。
- `--ws-hover`：现有悬停色（`tokens.css:84`），继续沿用，只改叠加方式。
- Exemplar：同一文件里 `.re-tree--sticky :deep(.el-tree--highlight-current .el-tree-node.is-current > .el-tree-node__content)` 已经用不透明色表达选中态，可对照「背景必须不透明」的既有写法。
- 不需要新 token / 新组件。

## Changes

1. `packages/ui/src/components/ReTree/ReTree.vue`
   - Change：只改 `.re-tree--sticky :deep(.el-tree-node__content):hover` 这一条（约 1216 行）——
     ```css
     .re-tree--sticky :deep(.el-tree-node__content:hover) {
       background-color: var(--bg-container, var(--el-bg-color));
       background-image: linear-gradient(var(--ws-hover, transparent), var(--ws-hover, transparent));
     }
     ```
   - Preserve：
     - 紧邻的 `.re-tree--sticky :deep(.el-tree--highlight-current .el-tree-node.is-current > .el-tree-node__content)` 与 `…:hover` 两条（选中态不透明底）原样保留，不要动。
     - `.re-tree--compact :deep(.el-tree-node__content:hover)`（约 1029 行，非吸顶树的悬停）原样保留——它悬停在树的正常背景上，半透明是正确表现。
     - 不改任何 `position/top/z-index` 吸顶定位规则；不改 `.re-tree--sticky` 的基础 `background`；不改功能与事件。
   - Verify：悬停吸顶行时 `getComputedStyle(row).backgroundColor` 的 alpha = 1（不透明），且 `backgroundImage` 含 `linear-gradient`；下方滚动行文字不再透出。

## Scope

- Inherit：所有 `stickyParent` 的 ReTree 实例（`el` / `koi`）；无需逐个组件改动，规则在 owner 内生效。
- Verify：文档宿主 `#/?component=ReTree`（示例已开 `stickyParent` + `maxHeight:360` + `nodeIcon` + `connector`）的明暗两种主题各看一次；`packages/logger`、`pages/ai`、`pages/datasource`、`pages/collect` 的既有 ReTree（未开吸顶）确认悬停观感不变。
- Exclude：`accordion` / `expandUnique` / `connector` / `nodeIcon` 任何行为；非吸顶树的 hover 观感；`--ws-hover` 令牌本身的取值。

## Validation

- Product：吸顶树的父级行在滚动与悬停同时发生时仍是完整的一行实底，滚动内容不穿透；悬停反馈仍在。
- Interface：
  - `layout="el"` 与 `layout="koi"` 各悬停一个吸顶父级行（至少包含“下方有被盖住的文件行”的位置），悬停前/后各截一张同区域图；`background-color` 悬停前后都不透明。
  - 选中一个节点后再悬停（`is-current` 行），选中底色不变。
  - 明暗两套主题各看一次（暗色下 `--bg-container` 随之变化，叠层不应出现色块跳变）。
- System：确认没有新增 token/变量/第二套悬停规则；`grep -n "ws-hover" packages/ui/src/components/ReTree/ReTree.vue` 只应有吸顶与 compact 两处既有使用。
- Repository：
  - `git -C vue-support-parent-starter diff --stat` → 只应有 `packages/ui/src/components/ReTree/ReTree.vue` 一处改动。
  - 编码检查：改动文件 `BOM=0 / 严格 UTF-8 可解码 / U+FFFD=0`。
  - 若 `vue-support-parent-starter/temp/retree-sticky` 仍在：`pwsh -NoProfile -File temp/retree-sticky/run-hover.ps1 -Probe probe-hover.cjs` → `after` 输出应为不透明色（如 `rgb(...)`），不再是 `rgba(...,0.04x)`；`run.ps1` 主探针 → `==== RESULT 23/23 ====`。该目录是临时件，若已被清理则按上面 Interface 的手工步骤验证即可。

## Stop conditions

- 如果 `--bg-container` 在某个宿主里未定义且 `--el-bg-color` 也是半透明/透明，停止并回报（此时需要先补 token，不能自造颜色）。
- 如果改完发现 `is-current` 行的悬停底色被这条规则抢走（选中态与悬停态无法区分），停止并回报：应改为在 `is-current` 的既有规则里单独放宽，而不是在基础 hover 里加选择器。
- 如果改动超出 `ReTree.vue` 一个文件或需要动 el-tree 结构，停止并回报。

## Design documentation

- After acceptance and validation（由执行 agent 回写，不在本计划内直接改）：
  - `vue-support-parent-starter/AGENTS.md` 的 ReTree 段补一句：吸顶行 hover 必须「实底 + `linear-gradient(--ws-hover)` 叠层」，不得用半透明底色替换 `--bg-container`。
  - `packages/ui/docs/MODULE.md` §7 的 ReTree 口径条目同步同一句，并注明复验值（hover 前后背景 alpha 均为 1）。
