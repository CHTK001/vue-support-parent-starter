<!-- 宿主只组合三个模块已有页面；连接、节点与插件仍调用各自模块的公开接口。 -->
<script setup lang="ts">
import { computed, defineAsyncComponent } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReTabs from "@repo/ui/re-tabs";
import { resourceTabs } from "../navigation";

defineOptions({ name: "CollectResources" });
const route = useRoute();
const router = useRouter();
const pages = {
  datasource: defineAsyncComponent(() => import("../../../../pages/datasource/src/views/ScDataSourceView.vue")),
  nodes: defineAsyncComponent(() => import("../../../../pages/job/src/views/RemoteNodeView.vue")),
  plugins: defineAsyncComponent(() => import("../../../../pages/osgi/src/views/OsgiView.vue")),
};
const active = computed(() => resourceTabs.find(tab => tab.name === route.path)?.name ?? "/collect/resources");
const page = computed(() => active.value === "/collect/remote-node" ? pages.nodes
  : active.value === "/collect/osgi" ? pages.plugins : pages.datasource);
function navigate(path: string): void { void router.push(path); }
</script>

<template>
  <div class="resource-workspace">
    <ReTabs :model-value="active" :tabs="resourceTabs" header-only :closable="false" aria-label="资源分类" @update:model-value="navigate" />
    <div class="resource-workspace__content"><component :is="page" /></div>
  </div>
</template>

<style scoped>
.resource-workspace { display: flex; flex-direction: column; gap: var(--space-3); height: 100%; min-width: 0; min-height: 0; overflow: hidden; }
.resource-workspace > .re-tabs { flex: none; }
.resource-workspace__content { flex: 1 1 0; min-width: 0; min-height: 0; overflow: auto; }
</style>
