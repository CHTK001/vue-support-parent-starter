<script setup lang="ts">
/**
 * 主机设备页 —— 参考进程页（HostDetailView / ArgusProcesses）与防火墙页（HostFirewallView）的独立设备视图。
 *
 * <p>只做主机信息解析与错误横幅，设备清单与版式全部交给 {@link ArgusDevices}。
 * 刷新由手动触发（进入页面、点刷新、右键「刷新设备清单」），不订阅推送、不建定时器。</p>
 *
 * <p>主机标识来源：`/host/:id/devices` 的路由参数，或加密入口
 * `/host-devices?hostId=68`（query 由路由层 `parseQuery` 解密）；嵌入主机工作区时用 `props.hostId`。</p>
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import ReButton from '@repo/ui/re-button';
import { getHost } from '../api';
import ArgusDevices from '../components/profile/ArgusDevices.vue';

const route = useRoute();

const props = withDefaults(defineProps<{
  embedded?: boolean;
  hostId?: number | null;
}>(), { embedded: false, hostId: null });

const hostId = computed<number>(() =>
  props.embedded
    ? (props.hostId ?? 0)
    : (Number(route.params.id) || Number(route.query.hostId) || 0));

const hostName = ref('');
const osType = ref('');
const error = ref('');
const loading = ref(false);

async function loadHost(): Promise<void> {
  const id = hostId.value;
  hostName.value = '';
  osType.value = '';
  error.value = '';
  if (!id) {
    error.value = '缺少主机标识，无法读取设备清单';
    return;
  }
  loading.value = true;
  try {
    const record = await getHost(id);
    hostName.value = record?.serverHostName ? String(record.serverHostName) : '';
    osType.value = record?.serverHostOsType ? String(record.serverHostOsType) : '';
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : '主机信息读取失败，请稍后重试';
  } finally {
    loading.value = false;
  }
}

watch(hostId, () => {
  void loadHost();
}, { immediate: false });

onMounted(() => {
  void loadHost();
});
</script>

<template>
  <div class="dv-page">
    <div v-if="error" class="dv-page__err" role="alert">
      <span>{{ error }}</span>
      <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="loadHost">重试</ReButton>
    </div>
    <ArgusDevices
      v-if="hostId"
      class="dv-page__body"
      :host-id="hostId"
      :host-name="hostName"
      :platform="osType"
    />
    <div v-else class="dv-page__empty">
      <b>缺少主机标识</b>
      <span>请从主机资产进入，或使用带 hostId 的链接打开设备页。</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.dv-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-container);
  color: var(--text-primary);
}
.dv-page__err {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
  color: var(--argus-danger);
  font-size: 12px;
}
.dv-page__body {
  flex: 1 1 auto;
  min-height: 0;
}
.dv-page__empty {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 24px;
  color: var(--text-secondary);
  font-size: 12px;
}
.dv-page__empty b { color: var(--text-primary); font-size: 14px; }
</style>
