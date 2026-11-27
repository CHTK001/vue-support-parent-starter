<template>
  <div class="service-config">
    <nav class="service-config__nav" aria-label="服务配置功能">
      <ReButton v-for="item in panels" :key="item.id" :type="panel === item.id ? 'primary' : 'default'"
        :aria-current="panel === item.id ? 'page' : undefined" @click="selectPanel(item.id)">{{ item.label }}</ReButton>
    </nav>
    <ServiceManagementPage v-if="instancePanel" ref="instances" embedded />
    <ProtocolServerSettings v-else-if="panel === 'protocol'" />
    <AlertRulesSettings v-else-if="panel === 'alerts'" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ServiceManagementPage from '../management/ServiceManagementPage.vue'
import ProtocolServerSettings from './ProtocolServerSettings.vue'
import AlertRulesSettings from './AlertRulesSettings.vue'
import ReButton from '@repo/ui/re-button'

const panels = [
  { id: 'instances', label: '服务实例' },
  { id: 'keys', label: 'Key 台账与配额' },
  { id: 'groups', label: '服务分组' },
  { id: 'protocol', label: '协议网关' },
  { id: 'alerts', label: '告警规则' },
]
const route = useRoute()
const router = useRouter()
const instances = ref<InstanceType<typeof ServiceManagementPage>>()
const panel = computed(() => panels.some(item => item.id === route.query.panel) ? String(route.query.panel) : 'instances')
const instancePanel = computed(() => ['instances', 'keys', 'groups'].includes(panel.value))

function selectPanel(id: string) {
  if (panel.value === id && (id === 'keys' || id === 'groups')) {
    instances.value?.openSheet(id)
    return
  }
  router.replace({ name: 'SystemSettings', params: { tab: 'services' }, query: { ...route.query, panel: id } })
}

watch([panel, instances], async () => {
  await nextTick()
  if (panel.value === 'keys' || panel.value === 'groups') instances.value?.openSheet(panel.value)
}, { immediate: true })
</script>

<style scoped>
.service-config { display: flex; flex-direction: column; gap: var(--space-4); }
.service-config__nav { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.service-config__nav :deep(.el-button + .el-button) { margin-left: 0; }
</style>
