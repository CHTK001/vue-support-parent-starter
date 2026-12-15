<script setup lang="ts">
/**
 * 性能详情 · 网络。
 *
 * <p>收 / 发速率 + 趋势 + 网卡清单。清单来自台账 `serverHostNetworks`（含 WFP / QoS
 * 这类过滤器变体），这里只折叠成「一个物理适配器的基名」显示，避免同名网卡刷屏；
 * 速率与状态按后端原值呈现。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { catsOf, fmtRate, type PerfModel, type PerfNicRow } from "./model";

const props = defineProps<{ model: PerfModel }>();

const isDark = ref(false);
let observer: MutationObserver | null = null;
function syncTheme(): void {
  isDark.value = document.documentElement.classList.contains("dark");
}
onMounted(() => {
  syncTheme();
  observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});
onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});
const chartTheme = computed<"light" | "dark">(() => (isDark.value ? "dark" : "light"));

const chartable = computed(() => props.model.netHist.length >= 2);

/**
 * 折叠网卡：同一适配器的 WFP / QoS / Filter 变体会各占一条，只保留基名第一条，
 * 并合并「是否有 UP 的变体」作为链路状态（采集端对这些变体的状态不可靠）。
 */
const nics = computed<Array<PerfNicRow & { up: boolean }>>(() => {
  const map = new Map<string, PerfNicRow & { up: boolean }>();
  for (const n of props.model.nics || []) {
    const base = String(n.displayName || n.name || "")
      .replace(/-(WFP.*|QoS.*|Virtual WiFi.*|Native WiFi.*|LightWeight Filter.*)$/i, "")
      .trim();
    const key = (base || String(n.name || "")) + "|" + String(n.mac || "");
    const up = String(n.status || "").toUpperCase() === "UP";
    const cur = map.get(key);
    if (cur) {
      cur.up = cur.up || up;
      if (!cur.ipv4 && n.ipv4) cur.ipv4 = n.ipv4;
      if (!cur.speed && n.speed) cur.speed = n.speed;
    } else {
      map.set(key, { ...n, displayName: base, up });
    }
  }
  return [...map.values()];
});
</script>

<template>
  <div class="pdn">
    <div class="pdn-head">
      <span class="pdn-title">网络</span>
      <span class="pdn-model">全机合计</span>
    </div>
    <div class="pdn-bigrow">
      <b class="pdn-big pf-mono">{{ fmtRate(model.netRxKb) }}</b>
      <span class="pdn-sub">接收</span>
      <span class="pdn-sep">·</span>
      <b class="pdn-big2 pf-mono">{{ fmtRate(model.netTxKb) }}</b>
      <span class="pdn-sub">发送</span>
    </div>

    <div class="pdn-chart">
      <ReChart
        v-if="chartable"
        type="area"
        :categories="catsOf(model.netHist.length)"
        :series="[{ name: '接收', data: model.netHist }, { name: '发送', data: model.netHist.map(() => 0) }]"
        :theme="chartTheme"
        height="168px"
        :engine-selector="false"
      />
      <p v-else class="pdn-empty">采样中，至少需要两个数据点才显示曲线</p>
    </div>

    <!-- Argus perf_stats：左侧 figures（收/发速率），右侧 specs（链路/地址） -->
    <div class="pdn-layout">
      <section class="pdn-block pdn-block--specs">
        <header class="pdn-block__head">
          <strong>网络适配器</strong>
          <span class="pdn-block__hint">{{ nics.length }} 个</span>
        </header>
        <div v-if="nics.length" class="pdn-table" role="table" aria-label="网络适配器">
          <div class="pdn-row pdn-row--head" role="row">
            <span role="columnheader">适配器</span>
            <span role="columnheader">状态</span>
            <span role="columnheader">IPv4</span>
            <span role="columnheader">速率</span>
            <span role="columnheader">MAC</span>
          </div>
          <div v-for="(n, i) in nics" :key="i" class="pdn-row" role="row">
            <span class="pdn-nic" role="cell" :title="n.displayName || n.name">{{ n.displayName || n.name }}</span>
            <span role="cell">
              <span class="pdn-pill" :class="n.up ? 'is-up' : 'is-down'">{{ n.up ? "已连接" : "未连接" }}</span>
            </span>
            <span class="pf-mono" role="cell">{{ n.ipv4 || "—" }}</span>
            <span class="pf-mono" role="cell">{{ n.speed || "—" }}</span>
            <span class="pf-mono pdn-mac" role="cell" :title="n.mac">{{ n.mac || "—" }}</span>
          </div>
        </div>
        <p v-else class="pdn-empty pdn-empty--inline">该主机的采集通道没有回传网卡清单</p>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "../_profile-kit.scss";
.pdn { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
.pdn-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); flex-shrink: 0; }
.pdn-title { font-size: 26px; font-weight: 650; line-height: 1.15; color: var(--text-primary); white-space: nowrap; }
.pdn-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--text-tertiary); text-align: right; }
.pdn-bigrow { display: flex; align-items: baseline; gap: var(--space-2); flex-wrap: wrap; }
.pdn-big { font-size: 28px; font-weight: 650; line-height: 1; color: var(--text-primary); }
.pdn-big2 { font-size: 22px; font-weight: 600; color: var(--text-secondary); }
.pdn-sub { font-size: var(--font-size-small); color: var(--text-tertiary); }
.pdn-sep { color: var(--border-default); }
.pdn-head__meta { margin-left: auto; font-size: var(--font-size-caption); color: var(--text-tertiary); }
.pdn-chart { min-height: 170px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); padding: 14px 16px 16px; }
.pdn-block { display: flex; flex-direction: column; gap: var(--space-1); }
.pdn-layout { display: flex; gap: 28px; align-items: flex-start; }
.pdn-layout .pdn-block--specs { flex: 1 1 0; min-width: 0; }
@media (max-width: 900px) {
  .pdn-layout { flex-direction: column; gap: 20px; }
  .pdn-layout .pdn-block--specs { width: 100%; }
}
.pdn-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdn-block__hint { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdn-table { display: flex; flex-direction: column; border: 1px solid var(--border-subtle); border-radius: var(--radius-md); overflow: hidden; background: var(--bg-container); }
.pdn-row {
  display: grid;
  grid-template-columns: minmax(180px, 1.6fr) 90px 110px 90px minmax(120px, 0.9fr);
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-top: 1px solid var(--border-subtle);
  font-size: var(--font-size-small);
  color: var(--text-secondary);
}
.pdn-row:first-child { border-top: 0; }
.pdn-row--head { background: var(--bg-fill); color: var(--text-tertiary); font-size: var(--font-size-caption); font-weight: 600; }
.pdn-row:not(.pdn-row--head):hover { background: var(--bg-hover); }
.pdn-nic { color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdn-mac { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdn-pill { display: inline-block; padding: 0 var(--space-2); border-radius: var(--radius-sm); font-size: var(--font-size-caption); }
.pdn-pill.is-up { color: var(--pulse-online); background: var(--sev-p3-bg); }
.pdn-pill.is-down { color: var(--text-tertiary); background: var(--bg-fill); }
.pdn-empty { display: grid; place-items: center; min-height: 140px; margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); }
.pdn-empty--inline { min-height: 0; place-items: start; padding: var(--space-1) 0; }
@media (max-width: 760px) {
  .pdn-row { grid-template-columns: 1fr 1fr; row-gap: var(--space-1); }
  .pdn-row--head { display: none; }
}
</style>
