<script setup lang="ts">
/**
 * 主机详情 —— 整页只有「进程」。
 *
 * <p>按 Argus 进程页复刻：没有顶部读数带、没有页签、没有画像分区。
 * 旧版遥测控制台（读数带 / 五卡 / 磁盘 IO / 软件实例 / 页脚指标条）已整块删除，
 * 主体只剩 {@link ArgusProcesses}。历史画像仍在 `/host-profile`（画像页）里。</p>
 *
 * <p>主机标识来源：`/host/:id` 的路由参数，或加密入口 `/host?hostId=68`
 * （query 由路由层 `parseQuery` 解密）。嵌入主机工作区时用 `props.hostId`。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ReButton from "@repo/ui/re-button";
import { fetchHostProfile, fetchHostProfileSection, getHost } from "../api";
import { fetchHostHistory } from "../api/hostHistory";
import { hostAssetsSse } from "../services/realtime";
import ArgusProcesses, { type HistoryPointLite, type WholeMachine } from "../components/profile/ArgusProcesses.vue";
import type { HostSpec } from "../components/profile/ProcessHostSpec.vue";

const route = useRoute();
const router = useRouter();
const emit = defineEmits<{
  /** 请求宿主打开同一主机的「历史」工作区页签（主窗口打开 /host 独立页时跳资产深链） */
  (e: 'open-history'): void;
}>();

const props = withDefaults(defineProps<{
  embedded?: boolean;
  hostId?: number | null;
}>(), { embedded: false, hostId: null });

const hostId = computed<number>(() =>
  props.embedded
    ? (props.hostId ?? 0)
    : (Number(route.params.id) || Number(route.query.hostId) || 0));

/** 历史入口：嵌在主机资产里就切到「历史」页签；独立页则去主机资产并打开该主机的历史页签 */
function onOpenHistory(): void {
  if (props.embedded) { emit('open-history'); return; }
  void router.push({ path: "/assets", query: { hostId: String(hostId.value), tab: "history" } });
}

const hostRecord = ref<Record<string, unknown> | null>(null);
const hostName = ref("");
const error = ref("");
const loading = ref(false);
/** 分区明细（C:/D: 各一条），台账只有总容量时用它补「本机配置」的存储卡 */
const specDisks = ref<Array<Record<string, unknown>>>([]);

function text(v: unknown): string {
  return v == null ? "" : String(v).trim();
}
function positive(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** 「本机配置」五张卡的数据：全部来自台账，缺项保持空（界面显示「通道未提供」） */
const spec = computed<HostSpec>(() => {
  const h = hostRecord.value ?? {};

  let nets: Array<Record<string, unknown>> = [];
  try {
    const raw = text(h.serverHostNetworks);
    if (raw) nets = JSON.parse(raw) as Array<Record<string, unknown>>;
  } catch {
    nets = [];
  }
  // 这台主机走 VPN：物理网卡是 DOWN，用私有 IP / MAC 精确命中真正在用的链路
  const mac = text(h.serverHostMac).toLowerCase();
  const ip = text(h.serverHostPrivateIp);
  const isFilterVariant = (n: Record<string, unknown>): boolean =>
    /WFP|QoS Packet Scheduler|Filter Driver|Native WiFi|LightWeight Filter/i.test(text(n.displayName));
  const nic = nets.find(n => ip && text(n.ipv4) === ip && !isFilterVariant(n))
    ?? nets.find(n => mac && text(n.mac).toLowerCase() === mac && !isFilterVariant(n))
    ?? nets.find(n => text(n.status).toUpperCase() === "UP" && !isFilterVariant(n))
    ?? null;

  const diskRows = specDisks.value
    .map(d => ({
      model: text(d.name) || (text(d.mount) ? `本地磁盘 ${text(d.mount)}` : ""),
      sizeGb: positive(d.totalGb),
      type: text(d.fsType),
      volumes: positive(d.usage) ? `已用 ${Math.round(Number(d.usage))}%` : "",
    }))
    .filter(d => d.model || d.sizeGb);
  const diskGb = positive(h.serverHostDiskGb);
  const usage = positive(h.serverHostDiskUsage);

  return {
    cpuName: text(h.serverHostCpuName),
    cpuCores: positive(h.serverHostCpuCores),
    cpuFreqGhz: whole.value?.cpuFreqMhz ? Math.round(whole.value.cpuFreqMhz / 100) / 10 : undefined,
    memTotalMb: positive(h.serverHostMemoryMb),
    memType: text(h.serverHostMemoryType),
    gpuModel: text(h.serverHostGpuModel),
    disks: diskRows.length
      ? diskRows
      : (diskGb ? [{ model: "本机磁盘", sizeGb: diskGb, volumes: usage ? `已用 ${Math.round(usage)}%` : "" }] : []),
    nics: nic
      ? [{
        name: text(nic.displayName) || text(nic.name),
        // 采集端对虚拟过滤器的 UP/DOWN 不可靠，只在实际报告 UP 时标注「已连接」
        kind: [text(nic.status).toUpperCase() === "UP" ? "已连接" : "", text(nic.ipv4) || ip].filter(Boolean).join(" · "),
        speed: text(nic.speed),
      }]
      : [],
  };
});

async function loadDisks(): Promise<void> {
  const id = hostId.value;
  if (!id) return;
  try {
    const res = await fetchHostProfileSection(id, "disks");
    const list = Array.isArray(res)
      ? res
      : (Array.isArray((res as Record<string, unknown>)?.rows) ? ((res as Record<string, unknown>).rows as unknown[]) : []);
    specDisks.value = (list as Array<Record<string, unknown>>).slice(0, 6);
  } catch {
    specDisks.value = [];
  }
}

/** 全机口径（CPU/内存/缓存/分页缓冲/线程/句柄/运行时长）：表头合计与底栏都读它 */
const whole = ref<WholeMachine | null>(null);
/** 历史样本：给顶部图表铺底（只取一次，之后由推送追加） */
const history = ref<HistoryPointLite[]>([]);
/** 后端推送计数：进程分区推送到达一次加一，进程页据此静默重取 */
const sectionTick = ref(0);
let offSection: (() => void) | null = null;

function applyWhole(info: Record<string, unknown> | null | undefined): void {
  if (!info) return;
  const n = (v: unknown): number | null => {
    const x = Number(v);
    // 后端用 -1 表示「通道没取到」（HostMetricsVO 的缺省值），一律当 null，不显示成 -1
    return v == null || !Number.isFinite(x) || x < 0 ? null : x;
  };
  whole.value = {
    cpuPercent: n(info.cpuPercent),
    memUsedMb: n(info.memoryUsedMb) ?? n(info.memoryMb),
    memTotalMb: n(info.memoryTotalMb),
    memPercent: n(info.memoryUsage),
    cachedBytes: n(info.cachedBytes),
    pagefileUsedMb: n(info.pagefileUsedMb),
    pagefileTotalMb: n(info.pagefileTotalMb),
    uptimeSec: n(info.uptimeSec),
    threadCount: n(info.threadCount),
    handleCount: n(info.handleCount),
    processCount: n(info.processCount),
    gpuPercent: n(info.gpuPercent),
    diskReadKbs: n(info.diskReadKbs),
    diskWriteKbs: n(info.diskWriteKbs),
    netRxKb: n(info.networkRxKb),
    netTxKb: n(info.networkTxKb),
    // 指标卡第三行小字：CPU 频率/温度/功耗、GPU 温度/功耗（HostInfoVO 有就带，没有为 null 不显示）
    cpuFreqMhz: n(info.cpuFreqMhz),
    cpuTempC: n(info.cpuTempC),
    cpuPowerW: n(info.cpuPowerW),
    gpuTempC: n(info.gpuTempC),
    gpuPowerW: n(info.gpuPowerW),
    networkPercent: n(info.networkPercent),
  };
}

/** 首屏取一次全机口径；之后一律由后端推送更新，前端不建定时器 */
async function loadWhole(): Promise<void> {
  const id = hostId.value;
  if (!id) {
    whole.value = null;
    return;
  }
  try {
    const profile = await fetchHostProfile(id);
    const info = (profile?.info ?? {}) as Record<string, unknown>;
    const metrics = (profile?.metrics ?? {}) as Record<string, unknown>;
    // info 是概览、metrics 是采样快照：两处取并集，缺的字段由对方补上
    applyWhole({ ...metrics, ...info });
  } catch {
    whole.value = null;
  }
}

/** 历史样本铺底：一次取最近 60 点画顶部折线 */
async function loadHistorySeed(): Promise<void> {
  const id = hostId.value;
  if (!id) {
    history.value = [];
    return;
  }
  try {
    const points = await fetchHostHistory(id);
    history.value = (points ?? []).slice(-60).map(p => ({
      cpuPercent: p.cpuPercent ?? null,
      memPercent: p.memPercent ?? null,
      diskReadKbs: p.diskReadKbs ?? null,
      diskWriteKbs: p.diskWriteKbs ?? null,
      netRxKb: p.netRxKb ?? null,
      netTxKb: p.netTxKb ?? null,
      gpuPercent: (p as unknown as { gpuPercent?: number | null }).gpuPercent ?? null,
    }));
  } catch {
    history.value = [];
  }
}

async function loadHost(): Promise<void> {
  const id = hostId.value;
  if (!id) {
    error.value = "缺少主机标识，无法读取进程列表";
    return;
  }
  loading.value = true;
  error.value = "";
  try {
    const record = await getHost(id);
    hostRecord.value = (record ?? null) as Record<string, unknown> | null;
    hostName.value = text(record?.serverHostName);
  } catch (e) {
    hostRecord.value = null;
    error.value = e instanceof Error && e.message ? e.message : "主机信息读取失败，请稍后重试";
  } finally {
    loading.value = false;
  }
}

function reload(): void {
  void loadHost();
  void loadDisks();
  void loadWhole();
  void loadHistorySeed();
}

watch(hostId, () => {
  hostRecord.value = null;
  hostName.value = "";
  specDisks.value = [];
  history.value = [];
  // 独立页（非嵌在资产工作区）需要自己登记 SSD 推送的主机订阅，否则服务端不推 host-section
  if (!props.embedded) hostAssetsSse.setSummaryHost(hostId.value || null);
  reload();
}, { immediate: false });

onMounted(() => {
  reload();
  // 九段分区推送：info 更新全机口径，processes 触发进程页静默重取（刷新节奏由后端配置决定）
  hostAssetsSse.open();
  if (!props.embedded && hostId.value) hostAssetsSse.setSummaryHost(hostId.value);
  offSection = hostAssetsSse.onHostSection(push => {
    if (push.hostId !== hostId.value) return;
    if (push.section === "info") applyWhole(push.data as Record<string, unknown> | null);
    if (push.section === "processes") sectionTick.value += 1;
  });
});
onBeforeUnmount(() => {
  offSection?.();
  offSection = null;
  if (!props.embedded) hostAssetsSse.setSummaryHost(null);
  hostAssetsSse.close();
});
</script>

<template>
  <div class="argus-host">
    <div v-if="error" class="argus-host__err">
      <span>{{ error }}</span>
      <ReButton icon="RefreshRight" :show-text="true" :loading="loading" @click="reload">重试</ReButton>
    </div>
    <ArgusProcesses
      class="argus-host__body"
      :host-id="hostId"
      :host-name="hostName"
      :spec="spec"
      :whole="whole"
      :push-tick="sectionTick"
      :history="history"
      @open-history="onOpenHistory"
    />
  </div>
</template>

<style scoped lang="scss">
.argus-host {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--argus-window-bg);
  color: var(--argus-ink);
}
.argus-host__err {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--argus-stroke);
  background: var(--argus-layer);
  color: var(--argus-danger);
  font-size: 12px;
}
.argus-host__body {
  flex: 1 1 auto;
  min-height: 0;
}
</style>
