模块：@pages/trace｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/trace｜构建：package.json｜最后更新：2026-12-17

# @pages/trace（链路追踪页）

## 1. 模块说明

- 定位：链路追踪共享页包，给宿主壳（monitor）提供「链路列表 + Span 明细 + 链路日志」单页。
- 依赖方向：本包 → `@repo/core`（路由/提示）、`@repo/ui`（`ReButton`）、`element-plus`；运行时只调宿主同源 `/v2/logger/**`，不依赖任何后端模块坐标。
- 边界：只做「查看」，不做埋点采集、不做存储；链路标识与上下文归 `utils-support-trace-*`，日志与链路聚合归 `spring-support-logger-starter`。
- 装配入口：`src/routes/index.ts` 导出 `traceRoutes`（`/trace` → `/trace/chain`），由宿主 `src/router/index.ts` 展开；宿主 `vite.config.ts` 增加别名 `@pages/trace`。
- 协作契约：后端 `GET /v2/logger/apps`、`/v2/logger/traces`、`/v2/logger/trace/spans`、`/v2/logger/events`。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
|---|---|---|
| 链路列表（应用/来源/仅异常/条数筛选） | 支持 | `TraceView.vue` + `fetchTraces`，参数与后端 `LoggerController#traces` 一致 |
| Span 明细（抽屉内） | 支持 | `fetchSpans` 调 `/v2/logger/trace/spans`，不可用时展示后端 `message` |
| 链路日志（按 traceId 过滤） | 支持 | `fetchEvents` 调 `/v2/logger/events?traceId=` |
| 复制链路标识 / 查看详情 / 刷新 / 重试 | 支持 | `ReButton`（`CopyDocument` / `View` / `Refresh`）+ 失败重试按钮 |
| 筛选栏应用下拉数据 | 支持 | `fetchApps` 调 `/v2/logger/apps` |
| 服务链路图谱 / 检索 / Engine 存储 | 不支持 | 依赖计划中的 `spring-support-trace-starter`（`/v2/trace/**`），本页未接入 |
| 生产级浏览器验收 | 未完成 | 194 monitor 登录当前坏（utils/system jar 混合态，另一会话已回滚待成套重建），验收未执行；不是页面缺陷 |

## 3. SPI 支持矩阵

本模块无 SPI 提供与消费（纯前端页面包，经 HTTP 取数）。

## 4. 任务：已完成

- ~~新建 `@pages/trace` 页面包（package.json / tsconfig / shims / 路由 / API 客户端 / 单页视图）~~（2026-12-17，证据：4+3 个文件落盘；`pnpm install --offline` EXIT=0）
- ~~接入 monitor 宿主（`package.json` workspace 依赖 + `vite.config.ts` 别名 + `router/index.ts` 展开 `traceRoutes`）~~（2026-12-17，证据：三处编辑完成，见 `apps/vue-support-monitor-starter` 对应文件）

## 5. 任务：进行中

- 生产级浏览器验收（逐控件真点 + 截图 + `results.json`）。阻塞在 194 monitor 登录（另一会话在修 utils/system jar 混合态），恢复后按「每个控件一次断言」执行，证据落 `D:\ch\验收报告\02-监控\链路追踪页面\`。

## 6. 任务：未完成

- 「服务链路图谱 / 检索 / Engine(file) 存储」两个 Tab 待 `spring-support-trace-starter` 落地后接入。
- `pages/apm` 删除（依赖本页先验收通过，再按 §3.1 清单一次性清理 5 处引用）。

## 7. 上下文说明（大任务后必更新）

- 视图只依赖四个端点，**没有本地 mock**；后端不可达时展示 `el-alert` + 重试，空数据展示空态，不伪造「0 条」结论。
- `traceProvider` 目前只有 `logger` / `opentelemetry` 两种（后端按 `otelTraceId` 判定），筛选下拉与之对齐。
- 表格行点击即打开抽屉并并发拉 Span 与日志；抽屉标题带 traceId，便于对照截图。
- 设计口径：页面无顶部 header（沿用 koi 壳标题）；按钮统一 `ReButton`，方形图标按钮必带 `tip` + `aria-label`。
