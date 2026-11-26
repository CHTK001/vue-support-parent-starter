# ReDialog

标准、Modern 和 Koi 弹窗共用圆角、标题层次和底栏样式。颜色与阴影引用系统 koi 令牌。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import ReDialog from '@repo/ui/re-dialog'
const open = ref(false)
const saving = ref(false)
const props = defineProps<{ submit: () => Promise<void> }>()
async function save() {
  saving.value = true
  try { await props.submit(); open.value = false }
  finally { saving.value = false }
}
</script>
<template>
  <!-- Koi 宿主使用 loading / confirm；默认主题使用 confirm-loading / ok。 -->
  <ReDialog v-model="open" title="编辑信息" :footer-hidden="false"
    :loading="saving" @confirm="save">
    <slot />
  </ReDialog>
</template>
```

| 参数 | 用途 |
| --- | --- |
| `v-model` / `title` / `width` | 显隐、标题和宽度 |
| `layout` | 默认实现支持 `el` / `modern`；Koi 宿主通过主题装配选择 Koi 窗口壳 |
| `loading` / `confirmLoading` | Koi / 默认主题的提交态，确认按钮旋转且禁用；底栏显示移动进度线 |
| `footerHidden` | `false` 显示内置操作，`true` 隐藏底栏；未传只展示业务 footer 插槽 |
| `compact` / `headless` | 紧凑密度 / 无标题栏 |
| `draggable` / `fullscreen` | 拖动与全屏；Koi 另支持最小化、`resizable` 八向缩放 |
| `closeOnClickModal` / `closeOnPressEscape` | 遮罩和 Esc 关闭行为 |

默认与 Koi 支持业务 `header`、`footer` 插槽；Modern 支持 `header-actions` 和 `footer`。
插槽能力、事件与窗口行为保持各布局原契约，完整参数以对应 `.vue` 为准。
上例适用于 Koi 主题；默认主题改用 `:confirm-loading="saving" @ok="save"`，不要同时监听两个确认事件提交。

默认和 Koi 正文留白可用 `--el-dialog-body-padding` 覆盖；嵌入已有内边距的内容时设为 `0`。
不需要给正文再套一层 padding。`prefers-reduced-motion: reduce` 下停止循环进度动画。

实时效果在模板项目 `/template/style`，无需保存图片：标题区 → 正文表单 → 浅底操作区。
