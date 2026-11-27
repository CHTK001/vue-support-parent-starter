<script setup lang="ts">
/**
 * 服务管理 —— Server 节点编辑抽屉。
 *
 * 三个区段：
 *   1. 基本信息：名称 / 协议（下拉取后端 /protocols，含 Server SPI 动态发现项）/ 引擎 / 监听 / 启用
 *   2. 协议专属配置：按协议动态渲染（代理需 backendHost+backendPort，SIP 需 token，HTTP 走通用传输项）
 *   3. 过滤器编排：左侧 ServerFilter SPI 列表点击加入右侧，支持重复添加、排序、启停、删除；
 *      点击右侧任一插件进入该实现的配置页（不同实现不同页面）
 *
 * 保存提供两种落法：
 *   - 保存：全量替换（运行中的节点会先停止再按新配置重启）
 *   - 保存并热更新：过滤器链就地替换，服务不中断；仅监听参数变更时才自动重启
 */
import { computed, ref, watch } from 'vue';
import { message } from '@repo/core';
import { useRouter } from 'vue-router';
import {
  createServerNode,
  updateServerNode,
  hotUpdateServerNode,
  toggleServerFilter,
  updateServerFilterParams,
  type FilterTypeMeta,
  type ProtocolMeta,
  type ServerFilterDescriptor,
  type ServerNodeView,
} from '../api';
import ScFilterConfigPanel from './ScFilterConfigPanel.vue';
import { resolveFilterDetail } from '../utils/filterDetail';
import {
  buildServerNodePayload,
  validateServerNodeForm,
  type ServerNodeFormModel,
} from '../utils/serverNodeForm';

const props = defineProps<{
  /** 当前编辑的节点；null 表示新增（cloneSource 也为空） */
  node: ServerNodeView | null;
  /** 克隆源（node 为 null 且 cloneSource 有值时走克隆路径） */
  cloneSource?: ServerNodeView | null;
  /** 协议元数据 */
  protocols: ProtocolMeta[];
  /** 插件元数据 */
  filterTypes: FilterTypeMeta[];
  /** 列表中已存在的其他节点名称（用于名称重复校验）；传入空则跳过 */
  existingNames?: string[];
}>();

const emit = defineEmits<{ (e: 'saved'): void }>();

const router = useRouter();
const visible = defineModel<boolean>({ default: false });

/** 是否新建（含克隆）—— node 为空或 node.id 为 0（克隆场景 id 被置零） */
const isCreating = computed(() => !props.node || props.node.id === 0);
/** 是否克隆模式 */
const isClone = computed(() => !props.node && !!props.cloneSource);

/** 抽屉标题（编辑/克隆/插件配置三态） */
const drawerTitle = computed(() => {
  if (view.value !== 'edit') {
    return `插件配置 - ${form.value.filters[activeIndex.value]?.name || ''}`;
  }
  if (isClone.value) return `克隆服务 - ${props.cloneSource?.name || ''}`;
  if (!isCreating.value) return `编辑服务 - ${props.node?.name || ''}`;
  return '新增服务';
});

/** 视图：编辑 / 单个插件配置页 */
const view = ref<'edit' | 'filter'>('edit');
/** 新增/编辑工作台右侧的当前工作区 */
const workspaceTab = ref<'protocol' | 'filter'>('protocol');
/** 是否打开 ServerFilter 选择库 */
const pickerOpen = ref(false);
/** 当前配置的过滤器下标 */
const activeIndex = ref(0);
/** 当前配置的过滤器参数草稿 */
const filterParams = ref<Record<string, string>>({});
/** 提交中 */
const submitting = ref(false);
/** 参数热更新中 */
const applying = ref(false);

/** 表单模型 */
const form = ref({
  name: '',
  protocol: 'http',
  engine: 'jdk',
  host: '0.0.0.0',
  port: 18080 as number | null,
  enabled: 1,
  remark: '',
  config: {} as Record<string, any>,
  filters: [] as ServerFilterDescriptor[],
});

/** HTTP 通用传输项 */
const COMMON_FIELDS = [
  { name: 'contextPath', label: '上下文路径', type: 'string', placeholder: '/api' },
  { name: 'charset', label: '字符集', type: 'string', placeholder: 'UTF-8' },
  { name: 'readTimeout', label: '读超时(ms)', type: 'number' },
  { name: 'writeTimeout', label: '写超时(ms)', type: 'number' },
  { name: 'backlog', label: '积压队列', type: 'number' },
  { name: 'maxConnections', label: '最大连接数', type: 'number' },
  { name: 'maxConcurrency', label: '最大并发数', type: 'number' },
  { name: 'maxRequestSize', label: '最大请求体(字节)', type: 'number' },
  { name: 'responseTimeout', label: '响应超时(ms)', type: 'number' },
  { name: 'gzipEnabled', label: '启用 Gzip', type: 'boolean' },
  { name: 'reactor', label: 'Reactor 模式', type: 'boolean' },
];

/** 代理专属字段 */
const PROXY_FIELDS = [
  { name: 'backendHost', label: '后端地址', type: 'string', placeholder: '127.0.0.1' },
  { name: 'backendPort', label: '后端端口', type: 'number' },
];

/** SIP 专属字段 */
const SIP_FIELDS = [
  { name: 'token', label: '认证令牌', type: 'string' },
  { name: 'dataPlaneMode', label: '数据平面模式', type: 'string', placeholder: 'tcp / udp' },
];

/** FRP 专属字段（令牌留空：新建由后端自动生成随机令牌，编辑保留原令牌） */
const FRP_FIELDS = [
  { name: 'token', label: '认证令牌', type: 'string', placeholder: '留空=新建自动生成 / 编辑保留原令牌' },
];

/**
 * P2P 房间专属字段（后端 RoomProperties 同名键）。
 *
 * <p>房间节点没有「后端地址」：它是信令面的终点，不需要转发到别处。
 * maxPeers 与 STUN/TURN 会随 welcome 下发，客户端据此建 P2P 通道。</p>
 */
const ROOM_FIELDS = [
  { name: 'maxPeers', label: '每房间端点数', type: 'number', placeholder: '2' },
  { name: 'stunServer', label: 'STUN 服务器', type: 'string', placeholder: 'stun:stun.l.google.com:19302' },
  { name: 'turnServer', label: 'TURN 服务器', type: 'string', placeholder: 'turn:turn.example.com:3478' },
  { name: 'turnUser', label: 'TURN 用户', type: 'string' },
  { name: 'turnPassword', label: 'TURN 密码', type: 'string' },
  { name: 'leaseExpiresMs', label: '端点续期(ms)', type: 'number', placeholder: '30000' },
  { name: 'removeEmptyRoomMs', label: '空房回收(ms)', type: 'number', placeholder: '240000' },
];

/** 当前协议元数据 */
const currentProtocol = computed<ProtocolMeta | undefined>(() =>
  props.protocols.find(p => p.alias === form.value.protocol),
);

/** 是否代理类协议 */
const isProxy = computed(() => !!currentProtocol.value?.requiresBackend);

/** 是否 SIP 协议 */
const isSip = computed(() => form.value.protocol === 'sip');

/** 是否 FRP 协议 */
const isFrp = computed(() => form.value.protocol === 'frp');

/** 是否 P2P 房间协议（WebSocket 信令节点，无后端地址） */
const isRoom = computed(() => form.value.protocol === 'room');

/** 协议专属字段集合（按协议类型动态过滤，不再对所有协议展示全部 11 项通用字段） */
const protocolFields = computed(() => {
  const fields: Array<{ name: string; label: string; type: string; placeholder?: string }> = [];
  const alias = form.value.protocol;
  const meta = currentProtocol.value;
  if (isProxy.value) fields.push(...PROXY_FIELDS);
  if (isSip.value) fields.push(...SIP_FIELDS);
  if (isFrp.value) fields.push(...FRP_FIELDS);
  if (isRoom.value) fields.push(...ROOM_FIELDS);
  // HTTP 类协议展示通用传输配置
  if (alias === 'http' || alias === 'https' || alias === 'http2') {
    fields.push(...COMMON_FIELDS);
  }
  // 后端下发了 params schema 时追加协议自定义扩展字段
  if (meta?.params?.length) {
    for (const p of meta.params) {
      if (!fields.some(f => f.name === p.name)) {
        fields.push({ name: p.name, label: p.name, type: p.type ?? 'string', placeholder: p.desc });
      }
    }
  }
  return fields;
});

/**
 * 引擎候选 —— 由后端下发（Server SPI 实际注册名），前端不硬编码。
 *
 * HTTP 一个实现注册多个引擎名（jdk/jdk-http、nio/nio-http、aio/aio-http/iocp），
 * 候选集合随 SPI 注册表变化；其余协议只有自身这一个引擎。
 */
const engineOptions = computed(() => {
  const meta = currentProtocol.value;
  const engines = meta?.engines?.length ? meta.engines : [meta?.defaultEngine || 'jdk'];
  return engines.map(v => ({ label: v, value: v }));
});

/** 插件分组标题 */
const GROUP_LABELS: Record<string, string> = {
  storage: '存储',
  discovery: '服务发现',
  routing: '路由',
  proxy: '代理',
  security: '安全',
  generic: '通用',
};

/** 左侧可用插件按分组归集 */
const filterGroups = computed(() => {
  const groups = new Map<string, FilterTypeMeta[]>();
  props.filterTypes.forEach(f => {
    const key = f.group || 'generic';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(f);
  });
  return Array.from(groups.entries()).map(([key, items]) => ({
    key,
    label: GROUP_LABELS[key] || key,
    items,
  }));
});

/** 左侧搜索 */
const pickerKeyword = ref('');

/**
 * 自定义 ServerFilter 全限定类名。
 *
 * <p>元数据里 group=custom 那条是「任意 ServerFilter 实现」的入口，它的
 * {@code type} 只是一句说明（"ServerFilter 全限定类名"），直接当类型下发后端
 * 会构造失败。必须由用户填真实 FQCN，再以它作为 type/name。</p>
 */
const customFilterType = ref('');

/** 是否为「自定义实现」入口 */
function isCustomPickerItem(meta: FilterTypeMeta) {
  return meta.group === 'custom' || meta.type === 'ServerFilter 全限定类名';
}

/** 粗校验 Java 全限定类名（至少两段、每段是合法标识符） */
function isQualifiedClassName(value: string) {
  return /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(value.trim());
}

/** 过滤后的左侧插件 */
function groupItems(items: FilterTypeMeta[]) {
  const kw = pickerKeyword.value.trim().toLowerCase();
  if (!kw) return items;
  return items.filter(i => `${i.type} ${i.desc}`.toLowerCase().includes(kw));
}

/** 当前搜索命中的可用插件数，用于保持空态与列表互斥 */
const visibleFilterCount = computed(() =>
  filterGroups.value.reduce((count, group) => count + groupItems(group.items).length, 0),
);

/** 已选插件数量统计 */
const selectedCount = computed(() => form.value.filters.length);
/** 已启用插件数量统计（停用插件仍保留在链上） */
const enabledCount = computed(() => form.value.filters.filter(f => f.enabled !== false).length);

// ===== 打开抽屉时同步表单 =====
watch(visible, open => {
  if (!open) return;
  view.value = 'edit';
  workspaceTab.value = 'protocol';
  pickerOpen.value = false;
  pickerKeyword.value = '';
  activeIndex.value = 0;
  filterParams.value = {};
  const n = props.node ?? props.cloneSource;
  if (n) {
    form.value = {
      name: n.name,
      protocol: n.protocol,
      engine: n.engine || 'jdk',
      host: n.host || '0.0.0.0',
      port: n.port ?? null,
      enabled: n.enabled ?? 1,
      remark: n.remark || '',
      config: { ...(n.config || {}) },
      filters: (n.filters || []).map(f => ({ ...f, params: { ...(f.params || {}) } })),
    };
    // 克隆时给名称加后缀引导用户改名
    if (isClone.value) {
      form.value.name = `${n.name}-clone`;
    }
  } else {
    const first = props.protocols[0];
    form.value = {
      name: '',
      protocol: first?.alias || 'http',
      engine: first?.defaultEngine || 'jdk',
      host: '0.0.0.0',
      port: first?.defaultPort ?? 18080,
      enabled: 1,
      remark: '',
      config: {},
      filters: [],
    };
  }
});

/** 切换协议时同步引擎与默认端口 */
watch(
  () => form.value.protocol,
  (next, prev) => {
    if (next === prev) return;
    const meta = props.protocols.find(p => p.alias === next);
    form.value.engine = meta?.defaultEngine || 'jdk';
    if (!form.value.port || form.value.port === props.protocols.find(p => p.alias === prev)?.defaultPort) {
      form.value.port = meta?.defaultPort ?? null;
    }
  },
);

/** 读取协议配置项 */
function configValue(name: string) {
  return form.value.config?.[name] ?? '';
}

/** 写入协议配置项 */
function setConfig(name: string, value: any) {
  const next = { ...(form.value.config || {}) };
  if (value === '' || value === null || value === undefined) {
    delete next[name];
  } else {
    next[name] = value;
  }
  form.value.config = next;
}

// ===== 过滤器编排 =====
/** 生成同服务内唯一的过滤器名 */
function uniqueName(base: string) {
  const used = new Set(form.value.filters.map(f => f.name));
  if (!used.has(base)) return base;
  let i = 2;
  while (used.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

/** 新增一个过滤器实例（支持重复添加同一实现） */
function addFilter(meta: FilterTypeMeta) {
  // 自定义实现入口：类型取用户填写的 FQCN，而不是元数据里那句说明
  const custom = isCustomPickerItem(meta);
  const resolvedType = custom ? customFilterType.value.trim() : meta.type;
  if (custom) {
    if (!isQualifiedClassName(resolvedType)) {
      message.warning('请先填写 ServerFilter 的全限定类名（如 com.chua.xxx.MyFilter）');
      return;
    }
    if (form.value.filters.some(f => f.type === resolvedType)) {
      message.warning(`该实现已在链上：${resolvedType}`);
      return;
    }
  }
  const base = resolvedType.includes('.') ? resolvedType.split('.').pop() || resolvedType : resolvedType;
  const name = uniqueName(base);
  const params: Record<string, string> = {};
  (meta.params || []).forEach(p => {
    if (p.defaultValue !== undefined && p.defaultValue !== null && p.defaultValue !== '') {
      params[p.name] = String(p.defaultValue);
    }
  });
  const nextOrder = form.value.filters.length
    ? Math.max(...form.value.filters.map(f => f.order ?? 100)) + 10
    : 100;
  form.value.filters.push({
    name,
    type: resolvedType,
    order: nextOrder,
    enabled: true,
    params,
  });
  if (custom) {
    customFilterType.value = '';
  }
  message.success(`已添加插件 ${name}`);
}

/** 移除 */
function removeFilter(index: number) {
  commitActiveFilterDraft();
  const target = form.value.filters[index];
  const wasActive = index === activeIndex.value;
  form.value.filters.splice(index, 1);
  if (!form.value.filters.length) {
    activeIndex.value = 0;
    filterParams.value = {};
    workspaceTab.value = 'protocol';
  } else {
    if (index < activeIndex.value) activeIndex.value -= 1;
    if (activeIndex.value >= form.value.filters.length) activeIndex.value = form.value.filters.length - 1;
    if (wasActive || index < activeIndex.value) {
      filterParams.value = { ...(form.value.filters[activeIndex.value]?.params || {}) };
    }
  }
  message.success(`已移除插件 ${target?.name ?? ''}`);
}

/** 上移 / 下移 */
function moveFilter(index: number, delta: number) {
  const target = index + delta;
  if (target < 0 || target >= form.value.filters.length) return;
  commitActiveFilterDraft();
  const list = form.value.filters;
  const [item] = list.splice(index, 1);
  list.splice(target, 0, item);
  if (activeIndex.value === index) activeIndex.value = target;
  else if (activeIndex.value === target) activeIndex.value = index;
  // 重排 order，保证与列表顺序一致
  list.forEach((f, i) => {
    f.order = 100 + i * 10;
  });
}

/** 启用开关（编辑态仅改草稿） */
function toggleDraft(index: number, enabled: boolean) {
  const f = form.value.filters[index];
  if (f) f.enabled = enabled;
}

/** 将当前配置工作区的参数写回草稿，避免切换插件/工作区时丢失未保存输入。 */
function commitActiveFilterDraft() {
  if (workspaceTab.value !== 'filter') return;
  const f = form.value.filters[activeIndex.value];
  if (f) f.params = { ...filterParams.value };
}

/** 进入某个过滤器的配置页 */
function openFilterConfig(index: number) {
  const f = form.value.filters[index];
  if (!f) return;
  commitActiveFilterDraft();
  activeIndex.value = index;
  filterParams.value = { ...(f.params || {}) };
  workspaceTab.value = 'filter';
}

/** 切换工作区时先提交当前草稿，再以活动插件的最新参数初始化配置面板。 */
function setWorkspaceTab(tab: 'protocol' | 'filter') {
  commitActiveFilterDraft();
  if (tab === 'filter') {
    const f = form.value.filters[activeIndex.value];
    if (!f) return;
    filterParams.value = { ...(f.params || {}) };
  }
  workspaceTab.value = tab;
}

/** 当前配置页的插件元数据 */
const activeFilterType = computed(() => form.value.filters[activeIndex.value]?.type
  || form.value.filters[activeIndex.value]?.name
  || '');
const activeMeta = computed<FilterTypeMeta | null>(() =>
  props.filterTypes.find(f => f.type === activeFilterType.value) || null,
);

/** 返回编辑视图（回写参数草稿） */
function backToEdit(commit = true) {
  if (commit) {
    const f = form.value.filters[activeIndex.value];
    if (f) f.params = { ...filterParams.value };
  }
  workspaceTab.value = 'protocol';
}

/**
 * 草稿过滤器在「线上过滤器链」里的下标。
 *
 * <p>{@code /filters/{index}/...} 这两组热操作接口的 index 指**已落库**的链，
 * 而编辑抽屉允许先增删、排序再进入某个插件的配置页——此时草稿下标与线上下标
 * 不再相等。过滤器名在同一服务内唯一，因此按 name 映射；找不到说明该插件
 * 尚未保存，返回 -1。</p>
 *
 * @param target 草稿里的过滤器
 * @returns 线上链下标；未落库时为 -1
 */
function liveFilterIndex(target?: ServerFilterDescriptor): number {
  if (!target) return -1;
  return (props.node?.filters || []).findIndex(f => f.name === target.name);
}

/** 该服务是否运行中 */
const isLive = computed(() => props.node?.status === 'RUNNING');

/** 热更新当前过滤器参数（需节点已存在） */
async function applyFilterParams() {
  const node = props.node;
  const f = form.value.filters[activeIndex.value];
  // 原链上已有该插件：只把参数写回草稿会让用户误以为已生效，因此先落地草稿再热更新
  if (f) f.params = { ...filterParams.value };
  if (!node) {
    message.info('服务尚未创建，参数将随创建一并提交');
    backToEdit(false);
    return;
  }
  const index = liveFilterIndex(f);
  if (index < 0) {
    // 新挂载、尚未保存到服务上的插件：线上链里没有它，热更新无处可打
    message.info('该插件尚未保存到服务，参数将随「保存」一并提交');
    backToEdit(false);
    return;
  }
  applying.value = true;
  try {
    await updateServerFilterParams(node.id, index, filterParams.value);
    message.success('过滤器参数已热更新，服务未中断');
    emit('saved');
    backToEdit(false);
  } catch (e) {
    message.error((e as Error).message);
  } finally {
    applying.value = false;
  }
}

/**
 * 打开插件深度查看页（不同实现不同页面）。
 *
 * node 型（如 file-storage）的深度页面由插件自身 HTTP 服务托管，但表单态尚未保存/启动、
 * 拿不到节点地址，因此只给出提示；保存启动后可从服务详情页打开。
 * route 型（如 service-discovery）由宿主应用托管，校验路由存在后跳转。
 */
function openFilterDetailPage() {
  const target = resolveFilterDetail(activeMeta.value, form.value.filters[activeIndex.value], null);
  if (!target) {
    message.info('该插件未提供深度查看页');
    return;
  }
  if (target.kind === 'unavailable') {
    message.info(target.reason);
    return;
  }
  if (target.kind === 'node') {
    window.open(target.url, '_blank', 'noopener');
    return;
  }
  // 宿主应用可能未挂载目标页面，先校验路由再跳，避免死链
  if (!router.resolve(target.path).matched.length) {
    message.info(`当前应用未接入该插件的深度查看页（${target.path}）`);
    return;
  }
  visible.value = false;
  router.push(target.path);
}

// ===== 提交 =====
/** 表单校验（规则集中在 utils/serverNodeForm，便于单测） */
function validate() {
  const result = validateServerNodeForm(form.value as ServerNodeFormModel, {
    requiresBackend: isProxy.value,
  }, props.existingNames);
  if (!result.ok) {
    message.warning(result.message || '表单校验未通过');
    return false;
  }
  return true;
}

/** 组装请求体（规则集中在 utils/serverNodeForm，便于单测） */
function buildPayload() {
  commitActiveFilterDraft();
  return buildServerNodePayload(form.value as ServerNodeFormModel);
}

/** 失败响应里是否带已落库的节点（后端常见「已保存但启动失败」场景） */
function hasPersistedNode(e: unknown): boolean {
  const data = (e as Error & { data?: unknown })?.data;
  if (!data || typeof data !== 'object') return false;
  const d = data as Record<string, unknown>;
  if ('id' in d) return true;
  // 热更新失败响应把节点放在 data.node 里（如监听参数改坏后返回
  // { node: {...}, hotApplied, restarted, ... }），同样表示已落库。
  const nested = d.node;
  return !!nested && typeof nested === 'object' && 'id' in (nested as Record<string, unknown>);
}

/** 保存（全量替换） */
async function submit() {
  if (!validate()) return;
  submitting.value = true;
  try {
    if (!isCreating.value) {
      await updateServerNode(props.node!.id, buildPayload());
      message.success('已保存，运行中的实例已按新配置重启');
    } else {
      await createServerNode(buildPayload());
      message.success('已创建');
    }
    emit('saved');
    visible.value = false;
  } catch (e) {
    message.error((e as Error).message);
    // 后端可能返回 success=false 但 data 已是落库节点（例如监听参数导致
    // 启动失败）。此时仍要刷新列表并关闭抽屉，否则用户既看不到异常节点，
    // 也没法点详情/编辑/删除去排查。
    if (hasPersistedNode(e)) {
      emit('saved');
      visible.value = false;
    }
  } finally {
    submitting.value = false;
  }
}

/** 保存并热更新（过滤器链就地替换，服务不中断） */
async function submitHot() {
  if (!validate()) return;
  const payload = buildPayload();
  // 克隆或未保存节点：无热更新语义，退化为创建
  if (isCreating.value) {
    submitting.value = true;
    try {
      await createServerNode(payload);
      message.success('已创建');
      emit('saved');
      visible.value = false;
    } catch (e) {
      message.error((e as Error).message);
      if (hasPersistedNode(e)) {
        emit('saved');
        visible.value = false;
      }
    } finally {
      submitting.value = false;
    }
    return;
  }
  submitting.value = true;
  try {
    const result = await hotUpdateServerNode(props.node!.id, payload);
    if (result?.restarted) {
      message.warning(result.message || '监听参数变更，已自动重启节点');
    } else if (result?.hotApplied) {
      message.success(result.message || '已热更新，服务未中断');
    } else {
      message.info(result?.message || '定义已保存');
    }
    emit('saved');
    visible.value = false;
  } catch (e) {
    message.error((e as Error).message);
    // 热更新把监听参数改成无法启动的值时，后端同样可能返回已落库的
    // ERROR 节点（保存成功、重启失败）。保持和新建一致：刷新列表、关闭
    // 抽屉，让异常节点可继续详情/编辑/启停/删除。
    if (hasPersistedNode(e)) {
      emit('saved');
      visible.value = false;
    }
  } finally {
    submitting.value = false;
  }
}

/** 热切换已保存节点上的过滤器启停 */
async function toggleLive(draftIndex: number, enabled: boolean) {
  const node = props.node;
  if (!node || node.status !== 'RUNNING') return;
  // 与参数热更新同理：接口下标指线上链，必须按名称回查，未落库的插件没有线上下标
  const target = form.value.filters[draftIndex];
  const index = liveFilterIndex(target);
  if (index < 0) {
    message.info('该插件尚未保存到服务，启停将随「保存」一并生效');
    return;
  }
  try {
    await toggleServerFilter(node.id, index, enabled);
    message.success(`过滤器已${enabled ? '启用' : '停用'}（热生效）`);
    emit('saved');
  } catch (e) {
    message.error((e as Error).message);
  }
}
</script>

<template>
  <ReDrawer
    v-model="visible"
    :title="drawerTitle"
    :size="view === 'edit' ? 1000 : 760"
    direction="rtl"
    close-only
    :footer-hidden="true"
  >
    <template #content>
      <!-- ============ 服务装配台 ============ -->
      <div v-if="view === 'edit'" class="server-form server-workbench">
        <header class="server-form-head">
          <div>
            <div class="server-form-kicker">SERVICE BUILDER / {{ isCreating ? 'NEW NODE' : 'EDIT NODE' }}</div>
            <h2>{{ drawerTitle }}</h2>
            <p>先确定监听入口，再编排请求处理链。所有参数均来自当前协议与插件元数据。</p>
          </div>
          <div class="server-form-summary">
            <ReTag type="primary">{{ currentProtocol?.alias || form.protocol }}</ReTag>
            <span class="summary-separator">·</span>
            <span class="summary-mono">{{ form.host }}:{{ form.port ?? '-' }}</span>
            <span class="summary-separator">·</span>
             <span>{{ selectedCount }} 个插件 · {{ enabledCount }} 个已启用</span>
          </div>
        </header>

        <div class="server-workbench-grid">
          <aside class="server-identity">
            <div class="section-kicker"><span>01</span><strong>服务身份</strong></div>
            <div class="identity-protocol">
              <span class="identity-protocol-label">CURRENT PROTOCOL</span>
              <strong>{{ currentProtocol?.alias || form.protocol }}</strong>
              <span>{{ currentProtocol?.desc || 'Server 节点' }}</span>
            </div>
            <div class="identity-fields">
              <div class="identity-field">
                <label>服务名称<span class="required-mark">*</span></label>
                <ReInput v-model="form.name" placeholder="如 fileserver-01" />
              </div>
              <div class="identity-field">
                <label>协议类型<span class="required-mark">*</span></label>
                <ReSelect v-model="form.protocol" :data="protocols.map(p => ({ label: `${p.alias}${p.spi ? '（SPI）' : ''} - ${p.desc}`, value: p.alias }))" filterable />
                <span v-if="currentProtocol" class="field-note">默认端口 {{ currentProtocol.defaultPort ?? '-' }} · 默认引擎 {{ currentProtocol.defaultEngine ?? '-' }}</span>
              </div>
              <div class="identity-field">
                <label>传输引擎</label>
                <ReSelect v-model="form.engine" :data="engineOptions" />
              </div>
              <div class="identity-field">
                <label>监听入口<span class="required-mark">*</span></label>
                <div class="listen-fields">
                  <ReInput v-model="form.host" placeholder="0.0.0.0" />
                  <ReInputNumber v-model="form.port" :min="1" :max="65535" />
                </div>
                <span class="field-note">地址 / 端口</span>
              </div>
              <div class="identity-field">
                <label>备注</label>
                <ReInput v-model="form.remark" type="textarea" :rows="2" placeholder="用途说明" />
              </div>
            </div>
            <div class="identity-switch">
              <div><strong>自动启用</strong><span>随应用启动自动拉起</span></div>
              <ReSwitch :model-value="form.enabled === 1" aria-label="自动启用" @change="(v: string | number | boolean) => (form.enabled = v ? 1 : 0)" />
            </div>
          </aside>

          <main class="server-main-stage">
            <section class="chain-section">
              <div class="section-heading">
                <div class="section-heading-copy">
                  <div class="section-kicker"><span>02</span><strong>请求处理链</strong></div>
                  <p>请求将按此顺序通过插件；点击节点在下方配置。</p>
                </div>
                <div class="section-heading-actions">
                   <ReTag type="success">{{ enabledCount }} 个已启用</ReTag>
                  <ReButton show-text icon="Plus" type="primary" @click="pickerOpen = true">添加插件</ReButton>
                </div>
              </div>
              <div v-if="form.filters.length" class="chain-list">
                <div v-for="(f, index) in form.filters" :key="f.name" class="chain-node" :class="{ 'is-off': f.enabled === false, 'is-active': workspaceTab === 'filter' && index === activeIndex }">
                  <ReButton class="chain-node-open" :show-text="true" @click="openFilterConfig(index)">
                    <span class="chain-node-index">{{ String(index + 1).padStart(2, '0') }}</span>
                    <span class="chain-node-content">
                      <span class="chain-node-name">{{ f.name }}</span>
                      <span class="chain-node-meta">{{ f.type }} · order {{ f.order ?? 100 }} · {{ Object.keys(f.params || {}).length }} 个参数</span>
                    </span>
                    <ReTag :type="f.enabled === false ? 'info' : 'success'">{{ f.enabled === false ? '已停用' : '已启用' }}</ReTag>
                    <ArrowRight class="chain-node-arrow" aria-hidden="true" />
                  </ReButton>
                  <div class="chain-node-ops">
                    <ReSwitch :model-value="f.enabled !== false" :aria-label="`${f.name} 启用`" @change="(v: string | number | boolean) => { toggleDraft(index, !!v); toggleLive(index, !!v); }" />
                    <ReButton icon="Top" layout="square" tip="上移一位" aria-label="上移一位" :disabled="index === 0" @click="moveFilter(index, -1)" />
                    <ReButton icon="Bottom" layout="square" tip="下移一位" aria-label="下移一位" :disabled="index === form.filters.length - 1" @click="moveFilter(index, 1)" />
                    <ReButton icon="Delete" layout="square" type="danger" tip="从链上移除" aria-label="从链上移除" @click="removeFilter(index)" />
                  </div>
                </div>
              </div>
              <div v-else class="chain-empty">
                <span class="chain-empty-mark">+</span>
                <strong>请求处理链为空</strong>
                <span>添加第一个插件，开始组装这个服务。</span>
                <ReButton show-text icon="Plus" @click="pickerOpen = true">选择插件</ReButton>
              </div>
            </section>

            <section class="workspace-panel">
              <div class="workspace-tabs">
                 <ReButton show-text :class="{ 'is-active': workspaceTab === 'protocol' }" @click="setWorkspaceTab('protocol')">协议参数</ReButton>
                 <ReButton show-text :class="{ 'is-active': workspaceTab === 'filter' }" :disabled="!form.filters.length" @click="setWorkspaceTab('filter')">插件配置<span v-if="form.filters.length"> · {{ form.filters[activeIndex]?.name }}</span></ReButton>
                <span class="workspace-tabs-meta">{{ workspaceTab === 'protocol' ? `${currentProtocol?.alias || form.protocol} / ${protocolFields.length} 项` : '按插件 schema 配置' }}</span>
              </div>
              <div v-if="workspaceTab === 'protocol'" class="protocol-workspace">
                <div class="workspace-title"><div><strong>协议配置</strong><span>{{ currentProtocol?.desc || '当前协议' }}</span></div><ReTag v-if="currentProtocol?.spi" type="primary">Server SPI</ReTag></div>
                <div v-if="protocolFields.length" class="cfg-grid">
                  <div v-for="field in protocolFields" :key="field.name" class="cfg-field">
                    <label>{{ field.label }}</label>
                    <ReSwitch v-if="field.type === 'boolean'" :model-value="String(configValue(field.name)).toLowerCase() === 'true' || String(configValue(field.name)) === '1'" @change="(v: string | number | boolean) => setConfig(field.name, v ? 'true' : 'false')" />
                    <ReInputNumber v-else-if="field.type === 'number'" :model-value="configValue(field.name) === '' ? undefined : Number(configValue(field.name))" :min="0" @update:model-value="(v: number | undefined) => setConfig(field.name, v)" />
                    <ReInput v-else :model-value="String(configValue(field.name))" :placeholder="field.placeholder || ''" @update:model-value="(v: string | number) => setConfig(field.name, v)" />
                  </div>
                </div>
                <div v-else class="workspace-empty">当前协议没有额外配置项。</div>
              </div>
              <div v-else class="filter-workspace">
                <ScFilterConfigPanel v-model="filterParams" :meta="activeMeta" :filter-type="activeFilterType" :live="isLive" :applying="applying" @apply="applyFilterParams" @open-detail-page="openFilterDetailPage" />
              </div>
            </section>
          </main>
        </div>

        <div v-if="pickerOpen" class="plugin-library">
          <div class="library-head"><div><span class="server-form-kicker">PLUGIN LIBRARY</span><h3>添加请求处理插件</h3></div><ReButton icon="Close" layout="square" tip="关闭" aria-label="关闭插件库" @click="pickerOpen = false" /></div>
          <ReInput v-model="pickerKeyword" prefix-icon="Search" clearable aria-label="搜索可用插件" placeholder="搜索名称或说明" />
          <div class="library-body">
            <div v-for="group in filterGroups" :key="group.key" class="library-group">
              <template v-if="groupItems(group.items).length">
                <div class="library-group-title">{{ group.label }}</div>
                <div v-for="item in groupItems(group.items)" :key="item.type" class="library-item">
                  <ReButton show-text class="library-item-main" @click="addFilter(item); pickerOpen = false">
                    <span><strong>{{ item.type }}</strong><small>{{ item.desc }}</small></span>
                    <ReTag :type="item.spi ? 'success' : 'primary'">{{ item.spi ? 'SPI' : '预设' }}</ReTag>
                    <Plus aria-hidden="true" />
                  </ReButton>
                  <ReInput v-if="isCustomPickerItem(item)" v-model="customFilterType" aria-label="ServerFilter 全限定类名" placeholder="com.example.MyServerFilter" clearable />
                </div>
              </template>
            </div>
            <div v-if="!filterTypes.length" class="picker-empty">未获取到插件元数据</div>
            <div v-else-if="!visibleFilterCount" class="picker-empty">没有匹配的插件，试试其他关键词</div>
          </div>
        </div>

        <div class="form-actions">
          <span class="dim">{{ isCreating ? '创建后可立即启动服务' : '热更新会就地替换过滤器链，服务不中断' }}</span>
          <ReButton show-text icon="Close" @click="visible = false">取消</ReButton>
          <ReButton show-text icon="Check" :loading="submitting" @click="submit">保存</ReButton>
          <ReButton show-text icon="Lightning" type="primary" :loading="submitting" @click="submitHot">{{ isCreating ? '创建并启动' : '保存并热更新' }}</ReButton>
        </div>
      </div>

      <!-- ============ 单个插件配置页 ============ -->
      <div v-else class="filter-page">
        <div class="filter-page-bar">
          <ReButton show-text icon="ArrowLeft" @click="backToEdit()">返回编排</ReButton>
          <span class="dim">第 {{ activeIndex + 1 }} 个插件 · {{ form.filters[activeIndex]?.name }}</span>
        </div>
        <ScFilterConfigPanel
          v-model="filterParams"
          :meta="activeMeta"
          :filter-type="activeFilterType"
          :live="isLive"
          :applying="applying"
          @apply="applyFilterParams"
          @open-detail-page="openFilterDetailPage"
        />
      </div>
    </template>
  </ReDrawer>
</template>

<style scoped lang="scss">
/* 本文件原先整套用 pages/server/src/styles/tokens.css 的私有令牌（--text-* / --bg-*
   / --border-subtle / --brand-* / --shadow-card / --transition-base），而那份 tokens.css
   只有 :root、没有暗色变体，暗色模式下这些值全部停留在亮色。已统一改走 EP 语义令牌。 */
.server-form,
.filter-page {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 抽屉内表单科技感：字段行悬浮高亮 */
.server-form :deep(.el-form-item) {
  border-radius: var(--el-radius-md);
  padding: 4px 8px;
  transition: background-color 0.2s ease;
  &:hover {
    background: color-mix(in srgb, var(--el-color-primary) 3%, transparent);
  }
}
.form-hint {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  margin-left: 8px;
}
.spi-badge {
  margin-left: 8px;
  padding: 1px 6px;
  border-radius: var(--el-radius-xs, 4px);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  color: var(--el-color-primary);
}
.cfg-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 12px 24px;
  padding: 0 0 8px;
}
.cfg-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.cfg-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

/* 左选右加 */
.picker {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  min-height: 300px;
  min-width: 0;
}
.picker-col {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  overflow: hidden;
  background: var(--el-bg-color);
}
.picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 12px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-lighter);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.picker-search {
  width: clamp(140px, 40%, 220px);
}
.picker-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 380px;
}
.picker-group-title {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  padding: 4px 6px;
  letter-spacing: 0.3px;
}
.picker-item {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-bg-color);
  overflow: hidden;
}
.pi-trigger {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
  padding: 8px 10px;
  border: 0;
  border-radius: inherit;
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
  &:hover {
    background: color-mix(in srgb, var(--el-color-primary) 5%, var(--el-bg-color));
  }
  &:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }
}
.pi-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.pi-type {
  font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, monospace;
  color: var(--el-text-color-primary);
}
.pi-desc {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pi-custom {
  padding: 0 10px 8px;
}
.pi-add {
  width: 14px;
  height: 14px;
  color: var(--el-color-primary);
  flex-shrink: 0;
}
.picker-empty {
  padding: 24px 12px;
  text-align: center;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.7;
}
.selected-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-bg-color);
  transition:
    border-color 0.2s ease,
    background-color 0.2s ease;
  &:hover {
    border-color: var(--el-color-primary-light-5);
    background: color-mix(in srgb, var(--el-color-primary) 4%, var(--el-bg-color));
  }
}
.si-open {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  border-radius: var(--el-radius-sm, 6px);
  color: inherit;
  background: transparent;
  text-align: left;
  cursor: pointer;
  &:focus-visible {
    outline: none;
    box-shadow: var(--focus-ring);
  }
}
.selected-item.is-off {
  background: var(--el-fill-color-lighter);
}
.si-order {
  width: 22px;
  height: 22px;
  /* 22px 正圆：50% 与 full 档(9999px) 等价，统一到令牌 */
  border-radius: var(--el-radius-full, 9999px);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  color: var(--el-color-primary);
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.si-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
/* 进入配置页的方向箭头：默认淡灰，悬停/聚焦时转主色并右移，
   用 150-300ms 的 transform 过渡而不是 scale，避免图标抖动 */
.si-go {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  color: var(--el-text-color-placeholder);
  transition:
    transform var(--el-transition-duration-fast, 0.2s) ease,
    color var(--el-transition-duration-fast, 0.2s) ease;
}
.selected-item:hover .si-go,
.selected-item:focus-visible .si-go {
  color: var(--el-color-primary);
  transform: translateX(2px);
}
.si-name {
  font-size: 12px;
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, monospace;
  display: flex;
  align-items: center;
  gap: 6px;
}
.si-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
}
.si-ops {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
/* 竖线分隔「启停开关」与「结构操作」：两类动作语义不同，混排时用户会误把开关当删除类 */
.si-ops-line {
  width: 1px;
  height: 18px;
  margin: 0 2px;
  background: var(--el-border-color-lighter);
  flex-shrink: 0;
}
.form-actions,
.filter-page-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
  min-width: 0;
}
.filter-page-bar .dim {
  overflow-wrap: anywhere;
}

@media (max-width: 860px) {
  .picker {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 520px) {
  .picker-head {
    align-items: flex-start;
    flex-wrap: wrap;
  }
  .picker-search {
    width: 100%;
  }
  .selected-item {
    flex-wrap: wrap;
  }
  .si-ops {
    width: 100%;
    justify-content: flex-end;
  }
}

/* 尊重系统「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
  .pi-trigger,
  .si-go,
  .selected-item {
    transition: none;
  }
}

/* 服务装配台：左侧是节点身份，右侧是请求链与参数工作区。 */
.server-workbench {
  position: relative;
  height: 100%;
  min-height: 0;
  gap: 0;
  overflow: hidden;
  background: var(--el-fill-color-lighter);
}
.server-form-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding: 18px 22px 16px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
  flex: 0 0 auto;
}
.server-form-kicker {
  display: block;
  color: var(--el-text-color-placeholder);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1.1px;
  line-height: 1.4;
}
.server-form-head h2 {
  margin: 4px 0 3px;
  color: var(--el-text-color-primary);
  font-size: 20px;
  font-weight: 650;
  letter-spacing: -0.2px;
}
.server-form-head p {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.55;
}
.server-form-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  white-space: nowrap;
}
.summary-separator { color: var(--el-border-color); }
.summary-mono {
  color: var(--el-text-color-primary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
}
.server-workbench-grid {
  display: grid;
  grid-template-columns: minmax(260px, 31%) minmax(0, 1fr);
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
.server-identity {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  min-height: 0;
  padding: 20px;
  overflow: auto;
  background: var(--el-bg-color);
  border-right: 1px solid var(--el-border-color-lighter);
}
.section-kicker {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--el-text-color-primary);
  font-size: 14px;
}
.section-kicker > span {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--el-radius-sm, 6px);
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 10%, var(--el-bg-color));
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
}
.identity-protocol {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 116px;
  padding: 16px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 16%, var(--el-border-color-lighter));
  border-radius: var(--el-radius-lg, 12px);
  background: color-mix(in srgb, var(--el-color-primary) 7%, var(--el-bg-color));
}
.identity-protocol-label {
  color: var(--el-text-color-placeholder);
  font-size: 10px;
  letter-spacing: 1px;
}
.identity-protocol strong {
  margin-top: 4px;
  color: var(--el-color-primary);
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 30px;
  font-weight: 650;
  line-height: 1;
}
.identity-protocol > span:last-child {
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.identity-fields {
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.identity-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.identity-field > label,
.cfg-field > label {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.4;
}
.required-mark { margin-left: 3px; color: var(--el-color-danger); }
.identity-field :deep(.re-input),
.identity-field :deep(.re-select),
.identity-field :deep(.re-input-number),
.identity-field :deep(.el-input),
.identity-field :deep(.el-select),
.identity-field :deep(.el-input-number) { width: 100%; }
.listen-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 88px;
  gap: 8px;
}
.field-note {
  color: var(--el-text-color-placeholder);
  font-size: 10px;
  line-height: 1.45;
}
.identity-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: auto;
  padding-top: 14px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.identity-switch > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}
.identity-switch strong { color: var(--el-text-color-primary); font-size: 12px; font-weight: 600; }
.identity-switch span { color: var(--el-text-color-placeholder); font-size: 10px; }
.server-main-stage {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  min-height: 0;
   padding: 20px 28px 16px 22px;
  overflow: hidden;
  background: var(--el-fill-color-lighter);
}
.chain-section { flex: 0 0 auto; min-width: 0; }
.section-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  min-width: 0;
}
.section-heading-copy { min-width: 0; }
.section-heading-copy p {
  margin: 7px 0 0 32px;
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.section-heading-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.chain-list {
  display: flex;
  gap: 10px;
  max-height: 178px;
  margin-top: 14px;
  padding: 2px 2px 6px;
  overflow-x: auto;
  overflow-y: hidden;
}
.chain-node {
  display: flex;
  flex: 1 1 0;
  min-width: 230px;
  min-height: 92px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-bg-color);
  transition: border-color var(--el-transition-duration-fast, 0.2s) ease, box-shadow var(--el-transition-duration-fast, 0.2s) ease, transform var(--el-transition-duration-fast, 0.2s) ease;
}
.chain-node:hover { transform: translateY(-2px); box-shadow: var(--el-box-shadow-light); }
.chain-node.is-active { border-color: var(--el-color-primary); box-shadow: 0 0 0 2px color-mix(in srgb, var(--el-color-primary) 12%, transparent); }
.chain-node.is-off { background: var(--el-fill-color-lighter); }
.chain-node-open {
  display: flex !important;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1 1 auto;
  padding: 13px 12px !important;
  border: 0 !important;
  border-radius: var(--el-radius-lg, 12px) 0 0 var(--el-radius-lg, 12px) !important;
  background: transparent !important;
  text-align: left;
}
.chain-node-index {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: 0 0 auto;
  border-radius: var(--el-radius-sm, 6px);
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 10%, var(--el-bg-color));
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-size: 11px;
}
.chain-node-content { display: flex; flex-direction: column; gap: 5px; min-width: 0; flex: 1 1 auto; }
.chain-node-name { overflow: hidden; color: var(--el-text-color-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 13px; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
.chain-node-meta { overflow: hidden; color: var(--el-text-color-secondary); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.chain-node-arrow { width: 15px; height: 15px; flex: 0 0 auto; color: var(--el-text-color-placeholder); }
.chain-node-ops { display: flex; align-items: center; gap: 5px; padding: 0 8px 0 4px; border-left: 1px solid var(--el-border-color-lighter); }
.chain-empty { display: flex; align-items: center; gap: 10px; margin-top: 14px; padding: 16px; border: 1px dashed var(--el-border-color); border-radius: var(--el-radius-lg, 12px); background: var(--el-bg-color); color: var(--el-text-color-secondary); font-size: 12px; }
.chain-empty-mark { display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--el-radius-sm, 6px); color: var(--el-color-primary); background: color-mix(in srgb, var(--el-color-primary) 10%, var(--el-bg-color)); font-size: 18px; }
.chain-empty strong { color: var(--el-text-color-primary); font-size: 12px; }
.chain-empty > span:nth-of-type(2) { flex: 1; color: var(--el-text-color-placeholder); font-size: 11px; }
.workspace-panel { display: flex; flex-direction: column; min-width: 0; min-height: 0; flex: 1 1 auto; overflow: hidden; border: 1px solid var(--el-border-color-lighter); border-radius: var(--el-radius-lg, 12px); background: var(--el-bg-color); }
.workspace-tabs { display: flex; align-items: stretch; gap: 20px; min-height: 46px; padding: 0 16px; border-bottom: 1px solid var(--el-border-color-lighter); }
.workspace-tabs > .re-button { position: relative; height: 46px; padding: 0 !important; border: 0 !important; border-radius: 0 !important; color: var(--el-text-color-secondary); background: transparent !important; font-size: 12px; }
.workspace-tabs > .re-button.is-active { color: var(--el-color-primary); font-weight: 600; }
.workspace-tabs > .re-button.is-active::after { position: absolute; right: 0; bottom: -1px; left: 0; height: 2px; background: var(--el-color-primary); content: ''; }
.workspace-tabs-meta { display: flex; align-items: center; margin-left: auto; color: var(--el-text-color-placeholder); font-size: 10px; }
.protocol-workspace, .filter-workspace { min-height: 0; flex: 1 1 auto; overflow: auto; padding: 16px 18px; }
.workspace-title { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.workspace-title > div { display: flex; align-items: baseline; gap: 10px; }
.workspace-title strong { color: var(--el-text-color-primary); font-size: 13px; }
.workspace-title span { color: var(--el-text-color-placeholder); font-size: 11px; }
.cfg-grid { grid-template-columns: repeat(2, minmax(220px, 1fr)); gap: 14px 26px; padding: 0; }
.cfg-field { display: grid; grid-template-columns: minmax(100px, 128px) minmax(0, 1fr); align-items: center; gap: 12px; min-width: 0; }
.cfg-field > label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; }
.cfg-field :deep(.re-input), .cfg-field :deep(.re-input-number), .cfg-field :deep(.el-input), .cfg-field :deep(.el-input-number) { width: 100%; }
.workspace-empty { padding: 26px; color: var(--el-text-color-placeholder); text-align: center; font-size: 12px; }
.filter-workspace :deep(.filter-config) { gap: 10px; }
.plugin-library { position: absolute; z-index: 10; top: 88px; right: 22px; bottom: 72px; display: flex; flex-direction: column; gap: 12px; width: min(420px, calc(100% - 44px)); padding: 18px; overflow: hidden; border: 1px solid var(--el-border-color-lighter); border-radius: var(--el-radius-lg, 12px); background: var(--el-bg-color); box-shadow: var(--el-box-shadow-dark); }
.library-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.library-head h3 { margin: 4px 0 0; color: var(--el-text-color-primary); font-size: 16px; font-weight: 650; }
.library-body { min-height: 0; flex: 1 1 auto; overflow: auto; }
.library-group + .library-group { margin-top: 14px; }
.library-group-title { padding: 5px 0; color: var(--el-text-color-placeholder); font-size: 10px; letter-spacing: .5px; }
.library-item { display: flex; flex-direction: column; gap: 6px; padding: 6px 0; border-bottom: 1px solid var(--el-border-color-lighter); }
.library-item-main { display: flex !important; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 8px 0 !important; border: 0 !important; background: transparent !important; text-align: left; }
.library-item-main > span:first-child { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.library-item-main strong { overflow: hidden; color: var(--el-text-color-primary); font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.library-item-main small { overflow: hidden; color: var(--el-text-color-secondary); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.library-item-main > svg { width: 15px; height: 15px; color: var(--el-color-primary); }
.form-actions { display: flex; align-items: center; justify-content: flex-end; gap: 9px; min-height: 58px; padding: 10px 28px 10px 22px; border-top: 1px solid var(--el-border-color-lighter); background: var(--el-bg-color); }
.form-actions > .dim { margin-right: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
@media (max-width: 900px) {
  .server-workbench-grid { grid-template-columns: 260px minmax(0, 1fr); }
  .server-form-head { align-items: flex-start; flex-direction: column; gap: 8px; }
  .cfg-grid { grid-template-columns: minmax(0, 1fr); }
  .chain-list { max-height: 150px; }
}
@media (max-width: 680px) {
  .server-workbench { overflow: auto; }
  .server-workbench-grid { display: flex; flex-direction: column; overflow: visible; }
  .server-identity { border-right: 0; border-bottom: 1px solid var(--el-border-color-lighter); overflow: visible; }
  .identity-switch { margin-top: 0; }
  .server-main-stage { overflow: visible; }
  .workspace-panel { min-height: 420px; }
  .chain-list { overflow-x: auto; }
  .chain-node { min-width: 270px; }
  .server-form-summary { flex-wrap: wrap; white-space: normal; }
  .form-actions { position: sticky; bottom: 0; z-index: 3; flex-wrap: wrap; }
  .form-actions > .dim { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .chain-node { transition: none; }
}
</style>
