<script setup lang="ts">
/**
 * 性能详情（下钻页）。
 *
 * <p>左侧是五项指标导航（CPU / 内存 / 磁盘 / 网络 / GPU，各带当前读数），右侧渲染对应
 * 子视图。子视图由 `perf-detail/` 下的五个组件承担，各自只负责渲染，不发请求。</p>
 *
 * <p>切页签不卸载整页数据：同一份 `model` 传下去，导航读数与子视图永远同源。</p>
 *
 * @author CH
 * @since 4.0.0.58
 */
import { computed, ref, watch } from "vue";
import { clampPct, fmt1, fmtMb, fmtRate, type PerfModel } from "./perf-detail/model";
import PerfDetailCpu from "./perf-detail/PerfDetailCpu.vue";
import PerfDetailMemory from "./perf-detail/PerfDetailMemory.vue";
import PerfDetailDisk from "./perf-detail/PerfDetailDisk.vue";
import PerfDetailNet from "./perf-detail/PerfDetailNet.vue";
import PerfDetailGpu from "./perf-detail/PerfDetailGpu.vue";

type SectionKey = "cpu" | "mem" | "disk" | "net" | "gpu";

const props = withDefaults(defineProps<{
  model: PerfModel;
  /** 处理器型号（台账拿不到就空，卡片会显示未采集） */
  cpuName?: string;
  /** 打开时默认选中的指标 */
  initial?: SectionKey;
}>(), { cpuName: "", initial: "cpu" });

const section = ref<SectionKey>(props.initial);
watch(() => props.initial, v => { section.value = v; });

/** 左侧导航项：名称 + 当前读数（读不到写「—」） */
const navItems = computed<Array<{ key: SectionKey; label: string; icon: string; value: string }>>(() => {
  const m = props.model;
  return [
    { key: "cpu", label: "CPU", icon: "Cpu", value: m.cpuUsage == null ? "—" : `${fmt1(clampPct(m.cpuUsage))}%` },
    {
      key: "mem",
      label: "内存",
      icon: "Coin",
      value: m.memPercent != null
        ? `${fmt1(clampPct(m.memPercent))}%`
        : (m.memUsedMb != null && m.memTotalMb != null ? `${fmtMb(m.memUsedMb)} / ${fmtMb(m.memTotalMb)}` : "—"),
    },
    { key: "disk", label: "磁盘", icon: "Files", value: fmtRate(m.diskReadKbs) },
    { key: "net", label: "网络", icon: "Connection", value: fmtRate(m.netRxKb) },
    { key: "gpu", label: "GPU", icon: "Monitor", value: m.gpuPercent == null ? "—" : `${fmt1(clampPct(m.gpuPercent))}%` },
  ];
});
</script>

<template>
  <div class="pfd">
    <nav class="pfd-rail" role="tablist" aria-label="性能指标">
      <button
        v-for="n in navItems"
        :key="n.key"
        type="button"
        role="tab"
        :aria-selected="section === n.key"
        :class="['pfd-rail__item', { on: section === n.key }]"
        @click="section = n.key"
      >
        <ReIcon :name="n.icon" :size="15" class="pfd-rail__icon" />
        <span class="pfd-rail__label">{{ n.label }}</span>
        <span class="pfd-rail__value pf-mono">{{ n.value }}</span>
      </button>
    </nav>

    <div class="pfd-body">
      <PerfDetailCpu v-if="section === 'cpu'" :model="model" :cpu-name="cpuName" />
      <PerfDetailMemory v-else-if="section === 'mem'" :model="model" />
      <PerfDetailDisk v-else-if="section === 'disk'" :model="model" />
      <PerfDetailNet v-else-if="section === 'net'" :model="model" />
      <PerfDetailGpu v-else :model="model" />
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "./_profile-kit.scss";
.pfd {
  display: flex;
  gap: 14px;
  min-height: 0;
  flex: 1 1 auto;
}
.pfd-rail {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: none;
  /* Argus theme.json deviceRailWidth=248（性能详情左栏同源） */
  width: 248px;
  padding: var(--space-1);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
  align-self: flex-start;
}
.pfd-rail__item {
  display: grid;
  grid-template-columns: 18px 1fr auto;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-2);
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font: inherit;
  font-size: var(--font-size-small);
  text-align: left;
  cursor: pointer;
}
.pfd-rail__item:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.pfd-rail__item.on {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}
.pfd-rail__item:focus-visible {
  outline: var(--focus-ring);
  outline-offset: -2px;
}
.pfd-rail__icon { color: inherit; }
.pfd-rail__label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pfd-rail__value { font-size: var(--font-size-caption); color: var(--text-tertiary); }
.pfd-rail__item.on .pfd-rail__value { color: var(--brand-600); }
.pfd-body {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  /* Argus device_view：pt 16 / px 20 / pb 20（详情卡内边距同源） */
  padding: 16px 20px 20px;
  box-sizing: border-box;
}
@media (max-width: 900px) {
  .pfd { flex-direction: column; }
  .pfd-rail { width: auto; align-self: stretch; flex-direction: row; overflow-x: auto; }
  .pfd-rail__item { flex: 1 0 auto; }
}
</style>
