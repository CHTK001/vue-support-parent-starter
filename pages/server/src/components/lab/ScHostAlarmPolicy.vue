<script setup lang="ts">
/** 主机告警工作台：策略、阈值规则、共享维护窗口；业务判定由告警接口负责。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { message } from '@repo/core';
import { http, unwrapResult } from '@repo/utils';
import HostRecordWorkspace from '../HostRecordWorkspace.vue';
import type { HostRecord } from '../HostRecordWorkspace.types';

const props = defineProps<{ hostId: number; hostName: string; platform?: string }>();
interface Policy { id: number; msMonitorAlarmPolicyName: string; msMonitorAlarmPolicyEnabled: number; msMonitorAlarmPolicyRemark: string; serverHostId?: number | null; msServerHostId?: number | null; globalScope?: boolean }
interface Rule { id: number; msMonitorAlarmRulePolicyId: number; msMonitorAlarmRuleMonitorId: number | null; msMonitorAlarmRuleMetricName: string; msMonitorAlarmRuleCondition: string; msMonitorAlarmRuleThreshold: number; msMonitorAlarmRuleConsecutiveCount: number; msMonitorAlarmRuleSilenceMinutes: number; msMonitorAlarmRuleLevel: string; msMonitorAlarmRuleEnabled: number }
interface WindowRow { id: number; windowName: string; msMonitorAlarmMaintenanceWindowLevel: string; startTime: string; endTime: string; weekdays: string; msMonitorAlarmMaintenanceWindowEnabled: number; remark: string }
interface Monitor { id: number; monitorName: string; monitorHost: string; monitorEnabled: number }
type Tab = 'policy' | 'rule' | 'window';
const API = '/ms/monitor/alarm';
const tab = ref<Tab>('policy'), keyword = ref(''), scope = ref<'relevant' | 'all'>('relevant');
const policies = ref<Policy[]>([]), rules = ref<Rule[]>([]), windows = ref<WindowRow[]>([]), monitors = ref<Monitor[]>([]);
const loading = ref(false), errors = ref<string[]>([]);
let sequence = 0;
onBeforeUnmount(() => { sequence++; });
const CONDITIONS = [{ value:'GT',label:'>' },{ value:'GE',label:'≥' },{ value:'EQ',label:'=' },{ value:'LE',label:'≤' },{ value:'LT',label:'<' }];
const LEVELS = ['P0','P1','P2','P3','P4'];
const METRICS = ['cpu_usage','memory_usage','disk_usage','network_rx','network_tx','jvm_heap'];
const DAYS = [{value:'1',label:'周一'},{value:'2',label:'周二'},{value:'3',label:'周三'},{value:'4',label:'周四'},{value:'5',label:'周五'},{value:'6',label:'周六'},{value:'0',label:'周日'}];
const condition = (c: string) => CONDITIONS.find(x => x.value === c)?.label ?? c;
const owner = (p: Policy) => p.serverHostId ?? p.msServerHostId ?? null;
const isGlobal = (p: Policy) => owner(p) == null || Number(owner(p)) === 0;
const scopeLabel = (p: Policy) => isGlobal(p) ? '全局共享' : Number(owner(p)) === Number(props.hostId) ? '当前主机' : `主机 #${owner(p)}`;
const status = (enabled: number) => enabled === 1 ? '已启用' : '已停用';
const policyName = (id: number) => policies.value.find(p => p.id === id)?.msMonitorAlarmPolicyName ?? `策略 #${id}`;
const monitorName = (id: number | null | undefined) => id == null ? '全部监控目标' : monitors.value.find(m => m.id === id)?.monitorName ?? `监控目标 #${id}`;
const ruleTitle = (r: Rule) => `${r.msMonitorAlarmRuleMetricName} ${condition(r.msMonitorAlarmRuleCondition)} ${r.msMonitorAlarmRuleThreshold}`;
const dayLabel = (w: WindowRow) => (w.weekdays ?? '').split(',').filter(Boolean).map(d => DAYS.find(x => x.value === d)?.label ?? d).join(' / ') || '每天';
const hostPolicies = computed(() => policies.value.filter(p => Number(owner(p)) === Number(props.hostId)));
const globalPolicies = computed(() => policies.value.filter(isGlobal));
const relevantPolicies = computed(() => [...hostPolicies.value,...globalPolicies.value]);
const visiblePolicies = computed(() => scope.value === 'all' ? policies.value : relevantPolicies.value);
const visibleRules = computed(() => { const ids = new Set(visiblePolicies.value.map(p => p.id)); return rules.value.filter(r => ids.has(r.msMonitorAlarmRulePolicyId)); });
const rulesOf = (id: number) => rules.value.filter(r => r.msMonitorAlarmRulePolicyId === id);
const enabledCount = computed(() => tab.value === 'policy' ? visiblePolicies.value.filter(p => p.msMonitorAlarmPolicyEnabled === 1).length : tab.value === 'rule' ? visibleRules.value.filter(r => r.msMonitorAlarmRuleEnabled === 1).length : windows.value.filter(w => w.msMonitorAlarmMaintenanceWindowEnabled === 1).length);

async function fetchAll(): Promise<void> {
  const current = ++sequence; loading.value = true; errors.value = [];
  const results = await Promise.allSettled([
    http().get(`${API}/policy`).then(r => unwrapResult<Policy[]>(r)),
    http().get(`${API}/rule`).then(r => unwrapResult<Rule[]>(r)),
    http().get('/ms/monitor').then(r => unwrapResult<Monitor[]>(r)),
    http().get(`${API}/maintenance-window`).then(r => unwrapResult<WindowRow[]>(r)),
  ]);
  if (current !== sequence) return;
  const [p,r,m,w] = results;
  if(p.status==='fulfilled')policies.value=p.value??[];else errors.value.push(`策略读取失败：${String(p.reason?.message??p.reason)}`);
  if(r.status==='fulfilled')rules.value=r.value??[];else errors.value.push(`规则读取失败：${String(r.reason?.message??r.reason)}`);
  if(m.status==='fulfilled')monitors.value=m.value??[];else errors.value.push(`监控目标读取失败：${String(m.reason?.message??m.reason)}`);
  if(w.status==='fulfilled')windows.value=w.value??[];else errors.value.push(`维护窗口读取失败：${String(w.reason?.message??w.reason)}`);
  loading.value=false;
}
watch(() => props.hostId, () => { policies.value=[];rules.value=[];windows.value=[];keyword.value='';void fetchAll(); },{immediate:true});

const records = computed<HostRecord[]>(() => {
  let list: HostRecord[];
  if(tab.value==='policy') list=visiblePolicies.value.map(p=>({key:String(p.id),title:p.msMonitorAlarmPolicyName,subtitle:`${scopeLabel(p)} · ${rulesOf(p.id).length} 条规则`,icon:'SetUp',status:status(p.msMonitorAlarmPolicyEnabled),tone:p.msMonitorAlarmPolicyEnabled===1?'ok':'mute',raw:p as unknown as Record<string,unknown>,fields:[]}));
  else if(tab.value==='rule')list=visibleRules.value.map(r=>({key:String(r.id),title:ruleTitle(r),subtitle:`${policyName(r.msMonitorAlarmRulePolicyId)} · ${r.msMonitorAlarmRuleLevel}`,icon:'Bell',status:status(r.msMonitorAlarmRuleEnabled),tone:r.msMonitorAlarmRuleEnabled===1?'warn':'mute',raw:r as unknown as Record<string,unknown>,fields:[]}));
  else list=windows.value.map(w=>({key:String(w.id),title:w.windowName,subtitle:`${w.startTime}–${w.endTime} · ${dayLabel(w)}`,icon:'Clock',status:status(w.msMonitorAlarmMaintenanceWindowEnabled),tone:w.msMonitorAlarmMaintenanceWindowEnabled===1?'brand':'mute',raw:w as unknown as Record<string,unknown>,fields:[]}));
  const kw=keyword.value.trim().toLowerCase();return kw?list.filter(r=>`${r.title} ${r.subtitle}`.toLowerCase().includes(kw)):list;
});
const asPolicy=(r:Record<string,unknown>)=>r as unknown as Policy;
const asRule=(r:Record<string,unknown>)=>r as unknown as Rule;
const asWindow=(r:Record<string,unknown>)=>r as unknown as WindowRow;
function add():void{if(tab.value==='policy')openPolicy();else if(tab.value==='rule')openRule();else openWindow();}
const label=computed(()=>tab.value==='policy'?'告警策略':tab.value==='rule'?'阈值规则':'维护窗口');

const policyVisible=ref(false),policySaving=ref(false),policyGlobal=ref(false),policySaveError=ref('');
const policyForm=ref<Partial<Policy>>({});
const policyScopeHint=computed(()=>policyGlobal.value?'作用于所有主机。':policyForm.value.id&&!isGlobal(policyForm.value as Policy)?`保留当前归属：${scopeLabel(policyForm.value as Policy)}`:`归属当前主机：${props.hostName}`);
function openPolicy(p?:Policy):void{policyForm.value=p?{...p}:{msMonitorAlarmPolicyName:'',msMonitorAlarmPolicyEnabled:1,msMonitorAlarmPolicyRemark:'',serverHostId:props.hostId};policyGlobal.value=p?isGlobal(p):false;policySaveError.value='';policyVisible.value=true;}
async function submitPolicy():Promise<void>{
  if(!policyForm.value.msMonitorAlarmPolicyName?.trim()){message.warning('请输入策略名称');return;}
  policySaving.value=true;policySaveError.value='';
  try{const id=policyForm.value.id;const hostId=policyGlobal.value?null:(id&&!isGlobal(policyForm.value as Policy)?owner(policyForm.value as Policy):props.hostId);
    const payload={...policyForm.value,serverHostId:hostId,msServerHostId:hostId,globalScope:policyGlobal.value};
    const saved=await(id?http().put(`${API}/policy/${id}`):http().post(`${API}/policy`)).data(payload).then(r=>unwrapResult<Policy>(r));
    if(saved?.id)policyForm.value={...saved};
    await fetchAll();
    const confirmed=policies.value.find(p=>p.id===(saved?.id??id));
    if(confirmed&&isGlobal(confirmed)!==policyGlobal.value){policySaveError.value=`服务端未保存所选范围，当前仍为「${scopeLabel(confirmed)}」。请保留当前归属，或待服务端支持范围切换后重试。`;return;}
    message.success('策略已保存');policyVisible.value=false;
  }catch(e){message.error(String((e as Error).message??e));}finally{policySaving.value=false;}
}
const ruleVisible=ref(false),ruleSaving=ref(false),ruleForm=ref<Partial<Rule>>({});
const selectablePolicies=computed(()=>{const list=[...relevantPolicies.value];const current=policies.value.find(p=>p.id===ruleForm.value.msMonitorAlarmRulePolicyId);if(current&&!list.some(p=>p.id===current.id))list.push(current);return list;});
function openRule(r?:Rule,policyId?:number):void{ruleForm.value=r?{...r}:{msMonitorAlarmRulePolicyId:policyId??relevantPolicies.value[0]?.id,msMonitorAlarmRuleMonitorId:null,msMonitorAlarmRuleMetricName:'cpu_usage',msMonitorAlarmRuleCondition:'GT',msMonitorAlarmRuleThreshold:80,msMonitorAlarmRuleConsecutiveCount:3,msMonitorAlarmRuleSilenceMinutes:10,msMonitorAlarmRuleLevel:'P2',msMonitorAlarmRuleEnabled:1};ruleVisible.value=true;}
async function submitRule():Promise<void>{ruleSaving.value=true;try{const id=ruleForm.value.id;await(id?http().put(`${API}/rule/${id}`):http().post(`${API}/rule`)).data(ruleForm.value).then(r=>unwrapResult(r));message.success('规则已保存');ruleVisible.value=false;await fetchAll();}catch(e){message.error(String((e as Error).message??e));}finally{ruleSaving.value=false;}}
const windowVisible=ref(false),windowSaving=ref(false),windowForm=ref<Partial<WindowRow>>({}),windowDays=ref<string[]>([]);
function openWindow(w?:WindowRow):void{windowForm.value=w?{...w}:{windowName:'',msMonitorAlarmMaintenanceWindowLevel:'P1',startTime:'00:00',endTime:'06:00',msMonitorAlarmMaintenanceWindowEnabled:1,remark:''};windowDays.value=(w?.weekdays??'').split(',').filter(Boolean);windowVisible.value=true;}
async function submitWindow():Promise<void>{if(!windowForm.value.windowName?.trim()){message.warning('请输入窗口名称');return;}if(!/^([01]?\d|2[0-3]):[0-5]\d$/.test(windowForm.value.startTime??'')||!/^([01]?\d|2[0-3]):[0-5]\d$/.test(windowForm.value.endTime??'')){message.warning('时段须为 HH:mm');return;}windowSaving.value=true;try{const id=windowForm.value.id;await(id?http().put(`${API}/maintenance-window/${id}`):http().post(`${API}/maintenance-window`)).data({...windowForm.value,weekdays:windowDays.value.join(',')}).then(r=>unwrapResult(r));message.success('维护窗口已保存');windowVisible.value=false;await fetchAll();}catch(e){message.error(String((e as Error).message??e));}finally{windowSaving.value=false;}}
async function remove(kind:Tab,id:number,name:string):Promise<void>{try{await message.confirm(`删除「${name}」？${kind==='policy'?'服务端将一并删除其规则。':kind==='window'?'该时段将不再按此窗口静默。':''}`,'删除确认');}catch{return;}try{await http().delete(`${API}/${kind==='window'?'maintenance-window':kind}/${id}`).then(r=>unwrapResult(r));message.success('已删除');await fetchAll();}catch(e){message.error(String((e as Error).message??e));}}

const testVisible=ref(false),testRule=ref<Rule|null>(null),testValue=ref(0),testLoading=ref(false),testResult=ref<boolean|null>(null),testError=ref('');
function openTest(r:Rule):void{testRule.value=r;testValue.value=Number(r.msMonitorAlarmRuleThreshold);testResult.value=null;testError.value='';testVisible.value=true;}
async function runTest():Promise<void>{if(!testRule.value)return;testLoading.value=true;testResult.value=null;testError.value='';try{testResult.value=await http().get(`${API}/rule/${testRule.value.id}/test`).query({monitorId:testRule.value.msMonitorAlarmRuleMonitorId??undefined,metricName:testRule.value.msMonitorAlarmRuleMetricName,value:testValue.value}).then(r=>unwrapResult<boolean>(r));}catch(e){testError.value=String((e as Error).message??e);}finally{testLoading.value=false;}}
</script>

<template>
  <div class="alarm-workspace" :aria-busy="loading">
    <div class="ap-toolbar">
      <div class="ap-tabs"><button v-for="t in ([{key:'policy',name:'策略',icon:'SetUp',count:visiblePolicies.length},{key:'rule',name:'规则',icon:'Bell',count:visibleRules.length},{key:'window',name:'维护窗口',icon:'Clock',count:windows.length}] as const)" :key="t.key" type="button" :class="{'is-active':tab===t.key}" @click="tab=t.key"><ReIcon :name="t.icon" :size="14" />{{ t.name }}<small>{{ t.count }}</small></button></div>
      <span class="ap-spacer" /><span class="ap-context">{{ hostName }}</span>
      <ReButton layout="square" icon="Plus" type="primary" :tip="`新建${label}`" :aria-label="`新建${label}`" @click="add" />
      <ReButton layout="square" icon="RefreshRight" tip="刷新告警工作台" aria-label="刷新告警工作台" :loading="loading" @click="fetchAll" />
    </div>
    <div v-if="errors.length" class="ap-error" role="alert"><ReIcon name="Warning" :size="16" />{{ errors.join('；') }}</div>
    <div class="ap-filters"><ReInput v-model="keyword" aria-label="检索告警配置" placeholder="搜索名称、指标、策略、时间" clearable /><select v-if="tab!=='window'" v-model="scope" aria-label="策略显示范围"><option value="relevant">当前主机与全局</option><option value="all">全部主机策略</option></select><span class="ap-count"><i />{{ enabledCount }} 项已启用</span></div>
    <div class="ap-scope"><ReIcon name="InfoFilled" :size="13" /><span>{{ tab==='window'?'维护窗口由告警中心共享，按所选级别与星期静默。':'按接口返回的策略归属展示；监控目标范围以规则配置为准。' }}</span></div>
    <HostRecordWorkspace v-if="records.length" :key="tab" :records="records" :label="label" class="ap-records">
      <template #detail-head="{row}">
        <div class="ap-identity"><span class="ap-identity-icon"><ReIcon :name="tab==='policy'?'SetUp':tab==='rule'?'Bell':'Clock'" :size="27" /></span><div><small>{{ tab==='policy'?scopeLabel(asPolicy(row)):tab==='rule'?policyName(asRule(row).msMonitorAlarmRulePolicyId):'共享静默时段' }}</small><h3>{{ tab==='policy'?asPolicy(row).msMonitorAlarmPolicyName:tab==='rule'?asRule(row).msMonitorAlarmRuleMetricName:asWindow(row).windowName }}</h3></div><span class="ap-state" :class="{'is-on':(tab==='policy'?asPolicy(row).msMonitorAlarmPolicyEnabled:tab==='rule'?asRule(row).msMonitorAlarmRuleEnabled:asWindow(row).msMonitorAlarmMaintenanceWindowEnabled)===1}">{{ status(tab==='policy'?asPolicy(row).msMonitorAlarmPolicyEnabled:tab==='rule'?asRule(row).msMonitorAlarmRuleEnabled:asWindow(row).msMonitorAlarmMaintenanceWindowEnabled) }}</span></div>
      </template>
      <template #default="{row}">
        <template v-if="tab==='policy'">
          <div class="ap-policy-path"><span><ReIcon name="SetUp" :size="22" /><b>策略</b><small>{{ scopeLabel(asPolicy(row)) }}</small></span><ReIcon name="ArrowRight" :size="15" /><span><ReIcon name="Bell" :size="22" /><b>{{ rulesOf(asPolicy(row).id).length }} 条规则</b><small>阈值 · 连续次数 · 静默间隔</small></span><ReIcon name="ArrowRight" :size="15" /><span><ReIcon name="Monitor" :size="22" /><b>监控目标</b><small>由每条规则指定</small></span></div>
          <p class="ap-note">{{ asPolicy(row).msMonitorAlarmPolicyRemark || '暂无策略备注' }}</p>
          <div class="ap-section"><b>策略内规则</b><ReButton layout="square" icon="Plus" tip="在当前策略新建规则" aria-label="在当前策略新建规则" @click="openRule(undefined,asPolicy(row).id)" /></div>
          <button v-for="r in rulesOf(asPolicy(row).id)" :key="r.id" type="button" class="ap-rule-link" @click="tab='rule';keyword=r.msMonitorAlarmRuleMetricName"><span class="ap-severity" :class="`ap-severity--${r.msMonitorAlarmRuleLevel.toLowerCase()}`">{{ r.msMonitorAlarmRuleLevel }}</span><span><b>{{ ruleTitle(r) }}</b><small>{{ monitorName(r.msMonitorAlarmRuleMonitorId) }} · 连续 {{ r.msMonitorAlarmRuleConsecutiveCount }} 次 · 静默 {{ r.msMonitorAlarmRuleSilenceMinutes }} 分钟</small></span><span class="ap-state" :class="{'is-on':r.msMonitorAlarmRuleEnabled===1}">{{ status(r.msMonitorAlarmRuleEnabled) }}</span></button>
          <div v-if="!rulesOf(asPolicy(row).id).length" class="ap-empty-inline">尚无规则，添加指标条件后由服务端评估告警。</div>
        </template>
        <template v-else-if="tab==='rule'">
          <div class="ap-condition"><small>触发条件</small><div><b>{{ asRule(row).msMonitorAlarmRuleMetricName }}</b><strong>{{ condition(asRule(row).msMonitorAlarmRuleCondition) }}</strong><em>{{ asRule(row).msMonitorAlarmRuleThreshold }}</em></div><span class="ap-severity" :class="`ap-severity--${asRule(row).msMonitorAlarmRuleLevel.toLowerCase()}`">{{ asRule(row).msMonitorAlarmRuleLevel }} 级告警</span></div>
          <dl class="ap-fields"><div><dt>所属策略</dt><dd>{{ policyName(asRule(row).msMonitorAlarmRulePolicyId) }}</dd></div><div><dt>监控目标</dt><dd>{{ monitorName(asRule(row).msMonitorAlarmRuleMonitorId) }}</dd></div><div><dt>连续满足</dt><dd><b>{{ asRule(row).msMonitorAlarmRuleConsecutiveCount }}</b> 次</dd></div><div><dt>告警静默</dt><dd><b>{{ asRule(row).msMonitorAlarmRuleSilenceMinutes }}</b> 分钟</dd></div></dl>
          <p class="ap-note"><ReIcon name="InfoFilled" :size="15" />连续次数、静默期及维护窗口由服务端统一评估；阈值测试只返回条件是否命中。</p>
        </template>
        <template v-else>
          <div class="ap-window-time"><ReIcon name="Clock" :size="24" /><strong>{{ asWindow(row).startTime }}</strong><span>至</span><strong>{{ asWindow(row).endTime }}</strong></div>
          <dl class="ap-fields"><div><dt>适用星期</dt><dd>{{ dayLabel(asWindow(row)) }}</dd></div><div><dt>静默级别</dt><dd>{{ asWindow(row).msMonitorAlarmMaintenanceWindowLevel || '全部级别' }}</dd></div><div><dt>作用范围</dt><dd>告警中心共享窗口</dd></div><div><dt>窗口 ID</dt><dd>#{{ asWindow(row).id }}</dd></div></dl><p class="ap-note">{{ asWindow(row).remark || '暂无备注' }}</p>
        </template>
      </template>
      <template #actions="{row}">
        <span class="ap-id">{{ label }} #{{ row.id }}</span><span class="ap-spacer" />
        <ReButton v-if="tab==='rule'" layout="square" icon="Aim" tip="测试当前规则条件" aria-label="测试当前规则条件" @click="openTest(asRule(row))" />
        <ReButton layout="square" icon="EditPen" type="primary" :tip="`编辑${label}`" :aria-label="`编辑${label}`" @click="tab==='policy'?openPolicy(asPolicy(row)):tab==='rule'?openRule(asRule(row)):openWindow(asWindow(row))" />
        <ReButton layout="square" icon="Delete" type="danger" :tip="`删除${label}`" :aria-label="`删除${label}`" @click="remove(tab,Number(row.id),tab==='policy'?asPolicy(row).msMonitorAlarmPolicyName:tab==='rule'?ruleTitle(asRule(row)):asWindow(row).windowName)" />
      </template>
    </HostRecordWorkspace>
    <div v-else class="ap-empty"><span><ReIcon :name="tab==='window'?'Clock':'Bell'" :size="40" /></span><h3>{{ loading?'正在读取告警配置':keyword?'没有匹配的配置':`暂无${label}` }}</h3><p>{{ tab==='window'?'设置维护时段与星期，让例行维护期间的告警按级别静默。':'先创建策略，再为指标配置条件、连续次数和静默间隔。' }}</p><ReButton v-if="!loading" type="primary" icon="Plus" :show-text="true" @click="add">新建{{ label }}</ReButton></div>

    <ReDialog v-model="policyVisible" :title="policyForm.id?'编辑策略':'新建策略'" width="560px" :close-on-click-modal="false">
      <div class="ap-dialog-intro"><ReIcon name="SetUp" :size="25" /><span><b>组织指标告警规则</b><small>策略决定归属范围，具体指标与阈值在规则中配置。</small></span></div>
      <div v-if="policySaveError" class="ap-error" role="alert">{{ policySaveError }}</div>
      <div class="ap-form"><label><span>策略名称</span><input v-model="policyForm.msMonitorAlarmPolicyName" aria-label="策略名称" placeholder="如：主机资源异常" /></label><label><span>状态</span><select v-model="policyForm.msMonitorAlarmPolicyEnabled" aria-label="策略状态"><option :value="1">启用</option><option :value="0">停用</option></select></label><label class="ap-full"><span>备注</span><textarea v-model="policyForm.msMonitorAlarmPolicyRemark" aria-label="策略备注" rows="3" /></label><label class="ap-check ap-full"><input v-model="policyGlobal" type="checkbox" />全局共享策略</label><p class="ap-form-hint ap-full">{{ policyScopeHint }}</p></div>
      <template #footer><ReButton @click="policyVisible=false">取消</ReButton><ReButton type="primary" :loading="policySaving" @click="submitPolicy">保存策略</ReButton></template>
    </ReDialog>
    <ReDialog v-model="ruleVisible" :title="ruleForm.id?'编辑规则':'新建规则'" width="640px" :close-on-click-modal="false">
      <div class="ap-dialog-intro"><ReIcon name="Bell" :size="25" /><span><b>配置指标判断条件</b><small>目标、阈值、连续次数与静默间隔均提交服务端校验。</small></span></div>
      <div class="ap-form"><label><span>所属策略</span><select v-model="ruleForm.msMonitorAlarmRulePolicyId" aria-label="规则所属策略"><option v-for="p in selectablePolicies" :key="p.id" :value="p.id">{{ p.msMonitorAlarmPolicyName }} · {{ scopeLabel(p) }}</option></select></label><label><span>监控目标</span><select v-model="ruleForm.msMonitorAlarmRuleMonitorId" aria-label="规则监控目标"><option :value="null">全部目标</option><option v-for="m in monitors" :key="m.id" :value="m.id">{{ m.monitorName }} ({{ m.monitorHost }})</option></select></label><label class="ap-full"><span>指标名称</span><input v-model="ruleForm.msMonitorAlarmRuleMetricName" list="host-alarm-metrics" aria-label="规则指标名称" /><datalist id="host-alarm-metrics"><option v-for="m in METRICS" :key="m" :value="m" /></datalist></label><label><span>比较条件</span><select v-model="ruleForm.msMonitorAlarmRuleCondition" aria-label="规则比较条件"><option v-for="c in CONDITIONS" :key="c.value" :value="c.value">{{ c.label }}</option></select></label><label><span>阈值</span><input v-model.number="ruleForm.msMonitorAlarmRuleThreshold" type="number" aria-label="规则阈值" /></label><label><span>连续次数</span><input v-model.number="ruleForm.msMonitorAlarmRuleConsecutiveCount" type="number" aria-label="规则连续次数" /></label><label><span>静默分钟</span><input v-model.number="ruleForm.msMonitorAlarmRuleSilenceMinutes" type="number" aria-label="规则静默分钟" /></label><label><span>告警级别</span><select v-model="ruleForm.msMonitorAlarmRuleLevel" aria-label="规则告警级别"><option v-for="l in LEVELS" :key="l">{{ l }}</option></select></label><label><span>状态</span><select v-model="ruleForm.msMonitorAlarmRuleEnabled" aria-label="规则状态"><option :value="1">启用</option><option :value="0">停用</option></select></label></div>
      <template #footer><ReButton @click="ruleVisible=false">取消</ReButton><ReButton type="primary" :loading="ruleSaving" @click="submitRule">保存规则</ReButton></template>
    </ReDialog>
    <ReDialog v-model="windowVisible" :title="windowForm.id?'编辑维护窗口':'新建维护窗口'" width="560px" :close-on-click-modal="false">
      <div class="ap-dialog-intro"><ReIcon name="Clock" :size="25" /><span><b>安排共享静默时段</b><small>此窗口在告警中心共享，选择要静默的级别与星期。</small></span></div>
      <div class="ap-form"><label><span>窗口名称</span><input v-model="windowForm.windowName" aria-label="维护窗口名称" /></label><label><span>静默级别</span><select v-model="windowForm.msMonitorAlarmMaintenanceWindowLevel" aria-label="维护窗口级别"><option value="">全部级别</option><option v-for="l in LEVELS" :key="l">{{ l }}</option></select></label><label><span>开始时间</span><input v-model="windowForm.startTime" aria-label="维护开始时间" placeholder="HH:mm" /></label><label><span>结束时间</span><input v-model="windowForm.endTime" aria-label="维护结束时间" placeholder="HH:mm" /></label><div class="ap-full"><span>适用星期 · 不选表示每天</span><div class="ap-days"><label v-for="d in DAYS" :key="d.value" :class="{'is-checked':windowDays.includes(d.value)}"><input v-model="windowDays" type="checkbox" :value="d.value" />{{ d.label }}</label></div></div><label><span>状态</span><select v-model="windowForm.msMonitorAlarmMaintenanceWindowEnabled" aria-label="维护窗口状态"><option :value="1">启用</option><option :value="0">停用</option></select></label><label class="ap-full"><span>备注</span><textarea v-model="windowForm.remark" aria-label="维护窗口备注" rows="2" /></label></div>
      <template #footer><ReButton @click="windowVisible=false">取消</ReButton><ReButton type="primary" :loading="windowSaving" @click="submitWindow">保存维护窗口</ReButton></template>
    </ReDialog>
    <ReDialog v-model="testVisible" title="测试规则条件" width="480px" :close-on-click-modal="false">
      <div v-if="testRule" class="ap-test"><p>{{ ruleTitle(testRule) }}</p><label>输入测试值<input v-model.number="testValue" type="number" aria-label="规则测试值" /></label><p class="ap-form-hint">由服务端比较阈值条件；测试不代表连续次数、静默期和维护窗口的最终告警结果。</p><div v-if="testError" class="ap-error" role="alert">{{ testError }}</div><div v-else-if="testResult!==null" class="ap-test-result" :class="{'is-hit':testResult}" role="status"><ReIcon :name="testResult?'Bell':'CircleCheck'" :size="20" />{{ testResult?'条件命中':'条件未命中' }}</div></div>
      <template #footer><ReButton @click="testVisible=false">关闭</ReButton><ReButton type="primary" :loading="testLoading" @click="runTest">执行测试</ReButton></template>
    </ReDialog>
  </div>
</template>

<style scoped>
.alarm-workspace{display:flex;flex-direction:column;gap:8px;min-height:0;height:100%;min-width:0;color:var(--text-primary);font-size:var(--font-size-small)}
.ap-toolbar,.ap-tabs,.ap-filters,.ap-scope{display:flex;align-items:center;gap:8px;flex:none}.ap-toolbar{min-height:38px;flex-wrap:wrap}.ap-spacer{flex:1}.ap-context{font-size:10px;color:var(--text-tertiary);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ap-tabs{padding:3px;background:var(--bg-fill);border:1px solid var(--border-default);border-radius:var(--radius-md);gap:2px}.ap-tabs button{display:flex;align-items:center;gap:7px;padding:6px 12px;border:0;border-radius:var(--radius-sm);font:inherit;background:transparent;color:var(--text-secondary);cursor:pointer}.ap-tabs button.is-active{background:var(--bg-container);color:var(--brand-600);box-shadow:var(--shadow-sm);font-weight:650}.ap-tabs small{font-size:10px;font-variant-numeric:tabular-nums}
.ap-filters :deep(.re-input){flex:1;min-width:100px}.ap-filters select{flex:0 0 160px;width:160px}.ap-count{display:flex;align-items:center;gap:6px;white-space:nowrap;color:var(--text-secondary);font-size:10px}.ap-count i{width:6px;height:6px;border-radius:var(--radius-sm);background:var(--status-success)}.ap-scope{font-size:10px;color:var(--text-tertiary);padding-block:3px}.ap-error{display:flex;align-items:center;gap:8px;padding:10px;border:1px solid var(--status-error-border);border-radius:var(--radius-md);color:var(--status-error-text);background:var(--status-error-bg);overflow-wrap:anywhere}
.ap-records{flex:1;min-height:0}.ap-identity{display:flex;align-items:center;gap:12px}.ap-identity-icon{display:grid;place-items:center;width:52px;height:56px;flex:none;border:1px solid var(--brand-100);border-radius:var(--radius-lg);background:var(--brand-50);color:var(--brand-500)}.ap-identity>div{flex:1;min-width:0}.ap-identity small{font-size:10px;color:var(--text-tertiary)}.ap-identity h3{margin:6px 0 0;font-size:20px;font-weight:700;letter-spacing:-.3px;overflow-wrap:anywhere}.ap-state{display:inline-flex;align-items:center;gap:5px;flex:none;padding:4px 7px;border:1px solid var(--border-default);border-radius:var(--radius-sm);background:var(--bg-fill);color:var(--text-tertiary);font-size:10px}.ap-state:before{content:'';width:5px;height:5px;border-radius:var(--radius-sm);background:currentColor}.ap-state.is-on{color:var(--sev-p3-text);background:var(--sev-p3-bg);border-color:var(--sev-p3-border)}
.ap-policy-path{display:flex;align-items:center;gap:12px;padding:18px 0;color:var(--brand-500);border-bottom:1px solid var(--border-default)}.ap-policy-path>span{display:flex;flex:1;min-width:0;align-items:center;flex-direction:column;gap:9px;text-align:center}.ap-policy-path b{color:var(--text-primary);font-size:13px}.ap-policy-path small{color:var(--text-tertiary);font-size:10px;line-height:1.7}.ap-note{display:flex;align-items:flex-start;gap:8px;margin:16px 0;padding:12px;border:1px solid var(--border-subtle);border-radius:var(--radius-md);background:var(--bg-elevated);color:var(--text-secondary);font-size:11px;line-height:1.8;overflow-wrap:anywhere}.ap-section{display:flex;align-items:center;justify-content:space-between;margin-block:16px 10px;color:var(--text-secondary)}
.ap-rule-link{display:flex;align-items:center;gap:10px;width:100%;padding:12px 0;text-align:left;font:inherit;border:0;border-bottom:1px solid var(--border-default);background:transparent;color:var(--text-secondary);cursor:pointer}.ap-rule-link>span:nth-child(2){display:flex;flex:1;min-width:0;flex-direction:column;gap:6px}.ap-rule-link b{font-weight:550;color:var(--text-primary);font-size:12px;overflow-wrap:anywhere}.ap-rule-link small{font-size:10px;color:var(--text-tertiary);line-height:1.7}.ap-rule-link:hover{background:var(--bg-hover)}.ap-severity{display:inline-flex;flex:none;padding:4px 8px;border:1px solid var(--border-default);border-radius:var(--radius-sm);font-size:10px}.ap-severity--p0{color:var(--sev-p0-text);background:var(--sev-p0-bg);border-color:var(--sev-p0-border)}.ap-severity--p1{color:var(--sev-p1-text);background:var(--sev-p1-bg);border-color:var(--sev-p1-border)}.ap-severity--p2{color:var(--sev-p2-text);background:var(--sev-p2-bg);border-color:var(--sev-p2-border)}.ap-severity--p3{color:var(--sev-p3-text);background:var(--sev-p3-bg);border-color:var(--sev-p3-border)}.ap-severity--p4{color:var(--sev-p4-text);background:var(--sev-p4-bg);border-color:var(--sev-p4-border)}
.ap-condition{display:flex;align-items:flex-start;flex-direction:column;gap:16px;padding:18px;border:1px solid var(--brand-100);border-radius:var(--radius-lg);background:linear-gradient(115deg,var(--brand-50),var(--bg-container))}.ap-condition>small{font-size:10px;color:var(--text-tertiary)}.ap-condition>div{display:flex;align-items:center;flex-wrap:wrap;gap:12px}.ap-condition b{font-family:var(--font-family-mono);font-size:15px;overflow-wrap:anywhere}.ap-condition strong{color:var(--brand-500);font-size:28px}.ap-condition em{font-family:var(--font-family-mono);font-style:normal;font-size:34px;font-weight:700}.ap-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin:20px 0}.ap-fields>div{padding-bottom:14px;border-bottom:1px solid var(--border-default);min-width:0}.ap-fields dt{font-size:10px;color:var(--text-tertiary);margin-bottom:9px}.ap-fields dd{margin:0;font-size:13px;color:var(--text-secondary);overflow-wrap:anywhere}.ap-fields dd b{color:var(--text-primary);font-size:20px}.ap-window-time{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:16px;padding:24px 8px;background:var(--brand-50);border:1px solid var(--brand-100);border-radius:var(--radius-lg);color:var(--brand-500)}.ap-window-time strong{font-family:var(--font-family-mono);font-size:30px}.ap-window-time span{font-size:11px;color:var(--text-tertiary)}.ap-id{color:var(--text-tertiary);font-size:10px}
.ap-empty{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;flex:1;min-height:300px;border:1px solid var(--border-default);border-radius:var(--radius-lg);background:radial-gradient(ellipse at center,var(--brand-50),var(--bg-container) 65%);text-align:center;padding:20px}.ap-empty>span{display:grid;place-items:center;width:80px;height:80px;border:1px solid var(--brand-100);border-radius:var(--radius-xl);background:var(--bg-container);color:var(--brand-500);box-shadow:var(--shadow-sm)}.ap-empty h3{margin:0;font-size:21px}.ap-empty p,.ap-empty-inline{font-size:12px;color:var(--text-tertiary);line-height:1.8}.ap-empty-inline{padding:24px 0}
.ap-dialog-intro{display:flex;align-items:center;gap:12px;border-bottom:1px solid var(--border-default);padding-bottom:16px;margin-bottom:18px;color:var(--brand-500)}.ap-dialog-intro>span{display:flex;flex-direction:column;gap:6px}.ap-dialog-intro b{font-size:15px;color:var(--text-primary)}.ap-dialog-intro small{font-size:11px;color:var(--text-tertiary);line-height:1.6}.ap-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.ap-form label,.ap-test label{display:flex;flex-direction:column;gap:8px;min-width:0;font-size:12px;color:var(--text-secondary)}.ap-full{grid-column:1/-1}.ap-form-hint{margin:0;color:var(--text-tertiary);font-size:11px;line-height:1.8}.ap-form .ap-check{flex-direction:row;align-items:center}.ap-form input[type=checkbox]{width:auto;height:auto;accent-color:var(--brand-500)}input,select,textarea{box-sizing:border-box;min-width:0;min-height:34px;padding:7px 10px;border:1px solid var(--border-default);border-radius:var(--radius-md);background:var(--bg-elevated);color:var(--text-primary);font:inherit}input:focus-visible,select:focus-visible,textarea:focus-visible,button:focus-visible{outline:2px solid var(--brand-500);outline-offset:2px;box-shadow:var(--focus-ring)}.ap-form textarea{resize:vertical}.ap-days{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}.ap-days label{display:flex;align-items:center;flex-direction:row;padding:7px;border:1px solid var(--border-default);border-radius:var(--radius-md);background:var(--bg-container);font-size:11px;cursor:pointer}.ap-days label.is-checked{color:var(--brand-600);border-color:var(--brand-300);background:var(--brand-50)}.ap-test{display:flex;flex-direction:column;gap:16px}.ap-test>p:first-child{margin:0;font-family:var(--font-family-mono);font-size:14px;overflow-wrap:anywhere}.ap-test-result{display:flex;align-items:center;justify-content:center;gap:8px;min-height:64px;border:1px solid var(--sev-p3-border);border-radius:var(--radius-md);color:var(--sev-p3-text);background:var(--sev-p3-bg)}.ap-test-result.is-hit{color:var(--sev-p2-text);background:var(--sev-p2-bg);border-color:var(--sev-p2-border)}
@media(max-width:760px){.ap-context{display:none}.ap-filters{flex-wrap:wrap}.ap-filters :deep(.re-input){flex-basis:100%}.ap-identity{flex-wrap:wrap}.ap-identity h3{font-size:17px}.ap-policy-path{gap:5px}.ap-policy-path small{font-size:9px}.ap-rule-link{flex-wrap:wrap}.ap-fields{gap:12px}.ap-window-time strong{font-size:24px}.ap-form{grid-template-columns:minmax(0,1fr)}.alarm-workspace{height:auto;min-height:650px}.ap-records{min-height:580px}.ap-tabs button{padding-inline:8px}}
</style>
