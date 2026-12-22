模块：@pages/trace｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/trace｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：日志控制台页面包（Stats/Search/Trace/Console/Apps/Blocked），对接 `/v2/logger/**`。
- 依赖方向：上游（本模块依赖）`@repo/ui`、`@repo/core`、element-plus；下游（依赖本模块）monitor 宿主挂路由、独立 trace 壳直跑。
- 边界：归属本模块的是六页展示、筛选草稿/提交、SSE 实时流与链路下钻；不归属后端日志采集、trace 聚合与频控规则（见规则.md R1/R2）。
- 装配入口：`src/main.ts`（独立）、`src/routes/index.ts`（宿主挂载）、`src/router/index.ts`（独立 hash 路由）。
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：经 `src/api/logger.ts` 调后端；筛选状态经 URL query 同步，宿主按 fullPath 重建组件时由 setup 预置还原。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/trace/src/api/http.ts | 支持 | vue-support-parent-starter/pages/trace/src/api/http.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/api/logger.ts | 支持 | vue-support-parent-starter/pages/trace/src/api/logger.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/api/trace.ts | 支持 | vue-support-parent-starter/pages/trace/src/api/trace.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/App.vue | 支持 | vue-support-parent-starter/pages/trace/src/App.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/commands.ts | 支持 | vue-support-parent-starter/pages/trace/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/CopyButton.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/CopyButton.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/IngestGuide.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/IngestGuide.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/LevelTag.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/LevelTag.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/LoggerLayout.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/LoggerLayout.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/MethodDiagnosticPanel.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/MethodDiagnosticPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/SpanTracePanel.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/SpanTracePanel.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/components/TraceEventDetail.vue | 支持 | vue-support-parent-starter/pages/trace/src/components/TraceEventDetail.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/index.ts | 支持 | vue-support-parent-starter/pages/trace/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/install.ts | 支持 | vue-support-parent-starter/pages/trace/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/main.ts | 支持 | vue-support-parent-starter/pages/trace/src/main.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/router/index.ts | 支持 | vue-support-parent-starter/pages/trace/src/router/index.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/trace/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/utils/format.ts | 支持 | vue-support-parent-starter/pages/trace/src/utils/format.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/utils/navigation.ts | 支持 | vue-support-parent-starter/pages/trace/src/utils/navigation.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/utils/spanTree.ts | 支持 | vue-support-parent-starter/pages/trace/src/utils/spanTree.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/utils/traceEventsCache.ts | 支持 | vue-support-parent-starter/pages/trace/src/utils/traceEventsCache.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/utils/traceId.ts | 支持 | vue-support-parent-starter/pages/trace/src/utils/traceId.ts |
| 页面/视图 vue-support-parent-starter/pages/trace/src/views/AppsView.vue | 支持 | vue-support-parent-starter/pages/trace/src/views/AppsView.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/views/BlockedView.vue | 支持 | vue-support-parent-starter/pages/trace/src/views/BlockedView.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/views/ConsoleView.vue | 支持 | vue-support-parent-starter/pages/trace/src/views/ConsoleView.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/views/SearchView.vue | 支持 | vue-support-parent-starter/pages/trace/src/views/SearchView.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/views/StatsView.vue | 支持 | vue-support-parent-starter/pages/trace/src/views/StatsView.vue |
| 页面/视图 vue-support-parent-starter/pages/trace/src/views/TraceView.vue | 支持 | vue-support-parent-starter/pages/trace/src/views/TraceView.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/trace | 不支持 | 扫描依据：前端包源码内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~六页增强落地：Stats SSE 失败重启重试、Search 90 秒超时/取消/页内重试、Trace 空链路一键放宽、Console 断流错误区、Apps 加载失败错误区、字体回落注释补齐~~（2026-12-14，证据：`vite build` EXIT=0；定向 vue-tsc 本轮文件零命中，既有基线错误未新增）
- ~~Trace 左树右耗时进度条：左侧链路树保留，右侧详情新增按最大耗时归一的耗时条，支持开启/关闭切换~~（2026-12-14，证据：`vite build` EXIT=0；定向 vue-tsc 本轮文件零命中；最大值取当前过滤链路最大 `durationMs`，开关 localStorage 持久化）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~检索页「有数据一行不显示」修复（配合 ReTable）：页面改为显式 `layout="view"` + `:layout-switch="false"` + `:search-default-collapsed="false"`，搜索区默认展开、导出/密度/预设/应用页签可见~~（2026-12-17，证据：`vite build` EXIT=0；宿主 19098 静态伺服 + Playwright 真点：`search-rows-available rows=50`、密度 `紧凑密度 → 舒适密度` 变化成立、级别筛选/预设/快捷时间通过；根因在 `ReTableView` 虚拟化空窗口，已在 packages/ui 修复）
- ~~ReInput 定位修正的封锁页解除路径~~（2026-12-17，探针改 `.blocked-toolbar__actions .blocked-input input` 后 `blocked-unblock-cancel` 通过：确认框出现、取消后 `POST` 次数 0）
- ~~检索页吃满高度 + 进页面即有数据~~（2026-12-17，`SearchView` 去掉 `layout-table.minHeight:0` 改 `fill:true`（minHeight 会关掉 ReTable fill，卡片只到内容高度、下方大片留白）、`.search-results` 改列方向、`presetFromRoute` 无 URL 条件时按最近 24 小时自动检索（缺省窗不写 URL 避免首屏路由重建）、`resetSearch` 同口径；空态文案按「检索中/窗口内无日志/无筛选」三态区分；证据：定向 vue-tsc 触碰文件零新增错误）
- ~~链路页排版与详情加载收口~~（2026-12-17，快捷时间范围改横排（原竖排 5 行把工具条顶成两行半）；链路根行改两行堆叠，traceId 不再被压成 0 宽、时间只显示 `HH:mm:ss`（完整起止进 `title`）、展开图标与内容基线对齐；详情 traceId 单行省略 + `title`；耗时读数 `min-width:0` 可省略；`loadTraceEvents` 加 20 秒兜底超时，超时落 `ReErrorState` 可重试；事件查询带上链路自身 `firstTs/lastTs` 窗口，后端扫到窗口起点即收口）
- ~~方法诊断缺项无反馈~~（2026-12-17，`MethodDiagnosticPanel` 去掉「按钮禁用」打发，点击时按缺哪一项给可读提示）
- ~~后端 `newestPage` 扫描无上限~~（2026-12-17，`KvLoggerEventStore#newestPage` 加 `TRACE_SCAN_MAX` 预算 + 「键内时间戳早于窗口起点即收口」，升序分支补窗口终点收口；此前按 `traceId` 查一条旧链路会把整张事件表扫穿，界面表现为详情区永远转圈。`mvn -o -q compile -pl spring-support-logger-starter` EXIT=0）
- ~~SDK 封锁页改名「日志防火墙」~~（2026-12-18，菜单/路由/命令/独立壳侧栏/页面标题与文案统一：`routes/index.ts`、`router/index.ts`、`commands.ts`、`components/LoggerLayout.vue`、`views/BlockedView.vue`；功能语义不变，仍是频控拦截台账与解除入口）
- ~~链路追踪新增「树」布局（单栏 lazy 展开）~~（2026-12-18，工具条「布局」分段 `分栏 / 树`（localStorage `logger:trace:layout`）；树模式只渲染一栏，链路根点击/展开时按 `firstTs~lastTs` 时间窗懒加载事件并缓存（`treeChildren`），展开态用 `default-expanded-keys` 在数据替换后保持；点击事件复用详情抽屉，不再需要右侧分析区）

## 5. 任务：进行中

- 迁移后定向类型检查复跑（开始 2026-12-21）：当前页面包检查仍被 `@repo/theme/koi/.../paletteRegistry` 路径未解析与 `@repo/assets/file-icons` 既有依赖错误阻塞；TraceView 自身未发现新的 SFC 语法阻断。

- Logger 六页生产级浏览器验收单实例复跑（开始 2026-12-14；2026-12-15 已用真实 Arthas 4.3.5 attach 探针验证后端 trace 链路与诊断日志；2026-12-16 按白名单端口分段复跑：统计 12/12、检索 13/16、链路 16/17、控制台 13/14、应用 9/9、封锁 8/9 = 71/77，详见 `D:\ch\验收报告\07-平台能力\Logger链路追踪生产级验收\Logger链路追踪生产级验收.md`；剩余项均为探针/产品缺陷待收口，未宣称整体通过）

## 6. 任务：未完成

- 日志检索「有行」前置（两层）：① **后端已修**——首屏默认查询改为从最新键倒序取 `limit` 条再翻成时间升序（新增 `KvLoggerEventStore#newestPage`，时间窗交给 `match` 过滤）；部署 194（SHA `E5B96767…`，备份 `.bak-newestpage-20261216-211454`）后四种形态实测各 5 条：`limit=5` / `+app=monitor` / `+start&end` / `+app+start&end`（修复前三者 `items:[]`）。② **前端已修**——`ReTableView` 虚拟化在容器高度未就绪时返回空窗口，导致「已加载 50 条」却一行不显示；已加「实测高度 > 0 才虚拟化 + 虚拟项为空回落全量渲染」。（2026-12-17，证据：修复前 `rows=0` 且同参 curl 返回 50 条；修复后 `rows=50`）
- 检索页 `search-rows-restored` / `row-expand` 最终通过待复跑：14:05 构建已含上述修复，但 194 在 13:0x、14:1x 两度不可达；已挂后台等待脚本，8082 连续两次 200 后自动跑 search+console 两段。
- **宿主 dist 构建被他人在途改动阻断（2026-12-17）**：`apps/vue-support-monitor-starter` 执行 `vite build` 报 `[UNLOADABLE_DEPENDENCY] Could not load ../../pages/system/api/systemApi / .../views/components/ReEChart.vue`（`os error 3`），来自 `pages/policy` 的 import；两个目标文件当前都在磁盘上，判定是并发会话改文件时的瞬时窗口，重跑观察。阻断期间 UI 复验走**源码 dev 实例**（`/@fs/` 取源码确认身份），不经 dist。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/trace/src/api/http.ts、vue-support-parent-starter/pages/trace/src/api/logger.ts、vue-support-parent-starter/pages/trace/src/api/trace.ts、vue-support-parent-starter/pages/trace/src/views/TraceView.vue
- 当前有效口径：前端包 @pages/trace；入口 ./src/index.ts；依赖内部包 2 个
- 易踩坑：
  - **ReTable 的 `layoutTable.minHeight` 会关掉 fill**（`hasMinHeight → fillActive=false`），页面卡片就只到内容高度、下方留一大片空白；要「吃满父容器」必须不传 minHeight（或显式 `fill:true`），父链没有确定高度时组件自己按最近滚动容器量像素高度补偿。
  - **链路树行不能单行挤**：`traceId` 可伸缩、时间/指标不可伸缩，单行时 flex 先把 traceId 压成 0 宽、再把时间截成半截；已改两行（标识 + 时间 / 指标 + 标签），时间只显示 `HH:mm:ss`、完整起止进 `title`。
  - **检索页进页面要有缺省时间窗**（最近 24 小时，不写 URL），否则首屏是「空条件整表扫描」；重置也按同一缺省窗，不要退化成不限时间。
  - **链路详情必须带窗口**：`/events?traceId=` 不带 `start/end` 时后端倒序扫描要凑满 `limit` 条匹配，旧链路能把整张表扫穿（详情区永远转圈）；页面用行的 `firstTs/lastTs`（直查退回工具条时间范围）传窗口，并给 20 秒兜底超时落 `ReErrorState`。
  - **树模式的「懒展开」是数据层实现，不是 el-tree 的 lazy**：ReTree 的 `lazy` 只对非 local 数据源生效（`:data` 走本地数组），所以给链路根挂一个占位子节点 + 首次展开时取数替换 `children`；替换 `:data` 会让 el-tree 重建节点、展开态丢失，必须用 `default-expanded-keys` 把展开中的链路 key 补回。
  - **页面组件一律显式 import，不要依赖全局注册**：`ReSegmented` 在宿主里被 `installUi` 全局注册，独立 trace 壳没装全局组件时会渲染成 `<resegmented>` 未知标签（控件整块不显示、无报错）。新增 Re* 组件时先补 import 再谈样式。
- 最近一次大任务结论：2026-12-17 按截图反馈修 UI（检索吃满高度/自动检索、链路树两行与详情加载收口、方法诊断缺项提示），同时补后端 `newestPage` 扫描预算；`mvn -o -q compile -pl spring-support-logger-starter` EXIT=0。
