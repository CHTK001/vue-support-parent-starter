模块：@pages/account｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/account｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：账号、凭据、密钥、模板与邮箱工作台的前端页面包，供 monitor/system 等宿主通过路由装配使用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/theme`、`@repo/utils`、`@repo/pinia`；下游为 monitor 宿主账号管理分组与 system 宿主的账号相关入口。
- 边界：账号/凭据展示与交互归本页；账号密码、AK/SK、AppKey 的存储与校验归后端 account，模板与消息收发归 message，本模块不直接读写后端表结构。
- 装配入口：`src/index.ts` 导出页面与路由；账号资产入口为 `src/account/views/ScAccountAssets.vue`，密钥为 `ScSecretAssets.vue`，模板为 `TemplateView.vue`。
- 协作契约（与相邻模块）：凭据接口走 `/api/accounts/**`，模板走 message 契约，邮箱工作台只经后端邮箱接口读写，不在本页实现 IMAP/POP3 规则。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 账号资产列表、筛选、索引与详情 | 未实测 | `src/account/views/ScAccountAssets.vue`；顶部搜索已做可伸缩与极窄回退，浏览器逐控件验收待稳定窗口 |
| 密钥管理 | 未实测 | `src/account/views/ScSecretAssets.vue`；本轮未完成真实链路验收 |
| 模板管理 | 未实测 | `src/template/views/TemplateView.vue`；本轮未完成真实链路验收 |
| 邮箱工作台缓存优先与同步 | 降级 | `MailboxWorkspace.vue`；真实 IMAP 闭环待可连通账号，当前仅缓存/空态口径 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/account | 不支持 | 前端页面包不走 Java `ServiceProvider`；能力经 HTTP 契约对接后端，未发现模块内 SPI 索引消费面 |

## 4. 任务：已完成

- ~~账号资产顶部条窄宽回退~~（2026-12-14，证据：`ScAccountAssets.vue` 提交 `0becb6e8d`、`f255f8860`；定向 vue-tsc 仅 `ReInput.vue` 既有 TS2322 基线错误）

## 5. 任务：进行中

- 邮箱工作台增强（2026-12-14 开始）：P0 同步别整页遮罩 + 同步状态常驻；P1 工具栏窄宽、空态分层、账号行可读性、搜索清空与局部态；P2 视图面板悬浮、Ctrl+K 提示、暗色与窄屏复验。真实 IMAP 闭环待 194 可连通账号。

## 6. 任务：未完成

- 账号资产、密钥与模板未完成逐控件浏览器验收（原因：共享 8848/后端间歇不可达；前置：稳定会话后逐项点击筛选、详情、启停与删除取消并回读）。
- 真实邮件闭环未实测（原因：当前临时/测试账号同步后 0 行；前置：194 可连通的真实 IMAP/POP3 账号）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`ScAccountAssets.vue`、`ScSecretAssets.vue`、`TemplateView.vue`、`MailboxWorkspace.vue`。
- 当前有效口径：账号资产顶部搜索可伸缩、保底 180px；极窄宿主下筛选区保底 320px，顶部条横向兜底滚动；邮箱只读本地缓存，同步才发远程请求。
- 易踩坑：账号页窄列截图可能是当时宿主分栏上下文，不应仅凭截图改页面内部宽度；先在稳定实例测根容器宽度再定性。
- 最近一次大任务结论：顶部条窄宽回退已落地，账号逐控件验收与真实邮件闭环仍待稳定窗口。
