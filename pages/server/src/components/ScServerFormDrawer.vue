<script setup lang="ts">
/** 服务基础信息与协议配置；插件由独立工作区管理。 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { message } from '@repo/core';
import {
  createServerNode, getServerNode, updateServerNode, hotUpdateServerNode, precheckServerNode,
  type ProtocolMeta, type ServerNodePrecheck, type ServerNodeView,
} from '../api/serviceManage';
import { buildServerNodePayload, isSensitiveConfigKey, validateServerNodeForm, type ServerNodeFormModel } from '../utils/serverNodeForm';

const props = defineProps<{
  node: ServerNodeView | null;
  cloneSource?: ServerNodeView | null;
  /** 从模板新建时的预设源（id=0）；与克隆源严格分开，模板不拼 -clone 后缀 */
  templateSource?: ServerNodeView | null;
  protocols: ProtocolMeta[];
  existingNames?: string[];
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();
const visible = defineModel<boolean>({ default: false });
const isCreating = computed(() => !props.node || props.node.id === 0);
const isClone = computed(() => !props.node && !!props.cloneSource);
const isTemplate = computed(() => !props.node && !!props.templateSource);
const drawerTitle = computed(() => isClone.value ? `克隆服务 - ${props.cloneSource?.name || ''}`
  : isTemplate.value ? `从模板新建 - ${props.templateSource?.name || ''}`
  : isCreating.value ? '新增服务' : `编辑服务 - ${props.node?.name || ''}`);
const submitting = ref(false);
const prechecking = ref(false);
const precheckResult = ref<ServerNodePrecheck | null>(null);
const form = ref<ServerNodeFormModel>({
  name: '', protocol: 'http', engine: 'jdk', host: '0.0.0.0', port: 18080,
  enabled: 1, remark: '', config: {}, filters: [],
});

interface ProtocolField { name: string; label: string; type: string; placeholder?: string; options?: string[]; defaultValue?: string }
const COMMON_FIELDS: ProtocolField[] = [
  { name: 'contextPath', label: '上下文路径', type: 'string', placeholder: '/api', defaultValue: '/' },
  { name: 'charset', label: '字符集', type: 'string', placeholder: 'UTF-8', defaultValue: 'UTF-8' },
  { name: 'readTimeout', label: '读超时(ms)', type: 'number', defaultValue: '30000' },
  { name: 'writeTimeout', label: '写超时(ms)', type: 'number', defaultValue: '30000' },
  { name: 'backlog', label: '积压队列', type: 'number', defaultValue: '128' },
  { name: 'maxConnections', label: '最大连接数', type: 'number', defaultValue: '10000' },
  { name: 'maxConcurrency', label: '最大并发数', type: 'number', defaultValue: '0' },
  { name: 'maxRequestSize', label: '最大请求体(字节)', type: 'number', defaultValue: String(10 * 1024 * 1024) },
  { name: 'responseTimeout', label: '响应超时(ms)', type: 'number', defaultValue: '60000' },
  { name: 'gzipEnabled', label: '启用 Gzip', type: 'boolean', defaultValue: 'false' },
  { name: 'reactor', label: 'Reactor 模式', type: 'boolean' },
  { name: 'workerThreads', label: '工作线程数（留空自动）', type: 'number' },
  { name: 'eventLoops', label: '事件循环数（留空自动）', type: 'number' },
  { name: 'bossThreads', label: 'Boss 线程数（留空自动）', type: 'number' },
  { name: 'bufferSize', label: '缓冲大小（字节，留空自动）', type: 'number' },
  { name: 'soRcvBuf', label: '接收缓冲 SO_RCVBUF（0 内核自适应）', type: 'number' },
  { name: 'soSndBuf', label: '发送缓冲 SO_SNDBUF（0 内核自适应）', type: 'number' },
];
const PROXY_FIELDS: ProtocolField[] = [
  { name: 'backendHost', label: '后端地址', type: 'string', placeholder: '127.0.0.1' },
  { name: 'backendPort', label: '后端端口', type: 'number' },
];
const SIP_FIELDS: ProtocolField[] = [
  { name: 'token', label: '认证令牌', type: 'string' },
  { name: 'dataPlaneMode', label: '数据平面模式', type: 'string', placeholder: 'tcp / udp' },
];
const FRP_FIELDS: ProtocolField[] = [
  { name: 'token', label: '认证令牌', type: 'string', placeholder: '留空=新建自动生成 / 编辑保留原令牌' },
];
const ROOM_FIELDS: ProtocolField[] = [
  { name: 'maxPeers', label: '每房间端点数', type: 'number', placeholder: '2', defaultValue: '2' },
  { name: 'stunServer', label: 'STUN 服务器', type: 'string', placeholder: 'stun:stun.l.google.com:19302' },
  { name: 'turnServer', label: 'TURN 服务器', type: 'string', placeholder: 'turn:turn.example.com:3478' },
  { name: 'turnUser', label: 'TURN 用户', type: 'string' },
  { name: 'turnPassword', label: 'TURN 密码', type: 'string' },
  { name: 'leaseExpiresMs', label: '端点续期(ms)', type: 'number', placeholder: '30000', defaultValue: '30000' },
  { name: 'removeEmptyRoomMs', label: '空房回收(ms)', type: 'number', placeholder: '240000', defaultValue: '240000' },
];
const COM_FIELDS: ProtocolField[] = [
  { name: 'device', label: '串口设备', type: 'string', placeholder: 'COM3 或 /dev/ttyUSB0' },
  { name: 'baudRate', label: '波特率', type: 'number', placeholder: '115200', defaultValue: '115200' },
  { name: 'dataBits', label: '数据位', type: 'number', placeholder: '8', defaultValue: '8' },
  { name: 'stopBits', label: '停止位', type: 'number', placeholder: '1', defaultValue: '1' },
  { name: 'parity', label: '校验位', type: 'string', placeholder: '0=无 1=奇 2=偶', defaultValue: '0' },
  { name: 'flowControl', label: '流控位掩码', type: 'string', placeholder: '0=关 1=RTS 2=CTS 4=DSR 8=DTR', defaultValue: '0' },
];
const COM_PROXY_FIELDS: ProtocolField[] = [
  { name: 'token', label: 'Agent 认证令牌', type: 'string', placeholder: '留空=新建自动生成 / 编辑保留原令牌' },
  { name: 'agentTimeoutMs', label: 'Agent 心跳超时(ms)', type: 'number', placeholder: '30000', defaultValue: '30000' },
  { name: 'device', label: '展示设备名（可选）', type: 'string', placeholder: '仅页面显示，不打开串口' },
];
const MODBUS_FIELDS: ProtocolField[] = [
  { name: 'unitId', label: '从站地址', type: 'number', placeholder: '1', defaultValue: '1' },
];
const MODBUS_TCP_FIELDS: ProtocolField[] = [
  ...MODBUS_FIELDS,
  { name: 'poolSize', label: '连接线程数', type: 'number', placeholder: '8', defaultValue: '8' },
];
const currentProtocol = computed(() => props.protocols.find(p => p.alias === form.value.protocol));
const protocolFields = computed(() => {
  const fields: ProtocolField[] = [];
  if (currentProtocol.value?.requiresBackend) fields.push(...PROXY_FIELDS);
  if (form.value.protocol === 'sip') fields.push(...SIP_FIELDS);
  if (form.value.protocol === 'frp') fields.push(...FRP_FIELDS);
  if (form.value.protocol === 'room') fields.push(...ROOM_FIELDS);
  if (form.value.protocol === 'com') fields.push(...COM_FIELDS);
  if (form.value.protocol === 'com-proxy') fields.push(...COM_PROXY_FIELDS);
  if (['modbus', 'modbus-tcp'].includes(form.value.protocol)) fields.push(...MODBUS_TCP_FIELDS);
  else if (form.value.protocol === 'modbus-udp') fields.push(...MODBUS_FIELDS);
  if (['http', 'https', 'http2'].includes(form.value.protocol)) fields.push(...COMMON_FIELDS);
  for (const p of currentProtocol.value?.params ?? []) {
    const existing = fields.find(f => f.name === p.name);
    if (existing) {
      if (!existing.placeholder && p.desc) existing.placeholder = p.desc;
      if ((existing.defaultValue == null || existing.defaultValue === '') && p.defaultValue) existing.defaultValue = p.defaultValue;
    } else {
      fields.push({ name: p.name, label: p.name, type: p.type ?? 'string', placeholder: p.desc, options: p.options, defaultValue: p.defaultValue });
    }
  }
  return fields;
});
const engineOptions = computed(() => {
  const meta = currentProtocol.value;
  return (meta?.engines?.length ? meta.engines : [meta?.defaultEngine || 'jdk']).map(value => ({ label: value, value }));
});
const protocolOptions = computed(() => props.protocols.map((protocol: ProtocolMeta) => {
  const hints = [
    ...(protocol.defaultPort ? [`默认端口 ${protocol.defaultPort}`] : []),
    ...(protocol.requiresBackend ? ['需填后端地址'] : []),
    ...(protocol.defaultEngine ? [`引擎 ${protocol.defaultEngine}`] : []),
  ];
  return {
    label: `${protocol.alias}${protocol.spi ? '（SPI）' : ''} - ${protocol.desc}${hints.length ? ` · ${hints.join(' · ')}` : ''}`,
    value: protocol.alias,
  };
}));

function optionItems(field: ProtocolField): Array<{ label: string; value: string }> {
  return (field.options ?? []).map((value: string) => ({ label: value, value }));
}

/** 数值字段上限：已知语义字段在此收口，其余不设上限（后端裁决） */
function numberMax(name: string): number | undefined {
  const k = name.toLowerCase();
  if (k === 'unitid') return 255;
  if (k === 'poolSize'.toLowerCase() || k === 'maxpeers') return 10000;
  if (k.includes('port')) return 65535;
  return undefined;
}

/** 按当前协议字段表过滤 config：切协议后旧协议专属键不再提交，后端下发的未知存量键保留 */
function pruneConfigToFields(config: Record<string, unknown>, fields: ProtocolField[]): Record<string, unknown> {
  const allowed = new Set(fields.map(f => f.name));
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (allowed.has(key)) next[key] = value;
  }
  return next;
}

/**
 * 给缺失的协议字段补表单默认值。
 *
 * <p>预置值只补缺失项（键不存在或空串）：后端下发的 {@code defaultValue} 优先，
 * 其次字段表里写明的默认值；两者都没有的保持为空（凭据/必填、策略开关）。
 * 显式保存的空值在编辑时保留原值，因此只在打开时补一次，打开后不回填。</p>
 */
function applyFieldDefaults(config: Record<string, unknown>, fields: ProtocolField[]): Record<string, unknown> {
  const next = { ...config };
  for (const field of fields) {
    const existing = next[field.name];
    if (existing === undefined || existing === null || String(existing).trim() === '') {
      if (field.defaultValue != null && field.defaultValue !== '') next[field.name] = field.defaultValue;
    }
  }
  return next;
}

let initializing = false;
let openingId = 0;
let disposed = false;
onBeforeUnmount(() => { disposed = true; openingId += 1; });
watch([visible, () => props.node, () => props.cloneSource, () => props.templateSource], ([open]) => {
  openingId += 1;
  if (!open) return;
  precheckResult.value = null;
  prechecking.value = false;
  initializing = true;
  const n = props.node ?? props.cloneSource ?? props.templateSource;
  const first = props.protocols[0];
  form.value = n ? {
    name: isClone.value ? `${n.name}-clone` : n.name,
    protocol: n.protocol, engine: n.engine || 'jdk', host: n.host || '0.0.0.0', port: n.port ?? null,
    enabled: n.enabled ?? 1, remark: n.remark || '', config: { ...(n.config ?? {}) },
    filters: (n.filters ?? []).map(f => ({ ...f, params: { ...(f.params ?? {}) } })),
  } : {
    name: '', protocol: first?.alias || 'http', engine: first?.defaultEngine || 'jdk',
    host: '0.0.0.0', port: first?.defaultPort ?? 18080, enabled: 1, remark: '', config: {}, filters: [],
  };
  form.value.config = applyFieldDefaults(form.value.config, protocolFields.value);
  initializing = false;
}, { flush: 'sync', immediate: true });
watch(() => form.value.protocol, (next, prev) => {
  if (initializing || next === prev) return;
  const meta = props.protocols.find(p => p.alias === next);
  form.value.engine = meta?.defaultEngine || 'jdk';
  if (!form.value.port || form.value.port === props.protocols.find(p => p.alias === prev)?.defaultPort) {
    form.value.port = meta?.defaultPort ?? null;
  }
  form.value.config = pruneConfigToFields(applyFieldDefaults(form.value.config, protocolFields.value), protocolFields.value);
}, { flush: 'sync' });

/** 表单任意变化后旧预检结果作废，避免拿旧结论冒充当前表单状态 */
watch(form, () => {
  if (!initializing) precheckResult.value = null;
}, { deep: true });

/** 点击预检：先跑前端本地校验，过了再问后端 dry-run（探活端口+库内冲突）；预检只探活不落库、不启服 */
async function runPrecheck(): Promise<void> {
  if (prechecking.value || submitting.value || disposed || !visible.value) return;
  const local = validateServerNodeForm(form.value, { requiresBackend: !!currentProtocol.value?.requiresBackend }, props.existingNames);
  if (!local.ok) {
    message.warning(local.message || '表单校验未通过');
    focusFirstError(local.field);
    return;
  }
  const submissionOpenId = openingId;
  prechecking.value = true;
  try {
    const excludeId = isCreating.value ? null : props.node!.id;
    const result = await precheckServerNode(buildServerNodePayload(form.value), excludeId);
    if (disposed || !visible.value || openingId !== submissionOpenId) return;
    precheckResult.value = result;
    const errors = result.issues.filter(i => i.level === 'ERROR');
    if (errors.length) {
      message.warning(`预检发现 ${errors.length} 个阻断问题`);
      focusFirstError(errors[0].field);
    } else if (result.issues.length) {
      message.warning(`预检通过，另有 ${result.issues.length} 个提示`);
    } else {
      message.success(`预检通过：${result.resolvedHost}:${result.resolvedPort ?? '-'} 可用`);
    }
  } catch (e) {
    if (!disposed && openingId === submissionOpenId) message.error((e as Error).message || '预检失败');
  } finally {
    if (!disposed && openingId === submissionOpenId) prechecking.value = false;
  }
}

function configValue(name: string) { return form.value.config[name] ?? ''; }
function setConfig(name: string, value: unknown) {
  const config = { ...form.value.config };
  if (value === '' || value == null) delete config[name];
  else config[name] = value;
  form.value.config = config;
}

/** 后端可能已保存定义但启动失败；此时也应刷新服务目录。 */
function hasPersistedNode(e: unknown): boolean {
  const data = (e as { data?: unknown })?.data;
  if (!data || typeof data !== 'object') return false;
  const value = data as Record<string, unknown>;
  return 'id' in value || !!(value.node && typeof value.node === 'object' && 'id' in value.node);
}

/** 校验失败后聚焦首个错误字段：基础字段走 service-node-* id，协议字段走 service-config-* id */
function focusFirstError(field?: string): void {
  if (!field) return;
  const root = document.querySelector('.server-form');
  if (!root) return;
  const candidates = [
    `#service-node-${field}`,
    `#service-config-${field}`,
  ];
  for (const sel of candidates) {
    const el = root.querySelector(sel);
    if (el instanceof HTMLElement) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const input = el.querySelector('input, textarea, [tabindex="0"]') as HTMLElement | null;
      (input ?? el).focus?.({ preventScroll: true });
      return;
    }
  }
}

async function submit(hot = false) {
  if (submitting.value || disposed || !visible.value) return;
  const result = validateServerNodeForm(form.value, { requiresBackend: !!currentProtocol.value?.requiresBackend }, props.existingNames);
  if (!result.ok) {
    message.warning(result.message || '表单校验未通过');
    focusFirstError(result.field);
    return;
  }
  const submissionOpenId = openingId;
  const isCurrentDrawer = () => !disposed && visible.value && openingId === submissionOpenId;
  submitting.value = true;
  const id = isCreating.value ? null : props.node!.id;
  try {
    const payload = buildServerNodePayload(form.value);
    if (id == null) {
      await createServerNode(payload);
      if (isCurrentDrawer()) message.success('已创建');
    } else {
      // 抽屉不管理插件，读取失败即中止，不能用打开抽屉时的旧链覆盖现有配置。
      const latest = await getServerNode(id);
      if (!isCurrentDrawer()) return;
      payload.filters = (latest.filters ?? []).map(f => ({ ...f, params: { ...(f.params ?? {}) } }));
      if (hot) {
        const updated = await hotUpdateServerNode(id, payload);
        if (isCurrentDrawer()) {
          if (updated.restarted) message.warning(updated.message || '监听参数变更，已重启服务');
          else message.success(updated.message || '定义已保存');
        }
      } else {
        await updateServerNode(id, payload);
        if (isCurrentDrawer()) message.success('已保存，运行中的实例已按新配置重启');
      }
    }
    if (!disposed) emit('saved');
    if (isCurrentDrawer()) visible.value = false;
  } catch (e) {
    if (isCurrentDrawer()) message.error((e as Error).message || '保存失败');
    if (hasPersistedNode(e)) {
      if (!disposed) emit('saved');
      if (isCurrentDrawer()) visible.value = false;
    }
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <ReDrawer v-model="visible" :title="drawerTitle" :size="1000" direction="rtl" close-only append-to-body :z-index="5000" :footer-hidden="false">
    <template #content>
      <div class="server-form" :inert="submitting" :aria-busy="submitting">
        <section class="server-form-section" aria-label="服务基础信息">
          <h3>基础信息</h3>
          <div class="server-field">
            <label for="service-node-name">服务名称<span>*</span></label>
            <ReInput id="service-node-name" v-model="form.name" placeholder="如 fileserver-01" />
          </div>
          <div class="server-field">
            <label for="service-node-protocol">协议类型<span>*</span></label>
            <ReSelect id="service-node-protocol" v-model="form.protocol" :data="protocolOptions" filterable />
          </div>
          <div class="server-field">
            <label for="service-node-engine">传输引擎</label>
            <ReSelect id="service-node-engine" v-model="form.engine" :data="engineOptions" />
          </div>
          <div class="server-field">
            <label for="service-node-host">监听地址<span>*</span></label>
            <ReInput id="service-node-host" v-model="form.host" placeholder="0.0.0.0" />
          </div>
          <div class="server-field">
            <label for="service-node-port">监听端口<span>*</span></label>
            <ReInputNumber id="service-node-port" v-model="form.port" :min="1" :max="65535" aria-label="监听端口" />
          </div>
          <div class="server-field">
            <label for="service-node-remark">备注</label>
            <ReInput id="service-node-remark" v-model="form.remark" type="textarea" :rows="2" placeholder="用途说明" />
          </div>
          <div class="server-field">
            <label>自动启用</label>
            <ReSwitch :model-value="form.enabled === 1" aria-label="随应用启动自动启用" @change="(v: string | number | boolean) => (form.enabled = v ? 1 : 0)" />
          </div>
        </section>
        <section class="server-form-section" aria-label="协议配置">
          <h3>协议配置 <ReTag type="primary">{{ currentProtocol?.alias || form.protocol }}</ReTag></h3>
          <p class="server-form-note">{{ currentProtocol?.desc || '当前协议' }}</p>
          <div v-for="field in protocolFields" :key="field.name" class="server-field">
            <label :for="`service-config-${field.name}`">{{ field.label }}</label>
            <ReSwitch v-if="field.type === 'boolean'" :model-value="['true', '1'].includes(String(configValue(field.name)).toLowerCase())" :aria-label="field.label" @change="(v: string | number | boolean) => setConfig(field.name, v ? 'true' : 'false')" />
            <ReSelect v-else-if="field.type === 'enum'" :model-value="String(configValue(field.name))" :data="optionItems(field)" :aria-label="field.label" @update:model-value="(v: string | number) => setConfig(field.name, v)" />
            <ReInputNumber v-else-if="field.type === 'number'" :id="`service-config-${field.name}`" :model-value="configValue(field.name) === '' ? undefined : Number(configValue(field.name))" :min="0" :max="numberMax(field.name)" :aria-label="field.label" @update:model-value="(v: number | undefined) => setConfig(field.name, v)" />
            <ReInput v-else :id="`service-config-${field.name}`" :model-value="String(configValue(field.name))" :type="isSensitiveConfigKey(field.name) ? 'password' : undefined" :show-password="isSensitiveConfigKey(field.name)" :placeholder="field.placeholder || ''" @update:model-value="(v: string | number) => setConfig(field.name, v)" />
          </div>
          <p v-if="!protocolFields.length" class="server-form-note">当前协议没有额外配置项。</p>
        </section>
        <section v-if="precheckResult" class="server-form-section server-precheck" aria-label="预检结果">
          <h3>预检结果 {{ precheckResult.ok ? '· 可保存' : '· 存在阻断问题' }} <span class="server-precheck__listen">{{ precheckResult.resolvedHost }}:{{ precheckResult.resolvedPort ?? '-' }}</span></h3>
          <ul v-if="precheckResult.issues.length" class="server-precheck__list">
            <li v-for="(issue, idx) in precheckResult.issues" :key="idx" :class="issue.level === 'ERROR' ? 'is-error' : 'is-warning'">
              <span>{{ issue.level === 'ERROR' ? '阻断' : '提示' }} · {{ issue.field }}</span><span>{{ issue.message }}</span>
            </li>
          </ul>
          <p v-else class="server-form-note">名称、协议、监听地址/端口、后端与过滤器均通过；未发现端口冲突。</p>
        </section>
      </div>
    </template>
    <template #footer>
      <span class="server-form-note">{{ isCreating ? '创建后可在插件管理中配置请求处理链' : '监听参数变更会重启服务' }}</span>
      <ReButton layout="square" icon="DocumentChecked" tip="预检（查冲突与端口探活，不落库不启服）" aria-label="预检服务" :loading="prechecking" :disabled="submitting || prechecking" @click="runPrecheck" />
      <ReButton layout="square" icon="Close" tip="取消" :disabled="submitting" @click="visible = false" />
      <ReButton layout="square" icon="Check" :tip="isCreating ? '创建服务' : '保存并重新装配服务'" :loading="submitting" :disabled="submitting" @click="submit()" />
      <ReButton v-if="!isCreating" layout="square" icon="Lightning" type="primary" tip="保存并热更新" :loading="submitting" :disabled="submitting" @click="submit(true)" />
    </template>
  </ReDrawer>
</template>

<style scoped lang="scss">
.server-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
.server-form-section { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.server-form-section h3 { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--text-primary); font-size: 14px; }
.server-field { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; }
.server-field > label { color: var(--text-secondary); font-size: 12px; }
.server-field > label > span { margin-left: 3px; color: var(--status-error-text); }
.server-field > :not(label) { max-width: 100%; }
.server-field :deep(.re-input), .server-field :deep(.re-select), .server-field :deep(.re-input-number) { width: 100%; }
.server-form-note { margin: 0; margin-right: auto; color: var(--text-secondary); font-size: 12px; overflow-wrap: anywhere; }
.server-precheck { grid-column: 1 / -1; }
.server-precheck__listen { color: var(--text-tertiary); font-size: 12px; font-family: ui-monospace, Consolas, monospace; }
.server-precheck__list { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; list-style: none; }
.server-precheck__list li { display: flex; gap: 8px; padding: 8px 10px; border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); background: var(--bg-container); font-size: 12px; overflow-wrap: anywhere; }
.server-precheck__list li.is-error { border-color: var(--sev-p1-border); background: var(--sev-p1-bg); color: var(--sev-p1-text); }
.server-precheck__list li.is-warning { border-color: var(--sev-p2-border); background: var(--sev-p2-bg); color: var(--sev-p2-text); }
@media (max-width: 680px) { .server-form { grid-template-columns: minmax(0, 1fr); } }
</style>
