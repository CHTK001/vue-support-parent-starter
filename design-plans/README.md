# design-plans

本目录存放**自包含的实施计划**（self-contained implementation plan），由 UI/UX 审计或需求分析产出，交给任意实施会话执行。

## 约定

- 计划必须自包含：含现状证据（文件:行）、改动方案、涉及文件、验收口径、风险回滚、实施红线，实施者无需回看审计会话。
- **同一文件的多项改动合并为一份计划**，避免多个会话并行修改同一文件。
- 计划是文档，不是任务状态；实施完成后计划保留作决策记录，不删除。
- 命名：中文主题名 +「-实施计划」后缀。

## 当前计划（2026-11-24，来源：监控前端 UI/功能增强审计，清单见 `D:\ch\验收报告\监控前端UI与功能增强机会清单.md`）

| 计划 | 目标文件 | 内容 |
|---|---|---|
| 采集调度页增强-实施计划.md | `pages/monitor/src/views/tasks/ScTaskList.vue` | collectConfig 字段断裂修复、JSON/Cron 校验+下次执行预览、触发结果闭环（最近执行列+触发后刷新）、3D 图改 2D echarts+令牌配色+空态、统计口径修正 |
| 服务插件移除确认框-实施计划.md | `pages/server/src/components/ScServerDetailDrawer.vue` | 从过滤器链移除插件前加 message.confirm |
| 移除monitor死代码TemplateManageView-实施计划.md | `pages/monitor/src/views/TemplateManageView.vue` | git rm 1090 行死代码（路由已摘除） |
| 打印机管理组件修复-实施计划.md | `pages/account/src/template/components/RePrinter.vue` | 双重刷新收敛、表单校验+重入保护、默认角标定位 |
| 数据库管理控制台主题文字令牌化-实施计划.md | `pages/datasource/src/views/console/DatabaseManagerView.vue` | 将运行时可见的强调按钮白色文字改用 koi 令牌 |
| 数据库管理控制台异步竞态与未保存状态-实施计划.md | `pages/datasource/src/views/console/DatabaseManagerView.vue`、`pages/datasource/src/types/dbmTab.ts`（按需） | SQL 结果按页签隔离、对象定义未保存守卫、数据源树过期响应保护 |
