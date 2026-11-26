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
| `layout` | `default` / `modern` / `card` / `table` / `square` 等 |
| `type` / `size` | 尺寸档位：`mini` / `small` / `default` / `large`，保留原高度 |
| `multiple` / `filterable` / `clearable` | 多选、搜索与清空 |
| `disabled` / `loading` | 禁用与远程加载提示 |

标准和 Modern 的 Element 选择器使用单层描边，统一 12px 圆角，小号/mini 为 8px；
聚焦时保持普通边框，不追加主色描边或光环；错误校验反馈保留。Modern 样式匹配当前 Element 的 `.el-select__wrapper`。
选项、插槽、远程加载与键盘行为保持原实现。实时效果在模板项目 `/template/style`。
## 尺寸对齐

默认下拉与 Modern 布局使用 small 28px、default 36px、large 44px，与 ReInput 和 ReDatePicker 一致；多选内容可继续换行增高。card / square 使用各自布局，保持原有交互。可在模板 `/template/style` 查看三档并排的真实控件。
