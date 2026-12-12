<!--
  ReErrorState 示例（空态） — 所有参数均已填入示例数据
  说明：ReEmptyState 已并入 ReErrorState（type="empty"），本示例即新口径。
-->
<template>
  <ReErrorState
    type="empty"
    title="示例标题"
    description="这是一条示例描述"
    size="compact"
  >
    <template #icon>
      <ReIcon name="Check" :size="0" />
    </template>
  </ReErrorState>
</template>

<script setup lang="ts">
import ReErrorState from '@repo/ui/re-error-state';
import ReIcon from '@repo/ui/re-icon';
</script>
