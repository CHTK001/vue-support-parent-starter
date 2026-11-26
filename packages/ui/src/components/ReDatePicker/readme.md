# ReDatePicker 日期选择器

封装 Element Plus DatePicker，支持单日期、时间与日期范围；与 ReInput、ReSelect 共用控件高度：small 28px、default 36px、large 44px。独立引入和共享 `re-inputs.css` 两种场景都使用相同尺寸。聚焦不追加光环，表单错误反馈保留。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import ReDatePicker from '@repo/ui/components/ReDatePicker/ReDatePicker.vue'
const date = ref('')
const range = ref<string[] | null>(null)
</script>
<template>
  <ReDatePicker v-model="date" placeholder="选择日期" value-format="YYYY-MM-DD" clearable />
  <ReDatePicker v-model="range" type="daterange" start-placeholder="开始日期"
    end-placeholder="结束日期" value-format="YYYY-MM-DD" size="small" clearable />
</template>
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `modelValue` | null | 选中值；范围使用数组 |
| `type` | Element Plus 默认 | date、datetime、daterange、datetimerange、year、month、dates、week、monthrange |
| `size` | 跟随配置 | small / default / large |
| `placeholder` | 无 | 单日期提示 |
| `startPlaceholder/endPlaceholder` | 无 | 范围日期起止提示 |
| `format/valueFormat` | Element Plus 默认 | 展示格式 / 绑定值格式 |
| `clearable/disabled/readonly` | false | 清空、禁用、只读 |
| `rangeSeparator` | Element Plus 默认 | 范围分隔符 |
| `disabledDate/shortcuts` | 无 | 禁选日期函数 / 快捷项 |

其它属性和监听透传 Element Plus。实例暴露 `focus()`、`blur()`、`handleOpen()`、`handleClose()`。

```text
small    [输入框 28] [下拉 28] [日期 28] [开始 — 结束 28]
default  [输入框 36] [下拉 36] [日期 36] [开始 — 结束 36]
large    [输入框 44] [下拉 44] [日期 44] [开始 — 结束 44]
```

实际效果与交互参见模板应用 `/template/style` 的三档控件对照，不保留效果图片。
