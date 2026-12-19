<script setup lang="ts">
/**
 * 主机性能区 —— 按 Argus 性能页（参考图 1–9）像素级复刻，取代旧版「性能五卡」。
 *
 * <p>版式（对齐 Argus `performance.rs` / `performance_rail_view.rs`）：</p>
 * <ul>
 *   <li>左侧 260px 设备栏：CPU / 内存 / 磁盘 N / 网卡 … / GPU N / 电池，行高 58、76×40 缩略曲线；</li>
 *   <li>右侧详情卡：26px 标题 +（CPU / 磁盘）「概览 / 详情」分段控件 + 右侧 15px 型号，
 *       卡片 pt14 px16 pb16、1px stroke、圆角 8；</li>
 *   <li>底部摘要条：线程 / 句柄 / 进程 / 缓存 / 分页缓冲池 / 已运行 + 推送状态；
 *       <b>没有</b> App 顶部导航、<b>没有</b>底部刷新控件 —— 数据全部由后台时间轮推送驱动。</li>
 * </ul>
 *
 * <p>数据：首屏拉一次实时画像与分区，之后 {@code host-summary} / {@code host-section} 推送到达即更新；
 * 通道未提供的读数显示「—」，不伪造。</p>
 */
import { computed, ref, watch } from "vue";
import PerfRail from "./perf/PerfRail.vue";
import PerfCpuView from "./perf/PerfCpuView.vue";
import PerfMemoryView from "./perf/PerfMemoryView.vue";
import PerfDiskView from "./perf/PerfDiskView.vue";
import PerfNetworkView from "./perf/PerfNetworkView.vue";
import PerfGpuView from "./perf/PerfGpuView.vue";
import PerfBatteryView from "./perf/PerfBatteryView.vue";
import { usePerfFeed, type PerfBatteryRow, type PerfDiskDetail, type PerfGpuRow } from "./perf/usePerfFeed";
import {
  buildDevices,
  listedDisks,
  listedNics,
  nicTitles,
  primaryNicIndex,
} from "./perf/devices";
import { MISSING, fin, fmtBytes, fmtClock, fmtCount, fmtDuration, fmtMb } from "./perf/format";

const props = withDefaults(defineProps<{
  hostId: number;
  hostName?: string;
}>(), { hostName: "" });

const hostIdRef = computed(() => Number(props.hostId) || 0);
const feed = usePerfFeed(hostIdRef);
const {
  info, disks, nics, gpus, batteries, sensors, memModules, diskIo, snap, sectionErrors,
  hist, loading, ready, error, staleError, perfError, sampledAt, spanSec, loadAll,
} = feed;

/** 左栏设备清单（全部由真实数据派生） */
const devices = computed(() => buildDevices({
  info: info.value,
  disks: disks.value,
  nics: nics.value,
  gpus: gpus.value,
  batteries: batteries.value,
  hist,
  snap: snap.value,
}));

/** 当前选中的设备键（切主机 / 设备消失时回到 CPU 或首项） */
const activeKey = ref("cpu");
watch(devices, list => {
  if (!list.length) return;
  if (!list.some(d => d.key === activeKey.value)) {
    activeKey.value = list.some(d => d.key === "cpu") ? "cpu" : list[0].key;
  }
}, { immediate: true });

const active = computed(() => devices.value.find(d => d.key === activeKey.value) ?? devices.value[0] ?? null);

/** 与左栏同一份排序 / 兜底口径，供各视图按 index 取原始行 */
const diskList = computed(() => listedDisks(disks.value, info.value));
/** perf 快照的物理磁盘：按盘序号索引（左栏磁盘行在有快照时以物理盘为准） */
const physByIndex = computed(() => {
  const map = new Map<number, PerfDiskDetail>();
  for (const d of snap.value?.disks ?? []) {
    const idx = fin(d.index) && d.index >= 0 ? Math.round(d.index) : 0;
    map.set(idx, d);
  }
  return map;
});
const hasPhys = computed(() => physByIndex.value.size > 0);
const nicList = computed(() => listedNics(nics.value));
const nicTitleList = computed(() => nicTitles(nicList.value));
const nicPrimary = computed(() => primaryNicIndex(nicList.value, info.value.privateIp));
const gpuList = computed<PerfGpuRow[]>(() => {
  const snapGpus = snap.value?.gpus ?? [];
  if (gpus.value.length) return gpus.value;
  if (snapGpus.length) return snapGpus.map(g => ({ name: g.name ?? undefined, usage: g.usagePercent ?? null }));
  const model = String(info.value.gpu ?? "").trim();
  return model
    ? [{ name: model, usage: fin(info.value.gpuPercent) ? info.value.gpuPercent : null, temperatureC: fin(info.value.gpuTempC) ? info.value.gpuTempC : null, powerW: fin(info.value.gpuPowerW) ? info.value.gpuPowerW : null }]
    : [];
});
/** 电池列表：batteries 分区优先，空时用 perf 快照的电池详情兜底 */
const batteryList = computed<PerfBatteryRow[]>(() => {
  if (batteries.value.length) return batteries.value;
  return (snap.value?.batteries ?? []).map(b => ({ name: b.name ?? undefined, percentage: b.percentage ?? null, state: b.state ?? undefined }));
});

/** 首屏 / 错误 / 就绪 */
const loadState = computed<"loading" | "error" | "ready">(() => {
  if (ready.value) return "ready";
  if (error.value) return "error";
  return "loading";
});

const uptimeText = computed(() => {
  if (!fin(info.value.uptimeSec) || info.value.uptimeSec <= 0) return MISSING;
  const sec = Math.floor(info.value.uptimeSec);
  const d = Math.floor(sec / 86400);
  const rest = fmtDuration(sec % 86400);
  return d > 0 ? `${d} 天 ${rest}` : rest;
});

function retry(): void {
  void loadAll();
}
</script>

<template>
  <section class="pf" :data-active="activeKey" :data-state="loadState" :aria-label="hostName ? `${hostName} 性能` : '主机性能'">
    <div class="pf-body">
      <!-- 首屏骨架：与真实版式同盒形（设备栏 6 行 + 卡片标题 / 图表 / 读数），不写裸文案 -->
      <div v-if="loadState === 'loading'" class="pf-rail pf-rail--skel" aria-hidden="true">
        <div v-for="n in 6" :key="n" class="pf-skel-row">
          <span class="pf-skel-bars">
            <i class="pf-sk" style="width: 64px; height: 12px"></i>
            <i class="pf-sk" style="width: 96px; height: 11px"></i>
          </span>
          <i class="pf-sk" style="width: 76px; height: 40px; border-radius: 3px"></i>
        </div>
      </div>
      <PerfRail v-else :devices="devices" :active-key="activeKey" @pick="activeKey = $event" />

      <div class="pf-card">
        <!-- 首屏读取中：骨架占位（同盒形） -->
        <div v-if="loadState === 'loading'" class="pf-skel" role="status" aria-busy="true" aria-live="polite">
          <span class="pf-sr">正在读取性能数据，请稍候</span>
          <div class="pf-skel__head">
            <i class="pf-sk" style="width: 190px; height: 26px"></i>
            <i class="pf-sk" style="width: 180px; height: 14px"></i>
          </div>
          <div class="pf-skel__grid" aria-hidden="true">
            <i v-for="n in 4" :key="n" class="pf-sk pf-skel__tile"></i>
          </div>
          <div class="pf-skel__stats" aria-hidden="true">
            <span v-for="n in 8" :key="n" class="pf-skel__stat">
              <i class="pf-sk" style="width: 46px; height: 11px"></i>
              <i class="pf-sk" style="width: 72px; height: 20px"></i>
            </span>
          </div>
          <div class="pf-skel__specs" aria-hidden="true">
            <span v-for="n in 6" :key="n" class="pf-skel__spec">
              <i class="pf-sk" style="width: 56px; height: 12px"></i>
              <i class="pf-sk" style="width: 110px; height: 12px"></i>
            </span>
          </div>
        </div>

        <!-- 首屏失败（重试不是刷新控件：仅失败态出现） -->
        <div v-else-if="loadState === 'error'" class="pf-state pf-state--error" role="alert">
          <p class="pf-state__title">性能数据读取失败</p>
          <p class="pf-state__desc">{{ error }}</p>
          <button type="button" class="pf-state__retry" @click="retry">重试</button>
        </div>

        <!-- 设备视图 -->
        <template v-else-if="active">
          <PerfCpuView
            v-if="active.kind === 'cpu'"
            :info="info"
            :hist="hist"
            :span-sec="spanSec"
            :sensors="sensors"
            :snap="snap"
          />
          <PerfMemoryView
            v-else-if="active.kind === 'mem'"
            :info="info"
            :hist="hist"
            :span-sec="spanSec"
            :mem-modules="memModules"
            :snap="snap"
          />
          <PerfDiskView
            v-else-if="active.kind === 'disk' && (hasPhys ? !!physByIndex.get(active.index) : !!diskList[active.index])"
            :key="`disk-${active.index}`"
            :disk="diskList[active.index] || {}"
            :phys="physByIndex.get(active.index) ?? null"
            :index="active.index"
            :info="info"
            :hist="hist"
            :span-sec="spanSec"
            :sampled-at="sampledAt"
            :disk-io="diskIo"
            :disk-io-error="sectionErrors['disk-io'] || ''"
          />
          <PerfNetworkView
            v-else-if="active.kind === 'net' && nicList[active.index]"
            :key="`net-${active.index}`"
            :nic="nicList[active.index]"
            :title-text="nicTitleList[active.index] || '网卡'"
            :primary="nicPrimary === active.index"
            :info="info"
            :hist="hist"
            :span-sec="spanSec"
            :snap="snap"
          />
          <PerfGpuView
            v-else-if="active.kind === 'gpu'"
            :key="`gpu-${active.index}`"
            :gpu="gpuList[active.index] || {}"
            :index="active.index"
            :info="info"
            :hist="hist"
            :span-sec="spanSec"
            :gpu-error="sectionErrors.gpus || ''"
            :snap="snap"
          />
          <PerfBatteryView
            v-else-if="active.kind === 'battery' && batteryList[active.index]"
            :key="`bat-${active.index}`"
            :battery="batteryList[active.index]"
            :index="active.index"
            :info="info"
            :hist="hist"
            :span-sec="spanSec"
            :snap="snap"
          />
        </template>

        <!-- 设备清单为空 -->
        <div v-else class="pf-state">
          <p class="pf-state__title">暂无性能设备</p>
          <p class="pf-state__desc">当前采集通道没有返回 CPU / 内存 / 磁盘 / 网卡 / GPU / 电池 中任何一项</p>
        </div>
      </div>
    </div>

    <!-- 底部摘要条（无刷新控件；推送到达即更新） -->
    <footer class="pf-foot" aria-label="全机资源摘要">
      <div class="pf-foot__items">
        <span>线程 <b>{{ fmtCount(info.threadCount) }}</b></span>
        <span>句柄 <b>{{ fmtCount(info.handleCount) }}</b></span>
        <span>进程 <b>{{ fmtCount(info.processCount) }}</b></span>
        <span>缓存 <b>{{ fmtBytes(info.cachedBytes) }}</b></span>
        <span>分页缓冲池 <b>{{ fmtMb(info.pagefileUsedMb) }}</b></span>
        <span>已运行 <b>{{ uptimeText }}</b></span>
      </div>
      <div class="pf-foot__meta">
        <span v-if="staleError" class="pf-foot__warn" :title="staleError">最近一次采样失败：{{ staleError }}</span>
        <span v-else-if="!snap && perfError" class="pf-foot__warn" :title="perfError">性能扩展采集：{{ perfError }}</span>
        <span class="pf-foot__live" :class="{ 'is-on': !!sampledAt }">
          <i aria-hidden="true"></i>{{ sampledAt ? `实时推送 · 更新于 ${fmtClock(sampledAt)}` : "等待推送" }}
        </span>
      </div>
    </footer>
  </section>
</template>

<style scoped lang="scss">
/* 外层：直接铺在多栏容器的工作区里——容器本身已有圆角 / 间距，这里不再套一层底色与圆角，只留极薄的内衬（12→8px）
   供子组件使用容器查询做响应式。 */
.pf {
  container-type: inline-size;
  container-name: pf;
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  padding: 8px 10px 4px;
  color: var(--argus-ink);
  font-size: 13px;
  line-height: 1.4;
}

.pf-body {
  display: flex;
  align-items: stretch;
  gap: 12px;
  min-width: 0;
  min-height: 560px;
}

/* 详情卡：1px stroke / radius 8 / layer 底（Argus device_card） */
.pf-card {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--argus-stroke);
  border-radius: 8px;
  background: var(--argus-layer);
  overflow: hidden;
}
.pf-card > :deep(.pv) { flex: 1 1 auto; }

/* 首屏骨架：与真实版式同盒形（设备栏行 + 卡片标题 / 图表 / 读数 / 规格），填充取 Argus 令牌 */
.pf-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.pf-sk {
  display: block;
  border-radius: 6px;
  background: linear-gradient(90deg, var(--argus-hover) 25%, var(--argus-stroke-strong) 37%, var(--argus-hover) 63%);
  background-size: 400% 100%;
  animation: pf-shimmer 1.5s ease infinite;
}
@keyframes pf-shimmer {
  0% { background-position: 100% 50%; }
  100% { background-position: 0 50%; }
}
.pf-rail--skel {
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 260px;
  min-width: 208px;
  max-width: 300px;
  padding: 2px 2px 2px 0;
  overflow: hidden;
}
.pf-skel-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 8px 8px 8px 12px;
}
.pf-skel-bars {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.pf-skel {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 16px 20px 18px;
  min-width: 0;
}
.pf-skel__head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.pf-skel__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(178px, 1fr));
  gap: 10px;
}
.pf-skel__tile { height: 98px; }
.pf-skel__stats {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 14px 20px;
}
.pf-skel__stat { display: flex; flex-direction: column; gap: 6px; }
.pf-skel__specs {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
  gap: 8px 20px;
}
.pf-skel__spec { display: flex; align-items: center; gap: 12px; }

/* 失败 / 空态 */
.pf-state {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 40px 20px;
  text-align: center;
  color: var(--argus-ink-2);
}
.pf-state__title { margin: 4px 0 0; font-size: 14px; font-weight: 600; color: var(--argus-ink); }
.pf-state__desc { margin: 0; max-width: 460px; font-size: 12px; line-height: 1.6; color: var(--argus-ink-3); }
.pf-state--error .pf-state__title { color: var(--argus-danger); }
.pf-state__retry {
  margin-top: 8px;
  min-height: 30px;
  padding: 4px 16px;
  border: 1px solid var(--argus-stroke-strong);
  border-radius: 6px;
  background: var(--argus-layer-strong);
  color: var(--argus-ink);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.pf-state__retry:hover { background: var(--argus-hover); }

/* 底部摘要条 */
.pf-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 18px;
  min-height: 28px;
  padding: 2px 4px 0;
  font-size: 12px;
  color: var(--argus-ink-2);
}
.pf-foot__items {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 16px;
  min-width: 0;
}
.pf-foot__items span { white-space: nowrap; }
.pf-foot__items b { font-weight: 600; color: var(--argus-ink); font-variant-numeric: tabular-nums; }
.pf-foot__meta {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  margin-left: auto;
}
.pf-foot__warn {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--argus-danger);
}
.pf-foot__live {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  color: var(--argus-ink-3);
  font-variant-numeric: tabular-nums;
}
.pf-foot__live i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--argus-ink-3);
}
.pf-foot__live.is-on { color: var(--argus-ink-2); }
.pf-foot__live.is-on i { background: var(--argus-accent); box-shadow: 0 0 0 3px color-mix(in srgb, var(--argus-accent) 20%, transparent); }

/* 窄容器：设备栏折到顶部（由 PerfRail 的容器查询切换为横向条） */
@container pf (max-width: 760px) {
  .pf-body { flex-direction: column; min-height: 0; }
  .pf-foot__meta { margin-left: 0; }
  .pf-rail--skel { flex-direction: row; width: 100%; max-width: none; min-width: 0; }
  .pf-skel-row { width: 210px; flex: 0 0 210px; }
}

@media (prefers-reduced-motion: reduce) {
  .pf-sk { animation: none; }
}
</style>
