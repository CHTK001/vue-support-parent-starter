/**
 * 服务管理 —— 节点表单的纯逻辑（校验 + 请求体组装）。
 *
 * <p><b>为什么单独抽出来</b>：这两段逻辑原先内嵌在
 * {@code ScServerFormDrawer.vue} 的 {@code validate()} / {@code buildPayload()} 里，
 * 只能靠挂载整个抽屉（含 Element Plus 表单）才能测到。它们恰恰是最容易出错、
 * 也最需要回归保护的部分：
 * <ul>
 *   <li>代理类协议缺 {@code backendHost/backendPort} 时，后端虽然会快速失败，
 *       但用户看到的是"建出来就是 ERROR"；前端先拦一次体验更好；</li>
 *   <li>过滤器链里的 {@code name} 必须唯一，否则后端/链路定位会歧义；</li>
 *   <li>自定义实现必须下发**真实 FQCN**，不能把元数据里那句说明文字当类型。</li>
 * </ul>
 *
 * <p>抽成纯函数后，这些规则可以用普通单测覆盖，不必启动浏览器。</p>
 *
 * @author CH
 * @since 4.0.0.42
 */

import type { ServerFilterDescriptor, ServerNodeRequest } from '../api/serviceManage';

/** 表单模型（与抽屉里的 ref 结构一致） */
export interface ServerNodeFormModel {
  name: string;
  protocol: string;
  engine: string;
  host: string;
  port: number | null;
  enabled: number;
  remark: string;
  config: Record<string, unknown>;
  filters: ServerFilterDescriptor[];
}

/** 校验所需的外部事实（来自协议元数据） */
export interface ServerNodeFormFacts {
  /** 该协议是否必须提供后端地址（ProtocolMeta.requiresBackend） */
  requiresBackend: boolean;
  /** 协议别名（串口类协议据此加 device/超时校验；缺省按 form.protocol） */
  protocol?: string;
}

/** 校验结果 */
export interface ValidationResult {
  ok: boolean;
  /** 不通过时的可展示文案 */
  message?: string;
  /**
   * 首个错误字段键（表单控件 id 尾段）：基础字段为 name/protocol/port/host，
   * 协议配置字段为 config 键名（如 backendHost/unitId，原样）。
   * 抽屉据此聚焦并滚动到该字段；缺省（过滤器类错误）不聚焦。
   */
  field?: string;
}

/**
 * 校验节点表单。
 *
 * @param form  表单模型
 * @param facts 协议元数据事实
 * @param existingNames 列表中已存在的其他节点名称（用于名称重复校验）；传入空数组则跳过
 * @returns 校验结果；{@code ok=false} 时 {@code message} 可直接提示给用户
 */
export function validateServerNodeForm(
  form: ServerNodeFormModel,
  facts: ServerNodeFormFacts,
  existingNames?: string[],
): ValidationResult {
  const fail = (message: string, field?: string): ValidationResult => ({ ok: false, message, field });
  const name = String(form.name ?? '').trim();
  if (!name) {
    return fail('请填写服务名称', 'name');
  }
  if (!form.protocol) {
    return fail('请选择协议类型', 'protocol');
  }
  // 用 == null 判断：port=0 是合法值但 !port===true，不能用 ! 判空
  if (form.port == null) {
    return fail('请填写监听端口', 'port');
  }
  if (form.port < 1 || form.port > 65535) {
    return fail('端口必须在 1-65535 范围内', 'port');
  }
  const hostText = String(form.host ?? '').trim();
  if (!hostText) {
    return fail('请填写监听地址', 'host');
  }
  if (!isValidListenHost(hostText)) {
    return fail('监听地址不合法，请填 IP 或主机名（如 0.0.0.0、127.0.0.1、localhost）', 'host');
  }
  if (facts.requiresBackend) {
    const host = form.config?.backendHost;
    const port = form.config?.backendPort;
    if (!isFilled(host)) {
      return fail('代理类服务必须填写后端地址', 'backendHost');
    }
    if (!isFilled(port)) {
      return fail('代理类服务必须填写后端端口', 'backendPort');
    }
    if (!isValidListenHost(String(host).trim())) {
      return fail('后端地址不合法，请填 IP 或主机名', 'backendHost');
    }
    const backendPort = Number(port);
    if (!Number.isInteger(backendPort) || backendPort < 1 || backendPort > 65535) {
      return fail('后端端口必须为 1-65535 的整数', 'backendPort');
    }
  }
  const protocol = String(facts.protocol ?? form.protocol ?? '').trim().toLowerCase();
  if (protocol === 'com') {
    if (!isFilled(form.config?.device)) {
      return fail('本机串口服务必须填写串口设备（如 COM3）', 'device');
    }
    const baudRate = form.config?.baudRate;
    if (isFilled(baudRate) && (!Number.isFinite(Number(baudRate)) || Number(baudRate) <= 0)) {
      return fail('波特率必须为正数', 'baudRate');
    }
  }
  if (protocol === 'com-proxy') {
    const timeout = form.config?.agentTimeoutMs;
    if (isFilled(timeout) && (!Number.isFinite(Number(timeout)) || Number(timeout) <= 0)) {
      return fail('Agent 心跳超时必须为正数（毫秒）', 'agentTimeoutMs');
    }
  }
  if (['modbus', 'modbus-tcp', 'modbus-udp'].includes(protocol)) {
    const unitId = form.config?.unitId;
    if (isFilled(unitId)) {
      const value = Number(unitId);
      if (!Number.isInteger(value) || value < 0 || value > 255) {
        return fail('Modbus 从站地址必须为 0-255 的整数', 'unitId');
      }
    }
    if (protocol !== 'modbus-udp') {
      const poolSize = form.config?.poolSize;
      if (isFilled(poolSize)) {
        const value = Number(poolSize);
        if (!Number.isInteger(value) || value < 1) {
          return fail('Modbus 连接线程数必须为不小于 1 的整数', 'poolSize');
        }
      }
    }
  }
  const names = form.filters.map(f => f.name);
  if (new Set(names).size !== names.length) {
    return fail('过滤器名称存在重复，请调整后再保存');
  }
  const emptyType = form.filters.find(f => !String(f.type ?? '').trim());
  if (emptyType) {
    return fail(`插件 ${emptyType.name} 缺少类型，请重新添加`);
  }
  // 名称重复校验：传入 existingNames 时同名即拦
  if (existingNames?.length && existingNames.includes(name)) {
    return fail(`服务名称「${name}」已存在，请换一个`, 'name');
  }
  return { ok: true };
}

/**
 * 组装创建/更新/热更新的请求体。
 *
 * @param form 表单模型
 * @returns 后端 {@code ServerNodeRequest} 结构
 */
export function buildServerNodePayload(form: ServerNodeFormModel): ServerNodeRequest {
  return {
    name: form.name.trim(),
    protocol: form.protocol,
    engine: form.engine,
    host: form.host || '0.0.0.0',
    port: form.port,
    enabled: form.enabled,
    remark: form.remark,
    config: form.config || {},
    filters: form.filters.map(f => ({
      name: f.name,
      type: f.type,
      order: f.order,
      enabled: f.enabled !== false,
      params: f.params || {},
    })),
  };
}

/**
 * 值是否算"已填写"（0 与 false 是合法值，不能被当成空）。
 *
 * @param value 原始值
 * @returns 是否已填写
 */
function isFilled(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  const text = String(value).trim();
  return text.length > 0;
}

/**
 * 监听/后端地址语法校验：必须是单个 IP 或主机名，不接受 URL、端口后缀或空白。
 * 放行：0.0.0.0 / :: / [::1] / IPv4 / localhost / _a-b.example / 局域网主机名。
 */
export function isValidListenHost(raw: string): boolean {
  const host = raw.trim();
  if (!host) return false;
  if (host === '::' || host === '[::]') return true;
  const bare = host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
  if (bare.includes('::')) {
    // IPv6（含 ::1 这类压缩写法）：只做字符与结构粗检，不做完整 inet_pton，
    // 完整合法性由后端 bind 时裁决，这里只拦明显的 URL/空格/端口后缀误填。
    return /^[0-9a-fA-F:]+$/.test(bare) && !bare.endsWith(':') && !bare.startsWith(':::');
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(bare)) {
    return bare.split('.').every(part => {
      const n = Number(part);
      return Number.isInteger(n) && n >= 0 && n <= 255;
    });
  }
  return /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(bare);
}

/** 敏感配置键判定：命中后详情掩码、表单用密码布局 */
export function isSensitiveConfigKey(key: string): boolean {
  const k = key.toLowerCase();
  return k.includes('password') || k.includes('passwd') || k.includes('secret')
    || k === 'token' || k.endsWith('token') || k.includes('apikey') || k.includes('api_key')
    || k.includes('credential') || k.includes('privatekey') || k.includes('accesskey')
    || k.includes('pwd');
}

/** 敏感值掩码：保留前后各 2 位，中间星号；过短全星 */
export function maskSensitiveValue(value: string): string {
  const v = String(value ?? '');
  if (v.length <= 4) return '****';
  return `${v.slice(0, 2)}${'*'.repeat(Math.min(8, v.length - 4))}${v.slice(-2)}`;
}
