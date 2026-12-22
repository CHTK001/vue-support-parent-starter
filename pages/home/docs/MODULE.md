模块：@pages/home｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/home｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：B 端 AI 图像生成工作台主页 —— 真实对接 /v2/ai/generate/* 的任务画廊与生成入口（@pages/home，vue-support-parent-starter/pages/home）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/home/src/api/index.ts | 支持 | vue-support-parent-starter/pages/home/src/api/index.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/commands.ts | 支持 | vue-support-parent-starter/pages/home/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/components/HmImage.vue | 支持 | vue-support-parent-starter/pages/home/src/components/HmImage.vue |
| 页面/视图 vue-support-parent-starter/pages/home/src/config/styleCatalog.ts | 支持 | vue-support-parent-starter/pages/home/src/config/styleCatalog.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/index.ts | 支持 | vue-support-parent-starter/pages/home/src/index.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/main.ts | 支持 | vue-support-parent-starter/pages/home/src/main.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/router/index.ts | 支持 | vue-support-parent-starter/pages/home/src/router/index.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/utils/authImage.ts | 支持 | vue-support-parent-starter/pages/home/src/utils/authImage.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/utils/image.ts | 支持 | vue-support-parent-starter/pages/home/src/utils/image.ts |
| 页面/视图 vue-support-parent-starter/pages/home/src/views/HomeView.vue | 支持 | vue-support-parent-starter/pages/home/src/views/HomeView.vue |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/home | 不支持 | 扫描依据：前端包源码 10 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~主页 UI 结构探索并收敛为 Mosaic 多格画廊~~（2026-12-22，证据：保留真实模型/历史/生成/取消/删除/收藏/参考图/轮询链路；最终页面采用 `hm-layout--mosaic` 多格作品墙，删除其余 9 套探索分支与方案切换器；移除页面自带 header；`home.css` 使用 koi 系统令牌；BOM=0、U+FFFD=0、严格 UTF-8 通过）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- Mosaic 选定布局尚未完成生产级真实浏览器截图验收；当前共享验收环境只允许复用已有实例，未启动新实例。
- 定向 `vue-tsc` 被现有 `packages/ui/src/components/ReTable/ReTable.vue:8230` 的 `ReTableBorder` 类型错误阻断；该错误不在本轮主页文件。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/home/src/api/index.ts、vue-support-parent-starter/pages/home/src/commands.ts、vue-support-parent-starter/pages/home/src/components/HmImage.vue、vue-support-parent-starter/pages/home/src/config/styleCatalog.ts
- 当前有效口径：前端包 @pages/home；入口 ./src/index.ts；依赖内部包 5 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-22 主页结构探索完成 10 套可切换布局；真实数据链路保持单一实现，待用户选择后收敛为单一生产布局。
