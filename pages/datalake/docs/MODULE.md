模块：@pages/datalake｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/datalake｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：数据湖控制台页面包（总览、服务管理/配置、订阅管理、编排管理、数据历史），后端为独立部署壳 `spring-api-support-datalake-starter`（默认 18196），前端经宿主 vite 代理同源访问。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`；下游由 monitor 宿主经 `datalakeRoutes` 挂载。与采集（collect）分进程：抓取侧只经 `datalake` 输出节点投递，本包不依赖 collect 进程状态。
- 边界：归本模块的是管线/服务/订阅/历史的呈现与管理调用；不归本模块的是编排执行、采集实例生命周期判定与落库（归后端 datalake starter）。见规则.md R1/R2：前端只调 `/v2/datalake/**` 契约，不直连数据湖表、不在前端重算管线状态。
- 装配入口：`src/routes/index.ts`（`datalakeRoutes`，含隐藏服务配置页 `/datalake/services/:id` 与旧投递配置页 `/datalake/console`）、`src/api/datalakeApi.ts`（唯一请求口）。
- 协作契约（与相邻模块）：端点仅在宿主 `datalake.enabled=true` 时装配，未启用整体 404，页面据 `DatalakeError.status === 404` 呈现「数据中台未启用」空态；鉴权走宿主统一 Bearer（`Authorization` + 同源），无免鉴权白名单；实时计数走 SSE `/v2/datalake/stream`（总览与服务管理页），socket 未接。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 总览（服务全景图 + SSE 实时计数） | 支持 | `src/views/OverviewView.vue`（`EventSource /v2/datalake/stream`，连线动画按计数增长点亮）；浏览器未实测 |
| 服务管理（新建/启停/删除/状态） | 支持 | `src/views/ServiceManageView.vue`；启动失败回 `200 + data.error` 时前端抛业务错误，不冒充已启动 |
| 服务配置（采集器卡片：被动 HTTP/主动 script·glue、SPI 枚举、编排与 Sink、保存并启动） | 支持 | `src/views/ServiceConfigView.vue`（引擎默认优先 `groovy` 再取首项；后端引擎名大写时小写重试） |
| 订阅管理（禁用/启用、位点重放含区间弹窗、删除） | 支持 | `src/views/SubscriptionView.vue`；区间重放调 `replaySubscriber(from,to)`，筛选走路由 query |
| 编排管理（管线表、展开图、模板/克隆/导入导出） | 支持 | `src/views/PipelineManageView.vue` 复用 `PipelineEditor`；展开行走 ReFlowGraph |
| 数据历史（后端分页、翻页、CSV 导出、分片展示） | 支持 | `src/views/HistoryView.vue` 接 `/range-page`、`/export`、`/shards`（2026-12-14 已完成行见 §4） |
| 旧投递配置页 | 降级 | `src/views/DatalakeView.vue` 经隐藏路由 `/datalake/console`（`showLink:false`）保留，菜单不暴露 |
| 端到端真链路（入站→四段编排→落库/webhook） | 未实测 | 本轮未起后端；阻塞见 §5（数据源已归 192.168.200.200 Docker，验证码 KV 落点与整包部署待核实） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/datalake | 不支持 | 前端页面包无 `META-INF/extensions` 索引与 `@Spi` 实现；后端 `StageProcessor`/`ActiveCollector` SPI 经 `GET /v2/datalake/spi?kind=...` 目录接口枚举（别名大写归一），前端不注册 SPI |

## 4. 任务：已完成

- ~~数据湖生产级浏览器验收五段复跑~~（2026-12-14，证据：`results2-service/subscription/pipeline/overview/live.json` 全过（12/9/6/6/9 项断言），截图在 `D:\ch\验收报告\03-数据中心\数据湖\生产级浏览器验收-证据\shots\`，验后接口无 `acc-*` 残留）
- ~~历史页增强（后端分页、前台一页翻页、真实 CSV 导出、日期时间选择器、分片行数/跨度展示、筛选入 URL）~~（2026-12-14，证据：`HistoryView.vue` 接 `/range-page`、`/export`、`/shards`；定向 vue-tsc 仅余既有基线噪声）
- ~~订阅区间回放弹窗 + 筛选入 URL~~（2026-12-14，证据：`SubscriptionView.vue` 区间重放调 `replaySubscriber(from,to)`；筛选走路由 query）
- ~~服务卡事件总数兜底展示~~（2026-12-14，证据：`ServiceManageView.vue` 在收/投外增事件总数）
- ~~历史三口径+默认分页+导出、订阅启停/删除取消、区间回放后端闭环 生产级真点~~（2026-12-14，证据：验收报告《数据湖四页面验收》§8.2/§8.4，截图 `07*-生产级.png`/`08*-生产级.png`，结果 `09-生产级复跑-result.json`；一次性对象按精确 ID 删除并回读归零）
- ~~历史页 pageSize 未入 URL 缺陷二次修复（源码）~~（2026-12-14，证据：`HistoryView.vue` 查询不再改写 URL、仅挂载时恢复一次并去掉下拉双写，本轮净减 18 行，编码 `BOM=0 FFFD=0`；旧 preview 产物上仍复现原缺陷，浏览器复验待新构建）

## 5. 任务：进行中

- 增强真点复验（2026-12-14 开始）：历史三口径、默认每页分页、导出，订阅区间回放弹窗取消/启停/删除取消已真点闭环（见 §4）；剩余 `pageSize=10` 分页与回放弹窗「开始重放」点击路径未闭环。当前阻塞：`dist` 已含二次修复（22:55 构建），但 9222/9333 新页直达登录页始终 `#app` 0 子节点未挂载（截图 `08e-登录挂载.png` 全白，无滑块/二次认证），8848 属主亦在导航瞬间多次轮换回收（`10061`/导航超时，evaluate 恒 null）。下一步：稳定登录态通道在共享 8848 就绪后复跑切 10 翻页与弹窗确认投递，再回写 §4。
- 历史页分页 pageSize 未入 URL 修复复验（2026-12-14 开始，阻塞同上：待含修复的新构建复跑 `temp/dl-ui/prod-accept3.mjs`）

## 6. 任务：未完成

- 功能矩阵各行「支持」待浏览器证据升级（原因：本轮仅按路由/API 源码扫描填充；前置：§5 验收完成后回写证据）
- socket 实时推送未接（原因：数据湖宿主不带 socket-starter，总览只走 SSE；前置：宿主加依赖并做桥接）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/api/datalakeApi.ts`（唯一请求口与信封剥壳）、`src/routes/index.ts`（七条路由）、`src/views/OverviewView.vue`/`ServiceManageView.vue`（SSE 实时）、`ServiceConfigView.vue`（SPI 枚举建采集器）、`PipelineManageView.vue`（编排表+展开图）。
- 当前有效口径：后端未启用时端点整体 404，页面必须呈现「未启用」空态而非空表冒充无数据；脚本引擎名一律小写比较（后端目录返回大写如 `GROOVY`，原样落库会解析不到）；服务保存启动失败后端回 `data.error`，前端必须检查并报错。
- 易踩坑：隐藏路由（服务配置页/旧 console）必须保留在路由表只控菜单显隐，宿主按 `showLink` 过滤时曾把服务配置页整条删掉导致新建服务 404；ReFlowGraph 必须显式传 `node-types` 且等容器出图后再断言；SSE 长连接会占满同域连接池，验收探针需屏蔽 `/stream` 或单独处理。
- 最近一次大任务结论：2026-12-14 补实模块说明与功能/SPI 矩阵（按路由与 API 源码扫描）；同日生产级复跑已闭环历史三口径、默认分页、导出与订阅启停/删除取消/区间回放后端（报告 §8.2/§8.4），`pageSize=10` 与回放弹窗确认点击待新构建复验（§8.5）。
