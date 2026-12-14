模块：@pages/logger｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/logger｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：日志控制台页面包（Stats/Search/Trace/Console/Apps/Blocked），对接 `/v2/logger/**`。
- 依赖方向：上游（本模块依赖）`@repo/ui`、`@repo/core`、element-plus；下游（依赖本模块）monitor 宿主挂路由、独立 logger 壳直跑。
- 边界：归属本模块的是六页展示、筛选草稿/提交、SSE 实时流与链路下钻；不归属后端日志采集、trace 聚合与频控规则（见规则.md R1/R2）。
- 装配入口：`src/main.ts`（独立）、`src/routes/index.ts`（宿主挂载）、`src/router/index.ts`（独立 hash 路由）。
- 协作契约（与相邻模块）：经 `src/api/logger.ts` 调后端；筛选状态经 URL query 同步，宿主按 fullPath 重建组件时由 setup 预置还原。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| Stats 统计概览与覆盖率卡 | 支持 | `StatsView.vue` + `/v2/logger/stats`、`/stats/stream`；SSE 失败走 `ReErrorState` 重试重启流 |
| Search 检索（导出/预设/密度/精确 Logger/仅带链路） | 支持 | `SearchView.vue`；loader 90 秒超时、切条件 abort、页内 `ReErrorState` 重试 |
| Trace 链路列表与详情 | 支持 | `TraceView.vue`；空链路一键放宽到近 24 小时并清来源/错误过滤；右侧耗时条按当前过滤链路最大耗时归一（100%），左树迷你条同口径，开关持久化 |
| Console 实时流 | 支持 | `ConsoleView.vue`；断流页内错误区 + 立即重连 |
| Apps 应用实例 | 支持 | `AppsView.vue`；加载失败页内错误区，不再把失败说成尚无上报 |
| Blocked SDK 封锁管理 | 支持 | `BlockedView.vue`；加载失败保留已有数据并可重试 |
| 中文字体回落 | 降级 | `logger.css`/`tokens.css` 字体栈含 `Microsoft YaHei/PingFang SC`；Segoe UI 只含拉丁，Obscura 截图须带 `--font-dir` 或系统字体窗口才可读 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 待扫描填充 | - | - | @pages/logger | 未实测 | 待扫 `META-INF/extensions` 索引与 `@Spi` 后填 |

## 4. 任务：已完成

- ~~六页增强落地：Stats SSE 失败重启重试、Search 90 秒超时/取消/页内重试、Trace 空链路一键放宽、Console 断流错误区、Apps 加载失败错误区、字体回落注释补齐~~（2026-12-14，证据：`vite build` EXIT=0；定向 vue-tsc 本轮文件零命中，既有基线错误未新增）
- ~~Trace 左树右耗时进度条：左侧链路树保留，右侧详情新增按最大耗时归一的耗时条，支持开启/关闭切换~~（2026-12-14，证据：`vite build` EXIT=0；定向 vue-tsc 本轮文件零命中；最大值取当前过滤链路最大 `durationMs`，开关 localStorage 持久化）

## 5. 任务：进行中

- Logger 六页生产级浏览器验收单实例复跑（开始 2026-12-14；阻塞：8848 preview 单实例稳定性，下一步先验 Stats 单页）

## 6. 任务：未完成

- 功能矩阵与 SPI 矩阵待扫描填充（原因：模块文档新建；前置：扫端点/入口与 SPI 索引后逐行填依据）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：
- 当前有效口径：
- 易踩坑：
- 最近一次大任务结论：
