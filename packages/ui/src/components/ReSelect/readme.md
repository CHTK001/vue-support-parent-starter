# ReSelect

```vue
<script setup lang="ts">
import { ref } from 'vue'
import ReSelect from '@repo/ui/re-select'
const value = ref<string | number | (string | number)[] | null>('')
const props = defineProps<{ options: { label: string; value: string }[] }>()
</script>
<template>
  <ReSelect v-model="value" :options="props.options" clearable filterable aria-label="选择项目" />
</template>
```

| 参数 | 用途 |
| --- | --- |
| `v-model` | 单选值或多选值数组 |
| `options` / `data` | 静态选项；`data` 支持加载函数 |
| `loader` / `url` | 契约接口加载器或地址；远程缓存与重新加载沿用原实现 |
| `layout` | `default` / `modern` / `table` / `square`（`modern` 为唯一的富面板布局） |
| `type` / `size` | 尺寸档位：`mini` / `small` / `default` / `large`，保留原高度 |
| `multiple` / `filterable` / `clearable` | 多选、搜索与清空 |
| `fitInputWidth` | 下拉选项面板是否与输入框等宽，默认 `true`；传 `false` 时按选项内容自适应。等宽时选项文案超长会省略号截断，悬停显示完整 tooltip |
| `disabled` / `loading` | 禁用与远程加载提示 |
| `history` / `historyKey` / `historyLimit` / `historyLabel` | 「最近」历史（存 id）：`historyKey > name > id` 定位，无 key 不启用；与远程缓存 `cache` 是两套存储（历史存 id、缓存存选项列表），互不干扰 |

标准选择器（el/table）使用 1px `--el-border-color` 描边（与 ReInput / 原生 ElInput 同一枚中性边框）+ 12px 圆角（`--radius-lg`），不叠内高光与外投影；悬浮只把描边换成 `--el-border-color-hover`。
展开/聚焦一律保持静止态描边、**不追加 `--focus-ring` 光环**（3px 内环叠在 1px 边框上会被读成粗边框，且与相邻输入框不一致）；`modern` 触发栏保留自身的 1px 描边与极淡投影，只有键盘聚焦才给光环。禁用态转 `--bg-fill` + `--border-subtle`。
下拉浮层统一 16px 圆角（`--radius-xl`）+ `--shadow-overlay` + 6px 内边距，选项 40px 高、8px 圆角，悬停 `--bg-hover`，
选中项为 9% 品牌浅底 + `--brand-600` 文字。`modern` 触发栏默认 36px；单选且选项带 `description` 时回显两行（主标题 + 说明）并升到 44px。
颜色全部取 koi 令牌（`--bg-*` / `--border-*` / `--text-*` / `--brand-*`），`html.dark` 下自动切换，不写死 hex。
选项、插槽、远程加载与键盘行为保持原实现。实时效果在模板项目 `/template/style`。

## modern 搜索增强（#429 同口径）

`layout="modern"` 且 `filterable` 时，面板搜索框提供三件 #429 级能力：
- **Ctrl / ⌘ + K**：聚焦触发栏时按下即展开面板并把光标放进搜索框（mac 显示 `⌘K`，其余显示 `Ctrl K` 键位提示）。
- **关键词高亮**：搜索词命中选项 `label` 时以 `<mark>` 加粗 + 品牌色标亮，其余文本转义输出。
- **结果播报**：搜索非空时在搜索框下方以 `role="status"` 显示「N 条结果」或空结果文案（`emptyText` 可覆盖）。
行内右侧可传选项 `meta` 字段（如标题、大小），与标签同一行贴右显示，可配合 `description` 使用。

## 尺寸对齐

默认下拉与 Modern 布局使用 small 28px、default 36px、large 44px，与 ReInput 和 ReDatePicker 一致；多选内容可继续换行增高。
`modern` 布局按触发栏高度分档：small 40px、default 52px、large 56px、mini 32px —— 52px 是双行回显（主标题 14px/650 + 说明 11.5px）的基准，与 #430 的卡片式选择器一致；多选标签可换行增高。
可在模板 `/template/style` 查看三档并排的真实控件。
