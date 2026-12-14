# vue-support-monitor-starter

模块：vue-support-monitor-starter｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/apps/vue-support-monitor-starter｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：监控宿主前端壳（8848），挂载各页面包路由并提供 dev/preview 代理到 194 后端（monitor 8082、数据湖 18196）。
- 依赖方向：上游依赖 `@repo/app`、`@repo/core`、`@repo/ui` 与各 `@pages/*` 页面包；下游无（部署壳）。
- 边界：归属宿主装配（路由、代理、主题壳）；不归具体业务页面实现（各 `@pages/*` 包各自负责），不归后端业务。
- 装配入口：`src/main.ts` + `src/router/index.ts`；`vite.config.ts` 的 `createVite` 与 `server.proxy`/`preview.proxy`。
- 协作契约：页面包经路由表挂入；数据湖接口前缀 `/v2/datalake`、`/v2/delta-history` 精确代理到 18196（排在 `/v2` 之前），其余 `/v2` 走 `MS_API_TARGET`（默认 194:8082）。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 宿主路由与菜单装配 | 支持 | `src/router/index.ts`；8848 登录后菜单可见（历史验收 62 项） |
| dev 代理（8082/18196 精确前缀） | 支持 | `vite.config.ts:663` 起；`curl /v2/delta-history/overview` 经 8848 返回 200 |
| preview 代理与 dev 同口径 | 支持 | `vite.config.ts:942` 起（2026-12-13 补两条数据湖前缀，与 dev 一致） |
| 数据湖四页 + 历史页路由 | 支持 | `@pages/datalake` 路由表；四页截图 `01-06` PASS（历史验收 §3） |
| 数据历史页浏览器真点 | 未实测 | 登录态已激活历史页并回读总览（2026-12-14 截图 `07-数据历史.png`）；表格行因动态模块加载失败未渲染，三口径断言未齐 |
| 构建产物 `dist` | 支持 | `dist/assets/HistoryView-*` 已生成（2026-12-14） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | 本模块 | 不支持 | 前端宿主壳不走 `ServiceProvider` SPI；`grep -r ServiceProvider apps/vue-support-monitor-starter/src` 零命中（2026-12-14 核对），业务经 HTTP 契约与页面包组件协作 |

## 4. 任务：已完成

- ~~preview 代理补数据湖两条精确前缀~~（2026-12-13，证据：`vite.config.ts:942`；`dist` 含 `HistoryView-*`）

## 5. 任务：进行中

- 数据历史页生产级浏览器验收（2026-12-13 开始，阻塞：8082 引导 502、Obscura 对 dev 页挂载超时；下一步：8082 就绪后复用既有通道登录进历史页真点三口径并落图）
- 增强验收跟进（2026-12-14 开始，下一步：后端整包部署到新数据源后在共享 8848 真点复验分页/导出/区间回放；socket 宿主装配另行评估）
- 顶栏大屏入口与弹出层生产级浏览器验收（2026-12-14 开始；当前阻塞：8082 启动失败/登录链路不稳定、8848 预构建哈希漂移；下一步：8082 单次稳定就绪后重跑 `accept-final.mjs` 并归档截图）
- 功能矩阵与 SPI 矩阵待扫描填充（原因：模块文档新建；前置：扫端点/入口与 SPI 索引后逐行填依据，当前 §2/§3 已有行除外）

## 6. 任务：未完成

- 数据历史页浏览器真点截图（原因：同上；前置：8082 就绪，或 8848 空窗时在 8848 本端口同命令起 preview 跑完即停）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`vite.config.ts`（`createVite`、精确前缀代理）、`src/router/index.ts`（页面包路由挂载）、`src/main.ts`（引导）。
- 当前有效口径：前端验收复用共享 8848，不另起私有端口；8082 在 194（`MonitorBackend`），18196 在 194（`DatalakeBackend`）；preview 与 dev 共用同一份 proxy。
- 易踩坑：精确前缀必须排在 `/v2` 之前，否则落 8082 404；dev 启动预编译与 HMR 会让 Obscura 导航超时，交互验收优先构建产物或既有登录态通道；8848 多会话轮换，验收前先核对属主与引导 200。
- 最近一次大任务结论：数据湖四页已在共享 8848 真实验收（2026-12-11~12）；历史页接口已修复部署（2026-12-13），浏览器层待补（2026-12-14）。
