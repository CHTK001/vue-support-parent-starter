# vue-support-monitor-starter

模块：vue-support-monitor-starter｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/apps/vue-support-monitor-starter｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：监控宿主前端壳（8848），挂载各页面包路由并提供 dev/preview 代理到 194 后端（monitor 8082、数据湖 18196）。
- 依赖方向：上游依赖 `@repo/app`、`@repo/core`、`@repo/ui` 与各 `@pages/*` 页面包；下游无（部署壳）。
- 边界：归属宿主装配（路由、代理、主题壳）；不归具体业务页面实现（各 `@pages/*` 包各自负责），不归后端业务。
- 装配入口：`src/main.ts` + `src/router/index.ts`；`vite.config.ts` 的 `createVite` 与 `server.proxy`/`preview.proxy`。
- 协作契约：页面包经路由表挂入；数据湖接口前缀 `/v2/datalake`、`/v2/delta-history` 精确代理到 18196（排在 `/v2` 之前），其余 `/v2` 走 `MS_API_TARGET`（默认 194:8082）。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 宿主装配（路由挂载、dev/preview 代理、主题壳引导） | 支持 | `src/main.ts` + `src/router/index.ts`；`vite.config.ts` 的 `createVite` 与 `server.proxy`/`preview.proxy`（见 §1 装配入口与协作契约） |
| TDUCK iframe 页面与主题同步 | 支持 | `src/views/TduckFrameView.vue`；`/tduck/**` 路由；TDUCK 集成报告 §13–§14（主题真实宿主验收 7/7，聚合 65/65） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | vue-support-monitor-starter | 不支持 | 扫描依据：前端包源码 13 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~preview 代理补数据湖两条精确前缀~~（2026-12-13，证据：`vite.config.ts:942`；`dist` 含 `HistoryView-*`）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~ProcessHost 浮层关闭回调适配 `taskId?: string` 契约~~（2026-12-21，证据：`src/components/ProcessHost.vue` 增加 `handleProcessClose`；`temp/tsc-monitor-focus/tsconfig.json` 定向 `vue-tsc` EXIT=0）
- ~~TDUCK iframe Koi 主题令牌同步与首帧消息顺序修正~~（2026-12-21，证据：真实 8848 宿主亮/暗主题 7/7；TDUCK 集成报告 §14；生产构建与 tduck-api package 均 EXIT=0）

## 5. 任务：进行中

- 宿主定向类型检查收口（开始 2026-12-21）：本轮触碰的 ProcessHost、Meta2D、OAuth、离线 Worker 文件定向检查 EXIT=0；monitor 全量宿主检查在约 4GB Node 堆上限触发 OOM，不能作为源码诊断；system 仍被既有 monitor cards 依赖图阻塞。
- 数据历史页生产级浏览器验收（2026-12-13 开始，阻塞：8082 引导 502、Obscura 对 dev 页挂载超时；下一步：8082 就绪后复用既有通道登录进历史页真点三口径并落图）
- 增强验收跟进（2026-12-14 开始，下一步：后端整包部署到新数据源后在共享 8848 真点复验分页/导出/区间回放；socket 宿主装配另行评估）
- 顶栏大屏入口与弹出层生产级浏览器验收（2026-12-14 开始；当前阻塞：8082 启动失败/登录链路不稳定、8848 预构建哈希漂移；下一步：8082 单次稳定就绪后重跑 `accept-final.mjs` 并归档截图）
## 6. 任务：未完成

- 数据历史页浏览器真点截图（原因：同上；前置：8082 就绪，或 8848 空窗时在 8848 本端口同命令起 preview 跑完即停）
- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`vite.config.ts`（`createVite`、精确前缀代理）、`src/router/index.ts`（页面包路由挂载）、`src/main.ts`（引导）。
- TDUCK 集成：`src/views/TduckFrameView.vue` 负责 iframe、令牌与 Koi 主题同步；令牌消息应最后发，因为 TDUCK 首帧收到 token 可能 reload。主题覆盖在独立 TDUCK 仓库 `tduck-front/src/assets/styles/embed-theme.scss`，只匹配 `html.tduck-embed`。
- 当前有效口径：前端验收复用共享 8848，不另起私有端口；8082 在 194（`MonitorBackend`），18196 在 194（`DatalakeBackend`）；preview 与 dev 共用同一份 proxy。
- 易踩坑：精确前缀必须排在 `/v2` 之前，否则落 8082 404；dev 启动预编译与 HMR 会让 Obscura 导航超时，交互验收优先构建产物或既有登录态通道；8848 多会话轮换，验收前先核对属主与引导 200。
- 最近一次大任务结论：数据湖四页已在共享 8848 真实验收（2026-12-11~12）；历史页接口已修复部署（2026-12-13），浏览器层待补（2026-12-14）。
