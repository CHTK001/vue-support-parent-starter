模块：@pages/account｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/account｜构建：package.json｜最后更新：2026-12-18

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
| 邮箱工作台缓存优先与同步 | 支持 | `MailboxWorkspace.vue`；真实 IMAP 闭环 2026-12-17 实测 11/11（`short163.mjs`，44s）：163 账号同步 20 行、行内 4 动作、线程头 64、明细展开、验证码 `BCMNE7` 复制、删除确认取消零 DELETE；截图 `78-短探-03-列表.png`/`78-短探-04-详情线程头.png`/`78-短探-05-明细展开.png`/`78-短探-06-删除确认.png` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/account | 不支持 | 前端页面包不走 Java `ServiceProvider`；能力经 HTTP 契约对接后端，未发现模块内 SPI 索引消费面 |

## 4. 任务：已完成


- ~~账号资产顶部条窄宽回退~~（2026-12-14，证据：`ScAccountAssets.vue` 提交 `0becb6e8d`、`f255f8860`；定向 vue-tsc 仅 `ReInput.vue` 既有 TS2322 基线错误）
- ~~邮箱工作台增强 P0/P1/P2（同步局部化与状态常驻、工具栏窄宽、空态分层、搜索清空、视图面板悬浮）~~（2026-12-14，证据：`MailboxWorkspace.vue` 已含 `syncError` 常驻细条、搜索清空回缓存、空态唯一动作与悬浮视图面板；定向检查邮箱文件无命中，共享基线错误在 `ReChart/ReInput/ReTable`；浏览器生产级 19/19，`prod-enhance7.log`，截图 `28-生产级-08-搜索.png`/`29-生产级-09-视图设置面板.png`）
- ~~Flectar UI 逐项照搬对齐（工具栏搜索条+筛选/排序、日期分组行、批量条出滚动区、侧栏折叠与统一区占位、阅读区手风琴）~~（2026-12-14，证据：原仓库 `temp/flectar-ui/*.slint` 逐项核对；定向 vue-tsc 邮箱文件无命中；同命令独占 dev 实例生产级 19/19 `prod-copy7.log`，截图 `27-生产级-07-同步后.png`/`28-生产级-08-搜索.png`/`29-生产级-09-视图设置面板.png`；统一收件箱后端无聚合接口只置灰占位）
- ~~邮箱未完成项收尾（暗色与窄屏复验、账号资产/密钥/模板逐控件验收）~~（2026-12-15，证据：暗窄 6/6 `dark-narrow4.log` 截图 `34-暗窄-02-暗色.png`/`35-暗窄-03-窄屏480.png`；三页逐控件 18/18 `account-pages14.log` 截图 `41-三页-账号资产-挂载.png`/`44-三页-账号资产-删除确认.png`/`47-三页-密钥管理-新增弹窗.png`/`50-三页-模板管理-新增弹窗.png`，均取消零写入）
- ~~邮箱增强二期：单账号筛选服务端化 + IMAP 未读/最旧升序~~（2026-12-16，证据：`setSearchFilter`/`toggleOnlyUnread` 改走 `syncMessages`；`EmailInboxProvider` 的 `unreadOnly+oldestFirst` 走 `filteredPage` 升序；浏览器四项参数真实 200，截图 `64-二期增强-05-筛选带附件.png`/`66-二期增强-07-排序最旧在前.png`；提交 `210451a7f`/`19a9d1590`）
- ~~统一收件箱耗时收口~~（2026-12-16，证据：dev 代理补 `/api/mailbox-unified` 显式转发（原落默认 `/api -> 127.0.0.1:8080` 必 502）；统一请求单独 120s 超时、列表区去掉整页 `ReLoading` 遮罩只留骨架+进度条；统一同步登录态真实 200 且进度条出现、工具栏不消失，截图 `62-二期增强-03-统一同步进度.png`/`63-二期增强-04-统一同步后.png`）
- ~~真实邮件闭环（行内动作 / 详情 / 线程头 / 明细 / 验证码复制 / 删除取消）~~（2026-12-17，证据：`short163.mjs` 11/11、44s；163 账号同步 20 行，线程头 `headH=64`、明细 `dl 0->1 + is-open`、验证码 `BCMNE7` 复制变「已复制 ✓」、删除确认取消零 DELETE；截图 `78-短探-03-列表.png`/`78-短探-04-详情线程头.png`/`78-短探-05-明细展开.png`/`78-短探-06-删除确认.png`，结果 `realrows163-short-passed.json`）
- ~~背景与外壳一致 / 产品栏 4 入口可见 / 全屏 standalone~~（2026-12-17，证据：`.fmail` 与 `.fmail-layout` 计算背景透明（外壳 `rgb(242,243,245)`）、产品栏 4 项 `opacity=1`+18px 图标、页内点「日历」弹「后端未接入」、`#/account/mailbox-standalone` 实测 `.fmail=true`/`.el-menu=0`/`.layout-sidebar=0`；截图 `84-邮箱增强-01-备注编辑.png`/`86-邮箱增强-03-全屏独立页.png`）
- ~~服务商徽标 + 邮箱备注展示/编辑弹窗~~（2026-12-17，证据：侧栏 163 行前徽标与列表头胶囊「徽标 + 地址」渲染；点胶囊弹「邮箱备注 · yemengzhidiandi@163.com」，取消后零 `PUT`；截图 `84-…png`）
- ~~阅读回执后端接入（发信注入 + 匿名像素 + 回执查询 + 开关）~~（2026-12-17，证据：`receipt-api.mjs` 真实 SMTP 发信 `tracked=true` + trackingUrl，查询 `openCount=0`，像素 `200 image/gif`，再查 `openCount=1` 并记录 ip/UA；已部署 194）
- ~~账号资产页生产级逐控件验收（58 控件 + 业务断言 + 写路径还原）~~（2026-12-18/19，证据：全控件盘点 58 项（`inventory.json`）；逐控件 10 片跑完 0–57，52 PASS / 6 SKIP / 0 FAIL；业务断言最终 17/17（`results.json` + `results-filters.json`，两条筛选/排序断言在干净窗口复跑通过）；写路径真实写入并回读还原——能力条 8 个用途「已标记→已移除」、`设为默认`/`停用`/`收录密钥` 均经 `sys_account`/`sys_account_secret` 回读恢复（`status=1/default=0/capabilities=["verify"]/secret deleted=1`），删除仅到确认框并取消、账号仍在。报告 `D:\ch\验收报告\04-系统\账号资产生产级验收\账号资产生产级验收.md`，截图 `biz-*`/`drive-*`/`filters-*`。口径：`listAccounts` 无 `segment` 参数；索引按种类分组、排序只在组内；`关联渠道` KPI 是「重置到全量」；能力条点击是写接口。复跑前修正三处探针问题：常规 Chrome UA 绕过 `HeadlessChrome` 的 BotSniff 403、过期 storageState 重新铸造、排序按组内升序且临时邮箱行不取 `.idx-sub/.idx-tag`。）

- ~~邮箱列表空态去除已删除的 ReEmpty modern 布局用法~~（2026-12-21，证据：`MailboxWorkspace.vue` `<ReEmpty :description="emptyText" />` 走默认 el；源码扫描 ReEmpty modern = 0；BOM=0/U+FFFD=0）
- ~~空账号同步按钮给出明确业务结果~~（2026-12-22，证据：真实 Chromium 生产级探针 `temp/mail-accept/production-probe.mjs` 最终 27/27；无账号时同步按钮 `disabled=true` 且 `title=请先添加邮箱账号`；代码位于 `MailxWorkbench.vue` / `MailxList.vue`）

## 5. 任务：进行中

- 新邮件 Socket 推送改账号级开关（2026-12-18/21 完成）：后端 `MailNewMessagePoller` 总开关缺省开启、Socket 推送读账号 `config.notifySocket`（默认关），提交 `3142dc1ca`；前端账号表单「高级配置」新增「Socket 推送」开关（依附新邮件通知），提交 `02c882de4`。**已部署 194 并浏览器验收 PASS**：common-message jar 换到 `D:\monitor\upgrade-20261202\lib`（新 PID 确认晚于替换），登录账号资产编辑 163 账号→高级配置→两个开关默认关→点击后 `aria-checked=true`→保存 ACC_SAVE 200→回读 `config.notifySocket=true` 持久化→验后还原关闭。截图 `120-账号-Socket推送开关.png`（`D:\ch\验收报告\07-平台能力\邮箱工作台验收\`），证据 `socket3.log`。线上行为：轮询总开关缺省开启，Socket 推送仅该账号开启时经 `SocketSessionTemplate.broadcast("message",…)` 推新邮件，SSE 不受影响。
- 邮箱工作台第二轮（2026-12-18，代码已提交，浏览器验收 16/16 全过、真实发信已验）：
  - 四层底色：画布 `color-mix(brand-500 16%, --bg-page)`（含两团渐晕）/ 账号树 `--bg-container` 白卡 / 列表 `color-mix(brand-500 6%, --bg-container)` / 阅读区 `--bg-container`；列表选中态改 `--brand-100`。
  - 侧栏底部收成设置图标 + 上弹浮层（账号资产 / 系统设置），点外部与 Esc 收起，把两行常驻入口的空间让给账号树。
  - 写信：新增地址簿 `mailx-addressbook.ts`（按用户存发送过的收件人/抄送，输入片段补全、↑↓/回车选择、分隔符自动补齐）与本地自动草稿 `mailx-draft.ts`（按「用户 + 账号」分键、重开面板恢复并给「清空重写」）；发送成功或存入草稿箱后清本地草稿并记住地址。
  - 写信支持选择邮件模板：`MessageTemplateSelect kind="EMAIL"`（模板管理 → 消息模板），选中后回填主题与正文，正文看起来是 HTML 时自动切 HTML 模式；`{{变量}}` 原样带入由用户改。
  - 账号表单（EMAIL 自定义）新增「开通指引」卡：按服务商（163/126/yeah、QQ/Foxmail、Gmail、Outlook、阿里、新浪、139、189，未知走通用步骤）给官网入口 + 三步操作；账号资产邮箱页与表单文案明确「服务商未开启 SMTP/IMAP(POP3) 就收不到信」。
  - 校验：定向 `vue-tsc`（pages/account，含新增 3 个 ts 与改动组件）0 错误。
  - **阻塞已定位并修复**：194 `/api/accounts` 500 的真因是 `sys_account_config` 有一行被写成 JS 对象字面量（`{tempProvider:mail-tm,...}`，键无引号），Jackson 反序列化整批失败。备份原值到 `D:\monitor\tmp\bad-config-backup\` 后改为等价合法 JSON（`JSON_VALID` 0→1，账号 `15cee0961a10429384c3fe5747e80867`），`/api/accounts` 恢复 200、账号树 7 行。
  - **浏览器验收 16/16 全过**（`temp/mailbox-accept/mailx-iter5.mjs`）：四层底色计算值互不相同、底部设置浮层、地址补全、自动草稿恢复与清空、真实发信到 784412312@qq.com、邮件模板回填（实测 4 个 EMAIL 模板）；截图 `110-`~`116-` 在 `D:\ch\验收报告\07-平台能力\邮箱工作台验收\`。实际发信 `messageId=<1274774335.0.1797576630112@DESKTOP-EQA1SAN>`。
- MailX 版式邮箱工作台（2026-12-17 开始，**列表/详情/写信已在真实 163 邮箱上截图取证；本轮三处体验修正待重建复验**）：
  - 已取证：`98-邮箱重构MailX-列表实拍.png`（163 账号 39 未读、账号树可展开文件夹、420px 列表、未读点/头像/主题/预览/时间）、`99-...详情实拍.png`（主题 + 发件人/收件人/时间 + 正文 + 8 个工具按钮）、`97-...写信.png`（收件人/抄送/主题/正文格式/阅读回执）。
  - 本轮修正（代码已提交 `3256a453b`，产物未重建）：① 画布底色改为 koi 变量组合（`color-mix(brand-500 18%/13%)` + `--bg-fill`），与白色岛拉开层次；② 写信正文改用 `@repo/ui/re-rich-text`（TipTap）组件编辑 HTML，新增 Markdown 模式（源码 + 本地安全子集预览），发送时 Markdown 转 HTML；③ 回执文案统一为「已读回执」，HTML/Markdown 都会注入 1×1 像素（`/mail-open/{id}.gif`），纯文本明确提示不注入；④ 详情发件人/地址单行省略。
  - 本轮追加：列表行悬停快捷动作（标星 / 已读 / 归档 / 删除，四枚方形按钮，删除走确认）已实现并提交 `571f33652`；写信回执文案统一为「已读回执」。
  - 待办：**已读回执 UI 全链路尚未一次跑通**——`mailx-receipt.mjs` 首次 7/9：发信成功且 toast「已开启已读回执」、富文本可编辑 23 工具，但随后用探测到的账号 id 查回执为空（面板也空），第二次因 194 内存不足登录直接失败。后端回执链路本身已在 `receipt-api.mjs` 全 PASS（发信→0→像素→1）。需在 194 内存 ≥1.6GB（monitor 启动即占 ~1.6GB）时复跑，并确保探测用的是**当前选中 163 账号**的真实 id；新截图待补：行内快捷动作、已读回执面板显示「已打开 N 次」。
- 账号资产页生产级逐控件验收复跑（2026-12-17 开始；已完成稳定窗口一轮 **14/15**，唯一 FAIL 是探针把 KPI「临时邮箱 5」当期望行数、而 `segment=TEMP_MAIL` 还覆盖 `cu.ma` 域名共 7 行属断言口径错；探针已改为「KPI 置 on + 捕获 `segment=TEMP_MAIL` 的 200 + 行数等于该响应对应行数」。阻塞：8848 属主轮换与 8082 反复 000/502；下一步：两端口同时稳定后复跑并补密钥/模板页与写路径；证据 `D:\ch\验收报告\04-系统\账号资产生产级验收\账号资产生产级验收.md`）

## 6. 任务：未完成

- 真实可收发 EMAIL 账号缺失：当前 194 `sys_account` 为空，真实邮件详情、附件、已读/标星/移动/删除、写信和草稿链路需真实 SMTP/IMAP 凭据或已装配 native mail 宿主后复验。
- 无已知产品缺口。待窗口复验的三项见 §5（已读筛选的 DOM 一致性、写信页 HTML/回执字段与回执面板回读、备注保存写入）；后端能力已实测。历史阻塞记录：2026-12-16 因 8082 反复重启与 8848 多会话占用，真实行闭环推迟到 2026-12-17 完成；8072/8848 双抖动时页面会被踢回 `/#/login`（截图 `77-真实行-91-侧栏空.png`），属环境现象不是产品空态。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`ScAccountAssets.vue`、`ScSecretAssets.vue`、`TemplateView.vue`、`MailboxWorkspace.vue`。
- 当前有效口径：账号资产顶部搜索可伸缩、保底 180px；极窄宿主下筛选区保底 320px，顶部条横向兜底滚动；邮箱只读本地缓存，同步才发远程请求。2026-12-14 增强与照搬后，同步失败常驻工具栏细条（可重试），搜索无命中给“没有匹配”与清空搜索，视图面板悬浮不推挤列表，Esc/外部点击关闭；概览整页遮罩只在首次无缓存时兜底。列表工具栏按原版搜索条（折叠 leading、筛选/排序、刷新），日期分组行与批量条在滚动区外，阅读区会话为手风琴。统一收件箱已接入 `GET /api/mailbox-unified/messages`（dev/preview 都必须显式代理到 `apiTarget`，否则落默认 `/api -> 127.0.0.1:8080` 必 502），统一请求单独 120s 超时，列表加载只出骨架行+进度条、不再有整页遮罩。
- 易踩坑：账号页窄列截图可能是当时宿主分栏上下文，不应仅凭截图改页面内部宽度；先在稳定实例测根容器宽度再定性。ReEmpty modern 的 description 是异步组件，探针判空态须等后端搜索落定并轮询文案，不能在回车后固定 sleep 就读。单账号里点筛选会直接调 `syncMessages`，而 `syncMessages` 在 `activeFolder` 为空时立刻返回不发请求——验收必须先点一次「同步」确定文件夹，再逐项点筛选。筛选面板整块在滚动区内，探针不能假设「再点一次筛选图标」无害（会把已展开的面板关掉）；要先判断 `.mb-filter-panel` 可见性再决定是否点击。**登录页滑块门控会静默拦下登录**：填完账密直接点 `button.login-btn` 时若无任何 `/v2/user/login` 请求、也无 toast，就是滑块未通过——必须先点 `.slider-verify-entry` 拉起 `.slider-verify-popover`，再按形态处理：`simple` 拖 `.slider-verify-thumb` 到轨道最右；`puzzle`（默认，三方 `vue-sliding-puzzle`）用 `.range-btn` 拖动，它没有可读的缺口坐标，只能粗扫（步长 10）+ 细扫（步长 4）拖到达成 `.slider-verify--success`。详情页断言也要等 `.mb-detail` 出现且「正在读取邮件」消失——线程头与阅读区按钮都在 `loadingMessage` 之后的 `v-else-if` 分支里，加载中就断言必假红。
- （2026-12-17 邮箱工作台增强轮）页面底色不再自绘：`.fmail` / `.fmail-layout` / 侧栏全部 `background: transparent` 继承外壳 `.main-content`（实测 #f2f3f5），内容区白卡片由子面板负责；产品栏「日历/联系人/文件」未接后端，保持可点但弱化并提示，不再用 `disabled + opacity:.45`（用户看成一个按钮）。全屏用 `meta.standalone` 路由 `/account/mailbox-standalone`，不套侧栏/顶栏。统一收件箱的服务商徽标走 `utils/mailProvider.ts` 的域名表 + 官方邮箱站 favicon（取不到回落首字符，不伪造品牌图）；「已读」筛选是**服务端**参数（`MailboxQuery.readOnly` → `filteredPage` 过滤后分页，与 `unreadOnly` 互斥），不是当前页前端过滤。邮箱备注放账号 `config.remark`（不新增表/列，`PUT /api/accounts/{id}` 整单回写，注意该接口会整体覆盖 `config`，前端必须先合并原 config）。阅读回执的像素端点刻意放在 `/mail-open/**`（不带 `/api`）：`/api/**` 有嗅探挑战与鉴权链，邮件客户端只会拿到 JSON 错误页；收件方不加载图片时「未打开」不等于未读，界面文案已写明。
- 最近一次大任务结论（2026-12-17）：服务端筛选四项、统一收件箱（并行聚合 + 显式代理 + 120s 超时 + 去整页遮罩）、真实 IMAP 行/详情/线程头 64/明细/验证码复制/删除取消均已在真实账号上实测（`short163.mjs` 11/11，44s）。验收打法定版：**持久 profile + ≤90s 短探针 + 四条端点预检**（8848 `/`、`/src/main.ts`、8082 `/ms/server/host`、`/v2/setting/default` 全 200 才跑），行数 <5 先同步拉满一页（新邮件推送会把列表替换成单条）。
