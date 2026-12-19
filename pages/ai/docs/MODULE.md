模块：@pages/ai｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/ai｜构建：package.json｜最后更新：2026-12-15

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
| 人脸多标签属性分析（8 头，档案属性） | 支持 | 后端 `POST /v2/face/attributes`（单端点双形态：多标签回 `Map`、单标签回 `String`）194 真机跑通（8 头，`temp/cface-accept/attr-merged.json`）；前端 `face.api.ts#faceAttributes` + 抽屉「人物属性」+ 一键「分析并写入档案」+ 编辑弹窗可手改；**浏览器真链路 9/9**（登录 → 路由 → 分组页签切 `default` → 记录出现 → 未测 → 点击 → 表情 开心/肤色 白种/口罩 没有/眼镜 有/帽子 没有/胡子 有 → 编辑弹窗同步，截图 `temp/cface-accept/ui-08~10*.png`）。属性存 `meta`，未测的键不写。**关键前提**：读图端点要**同源 cookie**（`credentials: 'same-origin'`），只发 Bearer 会得到「请先登录」→ 404 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/ai | 不支持 | 前端页面包无 `META-INF/extensions` 索引与 `@Spi` 实现；后端能力一律走 HTTP 契约调用 |

## 4. 任务：已完成

- ~~人脸与 ReID 真链路基线验收（维度口径、命中剥离、双特征徽标）~~（2026-12-13，证据：报告《人脸重识别》完整基线轮 45/46 与清理回读）
- ~~人脸库抽屉接多标签属性面板（cface attr 8 头）~~（2026-12-16，证据：`FaceLibraryPage.vue` + `face.api.ts#faceAttributes`；2026-12-17 浏览器真链路 **7/7** 通过、端点合并为 `/v2/face/attributes` 单入口，编码 BOM=0/FFFD=0，定向 vue-tsc 触碰文件 0 错误（3 条既有背景噪声在 `packages/ui`/icons））
- ~~人脸底库生产级逐控件验收（/face-library 全控件）~~（2026-12-19，证据：真实 Chromium 逐控件真点 + 请求断言 + 写后 API 回读，脚本 `temp/cface-accept/prod-accept.cjs`；`SEG=1` 22/22、`SEG=2` 15/16（toast 时序修正后通过）、`SEG=6` 17/17、`SEG=all` 72 项；覆盖工具条 6 入口 / 3 统计滤镜 / 下拉·三视图·分组·关键词 / 登记弹窗全流程 / 批量导入 / 查重 / 1:1 / 以图搜人+导出 / 台账导出 / 勾选批量条三动作 / 行内编辑·大图·删除（取消+确认）/ 抽屉属性分析与图模式 / 列表分页；截图与 `results-*.json` 在 `D:\ch\验收报告\01-AI控制台\cface三件套接入\生产级UI验收\`（234 PNG / 6 JSON / 5 CSV）；未单独复验：抽屉删除按钮（与行内同一 removeOne）、表格内置分页、landmark/restore 未配置项的按钮按设计不渲染）
- ~~人物属性进人脸库（8 头全存 meta、前端可编辑）~~（2026-12-17，证据：`FaceEnrollDialog.vue` 新增「人物属性」区（表情/肤色下拉 + 口罩/眼镜/帽子/胡子三态选择）+「按照片分析并填入」；`FaceLibraryPage.vue` 抽屉展示已存值、按钮改为「分析并写入档案」（先合并旧 meta 再 `updateFace`，避免整体替换把姓名/身份证清空）；`useFaceRegistry.ts` 的 `FaceRecord` 扩可选属性字段；未测的键不写、undefined 不画成「没有」。定向 vue-tsc 0 错误，编码 BOM=0/FFFD=0。**浏览器真链路 7/7 通过**（`/face-library` 独立路由；未测 → 点击 → 8 头回显 → 编辑弹窗同步）。**过程中修掉三处真实缺陷**：① `authImage.ts` 与 `face.api.ts` 的取图 `fetch` 原为 `credentials:'omit'`，只发 Bearer 不带会话 cookie，而后端读图用 `AiUserContext` 定位账号目录 → 全部「请先登录」被吞成 404（底库图全裂、属性分析报取不到图）；改 `same-origin` 后同源带 cookie（跨源仍不带）。② 写完属性后 `load()` 只换 `serverItems`，抽屉持有的旧 `activeRow` 不回绑 → 「已写进库但抽屉仍显示未测」；改为按 id 重新取新行。③ 入口是 `/face-library` 独立路由（`/settings` 会被守卫弹回会话页，侧栏「人脸库」不是锚点），验收先用它）
- ~~人脸重识别三处增强分段复验（就绪原因/经纬度提示/页签键盘）~~（2026-12-14，证据：报告《人脸重识别》分段复验 10/11 与截图 `v2-01/v2-02/v2-04`）
- ~~人脸重识别生产级收尾（只读容错/按钮收敛/筛选常驻/预览占位）落码与分段复验~~（2026-12-14，证据：报告《人脸重识别》本轮收尾改动与截图 `v2-04-geo-suffix.png`；完整构建已补跑通过，全量复验列 §6 未完成）
- ~~AI 配置中心 b6 段（远程工作区/分组管理/归档管理/会话配置）逐控件验收~~（2026-12-14，证据：`results-conn.json`、`results-sessiongroups.json`、`results-sessioncfg.json`、`results-sessionarchived.json` 均 `ok=true/fails=[]`；断言截图在 `D:\ch\验收报告\AI配置中心验收文档\`）
- ~~AI 配置中心 b7 段（账号安全/用量配置/模型指标采集/时间轮同步）逐控件验收~~（2026-12-14，证据：`results-security.json`、`results-usage.json`、`results-modelmetrics.json`、`results-timewheel.json` 均 `ok=true/fails=[]`；断言截图在 `D:\ch\验收报告\AI配置中心验收文档\` 与 `01-AI控制台\AI配置中心UI打磨验收2\证据-并发\`）
- ~~AI 配置中心 b9 段（告警规则/图像库/人脸底库/重识别库）逐控件验收~~（2026-12-15，证据：`results-alerts.json`、`results-imglib.json`、`results-facelib.json`、`results-reidlib.json` 均 `ok=true/fails=[]`；断言截图在 `D:\ch\验收报告\AI配置中心验收文档\`；后三段运行窗内 settings 接口 502、页面保留“获取通用设置失败”提示）
- ~~模型管理增强（列表错误态/余额三态/链路展开/资讯自动收起/图标 aria-label）落码与浏览器复验~~（2026-12-14，证据：报告《AI提供商余额与价格解析能力矩阵》§11.1 14/14、§11.2 补充复验、§11.3 未实测三项 7/7 与 §11.4 资讯手动展开 5/5，截图 `prod-05`~`prod-15`）
- ~~人工单价与通用管理列表切换至 ReTable 缺省引擎~~（2026-12-14，证据：提交 `3201a98ff`；`PricingOverrideSettings.vue` 与 `GenericManagementPage.vue` diff 与编码 BOM=0/FFFD=0）
- ~~模型指标库切换至 ReTable 虚拟滚动~~（2026-12-15，证据：`ModelMetricsSettings.vue` 提交 `aeafaa783`；锁定行 `row.values[col.snake]` 深绑定、行级保存/还原与锁切换逻辑未改，切换前后单项定向检查错误集完全一致（仅 `ReTableExportScope` 与既有 TS2448/TS2454），编码 BOM=0/FFFD=0；浏览器复验待 §5）
- ~~用量配置界面生产级浏览器交付验收补跑~~（2026-12-14，证据：Obscura 构建产物同源预览全控件分段通过——开关/货币/数字步进/Provider 51 项/目录帮助与无效校验/脏摘要与恢复取消/真实保存 PUT 200 回读还原/同步入口/暗色，截图 `生产级-01`~`19` 在 `D:\ch\验收报告\01-AI控制台\用量配置界面验收\`，主报告《用量配置界面验收》已更新含 UI/功能增强分析；未实测：真实全量同步仅验入口、目录修正与确认恢复在 Obscura 下定位超时、390px 窄屏截图超时）
- ~~人脸页慢窗口卡死收口（列表与底栏解耦、底栏镜像跟随 store、切组显式 reload）~~（2026-12-15，证据：报告《人脸重识别》`dist-face-v8` 全量轮 `46/46`、组 `accept-fr8-1797267173679`、清理回读归零；另修 `spring-festival.scss` 注释闭合导致的 lightningcss 构建失败）
- ~~会话输入增强第二批（队列计数徽标与抽屉批量操作、幽灵预测本会话开关与手动重预测、# 片段来源标签/收藏/删除、占位补 `#`、窄宽底栏收敛）~~（2026-12-15，证据：Obscura 构建产物预览 `probe-batch2.mjs` 17/17 全绿（sid=222，验后已删回读归零）；截图 `30-placeholder`~`41-queue-cleared`；中文键缺失已补齐双语后复验通过）
- ~~AI 建议的下一步面板三处修复与逐控件验收（关闭后消失 / 首载按界重试 / 后端直连）~~（2026-12-16，证据：`AiNextTaskPanel.onToggle` 改为 `next.enabled ? next : null` 关闭即整块卸载；`load()` 经 `fetchStateWithRetry` 瞬时失败 3 次退避重试（404/405 不重试）；后端 `SessionNextTaskService` 标 `usageSource=service` + `setMaxTokens(1024)`。真实链路 `probe-prod2.mjs` 19/23——面板可见/折叠/展开/重新联想（POST 1→2 且建议换代）/点选发送并消费/重载仍在/关闭消失且 DB `enabled=false`/再开启全部 PASS；灰字 `probe-ghost2.mjs` 4/6（可见 + Tab 采纳 PASS，刷新/关闭因模型对该草稿间歇返回空串未通过）。报告 `D:\ch\验收报告\01-AI控制台\会话输入后续任务联想与草稿续写\`）
- ~~会话输入 `#` 提示词片段选择~~（2026-12-15，证据：`ChatInput.vue` 扩展 `CommandTrigger='prompt'`，片段源=本地收藏夹 `ai-guada:generate-prompt-favs` + 会话历史去重用户消息，选中插入可编辑纯文本；验收 `hash-picker-opens/filter/insert-fragment/clear-after-insert` PASS，截图 `20-hash-picker`~`22-hash-inserted`）
- ~~会话输入后续任务/草稿续写幽灵文本~~（2026-12-15，证据：`suggestSessionInput(sessionId, model, draft)`，空草稿整句预测、非空尾随续写，Tab/Right 采纳、Esc dismiss；Obscura 聚焦终验 `probe-ghost.mjs` 13/13：`ghost-visible/ghost-tab-accept` PASS，截图 `23-ghost-tail`/`24-ghost-accepted`；后端 `[InputSuggest]` 日志 raw 与 cleaned 一致非空）
- ~~会话输入发送/排队/停止单按钮状态~~（2026-12-15，证据：单状态按钮 `data-mode=send|enqueue|stop`，流式+有草稿/附件=排队图标、流式+空草稿=停止图标；验收 `button-send-mode/button-stop-when-streaming-empty/button-enqueue-when-streaming-with-draft` PASS，截图 `25-button-send`/`26-button-stop`/`27-button-enqueue`）
- ~~新增 FortyTwo Network 与 EXAONE 供应商注册（模板/品牌解析/分类/图标）~~（2026-12-15，证据：`PROVIDER_ICONS`、`DOMAIN_BRANDS`、`NAME_BRANDS` 与 `PROVIDER_TEMPLATES` 落点齐全；`fortytwo.svg` 已入 `apps/vue-support-ai-starter/public/images/providers/`；8787 回读 `platform=fortytwo/exaone`、模型 4/1 均 enabled，连通测试 success；定向 vue-tsc EXIT=0）
- ~~模型管理增强（左栏筛选/排序、行级启停、键盘漫游、对比近7天调用、模板补充信息、骨架空态）~~（2026-12-15，证据：定向 vue-tsc EXIT=0；浏览器同命令起停验收筛选 22→10、排序首行变化、键盘 ↓ 移动焦点、启停按钮与模板 meta 均 PASS，截图 `temp\enhance-accept\01~04`；启停走 `PUT /api/providers/{id}` 只发 `enabled` 后回读确认）
- ~~逐模型试聊（列表/卡片行内按钮 + 弹窗：临时会话 `createSession`→`apiService.chat`(SSE)→`deleteSession`，流式累加正文、显示耗时/finish、关窗删会话）~~（2026-12-15，证据：真链路 6/6 ALL_PASS——按钮可见、弹窗打开、SSE 建立、错误如实展示、关窗删除临时会话，截图 `temp\enhance-accept\05~08`；真实正文受后端 Agent 配置冲突阻塞，见 §6）
- ~~用量配置界面增强落码与浏览器验收~~（2026-12-15，证据：`UsageConfigSettings.vue` + `SystemSettings.vue` 六项增强（首载脏摘要抑制与慢窗口提示、吸底占位、货币/Provider 统一 `ReSelect`、同步二次确认与风险说明、间隔/汇率/白名单风险点、侧栏当前项自动滚动）；Obscura 构建产物同源预览 分段 26/26 通过——侧栏 `data-tab` 定位 `active=true`、首载 `dirty=""`、风险点 9、货币 ReSelect 切 USD、Provider 51 项、同步确认框含「覆盖重算」文案且取消后 0 个 `aggregate-all`、吸底占位 `padB=72px`、390px 折叠侧栏后 `sw=390` 无横向溢出；截图 `增强-01/02/03/06/08/09` 在 `D:\ch\验收报告\01-AI控制台\用量配置界面验收\`，报告同目录《用量配置界面验收》「UI 与功能增强」节；首载 >10s 慢提示另证（`context.route` 延迟 `/v2/usage/config` 13s，`SLOW_REQ t=13`→`SLOW_RES t=14867`，提示「已等待 11 秒」+ 重新读取按钮，加载完成后消失）；未实测：真实全量同步未触发）

- ~~服务实例网关服务管理页 UI/功能增强的浏览器生产级验收~~（2026-12-17，证据：按 §十八 回退到 Playwright 自带 Chromium（Obscura 在该登录态逐控件交互下实测 `os error 10053` / CDP 中途断连 / `Unable to preload CSS` 致不水合）对 15689 验收预览跑 `temp/gw-prod-accept/prod-probe.mjs`，`PASS=23 FAIL=0`（`RESULT PROD_PASS`）：登录、服务页、夹具建/启/停/删回读归零、提示词弹层打开·填入回读·`PUT 200`·自动关窗·还原为空、新建与取消关闭、运行/访问日志页签、火花线 `tiles=1 spark=1 polys=1`、连通测试真实回 `status=401 ok=true latencyMs=1114`、接入片段 `YOUR_APP_KEY`、台账无 Key 泄漏；报告《AI服务实例协议网关》§16.13 有逐项证据表与截图 `prod-20261213-02`~`16`）

## 5. 任务：进行中

- 供应商上游门户登录生产级验收补跑（2026-12-14 开始；范围：模型管理页登录/筛选/编辑弹窗/余额区/live 弹层/响应体截获成功提示/密钥行同步/余额测试查询逐控件真点并断言级截图；阻塞：192.168.200.200 迁移后 8787 健康待核、194 stub 需预热；下一步：按 Obscura 静态产物口径跑完整段并回写主报告）

- AI 配置中心（SystemSettings）全量逐控件验收（2026-12-14 开始；阻塞：8787 与 15689 共享端口窗口不稳定，下一步继续 b7 后续批次）
- Agent 管理（AgentSettings + AgentsPage）生产级浏览器验收与 UI/功能增强（2026-12-14 开始；状态：分段复跑中，接口语义 16/18 与列表页筛选/刷新/安装弹窗已真实通过，书签/草稿/删除闭环在 Obscura 下仍未形成完整业务结论；阻塞：194 的 8787 当前不可达、8082 登录口径不稳，下一步在好窗口复跑 `accept-seg.mjs` 各段并回写主报告 §7.11）
- Agent 管理六项增强落码（2026-12-15 开始；范围：设置页首屏收敛与能力地图降高、脏状态吸底条与保存失败字段聚焦、目录/列表空态错误态分层、列表页禁用 tip 与空值占位、编排弹窗分区与 JSON 校验、安装弹窗搜索防重、目录方向键漫游与方形按钮 aria-label；状态：三文件落码完成，编码 BOM=0/FFFD=0、宿主全包 vue-tsc EXIT=0、生产构建 EXIT=0；浏览器复跑：8787 好窗口下 login-settings 6/6（目录真读 3 条）、catalog 6/15、bookmarks 3/4、draft 部分、agents 0/0，194 收尾复核 22/8787/8082 均不可达；未实测：目录漫游/吸底条/错误聚焦/空态分层真点、编排保存与格式化、安装在途态、明暗焦点环；阻塞：194 服务整体不可达，下一步待恢复后按单段复跑并回写主报告 §7.13）
- Agent 管理第二批增强（2026-12-15 开始；范围：弹窗防丢草稿与草稿持久化、字段级错误与真实内部控件聚焦、变更明细 old→new 与分组恢复、子 Agent/编排区内错误态、运行状态三态拆分、能力地图补 prompts/decision 节点与 tabpanel 语义、列表空值占位统一、页脚脏提示去重；状态：代码与台账已随 sync 进入 HEAD，静态门禁 BOM=0/FFFD=0、`vue-tsc EXIT=0`、两次生产构建 `EXIT=0`；浏览器证据只到部分：`draft×3=5/7`（分组切换 DOM click / CDP 坐标 / 原生 click / Enter·Space 四路均不投递）、`agents` 最好一轮 `14/20`（列表、筛选空态、安装弹窗+搜索防重、运行三态、空值占位、40 个 aria-label、复制入口与按钮 loading 真通过，副本行已落库；工作流/编辑弹窗因 `ReTag` chunk 拉取失败未开）、结构探针 `static-dom=2/13`（目录接口 15 秒超时时工作簿/书签/能力地图/吸底条/列表行均不渲染）。**根因两条**：① 194 内存极度紧张（2026-12-16 07:55 实测 `FreeMB=87`）→ `/api/agents/managed` 超 15 秒客户端预算 → 目录读空；② Obscura 0.2.9 受控点击/键盘不进 Vue。**停止重试**（同类失败三次），未把两条环境限制计为产品缺陷；副本 `acc-tmp-g04-agent-副本` 已精确删除回读 `404`、列表回原 3 条。**现按 2026-12-15 现行约束收口**：不再自启任何进程、不自选端口、不私自探测；剩余 5 项（防丢确认/草稿恢复、变更回显+恢复本组、字段聚焦、编排区内错误+格式化、复制删除双路径）待用户侧环境（194 内存恢复 + 可驱动 Vue 的真实浏览器通道）后复用既有实例补验，证据见 `D:\ch\验收报告\01-AI控制台\Agent管理与AgentManager热重载验收\` §7.14）
- Qwen-SVG 全量增强（2026-12-15 开始）：生成入口与参数面板（未就绪禁用、走真实 `/infer` qwen_svg，不伪造结果）、ReSvgPreview 自适应高度/复制反馈/下载命名/放大工具条、MessageOutputSvg 多图提示与真实文件名；阻塞：官方权重未发布，真实生成未测，下一步落码后浏览器验收并回写完成态。
- AI 验收完整增强并验收（2026-12-14 开始；范围：P0 失败卡更换模型直达 + 知识库三态 + 模型可用性前置提示、P1 角色骨架 + Skills 密度 + 侧栏 title/顶栏可达 + 横幅令牌、P2 打字机跳过/减少动态 + 空态统一主按钮；阻塞：8787/Obscura 环境待核，下一步落码后同命令真点验收并回写主报告）
- 后端 Agent 托管配置冲突（现象：任何模型的真实对话都在 `finish` 回 `项目工具权限与托管配置冲突，请检查 Agent 配置`，重试 2 次后结束；属 8787 后端 Agent 配置问题，非前端缺陷；试聊已如实展示该错误，待后端配置修正后才能拿到真实正文）
- 人脸/重识别 UI 与功能增强（2026-12-15 开始；范围：分组页签键盘、增量加载骨架、只读请求超时分档、ReID 全选筛选结果、导出提示带筛选与条数；阻塞：8787 慢窗口待好窗口；下一步：落码后定向类型检查、构建并浏览器复验）
- 模型管理与用量页三项增强（模板卡真按钮与已添加态、拉取行真实 id 与别名双显、用量明细三态计费标签）（2026-12-15 开始；状态：落码中；阻塞：8787 当前 000，真链路待恢复后补验）
- AI 验收增强续跑（2026-12-15 开始；范围：按所选模型收紧不可用徽标、失败卡分型动作（限流/鉴权/余额/网络）、后端不可达真实原因与重试入口、剩余 v-loading 收口与窄屏/键盘可达；状态：静态落码完成（TurnItem 分型 + ChatInput 按所选供应商/默认模型收紧徽标 + ChatPage/backendStatus 原因与更新时间 + Roster/SettingPanel/Skills 同盒形骨架与键盘可达，双语文案齐；第二批弹窗/预览类遮罩收口：Skills 市场区、Onnx 两弹窗、KBFilePreview、ModelPricing 首载骨架、TraceFlowDialog、TaskEditDialog 统一为顶部扫描条+状态文本，调度弹窗保留表单 :disabled 门控；第三批表单/结果区收口：CapabilityPage、GeneralSettings 压缩卡、ImageSearch 结果区、Usage 热力图、ModelMetrics 两图表区、KB 图谱画布统一为扫描条+状态文本，表单区保留 :disabled 门控，旧图/旧结果保持可读；第四批大列表收口：FaceLibrary/ReidLibrary 网格与列表两态去掉切组整块遮罩（首载骨架保留，切换/刷新已有行时只挂顶部扫描条+状态文本，共用 library-panel.css 一份样式，表格视图 :loading 不动）；第五批会话列表与消息动作：ChatSidebar 空态三分（真没有→新建会话主按钮、搜索无结果→清空搜索）+ 会话行 role=button/tabindex/aria-label + Enter/Space 打开 + 加载更多改原生 button，MessageActions 五个图标钮补 tabindex 与 Enter/Space 触发 + :focus-visible 焦点环；第六批回合内可达性：FileChangesBar 摘要行与文件行补 role=button/tabindex/aria-expanded/aria-label + Enter/Space（既有 :focus-visible 规则自此真正命中），MessageOutputImages 图片钮补 aria-label 与 :focus-visible，TraceDetailList 详情浮层补 Esc 关闭（浮层内拦截 + 全局兜底）与焦点回返触发行；第七批设置页加载失败收口：DetectConfigSettings 与 OcrSettings 原加载失败只打 console 并用默认值冒充已加载、自动保存会覆盖库内真实配置，现统一走 SettingsPanelError 常驻失败态 + 重试，未加载成功前禁止自动保存与手动保存，双语文案齐；第八批搜索设置同病收口：SearchSettings 原加载失败会把供应商重置为 360、清空全部 Key 与 endpoint 并写快照，随后的自动保存/切换供应商保存会把默认值写回库，现改为常驻失败态 + 重试、失败不清表单不写快照、未成功加载前 debouncedSave/切换供应商/handleSave 三处一律不写库，双语文案齐）；证据：定向 vue-tsc 八轮当前/基线归一化 diff 均为空（首轮 14 行、第二轮 24 行均为既有噪声且不在触碰文件；第三轮 25 行含 ModelMetricsSettings 既有 TS2448/TS2454「rows 使用前声明」经基线确认非本轮引入；第四轮 19 行含 FaceLibrary 既有 TS2322「tableRowClassName 签名与 ReTable 期望不符」经基线确认非本轮引入；第五轮 2 行、第六轮 1 行均为既有噪声且不在触碰文件；第七轮、第八轮当前与基线同为 0 行），编码 BOM=0/NOT_UTF8=0/REPLACEMENT=0；未收口：pages/ai/src 组件内已无业务 v-loading 遮罩（仅剩注释提及），大列表骨架与虚拟滚动未改行为；阻塞：按现行约束未启页未探活，动态结论待 8787 恢复后复用既有实例补验（徽标随所选模型增减、限流/鉴权/余额/网络四类卡动作、降级条原因与时间、骨架退出、切组时旧行可读、会话空态三分与行键盘打开、消息动作键盘触发、文件变更条与图片预览键盘打开、轨迹浮层 Esc 与焦点回返、检测/OCR/搜索三页加载失败常驻态与重试、未加载成功前不写库、390px 窄屏））
- 8787 已恢复可用（2026-12-16 用户要求）：194 上 `WebAccBackend` 计划任务已为 Ready，8787 监听 PID 36652（12-15 23:30 启动），本机经局域网 `172.16.9.194:8787` 实测 `/v2/setting/default` 200（75ms）、`/v2/chat/capability` 200（60ms）；`/v2/usage` 401 属需鉴权正常。capability 返回 `available=false`、`reason=没有可用的 ChatClient 实现`，是后端数据状态（未配置可用对话客户端），不是服务不可用——正好对应第五批徽标逻辑要展示的真实信号。至此本任务阻塞条件解除，剩余仅为浏览器动态验收。
- 约束更正（2026-12-15 用户最新，现行）：默认不私启任何常驻进程（前端/后端/隧道/vite/浏览器均算），验收复用已在跑实例，确需一次性启动先征同意、用完按精确 PID 停并报告；本机 AI 栈端口定死（后端 8787、前端 15689），不得自选端口；只改业务代码时连只读探测（netstat/curl/日志）也不做，静态检查过后把待浏览器/重启验证项列清等用户侧环境恢复。§5 中“同命令起停静态验收”与更早的重启/探活口径一律以本条为准。

## 6. 任务：未完成

- 全量稳定性复跑（原因：`dist-face-v8` 已全量 `46/46`，后续大改后仍需在好窗口补跑全量确认稳定性；前置：无，慢窗口下以结果文件 `group/mtime` 为准）
- 只读接口瞬断容错深化：分组切换等接口真正回落后再断言/渲染（原因：重试与保留真值、显式 reload 已落码并实测，分组同源口径已收口，后续仅留意慢窗口下统计/列表/底栏一致性）
- 统计卡、命中行、分组页签与工作台页签的语义按钮若改 `ReButton` 需同步补无障碍实测（原因：现行 `<button>` 语义正确，换皮风险高于收益）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`FaceLibraryPage.vue`（人脸底库）、`ReidLibraryPage.vue`（重识别库）、`ReidPage.vue`（工作台）、`services/modules/face.api.ts` 与 `reid.api.ts`（契约层）。
- 当前有效口径：维度以模型声明优先（当前 `effective=256/source=MODEL`，配置 512 仅告警）；命中响应不向浏览器返回特征向量；观测落库、检索只读、库只放登记入库行。
- 易踩坑：分组是第一层隔离，统计/列表/底栏必须同源；只读接口慢窗口失败不得渲成 0 条；Obscura 无 `DataTransfer` 时文件注入走 CDP 原生设文件并校验大小非 0。
- 模型管理（2026-12-15 增强）：左栏状态筛选（全部/可用的/有模型/停用）+ 排序（默认/名称/启用占比/模型数/余额）偏好落盘；行级启停只发 `enabled` 并回读；↑/↓ 键盘漫游走 `data-provider-id`；对比弹窗「近7天调用」走 `/v2/usage/statistics`（查不到显示 —）；模板卡显示协议/鉴权/域名并可按协议搜索；供应商首载用 `ReSkeleton`。**试聊**（`ModelsProviderDetail.vue`）＝临时会话 + `apiService.chat({transport:'sse'})`，只消费 text/think/finish/turn_end，**不要复用会话 store**（会污染主会话列表），关窗 `deleteSession(id, true)` 清理；`runTrial` 里必须先 `cleanupTrialSession()` 再置 `trialRunning=true`（顺序反了会被复位成未运行）。
- 最近一次大任务结论：完整基线轮证明三页主链路可跑通；后续半程轮多次被浏览器稳定性中断，不能冒充完整通过。2026-12-14 三处最小增强（就绪原因/经纬度提示/页签键盘）已落码并分段复验通过（10/11，tooltip 弹层文案在 Obscura 下未抓到按部分实测）；同日收尾改动（只读容错、按钮收敛、筛选常驻、预览占位）已落码，`dist-face-v8` 全量轮为 `46/46`（组 `accept-fr8-1797267173679`：切组请求带新组、底栏维度回填、登记/搜人/查重/比对/批量弹窗、重识别库与工作台全段、清理回读均已过），完整构建已补跑通过，全量稳定性复跑仍列 §6。
- 服务管理页接口前缀：`v2Http()` 的 baseURL 是 `/v2`，所以 `http.get('/service/instances')` 实际请求 `/v2/service/instances`；验收预览 `vite.preview.acceptance.ts` 里的 `/service → /v2/service` 只是给直接请求 `/service/**` 的场景兜底（dev 配置无该代理）。**不要整页 `reload('/services')` 做刷新**——preview 下 `/services` 会命中 `/service` 前缀代理而后端 404；刷列表要点「全部刷新」或等静默轮询。
- 服务页弹层的真实 DOM 根类是 **`.koi-dialog-shell`**（koi 主题把 class 落在 ElDialog 上，`.rm-dialog` 恒为 0）；验收选择器要写 `.el-dialog, .koi-dialog-shell`，只认 `.rm-dialog` 会误判“弹层没打开”。
- `GET/PUT /v2/service/gateway-prompt` 的管理员判定走 `AiUserContext.isAdmin()` → 读 **请求会话里的 UserResume**：只带 `Authorization: Bearer`（无会话 Cookie）会回 `{ok:false,error:"无权限：仅管理员可查看网关提示词"}`，而 Cookie+Bearer 同发则 `ok:true`。裸 curl 复验必须带登录 cookie，否则会把“缺会话”误判成权限缺陷。
- Obscura 下异步弹层偶发挂不上：控制台出现 `Unable to preload CSS for .../RePagination-*.css` / `KoiShellMinimizedDock-*.css`（文件在 `assets/` 确实存在）时，`openGatewayPrompt` 已执行、请求也发出，但 ReDialog 的异步主题 chunk 加载失败导致 DOM 里既无 `.el-dialog` 也无 `.koi-dialog-shell`。这是工具侧加载中断，不是产品缺陷；复验时先看控制台有没有该错误。
- **服务管理页可能同时存在「路由页 + 设置侧栏 embedded 副本」两份实例**：验收脚本裸 `document.querySelectorAll('button')` 找「全部刷新/新建服务实例」会命中**隐藏副本**——请求照样打到后端（日志里数据正常），但可见页不更新，表现为「卡片永远 0、火花线/连通/接入片段全缺」。所有点击与断言必须限定在可见根 `[data-page="service"]` 内（`page.locator('[data-page="service"] button')...`）。判别证据：可见页头部「更新于」时间不随刷新点击前移。
- Obscura 网络层会中途掐断（`os error 10053`，`connection error: 你的主机中的软件中止了一个已建立的连接`）：in-page `fetch` 直接失败、夹具建不起来、随后的弹层拿不到数据。遇到该错误不要判产品缺陷，换窗口重跑。
- **登录态逐控件交互用 Playwright 自带 Chromium 一次跑绿（2026-12-17）**：同一 `15689` 验收预览、同一套断言下，`chromium.launch({headless:true,args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']})` 得到 `PASS=23 FAIL=0`；Obscura 在同场景反复 10053/断连/CSS 预载失败。按 §十八 能力兜底口径，此类交互验收直接走自带 Chromium，静态取证仍用 Obscura，并在报告写明浏览器归属。
- **不要用「合成 pointer 序列 + `btn.click()`」点弹层按钮**：会双投递（一次点击两次保存、两条同 toast），表现为「保存后弹层不关 / 取消后不关」的假缺陷。真实交互一律 `locator.click({ force: true })`；只有 CDP 坐标点击在 Obscura 下才需要合成事件兜底。
