模块：@repo/core｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/core｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：@repo/core 模块（vue-support-parent-starter/packages/core，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 包入口 ./src/index.ts | 支持 | package.json 入口（./src/index.ts） |
| wasm 不可用时可选降级启动（`app.cryptoOptional`，默认 false） | 支持 | `createApp` 改 `Promise.allSettled` 结算：`cryptoOptional=true` 时 wasm 失败不阻断挂载，转为占位 crypto（调用即抛错）+ 关闭存储/请求加密与签名 + 右下角角标「加密未启用」；`AppContext.cryptoDegraded` 暴露状态。默认 false 时保持「失败即抛 SystemException」 |
| MessageBox layout 切换（el/lucian，默认 el） | 支持 | `src/msg.ts`（`setMessageBoxLayout` + 单次 `options.layout`）、`src/messageBoxLucian.ts`（#436，含右上角关闭钮与 prompt 校验透传）；真点验收 31/31，增强复验 H12–H15，报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/core | 不支持 | 扫描依据：前端包源码 70 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~wasm 加密不可用的可选降级启动~~（2026-12-16，证据：`createApp.ts` 改 `Promise.allSettled` 分支 + `createUnavailableCrypto/disableEncryption/showCryptoDegradedNotice`；`config.app.cryptoOptional` 默认 false，仅验收/弱设备显式开启；默认路径语义不变）
- ~~顶部个人中心扩展注册契约~~（2026-12-14，证据：`packages/core/src/profileExtensions.ts` 已落地并由 `packages/core/src/index.ts` 导出；按 id upsert、order 排序、tab 型菜单仅在对应页签启用时显示；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验单列 §6）
- ~~顶部个人中心扩展增强契约~~（2026-12-15，证据：`ProfileVisibilityContext` 权限谓词、`ProfileBadgeValue` 函数/ref 角标求值、`badgeTone/source/tip`、按来源批量注销与调试快照已落地；定向 vue-tsc `TARGET_HITS=0`；登录态真点复验仍单列 §6）
- ~~个人扩展注册表契约实测~~（2026-12-17，证据：esbuild 打包 `profileExtensions.ts` 真实执行 12/12 PASS（order 排序、同 id upsert 不重复、tab 型菜单依赖页签、角标静态/函数/ref/抛错降级/空值、按来源批量注销、调试快照、badgeTone 透传），探针 `temp/profile-ext-contract.cjs`，日志 `temp/profile-ext-contract.log`）
- ~~MessageBox layout 切换（el/lucian 双布局，默认 el 不破存量）~~（2026-12-15，证据：浏览器真点 31/31；报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收`，截图 19 张）
- ~~codec 运行时同步状态与统一布尔解析~~（2026-12-15，证据：`httpCodecRuntime.ts` 新增同步五态与时间戳、拉取成败回写；定向 vue-tsc 改后 13 条/基线 15 条均为存量噪音；10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；浏览器登录后徽章 tooltip 显示已同步与最后同步时间，报告 `07-平台能力/传输加密与嗅探/前端验收测试报告.md` §十二）
- ~~codec 徽章失败/未同步语义与前台恢复静默复拉~~（2026-12-16，证据：后端真实不可达窗口下徽章本体显示「传输加密未同步」、浮层显示「同步状态：同步失败 / timeout of 5000ms exceeded」、`aria-label` 同步带失败态；`setting.ts` 新增 `visibilitychange`+`focus` 监听、5 分钟 `CODEC_STALE_AFTER_MS` 阈值与 `refreshHttpCodecSettingOnce` 单飞去重。**计时断言 3/3**（`page.route` 统计真实请求 + 前移 `Date.now` 模拟流逝）：未过期派发 `focus`/`visibilitychange` 新增请求 0；前移 6 分钟后派发 `visibilitychange` 新增 1；响应延迟 2.5s 期间连发 3 次 `focus` 只新增 1（单飞）。报告 `07-平台能力/传输加密与嗅探/前端验收测试报告.md` §十四，截图 `52/53-*.png`）
- ~~MessageBox lucian 增强（右上角关闭钮、prompt inputValidator 透传拦截）~~（2026-12-15，证据：增强探针 H12–H15；报告同上）
- ~~地址栏查询加密收口（初始明文链接改写 + history 直写拦截）~~（2026-12-15，证据：`packages/core/src/router/index.ts` 新增 `encryptHashQueryInUrl` 与 pushState/replaceState 拦截；定向 vue-tsc 目标文件 `TARGET_HITS=0`、逻辑探针 `ADDR_CRYPTO_LOGIC_PASS`；浏览器同窗复验：明文深链 `datasourceId=48&detailTab=overview` 与 `datasourceId/db/table` 地址栏均改写为 `enc1~` 且数据源中心选中 `BACKUP_ACCEPT_SRC_20261205` 不丢，截图入 `03-数据中心/数据中心V5三页生产级验收`）

- ~~登录后默认设置合并时留空 LogoUrl 不覆盖 app.yaml 配置~~（2026-12-22，证据：`src/setting.ts` `mergeDefaultSetting` 对 `code === "login.logoUrl"` 与旧名 `LogoUrl` 空串返回，与 config loader 同口径；monitor dist-argus19 `shell-verify2.mjs` 7/7）

## 5. 任务：进行中

- 无（codec 同步、失败语义、前台恢复复拉均已落地并验收，见 §4）。

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`packages/core/src/profileExtensions.ts`（个人入口菜单与个人中心页签的响应式注册表）、包入口 `./src/index.ts`
- 当前有效口径：前端包 @repo/core；个人扩展契约不依赖任何 pages 包；theme 只消费注册表渲染，pages 安装时只登记菜单/页签，不改顶栏模板；
- 易踩坑：tab 型快捷入口只有对应页签已注册且启用时才显示；菜单计数徽标与页签角标统一用 `--bg-fill` 灰底口径
- 最近一次大任务结论：2026-12-14 个人中心扩展注册表已落地并导出（证据：定向 vue-tsc `TARGET_HITS=0`、编码 `BOM=0/NOT_UTF8=0/FFFD=0`）；登录态真点复验未完成，见 §6
