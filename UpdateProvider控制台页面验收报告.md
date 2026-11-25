# UpdateProvider 控制台页面验收报告

## 一、验收对象与环境

| 项 | 值 |
|---|---|
| 被测前端 | `apps/vue-support-update-starter`（vite dev，http://127.0.0.1:8790） |
| 被测后端 | `update-provider`（WebServerMain，http://127.0.0.1:8765，数据目录 `temp/up-accept`） |
| 验收时间 | 2026-11-25 |
| 验收工具 | Playwright（Chromium headless，1440×900），分段探针 `temp/up-accept/probe.mjs`，`E2E_SEG` 一次跑一段；「下载全部更新」真实下载段（dlall/dlcheck）经 CDP 接力由常驻 Chrome 承载长耗时循环 |
| 页面范围 | 软件清单 / 搜索·下载·版本 / 已安装软件 / 提供商配置 / 任务·定时 / 系统设置（六页 + koi 壳菜单） |
| 基线 | 应用已随 sync 清扫入库（`1b78ab798` 等）；本次验收在途改动：`SoftwareList.vue`（「下载全部更新」改逐项同步下载落盘配置目录）、`Jobs.vue`（移除下载入口）、`Settings.vue` 一处修复（见 §四），均待用户定夺 |

**验收口径**：真点控件、真实链路（不 mock、不注入假数据）；断言值一律「DOM vs 后端 API 真值对照」，不硬编码预期数；写入类操作验证后还原；删除类按钮走「确认框→取消」与「确认框→确认」双路径；「联网检查更新 / 下载最新 / 同步到清单」类会触发真实联网动作的按钮**不真点**，只验证确认框文案与取消路径；每条断言落盘截图留证。

## 二、结果总览

**10 段共 102 项断言，101 通过、1 失败**（唯一失败 = dlcheck「本轮新完成下载 fresh≥1」，系 §4.3 停滞性下载缺陷叠加强停滞网络的用户侧后果，详见 §三 dlcheck 与 §4.3）。

| 段 | 页面/主题 | 断言数 | 失败 | 结果 |
|---|---|---|---|---|
| warm | 首页挂载 + 统计条 + 无报错 | 4 | 0 | PASS |
| menu | 侧栏菜单（6 项唯一、两组标题、无顶部 header） | 9 | 0 | PASS |
| software | 软件清单（统计 4 卡、ReSearch、聚合行数、详情弹窗、下载确认框） | 14 | 0 | PASS |
| search | 搜索下载（KPI 4 卡、检索、清空） | 13 | 0 | PASS |
| installed | 已安装软件（6 指标卡、过滤工具栏、识别类型下拉） | 11 | 0 | PASS |
| jobs | 任务/定时（SSE 在线、统计卡、过滤项、node 直连 SSE 首帧） | 7 | 0 | PASS |
| providers | 提供商配置（统计、模板目录、新增→保存→删除还原） | 15 | 0 | PASS |
| settings | 系统设置（统计卡、锚点导航、保存栏、保存还原） | 12 | 0 | PASS |
| dlall | 真实下载·启动段（CDP 短接入：确认框→逐项进度→请求已发出） | 7 | 0 | PASS |
| dlcheck | 真实下载·完成段（CDP 重连同页：完成汇总/落盘/任务差集） | 10 | 1 | 9/10（1 项 FAIL，归因 §4.3） |

各段结果 JSON 留档：`temp/up-accept/results-<seg>.json`。

## 三、分段要点（节选真实断言值）

- **warm**：首页挂载、统计条 4 卡渲染、清单表格有数据、无 API 4xx/5xx、无 console error/pageerror。
- **menu**：6 个菜单项（软件清单 / 搜索·下载·版本 / 已安装软件 / 提供商配置 / 任务·定时 / 系统设置）存在且唯一；「软件中心 / 系统运维」两个分组标题；无可见顶部 header。
- **software**：统计卡 DOM 值与 `/api/status`、`/api/software` 真值逐一相等；清单按软件名聚合（12 条记录 → 7 行，页脚「7 / 7 个软件」）；行操作按钮 2 个；详情弹窗「软件详情：7z」可开可关；「下载全部更新」确认框文案=「确认直接下载全部可更新软件到配置目录？共 5 项，将逐项联网下载新版本安装包，完成后自动刷新清单」，按钮「取消 / 确认下载」；点「取消」后任务差集=0、无 update/download 类任务。
- **search**：初始 4 个 KPI 卡全 0；检索 `bandizip` 后 `/api/search` 真实返回 1 条（local 7.32 → latest 7.47，NEW_VERSION_AVAILABLE），命中/有新版本/已是最新/本地已有版本 4 个 KPI 与 API 统计逐项相等，表格行数=API 条数，首行含名称与两个版本号，提示语「命中 1 项」；点「清空」后 KPI 归零、关键字清空。
- **installed**：6 个可点指标卡逐一点击均进入激活态并触发 `/api/installed/page` 刷新（共 ≥5 次请求）；ReSearch 过滤项「关键字 / 识别类型」；「识别类型」为 el-select，真点开下拉断言选项文本（已识别类型 / 未识别类型）。
- **jobs**：`.up-live`「SSE 实时同步中」徽标在线；页面建立 `/api/jobs/stream` 连接；4 个任务统计卡与 `/api/jobs` 真值一致（运行中 0 / 排队 0 / 已完成 1 / 失败 0，存量任务 j1=installed-check DONE，无删除端点故按差集对比）；ReSearch 过滤项「关键词 / 状态 / 类型」；**「下载全部更新」入口已从任务页移除（按钮数=0），保留「检查更新」入口（n=1）**；另用 node 直连 SSE 验证首帧 `event: jobs` + `data: [...]`。
- **providers**：统计 4 卡与 API 真值相等（全部 36 / 内置 30 / 用户 6 / 含 GitHub 仓库 15）；模板 16 个 / 5 组；点模板打开新增抽屉且预填 name；填入测试配置保存 → toast「已保存 <名>」→ `/api/providers` 计数 36→37 → 列表出现新行；删除确认框文案完整 → 先点「取消」配置仍在（37）→ 再点「删除」行消失回到 36（**数据已还原**）。
- **settings**：统计 5 卡与 `/api/status` 真值相等（连接超时 15s / 请求超时 30s / 下载超时 600s / 最大重试 2 / 定时检查关）；4 个锚点导航齐全，点击后高亮落定目标分区且容器滚动；底部保存栏常驻可见；点「保存设置」toast「设置已保存并生效」，未改值保存前后 `/api/status` 配置串一致（**配置零污染**）。
- **dlall（真实下载·启动段，CDP 短接入）**：WMI 常驻 Chrome（CDP 9333）承载页面；前置可更新项=5（bandizip/node/python/sqlite dll/zed，按 `/api/software` 真值）；点「下载全部更新」弹确认框（文案含「直接下载全部可更新软件到配置目录」「共 5 项」）→ 截图 → 点「确认下载」后 `swMsg` 同步进入「正在下载 (1/5)：bandizip …」逐项进度 → 断言期间 `/api/jobs` 无 update/download 类任务、任务数不增、已捕捉到逐项 `POST /api/download` 请求 → 探针断开；第 1 项 bandizip 1075ms 返回（无直链，`packageFile:null` 按设计计失败），第 2 项 node 的下载请求发出后 10 分钟无响应（前端 axios 600s 超时中止）——后端停滞性下载持有 `writeLock`（详见 §4.3），后续项被串行阻塞，完成态由 dlcheck 段断言。
- **dlcheck（真实下载·完成段，10 项断言 9 过 1 失败）**：重连同页面（禁止导航，导航会杀掉在途循环）轮询至完成态。实际结果：完成 toast 真实捕获——「下载完成：成功 1 个，失败 4 个：bandizip（发现最新版 7.47 但没有下载直链）；node（timeout of 600000ms exceeded）；python（timeout of 600000ms exceeded）；zed（timeout of 600000ms exceeded）」；逐项请求日志 5 条全部应答（bandizip 200/1075ms、node/python/zed 前端 600s 超时 s=0、sqlite-dll 200/425428ms）；全程未创建任何 update/download 任务、任务数开始前后一致（0→0）；汇总口径 成功 1 + 失败 4 = 待下载数 5；失败项 toast 均带原因。**唯一 FAIL =「本轮新完成下载 fresh≥1（剔除陈旧基线）」**：本轮完成项 sqlite-dll@3.54.1（本轮真实下载成功）与 node@127.0.0.1、python@3.16.0（前端超时后后端侧迟到落盘，06:44/06:46 UTC 写盘）的 name@version 均与 dlall 起点前已存在的 UPDATED 基线（staleOk）重合，目录差集=0——强停滞网络 + §4.3 锁缺陷下，本轮无法产生超出历史轮次的新增下载成果，属 §4.3 的用户侧后果，非前端缺陷。另：完成时 `.up-msg` 文本为空（宿主壳组件重挂载，组件内 `swMsg` 不跨重挂载，window 级 `__toasts`/`__dlLog` 存活），完成汇总以 toast 原文为准（探针已按 msg+toast 双源订正，见 §4.2-4③）。

## 四、验收中发现的问题（4.1 已修复；4.3 为后端缺陷，本次未修复）

### 4.1 设置页锚点点击后高亮被 scrollspy 冲回起点（产品缺陷，已修复）

- **现象**：点击「检索与解析」锚点后，高亮先落到目标项，平滑滚动进行中又弹回「超时与重试」，与点击意图相悖。
- **根因**（diag6 几何实测）：1440×900 下设置表单 `scrollHeight=807 / clientHeight=742`，总可滚动量仅 65px，而「检索与解析」分区距容器顶 254px——目标分区**滚不进** `onScroll` 的 32px 判定线；点击触发的平滑滚动产生 scroll 事件，`onScroll` 按位置重算把 `activeSection` 冲回第一分区（点击「定时自动检查」因已处最大滚动位、无 scroll 事件而幸免，具有迷惑性）。
- **修复**：`Settings.vue` 的 `gotoSection` 设置 900ms `spyLocked` 锁，程序化滚动期间 `onScroll` 不重算高亮；锁过期后恢复用户手动滚动时的位置反高亮；`onBeforeUnmount` 清理定时器。
- **验证**：diag6 复测点击「检索与解析」「定时自动检查」高亮均落定目标项；settings 段 12/12 复跑全过；定向 vue-tsc 22 条错误全部为 packages/ui 既有基线（TS7006/TS7016），应用源码 0 新增。

### 4.2 探针层修正（非产品缺陷，如实记录）

1. **settings 统计卡读取时机**：统计卡直接绑定 `form.*`，探针初版在 `GET /api/settings` 回填落地前取值读到 `0s/0`。已改为按 `/api/status` 真值轮询等待回填完成（不硬编码），超时回落取当前 DOM 值作证据。
2. **search 段检索词选择**：初版用 `7z`，后端对缺 `latestVersion` 的命中项会逐个联网解析（见 §五观察项）导致请求分钟级不返回。改用 `bandizip`（仅命中清单条目、自带版本，72~324ms 返回），并把断言升级为 4 个 KPI 与 `/api/search` 返回逐项对照。
3. **console 噪声白名单**：koi 壳在独立后端上 `/v2/setting/default`、`/v2/weather/overview`、`/v2/location/resolve`、`/v2/user/me`、`/freeip-api/*` 等 404 属壳层预期噪声，白名单过滤；业务 `/api/` 前缀的 4xx/5xx 仍严格计为失败。
4. **dlall/dlcheck 探针三处修正（非产品缺陷）**：① `downloadedFile` 是相对后端数据目录 `temp/up-accept` 的路径，初版按探针 CWD 解析导致 attempt1 落盘断言假红（结果留档 `results-dlall-attempt1.json`）；② 完整 5 项联网下载在 ~60KB/s 网络下需 20~35 分钟，超出看门狗单窗口（<90s），改为 **CDP 接力**：WMI 常驻 Chrome（`--headless=new --remote-debugging-port=9333`）承载页面，dlall 段短接入完成「点确认 → 验证进入逐项下载」后即断开（`browser.close()` 对 `connectOverCDP` 仅断连，页面循环继续），dlcheck 段重连同页面断言完成态；③ dlcheck 汇总口径断言初版只正则 `.up-msg` 文本，完成时该元素为空（组件重挂载）导致 `ok=undefined` 假失败——已改为 `.up-msg` + `__toasts` 双源取最后一次匹配（toast 里的 ElMessage 原文是真实产品输出），「失败项带原因」条件断言的 failN 同源化后正常计入。

### 4.3 「下载全部更新」停滞性下载无限期持有 writeLock（后端产品缺陷，本次未修复）

- **现象**：14:21 点「确认下载」后，第 2 项 node 的 `POST /api/download` 发出后 10 分钟无响应，页面停在「正在下载 (2/5)：node」，前端 axios 在整 600s 处超时（`window.__dlLog` 铁证：`ms=600003, s=0`）；期间后端所有写接口不可用。
- **根因**（线程转储铁证，`temp/up-accept/tdump2.json` / `tdump3.json`）：`WebServerMain.download` 以 `synchronized(writeLock)` 包住**整个联网下载**（L343）；下载线程（虚拟线程 tid=73）阻塞在 `HttpFetch.doDownload:120` → JDK HttpClient `send()`（`CompletableFuture.get` WAITING），且 `monitorsOwned` 仍持有 writeLock。**持锁 15+ 分钟（远超 `downloadTimeoutSeconds=600s`）后该线程仍在原地等待**——下载超时参数不约束 body 读取停顿，锁被无限期持有；同一时刻另有 2 个虚拟线程（python 下载 handler、诊断 dryRun handler）BLOCKED 在 `WebServerMain.lambda$download$0:343` 排队等锁。
- **复现性**：两次独立复现——13:54 旧后端进程（tid=669 持锁 WAITING 13+ 分钟）与 14:21 新后端进程（tid=73，本条）。已排除网络不通：同代理 curl 实测 nodejs.org msi 稳定 165~209KB/s（36MB 约 3 分钟应完成），后端是连接停滞而非链路不可达。
- **后续演变**：停滞的连接在 ~17 分钟后自行恢复，node/python/sqlite 相继下载成功并逐步释放锁（14:45 实测 `/api/software` 已见三者 `UPDATED` 及落盘文件名）。锁能释放依赖网络自愈的运气而非任何超时机制，缺陷定性不变；若连接持续停滞，锁将无限期持有（tdump3 已实证 15+ 分钟）。本轮「下载全部更新」最终汇总：**成功 1 个（sqlite-dll）、失败 4 个**；node/python 的安装包虽在后端侧迟到落盘（14:44/14:46 本地），但目录成果与既有 UPDATED 基线重合，本轮无新增目录可见成果（dlcheck fresh=0，见 §三）。
- **前端行为（无缺陷）**：axios 超时 → catch 计失败 → `loadAll()` → 继续第 3 项 python（`__dlLog` 可见 06:31:16 发出），逐项循环无死循环、无静默中断；但因后端锁被持，后续每项都将以 600s 超时收场。
- **建议**（后端零改动约束下本次不实施）：① 下载加硬性总超时（覆盖 body 读取，如 `orTimeout` / `HttpRequest.timeout` 校验生效性）；② 锁收窄到清单落盘一段；③ 下载改流式落盘（当前整包读入内存再写 `.part`，`HttpFetch.java:103-137`，在途不留部分文件）。
- **运维披露**：为解除 13:54 的锁死，本会话曾 taskkill 旧后端（PID 16256）并以同 jar 同参重启（现 PID 3552，14:17 起）——这是本次验收期间对 8765 的唯一一次重启。

## 五、观察项（不判缺陷，供后续迭代参考）

1. **后端检索联网解析可能分钟级阻塞**：`UpdateProvider.searchSoftware` 在 `searchOnline` 开启（默认）时，对最多 8 个缺 `latestVersion` 的命中项逐个联网解析，本机网络下单项可达分钟级；前端以 600s 超时 + 「检索中…」态承接，属设计内行为。注意：`serve` 子命令目前**不解析** `--no-online`（该开关仅 CLI `search`/`init` 子命令支持），网页端检索始终启用联网解析；验收以「只命中清单条目的检索词」绕开慢路径完成。
2. **写接口在检查任务运行期排队**：`submitCheckJob` 以 `synchronized(writeLock)` 包住整个联网检查（2.5~4 分钟），期间 `POST /api/providers`、`/api/installed/sync` 等写接口排队不返回，前端无 loading 提示。本次验收在 `/api/jobs` 为空时执行写入类断言，未受影响。建议后续把锁收窄到清单落盘一段，并给保存按钮补 loading。同族问题在下载路径上更严重（停滞性下载无限期持锁，见 §4.3）。
3. **搜索按钮类名**：`koi-search__actions` 工具栏内是原生 `el-button`（非 `rs-btn`）；探针按 `.koi-search__actions button` 定位。

## 六、数据还原核对

- providers 段新增的测试配置经「取消删除→确认删除」双路径后，`/api/providers` 计数回到 36，列表无残留。
- settings 段以未改值保存，`/api/status` 配置串保存前后一致。
- dlall/dlcheck 段「下载全部更新」为**真实下载**：成功项安装包落盘 `temp/up-accept`（即验收约定的「配置目录」，也是后端数据目录），属有意保留的验收产物，**不做还原**；失败项仅 toast 记录原因，无副作用；全程未创建任何 update/download 任务（任务差集=0）。
- 清单、已安装数据全程只读。

## 七、截图索引（`UpdateProvider控制台页面验收报告/`）

| 文件 | 内容 |
|---|---|
| 01-warm-软件清单首页.png | 首页挂载 + 统计条 + 清单表格 |
| 02-menu-侧栏分组与无顶栏.png | 6 菜单项 + 两组标题 + 无顶栏 |
| 03-software-统计与清单列表.png | 统计 4 卡 + 聚合清单 |
| 04-software-软件详情弹窗.png | 软件详情：7z |
| 05-software-下载全部更新确认框.png | 确认框文案 + 取消/确认下载 |
| 06-search-初始空态.png | KPI 全 0 空态 |
| 07-search-bandizip检索结果.png | 检索命中 1 项 + KPI 对照 |
| 08-search-清空后.png | 清空后归零 |
| 09-installed-六指标卡.png | 6 指标卡激活态 |
| 10-installed-过滤工具栏.png | 关键字 / 识别类型过滤项 |
| 11-jobs-空任务与SSE在线.png | SSE 徽标 + 统计卡 + 过滤项 |
| 12-providers-统计与模板目录.png | 统计 4 卡 + 16 模板 / 5 组 |
| 13-providers-模板预填抽屉.png | 模板预填 name |
| 14-providers-新增抽屉填写.png | 新增表单填写 |
| 15-providers-保存成功.png | toast「已保存 <名>」 |
| 16-providers-删除确认框.png | 删除确认框文案 |
| 17-providers-删除确认框再次打开.png | 取消后再次确认 |
| 18-providers-删除后列表.png | 删除后回到 36 |
| 19-settings-配置一览统计.png | 统计 5 卡真值 |
| 20-settings-锚点高亮滚动.png | 锚点点击高亮落定 |
| 21-settings-保存成功.png | toast「设置已保存并生效」 |
| 22-dlall-确认框.png | 下载全部更新确认框（直接下载到配置目录 + 共 5 项） |
| 23-dlall-下载进度.png | 「正在下载 (1/5)：bandizip」逐项进度 |
| 24-dlall-完成汇总.png | 「下载完成：成功 1 个，失败 4 个：bandizip/node/python/zed 附原因」汇总（toast 冻结克隆，dlcheck 段落盘） |

## 八、复跑指引

```powershell
# 后端（如需重启，注意 /api/search 联网解析慢路径，验收检索词用 bandizip 等清单命中词）
java -jar update-provider\target\update-provider.jar serve --dir D:\ch\project\temp\up-accept --port 8765

# 前端
cd vue-support-parent-starter\apps\vue-support-update-starter ; pnpm dev   # 8790

# 分段验收（单段 <90s）
$env:E2E_SEG='warm'; node temp/up-accept/probe.mjs   # 依次 warm/menu/software/search/installed/jobs/providers/settings

# 真实下载两段（长循环 ~20-35 分钟，需常驻 Chrome 承载，浏览器进程不受看门狗清理影响）：
#   chrome --headless=new --remote-debugging-port=9333 --user-data-dir=<临时目录>\cdp-profile
$env:E2E_SEG='dlall';   node temp/up-accept/probe.mjs   # 短接入：点确认 → 验证逐项下载启动 → 断开
$env:E2E_SEG='dlcheck'; node temp/up-accept/probe.mjs   # 重连同页面：轮询「下载完成」→ 落盘/汇总断言
```

> 探针与结果 JSON 属验收过程产物，留档于 `temp/up-accept/`；截图与本报告同目录存放。本次验收未提交任何改动；在途改动 = `SoftwareList.vue`（下载全部更新改逐项同步下载）+ `Jobs.vue`（移除任务页下载入口）+ `Settings.vue` 修复，均待用户定夺。
