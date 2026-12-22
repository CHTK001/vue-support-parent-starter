模块：@pages/oauth｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/oauth｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：@pages/oauth 模块（vue-support-parent-starter/pages/oauth，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/api/oauthApi.ts | 支持 | vue-support-parent-starter/pages/oauth/src/api/oauthApi.ts |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/CredentialFormDialog.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/CredentialFormDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/CredentialHealth.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/CredentialHealth.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/CredentialInspector.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/CredentialInspector.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/CredentialRowItem.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/CredentialRowItem.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/ExpiryWindow.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/ExpiryWindow.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/OrbitView.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/OrbitView.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/components/TimelineView.vue | 支持 | vue-support-parent-starter/pages/oauth/src/components/TimelineView.vue |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/composables/useCredentials.ts | 支持 | vue-support-parent-starter/pages/oauth/src/composables/useCredentials.ts |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/composables/useOAuthRealtime.ts | 支持 | vue-support-parent-starter/pages/oauth/src/composables/useOAuthRealtime.ts |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/index.ts | 支持 | vue-support-parent-starter/pages/oauth/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/utils/credential.ts | 支持 | vue-support-parent-starter/pages/oauth/src/utils/credential.ts |
| 页面/视图 vue-support-parent-starter/pages/oauth/src/views/OAuthCenter.vue | 支持 | vue-support-parent-starter/pages/oauth/src/views/OAuthCenter.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/oauth | 不支持 | 扫描依据：前端包源码 13 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~OAuth 检视区空行徽标与刷新按钮类型收口~~（2026-12-21，证据：`CredentialInspector.vue` 为空行提供完整 badge 默认值，`OAuthCenter.vue` 用 `reloadNow()` 适配原生 click；`vue-tsc -p pages/oauth/tsconfig.json` EXIT=0）

## 5. 任务：进行中

- 宿主真实链路复验（开始 2026-12-21）：页面包定向类型检查已通过，待 monitor 登录态与后端可用窗口复跑 OAuth 凭据中心逐控件链路。

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/oauth/src/api/oauthApi.ts、vue-support-parent-starter/pages/oauth/src/components/CredentialFormDialog.vue、vue-support-parent-starter/pages/oauth/src/components/CredentialHealth.vue、vue-support-parent-starter/pages/oauth/src/components/CredentialInspector.vue
- 当前有效口径：前端包 @pages/oauth；入口 src/index.ts；依赖内部包 3 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
