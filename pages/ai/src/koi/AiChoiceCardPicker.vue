<!-- 占位：源文件在同步提交中丢失（git 历史从未记录），仅用于让开发构建通过；验收后请用真实实现替换。 -->
<template>
  <span v-if="false" class="ai-choice-card-picker-placeholder" aria-hidden="true" />
</template>

<script lang="ts">
export interface AiChoiceCardOption {
  id?: string
  label?: string
  [key: string]: unknown
}

export default {}
</script>
