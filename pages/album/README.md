# 相册前端（`@pages/album`）

本包提供系统管理中的「我的相册」页面，数据来自独立后端相册模块 `spring-api-support-common-album-starter`，文件字节复用宿主 filesystem 的 `/v2/file/upload` 与 `/v2/file/view/**`。

## 能力

- 相册创建、删除与按用户归属隔离
- 按日期分组展示照片
- 图片上传、标签搜索、手动标签覆盖保存
- 单张或整相册 AI 标注入口；宿主未装配可用 AI 客户端时显示后端真实的 503 降级结果
- 删除照片与相册均有确认框，删除只移除相册元数据，文件本体由 filesystem 存储策略管理

## 宿主接线

monitor 宿主已接入：

- `@pages/album: workspace:*`
- Vite alias `@pages/album` 与 `/album` API 代理
- `tsconfig.json` 的 `@pages/album` paths
- 路由挂在「文件服务」组内的 `/album`

## API 约定

页面请求 `/album/**` 用户端点；文件上传走 `/v2/file/upload`，表单字段为 `file` 与 `fileBucket=default`。上传返回的 `url/key` 只作为元数据登记，不在本包重复实现文件存储。
