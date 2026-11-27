<script setup lang="ts">
import { useRoute, useRouter } from "vue-router";
import ReTabs from "@repo/ui/re-tabs";
import { resolveHostPath } from "../utils/hostPath";

const route = useRoute();
const router = useRouter();
const tabs = [
  { name: "/collect/job", label: "作业管理", icon: "Clock" },
  { name: "/collect/job-overview", label: "调度监控", icon: "DataAnalysis" },
  { name: "/collect/job-log", label: "派发日志", icon: "Tickets" },
  { name: "/collect/dashboard", label: "平台概览", icon: "Odometer" },
];
function navigate(path: string): void { void router.push(resolveHostPath(router, path)); }
</script>

<template>
  <ReTabs v-if="route.meta.collectWorkspace === 'operations'" :model-value="route.path" :tabs="tabs" header-only :closable="false" aria-label="调度运维功能" @update:model-value="navigate" />
</template>

<style scoped>
.re-tabs { flex: none; }
</style>
