<script setup lang="ts">
/**
 * 性能页左栏：设备清单（Argus `performance_rail_view.rs`）。
 *
 * <p>行高 58、左内边距 12、右侧 76×40 预览框、行距 4、圆角 6；选中行浮起（layer-strong + stroke）
 * 并在最左贴一条 3×18 的强调色竖条。</p>
 */
import PerfSpark from "./PerfSpark.vue";
import type { PerfDevice } from "./types";

withDefaults(defineProps<{
  devices: PerfDevice[];
  activeKey: string;
}>(), {});

const emit = defineEmits<{ pick: [key: string] }>();
</script>

<template>
  <nav class="pf-rail" aria-label="性能设备">
    <button
      v-for="d in devices"
      :key="d.key"
      type="button"
      class="pf-rail__row"
      :class="{ 'is-on': d.key === activeKey }"
      :aria-pressed="d.key === activeKey"
      :data-device="d.key"
      :title="`${d.title} ${d.sub}`"
      @click="emit('pick', d.key)"
    >
      <span class="pf-rail__text">
        <span class="pf-rail__title">{{ d.title }}</span>
        <span class="pf-rail__sub">{{ d.sub }}</span>
      </span>
      <span class="pf-rail__preview" :style="{ borderColor: `color-mix(in srgb, ${d.color} 45%, transparent)` }">
        <PerfSpark :values="d.preview" :values2="d.preview2" :color="d.color" :max="d.previewMax" />
      </span>
    </button>
  </nav>
</template>

<style scoped>
.pf-rail {
  flex: 0 0 auto;
  width: 260px;
  min-width: 208px;
  max-width: 300px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 2px 2px 2px 0;
  scrollbar-width: thin;
}
.pf-rail__row {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 58px;
  padding: 8px 8px 8px 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--argus-ink);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}
.pf-rail__row:hover { background: var(--argus-hover); }
.pf-rail__row:focus-visible { outline: 2px solid var(--argus-accent); outline-offset: 1px; }
.pf-rail__row.is-on {
  border-color: var(--argus-stroke);
  background: var(--argus-layer-strong);
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.06);
}
.pf-rail__row.is-on::before {
  content: "";
  position: absolute;
  left: -1px;
  top: calc(50% - 9px);
  width: 3px;
  height: 18px;
  border-radius: 2px;
  background: var(--argus-accent);
}
.pf-rail__text {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.pf-rail__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--argus-ink);
}
.pf-rail__sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  line-height: 1.4;
  color: var(--argus-ink-2);
  font-variant-numeric: tabular-nums;
}
.pf-rail__preview {
  flex: 0 0 auto;
  width: 76px;
  height: 40px;
  border: 1px solid;
  border-radius: 3px;
  overflow: hidden;
  background: var(--argus-layer);
}

/* 窄容器：设备清单折成横向条（Argus compact_device_layout） */
@container pf (max-width: 760px) {
  .pf-rail {
    width: 100%;
    max-width: none;
    min-width: 0;
    flex-direction: row;
    overflow-x: auto;
    overflow-y: hidden;
    padding-bottom: 4px;
  }
  .pf-rail__row { width: 210px; flex: 0 0 210px; }
}
</style>
