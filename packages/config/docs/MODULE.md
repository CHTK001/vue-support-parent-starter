模块：@repo/config｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/packages/config｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：@repo/config 模块（vue-support-parent-starter/packages/config，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 ./src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 包入口 ./src/index.ts | 支持 | package.json 入口（./src/index.ts） |
| storage 命名空间工具（prefix / noPrefixKeys / userScopeKeys / userId 注入） | 支持 | `src/shared.ts` 的 `getStorageKey`（纯函数，React 侧复用）+ `src/config.ts` 的响应式包装 |
| `userScopeKeys` 业务前缀条目（`field-history` → `field-history:<key>`） | 支持 | `src/shared.ts:matchesUserScopeKey`（完整 key 精确命中；前缀条目按「前缀+冒号」命中子 key，`tab` 不误命中 `tabs`）；逻辑探针 13/13（`temp/field-history-scope/check-prefix.ts`） |
| `app.cryptoOptional`（wasm 不可用时降级启动，默认 false） | 支持 | `src/types/config.ts` 的 `AppSystemConfig.cryptoOptional`，消费方 `@repo/core` 的 `createApp`；默认未配置 = 保持「wasm 失败即抛错」 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @repo/config | 不支持 | 扫描依据：前端包源码 8 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）
- ~~`userScopeKeys` 增加业务前缀条目支持（让动态拼子 key 的存储也能按账号隔离，默认行为不变）~~（2026-12-16，证据：`matchesUserScopeKey` 纯函数探针 13/13（`temp/field-history-scope/check-prefix.ts`，esbuild 打包后 node 跑）；`packages/config` tsc `EXIT=0`；默认未登记 `field-history` 时仍为共享键 `system:field-history:env`）

- ~~ReEmpty 空状态配置去除 modern 布局选项~~（2026-12-21，证据：`EmptyStateConfig.layout` 类型收敛为 `"el" | "plot"`（`src/types/config.ts`）；`src/shared.ts` 默认注释同步；emptyState 相关 `modern` 0 命中；BOM=0/U+FFFD=0）

- ~~远程设置「品牌 Logo」留空不覆盖 app.yaml 配置~~（2026-12-22，证据：`src/loader.ts` `flattenSettingToConfig` 对 `pathKey === "login.logoUrl"` 空串跳过；monitor dist-argus19 侧栏/登录页显示官方 Logo，`temp/argus-accept/shell-verify2.mjs` 7/7）

## 5. 任务：进行中

- 暂无

## 6. 任务：未完成

- 暂无

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：未识别到显式入口类（见 §2 扫描范围）
- 当前有效口径：前端包 @repo/config；入口 ./src/index.ts；依赖内部包 1 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
