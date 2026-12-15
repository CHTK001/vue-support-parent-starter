模块：@pages/collect｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/collect｜构建：package.json｜最后更新：2026-12-14

## 1. 模块说明

- 一句话定位：@pages/collect 模块（vue-support-parent-starter/pages/collect，json 构建）
- 依赖方向：上游（本模块依赖）／下游（依赖本模块）
- 边界：归属本模块的业务／不归属（见规则.md R1/R2）
- 装配入口：包入口 src/index.ts；exports：.、./*
- 协作契约：提供 SPI：无；消费 SPI：无（ServiceProvider.of 命中 0 处）
- 协作契约（与相邻模块）：

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面/视图 vue-support-parent-starter/pages/collect/src/api/collectApi.ts | 支持 | vue-support-parent-starter/pages/collect/src/api/collectApi.ts |
| 页面/视图 vue-support-parent-starter/pages/collect/src/api/http.ts | 支持 | vue-support-parent-starter/pages/collect/src/api/http.ts |
| 页面/视图 vue-support-parent-starter/pages/collect/src/commands.ts | 支持 | vue-support-parent-starter/pages/collect/src/commands.ts |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/CategoryDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/CategoryDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/CollectActionConfig.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/CollectActionConfig.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/CollectorConfigDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/CollectorConfigDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/CollectSettingsPanel.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/CollectSettingsPanel.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FieldDefDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FieldDefDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FieldTable.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FieldTable.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FlowDesignDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FlowDesignDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FlowDesigner.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FlowDesigner.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FlowEditDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FlowEditDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FlowPreviewDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FlowPreviewDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/FlowVersionDrawer.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/FlowVersionDrawer.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/GlueTypeCards.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/GlueTypeCards.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/HanziStrokeDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/HanziStrokeDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/LogFullTextDialog.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/LogFullTextDialog.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/MappingEditor.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/MappingEditor.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/NodeFormTabs.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/NodeFormTabs.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/agentForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/agentForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/aiForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/aiForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/commentForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/commentForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/conditionForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/conditionForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/dataEntryForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/dataEntryForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/dedupForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/dedupForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/endForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/endForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/extractForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/extractForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/genericForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/genericForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/linkForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/linkForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/LoopFields.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/LoopFields.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/middlewareForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/middlewareForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/NodeAlert.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/NodeAlert.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/NodeParamForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/NodeParamForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/outputForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/outputForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/paramContext.ts | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/paramContext.ts |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/ParamField.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/ParamField.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/processForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/processForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/requestForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/requestForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/scriptForm.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/scriptForm.vue |
| 页面/视图 vue-support-parent-starter/pages/collect/src/components/nodes/SectionHead.vue | 支持 | vue-support-parent-starter/pages/collect/src/components/nodes/SectionHead.vue |
| 其余页面/视图（共 68 个） | 支持 | 扫描计数页面文件 68 个 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | @pages/collect | 不支持 | 扫描依据：前端包源码 68 个文件内 @Spi/ServiceProvider 命中 0 处、无 META-INF/extensions 索引；本模块无 SPI 提供与消费 |

## 4. 任务：已完成

- ~~功能矩阵与 SPI 矩阵扫描填充~~（2026-12-14，证据：源码扫描 SPI 索引/@Spi/端点/依赖，汇总 temp/module-fill-report.txt；gen-module-docs -Verify）

## 5. 任务：进行中

- 监控 8848 UI/功能增强（2026-12-15 开始；范围：运行记录耗时列头口径说明与大数进位断言；待定向类型检查与浏览器验收）

## 6. 任务：未完成

- 运行记录耗时提示浏览器复验（原因：本轮窗口只取到骨架未取到耗时单元格真值；前置：8082+8848 同窗稳定后按同一探针断言耗时 `title` 与大数进位）

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：vue-support-parent-starter/pages/collect/src/api/collectApi.ts、vue-support-parent-starter/pages/collect/src/api/http.ts、vue-support-parent-starter/pages/collect/src/commands.ts、vue-support-parent-starter/pages/collect/src/components/CategoryDialog.vue
- 当前有效口径：前端包 @pages/collect；入口 src/index.ts；依赖内部包 8 个
- 易踩坑：待人工补充：本次为 2026-12-14 自动源码扫描填充（索引/@Spi/端点/依赖/入口），边界判断与坑位需模块 owner 复核
- 最近一次大任务结论：2026-12-14 批量扫描填充 §1/§2/§3/§7（证据：temp/module-fill-report.txt；ops/gen-module-docs.ps1 -Verify）
