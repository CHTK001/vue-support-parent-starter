模块：@pages/ai｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/ai｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：AI 控制台共享页面包，归档 `vue-support-ai-starter` 全部业务页面，宿主应用只做启动壳；给 `@repo/app` 宿主与 `apps/vue-support-ai-starter` 提供路由、页面与服务层。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/theme`、`@repo/utils` 与同仓 `pages/*`；下游由 AI 控制台宿主挂载，不被 monitor/system 宿主直接依赖其页面实现。
- 边界：归本模块的是控制台页面、前端交互与 `services/modules/*.api.ts` 契约调用；不归本模块的是后端业务规则、渠道/人脸/ReID 的判定与持久化（归后端 common-ai/account 等模块），前端不得实现后端规则或直连别人的表。
- 装配入口：`src/index.ts` 与各页面路由工厂；宿主通过 `@pages/ai` 引入路由与页面组件。
- 协作契约：页面只调用后端 `/v2/face/**`、`/v2/reid/**`、`/api/**` 等既有契约；人脸特征向量不由浏览器持有，后端命中响应已剥离 `feature`，前端二次剥离。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 人脸底库（登记/查重/1:N/1:1/抽屉/编辑/导出） | 支持 | `pages/ai/src/components/library/FaceLibraryPage.vue`；完整基线轮浏览器断言 45/46，报告《人脸重识别》 |
| 重识别库（双特征登记/编辑/移动分组/导出） | 支持 | `pages/ai/src/components/library/ReidLibraryPage.vue`；同上基线轮 |
| 人脸重识别工作台（观测/以图搜人/记录筛选） | 支持 | `pages/ai/src/components/management/ReidPage.vue`；同上基线轮 |
| 人脸维度上屏与就绪原因 | 支持 | `FaceLibraryPage.vue` 已落码并分段复验（`face-ready-text/face-ready-warn-consistent`），报告《人脸重识别》 |
| 经纬度尾部提示 | 支持 | `ReidPage.vue`、`ReidLibraryPage.vue` 已落码 `#suffix` 提示；传图补验 `geo-suffix-rendered` 为真，tooltip 弹层文案在 Obscura 下未抓到（部分实测） |
| 工作台页签键盘导航 | 支持 | `ReidPage.vue` 已落码 roving tabindex 与方向键；分段复验 `reid-tab-arrow` 为真 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/ai | 不支持 | 前端页面包无 `META-INF/extensions` 索引与 `@Spi` 实现；后端能力一律走 HTTP 契约调用 |

## 4. 任务：已完成

- ~~人脸与 ReID 真链路基线验收（维度口径、命中剥离、双特征徽标）~~（2026-12-13，证据：报告《人脸重识别》完整基线轮 45/46 与清理回读）
- ~~人脸重识别三处增强分段复验（就绪原因/经纬度提示/页签键盘）~~（2026-12-14，证据：报告《人脸重识别》分段复验 10/11 与截图 `v2-01/v2-02/v2-04`）
- ~~AI 配置中心 b6 段（远程工作区/分组管理/归档管理/会话配置）逐控件验收~~（2026-12-14，证据：`results-conn.json`、`results-sessiongroups.json`、`results-sessioncfg.json`、`results-sessionarchived.json` 均 `ok=true/fails=[]`；断言截图在 `D:\ch\验收报告\AI配置中心验收文档\`）
- ~~AI 配置中心 b7 段（账号安全/用量配置/模型指标采集/时间轮同步）逐控件验收~~（2026-12-14，证据：`results-security.json`、`results-usage.json`、`results-modelmetrics.json`、`results-timewheel.json` 均 `ok=true/fails=[]`；断言截图在 `D:\ch\验收报告\AI配置中心验收文档\` 与 `01-AI控制台\AI配置中心UI打磨验收2\证据-并发\`）

## 5. 任务：进行中

- 供应商上游门户登录生产级验收补跑（2026-12-14 开始；范围：模型管理页登录/筛选/编辑弹窗/余额区/live 弹层/响应体截获成功提示/密钥行同步/余额测试查询逐控件真点并断言级截图；阻塞：192.168.200.200 迁移后 8787 健康待核、194 stub 需预热；下一步：按 Obscura 静态产物口径跑完整段并回写主报告）

- 模型管理（ModelsPage）列表错误态与余额三态增强复验（2026-12-14 开始；已落码待随下一次构建发布后在 15689 预览复验截图；下一步：回读 §11.1 证据后划完成）
- AI 配置中心（SystemSettings）全量逐控件验收（2026-12-14 开始；阻塞：8787 与 15689 共享端口窗口不稳定，下一步继续 b7 后续批次）
- Agent 管理（AgentSettings + AgentsPage）生产级浏览器验收与 UI/功能增强（2026-12-14 开始；状态：分段复跑中，接口语义 16/18 与列表页筛选/刷新/安装弹窗已真实通过，书签/草稿/删除闭环在 Obscura 下仍未形成完整业务结论；阻塞：194 的 8787 当前不可达、8082 登录口径不稳，下一步在好窗口复跑 `accept-seg.mjs` 各段并回写主报告 §7.11）
- Qwen-SVG 增强落地（2026-12-14 开始）：TurnItem 内联 SVG 卡片（ReSvgPreview + 复制/下载/放大）、模型弹框 safetensors 未就绪提示、ReSvgPreview DOMPurify 二道净化；阻塞：官方权重未发布，端到端生成未测
- 人脸重识别生产级收尾（2026-12-14 开始）：只读接口瞬断容错、工具栏与弹窗按钮收敛、命中态筛选常驻与预览失败占位；下一步按只读容错先行落码并分段复验

## 6. 任务：未完成

- 工具栏与弹窗 footer 的 `il-btn` 文本按钮收敛到 `ReButton` 体系并右对齐（原因：三页仍以裸按钮为主；前置：先定按钮语义与触发条件，避免误改业务入口可用性）
- 只读接口（merged/runtime-config/groups/list）瞬断容错：有界重试或保留上次真值并显式失败（原因：慢窗口下易渲成 0 条假空态；前置：与后端超时口径对齐后落码）
- 工作台命中态筛选区常驻与预览加载失败占位（原因：筛选框随页签隐藏、预览空白阶段易误判；前置：不改变现有页签语义）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`FaceLibraryPage.vue`（人脸底库）、`ReidLibraryPage.vue`（重识别库）、`ReidPage.vue`（工作台）、`services/modules/face.api.ts` 与 `reid.api.ts`（契约层）。
- 当前有效口径：维度以模型声明优先（当前 `effective=256/source=MODEL`，配置 512 仅告警）；命中响应不向浏览器返回特征向量；观测落库、检索只读、库只放登记入库行。
- 易踩坑：分组是第一层隔离，统计/列表/底栏必须同源；只读接口慢窗口失败不得渲成 0 条；Obscura 无 `DataTransfer` 时文件注入走 CDP 原生设文件并校验大小非 0。
- 最近一次大任务结论：完整基线轮证明三页主链路可跑通；后续半程轮多次被浏览器稳定性中断，不能冒充完整通过。2026-12-14 三处最小增强（就绪原因/经纬度提示/页签键盘）已落码并分段复验通过（10/11，tooltip 弹层文案在 Obscura 下未抓到按部分实测）；未完成项仍为按钮体系收敛、只读接口容错与命中态筛选常驻。
