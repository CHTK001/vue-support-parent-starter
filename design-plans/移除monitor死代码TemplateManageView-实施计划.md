# 实施计划：移除 monitor 包死代码 TemplateManageView.vue（1090 行）

> 对应增强清单 #6。模板管理已整体迁入 `pages/account`（路由 `/template/*`），monitor 包内的 `TemplateManageView.vue` 已从路由摘除，是纯死代码，且内含成套坏味道（mock 兜底、Math.random 造数、无保护 JSON.parse、2s 超时竞态等）——留着随时可能被误引用复活。
> 计划自包含。

---

## 0. 实施红线

- 只能用 `read` / `edit` / `write` 修改源码；删除文件本身可用 `git rm` / `Remove-Item`（删除不涉及内容改写，不受编码红线约束，但**不得**用 shell 改写任何保留文件的内容）。
- 文件必须 UTF-8 无 BOM（本计划不改写保留文件内容，正常不触发）。
- 共享 master 提交必须带显式 pathspec：`git commit -F msg -- <paths>`。
- 交付贴证据：删除前后全仓引用扫描输出 + 包级 vue-tsc 结果。禁止「应该好了」。
- 全局规则见 `C:\Users\Administrator\.config\opencode\AGENTS.md` 与 `D:\ch\project\AGENTS.md`。

---

## 1. 现状证据

目标：`D:\ch\project\vue-support-parent-starter\pages\monitor\src\views\TemplateManageView.vue`（1090 行）。

- 全仓（apps + packages + pages）对 `TemplateManageView` 的引用扫描：**仅** `pages/monitor/src/routes.ts` L94 一条注释提及：

  > `// 原旧的 /grp-template 页面 + /templates（TemplateManageView.vue）已删除，`

  注释本身说「已删除」——路由确实摘了，文件却还在，名不副实。
- 现役模板管理页面是 `pages/account/src/template/`（`TemplateView.vue` + `RePrinter.vue` 等，路由 `pages/account/src/template/router/index.ts`），与本文件无关。
- 文件内坏味道（即使不删也不该保留）：L112-115 起成套 `mockTemplates`/`mockLogs`/`mockQuality`/`mockProviders`（接口失败回填 mock，违反 2026-11-24 用户定版的「禁止 mock」口径）；L545-567 用 `Math.random()` 造 30 天质量趋势；L234-236 `Promise.race` 2 秒超时竞态；L612 无保护 `JSON.parse`；L673 关键词每敲一字触发一次请求（无防抖）；L198-200 硬编码状态色 `#41CE65` 等；L443 `JSON.stringify(res)` 直接进 toast。

## 2. 改动方案

1. 删除前最后一次引用复核（防他会话新引用）：

   ```bash
   # 在 vue-support-parent-starter 仓根
   grep -rn "TemplateManageView" --include="*.ts" --include="*.vue" --include="*.tsx" apps packages pages
   ```

   预期仅 `pages/monitor/src/routes.ts:94`（注释）。
2. 确认该文件当前无未提交的他人在途改动：`git status --porcelain -- pages/monitor/src/views/TemplateManageView.vue` 为空才删；非空则停下询问。
3. `git rm pages/monitor/src/views/TemplateManageView.vue`（保留 git 历史，可随时找回）。
4. `routes.ts` L94 注释：注释说「已删除」，删除后语义完全成立，**可不改**；若想消除文件名误导，可把括号内文件名一并删去（一行内微调，属于注释文本修改，允许）。二选一，默认不改。
5. 检查 `pages/monitor` 包出口（`package.json` exports / `src/index.ts`）确认未导出该视图（引用扫描已覆盖，正常无）。

## 3. 涉及文件

| 文件 | 改动 |
|---|---|
| `pages/monitor/src/views/TemplateManageView.vue` | 删除 |
| `pages/monitor/src/routes.ts` | 可选：注释微调（仅注释文本） |

## 4. 验收口径

1. 引用扫描输出：全仓 `TemplateManageView` 命中 = 0（或仅剩已更新的注释行）。
2. 包级类型检查通过：在 `apps/vue-support-monitor-starter` 跑 vue-tsc（包级口径，注意借宿主壳跑、勿直读大包源码的既有约定），EXIT=0。
3. dev 启动冒烟：vite 起后打开 monitor 首页与模板管理页（`/template/*`，account 侧）均正常，console 无模块解析错误（证明没有隐藏 import 断链）。
4. `git log --oneline -1` 确认提交仅含上述 pathspec，无他会话文件混入。

## 5. 风险与回滚

- 风险：极低——文件已不在路由，无运行时引用。
- 回滚：`git revert` 该提交或 `git checkout HEAD~1 -- <path>` 恢复文件。

---

## 实施记录（2026-11-24）

- **提交**：`b665e314b` `chore(monitor): 移除死代码 TemplateManageView.vue`；`git show --stat HEAD` = 1 file changed, 1218 deletions，仅含目标 pathspec，无他会话文件混入。删除前 `git status --porcelain -- pages/monitor/src/views/` 为空，确认目标文件无他会话在途改动。

### 偏差说明

1. 计划写「1090 行」，实际删除 **1218 行**（以 `git show --stat` 为准）。
2. 引用扫描除计划预期的 `pages/monitor/src/routes.ts:94` 注释外，另发现 `pages/monitor/src/views/TEMPLATE_MANAGE_PLAN.md`（.md 文档，不在计划扫描的 ts/vue/tsx include 内，也不在「涉及文件」清单）仍引用该文件名。按「只提交/删除涉及文件」原则**保留未删**，仅在此登记；后续可另行清理。
3. `routes.ts` L94 注释按计划默认「不改」（注释语义在删除后完全成立）。

### 验收逐条结论

1. **引用扫描** ✅ 删除前 grep（apps/packages/pages，*.ts/*.vue/*.tsx）仅 `routes.ts:94` 一条注释；删除后 `git grep TemplateManageView -- apps packages pages` 命中 2 处 = routes.ts:94 注释 + TEMPLATE_MANAGE_PLAN.md 文档，**代码引用 = 0**。
2. **包级 vue-tsc** ⚠️（按「零新增错误」口径通过，既有错误如实记录）`apps/vue-support-monitor-starter/tsconfig.json`，vue-tsc 2.2.12 + TS 5.9.3，`--max-old-space-size=6144 --noEmit` → EXIT=2，唯一错误：`pages/datasource/src/views/ScDataSourceView.vue(3878,21) TS2322`（ReSwitch v-model `number|null|undefined` 不兼容 `string|number|boolean|undefined`）。该文件工作区与 HEAD 无 diff（`git status`/`git diff` 均空）→ 属**既有提交内错误**；且被删文件零引用、不进入类型程序，本删除不可能新增/消除任何类型错误（日志中无任何 TemplateManageView / pages/monitor 相关错误，`HAS_TMV=False`）。过程备注：前两次运行无效——默认 4GB 堆 V8 OOM（EXIT=134）、一次后台进程异常退出（EXIT=-1、日志为空），第三次 6GB 堆前台运行取得上述有效结果。
3. **dev 冒烟** ⚠️（模块链路全过；登录后实点因后端下线未实测）8848 共享 vite（在线，未重启未抢占）：
   - 应用壳 + 登录页正常渲染，console **无任何模块解析错误**（错误仅 502/hiprint 本地打印 websocket，均为环境项）；
   - vite 模块变换：`pages/monitor/src/routes.ts`=200、`pages/monitor/src/index.ts`=200、现役模板页 `pages/account/src/template/views/TemplateView.vue`=200、被删 `TemplateManageView.vue`=**404**；
   - 浏览器内动态 `import()` 实测：TemplateView.vue（整条懒加载依赖图）与 monitor routes.ts 均加载成功；
   - 登录后实点 `/template/*` 未完成：`POST /v2/user/login` → 502；诊断 `ping 172.16.9.194` 通、`18170`=403（system-api 在监听）、`8082`=000（monitor 后端未监听）→ 194 monitor 后端当前下线，属环境问题，与本次删除无关；按红线未擅自拉起后端。
4. **提交纯净性** ✅ `git log --oneline -1` = `b665e314b`，`git show --stat HEAD` 仅 1 文件删除。

### 编码

本次未改写任何保留文件内容（仅 git rm 删除 + 计划文件追记本节）；新增文本均为 UTF-8 无 BOM。
