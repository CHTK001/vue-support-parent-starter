<script setup lang="ts">
/**
 * 主机服务页 —— Argus「服务」页的独立宿主。
 *
 * <p>为何独立成页：主机详情（`/host/:id`）已按 Argus 收敛为「进程」单页，服务是另一页签；
 * 这里只做取数与动作，视觉全部交给 {@link ProfileServices}（六列表格 + 底栏 + 右键菜单）。
 * 刷新节奏沿用九段分区推送（`hostAssetsSse` 的 `services` 分区），页面不建定时器、不放开刷新按钮。</p>
 *
 * <p>启动类型、删除服务、置顶、备注、打开文件位置这些后端没有通道的项由组件置灰并写明原因，不伪造。</p>
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import ReButton from "@repo/ui/re-button";
import { fetchHostProfile, fetchHostProfileSection, getHost } from "../api";
import { restartService, startService, stopService } from "../api/hostRuntime";
import { hostAssetsSse } from "../services/realtime";
import ProfileServices from "../components/profile/ProfileServices.vue";

const route = useRoute();
const hostId = computed<number>(() => Number(route.params.id) || Number(route.query.hostId) || 0);
const hostName = ref("");
const rows = ref<Array<Record<string, any>>>([]);
const total = ref(0);
const loading = ref(false);
const error = ref("");
const busyKey = ref("");
const stats = ref<Record<string, any>>({});

/** 一次取回整表（Argus 服务页是一张长表；后端仍分页，这里给足页大小） */
async function loadServices(silent = false): Promise<void> {
  const id = hostId.value;
  if (!id) { error.value = "缺少主机标识"; return; }
  if (!silent) loading.value = true;
  error.value = "";
  try {
    const res = await fetchHostProfileSection(id, "services", 1, 500);
    const list = Array.isArray(res)
      ? res
      : (Array.isArray((res as any)?.rows) ? (res as any).rows : []);
    rows.value = list as Array<Record<string, any>>;
    total.value = Array.isArray(res) ? list.length : Number((res as any)?.total ?? list.length);
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "服务清单读取失败，请稍后重试";
  } finally {
    loading.value = false;
  }
}

/** 底栏系统读数：线程/句柄/缓存/分页缓冲池/运行时长（取画像 info，缺项由组件显示「—」） */
async function loadStats(): Promise<void> {
  const id = hostId.value;
  if (!id) return;
  try {
    const profile = await fetchHostProfile(id);
    const info = (profile?.info ?? {}) as Record<string, any>;
    const metrics = (profile?.metrics ?? {}) as Record<string, any>;
    // 缓存/分页缓冲池从 metrics 出口读（后端已补），info 仅作旧版本兜底
    const cachedBytes = metrics.cachedBytes ?? info.cachedBytes;
    const pagefileMb = metrics.pagefileTotalMb ?? info.pagefileTotalMb;
    const num = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
    const cached = num(cachedBytes);
    const up = num(info.uptimeSec ?? metrics.uptimeSec);
    stats.value = {
      version: "v4.0.0",
      threadCount: num(info.threadCount ?? metrics.threadCount),
      handleCount: num(info.handleCount ?? metrics.handleCount),
      // 缓存字节 → GB；分页缓冲池 → GB（参考图 0.6 GB / 1.13 GB）
      cacheText: cached == null ? "—" : `${Math.round((cached / 1024 / 1024 / 1024) * 10) / 10} GB`,
      pagefileText: pagefileMb == null || !Number.isFinite(Number(pagefileMb))
        ? "—"
        : `${Math.round((Number(pagefileMb) / 1024) * 100) / 100} GB`,
      uptimeText: up == null
        ? "—"
        : (() => {
          const d = Math.floor(up / 86400);
          const h = Math.floor((up % 86400) / 3600);
          const m = Math.floor((up % 3600) / 60);
          return d > 0 ? `${d} 天 ${h} 小时 ${m} 分` : `${h} 小时 ${m} 分`;
        })(),
    };
  } catch {
    stats.value = {};
  }
}

async function loadHost(): Promise<void> {
  const id = hostId.value;
  if (!id) return;
  try {
    const r = await getHost(id);
    hostName.value = String((r as any)?.serverHostName ?? "");
  } catch { /* 名称取不到时标题回落为「主机 #id」 */ }
}

async function act(row: Record<string, any>, kind: "start" | "stop" | "restart"): Promise<void> {
  const name = String(row.name ?? "").trim();
  if (!name || !hostId.value) return;
  busyKey.value = name;
  try {
    if (kind === "start") await startService(name, hostId.value);
    else if (kind === "stop") await stopService(name, hostId.value);
    else await restartService(name, hostId.value);
    await loadServices(true);
  } catch (e) {
    error.value = e instanceof Error && e.message ? e.message : "服务操作失败";
  } finally {
    busyKey.value = "";
  }
}

let offSection: (() => void) | null = null;
onMounted(() => {
  void loadHost();
  void loadServices();
  void loadStats();
  // 九段推送：services 分区到达即静默重取（节奏由后端配置决定，前端不轮询）
  hostAssetsSse.open();
  if (hostId.value) hostAssetsSse.setSummaryHost(hostId.value);
  offSection = hostAssetsSse.onHostSection(push => {
    if (push.hostId !== hostId.value) return;
    if (push.section === "services") { void loadServices(true); void loadStats(); }
  });
});
onBeforeUnmount(() => {
  offSection?.();
  offSection = null;
  hostAssetsSse.setSummaryHost(null);
  hostAssetsSse.close();
});
watch(hostId, () => {
  if (hostId.value) hostAssetsSse.setSummaryHost(hostId.value);
  void loadHost();
  void loadServices();
  void loadStats();
});
</script>

<template>
  <div class="svc-page">
    <header class="svc-page__head">
      <h1 class="svc-page__title">{{ hostName || `主机 #${hostId}` }}</h1>
      <span class="svc-page__meta">服务</span>
    </header>
    <div v-if="error && !rows.length" class="svc-page__err">
      <span>{{ error }}</span>
      <ReButton icon="RefreshRight" :show-text="true" @click="loadServices()">重试</ReButton>
    </div>
    <ProfileServices
      class="svc-page__body"
      :rows="rows"
      :host-id="hostId"
      :loading="loading"
      :error="rows.length ? error : ''"
      :total="total"
      :busy-key="busyKey"
      :host-stats="stats"
      @start="(r: Record<string, any>) => act(r, 'start')"
      @stop="(r: Record<string, any>) => act(r, 'stop')"
      @restart="(r: Record<string, any>) => act(r, 'restart')"
    />
  </div>
</template>

<style scoped lang="scss">
.svc-page {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding: 16px;
  gap: 12px;
  background: var(--argus-window-bg);
  color: var(--argus-ink);
}
.svc-page__head { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
.svc-page__title { margin: 0; font-size: 26px; font-weight: 600; line-height: 1.1; }
.svc-page__meta { font-size: 15px; color: var(--argus-ink-2); }
.svc-page__err {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 8px 12px; border: 1px solid var(--argus-stroke); border-radius: 8px;
  background: var(--argus-layer); color: var(--argus-danger); font-size: 12px;
}
.svc-page__body { flex: 1 1 auto; min-height: 0; }
</style>
