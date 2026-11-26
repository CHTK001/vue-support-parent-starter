<script setup lang="ts">
import { computed } from 'vue';
import type { Host } from '../views/AssetsView.vue';
import type { MetricRow } from './ScHostMetricsBar.types';
import { osIconSvg } from '../utils/osIcon';

/** 真实主机运行概览；各项操作沿用资产工作台的业务处理器。 */
const props = defineProps<{
  host: Host;
  online: number;
  protocol: string;
  group: string;
  delay: string;
  rows: MetricRow[];
  metrics: { key: string; label: string; value: number | null; detail: string }[];
}>();
defineEmits<{
  remote: [];
  files: [];
  metrics: [];
  edit: [];
  more: [event: MouseEvent];
  inspect: [kind: 'ports' | 'processes' | 'services' | 'network'];
}>();

const collection = computed(() => props.rows.find(row => row.label === '采集方式')?.value || '—');
const collectedAt = computed(() => props.rows.find(row => row.label === '最近采集')?.value || '—');
const inspections = [
  { kind: 'ports', icon: 'Connection', label: '端口与连接', description: '监听端口 · 活跃连接' },
  { kind: 'processes', icon: 'Cpu', label: '进程', description: '资源占用 · 运行状态' },
  { kind: 'services', icon: 'SetUp', label: '系统服务', description: '服务状态 · 启动方式' },
  { kind: 'network', icon: 'Share', label: '网络', description: '网卡地址 · 网络流量' },
] as const;

/** 刻度只表达当前百分比，不生成趋势或历史采样。 */
function activeSegments(value: number | null): number {
  return value == null ? 0 : Math.round(Math.max(0, Math.min(100, value)) * 0.4);
}
</script>

<template>
  <div class="asset-overview">
    <section class="asset-subject" aria-label="当前主机">
      <div class="asset-subject__main">
        <div class="asset-overview__identity">
          <span class="asset-overview__state" :class="{ 'is-online': online === 1 }"><i></i>{{ online === 1 ? '在线' : '离线' }}</span>
          <span v-if="host.serverHostStatus === 0" class="asset-overview__disabled">已禁用</span>
          <span class="asset-overview__group">{{ group }}</span>
          <span class="asset-subject__latency">响应 {{ delay }}</span>
        </div>
        <div class="asset-subject__heading">
          <span class="asset-subject__os" aria-hidden="true" v-html="osIconSvg(host.serverHostOsType)"></span>
          <div class="asset-overview__name">
            <h2>{{ host.serverHostName }}</h2>
            <p class="asset-subject__address"><span>{{ host.serverHostAddress }}<span class="asset-subject__port">:{{ host.serverHostPort }}</span></span><span class="asset-subject__protocol">{{ protocol.toUpperCase() }}</span></p>
          </div>
        </div>
        <div class="asset-subject__specs" aria-label="硬件规格">
          <span>{{ [host.serverHostOsType, host.serverHostOsVersion].filter(Boolean).join(' ') || '系统未识别' }}</span>
          <span v-if="host.serverHostCpuCores">{{ host.serverHostCpuCores }} 核 CPU</span>
          <span v-if="host.serverHostMemoryMb">{{ (host.serverHostMemoryMb / 1024).toFixed(1) }} GB 内存</span>
          <span v-if="host.serverHostDiskGb">{{ host.serverHostDiskGb }} GB 磁盘</span>
        </div>
        <p v-if="host.serverHostDescription" class="asset-subject__description">{{ host.serverHostDescription }}</p>
      </div>
      <div class="asset-overview__actions">
        <button type="button" class="asset-action asset-action--primary" @click="$emit('remote')"><ReIcon name="Position" :size="17" /><span>远程控制</span><ReIcon name="TopRight" :size="14" /></button>
        <button type="button" class="asset-action" @click="$emit('files')"><ReIcon name="FolderOpened" :size="17" /><span>文件管理</span></button>
        <button type="button" class="asset-action" @click="$emit('metrics')"><ReIcon name="TrendCharts" :size="17" /><span>指标监控</span></button>
        <div class="asset-subject__tools">
          <button type="button" class="asset-action asset-action--quiet" @click="$emit('edit')"><ReIcon name="Edit" :size="14" />编辑资料</button>
          <button type="button" class="asset-overview__more" aria-label="当前主机全部功能" @click="$emit('more', $event)"><ReIcon name="MoreFilled" :size="19" /></button>
        </div>
      </div>
    </section>

    <section class="asset-resources" aria-label="资源使用率">
      <div class="asset-section-label">
        <h3><ReIcon name="Odometer" :size="17" />运行资源</h3>
        <span>{{ collection }}<span class="asset-section-label__divider">/</span>{{ collectedAt === '—' ? '等待首次采集' : `最近采集 ${collectedAt}` }}</span>
      </div>
      <div class="asset-resource-grid">
        <button v-for="metric in metrics" :key="metric.key" type="button" class="asset-resource" :class="[`asset-resource--${metric.key}`, { 'is-empty': metric.value == null }]" @click="$emit('metrics')">
          <span class="asset-resource__identity"><span class="asset-resource__symbol"><ReIcon :name="metric.key === 'cpu' ? 'Cpu' : metric.key === 'mem' ? 'Coin' : 'Files'" :size="19" /></span><span><span class="asset-resource__label">{{ metric.label }}</span><span class="asset-resource__detail">{{ metric.value == null ? '等待采集' : metric.detail || '最近采集值' }}</span></span></span>
          <span class="asset-resource__value">{{ metric.value == null ? '—' : metric.value.toFixed(1) }}<small v-if="metric.value != null">%</small></span>
          <span class="asset-resource__meter" aria-hidden="true"><span class="asset-resource__segments"><i v-for="segment in 40" :key="segment" :class="{ 'is-filled': segment <= activeSegments(metric.value) }"></i></span><span class="asset-resource__scale"><span>0</span><span>50</span><span>100%</span></span></span>
          <ReIcon class="asset-resource__arrow" name="TopRight" :size="16" />
        </button>
      </div>
    </section>

    <section class="asset-inspect" aria-label="主机巡检">
      <div class="asset-section-label"><h3>主机巡检</h3><span>查看当前主机的运行明细</span></div>
      <div class="asset-inspect__grid">
        <button v-for="item in inspections" :key="item.kind" type="button" @click="$emit('inspect', item.kind)"><span class="asset-inspect__icon"><ReIcon :name="item.icon" :size="21" /></span><span class="asset-inspect__text"><strong>{{ item.label }}</strong><small>{{ item.description }}</small></span><ReIcon class="asset-inspect__arrow" name="ArrowRight" :size="12" /></button>
      </div>
    </section>

    <section class="asset-facts" aria-label="资产档案">
      <div class="asset-section-label"><h3>资产档案<span class="asset-facts__count">{{ rows.length }}</span></h3><span class="asset-overview__code" :title="host.serverHostCode || ''">{{ host.serverHostCode || `主机 #${host.id}` }}</span></div>
      <dl><div v-for="row in rows" :key="row.label"><dt>{{ row.label }}</dt><dd :class="{ 'is-mono': row.mono }" :title="row.tip || row.value">{{ row.value }}</dd></div></dl>
    </section>
  </div>
</template>

<style scoped>
.asset-overview { width: 100%; min-height: 100%; box-sizing: border-box; padding: 26px clamp(24px, 3vw, 48px) 24px; color: var(--text-primary); background: var(--bg-container); animation: asset-enter .3s var(--ease-out) both; }
.asset-subject { display: flex; justify-content: space-between; align-items: center; gap: 28px; padding-block: 0 22px; }
.asset-subject__main { min-width: 0; }
.asset-overview__identity { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; font-size: 12px; }
.asset-overview__state { display: inline-flex; align-items: center; gap: 7px; padding: 5px 9px; color: var(--text-secondary); background: var(--bg-fill); border: 1px solid var(--border-default); border-radius: var(--radius-sm); }
.asset-overview__state i { width: 6px; height: 6px; border-radius: var(--el-radius-full); background: var(--pulse-offline); }
.asset-overview__state.is-online { color: var(--sev-p3-text); background: var(--sev-p3-bg); border-color: var(--sev-p3-border); }
.asset-overview__state.is-online i { background: var(--pulse-online); }
.asset-overview__disabled { color: var(--status-error-text); }
.asset-overview__group { color: var(--text-secondary); }
.asset-subject__latency { color: var(--text-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }
.asset-subject__heading { display: flex; align-items: center; gap: 18px; margin-top: 19px; }
.asset-subject__os { display: grid; flex: none; place-items: center; width: 64px; height: 64px; background: var(--bg-elevated); border: 1px solid var(--border-default); border-radius: var(--radius-xl); box-shadow: var(--shadow-sm); }
.asset-subject__os :deep(svg) { width: 34px; height: 34px; }
.asset-overview__name { min-width: 0; }
.asset-overview__name h2 { margin: 0 0 9px; font-size: clamp(25px, 2.5vw, 36px); line-height: 1.2; letter-spacing: -.035em; font-weight: 650; overflow-wrap: anywhere; }
.asset-subject__address { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin: 0; font-size: 14px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
.asset-subject__port { color: var(--text-tertiary); }
.asset-subject__protocol { padding: 2px 6px; color: var(--brand-600); background: var(--brand-50); border: 1px solid var(--brand-100); border-radius: var(--radius-sm); font-size: 10px; font-weight: 600; }
.asset-subject__specs { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 0; margin-top: 19px; color: var(--text-secondary); font-size: 12px; }
.asset-subject__specs > span + span { margin-left: 13px; padding-left: 13px; border-left: 1px solid var(--border-default); }
.asset-subject__description { margin: 12px 0 0; color: var(--text-tertiary); font-size: 12px; line-height: 1.7; }
.asset-overview__actions { display: grid; flex: none; grid-template-columns: repeat(2, auto); gap: 9px; align-items: center; }
.asset-action { display: inline-flex; align-items: center; justify-content: center; gap: 9px; min-height: 39px; padding: 9px 14px; font: inherit; font-size: 12px; font-weight: 500; color: var(--text-secondary); background: var(--bg-container); border: 1px solid var(--border-default); border-radius: var(--radius-md); cursor: pointer; transition: background .15s var(--ease-out), border-color .15s var(--ease-out); }
.asset-action:hover { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-300); }
.asset-action--primary { grid-column: 1 / -1; justify-content: flex-start; min-height: 43px; color: var(--text-inverse); background: var(--brand-500); border-color: var(--brand-500); box-shadow: var(--shadow-brand); }
.asset-action--primary > :last-child { margin-left: auto; }
.asset-action--primary:hover { color: var(--text-inverse); background: var(--brand-600); border-color: var(--brand-600); }
.asset-subject__tools { display: flex; align-items: center; justify-content: flex-end; grid-column: 1 / -1; gap: 8px; }
.asset-action--quiet { min-height: 28px; padding: 3px 5px; border-color: transparent; background: transparent; font-size: 11px; }
.asset-overview__more { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; color: var(--text-secondary); background: transparent; border: 0; border-radius: var(--radius-sm); cursor: pointer; }
.asset-overview__more:hover { color: var(--brand-600); background: var(--brand-50); }
.asset-section-label { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 15px; }
.asset-section-label h3 { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 14px; font-weight: 600; }
.asset-section-label > span { color: var(--text-tertiary); font-size: 11px; }
.asset-section-label__divider { margin-inline: 10px; color: var(--border-default); }
.asset-resources { border: 1px solid var(--border-default); border-radius: var(--radius-lg); overflow: hidden; background: var(--bg-elevated); }
.asset-resources > .asset-section-label { min-height: 48px; margin: 0; padding: 0 20px; border-bottom: 1px solid var(--border-default); }
.asset-resource-grid { display: flex; flex-direction: column; }
.asset-resource { display: grid; grid-template-columns: minmax(180px, 1fr) 105px minmax(140px, 1.8fr) 18px; align-items: center; gap: 24px; min-height: 82px; padding: 14px 22px; font: inherit; text-align: left; color: var(--text-primary); background: var(--bg-container); border: 0; cursor: pointer; transition: background .15s var(--ease-out); }
.asset-resource + .asset-resource { border-top: 1px solid var(--border-subtle); }
.asset-resource:hover { background: var(--bg-elevated); }
.asset-resource__identity { display: flex; align-items: center; gap: 13px; min-width: 0; }
.asset-resource__symbol { display: grid; flex: none; place-items: center; width: 39px; height: 39px; color: var(--metric-cpu); background: color-mix(in srgb, var(--metric-cpu) 9%, var(--bg-container)); border-radius: var(--radius-md); }
.asset-resource--mem .asset-resource__symbol { color: var(--metric-mem); background: color-mix(in srgb, var(--metric-mem) 9%, var(--bg-container)); }
.asset-resource--disk .asset-resource__symbol { color: var(--metric-disk); background: color-mix(in srgb, var(--metric-disk) 9%, var(--bg-container)); }
.asset-resource__label { display: block; font-size: 13px; font-weight: 550; }
.asset-resource__detail { display: block; margin-top: 6px; color: var(--text-tertiary); font-size: 11px; font-variant-numeric: tabular-nums; }
.asset-resource__value { font-size: 35px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -.055em; line-height: 1.2; white-space: nowrap; }
.asset-resource__value small { font-size: 13px; font-weight: 400; color: var(--text-tertiary); margin-left: 4px; }
.asset-resource__meter { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding-top: 14px; }
.asset-resource__segments { display: grid; grid-template-columns: repeat(40, minmax(0, 1fr)); gap: 3px; height: 27px; }
.asset-resource__segments i { display: block; background: var(--bg-fill); border-radius: var(--el-radius-xs); }
.asset-resource__segments i.is-filled { background: var(--metric-cpu); }
.asset-resource--mem .asset-resource__segments i.is-filled { background: var(--metric-mem); }
.asset-resource--disk .asset-resource__segments i.is-filled { background: var(--metric-disk); }
.asset-resource__scale { display: flex; justify-content: space-between; color: var(--text-tertiary); font-size: 9px; font-variant-numeric: tabular-nums; }
.asset-resource__arrow { color: var(--text-tertiary); }
.asset-resource:hover .asset-resource__arrow { color: var(--brand-600); }
.asset-resource.is-empty .asset-resource__value { color: var(--text-tertiary); }
.asset-inspect { margin-top: 24px; }
.asset-inspect__grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.asset-inspect__grid > button { display: flex; align-items: center; gap: 12px; min-height: 76px; padding: 15px; font: inherit; text-align: left; color: var(--text-secondary); background: var(--bg-container); border: 1px solid var(--border-default); border-radius: var(--radius-md); cursor: pointer; transition: border-color .15s var(--ease-out), background .15s var(--ease-out); }
.asset-inspect__grid > button:hover { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-300); }
.asset-inspect__icon { display: grid; flex: none; place-items: center; color: var(--text-secondary); }
.asset-inspect__text { min-width: 0; }
.asset-inspect strong { display: block; font-size: 12px; font-weight: 550; }
.asset-inspect small { display: block; margin-top: 6px; font-size: 10px; color: var(--text-tertiary); line-height: 1.6; }
.asset-inspect__arrow { flex: none; margin-left: auto; color: var(--text-tertiary); }
.asset-facts { margin-top: 24px; }
.asset-facts__count { padding: 2px 6px; color: var(--text-tertiary); background: var(--bg-fill); border-radius: var(--radius-sm); font-size: 10px; font-weight: 400; }
.asset-overview__code { max-width: 65%; overflow-wrap: anywhere; text-align: right; font-variant-numeric: tabular-nums; }
.asset-facts dl { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin: 0; border-top: 1px solid var(--border-default); }
.asset-facts dl > div { display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 12px 18px 12px 0; border-bottom: 1px solid var(--border-subtle); }
.asset-facts dt { color: var(--text-tertiary); font-size: 11px; }
.asset-facts dd { margin: 0; font-size: 12px; color: var(--text-secondary); line-height: 1.5; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.asset-facts .is-mono { letter-spacing: .01em; }
.asset-overview button:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 3px; box-shadow: var(--focus-ring); }
@keyframes asset-enter { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@media (max-width: 1280px) { .asset-overview { padding: 26px; } .asset-subject { gap: 20px; } .asset-resource { grid-template-columns: minmax(155px, 1fr) 90px minmax(110px, 1.3fr) 16px; gap: 15px; } .asset-resource__value { font-size: 31px; } .asset-inspect__grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .asset-inspect__grid > button { min-height: 70px; } .asset-facts dl { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 1000px) { .asset-overview { padding: 22px; } .asset-subject { align-items: stretch; flex-direction: column; gap: 20px; } .asset-overview__actions { display: flex; flex-wrap: wrap; } .asset-action--primary { min-height: 39px; } .asset-subject__tools { margin-left: auto; } .asset-subject__heading { gap: 13px; } .asset-subject__os { width: 52px; height: 52px; } .asset-overview__name h2 { font-size: 27px; } .asset-resources > .asset-section-label { align-items: flex-start; flex-direction: column; justify-content: center; gap: 8px; padding: 14px 16px; } .asset-resource { grid-template-columns: 1fr 80px 16px; gap: 12px; padding: 15px 16px; } .asset-resource__meter { grid-column: 1 / -1; grid-row: 2; padding-top: 0; gap: 4px; } .asset-resource__segments { height: 17px; } .asset-facts dl { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 600px) { .asset-overview { padding: 21px 18px; } .asset-overview__name h2 { font-size: 24px; } .asset-subject__os { width: 45px; height: 48px; } .asset-subject__os :deep(svg) { width: 26px; height: 26px; } .asset-subject__specs { font-size: 11px; } .asset-subject__specs > span + span { margin-left: 9px; padding-left: 9px; } .asset-subject__tools { margin-left: 0; } .asset-action { padding-inline: 11px; font-size: 11px; gap: 6px; } .asset-inspect__grid { gap: 8px; } .asset-inspect__grid > button { gap: 10px; padding: 12px; } .asset-inspect__icon { display: none; } .asset-inspect small { font-size: 10px; } .asset-section-label > span { font-size: 10px; } .asset-facts dl > div { padding-right: 12px; } }
@media (prefers-reduced-motion: reduce) { .asset-overview { animation: none; } .asset-action, .asset-resource, .asset-inspect__grid > button { transition: none; } }
</style>
