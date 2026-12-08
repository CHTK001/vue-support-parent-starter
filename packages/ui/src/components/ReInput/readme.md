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
| `autoTextarea` | 粘贴多行内容时自动切成多行文本域，默认开启；`password` / `number` / `date` 等非自由文本类型不参与 |
| `clearable` / `showPassword` | 清空与密码显示 |
| `disabled` / `readonly` | 禁用、只读 |
| `status` | `success` / `warning` / `error`，保留校验配色 |
| `prefixIcon` / `suffixIcon` | Element Plus 图标名（ElInput 解析） |
| `prefixIconComponent` / `suffixIconComponent` | Vue 图标组件，优先级高于图标名，el / modern 两种布局都生效 |
| `prefixIconLabel` / `suffixIconLabel` | 组件式图标的无障碍说明，默认「前缀图标」/「后缀图标」 |
| `focusRight` | 打开专注编辑弹层 |

默认与 Modern 使用相同圆角：普通 12px，小号 8px，值来自 koi 令牌；默认布局可用
`--re-input-radius` 显式覆盖。多行输入遵循相同圆角。
实时效果在模板项目 `/template/style`，包括双向同步的默认 / Modern 输入。
聚焦保持普通边框，不额外绘制主色描边、outline 或光环；错误、警告与成功校验反馈保留。

## 属性透传

`name`、`autocomplete`、`inputmode`、`data-*`、`aria-*` 以及原生监听等额外属性会落到真实控件
（`input` / `textarea`），不只停在组件外层容器上；表单 `for` 关联、`v-model`、`input` / `change` / `clear`
事件与原有 Element 属性透传行为不变。两层（`ReInput` 与 Modern 布局）都设 `inheritAttrs: false`
并显式转发，避免同一次原生监听被根节点与内层控件各触发一次。

## 自动多行（autoTextarea）

粘贴内容含换行时，组件拦截粘贴事件、在光标处手动插入文本，并切换为多行文本域；单行 `input`
本身会丢弃换行，因此必须自行插入。切换后**保持多行**，值再次变回单行也不会退回 `input`；
挂载时 `v-model` 已含换行同样直接进入多行。`rows` / `autosize`、`showWordLimit` / `maxlength`、
`clearable`、`disabled` / `readonly`、`status` 在多行下照常生效。

多行模式下 `trim` 在失焦（`change`）时统一执行一次，而不是逐字符裁剪，以保证文本域里的换行不被吞掉；
单行模式仍是输入即裁剪。`autoTextarea` 可显式传 `false` 关闭自动切换。

## 尺寸对齐

普通输入与 Modern 布局都使用 small 28px、default 36px、large 44px，与 ReSelect 和 ReDatePicker 一致。`textarea` 仍按内容和 rows 自适应。可在模板 `/template/style` 查看三档并排的真实控件。
