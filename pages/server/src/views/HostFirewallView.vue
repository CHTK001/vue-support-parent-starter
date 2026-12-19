<script setup lang="ts">
/**
 * 主机防火墙页 —— 参考进程页（`HostDetailView` / `ArgusProcesses`）的独立防火墙视图。
 *
 * <p>只做主机信息解析与错误横幅，规则读写与版式全部交给 {@link ArgusFirewall}。
 * 与进程 / 服务 / 设备页不同，本页**不接实时推送**：不订阅 `hostAssetsSse`、不建定时器，
 * 由用户点「刷新」时手动请求 `/ms/system/firewall/rules`。</p>
 *
 * <p>主机标识来源：`/host/:id/firewall` 的路由参数，或加密入口
 * `/host-firewall?hostId=68`（query 由路由层 `parseQuery` 解密）；嵌入主机工作区时用 `props.hostId`。</p>
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import ReButton from '@repo/ui/re-button';
import { getHost } from '../api';
import ArgusFirewall from '../components/profile/ArgusFirewall.vue';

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
    error.value = '缺少主机标识，无法读取防火墙规则';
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
  <div class="fw-page">
    <div v-if="error" class="fw-page__err" role="alert">
      <span>{{ error }}</span>
      <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="loadHost">重试</ReButton>
    </div>
    <ArgusFirewall
      v-if="hostId"
      class="fw-page__body"
      :host-id="hostId"
      :host-name="hostName"
      :platform="osType"
    />
    <div v-else class="fw-page__empty">
      <b>缺少主机标识</b>
      <span>请从主机资产进入，或使用带 hostId 的链接打开防火墙页。</span>
    </div>
  </div>
</template>

<style scoped lang="scss">
.fw-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--bg-container);
  color: var(--text-primary);
}
.fw-page__err {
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
.fw-page__body {
  flex: 1 1 auto;
  min-height: 0;
}
.fw-page__empty {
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
.fw-page__empty b { color: var(--text-primary); font-size: 14px; }
</style>
