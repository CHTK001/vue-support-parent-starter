模块：@pages/lowcode｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/lowcode｜构建：package.json｜最后更新：2026-12-16

# @pages/lowcode

## 1. 模块说明

低代码页面搭建的**前端页面包**：页面列表（创建/发布/下线/删除）、三栏设计器（物料 / 画布 / 属性）、只读预览。

- 定位：把「页面 schema」编辑成真实可渲染的页面，写路径全部走 `spring-support-lowcode-starter` 的 `/v2/lowcode/**`。
- 依赖方向：宿主应用（`apps/vue-support-monitor-starter`）依赖本包；本包只依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、Element Plus。
- 边界：不实现后端存储与版本规则（草稿/发布由后端判定）；不做表单数据收集；不引入第三方画布引擎。
- 装配入口：`src/routes/index.ts` 的 `lowcodeRoutes`（宿主 `src/router/index.ts` 展开）；包入口 `src/index.ts`。
- 协作契约：`src/api/lowcodeApi.ts`（信封剥壳 + 401 回登录）；schema 形状与后端一致（`{type:"page", items:[…]}`），节点字段为 `id/type/props/items`。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 页面列表（服务端分页/关键字/类型/状态过滤） | 支持 | `views/PageListView.vue` 的 `load` + `listPages` |
| 新建页面（编码格式前后端双重校验） | 支持 | `submitCreate`（`/^[A-Za-z][A-Za-z0-9_-]{1,127}$/`） |
| 进入设计器 / 发布 / 下线 / 删除（删除带确认框与取消路径） | 支持 | `views/PageListView.vue` 的操作列 |
| 设计器物料面板（布局/基础/表单 10 种物料，点击插入选中容器或根级） | 支持 | `src/materials.ts` + `DesignerView.vue#addMaterial` |
| 画布点选、节点上移/下移/删除 | 支持 | `NodeRenderer` 的 `select` 事件 + `moveNode`/`removeNode` |
| 属性面板按物料字段渲染（text/textarea/number/switch/select） | 支持 | `MaterialField` + `DesignerView.vue` 的字段分支 |
| JSON 直改 schema（校验后应用） | 支持 | `switchMode('json')` + `applyJson`（`parseSchema`） |
| 保存草稿 / 保存后发布 | 支持 | `save` / `publish`（脏数据先保存再发布） |
| 已发布预览（只读快照，未发布有明确提示） | 支持 | `views/PreviewView.vue` + `renderPageByCode` |
| 发布历史与回滚（设计器内弹窗，回滚只改草稿） | 支持 | `DesignerView.vue` 的「发布历史」+ `listVersions` / `rollbackPage` |
| 保留策略提示（弹窗内显示最近 N 个版本 / N 天） | 支持 | `openHistory` 读 `/v2/lowcode/retention`（读取失败只隐藏提示，不影响历史列表） |
| 后端未装配时明确空态（404 → 「低代码模块未启用」） | 支持 | `LowcodeError.status === 404` 分支 |
| 首载骨架 / 失败重试 | 支持 | `ReSkeleton` + `ReErrorState` |
| 拖拽插入物料 | 不支持 | 当前为点击插入；拖拽需要 DnD 手势与落点命中，未实现 |
| 撤销/重做 | 不支持 | 无历史栈 |
| 真实浏览器验收 | 未实测 | 宿主未部署后端，未做逐控件验收 |
| 响应式（窄屏设计器改单列） | 支持 | `DesignerView.vue` 的 `@media (max-width: 1200px)` |

## 3. SPI 支持矩阵

本模块无 SPI 提供与消费（前端包，无 `@Spi`、无 `META-INF/extensions`）。依据：`grep -R "@Spi" pages/lowcode/src` 命中 0。

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 无 | - | - | - | - | 前端包无 SPI 机制 |

## 4. 任务：已完成

- ~~建立低代码页面包（列表 / 设计器 / 预览 / 路由 / 物料清单 / schema 工具 / API）并接入 monitor 宿主~~（2026-12-16，证据：`vue-tsc -p pages/lowcode/tsconfig.json --noEmit` 对本包 0 诊断（仅 packages 既有背景错误）；宿主 alias/tsconfig/routes 三处接线）
- ~~设计器接入发布历史与回滚~~（2026-12-17，证据：`DesignerView.vue` 历史弹窗 + `listVersions`/`rollbackPage`；本包 `vue-tsc` 0 新增诊断）
- ~~历史弹窗展示快照保留策略~~（2026-12-17，证据：`getRetention` + `retentionText`；`vue-tsc -p pages/lowcode/tsconfig.json` 对本包 0 诊断）

## 5. 任务：进行中

- 运行态验收（开始 2026-12-16）：后端已部署 194（端点注册与鉴权已验证），但共享 8848 仍为旧生产构建（无 `/grp-lowcode`），且 194 登录响应不含 `accessToken`（前端 `ReLoginForm` 要求该字段），浏览器无法进入后台；待这两项恢复后按「新建 → 设计 → 保存 → 发布 → 历史/回滚 → 预览 → 删除取消/确认」逐控件真点。

## 6. 任务：未完成

- 物料拖拽排序与拖入容器。
- 撤销/重做历史栈。
- 表单提交与数据回收页面（依赖后端提交端点）。
- tmagic-editor 画布替换评估：schema 已按 tmagic DSL 形状存储；引入 `@tmagic/editor` 需要额外依赖（monaco 等）与独立视觉面豁免，尚未实施。

## 7. 上下文说明（大任务后必更新）

- 关键文件：`src/materials.ts`（物料 + 字段定义，三处共用）、`src/utils/schema.ts`（不可变编辑操作）、`src/components/NodeRenderer.vue`（设计态与预览态共用渲染）、`src/views/*`。
- 当前有效口径：设计态点击选中节点；选中容器时新物料插入容器内，否则插根级；预览只读后端已发布快照，前端不自行挑选草稿。
- 易踩坑：`NodeRenderer` 用文件名自引用递归，改文件名会破坏递归；schema 内容超过后端 `LONGTEXT` 容量前不会报错但会保存失败；`parseSchema` 严格要求根节点 `type === "page"`。
- 最近一次大任务结论：前端包类型检查零新增错误，与后端契约一致；设计器已接发布历史/回滚（回滚后草稿变脏、需再发布）与保留策略提示（策略本身由后端裁剪，前端只读）；真实链路待部署验证。
