模块：@repo/ui｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/ui｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：Vue 组件库（`@repo/ui`），提供 Re* 系列组件（ReTable、ReDialog、ReDrawer、ReFlowGraph、ReSvgPreview 等）与统一主题表面，是全部前端应用的公共 UI 底座。
- 依赖方向：上游依赖 `vue`、`element-plus`、`@repo/core`、`@repo/utils`、`@repo/theme`；下游为 `vue-support-parent-starter/apps/*`、`pages/*` 与 `turbo/*` 的全部应用。
- 边界：归属本模块的是通用组件契约与实现（props/emits/插槽/样式令牌消费）；不归属的是具体页面业务流（路由、权限、接口编排由页面包负责）。见规则.md R1/R2：组件不反向依赖页面包，页面只消费组件契约。
- 装配入口：包入口 `src/index.ts`（聚合导出）；子路径由 `turbo/vite/createVite.ts` 的 `uiExplicitAliases()` 从 `src/components/*/index.ts` 动态生成（新增组件目录含 `index.ts` 即自动注册，别名需重启 vite 生效）。主题组件经 `defineThemeComponent` 按需加载。新组件子路径如 `./re-svg-preview` 需同步写 `package.json` exports。
- 协作契约（与相邻模块）：与 `@repo/theme`（koi 令牌 `tokens.css`：颜色/阴影/圆角/缓动唯一来源）、`@repo/core`（`useDataSource`、http、路由）、`@repo/utils`（调度/工具函数）协作；组件样式只用 `var(--...)`/`--el-*`，禁止硬编码色值，缺令牌先下沉到 `tokens.css`。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| ReTable 远程/本地分页与渲染 | 支持 | `packages/ui/src/components/ReTable/ReTable.vue`；验收 `06-设计系统与组件/ReTable加载体验/验收报告.md` |
| ReTable 卡片/视图模式与虚拟化 | 支持 | `ReTableCardView.vue` / `ReTableView.vue`（`useVirtualizer` 行带窗口化）；同上报告 |
| ReTable `minLoadingTime` 最短加载门闸（表格壳先出） | 支持 | `ReTable.vue:gateSyncLoading`；报告「ReTable加载体验」§历史复验记录（10/10） |
| ReTable `loadingSkeleton` 骨架行（列宽比例 + 高度估算行数 [1,60]，末列上限宽，错峰封顶 600ms，双引擎） | 支持 | `skeletonCellWidth`/`skeletonLastCellWidth`/`skeletonRowCount`；报告同上（骨架 `[60,240,90,260]`、错峰 ≤600ms） |
| ReTable `load`/`load-more` 时间戳（`requestedAt`/`loadedAt`，本地/远程追加同口径） | 支持 | `RePageResult` 可选字段 + `callLoader`/`loadMoreForScroll`（含本地分支）写入，缓存命中浅拷贝；报告同上（首批与远程/本地追加均实测） |
| ReTable 键盘快捷键（←/→ 翻页、Ctrl/Cmd+A 全选/取消当前页，输入框避让） | 支持 | `onShortcutKeydown` + `toggleSelectCurrentPageByShortcut`；报告同上「增强收尾」17/17（Ctrl+A 60/0 + 输入避让） |
| ReDialog/ReDrawer 窗口壳与最小化浮标 | 支持 | 报告「06-设计系统与组件/ReDialog与ReDrawer窗口壳生产级验收」 |
| ReFlowGraph 多内核（baklava 缺省、svg/x6/25d 可选） | 支持 | `packages/ui/src/components/ReFlowGraph/internals/`；报告「ReFlowGraph默认内核与SVG渲染增强验收」 |
| ReSvgPreview SVG 沙箱预览（前端净化 + sandbox iframe，空令牌渲染 `sandbox=""`） | 支持 | `packages/ui/src/components/ReSvgPreview/`；前端探针 17/17、vue-tsc `EXIT=0`；后端 `SvgSanitizerTest` 10/10；验收 `01-AI控制台/Qwen-SVG生产级验收/证据/` |
| 其余 Re* 组件全量 | 未实测 | 待逐组件挂载矩阵复验（见 §6） |

## 3. SPI 支持矩阵

| SPI 接口 | 状态 | 实现类 | 所在模块 | 别名 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块为前端组件库，不提供也不消费后端 `ServiceProvider` SPI（无 `META-INF/extensions` 索引、无 `@Spi` 实现） | 不支持 | - | @repo/ui | - | grep 证据：`packages/ui/src` 无 `META-INF/extensions`、无 `@Spi(`，组件经包导出与 vite 别名装配 |

## 4. 任务：已完成

- ~~ReTable 搜索开关 auto 位置 + 分页行间距 + 拖拽选择开关 + 卡片/视图虚拟化~~（2026-12-07，证据：`ReTable高性能改造验收` 报告 24/24，提交 `1908f47fb`）
- ~~ReTable `minLoadingTime` 按取数方式判断（不同步强制异步）~~（2026-12-13，证据：`ReTable加载体验` 报告 10/10，提交 `4003286b7`）
- ~~ReTable 加载骨架行 + `load` 首批时间戳~~（2026-12-13，证据：同报告 13/13，提交 `4ad71c0e3`）
- ~~骨架按列宽比例/高度估算行数 + `load-more` 时间戳 + element 骨架~~（2026-12-13，证据：同报告 11/11）
- ~~ReSvgPreview 沙箱预览组件（前端净化 + sandbox iframe，空令牌渲染 `sandbox=""`）~~（2026-12-14，证据：前端探针 17/17、vue-tsc `EXIT=0`；后端 `SvgSanitizerTest` 10/10；验收报告 `01-AI控制台/Qwen-SVG生产级验收`）
- ~~ReTable 骨架与时间戳增强收尾（最后一列上限、错峰封顶、本地追加时间戳、缓存浅拷贝）+ Ctrl+A 全选当前页~~（2026-12-14，证据：同报告「增强收尾」17/17；骨架 `[60,240,90,260]`、错峰 ≤600ms、两路 `load-more` 时间戳、Ctrl+A 60/0 与输入框避让）

## 5. 任务：进行中

- ReTable 虚拟表骨架不重现 + 缓存浅拷贝单测（2026-12-14 开始）：虚拟滚动长数据滚动追加时断言骨架不重现（追加走 `scrollLoadingMore` 而非表体空）；缓存命中断言存档对象不被改写、时间戳为本次口径；下一步为浏览器验收与报告追加。
- ReLayout 家族按 Winc 源码直译几何（2026-12-14 开始）：把文件树/大纲/面板标题行的列位与描边细节按 `view-sidebar.rs`、`outline.rs`、`icons.rs` 对齐到 koi 令牌体系；当前阻塞为构建产物未落盘，下一步为图标列位改造后构建验收。

## 6. 任务：未完成

- 功能矩阵与 SPI 矩阵其余组件待扫描填充（原因：`docs/MODULE.md` 2026-12-14 新建；前置：逐组件挂载矩阵复验后逐行填依据）
- 全高填充大表骨架只占上部（已放宽至 [1,60]）；如需全高自适应再评估 ResizeObserver 量表体高（原因：防几百行骨架 DOM 成负担）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`ReTable.vue`（主组件，vxe/element 双引擎 + 卡片/视图布局）、`types.ts`（`RePageResult`/`ReTableLoader`）、`ReTableCardView.vue`/`ReTableView.vue`（虚表行带窗口化）；`ReSvgPreview/index.vue` 与 `sanitize.ts`（SVG 沙箱预览与前端净化）。
- 当前有效口径：加载三信号只认 `loading`（外部）与 `dataLoading`（远程 loader），不认 vxe 的列重建伪 loading；`minLoadingTime` 只补同步取数差额，异步原样放行；缓存命中按同步处理并在浅拷贝上写时间戳（存档对象不改写）；骨架行用 div 占位不用 `<tr>`，双引擎同口径，末列骨架按 `minWidth` 钳制 ≤320、错峰延迟封顶 600ms，行数按表体高估算 [1,60]；颜色只用 `--el-*`。键盘快捷键走 `onShortcutKeydown`（归属判定 `ownsKeyboard`、输入框避让、表格设置可关）：←/→ 翻页 + Ctrl/Cmd+A 全选/取消当前页（与表头全选框同口径，跨页已选保留）。
- 易踩坑：`useDataSource` 的 `yieldToMain`（rAF+setTimeout）在 Obscura 下被严重节流、页内 `evaluate` 不执行，时序断言不能在 Obscura 判（真实 Chromium 跑）；vxe 暗色须同步 `data-vxe-ui-theme` 属性；骨架在 `#empty` 插槽渲染，宿主自带 `#empty` 时骨架不生效（插槽优先）。
- 最近一次大任务结论：见 §4/§5——门闸、骨架行、时间戳三轮均已浏览器验收通过（10/10、13/13、11/11），报告统一在 `06-设计系统与组件/ReTable加载体验/验收报告.md`；ReSvgPreview 见 `01-AI控制台/Qwen-SVG生产级验收`。
