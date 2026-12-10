# ReDialog

公共入口默认加载 Koi 窗口壳；标准 / Modern 实现保留给直接导入的样式对照页。三者共用圆角、标题层次和底栏样式，颜色与阴影引用系统 koi 令牌。

> `embedded` 只在公共入口（Koi 主题）实现；`packages/ui/src/components/ReDialog/ReDialog.vue`（default / modern 对照页）与 `layouts/Modern.vue` 不支持 `embedded`。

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
  <!-- 公共入口（default / koi）使用 loading / confirm；直接导入旧版 ReDialog.vue 时使用 confirm-loading / ok。 -->
  <ReDialog v-model="open" title="编辑信息" :footer-hidden="false"
    :loading="saving" @confirm="save">
    <slot />
  </ReDialog>
</template>
```

```vue
<!-- 内嵌渲染：把预览组件直接放进面板 / 分栏，不进浮层 -->
<ReDialog embedded title="文件预览" :footer-hidden="true">
  <FileViewer :src="url" />
</ReDialog>
```

| 参数 | 用途 |
| --- | --- |
| `v-model` / `title` / `width` | 显隐、标题和宽度 |
| `layout` | 公共入口固定为 Koi 窗口壳；`el` / `modern` 仅旧版 default 实现（直接导入）支持 |
| `headerSize` | `normal`（默认，原尺寸）/ `small`（紧凑标题栏）/ `mini`（最小）；只影响标题栏，不动正文与底栏 |
| `showHeaderDivider` / `showBodyDivider` | 是否显示标题栏/正文边界线，默认 `true`；可分别关闭 |
| `footerSize` | `mini` / `small`（默认）/ `normal` / `large`，统一控制页脚留白和高度 |
| `loading` / `confirmLoading` | 公共入口（Koi）用 `loading`；直接导入旧版实现时还支持 `confirmLoading`。确认按钮旋转且禁用 |
| `footerHidden` | `false` 显示内置操作，`true` 隐藏底栏；未传只展示业务 footer 插槽 |
| `compact` / `headless` | 紧凑密度 / 无标题栏 |
| `embedded` | 内嵌渲染：不加遮罩、不 teleport、不浮动定位，直接把标题 / 正文 / 底栏渲染在页面容器里（常驻渲染，不受 `v-model` 控制，显隐用 `v-if`）；不参与拖拽、最小化、最大化、全屏与缩放 |
| `draggable` / `fullscreen` | 拖动与全屏；Koi 另支持最小化、最大化、`resizable` 八向缩放 |
| `showMaximize` / `maximize` | Koi 最大化：视口内缩 16px 的浮动窗口，与全屏互斥；默认关闭 |
| `windowStorageKey` | Koi 窗口几何持久化键：拖拽/缩放后的 left/top/width/height 落 `localStorage`，重开按记忆位置显示 |
| `windowFront` | Koi 多实例置顶：打开与点击时抬到页面所有浮层之上；不开启仍由 Element Plus 分配层级 |
| `closeOnClickModal` / `closeOnPressEscape` | 遮罩和 Esc 关闭行为 |

公共入口（Koi）支持业务 `header`、`header-actions`、`footer` 插槽；旧版 default / Modern 保留各自插槽契约。
插槽能力、事件与窗口行为保持各布局原契约，完整参数以对应 `.vue` 为准。
上例适用于公共入口与 Koi 主题；只有直接导入旧版 `ReDialog.vue` 时才改用 `:confirm-loading="saving" @ok="save"`，不要同时监听两个确认事件提交。

默认和 Koi 正文留白可用 `--el-dialog-body-padding` 覆盖；嵌入已有内边距的内容时设为 `0`。
不需要给正文再套一层 padding。`prefers-reduced-motion: reduce` 下停止循环进度动画。

实时效果在模板项目 `/template/style`，无需保存图片：标题区 → 正文表单 → 浅底操作区。
