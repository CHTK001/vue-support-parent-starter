<script setup lang="ts">
import { message } from "@repo/core";
import { ref, reactive, watch, computed, nextTick, onBeforeUnmount } from 'vue'

import {
  Add24Regular, Link24Regular, Eye24Regular, EyeOff24Regular, Delete24Regular,
  Key24Regular, ChevronDown24Regular, CloudCheckmark24Regular,
  CloudArrowDown24Regular, Folder24Regular, Search24Regular, BranchFork24Regular,
  ArrowSync24Regular,
} from '@vicons/fluent'
import { useI18n } from 'vue-i18n'
import ReSelect from '@repo/ui/re-select'
import ReInputNumber from '@repo/ui/re-input-number'
import ReDialog from '@repo/ui/re-dialog'
import ProviderLogo from './ProviderLogo.vue'
import OnnxExternalDialog from './OnnxExternalDialog.vue'
import { apiService } from '../../services/ApiService'
import { adminApi } from '@/framework/context'
import { KEY_STRATEGIES, AUTH_SCHEMES, DEFAULT_AUTH_SCHEME, deriveAuthMode, isChannelProvider, isKeylessChannelProvider, isWebProviderId, CHANNEL_PROVIDER_IDS, WEB_CHAT_SCRIPT_CATALOG, PROVIDER_TEMPLATES } from './model.constants'
import { parseHeaders, validateHeadersText, resolveProviderBrand, headersToText } from './model.utils'
import { channelApi, modelApi, type ChannelSummary } from '@/services/javaApi'
import { ReRadioGroup, ReRadioButton, ReOption } from "@repo/ui/re-kit";
import ReButton from '@repo/ui/re-button'

const { t } = useI18n()

const emit = defineEmits<{ saved: []; back: []; goToChannelManagement: [] }>()

const dialogVisible = ref(false)
const isEditMode = ref(false)
const providerId = ref('')
const providerType = ref('')
/** 编辑态库里的原始平台标识：品牌推断后的 providerType 可能与库值不同，转内置时以它为准 */
const originalPlatform = ref('')
/** 用户是否显式改过平台标识（如把自定义供应商转内置）：只有这时编辑态才提交 platform */
const platformDirty = ref(false)
/** 余额口径请求序号：地址/代理快速变化时丢弃旧响应 */
let creditKindsSeq = 0
const testing = ref(false)
const testResult = ref<null | { success: boolean; message: string }>(null)
// 试拉模型预览：创建前用表单里的地址 / Key 真连一次上游，看能拉到哪些模型（不入库）
const previewLoading = ref(false)
const previewResult = ref<null | { ok: boolean; lines: string[] }>(null)

// API 地址 suffix 的「检测协议」：对同一地址按 4 种协议各发一次只读探测；
// 判定口径：只要不是 404 都算该协议形态被支持（405/401 等也显示可用）
const detectVisible = ref(false)
const detecting = ref(false)
// 探测请求序号：重开表单 / 换供应商时自增，迟到的旧结果据此丢弃
const detectSeq = ref(0)
// 上一轮探测用的地址：地址一改，结果就该作废
const detectUrl = ref('')
const detectRows = ref<{ protocol: string; label: string; icon: string; ok: boolean; message: string; url?: string }[]>([])
const detectFoot = ref('')
// 检测时顺带识别的中转网关（new-api / sub2api）：命中后余额会按对应口径自动查询
const detectGateway = ref<{ name: string; label: string; detail: string } | null>(null)
// 用户在检测结果里「点击采用」的协议：命中的行高亮，重开检测时清空
const appliedProtocol = ref('')
/**
 * 检测结果行状态，三档分开看：
 * <ul>
 *   <li>{@code ok} 任意非 404 响应（含 401/403/405/429/5xx）—— 端点存在、协议形态对；</li>
 *   <li>{@code na} 404 —— 该地址下没有此协议的模型列表端点，是正常结论，不是故障；</li>
 *   <li>{@code bad} 连不上 —— DNS/拒连/TLS/超时等网络异常，这才是真异常。</li>
 * </ul>
 */
function detectRowState(row: { ok: boolean; message: string }): 'ok' | 'na' | 'bad' {
  if (row.ok) {
    return 'ok'
  }
  return String(row.message || '').includes('404') ? 'na' : 'bad'
}
const DETECT_STATE_LABEL: Record<'ok' | 'na' | 'bad', string> = { ok: '可用', na: '不支持', bad: '连不上' }

/**
 * 余额查询类型规格（后端 GET /api/providers/credit-kinds 返回，单对象）。
 *
 * <p>查询类型**不可选择**：由后端按该供应商实际支持情况固定下发主类型，
 * 前端只做只读展示（主类型 + 有序回落链）。链为空时后端不下发主类型
 * （kind / label 为 null），前端降级提示「保存后确定」。</p>
 */
interface CreditKindSpec {
  /** 主类型（候选链首），链为空时为 null */
  kind: string | null
  /** 主类型展示文案，链为空时为 null */
  label: string | null
  /** 有序回落链（含主类型） */
  chain: string[]
  /** 链上各类型的展示文案 */
  chainLabels: string[]
  /** 厂商官方口径、类型固定（AK/SK 签名族等），前端据此保留「厂商官方」文案 */
  locked: boolean
  /** 是否支持「账号密码登录」截获令牌（true 时表单显示登录按钮与自动续期） */
  canLogin: boolean
  /** 分级：official / openai / uncovered / relay / manual / none */
  level: string
  /** 余额查询是否可直接复用渠道 API Key（true 时留空即继承 Key，无需另填） */
  keyReusable?: boolean
}

/** 空规格：接口不可用 / 链为空时的兜底，保证表单可填 */
const EMPTY_CREDIT_KIND_SPEC: CreditKindSpec = {
  kind: null,
  label: null,
  chain: [],
  chainLabels: [],
  locked: false,
  canLogin: false,
  level: 'none',
  keyReusable: false,
}
const creditKindSpec = ref<CreditKindSpec>({ ...EMPTY_CREDIT_KIND_SPEC })

/** 主类型展示文案（链为空时为空串，模板据此降级为「保存后确定」） */
const creditKindLabel = computed(() => creditKindSpec.value.label || '')
/** 回落链展示文案（过滤掉空项） */
const creditKindChainLabels = computed(() =>
  (creditKindSpec.value.chainLabels || []).filter(Boolean))
/** 是否支持账密登录（决定「门户登录」区块与自动续期的展示） */
const canLogin = computed(() => !!creditKindSpec.value.canLogin)
/** 余额是否可直接复用渠道 API Key（DeepSeek / Sub2Api 这类 key 直查上游） */
const creditKeyReusable = computed(() => !!creditKindSpec.value.keyReusable)
/** 主类型之后的回落链文案（不含主类型本身；无回落时为空数组） */
const creditKindFallbackLabels = computed(() => creditKindChainLabels.value.slice(1))
/** 候选链是否含「自定义」实现（决定自定义接口地址 / 字段映射的说明文案） */
const customAvailable = computed(() => (creditKindSpec.value.chain || []).includes('custom'))

/**
 * 自动识别出的中转网关内置平台 id。
 *
 * <p>余额候选链里出现 {@code new-api} / {@code sub2api}，说明后端已按站点指纹
 * 认出站点所属的开源网关；手动「检测协议」命中 gateway 时同样给出建议。
 * 用户可一键把自定义供应商转为对应内置平台，保存后平台标识、图标与余额口径统一。</p>
 */
const detectedGatewayTemplateId = computed(() => {
  const chain = creditKindSpec.value.chain || []
  if (chain.includes('sub2api') || detectGateway.value?.name === 'sub2api') return 'sub2api'
  if (chain.includes('new-api') || detectGateway.value?.name === 'new-api') return 'newapi'
  return ''
})

/** 识别出的内置平台展示名（与模板库一致） */
const detectedGatewayTemplateLabel = computed(() => {
  if (detectedGatewayTemplateId.value === 'sub2api') return 'Sub2API'
  if (detectedGatewayTemplateId.value === 'newapi') return 'New API'
  return ''
})

/** 当前真正生效的平台：编辑态看库里的原值，新建态看表单值 */
const currentPlatformForAdopt = computed(() => {
  const platform = isEditMode.value
    ? (originalPlatform.value || providerType.value)
    : (providerType.value || '')
  return String(platform || '').trim().toLowerCase()
})

/** 是否还可以转内置：已经是该内置平台时不再重复提示 */
const canAdoptGateway = computed(
  () => !!detectedGatewayTemplateId.value && currentPlatformForAdopt.value !== detectedGatewayTemplateId.value,
)

/**
 * 把当前自定义供应商切到识别出的内置平台。
 *
 * <p>只改平台标识，保留用户填写的地址 / Key / 协议 / 余额配置；保存后生效。
 * 不做静默转换：平台标识会影响图标、模板与后续能力判断，必须由用户确认。</p>
 */
const adoptGateway = () => {
  const templateId = detectedGatewayTemplateId.value
  if (!templateId) return
  providerType.value = templateId
  originalPlatform.value = templateId
  platformDirty.value = true
  selectedTemplate.value = null
  activeVariantId.value = ''
  void loadCreditKinds()
  message.success(`已切换为内置 ${detectedGatewayTemplateLabel.value}，保存后生效`)
}

/** 是否允许从内置平台改回自定义（内置主要是标识与口径统一，不是强制锁定） */
const canRevertGateway = computed(
  () => ['newapi', 'new-api', 'oneapi', 'one-api', 'sub2api', 'sub-api']
    .includes(currentPlatformForAdopt.value),
)

/** 改回自定义平台：保存后仍按站点指纹自动识别余额，不影响查询能力 */
const revertGateway = () => {
  providerType.value = 'custom'
  originalPlatform.value = 'custom'
  platformDirty.value = true
  selectedTemplate.value = null
  activeVariantId.value = ''
  void loadCreditKinds()
  message.info('已改回自定义平台，保存后生效')
}

/**
 * 自定义映射左侧的下拉项：后端组装余额读数需要的字段。
 * remain 排第一段算剩余，used 排第二段算已用，currency 只定币种不产出读数。
 */
const CREDIT_FIELDS = [
  { value: 'remain', label: '剩余余额' },
  { value: 'used', label: '已用余额' },
  { value: 'currency', label: '币种' },
]
const apiKeyList = ref<string[]>([])
const showKey = ref<Record<number, boolean>>({})
/** ChatGPT accessToken 输入框显隐 */
const showAccessToken = ref(false)
/** 余额密钥多行列表：与 API Key 同一套「每行一个 + 密码态」交互，保存时按换行拼成 extra.credit_key */
const creditKeyList = ref<string[]>([])
const showCreditKey = ref<Record<number, boolean>>({})
/** 余额密钥试查（「测试查询」按钮）：进行中标记 + 逐 Key 结果行（成功带读数、失败带原因） */
const creditTesting = ref(false)
const creditTestResult = ref<null | { ok: boolean; lines: string[] }>(null)
/** 第一个余额密钥输入框实例：详情页「去配置」直达余额区时聚焦它 */
const creditKeyFirstRef = ref<any>(null)
const setCreditKeyRef = (el: any, index: number) => {
  if (index === 0) creditKeyFirstRef.value = el
}
/** 「去配置」直达：余额区本就默认展开，把焦点落到第一个密钥输入框即可落地可填 */
const focusCreditKeyInput = () => {
  nextTick(() => creditKeyFirstRef.value?.focus?.())
}

/**
 * 余额密钥列表 → 落库文本（后端 splitCreditKeys 兼容换行 / 逗号 / 分号）。
 *
 * <p>必须从列表现算：`v-model="creditKeyList[i]"`、push、splice 都只改数组元素，
 * 不会替换 ref 本身，浅层 watch 收不到变化 —— 若保存时读 form.creditKey，
 * 新填 / 新加 / 删掉的余额密钥会被整体漏掉（表现为「填了余额密钥，保存后没了」）。</p>
 */
const creditKeysText = () =>
  creditKeyList.value.map((k) => k.trim()).filter(Boolean).join('\n')

/** 告警接收人取值 → 正整数用户 ID 数组（数组项或逗号 / 分号 / 空白分隔文本均可；非法项丢弃，保存前另有轻校验拦截） */
const parseWarnReceivers = (text: string | Array<string | number>) => {
  const raw = Array.isArray(text) ? text.join(',') : String(text || '')
  return raw.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean)
    .map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0)
}

/** 多选框归一：把粘贴 / 手输的「1,2 3；4」拆成单值并去重，避免整串留在校验黑名单 */
const normalizeReceivers = (vals: Array<string | number> | string) => {
  const raw = Array.isArray(vals) ? vals.join(',') : String(vals || '')
  return [...new Set(raw.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean))]
}

/** 接收人候选行（后端从 ai 会话表按最近活跃取，/credit/receiver-candidates） */
interface ReceiverCandidate {
  user_id: string
  last_active_at?: number | null
}

/** 远程搜索到的候选；搜索失败 / 未搜索时为空，下拉退化为只显示已选值 */
const receiverCandidates = ref<ReceiverCandidate[]>([])
const receiverLoading = ref(false)

/** 候选的辅助说明：最近活跃时间（算不出就不显示） */
const receiverHint = (c: ReceiverCandidate) => {
  const ms = Number(c.last_active_at)
  if (!Number.isFinite(ms) || !ms) return ''
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `最近活跃 ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 下拉选项 = 搜索结果 ∪ 已选值：已选值始终可见，远程结果没含它时标签也不会退化成裸 ID */
const receiverOptionItems = computed(() => {
  const items: Array<{ value: string; label: string; hint: string }> = []
  const seen = new Set<string>()
  const push = (id: string, hint: string) => {
    const key = String(id).trim()
    if (!key || seen.has(key)) return
    seen.add(key)
    items.push({ value: key, label: key, hint })
  }
  for (const c of receiverCandidates.value) push(c.user_id, receiverHint(c))
  for (const v of form.creditWarnReceivers) push(String(v), '已选')
  return items
})

/** 远程搜索接收人候选：失败静默（手输 ID 兜底仍可用，不打断表单） */
const searchReceiverCandidates = async (keyword: string) => {
  receiverLoading.value = true
  try {
    const res: any = await adminApi.get(`/api/providers/credit/receiver-candidates?keyword=${encodeURIComponent(String(keyword || '').trim())}`)
    const data = res?.data ?? res
    receiverCandidates.value = Array.isArray(data) ? (data as ReceiverCandidate[]) : []
  } catch {
    receiverCandidates.value = []
  } finally {
    receiverLoading.value = false
  }
}

/**
 * 自定义余额映射的编辑行：左侧后端字段下拉，右侧 JSONPath / XPath 表达式。
 * 保存时写进 extra.credit_mapping，后端 custom 实现逐字段取数。
 */
interface CreditMappingRow {
  /** 后端字段：remain（剩余）/ used（已用）/ currency（币种） */
  field: string
  /** 取值表达式：$.data.balance 或 //balance/text() */
  expression: string
}

/** 映射编辑行：默认给「剩余 + 已用」两行，够覆盖最常见口径 */
const creditMappingRows = ref<CreditMappingRow[]>([
  { field: 'remain', expression: '' },
  { field: 'used', expression: '' },
])

/** 新增一条空映射行 */
const addCreditMappingRow = () => creditMappingRows.value.push({ field: 'remain', expression: '' })

/** 删除一条映射行（至少保留一行输入位） */
const removeCreditMappingRow = (index: number) => {
  if (creditMappingRows.value.length > 1) {
    creditMappingRows.value.splice(index, 1)
    return
  }
  creditMappingRows.value[0] = { field: 'remain', expression: '' }
}

/**
 * 旧版整条表达式 → 映射行（兼容历史 extra.credit_expression）。
 * 旧口径是「分号分隔，前一段剩余、后一段已用」，$ 开头是美元前缀不是路径符，
 * 这里去掉币种前缀、补成 JSONPath 形态展示。
 */
const rowsFromLegacyExpression = (text: string): CreditMappingRow[] => {
  const segments = String(text || '').split(';').map((s) => s.trim()).filter(Boolean)
  if (!segments.length) return []
  const toPath = (segment: string) => {
    const body = /^[¥￥$€£]/.test(segment) ? segment.slice(1).trim() : segment
    return body.startsWith('$') ? body : `$.${body}`
  }
  const rows: CreditMappingRow[] = []
  if (segments[0]) rows.push({ field: 'remain', expression: toPath(segments[0]) })
  if (segments[1]) rows.push({ field: 'used', expression: toPath(segments[1]) })
  return rows.length ? rows : [{ field: 'remain', expression: '' }]
}

/** 本地推理提供商（ONNX）：apikey 语义是本地模型路径，而非远程密钥 */
const isLocalProvider = computed(() => (providerType.value || '').toLowerCase().includes('onnx'))
/** Web 浏览器推理提供商：没有上游地址与 Key，模型脚本由前端动态加载、浏览器里推理 */
const isWebProvider = computed(() => isWebProviderId(providerType.value))
/** ChatGPT / Codex 账号渠道：凭据是 access_token，协议固定 Responses */
const isChatGptProvider = computed(() => (providerType.value || '').toLowerCase() === 'chatgpt')
/** Web 内置脚本目录（与模型表单 js_path 下拉同源），在编辑页「Web 推理脚本」分区展示 */
const webScriptCatalog = WEB_CHAT_SCRIPT_CATALOG.filter((s) => s.source === 'builtin')
/** 本地模型路径（仅本地提供商使用，最终写入 apiKey 字段） */
const localModelPath = ref('')
/** ONNX 真实模型根目录（后端 /providers 回传的 model_root，绝对路径；只读展示） */
const providerModelRoot = ref('')
/** 绑定外部模型目录弹窗（ONNX 专属：本地目录只能在这里登记） */
const externalVisible = ref(false)

const form = reactive({
  name: '',
  logo: '',
  protocol: 'openai',
  apiUrl: '',
  apiKey: '',
  proxyUrl: '',
  loadStrategy: 'failover',
  autoSwitchOnRateLimit: true,
  customHeaders: '',
  existingKeyCount: 0,
  existingKeyMask: '',
  // ChatGPT / Codex 账号 token：与 API Key 分开录入，落库 credentials.access_token
  accessToken: '',
  existingAccessTokenMask: '',
  hasExistingAccessToken: false,
  // 认证方式：UI 值（见 AUTH_SCHEMES），落库时拆成 auth_scheme + extra.auth_header/auth_prefix
  authMode: DEFAULT_AUTH_SCHEME,
  authHeader: 'api-key',
  authPrefix: '',
  // 推理设备（仅本地 ONNX 提供商）：auto / cpu / gpu，落库到 extra.device；云端提供商不涉及
  device: 'auto',
  // 多协议端点（extra.endpoints）：按模型协议覆盖上游地址，留空跟随 apiUrl
  endpoints: { openai: '', 'openai-response': '', anthropic: '' } as Record<string, string>,
  // 额外请求体（extra.extra_body，JSON 文本）：整段并入出站请求
  extraBodyText: '',
  // 透传头（extra.passthrough_request_headers / passthrough_response_headers，逗号分隔）
  passthroughReq: '',
  passthroughResp: '',
  // 用量/指标接口（extra.metrics_url）：拉价格、延迟等指标数据的端点
  metricsUrl: '',
  // 余额查询口径：查询类型**不可选择**，由后端按供应商实际支持情况固定下发
  // （GET /api/providers/credit-kinds 返回主类型 + 有序回落链，见 creditKindSpec，
  // 表单只做只读展示，也没有对应的 form 字段）。这里只有「自定义取数」需要的
  // 参数：credit_url / credit_mapping / credit_ua / credit_headers /
  // credit_access_key / credit_secret_key；余额密钥不放在 form 里，
  // 独立维护 creditKeyList，保存时现算（见 creditKeysText）。
  // 保存一律不写 extra.credit_kind（含历史值清理），运行时永远走后端自动
  // 候选链，显式类型会顶掉回落链。
  creditUrl: '',
  // 余额查询透传：User-Agent 覆盖与额外请求头（"名称: 值" 每行一个）
  creditUa: '',
  creditHeadersText: '',
  // AK/SK 签名类余额接口（如阿里云百炼走阿里云 BSS 账户余额）的访问密钥，
  // 落 extra.credit_access_key / extra.credit_secret_key；Bearer 类余额接口不读这两个字段
  creditAccessKey: '',
  creditSecretKey: '',
  // 余额低量告警（extra.credit_warn_threshold / credit_warn_receivers）：
  // 实时查到余额 ≤ 阈值时给接收人（用户 ID 列表）推站内消息；都空 = 不告警
  creditWarnThreshold: '',
  creditWarnReceivers: [] as string[],
  // 余额令牌自动续期（extra.credit_renew_enabled / credit_renew_ahead_minutes
  // / credit_renew_interval_minutes）：账密登录且平台支持时，到期前自动回访续期。
  // 开关缺省开——落库时「关」才写 false，「开」删键走后端默认；两个分钟数
  // null = 未配置（走后端缺省 30 / 720 分钟）
  creditRenewEnabled: true,
  creditRenewAhead: null as number | null,
  creditRenewInterval: null as number | null,
  // 供应商级限流（extra.max_concurrency / max_accounts / requests_per_minute），null = 不限制
  maxConcurrency: null as number | null,
  maxAccounts: null as number | null,
  rpm: null as number | null,
  // 按成员（Key）的 AND 限制：索引 → {concurrency, balance, token, weight}；
  // 落库在 extra.member_limits（按 Key 尾 4 位），空值表示该项不限
  memberLimits: {} as Record<number, { concurrency: any; balance: any; token: any; weight: any }>,
})

/**
 * 余额查询可选的 User-Agent 样本。
 *
 * <p>部分上游的余额接口按 UA 判断请求方是不是浏览器 / 官方客户端，默认的编程库 UA
 * 会被直接 403。这里存一组常见浏览器的完整 UA：点输入框右侧的刷新图标就随机填一个，
 * 不必让用户自己去复制。</p>
 */
const CREDIT_UA_SAMPLES: string[] = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36 Edg/138.0.0.0',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
]

/**
 * 随机填入一个余额查询 User-Agent。
 *
 * <p>避免连续两次抽到同一串（当前已有值会被排除），并去掉与已有值重复的样本。</p>
 */
const randomCreditUa = () => {
  const current = form.creditUa.trim()
  const pool = CREDIT_UA_SAMPLES.filter((ua) => ua !== current)
  const list = pool.length ? pool : CREDIT_UA_SAMPLES
  form.creditUa = list[Math.floor(Math.random() * list.length)]
}

/** 编辑态下保留的原始 extra，保存时合并回去，避免覆盖掉本表单不管理的键 */
const origExtra = ref<Record<string, any>>({})

const selectedTemplate = ref<any>(null)

/** 腾讯 TokenHub 模板（混元官方 API 已废弃，腾讯统一走 TokenHub 国内/国际双站点） */
const TENCENT_TOKENHUB_TEMPLATE = PROVIDER_TEMPLATES.find((t) => t.id === 'tencent-tokenhub')

/** 腾讯 TokenHub 家族：含旧混元入口（tencent / hunyuan），都按 TokenHub 双站点口径展示 */
const isTencentTokenhubFamily = computed(() => {
  const ids = [String(providerType.value || '').toLowerCase(), String(selectedTemplate.value?.id || '').toLowerCase()]
  return ids.some((id) => id === 'tencent-tokenhub' || id === 'tencent' || id === 'hunyuan')
})

/** 模板端点变体（同一家厂商的不同 baseUrl，如火山方舟标准端点与 Coding Plan 端点）。
 *  编辑已有渠道时没有模板上下文：腾讯 TokenHub 家族按 platform 从模板库补齐双站点变体。 */
const templateVariants = computed<any[]>(() => {
  const fromTemplate = (selectedTemplate.value?.variants || []) as any[]
  if (fromTemplate.length) return fromTemplate
  return isTencentTokenhubFamily.value ? ((TENCENT_TOKENHUB_TEMPLATE?.variants || []) as any[]) : []
})

/** 当前选中的端点变体 id（空串 = 模板默认端点） */
const activeVariantId = ref('')

/**
 * 切换端点变体：回填该变体的默认地址（用户仍可手改）。
 *
 * @param variant 变体；null 表示回到模板默认端点
 */
const selectVariant = (variant: any) => {
  if (!variant) {
    activeVariantId.value = ''
    // 编辑已有渠道时没有模板上下文：腾讯 TokenHub 家族回退到模板库的国内站默认端点
    form.apiUrl = selectedTemplate.value?.defaultApiUrl || selectedTemplate.value?.defaultUrl
      || (isTencentTokenhubFamily.value ? TENCENT_TOKENHUB_TEMPLATE?.defaultApiUrl : '') || ''
    return
  }
  activeVariantId.value = String(variant.id || '')
  if (variant.defaultApiUrl) {
    form.apiUrl = variant.defaultApiUrl
  }
}

/** 当前认证方式对应的落库三元组 */
const resolvedAuth = computed(() => {
  const opt = AUTH_SCHEMES.find((s) => s.value === form.authMode) || AUTH_SCHEMES[0]
  // 「自定义请求头」用表单里手填的头名与前缀，其余方式用选项自带的固定值
  if (form.authMode === 'custom') {
    return { authScheme: opt.authScheme, authHeader: form.authHeader.trim(), authPrefix: form.authPrefix }
  }
  return { authScheme: opt.authScheme, authHeader: opt.authHeader, authPrefix: opt.authPrefix }
})

/** 当前选项的说明文案，用于表单下方提示 */
const authHint = computed(
  () => (AUTH_SCHEMES.find((s) => s.value === form.authMode) || AUTH_SCHEMES[0]).description,
)

// ---------- 账号渠道识别 ----------

/**
 * 是否为账号渠道类 provider（平台 ∈ CHANNEL_PROVIDER_IDS 或 auth_scheme === 'oauth'）。
 * 渠道 provider 不走 API Key 输入，改走渠道管理页的账号绑定；表单内只读回显 + 跳转入口。
 */
const isChannelProviderFlag = ref(false)

/** 当前渠道已绑定的账号列表（编辑态回显用，从 channelApi.list() 拉取） */
const channelConnections = ref<ChannelSummary[]>([])

/** 拉取渠道账号列表（编辑态打开时调用；失败不影响表单） */
async function loadChannelConnections(channelId: string) {
  try {
    const res = await channelApi.list()
    const data = (res as any)?.data ?? res
    const all: ChannelSummary[] = Array.isArray(data) ? data : []
    const hit = all.find((c) => c.channel === channelId)
    channelConnections.value = hit ? [hit] : []
  } catch {
    channelConnections.value = []
  }
}

/** 渠道 provider 对应的 channel 标识（platform 值） */
const channelProviderId = computed(() => {
  const brand = String(providerType.value || '').toLowerCase()
  return CHANNEL_PROVIDER_IDS.has(brand) ? brand : ''
})

/** 余额密钥条数：多行列表里的非空行数（与后端 splitCreditKeys 的多账号口径一致），摘要里显示「余额密钥×N」 */
const creditKeyCount = computed(() => creditKeyList.value.map((s) => s.trim()).filter(Boolean).length)

/** 高级设置折叠时的摘要：不用展开也知道配了什么，避免「看着空白其实配了一堆」 */
const advancedSummary = computed(() => {
  const parts: string[] = []
  const headerCount = splitList(form.customHeaders).length
  if (headerCount) parts.push(`请求头 ${headerCount}`)
  const endpointCount = ['openai', 'openai-response', 'anthropic'].filter((k) => (form.endpoints[k] || '').trim()).length
  if (endpointCount) parts.push(`端点 ${endpointCount}`)
  if (form.extraBodyText.trim()) parts.push('附加请求体')
  if (splitList(form.passthroughResp).length) parts.push('透传响应头')
  if (splitList(form.passthroughReq).length) parts.push('透传请求头')
  if (form.metricsUrl.trim()) parts.push('用量接口')
  if (creditKindSpec.value.locked) parts.push('余额 官方')
  else if (creditKindLabel.value) parts.push(`余额 ${creditKindLabel.value}`)
  if (creditKeyCount.value === 1) parts.push('余额密钥')
  else if (creditKeyCount.value > 1) parts.push(`余额密钥×${creditKeyCount.value}`)
  if (proxyMode.value === 'custom') parts.push('自定义代理')
  if (form.maxConcurrency) parts.push(`并发 ${form.maxConcurrency}`)
  if (form.maxAccounts) parts.push(`账号 ${form.maxAccounts}`)
  if (form.rpm) parts.push(`${form.rpm}/分`)
  return parts
})

/** 额外请求体：空返回 null；非法 JSON 也返回 null（保存前单独拦并提示） */
function parseExtraBody(): Record<string, any> | null {
  const text = form.extraBodyText.trim()
  if (!text) return null
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** 逗号 / 换行分隔的名单 */
function splitList(text: string): string[] {
  return String(text || '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean)
}

/** 名单回显成一行文本 */
function listToText(value: any): string {
  if (Array.isArray(value)) return value.filter(Boolean).join(', ')
  return typeof value === 'string' ? value : ''
}

/** 正整数或 null（0 / 空 / 非法都按「不限制」） */
function numOrNull(value: any): number | null {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : null
}

/**
 * 组装供应商扩展配置。
 *
 * 自定义请求头的键名必须是 {@code custom_headers}：后端
 * ModelClientResolver / AiChatFacadeServiceImpl / AiBotChatService / SysAiAgentServiceImpl
 * 四处都只读这个键，历史上前端写的是 headers，导致请求头被静默丢弃。
 */
const buildExtra = () => {
  const auth = resolvedAuth.value
  const extra: Record<string, any> = {
    ...origExtra.value,
    load_strategy: form.loadStrategy,
    auto_switch_on_rate_limit: form.autoSwitchOnRateLimit,
    custom_headers: parseHeaders(form.customHeaders),
  }
  // 按成员（Key）的 AND 限制：按 Key 尾 4 位落 extra.member_limits；全空则删键
  const memberLimits: Record<string, any> = {}
  apiKeyList.value.forEach((key, idx) => {
    const tail = String(key || '').trim().slice(-4)
    if (!tail) return
    const limits = form.memberLimits[idx] || {}
    const entry: Record<string, any> = {}
    if (limits.concurrency !== '' && limits.concurrency != null) entry.concurrency = Number(limits.concurrency)
    if (limits.balance !== '' && limits.balance != null) entry.balance_limit = Number(limits.balance)
    if (limits.token !== '' && limits.token != null) entry.token_limit = Number(limits.token)
    if (limits.weight !== '' && limits.weight != null) entry.weight = Number(limits.weight)
    if (Object.keys(entry).length) memberLimits[tail] = entry
  })
  if (Object.keys(memberLimits).length) extra.member_limits = memberLimits
  else delete extra.member_limits
  // 多协议端点：只落有值的协议，空值删键（避免把历史端点留成脏数据）
  const endpoints: Record<string, string> = {}
  for (const key of ['openai', 'openai-response', 'anthropic']) {
    const url = (form.endpoints[key] || '').trim()
    if (url) endpoints[key] = url
  }
  if (Object.keys(endpoints).length) extra.endpoints = endpoints
  else delete extra.endpoints
  // 额外请求体：合法 JSON 对象才落库（保存前已校验）
  const extraBody = parseExtraBody()
  if (extraBody) extra.extra_body = extraBody
  else delete extra.extra_body
  // 用量/指标接口：空则删键（后端 metrics_url 为空表示该供应商不支持指标拉取）
  const metricsUrl = form.metricsUrl.trim()
  if (metricsUrl) extra.metrics_url = metricsUrl
  else delete extra.metrics_url
  // 余额查询类型：**保存一律不写 extra.credit_kind**。类型由后端按供应商实际
  // 支持情况固定下发（见 creditKindSpec），运行时走后端自动候选链（登记表 /
  // 站点指纹 / 通用探测），链内自带有序回落。任何显式值（custom / host /
  // account-login …）都会把 candidateKinds 收窄成单值、顶掉回落链，历史残留
  // 的 credit_kind 也在保存时一并清除。
  delete extra.credit_kind
  // 余额专用密钥：Moss 这类「查询令牌 ≠ 渠道 Key」的上游用它。
  // 清空时必须落空串而不是删键：删键与「历史数据未配置」无法区分，
  // 后端会把渠道 API Key 再次回填成余额密钥，导致「删了又回来」。
  // 账密登录例外：密钥由「登录」按钮截获回填，表单留空时保留库里的令牌，
  // 避免一次保存把刚回填的令牌抹成空串（「不再查询」）
  const creditKeysValue = creditKeysText()
  if (creditKeyReusable.value && !creditKeysValue) {
    // key 直查上游（DeepSeek / Sub2Api）：留空交给后端继承渠道 API Key；
    // 若已有登录回填的令牌则保留，避免一次保存把刚截获的会话抹掉
    const inherited = String(origExtra.value.credit_key || '').trim()
    if (inherited) extra.credit_key = inherited
    else delete extra.credit_key
  } else {
    extra.credit_key = canLogin.value
      ? (creditKeysValue || String(origExtra.value.credit_key || ''))
      : creditKeysValue
  }
  // 账密登录：账号密码不落库（只出现在弹出的登录窗口里），历史残留的键一并清掉
  delete extra.credit_username
  delete extra.credit_password
  // AK/SK 签名类余额接口的访问密钥（如阿里云百炼查 BSS 账户余额）；空则删键
  const creditAccessKey = form.creditAccessKey.trim()
  if (creditAccessKey) extra.credit_access_key = creditAccessKey
  else delete extra.credit_access_key
  const creditSecretKey = form.creditSecretKey.trim()
  if (creditSecretKey) extra.credit_secret_key = creditSecretKey
  else delete extra.credit_secret_key
  // 余额低量告警：阈值（数字）+ 接收人（正整数用户 ID 数组）；任一缺省删键（不告警）
  const warnThreshold = Number(form.creditWarnThreshold)
  if (form.creditWarnThreshold !== '' && form.creditWarnThreshold != null && Number.isFinite(warnThreshold)) {
    extra.credit_warn_threshold = warnThreshold
  } else {
    delete extra.credit_warn_threshold
  }
  const warnReceivers = parseWarnReceivers(form.creditWarnReceivers)
  if (warnReceivers.length) extra.credit_warn_receivers = warnReceivers
  else delete extra.credit_warn_receivers
  // 余额令牌自动续期：仅账密登录口径参与；开关「关」落 false，「开」删键走后端默认。
  // 提前量 / 保活周期仅在填写正数时落库，否则删键走后端缺省（30 / 720 分钟）
  if (canLogin.value && !form.creditRenewEnabled) extra.credit_renew_enabled = false
  else delete extra.credit_renew_enabled
  const renewAhead = Number(form.creditRenewAhead)
  if (form.creditRenewAhead != null && Number.isFinite(renewAhead) && renewAhead > 0) {
    extra.credit_renew_ahead_minutes = Math.round(renewAhead)
  } else {
    delete extra.credit_renew_ahead_minutes
  }
  const renewInterval = Number(form.creditRenewInterval)
  if (form.creditRenewInterval != null && Number.isFinite(renewInterval) && renewInterval > 0) {
    extra.credit_renew_interval_minutes = Math.round(renewInterval)
  } else {
    delete extra.credit_renew_interval_minutes
  }
  // 字段映射：账密登录口径下保留配置（无 SPI 上游靠它 + credit_url 查询），空行丢弃
  const creditMapping = creditMappingRows.value
    .map((r) => ({ field: r.field, expression: r.expression.trim() }))
    .filter((r) => r.expression)
  if (creditMapping.length) extra.credit_mapping = creditMapping
  else delete extra.credit_mapping
  // 余额接口地址：账密登录口径下支持覆盖（登记表没收录的上游必须显式配置）
  const creditUrl = form.creditUrl.trim()
  if (creditUrl) extra.credit_url = creditUrl
  else delete extra.credit_url
  // 余额查询 UA / 自定义请求头：透传给余额接口（空则删键，走后端默认值）
  const creditUa = form.creditUa.trim()
  if (creditUa) extra.credit_ua = creditUa
  else delete extra.credit_ua
  const creditHeaders = parseHeaders(form.creditHeadersText)
  if (Object.keys(creditHeaders).length) extra.credit_headers = creditHeaders
  else delete extra.credit_headers
  // 字段映射已接管取数：配了映射就清掉旧版整条表达式，避免两套口径并存
  if (creditMapping.length) delete extra.credit_expression
  // 透传头：逗号/换行分隔，数组落库
  for (const [field, key] of [['passthroughReq', 'passthrough_request_headers'],
    ['passthroughResp', 'passthrough_response_headers']] as const) {
    const list = splitList(form[field])
    if (list.length) extra[key] = list
    else delete extra[key]
  }
  // 供应商级限流：null / 0 一律删键（不限制就是不写配置）
  for (const [field, key] of [['maxConcurrency', 'max_concurrency'],
    ['maxAccounts', 'max_accounts'], ['rpm', 'requests_per_minute']] as const) {
    const value = form[field]
    if (value != null && value > 0) extra[key] = value
    else delete extra[key]
  }
  // 推理设备仅本地 ONNX 有意义：auto 视为默认不落库，避免把 auto 写进 extra
  if (isLocalProvider.value && form.device && form.device !== 'auto') extra.device = form.device
  else delete extra.device
  // 空值一律删除，避免把 auth_header='' 这种「覆盖成空头名」的脏数据写进库
  if (auth.authHeader) extra.auth_header = auth.authHeader
  else delete extra.auth_header
  if (auth.authPrefix) extra.auth_prefix = auth.authPrefix
  else delete extra.auth_prefix
  // extra.routes 不再由本表单维护：免费渠道的模型清单来自渠道管理动态合并的
  // 路由（mergedRoutes），静态 routes 由后端作为兜底读取，这里随 origExtra 原样保留，
  // 避免「打开表单点一次保存」就把库里已有的静态路由覆盖或删掉。
  return extra
}

watch(apiKeyList, (list) => {
  form.apiKey = list.filter(k => k.trim()).join(',')
  // 每个 Key 行都要有可绑定的限制对象，避免模板 v-model 读到 undefined
  list.forEach((_, index) => {
    if (!form.memberLimits[index]) {
      form.memberLimits[index] = { concurrency: '', balance: '', token: '', weight: '' }
    }
  })
}, { immediate: true })

/** 当前供应商是否是免费渠道：模型清单来自渠道管理，按所选模型自动切上游 */
const isFreeChannelProvider = computed(() => {
  const brand = String(providerType.value || '').toLowerCase()
  return brand === 'free-channel' || brand === 'free'
})

/** 当前供应商是否是路由组：没有真实上游地址与凭证，成员来自模型库，策略在组内维护 */
const isRouterGroupProvider = computed(() => String(providerType.value || '').toLowerCase() === 'router-group')

/**
 * 当前供应商是否是免登录内置对话渠道（DuckDuckGo 等）。
 *
 * <p>这类渠道没有上游地址与 Key：模型目录由后端 ChatClient 扩展提供，
 * 因此表单既不校验地址，也不采集 Key。</p>
 */
const isKeylessChannelProviderFlag = computed(() => isKeylessChannelProvider({ platform: providerType.value }))

/**
 * 余额接口需要 AK/SK 签名的供应商文案；无需签名时为 null。
 *
 * <p>与后端登记表 provider-credit-endpoints.json 的 signType 口径对齐：只有
 * 阿里云 BSS（百炼 / DashScope / 通义，别名挂在 aliyun-bss 上）、火山引擎 Billing
 * （volc-billing）、百度智能云财务（baidu-bce）、七牛云（qiniu）四族走账户级
 * AK/SK 签名余额接口；商汤（SenseNova）等其他厂商没有签名余额接口，不显示
 * 该输入行，避免误导用户以为要填阿里云的密钥。</p>
 */
const creditAkSk = computed(() => {
  const brand = String(providerType.value || '').trim().toLowerCase()
  // 平台名认不出时，阿里云再按上游域名兜底（与后端 isAliyunBailianProvider 的域名判断一致）
  let host = ''
  try {
    host = new URL(form.apiUrl).hostname.toLowerCase()
  } catch {
    host = ''
  }
  if (/^(aliyun-bss|aliyun-bailian|dashscope|bailian|qwen|tongyi|aliyun)$/.test(brand)
    || host.endsWith('aliyuncs.com')) {
    return {
      akPlaceholder: '阿里云 RAM AccessKey ID（仅签名类余额接口需要）',
      skPlaceholder: '阿里云 RAM AccessKey Secret（仅签名类余额接口需要）',
      note: '阿里云百炼（DashScope）的 sk- Key 没有厂商余额接口，查余额走阿里云 BSS 账户余额：需填一对有「费用中心只读」权限的阿里云 RAM AccessKey。',
    }
  }
  // 平台名与后端 creditBrand 的别名口径一致：doubao / ark / volcengine / volcengine-coding-plan
  // 都归到 volc-billing（模型域名 ark.cn-beijing.volces.com，计费走 Billing 签名接口）
  if (/^(volc-billing|volcengine|doubao|ark|volcengine-coding-plan)$/.test(brand)) {
    return {
      akPlaceholder: '火山引擎 AccessKey ID（签名类余额接口需要）',
      skPlaceholder: '火山引擎 SecretAccessKey（签名类余额接口需要）',
      note: '火山引擎账户余额走 Billing 签名接口：需填一对有计费只读权限的火山引擎 AK/SK。',
    }
  }
  if (brand === 'baidu-bce') {
    return {
      akPlaceholder: '百度智能云 AccessKey ID（签名类余额接口需要）',
      skPlaceholder: '百度智能云 SecretAccessKey（签名类余额接口需要）',
      note: '百度智能云现金余额走财务签名接口：需填一对有财务只读权限的百度智能云 AK/SK。',
    }
  }
  if (brand === 'qiniu') {
    return {
      akPlaceholder: '七牛云 AccessKey（签名类余额接口需要）',
      skPlaceholder: '七牛云 SecretKey（签名类余额接口需要）',
      note: '七牛云账户余额走财务签名接口：需填一对七牛云 AK/SK。',
    }
  }
  return null
})

/**
 * 余额查询类型是否为「厂商官方固定口径」：以后端 credit-kinds 接口下发的
 * locked 标记为准（AK/SK 签名族等）；本地再叠加 AK/SK 已填的兜底——新建行
 * 接口异常时仍能按实际填写正确展示。表单不出「查询类型」下拉，只提供专门
 * 参数（AK/SK）；落库不写 extra.credit_kind，运行时由后端自动候选链决定
 * 读数口径（如火山 = 订阅聚合 volc-plan 失败回落纯余额 host），显式类型
 * 会顶掉回落链。
 */
const creditKindLocked = computed(() => !!creditKindSpec.value.locked || !!creditAkSk.value)

/**
 * 拉取当前供应商的余额查询类型规格（后端已实现口径）。
 *
 * <p>已保存的行按 provider_id 查；新建 / 模板行按平台 + 上游地址查（后端据此
 * 判断登记表与站点指纹，不发起真实余额查询）。查询类型**不可选择**，后端
 * 返回单对象（主类型 + 有序回落链），前端只做只读展示；接口异常时静默回落
 * 空规格（模板降级为「保存后确定」），不阻塞表单填写。</p>
 */
const loadCreditKinds = async () => {
  const seq = ++creditKindsSeq
  try {
    const params = new URLSearchParams()
    if (providerId.value) params.set('provider_id', providerId.value)
    else {
      if (form.apiUrl.trim()) params.set('base_url', form.apiUrl.trim())
      params.set('platform', providerType.value || 'custom')
      // 自建网关的指纹探测也要走表单代理：只给地址不给代理时，需要代理的站点会识别失败
      if (form.proxyUrl.trim()) params.set('proxy', form.proxyUrl.trim())
    }
    const res: any = await adminApi.get(`/api/providers/credit-kinds?${params.toString()}`)
    // 地址/代理快速变化、切换供应商时，旧请求的迟到结果不能覆盖新口径
    if (seq !== creditKindsSeq) return
    const data = res?.data ?? res
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      creditKindSpec.value = {
        kind: data.kind ?? null,
        label: data.label ?? null,
        chain: Array.isArray(data.chain) ? data.chain : [],
        chainLabels: Array.isArray(data.chainLabels) ? data.chainLabels : [],
        locked: !!data.locked,
        canLogin: !!data.canLogin,
        level: String(data.level || 'none'),
      }
    }
  } catch {
    if (seq === creditKindsSeq) creditKindSpec.value = { ...EMPTY_CREDIT_KIND_SPEC }
  }
}

/** 新建 / 模板行：上游地址或代理变化都会改变后端可认出的余额口径，防抖刷新类型清单 */
let creditKindsTimer: ReturnType<typeof setTimeout> | null = null
watch(() => [form.apiUrl, form.proxyUrl], () => {
  if (isEditMode.value || !dialogVisible.value) return
  // 旧地址的识别结果不能用来决定新地址是否转内置：先清空，等新请求落定
  creditKindSpec.value = { ...EMPTY_CREDIT_KIND_SPEC }
  if (creditKindsTimer) clearTimeout(creditKindsTimer)
  creditKindsTimer = setTimeout(() => {
    creditKindsTimer = null
    void loadCreditKinds()
  }, 600)
})

const resetForm = () => {
  // 重开表单 / 换供应商时作废仍在飞行中的口径请求
  creditKindsSeq++
  platformDirty.value = false
  originalPlatform.value = ''
  Object.assign(form, {
    name: '', logo: '', protocol: 'openai', apiUrl: '', apiKey: '', proxyUrl: '',
    loadStrategy: 'failover', autoSwitchOnRateLimit: true, customHeaders: '',
    existingKeyCount: 0, existingKeyMask: '',
    accessToken: '', existingAccessTokenMask: '', hasExistingAccessToken: false,
    authMode: DEFAULT_AUTH_SCHEME, authHeader: 'api-key', authPrefix: '',
    device: 'auto',
    endpoints: { openai: '', 'openai-response': '', anthropic: '' },
    extraBodyText: '', passthroughReq: '', passthroughResp: '',
    maxConcurrency: null, maxAccounts: null, rpm: null,
    memberLimits: {},
    metricsUrl: '',
    creditUrl: '',
    creditUa: '', creditHeadersText: '',
    creditAccessKey: '', creditSecretKey: '', creditWarnThreshold: '', creditWarnReceivers: [],
    creditRenewEnabled: true, creditRenewAhead: null, creditRenewInterval: null,
  })
  apiKeyList.value = []
  creditKeyList.value = [''] // 余额密钥默认展示一行，贴合单账号主流程
  showCreditKey.value = {}
  // 映射行回到默认两行（剩余 + 已用）：上一家的映射配置不能带进新表单
  creditMappingRows.value = [
    { field: 'remain', expression: '' },
    { field: 'used', expression: '' },
  ]
  localModelPath.value = ''
  providerModelRoot.value = ''
  externalVisible.value = false
  testResult.value = null
  // 上一家的试查结论不带进新表单
  creditTestResult.value = null
  // 上一家的余额查询口径也不能带进新表单：新规格返回前按「保存后确定」展示
  creditKindSpec.value = { ...EMPTY_CREDIT_KIND_SPEC }
  showKey.value = {}
  selectedTemplate.value = null
  activeVariantId.value = ''
  origExtra.value = {}
  proxyCustom.value = false
  // 检测协议结果是「这一次地址」的探测记录：换一家供应商还留着上一家的结果
  // 会让人以为新地址已经测过（实测：重开编辑弹框仍显示旧的四行）。
  detectSeq.value++ // 使仍在飞行中的旧探测请求作废
  detectVisible.value = false
  detecting.value = false
  detectRows.value = []
  detectFoot.value = ''
  detectGateway.value = null
  detectUrl.value = ''
  // 每次打开表单都从折叠态开始：上一家的「高级」展开状态不该带到新供应商
  advancedOpen.value = false
  // 二级分组（请求 / 余额 / Key 管理 / 网络与限流）同样回到全展开
  Object.assign(sectionOpen, { request: true, balance: true, keys: true, network: true, webScripts: true })
}

const openCreate = () => {
  resetForm()
  isEditMode.value = false
  providerId.value = ''
  providerType.value = 'custom'
  apiKeyList.value = [''] // 默认展示一个 Key 输入框，贴合单 Key 主流程
  dialogVisible.value = true
  // 余额查询类型按后端已实现口径动态加载（新行按默认平台计算）
  void loadCreditKinds()
}

const openFromTemplate = (template: any) => {
  resetForm()
  isEditMode.value = false
  providerId.value = ''
  providerType.value = template.id
  selectedTemplate.value = template
  activeVariantId.value = '' // 从默认端点开始，变体由用户在表单里切换
  form.name = template.name
  form.protocol = template.protocol
  form.apiUrl = template.defaultApiUrl || template.defaultUrl || ''
  // 模板可声明该供应商要求的认证方式（如 Dots Studio 只认 api-key 请求头）
  form.authMode = template.defaultAuthMode || DEFAULT_AUTH_SCHEME
  form.authHeader = template.defaultAuthHeader || 'api-key'
  form.authPrefix = template.defaultAuthPrefix || ''
  apiKeyList.value = [''] // 选模板后直接填自己的 Key
  dialogVisible.value = true
  // 余额查询类型按后端已实现口径动态加载（模板行按模板平台 + 默认地址计算）
  void loadCreditKinds()
}

const openEdit = (provider: any, opts?: { focusSection?: 'balance' }) => {
  resetForm()
  isEditMode.value = true
  providerId.value = provider.id
  const brand = provider.provider || provider.platform || 'custom'
  const rawPlatform = String(provider.rawPlatform || provider.platform || '').toLowerCase()
  // ChatGPT/Codex 渠道的品牌推断可能因改名落回 custom；平台以库里的 rawPlatform 为准
  providerType.value = (rawPlatform === 'chatgpt' || rawPlatform === 'codex') ? 'chatgpt' : brand
  // rawPlatform 是库里的真实平台；provider.provider 是品牌推断值，不能用来判断是否已内置
  originalPlatform.value = String(provider.rawPlatform || provider.platform || brand || '').toLowerCase()
  form.name = provider.name
  // 供应商 Logo：库里显式配置的地址；留空由后端按 baseUrl 自动解析，前端再回退品牌/首字母
  form.logo = provider.logo || ''
  form.protocol = isChatGptProvider.value ? 'openai-response' : (provider.protocol || 'openai')
  form.apiUrl = provider.apiUrl || provider.base_url || provider.url || ''
  // ONNX 的 base_url 是后端写死的占位值（ai.onnx.base-url，默认 http://127.0.0.1:8080/v1），
  // 与本地推理毫无关系；真实位置是 model_root（绝对路径）。表单里不回显占位 URL，
  // 改为只读展示 model_root，避免用户误以为要填 http 地址。
  providerModelRoot.value = String(provider.model_root || '').trim()
  if (isLocalProvider.value) {
    form.apiUrl = ''
  }
  // 端点变体回显：编辑态没有模板上下文，腾讯 TokenHub 家族按 platform 从模板库补齐变体；
  // 当前地址命中某个变体端点时高亮该站点，否则回到默认端点（国内站）
  const editVariant = templateVariants.value.find((v) => v.defaultApiUrl && v.defaultApiUrl === form.apiUrl)
  activeVariantId.value = editVariant ? String(editVariant.id) : ''
  form.proxyUrl = provider.proxy || provider.proxyUrl || ''
  form.loadStrategy = provider.extra?.load_strategy || provider.loadStrategy || 'failover'
  form.autoSwitchOnRateLimit = provider.extra?.auto_switch_on_rate_limit !== false
  // 后端把自定义请求头存在 extra.custom_headers（不是 extra.headers），旧键名读不到任何东西
  form.customHeaders = provider.customHeaders || headersToText(provider.extra?.custom_headers) || ''
  // 认证方式回显：由 auth_scheme + extra.auth_header/auth_prefix 反推表单值
  origExtra.value = (provider.extra && typeof provider.extra === 'object') ? { ...provider.extra } : {}
  // 推理设备回显（仅本地 ONNX 用）：读 extra.device，默认 auto
  form.device = origExtra.value.device || 'auto'
  // 端点 / 额外请求体 / 透传头 / 限流回显
  const ep = (origExtra.value.endpoints && typeof origExtra.value.endpoints === 'object')
    ? origExtra.value.endpoints : {}
  form.endpoints = {
    openai: String(ep.openai || ''),
    'openai-response': String(ep['openai-response'] || ep.responses || ''),
    anthropic: String(ep.anthropic || ''),
  }
  form.extraBodyText = origExtra.value.extra_body && typeof origExtra.value.extra_body === 'object'
    ? JSON.stringify(origExtra.value.extra_body, null, 2) : ''
  form.passthroughReq = listToText(origExtra.value.passthrough_request_headers)
  form.passthroughResp = listToText(origExtra.value.passthrough_response_headers)
  form.metricsUrl = String(origExtra.value.metrics_url || '')
  // 余额口径回填：历史 credit_kind 不再回填成可编辑类型（表单无类型字段，
  // 保存时统一清除该键）；只回填自定义取数真正需要的参数
  // 余额密钥多行回显：按后端 splitCreditKeys 同口径拆分（换行 / 逗号 / 分号，含全角）
  const creditKeys = String(origExtra.value.credit_key || '')
    .split(/[\r\n,;，；]+/).map((s) => s.trim()).filter(Boolean)
  creditKeyList.value = creditKeys.length ? creditKeys : ['']
  showCreditKey.value = {}
  form.creditUrl = String(origExtra.value.credit_url || '')
  // 余额透传回填：UA 原样；请求头兼容 {name:value} 与 [{name,value}] 两种落库形态
  form.creditUa = String(origExtra.value.credit_ua || '')
  const savedHeaders = Array.isArray(origExtra.value.credit_headers)
    ? Object.fromEntries(origExtra.value.credit_headers
        .map((h: any) => [String(h?.name || '').trim(), String(h?.value ?? '').trim()])
        .filter(([k]) => k))
    : origExtra.value.credit_headers
  form.creditHeadersText = headersToText(savedHeaders)
  // AK/SK 签名类余额接口的访问密钥回显（阿里云百炼等走 BSS 账户余额的渠道）
  form.creditAccessKey = String(origExtra.value.credit_access_key || '')
  form.creditSecretKey = String(origExtra.value.credit_secret_key || '')
  // 余额低量告警回显：阈值原样；接收人兼容数组与逗号文本两种落库形态，拆成多选值
  form.creditWarnThreshold = origExtra.value.credit_warn_threshold ?? ''
  const savedReceivers = Array.isArray(origExtra.value.credit_warn_receivers)
    ? origExtra.value.credit_warn_receivers.join(',') : String(origExtra.value.credit_warn_receivers || '')
  form.creditWarnReceivers = savedReceivers.split(/[,，;；\s]+/).map((s) => s.trim()).filter(Boolean)
  // 余额令牌自动续期回显：开关按库值（缺省开）；分钟数空 = 未配置（走后端缺省）
  form.creditRenewEnabled = origExtra.value.credit_renew_enabled == null
    ? true : Boolean(origExtra.value.credit_renew_enabled)
  form.creditRenewAhead = numOrNull(origExtra.value.credit_renew_ahead_minutes)
  form.creditRenewInterval = numOrNull(origExtra.value.credit_renew_interval_minutes)
  // 映射行回填：优先 credit_mapping；历史 credit_expression 按「分号分段」拆成 remain / used
  const savedMapping = Array.isArray(origExtra.value.credit_mapping) ? origExtra.value.credit_mapping : []
  const mappingRows = savedMapping.length
    ? savedMapping.map((m: any) => ({ field: String(m?.field || 'remain'), expression: String(m?.expression || '') }))
    : rowsFromLegacyExpression(String(origExtra.value.credit_expression || ''))
  creditMappingRows.value = mappingRows.length
    ? mappingRows
    : [{ field: 'remain', expression: '' }, { field: 'used', expression: '' }]
  form.maxConcurrency = numOrNull(origExtra.value.max_concurrency)
  form.maxAccounts = numOrNull(origExtra.value.max_accounts)
  form.rpm = numOrNull(origExtra.value.requests_per_minute)
  // 按成员限制回显：extra.member_limits 以 Key 尾 4 位为键，映射回当前 Key 行索引
  form.memberLimits = {}
  const savedMemberLimits = (origExtra.value.member_limits && typeof origExtra.value.member_limits === 'object')
    ? origExtra.value.member_limits as Record<string, any> : {}
  ;(provider.api_keys || provider.apiKeyList || []).forEach((k: string, idx: number) => {
    const tail = String(k || '').trim().slice(-4)
    if (tail && savedMemberLimits[tail]) {
      form.memberLimits[idx] = {
        concurrency: savedMemberLimits[tail].concurrency ?? '',
        balance: savedMemberLimits[tail].balance_limit ?? '',
        token: savedMemberLimits[tail].token_limit ?? '',
        weight: savedMemberLimits[tail].weight ?? '',
      }
    }
  })
  form.authMode = deriveAuthMode(
    provider.authScheme ?? provider.auth_scheme,
    provider.authHeader ?? provider.extra?.auth_header,
    provider.authPrefix ?? provider.extra?.auth_prefix,
  )
  form.authHeader = provider.authHeader || provider.extra?.auth_header || 'api-key'
  form.authPrefix = provider.authPrefix || provider.extra?.auth_prefix || ''
  form.existingKeyCount = provider.api_key_count ?? provider.api_keys?.length ?? 0
  form.existingKeyMask = provider.api_key_mask || provider.apiKeyMask || ''
  form.existingAccessTokenMask = provider.access_token_mask || ''
  form.hasExistingAccessToken = !!(provider.has_access_token
    || Number(provider.access_token_count || 0) > 0
    || form.existingAccessTokenMask)
  // 清空过 Key 的供应商回显空列表时补一个空输入框，与「永远保留一个输入框」的编辑交互一致
  const loadedKeys = [...(provider.api_keys || provider.apiKeyList || [])]
  apiKeyList.value = loadedKeys.length ? loadedKeys : ['']
  // 本地推理（ONNX）：apikey 存的就是本地模型路径，回填到路径输入框
  if ((brand || '').toLowerCase().includes('onnx')) {
    localModelPath.value = provider.api_keys?.[0] || provider.apiKeyList?.[0] || ''
  } else {
    localModelPath.value = ''
  }
  // 账号渠道识别：platform ∈ CHANNEL_PROVIDER_IDS 或 auth_scheme='oauth'
  isChannelProviderFlag.value = isChannelProvider(provider)
  if (isChannelProviderFlag.value) {
    const channelId = channelProviderId.value || String(brand).toLowerCase()
    loadChannelConnections(channelId)
  } else {
    channelConnections.value = []
  }
  dialogVisible.value = true
  // 余额查询类型按后端已实现口径动态刷新（按库里 platform / base_url 计算）
  void loadCreditKinds()
  // 「去配置」直达：余额区默认展开，再把焦点落到第一个密钥输入框，
  // 用户从详情页点过来即落地可填，不用自己在长表单里翻
  if (opts?.focusSection === 'balance') focusCreditKeyInput()
}

defineExpose({ openCreate, openFromTemplate, openEdit })

const addApiKey = () => apiKeyList.value.push('')
/** 行内删除：多行直接删掉该行，只剩一行时清空内容（永远保留一个输入框） */
const removeApiKeyAt = (index: number) => {
  if (apiKeyList.value.length > 1) {
    apiKeyList.value.splice(index, 1)
    // showKey 是按下标记的：删中间一行后整体前移，避免显隐状态错位
    const next: Record<number, boolean> = {}
    Object.keys(showKey.value).forEach((k) => {
      const i = Number(k)
      if (i < index) next[i] = showKey.value[i]
      else if (i > index) next[i - 1] = showKey.value[i]
    })
    showKey.value = next
    // 成员限制同样按行下标记录：删除中间行后整体前移，避免限制套到别的 Key 上
    const nextLimits: Record<number, { concurrency: any; balance: any; token: any; weight: any }> = {}
    Object.keys(form.memberLimits).forEach((k) => {
      const i = Number(k)
      if (i < index) nextLimits[i] = form.memberLimits[i]
      else if (i > index) nextLimits[i - 1] = form.memberLimits[i]
    })
    form.memberLimits = nextLimits
  } else if (apiKeyList.value.length === 1) {
    apiKeyList.value[0] = ''
  }
}
const toggleKey = (i: number) => { showKey.value[i] = !showKey.value[i] }

// 余额密钥不另存一份镜像：保存时用 creditKeysText() 从列表现算，
// 否则 v-model 直接改数组元素（不替换 ref）会绕过 watch，填了也不落库。
const addCreditKey = () => creditKeyList.value.push('')
/** 行内删除：多行直接删掉该行，只剩一行时清空内容（永远保留一个输入框） */
const removeCreditKeyAt = (index: number) => {
  if (creditKeyList.value.length > 1) {
    const hadKey = String(creditKeyList.value[index] || '').trim() !== ''
    creditKeyList.value.splice(index, 1)
    // 显隐标记按行下标记录：删中间一行后整体前移，避免错位
    const next: Record<number, boolean> = {}
    Object.keys(showCreditKey.value).forEach((k) => {
      const i = Number(k)
      if (i < index) next[i] = showCreditKey.value[i]
      else if (i > index) next[i - 1] = showCreditKey.value[i]
    })
    showCreditKey.value = next
    // 删除现在真正生效（后端不再回填渠道 Key），给一句后果提示让用户知道影响
    if (hadKey) message.info('已删除该余额密钥：保存后此 Key 将不再查询余额')
  } else if (creditKeyList.value.length === 1) {
    if (String(creditKeyList.value[0] || '').trim() !== '') message.info('已清空余额密钥：保存后将不再查询余额')
    creditKeyList.value[0] = ''
  }
}
const toggleCreditKey = (i: number) => { showCreditKey.value[i] = !showCreditKey.value[i] }

/** 检测协议：对同一 API 地址按 OpenAI / Responses / Claude / Gemini 四种形态各探测一次。
 *  判定口径（与后端一致）：只要不是 404 都算「该地址支持此协议形态」 */
const openDetectProtocol = async () => {
  if (!form.apiUrl?.trim()) {
    message.warning(t('settings.models.apiUrlFirst'))
    return
  }
  const seq = ++detectSeq.value
  detectUrl.value = form.apiUrl.trim()
  detectVisible.value = true
  detecting.value = true
  detectRows.value = []
  detectFoot.value = ''
  appliedProtocol.value = ''
  const auth = resolvedAuth.value
  try {
    const res: any = await adminApi.post('/api/providers/detect-protocol', {
      apiUrl: form.apiUrl.trim(),
      apiKey: form.apiKey.trim() || undefined,
      proxy: form.proxyUrl.trim() || undefined,
      auth_scheme: auth.authScheme,
      auth_header: auth.authHeader,
      auth_prefix: auth.authPrefix,
    })
    // 探测期间换了供应商 / 重开了表单：这是上一次请求的迟到结果，直接丢弃
    if (seq !== detectSeq.value) return
    const data = res?.data ?? res
    detectRows.value = ((data?.results || []) as any[]).map((x: any) => ({
      protocol: x.protocol,
      label: x.label,
      icon: x.icon,
      ok: !!x.ok,
      message: x.message || '',
      url: x.url || '',
    }))
    detectFoot.value = data?.foot || ''
    detectGateway.value = data?.gateway || null
  } catch (error: any) {
    if (seq !== detectSeq.value) return
    detectRows.value = []
    detectFoot.value = error?.response?.data?.message || error?.message || '检测失败'
    detectGateway.value = null
  } finally {
    if (seq === detectSeq.value) detecting.value = false
  }
}

/** 模型列表端点的已知路径后缀（与后端 modelListCandidates 的拼接互逆）：
 *  点击结果行时从探测 URL 剥掉它，还原出可用的 API base 回填地址栏。 */
const DETECT_PATH_SUFFIXES = [
  '/v1beta/openai/models', '/v1beta/models', '/gemini/v1beta/models', '/gemini/models',
  '/openai/v1/models', '/openai/models', '/openai/v1/chat/completions',
  '/cc/v1/models', '/cc/models', '/cc/v1/messages', '/v1/messages',
  '/v1/models', '/v1/chat/completions', '/chat/completions', '/models',
]
/** 从探测 URL（完整模型列表端点，Gemini 行还带掩码后的 key query）还原 API base */
const baseUrlFromProbeUrl = (probeUrl: string): string => {
  let u = String(probeUrl || '').trim()
  const q = u.indexOf('?')
  if (q >= 0) {
    u = u.slice(0, q)
  }
  u = u.replace(/\/+$/, '')
  for (const suffix of DETECT_PATH_SUFFIXES) {
    // 长度必须大于后缀：防止把「用户恰好把端点当地址填」的输入整个剥空
    if (u.length > suffix.length && u.toLowerCase().endsWith(suffix)) {
      return u.slice(0, u.length - suffix.length)
    }
  }
  return u
}
/** 点击检测结果行：直接采用该协议形态 —— 标准端点还原成 API base 回填地址栏，协议切到对应项 */
const applyDetectRow = (row: { protocol: string; url?: string }) => {
  if (row.url) {
    const base = baseUrlFromProbeUrl(row.url)
    if (base) {
      // 先同步探测基准地址：否则下面改 apiUrl 会触发「地址改动 → 结果作废」的 watch，
      // 结果区立刻收起，用户看不到自己采用了哪一行
      detectUrl.value = base
      form.apiUrl = base
    }
  }
  if (protocolOptions.some((o) => o.value === row.protocol)) {
    form.protocol = row.protocol
    appliedProtocol.value = row.protocol
  }
}

const handleTestConnection = async () => {
  if (isChatGptProvider.value) {
    testResult.value = { success: false, message: 'Codex 端点只支持 Responses 调用，不支持 /models 探测；请保存后直接用模型对话验证' }
    return
  }
  if (!form.apiUrl.trim()) {
    testResult.value = { success: false, message: t('settings.models.apiUrlFirst') }
    return
  }
  // 去空白后再判空：全空格的 Key 会被后端 trim 成空串，留着只会让测试请求白跑一趟
  const validKeys = apiKeyList.value.map(k => k.trim()).filter(Boolean)
  if (validKeys.length === 0) {
    testResult.value = { success: false, message: t('settings.models.apiKeyFirst') }
    return
  }
  testing.value = true
  testResult.value = null
  const auth = resolvedAuth.value
  // 认证三件套与代理按「即将落库的值」一起传：Dots Studio 这类只认 api-key 头的
  // 服务商，测试时不带 auth_header 会把有效 Key 判成 401（假失败）。
  // 空串必须发 undefined（JSON 里缺字段）：后端把 auth_prefix="" 当成「显式不要前缀」，
  // 不会给 Authorization 补默认的 Bearer，标准 OpenAI 兼容上游就会对有效 Key 回 401；
  // 落库时空串本来就会被删键（buildExtra），这里保持同一口径。
  const testPayload = {
    apiUrl: form.apiUrl,
    protocol: form.protocol,
    auth_scheme: auth.authScheme,
    auth_header: auth.authHeader || undefined,
    auth_prefix: auth.authPrefix || undefined,
    proxy: form.proxyUrl.trim() || undefined,
  }
  try {
    // 字段名必须是 apiUrl：后端 ApiProviderController#testConnection 读的是
    // body.apiUrl，早先这里发的是 url → apiUrl 为空 → 后端直接回「API地址不能为空」，
    // 测试请求根本没打到上游（该 false 又被信封 success 掩盖，表现为恒成功）。
    // 表单允许多个 Key：并行逐个探测（只读，互不依赖），只要有一个无效就报出来 ——
    // 原实现只测第一个 Key，第 2 个起填错也照样显示「连接成功」。
    const settled = await Promise.allSettled(
      validKeys.map(apiKey => apiService.testProviderConnection({ ...testPayload, apiKey })),
    )
    const failed: string[] = []
    // 单个 Key 时把上游实测延迟带出来：既让「成功」有据可查（确实打到了上游），
    // 也省得用户再去模型卡片点一次测延迟。
    const latencies: number[] = []
    settled.forEach((r, i) => {
      // 多 Key 时标出是第几个失败；单 Key 不加前缀，避免「#1 连接失败」这种噪音
      const label = validKeys.length > 1 ? `#${i + 1} ` : ''
      if (r.status === 'rejected') {
        failed.push(`${label}${r.reason?.message || t('settings.models.connectionFailed')}`)
      } else if (r.value?.success !== true) {
        failed.push(`${label}${r.value?.message || t('settings.models.connectionFailed')}`)
      } else if (typeof r.value?.latency === 'number') {
        latencies.push(r.value.latency)
      }
    })
    const allOk = failed.length === 0
    const latency = latencies.length > 0 ? Math.round(latencies[0]) : null
    testResult.value = {
      success: allOk,
      message: allOk
        ? (validKeys.length > 1
            ? t('settings.models.connectionSuccessMulti', { n: validKeys.length })
            : (latency != null
                ? t('settings.models.connectionSuccessLatency', { ms: latency })
                : t('settings.models.connectionSuccess')))
        : failed.join('；'),
    }
  } catch (e: any) {
    testResult.value = { success: false, message: e?.message || t('settings.models.connectionFailed') }
  } finally {
    testing.value = false
  }
}

/**
 * 试拉模型：创建前用表单里「即将落库」的地址 / Key / 认证三件套 / 代理 / extra，
 * 真连一次上游模型目录（POST /providers/fetch-models，不入库），
 * 让用户在保存前就知道这套配置能拉到哪些模型、省得存完再改。
 */
const handleFetchPreview = async () => {
  if (isChatGptProvider.value) {
    previewResult.value = { ok: false, lines: ['Codex 端点没有 OpenAI 兼容模型目录；请保存后在模型管理里手工添加模型'] }
    return
  }
  if (!form.apiUrl.trim()) {
    previewResult.value = { ok: false, lines: [t('settings.models.apiUrlFirst')] }
    return
  }
  const keys = apiKeyList.value.map(k => k.trim()).filter(Boolean)
  const auth = resolvedAuth.value
  previewLoading.value = true
  previewResult.value = null
  try {
    // 与 testConnection 同口径：空串发 undefined（JSON 缺字段），避免 auth_prefix=""
    // 被后端当成「显式不要前缀」；extra 用 buildExtra() 的落库口径
    const payload = {
      platform: providerType.value,
      base_url: form.apiUrl,
      credentials: {
        api_key: keys[0] || undefined,
        auth_scheme: auth.authScheme,
        auth_header: auth.authHeader || undefined,
        auth_prefix: auth.authPrefix || undefined,
      },
      proxy: form.proxyUrl.trim() || undefined,
      extra: buildExtra(),
    }
    const res: any = await modelApi.fetchModelsPreview(payload)
    const body = res?.data ?? res
    if (body?.success === false) throw new Error(body?.error || body?.msg || t('settings.providerDetail.fetchPreviewFailed', { detail: '' }))
    const data = body?.data ?? body
    const models: any[] = Array.isArray(data?.models) ? data.models : []
    if (!models.length) {
      previewResult.value = { ok: false, lines: [t('settings.providerDetail.fetchPreviewNone')] }
      return
    }
    // 行名与 ModelFetchDialog 同源：modelName ?? name ?? id；只列前 8 个 + 总数
    const nameOf = (m: any) => String(m?.modelName ?? m?.name ?? m?.id ?? '').trim()
    const names = models.map(nameOf).filter(Boolean)
    previewResult.value = {
      ok: true,
      lines: [
        t('settings.providerDetail.fetchPreviewCount', { n: models.length }),
        ...names.slice(0, 8),
        ...(names.length > 8 ? ['…'] : []),
      ],
    }
  } catch (e: any) {
    const detail = e?.response?.data?.message || e?.response?.data?.msg || e?.message || ''
    previewResult.value = { ok: false, lines: [t('settings.providerDetail.fetchPreviewFailed', { detail })] }
  } finally {
    previewLoading.value = false
  }
}

/**
 * 账密登录的「登录」按钮（实时画面模式）：请后端打开浏览器进入上游登录页。
 * 后端与用户不同机时走推流：画面进本页弹层的 iframe，用户直接在画面中输入
 * 账号密码（带验证码 / 滑块的站点也能过）；后端与用户同机（mode=local）时
 * 服务端直接在桌面弹出有头浏览器窗口，本页只提示去该窗口操作。后端截获的
 * 会话令牌以「追加」方式并入余额密钥（多账号）。令牌只回掩码；
 * 掩码不回填密钥框——那不是可用密钥，落库会覆盖真实令牌。
 */
const creditLoggingIn = ref(false)
const creditLoginResult = ref<null | { ok: boolean; lines: string[] }>(null)
const liveLogin = reactive({
  visible: false,
  sessionToken: '',
  liveUrl: '',
  mode: '' as '' | 'local' | 'cdp',
  status: '' as '' | 'pending' | 'success' | 'failed' | 'unknown',
  message: '',
  tokenMask: '',
})
let livePollTimer: ReturnType<typeof setInterval> | null = null

const stopLiveLoginPoll = () => {
  if (livePollTimer) {
    clearInterval(livePollTimer)
    livePollTimer = null
  }
}

/** 关闭登录画面弹层：进行中的会话通知后端释放无头浏览器（终态会话是空操作） */
const closeLiveLogin = () => {
  stopLiveLoginPoll()
  if (liveLogin.sessionToken && liveLogin.status === 'pending' && providerId.value) {
    apiService.cancelProviderCreditLiveLogin(providerId.value, liveLogin.sessionToken).catch(() => {})
  }
  liveLogin.visible = false
  liveLogin.sessionToken = ''
  liveLogin.liveUrl = ''
  liveLogin.mode = ''
  liveLogin.status = ''
  liveLogin.message = ''
  liveLogin.tokenMask = ''
}

/**
 * 轮询登录会话状态：成功后回读最新供应商，把后端追加的令牌同步进表单密钥行
 * （保存时随 extra 一起提交的就是这份列表，不同步会把新令牌覆盖丢掉）。
 */
const pollLiveLoginStatus = async () => {
  if (!liveLogin.sessionToken || !providerId.value) {
    stopLiveLoginPoll()
    return
  }
  try {
    const res = await apiService.providerCreditLiveLoginStatus(providerId.value, liveLogin.sessionToken)
    liveLogin.status = res?.status || 'pending'
    liveLogin.message = String(res?.message || '')
    liveLogin.tokenMask = String(res?.token_mask || '')
  } catch {
    return // 单次轮询失败忽略，下一轮再试
  }
  if (liveLogin.status === 'success') {
    stopLiveLoginPoll()
    creditLoginResult.value = {
      ok: true,
      lines: ['登录成功：会话令牌已追加为余额密钥' + (liveLogin.tokenMask ? `（${liveLogin.tokenMask}）` : '')],
    }
    try {
      const body: any = await adminApi.get(`/api/providers/${encodeURIComponent(providerId.value)}`)
      const detail = body?.data ?? body
      const keys = String(detail?.extra?.credit_key || '')
        .split(/[\r\n,;，；]+/).map((s: string) => s.trim()).filter(Boolean)
      if (keys.length) creditKeyList.value = keys
      if (detail?.extra && typeof detail.extra === 'object') {
        origExtra.value = { ...origExtra.value, ...detail.extra }
      }
    } catch { /* 回读失败不拦成功提示 */ }
    closeLiveLogin()
  } else if (liveLogin.status === 'failed' || liveLogin.status === 'unknown') {
    stopLiveLoginPoll()
    creditLoginResult.value = { ok: false, lines: [liveLogin.message || '登录失败'] }
    liveLogin.visible = false
    liveLogin.sessionToken = ''
  }
}

const handleProviderCreditLogin = async () => {
  if (!providerId.value) {
    creditLoginResult.value = { ok: false, lines: ['请先保存供应商，再点击登录'] }
    return
  }
  if (creditLoggingIn.value) return
  creditLoggingIn.value = true
  creditLoginResult.value = null
  try {
    const res = await apiService.startProviderCreditLiveLogin(providerId.value)
    const mode = res?.mode === 'local' ? 'local' : 'cdp'
    if (!res?.ok || !res.session_token || (mode !== 'local' && !res.live_url)) {
      creditLoginResult.value = { ok: false, lines: [String(res?.message || '无法打开登录画面')] }
      return
    }
    liveLogin.sessionToken = res.session_token
    liveLogin.liveUrl = String(res.live_url || '')
    liveLogin.mode = mode
    liveLogin.status = 'pending'
    liveLogin.message = ''
    liveLogin.tokenMask = ''
    liveLogin.visible = true
    stopLiveLoginPoll()
    livePollTimer = setInterval(pollLiveLoginStatus, 3000)
  } catch (e: any) {
    creditLoginResult.value = { ok: false, lines: [e?.message || '无法打开登录画面'] }
  } finally {
    creditLoggingIn.value = false
  }
}

onBeforeUnmount(stopLiveLoginPoll)

/**
 * 余额密钥试查（「测试查询」按钮）：把表单里即将保存的余额配置
 * （地址 / 口径 / 密钥 / AK·SK / UA / 头 / 映射）发给后端 credit-test 当场跑一遍，
 * 逐 Key 回成功读数或失败原因；不落库、不影响详情页缓存，改完 Key 立刻能验证。
 */
const handleTestCreditKeys = async () => {
  const keys = creditKeyList.value.map((k) => k.trim()).filter(Boolean)
  // AK/SK 签名型（阿里云 BSS / 火山 Billing / 百度财务 / 七牛）可不填余额密钥：
  // AK/SK 配齐时放行空 keys，后端用占位 Key 走签名链路试查（读数行标「AK/SK」）
  const akskReady = !!creditAkSk.value
    && !!String(form.creditAccessKey || '').trim()
    && !!String(form.creditSecretKey || '').trim()
  // 账密登录：密钥框留空也放行（令牌来自「登录」按钮截获回填，不手填）；
  // 尚未登录时后端会随结果提示先登录
  if (!keys.length && !akskReady && !canLogin.value) {
    creditTestResult.value = { ok: false, lines: [creditAkSk.value ? '请先填写余额密钥，或配齐 AccessKey / SecretKey 再测试' : '请先填写余额密钥再测试'] }
    return
  }
  creditTesting.value = true
  creditTestResult.value = null
  try {
    // extra 用 buildExtra() 的即将落库口径（含 credit_* 与 auth_header / auth_prefix），
    // 测的就是「保存后会生效」的那套配置，而不是库里的旧值
    const res: any = await apiService.testProviderCredit({
      url: form.apiUrl.trim(),
      platform: providerType.value,
      auth_scheme: resolvedAuth.value.authScheme,
      extra: buildExtra(),
      keys,
    })
    const rows: any[] = Array.isArray(res?.keys) ? res.keys : []
    if (!rows.length) {
      creditTestResult.value = { ok: false, lines: [String(res?.message || '未能查询余额')] }
      return
    }
    const lines = rows.map((r) => {
      const label = String(r.mask || `Key ${(r.index ?? 0) + 1}`)
      if (r.ok) {
        const remain = r.remain != null ? r.remain : '?'
        const currency = r.currency ? ` ${r.currency}` : ''
        const used = r.used != null ? `，已用 ${r.used}` : ''
        return `${label}：剩余 ${remain}${currency}${used}`
      }
      return `${label}：失败 —— ${String(r.error || '未返回余额')}`
    })
    creditTestResult.value = { ok: rows.some((r) => r.ok), lines }
  } catch (e: any) {
    creditTestResult.value = { ok: false, lines: [String(e?.message || '测试请求失败')] }
  } finally {
    creditTesting.value = false
  }
}

const handleOpenApiKeyUrl = () => {
  testResult.value = { success: false, message: t('settings.models.noApiKeyUrl') }
}

const handleBack = () => {
  dialogVisible.value = false
  emit('back')
}

/** 「apikey 保存」预览：已填显示原值，留空回落默认模型根（后端解析出的绝对路径） */
const previewLocalPath = computed(() => {
  const v = localModelPath.value.trim()
  return v || providerModelRoot.value || '（后端未给出默认模型根）'
})

/** 复制预览路径，方便直接到资源管理器核对 / 放模型 */
const copyPreviewPath = async () => {
  const v = previewLocalPath.value
  if (!v || v === '（后端未给出默认模型根）') return
  try {
    await navigator.clipboard.writeText(v)
    message.success('已复制：' + v)
  } catch {
    // 剪贴板被拒（非安全上下文等）：退回选中文本，用户 Ctrl+C 即可
    message.warning('复制失败，请手动选中路径复制')
  }
}

/**
 * 外部目录绑定完成：刷新展示的模型根（绝对路径）。
 *
 * <p>绑定接口（POST /api/onnx/external）内部直接落库并推送模型注册表，
 * 表单无需再保存一次；这里只回显最新 model_root。</p>
 */
const onExternalSaved = async () => {
  try {
    const body = await adminApi.get('/api/providers')
    const rawList = Array.isArray(body) ? body : body?.data || []
    const hit = rawList.find((p: any) => (p.provider_id || p.id) === 'onnx')
    providerModelRoot.value = String(hit?.model_root || '').trim()
  } catch { /* 回显失败不打断流程，下次打开表单会重新拉 */ }
}

const handleSave = async () => {
  if (!form.name.trim()) { message.warning(t('settings.models.nameRequired')); return }
  // ONNX 纯本地推理没有远端地址；路由组也没有真实上游地址；免费渠道是渠道管理的统一入口，
  // 地址由渠道管理维护；免登录渠道（DuckDuckGo 等）的模型目录由内置对话客户端提供；
  // Web 浏览器推理的模型脚本在前端动态加载 —— 这几种都不校验 apiUrl
  if (!isLocalProvider.value && !isChannelProviderFlag.value && !isRouterGroupProvider.value
      && !isFreeChannelProvider.value
      && !isKeylessChannelProviderFlag.value && !isWebProvider.value && !form.apiUrl.trim()) {
    message.warning(t('settings.models.apiUrlRequired')); return
  }
  const headerErrors = validateHeadersText(form.customHeaders, t)
  if (headerErrors.length > 0) { message.warning(headerErrors[0]); return }
  // 用量接口必须是一个 http(s) 地址：写错的话指标拉取会静默失败
  const metricsUrl = form.metricsUrl.trim()
  if (metricsUrl && !/^https?:\/\//i.test(metricsUrl)) {
    message.warning('用量接口要填 http(s) 开头的完整地址')
    return
  }
  // 额外请求体必须是一个 JSON 对象（数组/标量无处可并，直接拦下）
  if (form.extraBodyText.trim()) {
    try {
      const parsed = JSON.parse(form.extraBodyText)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        message.warning('额外请求体必须是 JSON 对象，例如 {"prompt_cache_key": "${sessionId}"}')
        return
      }
    } catch {
      message.warning('额外请求体不是合法 JSON')
      return
    }
  }
  // 自定义认证方式必须给出请求头名称，否则等于配了一个空头名
  if (form.authMode === 'custom' && !form.authHeader.trim()) {
    message.warning('请填写自定义认证的请求头名称'); return
  }
  // 余额密钥轻校验：重复行会重复出网查询，还会把同一份余额重复计入汇总
  const seenCreditKeys = new Set<string>()
  for (const raw of creditKeyList.value) {
    const key = raw.trim()
    if (!key) continue
    if (seenCreditKeys.has(key)) {
      message.warning('余额密钥存在重复行，请去重后再保存')
      return
    }
    seenCreditKeys.add(key)
  }
  // 余额告警轻校验：阈值必须是数字；接收人只认正整数用户 ID（与 sys_message_receiver_id 对齐）
  if (form.creditWarnThreshold !== '' && form.creditWarnThreshold != null
      && !Number.isFinite(Number(form.creditWarnThreshold))) {
    message.warning('余额告警阈值必须是数字')
    return
  }
  const badReceivers = form.creditWarnReceivers
    .map((s) => String(s).trim()).filter(Boolean)
    .filter((s) => !/^[1-9]\d*$/.test(s))
  if (badReceivers.length) {
    message.warning(`告警接收人「${badReceivers.join('、')}」不是有效的用户 ID（正整数）`)
    return
  }
  // 本地推理（ONNX）：凭证就是本地模型路径，鉴权卡片整体不适用
  const effectiveApiKey = isLocalProvider.value
    ? localModelPath.value.trim()
    : (apiKeyList.value.map(k => k.trim()).filter(Boolean).join(','))
  const newApiKeys = isLocalProvider.value
    ? (localModelPath.value.trim() ? [localModelPath.value.trim()] : [])
    : apiKeyList.value.map(k => k.trim()).filter(Boolean)
  const auth = resolvedAuth.value
  const chatgptToken = form.accessToken.trim()
  if (isChatGptProvider.value && !chatgptToken
      && !(isEditMode.value && form.hasExistingAccessToken)) {
    message.warning('请填写 ChatGPT accessToken（Codex 登录态，eyJ 开头的 JWT）')
    return
  }

  if (isEditMode.value) {
    const updateData: any = {
      auth_scheme: auth.authScheme,
      extra: buildExtra(),
    }
    // ONNX 的 base_url 是后端占位值（模型注册表驱动），表单已不展示该字段，
    // 不回传，避免把空串覆盖进库里
    // 路由组同样不传 base_url：地址留空，成员是库里的真实上游
    // 免费渠道 / 免登录渠道也没有自己的上游地址：不传，避免把展示用的空串写回
    if (!isLocalProvider.value && !isRouterGroupProvider.value
        && !isFreeChannelProvider.value && !isKeylessChannelProviderFlag.value
        && !isWebProvider.value) {
      updateData.base_url = form.apiUrl
    }
    // 凭证必须走 credentials：后端 ApiProviderController#updateProvider 只认 body.credentials，
    // 顶层 apiKey 不在它的字段表里 —— 早先这里发 apiKey，接口照样 200、前端照样弹「已更新」，
    // 但 Key 一个字节都没落库（用户报的「key 无法修改、无法保存」）。
    // 删光 Key 也必须显式提交空串：credentials 不在 body 里后端就整段跳过写入，
    // 旧 Key 会在下次打开表单时「复活」（用户报的「密钥删除保存不了，数据还原回去」）。
    if (isChatGptProvider.value) {
      // accessToken 留空 = 保留原 token；填新值才覆盖，避免普通编辑误清空
      if (chatgptToken) updateData.credentials = { access_token: chatgptToken }
    } else {
      updateData.credentials = { api_key: newApiKeys.join(',') }
    }
    // 代理必须「空也提交」：表单改成 直连 / 自定义 两态后，选直连的语义是
    // 「把代理清掉」。以前只在非空时才带 proxy，用户从自定义改回直连永远清不掉，
    // 后端 body.containsKey("proxy") 才写库，所以空串要显式发出去。
    updateData.proxy = form.proxyUrl.trim()
    // 管理员可编辑所有字段：始终提交名称与协议。平台只在用户显式点过
    // 「转为内置」时提交，避免普通编辑把品牌推断出的 platform 写回覆盖库里原值。
    updateData.name = form.name
    if (platformDirty.value) updateData.platform = providerType.value
    updateData.protocol = form.protocol
    // 供应商 Logo：空串 = 清除后由后端按 baseUrl 自动解析
    updateData.logo = form.logo.trim()
    await apiService.updateProvider(providerId.value, updateData)
    message.success(t('settings.models.providerUpdated'))
  } else {
    // 依据名称 / 地址推断品牌，避免把自定义添加的 DeepSeek 等存成协议图标。
    // 但用户已把自动识别的网关转成内置 new-api / sub2api 时，必须尊重显式平台，
    // 不能被名称推断改回 custom 或别的品牌。
    const inferred = resolveProviderBrand({ name: form.name, base_url: form.apiUrl })
    // 免登录渠道的 platform 必须就是模板 id（后端按它去 ChatClient SPI 里找内置客户端），
    // 不能交给品牌推断：DuckDuckGo 名字变体很多，推断成 custom 就调不通。
    // 用户显式点过「转为内置 / 改回自定义」时同样以用户选择为准，不被品牌推断覆盖。
    const platformVal = isChatGptProvider.value || isKeylessChannelProviderFlag.value || platformDirty.value
      ? String(providerType.value || '').toLowerCase()
      : (inferred !== 'custom' ? inferred : providerType.value)
    // 路由组没有真实上游：base_url 留空（后端对 router-group 不做必填校验），凭证也空
    const payload: any = {
      platform: platformVal, name: form.name,
      base_url: isRouterGroupProvider.value || isChannelProviderFlag.value || isKeylessChannelProviderFlag.value
        || isWebProvider.value
        ? '' : form.apiUrl,
      auth_scheme: isRouterGroupProvider.value || isKeylessChannelProviderFlag.value || isLocalProvider.value
        || isWebProvider.value
        ? 'none' : auth.authScheme,
      enabled: true, initial_model: null,
      // 接入协议必须随创建一起落库：只在编辑时提交会让新建供应商的
      // OpenAI / OpenAI Response 开关失效，实际调用仍回落到平台默认协议。
      protocol: isLocalProvider.value ? undefined : form.protocol,
      extra: buildExtra(),
    }
    // 供应商 Logo：显式地址；留空由后端按 baseUrl 自动解析站点图标
    if (form.logo.trim()) payload.logo = form.logo.trim()
    // 账号渠道 provider 凭据由渠道管理页绑定（sys_ai_provider_connection），表单不采集 api_key
    // 路由组同样不采集：成员留在模型库，成员自己的 Key 在成员行上维护
    // 免登录渠道也没有 Key：内置客户端按渠道自身登录态发请求
    // ChatGPT/Codex 采集 access_token，不是 api_key：后端按 credentials.access_token 读取
    if (isChatGptProvider.value) {
      payload.credentials = { access_token: chatgptToken }
    } else if (!isChannelProviderFlag.value && !isRouterGroupProvider.value && !isKeylessChannelProviderFlag.value
        && !isWebProvider.value) {
      payload.credentials = { api_key: effectiveApiKey }
    }
    if (form.proxyUrl.trim()) payload.proxy = form.proxyUrl.trim()
    await adminApi.post('/api/providers', payload)
    message.success(t('settings.models.providerAdded', { name: form.name }))
  }
  dialogVisible.value = false
  emit('saved')
}

/** 高级设置折叠态：默认收起，只留「高级」一行，和简洁版式一致 */
const advancedOpen = ref(false)
/** 高级设置二级分组的折叠态：请求 / 余额 / Key 管理 / 网络与限流，默认全部展开 */
const sectionOpen = reactive({ request: true, balance: true, keys: true, network: true, webScripts: true })
const toggleSection = (key: 'request' | 'balance' | 'keys' | 'network' | 'webScripts') => { sectionOpen[key] = !sectionOpen[key] }

/**
 * 代理模式：表单只有一个 proxyUrl 字段。
 * 「直连」= 空串（后端按不走代理处理）；「自定义」= 用户填的地址。
 * 模式必须自己存一份状态：若 getter 直接由 proxyUrl 推导，用户点「自定义」时
 * 地址还是空串 → 模式又被打回「直连」，输入框永远不出现。
 */
const proxyCustom = ref(false)
const proxyMode = computed({
  get: () => (proxyCustom.value ? 'custom' : 'none'),
  set: (v: string) => {
    proxyCustom.value = v === 'custom'
    if (v === 'none') form.proxyUrl = ''
  },
})
/** 编辑态回填了代理地址时，自动落到「自定义」 */
watch(() => form.proxyUrl, (v) => { if (v && v.trim()) proxyCustom.value = true })

/**
 * 地址一改动，上一轮检测结果立刻作废。
 *
 * <p>检测结果对应的是「那次探测的地址」，地址换了还留着四行旧结论，
 * 用户会以为新地址已经测过。地址改回原值不恢复旧结果 —— 重新点一次更可靠。</p>
 */
watch(() => form.apiUrl, (v) => {
  if (!detectVisible.value) return
  if ((v || '').trim() === detectUrl.value) return
  detectSeq.value++
  detectVisible.value = false
  detecting.value = false
  detectRows.value = []
  detectFoot.value = ''
  detectGateway.value = null
})

/**
 * 手动把地址改成既不是模板默认端点、也不是任何变体端点时，取消「已选变体」高亮，
 * 避免切换器显示的选项与实际地址对不上。编辑态没有模板上下文：
 * 变体与已知地址按 templateVariants（含腾讯 TokenHub 家族的模板库兜底）计算。
 */
watch([() => form.apiUrl, selectedTemplate], ([v, tpl]) => {
  const variants = templateVariants.value
  if (!variants.length) return
  const cur = String(v || '').trim()
  const known = [tpl?.defaultApiUrl, tpl?.defaultUrl, ...variants.map((x) => x?.defaultApiUrl)]
    .map((u) => String(u || '').trim())
    .filter(Boolean)
  if (cur && !known.includes(cur)) {
    activeVariantId.value = ''
  }
})

/** 弹窗标题：名字还没填时不要渲染成「添加 」这种半截文案 */
const dialogTitle = computed(() => {
  if (isEditMode.value) return t('settings.models.editProvider')
  const name = form.name.trim()
  return name
    ? t('settings.models.addProvider', { name })
    : t('settings.models.addProviderPlain')
})

/** 协议的中文名：头部副标题用，避免直接显示 openai-response 这种内部值 */
const protocolLabel = computed(
  () => protocolOptions.find((o) => o.value === form.protocol)?.label || form.protocol,
)

const protocolOptions = [
  { label: 'OpenAI', value: 'openai', icon: 'openai' },
  { label: 'OpenAI Response', value: 'openai-response', icon: 'openai-response' },
  { label: 'Gemini', value: 'gemini', icon: 'gemini' },
  { label: 'Anthropic Claude', value: 'anthropic', icon: 'anthropic' },
  // System one 是决策协议（POST /v1/systemone，utils 侧实现是 DecisionsClient），
  // 与对话协议并列出现在「这个供应商按什么协议说话」这一层。
  { label: 'System one', value: 'system-one', icon: 'systemone' },
]
</script>

<template>
  <ReDialog
    v-model="dialogVisible"
    :title="dialogTitle"
    width="700px"
    align-center
    append-to-body
    :close-on-click-modal="false"
    class="provider-modal"
  >
    <template #header>
      <div class="pf-header">
        <button v-if="selectedTemplate" class="pf-back-btn" title="返回模板库" @click="handleBack">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5M12 19l-7-7 7-7" /></svg>
        </button>
        <ProviderLogo v-else :logo="form.logo" :pid="providerType" :name="form.name" size="sm" />
        <div class="pf-header-meta">
          <span class="pf-header-title">
            {{ dialogTitle }}
          </span>
          <!-- 副标题：一眼看清「哪家 / 什么协议 / 打哪个地址」，不用往表单里找 -->
          <span class="pf-header-sub">
            {{ protocolLabel }}<template v-if="form.apiUrl.trim()"> · {{ form.apiUrl.trim() }}</template>
          </span>
          <span v-if="selectedTemplate" class="pf-badge">
            <el-icon :size="11"><Key24Regular /></el-icon>{{ selectedTemplate.name }}
          </span>
        </div>
      </div>
    </template>

    <div class="pf-body">
      <!-- 基本信息 -->
      <div class="pf-line">
        <span class="pf-line-label"><span class="pf-req">*</span>{{ t('settings.models.name') }}</span>
        <div class="pf-line-ctrl">
          <el-input v-model="form.name" :placeholder="t('settings.models.namePlaceholder')" clearable />
        </div>
      </div>

      <!-- 供应商 Logo：显式地址优先；留空由后端按 baseUrl 解析站点图标，再回退品牌图 / 首字母 -->
      <div class="pf-line">
        <span class="pf-line-label">Logo</span>
        <div class="pf-line-ctrl">
          <el-input v-model="form.logo" placeholder="可选，图标地址（留空自动按 baseUrl 解析，失败回退首字母）" clearable />
        </div>
      </div>

      <!-- 本地推理（ONNX）没有对话协议可选：不走上游 HTTP，模型由本地注册表提供 -->
      <div v-if="!isLocalProvider" class="pf-line">
        <span class="pf-line-label"><span class="pf-req">*</span>{{ t('settings.models.protocol') }}</span>
        <div class="pf-line-ctrl">
          <ReSegmented v-model="form.protocol" :options="protocolOptions" block class="pf-seg">
            <template #default="{ item }">
              <el-tooltip :content="item.label" placement="top" :show-after="120">
                <span class="pf-proto-icon">
                  <!-- OpenAI Response = OpenAI 家族：openai logo 右下角挂一个 R 小标 -->
                  <span v-if="item.icon === 'openai-response'" class="pf-proto-stack">
                    <ProviderLogo pid="openai" :name="item.label" :size="18" />
                    <i class="pf-proto-badge">R</i>
                  </span>
                  <!-- System one（决策协议）用通用「分支」图标，不再用 S1 文字块 -->
                  <el-icon v-else-if="item.icon === 'systemone'" :size="18"><BranchFork24Regular /></el-icon>
                  <ProviderLogo v-else :pid="item.icon" :name="item.label" :size="18" />
                </span>
              </el-tooltip>
            </template>
          </ReSegmented>
        </div>
      </div>

      <!--
        ONNX 是纯本地推理，没有远端地址：后端 ai.onnx.base-url 只是占位值，
        这里不再展示/编辑该字段（填 http 地址对本地推理毫无作用）。
        真实位置是 model_root —— 绝对路径只读展示，修改入口是「绑定外部模型目录」
        （走 /api/onnx/external/browse 目录选择器，路径只能选不能填）。
      -->
      <div v-if="isLocalProvider" class="pf-line">
        <span class="pf-line-label">模型根目录</span>
        <div class="pf-line-ctrl">
          <div class="pf-root">
            <el-input
              :model-value="providerModelRoot || '尚未绑定模型目录'"
              readonly
              class="pf-root-input"
            >
              <template #prefix><el-icon :size="14"><Folder24Regular /></el-icon></template>
            </el-input>
            <ReButton @click="externalVisible = true">绑定目录</ReButton>
          </div>
          <p class="pf-note">模型文件实际存放位置；通过目录选择器绑定，不能手工填写。</p>
        </div>
      </div>
      <div v-else-if="isRouterGroupProvider" class="pf-line">
        <span class="pf-line-label">{{ t('settings.models.apiUrl') }}</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            路由组没有真实上游：它不占地址与密钥，成员全部来自模型库。
            成员的顺序与策略（路由策略 / 被限流时 / 延迟 / 全忙 / 上下文）在供应商详情页的「路由组」面板维护。
          </p>
        </div>
      </div>
      <div v-else-if="isFreeChannelProvider" class="pf-line">
        <span class="pf-line-label">{{ t('settings.models.apiUrl') }}</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            免费渠道是渠道管理的统一入口，不需要填地址：模型清单取自渠道管理里所有已开启的模型，
            调用时按所选模型自动切到对应渠道的上游地址与凭据。「从提供商获取模型列表」直接读这份清单。
          </p>
        </div>
      </div>
      <div v-else-if="isKeylessChannelProviderFlag" class="pf-line">
        <span class="pf-line-label">{{ t('settings.models.apiUrl') }}</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            免登录渠道没有上游地址：地址与 Key 都不用填。模型清单由内置对话客户端提供，
            「从提供商获取模型列表」里加进来的模型可以直接在会话中调用。
          </p>
        </div>
      </div>
      <div v-else-if="isWebProvider" class="pf-line">
        <span class="pf-line-label">{{ t('settings.models.apiUrl') }}</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            浏览器推理没有上游地址：模型是前端动态加载的脚本，在浏览器里完成推理，不经服务端转发。
            每个模型在「添加模型」时填写脚本路径（js_path），如 /web-chat/echo-demo.js。
          </p>
        </div>
      </div>

      <!--
        Web 推理脚本（web 供应商专属分区）：内置脚本目录速览，与模型表单
        js_path 下拉同源。web 供应商没有上游地址、不走同步/验钥，模型就是
        这些前端脚本 —— 让「能跑什么脚本、脚本从哪来」在编辑页一眼可见。
      -->
      <template v-if="isWebProvider">
        <button type="button" class="pf-section" :class="{ 'is-open': sectionOpen.webScripts }" :aria-expanded="sectionOpen.webScripts" @click="toggleSection('webScripts')">
          <span>Web 推理脚本</span>
          <span class="pf-web-count">{{ webScriptCatalog.length }} 个内置</span>
          <el-icon :size="12" class="pf-section-arrow"><ChevronDown24Regular /></el-icon>
        </button>
        <div v-show="sectionOpen.webScripts" class="pf-web-list">
          <div v-for="s in webScriptCatalog" :key="s.path" class="pf-web-row" :title="`${s.path} — ${s.description}`">
            <span class="pf-web-name">
              {{ s.label }}
              <i v-if="s.recommended" class="pf-web-rec">推荐</i>
            </span>
            <span class="pf-web-path">{{ s.path }}</span>
            <span class="pf-web-date">{{ s.created }} 入库</span>
          </div>
        </div>
      </template>
      <div v-else class="pf-line">
        <span class="pf-line-label"><span class="pf-req">*</span>{{ t('settings.models.apiUrl') }}</span>
        <div class="pf-line-ctrl">
          <!-- 端点变体切换：同一家厂商的多个接入端点（如火山方舟标准端点 / Coding Plan 端点）。
               切换只回填该端点的默认地址，用户仍可手改；地址被改成未知值时高亮自动取消。 -->
          <div v-if="templateVariants.length" class="pf-variant-row">
            <button type="button" class="pf-variant-btn" :class="{ 'is-active': !activeVariantId }" :title="isTencentTokenhubFamily ? 'TokenHub 国内站端点（tokenhub.tencentmaas.com/v1）' : '模板默认端点'" @click="selectVariant(null)">{{ isTencentTokenhubFamily ? '国内站（广州）' : '默认端点' }}</button>
            <button
              v-for="v in templateVariants"
              :key="v.id"
              type="button"
              class="pf-variant-btn"
              :class="{ 'is-active': activeVariantId === v.id }"
              :title="v.description || v.name"
              @click="selectVariant(v)"
            >{{ v.name }}</button>
          </div>
          <!-- 腾讯 TokenHub 定制提示：Key 与站点绑定，跨站 401；订阅线 Key 与 TokenHub 不通用 -->
          <p v-if="isTencentTokenhubFamily" class="pf-site-hint">
            TokenHub 的 Key 与站点绑定：广州站 Key 调国内站端点、新加坡站 Key 调国际站端点，跨站调用返回 401（401002 Key 不存在/站点不匹配）；TokenPlan / CodingPlan 订阅 Key 与 TokenHub Key 不通用。
          </p>
          <el-input v-model="form.apiUrl" placeholder="https://api.example.com/v1" clearable>
    <template #suffix>
      <el-tooltip content="检测协议" placement="top" :show-after="200">
        <ReButton class="pf-detect-btn" text size="small" :loading="detecting" @click="openDetectProtocol">
          <el-icon :size="14"><Search24Regular /></el-icon>
        </ReButton>
      </el-tooltip>
    </template>
  </el-input>

  <!-- 检测协议：结果直接内联在地址框下方，四个协议各一行（标准端点 + 状态）。
       状态三档：可用（非 404 响应）/ 不支持（404，没有该协议的模型列表端点）/ 连不上（网络异常）。 -->
  <div v-if="detectVisible" class="pf-detect">
    <div v-if="detecting && detectRows.length === 0" class="pf-detect-empty">正在检测…</div>
    <!-- 行可点击：点一下就把该协议的标准端点回填 API 地址、并切到该协议（applyDetectRow） -->
    <div
      v-for="row in detectRows"
      :key="row.protocol"
      class="pf-detect-row"
      :class="['is-' + detectRowState(row), { 'is-applied': appliedProtocol === row.protocol }]"
      @click="applyDetectRow(row)"
    >
      <span v-if="row.icon === 'openai-response'" class="pf-proto-stack">
        <ProviderLogo pid="openai" :name="row.label" :size="18" />
        <i class="pf-proto-badge">R</i>
      </span>
      <el-icon v-else-if="row.icon === 'systemone'" :size="18"><BranchFork24Regular /></el-icon>
      <ProviderLogo v-else :pid="row.icon" :name="row.label" :size="18" />
      <span class="pf-detect-name">{{ row.label }}</span>
      <span class="pf-detect-url">{{ row.url }}</span>
      <span class="pf-detect-state">{{ DETECT_STATE_LABEL[detectRowState(row)] }}</span>
      <span class="pf-detect-msg">{{ row.message }}</span>
      <span v-if="row.ok" class="pf-detect-apply">点击采用</span>
    </div>
    <!-- 自动适配：识别出中转网关时告知余额会按哪套口径自动查询 -->
    <p v-if="detectGateway" class="pf-detect-gateway">
      已识别 {{ detectGateway.label }}：{{ detectGateway.detail }}
    </p>
    <p v-if="detectFoot && detectRows.length" class="pf-detect-foot">{{ detectFoot }}</p>
  </div>
        </div>
      </div>

      <!-- 本地推理（ONNX）：无远程鉴权，凭证即本地模型路径 -->
      <template v-if="isLocalProvider">
        <div class="pf-line">
          <span class="pf-line-label">本地模型路径</span>
          <div class="pf-line-ctrl">
            <el-input v-model="localModelPath" placeholder="留空 = 使用上方模型根目录" clearable />
            <!--
              预览必须给完整绝对路径：后端保存/解析时会把相对值按 user.dir 绝对化，
              这里只显示用户输入的相对值（如 models/onnx）的话，用户既不知道
              真实生效位置在盘上哪里、也没法直接复制去核对/放模型。
              输入已填时它就是路径原样展示（假定用户填的即绝对路径）；
              留空时显示后端解析出的默认模型根（provider.model_root，已是绝对路径）。
            -->
            <p class="pf-note">
              该路径将作为本地推理的「apikey」保存：<code>{{ previewLocalPath }}</code>
              <ReButton
                v-if="previewLocalPath && previewLocalPath !== '（留空）'"
                link
                type="primary"
                class="pf-copy-btn"
                @click="copyPreviewPath"
              >复制</ReButton>
            </p>
            <p class="pf-note">
              未填时的默认模型根（把模型放进这个目录即可被加载）：<code>{{ providerModelRoot || '解析中…' }}</code>
            </p>
          </div>
        </div>

        <!-- 推理设备（本地模型专属）：云端提供商走远程 API，无 CPU/GPU 之分 -->
        <div class="pf-line">
          <span class="pf-line-label">推理设备</span>
          <div class="pf-line-ctrl">
            <ReRadioGroup v-model="form.device">
              <ReRadioButton value="auto">自动</ReRadioButton>
              <ReRadioButton value="cpu">CPU</ReRadioButton>
              <ReRadioButton value="gpu">GPU</ReRadioButton>
            </ReRadioGroup>
            <p class="pf-note">auto 按本机驱动自动判定；选 gpu 缺 CUDA 组件时自动回退 CPU。</p>
          </div>
        </div>
      </template>

      <!-- 账号渠道鉴权：凭据由渠道管理页统一绑定/刷新，表单侧只读回显 + 跳转入口 -->
      <div v-else-if="isChannelProviderFlag" class="pf-line">
        <span class="pf-line-label">账号渠道</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            认证方式：{{ authHint }}。凭据由「渠道管理」页统一绑定、刷新与签到，本表单不采集 API Key。
          </p>
          <div class="pf-inline">
            <ReButton @click="emit('goToChannelManagement')">前往渠道管理页绑定账号</ReButton>
          </div>

          <!-- 已绑定账号回显（编辑态） -->
          <div v-if="channelConnections.length > 0" class="pf-note">
            已绑定
            <strong>{{ channelConnections.reduce((n: number, c: any) => n + (c.connections?.length ?? 0), 0) }}</strong>
            个账号（在渠道管理页可刷新 / 签到 / 删除）
            <ul v-if="channelConnections[0].connections?.length" class="ch-conn-list">
              <li v-for="conn in channelConnections[0].connections" :key="conn.connectionId">
                <span class="ch-conn-label">{{ conn.label || '未命名' }}</span>
                <span class="ch-conn-state" :class="{ 'is-valid': conn.status === 'valid', 'is-stale': conn.status !== 'valid' }">
                  {{ conn.status || '未知' }}
                </span>
              </li>
            </ul>
          </div>
          <p v-else class="pf-note">尚无绑定账号，请前往渠道管理页完成绑定。</p>
        </div>
      </div>

      <!-- 免登录内置渠道：没有 Key 可填，鉴权由渠道客户端自己处理 -->
      <div v-else-if="isKeylessChannelProviderFlag" class="pf-line">
        <span class="pf-line-label">鉴权</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            免登录渠道不采集 API Key：请求由内置客户端按渠道自身的登录态发出。
          </p>
        </div>
      </div>

      <!-- 路由组没有真实上游：不展示地址 / 鉴权，成员与策略在组内维护 -->
      <div v-else-if="isRouterGroupProvider" class="pf-line">
        <span class="pf-line-label">组内配置</span>
        <div class="pf-line-ctrl">
          <p class="pf-note">
            路由组不占有地址与密钥，成员全部来自「已添加的模型库」，选哪个模型由组内策略决定。
          </p>
          <p class="pf-note">
            配置入口：创建或编辑完供应商后，在供应商详情页的「路由组」面板里设置成员、顺序与策略。
          </p>
        </div>
      </div>

      <!-- API 鉴权（远程提供商） -->
      <template v-else>
        <!-- 认证方式：决定 Key 以哪个请求头发出去（Dots 等只认 api-key，不认 Authorization） -->
        <div class="pf-line">
          <span class="pf-line-label">认证方式</span>
          <div class="pf-line-ctrl">
            <!-- 下拉用 ReSelect（@repo/ui），与全站下拉观感一致；
                 layout="default" 会透传默认插槽，因此可自定义「名称 + 说明」两行选项 -->
            <ReSelect
              v-model="form.authMode"
              layout="default"
              class="w-full auth-select"
              placeholder="选择认证方式"
            >
              <ReOption v-for="s in AUTH_SCHEMES" :key="s.value" :label="s.label" :value="s.value">
                <span class="opt-two-line">
                  <span class="opt-main">{{ s.label }}</span>
                  <span class="opt-sub">{{ s.description }}</span>
                </span>
              </ReOption>
            </ReSelect>

            <div v-if="form.authMode === 'custom'" class="pf-pair">
              <el-input v-model="form.authHeader" placeholder="请求头名称，如 api-key" />
              <el-input v-model="form.authPrefix" placeholder="值前缀，留空不加前缀" />
            </div>

            <p class="pf-note">
              实际发送：
              <code v-if="form.authMode === 'bearer'">Authorization: Bearer &lt;你的 Key&gt;</code>
              <code v-else-if="form.authMode === 'none'">（不发送认证头）</code>
              <code v-else>{{ form.authHeader || 'api-key' }}: {{ form.authPrefix }}&lt;你的 Key&gt;</code>
            </p>
          </div>
        </div>

        <div class="pf-line">
          <span class="pf-line-label">{{ isChatGptProvider ? 'Access Token' : 'API Key' }}</span>
          <div class="pf-line-ctrl">
            <div v-if="!isChatGptProvider && isEditMode && form.existingKeyCount > 0" class="pf-note">
              已配置 <strong>{{ form.existingKeyCount }}</strong> 个 Key
              <template v-if="form.existingKeyMask">（{{ form.existingKeyMask }}）</template>
              ，留空保留原配置，填写新值则替换
            </div>
            <div v-if="isChatGptProvider && isEditMode && form.hasExistingAccessToken" class="pf-note">
              已配置 access_token
              <template v-if="form.existingAccessTokenMask">（{{ form.existingAccessTokenMask }}）</template>
              ，留空保留原配置，填写新值则替换
            </div>

            <div v-if="isChatGptProvider" class="pf-keys">
              <div class="key-row">
                <el-input
                  v-model="form.accessToken"
                  placeholder="eyJ...（Codex access_token，不是 sk- API Key）"
                  :type="showAccessToken ? 'text' : 'password'"
                >
                  <template #prefix><el-icon :size="14"><Key24Regular /></el-icon></template>
                  <template #suffix>
                    <button class="key-eye" type="button" @click="showAccessToken = !showAccessToken" :title="showAccessToken ? '隐藏' : '显示'">
                      <el-icon :size="15"><Eye24Regular v-if="!showAccessToken" /><EyeOff24Regular v-else /></el-icon>
                    </button>
                  </template>
                </el-input>
              </div>
              <p class="pf-note">Codex 账号 access_token；account_id 缺失时后端会从 JWT claim 解析。代理仍走下方「代理」设置。</p>
            </div>

            <div v-else class="pf-keys">
              <div v-for="(key, index) in apiKeyList" :key="index" class="key-row">
                <el-input
                  v-model="apiKeyList[index]"
                  placeholder="sk-..."
                  :type="showKey[index] ? 'text' : 'password'"
                >
                  <template #prefix><el-icon :size="14"><Key24Regular /></el-icon></template>
                  <template #suffix>
                    <button class="key-eye" type="button" @click="toggleKey(index)" :title="showKey[index] ? '隐藏' : '显示'">
                      <el-icon :size="15"><Eye24Regular v-if="!showKey[index]" /><EyeOff24Regular v-else /></el-icon>
                    </button>
                  </template>
                </el-input>
                <!-- 每个 Key 行自带一个删除按钮：多行删本行，只剩一行时清空内容 -->
                <button
                  class="key-remove"
                  type="button"
                  :title="apiKeyList.length > 1 ? '删除这个 Key' : '清空这个 Key'"
                  @click="removeApiKeyAt(index)"
                >
                  <el-icon :size="14"><Delete24Regular /></el-icon>
                </button>
                <!-- 该 Key 的配额（AND 条件）：并发 / 余额(USD) / token / 权重，留空=不限 -->
                <div v-if="apiKeyList[index]" class="key-limits">
                  <span class="key-limits-cap">限制</span>
                  <el-input v-model="form.memberLimits[index].concurrency" type="number" placeholder="并发" title="并发上限（留空不限）" />
                  <el-input v-model="form.memberLimits[index].balance" type="number" placeholder="余额$" title="累计成本上限（USD，留空不限）" />
                  <el-input v-model="form.memberLimits[index].token" type="number" placeholder="token" title="累计 token 上限（留空不限）" />
                  <el-input v-model="form.memberLimits[index].weight" type="number" placeholder="权重" title="按权重策略使用（默认 1）" />
                </div>
              </div>
            </div>

            <div v-if="!isChatGptProvider" class="pf-inline">
              <button class="pf-add" type="button" @click="addApiKey">
                <el-icon :size="13"><Add24Regular /></el-icon>添加 Key
              </button>
              <button class="pf-link" type="button" :title="t('settings.models.getApiKey')" @click="handleOpenApiKeyUrl">
                <el-icon :size="13"><Link24Regular /></el-icon>{{ t('settings.models.getApiKey') }}
              </button>
            </div>

            <div v-if="testResult" class="test-result" :class="testResult.success ? 'is-success' : 'is-error'">
              <el-icon :size="15"><CloudCheckmark24Regular v-if="testResult.success" /><CloudArrowDown24Regular v-else /></el-icon>
              <span>{{ testResult.message }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- 高级：请求头 / Key 策略 / 自动限流 / 代理（默认收起，和简洁版式一致）
           只属于云 API；ONNX 纯本地推理没有远端连接，整块隐藏 -->
      <div v-if="!isLocalProvider" class="pf-more">
        <button
          type="button"
          class="pf-more-toggle"
          :aria-expanded="advancedOpen"
          @click="advancedOpen = !advancedOpen"
        >
          <el-icon :size="12" class="pf-more-arrow" :class="{ 'is-open': advancedOpen }">
            <ChevronDown24Regular />
          </el-icon>
          <span>高级</span>
          <!-- 折叠时的摘要：已配项一目了然，不用逐个展开找 -->
          <span v-if="!advancedOpen && advancedSummary.length" class="pf-more-chips">
            <span v-for="item in advancedSummary" :key="item" class="pf-chip">{{ item }}</span>
          </span>
          <span v-else-if="!advancedOpen" class="pf-more-hint">请求头 / 端点 / 限流</span>
        </button>

        <div v-show="advancedOpen" class="pf-more-body">
          <!-- 二级分组可折叠：点击组头收起 / 展开，默认全展开 -->
          <button type="button" class="pf-section" :class="{ 'is-open': sectionOpen.request }" :aria-expanded="sectionOpen.request" @click="toggleSection('request')">
            <span>请求</span>
            <el-icon :size="12" class="pf-section-arrow"><ChevronDown24Regular /></el-icon>
          </button>
          <template v-if="sectionOpen.request">
          <div class="pf-line">
            <span class="pf-line-label">请求头</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.customHeaders" type="textarea" :rows="3"
                :placeholder="t('settings.models.customHeadersPlaceholder')" />
            </div>
          </div>

          <!-- 多协议端点：同一供应商的 OpenAI / Responses / Anthropic 可以各走各的地址 -->
          <div class="pf-line">
            <span class="pf-line-label">端点</span>
            <div class="pf-line-ctrl">
              <div class="pf-endpoint">
                <span class="pf-endpoint-name">OpenAI</span>
                <el-input v-model="form.endpoints.openai" placeholder="留空跟随上游地址" />
              </div>
              <div class="pf-endpoint">
                <span class="pf-endpoint-name">Responses</span>
                <el-input v-model="form.endpoints['openai-response']" placeholder="留空跟随上游地址" />
              </div>
              <div class="pf-endpoint">
                <span class="pf-endpoint-name">Anthropic</span>
                <el-input v-model="form.endpoints.anthropic" placeholder="留空跟随上游地址" />
              </div>
              <p class="pf-note">按模型实际协议选地址；三行都留空就用上面的上游地址。</p>
            </div>
          </div>

          <!-- 用量/指标接口：部分服务商额外提供带价格、延迟的指标端点（如 OpenRouter /models） -->
          <div class="pf-line">
            <span class="pf-line-label">用量接口</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.metricsUrl" placeholder="如 https://openrouter.ai/api/v1/models（留空不拉取）" />
              <p class="pf-note">填了才会从该地址拉价格、上下文等指标；留空表示这家供应商不支持指标拉取。</p>
            </div>
          </div>

          <div class="pf-line">
            <span class="pf-line-label">额外请求体</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.extraBodyText" type="textarea" :rows="3"
                placeholder='并入出站 JSON 的字段，例如 {"prompt_cache_key": "${sessionId}"}' />
              <p class="pf-note">必须是 JSON 对象；会原样并进每次请求体。</p>
            </div>
          </div>

          <div class="pf-line">
            <span class="pf-line-label">透传响应头</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.passthroughResp" placeholder="X-Trace-Id, X-Foo" />
              <p class="pf-note">上游响应里的这些头带回到调用方（多个用逗号分隔）。</p>
            </div>
          </div>

          <div class="pf-line">
            <span class="pf-line-label">透传请求头</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.passthroughReq" placeholder="X-Tenant-Id" />
              <p class="pf-note">调用方带来的这些头原样转给上游（多个用逗号分隔）。</p>
            </div>
          </div>
          </template>

          <!-- 余额：独立分类。查询类型由后端按供应商实际支持情况固定（不可选）；
               Moss 这类「查询令牌 ≠ 渠道 Key」的上游另配余额密钥 -->
          <button type="button" class="pf-section" :class="{ 'is-open': sectionOpen.balance }" :aria-expanded="sectionOpen.balance" @click="toggleSection('balance')">
            <span>余额</span>
            <!-- 摘要徽章：折叠时也能一眼看到这家配了几个余额密钥；未配置时引导展开填写 -->
            <span class="pf-section-badge" :class="{ 'is-empty': !creditKeyCount }">
              {{ creditKeyCount ? `已配 ${creditKeyCount} 个密钥` : '未配置' }}
            </span>
            <el-icon :size="12" class="pf-section-arrow"><ChevronDown24Regular /></el-icon>
          </button>
          <template v-if="sectionOpen.balance">
          <!-- 查询类型：只读展示后端固定下发的主类型 + 有序回落链，用户不可选择 -->
          <div class="pf-line">
            <span class="pf-line-label">查询类型</span>
            <div class="pf-line-ctrl">
              <div class="pf-credit-kind">
                <span class="pf-credit-kind__main" :class="{ 'is-pending': !creditKindLabel }">
                  {{ creditKindLabel || '保存后确定' }}
                </span>
                <span v-if="creditKindLocked" class="pf-credit-kind__tag">厂商官方口径</span>
                <!-- 查询方式：只读展示。账号密码走 CDP 截获令牌；官方 Key 直接用渠道 Key 查余额 -->
                <span v-if="creditKeyReusable" class="pf-credit-kind__tag">官方 Key（与渠道 Key 相同）</span>
                <span v-else-if="canLogin" class="pf-credit-kind__tag">账号密码登录</span>
              </div>
              <div v-if="creditKindFallbackLabels.length" class="pf-credit-chain">
                <span class="pf-credit-chain__label">失败依次回落</span>
                <span v-for="(label, i) in creditKindFallbackLabels" :key="i" class="pf-credit-chain__item">{{ label }}</span>
              </div>
              <!-- 自动识别到开源网关（new-api / sub2api）时给出转内置入口：余额已经按
                   指纹口径解析，转内置再把平台标识 / 图标 / 模板统一 -->
              <p v-if="detectedGatewayTemplateId" class="pf-note">
                已自动识别为 <b>{{ detectedGatewayTemplateLabel }}</b> 网关；转内置只改平台标识（图标 / 模板统一），
                余额仍按该网关口径解析，已填的余额地址 / 字段映射会保留。
                <template v-if="canAdoptGateway">
                  <ReButton link type="primary" size="small" @click="adoptGateway">
                    转为内置{{ detectedGatewayTemplateLabel }}
                  </ReButton>
                </template>
                <template v-else>
                  当前平台已是内置口径。
                  <ReButton v-if="canRevertGateway" link type="info" size="small" @click="revertGateway">
                    改为自定义
                  </ReButton>
                </template>
              </p>
              <p class="pf-note">
                查询口径由后端按这家供应商已实现的能力固定（不可选）：每个 Key 单独查一次，
                前一段算剩余、后一段算已用，总量是两者之和。
                <template v-if="!creditKindLabel">保存后按平台与上游地址确定。</template>
              </p>
              <p v-if="customAvailable" class="pf-note">
                自定义：填下方「接口地址」（billingUrl）与「字段映射」，用「密钥」行的专用余额密钥查询；
                只填密钥也行（后端按登记表与站点指纹自动识别口径）；什么都没填则完全走自动识别。
              </p>
              <p v-if="canLogin" class="pf-note">
                账密登录：点下方「登录」按钮会在页面内打开登录画面（服务端无头浏览器推流），
                在画面里输入上游门户的账号密码完成登录；会话令牌自动截获并追加为余额密钥
                （多账号），账号密码不落库。登记表没收录的上游可在扩展配置里补登录页与
                令牌截获规则（credit_login_url / credit_capture_pattern 等）。
              </p>
            </div>
          </div>
          <!-- 账密登录：点「登录」弹出内嵌浏览器窗口，用户手动登录上游门户，后端截获会话令牌回填 -->
          <div v-if="canLogin" class="pf-line">
            <span class="pf-line-label">门户登录</span>
            <div class="pf-line-ctrl">
              <div class="pf-inline">
                <ReButton type="primary" size="small" :loading="creditLoggingIn" :disabled="!providerId"
                  @click="handleProviderCreditLogin">登录</ReButton>
                <span v-if="!providerId" class="pf-note">保存供应商后可登录</span>
              </div>
              <div v-if="creditLoginResult" class="pf-credit-test"
                :class="creditLoginResult.ok ? 'is-success' : 'is-error'">
                <p v-for="(line, i) in creditLoginResult.lines" :key="i">{{ line }}</p>
              </div>
              <p class="pf-note">
                在内嵌的登录画面里自行输入账号密码（带验证码 / 滑块的站点也能过）；
                令牌失效时回到这里重新登录即可；已有账号可再次登录追加。
              </p>
              <!-- 自动续期：到期前无头回访上游门户静默换新令牌，失败推送告警转人工 -->
              <div class="pf-inline">
                <el-switch v-model="form.creditRenewEnabled" size="small" />
                <span class="pf-note" style="margin: 0;">自动续期</span>
                <template v-if="form.creditRenewEnabled">
                  <ReInputNumber v-model="form.creditRenewAhead" :min="5" :max="1440" :step="5"
                    controls-position="right" placeholder="提前续期(分钟)" class="pf-num" />
                  <ReInputNumber v-model="form.creditRenewInterval" :min="60" :max="10080" :step="60"
                    controls-position="right" placeholder="保活周期(分钟)" class="pf-num" />
                </template>
              </div>
              <p class="pf-note">
                到期前自动用无头浏览器回访上游门户静默续期令牌（提前量默认 30 分钟）；
                无到期时间的令牌按保活周期回访（默认 720 分钟）。续期失败会推送告警，
                回到上方「登录」重新登录即可。
              </p>
            </div>
          </div>
          <div class="pf-line">
            <span class="pf-line-label">密钥</span>
            <div class="pf-line-ctrl">
              <!-- 与 API Key 同一套多行交互：每行一个账号，密码态 + 眼睛切换 + 增删行 -->
              <div class="pf-keys">
                <div v-for="(key, index) in creditKeyList" :key="index" class="key-row">
                  <el-input
                    v-model="creditKeyList[index]"
                    :placeholder="creditKeyReusable ? '留空则直接使用上方 API Key（同一个 Key）' : '余额查询密钥，留空则不查询余额'"
                    :type="showCreditKey[index] ? 'text' : 'password'"
                    :ref="(el: any) => setCreditKeyRef(el, index)"
                  >
                    <template #prefix><el-icon :size="14"><Key24Regular /></el-icon></template>
                    <template #suffix>
                      <button class="key-eye" type="button" @click="toggleCreditKey(index)" :title="showCreditKey[index] ? '隐藏' : '显示'">
                        <el-icon :size="15"><Eye24Regular v-if="!showCreditKey[index]" /><EyeOff24Regular v-else /></el-icon>
                      </button>
                    </template>
                  </el-input>
                  <button
                    class="key-remove"
                    type="button"
                    :title="creditKeyList.length > 1 ? '删除这个密钥' : '清空这个密钥'"
                    @click="removeCreditKeyAt(index)"
                  >
                    <el-icon :size="14"><Delete24Regular /></el-icon>
                  </button>
                </div>
              </div>
              <div class="pf-inline">
                <button class="pf-add" type="button" @click="addCreditKey">
                  <el-icon :size="13"><Add24Regular /></el-icon>添加密钥
                </button>
                <ReButton size="small" plain :loading="creditTesting" @click="handleTestCreditKeys">测试查询</ReButton>
              </div>
              <!-- 试查结果：逐 Key 一行，成功带读数、失败带原因（只读探测，不落库不影响详情页缓存） -->
              <div v-if="creditTestResult" class="pf-credit-test" :class="creditTestResult.ok ? 'is-success' : 'is-error'">
                <p v-for="(line, i) in creditTestResult.lines" :key="i">{{ line }}</p>
              </div>
              <p class="pf-note">
                专用于查余额的令牌，支持多账号：每行一个，逐个查询、分别展示并汇总；
                Moss 填门户 Cookie 里 moss_studio_prod_access_token 的值；
                <template v-if="!creditKeyReusable">留空则不查询余额（不再自动沿用 API Key）。</template>
              </p>
              <p v-if="creditKeyReusable" class="pf-note">
                该上游余额接口直接认渠道 API Key：<b>留空即可查询</b>，不必再填一份；
                已配 Key 时也无需点「登录」。只有在需要过 Cloudflare 等网关时才用登录。
              </p>
              <p v-if="canLogin" class="pf-note">
                账密登录模式下这里无需手填：「登录」按钮截获的会话令牌由后端自动回填，并直接用于余额查询；
                该按钮保留给需要浏览器登录才能过网关的上游。
              </p>
              <p v-if="creditAkSk" class="pf-note">
                AK/SK 签名型供应商可不填余额密钥：配齐下方 AccessKey / SecretKey 即可查余额，读数以「AK/SK」标识。
              </p>
            </div>
          </div>
          <!-- 仅余额接口需要 AK/SK 签名的供应商显示（阿里云 BSS / 火山 Billing / 百度财务 / 七牛）；商汤等不显示 -->
          <div v-if="creditAkSk" class="pf-line">
            <span class="pf-line-label">AccessKey / SecretKey</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.creditAccessKey" type="password" show-password autocomplete="new-password"
                :placeholder="creditAkSk.akPlaceholder" />
              <el-input v-model="form.creditSecretKey" type="password" show-password autocomplete="new-password"
                :placeholder="creditAkSk.skPlaceholder" />
              <p class="pf-note">
                {{ creditAkSk.note }}
              </p>
            </div>
          </div>
          <div class="pf-line">
            <span class="pf-line-label">余额告警阈值</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.creditWarnThreshold" placeholder="如 20；留空不告警" />
              <p class="pf-note">查询到余额 ≤ 该值时推送站内告警；同一供应商 6 小时内最多提醒一次，避免每次刷新都重复打扰。</p>
            </div>
          </div>
          <div class="pf-line">
            <span class="pf-line-label">告警接收人</span>
            <div class="pf-line-ctrl">
              <el-select
                v-model="form.creditWarnReceivers"
                class="pf-receivers"
                multiple
                filterable
                remote
                clearable
                allow-create
                default-first-option
                :remote-method="searchReceiverCandidates"
                :loading="receiverLoading"
                placeholder="输入用户 ID 后回车添加，可粘贴「1,2」批量"
                @visible-change="(v: boolean) => { if (v && !receiverCandidates.length) void searchReceiverCandidates('') }"
                @change="form.creditWarnReceivers = normalizeReceivers($event)"
              >
                <ReOption
                  v-for="item in receiverOptionItems"
                  :key="item.value"
                  :label="item.label"
                  :value="item.value"
                >
                  <span class="pf-receiver-id">{{ item.label }}</span>
                  <span v-if="item.hint" class="pf-receiver-hint">{{ item.hint }}</span>
                </ReOption>
              </el-select>
              <p class="pf-note">填消息中心可投递的用户 ID（正整数，不是登录账号）；下拉搜索最近用过 AI 的用户，也可手输 ID、回车逐个添加或粘贴「1,2」批量录入。留空则只在余额面板提示、不推送。</p>
            </div>
          </div>
          <div class="pf-line">
            <span class="pf-line-label">User-Agent</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.creditUa" placeholder="余额查询 User-Agent（留空用后端默认）">
                <template #suffix>
                  <el-tooltip content="随机填入一个常见浏览器的 User-Agent" placement="top">
                    <el-icon :size="15" class="pf-ua-random" @click="randomCreditUa">
                      <ArrowSync24Regular />
                    </el-icon>
                  </el-tooltip>
                </template>
              </el-input>
              <p class="pf-note">部分上游按 UA 识别客户端；余额接口拒绝时，可点右侧图标随机换一个浏览器 UA，或照抄官方客户端的 UA。</p>
            </div>
          </div>
          <div class="pf-line">
            <span class="pf-line-label">自定义请求头</span>
            <div class="pf-line-ctrl">
              <el-input v-model="form.creditHeadersText" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }"
                placeholder="随余额请求一起发送的额外请求头，每行一个：名称: 值" />
              <p class="pf-note">例如余额接口要求的 Referer、X-Requested-With 等；留空不附加。</p>
            </div>
          </div>
          <!-- 自定义 / 账密登录都可显式配置取数出口：登记表没收录的上游必配接口地址与字段映射 -->
          <template v-if="customAvailable || canLogin">
            <div class="pf-line">
              <span class="pf-line-label">接口地址</span>
              <div class="pf-line-ctrl">
                <el-input v-model="form.creditUrl" placeholder="余额接口地址（留空用供应商上游地址）" />
                <p class="pf-note">余额取数地址（登记表没收录的上游必配）；响应是 JSON 用 JSONPath，是 XML 用 XPath。</p>
              </div>
            </div>
            <div class="pf-line">
              <span class="pf-line-label">字段映射</span>
              <div class="pf-line-ctrl">
                <div v-for="(row, i) in creditMappingRows" :key="i" class="pf-mapping-row">
                  <ReSelect v-model="row.field" class="pf-mapping-field" layout="default">
                    <ReOption v-for="f in CREDIT_FIELDS" :key="f.value" :label="f.label" :value="f.value" />
                  </ReSelect>
                  <el-input v-model="row.expression" class="pf-mapping-expr"
                    placeholder="$.data.available 或 //balance/text()" />
                  <ReButton class="pf-mapping-del" text type="danger" @click="removeCreditMappingRow(i)">删除</ReButton>
                </div>
                <ReButton text type="primary" @click="addCreditMappingRow">+ 添加映射</ReButton>
                <p class="pf-note">
                  左侧是后端组装读数要用的字段（剩余排第一段、已用排第二段、币种只定单位）；
                  右侧表达式以 / 开头按 XPath 解析，否则按 JSONPath 解析。
                </p>
              </div>
            </div>
          </template>
          </template>

          <!-- Key 策略 / 自动限流：Key 的轮换与切换策略，归属 Key 管理而非余额 -->
          <button type="button" class="pf-section" :class="{ 'is-open': sectionOpen.keys }" :aria-expanded="sectionOpen.keys" @click="toggleSection('keys')">
            <span>Key 管理</span>
            <el-icon :size="12" class="pf-section-arrow"><ChevronDown24Regular /></el-icon>
          </button>
          <template v-if="sectionOpen.keys">
          <div class="pf-line">
            <span class="pf-line-label">Key 策略</span>
            <div class="pf-line-ctrl">
              <ReSelect v-model="form.loadStrategy" class="w-full" layout="default" placeholder="选择 Key 轮询策略">
                <ReOption v-for="s in KEY_STRATEGIES" :key="s.name" :label="s.display_name" :value="s.name">
                  <span class="opt-two-line">
                    <span class="opt-main">{{ s.display_name }}</span>
                    <span class="opt-sub">{{ s.description }}</span>
                  </span>
                </ReOption>
              </ReSelect>
            </div>
          </div>

          <div class="pf-line">
            <span class="pf-line-label">自动限流</span>
            <div class="pf-line-ctrl pf-inline">
              <el-switch v-model="form.autoSwitchOnRateLimit" />
              <span class="pf-note">触发限流时自动切换到下一个可用 Key</span>
            </div>
          </div>

          </template>

          <button type="button" class="pf-section" :class="{ 'is-open': sectionOpen.network }" :aria-expanded="sectionOpen.network" @click="toggleSection('network')">
            <span>网络与限流</span>
            <el-icon :size="12" class="pf-section-arrow"><ChevronDown24Regular /></el-icon>
          </button>
          <template v-if="sectionOpen.network">

          <div class="pf-line">
            <span class="pf-line-label">代理</span>
            <div class="pf-line-ctrl">
              <ReRadioGroup v-model="proxyMode">
                <ReRadioButton value="none">直连</ReRadioButton>
                <ReRadioButton value="custom">自定义</ReRadioButton>
              </ReRadioGroup>
              <el-input
                v-if="proxyMode === 'custom'"
                v-model="form.proxyUrl"
                placeholder="http://127.0.0.1:7890"
              />
              <p v-else class="pf-note">留空即直连上游，不走代理。</p>
            </div>
          </div>

          <!-- 供应商级限流：同一个供应商下所有 Key 共用这三项配额 -->
          <div class="pf-line">
            <span class="pf-line-label">开发上限</span>
            <div class="pf-line-ctrl">
              <ReInputNumber v-model="form.maxConcurrency" :min="0" :step="1" controls-position="right"
                placeholder="不限制" class="pf-num" />
              <p class="pf-note">同一时间最多几个请求打到这家上游；0 或留空 = 不限制。</p>
            </div>
          </div>

          <div class="pf-line">
            <span class="pf-line-label">同时使用的账号数</span>
            <div class="pf-line-ctrl">
              <ReInputNumber v-model="form.maxAccounts" :min="0" :step="1" controls-position="right"
                placeholder="不限制" class="pf-num" />
              <p class="pf-note">只启用地前 N 个 Key 轮换；0 或留空 = 全部启用。</p>
            </div>
          </div>

          <div class="pf-line">
            <span class="pf-line-label">每分钟请求数</span>
            <div class="pf-line-ctrl">
              <ReInputNumber v-model="form.rpm" :min="0" :step="1" controls-position="right"
                placeholder="不限制" class="pf-num" />
              <p class="pf-note">同一供应商每分钟最多几次请求；0 或留空 = 不限制。</p>
            </div>
          </div>
          </template>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="pf-footer">
        <span v-if="testing" class="pf-testing">连接测试中…</span>
        <span v-else-if="previewLoading" class="pf-testing">{{ t('settings.providerDetail.fetchPreviewing') }}</span>
        <!-- 试拉结果：条数 + 前几个模型名；失败给原因，指导改地址 / Key -->
        <div v-else-if="previewResult" class="pf-preview" :class="previewResult.ok ? 'is-ok' : 'is-bad'">
          <span v-for="line in previewResult.lines" :key="line" class="pf-preview-line">{{ line }}</span>
        </div>
        <div class="pf-footer-btns">
          <ReButton @click="dialogVisible = false">取消</ReButton>
          <!-- 免登录渠道没有上游地址与 Key：连接测试必然报「请先填写地址」，直接不给入口；
               验证方式是用「从提供商获取模型列表」，它能列出内置客户端返回的模型 -->
          <ReButton v-if="!isLocalProvider && !isKeylessChannelProviderFlag && !isChatGptProvider" :loading="testing" @click="handleTestConnection">测试连接</ReButton>
          <ReButton v-if="!isLocalProvider && !isKeylessChannelProviderFlag && !isChatGptProvider" :loading="previewLoading" @click="handleFetchPreview">
            {{ t('settings.providerDetail.fetchPreview') }}
          </ReButton>
          <ReButton type="primary" @click="handleSave">保存</ReButton>
        </div>
      </div>
    </template>

    <!-- ONNX 外部目录绑定：路径只能在这里经目录选择器选取，入口在模型根目录旁 -->
    <OnnxExternalDialog v-model="externalVisible" @saved="onExternalSaved" />

    <!-- 账密登录实时画面：远程=服务端浏览器推流到 iframe；本机=服务端已直接弹出有头窗口 -->
    <ReDialog
      v-model="liveLogin.visible"
      title="上游门户登录"
      width="940px"
      align-center
      append-to-body
      :close-on-click-modal="false"
      class="pf-live-modal"
      @close="closeLiveLogin"
    >
      <div class="pf-live-login">
        <iframe
          v-if="liveLogin.mode !== 'local' && liveLogin.liveUrl"
          :src="liveLogin.liveUrl"
          class="pf-live-frame"
          title="上游门户登录画面"
          referrerpolicy="no-referrer"
        />
        <p class="pf-live-hint">
          <template v-if="liveLogin.status === 'success'">登录成功，正在同步余额密钥…</template>
          <template v-else-if="liveLogin.mode === 'local'">后端与当前页面在同一台机器，已在服务器桌面弹出浏览器登录窗口——请在该窗口完成登录；成功后本页会自动收到结果，令牌追加为余额密钥。</template>
          <template v-else-if="liveLogin.status === 'pending'">在上方画面里完成登录；成功后本页会自动收到结果，令牌追加为余额密钥。</template>
          <template v-else-if="liveLogin.message">{{ liveLogin.message }}</template>
        </p>
      </div>
    </ReDialog>
  </ReDialog>
</template>

<style scoped>
/* --mp-* 令牌原定义在 src/styles/modern-polish.css，但该文件在整个仓库里并不存在
   （main.js 也从未引入），所以 --mp-radius / -sm / -lg / --mp-shadow-pop 全是取不到值的
   空令牌：var() 无回退值时整条声明失效，圆角/阴影直接掉回初始值。
   已统一到本项目实际在用的 --el-radius-* 刻度（sm 6 / md 8 / lg 12 / xl 16）。 */
.pf-header {
  display: flex;
  align-items: center;
  gap: 12px;
}
.pf-header-meta { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
/* 头部副标题：协议 + 上游地址，长地址截断，避免把标题挤成两行 */
.pf-header-sub {
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
  max-width: 460px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pf-header-title {
  text-align: left;
  font-size: 14px;
  font-weight: 700;
  color: var(--el-text-color-primary);
  line-height: 1.3;
}
.pf-back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  background: var(--el-border-color-light);
  color: var(--el-text-color-regular);
  border-radius: var(--el-radius-md, 8px);
  cursor: pointer;
  transition: all 0.15s ease;
  flex-shrink: 0;
}
.pf-back-btn:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.pf-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  align-self: flex-start;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  padding: 2px 8px;
  border-radius: var(--el-border-radius-round);
  max-width: 160px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/*
 * 滚动交给外层 .l-dialog__body（LDialog 里已设 flex:1 / min-height:0 / overflow-y:auto）。
 * 这里不要再设 max-height + overflow，否则会形成「双层滚动容器」：
 * 表单被硬卡在 64vh，卡片自身 overflow:hidden 再把内容裁掉。
 *
 * 版式（2026-11-12）：对齐「简洁表单」口径 —— 左侧标签 + 右侧控件同行，
 * 不再用带图标头的分区卡片；高级项收进「高级」折叠区。
 */
.pf-body {
  padding: 2px 2px 6px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* 一行：左标签（右对齐）+ 右控件 */
.pf-line {
  display: grid;
  grid-template-columns: 110px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}
.pf-line-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
  line-height: 20px;
  padding-top: 6px;
  text-align: right;
  white-space: normal;
}
.pf-line-ctrl {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.pf-line-ctrl.pf-inline { flex-direction: row; align-items: center; gap: 8px; flex-wrap: wrap; }
/* 告警接收人多选：占满控制列宽度，已选 ID 以标签呈现，可逐个移除 */
.pf-receivers { width: 100%; }
/* 候选项：左侧用户 ID，右侧最近活跃时间弱化展示 */
.pf-receiver-id { font-variant-numeric: tabular-nums; }
.pf-receiver-hint {
  float: right;
  margin-left: 12px;
  font-size: 11px;
  color: var(--text-tertiary, var(--el-text-color-placeholder));
}
/* 余额 UA 输入框右侧的「随机换一个 UA」图标 */
.pf-ua-random {
  cursor: pointer;
  color: var(--el-text-color-secondary);
  transition: color 0.15s;
}
.pf-ua-random:hover { color: var(--el-color-primary); }
.pf-note {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.pf-note code {
  font-family: Consolas, Monaco, 'Courier New', monospace;
  font-size: 11px;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--el-color-primary);
  word-break: break-all;
}
.pf-note strong { color: var(--el-text-color-primary); }
/* 并排两张输入（自定义认证头名 / 前缀） */
.pf-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
/* 多协议端点：协议名 + 地址一行 */
.pf-endpoint { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 8px; align-items: center; }
.pf-endpoint-name { font-size: 12px; color: var(--el-text-color-secondary); }
/* 自定义余额映射行：左字段下拉、右表达式、行尾删除按钮 */
.pf-mapping-row { display: grid; grid-template-columns: 110px minmax(0, 1fr) auto; gap: 8px; align-items: center; }
.pf-mapping-field { width: 110px; }
/* 限流三项：数字框不铺满整行 */
.pf-num { width: 160px; }
/* 必填标记：只在真正会挡住保存的字段上出现 */
.pf-req { color: var(--el-color-danger); margin-right: 4px; }
/* 协议分段器：四个协议一行铺满，比下拉少一次点击 */
.pf-seg { width: 100%; }
.pf-seg :deep(.el-segmented__item-label) {
  display: inline-flex; align-items: center; justify-content: center;
  padding: 0 4px;
}
/* 输入框聚焦不弹高亮：相关样式已全部移除，聚焦前后视觉一致 */
/* ONNX 模型根目录：只读输入 + 绑定按钮并排 */
.pf-root { display: flex; gap: 8px; align-items: stretch; }
.pf-root-input { flex: 1; }

/* 高级折叠 */
.pf-more { border-top: 1px solid var(--el-border-color-lighter); padding-top: 6px; }
.pf-more-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  padding: 4px 0;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
}
.pf-more-toggle:hover { color: var(--el-color-primary); }
/* 折叠态摘要：已配项用轻量 chip 呈现，扫一眼就知道有没有配过 */
.pf-more-chips { display: inline-flex; align-items: center; gap: 4px; margin-left: 4px; flex-wrap: wrap; }
.pf-chip {
  font-size: 11px; line-height: 18px; padding: 0 7px; border-radius: 9px;
  color: var(--el-color-primary); background: var(--el-color-primary-light-9);
}
.pf-more-hint { margin-left: 4px; font-size: 11px; color: var(--el-text-color-disabled); }
/* 高级区分组标题：请求 / 余额 / Key 管理 / 网络与限流。
   做成可点击的折叠头：右侧横线延伸 + 箭头旋转提示开合，不加边框噪音 */
.pf-section {
  display: flex; align-items: center; gap: 4px;
  width: 100%; margin-top: 4px; padding: 2px 0;
  font-size: 11px; font-weight: 600; letter-spacing: .04em;
  color: var(--el-text-color-secondary);
  background: transparent; border: none; cursor: pointer;
  transition: color 0.15s ease;
}
.pf-section:hover { color: var(--el-color-primary); }
.pf-section::after {
  content: ''; flex: 1; height: 1px;
  background: var(--el-border-color-lighter);
}
.pf-section-arrow {
  flex-shrink: 0; color: var(--el-text-color-disabled);
  transition: transform 0.18s ease;
}
.pf-section.is-open .pf-section-arrow { transform: rotate(180deg); }
/* Web 推理脚本分区（web 供应商专属）：目录速览，与模型表单 js_path 下拉同源 */
.pf-web-count {
  flex-shrink: 0;
  margin-left: 2px;
  font-size: 10.5px;
  font-weight: 400;
  letter-spacing: 0;
  color: var(--el-text-color-placeholder);
}
.pf-web-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 2px 0 6px;
}
.pf-web-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 24px;
  font-size: 12px;
}
.pf-web-name {
  flex-shrink: 0;
  width: 220px;
  color: var(--el-text-color-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pf-web-rec {
  display: inline-block;
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10px;
  font-style: normal;
  line-height: 16px;
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  vertical-align: 1px;
}
.pf-web-path {
  flex: 1;
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  color: var(--el-text-color-placeholder);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pf-web-date {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--el-text-color-placeholder);
}
/* 余额分区标题右侧的摘要徽章：配了几把密钥一眼可见；未配置时用警告色轻提示 */
.pf-section-badge {
  flex-shrink: 0;
  margin-left: 2px;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--el-color-success-dark-2);
  background: var(--el-color-success-light-9);
  border: 1px solid color-mix(in srgb, var(--el-color-success) 25%, transparent);
}
.pf-section-badge.is-empty {
  color: var(--el-color-warning-dark-2);
  background: var(--el-color-warning-light-9);
  border-color: color-mix(in srgb, var(--el-color-warning) 30%, transparent);
}
.pf-more-arrow { transition: transform 0.18s ease; }
.pf-more-arrow.is-open { transform: rotate(180deg); }
.pf-more-body { display: flex; flex-direction: column; gap: 10px; padding-top: 6px; }

/* ReSelect（@repo/ui）自带 modern 样式，用 :not(.re-select) 把它排除在本文件的
   通用输入框覆盖之外，避免两套圆角/边框规则互相打架 */
.pf-body :deep(.el-input__wrapper),
.pf-body :deep(.el-textarea__inner),
.pf-body :deep(.el-select:not(.re-select) .el-select__wrapper) {
  border-radius: 6px;
}
.pf-body :deep(.el-input__prefix) { color: var(--el-text-color-disabled); }
/* ReSelect 触发栏铺满容器（组件默认 display:block，这里只保证宽度） */
.auth-select { width: 100%; }

/* Key 管理 */
.pf-keys { display: flex; flex-direction: column; gap: 6px; }
.key-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.key-row .el-input { flex: 1; }
/* 每个 Key 的配额：独占一行、四格等宽，留空表示该项不限 */
.key-limits { flex-basis: 100%; display: flex; align-items: center; gap: 6px; margin: -2px 0 4px 22px; }
.key-limits-cap { font-size: 11px; color: var(--el-text-color-secondary); white-space: nowrap; }
.key-limits .el-input { flex: 1 1 0; min-width: 0; }
.key-eye {
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--el-text-color-disabled);
  display: inline-flex;
  padding: 4px;
  border-radius: 4px;
  transition: all 0.15s ease;
}
.key-eye:hover { color: var(--el-text-color-primary); background: var(--el-fill-color-light); }
.key-remove {
  border: none;
  background: transparent;
  cursor: pointer;
  color: var(--el-text-color-disabled);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 4px;
  transition: all 0.15s ease;
  flex-shrink: 0;
}
.key-remove:hover { color: var(--el-color-danger); background: var(--el-color-danger-light-9); }

/* 添加 Key / 获取 Key：轻量文字按钮，和简洁版式一致 */
.pf-add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 1px dashed var(--el-border-color);
  background: transparent;
  color: var(--el-text-color-regular);
  font-size: 12px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
}
.pf-add:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
/* 「添加 Key」旁的纯图标删除按钮 */
.pf-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px dashed var(--el-border-color);
  border-radius: 6px;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  transition: all 0.15s ease;
}
.pf-remove:hover {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}.pf-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: none;
  background: transparent;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  cursor: pointer;
  padding: 4px 2px;
}
.pf-link:hover { color: var(--el-color-primary); }
.pf-copy-btn { margin-left: 6px; font-size: 11px; }

/* 账号渠道：已绑定账号列表 */
.ch-conn-list { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.ch-conn-list li { display: flex; align-items: center; gap: 6px; }
.ch-conn-label { color: var(--el-text-color-regular); }
.ch-conn-state { font-size: 11px; padding: 0 5px; border-radius: 4px; background: var(--el-fill-color); }
.ch-conn-state.is-valid { color: var(--el-color-success); background: var(--el-color-success-light-9); }
.ch-conn-state.is-stale { color: var(--el-color-warning); background: var(--el-color-warning-light-9); }

.test-result {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  animation: pf-fade-in 0.25s ease;
  border: 1px solid transparent;
}
.test-result.is-success {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success-dark-2);
  border-color: color-mix(in srgb, var(--el-color-success) 30%, transparent);
}
.test-result.is-error {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger-dark-2);
  border-color: color-mix(in srgb, var(--el-color-danger) 30%, transparent);
}

/* 余额密钥试查结果：与连接测试同族的浅底色块，逐 Key 一行（成功带读数、失败带原因） */
.pf-credit-test {
  margin-top: 6px;
  padding: 8px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  line-height: 1.7;
  animation: pf-fade-in 0.25s ease;
  border: 1px solid transparent;
}
.pf-credit-test p { margin: 0; }
.pf-credit-test.is-success {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success-dark-2);
  border-color: color-mix(in srgb, var(--el-color-success) 30%, transparent);
}
.pf-credit-test.is-error {
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger-dark-2);
  border-color: color-mix(in srgb, var(--el-color-danger) 30%, transparent);
}

/* 查询类型只读展示：主类型 + 官方标记 + 有序回落链（类型由后端固定，用户不可选） */
.pf-credit-kind {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.pf-credit-kind__main {
  font-size: 13px;
  font-weight: 600;
  line-height: 20px;
  color: var(--el-text-color-primary);
}
.pf-credit-kind__main.is-pending {
  font-weight: 400;
  color: var(--el-text-color-placeholder);
}
.pf-credit-kind__tag {
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
}
.pf-credit-chain {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  line-height: 18px;
}
.pf-credit-chain__label { color: var(--el-text-color-secondary); }
.pf-credit-chain__item {
  padding: 0 7px;
  border-radius: 4px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
}

/* 账密登录实时画面弹层：iframe 内嵌服务端推流的无头浏览器画面 */
.pf-live-login {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pf-live-frame {
  width: 100%;
  height: 620px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--bg-container);
}
.pf-live-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

@keyframes pf-fade-in {
  from { opacity: 0; transform: translateY(-4px); }
  to { opacity: 1; transform: translateY(0); }
}

.opt-two-line { display: flex; flex-direction: column; gap: 2px; line-height: 1.3; }
.opt-main { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.opt-sub { font-size: 11px; color: var(--el-text-color-regular); }

/* 底部 */
.pf-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
}
.pf-testing { font-size: 12px; color: var(--el-color-primary); }
.pf-footer-btns { display: flex; justify-content: flex-end; gap: 10px; margin-left: auto; }
/* 试拉结果：压在页脚左侧，最多看 9 行，再多的用 … 收住 */
.pf-preview {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  max-height: 172px;
  overflow: auto;
  font-size: 12px;
  line-height: 1.6;
}
.pf-preview.is-ok { color: var(--el-color-success); }
.pf-preview.is-bad { color: var(--el-color-danger); }
.pf-preview-line { word-break: break-all; }
/* 按钮配色回归 Element Plus 默认：此前这里自造了背景色 / 边框色 / 主色阴影，
   与全局按钮口径不一致（悬停还会整块变色）。 */
.pf-proto-icon { display: inline-flex; align-items: center; justify-content: center; }
/* OpenAI Response：openai logo + 右下角 R 小标（同一品牌家族，只是 Responses 变体） */
.pf-proto-stack { position: relative; display: inline-flex; align-items: center; justify-content: center; }
.pf-proto-badge {
  position: absolute; right: -5px; bottom: -5px;
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 11px; height: 11px; padding: 0 2px; border-radius: 6px;
  background: var(--el-fill-color-blank); color: var(--el-color-primary);
  border: 1px solid var(--el-color-primary-light-5);
  font-size: 8px; line-height: 1; font-weight: 700; font-style: normal;
}
/* 选中态底色是主题色：图标统一反白，彩色品牌图才不会糊在蓝底上 */
.pf-seg :deep(.el-segmented__item.is-selected .pf-proto-icon img) {
  filter: brightness(0) invert(1);
}
.pf-seg :deep(.el-segmented__item.is-selected) .pf-proto-icon .avatar-auto {
  color: var(--el-color-white, #ffffff);
  background: transparent !important;
}
/* 选中态的小标反过来：白底蓝字，压在主题色底上依然看得清 */
.pf-seg :deep(.el-segmented__item.is-selected) .pf-proto-badge {
  background: var(--el-color-white, #ffffff);
  color: var(--el-color-primary);
  border-color: var(--el-color-white, #ffffff);
}
/* 端点变体切换：小药丸按钮排，选中用主色描边（与检测协议行的「已采用」同语言） */
.pf-variant-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.pf-variant-btn {
  padding: 3px 10px; font-size: 12px; line-height: 18px; cursor: pointer;
  border: 1px solid var(--el-border-color); border-radius: 999px;
  background: var(--el-fill-color-blank, #fff); color: var(--el-text-color-regular);
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}
.pf-variant-btn:hover { border-color: var(--el-color-primary-light-5); color: var(--el-color-primary); }
.pf-variant-btn.is-active {
  border-color: var(--el-color-primary); color: var(--el-color-primary);
  background: var(--el-color-primary-light-9); font-weight: 600;
}
/* 腾讯 TokenHub 双站点提示：小字次要色，紧贴站点切换按钮下方 */
.pf-site-hint { margin: 2px 0 4px; font-size: 12px; line-height: 1.6; color: var(--el-text-color-secondary); }
.pf-detect-btn { border: none; padding: 0 4px; }
.pf-detect { display: flex; flex-direction: column; gap: 8px; }
.pf-detect-empty { padding: 12px 0; color: var(--el-text-color-secondary); }
.pf-detect-row {
  display: flex; align-items: center; gap: 10px; padding: 9px 12px;
  border: 1px solid var(--el-border-color-lighter); border-radius: 8px;
  cursor: pointer; transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
/* 行可点：hover 提示可选用；已采用的行用主色描边固定住 */
.pf-detect-row:hover { border-color: var(--el-color-primary-light-5); }
.pf-detect-row.is-applied { border-color: var(--el-color-primary); box-shadow: 0 0 0 1px var(--el-color-primary) inset; }
.pf-detect-apply { flex: none; font-size: 11px; color: var(--el-color-primary); white-space: nowrap; }
.pf-detect-row.is-ok { border-color: var(--el-color-success-light-5); background: var(--el-color-success-light-9); }
/* 404 是正常结论（这个地址就是没有该协议的端点），用中性色，不要报警色 */
.pf-detect-row.is-na { border-color: var(--el-border-color-lighter); background: var(--el-fill-color-lighter); }
.pf-detect-row.is-bad { border-color: var(--el-color-danger-light-5); background: var(--el-color-danger-light-9); }
.pf-detect-name { font-size: 13px; font-weight: 600; min-width: 128px; }
.pf-detect-url { font-size: 11px; color: var(--el-text-color-secondary); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pf-detect-state { font-size: 12px; padding: 1px 8px; border-radius: 999px; color: var(--el-color-white, #ffffff); flex: none; }
.pf-detect-row.is-ok .pf-detect-state { background: var(--el-color-success); }
.pf-detect-row.is-na .pf-detect-state { background: var(--el-text-color-secondary); }
.pf-detect-row.is-bad .pf-detect-state { background: var(--el-color-danger); }
.pf-detect-msg { font-size: 12px; color: var(--el-text-color-secondary); }
.pf-detect-foot { margin: 10px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
/* 自动适配识别出的网关：一行说明余额会按哪套口径自动查询 */
.pf-detect-gateway { margin: 2px 0 0; font-size: 12px; color: var(--el-color-primary); }
</style>

<style>
/* 弹框在 body 下（teleport），scoped 打不到，这里非 scoped 限定 .provider-modal。
   聚焦相关样式已全部删除，聚焦前后不改变描边与颜色。 */

/* 认证方式 / Key 策略的下拉项是「名称 + 说明」两行。
   ReSelect 组件内部固定绑定自己的 popper-class（re-select__popper--rich），
   外部传入的 popper-class 不会落到弹层上，所以不能按弹层类名限制定位；
   这里用 :has() 直接锁定含两行内容的选项，把默认 34px 的单行高度撑成两行高度，
   否则两行文字会被压进一行的高度里，看起来挤成一块。
   !important 用于压过 ReSelect 内部 .re-select[data-v-*] .el-select-dropdown__item。 */
.el-select-dropdown__item:has(.opt-two-line) {
  height: auto !important;
  min-height: 0 !important;
  line-height: 1.5 !important;
  padding: 7px 12px !important;
}
.el-select-dropdown__item:has(.opt-two-line) .opt-two-line {
  gap: 3px;
}
</style>
