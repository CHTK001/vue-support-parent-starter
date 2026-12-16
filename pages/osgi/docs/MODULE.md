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

## 5. 任务：进行中

- P0/P1 增强浏览器验收（2026-12-15 开始；四项增强代码已落、SFC parse errors=0、编码 BOM=0/FFFD=0；仍未验收，两个外部阻塞：① 全量 vite build 被他会话在途三文件挡住 `pages/logger/StatsView.vue:498`、`pages/datalake/PipelineManageView.vue:35`、`pages/job/JobView.vue:1`，`dist` 现无 `OsgiView-*.js`；② 194 `MonitorBackend` 起不来，`NoClassDefFoundError ScriptProviderResolver`，本地仓 jar 无此类、lib 无 jar 引用，属多时点构建混合，需维护窗口内同一次全量构建整组替换 lib）

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/osgi/src/api/osgiApi.ts、vue-support-parent-starter/pages/osgi/src/commands.ts、vue-support-parent-starter/pages/osgi/src/components/OsgiArchGraph.vue、vue-support-parent-starter/pages/osgi/src/design-preview/PreviewShell.vue
- 当前有效口径：前端包 @pages/osgi；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
