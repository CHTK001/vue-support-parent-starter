<!--
  临时验收页：字段历史字段数配额（最久未用淘汰）验证。
  验完即删，不登记进任何菜单。
-->
<template>
  <div class="fhlab" data-zone="quota">
    <h3>字段历史配额</h3>
  </div>
</template>

<script setup lang="ts">
import {
  clearFieldHistory,
  loadFieldHistory,
  rememberFieldHistory,
  MAX_FIELD_HISTORY_FIELDS,
  MAX_FIELD_HISTORY_LIMIT,
} from "@repo/utils";

/* 暴露给探针，让断言跑在真实 storage/config 链路上（不走 Node 替身） */
(globalThis as unknown as Record<string, unknown>).__fh = {
  remember: rememberFieldHistory,
  load: loadFieldHistory,
  clear: clearFieldHistory,
  maxFields: MAX_FIELD_HISTORY_FIELDS,
  maxLimit: MAX_FIELD_HISTORY_LIMIT,
};
</script>

<style scoped>
.fhlab {
  padding: 24px;
}
</style>
