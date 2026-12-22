# @pages/meta2d

模块：@pages/meta2d｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/meta2d｜构建：package.json｜最后更新：2026-12-21

## 1. 模块说明

- 一句话定位：IoT 组态页面包，提供工程台账、数据源台账与 Meta2D 画布设计器，调用 `/v2/meta2d/**` 真实接口。
- 依赖方向：上游依赖 `@repo/core`、`@repo/ui`、`@repo/utils`、`@meta2d/core`、Vue；下游由 monitor 宿主挂载 `meta2dRoutes`。
- 边界：本模块负责画布编辑、绑定编辑、遥测展示与发布交互；业务校验、数据持久化、设备台账与 ThingsBoard 访问归后端契约，不内置 mock 数据。
- 装配入口：`src/index.ts` 导出包能力，`src/routes/index.ts` 提供 `/meta2d/projects`、`/meta2d/datasources` 与 `/meta2d/studio/:projectId`。
- 协作契约：页面经 `src/api/meta2dApi.ts` 的 `createModuleHttp("meta2d")` 调用真实后端；宿主只负责路由与依赖装配。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 组态工程分页、筛选、新建、进入设计器、发布、删除 | 支持 | `src/views/Meta2dProjectList.vue`、`src/api/meta2dApi.ts` |
| 组态数据源分页、筛选、新建、编辑、删除 | 支持 | `src/views/Meta2dDatasourceList.vue`、`src/api/meta2dApi.ts` |
| Meta2D 画布加载、图元编辑、绑定、遥测、保存、发布与导出 | 支持 | `src/views/Meta2dStudio.vue`、`src/api/meta2dApi.ts` |
| 本地设备台账 / ThingsBoard 数据源接入 | 未实测 | 前端类型与端点已接线；真实后端凭据与设备数据链路待浏览器复验 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | - | - | @pages/meta2d | 不支持 | `src` 未命中 `ServiceProvider` / `@Spi`，无 `META-INF/extensions` 索引 |

## 4. 任务：已完成

- ~~模块文档与基础功能矩阵建立~~（2026-12-21，证据：`src/index.ts`、`src/routes/index.ts`、`src/api/meta2dApi.ts` 与三页视图完成扫描）
- ~~Meta2D 两张 ReTable 列定义适配正式 `prop/label` 契约~~（2026-12-21，证据：`vue-tsc -p pages/meta2d/tsconfig.json` EXIT=0）

## 5. 任务：进行中

- 真实后端链路浏览器复验（开始 2026-12-21）：待 monitor 真实菜单与 `/v2/meta2d/**` 后端数据可用后，逐控件复验工程、数据源、设计器写路径并还原测试数据。

## 6. 任务：未完成

- Meta2D 工程 / 数据源 / 设计器生产级浏览器验收（原因：本轮只完成类型与源码契约检查，未执行真实后端写路径）。
- 本地设备台账与 ThingsBoard 两类数据源真实遥测/RPC 验收（原因：需要对应真实设备与凭据）。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/Meta2dProjectList.vue`、`src/views/Meta2dDatasourceList.vue`、`src/views/Meta2dStudio.vue`、`src/api/meta2dApi.ts`。
- 当前有效口径：页面只显示后端真实返回；保存、发布、删除与 RPC 均经 `meta2dApi`，不在页面内构造业务结果。
- 易踩坑：`ReTableColumn` 使用 `prop/label`，不是 vxe 内部的 `field/title`；工程设计器路由含 `projectId` 且 `showLink:false`，不得注册成菜单项；`createModuleHttp` 必须懒创建以等待宿主注入 HTTP 上下文。
- 最近一次大任务结论：2026-12-21 定向 Meta2D 类型检查通过，列定义已统一到 `ReTable` 正式契约；真实浏览器验收仍待后端链路窗口。
