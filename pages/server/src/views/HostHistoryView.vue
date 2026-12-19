<script setup lang="ts">
/**
 * 主机历史页 —— 整页只有 {@link ProfileHistory}（Argus `history` 复刻）。
 *
 * <p>与进程页（`HostDetailView`）同口径：没有额外页头；后端不提供的读数
 * （温度 / GPU 占用 / 电池）显示「—」，也不出现在可选轨道里。</p>
 *
 * <p>主机标识来源：`/host/:id/history` 的路由参数，或加密入口
 * `/host-history?hostId=68`（query 由路由层 `parseQuery` 解密）。</p>
 */
import { computed, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ReButton from "@repo/ui/re-button";
import { getHost } from "../api";
import ProfileHistory from "../components/profile/ProfileHistory.vue";

const route = useRoute();
const emit = defineEmits<{
  /** 请求宿主打开同一主机的「进程」工作区页签 */
  (e: "open-processes"): void;
}>();

const props = withDefaults(defineProps<{
  embedded?: boolean;
  hostId?: number | null;
}>(), { embedded: false, hostId: null });

const hostId = computed<number>(() =>
  props.embedded
    ? (props.hostId ?? 0)
    : (Number(route.params.id) || Number(route.query.hostId) || 0));

const hostName = ref("");
const error = ref("");
const loading = ref(false);

async function loadHost(): Promise<void> {
  const id = hostId.value;
  hostName.value = "";
  if (!id) {
    error.value = "缺少主机标识，无法读取历史记录";
    return;
  }
  loading.value = true;
  error.value = "";
  try {
    const record = await getHost(id);
    hostName.value = record?.serverHostName ? String(record.serverHostName) : "";
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "主机信息读取失败，请稍后重试";
  } finally {
    loading.value = false;
  }
}

function reload(): void {
  void loadHost();
}

watch(hostId, () => {
  reload();
}, { immediate: false });

onMounted(reload);
</script>

<template>
  <div class="argus-hist">
    <div v-if="error" class="argus-hist__err">
      <span>{{ error }}</span>
      <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="reload">重试</ReButton>
    </div>
    <ProfileHistory
      v-if="hostId"
      class="argus-hist__body"
      :host-id="hostId"
      :embedded="embedded"
      @open-processes="emit('open-processes')"
    />
  </div>
</template>

<style scoped lang="scss">
.argus-hist {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  /* 去掉页面背景（Argus 历史页没有卡片底色，直接落在工作区背景上） */
  background: transparent;
  color: var(--text-primary);
}
.argus-hist__err {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-default);
  background: transparent;
  color: var(--status-danger);
  font-size: 12px;
}
.argus-hist__body {
  flex: 1 1 auto;
  width: 100%;
  height: auto;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>
