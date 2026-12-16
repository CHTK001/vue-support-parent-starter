模块：@pages/account｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/account｜构建：package.json｜最后更新：2026-12-16

## 1. 模块说明

- 一句话定位：账号、凭据、密钥、模板与邮箱工作台的前端页面包，供 monitor/system 等宿主通过路由装配使用。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/theme`、`@repo/utils`、`@repo/pinia`；下游为 monitor 宿主账号管理分组与 system 宿主的账号相关入口。
- 边界：账号/凭据展示与交互归本页；账号密码、AK/SK、AppKey 的存储与校验归后端 account，模板与消息收发归 message，本模块不直接读写后端表结构。
- 装配入口：`src/index.ts` 导出页面与路由；账号资产入口为 `src/account/views/ScAccountAssets.vue`，密钥为 `ScSecretAssets.vue`，模板为 `TemplateView.vue`。
- 协作契约（与相邻模块）：凭据接口走 `/api/accounts/**`，模板走 message 契约，邮箱工作台只经后端邮箱接口读写，不在本页实现 IMAP/POP3 规则。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 账号资产列表、筛选、索引与详情 | 支持 | `ScAccountAssets.vue`；浏览器逐控件实测 2026-12-15（`account-pages14.log` 18/18）：挂载/搜索过滤/新增弹窗取消零写入/删除确认取消，截图 `41-三页-账号资产-挂载.png`、`43-三页-账号资产-新增弹窗.png`、`44-三页-账号资产-删除确认.png` |
| 密钥管理 | 支持 | `ScSecretAssets.vue`；浏览器逐控件实测 2026-12-15（`account-pages14.log`）：挂载/搜索/新建密钥弹窗取消零写入，截图 `47-三页-密钥管理-新增弹窗.png` |
| 模板管理 | 支持 | `src/template/views/TemplateView.vue`；浏览器逐控件实测 2026-12-15（`account-pages14.log`）：挂载/搜索/新建模板菜单取消零写入，截图 `50-三页-模板管理-新增弹窗.png` |
| 邮箱工作台缓存优先与同步 | 降级 | `MailboxWorkspace.vue`；2026-12-14 增强实测 19/19（`prod-copy7.log`）+ 暗窄 6/6（`dark-narrow4.log`，`34-暗窄-02-暗色.png`/`35-暗窄-03-窄屏480.png`）；真实 IMAP 行与详情待可连通账号 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/account | 不支持 | 前端页面包不走 Java `ServiceProvider`；能力经 HTTP 契约对接后端，未发现模块内 SPI 索引消费面 |

## 4. 任务：已完成

- ~~账号资产顶部条窄宽回退~~（2026-12-14，证据：`ScAccountAssets.vue` 提交 `0becb6e8d`、`f255f8860`；定向 vue-tsc 仅 `ReInput.vue` 既有 TS2322 基线错误）
- ~~邮箱工作台增强 P0/P1/P2（同步局部化与状态常驻、工具栏窄宽、空态分层、搜索清空、视图面板悬浮）~~（2026-12-14，证据：`MailboxWorkspace.vue` 已含 `syncError` 常驻细条、搜索清空回缓存、空态唯一动作与悬浮视图面板；定向检查邮箱文件无命中，共享基线错误在 `ReChart/ReInput/ReTable`；浏览器生产级 19/19，`prod-enhance7.log`，截图 `28-生产级-08-搜索.png`/`29-生产级-09-视图设置面板.png`）
- ~~Flectar UI 逐项照搬对齐（工具栏搜索条+筛选/排序、日期分组行、批量条出滚动区、侧栏折叠与统一区占位、阅读区手风琴）~~（2026-12-14，证据：原仓库 `temp/flectar-ui/*.slint` 逐项核对；定向 vue-tsc 邮箱文件无命中；同命令独占 dev 实例生产级 19/19 `prod-copy7.log`，截图 `27-生产级-07-同步后.png`/`28-生产级-08-搜索.png`/`29-生产级-09-视图设置面板.png`；统一收件箱后端无聚合接口只置灰占位）
- ~~邮箱未完成项收尾（暗色与窄屏复验、账号资产/密钥/模板逐控件验收）~~（2026-12-15，证据：暗窄 6/6 `dark-narrow4.log` 截图 `34-暗窄-02-暗色.png`/`35-暗窄-03-窄屏480.png`；三页逐控件 18/18 `account-pages14.log` 截图 `41-三页-账号资产-挂载.png`/`44-三页-账号资产-删除确认.png`/`47-三页-密钥管理-新增弹窗.png`/`50-三页-模板管理-新增弹窗.png`，均取消零写入）

## 5. 任务：进行中

- 邮箱增强二期（2026-12-15 开始）：后端补服务端筛选（starred/attachments/oldestFirst）、前端行内快速动作与同步骨架、统一收件箱接口评估；完成后浏览器验收。真实 IMAP 闭环仍待可连通账号（194 恢复后逐账号同步）。
- 单账号筛选服务端化 + IMAP 未读最旧升序修复（2026-12-15 开始）：`setSearchFilter`/`toggleOnlyUnread` 单账号模式改走 `syncMessages` 服务端取数（已写评论称四项全走服务端但实现仍读缓存）；`EmailInboxProvider` 的 `unreadOnly+oldestFirst` 改走 `filteredPage` 升序分页，避免「最新页未读」冒充最旧页。当前阻塞：8082 连续 000、8848 被他会话占用（PID 13528），浏览器复跑待窗口恢复。
- ~~统一收件箱耗时收口~~（2026-12-16，证据：dev 代理补 `/api/mailbox-unified` 显式转发（原落默认 `/api -> 127.0.0.1:8080` 必 502）；统一请求单独 120s 超时、列表区去掉整页 `ReLoading` 遮罩只留骨架+进度条；浏览器验收 `ENHANCE2 13/14`，统一同步真实 200 且进度条出现、工具栏不消失，单账号四项服务端筛选真实 200，截图 `62-二期增强-03-统一同步进度.png`/`63-二期增强-04-统一同步后.png`/`64-二期增强-05-筛选带附件.png`；仅剩无真实行时详情/快速动作未验）

## 6. 任务：未完成

- 真实邮件闭环部分未实测（2026-12-16）：真实行已拿到（163 账号同步出 20 行，截图 `72-真实行-02-有行账号-6.png`/`73-真实行-03-行内快速动作.png`，悬停 4 个方形动作齐全；详情工具条 9 按钮见 `74-真实行-04-详情线程头.png`）。仍差**线程头 64 高度、线程头展开明细 `dl.mb-head`、验证码复制状态切换、删除二次确认取消**——四项都在详情页，需同一稳定窗口连续完成；阻塞原因是 8082 当日反复重启（datasource jar 漂移 + 多次 000/200 抖动）与 8848 多会话轮流占用，且 8082 重启会让登录态失效把页面踢回 `/#/login`（截图 `77-真实行-91-侧栏空.png`）。探针已就绪：`temp/mailbox-accept/realrows163.mjs` + `run-realrows163.ps1`。
- 验收口径修正：点同步后要 ~11s（真实 IMAP 连接）才出邮件；判「同步完成」必须等 `.mb-sync-progress` 消失，且列表空态只看 `.mb-rows__empty`（`点「同步」拉取` 是同步前提示，阅读区「从左侧选择一封邮件」不是列表空态）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`ScAccountAssets.vue`、`ScSecretAssets.vue`、`TemplateView.vue`、`MailboxWorkspace.vue`。
- 当前有效口径：账号资产顶部搜索可伸缩、保底 180px；极窄宿主下筛选区保底 320px，顶部条横向兜底滚动；邮箱只读本地缓存，同步才发远程请求。2026-12-14 增强与照搬后，同步失败常驻工具栏细条（可重试），搜索无命中给“没有匹配”与清空搜索，视图面板悬浮不推挤列表，Esc/外部点击关闭；概览整页遮罩只在首次无缓存时兜底。列表工具栏按原版搜索条（折叠 leading、筛选/排序、刷新），日期分组行与批量条在滚动区外，阅读区会话为手风琴。统一收件箱已接入 `GET /api/mailbox-unified/messages`（dev/preview 都必须显式代理到 `apiTarget`，否则落默认 `/api -> 127.0.0.1:8080` 必 502），统一请求单独 120s 超时，列表加载只出骨架行+进度条、不再有整页遮罩。
- 易踩坑：账号页窄列截图可能是当时宿主分栏上下文，不应仅凭截图改页面内部宽度；先在稳定实例测根容器宽度再定性。ReEmpty modern 的 description 是异步组件，探针判空态须等后端搜索落定并轮询文案，不能在回车后固定 sleep 就读。单账号里点筛选会直接调 `syncMessages`，而 `syncMessages` 在 `activeFolder` 为空时立刻返回不发请求——验收必须先点一次「同步」确定文件夹，再逐项点筛选。筛选面板整块在滚动区内，探针不能假设「再点一次筛选图标」无害（会把已展开的面板关掉）；要先判断 `.mb-filter-panel` 可见性再决定是否点击。**登录页滑块门控会静默拦下登录**：填完账密直接点 `button.login-btn` 时若无任何 `/v2/user/login` 请求、也无 toast，就是滑块未通过——必须先点 `.slider-verify-entry` 拉起 `.slider-verify-popover`，再按形态处理：`simple` 拖 `.slider-verify-thumb` 到轨道最右；`puzzle`（默认，三方 `vue-sliding-puzzle`）用 `.range-btn` 拖动，它没有可读的缺口坐标，只能粗扫（步长 10）+ 细扫（步长 4）拖到达成 `.slider-verify--success`。详情页断言也要等 `.mb-detail` 出现且「正在读取邮件」消失——线程头与阅读区按钮都在 `loadingMessage` 之后的 `v-else-if` 分支里，加载中就断言必假红。
- 最近一次大任务结论：顶部条窄宽回退已落地；邮箱增强与 Flectar 照搬已实测 19/19（`prod-copy7.log`），暗窄 6/6（`dark-narrow4.log`），账号/密钥/模板三页逐控件已实测 18/18（`account-pages14.log`，取消零写入）；真实 IMAP 行/详情仍待可连通账号。
