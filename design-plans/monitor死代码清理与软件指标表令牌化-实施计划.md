# 实施计划：monitor 死代码清理（N1）与软件指标表令牌化（N2）

> 来源：《监控前端UI与功能增强机会清单.md》第二批 N1/N2，用户已立项（2026-11-24）。
> 两项互不相关，合并一份计划由单个会话一次完成。涉及文件与其它在途会话零重叠。

## N1：删除 monitor 包内两份零引用死代码（合计 245 行）

### 现状证据（已核实）

- `pages/monitor/src/views/ScTerminalSnippetManager.vue`（111 行）与 `pages/monitor/src/views/snippets/ReTerminalSnippetManager.vue`（134 行）在全仓**零引用**：
  - 全仓 grep `ScTerminalSnippetManager|ReTerminalSnippetManager` 仅命中 `pages/server/*`（**异包同名文件**，真身挂在 server 路由 `pages/server/src/routes/index.ts` L55/L199 与 `pages/server/src/views/AssetsView.vue` L38）及文档《前端验收报告.md》；
  - `pages/monitor/src` 无 `import.meta.glob`、无 `from '.../snippets'` 动态引用（已 grep 核实）；
  - `pages/monitor/src/install.ts` 无 Snippet 导出。
- 两份文件还是本地 `ref` 演示实现：数据不落 API、无持久化、删除无确认框（`ReTerminalSnippetManager.vue` L115-117 `handleDelete` 直接 filter）。
- `views/snippets/` 目录下仅此一个文件，删除后目录清空（git 不追踪空目录，工作区残留目录一并删除）。

### 改动

1. `git rm` 两个文件（先 `git ls-files -- <path>` 确认均为已跟踪文件）：
   - `pages/monitor/src/views/ScTerminalSnippetManager.vue`
   - `pages/monitor/src/views/snippets/ReTerminalSnippetManager.vue`
2. 删除清空后的 `pages/monitor/src/views/snippets/` 工作区目录。
3. **不要**动 `pages/server` 下的同名文件；**不要**顺手改《前端验收报告.md》里的历史记录。

## N2：SoftwareMetricTable 硬编码紫色 `#8b5cf6` 令牌化

### 现状证据（已核实）

- `pages/monitor/src/software/SoftwareMetricTable.vue`：
  - L552 `.sw-group__label.is-message { background: color-mix(in srgb, #8b5cf6 12%, transparent); color: #8b5cf6; }`
  - L766 `.sw-set__group-name.is-message { color: #8b5cf6; }`
  - 同组其它分组色全部走 `var(--el-color-*)` 语义变量（L549-554、L763-768），唯 is-message 硬编码。
- `packages/theme/src/styles/tokens.css` 的 `--metric-*` 家族已有「同值沿用协议色」的别名先例（L30-32：`--metric-cpu: var(--proto-ssh)` 等）；`--proto-vnc: #8b5cf6`（L73）。暗色主题块不覆写 `--metric-*`/`--proto-*`，别名一处定义明暗通用。

### 改动（3 处，每处 1~2 行）

1. `packages/theme/src/styles/tokens.css`：在 `:root`（亮色块）的 `--metric-*` 家族内（`--metric-db` 之后）新增：
   ```css
   /* 消息中间件（MQ）分组语义色；与 VNC 协议同值，沿用 --metric-* → --proto-* 别名先例 */
   --metric-message: var(--proto-vnc);
   ```
   （动手前先 read 该区域，确认插入点与缩进；不要动其它令牌。）
2. `SoftwareMetricTable.vue` L552 →
   `.sw-group__label.is-message { background: color-mix(in srgb, var(--metric-message) 12%, transparent); color: var(--metric-message); }`
3. `SoftwareMetricTable.vue` L766 →
   `.sw-set__group-name.is-message { color: var(--metric-message); }`

**禁止**顺手改 N3（`:key="index"`）——未立项，保持现状。

## 验证与交付

1. **引用归零**：`grep -rn "ScTerminalSnippetManager\|ReTerminalSnippetManager" pages/ packages/ apps/` → 仅剩 `pages/server/*` 与文档命中（monitor 侧为 0）。
2. **硬编码归零**：`grep -n "8b5cf6" pages/monitor/src/software/SoftwareMetricTable.vue` → 0 命中；`grep -n "metric-message" packages/theme/src/styles/tokens.css` → 1 处定义。
3. **类型检查**：monitor 包级 vue-tsc 零新增错误（对照基线；CSS 改动本不涉类型，防手滑）。
4. **编码**：三个改动文件（tokens.css、SoftwareMetricTable.vue；删除类操作不产生新文件）BOM=0、严格 UTF-8、U+FFFD=0。
5. **提交**：`git commit -F msg -- pages/monitor/src/views/ScTerminalSnippetManager.vue pages/monitor/src/views/snippets/ReTerminalSnippetManager.vue packages/theme/src/styles/tokens.css pages/monitor/src/software/SoftwareMetricTable.vue`；提交前后 `git show --stat HEAD` 核对无他会话文件混入。tokens.css 为共享文件，提交前 `git diff --stat -- <path>` 核对改动量仅自己一行 + 注释；若混有他人 hunk，按「备份 → checkout 基线 → 重放自己的改动 → 提交 → 复原」处理。
6. 完成后在计划末尾追加「## 实施记录」（改动摘要 + 各项证据）。

## 风险与回滚

- N1 删除零引用文件，运行时无影响；回滚 = `git revert` 该提交。
- N2 仅换色值来源（`#8b5cf6` → `var(--metric-message)` → `#8b5cf6`），渲染结果逐像素等价；明暗主题下行为一致。
- `git commit` 撞 `index.lock`（多会话并发）时等待重试，不要删锁。

## 实施红线

- 只能用 read/edit/write 改文件；UTF-8 无 BOM；禁 shell 批量替换；shell 只用 bash/pwsh 禁 cmd.exe。
- 删除文件用 `git rm`（保留历史），不用裸 `rm`。
