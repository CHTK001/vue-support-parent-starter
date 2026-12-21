模块：vue-support-template-starter｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/apps/vue-support-template-starter｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：UI 组件模板应用与文档宿主，全量接入 @repo/ui 并提供组件文档站、展厅页与 ReLayout 实验室。
- 依赖方向：上游依赖 @repo/ui、@repo/app、@repo/theme、@repo/core 与 pages/* 能力包；下游无（独立可部署壳）。
- 边界：归属本模块的是文档站页面、展厅与实验室拼装；不归属组件实现（归 @repo/ui）与业务接口（实验室数据均为本地演示）。
- 装配入口：`src/main.ts` + `src/router/index.ts`；文档插件 `docs.plugin.ts`。
- 协作契约（与相邻模块）：`/re-layout-lab` 路由挂 `views/labs/ReLayoutLab.vue`，其内组合 ReLayout 家族组件做真实验收载体；文档站参数工作台由 `views/docs/ReDocsPage.vue` 编排 `LiveExample.vue` 与 `docs.plugin.ts` 的 `virtual:re-component-meta:<Name>` 懒契约。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 组件文档站与展厅路由 | 支持 | `src/router/index.ts`、`src/views/docs/` |
| 参数工作台文档页（分组折叠参数 + 预览舞台 + 代码带） | 支持 | `src/views/docs/ReDocsPage.vue`、`LiveExample.vue`、`docs.plugin.ts`；Chromium 浏览器验收 44/44（`D:\ch\验收报告\06-设计系统与组件\ReInputNumber参数工作台验收\ReInputNumber参数工作台验收.md`） |
| ReLayout 实验室（分栏/搜索/大纲/编辑区/状态栏） | 支持 | `src/views/labs/ReLayoutLab.vue`；此前浏览器验收 `temp/docs-mount/prod/accept5.mjs` 27/27（2026-12-14 记录，本轮未复跑） |
| 大文件与字号验收控件 | 未实测 | `ReLayoutLab.vue` 的 `onBigFileChange/editorFontSize`；此前记录的 `temp/docs-mount/prod/accept6-virtual.mjs` 待复跑，本轮未验证 |
| Obscura 构建产物生产级验收 | 降级 | 构建产物 `dist` + 静态服务可用；五轮复跑均未形成完整 11 项，最新 partial 六项 2 PASS / 4 FAIL（A03/A06 真 PASS），真实 WebSocket 链路在 Obscura 0.2.9 下不可验（本地 shim），剪贴板/网络事件/分片并发拉取为环境缺口（见主报告 Obscura 章节） |

## 3. SPI 支持矩阵

| SPI 接口 | 状态 | 实现类 | 所在模块 | 别名 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | 支持 | - | vue-support-template-starter | - | 前端宿主不走 `ServiceProvider`；此前（2026-12-14）扫描 `src` 内 `ServiceProvider`/`@Spi`/`META-INF/extensions` 零命中，本轮未重扫 |

## 4. 任务：已完成

- ~~ReSvgPreviewLab 路由引用恢复（深路径改为公开入口导入）~~（2026-12-14，证据：`vite build` 退出码 0，`temp/winc-vite-build.log`，此前记录）
- ~~ReSvgPreview 模板页真实挂载（`/re-svg-preview-lab`）~~（2026-12-14，证据：隔离宿主 DOM `sandbox=""`、危险样本整属性删除、HTTP 错误态方形重试按钮；验收报告 `01-AI控制台/Qwen-SVG生产级验收`，此前记录）
- ~~参数工作台（方案3）落地与双轨验收定版~~（2026-12-14，证据：`D:\ch\验收报告\06-设计系统与组件\ReInputNumber参数工作台验收\ReInputNumber参数工作台验收.md` — Chromium 44/44 为功能权威；Obscura 五轮复跑均未完整，最新 partial 六项 2 PASS / 4 FAIL，失败项为环境缺口）

## 5. 任务：进行中

- 模板宿主全量类型检查收口（开始 2026-12-21）：修复 ReDocsPage、ReLayoutLab、Overview 与 `@repo/assets/file-icons` 的真实类型/路径错误；下一步重跑 `vue-tsc`，再区分剩余产品错误与工具/环境阻断。
- ReLayoutMapCode 大文件窗口化验收配合（开始 2026-12-14，跟随 @repo/ui 的窗口化改造复跑 `accept6-virtual.mjs`）
- ReLayout 实验室按 Winc 直译版式复验（开始 2026-12-14）：图标列位、面板折叠标题行随 @repo/ui 改造后真点验收）
- Obscura 五项聚焦复跑（开始 2026-12-14；已改单页复用 + 每项重置 + 原生失焦 + 代码带回读 + 就绪轮询 120s + 独立端口 19223；五轮均未完整，最新 partial 六项已备份，主报告已按 partial 定版；待 Obscura 分片稳定性改善后再复跑完整 11 项）

## 6. 任务：未完成

- 全量类型检查基线清理（原因：`ReChart / ReInput / ReTable / ReDocsPage / Overview` 既有错误，非本轮引入；前置：各组件归属会话修复）
- Obscura 环境缺口固化回归（原因：真实 WebSocket 链路为本地 shim 不可验；五轮 partial 已证实同页脏状态、合成失焦锁死、每项关页连带关目标页、`DocsRichText` CSS 预加载失败与 `virtual:re-component-meta` 分片 `10053` 五类环境/探针假象，最新 partial 仅 A03/A06 为业务真 PASS；标准：Obscura 只验静态渲染/截图与构建产物交互，功能以 Chromium 轮为准，不得冒充真连）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/router/index.ts`（文档站+展厅路由）、`src/views/labs/ReLayoutLab.vue`（工作区实验室）、`docs.plugin.ts`（组件清单单一来源为 `install.ts`）；参数工作台入口 `src/views/docs/ReDocsPage.vue`，懒契约走 `virtual:re-component-meta:<Name>`。
- 当前有效口径：验收一律打构建产物静态服务；端口与进程回收按工作区口径，同命令内起停，不复用死监听；Obscura 只作静态渲染/截图与构建产物交互通道，WebSocket 仅静态核查不冒充真连；数值参数回读以预览/状态行/代码带为准，面板草稿值不单独作 PASS 依据。
- 易踩坑：实验室页引用深路径会整站构建失败，必须走 `@repo/ui/re-*` 公开入口；`ReSwitch` 点击面在外层 `.el-switch`，内层 input 隐藏不可点；Obscura 下 `fill` 后面板草稿可能被 Vue 恢复为旧值，需轮询预览/状态行/代码带落定再判定；同页串行须每项点「重置示例」清状态，否则预览空/DOM 不变/未禁用；每项关页会连带关掉 Obscura 目标页致暖机全灭，禁止关页，必须单页复用；合成 `focusout` + `body.click` 会锁死焦点链致 A05 后卡死，只用原生 `locator.blur()`；冷启动首屏分片慢时 `waitForFunction` 短等会竞态假失败（截图已出现却判未就绪），就绪改 Node 侧轮询 120s；共享 9222 易 bind 冲突，用独立端口（19223）复跑；`docs/` 目录曾两次为空，交接时先核文件存在再回写。
- 最近一次大任务结论：2026-12-14 重建并回写本 `docs/MODULE.md`（文件曾缺失两次）；参数工作台双轨验收结论为 Chromium 44/44 PASS 权威，Obscura 五轮复跑均未完整（最新 partial 六项 2 PASS / 4 FAIL，A03/A06 为业务真 PASS，其余为分片/焦点链环境缺口），主报告已按 partial 定版，完整 11 项待 Obscura 分片稳定性改善后再复跑。
