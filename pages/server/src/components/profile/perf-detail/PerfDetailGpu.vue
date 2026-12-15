<script setup lang="ts">
import { computed } from "vue";
import { clampPct, fmt1, type PerfModel } from "./model";

const props = defineProps<{ model: PerfModel }>();

const specs = computed<Array<{ label: string; value: string }>>(() => {
  const m = props.model;
  return [
    { label: "型号", value: m.gpuText?.trim() || "通道未提供" },
    { label: "占用", value: m.gpuPercent == null ? "通道未提供" : `${fmt1(clampPct(m.gpuPercent))}%` },
    { label: "温度", value: m.gpuTempC == null ? "通道未提供" : `${fmt1(m.gpuTempC)} ℃` },
    { label: "功耗", value: m.gpuPowerW == null ? "通道未提供" : `${fmt1(m.gpuPowerW)} W` },
    { label: "专用显存", value: "通道未提供" },
    { label: "驱动版本", value: "见「GPU」分区" },
  ];
});
const engines = ["3D", "Copy", "Video Decode", "Video Encode"];
</script>

<template>
  <div class="pdg">
    <div class="pdg-head">
      <span class="pdg-title">GPU</span>
      <span class="pdg-model">GPU 占用</span>
    </div>
    <div class="pdg-bigrow">
      <b class="pdg-big pf-mono">{{ model.gpuPercent == null ? "—" : fmt1(clampPct(model.gpuPercent)) }}<small v-if="model.gpuPercent != null">%</small></b>
      <span class="pdg-sub">{{ model.gpuText?.trim() || "显示适配器型号未采集" }}</span>
    </div>

    <div class="pdg-note">
      <ReIcon name="InfoFilled" :size="14" />
      <span>当前采集通道只回传显示适配器型号；占用 / 温度 / 功耗 / 显存需要 GPU 厂商 SDK（或管理员权限的 WMI 计数器），尚未接入。</span>
    </div>

    <div class="pdg-layout">
      <section class="pdg-block pdg-block--specs">
        <header class="pdg-block__head"><strong>适配器信息</strong></header>
        <dl class="pdg-specs">
          <div v-for="s in specs" :key="s.label"><dt>{{ s.label }}</dt><dd :class="{ 'is-dim': s.value === '通道未提供' }">{{ s.value }}</dd></div>
        </dl>
      </section>
      <section class="pdg-block pdg-block--engines">
        <header class="pdg-block__head"><strong>引擎占用</strong></header>
        <div class="pdg-engines">
          <div v-for="e in engines" :key="e" class="pdg-engine">
            <span class="pdg-engine__name">{{ e }}</span>
            <span class="pdg-engine__bar" aria-hidden="true"></span>
            <span class="pdg-engine__val">通道未提供</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "../_profile-kit.scss";
.pdg { display: flex; flex-direction: column; gap: var(--space-2); min-height: 0; }
.pdg-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--space-4); flex-shrink: 0; }
.pdg-title { font-size: 26px; font-weight: 650; line-height: 1.15; color: var(--text-primary); white-space: nowrap; }
.pdg-model { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; color: var(--text-tertiary); text-align: right; }
.pdg-bigrow { display: flex; align-items: baseline; gap: var(--space-2); flex-wrap: wrap; }
.pdg-big { font-size: 34px; font-weight: 650; line-height: 1; color: var(--text-primary); }
.pdg-big small { margin-left: 4px; font-size: var(--font-size-title); color: var(--text-secondary); }
.pdg-sub { font-size: var(--font-size-small); color: var(--text-tertiary); }
.pdg-note {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--sev-p3-border);
  border-radius: 8px;
  background: var(--sev-p3-bg);
  color: var(--text-secondary);
  font-size: var(--font-size-caption);
  line-height: 1.6;
}
.pdg-layout { display: flex; gap: 28px; align-items: flex-start; }
.pdg-block { display: flex; flex-direction: column; gap: var(--space-1); min-width: 0; }
.pdg-block--specs { flex: 1 1 0; }
.pdg-block--engines { flex: 1 1 0; }
.pdg-block__head { display: flex; align-items: center; gap: var(--space-2); color: var(--text-secondary); font-size: var(--font-size-small); }
.pdg-specs { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; margin: 0; }
.pdg-specs > div { display: flex; flex-direction: column; gap: 1px; padding: var(--space-1) var(--space-2); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-container); min-width: 0; }
.pdg-specs dt { font-size: 10.5px; color: var(--text-tertiary); }
.pdg-specs dd { margin: 0; font-size: var(--font-size-small); color: var(--text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pdg-specs dd.is-dim { color: var(--text-tertiary); }
.pdg-engines { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-2); border: 1px solid var(--border-subtle); border-radius: 8px; background: var(--bg-container); }
.pdg-engine { display: grid; grid-template-columns: 110px 1fr 90px; align-items: center; gap: var(--space-2); font-size: var(--font-size-small); color: var(--text-secondary); min-height: 24px; }
.pdg-engine__bar { height: 6px; border-radius: 3px; background: var(--bg-fill); }
.pdg-engine__val { text-align: right; font-size: var(--font-size-caption); color: var(--text-tertiary); }
@media (max-width: 900px) {
  .pdg-layout { flex-direction: column; gap: 20px; }
  .pdg-block--specs, .pdg-block--engines { width: 100%; }
}
</style>
