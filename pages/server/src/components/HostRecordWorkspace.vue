<script setup lang="ts">
/** 复用共享分栏画布，主机业务只提供对象、字段与操作插槽。 */
import { computed, ref, watch } from 'vue';
import { ReCanvasSplit } from '@repo/ui/re-page-kit';
import type { HostRecord } from './HostRecordWorkspace.types';
const props = withDefaults(defineProps<{ records: HostRecord[]; label: string; emptyText?: string }>(), { emptyText: '选择一个对象查看明细' });
const emit = defineEmits<{ pick: [row: Record<string, unknown>] }>();
function pick(key: string | number): void { picked.value = key; const next = props.records.find(r => String(r.key) === String(key)); if (next) emit('pick', next.raw); }
const picked = ref<string | number | null>(null);
watch(() => props.records, rows => { if (!rows.some(row => row.key === picked.value)) picked.value = rows[0]?.key ?? null; }, { immediate: true });
const active = computed(() => props.records.some(r => r.key === picked.value) ? picked.value : props.records[0]?.key ?? null);
const groups = computed(() => [{ key: 'records', label: props.label, rows: props.records }]);
const keyOf = (row: Record<string, unknown>) => String(row.key);
const record = (row: Record<string, unknown>) => row as unknown as HostRecord;
</script>
<template>
  <ReCanvasSplit class="host-records" :rows="records" :groups="groups" :row-key="keyOf" :active-key="active" :rail-width="300" :empty-text="emptyText" @pick="pick">
    <template #rail-head><div class="hr-list-label"><ReIcon name="Collection" :size="15" /><span>{{ label }}</span><b>{{ records.length }}</b><slot name="list-tools" /></div></template>
    <template #rail-item="{ row, picked }"><slot name="rail-item" :row="record(row).raw" :record="record(row)" :picked="picked"><span class="hr-item-icon" :class="`hr-tone-${record(row).tone || 'brand'}`"><ReIcon :name="record(row).icon || 'Document'" :size="19" /></span><span class="hr-item-text"><strong>{{ record(row).title }}</strong><small>{{ record(row).subtitle || record(row).status || '查看详细信息' }}</small></span><span v-if="record(row).status" class="hr-item-status" :class="`hr-tone-${record(row).tone || 'mute'}`"><i></i>{{ record(row).status }}</span></slot></template>
    <template #detail-head="{ row }"><slot name="detail-head" :row="record(row).raw" :record="record(row)"><div class="hr-object"><span class="hr-object-icon" :class="`hr-tone-${record(row).tone || 'brand'}`"><ReIcon :name="record(row).icon || 'Document'" :size="27" /></span><div><h3>{{ record(row).title }}</h3><p>{{ record(row).subtitle }}</p></div><span v-if="record(row).status" class="hr-state" :class="`hr-tone-${record(row).tone || 'mute'}`">{{ record(row).status }}</span></div></slot></template>
    <template #detail="{ row }"><slot :record="record(row)" :row="record(row).raw"><dl class="hr-fields"><div v-for="field in record(row).fields" :key="field.label"><dt>{{ field.label }}</dt><dd :class="{ 'hr-mono': field.mono }">{{ field.value == null || field.value === '' ? '未采集' : field.value }}</dd></div></dl></slot><p v-if="record(row).note" class="hr-note"><ReIcon name="InfoFilled" :size="15" />{{ record(row).note }}</p></template>
    <template v-if="$slots.actions" #detail-actions="{ row }"><div class="hr-actions"><slot name="actions" :record="record(row)" :row="record(row).raw" /></div></template>
  </ReCanvasSplit>
</template>
<style scoped>
.host-records { display: flex; flex: 1 1 0; min-height: 0; height: 100%; overflow: hidden; gap: var(--space-4); color: var(--text-primary); }
.host-records :deep(.pk-rail), .host-records :deep(.pk-detail) { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.host-records :deep(.pk-detail) { flex: 1 1 0; }
.host-records :deep(.pk-rail__head), .host-records :deep(.pk-detail__head), .host-records :deep(.pk-detail__foot) { flex: none; }
.host-records :deep(.pk-rail__body), .host-records :deep(.pk-detail__body) { flex: 1 1 0; min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable; }
.host-records :deep(.pk-rail), .host-records :deep(.pk-detail) { min-width: 0; border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); box-shadow: none; }
.host-records :deep(.pk-rail) { width: clamp(220px, 32%, 330px); flex: none; }.host-records :deep(.pk-rail__head) { padding: var(--space-3); border-bottom: 1px solid var(--border-default); }.host-records :deep(.pk-rail__group) { display: none; }
.host-records :deep(.pk-rail__item) { display: flex; gap: var(--space-3); align-items: center; width: 100%; padding: var(--space-3); border: 0; border-bottom: 1px solid var(--border-subtle); border-radius: 0; background: var(--bg-container); color: var(--text-secondary); text-align: left; }.host-records :deep(.pk-rail__item.is-picked) { background: var(--brand-50); box-shadow: inset 3px 0 var(--brand-500); color: var(--brand-600); }.host-records :deep(.pk-rail__item:hover) { background: var(--bg-hover); }
.host-records :deep(.pk-detail__head) { padding: var(--space-5); border-bottom: 1px solid var(--border-subtle); background: var(--bg-elevated); }.host-records :deep(.pk-detail__body) { padding: var(--space-5); }.host-records :deep(.pk-detail__foot) { padding: var(--space-4) var(--space-5); border-top: 1px solid var(--border-default); }
.hr-list-label { display: flex; align-items: center; gap: var(--space-2); font-size: var(--font-size-small); color: var(--text-secondary); }.hr-list-label b { margin-left: auto; font-weight: 500; color: var(--text-tertiary); }
.hr-item-icon, .hr-object-icon { display: grid; place-items: center; flex: none; width: 34px; height: 36px; border-radius: var(--radius-md); background: var(--bg-fill); color: var(--brand-600); }.hr-item-text { display: flex; flex: 1; flex-direction: column; gap: var(--space-1); min-width: 0; }.hr-item-text strong { font-size: var(--font-size-small); font-weight: 500; overflow-wrap: anywhere; }.hr-item-text small { font-size: var(--font-size-caption); color: var(--text-tertiary); overflow-wrap: anywhere; }
.hr-object { display: flex; align-items: center; gap: var(--space-3); min-width: 0; }.hr-object-icon { width: 48px; height: 52px; border: 1px solid var(--border-default); background: var(--bg-container); }.hr-object > div { min-width: 0; flex: 1; }.hr-object h3 { font-size: var(--font-size-title); margin: 0; font-weight: 600; overflow-wrap: anywhere; }.hr-object p { margin: var(--space-1) 0 0; color: var(--text-tertiary); font-size: var(--font-size-caption); overflow-wrap: anywhere; }.hr-state { padding: var(--space-1) var(--space-2); font-size: var(--font-size-caption); border: 1px solid currentColor; border-radius: var(--radius-sm); flex: none; }.hr-state-dot { width: 5px; height: 5px; background: currentColor; border-radius: var(--el-radius-full); flex: none; }
.hr-tone-ok { color: var(--sev-p3-text); }.hr-tone-warn { color: var(--sev-p2-text); }.hr-tone-bad { color: var(--status-error-text); }.hr-tone-brand { color: var(--brand-600); }.hr-tone-mute { color: var(--text-tertiary); }
.hr-item-status { display: inline-flex; align-items: center; justify-content: flex-end; gap: var(--space-1); max-width: 84px; flex: none; font-size: var(--font-size-caption); text-align: right; }.hr-item-status i { width: 5px; height: 5px; border-radius: var(--el-radius-full); background: currentColor; flex: none; }
.host-records :deep(.pk-rail__head) { background: var(--bg-elevated); }
.host-records :deep(.pk-rail__body) { padding: var(--space-2); }
.host-records :deep(.pk-rail__item) { min-height: 66px; margin-bottom: var(--space-1); border: 1px solid transparent; border-radius: var(--radius-md); }
.host-records :deep(.pk-rail__item.is-picked) { border-color: var(--brand-300); background: linear-gradient(100deg, var(--brand-100), var(--brand-50) 55%); box-shadow: inset 3px 0 var(--brand-500), var(--shadow-sm); }
.host-records :deep(.pk-detail) { box-shadow: var(--shadow-sm); }
.host-records :deep(.pk-detail__head) { background: linear-gradient(115deg, var(--brand-50), var(--bg-container) 65%); }
.hr-object-icon { box-shadow: var(--shadow-sm); color: var(--brand-600); }
.hr-fields > div { padding: var(--space-3); background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); }.hr-fields dd.hr-mono { font-size: var(--font-size-caption); }
.hr-actions { justify-content: flex-end; min-height: var(--control-height-md); }
.hr-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-4); margin: 0; }.hr-fields > div { min-width: 0; padding-bottom: var(--space-3); border-bottom: 1px solid var(--border-subtle); }.hr-fields dt { margin-bottom: var(--space-2); color: var(--text-tertiary); font-size: var(--font-size-caption); }.hr-fields dd { margin: 0; color: var(--text-secondary); font-size: var(--font-size-small); line-height: 1.8; overflow-wrap: anywhere; }.hr-mono { font-family: var(--font-family-mono); font-variant-numeric: tabular-nums; }.hr-note { display: flex; align-items: flex-start; gap: var(--space-2); padding: var(--space-3); margin: var(--space-5) 0 0; color: var(--text-tertiary); background: var(--bg-fill); border-radius: var(--radius-md); font-size: var(--font-size-caption); line-height: 1.8; }.hr-note > :first-child { flex: none; margin-top: 3px; }.hr-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
@media (max-width: 1000px) { .host-records :deep(.pk-rail) { width: 210px; }.hr-fields { grid-template-columns: 1fr; } }
@media (max-width: 650px) { .host-records { flex-direction: column; }.host-records :deep(.pk-rail) { width: 100%; height: 180px; max-height: 32%; }.host-records :deep(.pk-detail) { flex: 1 1 0; }.hr-object { flex-wrap: wrap; }.host-records :deep(.pk-detail__head), .host-records :deep(.pk-detail__body) { padding: var(--space-3); } }
.hr-item-icon.hr-tone-ok, .hr-state.hr-tone-ok { color: var(--sev-p3-text); background: var(--sev-p3-bg); border-color: var(--sev-p3-border); }
.hr-item-icon.hr-tone-warn, .hr-state.hr-tone-warn { color: var(--sev-p2-text); background: var(--sev-p2-bg); border-color: var(--sev-p2-border); }
.hr-item-icon.hr-tone-bad, .hr-state.hr-tone-bad { color: var(--status-error-text); background: var(--status-error-bg); border-color: var(--status-error-border); }
@media (max-width: 600px) { .host-records { flex: none; min-height: 580px; height: 580px; }.host-records :deep(.pk-rail) { flex: 0 0 155px; max-height: 155px; }.host-records :deep(.pk-detail__foot) { padding: var(--space-3); } }
</style>
