<!-- 占位：源文件在同步提交中丢失（git 历史从未记录），仅用于让开发构建通过；验收后请用真实实现替换。 -->
<template>
  <div v-if="false" class="agent-plan-stepper-placeholder" aria-hidden="true" />
</template>

<script setup lang="ts">
defineProps<{ items?: unknown[]; title?: string }>()
</script>
