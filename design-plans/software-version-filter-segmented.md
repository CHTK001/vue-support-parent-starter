# 版本弹窗筛选改用 ReSegmented

Written against: 972c87ae4（`vue-support-parent-starter`，2026-12-18）

## Evidence chain

- Surface: `apps/vue-support-monitor-starter` → `#/software/catalog` → 卡片「查看版本」打开的版本弹窗（`ReDialog`）头部筛选段
- Problem: 该处用**裸 Element Plus `<el-segmented>`**，而同包其余分段选择全部走 `@repo/ui` 的 `ReSegmented`
- Design evidence: `AGENTS.md` §十五「交互元素必须用组件：按钮、标签、开关、分段选择、弹窗、抽屉统一使用 `@repo/ui` 的 Re* 组件，禁止用裸 `<button>` / `<span>` 仿造」；对照范例：`pages/software/src/views/SoftwareProvidersView.vue:384`（分类分段）、`SoftwareSettingsView.vue:347`（布尔开关）、`SoftwareSettingsView.vue:385/392`（目录弹窗递归/启用）
- Owner: `pages/software/src/views/SoftwareCatalogView.vue:565`
- Scope and affected surfaces: 仅版本弹窗的「全部 / 已下载 / 未下载」分段（`versionFilter`）；不影响卡片、表格、其它弹窗
- Uncertainty: none（`ReSegmented` 的 props 是 ElSegmented 的超集，`v-model` + `options` + `size="small"` 可直接透传）

## Design decision

把该分段替换为 `ReSegmented`：`v-model="versionFilter"`、`options` 保持现有三档（值 `'' | 'downloaded' | 'pending'`）、`size="small"`。保持 `versionFilter` 的语义与 `visibleVersions` 的过滤逻辑不变，只换控件归属，使本模块分段选择统一走 Re* 组件。

## Reuse

- `ReSegmented`（`packages/ui/src/components/ReSegmented`，子路径 `@repo/ui/re-segmented`；props 继承 ElSegmented：`modelValue` / `options` / `size`）
- Exemplar: `pages/software/src/views/SoftwareProvidersView.vue:384`（`<ReSegmented :model-value="category" :options="categoryOptions" @update:model-value="onCategoryChange" />`）

## Changes

1. `pages/software/src/views/SoftwareCatalogView.vue`
   - Change: 第 17 行附近新增 `import ReSegmented from "@repo/ui/re-segmented";`；第 565 行由
     `<el-segmented v-model="versionFilter" :options="[{ label: '全部', value: '' }, { label: '已下载', value: 'downloaded' }, { label: '未下载', value: 'pending' }]" size="small" />`
     改为
     `<ReSegmented v-model="versionFilter" :options="[{ label: '全部', value: '' }, { label: '已下载', value: 'downloaded' }, { label: '未下载', value: 'pending' }]" size="small" />`
   - Preserve: 三档文案与取值、`versionFilter` 默认 `''`、`visibleVersionRows` 的过滤分支、弹窗头 `.sw-versions-head` 布局（分段与「共 N 个版本，已选 M 个」同行）
   - Verify: 模板中不再出现 `<el-segmented`；`versionFilter` 变化仍重算 `visibleVersionRows`

## Scope

- Inherit: 版本弹窗筛选段
- Verify: 软件管理主列表的工具条与搜索区（未使用分段）、提供商/配置管理页的分段（应保持现状）、明暗主题
- Exclude: `packages/ui`（不改组件）、其它应用的 el-segmented 用法

## Validation

- Product: 打开任一软件的版本弹窗 → 点「已下载」「未下载」「全部」，列表行数与 `versions.length` 过滤结果一致；「已选 N 个」在切换后归零（选择不跨筛选保留，现有行为）
- Interface: 1440×900 与 1600×1000 下弹窗头不换行；暗色主题下选中态对比正常；无版本（空态）时只显示空态文案
- System: `rg "<el-segmented" pages/software/src` → 0 命中；`rg "ReSegmented" pages/software/src` → 至少 4 处（catalog 1 + providers 1 + settings 2）
- Repository: `cd D:\ch\project\vue-support-parent-starter\apps\vue-support-monitor-starter; npx vite build` → `built in …`

## Stop conditions

- Stop if `ReSegmented` 的 `v-model` 与现有 `versionFilter` 类型（`ref<string>`）在 vue-tsc 下报类型冲突——此时改用 `:model-value` + `@update:model-value="(v) => (versionFilter = String(v))"`，不要放宽为 `any`
- Stop if 版本弹窗头因 Re* 包装层多出外边距导致换行——先确认是否 `ReSegmented` 自带 padding 与页面 `.sw-versions-head` 叠加，再决定去组件还是去页面边距

## Design documentation

- After acceptance and validation: 在 `pages/software/docs/MODULE.md` §7 补一行「分段选择一律 `ReSegmented`，本包不允许 `<el-segmented>`」；`AGENTS.md` 不新增条目（§十五 已覆盖）
