<script setup lang="ts">
/** 服务详情的数据与动作层；详情、编排、插件和参数标签共用真实接口。 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from '@repo/core';
import RePanelError, { toErrorMessage, type PanelState } from '@repo/ui/re-panel-error';
import {
  getServerNode, startServerNode, stopServerNode, restartServerNode,
  hotUpdateServerNode, toggleServerFilter, updateServerFilterParams,
  type FilterTypeMeta, type ServerFilterDescriptor, type ServerNodeRequest, type ServerNodeView,
} from '../api';
import ScServerDetailBody from './ScServerDetailBody.vue';

type View = 'detail' | 'orchestration' | 'plugins' | 'filter';
const props = withDefaults(defineProps<{
  nodeId: number | null;
  filterTypes: FilterTypeMeta[];
  embedded?: boolean;
  initialView?: View;
  initialIndex?: number;
  filterName?: string;
  filterType?: string;
  /** 页面唯一全局 SSE 的刷新版本，本组件不创建连接或轮询。 */
  revision?: number;
}>(), { embedded: false, initialView: 'detail', initialIndex: 0 });

const emit = defineEmits<{
  (e: 'changed'): void;
  (e: 'open-detail-page', row: ServerNodeView, index: number): void;
  (e: 'open-config', row: ServerNodeView, index: number): void;
  (e: 'open-overview', row: ServerNodeView): void;
  (e: 'open-workspace', row: ServerNodeView, kind: 'orchestration' | 'plugins' | 'log'): void;
}>();
const visible = defineModel<boolean>({ default: false });
const view = ref<View>(props.initialView);
const activeIndex = ref(props.initialIndex);
const node = ref<ServerNodeView | null>(null);
const loading = ref(false);
const acting = ref(false);
const loadError = ref('');
const paramsSaved = ref(0);
const resolvedIndex = computed(() => props.filterName === undefined ? activeIndex.value :
  (node.value?.filters ?? []).findIndex(f => sameFilter(f, { name: props.filterName!, type: props.filterType })));
const detailState = computed<PanelState>(() => {
  if (!node.value && loading.value) return 'loading';
  if (!node.value && loadError.value) return 'error';
  return 'ready';
});
const drawerTitle = computed(() => `${view.value === 'filter' ? '插件参数' : '服务详情'} - ${node.value?.name || ''}`);
let requestId = 0;
let refreshPending = false;
let disposed = false;

function sameFilter(a: ServerFilterDescriptor, b: ServerFilterDescriptor): boolean {
  return a.name === b.name && (a.type || a.name) === (b.type || b.name);
}

/** 后台刷新保留正文实例与参数草稿；在途刷新最多合并一次。 */
async function load(): Promise<void> {
  if (disposed || props.nodeId == null) return;
  if (loading.value || acting.value) { refreshPending = true; return; }
  const id = props.nodeId;
  const request = ++requestId;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await getServerNode(id);
    if (!disposed && request === requestId) node.value = result;
  } catch (e) {
    if (!disposed && request === requestId) loadError.value = toErrorMessage(e);
  } finally {
    if (!disposed && request === requestId) {
      loading.value = false;
      if (refreshPending) { refreshPending = false; void load(); }
    }
  }
}

watch(() => props.nodeId, () => {
  requestId += 1;
  loading.value = false;
  refreshPending = false;
  node.value = null;
  loadError.value = '';
  view.value = props.initialView;
  activeIndex.value = props.initialIndex;
  if (props.embedded || visible.value) void load();
});
watch(visible, open => { if (!props.embedded && open) { view.value = props.initialView; void load(); } });
watch(() => props.revision, () => { if (props.embedded || visible.value) void load(); });
onMounted(() => { if (props.embedded || visible.value) void load(); });
onBeforeUnmount(() => { disposed = true; requestId += 1; });

/** 操作期间先使旧读取失效，避免旧状态晚到覆盖操作结果。 */
async function run(action: () => Promise<unknown>, okText?: string): Promise<void> {
  if (acting.value) return;
  acting.value = true;
  requestId += 1;
  loading.value = false;
  try {
    await action();
    if (okText) message.success(okText);
  } catch (e) {
    message.error(toErrorMessage(e));
  } finally {
    acting.value = false;
    refreshPending = false;
    if (!disposed) { void load(); emit('changed'); }
  }
}

function onStart() { if (node.value) { const id = node.value.id; void run(() => startServerNode(id), '服务已启动'); } }
function onStop() { if (node.value) { const id = node.value.id; void run(() => stopServerNode(id), '服务已停止'); } }
function onRestart() { if (node.value) { const id = node.value.id; void run(() => restartServerNode(id), '服务已重启'); } }

/** 索引接口以最新定义中的名称与类型回查；目标消失时拒绝提交。 */
async function currentFilter(id: number, target: ServerFilterDescriptor) {
  const current = await getServerNode(id);
  const index = (current.filters ?? []).findIndex(f => sameFilter(f, target));
  if (index < 0) throw new Error('该插件已被移除或替换，请刷新插件管理');
  return { current, index };
}

function onToggleFilter(index: number, enabled: boolean) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target) return;
  void run(async () => {
    const latest = await currentFilter(id, target);
    await toggleServerFilter(id, latest.index, enabled);
  }, `插件已${enabled ? '启用' : '停用'}`);
}

function filterPayload(current: ServerNodeView, filters: ServerFilterDescriptor[]): ServerNodeRequest {
  return {
    name: current.name, protocol: current.protocol, engine: current.engine,
    host: current.host, port: current.port, enabled: current.enabled, remark: current.remark,
    config: current.config ?? {}, filters,
  };
}

async function saveFilters(current: ServerNodeView, filters: ServerFilterDescriptor[]) {
  const result = await hotUpdateServerNode(current.id, filterPayload(current, filters));
  message.success(result.message || (result.hotApplied ? '插件已更新，服务未中断' : '插件定义已保存，下次启动生效'));
}

async function onRemoveFilter(index: number) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target || acting.value) return;
  try { await message.confirm(`确定移除插件「${target.name}」？`, '移除插件'); }
  catch { return; }
  void run(async () => {
    const latest = await currentFilter(id, target);
    await saveFilters(latest.current, (latest.current.filters ?? []).filter((_, i) => i !== latest.index));
  });
}

function onAddFilter(type: string) {
  const id = node.value?.id;
  const meta = props.filterTypes.find(f => f.type === type || f.group === 'custom');
  if (id == null || !type || !meta) return;
  void run(async () => {
    const current = await getServerNode(id);
    const filters = [...(current.filters ?? [])];
    const base = type.includes('.') ? type.split('.').pop()! : type;
    let name = base;
    let suffix = 2;
    while (filters.some(f => f.name === name)) name = `${base}-${suffix++}`;
    const params = Object.fromEntries((meta.params ?? [])
      .filter(p => p.defaultValue != null && p.defaultValue !== '')
      .map(p => [p.name, String(p.defaultValue)]));
    filters.push({ name, type, enabled: true, order: Math.max(90, ...filters.map(f => f.order ?? 100)) + 10, params });
    await saveFilters(current, filters);
  });
}

function onMoveFilter(index: number, delta: number) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target) return;
  void run(async () => {
    const latest = await currentFilter(id, target);
    const filters = [...(latest.current.filters ?? [])];
    const to = latest.index + delta;
    if (to < 0 || to >= filters.length) return;
    const [item] = filters.splice(latest.index, 1);
    filters.splice(to, 0, item);
    await saveFilters(latest.current, filters.map((f, i) => ({ ...f, order: 100 + i * 10 })));
  });
}

/** 防火墙即后端 firewall ServerFilter：首次挂载、之后复用热启停契约。 */
function onFirewall(enabled: boolean) {
  const id = node.value?.id;
  if (id == null) return;
  void run(async () => {
    const current = await getServerNode(id);
    const filters = current.filters ?? [];
    const indices = filters.flatMap((f, index) => (f.type || f.name).toLowerCase() === 'firewall' ? [index] : []);
    if (indices.length) {
      for (const index of indices) await toggleServerFilter(id, index, enabled);
      message.success(`服务防火墙已${enabled ? '开启' : '关闭'}`);
      return;
    }
    const meta = props.filterTypes.find(f => f.type.toLowerCase() === 'firewall');
    if (!enabled || !meta) throw new Error('后端未提供 firewall 插件');
    const params = Object.fromEntries((meta.params ?? []).filter(p => p.defaultValue != null)
      .map(p => [p.name, String(p.defaultValue)]));
    const used = new Set(filters.map(f => f.name));
    let name = 'firewall';
    let suffix = 2;
    while (used.has(name)) name = `firewall-${suffix++}`;
    await saveFilters(current, [...filters, { name, type: meta.type, order: 100, enabled: true, params }]);
  });
}

function onApplyParams(index: number, params: Record<string, string>, baseline: Record<string, string>) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target) return;
  void run(async () => {
    const latest = await currentFilter(id, target);
    const remote = latest.current.filters?.[latest.index]?.params ?? {};
    const keys = new Set([...Object.keys(remote), ...Object.keys(baseline)]);
    if ([...keys].some(key => remote[key] !== baseline[key])) {
      node.value = latest.current;
      throw new Error('服务端参数已变化，草稿已保留；请先核对并重新载入参数');
    }
    const updated = await updateServerFilterParams(id, latest.index, params);
    if (!disposed && props.nodeId === id) { node.value = updated; paramsSaved.value += 1; }
    message.success(updated.status === 'RUNNING' ? '插件参数已热更新' : '插件参数已保存，下次启动生效');
  });
}

function openConfig(row: ServerNodeView, index: number) {
  if (props.embedded) emit('open-config', row, index);
  else { activeIndex.value = index; view.value = 'filter'; }
}
</script>

<template>
  <ReDrawer v-if="!embedded" v-model="visible" :title="drawerTitle" :size="820" direction="rtl" close-only :footer-hidden="true" append-to-body :z-index="5000">
    <template #content>
      <RePanelError :state="detailState" :message="loadError" :rows="8" @retry="load">
        <ScServerDetailBody :node="node" :loading="loading" :acting="acting" :filter-types="filterTypes" :view="view" :active-index="resolvedIndex" :params-saved="paramsSaved" :refresh-error="loadError"
          @update:view="v => view = v" @refresh="load" @start="onStart" @stop="onStop" @restart="onRestart"
          @toggle-filter="onToggleFilter" @remove-filter="onRemoveFilter" @add-filter="onAddFilter" @move-filter="onMoveFilter" @firewall="onFirewall" @apply="onApplyParams"
          @open-config="openConfig" @open-overview="view = 'detail'" @open-workspace="(_row, kind) => { if (kind !== 'log') view = kind; }"
          @open-detail-page="(row, i) => emit('open-detail-page', row, i)" />
      </RePanelError>
    </template>
  </ReDrawer>
  <RePanelError v-else :state="detailState" :message="loadError" :rows="8" @retry="load">
    <ScServerDetailBody embedded :node="node" :loading="loading" :acting="acting" :filter-types="filterTypes" :view="view" :active-index="resolvedIndex" :params-saved="paramsSaved" :refresh-error="loadError"
      @refresh="load" @start="onStart" @stop="onStop" @restart="onRestart"
      @toggle-filter="onToggleFilter" @remove-filter="onRemoveFilter" @add-filter="onAddFilter" @move-filter="onMoveFilter" @firewall="onFirewall" @apply="onApplyParams"
      @open-config="openConfig" @open-overview="row => emit('open-overview', row)" @open-workspace="(row, kind) => emit('open-workspace', row, kind)"
      @open-detail-page="(row, i) => emit('open-detail-page', row, i)" />
  </RePanelError>
</template>
