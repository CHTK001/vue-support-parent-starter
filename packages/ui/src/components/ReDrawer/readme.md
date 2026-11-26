# ReDrawer

标准 / Koi 抽屉统一标题、圆角与浅底操作区，正文在可用区域内滚动，操作区保持可见。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import ReDrawer from '@repo/ui/re-drawer'
const open = ref(false)
const saving = ref(false)
const emit = defineEmits<{ confirm: [] }>()
</script>
<template>
  <ReDrawer v-model="open" title="编辑信息" size="500px"
    :footer-hidden="false" :loading="saving" :confirm-loading="saving"
    @confirm="emit('confirm')">
    <slot />
  </ReDrawer>
</template>
```

| 参数 | 用途 |
| --- | --- |
| `v-model` / `title` / `size` | 显隐、标题与抽屉尺寸 |
| `direction` | `rtl` / `ltr` / `ttb` / `btt`；四个方向保留对应入场效果和边缘圆角 |
| `loading` | 提交加载态，两种主题均支持；标准主题也支持 `confirmLoading` |
| `footerHidden` | `true` 隐藏底栏，`false` 显示内置操作；标准主题未传只显示业务 footer |
| `closeOnClickModal` / `destroyOnClose` | 遮罩关闭与销毁策略 |
| `closeConfirm` | Koi 关闭二次确认 |
| `showMinimize` / `showFullscreen` / `closeOnly` | Koi 窗口操作；显隐沿用窗口壳原契约 |

事件：`confirm`、`cancel`；标准主题确认还会发 `ok`。取消按钮关闭抽屉。
两种主题保留默认内容与 `footer` 插槽，Koi 兼容 `content` 插槽。
底栏的 `loading` 触发按钮旋转和移动进度线；减少动画偏好下保留静态提示。

实时效果：模板项目 `/template/style`，提供标准/Koi 两种布局、提交动画、最小化与全屏操作。
