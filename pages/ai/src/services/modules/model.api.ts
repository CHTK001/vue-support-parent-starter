import { createClient, rootHttp } from '@/framework/context';
import type { ApiContext } from "./api-context";
import type { Model, ModelProvider } from "@/types/api";
import type { PaginatedResponse } from "@/types/common";
import {
  backendRefreshing,
  markBackendDegraded,
  markBackendHealthy,
  registerBackendRetryHandler,
} from '@/services/backendStatus';

/** /api/** 管理接口客户端：不解包，返回值与后端统一响应体 {code,data,msg} 一致 */
const rawApi = createClient(rootHttp, { unwrap: false });

/**
 * 模型目录「繁忙窗口」降级（2026-11-24）：
 *
 * <p>后端 ModelCatalogChecker 全量扫描期间持有 synchronized 锁，/api/providers 可能
 * 挂起数秒~数分钟。对策：前台请求 8s 超时；命中超时/失败时回 sessionStorage 缓存
 * （标降级态、页面挂「服务繁忙」提示条），并后台静默刷新；成功则写缓存、恢复健康态。
 * 会话/发送等依赖模型目录的链路在繁忙窗口内用缓存数据继续可用。</p>
 */
const MODEL_CATALOG_CACHE_KEY = 'ai:model-catalog-cache:v1';
/** 前台请求超时：超过即视为后端繁忙，走缓存降级 */
const MODEL_CATALOG_TIMEOUT_MS = 8000;
/** 后台静默刷新超时：允许更久，成功后自动收起提示条 */
const MODEL_CATALOG_BG_TIMEOUT_MS = 30000;

let catalogCache: PaginatedResponse<ModelProvider> | null = readCatalogCache();
/** 在途前台请求：并发调用（多个组件同时拉目录）共享同一个 Promise */
let catalogInflight: Promise<PaginatedResponse<ModelProvider>> | null = null;

function readCatalogCache(): PaginatedResponse<ModelProvider> | null {
  try {
    const raw = sessionStorage.getItem(MODEL_CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.items)) return parsed as PaginatedResponse<ModelProvider>;
  } catch {
    /* 缓存损坏按无缓存处理 */
  }
  return null;
}

function writeCatalogCache(data: PaginatedResponse<ModelProvider>): void {
  catalogCache = data;
  try {
    sessionStorage.setItem(MODEL_CATALOG_CACHE_KEY, JSON.stringify(data));
  } catch {
    /* 存储满/不可写时仅保留内存缓存 */
  }
}

/** 给 promise 挂一个超时：到点未决按超时拒绝（底层请求不取消，任其自然结束） */
function withTimeout<T>(promise: Promise<T>, ms: number, tag: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(tag)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

async function requestCatalog(): Promise<PaginatedResponse<ModelProvider>> {
  // 调用 /api/providers 获取供应商和模型数据；模型管理页要看到停用行才能重新开启，
  // 显式传 enabled_only=0 取全量（接口缺省只返回已开启的模型）
  const body = await rawApi.get('/api/providers?enabled_only=0');
  const items = ((body as any)?.data ?? []) as ModelProvider[];
  // 转换成前端期望的分页格式：该接口一次返回全量，分页字段按实际条数补齐
  return {
    items,
    total: items.length,
    page: 1,
    pageSize: items.length,
    hasNext: false,
    hasPrev: false,
  };
}

function isCatalogTimeout(err: unknown): boolean {
  return (err as Error)?.message === 'MODEL_CATALOG_TIMEOUT';
}

/** 后台静默刷新缓存：成功则写缓存并恢复健康态；失败保持降级态，等用户手动重试 */
function refreshCatalogInBackground(): Promise<void> {
  if (backendRefreshing.value) return Promise.resolve();
  backendRefreshing.value = true;
  return withTimeout(requestCatalog(), MODEL_CATALOG_BG_TIMEOUT_MS, 'MODEL_CATALOG_BG_TIMEOUT')
    .then((data) => {
      writeCatalogCache(data);
      markBackendHealthy();
    })
    .catch(() => {
      /* 静默失败：降级态保留，提示条仍在 */
    })
    .finally(() => {
      backendRefreshing.value = false;
    });
}

function degradeCatalog(err: unknown): void {
  markBackendDegraded(isCatalogTimeout(err) ? 'timeout' : 'error');
  void refreshCatalogInBackground();
}

/** 前台拉目录（带去重）：成功写缓存/恢复健康；繁忙且无缓存时把错误抛给调用方 */
function fetchCatalogForeground(): Promise<PaginatedResponse<ModelProvider>> {
  if (catalogInflight) return catalogInflight;
  catalogInflight = withTimeout(requestCatalog(), MODEL_CATALOG_TIMEOUT_MS, 'MODEL_CATALOG_TIMEOUT')
    .then((data) => {
      catalogInflight = null;
      writeCatalogCache(data);
      markBackendHealthy();
      return data;
    })
    .catch((err) => {
      catalogInflight = null;
      if (catalogCache) {
        // 有缓存：先回缓存顶上（界面可继续选模型/发消息），同时后台补数
        degradeCatalog(err);
        return catalogCache;
      }
      // 无缓存：进降级态（提示条给出手动重试入口），错误照常抛给调用方提示
      degradeCatalog(err);
      throw err;
    });
  return catalogInflight;
}

/** 提示条「重试」：清掉在途请求后前台重拉一次；失败保持降级态 */
async function retryCatalogFetch(): Promise<void> {
  catalogInflight = null;
  try {
    await fetchCatalogForeground();
  } catch {
    /* 失败保持降级态，提示条仍在 */
  }
}

registerBackendRetryHandler(retryCatalogFetch);

/**
 * 拉取上游模型列表的响应。
 *
 * <p>该端点（{@code GET /api/providers/{id}/remote_models}）由外部 API 提供，
 * 不走统一分页信封：上游鉴权失败时返回 200 + {@code success:false}（避免被
 * 前端误判为会话过期而登出），成功时模型列表可能落在 {@code items}、
 * {@code data.items} 或 {@code data} 数组三种位置。</p>
 *
 * <p>免费渠道（free-channel）不走上游目录，模型列表来自后端运行时合并的路由表
 * （渠道管理动态收集的已启用模型 + {@code extra.routes} 静态兜底 + Magpie 网关）：
 * 行是路由键（{@code id}/{@code name} 与 {@code modelName} 均为路由键名），
 * 整体由 {@code route_keys} 标记，无可用模型时只有 {@code hint} 没有模型——
 * 前端需要展示 {@code hint} 而不是空状态。</p>
 */
export interface RemoteModelsResponse {
  /** 上游鉴权是否成功，缺省视为成功 */
  success?: boolean;
  /** 失败原因，仅 success=false 时有值 */
  error?: string;
  /** 模型列表（顶层） */
  items?: Model[];
  /** 也可能包一层 data */
  data?: Model[] | { items?: Model[]; models?: Model[]; route_keys?: boolean; hint?: string };
  /** 免费渠道：模型行由路由表生成（key 为路由键名，也是模型名） */
  models?: Model[];
  /** 免费渠道：已给出 {@code route_keys} 标记（值为 true，key 是路由键名） */
  route_keys?: boolean;
  /** 免费渠道：未配置路由表（或路由表为空）时的提示，不抛错 */
  hint?: string;
}

/**
 * 一键批量录入的响应（{@code POST /api/providers/{id}/models/import-all}）。
 *
 * <p>{@code skipped} 既包含「库里已存在」也包含「上游条目缺模型名」——
 * 两者都是刻意跳过而非错误，重复点击同一按钮只会补录新模型。</p>
 *
 * <p>{@code enriched} 是「已存在模型行被补全元数据」的条数：上游 {@code /models}
 * 真实声明的上下文窗口、输出上限、能力开关与模态会补进空列（不改别名 / 启用状态 /
 * 排序），所以重复点击同时起到「刷新元数据」的作用。</p>
 */
export interface ImportAllModelsResponse {
  /** 上游返回的模型总数 */
  total: number;
  /** 本次真正写库的条数 */
  imported: number;
  /** 跳过的条数（已存在 / 无模型名 / 上游重复） */
  skipped: number;
  /** 已存在模型行中被补全元数据的条数 */
  enriched?: number;
  /** 新写入的模型行 */
  models?: Model[];
}

export interface ChatCapability {
  available: boolean;
  reason?: string | null;
  provider?: string | null;
  model?: string | null;
}

export interface ModelApi {
  fetchModels(): Promise<PaginatedResponse<ModelProvider>>;
  fetchAllModels(): Promise<PaginatedResponse<ModelProvider>>;
  /** 只读探测默认对话客户端是否可解析（GET /v2/chat/capability，不发真实请求） */
  fetchChatCapability(): Promise<ChatCapability>;
  fetchRemoteModels(providerId: string): Promise<RemoteModelsResponse>;
  /** 拉取该提供商的全部远端模型并一次性批量录入（幂等） */
  importAllModels(providerId: string, opts?: { tryFix?: boolean; models?: string[] }): Promise<ImportAllModelsResponse>;
  /** 按模型名从后台指标端点拉取指标快照，供新增/编辑模型页「自动获取」回填表单 */
  fetchModelMetrics(providerId: string, model: string): Promise<Record<string, any>>;
  createModel(data: any): Promise<Model>;
  updateModel(modelId: string, data: any): Promise<Model>;
  /**
   * 手动设置单个模型价格（输入/输出/缓存读/缓存写，USD per 百万 token）。
   * 显式改价即写入价格库并锁定，后续同步不再覆盖。
   */
  saveModelPrice(data: {
    provider_id: string;
    model: string;
    prices: Record<string, number | null>;
    locked?: string[];
  }): Promise<any>;
  /**
   * 别名最小更新：body 只带 provider_id + model + alias。
   * 不走 buildProviderModelBody（它会把缺省 capabilities 补成 chat、冲掉模型既有配置）；
   * 后端 applyModelInput 按字段存在与否覆盖，只送 alias 就只改别名。
   */
  updateModelAlias(providerId: string, modelName: string, alias: string): Promise<any>;
  deleteModel(modelId: string): Promise<boolean>;
  batchDeleteProviderModels(ids: string[]): Promise<{ success: boolean; deletedCount: number }>;
  toggleModelFavorite(modelId: string): Promise<any>;
  toggleModelActive(modelId: string): Promise<any>;
  createProvider(data: any): Promise<any>;
  /** 已解包：直接拿到 { success, message, latency }（不是 API 信封） */
  testProviderConnection(data: {
    /** 上游基础地址，如 https://api.openai.com/v1 */
    apiUrl: string;
    /** 待验证的单个 Key */
    apiKey: string;
    /** 协议/平台标识，gemini 走 ?key= 与 Google 响应解析 */
    protocol?: string;
    /** HTTP 代理地址，可空 */
    proxy?: string;
    /** 认证方案（api_key/bearer/none），可空，默认 Bearer */
    auth_scheme?: string;
    /** 认证头名覆盖，可空 */
    auth_header?: string;
    /** 认证值前缀覆盖，可空 */
    auth_prefix?: string;
  }): Promise<{ success: boolean; message?: string; latency?: number | null }>;
  /** 已解包：余额密钥试查载荷，与详情页余额面板同构（keys[] 逐 Key 成败） */
  testProviderCredit(data: {
    /** 上游地址（表单里的 apiUrl） */
    url: string;
    /** 厂商标识（表单里的 providerType），可空 */
    platform?: string;
    /** 认证方案，可空 */
    auth_scheme?: string;
    /** 表单即将保存的 extra 片段（credit_* 与 auth_header / auth_prefix） */
    extra?: Record<string, any>;
    /** 余额密钥列表（每行一个，逐 Key 试查） */
    keys: string[];
  }): Promise<{
    ok?: boolean;
    message?: string;
    keys?: Array<{
      index?: number;
      mask?: string;
      ok?: boolean;
      remain?: number | null;
      used?: number | null;
      currency?: string | null;
      error?: string | null;
    }>;
  }>;
  /** 已解包：账密登录「登录」按钮——后端弹出内嵌浏览器窗口等待手动登录，截获令牌回填为余额密钥（前端长超时） */
  loginProviderCredit(providerId: string): Promise<{
    ok?: boolean;
    message?: string;
    login_url?: string | null;
    token_mask?: string | null;
    kind?: string | null;
  }>;
  /** 已解包：账密登录实时模式——服务端打开浏览器画面推流给前端内嵌操作，返回 live_url 供 iframe 嵌入；mode=local 表示后端与用户同机、已在服务器桌面直接弹出有头窗口（无推流画面） */
  startProviderCreditLiveLogin(providerId: string): Promise<{
    ok?: boolean;
    message?: string;
    session_token?: string | null;
    live_url?: string | null;
    login_url?: string | null;
    mode?: string | null;
  }>;
  /** 已解包：轮询实时登录会话状态（pending / success / failed / unknown） */
  providerCreditLiveLoginStatus(providerId: string, sessionToken: string): Promise<{
    status?: 'pending' | 'success' | 'failed' | 'unknown';
    message?: string | null;
    token_mask?: string | null;
  }>;
  /** 已解包：取消实时登录会话（关闭弹层时释放服务端浏览器） */
  cancelProviderCreditLiveLogin(providerId: string, sessionToken: string): Promise<{ ok?: boolean }>;
  deleteProvider(providerId: string): Promise<boolean>;
  /** 批量删除供应商行（级联其模型与连接，Body 为 ids 数组，整批拦截） */
  batchDeleteProviders(ids: string[]): Promise<{ success: boolean; deletedCount: number }>;
  updateProvider(providerId: string, data: any): Promise<any>;
  getProviderTemplates(): Promise<any[]>;
  getModelPresets(): Promise<any[]>;
  /** 供应商并发运行态（进程内计数；仅管理员可读） */
  providerConcurrency(): Promise<
    Array<{
      /** 渠道标识 */
      providerId: string;
      /** 正在执行的调用数 */
      active: number;
      /** 生效上限；0 表示不限 */
      limit: number;
      /** 在客户端边界排队等待的调用数 */
      waiting: number;
      /** limit<=0 时为 true */
      unlimited: boolean;
      /** 后端快照时间戳 */
      observedAt: number;
      /** 计数口径，当前为 process（不跨实例聚合） */
      scope: string;
    }>
  >;
}

/**
 * 前端模型表单 → 后端 PUT /api/provider-models 契约。
 *
 * 输入/输出能力与高级特性统一编码进 capabilities[].traits，复用已有的 JSON 列，
 * 不新增数据库字段：
 *   - 输入/输出能力 → traits 里的 `input:image` / `output:image`
 *   - 高级特性     → 追加一条 capability，task 取 tools / thinking / web-search
 *     （与 model.utils 的 FEATURE_TASKS 约定一致，读取时按 task 还原）
 *   - 模型细分类型 → capabilities[0].subtype（OCR/人脸组合模型按管线角色过滤）
 * 窗口与采样参数直接映射到 sys_ai_provider_model 的同名列；null 表示「未指定」，
 * 模型卡片会回退到指标表（sys_ai_model_metrics）的官方值。
 */
function buildProviderModelBody(data: any) {
  const config = data.config || {};
  const caps = Array.isArray(data.capabilities) ? data.capabilities : [];
  const mainTask = caps[0]?.task || "chat";
  const toList = (v: any): string[] => (Array.isArray(v) ? v.filter(Boolean) : []);
  const traits = [
    ...toList(config.inputCapabilities).map((k) => `input:${k}`),
    ...toList(config.outputCapabilities).map((k) => `output:${k}`),
  ];
  const featureCaps = toList(config.features).map((f) => ({ task: f, traits: [] }));
  const numOrNull = (v: any) => (v === "" || v == null || Number.isNaN(Number(v)) ? null : Number(v));

  // 生成参数（image / video）：必须挂在 capabilities[0].generate 下。
  // 后端 GenerateConfigSupport 只从该节点读取，SysAiProviderModel 也没有顶层 generate 字段——
  // 之前放在 model.generate 顶层会被直接丢弃，导致模型表单里的生成参数存不下去。
  const gen = config.generate;
  const subType = String(data.subType || data.modelSubType || config.subType || config.modelSubType || '').trim();
  const mainCap: Record<string, any> = { task: mainTask, traits };
  if (subType) mainCap.subtype = subType;
  // Web 浏览器推理：模型脚本路径存 capabilities[0].js_path（复用 JSON 列，
  // 与 generate / thinking_efforts 同一套「不新增数据库字段」的套路）。
  // 表单经 payload.capabilities[0] 传入；顶层 js_path 一并兼容。
  const jsPath = String(caps[0]?.js_path || data.js_path || '').trim();
  if (jsPath) mainCap.js_path = jsPath;
  // 图片输入输出细化（张数 / 参考图）：随主能力节点落库（capabilities[0].image），
  // 后端 toCapabilityResponse / toProviderModelResponse 原样透传 —— 与 generate /
  // thinking_efforts 同一套「复用 capabilities JSON，不新增数据库字段」的套路。
  const imageIn = numOrNull(config.imageInputCount);
  const imageOut = numOrNull(config.imageOutputCount);
  if (config.imageReference === true || imageIn != null || imageOut != null) {
    mainCap.image = {
      inputCount: imageIn,
      outputCount: imageOut,
      reference: config.imageReference === true,
    };
  }
  if (gen && (mainTask === "image_generation" || mainTask === "video_generation")) {
    mainCap.generate = {
      referenceImage: !!gen.referenceImage,
      referenceImageCount: numOrNull(gen.referenceImageCount),
      negativePrompt: gen.negativePrompt !== false,
      seed: gen.seed !== false,
      maxCount: Math.max(1, Number(gen.maxCount) || 1),
      sizes: Array.isArray(gen.sizes) && gen.sizes.length ? gen.sizes : ["1024x1024"],
      durations: Array.isArray(gen.durations) ? gen.durations : [],
      stepsMin: gen.stepsMin ?? null,
      stepsMax: gen.stepsMax ?? null,
      stepsDefault: gen.stepsDefault ?? null,
      // style 表示「允许在提示词里附加风格描述」，不是上游参数；默认 true，
      // 仅模型显式 false 时前端隐藏风格入口
      style: gen.style !== false,
      ...(Array.isArray(gen.styles) && gen.styles.length ? { styles: gen.styles } : {}),
    };
  }

  const model: Record<string, any> = {
    model: data.modelName || data.model || data.name,
    alias: data.alias || "",
    sort_order: data.sort_order || 0,
    capabilities: [mainCap, ...featureCaps],
    context_window: numOrNull(config.contextWindow),
    max_tokens: numOrNull(config.maxOutputTokens),
    temperature: numOrNull(config.temperature),
    top_p: numOrNull(config.topP),
    frequency_penalty: numOrNull(config.frequencyPenalty),
  };
  // 能力开关与上游元数据：ModelFormDialog 以顶层字段传进来，此前这里只挑了
  // 上面那几个键，attachment/reasoning/tool_call/… 与 family/modalities 全被丢弃，
  // 表现为「表单里勾了、保存后没回写」。这里原样透传给后端。
  // 新增模型时表单只给 config.capabilities（顶层开关未单独下发），因此缺省从
  // capabilities 反推，避免「能力勾了但库里的 attachment/reasoning 仍是 0」。
  const capSet = new Set(toList(config.capabilities));
  const fromCaps: Record<string, boolean> = {
    attachment: capSet.has("attachment"),
    reasoning: capSet.has("reasoning"),
    tool_call: capSet.has("tool_call"),
    temperature_supported: capSet.has("temperature"),
    open_weights: capSet.has("open_weights"),
  };
  for (const key of [
    "attachment", "reasoning", "tool_call", "temperature_supported", "open_weights",
    "family", "knowledge", "release_date", "last_updated", "modalities", "thinking_efforts",
    "system_prompt",
  ]) {
    if (data[key] !== undefined) {
      model[key] = data[key];
    } else if (key in fromCaps) {
      model[key] = fromCaps[key];
    }
  }
  // 模型弹框没有这两项，编辑时不下发以免把已有值覆盖成默认值
  if (data.enabled !== undefined) model.enabled = data.enabled !== false;
  if (data.description !== undefined) model.description = data.description;

  return { provider_id: data.providerId, model };
}

export const modelApi: ModelApi = {
  async fetchModels(this: ApiContext): Promise<PaginatedResponse<ModelProvider>> {
    // 繁忙窗口降级版：8s 超时 + sessionStorage 缓存 + 后台刷新（见文件头说明）。
    // 正常路径与原实现完全一致（GET /api/providers?enabled_only=0）。
    return fetchCatalogForeground();
  },

  async fetchAllModels(this: ApiContext) {
    return await this._request("/models/all");
  },

  async fetchChatCapability(this: ApiContext): Promise<ChatCapability> {
    const body: any = await this._request("/chat/capability");
    const data = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return {
      available: data?.available === true,
      reason: data?.reason ?? null,
      provider: data?.provider ?? null,
      model: data?.model ?? null,
    };
  },

  async fetchRemoteModels(this: ApiContext, providerId: string) {
    // 后端接口在 /api/providers/...，不是 /v2/providers/...
    return await rawApi.get(`/api/providers/${encodeURIComponent(providerId)}/remote_models`);
  },

  async importAllModels(this: ApiContext, providerId: string, opts?: { tryFix?: boolean; models?: string[] }) {
    // 与 remote_models 同属 /api 命名空间：后端一次完成「调上游拉目录 + 批量落库」，
    // 前端不再逐条点「选择」。try_fix 与单次拉取同语义（404 时补全 /v1 重试）；
    // models 非空时只录入勾选的模型（空 = 全部）。
    const payload: Record<string, any> = { try_fix: !!opts?.tryFix };
    if (opts?.models && opts.models.length) {
      payload.models = opts.models;
    }
    const body: any = await rawApi.post(
      `/api/providers/${encodeURIComponent(providerId)}/models/import-all`,
      payload,
    );
    // rawApi 不解包（unwrap:false）：正常是 { code, data, msg }，data 即统计；
    // 个别出口直接回统计对象，这里统一成统计对象，信封 code!=0 视为业务失败。
    if (body && typeof body.code === 'number' && body.code !== 0) {
      throw new Error(body.msg || `import-all failed with code ${body.code}`);
    }
    const data = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (data ?? {}) as ImportAllModelsResponse;
  },

  async fetchModelMetrics(this: ApiContext, providerId: string, model: string) {
    // 按模型名从后台指标端点拉快照（新增/编辑模型页「自动获取」按钮）：
    // GET /api/providers/{id}/models/metrics?model=xxx → data{found, family, ...}
    const body: any = await rawApi.get(
      `/api/providers/${encodeURIComponent(providerId)}/models/metrics`,
      { params: { model } },
    );
    if (body && typeof body.code === 'number' && body.code !== 0) {
      throw new Error(body.msg || `fetch metrics failed with code ${body.code}`);
    }
    const data = body && typeof body === 'object' && 'data' in body ? body.data : (body ?? {});
    return (data ?? {}) as Record<string, any>;
  },

  async createModel(this: ApiContext, data: any) {
    return await rawApi.put('/api/provider-models', buildProviderModelBody(data));
  },

  // 注意：运行时签名是 (modelId, data)，modelId 由调用方传入但后端按 body 里的
  // provider_id + model 定位复合主键，这里仅保留形参以维持调用契约
  async updateModel(this: ApiContext, modelId: string, data: any) {
    return await rawApi.put('/api/provider-models', buildProviderModelBody(data));
  },

  /** 手动设置单个模型价格：显式改价即锁定，价格库为权威来源。 */
  async saveModelPrice(this: ApiContext, data: {
    provider_id: string;
    model: string;
    prices: Record<string, number | null>;
    locked?: string[];
  }) {
    return await rawApi.put('/api/provider-models/price', data);
  },

  /**
   * 别名最小更新（行内编辑用）。
   *
   * <p>刻意绕开 {@link buildProviderModelBody}：它按「完整表单」组装 body，
   * 会把缺省 capabilities 补成 chat，把模型既有的能力配置冲掉。这里手拼
   * 最小 body（provider_id + model + alias），后端 applyModelInput 按字段
   * 存在与与否覆盖，只送 alias 就只改别名列。空串 = 清除别名。</p>
   */
  async updateModelAlias(this: ApiContext, providerId: string, modelName: string, alias: string) {
    return await rawApi.put('/api/provider-models', {
      provider_id: providerId,
      model: {
        model: modelName,
        alias: String(alias ?? ''),
      },
    });
  },

  async deleteModel(this: ApiContext, modelId: string) {
    // 后端接口格式：DELETE /api/provider-models?provider_id=xxx&model=xxx
    // modelId格式：providerId:modelName。模型名本身可含冒号（如 qwen2.5:7b），
    // split(':') 会把模型名截断成 qwen2.5 导致后端 404，故只在第一个冒号处拆分
    const idx = modelId.indexOf(':');
    const providerId = idx > -1 ? modelId.slice(0, idx) : '';
    const modelName = idx > -1 ? modelId.slice(idx + 1) : modelId;
    return await rawApi.delete('/api/provider-models', {
      params: { provider_id: providerId, model: modelName },
    });
  },

  /**
   * 批量删除该供应商下的模型。
   *
   * <p>入参是 {@code providerId:modelName} 复合 id 数组，走后端
   * {@code DELETE /api/provider-models/batch}（body 为 {ids}）；与 {@link deleteModel}
   * 的解析规则一致，模型名含冒号时只在第一个冒号处分隔。</p>
   *
   * <p>注意用 {@code rawApi}：后端路径是 /api/**（不走 /v2 前缀），_request 会把
   * URL 拼成 /v2/api/… 导致 404。</p>
   */
  async batchDeleteProviderModels(this: ApiContext, ids: string[]) {
    return await rawApi.delete('/api/provider-models/batch', { data: { ids } });
  },

  async toggleModelFavorite(this: ApiContext, modelId: string) {
    return await this._request(`/models/${encodeURIComponent(modelId)}/favorite`, {
      method: "PUT",
    });
  },

  async toggleModelActive(this: ApiContext, modelId: string) {
    return await this._request(`/models/${encodeURIComponent(modelId)}/toggle-active`, {
      method: "PUT",
    });
  },

  async createProvider(this: ApiContext, data: any) {
    return await rawApi.post('/api/providers', data);
  },

  /**
   * 用指定 Key 探测上游模型列表，判定该 Key 是否可用（只读、不改库）。
   *
   * <p><b>必须解包信封</b>：rawApi 是 {@code unwrap:false}，后端回的是
   * {@code { success, data }}——外层 success 只表示「这次 HTTP 调用通了」，
   * 真正的测试结论在 {@code data.success / data.message / data.latency} 里。
   * 之前直接返回整包，调用方读 {@code result.success} 恒为 true，
   * 于是错误 Key 也显示「连接成功」（2026-11-06 定位）。</p>
   */
  async testProviderConnection(this: ApiContext, data: any) {
    const body: any = await rawApi.post('/api/providers/test-connection', data);
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (payload ?? { success: false, message: '' }) as {
      success: boolean;
      message?: string;
      latency?: number | null;
    };
  },

  /**
   * 余额密钥试查（编辑页「测试查询」）：把表单里即将保存的余额配置
   * （地址 / 口径 / 密钥 / AK·SK / UA / 头 / 映射）发给后端当场跑一遍，
   * 不落库、不进缓存。返回与详情页余额面板同构的载荷（keys[] 逐 Key 成败）。
   */
  async testProviderCredit(this: ApiContext, data: {
    url: string;
    platform?: string;
    auth_scheme?: string;
    extra?: Record<string, any>;
    keys: string[];
  }) {
    const body: any = await rawApi.post('/api/providers/credit-test', data);
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (payload ?? { ok: false, keys: [], message: '空响应' }) as {
      ok?: boolean;
      message?: string;
      keys?: Array<{
        index?: number;
        mask?: string;
        ok?: boolean;
        remain?: number | null;
        used?: number | null;
        currency?: string | null;
        error?: string | null;
      }>;
    };
  },

  /**
   * 供应商余额「账号密码登录」（编辑页 / 余额面板的「登录」按钮）：
   * 后端弹出内嵌浏览器登录窗口，等待用户完成上游门户登录后截获会话令牌，
   * 回填为余额密钥。请求阻塞到登录完成或超时，超时须长于后端等待上限。
   */
  async loginProviderCredit(this: ApiContext, providerId: string) {
    const body: any = await rawApi.post(
      `/api/providers/${encodeURIComponent(providerId)}/credit/login`,
      {},
      { timeout: 200000 },
    );
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (payload ?? { ok: false, message: '空响应' }) as {
      ok?: boolean;
      message?: string;
      login_url?: string | null;
      token_mask?: string | null;
      kind?: string | null;
    };
  },

  /**
   * 供应商余额「账号密码登录」实时模式：在服务端起无头浏览器打开上游登录页，
   * 画面经 CDP 推流给前端内嵌在弹层里直接操作（登录窗口不再弹在服务端桌面，
   * 后端部署在远端机时也能登录）。返回 live_url 供 iframe 嵌入；随后用
   * providerCreditLiveLoginStatus 轮询结果，截获的令牌由后端追加为余额密钥。
   */
  async startProviderCreditLiveLogin(this: ApiContext, providerId: string) {
    const body: any = await rawApi.post(
      `/api/providers/${encodeURIComponent(providerId)}/credit/login/live`,
      {},
      { timeout: 60000 },
    );
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (payload ?? { ok: false, message: '空响应' }) as {
      ok?: boolean;
      message?: string;
      session_token?: string | null;
      live_url?: string | null;
      login_url?: string | null;
    };
  },

  /** 轮询实时登录会话状态：pending（进行中）/ success / failed / unknown（会话过期） */
  async providerCreditLiveLoginStatus(this: ApiContext, providerId: string, sessionToken: string) {
    const body: any = await rawApi.get(
      `/api/providers/${encodeURIComponent(providerId)}/credit/login/live/${encodeURIComponent(sessionToken)}/status`,
    );
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (payload ?? { status: 'unknown' }) as {
      status?: 'pending' | 'success' | 'failed' | 'unknown';
      message?: string | null;
      token_mask?: string | null;
    };
  },

  /** 取消实时登录会话：关闭弹层时调用，释放服务端登录浏览器 */
  async cancelProviderCreditLiveLogin(this: ApiContext, providerId: string, sessionToken: string) {
    const body: any = await rawApi.delete(
      `/api/providers/${encodeURIComponent(providerId)}/credit/login/live/${encodeURIComponent(sessionToken)}`,
    );
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    return (payload ?? { ok: false }) as { ok?: boolean };
  },

  async deleteProvider(this: ApiContext, providerId: string) {
    return await rawApi.delete(`/api/providers/${encodeURIComponent(providerId)}`);
  },

  /**
   * 批量删除供应商行（级联删除其下模型与连接）。
   *
   * <p>走后端 {@code DELETE /api/providers/batch}（Body 为 {ids}，id 为 {@code provider_id}
   * 字符串，空/不存在的 id 整批拦截不部分删除），返回 { success, deletedCount }。</p>
   *
   * <p>注意用 {@code rawApi}：后端路径是 /api/**（不走 /v2 前缀），_request 会把
   * URL 拼成 /v2/api/… 导致 404。</p>
   */
  async batchDeleteProviders(this: ApiContext, ids: string[]) {
    return await rawApi.delete('/api/providers/batch', { data: { ids } });
  },

  async updateProvider(this: ApiContext, providerId: string, data: any) {
    return await rawApi.put(`/api/providers/${encodeURIComponent(providerId)}`, data);
  },

  async getProviderTemplates(this: ApiContext) {
    return await this._request("/providers/templates");
  },

  async getModelPresets(this: ApiContext) {
    return await this._request("/models/presets");
  },

  /**
   * 供应商并发运行状态（仅管理员可读，服务端 {@code @Permission("admin")}）。
   *
   * <p>读的是账号模块进程内计数：active 为已取得名额的调用数，waiting 为在客户端边界
   * 排队等待的调用数，limit=0 表示不限；计数不跨进程聚合，页面据此标注口径。</p>
   */
  async providerConcurrency(): Promise<
    Array<{
      providerId: string;
      active: number;
      limit: number;
      waiting: number;
      unlimited: boolean;
      observedAt: number;
      scope: string;
    }>
  > {
    const body: any = await rawApi.get('/api/providers/concurrency');
    const payload = body && typeof body === 'object' && 'data' in body ? body.data : body;
    if (body?.success === false) throw new Error(body?.error || body?.msg || '读取并发状态失败');
    return Array.isArray(payload) ? payload : [];
  },
};
