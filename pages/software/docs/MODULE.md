模块：@pages/software｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/software｜构建：package.json｜最后更新：2026-12-24

## 1. 模块说明

- 一句话定位：@pages/software 模块（vue-support-parent-starter/pages/software，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/software/src/api/softwareApi.ts | 支持 | vue-support-parent-starter/pages/software/src/api/softwareApi.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/api/softwareEvents.ts | 支持 | vue-support-parent-starter/pages/software/src/api/softwareEvents.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/commands.ts | 支持 | vue-support-parent-starter/pages/software/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/index.ts | 支持 | vue-support-parent-starter/pages/software/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/install.ts | 支持 | vue-support-parent-starter/pages/software/src/install.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/routes/index.ts | 支持 | vue-support-parent-starter/pages/software/src/routes/index.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/types/software.ts | 支持 | vue-support-parent-starter/pages/software/src/types/software.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/utils/display.ts | 支持 | vue-support-parent-starter/pages/software/src/utils/display.ts |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareCatalogView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareCatalogView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareJobsView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareJobsView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareProvidersView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareProvidersView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareSettingsView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareSettingsView.vue |
| 页面/视图 vue-support-parent-starter/pages/software/src/views/SoftwareLibrariesView.vue | 支持 | vue-support-parent-starter/pages/software/src/views/SoftwareLibrariesView.vue（动态库管理：库目录配置/本机动态库查询/在线库下载，2026-12-21 新增第 5 个菜单页） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/software | 不支持 | 扫描依据：前端包源码 12 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~软件页面可观测性增强（重试轮次/原因、版本未校验与完整性、批量计数）~~（2026-12-15，证据：浏览器 SEG_PASS（任务页第3次重试+确认框轮次+取消不生成；版本未校验/待校验+批量（1）计数）；定向 vue-tsc 基线对照零新增（软件 28 条前后一致，均为既有 TS2352/TS2345）；BOM=0/UTF8=ok/FFFD=0；主报告 §20.7）
- ~~软件层批量检查（卡片自管勾选 + 批量检查（N））~~（2026-12-15，证据：vite build EXIT=0，产物 SoftwareCatalogView-BQdzeSPK.js 含批量检查/sw-soft-check；浏览器勾选 360软件宝库+7zip 显示批量检查（2）并真实发出 POST /ms/software/softwares/check-batch，任务 162 DONE（found=19），SEG_PASS，截图 25/26；定向 vue-tsc 复跑回到 28 条基线（Catalog TS2352×27、Jobs TS2345×1）零新增；主报告 §20.9）
- ~~任务进度与异步标识可观测（未知总量只显示已下字节、详情补异步任务/链路追踪）~~（2026-12-16，证据：SoftwareJobsView.progressDetail 的 bytes+total&lt;0 分支与详情两行已入 HEAD（blob ae57a5ef…025de 与工作区一致）；直连任务 163 回读 unit=bytes、asyncTaskId=sw-job-163、asyncTraceId=tr-1a27c3fd161-1；定向 vue-tsc 28 条基线零新增；界面截图因 8848 属主轮换与浏览器崩溃未取得，如实标注；主报告 §20.10）
- ~~软件卡片角标细化（未检查/待备份/可升级/已备份 四态 + 悬停说明）~~（2026-12-16，证据：SoftwareCatalogView.badgeOf/badgeHint 与卡片 ReTag 的 title 绑定；定向 vue-tsc 28 条基线零新增、BOM=0/FFFD=0；界面截图因 8848 被他会话静态验收服务占用未取得，如实标注；主报告 §20.11）
- ~~生产级逐控件浏览器验收（四页 62 条断言）~~（2026-12-17，证据：`Playwright 完整 Chromium（channel:'chromium'）` + dist 静态伺服 + `/ms`/`/v2` 反代 194:8082；软件管理 26/26、提供商管理 14/14、配置管理 12/12、软件任务 10/10，共 62/62 PASS，65 张断言截图 + `results-<page>.json` + `summary.json` + `截图索引.md` 在 `D:\ch\验收报告\04-系统\软件资源维护模块部署与验收\生产级全控件\`。其中 `catalog#25 版本弹窗表头全选` 首轮是**假通过**（正则命中「已选 0 个」），17:16 按固定列 wrapper 勾选定点复核「已选 89 / 批量按钮 89 / 共 89 个版本」后为真实通过，证据 `probe25-result.json`。主报告 §20.12）
- ~~界面五项整改（枚举中文化 / view 通用多选 / 提供商分页左上 / 配置间距 / modern 数字框）~~（2026-12-17，证据：`display.ts` 新增 `categoryText/vendorText/platformText/architectureText` 并接入软件管理 meta、提供商卡片与分类分段、平台/架构筛选选项；`ReTableView` 新增 `selectedRowKeys` 外同步、移除选中态左缘竖条，`ReTable` 的 view/card `selectable` 纳入 `config.selection.enable`，软件管理改用通用勾选（勾 1 项→批量检查（1）、全选→50/50 且按钮 50）；提供商分页移到筛选行下方靠左（`pager(y=224) < grid(y=260)`，x 对齐）；配置管理 row `padding-top:14px`、分组 10px；数字项 `layout="modern"`（`.rm-number` 5 个、`.el-input-number` 0）。验证探针 `temp/software-rebuild/probe-ui6.cjs` **16/16 PASS**（`temp/software-shots2/results.json`），截图 `生产级全控件\ui6-01-*.png`、`ui6-04-*.png`（providers/settings/jobs 截图在 21:26 失败重跑中被覆盖已删除，结论以 `temp/software-shots2/results.json` 断言值为准）；dist 于 20:05 重建。主报告 §20.13）
- ~~界面审计两项落地（色块令牌化 + 版本弹窗换 ReSegmented）~~（2026-12-18，证据：新建 `pages/software/src/utils/tile.ts`（`TILE_TOKENS = --el-color-primary/success/warning/danger/info` + 名称散列）并在软件管理/提供商两处引用，删除 `SoftwareCatalogView` 的 hex 调色板与两处重复 `tileColor`；版本弹窗 `el-segmented` 换 `ReSegmented v-model="versionFilter"`（`size="small"`、同三档 options）。静态闸门：`pages/software/src` 的 `hex=0`、`<el-segmented>=0`、`function tileColor` 仅 1 处；三个改动 SFC `@vue/compiler-sfc` 解析/编译 `BAD=0`。两仓 `design-plans/` 计划：`software-catalog-tile-token.md`、`software-version-filter-segmented.md`。**浏览器复验与产物构建被环境阻塞（见 §5）**；主报告 §20.14）
- ~~提供商「类型」software/suite 展示链路确认~~（2026-12-19，证据：`SoftwareProvidersView.vue` 类型徽标（套件 `suite` 用 suite 徽标 L416）、表单类型 `ReSegmented`（L438-444 三档、内部为 el-segmented）、payload 原样透传（L210 `providerType`）均已就位；后端 `provider_type` 列 194 手工补列后，6 个套装行（libreoffice/wps/onlyoffice/navicat/360软件宝库/qqpcmgr）`POST /ms/software/providers` GET→PUT 全量回写为 `suite` 并经 `list` 回读确认（hit=6 changed=6 fail=0）。前端无需改码即显示徽标；浏览器复验仍受 §5 环境阻塞，主报告 §20.16）
- ~~版本弹窗统一改为 `ReTable layout="view"`~~（2026-12-24，证据：`SoftwareCatalogView.vue` 与 `SoftwareLibrariesView.vue` 使用 `ReTable layout="view"` + `#view` 卡片；真实 8848 源码 dev + Playwright 完整 Chromium 验收 10/10，结果与截图在主报告 §20.19；筛选/勾选/批量/删除取消/长列表滚动/动态库真实版本请求均通过）

## 5. 任务：进行中

- 动态库管理页（/software/libraries，2026-12-21 开始）：软件资源新增第 5 个菜单页——① 库目录（默认指向当前操作系统 lib，空串恢复自动，与后端 software.library.dir 同键同源）；② 本机动态库查询（扫描生效库目录下的 .dll/.so/.dylib，关键字过滤）；③ 在线库下载（category=library 提供商列表 → 检查更新 → 版本弹窗 → 下载到库目录 / 删除落盘文件，删除走确认框取消双路径）。API 见 softwareApi.ts 动态库段；版本清单走新增 `GET /ms/software/libraries/{providerId}/versions`。当前阻塞/下一步：保持进行中直至 194 部署 + 浏览器真链路验收完成（定向 vue-tsc EXIT=0、BOM=False/FFFD=0 已过）。
- 计划 #1/#2 的**浏览器复验**（2026-12-18 起被环境阻塞）：代码与静态门禁已通过——`pages/software/src` 内 `hex=0`、`<el-segmented>=0`、`function tileColor` 仅 1 处（`utils/tile.ts`）、三个改动 SFC 的 `@vue/compiler-sfc` 解析+编译 `BAD=0`。阻塞点：① `vite build` 在 ~3GB 内存被看门狗杀（`build-plan12c.log` 无 `built in`，dist 停在半成品），拿不到可验收产物；② 194 `8082` 间歇 000；③ 8848 当前属主不是本仓源 dev（`sourceDev=False`），`/src/main.ts` 也出现 000。解除后用 `ACCEPT_EXTERNAL=1 node temp/software-rebuild/probe-ui6.cjs` 与 `probe-ui6-b3.cjs` 复跑。
- 提供商类型徽标/表单的**界面复验**（2026-12-19 确认代码链路已齐、后端数据已整改，浏览器观感复核同上阻塞）——并入上一条解除后的复跑范围。


## 6. 任务：未完成

- 动态库版本弹窗「删除下载文件」浏览器写路径未实测：当前真实 onnxruntime 版本全部 `downloaded=0`，需存在真实已下载动态库版本后补验确认框取消/确认与文件状态回读。
- batch3 十一条控件断言待跑（ReTable 刷新/列设置/布局切换、提供商查询按钮与分类「库」、配置数字与枚举写回还原、任务详情关闭）——同上阻塞。
- 计划 #1/#2 的浏览器复验（色块在明暗主题下的取色、版本弹窗分段切换）——同上阻塞。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/software/src/api/softwareApi.ts、vue-support-parent-starter/pages/software/src/api/softwareEvents.ts、vue-support-parent-starter/pages/software/src/commands.ts、vue-support-parent-starter/pages/software/src/index.ts
- 当前有效口径：前端包 @pages/software；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核。2026-12-19 补：① 提供商「类型」仅由后端 `providerType` 决定展示——徽标（suite 显「套件」）与表单 `ReSegmented` 都在 `SoftwareProvidersView.vue`，payload 原样透传 providerType；② 后端 PUT 提供商是全量覆盖，前端保存必须 GET 后 `{...cur, 改动}` 回写，漏字段会清空；③ 版本弹窗筛选已换 `ReSegmented`（`el-segmented` 计数应恒为 0）。
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）。2026-12-19 补：提供商类型 software/suite 展示链路确认（无前端改码），6 个套装存量行经后端 API 标 `suite` 并回读；lap 提供商经后端接入并真实检查更新（latest 0.4.1 / 20 版本）；DDL 缺列根因定案与 194 手工补列（详见后端 MODULE.md §7 与主报告 §20.16）。
- 2026-12-24 版本弹窗已统一使用 `ReTable layout="view"`：软件管理与动态库管理均通过真实 8848 浏览器验收 10/10；长列表内部滚动、筛选、勾选/批量与删除取消路径均符合预期。动态库删除文件因真实数据无已下载版本暂未触发，已登记到 §6。
