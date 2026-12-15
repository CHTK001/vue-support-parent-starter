模块：@pages/task｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/task｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/task 模块（vue-support-parent-starter/pages/task，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/task/src/api/taskApi.ts | 支持 | vue-support-parent-starter/pages/task/src/api/taskApi.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/api/types.ts | 支持 | vue-support-parent-starter/pages/task/src/api/types.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/commands.ts | 支持 | vue-support-parent-starter/pages/task/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/index.ts | 支持 | vue-support-parent-starter/pages/task/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/task/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/task/src/views/DispatchManage.vue | 支持 | vue-support-parent-starter/pages/task/src/views/DispatchManage.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/task | 不支持 | 扫描依据：前端包源码 6 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~任务派发页筛选/计数/详情抽屉/自动刷新/节点空态说明落地并截图复验~~（2026-12-14，证据：`D:\ch\验收报告\02-监控\任务派发页生产级验收\任务派发页生产级验收.md` 增强复验补充节 + `04-detail-drawer.png`/`03-seed-row.png`；探针 `temp/task-page-probe/probe-prod.mjs`）
- ~~任务派发页筛选真点/关键词/暗色双验补测（34/35，业务全过）~~（2026-12-14，证据：同报告筛选/关键词/暗色补测节 + `04-filter-failed.png`/`05-keyword-empty.png`/`12-dark.png`/`result.json`，种子 `monitor-1797256843877-3`；探针 `temp/task-page-probe/probe-prod.mjs`）。
- ~~路径穿透全量误杀修复后复跑（34/35，业务全过）~~（2026-12-15，证据：报告 2026-12-15 节 + spring 提交 `45e4f85c5`；种子 `monitor-1797264015027-1`；截图 `01-home.png`…`13-deleted.png` + `result.json`）。
- ~~任务派发页干净进程全过复跑（34/34）~~（2026-12-15，证据：同报告干净进程全过复跑节 + `result.json` 34/34，种子 `monitor-1797291687201-1`；探针退出码 0）。
- ~~任务派发页测试复跑（34/35，业务全过）~~（2026-12-15，证据：同报告测试复跑节 + `result.json` 34/35，种子 `monitor-1797295694463-3`；前两轮 vite 提前停/DELETE 抖动定性为非产品问题）。

## 5. 任务：进行中

- 任务派发页增强（2026-12-15 开始）：新建派发弹窗、状态动作矩阵补成功/超时、排序与筛选计数、空/失败态、批量删除/取消、详情抽屉动作与刷新、节点独立刷新；下一步：改页面与控制器→部署→浏览器全控件复验→回写 §4/§6 与报告。

## 6. 任务：未完成

- PENDING 暂停→恢复全链路、批量删除/取消、前端分页、scatter 真实集群发现、跨机远端派发未实测（原因见验收报告「未实测项」；筛选/关键词/暗色已实测）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/task/src/api/taskApi.ts、vue-support-parent-starter/pages/task/src/api/types.ts、vue-support-parent-starter/pages/task/src/commands.ts、vue-support-parent-starter/pages/task/src/index.ts
- 当前有效口径：前端包 @pages/task；入口 src/index.ts；依赖内部包 5 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
