模块：@pages/software｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/software｜构建：package.json｜最后更新：2026-12-15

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

## 5. 任务：进行中

- 界面六项整改（2026-12-17 起）：① 枚举中文化（category/vendor/platform/arch 走 `utils/display.ts` 映射，界面不得出现 `software · official`、`windows · any`）；② 软件管理多选改为 ReTable `layout="view"` 的**通用**勾选（`config.selection.enable` + 全选栏 + 行内 checkbox + 选中态不再画左缘绸带），页面不再自绘 el-checkbox；③ 提供商分页移到筛选行下方、靠左（原底部右侧与列表重叠）；④ 配置管理行距加大（row 14px、分组 10px、目录行 14px）；⑤ 配置管理数字项显式 `layout="modern"`（`.rm-number`，无 `.el-input-number`）；⑥ 补齐此前未覆盖的控件断言（表格布局切换/列设置、版本批量下载提交、提供商查询按钮、配置数字与枚举项、目录递归/启用标签、任务详情关闭）。验证：`temp/software-rebuild/probe-ui6.cjs`（16 项）+ 追加批次，dist 已重建（2026-12-17 20:05）。


## 6. 任务：未完成

- 界面六项整改的追加控件断言（batch3）尚未跑完并合并进主报告 §20.12。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/software/src/api/softwareApi.ts、vue-support-parent-starter/pages/software/src/api/softwareEvents.ts、vue-support-parent-starter/pages/software/src/commands.ts、vue-support-parent-starter/pages/software/src/index.ts
- 当前有效口径：前端包 @pages/software；入口 src/index.ts；依赖内部包 4 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
