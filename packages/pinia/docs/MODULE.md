模块：@repo/pinia｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/pinia｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：为 Vue 应用提供 Pinia 状态仓库、持久化和状态恢复钩子的前端包。
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./src/index.ts；exports：.、./interface、./modules/global、./modules/user、./modules/keepAlive、./*、./modules/tabs、./modules/auth
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 包入口 ./src/index.ts | 支持 | package.json 入口（./src/index.ts） |
| 全局主题皮肤持久化值 | 支持 | `src/modules/global.ts` 的 `global.themeSkin` 支持 `default` / `spring-festival` / `pixel` |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/pinia | 不支持 | 扫描依据：前端包源码 13 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~扩展全局主题皮肤持久化类型支持 Pixel~~（2026-12-21，证据：`global.themeSkin` 允许值补 `pixel`，`node node_modules/.pnpm/typescript@5.9.3/node_modules/typescript/bin/tsc -p packages/pinia/tsconfig.json --noEmit` EXIT=0；pinia 不反向依赖 theme）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/modules/global.ts` 提供应用全局布局、主题模式/皮肤与交互状态；包入口 `src/index.ts`。
- 当前有效口径：前端包 @repo/pinia；入口 ./src/index.ts；依赖内部包 5 个；`global.themeSkin` 支持 `default` / `spring-festival` / `pixel`，春节密度字段仍单独持久化并由 theme 侧门控
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
