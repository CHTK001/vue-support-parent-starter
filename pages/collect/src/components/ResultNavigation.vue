<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import ReTabs from "@repo/ui/re-tabs";

const route = useRoute();
const router = useRouter();
const tabs = [
  { name: "/collect/record", label: "结果明细", icon: "Files" },
  { name: "/collect/search", label: "全文检索", icon: "Search" },
];
function navigate(path: string): void {
  // 保留当前采集器与运行范围，切换查询方式无需重新选择。
  const { flowId, taskId } = route.query;
  void router.push({ path, query: { flowId, taskId } });
}
</script>

<template>
  <ReTabs :model-value="route.path" :tabs="tabs" header-only :closable="false" aria-label="采集结果查询方式" @update:model-value="navigate" />
</template>

<style scoped>
.re-tabs { flex: none; }
</style>
