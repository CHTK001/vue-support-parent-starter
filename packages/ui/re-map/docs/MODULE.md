模块：@repo/re-map｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/ui/re-map｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：地图组件：ReMap（Leaflet + OpenLayers）（@repo/re-map，vue-support-parent-starter/packages/ui/re-map）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 包入口 ./index.ts | 支持 | package.json 入口（./index.ts） |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/re-map | 不支持 | 扫描依据：前端包源码 0 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）

## 5. 任务：进行中

- ReMap（Leaflet）生产级浏览器验收（2026-12-15 开始）：隔离宿主逐控件真点（工具栏全项、图层切换、标记增删/显隐、测距、绘制、删除、网格子菜单、轨迹/飞线/鹰眼面板、坐标面板），每项断言界面状态与业务回读并截图归档；共享 8848 属主为他会话 preview，不冒充共享宿主通过。

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：未识别到显式入口类（见 §2 扫描范围）
- 当前有效口径：前端包 @repo/re-map；入口 ./index.ts；依赖内部包 1 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
