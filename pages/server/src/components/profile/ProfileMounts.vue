<script setup lang="ts">
/** 挂载管理：设备与目标关系、容量核对和挂载草稿。 */
import { computed, ref, watch } from 'vue';
import HostRecordWorkspace from '../HostRecordWorkspace.vue';
import type { HostRecord } from '../HostRecordWorkspace.types';
import ProfileSectionShell from './ProfileSectionShell.vue';
import type { StripItem } from './types';
const props = withDefaults(defineProps<{rows: Record<string, any>[]; keyword?: string; loading?: boolean; error?: string; busyKey?: string}>(), {keyword:'', loading:false, error:'', busyKey:''});
const emit = defineEmits<{search:[keyword:string]; commit:[keyword:string]; refresh:[]; mount:[payload:{source:string;target:string;fsType:string}]; unmount:[row:Record<string,any>]} >();
const formOpen = ref(false), form = ref({source:'',target:'',fsType:''});
const mountBusy = computed(() => props.busyKey.startsWith('mount-'));
function openForm():void { form.value = {source:'',target:'',fsType:''}; formOpen.value = true; }
function submit():void { const source=form.value.source.trim(), target=form.value.target.trim(); if(source && target && !props.busyKey) emit('mount',{source,target,fsType:form.value.fsType.trim()}); }
function size(value:unknown):string {
  if(value == null || value === '') return '未采集';
  const bytes=Number(value); if(!Number.isFinite(bytes)||bytes<0) return '未采集';
  const units=['B','KB','MB','GB','TB','PB']; let n=bytes, unit=0; while(n>=1024 && unit<units.length-1){n/=1024;unit++;}
  return `${unit ? n.toFixed(1) : n} ${units[unit]}`;
}
function usage(row:Record<string,any>):number|null {
  if(row.usage == null || row.usage === '') return null;
  const value=Number(row.usage); return Number.isFinite(value)&&value>=0 ? Math.min(100,value) : null;
}
function tone(row:Record<string,any>):'ok'|'warn'|'bad'|'mute' { const value=usage(row); return value == null ? 'mute' : value>=85 ? 'bad' : value>=70 ? 'warn' : 'ok'; }
const records=computed<HostRecord[]>(()=>props.rows.map((row,index)=>({key:`${row.target}-${row.source}-${index}`,title:String(row.target||'挂载点未采集'),subtitle:String(row.source||'设备未采集'),icon:'Files',status:usage(row)==null?'使用率未采集':`${usage(row)!.toFixed(1)}% 已用`,tone:tone(row),raw:row,fields:[{label:'设备 / 卷',value:row.source,mono:true},{label:'挂载点 / 盘符',value:row.target,mono:true},{label:'文件系统',value:row.fsType},{label:'挂载选项',value:row.options,mono:true},{label:'总容量',value:size(row.totalBytes)},{label:'已用容量',value:size(row.usedBytes)},{label:'可用容量',value:size(row.availBytes)},{label:'卷标识',value:row.volumeId,mono:true}]})));
const strip=computed<StripItem[]>(()=>{
  const measured=props.rows.filter(row=>usage(row)!=null);
  const worst=measured.reduce<Record<string,any>|null>((found,row)=>!found||usage(row)!>usage(found)!?row:found,null);
  const total=props.rows.filter(row=>row.totalBytes!=null&&Number.isFinite(Number(row.totalBytes))&&Number(row.totalBytes)>=0);
  const used=props.rows.filter(row=>row.usedBytes!=null&&Number.isFinite(Number(row.usedBytes))&&Number(row.usedBytes)>=0);
  return [{label:'挂载点',value:`${props.rows.length} 个`},{label:'总容量',value:total.length?size(total.reduce((sum,row)=>sum+Number(row.totalBytes),0)):'未采集',sub:`${total.length} 个挂载点已上报`},{label:'已用',value:used.length?size(used.reduce((sum,row)=>sum+Number(row.usedBytes),0)):'未采集'},{label:'最满挂载点',value:worst?`${usage(worst)!.toFixed(1)}%`:'未采集',sub:worst?String(worst.target||'—'):'',tone:worst?tone(worst):''}];
});
watch(formOpen,open=>{if(!open)form.value={source:'',target:'',fsType:''};});
</script>
<template>
  <ProfileSectionShell class="pfs--record" :strip="strip" :keyword="keyword" keyword-placeholder="设备 / 挂载点 / 文件系统" :loading="loading" :error="error" :has-rows="rows.length>0" empty-text="该主机没有可见的挂载点" unit="个挂载点" :total="rows.length" @search="(kw:string)=>emit('search',kw)" @commit="(kw:string)=>emit('commit',kw)" @refresh="emit('refresh')">
    <template #tools><ReButton icon="Plus" layout="square" :show-text="false" title="挂载设备" tip="挂载设备" aria-label="挂载设备" :disabled="!!busyKey" @click="openForm" /></template>
    <template #before-content>
      <form v-if="formOpen" class="mount-form" @submit.prevent="submit">
        <div class="mount-form__intro"><ReIcon name="Connection" :size="20" /><div><strong>新增挂载</strong><small>将设备或卷接入目标目录 / 盘符，结果由主机确认</small></div></div>
        <div class="mount-form__fields"><label><span>设备 / 卷</span><input v-model="form.source" aria-label="挂载设备或卷" placeholder="/dev/sdb1 或卷标识" :disabled="mountBusy" required /></label><ReIcon class="mount-form__arrow" name="Right" :size="20" /><label><span>挂载点 / 盘符</span><input v-model="form.target" aria-label="挂载目标" placeholder="/mnt/data 或 X:" :disabled="mountBusy" required /></label><label class="is-narrow"><span>文件系统 · 可选</span><input v-model="form.fsType" aria-label="挂载文件系统" placeholder="ext4" :disabled="mountBusy" /></label><div class="mount-form__actions"><ReButton :disabled="mountBusy" @click="formOpen=false">取消</ReButton><ReButton type="primary" :disabled="!form.source.trim()||!form.target.trim()||!!busyKey" :loading="mountBusy" @click="submit">挂载</ReButton></div></div>
      </form>
    </template>
    <HostRecordWorkspace :records="records" label="挂载点">
      <template #detail-head="{row}"><div class="mount-identity"><span><ReIcon name="Files" :size="26" /></span><div><small>{{ row.fsType || '文件系统未采集' }}</small><h3>{{ row.target || '挂载点未采集' }}</h3><p>{{ row.source || '设备未采集' }}</p></div><b :class="`is-${tone(row)}`">{{ usage(row)==null?'使用率未采集':`${usage(row)!.toFixed(1)}%` }}</b></div><div class="mount-capacity" :class="`is-${tone(row)}`"><span><i :style="{width:`${usage(row)??0}%`}"></i></span><small>已用 {{ size(row.usedBytes) }}<b>可用 {{ size(row.availBytes) }}</b></small></div></template>
      <template #actions="{row}"><span class="mount-action-note">卸载将使该路径上的文件暂时不可访问</span><ReButton layout="square" type="danger" icon="Remove" tip="卸载挂载点" aria-label="卸载挂载点" :disabled="!!busyKey||!row.target" :loading="busyKey===`umount-${row.target}`" @click="emit('unmount',row)" /></template>
    </HostRecordWorkspace>
  </ProfileSectionShell>
</template>
<style scoped>
.mount-form { display:flex; flex-direction:column; gap:var(--space-3); flex:none; padding:var(--space-4); margin-bottom:var(--space-3); border:1px solid var(--brand-300); border-radius:var(--radius-lg); background:linear-gradient(110deg,var(--brand-50),var(--bg-container) 65%); color:var(--text-primary); }.mount-form__intro { display:flex; align-items:center; gap:var(--space-2); color:var(--brand-600); }.mount-form__intro > div { display:flex; flex-wrap:wrap; align-items:baseline; gap:var(--space-3); }.mount-form strong { font-size:var(--font-size-body); font-weight:600; }.mount-form small { font-size:var(--font-size-caption); color:var(--text-tertiary); }.mount-form__fields { display:flex; flex-wrap:wrap; align-items:flex-end; gap:var(--space-3); }.mount-form label { display:flex; flex-direction:column; gap:var(--space-2); min-width:150px; flex:1; }.mount-form label.is-narrow { flex:.6; }.mount-form label > span { font-size:var(--font-size-caption); color:var(--text-secondary); }.mount-form input { width:100%; min-width:0; box-sizing:border-box; min-height:var(--control-height-md); padding:0 var(--space-3); border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-container); color:var(--text-primary); font-family:var(--font-family-mono); font-size:var(--font-size-small); }.mount-form input:focus { outline:0; border-color:var(--brand-300); box-shadow:var(--focus-ring); }.mount-form__arrow { flex:none; margin-bottom:var(--space-2); color:var(--brand-500); }.mount-form__actions { display:flex; gap:var(--space-2); margin-left:auto; }.mount-form__actions :deep(.rs-btn) { margin:0; }
.mount-identity { display:flex; align-items:center; gap:var(--space-3); }.mount-identity > span { display:grid; place-items:center; width:48px; height:52px; border:1px solid var(--border-default); border-radius:var(--radius-md); background:var(--bg-container); color:var(--brand-600); flex:none; }.mount-identity > div { flex:1; min-width:0; }.mount-identity small,.mount-identity p { font-size:var(--font-size-caption); color:var(--text-tertiary); }.mount-identity h3 { font-family:var(--font-family-mono); font-size:var(--font-size-heading); font-weight:600; margin:var(--space-1) 0; overflow-wrap:anywhere; }.mount-identity p { margin:0; overflow-wrap:anywhere; }.mount-identity > b { font-size:var(--font-size-title); font-weight:500; font-variant-numeric:tabular-nums; }.is-ok { color:var(--metric-usage-normal); }.is-warn { color:var(--metric-usage-elevated); }.is-bad { color:var(--metric-usage-high); }.is-mute { color:var(--text-tertiary); }
.mount-capacity { margin-top:var(--space-4); }.mount-capacity > span { display:block; height:8px; overflow:hidden; background:var(--bg-fill); border-radius:var(--el-radius-full); }.mount-capacity i { display:block; height:100%; background:currentColor; border-radius:inherit; transition:width var(--duration-metric) var(--ease-out); }.mount-capacity small { display:flex; flex-wrap:wrap; justify-content:space-between; gap:var(--space-2); margin-top:var(--space-2); color:var(--text-tertiary); font-size:var(--font-size-caption); }.mount-capacity small b { font-weight:400; }.mount-action-note { margin-right:auto; color:var(--text-tertiary); font-size:var(--font-size-caption); }
@media(max-width:600px) { .mount-form__arrow { display:none; }.mount-form label { flex-basis:100%; }.mount-identity { flex-wrap:wrap; } }
@media(prefers-reduced-motion:reduce) { .mount-capacity i { transition:none; } }
</style>
