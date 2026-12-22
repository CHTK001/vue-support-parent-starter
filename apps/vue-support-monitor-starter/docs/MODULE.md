# vue-support-monitor-starter

模块：vue-support-monitor-starter｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/apps/vue-support-monitor-starter｜构建：package.json｜最后更新：2026-12-22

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
| TDUCK iframe 页面与主题同步 | 支持 | `src/views/TduckFrameView.vue`；`/tduck/**` 路由；TDUCK 集成报告 §13–§14（主题与布局真实宿主验收 8/8，聚合 66/66） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | vue-support-monitor-starter | 不支持 | 扫描依据：前端包源码 13 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~preview 代理补数据湖两条精确前缀~~（2026-12-13，证据：`vite.config.ts:942`；`dist` 含 `HistoryView-*`）
- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~ProcessHost 浮层关闭回调适配 `taskId?: string` 契约~~（2026-12-21，证据：`src/components/ProcessHost.vue` 增加 `handleProcessClose`；`temp/tsc-monitor-focus/tsconfig.json` 定向 `vue-tsc` EXIT=0）
- ~~TDUCK iframe Koi 主题令牌同步、工作区间距与高度收口~~（2026-12-22，证据：真实 8848 宿主主题与布局 8/8；内容框 1184×770、内层 8px；TDUCK 集成报告 §14；生产构建与 tduck-api package 均 EXIT=0）

- ~~壳层官方 Logo 与去边框顶栏（group/vertical 顶栏与页签条同页面底色、侧栏/页签去壳层边框）~~（2026-12-22，证据：`app.yaml` 品牌/登录 logo 指向 `/images/guada_logo*.png` + `src/styles/pages.css` 壳层令牌/边框覆盖；dist-argus19 构建 rc=0；`temp/argus-accept/shell-verify2.mjs` 7/7 PASS（group 布局 header/main/tabs 均 rgb(242,243,245)、aside borderRight 0px、tabs borderTop 0px、侧栏与登录页命中 `/images/guada_logo.png` 800×800）；截图 `V18-壳层官方logo与顶栏底色.png`/`V19-登录页官方logo.png` 归档 `D:\ch\验收报告\02-监控\主机画像Argus复刻\`）

- ~~顶栏/登录 Logo 去壳独立图标 + 主机画像顶部 KPI 与表格列可见性收口~~（2026-12-22，证据：`app.yaml` `appConfig.logoUrl` 统一 `/images/guada_logo.png`；dist-argus28 构建 rc=0；`temp/argus-accept/top-cols-verify.mjs` **10/10 PASS**——登录页 Logo 容器 `bg=rgba(0,0,0,0)/shadow=none/border=0/padding=0`、natural 800×800；主机详情 5 张 KPI 值 `sw=cw=139` 无截断（内存 `7.6 / 7.7 GB`、磁盘 `195.7 MB/s`，磁盘/网络子项整项折行）；进程表 8 列 `名称,PID,CPU,内存,磁盘读取,磁盘写入,I/O,线程` 列宽合计 806 = 容器 806，无右侧裁切与横向溢出，磁盘读取/写入/I/O 有真实速率（36 个非空单元格）；磁盘视图 5 列 806=806；截图 `V18-壳层官方logo与顶栏底色.png`/`V19-登录页官方logo.png`/`V21-磁盘视图-列全可见.png`、`top-cols-results.json` 归档 `D:\ch\验收报告\02-监控\主机画像Argus复刻\`）

## 5. 任务：进行中

- TDUCK iframe 完整业务验收（开始 2026-12-22）：真实宿主登录后 TDUCK iframe 已到项目工作台并创建专用验收表单；待完成发布、提交、数据回读和清理。若 monitor 8082 短暂 000 先等待恢复。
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
- 壳层外观（2026-12-22 用户定版）：默认 `group` 布局（`src/main.ts` 未主动选布局时设 `layout=group`）顶栏/页签条与页面底色同色（`--koi-surface-header: var(--koi-surface-page)` + `.layout-tabs-bar` 背景+去 `border-top`），侧栏去右边框（`--el-aside-border-right-color: transparent` + `border-right: 0`）；季节皮肤/头部反转不覆盖，内容卡片边框保留。品牌 Logo 统一用官方 `/images/guada_logo.png`（`loginConfig.logoUrl`；`appConfig` 另配小图/大图/favicon）；后台 `LogoUrl` 留空语义=系统内置 Logo，由 `packages/config/src/loader.ts` 与 `packages/core/src/setting.ts` 跳过空串，避免把 app.yaml 品牌图覆盖回占位图。
