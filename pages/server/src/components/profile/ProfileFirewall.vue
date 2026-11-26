<script setup lang="ts">
/** 防火墙规则阅读：先判断方向和动作，再核对协议、端口与原始字段。 */
import { computed, ref } from 'vue';
import HostRecordWorkspace from '../HostRecordWorkspace.vue';
import type { HostRecord } from '../HostRecordWorkspace.types';
import ProfileSectionShell from './ProfileSectionShell.vue';
import type { StripItem } from './types';
const props = withDefaults(defineProps<{ rows: Record<string, any>[]; keyword?: string; loading?: boolean; error?: string; paged?: boolean; page?: number; pageSize?: number; total?: number; truncated?: boolean }>(), { keyword: '', loading: false, error: '', paged: true, page: 1, pageSize: 10, total: 0, truncated: false });
const emit = defineEmits<{ search: [keyword: string]; commit: [keyword: string]; page: [delta: number]; refresh: [] }>();
type Direction = 'in' | 'out' | 'unknown';
type Action = 'allow' | 'deny' | 'unknown';
const direction = ref('all'), action = ref('all');
function directionOf(value: unknown): Direction {
  const text = String(value ?? '').trim().toLowerCase();
  if (/^(in|inbound|input|ingress)$|入站|入方向/.test(text)) return 'in';
  if (/^(out|outbound|output|egress)$|出站|出方向/.test(text)) return 'out';
  return 'unknown';
}
function actionOf(value: unknown): Action {
  const text = String(value ?? '').trim().toLowerCase();
  if (/^(allow|permit|accept|allowin|allowout)$|允许|放行/.test(text)) return 'allow';
  if (/^(deny|block|drop|reject)$|拒绝|阻止|丢弃/.test(text)) return 'deny';
  return 'unknown';
}
const directionLabel = (value: unknown) => ({in: '入站', out: '出站', unknown: '方向未识别'})[directionOf(value)];
const actionLabel = (value: unknown) => ({allow: '放行', deny: '阻止 / 拒绝', unknown: '动作未识别'})[actionOf(value)];
const view = computed(() => props.rows.map((raw, index) => ({raw, index, direction: directionOf(raw.direction), action: actionOf(raw.action)})));
const filters = computed(() => [{key: 'all', label: '全部动作', count: view.value.length}, {key: 'allow', label: '放行', count: view.value.filter(r => r.action === 'allow').length}, {key: 'deny', label: '阻止 / 拒绝', count: view.value.filter(r => r.action === 'deny').length}, {key: 'unknown', label: '未识别', count: view.value.filter(r => r.action === 'unknown').length}]);
const records = computed<HostRecord[]>(() => view.value.filter(r => (direction.value === 'all' || r.direction === direction.value) && (action.value === 'all' || r.action === action.value)).map(r => ({ key: `${r.raw.name}-${r.index}`, title: String(r.raw.name || r.raw.chain || '未命名规则'), subtitle: [directionLabel(r.raw.direction), r.raw.protocol || '协议未采集', r.raw.localPort].filter(v => v != null).join(' · '), icon: r.direction === 'in' ? 'Download' : r.direction === 'out' ? 'Upload' : 'QuestionFilled', status: actionLabel(r.raw.action), tone: r.action === 'allow' ? 'ok' : r.action === 'deny' ? 'bad' : 'mute', raw: r.raw, fields: [{label: '方向原值', value: r.raw.direction}, {label: '动作原值', value: r.raw.action}, {label: '协议', value: r.raw.protocol}, {label: '本地端口', value: r.raw.localPort, mono: true}, {label: '配置文件', value: r.raw.profile}, {label: '规则链', value: r.raw.chain, mono: true}] })));
const strip = computed<StripItem[]>(() => [{label: '规则', value: `${props.paged ? props.total : props.rows.length} 条`}, {label: '本页放行', value: `${view.value.filter(r => r.action === 'allow').length} 条`, tone: 'ok'}, {label: '本页阻止 / 拒绝', value: `${view.value.filter(r => r.action === 'deny').length} 条`, tone: 'bad'}, {label: '本页未识别动作', value: `${view.value.filter(r => r.action === 'unknown').length} 条`}]);
</script>
<template>
  <ProfileSectionShell class="pfs--record" :strip="strip" :keyword="keyword" keyword-placeholder="规则名 / 链 / 方向 / 动作 / 协议 / 端口" :loading="loading" :error="error" :has-rows="view.length > 0" empty-text="该主机未上报防火墙规则" unit="条规则" :paged="paged" :page="page" :page-size="pageSize" :total="total" :truncated="truncated" @search="(kw: string) => emit('search', kw)" @commit="(kw: string) => emit('commit', kw)" @page="(delta: number) => emit('page', delta)" @refresh="emit('refresh')">
    <div class="fw-workspace">
      <div class="fw-filters"><div role="group" aria-label="规则动作"><button v-for="filter in filters" :key="filter.key" type="button" :class="`is-${filter.key}`" :aria-pressed="action === filter.key" @click="action = filter.key">{{ filter.label }}<b>{{ filter.count }}</b></button></div><el-select v-model="direction" aria-label="规则方向"><el-option v-for="filter in [{key:'all',label:'全部方向'},{key:'in',label:'入站'},{key:'out',label:'出站'},{key:'unknown',label:'未识别方向'}]" :key="filter.key" :value="filter.key" :label="filter.label" /></el-select></div>
      <HostRecordWorkspace :records="records" label="防火墙规则" empty-text="本页没有匹配规则，可调整方向或动作筛选">
        <template #detail-head="{row}"><div class="fw-rule-head"><span :class="`is-${actionOf(row.action)}`"><ReIcon name="Lock" :size="26" /></span><div><small>规则匹配上下文</small><h3>{{ row.name || row.chain || '未命名规则' }}</h3><p>{{ row.profile || '配置文件未采集' }}</p></div><b :class="`is-${actionOf(row.action)}`">{{ actionLabel(row.action) }}</b></div><div class="fw-route"><span><ReIcon :name="directionOf(row.direction) === 'out' ? 'Upload' : 'Download'" :size="17" />{{ directionLabel(row.direction) }}</span><ReIcon name="ArrowRight" :size="15" /><span>{{ row.protocol || '协议未采集' }}<small>协议</small></span><ReIcon name="ArrowRight" :size="15" /><span>{{ row.localPort ?? '端口未采集' }}<small>本地端口</small></span></div></template>
        <template #actions><span class="fw-note"><ReIcon name="InfoFilled" :size="14" />只读规则清单 · 筛选与统计仅针对当前页，实际生效顺序以主机为准</span></template>
      </HostRecordWorkspace>
    </div>
  </ProfileSectionShell>
</template>
<style scoped>
.fw-workspace { display:flex; flex-direction:column; gap:var(--space-3); height:100%; min-height:0; overflow:hidden; color:var(--text-primary); }
.fw-filters { display:flex; flex-wrap:wrap; align-items:center; gap:var(--space-2); flex:none; }.fw-filters > div[role=group] { display:flex; flex-wrap:wrap; gap:var(--space-1); background:var(--bg-elevated); border-radius:var(--radius-md); padding:3px; }.fw-filters button { display:inline-flex; align-items:center; gap:var(--space-2); min-height:var(--control-height-sm); padding:var(--space-1) var(--space-2); border:1px solid transparent; border-radius:var(--radius-sm); background:transparent; font:inherit; font-size:var(--font-size-small); color:var(--text-secondary); cursor:pointer; }.fw-filters button b { font-weight:500; color:var(--text-tertiary); }.fw-filters button[aria-pressed=true] { background:var(--bg-container); border-color:var(--border-default); box-shadow:var(--shadow-sm); color:var(--brand-600); }.fw-filters .el-select { width:150px; margin-left:auto; }.fw-filters button.is-allow[aria-pressed=true] { color:var(--sev-p3-text); }.fw-filters button.is-deny[aria-pressed=true] { color:var(--status-error-text); }
.fw-rule-head { display:flex; align-items:center; gap:var(--space-3); }.fw-rule-head > span { display:grid; place-items:center; width:48px; height:52px; border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-container); flex:none; }.fw-rule-head > div { flex:1; min-width:0; }.fw-rule-head small,.fw-rule-head p { font-size:var(--font-size-caption); color:var(--text-tertiary); }.fw-rule-head h3 { margin:var(--space-1) 0; font-size:var(--font-size-title); font-weight:600; overflow-wrap:anywhere; }.fw-rule-head p { margin:0; }.fw-rule-head > b { font-weight:500; font-size:var(--font-size-small); }.is-allow { color:var(--sev-p3-text); }.is-deny { color:var(--status-error-text); }.is-unknown { color:var(--text-tertiary); }
.fw-route { display:flex; align-items:center; gap:var(--space-3); margin-top:var(--space-4); padding-top:var(--space-4); border-top:1px solid var(--border-default); color:var(--text-tertiary); }.fw-route > span { display:flex; flex:1; align-items:center; justify-content:center; flex-wrap:wrap; gap:var(--space-2); min-width:0; color:var(--text-primary); font-size:var(--font-size-body); overflow-wrap:anywhere; }.fw-route small { color:var(--text-tertiary); font-size:var(--font-size-caption); }.fw-note { display:inline-flex; align-items:center; gap:var(--space-2); font-size:var(--font-size-caption); line-height:1.8; color:var(--text-tertiary); }
button:focus-visible { outline:2px solid var(--brand-500); outline-offset:2px; }
@media(max-width:600px) { .fw-workspace { height:auto; min-height:100%; overflow:visible; }.fw-rule-head { flex-wrap:wrap; }.fw-route { gap:var(--space-1); }.fw-rule-head h3 { font-size:var(--font-size-body); } }
</style>
