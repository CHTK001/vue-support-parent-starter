<!-- 占位：源文件在同步提交中丢失（git 历史从未记录），仅用于让开发构建通过；验收后请用真实实现替换。 -->
<template>
  <span class="thinking-line-placeholder" aria-hidden="true" style="display: none" />
</template>

<script setup lang="ts">
defineProps<{ activeText?: string; done?: boolean }>()
</script>
