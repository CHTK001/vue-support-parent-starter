模块：@repo/core｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/core｜构建：package.json｜最后更新：2026-12-15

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
| MessageBox layout 切换（el/lucian，默认 el） | 支持 | `src/msg.ts`（`setMessageBoxLayout` + 单次 `options.layout`）、`src/messageBoxLucian.ts`（#436）；真点验收 31/31，报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/core | 不支持 | 扫描依据：前端包源码 70 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~顶部个人中心扩展注册契约~~（2026-12-14，证据：`packages/core/src/profileExtensions.ts` 已落地并由 `packages/core/src/index.ts` 导出；按 id upsert、order 排序、tab 型菜单仅在对应页签启用时显示；定向 vue-tsc `TARGET_HITS=0`、10 文件编码 `BOM=0/NOT_UTF8=0/FFFD=0`；登录态真点复验单列 §6）
- ~~MessageBox layout 切换（el/lucian 双布局，默认 el 不破存量）~~（2026-12-15，证据：浏览器真点 31/31；报告 `06-设计系统与组件/ReSelect等四组件历史与锁定验收`，截图 19 张）

## 5. 任务：进行中

- codec 运行时同步标记与徽章未同步态核查（2026-12-14 开始；当前阻塞：8848 拉取失败时徽章显示默认 aes 且无未同步说明；下一步：8096/8848 登录态各一轮同步成功/失败对照后定版）

## 6. 任务：未完成

- 顶部个人入口与个人中心扩展页签登录态真点复验（原因：注册契约与源码接线已落地，但未在真实登录态点开账户菜单并进入签到/打卡页签核对业务状态；2026-12-15 只读探测 `8096=000` 且未监听（短暂 200 后再次掉线），`8848` 此前为 monitor 壳且未装签到/打卡包，未私自启动进程补测；前置：宿主前端与对应后端同源可用后逐项真点并留截图）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`packages/core/src/profileExtensions.ts`（个人入口菜单与个人中心页签的响应式注册表）、包入口 `./src/index.ts`
- 当前有效口径：前端包 @repo/core；个人扩展契约不依赖任何 pages 包；theme 只消费注册表渲染，pages 安装时只登记菜单/页签，不改顶栏模板；
- 易踩坑：tab 型快捷入口只有对应页签已注册且启用时才显示；菜单计数徽标与页签角标统一用 `--bg-fill` 灰底口径
- 最近一次大任务结论：2026-12-14 个人中心扩展注册表已落地并导出（证据：定向 vue-tsc `TARGET_HITS=0`、编码 `BOM=0/NOT_UTF8=0/FFFD=0`）；登录态真点复验未完成，见 §6
