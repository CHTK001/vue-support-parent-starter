<script setup lang="ts">
/**
 * 主机软件实例（运行中的进程级实例）。
 *
 * <p>与指标监控页「软件实例」同一份数据、同一套版式：数据仍然来自主机台账的
 * {@code serverHostSoftware}（采集通道识别出的实例 JSON），实时值由 socket
 * {@code monitor:host-metrics} 的 {@code software} 字段刷新；渲染整块交给
 * {@link ScSoftwarePanel}，工作区页签与指标监控页不再各画一套卡片。</p>
 *
 * @author CH
 * @since 4.0.0.54
 */
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useSocketService } from "@repo/core";
import { getHost } from "../api";
import type { SoftwareInstance } from "../../../monitor/src/api";
import ScSoftwarePanel from "./ScSoftwarePanel.vue";

const props = withDefaults(defineProps<{
  /** 主机台账标识（由工作区页签传入） */
  hostId: number;
  /** 主机名 */
  hostName?: string;
}>(), { hostName: "" });

const instances = ref<SoftwareInstance[]>([]);
const loading = ref(false);
const error = ref("");
let requestSeq = 0;
let sampleSeq = 0;

/**
 * 解析后端可能给出的字符串或数组。
 *
 * @param raw 原始值
 */
function parseSoftware(raw: unknown): SoftwareInstance[] {
  if (!raw) return [];
  let arr: any = raw;
  if (typeof raw === "string") {
    try { arr = JSON.parse(raw); } catch { return []; }
  }
  return Array.isArray(arr) ? arr : [];
}

/**
 * 拉取主机台账里的软件实例。
 */
async function load(): Promise<void> {
  if (!props.hostId) return;
  const request = ++requestSeq, hostId = props.hostId, sample = sampleSeq;
  loading.value = true;
  error.value = "";
  try {
    const h: any = await getHost(hostId);
    if (request !== requestSeq || hostId !== props.hostId || sample !== sampleSeq) return;
    instances.value = parseSoftware(h?.serverHostSoftware);
  } catch (e) {
    if (request !== requestSeq || hostId !== props.hostId || sample !== sampleSeq) return;
    error.value = String((e as Error)?.message ?? e);
    instances.value = [];
  } finally {
    if (request === requestSeq && hostId === props.hostId) loading.value = false;
  }
}

/** socket 实时刷新 + 卸载释放 */
let unsub: (() => void) | undefined;

onMounted(() => {
  const socket = useSocketService();
  unsub = socket?.subscribe("monitor", "host-metrics", (msg) => {
    try {
      const d = (msg.data ?? msg) as { hostId?: number; software?: unknown };
      if (d?.hostId !== props.hostId || d.software == null) return;
      let sample: unknown = d.software;
      if (typeof sample === "string") sample = JSON.parse(sample);
      if (!Array.isArray(sample)) return;
      sampleSeq++;
      instances.value = sample;
      error.value = "";
    } catch { /* 静默 */ }
  });
});

watch(() => props.hostId, () => {
  requestSeq++; sampleSeq++;
  instances.value = []; error.value = ""; loading.value = false;
  void load();
}, { immediate: true });
onBeforeUnmount(() => { requestSeq++; unsub?.(); });
</script>

<template>
  <div class="swi">
    <ScSoftwarePanel
      :instances="instances"
      :host-name="hostName"
      :loading="loading"
      :error="error"
      refreshable
      @refresh="load"
    />
  </div>
</template>

<style scoped>
.swi {
  height: 100%;
  min-height: 0;
  min-width: 0;
  display: flex;
  overflow: hidden;
}
.swi :deep(.ssp) { flex: 1; height: 100%; border: 0; border-radius: 0; }
.swi :deep(.ssp-workspace) { min-height: 0; max-height: none; }
@media (max-width: 600px) { .swi { height: auto; overflow: visible; }.swi :deep(.ssp) { height: auto; } }
</style>
