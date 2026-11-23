/**
 * 渠道管理 API（`/api/channels`）
 *
 * 登录用户接口，与 `pages/ai/src/services/javaApi.ts` 中的 `channelApi` 同源但
 * **自行创建请求客户端**（所有官方渠道的逻辑抽离到此包后，不能再借 pages/ai 的
 * `@/framework/context`）：
 *
 * `createHttp({ baseUrl: '', useAppConfig: false })` 不传 `instance`，默认挂到
 * `createApp` 注入的全局 axios 实例（Bearer 注入 / 第一方头 / 401 / 统一提示都在
 * 那条管线上），从而让本包只依赖 `@repo/utils` 即可完整工作。
 *
 * 句柄结构由后端统一写 `verifyUrl`；时钟类型（`pending`/`done`/`failed`/`error` 等）
 * 与 `ApiChannelAuthSseHandler` 对齐。
 */
import { createHttp, createSseClient, unwrapResult } from '@repo/utils'
import type {
  ChainableRequest,
  Http,
  RequestBody,
  SseClient,
  SseClientOptions,
} from '@repo/utils'

/**
 * 把 axios / 业务失败统一转成「能给人看」的 Error。
 *
 * <p>axios 对非 2xx 只给 {@code Request failed with status code 403}，真正的原因
 * （后端 msg、跨域白名单拒绝的纯文本等）全在 {@code error.response.data} 里。
 * 页面若直接取 {@code e.message}，用户看到的永远是一句和业务无关的英文状态码
 * ——「绑定 Kilo 时报 403」当初就是这样把「Origin 被 CORS 白名单拒绝」藏掉的。</p>
 *
 * @param error 捕获到的异常
 * @returns 带后端信息的 Error（保留原始 HTTP 状态码）
 */
function toReadableError(error: unknown): Error {
  const source = error as {
    message?: string
    response?: { data?: unknown; status?: number }
  }
  const data = source?.response?.data
  let text = ''
  if (typeof data === 'string') {
    text = data.trim()
  } else if (data && typeof data === 'object') {
    /*
     * 异常处理器会把真正的失败信封再包一层统一响应：
     * `{ code: '00000', msg: '操作成功', data: { success: false, code, error } }`。
     * 只看外层 msg 会把「失败」显示成「操作成功」——「刷新失败：操作成功」就是这么来的。
     * 内层明确失败时优先取其 error / message / msg，外层只作兜底。
     */
    const pickFailure = (value: unknown, depth: number): string => {
      if (!value || typeof value !== 'object' || depth > 4) return ''
      const row = value as Record<string, unknown>
      const failed = row.success === false || row.ok === false || row.code === 'INTERNAL_ERROR'
      if (failed) {
        const own = String(row.error ?? row.message ?? row.msg ?? '').trim()
        if (own && own !== '操作成功') return own
      }
      return pickFailure(row.data, depth + 1)
    }
    text = pickFailure(data, 0)
    if (!text) {
      text = String((data as Record<string, unknown>).msg
        ?? (data as Record<string, unknown>).message
        ?? (data as Record<string, unknown>).error
        ?? '').trim()
    }
  }
  // 「操作成功」出现在错误路径上没有任何信息量，宁可退回 axios 的原文/状态码。
  if (text === '操作成功') text = ''
  if (!text) {
    text = String(source?.message ?? error ?? '').trim()
  }
  if (!text) {
    text = '请求失败'
  }
  if (/invalid cors request/i.test(text)) {
    // 后端 CorsFilter 只回这一句纯文本，不解释是哪个 Origin 被拒
    text = '被后端跨域白名单拒绝（Invalid CORS request）：'
      + '请确认 dev 代理已剥离 Origin，或把当前访问地址加入 plugin.api.cors.allowed-origins'
  }
  const readable = new Error(text) as Error & { status?: number }
  if (source?.response?.status !== undefined) {
    readable.status = source.response.status
  }
  return readable
}

/**
 * 兼容两种返回形态：统一包装（`{ code, data }`）与直接返回体。
 *
 * 后端部分接口经 `@ApiReturnFormatIgnore` 直接返回 `ApiResult`，其余由统一响应
 * 解码器包一层；这里复用 `@repo/utils` 的 {@link unwrapResult} 统一穿透：
 * 既剥掉 `{ code, data, msg }` 信封，也把后端业务失败码转成可 catch 的 Error，
 * 避免「HTTP 200 + 业务失败」被当成成功数据渲染。
 *
 * <p>HTTP 层失败（4xx/5xx）在这里统一转成 {@link toReadableError}，
 * 页面拿到的 {@code e.message} 即后端真实原因。</p>
 *
 * @param request 可等待的请求句柄
 * @returns 业务数据
 */
async function unwrapPayload<T>(request: unknown): Promise<T> {
  let payload: unknown
  try {
    payload = await (request as Promise<unknown>)
  } catch (error) {
    throw toReadableError(error)
  }
  return unwrapResult<T>(payload)
}

/** SseClient 构造参数（SSE 事件回调，与 pages/ai 的原始契约一致） */
export interface ChannelSseHandlers {
  onPending?: (data: { handle?: Record<string, any> }) => void
  onDone?: (data: { connectionId?: string; label?: string }) => void
  onFailed?: (data: { message?: string; code?: string }) => void
  onError?: (err: unknown) => void
  /** 流正常结束（服务端 complete）时回调 */
  onClose?: () => void
}

/**
 * `channelApi` 统一使用本包自己造的根路径客户端（`/api/**` 在 flash 的
 * `baseUrl: ''` 下，浏览器直接相对路径 `/api/...`），不再借 `pages/ai` 的
 * `@/framework/context` 和 router 上下文。
 */
const apiHttp: Http = createHttp({ baseUrl: '', useAppConfig: false })

/** 渠道账号连接摘要（不含 credentials 原文） */
export interface ChannelConnectionSummary {
  connectionId: string
  label?: string
  role?: string
  /** 是否为主账号（role=default）；status / refresh / checkin / list-models 缺省落在它上面 */
  primary?: boolean
  hasCredentials?: boolean
  status?: string
  /** 绑定时间（毫秒），用于账号排序 */
  createdAt?: number
  updatedAt?: number
  /** 凭据到期时间（毫秒），缺省表示长期有效 */
  expiresAt?: number | null
  /** 最近一次签到时间（毫秒）；由各渠道 SPI 写入连接凭据的 checkin_at */
  checkinAt?: number | null
  /** 最近一次签到的人话摘要（如「workbuddy 处理 1 个账号」）；无则不回字段 */
  checkinMessage?: string
  /**
   * 最近一次健康探针结论（UNKNOWN/ONLINE/WARNING/DOWN/RATE_LIMITED）。
   *
   * <p>由 AI 侧探针写入、账号模块只读转发的字段；探针未覆盖到的连接
   * （免登录渠道、探针关闭、尚未轮到）不回字段，前端不显示健康徽标。</p>
   */
  healthState?: string
  /** 人工熔断位：AUTO 跟随探针 / OPEN 强制熔断 / CLOSED 强制放行 */
  healthCircuitState?: string
  /** 最近探针时间（毫秒） */
  healthLastProbeAt?: number | null
  /** 最近探针延迟（毫秒） */
  healthLatency?: number | null
  /** 连续失败次数 */
  healthConsecutiveFailures?: number | null
  /** 最近探针错误摘要（后端已截断到 200 字）；无错误时缺省 */
  healthError?: string | null
  /** 连接所属渠道标识 */
  channel?: string
  /**
   * 是否为本页合成的「网关托管」账号（凭据在 Magpie 等网关里，本地没有连接行）。
   *
   * <p>只在前端出现：后端不会返回这个字段。这类行不能改名 / 刷新 / 删除，
   * 账号管理在网关自己的页面里。</p>
   */
  hosted?: boolean
  /**
   * 网关里的上游账号（托管行专用，如 magpie 额度卡上的 {@code user}）。
   *
   * <p>同一上游可能登录多个账号，托管行按此展开成多张卡；本地连接没有该字段。</p>
   */
  account?: string
  /** 网关里的上游 provider id（托管行专用，用于展示与去重） */
  provider?: string
}

/** 账号寻址参数：connectionId 优先，label 仅作旧接口兜底 */
export interface ChannelAccountRef {
  connectionId?: string
  label?: string
  /**
   * 允许附加后端扩展字段。
   *
   * `@repo/utils` 的 `.data()` 形参是 `RequestBody = Record<string, unknown>`，
   * 纯接口类型没有索引签名时无法赋值（TS2345）；补一个 `unknown` 索引签名即可，
   * 既保留字段的类型提示，又满足请求体契约。
   */
  [key: string]: unknown
}

/** 渠道种类：AI（账号类）/ CHAT（ChatClient 免登录对话）/ IMAGE（文生图）/ VIDEO（文生视频）/ MODEL_3D（图生 3D）/ SMS（接码）/ EMAIL（收信） */
export type ChannelKind = 'AI' | 'CHAT' | 'IMAGE' | 'VIDEO' | 'MODEL_3D' | 'SMS' | 'EMAIL'

/** 账号类型：FIXED（固定，长期绑定）/ TEMPORARY（临时，一次性虚拟身份） */
export type AccountType = 'FIXED' | 'TEMPORARY'

/**
 * SPI 渠道元数据（免登录对话 / 文生图 / 文生视频 / 图生 3D 四个接口共用）。
 *
 * <p>这四个接口的载荷形状一致，差别只在有没有模型清单与出图能力位。官网是后端
 * 供应商登记表下发（213 家模板默认补全）的公共字段；缺省表示该渠道没有对外站点
 * （本机推理、自建渠道），页面据此隐藏「官网」入口。</p>
 */
export interface SpiChannelMeta {
  channel: string
  displayName?: string
  extension?: string | null
  priority?: number
  /** 官网地址（`https://` 开头；缺省表示没有官网入口） */
  website?: string
  /** 官方文档入口（与官网分开：文档讲用法） */
  doc?: string
  supportsImage?: boolean
  models?: Array<{ id: string; name?: string }>
}

/** 渠道级摘要 */
export interface ChannelSummary {
  channel: string
  displayName?: string
  /**
   * 官网地址（后端登记表给出，形如 `https://openrouter.ai`）。
   *
   * <p>本地推理（onnx）、路由组、自建渠道这些没有对外站点，字段缺省；
   * 页面据此隐藏「官网」入口，而不是拿上游 API 地址顶替。</p>
   */
  website?: string
  /** 官方文档入口（与官网分开：文档站讲用法，官网讲产品与定价） */
  doc?: string
  loginMethod?: string
  /** 渠道种类（后端 SPI 输出；历史响应可能缺省，缺省按 AI 处理） */
  kind?: ChannelKind | string
  /** 本渠道支持的账号类型（缺省按仅 FIXED 处理） */
  accountTypes?: Array<AccountType | string>
  supportsCheckin?: boolean
  /**
   * 是否由本服务代为自动签到。
   *
   * <p>magpie 这类网关自己就有签到定时器，本服务必须让开，否则两边同时打上游；
   * 缺省按 {@code true} 处理（历史渠道都是本服务代签）。</p>
   */
  supportsAutoCheckin?: boolean
  /**
   * 是否有上游控制台（{@code ChannelUpstreamAdmin}）。
   *
   * <p>为 {@code true} 时前端才显示「上游 provider / 插件 / 登录」这些页签，
   * 不再靠 {@code channel === 'magpie'} 硬编码。</p>
   */
  supportsUpstream?: boolean
  /**
   * 网关自报了哪些业务渠道、各对应哪些上游 provider id（按优先级）。
   *
   * <p>只有网关型渠道（{@code supportsUpstream}）会带这份表，它也是「谁承载谁」的
   * 唯一真值：前端不再自己维护一份对照表，网关改 provider 命名时两边不会静默错位。
   * 缺省（老后端 / 未绑定网关）按空表处理。</p>
   */
  ownedChannels?: Record<string, string[]>
  /** 上游插件管理（网关型渠道，如 magpie） */
  supportsPlugins?: boolean
  /** 上游登录（打开授权页 + 轮询会话） */
  supportsSignin?: boolean
  supportsRefresh?: boolean
  /** 是否支持积分 / 余额查询（ChannelCreditProvider SPI 存在时为 true） */
  supportsCredit?: boolean
  /** 是否支持成长任务（ChannelTaskProvider SPI 存在时为 true） */
  supportsTask?: boolean
  providerId?: string
  enabled?: boolean
  /**
   * 进入优先级（后端 `ChannelProvider#priority`，数值越大越优先）。
   * 同 kind 多渠道并存时用于展示「默认数据源」，临时身份创建时缺省取最高者。
   */
  priority?: number
  /** 是否为 ChatClient 免登录对话渠道（kind=CHAT 时为 true） */
  chatClient?: boolean
  /** 是否为文生图渠道（kind=IMAGE 时为 true） */
  imageClient?: boolean
  /** 对话渠道是否同时具备文生图能力（如 Trae） */
  supportsImage?: boolean
  connections?: ChannelConnectionSummary[]
  /**
   * 渠道模型清单。
   *
   * <p>除 model / enabled / alias / contextWindow 外，渠道 SPI 还可能回传模型的
   * 资费信息（`rate` 倍率、`free` 是否免费、每百万 token 的输入/输出价格）。
   * 缺值不回字段：页面据此区分「免费」与「价格未知」，不会把未知显示成 0。</p>
   */
  models?: Array<{
    model: string
    enabled: boolean
    alias?: string
    contextWindow?: number
    /** 倍率（上游计费系数）；上游没给时不回字段 */
    rate?: number
    /** 是否免费（上游明确标记，或输入/输出价格都为 0） */
    free?: boolean
    /** 输入价格（USD / 百万 token） */
    priceInput?: number
    /** 输出价格（USD / 百万 token） */
    priceOutput?: number
    /**
     * 模型任务类型（{@code chat} / {@code image_generation} / {@code video_generation} /
     * {@code model_3d}）；免登录生成类渠道的模型卡靠它标出能力。
     */
    tasks?: string[]
  }>
}

/** 渠道健康探针历史点（追加式时序行，按时间升序） */
export interface ChannelHealthLogPoint {
  /** 本次探针结论（UNKNOWN/ONLINE/WARNING/DOWN/RATE_LIMITED） */
  state: string
  /** 本次探针延迟（毫秒） */
  latencyMs?: number | null
  /** 本次探针 HTTP 状态码 */
  httpStatus?: number | null
  /** 错误摘要（后端已截断）；无错误时为空 */
  error?: string | null
  /** 记录时间（毫秒） */
  createdAt: number
}

/**
 * 渠道健康状态行（AI 侧探针的最新态）。
 *
 * <p>对应 {@code sys_account_channel_health}：探针每分钟 upsert 一行；
 * 手动探活 / 人工熔断接口的返回值也是它。字段只挑页面要用的，其余原样缺省。</p>
 */
export interface ChannelHealthState {
  /** 连接标识（与渠道页连接摘要的 connectionId 同一 id 空间） */
  connectionId: string
  /** 渠道键（平台） */
  channel?: string
  /** 渠道展示名 */
  label?: string
  /** 探针结论（UNKNOWN/ONLINE/WARNING/DOWN/RATE_LIMITED） */
  state?: string
  /** 人工熔断位：AUTO 跟随探针 / OPEN 强制熔断 / CLOSED 强制放行 */
  circuitState?: string
  /** 人工熔断/放行的原因说明 */
  circuitReason?: string | null
  /** 人工熔断状态变更时间（毫秒） */
  circuitUpdatedAt?: number | null
  /** 最近探针时间（毫秒） */
  lastProbeAt?: number | null
  /** 最近探针延迟（毫秒） */
  lastProbeLatency?: number | null
  /** 最近探针 HTTP 状态码 */
  lastProbeStatus?: number | null
  /** 最近探针错误摘要 */
  lastProbeError?: string | null
  /** 连续失败次数 */
  consecutiveFailures?: number
  /** 累计成功次数 */
  successes?: number
  /** 累计失败次数 */
  failures?: number
}

export const channelApi = {
  /** GET /api/channels —— 全部渠道（含未绑定账号的） */
  list: () => unwrapPayload<ChannelSummary[]>(apiHttp.get('/api/channels')),
  /**
   * GET /api/channels/health-history?connectionId=&hours= —— 连接健康探针历史。
   *
   * 连接不可见（他人 / 已删除）时后端返回空列表而不是 404，前端按「无数据」渲染空态。
   */
  healthHistory: (connectionId: string, hours = 24) =>
    unwrapPayload<ChannelHealthLogPoint[]>(
      apiHttp.get('/api/channels/health-history').query({ connectionId, hours }),
    ),
  /**
   * POST /v2/channels/health/{connectionId}/probe —— 立即探活单个连接（管理员）。
   *
   * <p>端点在 AI 侧健康控制器（{@code @Permission("admin")}）；返回探完的最新
   * 状态行，页面据此就地刷新徽标。非管理员 / 已删除连接由后端拒绝。</p>
   */
  probeConnection: (connectionId: string) =>
    unwrapPayload<ChannelHealthState>(
      apiHttp.post(`/v2/channels/health/${encodeURIComponent(connectionId)}/probe`),
    ),
  /**
   * GET /v2/channels/{connectionId}/circuit —— 查询人工熔断位。
   *
   * <p>注意路由前缀：熔断端点不在 {@code /health} 下，是
   * {@code /v2/channels/{connectionId}/circuit}。</p>
   */
  getCircuit: (connectionId: string) =>
    unwrapPayload<ChannelHealthState>(
      apiHttp.get(`/v2/channels/${encodeURIComponent(connectionId)}/circuit`),
    ),
  /**
   * PUT /v2/channels/{connectionId}/circuit —— 设定人工熔断位（管理员）。
   *
   * <p>{@code state}：{@code OPEN} 强制熔断（不参与路由）/ {@code CLOSED} 强制放行
   * （无视探针结论，排障用）/ {@code AUTO} 恢复自动跟随探针。{@code reason} 可选。</p>
   */
  setCircuit: (connectionId: string, state: 'OPEN' | 'CLOSED' | 'AUTO', reason?: string) =>
    unwrapPayload<ChannelHealthState>(
      apiHttp.put(`/v2/channels/${encodeURIComponent(connectionId)}/circuit`).data({ state, reason }),
    ),
  /** POST /api/channels/{channel}/start-login —— 发起绑定，返回轮询句柄 */
  startLogin: (channel: string) =>
    unwrapPayload<{ channel: string; handle: Record<string, any> }>(
      apiHttp.post(`/api/channels/${channel}/start-login`),
    ),
  /** POST /api/channels/{channel}/poll —— 按句柄轮询；pending=true 表示仍在等待 */
  poll: (channel: string, body: { handle: Record<string, any>; label?: string }) =>
    unwrapPayload<{ ok: boolean; pending?: boolean; connectionId?: string }>(
      apiHttp.post(`/api/channels/${channel}/poll`).data(body),
    ),
  /**
   * GET /api/channels/{channel}/sse-login?timeoutSec= —— 账号绑定的 SSE 流（替代前端轮询）。
   *
   * 事件：`pending`（附回显 handle）/ `done`（附 connectionId）/ `failed`（附 message）。
   * 后端在任一终态后关流，故这里 `reconnect: false`。
   *
   * @param channel    渠道标识
   * @param body       { handle, label?, intervalMs? }
   * @param handlers   事件回调；返回 sse 客户端（调用 close() 中止）
   */
  sseLogin: (
    channel: string,
    body: { handle: Record<string, any>; label?: string; intervalMs?: number },
    handlers: ChannelSseHandlers,
    timeoutSec = 180,
  ) =>
    createSseClient<Record<string, any>>(`/api/channels/${channel}/sse-login?timeoutSec=${timeoutSec}`, {
      method: 'POST',
      body,
      reconnect: false,
      onMessage: (event: any) => {
        // SSE 事件名在 event 字段（fetch-event-source 形态），内容在 data
        const name = String(event?.event ?? event?.type ?? '')
        const data = (event?.data ?? event) as Record<string, any>
        if (name === 'pending') handlers.onPending?.(data)
        else if (name === 'done') handlers.onDone?.(data)
        else if (name === 'failed') handlers.onFailed?.(data)
      },
      onError: handlers.onError,
      onClose: handlers.onClose,
    }),
  /**
   * POST /api/channels/{channel}/refresh —— 刷新单个账号的凭据。
   *
   * ⚠️ 请求体必须走 `.data(body)`：`post(url)` 只接受 URL，第二个参数会被忽略，
   * 后端收不到寻址参数时无法定位要刷新的账号。
   *
   * 寻址优先级 connectionId > label > 主账号。
   */
  refresh: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{ ok: boolean; refreshed?: boolean; message?: string }>(
      // noToast：刷新失败要由页面按「能力边界 / 真实故障」分别提示，避免拦截器
      // 先弹一条与业务无关的 5xx 通用错误，再被页面拼成「刷新失败：操作成功」。
      apiHttp.post(`/api/channels/${channel}/refresh`).noToast(true).data(body),
    ),
  /** POST /api/channels/{channel}/checkin —— 签到/领额度（寻址同 refresh） */
  checkin: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{ ok: boolean; channel: string; label: string; result: Record<string, any> }>(
      apiHttp.post(`/api/channels/${channel}/checkin`).data(body),
    ),
  /**
   * GET /v2/settings/global —— 全局分组设置（含自动签到开关）。
   *
   * 「自动签到」由后端 {@code ChannelCheckinTask} 读全局键
   * {@code enable_channel_checkin} 驱动，不按渠道落库；渠道页只在带签到能力的
   * 渠道下读它回显开关，避免每次进页都多打一次设置接口。
   */
  globalSettings: () =>
    unwrapPayload<Record<string, any>>(apiHttp.get('/v2/settings/global')),
  /**
   * PUT /v2/settings/global —— 写全局分组设置（仅管理员；普通账号会 403）。
   *
   * 自动签到传 {@code { enable_channel_checkin: 'true' | 'false' }}：设置值统一
   * 按字符串落库，后端 {@code GlobalSettingReader#getBool} 能解析。
   */
  saveGlobalSettings: (patch: Record<string, unknown>) =>
    unwrapPayload<Record<string, any>>(
      apiHttp.put('/v2/settings/global').data(patch),
    ),
  /**
   * POST /api/channels/{channel}/credit —— 积分 / 余额查询（只读，不触发签到）。
   *
   * 与 `checkin` 分开：签到是动作（每天一次），本接口是读数（随时可查）。
   * 渠道页的「积分」页签靠它渲染。
   */
  credit: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      label: string
      message?: string
      credit: {
        remain?: number
        total?: number
        unit?: string
        currency?: string
        plan?: string
        exceeded?: boolean
        expiresAt?: number
        updatedAt?: number
        packages?: Array<{ name?: string; remain?: number; size?: number; expiresAt?: number | string }>
        error?: string
        warning?: string
      }
    }>(apiHttp.post(`/api/channels/${channel}/credit`).data(body)),
  /** POST /api/channels/{channel}/tasks —— 成长任务清单（只读） */
  tasks: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      label: string
      message?: string
      tasks: Array<{
        code: string
        title?: string
        description?: string
        current?: number
        target?: number
        acceptStatus?: string
        claimable?: boolean
        claimed?: boolean
        credit?: number
        energy?: number
        jumpUrl?: string
        error?: string
      }>
    }>(apiHttp.post(`/api/channels/${channel}/tasks`).data(body)),
  /** POST /api/channels/{channel}/tasks/claim —— 领取单个任务奖励 */
  claimTask: (channel: string, body: ChannelAccountRef & { taskCode: string }) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      label: string
      result: { ok?: boolean; claimed?: boolean; credit?: number; message?: string }
    }>(apiHttp.post(`/api/channels/${channel}/tasks/claim`).data(body)),
  /** POST /api/channels/{channel}/tasks/run —— 一键做任务（报名 + 领奖，幂等） */
  runTasks: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      label: string
      summary: { accepted?: number; claimed?: number; credit?: number; messages?: string[] }
    }>(apiHttp.post(`/api/channels/${channel}/tasks/run`).data(body)),
  /** POST /api/channels/{channel}/list-models —— 拉取账号当前可用模型（寻址同 refresh） */
  listModels: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{ ok: boolean; models: Array<{ id: string; name?: string; contextWindow?: number }> }>(
      apiHttp.post(`/api/channels/${channel}/list-models`).data(body),
    ),
  /** POST /api/channels/{channel}/import-models —— 调 SPI listModels 并落库 sys_ai_provider_model */
  importModels: (channel: string, body: ChannelAccountRef) =>
    unwrapPayload<{ ok: boolean; channel: string; created: number; updated: number; total: number }>(
      apiHttp.post(`/api/channels/${channel}/import-models`).data(body),
    ),
  /** PUT /api/channels/{channel}/models/{model}/enabled —— 单模型开关 */
  setModelEnabled: (channel: string, model: string, enabled: boolean) =>
    unwrapPayload<{ ok: boolean; model: string; enabled: boolean }>(
      apiHttp.put(`/api/channels/${channel}/models/${encodeURIComponent(model)}/enabled`).data({ enabled }),
    ),
  /**
   * PUT /api/channels/{channel}/models/enabled —— 批量开关（渠道页「保存」）。
   *
   * <p>前端勾选只改本地草稿，点保存时把有变化的模型一次性提交：后端按目标
   * 状态分两组各发一条 UPDATE，避免逐模型串行请求（82 个模型 = 82 次往返）。</p>
   */
  setModelsEnabled: (channel: string, items: Array<{ model: string; enabled: boolean }>) =>
    unwrapPayload<{ ok: boolean; channel: string; updated: number }>(
      apiHttp.put(`/api/channels/${channel}/models/enabled`).data({ items }),
    ),
  /**
   * GET /api/channels/{channel}/models/config —— 读取渠道已保存的模型配置。
   *
   * <p>免登录对话 / 文生图渠道的模型清单由客户端内置，摘要里没有数据库的启用
   * 状态；页面用它把用户保存过的 enabled / alias / 价格合并回内置清单。</p>
   */
  modelConfig: (channel: string) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      models: Array<{
        model: string
        enabled: boolean
        alias?: string
        contextWindow?: number
        rate?: number
        free?: boolean
        priceInput?: number
        priceOutput?: number
        /** 任务类型（chat / image_generation / video_generation / model_3d） */
        tasks?: string[]
      }>
    }>(apiHttp.get(`/api/channels/${channel}/models/config`)),
  /** PUT /api/channels/{channel}/enabled —— 渠道总开关 */
  setEnabled: (channel: string, enabled: boolean) =>
    unwrapPayload<{ ok: boolean; enabled: boolean }>(
      apiHttp.put(`/api/channels/${channel}/enabled`).data({ enabled }),
    ),
  /** GET /api/channels/{channel}/status?label=&connectionId= —— 凭据状态探活 */
  status: (channel: string, ref?: ChannelAccountRef | string) =>
    unwrapPayload<{ ok: boolean; status?: string; details?: Record<string, any> }>(
      apiHttp.get(`/api/channels/${channel}/status`).query(
        typeof ref === 'string' ? { label: ref } : (ref ?? {}),
      ),
    ),
  /**
   * POST /api/channels/{channel}/delete-connection —— 删除某账号。
   *
   * 写操作必须带 connectionId 或 label，后端不会静默回退到主账号。
   */
  deleteConnection: (channel: string, ref: ChannelAccountRef) =>
    unwrapPayload<unknown>(
      apiHttp.post(`/api/channels/${channel}/delete-connection`).data(ref),
    ),
  /**
   * POST /api/channels/{channel}/rename-connection —— 修改账号显示名。
   *
   * 用 connectionId 定位要改的账号（label 是本次要改的字段，不能拿它当唯一键）；
   * newLabel 由调用方保证非空。
   */
  renameConnection: (channel: string, body: ChannelAccountRef & { newLabel: string }) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      connectionId: string
      label: string
      primary?: boolean
      expiresAt?: number | null
    }>(apiHttp.post(`/api/channels/${channel}/rename-connection`).data(body)),
  /**
   * POST /api/channels/{channel}/set-primary —— 把指定账号切换为主账号。
   *
   * 后端会把同渠道当前 default 降级为 backup，保证主账号唯一。
   */
  setPrimary: (channel: string, ref: ChannelAccountRef) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      connectionId: string
      label: string
      primary?: boolean
      expiresAt?: number | null
    }>(apiHttp.post(`/api/channels/${channel}/set-primary`).data(ref)),
  /**
   * GET /api/channels/{channel}/chat-models —— 免登录对话渠道的实时模型清单。
   *
   * 用于「试对话」面板刷新模型（渠道列表里的 `models` 是同一份数据，刷新按钮走这里）。
   */
  chatModels: (channel: string) =>
    unwrapPayload<{
      ok: boolean
      /** 渠道是否就绪：底层 ChatClient 扩展已注册时为 true */
      available?: boolean
      /** 不可用原因（如宿主工程未引入 duckduckgo 模块） */
      reason?: string
      channel: string
      models: Array<{ id: string; name?: string; contextWindow?: number }>
    }>(apiHttp.get(`/api/channels/${channel}/chat-models`)),
  /**
   * POST /api/channels/{channel}/chat —— 免登录对话渠道试对话（同步返回完整回答）。
   *
   * 每次调用后端新建客户端、结束即关闭，不产生凭据与会话。
   * `token`（登录态渠道）与 `baseUrl`（仅 chat-custom 自定义网关）都只随本次请求生效。
   * `options.signal` 透传给 axios：发送中点「取消」即中止在途请求。
   */
  chat: (
    channel: string,
    body: { prompt: string; model?: string; system?: string; token?: string; baseUrl?: string },
    options?: { signal?: AbortSignal },
  ) => {
    let request = apiHttp.post(`/api/channels/${channel}/chat`).data(body)
    if (options?.signal) request = request.signal(options.signal)
    return unwrapPayload<{
      ok: boolean
      channel: string
      model?: string | null
      answer: string
      elapsedMs?: number
    }>(request)
  },
  /**
   * GET /api/channels/{channel}/image-models —— 文生图渠道的可选模型。
   */
  imageModels: (channel: string) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      models: Array<{ id: string; name?: string }>
      /** 渠道是否可用（false 时 models 为空，reason 给出原因） */
      available?: boolean
      /** 不可用原因（如宿主未引入对应 ChatClient 模块） */
      reason?: string
    }>(apiHttp.get(`/api/channels/${channel}/image-models`)),
  /**
   * POST /api/channels/{channel}/images —— 文生图。
   *
   * `token` 仅对需要登录态的渠道（如 Trae）有效：只在本请求内使用，不落库。
   * 免登录渠（如 Pollinations）返回的是「按需出图」URL，浏览器加载时才开始渲染。
   */
  generateImage: (
    channel: string,
    body: {
      prompt: string
      ratio?: string
      n?: number
      width?: number
      height?: number
      model?: string
      token?: string
    },
  ) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      prompt: string
      images: Array<{
        key?: string
        url: string
        thumbUrl?: string
        width?: number
        height?: number
        format?: string
      }>
      elapsedMs?: number
    }>(apiHttp.post(`/api/channels/${channel}/images`).data(body)),
  /**
   * GET /api/channels/chat-channels —— 全部免登录对话渠道元数据（ChatClient SPI）。
   *
   * 与 image-channels 对称：后端把免登录渠道放在独立 SPI 注册表，/api/channels
   * 只回 AI 账号渠道。渠道页 loadChannels() 三路合并后 DuckDuckGo / Trae 才会出现。
   */
  chatChannels: () =>
    unwrapPayload<{
      ok: boolean
      channels: SpiChannelMeta[]
    }>(apiHttp.get('/api/channels/chat-channels')),
  /**
   * GET /api/channels/image-channels —— 全部文生图渠道元数据。
   */
  imageChannels: () =>
    unwrapPayload<{
      ok: boolean
      channels: SpiChannelMeta[]
    }>(apiHttp.get('/api/channels/image-channels')),
  /**
   * GET /api/channels/video-channels —— 全部文生视频渠道元数据。
   *
   * <p>与 image-channels 对称：文生视频渠道同样来自独立 SPI 注册表，
   * 模型清单随元数据一并返回，不需要再问一次上游。</p>
   */
  videoChannels: () =>
    unwrapPayload<{
      ok: boolean
      channels: SpiChannelMeta[]
    }>(apiHttp.get('/api/channels/video-channels')),
  /**
   * GET /api/channels/3d-channels —— 全部图生 3D 渠道元数据。
   */
  model3dChannels: () =>
    unwrapPayload<{
      ok: boolean
      channels: SpiChannelMeta[]
    }>(apiHttp.get('/api/channels/3d-channels')),
  /**
   * GET /api/accounts?channelKey= —— 某渠道下的账号（统一账号管理）。
   *
   * <p>渠道管理只有一种模型：渠道 + 账号。AI 账号渠道与免登录渠道
   * （DuckDuckGo / Trae / Pollinations）都按同一个接口挂账号，
   * 免登录渠道的密钥可留空或随意填，不额外提供操作页。</p>
   */
  accounts: (channelKey: string) =>
    unwrapPayload<ChannelAccount[]>(
      apiHttp.get('/api/accounts').query({ channelKey }),
    ),
  /** POST /api/accounts —— 新增账号（secret 为明文，服务端加密落库） */
  createAccount: (account: ChannelAccountInput) =>
    unwrapPayload<ChannelAccount>(
      apiHttp.post('/api/accounts').data(account as unknown as Record<string, unknown>),
    ),
  /** DELETE /api/accounts/{accountId} —— 逻辑删除账号 */
  deleteAccount: (accountId: string) =>
    unwrapPayload<boolean>(apiHttp.delete(`/api/accounts/${accountId}`)),
  /**
   * GET /api/channels/{channel}/providers —— Magpie 网关的上游 provider 清单。
   *
   * <p>只有 {@code magpie} 渠道有这一层：magpie 是常驻网关，上游 provider 由它自己
   * 维护。接口代理 magpie 管理面的 {@code /api/providers}，API key 已脱敏。</p>
   */
  magpieProviders: (channel: string, ref?: ChannelAccountRef) =>
    unwrapPayload<MagpieProviderList>(
      apiHttp.get(`/api/channels/${channel}/providers`).query(ref ?? {}),
    ),
  /**
   * POST /api/channels/{channel}/providers —— 新增 / 覆盖 / 重命名上游 provider。
   *
   * <p>{@code provider.key} 留空表示保留原 key（magpie 的 save 语义）；
   * 改名时把旧 id 放 {@code from}。</p>
   */
  saveMagpieProvider: (
    channel: string,
    body: {
      connectionId?: string
      label?: string
      provider: Record<string, unknown>
      isNew?: boolean
      from?: string
    },
  ) =>
    unwrapPayload<{ ok: boolean; channel: string; result: Record<string, unknown> }>(
      apiHttp.post(`/api/channels/${channel}/providers`).data(body),
    ),
  /** POST /api/channels/{channel}/providers/delete —— 删除上游 provider */
  deleteMagpieProvider: (channel: string, body: { connectionId?: string; label?: string; id: string }) =>
    unwrapPayload<{ ok: boolean; channel: string; result: Record<string, unknown> }>(
      apiHttp.post(`/api/channels/${channel}/providers/delete`).data(body),
    ),
  /**
   * POST /api/channels/{channel}/providers/{action} —— 上游分项动作。
   *
   * <p>{@code action} 取 {@code detect} / {@code models} / {@code test}，以及网关
   * 自己的启停端点 {@code on} / {@code off}（请求体只要 {@code provider.id}）。</p>
   */
  magpieProviderAction: (
    channel: string,
    action: 'detect' | 'models' | 'test' | 'on' | 'off',
    body: { connectionId?: string; label?: string; provider: Record<string, unknown> },
  ) =>
    unwrapPayload<{ ok: boolean; channel: string; result: Record<string, unknown> }>(
      apiHttp.post(`/api/channels/${channel}/providers/${action}`).data(body),
    ),
  /**
   * GET /api/channels/{channel}/plugins —— 网关插件清单（可带市场）。
   *
   * <p>{@code market=true} 会访问 npm / GitHub，较慢，应单独触发。</p>
   */
  magpiePlugins: (channel: string, ref?: ChannelAccountRef, market = false) =>
    unwrapPayload<{ ok: boolean; channel: string; result: MagpiePluginState }>(
      apiHttp.get(`/api/channels/${channel}/plugins`).query({ ...(ref ?? {}), market }),
    ),
  /**
   * POST /api/channels/{channel}/plugins/{op} —— 插件动作。
   *
   * <p>{@code add} 首次会下载 Bun，可能超过 100 秒，调用方要按长任务处理。</p>
   */
  magpiePluginAction: (
    channel: string,
    op: 'add' | 'remove' | 'update' | 'upgrade' | 'off' | 'options' | 'prefer' | 'registry' | 'mirror' | 'check',
    body: {
      connectionId?: string
      label?: string
      spec?: string
      off?: boolean
      options?: Record<string, unknown>
      provider?: string
      [key: string]: unknown
    },
  ) =>
    unwrapPayload<{ ok: boolean; channel: string; result: MagpiePluginState }>(
      apiHttp.post(`/api/channels/${channel}/plugins/${op}`).data(body),
    ),
  /**
   * POST /api/channels/{channel}/signin —— 发起上游登录。
   *
   * <p>插件 provider 传 {@code provider + method}，内置 provider 传 {@code agent}。
   * 返回的 {@code url} 由页面打开，凭据不经过本服务。</p>
   */
  magpieSignin: (
    channel: string,
    body: {
      connectionId?: string
      label?: string
      plugin?: boolean
      provider?: string
      method?: number
      inputs?: Record<string, string>
      key?: string
      agent?: string
      site?: string
    },
  ) =>
    unwrapPayload<{ ok: boolean; channel: string; result: MagpieSigninSession }>(
      apiHttp.post(`/api/channels/${channel}/signin`).data(body),
    ),
  /**
   * POST /api/channels/{channel}/signin/prompt —— 登录前的一问。
   *
   * <p>插件登录常常要先回答一个问题（loomy 要手机号）。网关每答一问就返回
   * 下一问；{@code prompt} 为空表示可以真正发起登录，此时把累计的
   * {@code inputs} 交给 {@link #magpieSignin}。</p>
   */
  magpieSigninPrompt: (
    channel: string,
    body: {
      connectionId?: string
      label?: string
      provider: string
      method?: number
      inputs?: Record<string, string>
      key?: string
      value?: string
    },
  ) =>
    unwrapPayload<{
      ok: boolean
      channel: string
      result: {
        prompt?: MagpieSigninPrompt | null
        inputs?: Record<string, string>
        /** 答案不合格时网关给的原因（如手机号格式） */
        error?: string
      }
    }>(apiHttp.post(`/api/channels/${channel}/signin/prompt`).data(body)),
  /** GET /api/channels/{channel}/signin/{id} —— 轮询登录会话 */
  magpieSigninStatus: (channel: string, id: string, ref?: ChannelAccountRef) =>
    unwrapPayload<{ ok: boolean; channel: string; result: MagpieSigninSession }>(
      apiHttp.get(`/api/channels/${channel}/signin/${encodeURIComponent(id)}`).query(ref ?? {}),
    ),
  /** POST /api/channels/{channel}/signin/{id}/cancel —— 取消登录会话 */
  magpieSigninCancel: (channel: string, id: string, body?: { connectionId?: string; label?: string }) =>
    unwrapPayload<{ ok: boolean; channel: string; result: Record<string, unknown> }>(
      apiHttp.post(`/api/channels/${channel}/signin/${encodeURIComponent(id)}/cancel`).data(body ?? {}),
    ),
  /** GET /api/channels/{channel}/quotas —— 管理面额度卡（含签到状态与插件账号） */
  magpieQuotas: (channel: string, ref?: ChannelAccountRef, provider?: string, user?: string) =>
    unwrapPayload<{ ok: boolean; channel: string; result: { quotas?: MagpieQuota[] } }>(
      apiHttp.get(`/api/channels/${channel}/quotas`).query({
        ...(ref ?? {}),
        ...(provider ? { provider } : {}),
        ...(user ? { user } : {}),
      }),
    ),
  /** POST /api/channels/{channel}/quotas/refresh —— 让网关重新读一张额度卡 */
  magpieQuotaRefresh: (
    channel: string,
    provider: string,
    user?: string,
    ref?: ChannelAccountRef,
  ) =>
    unwrapPayload<{ ok: boolean; channel: string; result: { quotas?: MagpieQuota[] } }>(
      apiHttp.post(`/api/channels/${channel}/quotas/refresh`).query({
        ...(ref ?? {}),
        provider,
        ...(user ? { user } : {}),
      }),
    ),
  /**
   * GET /api/accounts/credit-configs —— 我们自己的上游余额查询配置。
   *
   * <p>网关读不到余额的上游在这里配「去哪查、取哪个字段」；令牌只进不出，
   * 读接口只回 {@code hasToken}。</p>
   */
  creditConfigs: () =>
    unwrapPayload<AccountCreditConfig[]>(apiHttp.get('/api/accounts/credit-configs')),
  /** GET /api/accounts/credit-configs/kinds —— 可用的查询实现标识 */
  creditConfigKinds: () =>
    unwrapPayload<string[]>(apiHttp.get('/api/accounts/credit-configs/kinds')),
  /** PUT /api/accounts/credit-configs/{providerId} —— 新增 / 覆盖一条余额配置 */
  saveCreditConfig: (providerId: string, body: Partial<AccountCreditConfig>) =>
    unwrapPayload<AccountCreditConfig>(
      apiHttp.put(`/api/accounts/credit-configs/${encodeURIComponent(providerId)}`).data(body),
    ),
  /** DELETE /api/accounts/credit-configs/{providerId} —— 删除余额配置 */
  deleteCreditConfig: (providerId: string) =>
    unwrapPayload<boolean>(
      apiHttp.delete(`/api/accounts/credit-configs/${encodeURIComponent(providerId)}`),
    ),
  /** POST /api/accounts/credit-configs/test —— 按当前内容试查一次（不落库） */
  testCreditConfig: (body: Partial<AccountCreditConfig> & { providerId: string }) =>
    unwrapPayload<CreditTestResult>(apiHttp.post('/api/accounts/credit-configs/test').data(body)),
}

/**
 * 渠道账号（`/api/accounts` 的读模型）。
 *
 * <p>敏感字段服务端一律清空，只回 {@code hasSecret}；渠道归属由 {@code channelKey} 表达。</p>
 */
export interface ChannelAccount {
  accountId: string
  /** 业务唯一键 */
  code?: string
  /** 展示名 */
  name?: string
  /** 账号种类（API_KEY / EMAIL / SMS） */
  kind?: string
  /** 所属渠道标识 */
  channelKey?: string
  /** 登录名 / 地址 */
  username?: string
  /** 是否已配置凭据（服务端不回明文） */
  hasSecret?: boolean
  status?: number
  defaultAccount?: boolean
  verifyStatus?: string
  verifyMessage?: string
  updatedAt?: number
  createdAt?: number
}

/** 新增账号的写入模型（{@code secret} 为明文，仅提交时使用） */
export interface ChannelAccountInput {
  code: string
  name: string
  kind: string
  channelKey: string
  username?: string
  secret?: string
  endpoint?: string
  status?: number
}

/**
 * Magpie 网关的上游 provider（管理面 {@code /api/providers} 的脱敏视图）。
 *
 * <p>{@code key} 只回末四位；{@code keyCount} 是 {@code keyList} 的条数
 * （magpie 的凭据在 {@code keyList} 里，不在 {@code provider.key} 上），
 * {@code hasKey} 表示网关里是否配置了凭据。其余字段原样透传，前端不解释。</p>
 */
export interface MagpieProvider {
  id?: string
  name?: string
  /** 创建时使用的内置 preset 标识 */
  preset?: string
  /** 脱敏后的 API key（如 {@code ****abcd}） */
  key?: string
  /** 是否已配置凭据（{@code key} 有值或 {@code keyList} 非空） */
  hasKey?: boolean
  /** {@code keyList} 条数 */
  keyCount?: number
  /** 插件接管后的账号数（magpie 的 {@code pluginAccounts}） */
  pluginAccounts?: number
  /** 脱敏后的凭据行 */
  keyList?: Array<Record<string, unknown>>
  /** OpenAI 兼容 chat 基址 */
  chat?: string
  /** Responses 协议基址 */
  responses?: string
  /** Anthropic 协议基址 */
  anthropic?: string
  /** Gemini 协议基址 */
  gemini?: string
  /**
   * 该上游的模型目录。
   *
   * <p>magpie 下发对象数组，每个条目带 {@code on}（该模型此刻在网关是否启用）、
   * {@code context}、{@code rate}、{@code list}（每百万 token 的输入/输出价）；
   * 也兼容历史版本的纯 id 字符串数组。</p>
   */
  models?: Array<
    | string
    | {
        id?: string
        name?: string
        /** 该模型在网关里是否启用（{@code provider.models} 的开关） */
        on?: boolean
        /** 上下文窗口（token） */
        context?: number
        /** 计费倍率 */
        rate?: number
        /** 每百万 token 的价目表 */
        list?: { input?: number; output?: number; cache_read?: number; cache_write?: number }
        /** 上游标价为 0 */
        zero?: boolean
      }
  >
  /** 整条上游是否停用（magpie 的 {@code provider.off}，启停走 {@code /api/provider/on|off}） */
  off?: boolean
  /** 网关该上游当前启用的模型数（magpie 的 {@code exposed}） */
  exposed?: number
  /** 该上游不提供任何模型（magpie 的 {@code noModels}） */
  noModels?: boolean
  /** 只用「同族最佳」模型（magpie 的 {@code bestInFamily}） */
  bestInFamily?: boolean
  /**
   * 品牌图标的 data URL（后端从 magpie 管理面取回并内联）。
   *
   * <p>magpie 的图标只挂在它的管理面且要页面 Cookie，浏览器直接 {@code <img>}
   * 取不到；后端在列表里内联成 data URL，前端据此显示真实软件图标。
   * 取不到时字段缺失，前端回落首字徽标。</p>
   */
  iconDataUrl?: string
  /** 其余 magpie 字段原样透传 */
  [key: string]: unknown
}

/** {@code /api/channels/{channel}/providers} 的响应 */
export interface MagpieProviderList {
  ok: boolean
  channel?: string
  /** 网关根地址（回显，便于确认连的是哪台） */
  baseUrl?: string
  /** 管理面地址（页面端口，默认 3430，由 baseUrl 推导） */
  pageUrl?: string
  /** 连接形态：local（回环，读本机配置目录）/ remote（走 HTTP 带 Key） */
  mode?: 'local' | 'remote' | string
  /** 本地回落的 magpie 配置目录（仅本地形态有值） */
  configDir?: string
  /** 网关 Key 来源：credential / file / none（后端现读文件时为 file） */
  gatewayKeySource?: string
  /** 页面 Key 来源：credential / file / none */
  pageKeySource?: string
  /** 管理面是否可用（页面没开 / 页面 Key 缺失时为 false） */
  manageable?: boolean
  providers?: MagpieProvider[]
  /** {@code ok=false} 时的原因 */
  message?: string
}

/**
 * 上游余额查询配置（{@code /api/accounts/credit-configs}）。
 *
 * <p>网关读不到余额的上游，按这里的地址与字段表达式再查一次；主键就是
 * 网关里的 provider id。{@code token} 只进不出，读接口只回 {@code hasToken}。</p>
 */
export interface AccountCreditConfig {
  /** 上游 provider id（网关里的标识） */
  providerId: string
  /** 查询实现标识（expression / new-api / sub2api / openai / host），空表示按表达式回落 */
  kind?: string
  /** 余额接口地址 */
  url?: string
  /** HTTP 方法（GET / POST / PUT） */
  method?: string
  /** 令牌请求头名，空按 Authorization */
  tokenHeader?: string
  /** 字段表达式，多段用分号分隔（如 {@code $data.total_available / 500000}） */
  expression?: string
  /** 计费币种口径（usd / cny），空时由表达式币种前缀决定 */
  billing?: string
  /** 状态：1 启用 / 0 停用 */
  status?: number
  remark?: string
  /** 是否已配置令牌（服务端不回明文） */
  hasToken?: boolean
  updatedAt?: number
  createdAt?: number
  /** 写入时用：令牌明文；留空或掩码表示不修改 */
  token?: string
  /** 写入时用：Access Key 明文（AK/SK 签名类余额接口用）；留空或掩码表示不修改 */
  accessKey?: string
  /** 写入时用：Secret Key 明文（AK/SK 签名类余额接口用）；留空或掩码表示不修改 */
  secretKey?: string
  /** 是否已配置 Access Key（服务端不回明文） */
  hasAccessKey?: boolean
  /** 是否已配置 Secret Key（服务端不回明文） */
  hasSecretKey?: boolean
}

/** 一次余额试查的结果（{@code /api/accounts/credit-configs/test}） */
export interface CreditTestResult {
  /** 主余额（第一段） */
  amount?: number
  /** 币种（USD / CNY；百分比口径为 %） */
  currency?: string
  /** 命中的实现标识 */
  source?: string
  /** 多段读数 */
  parts?: Array<{ label?: string; amount?: number; currency?: string }>
  /** 原始响应（截断） */
  raw?: string
  /** 失败原因；为空表示查到了 */
  error?: string
}

/**
 * 网关插件行（后端已把 magpie 内嵌的包 Entry 归一过）。
 *
 * <p>{@code moved} 是「接管了哪些内置 provider」，装完这个插件后这些 provider
 * 的 {@code move.state} 会变成 {@code plugin}，签到也得改走插件端点。</p>
 */
export interface MagpiePlugin {
  /** npm 规格，如 {@code @magpie-community/opencode-workbuddy-auth} */
  spec?: string
  name?: string
  /** 是否被手动停用（停用不等于卸载） */
  off?: boolean
  /** 已安装版本 */
  version?: string
  /** 市场最新版本，与 {@code version} 不同说明可升级 */
  latest?: string
  providers?: string[]
  /** 被本插件接管的内置 provider */
  moved?: string[]
  error?: string
  [key: string]: unknown
}

/** 插件状态：{@code GET /api/channels/{channel}/plugins} 的 {@code result} */
export interface MagpiePluginState {
  plugins?: MagpiePlugin[]
  /** 市场清单（仅 {@code market=true} 时返回），字段由 npm 决定，原样展示 */
  listings?: Array<Record<string, unknown>>
  /** 本机是否已就绪 Bun（没装插件前通常为 false） */
  bun?: boolean
  bunVer?: string
  mirror?: boolean
  registry?: string
  error?: string
  marketError?: string
}

/**
 * 上游登录会话（内置与插件同一个轮询端点）。
 *
 * <p>{@code state}：{@code installing}（插件在装）/ {@code waiting}（等人在浏览器里
 * 完成授权）/ {@code done} / {@code failed} / {@code canceled}。只有前两个是「还没结束」。</p>
 */
export interface MagpieSigninSession {
  id?: string
  /** 内置登录的 agent，或插件登录的 provider */
  agent?: string
  provider?: string
  /** 授权地址，由页面打开（{@code https} 外链或 {@code http} 本机回调） */
  url?: string
  state?: string
  /** 需要人工把回调地址 / 验证码贴回来时，页面要显示输入框 */
  pasteCallback?: boolean
  /** 登录成功的账号名 */
  user?: string
  message?: string
  [key: string]: unknown
}

/**
 * 上游登录前的一问（插件的 {@code prompt}）。
 *
 * <p>插件登录不一定一步到位：loomy 先要手机号，其它插件可能要验证码或选项。
 * 网关把「下一步要什么」作为 {@code prompt} 下发，前端按类型渲染成输入框 /
 * 下拉，答完再问，直到没有下一问才真正发起登录。</p>
 */
export interface MagpieSigninPrompt {
  /** 题目类型：{@code text} / {@code password} / {@code select} */
  type?: string
  /** 答案回传时的字段名（如 {@code phone}） */
  key?: string
  /** 题面 */
  message?: string
  /** 输入框占位提示 */
  placeholder?: string
  /** {@code select} 的候选项 */
  options?: string[]
}

/**
 * 管理面额度卡（{@code GET /api/usage/quotas}）。
 *
 * <p>magpie 的卡分 {@code balance}（余额）与 {@code subscription}（订阅窗口）两类，
 * 窗口里既有 token 也有 credit，前端只做展示，不参与计算。</p>
 */
export interface MagpieQuota {
  provider?: string
  kind?: string
  plan?: string
  user?: string
  balance?: string | number
  windows?: Array<Record<string, unknown>>
  /** 读不到额度时网关给的原因（上游 4xx、上游已下线查询接口等） */
  error?: string
  /** 上游自己都不给读数时，网关指出的网页地址（如 SiliconFlow 余额在云控制台） */
  seeAt?: string
  /** 这张卡最后一次成功读取的时间 */
  readAt?: string
  /**
   * 读数来源。{@code spi} 表示网关查不到时由宿主自建的余额源接管；
   * 网关自己给的卡不带这个字段，页面据此标「自建」，免得把两套数字当成同一来源。
   */
  source?: string
  /** 签到状态（管理面独有） */
  checkin?: Record<string, unknown>
  [key: string]: unknown
}
