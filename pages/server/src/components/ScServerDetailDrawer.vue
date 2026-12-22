<script setup lang="ts">
/** 服务详情的数据与动作层；详情、编排、插件和参数标签共用真实接口。 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { message } from '@repo/core';
import RePanelError, { toErrorMessage, type PanelState } from '@repo/ui/re-panel-error';
import {
  getServerNode, startServerNode, stopServerNode, restartServerNode,
  hotUpdateServerNode, toggleServerFilter, updateServerFilterParams,
  type FilterTypeMeta, type ServerFilterDescriptor, type ServerNodeRequest, type ServerNodeView,
} from '../api/serviceManage';
import { sameFilterParams } from '../utils/filterParams';
import ScServerDetailBody from './ScServerDetailBody.vue';
import ScServerOperLogPanel from './ScServerOperLogPanel.vue';

type View = 'detail' | 'orchestration' | 'plugins' | 'filter' | 'log';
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
  (e: 'dirty-change', dirty: boolean): void;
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
const paramsSaved = ref<{ identity: string; params: Record<string, string> } | null>(null);
const resolvedIndex = computed(() => props.filterName === undefined ? activeIndex.value :
  (node.value?.filters ?? []).findIndex(f => sameFilter(f, { name: props.filterName!, type: props.filterType })));
const detailState = computed<PanelState>(() => {
  if (!node.value && loading.value) return 'loading';
  if (!node.value && loadError.value) return 'error';
  return 'ready';
});
const drawerTitle = computed(() => `${view.value === 'filter' ? '插件参数' : view.value === 'log' ? '操作日志' : '服务详情'} - ${node.value?.name || ''}`);
let requestId = 0;
let contextVersion = 0;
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
    if (!disposed && request === requestId && props.nodeId === id) node.value = result;
  } catch (e) {
    if (!disposed && request === requestId && props.nodeId === id) loadError.value = toErrorMessage(e);
  } finally {
    if (!disposed && request === requestId && props.nodeId === id) {
      loading.value = false;
      if (refreshPending) { refreshPending = false; void load(); }
    }
  }
}

watch(() => props.nodeId, () => {
  contextVersion += 1;
  requestId += 1;
  loading.value = false;
  refreshPending = false;
  node.value = null;
  loadError.value = '';
  paramsSaved.value = null;
  view.value = props.initialView;
  activeIndex.value = props.initialIndex;
  if (props.embedded || visible.value) void load();
}, { flush: 'sync' });
watch(visible, open => {
  if (props.embedded) return;
  contextVersion += 1;
  requestId += 1;
  loading.value = false;
  refreshPending = false;
  paramsSaved.value = null;
  if (open) { view.value = props.initialView; void load(); }
}, { flush: 'sync' });
watch(() => props.revision, () => { if (props.embedded || visible.value) void load(); });
onMounted(() => { if (props.embedded || visible.value) void load(); });
onBeforeUnmount(() => { disposed = true; requestId += 1; });

/** 操作期间先使旧读取失效，避免旧状态晚到覆盖操作结果。 */
async function run(action: (ensureCurrent: () => void) => Promise<unknown>, okText?: string): Promise<void> {
  if (acting.value || disposed || (!props.embedded && !visible.value)) return;
  const actionNodeId = props.nodeId;
  if (actionNodeId == null) return;
  const version = contextVersion;
  const isCurrent = () => !disposed && props.nodeId === actionNodeId && contextVersion === version;
  const ensureCurrent = () => {
    if (!isCurrent()) throw new Error('当前服务视图已关闭或切换，已中止后续操作');
  };
  acting.value = true;
  requestId += 1;
  loading.value = false;
  try {
    const result = await action(ensureCurrent);
    if (isCurrent()) {
      if (okText) message.success(okText);
      else if (result && typeof result === 'object' && 'message' in result && typeof result.message === 'string' && result.message) {
        message.success(result.message);
      } else if (result && typeof result === 'object' && 'hotApplied' in result) {
        message.success(result.hotApplied ? '插件已更新，服务未中断' : '插件定义已保存，下次启动生效');
      }
    }
  } catch (e) {
    if (isCurrent()) message.error(toErrorMessage(e));
  } finally {
    acting.value = false;
    refreshPending = false;
    if (!disposed) {
      // 节点切换期间旧动作也可能仍在执行；完成后必须加载当前选中的节点，
      // 否则切换时被 acting 门禁暂缓的读取会永远留在空态。
      if (props.embedded || visible.value) void load();
      emit('changed');
    }
  }
}

function onStart() { if (node.value) { const id = node.value.id; void run(() => startServerNode(id), '服务已启动'); } }
function onStop() { if (node.value) { const id = node.value.id; void run(() => stopServerNode(id), '服务已停止'); } }
function onRestart() { if (node.value) { const id = node.value.id; void run(() => restartServerNode(id), '服务已重启'); } }

/** 索引接口以最新定义中的名称与类型回查；目标消失时拒绝提交。 */
async function currentFilter(id: number, target: ServerFilterDescriptor, ensureCurrent: () => void) {
  const current = await getServerNode(id);
  ensureCurrent();
  const index = (current.filters ?? []).findIndex(f => sameFilter(f, target));
  if (index < 0) throw new Error('该插件已被移除或替换，请刷新插件管理');
  return { current, index };
}

function onToggleFilter(index: number, enabled: boolean) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target) return;
  void run(async ensureCurrent => {
    const latest = await currentFilter(id, target, ensureCurrent);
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
  return hotUpdateServerNode(current.id, filterPayload(current, filters));
}

async function onRemoveFilter(index: number) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target || acting.value) return;
  const version = contextVersion;
  try { await message.confirm(`确定移除插件「${target.name}」？`, '移除插件'); }
  catch { return; }
  if (disposed || props.nodeId !== id || version !== contextVersion) return;
  void run(async ensureCurrent => {
    const latest = await currentFilter(id, target, ensureCurrent);
    return saveFilters(latest.current, (latest.current.filters ?? []).filter((_, i) => i !== latest.index));
  });
}

function onAddFilter(type: string) {
  const id = node.value?.id;
  type = type.trim();
  const exact = props.filterTypes.find(f => f.type === type && f.group !== 'custom');
  const meta = exact ?? props.filterTypes.find(f => f.group === 'custom');
  if (id == null || !type || !meta) return;
  if (!exact && !/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(type)) {
    message.warning('请填写合法的插件全限定类名，如 com.example.MyServerFilter');
    return;
  }
  void run(async ensureCurrent => {
    const current = await getServerNode(id);
    ensureCurrent();
    const filters = [...(current.filters ?? [])];
    const base = type.includes('.') ? type.split('.').pop()! : type;
    let name = base;
    let suffix = 2;
    while (filters.some(f => f.name === name)) name = `${base}-${suffix++}`;
    const params = Object.fromEntries((meta.params ?? [])
      .filter(p => p.defaultValue != null && p.defaultValue !== '')
      .map(p => [p.name, String(p.defaultValue)]));
    filters.push({ name, type, enabled: true, order: Math.max(90, ...filters.map(f => f.order ?? 100)) + 10, params });
    return saveFilters(current, filters);
  });
}

function onMoveFilter(index: number, delta: number) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target) return;
  void run(async ensureCurrent => {
    const latest = await currentFilter(id, target, ensureCurrent);
    const filters = [...(latest.current.filters ?? [])];
    const to = latest.index + delta;
    if (to < 0 || to >= filters.length) return;
    const [item] = filters.splice(latest.index, 1);
    filters.splice(to, 0, item);
    return saveFilters(latest.current, filters.map((f, i) => ({ ...f, order: 100 + i * 10 })));
  });
}

/** 防火墙即后端 firewall ServerFilter：首次挂载、之后复用热启停契约。 */
function onFirewall(enabled: boolean) {
  const id = node.value?.id;
  if (id == null) return;
  void run(async ensureCurrent => {
    const current = await getServerNode(id);
    ensureCurrent();
    const filters = current.filters ?? [];
    const indices = filters.flatMap((f, index) => (f.type || f.name).toLowerCase() === 'firewall' ? [index] : []);
    if (indices.length) {
      for (const index of indices) {
        ensureCurrent();
        await toggleServerFilter(id, index, enabled);
      }
      return { message: `服务防火墙已${enabled ? '开启' : '关闭'}` };
    }
    const meta = props.filterTypes.find(f => f.type.toLowerCase() === 'firewall');
    if (!enabled || !meta) throw new Error('后端未提供 firewall 插件');
    const params = Object.fromEntries((meta.params ?? []).filter(p => p.defaultValue != null)
      .map(p => [p.name, String(p.defaultValue)]));
    const used = new Set(filters.map(f => f.name));
    let name = 'firewall';
    let suffix = 2;
    while (used.has(name)) name = `firewall-${suffix++}`;
    return saveFilters(current, [...filters, { name, type: meta.type, order: 100, enabled: true, params }]);
  });
}

function onApplyParams(index: number, params: Record<string, string>, baseline: Record<string, string>) {
  const id = node.value?.id;
  const target = node.value?.filters?.[index];
  if (id == null || !target) return;
  void run(async ensureCurrent => {
    const latest = await currentFilter(id, target, ensureCurrent);
    const remote = latest.current.filters?.[latest.index]?.params ?? {};
    if (!sameFilterParams(remote, baseline)) {
      if (!disposed && props.nodeId === id) node.value = latest.current;
      throw new Error('服务端参数已变化，草稿已保留；请先核对并重新载入参数');
    }
    const updated = await updateServerFilterParams(id, latest.index, params);
    ensureCurrent();
    const savedFilter = (updated.filters ?? []).find(filter => sameFilter(filter, target));
    if (!savedFilter) throw new Error('参数已保存，但返回数据中未找到对应插件；请刷新核对');
    node.value = updated;
    paramsSaved.value = {
      identity: JSON.stringify([id, target.name, target.type || target.name]),
      params: { ...(savedFilter.params ?? {}) },
    };
    message.success(updated.status === 'RUNNING' ? '插件参数已热更新' : '插件参数已保存，下次启动生效');
  });
}

function openConfig(row: ServerNodeView, index: number) {
  if (props.embedded) emit('open-config', row, index);
  else { activeIndex.value = index; view.value = 'filter'; }
}

function setView(value: 'detail' | 'orchestration' | 'plugins' | 'filter'): void {
  view.value = value;
}

function openOverview(row: ServerNodeView): void {
  view.value = 'detail';
  if (props.embedded) emit('open-overview', row);
}

function openWorkspace(_row: ServerNodeView, kind: 'orchestration' | 'plugins' | 'log'): void {
  if (props.embedded) emit('open-workspace', _row, kind);
  else view.value = kind;
}

function openDetailPage(row: ServerNodeView, index: number): void {
  emit('open-detail-page', row, index);
}
</script>

<template>
  <ReDrawer v-if="!embedded" v-model="visible" :title="drawerTitle" :size="820" direction="rtl" close-only :footer-hidden="true" append-to-body :z-index="5000">
    <template #content>
      <RePanelError :state="detailState" :message="loadError" :rows="8" @retry="load">
        <template v-if="view === 'log'">
          <ReButton layout="square" icon="ArrowLeft" tip="返回服务详情" @click="setView('detail')" />
          <ScServerOperLogPanel :node-id="nodeId" :node-name="node?.name" />
        </template>
        <ScServerDetailBody v-else :node="node" :loading="loading" :acting="acting" :filter-types="filterTypes" :view="view" :active-index="resolvedIndex" :params-saved="paramsSaved" :refresh-error="loadError"
          @update:view="setView" @refresh="load" @start="onStart" @stop="onStop" @restart="onRestart"
          @toggle-filter="onToggleFilter" @remove-filter="onRemoveFilter" @add-filter="onAddFilter" @move-filter="onMoveFilter" @firewall="onFirewall" @apply="onApplyParams"
          @open-config="openConfig" @open-overview="openOverview" @open-workspace="openWorkspace"
          @open-detail-page="openDetailPage" @dirty-change="(dirty: boolean) => emit('dirty-change', dirty)" />
      </RePanelError>
    </template>
  </ReDrawer>
  <RePanelError v-else :state="detailState" :message="loadError" :rows="8" @retry="load">
    <ScServerDetailBody embedded :node="node" :loading="loading" :acting="acting" :filter-types="filterTypes" :view="view === 'log' ? 'detail' : view" :active-index="resolvedIndex" :params-saved="paramsSaved" :refresh-error="loadError"
      @refresh="load" @start="onStart" @stop="onStop" @restart="onRestart"
      @toggle-filter="onToggleFilter" @remove-filter="onRemoveFilter" @add-filter="onAddFilter" @move-filter="onMoveFilter" @firewall="onFirewall" @apply="onApplyParams"
      @open-config="openConfig" @open-overview="openOverview" @open-workspace="openWorkspace"
      @open-detail-page="openDetailPage" @dirty-change="(dirty: boolean) => emit('dirty-change', dirty)" />
  </RePanelError>
</template>
