模块：@pages/logger｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/logger｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：日志控制台页面包（Stats/Search/Trace/Console/Apps/Blocked），对接 `/v2/logger/**`。
- 依赖方向：上游（本模块依赖）`@repo/ui`、`@repo/core`、element-plus；下游（依赖本模块）monitor 宿主挂路由、独立 logger 壳直跑。
- 边界：归属本模块的是六页展示、筛选草稿/提交、SSE 实时流与链路下钻；不归属后端日志采集、trace 聚合与频控规则（见规则.md R1/R2）。
- 装配入口：`src/main.ts`（独立）、`src/routes/index.ts`（宿主挂载）、`src/router/index.ts`（独立 hash 路由）。
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：经 `src/api/logger.ts` 调后端；筛选状态经 URL query 同步，宿主按 fullPath 重建组件时由 setup 预置还原。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/logger/src/api/http.ts | 支持 | vue-support-parent-starter/pages/logger/src/api/http.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/api/logger.ts | 支持 | vue-support-parent-starter/pages/logger/src/api/logger.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/api/trace.ts | 支持 | vue-support-parent-starter/pages/logger/src/api/trace.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/App.vue | 支持 | vue-support-parent-starter/pages/logger/src/App.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/commands.ts | 支持 | vue-support-parent-starter/pages/logger/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/CopyButton.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/CopyButton.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/IngestGuide.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/IngestGuide.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/LevelTag.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/LevelTag.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/LoggerLayout.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/LoggerLayout.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/MethodDiagnosticPanel.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/MethodDiagnosticPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/SpanTracePanel.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/SpanTracePanel.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/components/TraceEventDetail.vue | 支持 | vue-support-parent-starter/pages/logger/src/components/TraceEventDetail.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/index.ts | 支持 | vue-support-parent-starter/pages/logger/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/install.ts | 支持 | vue-support-parent-starter/pages/logger/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/main.ts | 支持 | vue-support-parent-starter/pages/logger/src/main.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/router/index.ts | 支持 | vue-support-parent-starter/pages/logger/src/router/index.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/logger/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/utils/format.ts | 支持 | vue-support-parent-starter/pages/logger/src/utils/format.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/utils/navigation.ts | 支持 | vue-support-parent-starter/pages/logger/src/utils/navigation.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/utils/spanTree.ts | 支持 | vue-support-parent-starter/pages/logger/src/utils/spanTree.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/utils/traceEventsCache.ts | 支持 | vue-support-parent-starter/pages/logger/src/utils/traceEventsCache.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/utils/traceId.ts | 支持 | vue-support-parent-starter/pages/logger/src/utils/traceId.ts |
| 页面/视图 vue-support-parent-starter/pages/logger/src/views/AppsView.vue | 支持 | vue-support-parent-starter/pages/logger/src/views/AppsView.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/views/BlockedView.vue | 支持 | vue-support-parent-starter/pages/logger/src/views/BlockedView.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/views/ConsoleView.vue | 支持 | vue-support-parent-starter/pages/logger/src/views/ConsoleView.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/views/SearchView.vue | 支持 | vue-support-parent-starter/pages/logger/src/views/SearchView.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/views/StatsView.vue | 支持 | vue-support-parent-starter/pages/logger/src/views/StatsView.vue |
| 页面/视图 vue-support-parent-starter/pages/logger/src/views/TraceView.vue | 支持 | vue-support-parent-starter/pages/logger/src/views/TraceView.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/logger | 不支持 | 扫描依据：前端包源码 28 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~六页增强落地：Stats SSE 失败重启重试、Search 90 秒超时/取消/页内重试、Trace 空链路一键放宽、Console 断流错误区、Apps 加载失败错误区、字体回落注释补齐~~（2026-12-14，证据：`vite build` EXIT=0；定向 vue-tsc 本轮文件零命中，既有基线错误未新增）
- ~~Trace 左树右耗时进度条：左侧链路树保留，右侧详情新增按最大耗时归一的耗时条，支持开启/关闭切换~~（2026-12-14，证据：`vite build` EXIT=0；定向 vue-tsc 本轮文件零命中；最大值取当前过滤链路最大 `durationMs`，开关 localStorage 持久化）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~检索页「有数据一行不显示」修复（配合 ReTable）：页面改为显式 `layout="view"` + `:layout-switch="false"` + `:search-default-collapsed="false"`，搜索区默认展开、导出/密度/预设/应用页签可见~~（2026-12-17，证据：`vite build` EXIT=0；宿主 19098 静态伺服 + Playwright 真点：`search-rows-available rows=50`、密度 `紧凑密度 → 舒适密度` 变化成立、级别筛选/预设/快捷时间通过；根因在 `ReTableView` 虚拟化空窗口，已在 packages/ui 修复）
- ~~ReInput 定位修正的封锁页解除路径~~（2026-12-17，探针改 `.blocked-toolbar__actions .blocked-input input` 后 `blocked-unblock-cancel` 通过：确认框出现、取消后 `POST` 次数 0）

## 5. 任务：进行中

- Logger 六页生产级浏览器验收单实例复跑（开始 2026-12-14；2026-12-15 已用真实 Arthas 4.3.5 attach 探针验证后端 trace 链路与诊断日志；2026-12-16 按白名单端口分段复跑：统计 12/12、检索 13/16、链路 16/17、控制台 13/14、应用 9/9、封锁 8/9 = 71/77，详见 `D:\ch\验收报告\07-平台能力\Logger链路追踪生产级验收\Logger链路追踪生产级验收.md`；剩余项均为探针/产品缺陷待收口，未宣称整体通过）

## 6. 任务：未完成

- 日志检索「有行」前置（两层）：① **后端已修**——首屏默认查询改为从最新键倒序取 `limit` 条再翻成时间升序（新增 `KvLoggerEventStore#newestPage`，时间窗交给 `match` 过滤）；部署 194（SHA `E5B96767…`，备份 `.bak-newestpage-20261216-211454`）后四种形态实测各 5 条：`limit=5` / `+app=monitor` / `+start&end` / `+app+start&end`（修复前三者 `items:[]`）。② **前端已修**——`ReTableView` 虚拟化在容器高度未就绪时返回空窗口，导致「已加载 50 条」却一行不显示；已加「实测高度 > 0 才虚拟化 + 虚拟项为空回落全量渲染」。（2026-12-17，证据：修复前 `rows=0` 且同参 curl 返回 50 条；修复后 `rows=50`）
- 检索页 `search-rows-restored` / `row-expand` 最终通过待复跑：14:05 构建已含上述修复，但 194 在 13:0x、14:1x 两度不可达；已挂后台等待脚本，8082 连续两次 200 后自动跑 search+console 两段。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/logger/src/api/http.ts、vue-support-parent-starter/pages/logger/src/api/logger.ts、vue-support-parent-starter/pages/logger/src/api/trace.ts、vue-support-parent-starter/pages/logger/src/App.vue
- 当前有效口径：前端包 @pages/logger；入口 ./src/index.ts；依赖内部包 2 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
