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

- P0/P1 增强的交互验收（2026-12-16）：代码与构建已完成（`dist` 重建后 `index.html` 6 个 chunk 全命中、`assets` 2179 个文件、含 `cr-depot-panel/cr-registry-panel/cr-drawer__verdict`；`#/login` 静态渲染 `inputs=3、buttons=[账号密码,邮箱登录,登录]`）。**阻塞：Obscura 下 wasm 加密胶水起不来**（`requestfailed: net::ERR_FAILED :: blob:http://127.0.0.1:8848/...`），登录后的加密链路中断，按 AGENTS 2026-12-16 判据不做第三次重试；四页签点击/25D 画布/抽屉/日志空态交互断言**未实测**。下一步需用户同意改用可运行 Worker 的浏览器复用真实会话，或改后端探针+静态断言双轨。

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/osgi/src/api/osgiApi.ts、vue-support-parent-starter/pages/osgi/src/commands.ts、vue-support-parent-starter/pages/osgi/src/components/OsgiArchGraph.vue、vue-support-parent-starter/pages/osgi/src/design-preview/PreviewShell.vue
- 当前有效口径：前端包 @pages/osgi；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
