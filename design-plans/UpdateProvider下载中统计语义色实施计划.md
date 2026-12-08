# UpdateProvider 下载中统计语义色实施计划

> 历史设计计划：目标应用 `apps/vue-support-update-starter` 已整体退役，本文中的
> `SoftwareCatalog.vue` / `common.css` / 构建命令路径均为当时的历史记录，现已不存在，
> 不作为当前代码索引。软件资源维护已迁移到 `@pages/software`（后端
> `spring-api-support-common-software-starter`），统计与语义色口径以新模块为准。
> 保留本文仅作历史证据，不据此修改当前实现。

Written against: `7c339ffb114247fac008b71e0decf148bc3fb8a8`

## Evidence chain

- Surface: UpdateProvider 软件目录 `/software`，顶部统计条的「下载中」指标。
- Problem: `SoftwareCatalog.vue` 将「下载中」指标标记为 `is-err`，因此 `common.css` 把它的数值渲染成错误红色；相邻的「可更新」运行态指标使用 `is-run`。
- Design evidence: `src/styles/common.css` 第 54–64 行将 `is-run / is-ok / is-err` 明确映射为「运行中 / 成功 / 失败」语义，并分别使用 `--brand-500 / --status-success / --status-error`。`SoftwareCatalog.vue` 第 21–27 行把仍在进行的下载与失败数分配为同一错误语义。
- Owner: `apps/vue-support-update-starter/src/components/SoftwareCatalog.vue` 拥有统计指标状态；`apps/vue-support-update-starter/src/styles/common.css` 拥有语义色映射。
- Scope and affected surfaces: `SoftwareList.vue` 使用该目录组件；只改软件下载中的统计数值颜色，不改动态库页、任务列表、计数口径或下载行为。
- Uncertainty: 源码能证明当前类名到语义令牌的映射；没有本计划阶段的浏览器渲染证据。计划实施后的明暗主题呈现需按验证项确认。

## Design decision

让「下载中」统计使用现有运行态语义，而不是错误语义。这样进行中的工作与失败计数在视觉状态上区分，同时延续同一统计条中「可更新」的运行态颜色，不新增颜色或组件。

## Reuse

- 复用现有 `is-run` 类和 `--brand-500` 语义色；无需新令牌。
- Exemplar: 同一统计条中的「可更新」指标（`SoftwareCatalog.vue` 第 13–16 行）；状态映射由 `src/styles/common.css` 第 54–64 行定义。

## Changes

1. `apps/vue-support-update-starter/src/components/SoftwareCatalog.vue`
   - Change: 将「下载中」统计容器的状态类由 `is-err` 改为 `is-run`。
   - Preserve: 指标值继续来自 `activeDownloadCount()`；失败计数仍保留 `is-err`；不改状态数据、接口、文案和下载流程。
   - Verify: 下载中数值与「可更新」使用运行态颜色；失败计数仍使用错误色；计数变化仍由真实任务状态驱动。

## Scope

- Inherit: 不影响共享样式或其他页面；只作用于使用该统计条的 `/software` 目录。
- Verify: 软件目录加载后、存在真实运行中下载时的统计条；若无法取得授权的真实运行任务，仅验证静态 class/token 映射并明确标记未完成运行态验证。
- Exclude: 不调整 KPI 排列、颜色令牌、动态库页、Jobs 失败计数、文案、下载任务生命周期或其他视觉元素。
- Rollback: 将该指标容器的 `is-run` 恢复为原 `is-err` 即可，不涉及数据迁移或其他文件。
- Implementation boundary: 仅改上述目标文件；不启动/探测服务或浏览器，不伪造任务或数据，不提交、不推送。

## Validation

- Product: 在 `/software` 确认运行中的下载仍显示真实计数，且失败数不受影响。
- Interface: 明暗主题下检查顶部统计条；桌面与窄屏确认数字和标签保持可读、不溢出。若没有真实活动任务，勿造模拟数据冒充运行态验收。
- System: 确认仅使用已有 `.up-stat.is-run .up-stat-value` 规则和 `--brand-500`；失败指标仍匹配 `.up-stat.is-err` / `--status-error`。
- Repository: `pnpm --dir apps/vue-support-update-starter build` → expected exit 0。

## Stop conditions

- 若运行态 CSS 规则、运行/失败状态含义或统计归属在实施时与本证据不一致，停止并重新审查，不新增专属颜色。
- 若验证需要启动服务、访问浏览器或改动下载任务数据，先取得用户授权；没有授权则只做静态验证并报告限制。

## Design documentation

- After acceptance and validation: none; reuse the existing semantic state classes and Koi token contract.
