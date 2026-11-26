# ReInput

```vue
<script setup lang="ts">
import { ref } from 'vue'
import ReInput from '@repo/ui/re-input'
const name = ref('')
</script>
<template>
  <ReInput v-model="name" placeholder="输入名称" clearable aria-label="名称" />
</template>
```

| 参数 | 用途 |
| --- | --- |
| `v-model` | 输入值 |
| `layout` | `el`（默认）/ `modern` |
| `size` | `small` / `default` / `large`，保留原尺寸档位 |
| `type` / `rows` | 文本、密码、多行等输入方式 |
| `clearable` / `showPassword` | 清空与密码显示 |
| `disabled` / `readonly` | 禁用、只读 |
| `status` | `success` / `warning` / `error`，保留校验配色 |
| `focusRight` | 打开专注编辑弹层 |

默认与 Modern 使用相同圆角：普通 12px，小号 8px，值来自 koi 令牌；默认布局可用
`--re-input-radius` 显式覆盖。多行输入遵循相同圆角。事件和 Element 属性透传保持原实现。
实时效果在模板项目 `/template/style`，包括双向同步的默认 / Modern 输入。
聚焦保持普通边框，不额外绘制主色描边、outline 或光环；错误、警告与成功校验反馈保留。
## 尺寸对齐

普通输入与 Modern 布局都使用 small 28px、default 36px、large 44px，与 ReSelect 和 ReDatePicker 一致。`textarea` 仍按内容和 rows 自适应。可在模板 `/template/style` 查看三档并排的真实控件。
