/**
 * 服务管理 —— 取数与动作（唯一一份）
 *
 * <p>这一层是页面唯一的事实来源：统计摘要、协议 / 插件元数据、全局状态订阅、启停、
 * 删改、抽屉开合、降级提示全在这里。模板只读 {@link ServiceNodesVm} 里的状态、
 * 只调这里的函数，自己不算任何东西 —— 否则「后台推送重取失败要不要弹 toast」这类判断
 * 会散进模板，而它出错的症状是「页面偶尔刷出一片红字」，最难查。</p>
 *
 * <p><b>实时口径</b>：页面只建立一条 {@code POST /server/stream} 全局 SSE 长连接，
 * 服务端在节点定义 / 运行态变化时推 {@code changed}，这里收到后静默重取摘要与
 * 列表首批（滚动分页的 reload 回第 1 批）；<b>没有短轮询</b>。重连后由服务端状态指纹比对补推一帧，页面无需任何定时器。</p>
 *
 * <p><b>分页口径</b>：从 4.0.0.56 起节点列表走服务端分页（{@code GET /server/page}），
 * 左栏为<b>滚动触底追加</b>（无底部页码条），前端不持有全量数组。状态是<b>运行时状态</b>
 * 而不是库列，所以过滤 / 排序 / 切片都在后端装配完视图之后完成（见后端 {@code ServerNodePager}）。因此：</p>
 * <ul>
 *   <li>服务清单由 {@link ServiceNodesVm.loadPage} 按页取，滚动触底后追加下一批；</li>
 *   <li>左栏计数与新建表单的重名校验需要「全量」，改由 {@code /server/summary} 一份
 *       轻量摘要提供 —— 不能拿已加载的那批去算，否则滚动加载首批时总数会变成 20；</li>
 *   <li>启停 / 删除 / 改配置之后，摘要与列表首批都要重取。</li>
 * </ul>
 *
 * @author CH
 * @since 4.0.0
 */
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { message } from '@repo/core'
import { useRouter } from 'vue-router'
import { usePersistentFilters } from '@repo/utils'
import type { SseClient } from '@repo/utils'
import {
  batchDeleteServerNodes,
  batchStartServerNodes,
  batchStopServerNodes,
  deleteServerNode,
  exportServerNodes,
  importServerNodes,
  listFilterTypes,
  listProtocols,
  listServerNodeTemplates,
  pageServerNodes,
  restartServerNode,
  serverNodeSummary,
  startServerNode,
  stopServerNode,
  subscribeServerStream,
  type FilterTypeMeta,
  type ProtocolMeta,
  type ServerNodeBatchResult,
  type ServerNodeImportResult,
  type ServerNodeRequest,
  type ServerNodeSummary,
  type ServerNodeTemplate,
  type ServerNodeView,
} from '../../api/serviceManage'
import { confirmThen } from '@repo/core'
import { resolveFilterDetail } from '../../utils/filterDetail'
import { describeMetaLoad, type MetaLoadNotice } from '../../utils/metaLoad'
import { buildProtocolOptions, type NodeStats } from '../../utils/nodeList'

/** 状态页签取值：空串为「全部」；UNKNOWN 为未知态分桶名（后端按非三枚举行匹配，非字面状态值） */
export type ServiceStatusFilter = '' | 'RUNNING' | 'STOPPED' | 'ERROR' | 'UNKNOWN'

/** 排序口径：名称 / 端口 / 状态 */
export type ServiceSort = 'name' | 'port' | 'status'

/** 服务清单的后端分页参数，与展示组件无关。 */
export interface ServicePageQuery {
  keyword: string
  protocol: string
  status: string
  sort: string
  page: number
  size: number
}

/** 持久化的筛选字段（localStorage：koi:filters:monitor.service-manage） */
interface ServiceFilters {
  keyword: string
  protocol: string
  status: ServiceStatusFilter
  sort: ServiceSort
}

/** 页面可用的全部状态与动作 */
export interface ServiceNodesVm {
  // ---- 数据 ----
  /** 统计摘要（全量，不是当前已加载的那批） */
  summary: ServerNodeSummary
  /** 统计（沿用 NodeStats 口径，模板不必知道后端字段名） */
  stats: NodeStats
  /** 各状态计数（左栏筛选用） */
  statusCounts: { all: number; running: number; stopped: number; error: number; unknown: number }
  /** 协议元数据 */
  protocols: ProtocolMeta[]
  /** 插件元数据 */
  filterTypes: FilterTypeMeta[]
  /** 协议下拉选项（内置 + SPI） */
  protocolOptions: Array<{ label: string; value: string }>
  // ---- 筛选 ----
  keyword: string
  protocol: string
  status: ServiceStatusFilter
  sort: ServiceSort
  /** 是否有任何生效条件 */
  filtered: boolean
  /** 清空条件 */
  resetFilters: () => void
  // ---- 状态 ----
  loading: boolean
  /** 统一刷新信号：首屏、操作完成、SSE 变化及重连共用。 */
  revision: number
  actingId: number | null
  notice: MetaLoadNotice
  // ---- 批量与模板 ----
  /** 批量操作是否在途（启停/删除共用，按钮据此禁用） */
  batchBusy: boolean
  /** 批量启停/删除结果汇总（逐条明细由调用方展示，门面只维护在途态与刷新） */
  batchAction: (action: 'start' | 'stop' | 'delete', ids: number[]) => Promise<ServerNodeBatchResult | null>
  /** 节点模板清单（后端预设，只回填表单不落库） */
  templates: ServerNodeTemplate[]
  /** 拉取模板清单（已拉过则直接返回缓存） */
  loadTemplates: () => Promise<ServerNodeTemplate[]>
  /** 从模板打开新建抽屉（id 置零、停止态，名称后缀 -clone 与克隆同口径） */
  openTemplate: (template: ServerNodeTemplate) => void
  /** 导出选中节点为 JSON 文件并触发浏览器下载（敏感值后端已掩码；ids 为空导出当前已加载清单由页面传入） */
  exportNodes: (ids: number[]) => Promise<boolean>
  /** 导入节点：解析文件后经后端逐条建成停止态，同名按策略跳过或改名；返回逐条结果供页面汇总展示 */
  importNodes: (file: File, onConflict: 'skip' | 'rename') => Promise<ServerNodeImportResult>
  // ---- 抽屉 ----
  formVisible: boolean
  editingNode: ServerNodeView | null
  /** 从模板新建时的预设源（与克隆源严格分开：模板不拼 -clone 后缀） */
  templateSource: ServerNodeView | null
  existingNames: string[]
  // ---- 动作 ----
  /** 服务清单后端分页查询 */
  loadPage: (params: ServicePageQuery) => Promise<{ records: ServerNodeView[]; total: number }>
  /** 重取摘要 + 列表首批（silent 用于 SSE 推送 / 重连补拉，不弹 toast、不点亮按钮） */
  refresh: (silent?: boolean) => Promise<void>
  /** 宿主注册「重取列表首批」的回调；摘要由本层单独刷新 */
  setRowRefresher: (fn: (() => void) | null) => void
  openCreate: () => void
  openEdit: (node: ServerNodeView) => void
  openClone: (node: ServerNodeView) => void
  start: (node: ServerNodeView) => Promise<void>
  stop: (node: ServerNodeView) => Promise<void>
  restart: (node: ServerNodeView) => Promise<void>
  remove: (node: ServerNodeView) => Promise<boolean>
  openDetailPage: (node: ServerNodeView, index: number) => void
}

/**
 * 取异常上的 HTTP 状态码。
 *
 * <p>5xx 时 {@code httpCrypto} 的响应拦截器会先弹「服务器错误」并把
 * {@code error.message} 清空（避免调用方再弹一次原始英文），于是这里的
 * {@code instanceof Error && e.message} 判定会落空。状态码要单独捞出来。</p>
 *
 * @param e 异常
 */
function httpStatusOf(e: unknown): number | undefined {
  if (!e || typeof e !== 'object') return undefined;
  const direct = (e as { status?: unknown }).status;
  if (typeof direct === 'number') return direct;
  const response = (e as { response?: { status?: unknown } }).response;
  return response && typeof response.status === 'number' ? response.status : undefined;
}

/**
 * 把任意异常压成一句可展示的短文本。
 *
 * <p>后端失败时抛出的是 {@code {code,msg}} 形态的对象而不是 Error，直接
 * {@code (e as Error).message} 会渲染出 {@code [object Object]}。</p>
 *
 * <p>兜底顺序是「原始 message → 后端 msg → 信封内 msg → HTTP 状态码 →
 * axios 错误码/name → 未知错误」。<b>关键在最后几档</b>：网络错误 / 超时 /
 * 5xx 被 {@code httpCrypto} 弹过 toast 后会把 {@code error.message} 显式置为
 * {@code undefined}，只留下 {@code error.code = ERR_NETWORK / ECONNABORTED} /
 * {@code error.name = CanceledError} 这类标记。旧实现不认这些标记，于是
 * 「服务列表加载失败：未知错误」——用户与排查者都看不出是断网、超时还是服务端挂了。
 * 这里把它们如实呈现，且只对真正无从判断的异常才落到「未知错误」。</p>
 *
 * @param e 异常
 */
export function reasonText(e: unknown): string {
  // 纯类名消息（如拦截器把 message 清空后剩下的 "AxiosError"）不是给用户看的文案，
  // 必须落到下面的状态码/错误码分支，否则横幅会直出英文异常类名。
  const bareClassName = (s: string) => /^[A-Z][A-Za-z]*Error$/.test(s.trim())
  if (e instanceof Error && e.message && !bareClassName(e.message)) return e.message
  if (e && typeof e === 'object') {
    const obj = e as Record<string, unknown>
    const msg = obj.msg
    if (typeof msg === 'string' && msg) return msg
    // 响应体信封里的 msg（拦截器 reject 的 AxiosError 上 response.data 仍带后端原文）
    const envelope = (obj.response as { data?: { msg?: unknown; message?: unknown } } | undefined)?.data
    const envelopeMsg = envelope?.msg ?? envelope?.message
    if (typeof envelopeMsg === 'string' && envelopeMsg && !bareClassName(envelopeMsg)) return envelopeMsg
  }
  // HTTP 状态码要排在泛化的 code/name 之前：5xx 的 AxiosError 同时带
  // status=500 与 code=ERR_BAD_RESPONSE，"HTTP 500（服务端错误）"比后者精确得多
  const status = httpStatusOf(e)
  if (status) {
    if (status === 404) return 'HTTP 404（接口不存在）'
    if (status === 401 || status === 403) return `HTTP ${status}（未登录或无权限）`
    if (status >= 500) return `HTTP ${status}（服务端错误）`
    return `HTTP ${status}`
  }
  // message 被清空但 code/name 还在：网络断开、超时、请求取消（无 status 的场景）
  if (e && typeof e === 'object') {
    const obj = e as Record<string, unknown>
    const code = obj.code
    const name = obj.name
    if (code === 'ERR_NETWORK') return '网络错误（无法连接服务端）'
    if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return '请求超时'
    if (typeof code === 'string' && code) return `请求失败（${code}）`
    if (typeof name === 'string' && name && name !== 'Error') return `请求失败（${name}）`
  }
  if (typeof e === 'string' && e && !bareClassName(e)) return e
  if (typeof e === 'string' && e) return '未知错误'
  if (e == null) return '未知错误'
  try {
    const text = String(e)
    return text && text !== '[object Object]' && !bareClassName(text) ? text : '未知错误'
  } catch {
    return '未知错误'
  }
}

/** 空摘要：首屏渲染前用它兜底，避免模板里到处写可选链 */
function emptySummary(): ServerNodeSummary {
  return { total: 0, running: 0, stopped: 0, error: 0, unknown: 0, plugins: 0, names: [] }
}

/**
 * 建立服务管理页的状态与动作。
 */
export function useServiceNodes(): ServiceNodesVm {
  const router = useRouter()

  const summary = ref<ServerNodeSummary>(emptySummary())
  const protocols = ref<ProtocolMeta[]>([])
  const filterTypes = ref<FilterTypeMeta[]>([])
  const loading = ref(false)
  const revision = ref(0)
  const actingId = ref<number | null>(null)

  const formVisible = ref(false)
  const editingNode = ref<ServerNodeView | null>(null)
  const templateSource = ref<ServerNodeView | null>(null)
  const batchBusy = ref(false)
  const templates = ref<ServerNodeTemplate[]>([])
  let templatesLoaded = false

  // 筛选条件持久化：刷新 / 切走再回来不丢（仅 localStorage 记忆，不同步 URL，
  // 避免与 ?roomId= 深链争抢 query）。模板仍按单个字段 v-model 读写，
  // 这里用可写 computed 做桥，写入落到持久化对象上由它统一落库。
  const { filters } = usePersistentFilters<ServiceFilters>({
    key: 'monitor.service-manage',
    defaults: { keyword: '', protocol: '', status: '', sort: 'name' },
  })
  const keyword = computed({
    get: () => filters.keyword,
    set: value => {
      filters.keyword = value
    },
  })
  const protocol = computed({
    get: () => filters.protocol,
    set: value => {
      filters.protocol = value
    },
  })
  const status = computed({
    get: () => filters.status,
    set: value => {
      filters.status = value
    },
  })
  const sort = computed({
    get: () => filters.sort,
    set: value => {
      filters.sort = value
    },
  })

  const notice = ref<MetaLoadNotice>({ show: false, tone: 'warning', text: '' })

  /**
   * 协议 / 插件元数据是否已经拿到。
   *
   * <p>这两份清单由后端启动时的内置项 + SPI 扫描结果决定，运行期不会变；
   * 全局 SSE 推送触发的重取只该刷节点状态与列表，把元数据每轮重拉一遍属于空跑。</p>
   */
  const metaLoaded = ref(false)

  /** 宿主注册的「重取列表首批」回调；启停 / 删除后同步刷新服务清单 */
  let rowRefresher: (() => void) | null = null

  const stats = computed<NodeStats>(() => ({
    total: summary.value.total,
    running: summary.value.running,
    stopped: summary.value.stopped,
    error: summary.value.error,
    unknown: summary.value.unknown,
    plugins: summary.value.plugins,
  }))

  const statusCounts = computed(() => ({
    all: summary.value.total,
    running: summary.value.running,
    stopped: summary.value.stopped,
    error: summary.value.error,
    unknown: summary.value.unknown,
  }))

  const protocolOptions = computed(() => buildProtocolOptions(protocols.value))

  const filtered = computed(
    () => Boolean(keyword.value.trim()) || Boolean(protocol.value) || Boolean(status.value),
  )

  const existingNames = computed(() =>
    summary.value.names.filter(name => name !== editingNode.value?.name),
  )

  /**
   * 清空全部条件。
   */
  function resetFilters(): void {
    keyword.value = ''
    protocol.value = ''
    status.value = ''
  }

  /**
   * 服务清单分页取数。
   *
   * <p>页面提供 {@code page / size} 与当前筛选条件，这里只做参数搬运；
   * 过滤与排序在后端完成，前端不再二次筛选（否则总数与行数会对不上）。</p>
   *
   * @param params 服务清单的分页与查询参数
   */
  async function loadPage(params: ServicePageQuery): Promise<{ records: ServerNodeView[]; total: number }> {
    const res = await pageServerNodes(params)
    return { records: res?.records ?? [], total: Number(res?.total ?? 0) }
  }

  /**
   * 重取摘要（与元数据）。
   *
   * @param silent 静默模式：全局 SSE 推送触发时用，不弹 toast（后端故障期间每次推送
   *               都弹一条会把界面糊满），也不点亮刷新按钮的转圈
   */
  async function refresh(silent = false): Promise<void> {
    if (!silent) loading.value = true
    try {
      // 元数据只在还没拿到时请求：SSE 推送 / 重连补拉都只刷摘要与列表
      const summaryPromise = serverNodeSummary()
      const protocolsPromise = metaLoaded.value ? Promise.resolve(protocols.value) : listProtocols()
      const filtersPromise = metaLoaded.value ? Promise.resolve(filterTypes.value) : listFilterTypes()
      const [summaryResult, protocolsResult, filtersResult] = await Promise.allSettled([
        summaryPromise,
        protocolsPromise,
        filtersPromise,
      ])

      if (summaryResult.status === 'fulfilled' && summaryResult.value) {
        summary.value = summaryResult.value
      }
      if (protocolsResult.status === 'fulfilled') protocols.value = protocolsResult.value ?? []
      if (filtersResult.status === 'fulfilled') filterTypes.value = filtersResult.value ?? []
      // 两份都拿到了才认「元数据已就绪」；缺一份下轮继续补，避免永久空下拉
      metaLoaded.value =
        protocolsResult.status === 'fulfilled' && filtersResult.status === 'fulfilled'

      notice.value = describeMetaLoad({
        nodesOk: summaryResult.status === 'fulfilled',
        protocolsOk: protocolsResult.status === 'fulfilled',
        filtersOk: filtersResult.status === 'fulfilled',
        nodesError: summaryResult.status === 'rejected' ? reasonText(summaryResult.reason) : undefined,
        protocolsError:
          protocolsResult.status === 'rejected' ? reasonText(protocolsResult.reason) : undefined,
        filtersError:
          filtersResult.status === 'rejected' ? reasonText(filtersResult.reason) : undefined,
      })

      if (summaryResult.status === 'rejected') {
        if (!silent) message.error(reasonText(summaryResult.reason))
        // 抛给调用方记一次失败；重连补拉会自愈，无需短轮询退避调度
      }
    } catch (e) {
      if (!silent) message.error(reasonText(e))
    } finally {
      if (!silent) loading.value = false
    }
    revision.value += 1
    // 清单和已打开的详情共用这一刷新入口。
    try {
      rowRefresher?.()
    } catch {
      // 清单还没挂载或正在销毁：下一轮刷新会补上，不打断摘要刷新
    }
  }

  /**
   * 执行一个针对单节点的动作：统一置 actingId、刷新、报错。
   *
   * @param node    目标节点
   * @param action  动作
   * @param success 成功文案
   */
  async function act(
    node: ServerNodeView,
    action: () => Promise<unknown>,
    success: string,
  ): Promise<void> {
    actingId.value = node.id
    try {
      await action()
      message.success(success)
      await refresh()
    } catch (e) {
      message.error(reasonText(e))
    } finally {
      actingId.value = null
    }
  }

  /**
   * 全局状态流句柄：整页唯一一条 POST SSE 长连接。
   *
   * <p>服务端在节点定义 / 运行态变化时推 changed，这里收到后静默重取；
   * 断线由客户端自动重连，重连后服务端状态指纹比对会补推一帧。<b>没有 setInterval、
   * 没有 visibilitychange 补拉、没有任何短轮询兜底</b>。</p>
   */
  let streamClient: SseClient | null = null
  /** onOpen 首次建连也会触发；首屏已在 onMounted 拉过，跳过这次避免两个相同请求 */
  let streamOpenedOnce = false

  onMounted(() => {
    void refresh()
    streamClient = subscribeServerStream({
      onChanged: () => void refresh(true),
      // 仅重连时静默补一次：断线窗口内可能漏掉状态变化，服务端指纹比对在「无变化」
      // 时不会补推，这里兜住重连后的数据一致性；首次建连跳过（首屏刚拉过）
      onOpen: () => {
        if (!streamOpenedOnce) {
          streamOpenedOnce = true
          return
        }
        void refresh(true)
      },
      // 连接出错交给客户端自动重连，页面不弹 toast、不回退到轮询
      onError: () => {},
    })
  })

  onUnmounted(() => {
    streamClient?.close()
    streamClient = null
    rowRefresher = null
  })

  /**
   * 批量启停/删除：去重后调用后端批量端点，单条失败不中断其余；
   * 部分失败时后端以 error 信封承载汇总，前端 API 层已还原为结果对象，这里只负责在途态、toast 与刷新。
   */
  async function batchAction(
    action: 'start' | 'stop' | 'delete',
    ids: number[],
  ): Promise<ServerNodeBatchResult | null> {
    const unique = [...new Set(ids.filter(id => Number.isFinite(id)))]
    if (!unique.length || batchBusy.value) return null
    batchBusy.value = true
    try {
      const run = action === 'start' ? batchStartServerNodes : action === 'stop' ? batchStopServerNodes : batchDeleteServerNodes
      const result = await run(unique)
      const label = action === 'start' ? '启动' : action === 'stop' ? '停止' : '删除'
      if (result.failed > 0) {
        const first = result.items.find(i => !i.ok)
        message.warning(`批量${label}完成：成功 ${result.succeeded} / 失败 ${result.failed}${first ? `；首条失败「${first.name || first.id}」${first.message}` : ''}`)
      } else {
        message.success(`批量${label}完成：成功 ${result.succeeded} / ${result.requested}`)
      }
      await refresh()
      return result
    } catch (e) {
      message.error(reasonText(e))
      return null
    } finally {
      batchBusy.value = false
    }
  }

  /** 拉取模板清单（后端预设请求体）；已拉过直接返回缓存，失败抛错由页面提示 */
  async function loadTemplates(): Promise<ServerNodeTemplate[]> {
    if (templatesLoaded) return templates.value
    const list = await listServerNodeTemplates()
    templates.value = list ?? []
    templatesLoaded = true
    return templates.value
  }

  /** 导出选中节点：调后端拿掩码后的便携包并触发浏览器下载 JSON 文件 */
  async function exportNodes(ids: number[]): Promise<boolean> {
    try {
      const bundle = await exportServerNodes([...new Set(ids)])
      const text = JSON.stringify(bundle, null, 2)
      const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `service-nodes-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      message.success(`已导出 ${bundle.nodes?.length ?? 0} 个节点（敏感配置已掩码）`)
      return true
    } catch (e) {
      message.error(reasonText(e))
      return false
    }
  }

  /**
   * 导入节点文件：只接受后端导出包形态（{version,nodes[]}），逐条建成停止态；
   * 同名按策略跳过或改名，敏感掩码值原样落库（导入后须人工核对凭据）。
   */
  async function importNodes(file: File, onConflict: 'skip' | 'rename'): Promise<ServerNodeImportResult> {
    const text = await file.text()
    let parsed: { version?: number; nodes?: ServerNodeRequest[] }
    try {
      parsed = JSON.parse(text) as { version?: number; nodes?: ServerNodeRequest[] }
    } catch {
      throw new Error('导入文件不是合法 JSON，请选择后端导出的节点包')
    }
    if (!parsed || !Array.isArray(parsed.nodes) || !parsed.nodes.length) {
      throw new Error('导入包缺少 nodes 数组或为空，请选择后端导出的节点包')
    }
    const result = await importServerNodes({ version: parsed.version ?? 1, nodes: parsed.nodes, onConflict })
    if (result.created > 0 || result.skipped > 0 || result.failed > 0) await refresh()
    return result
  }

  /**
   * 打开插件深度查看页。
   *
   * <p>node 型的深度页由插件自身 HTTP 服务托管（新窗口直开节点地址）；
   * route 型由宿主应用托管，先校验路由存在再跳，避免死链。</p>
   *
   * @param node  节点
   * @param index 过滤器下标
   */
  function openDetailPage(node: ServerNodeView, index: number): void {
    const filter = node.filters?.[index]
    if (!filter) return
    const meta = filterTypes.value.find(item => item.type === (filter.type || filter.name))
    const target = resolveFilterDetail(meta, filter, node)
    if (!target) {
      message.info('该插件未提供深度查看页')
      return
    }
    if (target.kind === 'unavailable') {
      message.info(target.reason)
      return
    }
    if (target.kind === 'node') {
      window.open(target.url, '_blank', 'noopener')
      return
    }
    if (!router.resolve(target.path).matched.length) {
      message.info(`当前应用未接入该插件的深度查看页（${target.path}）`)
      return
    }
    router.push(target.path)
  }

  /**
   * 交给模板的统一门面。
   *
   * <p>用 {@code reactive} 包一层而不是直接返回字面量：模板里访问 {@code vm.summary}
   * 才会拿到拆开的值，而不是一个 Ref 对象。类型仍按「值」声明（{@link ServiceNodesVm}），
   * 与运行时行为一致。</p>
   */
  const vm = reactive({
    summary,
    stats,
    statusCounts,
    protocols,
    filterTypes,
    protocolOptions,
    keyword,
    protocol,
    status,
    sort,
    filtered,
    resetFilters,
    loading,
    revision,
    actingId,
    notice,
    batchBusy,
    batchAction,
    templates,
    loadTemplates,
    openTemplate: (template: ServerNodeTemplate) => {
      const req = template.request
      editingNode.value = null
      templateSource.value = {
        id: 0,
        name: req.name || template.id,
        protocol: req.protocol || '',
        protocolDesc: template.description,
        engine: req.engine,
        host: req.host || '0.0.0.0',
        port: req.port ?? null,
        enabled: req.enabled ?? 0,
        remark: req.remark || '',
        config: { ...(req.config ?? {}) },
        filters: (req.filters ?? []).map(f => ({ ...f, params: { ...(f.params ?? {}) } })),
        status: 'STOPPED',
      } as ServerNodeView
      formVisible.value = true
    },
    exportNodes,
    importNodes,
    formVisible,
    editingNode,
    templateSource,
    existingNames,
    loadPage,
    refresh,
    setRowRefresher: (fn: (() => void) | null) => {
      rowRefresher = fn
    },
    openCreate: () => {
      editingNode.value = null
      templateSource.value = null
      formVisible.value = true
    },
    openEdit: (node: ServerNodeView) => {
      editingNode.value = node
      templateSource.value = null
      formVisible.value = true
    },
    /**
     * 克隆：复制全部字段，id 置零表示「尚未落库」。
     *
     * <p>名称后缀由表单抽屉统一追加（{@code ScServerFormDrawer} 的克隆分支），
     * 这里保持原名称：否则两处各拼一次 {@code -clone}，会得到
     * {@code xxx-clone-clone}。</p>
     *
     * @param node 源节点
     */
    openClone: (node: ServerNodeView) => {
      templateSource.value = null
      editingNode.value = {
        ...node,
        id: 0,
        status: 'STOPPED',
        error: undefined,
        serverUrl: undefined,
        enabled: node.enabled ?? 0,
      }
      formVisible.value = true
    },
    start: (node: ServerNodeView) => act(node, () => startServerNode(node.id), `服务「${node.name}」已启动`),
    stop: (node: ServerNodeView) => act(node, () => stopServerNode(node.id), `服务「${node.name}」已停止`),
    restart: (node: ServerNodeView) => act(node, () => restartServerNode(node.id), `服务「${node.name}」已重启`),
    /**
     * 删除节点。
     *
     * <p>用 confirmThen 而不是直接 await message.confirm：后者在「取消」时是
     * reject(false)，直接 await 会让取消变成一个未捕获的 rejection。</p>
     *
     * @param node 节点
     * @returns 是否确认且删除成功
     */
    remove: async (node: ServerNodeView) => {
      const confirmed = await confirmThen(
        message.confirm,
        `确认删除服务「${node.name}」？运行中的实例会先被停止。`,
        '删除服务',
      )
      if (!confirmed) return false
      actingId.value = node.id
      try {
        await deleteServerNode(node.id)
        message.success('已删除')
        await refresh()
        return true
      } catch (e) {
        message.error(reasonText(e))
        return false
      } finally {
        actingId.value = null
      }
    },
    openDetailPage,
  })

  return vm as unknown as ServiceNodesVm
}
