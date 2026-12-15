<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ReChart from "@repo/ui/re-chart";
import { message } from "@repo/core";
import { catsOf, fmtRate, type PerfModel, type PerfNicRow } from "./model";
import { copyText } from "../useRowContextMenu";

const props = defineProps<{ model: PerfModel }>();

const isDark = ref(false);
let observer: MutationObserver | null = null;
function syncTheme(): void { isDark.value = document.documentElement.classList.contains("dark"); }
onMounted(() => {
  syncTheme();
  observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
});
onBeforeUnmount(() => observer?.disconnect());
const chartTheme = computed<"light" | "dark">(() => (isDark.value ? "dark" : "light"));

const chartable = computed(() => props.model.netRxHist.length >= 2 || props.model.netTxHist.length >= 2);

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

const specs = computed(() => nics.value.slice(0, 6).map(n => ({
  label: n.displayName || n.name || "适配器",
  value: [n.up ? "已连接" : "未连接", n.ipv4 || "—", n.speed || "—"].filter(Boolean).join(" · "),
})));

async function onCopyAddress(value: string | undefined, what: string): Promise<void> {
  const text = String(value ?? "").trim();
  if (!text) return;
  const ok = await copyText(text);
  if (ok) message.success(`${what}已复制`);
  else message.warning(`${what}复制失败`);
}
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
      <ReChart v-if="chartable" type="area" :categories="catsOf(Math.max(model.netRxHist.length, model.netTxHist.length))" :series="[{ name: '接收', data: model.netRxHist }, { name: '发送', data: model.netTxHist }]" :theme="chartTheme" height="168px" :engine-selector="false" />
      <p v-else class="pdn-empty">暂无趋势数据，至少需要两个数据点才显示曲线</p>
    </div>

    <div class="pdn-layout">
      <div class="pdn-figures">
        <div class="pdn-stat">
          <span class="pdn-stat__title">接收</span>
          <b class="pdn-stat__value pf-mono">{{ fmtRate(model.netRxKb) }}</b>
        </div>
        <div class="pdn-stat">
          <span class="pdn-stat__title">发送</span>
          <b class="pdn-stat__value pf-mono">{{ fmtRate(model.netTxKb) }}</b>
        </div>
      </div>
      <section class="pdn-block pdn-block--specs">
        <header class="pdn-block__head"><strong>网络适配器</strong><span class="pdn-block__hint">{{ nics.length }} 个</span></header>
        <div v-if="nics.length" class="pdn-table" role="table" aria-label="网络适配器">
          <div class="pdn-row pdn-row--head" role="row">
            <span role="columnheader">适配器</span><span role="columnheader">状态</span><span role="columnheader">IPv4</span><span role="columnheader">速率</span><span role="columnheader">MAC</span>
          </div>
          <div v-for="(n, i) in nics" :key="i" class="pdn-row" role="row">
            <span class="pdn-nic" role="cell" :title="n.displayName || n.name">{{ n.displayName || n.name }}</span>
            <span role="cell"><span class="pdn-pill" :class="n.up ? 'is-up' : 'is-down'">{{ n.up ? "已连接" : "未连接" }}</span></span>
            <span class="pf-mono pdn-addr" role="cell">
              <span class="pdn-addr__text" :title="n.ipv4">{{ n.ipv4 || "—" }}</span>
              <button v-if="n.ipv4" type="button" class="pdn-copy" :aria-label="`复制 IPv4 ${n.ipv4}`" title="复制 IPv4" @click="onCopyAddress(n.ipv4, 'IPv4 地址')"><ReIcon name="CopyDocument" :size="13" /></button>
            </span>
            <span class="pf-mono" role="cell">{{ n.speed || "—" }}</span>
            <span class="pf-mono pdn-addr pdn-mac" role="cell" :title="n.mac">
              <span class="pdn-addr__text">{{ n.mac || "—" }}</span>
              <button v-if="n.mac" type="button" class="pdn-copy" :aria-label="`复制 MAC ${n.mac}`" title="复制 MAC" @click="onCopyAddress(n.mac, 'MAC 地址')"><ReIcon name="CopyDocument" :size="13" /></button>
            </span>
          </div>
        </div>
        <p v-else class="pdn-empty pdn-empty--inline">该主机的采集通道没有回传网卡清单</p>
        <dl v-if="specs.length" class="pdn-specs">
          <div v-for="s in specs" :key="s.label"><dt>{{ s.label }}</dt><dd>{{ s.value }}</dd></div>
        </dl>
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
.pdn-chart { min-height: 168px; border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); padding: 14px 16px 16px; }
.pdn-empty { display: grid; place-items: center; min-height: 140px; margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); }
.pdn-empty--inline { min-height: 0; place-items: start; padding: var(--space-1) 0; }
.pdn-layout { display: flex; gap: 28px; align-items: flex-start; margin-top: 20px; }
.pdn-figures { flex: 1 1 0; min-width: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 14px 20px; }
.pdn-stat { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.pdn-stat__title { font-size: 12px; color: var(--text-tertiary); line-height: 1.4; }
.pdn-stat__value { font-size: 20px; font-weight: 600; line-height: 1.2; color: var(--text-primary); white-space: nowrap; font-variant-numeric: tabular-nums; }
.pdn-block { display: flex; flex-direction: column; gap: var(--space-1); }
.pdn-block--specs { flex: 1.1 1 0; min-width: 0; }
.pdn-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdn-block__hint { margin-left: auto; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.pdn-table { display: flex; flex-direction: column; border: 1px solid var(--border-subtle); border-radius: 8px; overflow: hidden; background: var(--bg-container); }
.pdn-row { display: grid; grid-template-columns: minmax(180px, 1.6fr) 90px 110px 90px minmax(120px, 0.9fr); align-items: center; gap: var(--space-2); padding: var(--space-2) var(--space-3); border-top: 1px solid var(--border-subtle); font-size: var(--font-size-small); color: var(--text-secondary); }
.pdn-row:first-child { border-top: 0; }
.pdn-row--head { background: var(--bg-fill); color: var(--text-tertiary); font-size: var(--font-size-caption); font-weight: 600; }
.pdn-row:not(.pdn-row--head):hover { background: var(--bg-hover); }
.pdn-nic { color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdn-addr { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.pdn-addr__text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdn-copy {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  margin: -2px 0;
  padding: 0;
  flex: none;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}
.pdn-copy:hover { background: var(--bg-hover); color: var(--text-primary); }
.pdn-copy:active { background: var(--bg-active); color: var(--text-tertiary); }
.pdn-copy:focus-visible { outline: var(--focus-ring); outline-offset: -2px; }
.pdn-mac { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdn-pill { display: inline-block; padding: 0 var(--space-2); border-radius: var(--radius-sm); font-size: var(--font-size-caption); }
.pdn-pill.is-up { color: var(--pulse-online); background: var(--sev-p3-bg); }
.pdn-pill.is-down { color: var(--text-tertiary); background: var(--bg-fill); }
.pdn-specs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; margin: var(--space-2) 0 0; }
.pdn-specs > div { display: flex; flex-direction: column; gap: 1px; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-container); min-width: 0; }
.pdn-specs dt { font-size: 10.5px; color: var(--text-tertiary); }
.pdn-specs dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 900px) {
  .pdn-layout { flex-direction: column; gap: 20px; }
  .pdn-figures, .pdn-block--specs { width: 100%; }
  .pdn-row { grid-template-columns: 1fr 1fr; row-gap: var(--space-1); }
  .pdn-row--head { display: none; }
}
</style>
