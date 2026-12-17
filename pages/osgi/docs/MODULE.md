模块：@pages/osgi｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/osgi｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/osgi 模块（vue-support-parent-starter/pages/osgi，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/api/osgiApi.ts | 支持 | vue-support-parent-starter/pages/osgi/src/api/osgiApi.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/commands.ts | 支持 | vue-support-parent-starter/pages/osgi/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/components/OsgiArchGraph.vue | 支持 | vue-support-parent-starter/pages/osgi/src/components/OsgiArchGraph.vue |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/design-preview/PreviewShell.vue | 支持 | vue-support-parent-starter/pages/osgi/src/design-preview/PreviewShell.vue |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/index.ts | 支持 | vue-support-parent-starter/pages/osgi/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/install.ts | 支持 | vue-support-parent-starter/pages/osgi/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/osgi/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/types/osgi.ts | 支持 | vue-support-parent-starter/pages/osgi/src/types/osgi.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/utils/osgiState.ts | 支持 | vue-support-parent-starter/pages/osgi/src/utils/osgiState.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/views/osgiDisplay.ts | 支持 | vue-support-parent-starter/pages/osgi/src/views/osgiDisplay.ts |
| 页面/视图 vue-support-parent-starter/pages/osgi/src/views/OsgiView.vue | 支持 | vue-support-parent-starter/pages/osgi/src/views/OsgiView.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/osgi | 不支持 | 扫描依据：前端包源码 11 个文件内 @Spi/ServiceProvider 命中 2 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~左舱重内容与中舱底部清单迁入右侧 ReTab（四页）~~（2026-12-16，证据：浏览器实测 `layout 7/7`、`log 14/14`、`svc 7/8`，报告 §十一）
- ~~25D 缩放被 resize 重置（六钮点后恒 60%）~~（2026-12-16，证据：`engine-25d` 新增 `initialFitDone`，复验缩放真实变化 `4 节点 / 3 连线 / 74%`，`diag` 8/9）
- ~~导出 PNG/JSON 未触发下载~~（2026-12-16，证据：探针改真实 locator 点击后 `flow.png`/`flow.json` 真实下载）

## 5. 任务：进行中

- 剩余分段复跑（`list/drawer/depot/ops`）：受 194 数据窗口与登录页冷启抖动影响（`namedRows=0`、登录页无按钮），需在后端三连 200 窗口复跑并回填报告 §十一。已过：`layout 7/7`、`log 14/14`、`svc 7/8`、`diag 8/9`。
- 进页空态区分「读取失败（可重试）」与「确实为空」。

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/osgi/src/api/osgiApi.ts、vue-support-parent-starter/pages/osgi/src/commands.ts、vue-support-parent-starter/pages/osgi/src/components/OsgiArchGraph.vue、vue-support-parent-starter/pages/osgi/src/design-preview/PreviewShell.vue
- 当前有效口径：前端包 @pages/osgi；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
