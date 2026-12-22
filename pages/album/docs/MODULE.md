
模块：@pages/album｜仓库：vue-support-parent-starter｜路径：vue-support-parent-starter/pages/album｜构建：package.json｜最后更新：2026-12-22

## 1. 模块说明

- 一句话定位：系统管理里的本人相册页面包，展示相册/照片元数据并复用宿主文件存储。
- 依赖方向：上游依赖 `@repo/core`、`@repo/pinia`、`@repo/ui`、`@repo/utils`；下游由 monitor 等宿主接线路由与 `/album` 代理。
- 边界：本包只实现页面展示、交互和后端契约调用；相册归属、标签规则、AI 标注、删除级联与文件存储均由后端负责，不直接访问数据库。
- 装配入口：`src/index.ts` 导出 `albumRoutes` 与 API；`src/routes/index.ts` 提供 `/album` 叶子路由。
- 协作契约：`/album/**` 负责相册元数据；`/v2/file/upload` 返回文件 `url/key` 后登记到相册；未装配 AI 时按后端 503 展示明确降级。

## 2. 功能矩阵

| 功能 | 状态 | 依据 |
| --- | --- | --- |
| 相册创建/删除 | 支持 | `src/views/AlbumView.vue` + `createAlbum/deleteAlbum`；真实浏览器验收报告《相册》 |
| 日期分组照片网格 | 支持 | `groupByDate` + `filteredGroups`；真实页面按「今天」分组显示照片卡 |
| 文件上传与回显 | 支持 | `uploadPhoto` + `addPhotos`；真实 `/v2/file/upload` 200 与 `/v2/file/view` 200 |
| 标签筛选/搜索 | 支持 | `ReSegmented` 标签 chips、`ReInput` 搜索与 `matchesFilter` |
| 手动标签覆盖保存 | 支持 | `setManualTags`；真实保存后卡片回读「验收照片」 |
| AI 标注入口 | 降级 | `aiTagPhoto`；194 未装配 AI 客户端时真实返回 503「AI 标注未启用」 |
| 删除确认取消/确认 | 支持 | 照片与相册两个 `ReDialog`；真实浏览器验证取消保留、确认删除并回读空态 |

## 3. SPI 支持矩阵

| SPI 接口 | 别名 | 实现类 | 所在模块 | 状态 | 依据 |
| --- | --- | --- | --- | --- | --- |
| 本模块无 SPI 提供与消费 | — | — | — | 不支持 | 页面源码无 `ServiceProvider`、`@Spi` 或 `META-INF/extensions`；能力全部经 HTTP API 与宿主组件契约消费 |

## 4. 任务：已完成

- ~~相册前端页面与 monitor 宿主接线~~（2026-12-22，证据：package/vite/tsconfig/router 接线，包级 vue-tsc EXIT=0）
- ~~相册真实浏览器链路验收~~（2026-12-22，证据：报告 `D:\验收报告\02-监控\相册\相册.md`；创建、上传、回显、标签、AI 503 降级、删除取消/确认与数据还原均完成）
- ~~相册工作区卡片视觉对齐~~（2026-12-22，证据：真实 8848 monitor 页面 1440×900 截图 `album-real-pc-1440x900.png`；根容器统一 `data-workspace data-console`，背景卡、边框、圆角、分隔线与高度口径已对齐）
- ~~相册背景卡内部 4px margin 与内容满高~~（2026-12-22，证据：共享 8848 实页四个分区 computed margin 均为 4px；根卡 785px = 宿主内容高度 801px − 上下内边距 16px，空态与内容区均为 597.90625px；截图 `album-real-pc-1440x900.png`）
- ~~相册卡内贴边修正~~（2026-12-22，证据：共享 8848 实页核对标题与操作区左右内边距 16px、上下 12px，筛选/提示条左右 16px，内容区 padding 16px；空态距内容边 16px 且仍撑满剩余高度；截图 `album-real-pc-1440x900.png`）
- ~~删除相册页面描述信息~~（2026-12-22，证据：标题下说明与 AI 提示条连同无用样式删除，8848 实页 `.album-hero__sub,.album-strip` 计数为 0；`git diff --check` EXIT=0，BOM/NOT_UTF8/U+FFFD 均为 0）

## 5. 任务：进行中

- 补充可查看的测试相册（2026-12-22）：当前阻塞为真实 `GET /album/list/2` 返回 HTTP 502，测试相册和图片尚未写入。接口恢复后在当前登录用户下创建「创作影集」，将 `apps/vue-support-ai-starter/public/gen-style/` 中 12 张现有图片经文件上传与相册 API 写入，补手动标签并回读验证。用户需要在实页查看，数据保留，不在截图后自动清理；不得伪造 AI 标签或在前端内置假照片列表。

## 6. 任务：未完成

- 真实 AI 客户端装配后的 DONE/FAILED 正向标注链路未实测。
- 异步批量标注、多实例幂等与文件本体生命周期清理仍由后端模块规划。

## 7. 上下文说明（大任务后必更新）

- 关键类/入口：`src/views/AlbumView.vue`、`src/api/albumApi.ts`、`src/routes/index.ts`。
- 当前有效口径：页面只登记 `fileKey/fileUrl`；上传前按 MIME 或常见图片扩展名补齐 `image/*` 类型；写操作以服务端确认和回读为准。
- 视觉口径：页面根容器使用 `data-workspace data-console` 作为单一背景卡；标题、筛选与照片内容区通过底部分隔线连续组织，空态仅保留内层虚线区域，避免多个独立白卡拼接。按用户最新要求删除标题下的描述和 AI 提示条，相关模板与样式不保留。
- 当前间距：卡内三个分区统一 `margin: var(--space-1)`（4px）；标题/操作区上下内边距 12px、外侧 16px，筛选栏内边距 12px 16px，内容区内边距 16px。根卡保持满高，内容区 `flex: 1 1 0`，空态与加载区随剩余高度伸展。
- 易踩坑：monitor 旧 filesystem jar 曾与 common-service 同时映射 `/v2/file/upload`，导致 409；已用新 filesystem jar 收敛为唯一映射。删除相册/照片只删元数据，上传本体需按 filesystem 对象 key 另行精确删除。
- 最近一次大任务结论：相册页面已部署并完成真实浏览器验收，测试相册、照片和两张验收图片对象均已清理；AI 未装配时明确降级，不伪造标签。
