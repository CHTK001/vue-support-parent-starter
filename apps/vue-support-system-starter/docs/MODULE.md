模块：vue-support-system-starter｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/apps/vue-support-system-starter｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：vue-support-system-starter 模块（vue-support-parent-starter/apps/vue-support-system-starter，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：无显式包入口（依据：package.json 无 main/module/exports，src 无 index）
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 模块功能（自动扫描未发现端点/SPI/页面入口） | 未实测 | 扫描范围：pom.xml/package.json 与 src 源码（Java 1 个文件）；需人工指认入口后回填 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | vue-support-system-starter | 不支持 | 扫描依据：前端包源码 1 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~补 `@pages/policy` 宿主接线，修掉整站构建失败（签到/打卡/考勤「打不开」的真因）~~（2026-12-17，证据：`pages/system/src/routes` 引用 `@pages/policy/src/views/PolicyTask.vue`，但宿主缺 `alias["@pages/policy"]`、缺 `package.json` 依赖、缺 `main.ts` 的 `import "@pages/policy"` → `vite build` `UNRESOLVED_IMPORT` 整站失败、dist 停在旧版本。四处已补齐（`vite.config.ts` alias、`package.json` workspace 依赖、根 `tsconfig.json` paths、`src/main.ts` 导入），`npx vite build` `built in 7m45s` 成功；复验四页真实挂载，报告证据 `04-系统/签到与打卡/ui-system-style/`）
- ~~system 壳最终生产构建与签到/打卡联动验收~~（2026-12-22，证据：因 D 盘仅 0.64GB，唯一一次 `vite build --outDir C:\Users\Administrator\AppData\Local\Temp\opencode\system-dist-final` 成功；静态伺服真实登录后 `final-prod-accept.mjs` **21/21**，四页、真实网络、审计抽屉、规则校验、规则停用/启用 PUT 200 与状态还原全部通过；`final-results.json`、截图在 `D:\ch\验收报告\04-系统\签到与打卡\ui-system-style\`）
- ~~工具栏补 `user` 条目修复头像不渲染~~（2026-12-14，证据：`app.yaml` 的 `other.toolbar.items` 补 `key: user / visible: true`（原仅 `codecBadge` 一条，按注册表口径未列条目不渲染，与 monitor 壳同口径）；`git diff --check` 通过后重建产物 21:44:46，`dist` 含 `framework-5gTfVkIE.js` 复制文案，本机复验头像复制 8/8，报告 `04-系统/在线用户/在线用户.md` avatar-copy 段）
- ~~监控页 `ReButtonGroup` 统一改用正式 `ariaLabel` 属性~~（2026-12-21，证据：`pages/system/src/views/monitor/ServerMonitor.vue`、`CacheMonitor.vue` 的 5 个调用点已适配；system focus 复跑后不再出现 `aria-label`/`ariaLabel` 契约错误）

## 5. 任务：进行中

- system 宿主定向类型检查收口（开始 2026-12-21）：policy 与 Re* 路径已接通；本轮 5 个 `ReButtonGroup` 属性错误已清零，整体 focus 仍被既有 `pages/system/src/views/monitor/cards` 的 `gridLayout` / `@repo/monitor-cards` 解析与隐式 any 错误阻塞。
- 传输加密人眼级生产验收剩余项（2026-12-14 开始；已完成一次性用户新建/开关/编辑/重置取消/删除闭环与配置管理依赖拦截、系统配置传输区搜索回读，当前阻塞：8096 共享实例不稳定、8848 登录态未测；下一步：稳定窗口内复跑 8848 与批量/导入导出/分页大页并落图）

## 6. 任务：未完成

- 矩阵入口待人工指认（原因：自动扫描未发现端点/SPI/页面入口；前置：人工指认入口后回填 §2）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：未识别到显式入口类（见 §2 扫描范围）
- 当前有效口径：前端包 vue-support-system-starter；入口 待人工指认；依赖内部包 18 个。工具栏条目以 `app.yaml` 的 `other.toolbar.items` 为准（配了 items 只渲染列出条目）：现声明 `codecBadge`（high）+ `user`，头像下拉「复制个人信息」在该条目内（`ReUser`），宿主改条目表必须同步核条目集合，不要只改 `other.toolbar.user` 开关。
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核。曾因条目表只列 `codecBadge` 漏 `user`，登录态顶栏无头像环、探针恒取不到 `.user-avatar-ring`（误判水合慢），补 `user` 条目并重建后恢复（报告 `04-系统/在线用户/在线用户.md` avatar-copy 段）。
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）；同日修工具栏条目表漏列 `user` 致登录态无头像环（补 `- key: user` 并重建 dist 21:44:46），头像复制 8/8 复验通过（报告 `04-系统/在线用户/在线用户.md` avatar-copy 段）
