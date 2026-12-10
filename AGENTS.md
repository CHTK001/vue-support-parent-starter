# AGENTS.md — vue-support-parent-starter

> **模块边界与依赖铁律：[`../规则.md`](../规则.md)（`D:\ch\project\规则.md`），动手前必须先读并遵守。违反 R1/R2 = S0 严重 bug。**
> 全局规则：`C:\Users\Administrator\.config\opencode\AGENTS.md`；源码编辑红线：`C:\Users\Administrator\.agents\GLOBAL-SOURCE-EDITING-RULES.md`。

## 本仓库定位

Vue3 Turbo monorepo（`apps/` + `packages/`）前端工程。

## dev server 起不来先查磁盘（2026-12-08 实证）

- **现象**：vite 的 HTTP 请求全部 200，`/src/main.ts` 也能取到，但应用**永不挂载**——`#app` children=0、`#app-loader` 常驻、浏览器控制台报 `Failed to fetch dynamically imported module: .vite-cache/deps/framework-XXXX.js`，随后 `.vite-cache/deps` 目录消失或只剩 `deps_temp*`。
- **根因**：目标盘写满（实测 D 盘剩 0.2GB）。vite/rolldown 预构建写不进磁盘，日志里报 `磁盘空间不足 (os error 112)`，deps 被清空/留半成品，浏览器拿不到模块。**这个错误不会显示到页面**，只看页面表现会误判成代码或缓存哈希问题。
- **判据（按可信度排序）**：① `Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3"` 看 `FreeSpace`；② `vite-*.err.log` grep `os error 112`；③ 磁盘上 `.vite-cache/deps` 是否存在且文件数 >1000（正常实例约 1350~1500）；④ 报错里的 deps 哈希名与磁盘实际文件名逐一比对（同名带 `?v=` 前缀属正常，缺文件才是问题）。
- **两个易混项**：`main.ts` 里通常没有 `.vite-cache/deps` 直接引用（vite 只在子模块引用），不能据此判良；`504 Outdated Optimize Dep` 是预构建哈希失配（重新冷启动即可），与磁盘满不是同一件事。
- **修复顺序**：先腾出空间，再删缓存，最后单实例冷启动。缓存三处一起清：`apps/<app>/.vite-cache`、`<repo>/node_modules/.vite`、`<repo>/.vite-cache`；起完以「`deps` 文件数 >1000 且 `deps_temp*` 为 0」为就绪判据，不要只看端口是否监听。
- **可回收的大件**：`temp/` 下的历史验收产物（浏览器 profile 目录、各 app 的 `vite-cache*` 副本）、`apps/*/dist` 旧构建产物（重新 `pnpm build` 可再生）。清理前先确认目录未被 node/chrome 占用，**不要动其它会话正在跑的 dev server 产物**（如 `temp/oauth-prod`）。
- **腾空间实测（2026-12-08/09）**：`C:\Windows\SoftwareDistribution\Download`（约占 1.2GB，Windows 更新包，可安全删除）+ `%LOCALAPPDATA%\Temp`（约占 4.6GB，按文件逐个删、跳过被占用项）一次释放 **4.12GB**，C 盘 2GB → 6GB 后 vite 立刻恢复正常。`%LOCALAPPDATA%\ms-playwright`（约 1.5GB）是验收浏览器本体，**不能删**。
- **验收时还要防 vite 错误浮层**：任一在途会话缺文件（例如未入库的 `X.ts` 被删）会让对应路由编译失败，vite 弹出全屏 `<vite-error-overlay>` 并**拦截全部点击**，探针表现为任意控件 `click: Timeout`。判据是 `page.evaluate` 里 `elementFromPoint` 返回 `VITE-ERROR-OVERLAY`。它不是产品 UI，探针可移除；产品代码与 vite 配置不要为它改动。（2026-12-09 实证：`ReFlowGraph/internals/{structure,ports,engine-svg}.ts`、`pages/server/src/utils/hostHighlight.ts` 从未入库，属其它会话丢失的在途新文件。）

## OAuth 凭据中心页面（2026-12-05 用户定版）

- **归属**：页面包是 `pages/oauth`（`@pages/oauth`），宿主（monitor 8848）只挂路由 `/oauth-center` 到「账号管理」分组，页面内部不自带任何页头（禁止 `PageHeader` / `RePageHead` 这类顶部条）。系统壳 8096 若也要挂，直接引 `oauthRoutes` 即可。
- **承载业务全部来自现有真实端点**，不新增后端字段：AppKey `GET/POST /api/accounts/app-keys`、`PUT /{id}`、`POST /{id}/rotate`、`DELETE /{id}`；AK/SK `/api/accounts/ak-sk` 同构（多 `scopes` 前缀白名单）；服务端策略 `GET /oauth/admin/status` 与各热更新 POST。
- **版式定版为融合方案**（用户在 2 驾驶舱 / 4 轨道 / 5 便当 / 6 时间轴 / 8 卡组 里点选的组合）：左侧卡组式列表 + 中区三视图（总览便当 / 轨道 / 时间轴）切换 + 右侧检视。三视图共用同一套状态推导（`utils/credential.ts` 的 `badgeOf` / `summarize`），禁止各视图自己算一套「到期/可用」结论。
- **一次性明文**（AppKey 的 `plainSecret` / AK/SK 的 `plainSk`）只在创建或轮换的响应里出现一次：必须用独立「仅显示一次」区块展示（`components/RevealSecret.vue`），切换选中或重开弹窗即清空；列表与详情永远只显示「已配置」。
- **服务端策略要显式降级**：`/oauth/admin/**` 由 `OauthAdminAuthFilter` fail-closed 保护，未配置 `plugin.oauth.security.admin.token` 时后端回 401「管理控制台未配置访问令牌」。此时策略区显示真实错误 + 重试，**不得伪造开关状态**，也不得把 401 说成「已关闭」。策略条现有 **管理令牌输入框**（`ServerPolicyBar`，`aria-label="OAuth 管理令牌"`），用户填入令牌点「读取策略」才发请求；令牌随 `X-OAuth-Admin-Token` 头传（`oauthApi.adminRequest`）。管理端一律走**原生 fetch**，不经全局 `httpCrypto` 拦截器——否则任意 401 会被当成会话失效并踢回 `/login`（真实缺陷，实测 `#/oauth-center → #/login`）。
- **AppKey 的 OAuth 三字段由后端持久化**：`scope` / `grantTypes` / `redirectUris` 由 `SysAccountAppKeyServiceImpl.create/update` 落库（create 无条件写、update 显式传值才覆盖，空串=清空、null=不改；前端提交空值用空串）。库表 `sys_account_app_key` 有 `_scope/_grant_types/_redirect_uris` 三列。曾因 service 漏写导致 UI 收了却回读为空（真实缺陷，已修并部署 194）。
- **轨道/时间轴自适应口径**：轨道节点宽 168px、名称允许两行折行（`word-break:break-all`），不把长名截成半截编号，左下角有运行态/连线图例；时间轴窗口按数据自适应（最早 `createdAt` ~ 最晚 `expireAt`，留 8% 边距、最短 30 天），到期文案放条外（短寿命凭据条很窄，塞进条内必被截），条只显示已用/剩余进度，hover 给出精确创建/到期/最近使用时间。
- **首载与失败口径（2026-12-07 补）**：`useCredentials` 用 `bootstrapped` 区分「还没拉过」与「确实为空」——首载前显示与卡组行同盒形的 `ReSkeleton` 骨架，不能在数据到达前闪「还没有凭据」假空态；整表失败用 `ReErrorState`（不手搓 alert），单类失败（AppKey 成功 / AK-SK 失败）用 `partialErrors` 在列表顶部提示失败项并可重试，成功的另一类照常显示。`loadedAt` 只在真取到数据时刷新，失败保留上次成功时刻，顶部数字带「更新于 X」据此显示。
- **顶部数字带 + 手动刷新（2026-12-07 补）**：页面骨架是 `.oc-wrap`（flex 列）= 顶部 `.oc-band` 数字带 + `.oc` 三栏栅格；数字带承载 总数/可用/即将到期/已过期/停用 + 「更新于」+ 刷新按钮，是唯一的顶条（仍无页头）。`.oc` 用 `flex:1; min-height:0` 撑满剩余高度，不得改回 `height:100%`。
- **服务端策略可编辑项（2026-12-07 补）**：令牌 TTL 与限流在策略条上是「带下划虚线的可点文本」，分别打开 `el-dialog` 调 `setTokenExpire` / `configRateLimit`；这两个热更新端点在 194 未配 `plugin.oauth.security.admin.token` 时仍 401，UI 只在拿到 status 后才渲染，不伪造。
- **多值字段用标签而非逗号串（2026-12-07 补）**：检视区「权限范围 / OAuth 授权」用 `ReTag` chips、「回调地址」逐条列出（不再只显示「N 个」），并在 `.el-descriptions__content` 上对含 `.insp__tags/.insp__uris` 的行放开 `white-space: normal`，避免被 `nowrap` 截断。
- **一次性明文窗口内的接入示例（2026-12-07 补）**：`revealed` 仍在时（刚刚签发/轮换），检视区接入示例直接填入真实 secret/SK，用户可一步复制即用；离开窗口后回落到 `<your-secret>` 占位。判断靠 `revealLive`（`revealed.id === row.id`）。
- **建议轮换提示（2026-12-07 补）**：`utils/credential.ts` 的 `rotationHint` 用 `updatedAt ?? createdAt` 近似「最近一次变更」，超 `ROTATE_HINT_DAYS=90` 天且状态为有效/即将到期时在检视头部显示「建议轮换」标签；后端无独立轮换字段，口径是「长期未变更」而非精确轮换时间。
- **无障碍（2026-12-07 补）**：视图页签 `role=tab` + `aria-selected` + roving `tabindex`，`ArrowLeft/Right/Home/End` 切换并移动焦点（`.oc__switch` 上 `@keydown`）；卡组行 `aria-label` 含类型/名称/状态/到期，不再只有 `aria-pressed`。
- **失败态不得冒充真实值（2026-12-07 补，本轮已落实验证）**：整表失败时列表用 `ReErrorState`（真实原因 + 重试），数字带显示「尚未成功加载」、健康度显示「统计不可用」、到期窗口显示「数据不可用」，**不显示 0**。截图 `ui-v2/01-page-top.png`（明）与 `03-dark-band.png`（暗）即该口径的证据。
- **按钮统一右对齐（2026-12-07 全局口径）**：弹窗/抽屉 footer 用 `.policy__footer { justify-content:flex-end }` 这类右对齐容器，左侧只放说明不放操作；`ReDialog` 的 `.dialog-footer` 本身已是 `flex-end`，业务弹窗无需再加壳。
- **表格操作列按钮统一 `ReButton layout="square"`（2026-12-08 用户定版）**：行内操作禁止 `ReButton link` / 裸文字按钮；一律 `layout="square" + icon + tip + aria-label`，写操作用 `type="primary|success|danger"` 区分，操作列宽按按钮数固定（3 枚 150px、5 枚 250px）。支付页商品/分账操作列已按此收敛，浏览器实测按钮为 `.rs-btn` 且 `aria-label` 完整、按钮内无文字（证据 `SQ-01/SQ-03` 截图、`operation-column-square.json`）。
- **商品双栏图表与统计中心（2026-12-08 用户定版）**：商品页 toolbar 的 square 按钮切换「表格 / 图表」；图表态左侧表格不变、右侧 `ChartGrid`，点击行切换该商品趋势/预测/雷达，默认展示全部商品销售饼图与订单金额趋势。统计中心 `/stats` 五页签（订单/商品/退款/用户/钱包）均用真实接口数据前端聚合，预测口径为窗口 3 的移动平均向后 7 天（`views/chartOptions.ts`），禁止 mock。订单/退款/钱包页 toolbar 的 square 按钮跳转对应统计页签。
- **销售商与商户边界（2026-12-08 用户授权定版）**：销售商不新建实体，直接复用商户台账 `/api/merchant/*`；地点/营业时间/补充资质写入 `remark` 的 JSON（负责人/联系方式/资质证书用商户原生字段），启停用 `operateMerchant`。商品「关联商户」多选即多销售商。渠道提供商仍归 account 渠道管理，不在销售商页重复建。
- **共享工作区清理事故（2026-12-08）**：其它会话 `git clean` 删除了大量未跟踪源码（支付页 10+ 组件、packages/ui 的 ReMoney 与 shared 样式、theme 的 split-pane/窗口壳等）。已按最小可用契约重建；这些重建文件仍是未跟踪状态，恢复其它会话备份时须先比对，避免互相覆盖。库存域源码已重建并修复 `set` 的 `@Version` 缺陷（改 `LambdaUpdateWrapper`，新增 `/stock/init-missing`）；product 域源码仍未恢复，`mvn compile` 仅增量可用，clean 编译未验证。
- **验收探针口径（2026-12-07 补）**：`test/oauth/ui-v2.mjs` 支持 `E2E_BASE` 覆盖端口；登录用真实表单 `.login-form input.el-input__inner`（admin/admin123）+ `button.login-btn`；判定前先轮询到应用水合（`body` 非空 + 出现登录表单或菜单），不靠固定 sleep；未挂载时输出 `MOUNT_FAILED_DETAIL` 并把后续断言降级为 SKIP 而不是抛错崩溃；共享 8848 若加载了其它会话的 `vite-cache-private` 缓存会产生模块拉取失败噪声，断言需按来源过滤。
- **调用上限与额度状态（2026-12-07 定版）**：`sys_account_app_key` / `sys_account_ak_sk` 各加 `call_limit`（0=不限制）与 `call_count`；`create` 归一化上限并把计数置 0，`update` 用「null=不改」；验签通过后 `SET call_count = call_count + 1`（连同 `last_used_at` 一条 UPDATE）**原子递增**，判定读**库内真实值**而非缓存行；超限 AppKey 返回 false、AK/SK 返回 `AK_QUOTA_EXCEEDED`。恢复入口是 `POST /api/accounts/{app-keys|ak-sk}/{id}/reset-call-count`（只清计数，不动上限与 Secret）。
- **`quota` 是状态机第五态（2026-12-07 定版）**：`CredentialState` = `ok | soon | expired | quota | off`，**优先级** 停用 > 过期 > 额度用尽 > 即将到期 > 有效（时间失效优先于用量失效，原因不同必须分开表达）。`badgeOf` 同时返回 `callLimit/callCount/quotaRatio/quotaExhausted/quotaText`，**所有视图（列表/健康环/到期窗口/轨道/时间轴/检视）一律消费 `badgeOf` 的结论**，禁止各视图自己算一套额度判断（本轮就修过一次：检视区曾单独算 `quotaExhausted`）。`summarize` 增加 `quota` 计数，`healthy` 不含额度用尽。
- **额度用尽的配色归 P2**：`--sev-p2-text/bg/border`（不是 `--status-warning-*`，koi 令牌里不存在该组；写不存在的令牌会静默失效）。用 `--brand-200` 之类不存在的品牌色同理禁止。
- **一次性明文的清空点（2026-12-07 修）**：`select()` **每次**选中都 `clearRevealed()`（点回同一条也不能复活）；筛选 watch 必须包含 `filter.status`（漏了它，切换状态筛选后 Secret 仍留在屏上）。
- **列表排序**：`useCredentials.sortBy`（`urgency|usage|name|created`），排序统一走 `sortRows()`，**入库顺序与界面顺序共用一套**；`urgency` 用状态机优先级，`usage` 按额度消耗比例降序。
- **批量操作**：多选态只作用于筛选后的可见行；批量停用/重置额度/删除都走 `confirmThen`（删/停用必须确认），逐条执行并汇总「成功 N / 失败 M + 前两条原因」，不因单条失败中断整批。
- **首载骨架与失败态（2026-12-06 增强）**：`useCredentials` 的 `bootstrapped` 区分「还没拉过数据」与「确实没有数据」——首载前列表与总览数据卡显示骨架（`.oc__skrow` 独立类名 + 骨架，不闪「还没有凭据」假空态）；整表失败（两类都没拿到）用 `@repo/ui/re-error-state`（不手搓 alert）；**单类失败**用 `.oc__partial` 细条提示失败项并可重试，成功的另一类照常显示（`partialErrors` 别再吞掉）。
- **状态筛选与明文示例（2026-12-06 增强）**：列表新增状态筛选（`.oc__sf` 药丸：全部/有效/即将到期/已过期/停用，与 `badgeOf` 状态机同源），**必须用独立类名 `.oc__sf`，不得复用种类页签 `.oc__tab`**（审计按 `.oc__tab` nth 索引锁定种类页签）。检视区「复制示例」在一次性明文仍在手时复制「含真实 Secret 的可运行示例」（替换 `<your-secret>`），可视示例仍用占位、不在页面重复露明文。
- **样式只用 koi 令牌**（`packages/theme/src/styles/tokens.css`）：颜色走 `--brand-*` / `--bg-*` / `--text-*` / `--border-*` / `--pulse-*` / `--sev-p*` / `--status-*`，禁止 hex 字面量；状态色与「到期」语义对应（有效=`--pulse-online`、即将到期=`--pulse-unknown`、已过期=`--pulse-alarm`、停用=`--pulse-offline`）。
- **宿主接线两处必改**：`vite.config.ts` 的 `alias["@pages/oauth"]` 与 `/oauth` 代理（并在摘 Origin 的过滤器里加 `url.startsWith("/oauth")`，否则 POST 会被 CORS 拦成 403）；`tsconfig.json` 的 `paths` 加 `@pages/oauth` / `@pages/oauth/*` 与 `@repo/ui/re-date-picker`，`include` 加该包 `**/*.d.ts`。

## 展示口径：UI 只显示名称，不显示 ID（2026-12-05 用户定版）

- **面向用户的界面一律显示业务名称**：列表列、详情抽屉、筛选下拉、浮层、提示、图表标签、导出内容都不得把 `merchantId` / `userId` / `channelId` / `productId` / `templateId` 等内部标识当作展示文本。内部标识只用于请求参数、对象 key、路由参数与比较。
- **名称取不到就明确占位，不拿 ID 冒名**：显示「商户信息不可用 / 用户信息不可用 / 渠道信息不可用」这类占位，并保持可辨识；禁止回退成裸 ID。名称补齐沿用后端已返回的 `merchantName` / `channelName` 或 `UserQuery` 契约（`nickname（username）` 口径，与优惠券翻译同源）。
- **编号只展示业务编号**：订单号、券码、流水号可以展示；数据库主键不展示。选择器的 `value` 用 ID、`label` 用名称，回显必须是名称。
- **验收断言**：页面可见文本中不出现「裸 ID 当名称」；缺名称时断言占位文案而不是断言 ID。
  - OAuth 凭据中心的右检视曾显示 `归属 2`（`sysUserId` 原值），已改为「本人 / 部署级共享」；新增字段或新页面时同样要检查 `owner` 这类内部标识不得直接上屏。

## UpdateProvider 页面定位（2026-12-01 用户定版）

- **动态库页（下载与修复）以本机库检索为主**：默认进入 Native 文件检索，扫描本机动态库；只有服务器缺库时才走在线下载/部署。部署记录是辅助入口，不是首页主轴。
- **软件目录是软件备份库**：页面负责把安装包下载并留存到软件目录，操作文案用“备份/已备份/下载备份”，不要按“安装更新器”定位。
- **已安装页更新直接安装**：更新包先落到系统设置的可配置临时目录，安装阶段串行（一次一个），安装完成后由用户在设置页清理临时文件；临时目录不得等于软件目录或其父目录。
- **软件目录不提供环境切换**：下载的 exe/msi 只是仓库备份，不得用 `.updater/current` 硬链接冒充“已在使用”；版本环境切换只在已安装页通过执行所选版本安装器完成，系统实际版本由安装器更新。
- **版本目录只列真正可下载的资产**：HTML 版本索引必须解析页面里的真实安装包链接（Python 用 `https://www.python.org/downloads/windows/`），不能按目录名套 `downloadUrl` 模板；只有源码的目录（如 `3.16.0a1/`）不得当成有 Windows 安装包的版本。验收时逐版本点下载，不能只看版本号数量。
- **下载任务不跳页**：软件目录点下载后留在本页，`ReButton` square 的 `progress` 在按钮内显示进度，任务行内也显示进度；后台已提供真实字节级进度（`params.unit=bytes`，`progress` 为真实百分比，任务页显示「百分比（已下载 / 总量）」），不再用不确定动画冒充；提交成功用 `@repo/core` 的 `msgSuccess` 轻提示，不写长文案。
- **下载策略在系统设置**：分片下载开关（`ReSegmented` 开启/关闭）、分片数量（默认 6）、片名前缀（默认 `temp_`）；服务端支持 Range 时分片并发，不支持自动回退单线程，断点续传自动生效。设置保存接口必须同时落 `downloadSegmented/downloadSegments/downloadSegmentPrefix` 三字段，只改前端不补后端会出现「保存后回读 6/temp_」的假成功。
- **已安装页支持卸载与批量卸载**：行内第三枚 danger square + ReTable 勾选后的「批量卸载（N）」；都进 `uninstall` 任务队列（`names` 批量），不要在前端直接执行卸载命令。
- **磁盘工具组**：`/disk` 空间分析页采用「指挥舱」方案（左侧仪表轨 + 中央 HUD 角标 treemap + 底部滚动读数条 + 右侧最大文件/类型占用），扫描走 `disk-scan` 任务；侧栏分组「磁盘工具」。目录下拉选项只来自后端 `/api/disk/roots`；点击目录或「上级」只定位路径、不重新扫描，唯一扫描入口是「扫描」按钮。**三栏吃满剩余高度**：`.cock-grid` 取 `flex:1 + min-height:0 + grid-template-rows:minmax(0,1fr)`，左栏主读数与右侧双卡 `flex:1`、列表内部滚动；≤1100px 单列并由 `.main-content` 滚动，底部不留白。
- **动态库左侧工具栏用方形 ReButton + tip**，不要用文字按钮；界面文案不要提“Native 引擎”等技术炫耀词。

## AI 应用 UI 重构范围（用户 2026-11-28 明确）

- `vue-support-ai-starter` 的整体框架保持原样；只重构各菜单进入后的内部页面和组件。
- 不重设计全局导航、全局侧栏、顶栏、框架布局及设置侧栏的装配方式；不得套新的双栏壳或全站覆盖样式。
- 视觉方案比较、布局优化与逐控件验收均落在内部页面/组件范围，保留真实接口、权限与业务功能。

## 模型管理·对比交互（2026-12-01 用户定版）

- 卡片右上角是「对比」胶囊（`aria-pressed` 表达勾选态），对比上限 3 个；超出时托盘抖动 + 提示，不静默丢弃。
- 已选 1 个即出现底部对比托盘（3 个槽位 + 已选计数 + 对比 / 清空），与吸底余额条同为详情壳固定段，不随模型列表滚动。
- 列表复选框是批量选择（管理员不限量）；只读账号没有批量写动作，复选框即「加入对比」，同样受 3 个上限约束。
- 两者共用一份已选集合：选中数超过对比上限时托盘整条隐藏（那是批量选择集，不是对比集）；切换供应商时清空已选。
- 对比表与卡片同源取值（`cardMeta` / `capabilityItems`），价格低者、速度与 RPM 高者标「最优」，缺值不参与最优判定。

## 三条铁律（摘要，全文以 `规则.md` 为准）

1. **R1 禁止业务穿插**：前端不得实现后端业务规则；判重、级联、归属、校验等以后端为准，前端只做展示与交互。
2. **R2 禁止穿透**：只调用后端契约接口，不假设表结构、不绕过接口直连数据。
3. **R4 复用优先**：通用组件/工具先进 `packages/`，不在各 `apps/` 里复制一份。

## 应用装配入口（PC / 小程序统一）

- 唯一入口 `@repo/app` 的 `createContextApp`，新增 `platform`：`"web"`（缺省）/ `"wechat-miniapp"`。
- Web 分支 = `createVueApp`（vue-router / pinia / axios / localStorage）；小程序分支 = `@repo/app/wechat-miniapp`（uni storage / uni.request / token / `ctx.sse`），源码在 `turbo/app/src/wechat-miniapp`。
- 小程序上下文的出口是固定的：`storage` / `token` / `http`（只有 `request`）/ `sse`（只有 `stream` + `supported`）/ `unwrap`。**不做令牌续期**（无 refresh、无常驻定时器，401 直接清令牌回登录页）、**存储不加解密**（小程序沙箱本身隔离）；流式只能经 `ctx.sse`，业务层不得自己解析字节流或另开 `uni.request`。
- 重载收窄：`{ platform: "wechat-miniapp" }` 字面量 → `MpAppBuilder`，其余 → `VueAppBuilder`；PC 应用保持不写 `platform`。
- 平台差异用「接口 + 实现」表达：`turbo/app/src/platform/types.ts`（`AppPlatformAdapter`）+ `web.adapter.ts` + `registry.ts`（查表一行分发），入口不写 `if (platform === ...)`。**包根只装配 web**：小程序适配器不进包根注册表（静态引入会把 uni 运行时拖进所有 Web 应用的模块图），小程序走 `@repo/app/wechat-miniapp` 专用入口 + vite alias（与 React 移到 `@repo/app/react` 同一先例），Web 侧误传 `platform: "wechat-miniapp"` 运行时指路报错。新增 Web 平台 = 新增实现文件 + 注册一行。
- 小程序工程 `apps/vue-support-ai-miniapp-starter` 也只写 `import { createContextApp } from "@repo/app"`（与 PC 同一行）；构建期用 vite alias + tsconfig paths 把 `@repo/app` 解析到 `turbo/app/src/wechat-miniapp`，避开包根的 `virtual:uno.css` 等 Web 副作用，不新增 workspace 依赖链接。
- 业务服务层复用 `@pages/ai/src/services/modules/*.api.ts`（只依赖 `this: ApiContext`），**不要**再建 `pages/wechat-miniapp-core`；平台差异只允许落在传输适配（`_request` / SSE）。
- 小程序 UI 用 `wot-design-uni`，组件走 `pages.json` 的 easycom 通配符（`^wd-(.*)`）：模板里所有 `wd-*` 零 import 可用，按模板用量打包；**不要**用 `import.meta.glob` 收集全量组件（小程序编译器要求 `components` 静态可解析，glob 结果进不了 `usingComponents`）。需要严格校验某组件 props 时可单独局部 import，两者可共存。PC 用 `@repo/ui`；两端只共享设计令牌，**不要**把 `wd-*` 组件或 `@repo/ui` 组件互相搬。
- 小程序自建组件放 `src/components/<name>/<name>.vue`（同样由 easycom 自动登记，模板零 import）；AI 输出的富文本走 `src/utils/markdown.ts` 的轻量子集 AST + `markdown-body`/`md-inline` 渲染，**不要**引入产出 HTML 的 Markdown 库（`mp-weixin` 无 DOM，`v-html` 不可用）。
- **独立页面应用绕过 `@repo/app` 引导时必须自收首屏 loader**：createVite 共享模板注入的 `#app-loader`（`public/loader.js`，fixed 全屏、z-index 9999）平时由 `createVueApp` 的 `hideAppLoaderWhenReady` 收起；不走共享引导的裸 `createApp` 应用（如 `pages/logger`）若不自行「路由 ready → 双 rAF → `window.hideAppLoader()`」，遮罩会永久盖在页面上拦截一切点击（表现：应用功能全部正常，但浏览器自动化所有 click 因 "sys-loader-shell intercepts pointer events" 超时）。写法参照 `pages/ai/src/main.js`。

## 渠道管理口径（跨仓库硬约束）

- 渠道管理**整体**属于后端 `spring-support-account-starter`；页面只调用 account 提供的渠道管理 API（如 `/api/channels`、`/api/providers`）。
- 后端 ai-starter 只是 `FreeChatClient` 消费方，前端不得依赖 ai 侧的渠道实现细节。
- 模型数量、开关、连接等展示口径必须与「已开启渠道 × 已开启模型」一致，不得用前端兜底掩盖后端数据问题。

## 供应商图标与品牌解析（2026-12-09 定版）

- 图标映射表在 `pages/ai/src/components/models/providerIcons.ts` 的 `PROVIDER_ICONS`，素材放 `apps/vue-support-ai-starter/public/images/providers/`（其它应用由 createVite 的 `serveSharedAiImages` 按 `/images/**` 回源）。新增一家供应商要同时落三处：`PROVIDER_ICONS`（key → 文件名）、`DOMAIN_BRANDS`（base_url 域名片段 → 品牌）、`NAME_BRANDS`（名称片段 → 品牌）；只加映射不加素材会 404，ProviderLogo 会回退首字母头像。
- **深色主题反色清单 `MONO_DARK_ICONS`**：纯单色（黑 / 深灰）品牌图在深色底上「黑压黑」，要加进这个集合由 ProviderLogo 反色；带品牌色的图不加（有黑色实心底 + 白色细节的方块标也不加，反色会翻成白底反而不像原品牌）。判定口径是像素扫描：有效像素平均色度 ≤ 6 且亮度 < 95。
- **Coarena（2026-12-09 接入）**：图标 `coarena.png` 取官方 PWA `icon-512` 裁切后按亮度去白底（标记是深色单色，故进 `MONO_DARK_ICONS`）；模板在 `model.constants.ts` 的 `PROVIDER_TEMPLATES`（协议 openai、地址 `https://coarena.ai/api/v1`、Key 页 `https://coarena.ai/account/api/keys`），分类归「聚合中转」（`PROVIDER_CATEGORY_MAP`）。Coarena 的额度**不是现金钱包而是每日美元额度**，余额面板用 `coarenaView` 专属视图分开展示「每日额度」与「付费余额」，不混成一个余额；其余厂商的回退仍走通用 parts 进度条。

## 样式与主题口径（koi 设计令牌，2026-11-24 用户定版）

- 页面/组件样式中的颜色、阴影、圆角、缓动等**一律引用系统 vue 体系的 koi 变量**；禁止在业务样式里硬编码 hex/rgb 色值或自造局部颜色变量。
- 令牌唯一来源：`packages/theme/src/styles/tokens.css`——`--brand-*`（品牌）、`--bg-*`/`--border-*`/`--text-*`（中性）、`--status-*`/`--pulse-*`（状态）、`--sev-p*`（告警级别）、`--metric-*`（指标）、`--proto-*`（协议）、`--shadow-*`/`--radius-*`/`--focus-ring`/`--ease-out` 等；Element Plus 组件变量使用 koi 主题映射后的 `--el-*`（`packages/theme/src/themes/koi/styles/`）。
- 需要新令牌时先进 tokens.css 的 koi 体系再在页面引用，不要页面私设；主题相关改动须在明暗两套主题下都验证。
- **嵌入组件不再外加边距（2026-11-24 用户定版）**：Re* / Element Plus 等组件自带内边距与留白（如 el-card 的 body padding、ReTable 的容器留白、el-form 的项间距），把组件嵌入页面/卡片/区块时，**不要在外层容器再叠一层 padding/margin 把它包起来**——双重边距是布局发虚、对不齐的常见根因。调整间距只在布局层用 flex/grid `gap` 排布，或用组件自身暴露的间距变量；禁止「组件自带边距 + 包裹 div 再加边距」的写法。
- **多栏布局优先复用 `packages/ui` 组件（2026-11-30 用户定版）**：列表 + 详情主从分栏统一用 `@repo/ui/re-rail-split` 的 `ReRailSplit` 处理拖拽、双击复位与宽度持久化，页面只负责左右栏内容；需要多面板 / 页签拆分的工作台用 `ReSplitLayout`。不得在业务页用自定义 grid + 拖动逻辑重做同一套分栏能力，否则宽度持久化、键盘微调、窄屏折叠等功能会反复缺失。
- **ReSplitLayout 手柄（handler）配置定版（2026-12-07，验收 8/8，报告 `D:\ch\验收报告\ReSplitLayout手柄配置验收.md`）**：`ReSplitLayout` 新增 `handler?: 'ghost' | 'bar'`，**默认 `ghost`**——无中间小棍：面板间 5px 缝隙常态全透明仍可拖拽，悬停/拖拽显居中 1px `--brand-500` 发丝线（`::before` opacity 过渡）；`bar` = 现状实条小棍（`--border-subtle` 底色 5px 条，悬停/拖拽整条品牌色）。`ResizeHandle`（公共导出，koi Main / ai PluginsPage 直用）同步加 `variant?: 'bar' | 'ghost'`，**默认 `bar`**——直用方不传新属性视觉与交互逐字节不变；形态经 `provide('split-layout-handler')` 注入、递归 `SplitLayout` 逐级透传。两形态命中区与拖拽手势完全一致（5px 命中、col/row-resize、5% 最小面板保护）；根类钩子 `re-split-layout--handler-<handler>`，koi 悬停整条变色规则只挂 bar 形态。探针踩坑：拖拽后面板移位，后续悬停/拖动断言必须**每步重读 handle boundingBox**，用旧坐标会假红（`：hover` 与 mousedown 落在面板上）。
- **分栏/跑马组件自绘定版（2026-12-06 用户定版 A，盘点 `D:\ch\验收报告\packages-ui组件Element-Plus依赖盘点.md` §八）**：EP（本仓 2.14.7）自带 `el-splitter`/`el-splitter-panel`（`lazy` 自 2.11、`collapse` 自 2.10.3），但其**容器形态**（splitter 自己管两个 panel）与 `ReRailSplit` 的**手柄契约**（父级 flex 管两列、手柄只报宽度、11px 列距、`v-show` 可折叠、koi 4px 竖条+三点握把）冲突，10 个消费页（account×4 / datasource×2 / server×3 / template-starter）都按手柄形态使用；`ReSplitLayout` 的布局树 + 面板页签拆分 + 服务端布局灌入在 EP 无对等原语；`ReSeamlessScroll` 的连续跑马语义 `el-carousel` 替代不了（无纵向、无步进/hover 暂停续走/数据变更 reset）。三者维持自绘，**不得新增 el 版分栏的第二套实现**（R4 同一能力两份实现 = S0）；`ReScrollbar`/`ReScrollNav` 已基于 `ElScrollbar`，不用动。
- **ReBreadcrumb/ReImage el 化定版（2026-12-06，验收 27/27，报告 `D:\ch\验收报告\packages-ui组件Element-Plus依赖盘点.md` §9.3 + §十）**：`ReBreadcrumb` 基座 `el-breadcrumb`/`el-breadcrumb-item`——EP 2.14.7 的 item **对末项也恒渲染分隔符 span**，`:empty` 压不住（Vue 空串留空文本节点），必须 `.el-breadcrumb__item:last-child .el-breadcrumb__separator{display:none}`；`separator` 插槽存在时 el 原生置空串 + 根类 `re-breadcrumb--custom-sep` 整份隐藏。`ReImage` 基座 `el-image`：预览走 `preview-src-list` + `previewTeleported`，`previewList` 多图由「声明未生效」变真实可用；错误回退/加载占位走 `#error`/`#placeholder` 插槽，`is-loaded`/`is-error` 状态类保留。viewerjs 依赖不删（ReImageGroup、pages/ai 仍在用）——2026-12-07 已被覆盖：ReImageGroup 收敛后 viewerjs 从 `packages/ui` 摘除，仅 pages/ai 与 ai 应用壳自用保留。EP 2.14 图片查看器根类是 `body > .el-image-viewer__wrapper`（不是 `.el-image-viewer`），只渲染当前一张 img（`currentImg`+过渡），切图看 img src 变化，`ESC` 关（`closeOnPressEscape` 默认开）；查看器打开后键盘监听要 ~0.6s 才注册好，按键前先等。viewerjs 2.x 浮层根是 `body > .viewer-container[role="dialog"]`（1.x 的 `.viewer`/`.viewer-stage` 类名不存在，图片在 `.viewer-magnifier-image`）。
- **ReImageGroup 预览收敛 EP 基座定版（2026-12-07，验收 8/8 + 回归 ig 2/2 + img 7/7，报告 `D:\ch\验收报告\packages-ui组件增强验收.md` §一）**：`ReImageGroup` 预览从 viewerjs 换成 `ElImageViewer`（组件内渲染 + `teleported`，与 ReImage 的 `preview-src-list`、ReAlbum 的 `el-image-viewer` 同一套基座），不留双开关（R4 单实现）；`packages/ui` 摘除 `viewerjs` 依赖与宿主 `optimizeDeps` 的 `@repo/ui > viewerjs` 条目；pages/ai 的 `ImageSearchPage` 页面级 viewerjs 自用不动（依赖由它自己声明）。EP image-viewer 键盘口径（2.14.7 源码实证）：`infinite` **默认 true**——末张右键回绕首张、首张左键回绕末张；`handleActions` 在 `loading||loadError` 时整体早退，**切图键撞图片加载窗口会被静默吞**，探针按键前确认 img 已 `complete`；查看器 `onMounted` 才注册键盘监听，打开后等 ~600ms。探针坑：`check()` 漏传断言值恒 `!!undefined=false` 假红；两图 data-URI 同尾时截尾比较区分不出切图，断言用全量 src 相等/不等。
- **ReEcharts 引擎按需定版（2026-12-07，验收 4/4，报告 `D:\ch\验收报告\packages-ui组件增强验收.md` §二）**：`import * as echarts`（全量包，dev 预构建 10MB 量级）改模块级共享 `import("echarts")`（多实例不重复拉，口径同 `hooks/useEchart` 先例——它注释里有抓包页 2.9s→2.6s 的实测）；`init()` 改 async + `initializing`/`disposed` 守卫，加载窗口画布空白、`ready` 延后（ReChart 的 `onEchartsReady` 纯透传无破坏，`getInstance` 期间返 null 宿主持有方全 `?.`）。**范围判定**：three 系（ReThree/ReAvatar3D/ReClineCharacter/ReMap3D）与 ReFlowGraph（x6+6 插件+engine-25d three）的引擎虽静态直通，但消费方 3D/详情视图页已组件级按需（`logger TraceView`/`payment PaymentOrdersView` 的 `loader: () => import("@repo/ui/re-flow-graph")` 先例），再拆引擎/包装件属无意义拆包——不动；cropperjs 小件不动。dev 实证口径：echarts 被 vite 拆成 `deps/echarts_core|charts|components|renderers` 四子 chunk，**判定「首屏不进 echarts」用 Playwright request 监听数 `/deps/echarts` 请求**（performance resource API 是 250 条循环缓冲，长会话挤出后 matches=[]，不可用）；canvas 出图断言用中心 120×120 采样区 >1 种颜色。docs 宿主挂载瞬间容器 0×0 时 echarts 会警告 `Can't get DOM width or height`，`autoResize` 60ms+ResizeObserver 自愈，属 docs 壳预存行为非缺陷。
- **ReCarousel/ReTimeline a11y 定版（2026-12-07，验收 15/15，报告 `D:\ch\验收报告\packages-ui组件增强验收.md` §三）**：ReCarousel 全 APG 轮播面——区域 `role=region[aria-roledescription=carousel]`（`label` prop 缺省「轮播」）、幻灯片 `role=group[aria-roledescription=slide]` + `aria-label「N / M」`、**loop 克隆位 `aria-hidden=true`**、箭头/指示器 `aria-label` + 激活点 `aria-current`、sr-only 播报区（自动播放 `aria-live=off`、关闭后 `polite`，APG 互扰口径）、方向键切页（输入类控件内不劫持）、触摸滑动（≥40px + 主轴匹配）、`prefers-reduced-motion` 命中停播 + 关过渡。**顺带修两存量缺陷**：① loop 指示器 off-by-one（指示器遍历原始 items 却套 displayItems 的 `realIndex` 换算 → 激活点与跳转错位一格；修为按真实索引直接比对，`indicatorOffset` 死代码同批删）；② `interval` 动态变化不重启定时器（补 `watch(stop+start)`，docs 面板置 0 即生效）。ReTimeline：容器 `role=list`、条目 `listitem` + `tabindex=0` + Enter/Space 同触发 `item-click`，聚焦态 `--focus-ring` inset 盒内环。探针口径：car 交互断言必须先把 docs 面板 `interval` 置 0（number 控件 `.rm-number__input` 填+失焦，非 JSON 控件）再动键盘/触摸/指示器，否则 3s 自动推进构成漂移源；rm 段独立 `reducedMotion:'reduce'` context；合成触摸用 `new TouchEvent+new Touch` dispatch（`@touchstart.passive` 监听照样收到）；`transition:none` 的 computed 时长 Chromium 偶报 `1e-05s`，判「≈0」用 `<0.001` 阈值。
- **ReCarousel API 人体工学定版（2026-12-07，验收 3/3，报告 `D:\ch\验收报告\packages-ui组件增强验收.md` §四）**：全库 106 组件「回调 prop 双通道」扫描（`onXxx` 回调 prop 与同名 emit 并存）**唯一命中 ReCarousel**（`onChange` prop 与 `change` emit 在 `goTo()` 里 100% 同参同发）——全库其余 105 个组件都是「事件 + 可选 v-model」单通道，ReCarousel 是唯一 React 风回调 prop，按「删除即删除」直接移除（不留兼容层）：删 prop 声明 + `goTo` 内 `props.onChange?.()` + docs 示例/registry 快照 3 处同步；切换 API 统一 `v-model + @change`，`beforeChange` 异步门禁保留（能力钩子非回调通道）。仓内消费面 grep 清零（仅自动生成 docs 件）；仓外宿主若直用 `:on-change` 退化为 attrs 透传（不崩、无行为），需改 `@change`。扫描器 `temp/ui-el-accept/scan-dual.mjs`（遍历 `packages/ui/src/components/*/index.vue`，cbProps 正则 `\bon[A-Z][a-zA-Z]*\??\s*:\s*\(` + emits 正则 `\(e:\s*["']([a-z-]+)["']` 判双通道）。
- **挂载矩阵收口回归定版（2026-12-07，定向 8 组件 8/8，报告 `D:\ch\验收报告\packages-ui组件增强验收.md` §五）**：el 化/预览收敛/引擎按需/a11y/人体工学系列收口用「docs 宿主 + 逐组件独立 page 挂载」做回归网，判据 = `.docs-preview[aria-busy=false]` 且非 requirement/ReErrorState 态 + 挂载期 0 pageerror。定向面 = 系列实际触碰的 8 组件（ReBreadcrumb/ReImage/ReImageGroup/ReAlbum/ReEcharts/ReChart/ReCarousel/ReTimeline），每组件独立 `newPage` 防污染。ReChart 4.7s = echarts 按需 chunk 首载出图（② 行为特征，非缺陷）。**坑（全量 88 项顺序扫描不可靠）**：docs 列表虚拟化，顺序单页点开组件后顶部项滚出视口被卸载 → 后段全报 MISSING，且某组件挂死（ReBadge 40s TIMEOUT，非本系列面）会污染后续状态——全量矩阵须「每组件独立 page + 滚动复位」重做，探针 `probe-matrix.mjs` 留作反例、`probe-matrix2.mjs` 为定向正例。
- **template-starter docs 页验收三坑（2026-12-06 el 化验收实证）**：① JSON 参数控件绑 `@change`，textarea 下 Enter 不触发原生 change，必须 **blur** 才落库；验收闸门读活动区「xxx 已更新」再操作组件（ReImage 开查看器前尤其要等 `previewList 已更新`，否则查看器拿到旧单图列表，方向键切图假红）。② catalog 里 `set(name,…)` 保留 demo 树的 `children`，ReCarousel 的 `items` 实际取自 demo 子节点 slot（宿主是 `['1','2','3']`，不是代码注释里的「组件文档/即时预览/可调参数」）——按 DOM 实际值断言。③ ReCarousel 验收先 `root.hover()` 后用「3.2s 跨 tick 周期轨道位置不动」证明 `pauseOnHover`，再按环形映射（-100%→-200%→-300%→-100%）断言箭头前进一页；`waitForFunction` 读 style 属性串可能 10s 不判中，改 `page.evaluate` 轮询等价断言。
- **悬浮导航岛式模式（2026-12-01）**：`LayoutDock` 的 `dockMode` 第三档 `island`（坞条齿轮 popover / 主题配置 → 模式）。缺口与气泡共用 `--dock-bubble-x` / `--dock-notch-x`，由脚本弹簧逐帧写 DOM（不走响应式，避免每帧重渲染）；气泡与磁贴条同级，放条内会被缺口 `mask` 一起裁掉；左右坞不显示气泡，改用 `--brand-gradient` 激活卡。**坑：`koi/styles/navigation.scss` 对 `.koi-nav-item.is-active` 用 `!important` 设背景/圆角并生成左缘竖条，岛式激活态必须同权重 `!important` 覆盖并 `content:none !important` 关闭竖条**，否则激活卡变成浅底 + 8px 圆角 + 括号条。验收见 `D:\ch\验收报告\悬浮导航岛式布局验收.md`。
- **主题全局规则特异性高于页面 scoped 规则（2026-12-01 同步日志实证）**：`packages/theme/src/styles/data-workspace.css` 的 `.data-workspace.flow-page .flow-filters`（3 个类）会压过页面 `<style scoped>` 的 `.flow-filters[data-v-*]`（1 类 + 属性），只改页面 scoped 的布局规则不生效；过滤栏、表格外壳等共享工作面布局必须两处同口径。同步日志过滤栏固定单行：`flex-wrap: nowrap`，≤1300px 隐藏「保留 30 天」说明，关键词框保底 240px（避免被 append 按钮挤成图标），空间不足时横向滚动。
- **多根组件（fragment）的 scoped 宽度规则不命中，子元素宽度只能写主题层（2026-12-03 同步日志实证）**：`ReSelect` 模板是 `v-if`/`v-else-if`/`v-else` 多分支（fragment），Vue 无法把宿主的 `data-v-xxx` 挂到它内部 `ElSelect` 根元素，页面 scoped 的 `.flow-filter-task[data-v-*]` 等**从不命中**——下拉按默认 flex-grow 撑到 ~670px、把搜索框挤到 ~165px。修法：`packages/theme/src/styles/data-workspace.css` 补 `.data-workspace.flow-page .flow-filter-task` / `.flow-filter-trigger`（`flex:0 0 160px; min-width:160px`）、`.flow-filter-keyword`（`flex:1 1 260px; min-width:240px`）、`.flow-seg`（`flex:0 0 auto`），主题层无 `data-v` 依赖才能稳定命中；scoped 与窄屏 media 同步同口径。浏览器实测：下拉 160px、搜索框 479px。经验：给多根 UI 组件（ReSelect/ReTable 等）定宽/改排版，先确认 `data-v` 是否落得到目标根，否则必须下沉到主题全局层。
- **data-workspace 通用焦点环必须排除表单控件（2026-12-02 同步日志实证）**：`.data-workspace [tabindex="0"]:focus-visible` 会命中 el-select 内部 `<input tabindex="0">`，在 wrapper 焦点描边内再画一层 3px `--focus-ring`，形成双框；选择器须加 `:not(input):not(textarea):not(select)`，输入类控件的焦点只由外层 wrapper 表达。

- **焦点环必须画在元素盒内（2026-12-05 用户两次纠正后定版）**：用户反馈「激活部分边框出 DOM 了」不是单点样式问题，`--focus-ring` 令牌本身是外扩阴影（`0 0 0 3px`），被 20+ 组件直接引用，任何获得焦点的元素都会向外多画 3px 盖到相邻元素。定版口径：
  1. `--focus-ring` 一律 `inset 0 0 0 3px …`（`tokens.css` 明暗两套 + `packages/utils/src/modules/themeColor.ts` 运行时注入 + `pages/monitor/src/styles/tokens.css` 自有副本，三处同口径）。
  2. 全局 `:focus-visible` 的 `outline-offset` 用 **负值**（`-2px`），并加 `!important` 压过组件里写死的正 offset（组件选择器特异性普遍高于伪类）。
  3. 组件内**不要**写 `outline-offset: 1~3px`（会画到盒外）；也不要把阴影令牌塞给 `outline`（`outline: var(--focus-ring)` 是无效声明，静默失效）。
  4. `box-shadow` 的描边类样式（spread > 0）默认加 `inset`；只有刻意要投影（`--shadow-*`）才外扩。
  5. **验收判据**（不能只看一处）：逐页「静置 + 逐个点分段/页签 + Tab 遍历」后扫描 `body *`，断言「`outline-offset >= 0` 且描边可见」与「非 inset 阴影 spread ≥ 1」均为 0。只查 `spread > 2` 会漏掉 `outline-offset` 和 1~2px 外环，这是首轮「没修好」的真实原因。

## 备份中心与失败状态（2026-11-30）

- 8848 当前后端的 `/ms/datasource/database-backup/*` 返回 404，历史兼容路径 `/ms/monitor/database-backup/*` 返回 200；备份中心 API 统一使用后者，后端新实现继续兼容该路径。
- 面板/页面级失败、服务器不可用、网络失败、鉴权失败与资源不存在统一使用 `@repo/ui/re-error-state`；不要再手写错误文案加裸重试按钮，也不要求一次性替换所有存量页面。
- 备份中心左侧操作区不再保留独立方形刷新按钮；目标、任务状态与历史失败时由 `ReErrorState` 提供就地重试。
- **恢复/预检脚本来源（2026-12-02）**：`DatabaseBackupView` 的脚本字段是 ReSelect 可搜索、可自由输入的下拉，候选由备份历史推导：新批次目录 `database-*` 内 `database.sql`，旧日期目录 `yyyy-MM-dd` 内 `database-<db>-<yyyyMMddHHmmss>.sql`；**时间戳必须取 `startTime`（备份开始时间），不能用 `createTime`（落库晚 1~2 分钟）**。无候选时回落到最新成功批次。
- **客户端工具配置/下载（2026-12-02）**：备份中心「客户端工具」弹窗走 `/ms/monitor/database-backup/tools*`（list/save/detect/download/status）；配置落 `backupDir/backup-tools.properties`，`plugin.monitor.database-backup.tool-dirs.<product>` 为兜底；在线下载只支持 https + MySQL/PostgreSQL 的 portable zip，SQL Server/Oracle 只标 installer，H2/SQLite 为 none。194 legacy 后端没有这些端点，需宿主重建后验收。
- **加载态一律骨架，不写裸文案（2026-12-03 用户反馈修正）**：任务状态首载用与真实面板**同盒形**的骨架面板（`.dbb-panel.dbb-progress.dbb-progress--loading`，2 个 chip + 8px 进度条 + 明细行占位，`role="status"`/`aria-busy`），提示文案收进面板右侧而不是悬空一行；备份历史首载与 `BackupHistoryTable` 的 `Suspense #fallback` 用 `@repo/ui/re-skeleton` 骨架行。骨架填充取 `--bg-fill` 令牌（明暗通用），动画走 `prefers-reduced-motion` 可关。验收时把真实 `/status`、`/history` 响应延后数秒暴露骨架再放行，断言「骨架盒形 + 文案在面板内 + 令牌取色 + 骨架退出」，探针 `temp/datasource-layout-accept/verify-backup-loading-20261203.cjs`。
- **暗色态验收要改真实持久化键**：整页 reload 会按持久化状态重放主题，页面内 `classList.add('dark')` 会被覆盖；应改 `system:<uid>:global` 的 `themeMode/isDark` 后 reload（与顶栏主题入口同一链路），验完还原原值。
- **加载态不得用来判定「有没有数据」（2026-12-03 数据同步闪屏修正）**：`v-if="!loading && !tasks.length"` 这类写法在首载第一帧（`loading` 还是 false、数据还没到）会先渲染空态、请求发出后又渲染「0 任务」的空看板，表现为「刷新先闪一帧假数据页再跳空态」。口径：新增 `bootstrapped`（首载完成，含失败）+ `loadError`，模板分支按 `!bootstrapped` → 骨架、`!tasks.length && loadError` → `ReErrorState`、`!tasks.length` → 空态、有数据 → 看板；`loading` 只驱动按钮 loading 与重试态。**首载骨架必须与真实看板同一套几何但用独立类名**（如 `.v11-boot-band` / `.v11-boot-main`，别复用 `.v11-flow` / `.v11-main`），否则探针和人都分不清骨架与真看板。区段级「接口在途」同样要骨架（漏斗/写入统计在 `/logs` 返回前显示骨架，不显示「0 次执行」）。
- **失败态不得留下「空的真实值」与 `undefined`（2026-12-03 同轮修正）**：① 顶栏统计等聚合数字在失败时必须一起降级——只判 `bootstrapped` 会让失败态显示「0 任务 · 0 启用 · 今日 0 次执行」，把「没取到」说成「确实没有」；条件要写成 `bootstrapped && !loadError`，失败时显示「统计不可用」并让刷新时间戳退回占位「—」。② `catch` 里 `"…失败：" + (e as Error)?.message` 在网络层失败（`net::ERR_FAILED`/断网/被拦截）时没有 `message`，提示会变成「失败：undefined」；必须给回退文案（如「网络异常或服务暂不可用」），toast 与失败态共用同一句。验收屏蔽 console 噪声时也要按来源归类（第三方 IP 定位的 CORS 属环境噪声，单独打印而非静默丢弃）。
  验收探针 `temp/sync-boot/verify-boot-20261203.cjs`（空库）、`verify-boot-with-tasks-20261203.cjs`（真实临时任务）、`verify-boot-dark-20261203.cjs`（暗色）、`verify-boot-error-20261203.cjs`（`route.abort` 真实网络失败 → 失败态 → 重试回真实空态）。

## 金额与表格组件口径（2026-12-07 支付控制台验收定版）

- **`ReMoney` 是金额展示的唯一 Re 组件**（`packages/ui/src/components/ReMoney`，子路径 `@repo/ui/re-money`，页面局部 import）：透传 `ReIcon` 全部契约（`name/size/color/iconType/iconfontUrl/forceElement` 与 `v-model:name`/`change`，默认 `name="Money"`；实际能力随主题——default 支持 iconfont/iconify/HTTP，koi 精简为 name/size/color），扩展 `value/prefix/suffix/precision/formatter` 与 `icon/default/prefix/suffix` 四插槽，`class/style/aria-*` 等 attrs 落根 span。金额前带图标一律用它，不要在页面里 `<ReIcon name="Money">` + 原生 span 拼装。**坑：`<slot name="icon" :name="...">` 里的 `:name` 会覆盖插槽名，使 `#icon` 永不命中——插槽参数必须改名 `:icon-name`**（2026-12-07 组件级实证 8/8，报告 `支付控制台生产级验收.md` §五-F）。`@repo/ui/re-*` 子路径别名由 `turbo/vite/createVite.ts` 的 `uiExplicitAliases()` 从组件目录动态生成，新增组件目录含 `index.ts` 即自动注册，无需手写 alias（但写完需重启 vite 让别名生效）。
- **ReTable 搜索显隐按 `tableId` 隔离**：状态落 `ReTableFullState.searchVisible`，存储键 = `getStorageKey("re-table:<tableId>")`（`packages/ui/src/components/ReTable/columnStorage.ts`）；同页多表必须各自显式 `table-id`，否则互相覆盖搜索显隐与列配置。支付页已全量补齐（对账单/差异、钱包账户/明细订单/明细流水、优惠券模板/用户券、流水、提现、回调日志/失败回调/审计与订单号策略、订单分表配置）。验收必须从干净 localStorage 起，逐表断言各自键与刷新后保持态。
- **对账 400 是真实业务校验不是前端 bug**：后端在无启用的 WECHAT/ALIPAY 渠道时返 `B0500S0001 未找到可对账的启用渠道`；前端先查渠道、为 0 时显示可读提示并禁用「执行对账」，不发出注定 400 的请求。禁止伪造渠道凭据把这条链路「验成功」——用户对账成功链路必须真实微信/支付宝渠道凭据到位后再验。
- **ReTable 工具栏业务按钮进 `#toolbar` 插槽并右对齐**（全局按钮对齐规则）：对账「触发对账」按钮合并进 ReTable，`:toolbar="true"`；工具栏操作区 `.pay-toolbar-actions` 用 `justify-content:flex-end`。
- **描述列表带边框统一加 `pay-desc--bordered`**：流水/提现详情的 `ReDescriptions` 用 `class="pay-desc pay-desc--bordered"`（仅 `border` prop 在 koi 主题下 computed 边框为 0，必须加该类）；耗时文案用 `.pay-time-lines__dur` 的 `white-space:nowrap` 防换行。
- **钱包写操作回归固定用专用账户 `userId=999999`，清理按精确条件**：钱包列表第三行「用户信息不可用」即该账户（`setup-wallet-fixture` 建的 100/0/30）。写段只操作该行，避免改 admin(2)/sa(1) 资金；验证后按 `user_id=999999` 删除钱包订单与流水、把余额恢复 100.00/0/30。清理需要 194 本机凭据时，从 `D:\monitor\monitor.args` 的 `--spring.datasource.password=` 行内存解析，经 SSH `EncodedCommand` 调 `D:\mysql\bin\mysql.exe`，凭据不落盘不输出（`application-mysql.yml` 里是 `${PAYMENT_DB_PASSWORD}` 占位符，不能直接拿去连库）。2026-12-07 最新代码回归 23/23 PASS。
- **支付实时推送（SSE，2026-12-08 上线并验收 3/3）**：后端 `PaymentRealtimePublisher` 每 5 秒静默计算订单/订单状态日志/流水/退款/钱包账户/钱包订单/提现/优惠券签名，变化时通过已封装的 `SocketSessionTemplate.broadcast("payment", {module,event:"realtime",data})` 推送（**不自己写 SSE 协议**，复用 `spring-support-socket-sse-starter` 的 `/sse/connect`）；`GET /api/realtime/snapshot` 供首屏/降级。前端 `composables/usePaymentRealtime.ts` 优先用 `useSocketService()`，支付应用无 system setting 时回退 `createSseService({urls:[origin],path:"/sse/connect"})`，`usePaymentRealtimeRefresh(modules, refresh)` 带 400ms 防抖；`PaymentStatSummary` 内部按 menu 映射模块自动 `reload()`。订单/流水/退款/钱包/提现/优惠券页均已订阅。vite 必须放行 `/sse` 代理（不剥前缀）。部署：业务库 jar 替换 194 `D:\payment\lib`，宿主 `application.yml` 加 `plugin.socket.enable=true`。实测：`/sse/connect` 建立 → 建单 → 5 秒内列表自动刷出新单（`realtime-push.json` RT-01~03）。
- **商品域扩展表与单位/商品搜索（2026-12-08 定版）**：新增幂等表 `pay_product_ext`（单位/图片 JSON/添加人/商户负责人/审核状态/售卖统计）与 `pay_product_discount_rule`（多时段折扣），**不改 `pay_product` 主表**（存量库只新增表，避免 ALTER）；DDL 在 `V3.0__init_all_payment.sql`。订单明细单位取自 `pay_product_ext.unit`（后端 `itemsOf` 按 `productId` 批量补，缺失回落「件」），前端数量列显示「N 件」。订单列表商品搜索走后端 `PaymentOrderPageRequest.productKeyword`（`like subject`），前端筛选项 key=`productKeyword`（placeholder「商品名称或摘要关键词」），实测 6 笔命中、请求带 `productKeyword=%E6%A0%B7%E4%BE%8B`。部署：业务库 jar 在 194 `D:\payment\lib\spring-api-support-common-payment-starter-*.jar`，部署壳 thin jar 在 `D:\payment\spring-api-support-payment-starter-*.jar`（仅 7KB，只含 `PaymentServerApplication`）——**只替换 lib 内业务库 jar，不要把业务库 jar 覆盖到部署壳 jar**（曾经导致 `ClassNotFoundException`）。
- **商品域写入与审核（2026-12-08 定版）**：`ProductDTO` 新增 `unit/images/ownerId/ownerName/discountRules`，`create/update` 事务内 upsert `pay_product_ext` 并全量覆盖 `pay_product_discount_rule`（启用时段不能重叠、折扣率 0~1）；`/product/stats` 返回商品总数/在售/待审核/平均折扣/累计售卖数量与总额（按订单明细聚合）。用户端 `POST|GET|PUT|DELETE /product/mine` 提交/查看/修改/删除自己的商品，提交或修改后 `auditStatus=PENDING`；管理端 `PUT /product/{id}/audit` 传 `{status,remark}` 通过/驳回。管理端创建的商品只记 `creator_name`、不写 `creator_id`，不进「我的商品」（`trackOwner=false`）；**用户身份解析必须兜底**：`PaymentAccountPrincipalResolver.parseUserId` 与 `ProductServiceImpl.parseUserId` 依次取 `userId → uid → ext.sysUserId → UserQuery.search(username)`，并显式排除 `"0"`；本地管理员兜底可能产生非数字 `userId`（如 `admin`），只看 `userId` 会让用户提交的商品 `creator_id` 落 NULL、「我的商品」恒空。商品页吃满高度：根 `.pay-page--products` 用 `height:100%; min-height:0`，`.prod-stats` 固定 `flex:0 0 auto`，卡片/表格逐层 `flex:1 1 0 + min-height:0`（与订单/流水页同口径）；实测 1440×900 下 pageRoot 785px = orders 页 785px，统计区 127px 之外表格吃满剩余高度。多时段命中当前时间的折扣优先于商品基础折扣（未命中走基础折扣）。
- **订单表列宽与待支付倒计时（2026-12-08 定版）**：订单列表默认列集不再含「创建时间」（保留在财务对账预设），列宽压缩到总和 ≤ 容器（1440 视口 `scrollWidth=clientWidth=1176`，无横向滚动）；操作列用固定 `width`，**不传 `width="auto"` / `re-table-col-auto`**（auto 列配 `fixed="right"` 会让 header/body 列宽不同步，`re-table-col-auto` 的 `.vxe-cell/.cell{width:max-content}` 属对 vxe 单元格布局的改动，禁止再用；宁可给固定宽度）。「支付时间」列改名「时间」并删除耗时行；待支付（`PENDING` + `expireTime`）渲染 SVG 环状倒计时（`.pay-countdown`，r=15.5 周长 97.39，每秒刷新 `now`，剩余 <5 分钟 `.is-urgent`），`countdownText` 剩余>1天显示「N天HH:mm」否则 `HH:mm:ss`，超时显示「已超时」。实测 30 分钟单 `00:30:14 → 00:30:12` 实时递减。
- **订单数量从 `items[].quantity` 聚合，不加后端字段**：`/api/order/list` 已返回 `items`（含每件 quantity），列表「数量」列与 CSV 导出都用 `OrderVO.items` 求和（无明细/全空显示 `-`），不改 OrderVO 也不加列。数量列进 `useColumnPreset` 的三种预设（完整/财务对账/客服简洁），保证切换后仍可见。验收 5/5（`order-quantity.json`、`Q01-订单数量列.png`）：列表值与真实明细逐行一致、三种预设可见、CSV 表头含数量且与导出 13 行同源。

## 首载骨架与异步数据口径（2026-12-09 用户定版）

- 菜单进入后**页面框架/筛选/工具栏先渲染，数据异步等待**；首载取数期间必须有可见的骨架动画，不得只留白屏、显示「暂无数据/没有…」假空态或显示 0 / ¥0 冒充真实值。
- `PayTableState` 是支付页统一的首载骨架/失败重试容器：它用自己实现的 CSS 流光骨架（`prefers-reduced-motion` 下静止），不要退回 `ReSkeleton` 默认用法——`ReSkeleton` 默认 `loading=false` 时 `el-skeleton` 不渲染任何占位（2026-12-09 真实根因）。
- 统计卡 `PaymentSummary` 同样只在「尚无任何真实数值」时显示骨架；SSE 静默刷新不得反复闪骨架。
- 每个数据块都要有独立的首载完成标志（含失败），骨架只在首次取数完成前显示。新增支付页/新数据块必须接入该模式。

## 交付闸门

`pnpm build` / 类型检查通过；改动页面的关键控件必须真点验证（含删除类：点到确认框后取消）；写入类操作验证后必须还原数据。

- **定向类型检查跑法**：node 直跑 `node_modules/.pnpm/vue-tsc@*/node_modules/vue-tsc/bin/vue-tsc.js -p <包级tsconfig> --noEmit`；tsconfig 放工作区 `temp/`（include 触碰文件 + `pages/ai/src/types/**/*.d.ts`，extends `pages/ai/tsconfig.json`），勿跑 pages/ai 全量（3GB 内存红线）。`pnpm --dir <app> exec vue-tsc` 会误报 Command not found；本机 `bash` 解析到无发行版的 WSL，不可用。（2026-11-24 pages/server 实证两坑）`temp/<子目录>/` 下的 tsconfig：include 相对路径要写 `../../vue-support-parent-starter/...`（从 temp 子目录起算，写 `../` 会 TS18003 无输入）；须显式 `"types": []`——extends 链带来的 `vite/client` 按 typeRoots 从 temp 目录向上解析，找不到 vue-support-parent-starter/node_modules 即 TS2688。验证「零新增错误」用基线对照：备份改动文件 → `git checkout -- <改动文件>` 还原 HEAD → 同一 tsconfig 复跑 → 从备份恢复，两轮错误集一致即本改动零新增（基线里 packages/theme、packages/ui 源码有既有 TS7006，会经 paths 映射被拉进程序，属背景噪声）。注意（2026-11-25 实证）：新增行会使后续报错行号整体后移，两轮错误集应按「文件＋错误码＋消息」归一后再比（忽略行列号）；include 只含触碰文件时，被传递 import 而未入 include 的 .vue 会报 TS7016（同为背景噪声，全量 include 下不存在）；.vue 改动的基线还原可用「逆向 edit 叠加 + SHA256 前后复核」替代 git checkout（不碰工作区 git 状态，同工作区 AGENTS.md 2026-11-24 口径）。
- **pages/server 定向检查必须借宿主配置**（2026-11-30 实证）：`pages/server/tsconfig.json` 只继承根配置，缺 `@pages/room` 等宿主 paths；直接拿它检查 `ScServiceManage.vue`（内含 `import { RoomView } from '@pages/room'`）会报 `TS2307: Cannot find module '@pages/room'`。正确做法是 temp tsconfig `extends apps/vue-support-monitor-starter/tsconfig.json`（真实宿主，含 room / filesystem / server 映射），再按上面的 include + `types: []` 规则跑；判断目标文件是否真的进了程序用 `vue-tsc --listFilesOnly`，不要只看诊断数。
- **模板 el-switch 回调必须显式标型**：`@update:model-value="(v: string | number | boolean) => ..."`，否则 vue-tsc noImplicitAny 报 TS7006（口径同 LocalTools.vue）。
- **Element Plus 图标名先查包再写**：`@element-plus/icons-vue` 没有 `HotOutlined` 这类 Ant 风格名，热门类图标是 `HotWater`；写错会构建失败，且多会话同文件并发时易互相覆盖（2026-11-23 价格页实证）。拿不准先查 `node_modules/@element-plus/icons-vue/dist/types/components/`。

## 浏览器验收组件 DOM 速查（packages/ui）

Playwright/E2E 选择器按组件真实 DOM 写，别按 Element Plus 惯例猜（2026-11-23 collect 调度台 P1 验收实证）：

- **ReTable** 默认引擎是 vxe-table：行选择器用 `.vxe-body--row`，`.el-table__body tr` 落空；除非页面显式传 `engine="element"`。
- **ReTable 勾选列默认长出（dragSelect 默认开启）**：`selectionEnabled = config.selection.enable ?? (dragSelectEnabled || showSelection || selection===true)`，而 `dragSelect`（左键拖框复选）默认 true——只传 `:show-selection="false"` 压不住，表头仍渲染勾选列。不要勾选列必须显式 `:config="{ selection: { enable: false } }"`（2026-11-24 设备同步双页签实证：执行记录页签残留表头勾选框）。
- **ReButton** `layout="square"` 走自绘 Square 布局：真实类名 `button.rs-btn.rs-btn--<type>`（如 danger → `.rs-btn--danger`），没有 `el-button--danger`；`tip` 不保证落成 aria-label，优先按类名定位。
- **ReInputNumber** 默认 modern 布局：输入框是 `.rm-number__input`，aria-label 落在根容器上。
- **ReTable 内置自动刷新**默认关闭（`autoRefresh` 不传 `defaultOn: true` 就不起轮询）：开关是 ReSwitch popover（`.re-switch-popover__trigger` 触发、`.re-switch-popover` 浮层），档位文案「不自动刷新 / 每 5 秒 / 每 10 秒 / 每 30 秒 / 每 1 分钟」；「已开启」徽标在浮层内，浮层关闭后读不到，验开启态要在浮层打开时读或用行为断言（不刷新页面等行数增长）。
- **hash 路由应用内导航别用 `page.goto('#/x')`**：首次落点可能停在骨架屏、误用 history 路径会把应用拽回首页；像用户一样点侧边栏 `.el-menu-item`，失败再退 `location.hash`。`page.goto` 对「仅 hash 不同」的同文档导航**不保证**触发 vue-router（route watch 不触发、`addTab` 不执行，URL 却已变）——需要真实路由副作用的导航直接 `location.hash = h` 赋值（触发 hashchange/popstate）再轮询。
- **菜单点击后 hash 不变 ≠ 菜单坏了（2026-11-30 collect 集成验收实证）**：宿主菜单是 `@click="router.push(path)"`，而 `router.push` 在目标页 chunk 按需编译完成前不会更新 hash——`location.hash` 赋值同理，会停在旧页（表现为「点了没反应」）。探针必须「点菜单后轮询 60s 等 hash/目标根节点」，或先 `router.push` 焐热一次再断言；判点击是否投递用 document 捕获阶段监听 `closest('.el-menu-item')`，不要凭 2~3 秒内 hash 未变就判缺陷。
- **pinia 持久化 state 的 E2E 造数/读数必须走应用 store 实例（2026-11-25 命令面板边界验收实证）**：`@repo/pinia` 经 `pinia-plugin-persistedstate` + `StorageWrapper` 落盘，真实键是 `<namespace>:<userId>:<storeKey>`（如 admin 登录态下 tabs = `system:2:tabs`，值为明文 JSON）；裸 `localStorage.setItem('tabs', …)` 对应用不可见，读也读不到应用写回的数据。探针造数走 `document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('<store>').setXxx(...)`、读数同路取 store 字段，reload 后断言 store 从该键水合，才算落在真实持久化链路上。
- **pages/device 厂商接入页验收坑（2026-11-23 云曜凭据验收实证）**：设备壳 `apps/vue-support-device-starter` 的 src 只有 main.ts，真身在 `pages/device`；19092 免登录直进工作台。侧边栏菜单点击在 vendors 描述符加载出来之前不触发导航，退 `location.hash = '#/device/provider'` 可靠；`DeviceProviderView`（138KB）冷编译慢，等「新增凭据」按钮要放宽到 90s；该按钮 `:disabled="!vendors.length"`——`fetchVendors` 失败会静默置空（按钮永远禁用），重试手段是整页 reload 后再等；海康云曜平台的显示名是「海康云**耀**」（code=cloud-yao），按「云曜」文本匹配下拉项会落空。
- **插件市场四面板 v-show 全挂载坑（2026-11-23 标题 tip 验收实证）**：pm-tab 切换的四市场面板常驻挂载，`page.locator('.pm-card').filter({ has: ... }).first()` 按 DOM 序会取到**隐藏面板**里的元素（resolved 但不可见，hover/click 30s 超时）；必须用 `.pm-card:visible` 作用域，或在 `page.evaluate` 内按 `offsetParent !== null` 过滤后再断言。
- **vxe 多副本行 + teleport popper 的 :visible 作用域（2026-11-24 SSO 用户管理页验收实证）**：部分页面（如 UserManage）会在 DOM 挂多份 vxe 表格副本——行级都「可见」，但固定列单元格在主渲染里 `visibility:hidden`。行内按钮定位必须按「含可见目标按钮」过滤行（`.filter({ has: page.locator('button[aria-label=...]:visible') })`）；`:visible` 加在行上不够，仍会命中隐藏副本里的按钮而 click 超时。el-dropdown 的 popper teleport 到 body 且每份副本各一个，菜单项同理必须 `.el-dropdown-menu__item:visible`，否则 `.first()` 命中隐藏 popper 的同名项。另：ReSwitch 方块布局的开关状态在 `button[role="switch"]` 的 `aria-checked` / `re-switch-square--active` 类上，不是 el-switch 的 `input.el-switch__input`。
- **EP 2.14 `el-table` 的 `fixed="right"` 是 sticky 单表，没有镜像行（2026-11-23 update-provider 验收实证）**：页面里 `.el-table__fixed-right` 数量为 0，旧「镜像层兜底点击」套路落空。行内操作按钮点不到时先查按钮是否真的渲染——`v-if` 谓词传错形参（如把行对象传给期望 string 的 `jobCancellable(row)`）恒为 false，按钮根本不出现，点击超时再被 `.catch` 吞掉就会误判成「点击被镜像层拦截」。判别手段：`page.evaluate` 数 `.el-table__fixed-right` 个数 + 列出行内按钮文本。
- **pages/ai 人脸库批量/登记验收三坑（2026-11-23 face2 段 11/11 实证）**：① 批量弹窗「重试失败」按钮受 `v-if="!batchRunning && batchFailCount"` 控制，而 `runBatchImport` 的 finally 里 `await load()` 刷列表滞后于失败明细——断言必须轮询等按钮出现，结算即查必假红；② `@repo/core` 的 message 底层是 ElMessage（duration 2s 且先 `closeAll()`），194 上 detect 单张可 30s+ 才返回——捕获提示要 1s 一拍长轮询到 detect 返回为止，固定短窗必漏；③ detect 按会话隔离：浏览器登录会话 detect=200/count=0（detector 模型未启用但能力门禁放行），无 cookie/Bearer 一律 S0503C0000——curl 对照不能替代浏览器断言。
- **EP 2.14 开关/选择器/隐藏抽屉与确认框验收坑（2026-11-23 osgi 控制室 C 探针实证）**：① `el-switch` 的 `aria-checked` 在内层 `input.el-switch__input` 上（`.el-switch` 根 div 无该属性，读根元素恒 null）；断言开关态用 `sw.locator('input.el-switch__input').getAttribute('aria-checked')`。② `el-select` 的禁用类 `is-disabled` 落在内层 `.el-select__wrapper`（根 div 无 disabled 属性，`isDisabled()` 恒 false）。③ koi 应用壳常驻挂载「主题配置」隐藏抽屉（同为 `.el-drawer`）——裸 `.el-drawer` / `.el-drawer__header` / `.el-drawer__close-btn` 定位会命中隐藏抽屉而超时，必须先 `.el-drawer:visible` 作用域再取 header/close-btn。④ 带确认框的按钮（如框架 Refresh）点击后必须先等 `.el-message-box` 可见再点 `.el-message-box__btns button` 最后一个（确认键），否则 POST 不发出、模态框还拦截后续一切点击（表现为无关元素 click 超时）。
- **pages/ai 设置/会话接口验收坑（2026-11-24 自动继续双开关 6 段实证）**：① `/v2/settings/session/merged` 与模型目录 snapshot 共用 `listLocalModelDetails` 的 synchronized 锁——有线程持锁进入 ChatClient SPI 构造器（如 DOUBAO-PROXY 实例化卡死/下载 Playwright）时，**所有 merged（设置读取）排队挂死**，设置页开关不渲染；判活用 providers/roles 等旁证端点，等锁释放即恢复，勿急着重启。② 页内 `fetch('/v2/sessions', { headers: { 'x-oauth-token': t } })` 按匿名处理查不到新会话——node 侧直连后端带 `authorization: Bearer`（可加 `x-oauth-token`）按标题匹配取 id。③ `POST /v2/sessions` 既有缺陷：models 为空时 payload `modelId:null`，后端 `getOrDefault("modelId","")` 对「键存在值 null」返回 null → 500 NPE（`AiSessionController.create` L1317）；验收前先确认模型列表能加载。④ 角色接口是 `/v2/roles` 且 `loadCharacters` 无重试：芯片停在「选择角色」时点发送只弹 toast，发送前必须轮询等芯片变真实角色。⑤ 会话设置鉴权认 `authorization: Bearer`，匿名也 200+系统默认值——开关断言必须登录态，且 merged 刷新后可迟到 1~3s 再读。
⑥ **会话待办面板验收坑（2026-11-24 会话/待办/目标链路验收实证）**：web 端是 history 路由（`main.js` `mode: isElectron ? "hash" : "history"`），会话页 URL=`/chat/<md5(sessionId)>`，别按 hash 形态改 URL；待办面板挂在 `WorkspaceSidebar`（ChatPage.vue `v-if="layoutStore.workspaceVisible && mainSession"`），`workspaceVisible` 不持久化——reload 后应用重新水合，单次「工作目录」Enter 可能落在水合完成前而丢失、侧栏不挂载，探针必须「轮询 `.session-todo-list` 出现、未现则补按 Enter」；8787 冷启动慢窗口页面就绪实测可到 ~40s，`waitFor` 预算别沿用 30s 惯例。全链路口径见 `D:\ch\验收报告\AI会话待办与目标链路验收.md`。
- **ReInput 透传原生监听会双触发（2026-11-24 服务发现页 diag 实证）**：`ReInput.vue` 与 `layouts/Modern.vue` 都设 `inheritAttrs: true`，却又显式 `v-bind="$attrs"` 向内转发（ReInput L225→ModernLayout、L265→内层 el-input；Modern L201）——`@keyup.enter` 这类原生监听同时挂在组件根 div 与内层元素上，keyup 冒泡逐级触发 handler，**一次回车发出两个相同请求**（同毫秒双请求；对照按钮 click 仅 +1；ReInput L381 注释自称「根节点不重复继承」与 L19 代码矛盾）。页面侧用时间窗去重规避（DiscoveryView `onUriSpecEnter`）；治本 = 两层 `inheritAttrs: false` + 保留显式转发，需专项修复并回归所有透传原生监听的表单页。
- **ReInput 属性透传与自动多行定版（2026-12-03）**：已按上条「治本」落地——两层都改 `inheritAttrs: false` 并显式转发，`el` 布局把 `class`/`style` 留根、其余属性落 `input`/`textarea`；`modern` 布局拆 `wrapperAttrs`（class/style + 事件）与 `controlAttrs`（其余含 `aria-*`），focus/blur 只从控件发出不再冒泡，双触发根因消除。新增 `autoTextarea`（默认 `true`）：粘贴多行内容时 `preventDefault` 后在光标处手动插入再切多行（单行 `input` 会丢弃换行）；多行由 `multilineLatched` 闩锁，切过去不因值变单行退回；挂载时值已含换行也直接进多行；`password`/`number`/`date` 等非自由文本类型不参与。多行下 `trim` 改为失焦（`change`）统一执行一次，避免吞掉换行；单行仍输入即裁剪。`rows`/`autosize`/`showWordLimit`/`clearable`/`disabled`/`readonly`/`status` 全部保留。真实 Chromium 探针 20/20（含真实 Ctrl+V），编码 BOM=0/U+FFFD=0/严格 UTF-8 通过，定向 vue-tsc `EXIT=0`；密码回落分支未做真实粘贴（受类型限制），已如实标注。**验收复跑口径（2026-12-03 二次取证 13/13）**：模板应用 `/style` 页的「输入框 / Modern 输入 / 尺寸行」共用同一个 `workspace` 模型，任一实例出现换行后其余实例会按设计一起转多行——验证「单行粘贴不误切」必须整页 `page.reload()`（`page.goto` 到已相同的 hash URL 不会重载文档，状态会残留导致假红），且粘贴前先 `Ctrl+A`+`Delete` 清空再断言逐字相等；探针与截图在 `temp/reinput-shot/`（`capture.cjs` + `shots/01~06`）。
- **ReDialog modern 布局真实 DOM 根是 `.rm-dialog`，不是 `.el-dialog`（2026-11-25 组件展示页实证）**：弹窗 `waitFor`/截图/关闭断言一律按 `.rm-dialog` 定位，关闭按钮是 `.rm-dialog__close`，按 el 惯例猜 `.el-dialog` 会落空超时。**ReBadge 模板 ref 拿到的是组件实例**：`ref="root"` 落在 el-badge 实例而非 DOM 元素上，`root.value.querySelector` 挂载即抛 TypeError、breath 类永不生效——已修（新增 `rootEl()` 兼容取 `$el`，a9e351dc8）；其余 Re* 包装组件的模板 ref 按同口径自查。**ReBadge breath 二次修复（2026-11-25）**：EP 红点真实类名是 `.el-badge__content.is-dot`，**不存在 `.el-badge__dot`**——`applyBreath()` 用旧类名 querySelector 恒 null、CSS `.re-badge--breath.el-badge__dot` 同样落空，呼吸动画整体失效（a9e351dc8 只修了 ref 解包，选择器仍错）；已改为 `.el-badge__content.is-dot` + `.re-badge--breath.el-badge__content`。
- **ReTag 真实 DOM 是 ElTag，不是 `.rm-tag*`（2026-11-25 组件展示页实证）**：ReTag 的 `layout="modern"` 变体已废弃（layouts/Modern.vue 仅存档未挂载），默认渲染走 el-tag 透传——标签根是 `.el-tag`、关闭按钮是 `.el-tag__close`，按 modern 布局惯例猜 `.rm-tag__close` 会落空误判「组件坏了」。
- **ReFlowGraph 箭头断言取 `.x6-graph-svg`（2026-11-30 服务管理验收实证）**：根容器里第一个 `<svg>` 往往是「适应画布」按钮的图标，按 `root.querySelector('svg')` 会得到 0 箭头假红；正确靶点是 `root.querySelector('.x6-graph-svg')`，断言 `.x6-edge` 数量、每条边内 `path[marker-end]` 与 `marker` 定义。X6 2.19 的箭头是 `<marker>` + `marker-end="url(#...)"`，不是独立 polygon。
- **ReFlowGraph 缺省内核改为 SVG.js（2026-12-07，用户要求「这个更加自有」）**：`FlowGraphEngineKind` 扩为 `"svg" | "x6" | "25d" | "baklava"`，**`svg` 是缺省**（`theme/default` 与 `theme/koi` 的 `engine` 默认值、`pages/collect` 的 `FlowDesigner` 初值、docs `catalog.ts` 全部同步）。实现 `internals/engine-svg.ts` 用 `@svgdotjs/svg.js` 直绘原生 SVG：卡片 `<rect rx=13>` + 图标磁贴 + 两行 `<text>` + 13px 状态环，判断类节点是 `<polygon>` 菱形（带 `data-diamond` + 类型色淡底），连线是正交圆角 `<path>` + 独立三角箭头（不用 marker，避免多实例串色）；类名统一 `flow-svg-*`，样式表由实例化时注入一份 `<style id="re-flow-svg-engine-style">`，**颜色零字面量、全走 koi 变量**（暗色自动跟随，Canvas 小地图/摘要才用 `getComputedStyle` 解析）。需记住的坑：① **不要用 `setPointerCapture`**——捕获会把随后的 `click`/`dblclick` 的 `target` 重定向到捕获元素，双击改名与连线右键全部失效；改为拖拽期间在 `document` 上挂 move/up（`attachDragListeners`），并按 `pointerId` + 事件对象去重容器与 document 的双份 move。② 松手落点必须 `document.elementFromPoint` 重测（`pointerup` 的 target 不可靠）。③ 链路追踪的 `is-upstream/is-downstream/is-muted` 是连线级类名，`emitSelection` 里开追踪时必须 `rebuildEdges()`，`is-selected` 始终 `refreshSelection()`。④ `rebuildAll()` 不能 `visuals.clear()` 重算——颜色/图标/状态描边是运行态（回放、校验），只有 `setData` 换图才重建。⑤ `addNode` 必须先写 `visuals` 再 `rebuildNode`。⑥ **端口命中圆直径要 ≤14px**：原来 18px 会把短连线中段整段吃掉，线永远点不中右键菜单（实测 `elementFromPoint` 在 t=0.1~0.9 全命中 `flow-svg-port-hit`）；箭头也要 `pointer-events:none` 且画在 `<path>` 之前，否则抢掉线的命中区。⑦ 导出 PNG 必须把注入的引擎 CSS 一并塞进克隆 SVG（脱离文档后类名没样式），否则导出图为纯底色。
- **`checkFlowStructure` 不再对「多个结束节点」告警（2026-12-07）**：多分支各接自己的 `end` 节点是分支图常态，原 `ends.length > 1 → MULTI_END warning` 会把合法图误报成问题（文档示例改成 7 节点/6 边后就撞上）。「缺结束节点」由 `NO_END` 覆盖、「分支没收到结束」由 `DANGLING` 覆盖，因此删掉这条告警；`MULTI_START`（error）保留。
- **`setData` 后的结构校验要求示例数据自洽**：`catalog.ts` 的 ReFlowGraph 示例原先只有 `task` 收尾、没有 `end` 类型节点，一跑「结构校验」必报 3 条错（缺结束节点 + 两条悬空）。示例数据必须「每条分支都收束到 `end` 类型节点」，否则会被人当成组件缺陷。
- **ReFlowGraph 生产级控件验收（2026-12-07，59/59 全过 + 118 张断言截图）**：跑在真实 template-starter 宿主（`apps/vue-support-template-starter`，端口 **8795**，`#/?component=ReFlowGraph`），探针 `temp/reflowgraph-host/accept.cjs`（`--seg=engines|chrome|readonly|palette|toolbar|canvas|menu|props|setdata|events|dark`）。**关键口径**：① 文档页默认把示例渲染成「精简嵌入」（`showToolbar/showPalette/showProperties` 默认 false），要测工具条/调色板/面板必须先点这三个开关；而打开属性面板后它会盖住画布右侧，**画布类用例必须让 `showProperties` 保持关闭**。② 每个分段都要**独立起一个 dev 实例**（`run-each.ps1`），8795 不在 `ops/port-watchdog.ps1` 白名单里、且冷启 vite 首次按需编译很慢，共享实例连跑会累计退化到整段超时；每段还要先 `waitForSelector('.docs-preview .flow-engine-stage')` 焐热，否则断言全落在空态上假红。③ SVG 节点 `boundingBox()` 是曲线包围盒，点击必须用 `.flow-svg-node-body` 的 `getBoundingClientRect()` 中心；连线可命中点用 `path.getPointAtLength(len/2)` + `getScreenCTM()` 换算。④ 方形图标按钮（`layout="square"`）的文案在 `aria-label`，DOM 里没有文本节点，`filter({hasText})` 恒落空，要按 `aria-label` 里的关键字取 index 再 `nth(i).click()`。⑤ **X6 缩略图会克隆节点/连线**，统计要排除 `.x6-widget-minimap` 子树；2.5D 没有 DOM 节点，计数改为采样 `canvas` 非透明像素。⑥ ReFlowGraph 文档元数据没登记 `events`，`#/`… 页**不存在** `.docs-events` / `.docs-activity`，事件断言要落到「点节点后 `is-selected`」而不是等一个不存在的容器。
- **update-provider 验收：联网检查任务整段持 `writeLock`，期间保存类写入排队数分钟（2026-11-24 六页指挥台验收实证）**：`update-provider/.../WebServerMain.java` 的 `submitCheckJob` 用 `synchronized (writeLock)` 包住整个 `provider.checkUpdates(dir)`（联网解析 2.5~4 分钟），于是 `POST /api/providers`（保存）、`/api/installed/sync`、`updateAll` 等同样取 `writeLock` 的写接口**在检查任务运行期间一律排队不返回**，前端按钮无 loading、页面无提示 → 表现为「点了没反应」，任务结束后立刻恢复 200（线程转储里看不到 BLOCKED，因为等待者与持有者都停在 `HttpFetch` 重试上）。验收口径：**把「联网检查更新」提交放到写入段之后**（或写入前轮询 `/api/jobs` 等 RUNNING 清空）；不要据此判页面假红。建议（未实施）：后端把锁收窄到清单落盘一段，前端保存按钮补 loading + 「保存中…」。
- **宿主壳按 fullPath 重建页面组件，组件内 UI 状态活不过一次检索（2026-11-24 logger P2 验收实证）**：页面 `doSearch()` 里 `router.replace` 改 query 后，route-view 会**重挂载页面组件**（实例 uid 变化）——`activeQuick` 这类组件内激活标记随旧实例销毁，表现为「点击快捷项后 URL 已带时间参数、但激活态 ~400ms 内消失」，watch/一次性标记等组件内修法全部无效。诊断手段：`page.evaluate` 直读 `el.__vueParentComponent.setupState` 对比点击前后的 uid 与状态值。修法：UI 派生态改为由「已提交条件」推导的 computed——提交条件经 URL 回写并在新实例 `presetFromRoute` 还原，激活态跨重挂载/刷新/分享链接成立。另：hash 参数值被宿主壳 codec 加密（`enc1~…`、键名明文，加密在依赖壳层），URL 断言只查键名，真实值断言落在业务接口的明文请求参数上。

- **系统壳两个「配置」页别混（2026-11-24 Socket 实例明细验收实证）**：`/system/config` = SystemConfig 产品级配置控制台（`.console__search-input` / `.srow`，codec 开关在这页）；`/manage/setting` = SettingManage 参数配置页（分组导航 `.group-nav__item` + 清单表，SocketUrl 来源徽标 / 实例明细抽屉等特性在这页）。hash 导航前先确认特性落在哪个页面真身，别按「配置页」想当然。另：ReTable 克隆层会把行内业务单元格复制成多份（cell/按钮 DOM 计数 ×3），断言按「存在 ≥1 + 真点走通功能链路」口径，别断言 `=== 1`。
- **createVite `serveAppPublic` 必须剥 base 前缀（2026-11-24 系统控制台头像 404 实证，已修）**：configureServer 自定义中间件早于 vite baseMiddleware，请求 URL 仍带应用 base——system 壳（base=/system/，全仓唯一非根 base）的 `/system/avatars/*` 被解析成 `<appPublic>/system/avatars/*` 恒 404。修复与 `serveSharedAiImages` 的 stripBase 同口径（读 `server.config.base` 剥前缀），根 base 应用为无操作。非根 base 应用的 app public 资源 404 先查这里；monitor 壳自带双目录 public 解析不受影响。
- **el-slider 按钮本 EP 版本不落 `aria-valuenow`（2026-11-25 koi 壁纸调节验收实证）**：`getAttribute('aria-valuenow')` 恒 null，`Number(null)=0` 会产出假数据；值断言读值标签文本（如 `.wp-tune__value` 的 `2px`），写入断言抓 PUT 请求体——`page.on('request')` 回调的 `r` 是 Request 本体，没有 `r.request()`。koi 个人中心路由是 `personagePath`（默认 `/personage`）不是 `/mine`，侧栏无入口，用 `location.hash='#/personage'` 导航后等目标页签可见。另：194 好窗口判活必须同时验 http_code——curl `000`（连接拒绝）时 `time_total` 也 <2.5s，只看时延会把坏窗口误判 GOOD；坏窗口可 ~9 分钟自愈，只等不重启。
- **vxe-table 暗色切换必须同步根元素 `data-vxe-ui-theme` 属性（2026-11-25 组件展示页实证）**：vxe 只认该属性切明暗配色（真实宿主由 `packages/theme/src/useTheme.ts` 统一同步），脱离 useTheme 的独立页面/测试壳只加 `html.dark` 时，表头会跟 Element Plus 变深而数据行仍停在 light 白底。切暗色两者都要设：`classList.add("dark")` + `setAttribute("data-vxe-ui-theme","dark")`。
- **ReTable 非 fill 模式内联 minHeight 440px 兜底（2026-11-25 组件展示页实证）**：未传 `height/maxHeight` 且非 fill 时，`heightMinStyle` 会给 vxe 表格内联 `min-height:440px`（`tableMinHeight` 兜底值），5 行小表卡片底部空出 ~150px。内容自适应的页面显式传 `:layout-table="{ fill: false, minHeight: 0 }"` 压掉。另：`node_modules/.pnpm/vue-tsc@*/...` 这类通配路径 PowerShell 不展开（node 收到字面 `*` 报 MODULE_NOT_FOUND），直跑要写具体版本目录（如 `vue-tsc@2.2.12_typescript@5.9.3`）。

- **长验收用常驻 Chrome + CDP 分段（2026-11-30 实证）**：Playwright `connectOverCDP` 连接后 Node 进程**不会自行退出**（CDP WebSocket 保活），脚本末尾必须显式 `process.exit(0)`，否则外部只看到「命令超时被停」而误判为脚本卡死；端口看门狗只清 node/java，`chrome.exe --remote-debugging-port=9222 --user-data-dir=<temp>` 不受影响，适合作为跨分段保持登录态的载体（登录一次，后续分段复用 Cookie，不必反复提交凭据）；每段控制在 90 秒内，段间重新连接即可。

- **设备记录页写链路验收三坑（2026-12-01 第七轮实证）**：① EP `ElMessage` 的 toast 是 `position: fixed`，`offsetParent` 恒为 null——按 `offsetParent !== null` 过滤可见性会把 toast 全部漏掉，写操作后的「成功提示」恒假红；改判 `getComputedStyle` 的 display/visibility/opacity。② 门禁搜索 6 个筛选项超出 ReSearch 折叠上限时，关键词/时间被收起（input 在 DOM 但不可见，Playwright `fill` 25s 超时）——操作前先点 `.koi-search__expand`（文案「展开」）。③ 194 慢窗口下「PUT 已发出且库已更新，但列表刷新/KPI/toast 超过 20s 未落定」：写后断言预算放宽到 toast 20~30s、行态/KPI 30~40s，慢窗口只重跑该段、不放松判定口径。

- **ReTable element 引擎展开列按钮不可点（2026-12-01 实证并修复）**：`element-table.css` 的通用 `.re-table .el-table__cell .cell{padding:0 12px}` 会覆盖 EP 的 `.el-table__expand-column .cell{padding:0}`；48px 展开列的内容宽度被 padding 吃掉后，EP 展开按钮 `width:min(23px,100%)` 计算为 **0px**（实测 `{tdW:48, cellW:24, w:0, h:23}`），Playwright 原生点击超时、人眼只能点中溢出图标的像素。修复=补 `.re-table .el-table__cell.el-table__expand-column .cell{padding:0}`（多带一个类提升优先级）。验收 `expandable` 页面时先断言展开按钮 `rect.w > 0` 且走原生点击（勿只信 JS `el.click()` 兜底）。

- **ReText 的 `focus` 逐句聚焦（2026-12-01，并入 ReText 而非新组件）**：`<ReText :text="..." :focus />` 走焦点分支，根节点是 `.re-text--focus`（ElText 根，scoped 样式用 `display:block` 压过内联的 `.el-text`；不改 `tag`），句子是 `.re-text__sentence`（当前句带 `.is-on`），指示条 `.re-text__bar`（绝对定位，`transform/height` 由 `getClientRects()` 首末行几何算出），无障碍提示 `.re-text__hint`。切句=悬停句子或根节点方向键 / Home / End；断言看 `.is-on` 与指示条内联 `transform`。**与 ocr/obfuscate 互斥**，优先级 `ocr > focus > obfuscate`，冲突只在 DEV 打一次 warn；focus 生效时不传 `truncated` / `lineClamp`（读不全的聚焦没意义）。

- **ReQrcode 自带编码器（2026-12-01，`packages/ui/src/components/ReQrcode`）**：`encoder.ts` 零依赖（字节模式，版本 1~40、L/M/Q/H、自动选版本与掩码），矩阵与 `qrcode@1.5.4` 在 40 版本 × 4 级别 × 8 掩码 × 3 种长度上逐位一致（一次性校验脚本留档 `temp/qrcode-verify/`，`CHECKED=3840 FAILED=0`）。渲染是 SVG：模块 `.re-qrcode__svg path`（按行合并成一条 d），圆角定位点在 `.re-qrcode__svg g` 里，扫描线 `.re-qrcode__scan`、外框 `.re-qrcode__brackets`、复制按钮 `.re-qrcode__copy`。墨色/底色固定深墨 + 纯白、不跟随暗色主题（反色会扫不出），改色走 `color`/`background`；`size` 含静区。
- **ReSignature 的印章不进导出图（2026-12-01，`packages/ui/src/components/ReSignature`）**：印章画在覆盖层 canvas `.re-signature__seal`（确认后 `--sealed` 才显示），导出走命令式 `toDataURL()/toBlob()`，只含笔迹（底色由 `background` 决定，默认透明）。确认后绘制层 `pointer-events:none` 锁定，必须点「重新签名」才能改；`v-model` 只在确认 / 撤销 / 清除时变。笔迹颜色取 canvas 的 CSS `color`（明暗主题切换用 MutationObserver 重绘），点为归一化坐标，容器变宽后按比例重绘。合入前只做 vue-tsc 与编码检查，未做浏览器验收。

- **ReChart 新增自绘面板的接线口径与验收坑（2026-12-02，`IntegrationsChart` 实证 36/36）**：新面板走 `ReChartType` 新值（不复用近义类型，如 `integrations` 不复用 `orbit`——OrbitChart 是同心弧仪表，语义不同）；自绘面板只收 `data` + `height`，`select` 统一发 `{ type, id }`，数据守卫放进 `contract.ts` 的 `is*Data`、类型放进 `types.ts`，`index.ts` 只导类型与守卫（`OrbitChart.vue` 等内部组件不入包出口）。**环形容器必须给 `pointer-events: none`、节点给 `auto`**：`.ring{position:absolute;inset:0}` 且外层环后渲染时会整片压住内环节点，表象是 hover/click 全超时而被误判成组件缺陷。验收：常转动的环让 Playwright `hover()/click()` 报 "element is not stable"，用 `force: true` 或合成派发；`getComputedStyle(el, "animation-play-state")` 传第二参是当伪元素选择器、返回值无意义，必须 `getComputedStyle(el).animationPlayState`；`<style scoped>` 会给 `@keyframes` 名加 data-v 后缀（`re-integrations-spin-d5a14d13`），关键帧断言按前缀匹配。离线 `vite build` + `file://` 验图标需 `--allow-file-access-from-files`，且无 `@iconify-json*` 包时图标可能回落成字母/单字——按环境限制报告，不改组件。

## 页签多选与分屏显示（2026-12-03）

- **能力与状态口径**：`Tabs` 只负责「选谁」，`Main` 负责「怎么排」，状态统一收在 `packages/theme/src/themes/koi/layouts/components/Main/useSplitPane.ts`（`provideSplitPane()` + `SPLIT_PANE_KEY`）。Ctrl/meta 点击多选**上限 2**，选满再点第三个按滚动窗口淘汰最早项；Ctrl 点击不切换当前页。
- **选中态视觉**：选中页签叠 `.layout-tabs-bar__multi-select-ring`（`inset: 2px`、`1px dashed var(--el-color-primary)`、`border-radius: inherit`）。必须用覆盖层而不是 `outline`——三种 `tabsStyle` 都有 focus 规则把 outline 清成 none，google 激活态已占用 `::before/::after`。
- **分屏不是路由**：主面板仍是唯一 `<router-view>`，副面板 `SplitPaneView.vue` 按路由记录渲染叶子组件并自带 `routeLocationKey/matchedRouteKey/viewDepthKey`；`route.matched` 扁平（layout + page），所以渲染叶子组件是合法且不产生第二份 keep-alive 的。
- **单面板零回归的关键**：非分屏时 `.main-content:not(.is-split) .main-pane { display: contents }`，页面根仍是 `el-main` 直接子元素（百分比高度/滚动容器不变）；分屏时 `el-main` padding 归 0、两栏各 8px。**禁止**改成 `height:100% + overflow:auto`，会打断满高页面。
- **退出口径**：双击分隔条 / 右键「退出分屏」/ 关掉分屏页签 / 导航到组合外，四条都自动退出；点副面板页签 = 交换两栏。比例 20%~80%，`resize-end` 写 `localStorage["koi:main-split-ratio"]`，刷新后重新分屏沿用（分屏状态本身不持久化）。
- **探针坑：Teleport 浮层用 `locator.click()` 会卡死 30s**：页签右键菜单 Teleport 到 body、点中即卸载，`locator.click()` 停在 `performing click action` 直到超时（假象像产品卡死）。改为取菜单项 `boundingBox()` 后在真实坐标分发 `mouse.move/down/up` 即稳定（仍走真人鼠标路径）。验收：`D:\ch\验收报告\页签多选与分屏显示验收.md`（15793 支付控制台 31/31 + 8848 monitor 28/28，探针 `temp/tab-split-probe/`）。

## dev 预构建与 i18n 单实例（2026-12-02）

- **`@repo/theme` 预构建会内联 `@repo/languages`，刷新首页标题显示 `menu.home.work.name`**：monitor 的 `optimizeDeps.include` 里有 `@repo/theme`，预构建会把其依赖的源码包 `@repo/languages` 一起打进 `deps/`，形成第二份 i18n 实例；`createVueApp` 的 `ensureLocaleMessages` 只装载源码那份，主题层 `getMenuLanguage()` 用预构建副本仍是空 messages，守卫把 `meta.title` 原样写进 `document.title`。修法=monitor `optimizeDeps.exclude` 增加 `@repo/languages`（与 `@repo/assets` 同口径）；`getMenuLanguage` / `translateConfigText` 已加 `te()` 兜底，未翻译的 `menu.*` 一律返回空、回退站点名。判据：`deps/framework-*.js` 内出现 `ensureLocaleMessages` / `createI18n` 即说明语言包被内联。

## 会话顶部 TPS & Token 面板（2026-12-07）

- **落点**：`pages/ai/src/components/chat/SessionUsageWidget.vue`，挂在真实顶栏 `components/PageHeader.vue`。`components/chat/ChatHeader.vue` 是零引用孤儿组件，**不要再往上挂**（历史上挂错过，代码编译通过但页面上根本看不到入口）。
- **数据口径**：`GET /v2/usage/current/widget` 服务端强制当前登录用户，管理员也不跨账号；没有管理员「全部账号」口径。按会话排行来自 `sys_ai_message` 已持久化消息聚合，不伪造用量表与会话的关联。
- **状态语义必须分四态**：连接中 / 接口不可达 / 空闲无新增 / 本轮有输出。`reachable` 初值是 `false`，若直接判「接口不可达」，面板一打开就会把「还没回来」说成「连不上」（本轮真实缺陷）。只有 `error` 非空才算失败。
- **不编造数据**：无采样时 TPS=0 且画贴底基线；表里没有的字段（推理占比、缓存写入）显示 `—`；昨日同期基线为 0 时不显示涨跌百分比；费用为 0 时显示 `—` 而不是 `¥0.00`。
- **币种**取用量配置 `usage_currency`（CNY/USD/EUR → ¥/$/€），与用量页同源，不写死。
- **排行行是 `<button>`**：模型行跳 `{ name: 'Usage', query: { model } }`，用量页 `applyModelFromRoute()` 收到后切「调用明细」并预置模型过滤；会话行按标题匹配本地 `sessionsMap`，**跳转前必须 `sessionHash(id)`**（地址栏会话 ID 是 md5，直接推真实 id 会多一次重定向）。
- **`ReButton` 的 `aria-expanded` / `aria-keyshortcuts` 透传不到真实 button**（square + tip 分支外面套了 `ElTooltip`，根是多分支 fragment）：需要在组件内用外层 span ref 取真实 button 手写，并配 `watchEffect + onUpdated + 跨帧重试 + MutationObserver + close 后多档延迟` 兜底，值相同不重复写（否则自触发循环）。
- **键盘**：`Alt+T` 开合（必须排除 `AltGraph`，部分布局把 AltGr 报成 Alt，不排除会吞输入字符）；`Esc` 关闭并把焦点还回入口；打开时焦点移到面板根（`tabindex="-1"`）。
- **语义**：`role="dialog"` 但**不写** `aria-modal="true"`——面板不锁焦点、不遮罩页面，声明成模态会骗读屏器。
- 验收：`D:\ch\验收报告\AI会话TPS与Token面板验收.md`（59/59 断言 + 同名截图目录），探针 `test/ai-console/usage-widget-prod.mjs`（`test/` gitignore 不入库）。
- **该后端 `/v2/usage/**` 只认浏览器凭据链**（`Authorization: Bearer` + `x-csrf-token`/`x-xsrf-token` 双提交），单发 Bearer 的脚本请求会 401；线上复验必须走浏览器实抓，不要只跑 curl。

## ReDocsPage 命令式信息架构定版（2026-12-07 用户选定第 4 套）

- 组件文档宿主页（`apps/vue-support-template-starter/src/views/docs/ReDocsPage.vue`）重排为「命令」IA：顶命令条（搜索框 + `Ctrl K` 键位提示 + 右侧操作组，按钮右对齐口径）/ 左 272px 键盘目录（**7 组，103/103 组件全部有分类**；`categoryOf()` 保留「其他组件」回退仅作未来兜底，当前数据不产生该组）/ 中纵分屏（上=实时预览舞台 + 背景三态 ReSegmented，下=内容面板六页签：参数 N / 插槽 N / 事件 N / 完整 API / 使用代码 / 接入说明）/ 右状态列（事件 feed + 活动读数）。原「预览与参数 / 完整 API / 使用代码 / 接入说明」四页签内容全部保留，参数/插槽/事件并入同面板。
- 键盘口径：`↑/↓` 目录平铺序列内移动选择（选中即 `pick()` 回写 URL query）、`Enter` 原生打开聚焦项、`1–7` 跳组（落组内首个可见项，兼容别名不单列）、`Ctrl/⌘K` 聚焦搜索；焦点在输入类控件不劫持。
- 未分类组件的面包屑/眉标/分组共用 `categoryOf()` 回退「其他组件」，禁止再出现面包屑「组件参考」与目录「其他组件」错位。
- 分类数据源定版（2026-12-07 全组件完善轮）：分类走 `demos.ts` demoGroups（组=分类），`ReSegmented`/`ReTab` 已补独立条目（此前分别漏登记 / 仅作 ReTabs 子节点）；catalog.ts 不再用 `categories.set` 补丁分类（唯一保留 `ReRouterTopology`/`ReCharts` 的显式行）。guide 覆盖 103/103（补 `ReCharts` 兼容入口 + `ReTags` 叠放标签组两条，内容按源码契约核对）。
- 全量挂载矩阵定版（103/103：87 OK + 16 预期阻断 0 缺陷，报告《组件文档宿主页全组件完善验收》）：判据=每组件独立 page 全新文档 + `.docs-preview[aria-busy=false]` + 无 `.re-error-state`（**ReErrorState 自身豁免**，其预览内容就是该根类）+ 0 pageerror；16 个 BLOCKED = requirements/ReKit/ReElementPicker 设计内宿主依赖阻断。探针 `test/docs-mount/matrix.mjs`（分段 ≤10 组件/段 <90s，内置宿主预检/断连自愈/瞬态重试；`PORT` 可换专属宿主）与 `test/docs-cmd/accept.mjs`（24 断言，`ACCEPT_BASE` 可换基址）。
- **实时调试全回归定版（2026-12-07，87 LIVE + 16 BLOCKED + 0 FAIL + 0 无参数）**：每个可挂载组件按控件类型（number/segmented/select/text/date/textarea=json|function|text）改一个真实参数，断言右侧状态列活动读数真实变化且含参数名（`update`/`updateJson`/`updateFunctionSource` 均以参数名开头）。函数源码参数按设计「只写生成代码、不执行输入回调」，联动判据=活动读数「代码草稿已更新」。探针 `test/docs-mount/live.mjs`（分段 ≤9 组件/段，独立 page + 宿主预检/断连自愈；`PORT`/`CDP` 可覆盖），聚合 `temp/docs-mount/live-summary.json`。
- 断点：`≤1120px` 收两栏隐状态列、`≤900px` 单栏隐目录；验收视口 1240 下三栏齐全。路由 hash 模式，`?component=` 挂在 hash 内。
- 样式全 koi 令牌，无 hex 字面量；新增壳样式与既有 docs-* 规则同文件共存。
- 孤儿登记（未动，待用户裁决）：`docs/registry.ts`（`DOC_COMPONENTS` 88 条，全仓零消费，生成脚本 `scripts/gen-docs-examples.mjs` 已不存在）与 `docs/examples/`（88 文件，旧示例站资产，新 IA 不消费）。
- 设计探索样张（5 套）留档 `test/docs-redesign/gallery.html`（`set0~set4.png`、`INDEX.png`），其余 4 套未进源码、页内无切换器。
- 验收报告：`D:\ch\验收报告\组件文档宿主页命令架构验收.md`（命令 IA 24/24）与 `D:\ch\验收报告\组件文档宿主页全组件完善验收.md`（数据补齐 + 全量矩阵 + 24/24 复跑），截图各入同名目录。

## 分页响应结构（2026-12-08 实证）

- **平台统一分页 `PageResult` 的字段是 `{pageNo,pageSize,totalPages,total,data:[]}`**——记录数组字段名是 `data`，不是 `records`；总页数字段是 `totalPages`，不是 `totalPage`。`ReturnPageResult.ok(PageResult)` 经 `unwrapResult` 剥掉外层信封后，页面拿到的是这个分页体本身（见 `pages/job/src/types/job.ts` 的 `JobPage<T>`）。
- `pages/software` 初版按 `records/totalPage` 写，导致 `/providers/page`、`/versions/page`、`/jobs/page`、`/softwares/page` 全部 200 但列表空白（界面显示「暂无提供商」，同时显示「共 141 个」=self-contradictory 症状）。判据：**接口 200 + total>0 + 界面空态 = 分页字段解包错误**，先查 PageResult 字段名，不要怀疑后端或数据。
- 修法：API 层 `PagedData<T>` 用 `data/data` 与 `totalPages`；各视图 loader 读 `data.data`。凡新建调用平台分页接口的页面都按此口径。

## 邮箱工作区：缓存优先 + 单一入口（2026-12-10 用户定版）

- **一份实现一个容器**：收发界面在 `pages/account/src/account/components/MailboxWorkspace.vue`，独立页 `views/MailboxView.vue` 挂 `/account/mailbox?accountId=`（宿主 `apps/vue-support-monitor-starter/src/router/index.ts` 的「账号管理」组，rank 7）。账号页「打开邮箱 / 打开短信」一律 `router.push` 到该页，**抽屉已删除**（原 `MailboxDrawer.vue`）。改邮箱只改 Workspace。
- **缓存优先**：进入工作台只读 IndexedDB（`composables/mailboxCache.ts`，`@repo/utils` 的 `IndexedDBStore`，库名 `koi-account-mailbox-<userId>`），**不自动建 IMAP 连接**；只有点「同步」或打开某封邮件才发远程请求。首次进入是「本机还没有缓存，点同步拉取」提示，不能显示成「没有邮件」。
- **缓存内容**：邮件摘要与详情（含正文 / 附件元数据 / 内嵌图）、概览（文件夹清单）、每文件夹同步水位；**不存**附件字节、`.eml` 原文、任何凭据。按用户隔离，30 天过期，单文件夹上限 500 封。
- **写操作回写缓存**：已读 / 删除 / 移动都要同步本地缓存（写回或删除），否则离线看到的是旧状态。
- **会话归并**：后端给 `messageId` + `threadKey`（`In-Reply-To`，缺失回落自身 `Message-ID`），前端对**本地缓存全集**沿父链归并；有缓存才谈得上全量会话。
- **批量勾选按 id 记**（`selectedIds`），依赖 ReTable 的 `reserve` 保留历史页勾选；批量动作逐封串行调 IMAP，按成功数汇报。
- **草稿只追加**：`POST /mailbox/draft` 走 IMAP `APPEND` 到 DRAFT 文件夹，每次保存新增一封；暂不支持「继续编辑后回写」。

## 提交

只提交自己的文件，避开其它会话的在途改动。

- **pathspec 只能隔离到文件粒度，隔离不了同文件内的他人 hunk**：若目标文件里混有其它会话的未提交改动，`git commit -F msg -- <path>` 会把整份工作区内容一起提交（真实事故：ScDataSourceView.vue 混入他会话 +182 行驱动库特性）。提交前先 `git diff --stat -- <path>` 核对改动量是否与自己的编辑一致；不一致时按「备份工作区文件 → `git checkout -- <path>` 回基线 → 只重放自己的修改 → 提交 → 复原备份」处理。
- 共享索引里可能残留他会话 `git add` 过的内容：裸 `git commit`（无 pathspec）会把整个索引一起提交；务必带显式 pathspec，并在提交后 `git show --stat HEAD` 复核文件清单。
- **验收临时件会被 chore(sync) 扫进仓库（2026-11-23 实证）**：放在 `pages/<pkg>/` 下的验收临时配置（隔离 cacheDir 的 `vite.config.accept-*.ts`、定向类型检查 `tsconfig.*.json` 等）会被 sync 清扫会话当「在途改动」提交入库；收尾清理前先 `git ls-files -- <path>` 确认归属，已被提交的临时件要用 `git rm` + 显式 pathspec 提交删除（只删工作区文件会留下与仓库不一致的删除态）。能放工作区 `temp/`（根目录非 git 仓库、不会被扫）的临时件一律放 `temp/`。
- **`test/` 整体在 .gitignore（2026-11-23 核实）**：ignore 末段先 `!test/`、`!test/**/*.mjs` 再 `test/` 收回，且注释明确「历史未 track 的 test/ 新增文件不要 `git add -f`」——验收探针/脚本放 `test/<领域>/` 保持**本地不入库**（`git ls-files test/` 为空可证）。带 `test/ai/...` pathspec 的 add/commit 会因「pathspec 未跟踪」直接失败，别把探针写进提交清单。
- **chore(sync) 会带走已跟踪文件的新改动、却漏掉新增的未跟踪文件（2026-12-10 实证）**：上一轮改了 `RecordView`/`SearchView`/`TaskView`/`JobView` 并新增 `pages/collect/src/utils/taskLabel.ts`，sync 把前四个文件的改动并入了 HEAD，但**新文件没进去**；结果 HEAD 里 `import ... from "../utils/taskLabel"` 指向不存在的模块，`pages/collect` 直接 `TS2307`，页面在 dev 下也加载不了。教训：新增源文件必须自己显式提交（`git add <新文件>` 后带 pathspec commit），不能指望 sync；每次开工前先跑一次定向类型检查确认基线是绿的，别把上一轮被 sync 打断的引用当成自己的新错误。

## 共享实现被清理会话换成占位桩（2026-12-10 实证）

- **症状**：`packages/ui/src/components/shared/` 下的共享实现被替换成 30~40 行「占位桩」，文件头注释自述「原文件在共享工作区清理中丢失」。桩能通过编译、页面也打得开，但行为整体退化——`minimize()` 不关窗、浮标堆叠恒 0、置顶不与页面浮层比较、全屏/最大化初值被丢弃、`closeOnly` 不生效、窗口按钮退化成文字。
- **判据（发现即报警）**：共享目录里的文件出现「占位 / 丢失 / 最小状态 / 不影响普通行为」这类自述注释，或实现里出现本地自增 `seed += 1` 式的假置顶、`dockStackIndex = ref(0)` 式的死堆叠。**桩必须当缺陷处理，不能当「暂可用」保留。**
- **修法**：按验收通过的原实现完整还原；被删的原始版式（template/style）可从 `git log --all -S "<标志性类名>" -- <path>` 找到历史 blob 作基线，不要凭记忆重写样式。
- **验收口径**：还原后必须重跑行为等价探针（`temp/ui-window-shell/probe.mjs` 38/38）与渲染等价探针（`probe3.mjs` 18/18），再跑真实浏览器验收；只跑类型检查不足以发现桩（桩的类型是完备的）。
- **连带坑**：同一轮复核还发现模板站 `src/router/index.ts` 引用了从未存在的 `views/RequestConsole.vue`（他人已提交未完成），整站 dev server 500 起不来。此时验收改用隔离宿主 `temp/ui-window-shell/host/`（自建 vite 工程 + 按 `uiExplicitAliases()` 规则生成 `@repo/ui/re-*` 别名），**不要去改他人未完成的代码来让站点起来**。
