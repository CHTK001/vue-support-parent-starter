# ReLoading

```vue
<script setup lang="ts">
import ReLoading from '@repo/ui/re-loading'
defineProps<{ loading: boolean }>()
</script>
<template>
  <ReLoading :loading="loading" text="正在准备数据"><slot /></ReLoading>
</template>
```

`loading` 控制全屏加载显隐，`text` 提供状态文案；两种主题均保留业务子内容。
Koi 使用轻量旋转环与状态面板，不依赖图片或 SVG 模糊滤镜；明暗跟随 koi 令牌。
系统设置减少动画时旋转停止，状态文案保留。默认主题继续使用 Element Loading。
实时效果在模板项目 `/template/style` 的「查看加载动画」。
