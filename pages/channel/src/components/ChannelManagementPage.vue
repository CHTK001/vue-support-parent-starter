<script setup lang="ts">
// 渠道管理页（全部登录用户，数据按 userId 隔离）。
//
// 设计原则：
// - 只展示 dsh-our-free-model 仓库的账号类渠道（Cline / Qoder / Trae / Gemini），
//   通过后端 /api/channels 拉取；前端不硬编码渠道清单，新增 SPI 实现即可自动呈现。
// - 账号连接按当前用户隔离：每个人看到的都是自己绑定的账号。
// - 每个渠道卡片呈现：
//     ① 渠道总开关（PUT /api/channels/{ch}/enabled）
//     ② 账号连接列表（绑定 / 刷新 / 签到 / 删除）
//     ③ 模型拉取 + 单模型开关（PUT /api/channels/{ch}/models/{m}/enabled）
// - 绑定交互：点「绑定账号」→ 弹窗 + 自动打开授权页（或显示二维码）→
//   后端 SSE 持续等待 → 拿到凭据自动关窗并刷新列表。用户不需要粘贴回调地址；
//   TRAE / Gemini / LobsterAI 由后端本地监听回环端口接收浏览器跳转；
//   Loomy 走微信扫码（官方授权页 + 弹窗内二维码），不收集手机号。
// - 自动签到走后端 ChannelCheckinTask，前端「签到」按钮仅做手动补一次。

import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { isAdmin, message } from '@repo/core'
import ReDialog from '@repo/ui/re-dialog'
import {
  // @element-plus/icons-vue 导出的名字**没有 Icon 后缀**（Refresh / Plus / Delete /
  // Connection / DataAnalysis）。此前按「XxxIcon」写，构建直接报 MISSING_EXPORT，
  // 整个应用打不出包。这里用 `as XxxIcon` 起别名，模板里的标签名保持不变。
  Plus as PlusIcon,
  Delete as DeleteIcon,
  Connection as ConnectionIcon,
  DataAnalysis as DataAnalysisIcon,
  Setting as SettingIcon,
  Picture as PictureIcon,
  ArrowDown as ArrowDownIcon,
  ArrowRight as ArrowRightIcon,
  Link as LinkIcon,
  Search as SearchIcon,
  ChatDotRound as ChatDotRoundIcon,
} from '@element-plus/icons-vue'
import { channelApi } from '../channelApi'
import type {
  ChannelSummary,
  ChannelConnectionSummary,
  ChannelHealthLogPoint,
  ChannelHealthState,
  ChannelAccount,
  MagpieProvider,
  MagpieQuota,
} from '../channelApi'
import ReButton from '@repo/ui/re-button'
import ReButtonGroup from '@repo/ui/re-button-group'
import ReTabs from '@repo/ui/re-tabs'
import ChannelAccountDialog from './ChannelAccountDialog.vue'
import MagpieAccountBindDialog from './MagpieAccountBindDialog.vue'
import MagpieGatewaySettingsDialog from './MagpieGatewaySettingsDialog.vue'
import MagpieProviderPanel from './MagpieProviderPanel.vue'
import MagpiePluginPanel from './MagpiePluginPanel.vue'
import { magpieOwnedOf, type MagpieOwnedVendor } from '../magpieOwnership'
import { MAGPIE_KEY_ONLY_REASON, magpieCanSignin } from '../magpieSignin'
import {
  MAGPIE_PLUGIN_CHANNELS,
  magpiePluginOfProviders,
  magpiePluginOfSpec,
  type MagpiePluginChannel,
} from '../magpiePlugins'

// 各渠道的官方图标（本地落地的品牌资源）。
// 有官方 SVG/ICO 的渠道用图标；没有公开官方资源的渠道（Qoder / Raccoon / Loomy…）
// 用品牌色圆角徽标 + 首字母兜底，保证视觉一致性。
import clineIcon from '../assets/channel-icons/cline.svg'
import traeIcon from '../assets/channel-icons/trae.svg'
import opencodeIcon from '../assets/channel-icons/opencode.svg'
import geminiIcon from '../assets/channel-icons/gemini.svg'
import minimaxIcon from '../assets/channel-icons/minimax.ico'
import zcodeIcon from '../assets/channel-icons/zcode.ico'
import lobsteraiIcon from '../assets/channel-icons/lobsterai.ico'
import raccoonIcon from '../assets/channel-icons/raccoon.ico'
// 免登录渠道：DuckDuckGo 走 SSE 免登录，对话与出图同一家
import duckduckgoIcon from '../assets/channel-icons/duckduckgo.svg'
// 图片生成渠道：Pollinations 免登录
import pollinationsIcon from '../assets/channel-icons/pollinations.ico'
// Qwen Code：通义千问官方图标（与 apps 供应商图库同源）
import qwenIcon from '../assets/channel-icons/qwen.png'
// 这三个图标来自 Magpie 自带的品牌图（/icons/…），和网关里的上游列表同源，
// 渠道页与网关页才不会同一家出现两种标记。
import qoderIcon from '../assets/channel-icons/qoder.svg'
import workbuddyIcon from '../assets/channel-icons/workbuddy.svg'
import magpieIcon from '../assets/channel-icons/magpie.svg'
import kiloIcon from '../assets/channel-icons/kilo.svg'
import { ReOption } from '@repo/ui/re-kit'
import ReEmpty from '@repo/ui/re-empty'

/** 渠道品牌外观：官方图标（可选）+ 品牌色 + 徽标字形 */
interface ChannelBrand {
  /** 官方图标资源 URL；缺省时用 brandColor/glyph 渲染徽标 */
  icon?: string
  /** 品牌主色（徽标底色 / 状态点缀） */
  color: string
  /** 徽标字形（无官方图标时用首字母） */
  glyph: string
  /** 登录方式短标签（展示用） */
  method?: string
  /** 免费渠道（免登录 / 免费授权），页头展示「免费」徽标 */
  free?: boolean
}

// channel id（后端 @Spi 别名，小写）→ 品牌外观
const CHANNEL_BRANDS: Record<string, ChannelBrand> = {
  cline: { icon: clineIcon, color: '#6E4FFF', glyph: 'C', method: '设备码' },
  qoder: { icon: qoderIcon, color: '#4F6BFF', glyph: 'Q', method: '设备码' },
  'qoder-cn': { icon: qoderIcon, color: '#F59E0B', glyph: 'Q', method: '设备码' }, // 国内变体用琥珀金区分
  trae: { icon: traeIcon, color: '#0F766E', glyph: 'T', method: '浏览器授权' },
  gemini: { icon: geminiIcon, color: '#8E75B2', glyph: 'G', method: '浏览器授权' },
  minimax: { icon: minimaxIcon, color: '#F5701A', glyph: 'M', method: '设备码' },
  zcode: { icon: zcodeIcon, color: '#0C5CFF', glyph: 'Z', method: '浏览器授权' },
  raccoon: { icon: raccoonIcon, color: '#0FA47F', glyph: 'R', method: '扫码' },
  // Kilo 免费池：登录方式由后端给（keyless），这里只补官方图标
  kilo: { icon: kiloIcon, color: '#F97316', glyph: 'K', free: true },
  loomy: { color: '#2B7DE9', glyph: 'L', method: '微信扫码' },
  lobsterai: { icon: lobsteraiIcon, color: '#F03D64', glyph: 'L', method: '浏览器授权' },
  opencode: { icon: opencodeIcon, color: '#111827', glyph: 'O', method: 'API Key' },
  // SCNet 超算互联网：OpenAI 兼容 + API Key；无官方图标资源，用品牌蓝徽标兜底
  scnet: { color: '#1D6FF2', glyph: 'S', method: 'API Key' },
  workbuddy: { icon: workbuddyIcon, color: '#5A4FF3', glyph: 'W', method: '浏览器授权' },
  // Magpie 统一网关：本机 / Docker 常驻，凭据是「网关地址 + 网关 key」
  magpie: { icon: magpieIcon, color: '#0EA5A4', glyph: 'M', method: 'API Key' },
  // ChatClient 免登录渠道：官方 DuckDuckGo 图标
  'chat-duckduckgo': { icon: duckduckgoIcon, color: '#DE5833', glyph: 'D', method: '免登录', free: true },
  // Pollinations 文本对话：与生图渠道同源官方图标（匿名层免登录）
  'chat-pollinations': { icon: pollinationsIcon, color: '#7C3AED', glyph: 'P', method: '免登录', free: true },
  // 自定义提供商：OpenAI 兼容协议，网关地址与 API Key 由使用方自备；无官方图标，琥珀徽标兜底
  'chat-custom': { color: '#D97706', glyph: 'C', method: 'API Key' },
  // Qwen Code：通义千问 CLI 设备码授权；官方图标与 apps 供应商图库同源
  'qwen-code': { icon: qwenIcon, color: '#615CED', glyph: 'Q', method: '设备码', free: true },
  // EAC 协付渠道：GitHub OAuth + Star 验证；无官方图标资源，用品牌绿徽标兜底
  eac: { color: '#10B981', glyph: 'E', method: '浏览器授权', free: true },
  // 文生图渠道：官方 Pollinations 图标；DuckDuckGo 走 SSE 免登录
  'image-duckduckgo': { icon: duckduckgoIcon, color: '#DE5833', glyph: 'D', method: '免登录', free: true },
  'image-pollinations': { icon: pollinationsIcon, color: '#7C3AED', glyph: 'P', method: '免登录', free: true },
}

/** 渠道品牌外观（未知渠道给中性灰兜底） */
const brandOf = (channel: string): ChannelBrand =>
  CHANNEL_BRANDS[channel] ?? { color: '#64748B', glyph: (channel || '?').slice(0, 1).toUpperCase() }

/**
 * 插件渠道的品牌外观：先按它的第一个 provider 复用渠道品牌（cline / trae / zcode
 * 这些已有官方图标），没有就按名字散列一个稳定色 + 首字。
 *
 * <p>散列而不是「全部用 Magpie 青」：44 行插件同色圆点会分不出谁是谁；按名字散列
 * 保证同一插件每次刷新颜色一致。</p>
 */
const PLUGIN_BRAND_COLORS = [
  '#4F6BFF', '#0FA47F', '#F59E0B', '#F03D64',
  '#8E75B2', '#0C5CFF', '#DE5833', '#7C3AED',
]
function pluginBrand(plugin: MagpiePluginChannel): ChannelBrand {
  const known = plugin.providers.map((id) => CHANNEL_BRANDS[id]).find(Boolean)
  if (known) return known
  const seed = [...plugin.name].reduce((n, ch) => n + (ch.codePointAt(0) ?? 0), 0)
  return {
    color: PLUGIN_BRAND_COLORS[seed % PLUGIN_BRAND_COLORS.length],
    glyph: plugin.name.slice(0, 1).toUpperCase(),
    method: '插件',
  }
}

interface ParsedHandle {
  channel: string
  handle: Record<string, any>
  verifyUrl?: string
}

const loading = ref(false)
const loadError = ref('')
/** 渠道清单是否已经读到过（区分「还没读到」与「真的没有」） */
const channelsLoaded = ref(false)
const channels = ref<ChannelSummary[]>([])
/**
 * 首屏补取模型配置失败的渠道（展示名）。
 *
 * <p>读不到只是「模型清单可能不全」，不该整页报错；但也不能完全静默：空清单会让人
 * 以为这个渠道本来没有模型。模型页顶部据此提示，并给出「拉取模型」这条重试路径。</p>
 */
const modelConfigErrors = ref<string[]>([])

// 当前选中的渠道 id
const activeChannel = ref<string>('')

/**
 * 当前用户是否管理员。
 *
 * <p>账号是每个用户自己的（与渠道页「按 userId 隔离」一致），新增入口对所有登录用户开放；
 * 网关上游 / 插件的管理入口才是运维动作，只对管理员显示。角色是登录后异步写入的，
 * setup 时读一次可能还是空角色，onMounted 再确认一次。</p>
 */
const isAdminUser = ref(isAdmin())

// 渠道卡片内的状态：是否正在签到 / 正在拉模型 / 正在刷新
const busy = ref<Record<string, { sign?: boolean; models?: boolean; refresh?: boolean; login?: boolean }>>({})

/**
 * 渠道级忙碌标记。
 *
 * <p>⚠️ 必须返回响应式代理，不能写成 {@code busy.value[channel] ??= {}}：赋值表达式的
 * 值是<b>右侧原始对象</b>，后续直接改它不会触发依赖收集，按钮的「刷新中…」永远不出现。</p>
 *
 * @param channel 渠道标识
 * @returns 该渠道的忙碌标记（已是 reactive 代理）
 */
const busyOf = (channel: string) => {
  if (!busy.value[channel]) busy.value[channel] = {}
  return busy.value[channel]
}

const activeSummary = () => channels.value.find((c) => c.channel === activeChannel.value)

// ---------- 方案 A：运维甲板（OPS·DECK）派生状态 ----------
/**
 * 内置通道的种类：对话 / 出图 / 视频 / 图生 3D / 都不是。
 *
 * <p>分组（左栏「免登录对话 / 文生图」）与状态灯必须用同一个判据：以前分组看
 * {@code chatClient || kind}、状态灯只看 {@code kind}，若后端给
 * {@code chatClient=true} 而 {@code kind=AI}，这一行会落在「免登录对话」组里、
 * 灯却是「未绑定」。这里收成一处，两边都调它。</p>
 *
 * @param c 渠道摘要
 * @returns 'chat' / 'image' / 'video' / 'model3d' / ''（普通账号渠道）
 */
function builtinKindOf(c?: ChannelSummary): 'chat' | 'image' | 'video' | 'model3d' | '' {
  const kind = String(c?.kind ?? '').toUpperCase()
  if (c?.chatClient || kind === 'CHAT') return 'chat'
  if (c?.imageClient || kind === 'IMAGE') return 'image'
  if (kind === 'VIDEO') return 'video'
  if (kind === 'MODEL_3D') return 'model3d'
  return ''
}

// 渠道级健康状态：按该渠道绑定的账号状态汇总出「在线 / 待刷新 / 未绑定」。
const channelState = (c?: ChannelSummary): 'online' | 'stale' | 'none' => {
  // ChatClient 免登录渠道（对话 / 文生图）没有连接行：只要 SPI 已注册即可用
  if (builtinKindOf(c)) return 'online'
  // 必须和右栏账号区用同一份行：网关托管时那边是网关合成的行，而 c.connections 里
  // 只有本地旧连接（常常是空的或过期的）。直接读 c.connections 会得到「页头印待刷新、
  // 卡片印已授权」这种同一屏两套结论。
  const conns = displayConnections(c)
  if (!conns.length) return c && hostedProviderOf(c.channel) ? 'online' : 'none'
  // 托管行代表网关里已有该渠道的上游：凭据在网关那边，渠道本身可用
  if (conns.some((x) => x.hosted)) return 'online'
  return conns.some((x) => x.status === 'valid') ? 'online' : 'stale'
}
const channelStateText = (c?: ChannelSummary): string => {
  if (builtinKindOf(c)) return '免登录可用'
  // 网关这次没读到：托管渠道此时既没有上游行也没有本地连接，状态只能落到 none，
  // 但「未绑定」是相反的结论。指示灯颜色保持中性，文案改成「没读到」（见 gatewayIndexError）。
  if (gatewayIndexError.value && c && gatewayOwnedChannel(c.channel)) return '接入数未读到'
  return ({ online: '在线', stale: '待刷新', none: '未绑定' })[channelState(c)]
}

const connState = (conn: ChannelConnectionSummary): 'valid' | 'stale' | 'unknown' =>
  conn.status === 'valid' ? 'valid' : conn.status === 'expired' || conn.status === 'invalid' ? 'stale' : 'unknown'
const connStateText = (conn: ChannelConnectionSummary): string =>
  ({ valid: '有效', stale: '待刷新', unknown: '未知' })[connState(conn)]

// ---------- 健康探针徽标（只读展示） ----------
// 状态机与调度在 AI 侧探针里，账号模块只转发最近一次结论；这里只负责把
// 结论摆上屏：UNKNOWN/ONLINE/WARNING/DOWN/RATE_LIMITED → 样式键 + 人话。
const healthStateInfo = (state?: string): { key: string; label: string } | null => {
  if (!state) return null
  return ({
    ONLINE: { key: 'online', label: '在线' },
    WARNING: { key: 'warning', label: '告警' },
    DOWN: { key: 'down', label: '已下线' },
    RATE_LIMITED: { key: 'ratelimited', label: '限流中' },
    UNKNOWN: { key: 'unknown', label: '未探测' },
  } as Record<string, { key: string; label: string }>)[state] ?? null
}
const healthLabel = (state?: string): string => healthStateInfo(state)?.label ?? ''
const healthKey = (state?: string): string => healthStateInfo(state)?.key ?? ''
/** 健康徽标悬浮提示：结论 · 上次探针时间 · 延迟 · 连续失败 · 人工熔断 · 错误摘要 */
const healthTip = (conn: ChannelConnectionSummary): string => {
  const parts: string[] = []
  const info = healthStateInfo(conn.healthState)
  if (info) parts.push(`探针结论：${info.label}`)
  if (conn.healthLastProbeAt) parts.push(`上次探测 ${shortTime(conn.healthLastProbeAt)}`)
  if (typeof conn.healthLatency === 'number' && conn.healthLatency >= 0) parts.push(`延迟 ${conn.healthLatency}ms`)
  if (conn.healthConsecutiveFailures) parts.push(`连续失败 ${conn.healthConsecutiveFailures} 次`)
  if (conn.healthCircuitState === 'OPEN') parts.push('已人工熔断（不参与路由）')
  else if (conn.healthCircuitState === 'CLOSED') parts.push('已人工放行（无视探针结论）')
  if (conn.healthError) parts.push(conn.healthError)
  return parts.join(' · ')
}
/** 渠道级健康聚合：取全部账号里最差的状态；一个账号都没探测过就不显示 */
const HEALTH_WORST_ORDER = ['DOWN', 'RATE_LIMITED', 'WARNING', 'UNKNOWN', 'ONLINE'] as const
const channelHealth = (summary?: ChannelSummary): { key: string; label: string; hint: string } | null => {
  const states = (summary?.connections ?? [])
    .map((c) => c.healthState)
    .filter((s): s is string => !!healthStateInfo(s))
  if (!states.length) return null
  const worst = HEALTH_WORST_ORDER.find((s) => states.includes(s)) ?? 'ONLINE'
  const info = healthStateInfo(worst)!
  const count = states.filter((s) => s === worst).length
  const reasons: Record<string, string> = {
    DOWN: '探针连续失败，这些账号已被路由剔除',
    RATE_LIMITED: '触达上游限流（429），由计费/重试层处理',
    WARNING: '探测偏慢或间歇失败',
    UNKNOWN: '尚未完成首次探测',
    ONLINE: '探针正常',
  }
  return {
    key: info.key,
    label: count > 1 ? `${info.label} ×${count}` : info.label,
    hint: `健康探针：${info.label}${count > 1 ? `（${count} 个账号）` : ''} — ${reasons[worst] ?? ''}`,
  }
}
const channelHealthLabel = (summary?: ChannelSummary): string => channelHealth(summary)?.label ?? ''
const channelHealthKey = (summary?: ChannelSummary): string => channelHealth(summary)?.key ?? ''
const channelHealthHint = (summary?: ChannelSummary): string => channelHealth(summary)?.hint ?? ''

// ---------- 取数 ----------
async function loadChannels() {
  loading.value = true
  loadError.value = ''
  modelConfigErrors.value = []
  try {
    // /api/channels 只回 AI 账号渠道（AccountChannelAuthManager）；免登录对话 /
    // 文生图 / 文生视频 / 图生 3D 渠道走各自 SPI 端点。五路合并后才是完整渠道清单
    // （DuckDuckGo / Trae / Pollinations / 豆包 / 通义 / Forge 都在这里）。
    // 单路失败不拖垮整页：AI 渠道是主体，其余几路失败仅影响新增渠道的展示。
    const [ai, chat, image, video, model3d] = await Promise.allSettled([
      channelApi.list(),
      channelApi.chatChannels(),
      channelApi.imageChannels(),
      channelApi.videoChannels(),
      channelApi.model3dChannels(),
    ])
    // 主清单（AI 账号渠道）失败才在错误条里提示；免登录两路失败不弹错误。
    if (ai.status === 'rejected') loadError.value = ai.reason?.message ?? String(ai.reason)
    const aiRows: ChannelSummary[] =
      ai.status === 'fulfilled' && Array.isArray((ai.value as any)?.data ?? ai.value)
        ? ((ai.value as any).data ?? ai.value)
        : []
    /** 免登录 SPI 元数据 → 渠道卡片摘要 */
    const toSummary = (x: any, kind: 'CHAT' | 'IMAGE' | 'VIDEO' | 'MODEL_3D'): ChannelSummary => ({
      channel: x.channel,
      displayName: x.displayName,
      kind,
      enabled: true,
      priority: x.priority,
      // 官网由后端登记表下发，四个 SPI 接口都带这两个字段；缺省就不显示入口。
      website: x.website,
      doc: x.doc,
      supportsImage: kind === 'IMAGE' ? true : x.supportsImage,
      chatClient: kind === 'CHAT',
      imageClient: kind === 'IMAGE',
      connections: [],
      models: (x.models ?? []).map((m: any) => ({
        model: m.id ?? m.model,
        enabled: true,
        alias: m.name ?? m.alias,
        contextWindow: m.contextWindow,
        tasks: m.tasks,
      })),
    })
    const chatRows: ChannelSummary[] =
      chat.status === 'fulfilled' ? (chat.value?.channels ?? []).map((x) => toSummary(x, 'CHAT')) : []
    const imageRows: ChannelSummary[] =
      image.status === 'fulfilled' ? (image.value?.channels ?? []).map((x) => toSummary(x, 'IMAGE')) : []
    // 文生视频 / 图生 3D 与上两路同属免登录生成类渠道，过去没进这一页，
    // 左栏因此只有对话与出图两组，用户看不到豆包 / 通义 / Forge 这些渠道。
    const videoRows: ChannelSummary[] =
      video.status === 'fulfilled' ? (video.value?.channels ?? []).map((x) => toSummary(x, 'VIDEO')) : []
    const model3dRows: ChannelSummary[] =
      model3d.status === 'fulfilled' ? (model3d.value?.channels ?? []).map((x) => toSummary(x, 'MODEL_3D')) : []
    channels.value = [...aiRows, ...chatRows, ...imageRows, ...videoRows, ...model3dRows]
    // 从这一刻起「没有这个渠道」才是可信的结论；之前左栏不该画「还没有配置网关」。
    channelsLoaded.value = true
    // 对话渠道的模型清单不在元数据里，并发补一次实时拉取，避免面板首屏空模型；
    // 单渠道失败/未就绪直接跳过（模型区仍可手动「拉取模型」）。
    await Promise.allSettled(
      chatRows.map(async (c) => {
        try {
          const m = await channelApi.chatModels(c.channel)
          if (m?.available !== false) {
            c.models = (m.models ?? []).map((x) => ({
              model: x.id, enabled: true, alias: x.name, contextWindow: x.contextWindow,
            }))
          }
        } catch {
          // 单渠道模型拉取失败不拖垮整页，但要在模型页留一条可重试的提示
          modelConfigErrors.value.push(c.channel)
        }
      }),
    )
    // 免登录对话 / 文生图 / 文生视频 / 图生 3D 渠道的模型由客户端内置，启用状态存在
    // sys_ai_provider_model（与 AI 渠道同一套行）。这里把用户保存过的
    // enabled / alias / 价格合并回内置清单；读不到就保留默认值，不阻塞页面。
    // ⚠️ 四类都要合并，且**内置目录为空时也要查**：只合并 chat + image、或只在有内置
    // 目录时才查，会导致视频 / 3D 渠道保存后再进页面退回「全部启用」，甚至模型整个消失。
    await Promise.allSettled(
      [...chatRows, ...imageRows, ...videoRows, ...model3dRows]
        .map(async (c) => {
          try {
            const cfg = await channelApi.modelConfig(c.channel)
            const rows: any[] = Array.isArray((cfg as any)?.models) ? (cfg as any).models : []
            if (!rows.length) return
            if (!(c.models ?? []).length) {
              // 内置目录为空（视频渠道没有声明模型），但库里可能已经有拉取过的行：
              // 以落库行为准，否则「拉取模型」之后重进页面又变成 0 个模型。
              c.models = rows.map((r: any) => ({
                model: String(r.model),
                enabled: r.enabled !== false,
                alias: r.alias,
                contextWindow: r.contextWindow,
                tasks: r.tasks,
                ...(r.free !== undefined ? { free: r.free } : {}),
                ...(r.rate !== undefined ? { rate: r.rate } : {}),
                ...(r.priceInput !== undefined ? { priceInput: r.priceInput } : {}),
                ...(r.priceOutput !== undefined ? { priceOutput: r.priceOutput } : {}),
              }))
              return
            }
            const saved = new Map(rows.map((r: any) => [String(r.model), r]))
            // 上面已判过非空，这里再兜一层是为了让 TS 收窄类型（models 是可选的）
            const list = c.models ?? []
            for (const m of list) {
              const hit = saved.get(m.model)
              if (!hit) continue
              m.enabled = hit.enabled !== false
              if (hit.alias) m.alias = hit.alias
              if (hit.contextWindow) m.contextWindow = hit.contextWindow
              if (hit.tasks) m.tasks = hit.tasks
              if (hit.free !== undefined) m.free = hit.free
              if (hit.rate !== undefined) m.rate = hit.rate
              if (hit.priceInput !== undefined) m.priceInput = hit.priceInput
              if (hit.priceOutput !== undefined) m.priceOutput = hit.priceOutput
            }
          } catch {
            // 单渠道配置读取失败不拖垮整页，但要留痕：模型清单会退回内置默认值
            modelConfigErrors.value.push(c.channel)
          }
        }),
    )
    // 当前选中失效时落到第一个业务渠道；网关允许被选中，但它不在左栏列表里。
    if (!activeChannel.value || !channels.value.some((c) => c.channel === activeChannel.value)) {
      activeChannel.value = businessChannels.value[0]?.channel ?? channels.value[0]?.channel ?? ''
    }
    // 左栏状态灯与「点进去落到上游还是插件」要看网关现状：只读拉一次，
    // 管理面不可用时按「未接入」处理，点开仍有预设 / 插件两条路。
    void loadGatewayIndex()
  } catch (e: any) {
    loadError.value = e?.message ?? String(e)
    ElMessage.error('渠道列表加载失败：' + loadError.value)
  } finally {
    loading.value = false
  }
}

// ---------- 渠道总开关 ----------
async function toggleChannelEnabled(channel: string, enabled: boolean) {
  const b = busyOf(channel)
  if (b.login) return
  b.refresh = true
  try {
    await channelApi.setEnabled(channel, enabled)
    const c = channels.value.find((x) => x.channel === channel)
    if (c) c.enabled = enabled
    ElMessage.success('渠道状态已更新')
  } catch (e: any) {
    ElMessage.error('更新渠道开关失败：' + (e?.message ?? e))
  } finally {
    b.refresh = false
  }
}

// ---------- 账号绑定 ----------
// 交互契约（所有渠道统一）：
//   点「绑定账号」→ 立刻弹出绑定对话框 → 后端 start-login → 自动打开授权页/二维码
//   → SSE 持续等待 → 拿到凭据（done）自动关弹窗并刷新账号列表。
// 用户在弹窗里<b>不输入任何账号信息</b>（唯一例外：手动 API key，
// 这类在页面内拿不到，但也放在弹窗里完成，不散落在卡片上）。
//
// ⚠️ 用 reactive：模板直接读 bindState[c.channel]，必须响应式才能渲染弹窗内容。
const bindState = reactive<Record<string, {
  handle: Record<string, any>
  input: { apiKey: string; baseUrl: string; pageKey: string; configDir: string }
}>>({})

// 进行中的 SSE 客户端（按渠道），用于「关闭弹窗 / 重新发起」时中止旧流。
const sseClients: Record<string, { close: () => void }> = {}

// 每个渠道当前流的序号：close() 会触发旧流的 onClose，
// 用它区分「旧流被主动关闭」和「当前流异常结束」。
const sseSeq: Record<string, number> = {}

// 绑定对话框的可见性 / 阶段 / 计时
const bindDialogVisible = ref(false)
const bindChannel = ref('')
const bindPhase = ref<'starting' | 'waiting' | 'error'>('starting')
const bindError = ref('')
const bindElapsed = ref(0)
let bindTimer: ReturnType<typeof setInterval> | null = null

// 后端 describe 的结论：形态 / 局域网地址 / 配置目录，以及它描述的是哪个地址。
// 前端只认识回环，填本机网卡 IP（192.168.x.x）时只有后端能判出「本地」，所以形态以后端为准；
// 用户改了地址就作废这些结论，避免把上一个地址的形态贴到新地址上。
const gatewayDescribeMode = ref<'' | 'local' | 'remote'>('')
const gatewayDescribeBaseUrl = ref('')
const gatewayLanUrls = ref<string[]>([])
const gatewayConfigDir = ref('')
/** 网关组头角标：describe 判定网关跑在本机时才显示「本机配置」；没读到 / 远程都不显示 */
const gatewayLocalChip = computed(() => gatewayDescribeMode.value === 'local')

// Raccoon 之类扫码渠道的二维码图片（dataURL），由 url 本地渲染，不外发。
const qrImages = reactive<Record<string, string>>({})

function resetBindChannel(channel: string) {
  bindState[channel] = { handle: {}, input: { apiKey: '', baseUrl: '', pageKey: '', configDir: '' } }
}
function ensureBindState(channel: string) {
  if (!bindState[channel]) resetBindChannel(channel)
  return bindState[channel]!
}

// 按渠道 loginMethod 把弹窗内的输入合并进句柄后再开流。
// 约定键（与 SPI 实现对齐）：
//   api-key  → handle.apiKey（OpenCode）
//   其余     → handle.callbackUrl（手写兜底；TRAE / Gemini / LobsterAI 已由后端监听回调，正常不会用到）
function buildPollHandle(channel: string): Record<string, any> {
  const state = bindState[channel]
  const handle: Record<string, any> = { ...(state?.handle ?? {}) }
  const input = state?.input ?? { apiKey: '', baseUrl: '', pageKey: '', configDir: '' }
  if (input.apiKey?.trim()) handle.apiKey = input.apiKey.trim()
  // Magpie：只传网关地址，页面地址由后端按端口推导（3425 → 3430）；
  // 本地形态的 Key 由后端从配置目录现读，目录本身随凭据落库（config_dir）。
  if (channel === 'magpie') {
    if (input.baseUrl?.trim()) handle.baseUrl = input.baseUrl.trim()
    if (input.pageKey?.trim()) handle.pageKey = input.pageKey.trim()
    if (input.configDir?.trim()) handle.config_dir = input.configDir.trim()
  }
  return handle
}

// 统一句柄 URL 键读取链：后端统一写 verifyUrl（各实现旧键 loginUrl / qrUrl /
// url / verification_uri* 保留兼容）。
function handleVerifyUrl(handle: Record<string, any>): string {
  if (!handle) return ''
  return String(
    handle.verifyUrl
    || handle.verification_uri_complete
    || handle.verification_uri
    || handle.loginUrl
    || handle.qrUrl
    || handle.url
    || '',
  )
}

// 本次绑定是否由后端本地回调自动收尾（TRAE / Gemini / LobsterAI）。
// 后端在句柄里回 callbackListening；true 表示用户授权后浏览器跳转会被自动接收。
const callbackAuto = (channel: string) => bindState[channel]?.handle?.callbackListening === true

// 当前绑定的渠道登录方式
const bindMethod = () => String(channels.value.find((c) => c.channel === bindChannel.value)?.loginMethod ?? '')
const isApiKeyBind = () => /^api-key$/i.test(bindMethod())
const isQrBind = () => /^qr-code$/i.test(bindMethod())
/**
 * 免鉴权渠道（如 Kilo 免费池）：无凭据、无授权页，点「绑定账号」后直接开流即可。
 *
 * <p>后端用 {@code loginMethod=keyless} 表达。缺少这一支时 Kilo 会被当成
 * {@code api-key}，弹窗要求填一个根本不存在的 key，用户以为绑定失败。</p>
 */
const isKeylessBind = () => /^keyless$/i.test(bindMethod())
const bindNeedsInput = () => isApiKeyBind()

/** 弹窗头部展示的渠道名（缺省回落到渠道标识） */
const bindChannelLabel = computed(
  () => channels.value.find((c) => c.channel === bindChannel.value)?.displayName
    || bindChannel.value
    || '渠道',
)

// 设备码有效期：句柄带 expires_in（秒）与 startedAt。bindElapsed 每秒 +1，
// 直接当「已流逝秒数」用，不再开第二个计时器；临期提示剩余时间，过期后引导重发。
const bindExpires = computed(() => {
  const handle = bindState[bindChannel.value]?.handle ?? {}
  const expiresIn = Number(handle.expires_in)
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) return null
  return { total: expiresIn, remain: Math.max(0, Math.round(expiresIn - bindElapsed.value)) }
})
const bindExpired = computed(() => !!bindExpires.value && bindExpires.value.remain <= 0)
const bindExpiresLabel = computed(() => {
  const exp = bindExpires.value
  if (!exp) return ''
  if (exp.remain <= 0) return '授权码已过期，请点「重新发起」'
  const m = Math.floor(exp.remain / 60)
  const s = exp.remain % 60
  return m > 0 ? `有效期剩 ${m}分${String(s).padStart(2, '0')}秒` : `有效期剩 ${s}秒`
})

/**
 * 一句话状态：告诉用户「现在该做什么 / 正在等什么」。
 *
 * <p>不用「创建登录会话」「仪表」这类实现词；失败时也只给原因和下一步。</p>
 */
const bindStatusText = computed(() => {
  if (bindPhase.value === 'starting') return '正在准备登录…'
  if (bindPhase.value === 'error') return bindError.value || '绑定没有成功，请重试'
  if (isKeylessBind()) return '这个渠道无需登录，正在自动完成绑定'
  if (isApiKeyBind()) return '填入密钥后点「完成绑定」'
  if (isQrBind()) return '等待扫码授权…'
  if (callbackAuto(bindChannel.value)) return '等待你在授权页完成登录，完成后会自动绑定'
  return '等待你在授权页完成登录…'
})

// 设备码：优先读句柄的 user_code；没有时从 verifyUrl 的 query 里兜底解析。
// 上游（如 MiniMax）只把码拼在 verification_uri_complete 里，句柄不带独立字段，
// 前端若只读 handle.user_code，弹窗上就会空一块，用户不知道该输什么。
function bindUserCode(): string {
  const handle = bindState[bindChannel.value]?.handle ?? {}
  const direct = String(handle.user_code ?? handle.userCode ?? '').trim()
  if (direct) return direct
  const url = handleVerifyUrl(handle)
  const m = /[?&]user_code=([^&#]+)/i.exec(url)
  return m ? decodeURIComponent(m[1]) : ''
}

// 复制授权码到剪贴板（设备码渠道；复制失败时静默，不影响流程）
async function copyBindCode() {
  const code = bindUserCode()
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    ElMessage.success('授权码已复制')
  } catch {
    // 剪贴板权限被拒 / 非安全上下文：忽略，用户仍可手抄
  }
}

// 自动打开授权页：新窗口 + noopener（防止被打开的页面拿到 opener 句柄）。
//
// ⚠️ 两个坑：
//   1. 必须由用户点击同步触发，否则会被浏览器拦截；
//   2. 带 noopener 特性时，浏览器规范规定 window.open() **一律返回 null**
//      （新窗口没有 opener 可回指，自然拿不到 WindowProxy）。
//      所以不能再用 `!win` 判断「被拦截」—— 那会让每一次正常的自动开窗都弹出
//      「浏览器拦截了授权页弹窗」的错误提示，用户看到成功打开的新标签页时却被告知失败。
function openAuthWindow(url: string) {
  if (!url) return
  window.open(url, '_blank', 'noopener,noreferrer')
  // 不留 window 句柄，也就不做拦截判定：弹窗没开时用户仍可点弹窗内的
  // 「打开授权页」按钮（同一次点击上下文，属用户手势，不会再次被拦）。
}

// 扫码渠道：把 URL 本地渲染成二维码图片
async function renderQr(channel: string, url: string) {
  if (!url) return
  try {
    const QRCode = (await import('qrcode')).default
    qrImages[channel] = await QRCode.toDataURL(url, { width: 220, margin: 1 })
  } catch {
    // 渲染失败不影响主流程，弹窗里仍能看到链接
    qrImages[channel] = ''
  }
}

function stopBindTimer() {
  if (bindTimer) {
    clearInterval(bindTimer)
    bindTimer = null
  }
}

function closeBindDialog() {
  const channel = bindChannel.value
  if (channel) {
    // 先作废序号再 close：close() 同步触发旧流的 onClose，
    // 不推进序号的话它会被当成「当前流异常结束」而把弹窗重新标成错误态。
    sseSeq[channel] = (sseSeq[channel] ?? 0) + 1
    sseClients[channel]?.close()
    delete sseClients[channel]
    const b = busy.value[channel]
    if (b) b.login = false
  }
  stopBindTimer()
  bindDialogVisible.value = false
}

// 开 SSE 流并驱动弹窗阶段。
function startSse(channel: string) {
  sseClients[channel]?.close()
  delete sseClients[channel]
  bindPhase.value = 'waiting'
  bindError.value = ''
  // 用序号标记「本次」流：close 会触发旧流的 onClose，若不校验序号，
  // 关闭旧流的事件会把刚开的新流误判成异常结束。
  const seq = (sseSeq[channel] = (sseSeq[channel] ?? 0) + 1)
  let settled = false
  const isCurrent = () => !settled && sseSeq[channel] === seq
  const settle = () => {
    settled = true
    delete sseClients[channel]
    const b = busy.value[channel]
    if (b) b.login = false
    stopBindTimer()
  }
  const sse = channelApi.sseLogin(
    channel,
    // 不传 label：页面不收集任何账号信息（需求②），由后端按「账号 N」自动生成。
    { handle: buildPollHandle(channel) },
    {
      onPending: (data) => {
        // ⚠️ 合并服务端回显的句柄（Zcode 的 __lastPollAt 等），否则两次轮询之间服务端写入的状态会丢。
        const state = bindState[channel]
        if (data?.handle && typeof data.handle === 'object' && state) {
          Object.assign(state.handle, data.handle)
        }
      },
      onDone: (data) => {
        if (!isCurrent()) return
        settle()
        bindDialogVisible.value = false
        delete bindState[channel]
        ElMessage.success('账号绑定成功' + (data?.label ? '：' + data.label : ''))
        void loadChannels()
      },
      onFailed: (data) => {
        if (!isCurrent()) return
        const timedOut = data?.code === 'TIMEOUT'
        settle()
        bindPhase.value = 'error'
        bindError.value = timedOut
          ? '等待超时：请点「重新发起」再试'
          : (data?.message ?? data?.code ?? '未知错误')
      },
      onError: (err) => {
        if (!isCurrent()) return
        settle()
        bindPhase.value = 'error'
        bindError.value = err instanceof Error ? err.message : String(err)
      },
      onClose: () => {
        // 流结束但没收到 done / failed：服务端在推结果前异常退出，或网关掐断。
        // 不处理的话弹窗会永远停在「等待中」（转圈到死）。
        if (!isCurrent()) return
        settle()
        bindPhase.value = 'error'
        bindError.value = '登录流意外结束（未收到结果），请点「重新发起」'
      },
    },
    300,
  )
  sseClients[channel] = sse
}

// 点「绑定账号」的唯一入口：同步开窗（避免被拦截）→ 再拉句柄 → 开 SSE。
async function openBindDialog(channel: string) {
  const b = busyOf(channel)
  if (b.login) return
  b.login = true
  bindChannel.value = channel
  bindDialogVisible.value = true
  bindPhase.value = 'starting'
  bindError.value = ''
  bindElapsed.value = 0
  resetBindChannel(channel)
  stopBindTimer()
  bindTimer = setInterval(() => { bindElapsed.value += 1 }, 1000)

  try {
    const res = await channelApi.startLogin(channel)
    const out = (res as any)?.data ?? res
    const handle = (out?.handle ?? {}) as Record<string, any>
    bindState[channel]!.handle = handle
    // Magpie：只回显后端给的默认网关地址（用户可改成远程地址）；
    // 页面地址不再回显，它由后端按 base_url 推导，表单里也没有这个字段了。
    if (channel === 'magpie') {
      if (!bindState[channel]!.input.baseUrl) {
        bindState[channel]!.input.baseUrl = String(handle.baseUrl ?? '')
      }
    }

    const url = handleVerifyUrl(handle)
    if (isQrBind() && url) {
      // 后端直接下发的二维码图片（data URL）优先；没有时再本地把 URL 渲染成二维码。
      // 有后端直发二维码图时，verifyUrl 是官方授权页（如 Loomy 微信扫码）：
      // 除弹窗内联展示二维码外，同时自动打开官方页 —— 与浏览器授权类渠道一致。
      if (handle.qrImage) {
        qrImages[channel] = String(handle.qrImage)
        openAuthWindow(url)
      } else {
        await renderQr(channel, url)
      }
    } else if (url && !isApiKeyBind()) {
      // 授权页类渠道：直接开新窗口（用户点完就切过去了，不用回来操作本页）
      openAuthWindow(url)
    }

    // api-key 需要用户先在弹窗里给出凭据，不立即开流；
    // 其余渠道（设备码 / 授权页 / 扫码）立刻开流等待。
    if (!bindNeedsInput()) {
      startSse(channel)
    } else {
      bindPhase.value = 'waiting'
    }
    // api-key 之外的入参就绪后立刻发起；这里仅提示状态。
    if (handle.callbackListening === false) {
      ElMessage.warning('本地回调端口不可用，授权后需要手动粘贴回调地址')
    }
  } catch (e: any) {
    bindPhase.value = 'error'
    bindError.value = e?.message ?? String(e)
    b.login = false
  }
}

// 弹窗内「重新发起」：重新走一遍 start-login（换新授权码/新二维码）
async function restartBind() {
  const channel = bindChannel.value
  if (!channel) return
  sseSeq[channel] = (sseSeq[channel] ?? 0) + 1
  sseClients[channel]?.close()
  delete sseClients[channel]
  const b = busyOf(channel)
  b.login = false
  await openBindDialog(channel)
}

// api-key：提交 key（其余渠道无需输入，直接开流）
function submitBindInput() {
  const channel = bindChannel.value
  const state = bindState[channel]
  if (!state) return
  // Magpie 两种形态共用一条校验：地址必填；远程要页面 Key。
  // 网关 Key 保持可空——本机网关默认不校验，远程也允许网关那边没开鉴权。
  if (channel === 'magpie') {
    if (!state.input.baseUrl.trim()) {
      ElMessage.warning('请填写网关地址')
      return
    }
    // 形态以后端结论为准（本机网卡 IP 也算本地），见 magpieFormMode
    if (magpieFormMode.value === 'remote' && !state.input.pageKey.trim()) {
      ElMessage.warning('远程网关需要填写页面 Key')
      return
    }
  }
  if (isApiKeyBind() && !state.input.apiKey.trim() && channel !== 'magpie') {
    ElMessage.warning('请填写 API key（匿名通道填 public）')
    return
  }
  startSse(channel)
}

/** 兼容原生 input（Event）与 el-input（直接给字符串）两种输入源 */
function inputText(source: Event | string): string {
  if (typeof source === 'string') return source
  return String((source.target as HTMLInputElement)?.value ?? '')
}

// Magpie 网关地址输入（远程 / Docker 部署时填非本机地址；
// 也允许整条粘贴 magpie web 启动链接 http://127.0.0.1:3430/?k=…）
function onBaseUrlInput(event: Event | string) {
  const channel = bindChannel.value
  const state = bindState[channel]
  if (!state) return
  const raw = inputText(event)
  state.input.baseUrl = raw
  if (channel !== 'magpie') return
  const split = splitMagpieLink(raw)
  if (!split) return
  state.input.baseUrl = split.gateway
  // 只取页面 Key：页面地址由后端按 base_url 推导，写进凭据反而会和推导结果打架
  if (split.pageKey) state.input.pageKey = split.pageKey
}

/**
 * 取网关地址里的主机名（小写；IPv6 不带方括号）。
 *
 * <p>没写协议时按 {@code http://} 理解（和浏览器地址栏一致），端口、路径、查询串与
 * 认证段都不参与判断。纯字符串切分而不是 {@code new URL}，因为裸 IPv6（{@code ::1}）
 * 后者解析不了。</p>
 *
 * @param raw 输入框里的网关地址
 * @returns 主机名；取不到时返回空串
 */
function hostOfAddress(raw: string): string {
  let text = raw.trim()
  if (!text) return ''
  const schemeAt = text.indexOf('://')
  if (schemeAt >= 0) text = text.slice(schemeAt + 3)
  // 主机部分到第一个路径 / 查询 / 片段为止
  let cut = -1
  for (const mark of ['/', '?', '#']) {
    const at = text.indexOf(mark)
    if (at >= 0 && (cut < 0 || at < cut)) cut = at
  }
  const authority = cut >= 0 ? text.slice(0, cut) : text
  // 认证段（user:pass@host）不参与判断
  const at = authority.lastIndexOf('@')
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority
  let host = hostPort
  if (hostPort.startsWith('[')) {
    // IPv6 字面量：[::1]:3425
    const end = hostPort.indexOf(']')
    host = end > 0 ? hostPort.slice(1, end) : hostPort.slice(1)
  } else {
    // 只有「恰好一段冒号」才是端口；IPv6 裸写（::1）会保留整段
    const colon = hostPort.lastIndexOf(':')
    if (colon > 0 && hostPort.indexOf(':') === colon) host = hostPort.slice(0, colon)
  }
  host = host.trim().toLowerCase()
  if (host.endsWith('.')) host = host.slice(0, -1)
  return host
}

/**
 * 判断网关地址落在本机还是远端。
 *
 * <p>只认回环写法：{@code 127.0.0.1} / {@code localhost} / {@code ::1}。本机网卡 IP
 * （{@code 192.168.x.x}）在这里判不出，由 {@link magpieFormMode} 用后端给的
 * {@code lanUrls} 补齐——那是后端枚举出来的本机地址，不是前端猜的。</p>
 *
 * @param raw 输入框里的网关地址
 * @returns {@code local} 表示本机网关，{@code remote} 表示要走网络与 Key
 */
function magpieModeOf(raw: string): 'local' | 'remote' {
  const host = hostOfAddress(raw)
  if (!host) return 'local'
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' ? 'local' : 'remote'
}

/** {@code lanUrls} 里的主机名集合（后端枚举的本机网卡地址） */
const gatewayLanHosts = computed(() =>
  gatewayLanUrls.value.map((u) => hostOfAddress(u)).filter(Boolean),
)

/** 当前网关表单形态：后端 describe 的结论优先，其次回环，其次后端枚举的本机地址，最后按远端 */
const magpieFormMode = computed(() => {
  const typed = bindState[bindChannel.value]?.input?.baseUrl ?? ''
  if (gatewayDescribeMode.value && sameEndpoint(gatewayDescribeBaseUrl.value, typed)) {
    return gatewayDescribeMode.value
  }
  const host = hostOfAddress(typed)
  if (host && gatewayLanHosts.value.includes(host)) return 'local'
  return magpieModeOf(typed)
})

/**
 * 两个地址是否指向同一个入口（忽略协议缺省、大小写与结尾斜杠）。
 *
 * <p>只用来确认「后端说的形态是不是当前这个地址的」，不做归一化后写回。</p>
 *
 * @param left 地址一
 * @param right 地址二
 * @returns true 表示同一个入口
 */
function sameEndpoint(left: string, right: string): boolean {
  const norm = (raw: string): string => {
    let text = raw.trim().toLowerCase()
    if (!text) return ''
    if (!/^[a-z][a-z0-9+.-]*:\/\//.test(text)) text = 'http://' + text
    return text.replace(/\/+$/, '')
  }
  const a = norm(left)
  return a !== '' && a === norm(right)
}

// Magpie：整条启动链接拆成「网关地址 / 页面 Key」
function splitMagpieLink(raw: string): { gateway: string; pageKey: string } | null {
  const text = raw.trim()
  const queryAt = text.indexOf('?')
  if (queryAt < 0) return null
  const base = text.slice(0, queryAt)
  let key = ''
  for (const piece of text.slice(queryAt + 1).split('&')) {
    const eq = piece.indexOf('=')
    if (eq > 0 && piece.slice(0, eq) === 'k') {
      try {
        key = decodeURIComponent(piece.slice(eq + 1))
      } catch {
        key = piece.slice(eq + 1)
      }
    }
  }
  if (!key) return null
  // 页面端口 3430 → 数据面 3425；其它端口视为同一个反代入口，原样保留
  const gateway = base.replace(/:3430(?=\/|$)/, ':3425')
  return { gateway, pageKey: key }
}

// Magpie 页面 Key 输入（远程管理面必需；本地形态由配置目录里的 web-page.json 现读）
function onPageKeyInput(event: Event | string) {
  const channel = bindChannel.value
  const state = bindState[channel]
  if (!state) return
  state.input.pageKey = inputText(event)
}

// Magpie 配置目录输入（本地形态专用；留空表示用后端缺省目录）
function onConfigDirInput(event: Event | string) {
  const channel = bindChannel.value
  const state = bindState[channel]
  if (!state) return
  state.input.configDir = inputText(event)
}

// api-key 输入：直接写响应式状态（模板里用 $event 取 target，避免用未定义变量）
function onApiKeyInput(event: Event | string) {
  const channel = bindChannel.value
  const state = bindState[channel]
  if (!state) return
  state.input.apiKey = inputText(event)
}

// 模型开关：勾选只改本地草稿，点「保存」才落库（见 saveModelSelection）

// 回调地址兜底输入：同样写响应式状态
function onCallbackUrlInput(event: Event | string) {
  const channel = bindChannel.value
  const state = bindState[channel]
  if (!state) return
  state.handle.callbackUrl = inputText(event)
}

// ---------- 账号刷新 / 签到 / 改名 / 切主 / 删除 ----------
// 账号操作一律按 connectionId 精确寻址：label 可能被本次操作改掉（改名），
// 也可能历史重复；connectionId 是主键，能避免误改/误删同渠道的其他账号。
const accountRef = (conn: ChannelConnectionSummary) =>
  // 网关托管行是前端合成的，本地没有这条连接记录：不带 connectionId，
  // 后端才会走「本地无连接 → 借网关凭据」的回落。带上假 id 只会 404。
  // 同一上游多个账号时用 account 指定账号；provider 指定上游实例——
  // 一个渠道挂多个上游（Trae 国内/国际）时，不传 provider 两行都会显示整家合计。
  conn.hosted
    ? {
        ...(conn.account ? { account: conn.account } : {}),
        ...(conn.provider ? { provider: conn.provider } : {}),
      }
    : { connectionId: conn.connectionId, label: conn.label }

/** 到期文案：无 expiresAt 视为长期有效；已过期 / 不足一天按小时展示 */
function connExpireText(conn: ChannelConnectionSummary): string {
  const at = conn.expiresAt
  if (!at) return ''
  const diff = Number(at) - Date.now()
  if (!Number.isFinite(diff) || diff <= 0) return '已过期'
  const hours = Math.ceil(diff / 3_600_000)
  return hours < 24 ? `${hours} 小时后到期` : `${Math.ceil(diff / 86_400_000)} 天后到期`
}

async function refreshAccount(channel: string, conn: ChannelConnectionSummary) {
  const b = busyOf(channel)
  b.refresh = true
  try {
    const res = await channelApi.refresh(channel, accountRef(conn))
    const out = (res as any)?.data ?? res
    // 业务失败信封（success/ok=false）在 200/500 两种状态里都可能出现，统一当错误处理
    if (out?.ok === false || out?.success === false) {
      throw new Error(String(out?.error ?? out?.message ?? out?.msg ?? '刷新失败'))
    }
    // SPI refresh() 可能返回同一份凭据（渠道没有可刷新字段、或上游未下发新 token），
    // 此时若仍提示「凭据已刷新」，用户会以为刷新成功但过期时间没变是 bug。
    if (out?.refreshed === false) {
      ElMessage.info(out?.message ?? '凭据仍有效，无需刷新')
    } else {
      ElMessage.success('凭据已刷新')
    }
  } catch (e: any) {
    const message = String(e?.message ?? e ?? '').trim() || '请求失败'
    /*
     * 「key 不可续期」属于渠道能力边界，不是服务故障：
     * 用 warning 直说原因，不拼「刷新失败」，也不让别人以为重试就能好。
     */
    if (/不可续期|不支持刷新|未实现|NOT_IMPLEMENTED/i.test(message)) {
      ElMessage.warning(message)
    } else {
      ElMessage.error('刷新失败：' + message)
    }
  } finally {
    b.refresh = false
  }
}

/**
 * 把签到结果整理成一句可读文案。
 *
 * <p>签到结果的 Map 里既有 {@code checkin_message} 这类人话摘要，也有
 * {@code base_url} / {@code page_key} / {@code gateway_key} 等内部键；
 * 直接 {@code JSON.stringify} 打印会给用户看一屏 JSON，还可能把页面 Key 泄露到界面上。</p>
 *
 * @param result  后端回传的签到结果（已剔除凭据敏感键）
 * @param fallback 结果里没有可读文案时的兜底
 * @returns 建议直接展示的一句话
 */
function checkinSummary(result: Record<string, any>, fallback?: string): string {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  let base = text(result?.checkin_message) || text(result?.message) || text(result?.msg)
  if (!base) {
    const nickname = text(result?.nickname)
    base = nickname ? `${nickname} 签到完成` : ''
  }
  base = base || text(fallback) || '签到完成'
  // WorkBuddy 类渠道会带回积分变化，附在摘要后面比单独一个数字更有意义
  const credits = result?.credits
  const total = result?.credits_total
  if (credits !== undefined && credits !== null && credits !== '') {
    const suffix = total !== undefined && total !== null && total !== '' ? `${credits}/${total}` : String(credits)
    return `${base}（积分 ${suffix}）`
  }
  return base
}

async function checkin(channel: string, conn: ChannelConnectionSummary) {
  const b = busyOf(channel)
  b.sign = true
  try {
    const res = await channelApi.checkin(channel, accountRef(conn))
    const out = (res as any)?.data ?? res
    if (out?.ok === false) {
      ElMessage.warning(String(out?.message ?? '签到未完成'))
      return
    }
    const result = out?.result && typeof out.result === 'object' ? out.result : {}
    const summary = checkinSummary(result, out?.message)
    if (summary === '签到完成' && !out?.result) {
      ElMessage.info(summary)
    } else {
      ElMessage.success(summary)
    }
    // 签到会改变额度，签完立即重读，避免进度条停在签到前的旧数字
    if (creditSupported(activeSummary())) void loadCredit(conn)
  } catch (e: any) {
    ElMessage.error('签到失败：' + (e?.message ?? e))
  } finally {
    b.sign = false
  }
}

/**
 * 自动签到：全局开关，不按渠道存。
 *
 * 后端 {@code ChannelCheckinTask} 读全局键 {@code enable_channel_checkin}
 * （默认开启），每天 00:30 后替所有支持签到的渠道签到一次。渠道页这里只是
 * 一个入口：进入带签到能力的渠道时读一次回显，改动走 {@code PUT /v2/settings/global}
 * 写全局层（仅管理员）。
 */
const autoCheckin = ref(true)
const autoCheckinLoading = ref(false)
const autoCheckinLoaded = ref(false)

/** 读全局自动签到开关：一次成功即不再重复请求 */
async function loadAutoCheckin() {
  if (autoCheckinLoaded.value || autoCheckinLoading.value) return
  autoCheckinLoading.value = true
  try {
    const data = await channelApi.globalSettings()
    const raw = (data as any)?.enable_channel_checkin
    // 没有存过就用后端默认值（开启），不要把「缺省」当成「关闭」
    autoCheckin.value = raw === undefined || raw === null || String(raw).trim() === ''
      ? true
      : !/^(false|0|off|no)$/i.test(String(raw).trim())
    autoCheckinLoaded.value = true
  } catch {
    // 读不到只影响开关回显，不影响后端签到；保持默认值，等下次进页再试
  } finally {
    autoCheckinLoading.value = false
  }
}

/** 改全局自动签到开关：失败回滚，避免界面显示与实际不符 */
async function toggleAutoCheckin(enabled: boolean) {
  const previous = autoCheckin.value
  autoCheckin.value = enabled
  autoCheckinLoading.value = true
  try {
    await channelApi.saveGlobalSettings({ enable_channel_checkin: enabled ? 'true' : 'false' })
    autoCheckinLoaded.value = true
    ElMessage.success(enabled ? '已开启自动签到' : '已关闭自动签到')
  } catch (e: any) {
    autoCheckin.value = previous
    ElMessage.error('自动签到开关保存失败：' + (e?.message ?? e))
  } finally {
    autoCheckinLoading.value = false
  }
}

/**
 * 支持签到的渠道数。
 *
 * <p>自动签到是<b>全局</b>开关（后端按 {@code enable_channel_checkin} 给所有支持签到的
 * 渠道各签一次）。它以前画在某个渠道的「已授权连接」标题行里，看起来像这个渠道自己的
 * 设置；现在挪到左栏标题下的页级一行，只有存在可签到渠道时才出现。</p>
 */
const checkinChannelCount = computed<number>(
  () => channels.value.filter((c) => c.supportsCheckin).length,
)

// 有可签到渠道时才去读全局开关（没有可签到的渠道，这一行也不显示）
watch(
  checkinChannelCount,
  (count) => {
    if (count > 0) void loadAutoCheckin()
  },
  { immediate: true },
)

/**
 * 改名：弹输入框，默认填当前名。
 *
 * 提交后只就地更新该账号的 label，不整表重载——用户正在看的渠道/模型开关状态
 * 不该因为改个名被重置。
 */
async function renameAccount(channel: string, conn: ChannelConnectionSummary) {
  let newLabel: string
  try {
    const { value } = await ElMessageBox.prompt('请输入新的账号名称', '改名', {
      inputValue: conn.label ?? '',
      inputPattern: /\S/,
      inputErrorMessage: '名称不能为空',
      confirmButtonText: '保存',
      cancelButtonText: '取消',
    })
    newLabel = String(value ?? '').trim()
  } catch {
    return
  }
  if (!newLabel || newLabel === conn.label) return
  try {
    const res = await channelApi.renameConnection(channel, {
      ...accountRef(conn),
      newLabel,
    })
    const out = (res as any)?.data ?? res
    conn.label = out?.label ?? newLabel
    ElMessage.success('账号已改名')
  } catch (e: any) {
    ElMessage.error('改名失败：' + (e?.message ?? e))
  }
}

/**
 * 设为主账号。
 *
 * 后端保证主账号唯一（先降级其余 default），所以本地也同步把同渠道其它账号
 * 的 primary 清掉，避免界面出现两个「主账号」徽章直到下次刷新。
 */
async function setPrimaryAccount(channel: string, conn: ChannelConnectionSummary) {
  if (conn.primary) return
  try {
    await channelApi.setPrimary(channel, accountRef(conn))
    const summary = channels.value.find((c) => c.channel === channel)
    for (const c of summary?.connections ?? []) {
      c.primary = c.connectionId === conn.connectionId
      c.role = c.primary ? 'default' : 'backup'
    }
    ElMessage.success(`已将「${conn.label ?? conn.connectionId}」设为主账号`)
  } catch (e: any) {
    ElMessage.error('设为主账号失败：' + (e?.message ?? e))
  }
}

async function deleteAccount(channel: string, conn: ChannelConnectionSummary) {
  const name = conn.label ?? conn.connectionId
  try {
    await message.confirm(`删除账号「${name}」？`, '确认')
  } catch {
    return
  }
  try {
    await channelApi.deleteConnection(channel, accountRef(conn))
    ElMessage.success('账号已删除')
    await loadChannels()
  } catch (e: any) {
    ElMessage.error('删除失败：' + (e?.message ?? e))
  }
}

/** 账号排序：后端不保证顺序，主账号置顶，其余按绑定时间升序 */
function sortedConnections(c?: ChannelSummary): ChannelConnectionSummary[] {
  const list = [...(c?.connections ?? [])]
  return list.sort((a, b) => {
    if (!!a.primary !== !!b.primary) return a.primary ? -1 : 1
    return (a.createdAt ?? 0) - (b.createdAt ?? 0)
  })
}

// ---------- 模型 ----------
/**
 * 上游的「拉取模型」：问网关要这条上游此刻的模型清单。
 *
 * <p>网关自己会把结果落成这条上游的目录（{@code provider.pickedFrom}），不回写到
 * 本地库；这里只负责触发、报一句结果，然后回读一次让卡片跟上。新目录里哪些模型
 * 启用仍由网关给的状态决定，用户可以在模型卡上勾选后保存。</p>
 */
async function pullUpstreamModels(): Promise<void> {
  const provider = activeUpstream.value
  const channel = detailChannel.value
  if (!provider || !channel) return
  const b = busyOf(channel)
  b.models = true
  try {
    const res = await channelApi.magpieProviderAction(channel, 'models', {
      connectionId: gatewayConnectionId.value,
      provider: { ...provider },
    })
    const out = (res as any)?.data ?? res
    const result = (out?.result ?? out) as Record<string, any>
    // 后端把清单归一成 modelIds；没有这个字段时按 provider 形状解一层
    const rawIds = Array.isArray(result?.modelIds) ? result.modelIds : []
    const ids = rawIds.length
      ? rawIds.map((x: any) => String(x).trim()).filter(Boolean)
      : modelIdsOfProvider(result as MagpieProvider)
    const known = modelIdsOfProvider(provider)
    const fresh = ids.filter((id) => !known.includes(id))
    if (!ids.length) {
      ElMessage.info('上游没有返回模型清单')
    } else if (!fresh.length) {
      ElMessage.success(`上游返回 ${ids.length} 个模型，与网关目录一致`)
    } else {
      ElMessage.success(`上游返回 ${ids.length} 个模型，其中 ${fresh.length} 个是新增的，已并入模型卡`)
    }
    // 网关可能顺手刷新了目录，回读一次让卡片跟上
    await loadGatewayIndex()
    syncModelDraft()
  } catch (e: any) {
    ElMessage.error('拉取失败：' + (e?.message ?? e))
  } finally {
    b.models = false
  }
}

async function pullModels(channel: string) {
  if (isUpstreamView.value) {
    await pullUpstreamModels()
    return
  }
  const b = busyOf(channel)
  b.models = true
  try {
    const summary = channels.value.find((c) => c.channel === channel)
    // 用页面展示的账号行定位：网关托管时本地没有连接，按本地 connections 取会得到
    // 空数组、把「按哪个账号拉」说成默认账号。托管行的 accountRef 不带假 id。
    const conns = displayConnections(summary)
    // 显式选主账号：不传寻址参数时后端取哪条取决于查询顺序，用户无从得知。
    const target = conns.find((x) => x.primary) ?? conns[0]
    const label = target?.label
    // 渠道绑了多个账号时，不传 label 会让后端取「第一个账号」，用户无从得知拉的是谁的模型。
    if (conns.length > 1) {
      ElMessage.info(`该渠道有 ${conns.length} 个账号，当前按「${label ?? '默认账号'}」拉取`)
    }
    const targetRef = target ? accountRef(target) : {}
    const res = await channelApi.listModels(channel, targetRef)
    const out = (res as any)?.data ?? res
    if (out?.models?.length) {
      // 免登录渠道（对话 / 出图 / 视频 / 3D 内置渠道）的清单就是「此刻可用的全部模型」，
      // 落库即启用；账号渠道仍然只同步目录，启用与否由用户在页面上勾。
      const keyless = out?.keyless === true
      ElMessage.success(`拉取到 ${out.models.length} 个模型，正在落库…`)
      // 落库走渠道专用端点（SPI listModels → sys_ai_provider_model），
      // 而非 /api/providers/{id}/models/import-all（该端点对 oauth 类 provider 会失败）。
      const impRes = await channelApi.importModels(channel, targetRef)
      const imp = (impRes as any)?.data ?? impRes
      if (imp?.ok) {
        ElMessage.success(
          keyless
            ? `落库完成：新增 ${imp.created ?? 0}，更新 ${imp.updated ?? 0}（免登录渠道直接启用）`
            : `落库完成：新增 ${imp.created ?? 0}，更新 ${imp.updated ?? 0}（新模型默认不启用）`,
        )
      }
      // 以数据库为准重建模型清单：拉取只负责同步目录，启用哪些由用户在页面上
      // 勾选保存。以前这里直接把本次拉到的清单写成 enabled=true，等于替用户
      // 把所有新模型全开，用户还得逐个关掉。
      await loadChannels()
      syncModelDraft(channel)
    } else {
      ElMessage.info('未返回模型')
    }
  } catch (e: any) {
    // 后端的 NOT_FOUND 文案已经是面向用户的（「还没有绑定账号…」），原样透出；
    // 其余异常才补一句兜底，避免把英文 / 堆栈甩给用户。
    const msg = String(e?.message ?? '').trim()
    ElMessage.error(msg || '这次没有拉到模型，请稍后再试')
  } finally {
    b.models = false
  }
}

// ---------- 模型选择（本地草稿 + 一次保存） ----------
//
// 勾选 / 全选 / 反选 / 全不选都只改本地草稿，不发请求；点「保存」才把有变化的
// 模型一次性提交。此前「全选」会逐个模型串行 PUT（82 个模型 = 82 次往返），
// 用户看到的「只是保存渠道和模型关系却这么慢」就来自这里。

/** 模型选择草稿：channel -> model -> enabled；只在前端暂存 */
const modelDraft = ref<Record<string, Record<string, boolean>>>({})
/** 保存中（与「拉取模型」分开，工具条文案才不会串成「拉取中…」） */
const modelSaving = ref(false)

/**
 * 按当前这一页（渠道或上游）的模型清单重建草稿。
 *
 * <p>拉取模型成功、切换渠道 / 上游时调用；键取 {@link detailDraftKey}，
 * 渠道与上游各自记住自己的勾选。</p>
 *
 * @param key 草稿键；缺省为当前这一页
 */
function syncModelDraft(key = detailDraftKey.value) {
  const models = detailSummary()?.models ?? []
  const next: Record<string, boolean> = {}
  for (const m of models) next[m.model] = m.enabled !== false
  modelDraft.value[key] = next
}

/** 模型当前是否被选中：以草稿为准，草稿没有则回落到已保存状态 */
const modelEnabled = (m: { model: string; enabled?: boolean }): boolean => {
  const draft = modelDraft.value[detailDraftKey.value]
  return draft && m.model in draft ? (draft[m.model] as boolean) : m.enabled !== false
}

/** 有变化的模型（点「保存」时提交这些） */
const modelChanges = computed<Array<{ model: string; enabled: boolean }>>(() => {
  const models = detailSummary()?.models ?? []
  const draft = modelDraft.value[detailDraftKey.value] ?? {}
  const changes: Array<{ model: string; enabled: boolean }> = []
  for (const m of models) {
    const want = m.model in draft ? (draft[m.model] as boolean) : m.enabled !== false
    if (want !== (m.enabled !== false)) changes.push({ model: m.model, enabled: want })
  }
  return changes
})

/** 已选模型数（工具条展示「已选 N / M」） */
const modelSelectedCount = computed(
  () => (detailSummary()?.models ?? []).filter((m) => modelEnabled(m)).length,
)

/** 数字去掉多余小数位（0.15 / 1 / 12.5） */
function compactNumber(value: number): string {
  if (!Number.isFinite(value)) return ''
  return String(Number(value.toFixed(4)))
}

/**
 * 模型单价文案：{@code $输入 / $输出}（USD / 百万 token）。
 *
 * <p>渠道摘要里的价格来自模型行 metrics（上游 / 指标库），没有就是没有：
 * 缺值返回空串，模板据此不显示价格标签，不会把「未知」写成 $0。</p>
 *
 * @param m 渠道摘要里的模型项
 * @returns 展示文案（可为空串）
 */
function modelPriceText(m: any): string {
  const parts: string[] = []
  if (m?.priceInput !== undefined && m?.priceInput !== null) {
    parts.push('$' + compactNumber(Number(m.priceInput)))
  }
  if (m?.priceOutput !== undefined && m?.priceOutput !== null) {
    parts.push('$' + compactNumber(Number(m.priceOutput)))
  }
  return parts.length ? `${parts.join(' / ')}/M` : ''
}

/** 价格标签的悬浮说明：写清单位，避免把「每百万 token」当成每次调用 */
function modelPriceTitle(m: any): string {
  const text = modelPriceText(m)
  return text ? `每百万 token 价格（USD，输入 / 输出）：${text}` : ''
}

/**
 * 模型是否免费。
 *
 * <p>两个来源：指标库明确标注（输入输出价格都是 0，或上游写了 free），
 * 以及上游模型 ID 的免费命名约定 —— Kilo / OpenCode 之类的聚合源用
 * {@code :free}、{@code -free}、{@code /free} 后缀标识免费档。只看 ID
 * 里的独立片段，避免把 {@code freedom} 这类词误判成免费。</p>
 *
 * @param m 渠道摘要里的模型项
 */
function modelIsFree(m: any): boolean {
  if (m?.free === true) return true
  const id = String(m?.model ?? '')
  return /(^|[/:_-])free($|[/:_-])/i.test(id)
}

/** 点胶囊：直接切换选中态（不落库） */
function toggleModelChip(m: { model: string; enabled?: boolean }) {
  if (!modelsManageable(detailSummary())) return
  if (!modelDraft.value[detailDraftKey.value]) syncModelDraft()
  const draft = modelDraft.value[detailDraftKey.value]
  const current = m.model in draft ? (draft[m.model] as boolean) : m.enabled !== false
  draft[m.model] = !current
}

/**
 * 批量改草稿：全选 / 全不选 / 反选 / 全选免费都不发请求。
 *
 * <p>「全选免费」只把明确免费的模型打开，付费模型的勾选状态保持不变：
 * 用户点它是想一键用上免费额度，不是想顺手关掉已经买过的模型。</p>
 *
 * @param target 目标动作
 */
function setAllModelDraft(target: 'all' | 'none' | 'invert' | 'free') {
  const models = detailSummary()?.models ?? []
  if (!models.length) {
    ElMessage.info('这里还没有模型，请先拉取模型')
    return
  }
  if (target === 'free' && !models.some((m) => modelIsFree(m))) {
    ElMessage.info('这里没有标记为免费的模型')
    return
  }
  if (!modelDraft.value[detailDraftKey.value]) syncModelDraft()
  const draft = modelDraft.value[detailDraftKey.value]
  for (const m of models) {
    const current = m.model in draft ? (draft[m.model] as boolean) : m.enabled !== false
    if (target === 'free') {
      if (modelIsFree(m)) draft[m.model] = true
      continue
    }
    draft[m.model] = target === 'all' ? true : target === 'none' ? false : !current
  }
}

/** 丢弃草稿，回到后台已保存状态 */
function resetModelDraft() {
  syncModelDraft()
}

/**
 * 上游模型保存：把勾选结果写回网关。
 *
 * <p>magpie 的 {@code provider.models} 写的就是「这条上游提供哪些模型」：列在里面的
 * 会被网关启用，没列的被停用。所以保存时提交的是<b>当前勾选的 id 列表</b>，
 * 不是逐项补丁；一个都没勾时同时置 {@code noModels}，否则网关会退回「自动挑几个」
 * 而不是「一个都不给」。</p>
 *
 * <p>走 {@code POST /api/provider/save}（对已存在的 provider 是合并写：没提交的字段
 * 保持原值，包括 key / 预设 / 账号），写完回读一次网关清单让卡片跟上。</p>
 */
async function saveUpstreamModels(): Promise<void> {
  const provider = activeUpstream.value
  const channel = detailChannel.value
  const id = String(provider?.id ?? '')
  if (!provider || !channel || !id) return
  const b = busyOf(channel)
  if (b.models || modelSaving.value) return
  const models = detailSummary()?.models ?? []
  const draft = modelDraft.value[detailDraftKey.value] ?? {}
  const enabled = models
    .filter((m) => (m.model in draft ? (draft[m.model] as boolean) : m.enabled !== false))
    .map((m) => m.model)
  modelSaving.value = true
  try {
    await channelApi.saveMagpieProvider(channel, {
      connectionId: gatewayConnectionId.value,
      provider: {
        id,
        models: enabled,
        // 空列表 + noModels：告诉网关「这条上游一个模型都不提供」，不是「自动挑」
        noModels: enabled.length === 0,
        bestInFamily: false,
      },
    })
    await loadGatewayIndex()
    syncModelDraft()
    ElMessage.success(
      enabled.length
        ? `已保存：网关为这条上游启用 ${enabled.length} 个模型`
        : '已保存：这条上游不再向网关提供模型',
    )
  } catch (e: any) {
    ElMessage.error('保存失败：' + (e?.message ?? e))
  } finally {
    modelSaving.value = false
  }
}

/**
 * 上游启停：调网关自己的 {@code /api/provider/{on|off}}（只翻一个开关）。
 *
 * <p>不用 save 代劳：save 收的是整份 provider 视图，缺省字段由网关按预设补齐，
 * 为了改一个布尔值去写整条上游不划算。</p>
 *
 * @param enabled true=启用（网关纳入路由），false=停用
 */
async function toggleUpstreamEnabled(enabled: boolean): Promise<void> {
  const provider = activeUpstream.value
  const channel = detailChannel.value
  const id = String(provider?.id ?? '')
  if (!provider || !channel || !id) return
  const b = busyOf(channel)
  if (b.refresh) return
  b.refresh = true
  try {
    await channelApi.magpieProviderAction(channel, enabled ? 'on' : 'off', {
      connectionId: gatewayConnectionId.value,
      provider: { id },
    })
    await loadGatewayIndex()
    ElMessage.success(enabled ? '已启用：网关会把它纳入路由' : '已停用：网关不再把它纳入路由')
  } catch (e: any) {
    ElMessage.error((enabled ? '启用失败：' : '停用失败：') + (e?.message ?? e))
  } finally {
    b.refresh = false
  }
}

/** 保存：只提交有变化的模型，一次请求 */
async function saveModelSelection() {
  // 上游的启用状态在网关里（provider.models），提交的是勾选后的整份清单
  if (isUpstreamView.value) {
    await saveUpstreamModels()
    return
  }
  const changes = modelChanges.value
  if (!changes.length) {
    ElMessage.info('没有需要保存的改动')
    return
  }
  const b = busyOf(activeChannel.value)
  if (b.models) return
  modelSaving.value = true
  const channel = activeChannel.value
  try {
    const res = await channelApi.setModelsEnabled(channel, changes)
    const out = (res as any)?.data ?? res
    if (out?.ok === false) {
      throw new Error(String(out?.message ?? '保存失败'))
    }
    const summary = channels.value.find((c) => c.channel === channel)
    for (const change of changes) {
      const m = summary?.models?.find((x) => x.model === change.model)
      if (m) m.enabled = change.enabled
    }
    syncModelDraft(channel)
    ElMessage.success(`已保存 ${changes.length} 个模型的启用状态`)
  } catch (e: any) {
    ElMessage.error('保存失败：' + (e?.message ?? e))
  } finally {
    modelSaving.value = false
  }
}

// ---------- 文生图渠道：试出图 ----------
// DuckDuckGo / Trae 这类渠道没有「模型清单」可配置（内置一个默认出图实现），
// 只给一张空列表，用户看到的就是「啥也没有」。这里给一块最小可用的试出图面板：
// 提示词 → 生成 → 结果留在页面上，让渠道本身可被验证。

/** 试出图的提示词 */
const imagePrompt = ref('')
/** 出图比例（渠道支持的档位不多，给固定的几个） */
const imageRatio = ref('1:1')
/** 需要登录态的渠道（Trae）临时填的令牌，只随本次请求发送 */
const imageToken = ref('')
/** 出图请求进行中 */
const imageBusy = ref(false)
/** 最近一次出图的结果 */
const imageResults = ref<Array<{ url: string; thumbUrl?: string }>>([])
/** 出图失败原因（渠道上游的错误原样展示） */
const imageError = ref('')
/** 选中的出图模型；渠道没有模型清单时为空 */
const imageModel = ref('')

/** 当前渠道是不是文生图渠道 */
const isImageChannel = computed(() => kindOf(activeSummary()) === 'IMAGE')

/** 出图可选模型：渠道摘要里的模型清单，可能为空 */
const imageModelOptions = computed(() => activeSummary()?.models ?? [])

/**
 * 换渠道时清掉上一渠道的出图输入与结果。
 *
 * <p>出图结果 URL 往往带时效签名，跨渠道混在一起既会误导，也会让用户以为
 * 上一张图是当前渠道出的。</p>
 */
function resetImageTest(): void {
  imagePrompt.value = ''
  imageRatio.value = '1:1'
  imageToken.value = ''
  imageResults.value = []
  imageError.value = ''
  imageBusy.value = false
  imageModel.value = ''
}

/**
 * 按提示词出一张图。
 *
 * <p>失败时保留用户已写的提示词，只把上游给的原因显示出来（如 DuckDuckGo 的
 * 出图限额、Trae 的登录态失效），不做「生成成功」的假提示。</p>
 */
async function runImageTest(): Promise<void> {
  const prompt = imagePrompt.value.trim()
  if (!prompt || imageBusy.value) return
  const channel = activeChannel.value
  if (!channel) return
  imageBusy.value = true
  imageError.value = ''
  imageResults.value = []
  try {
    const res = await channelApi.generateImage(channel, {
      prompt,
      ratio: imageRatio.value,
      n: 1,
      ...(imageModel.value ? { model: imageModel.value } : {}),
      ...(imageToken.value.trim() ? { token: imageToken.value.trim() } : {}),
    })
    const out = (res as any)?.data ?? res
    const images = (out?.images ?? []) as Array<{ url?: string; thumbUrl?: string }>
    const rows = images
      .filter((x) => !!x?.url)
      .map((x) => ({ url: String(x.url), thumbUrl: x.thumbUrl ? String(x.thumbUrl) : undefined }))
    imageResults.value = rows
    if (!rows.length) imageError.value = '上游没有返回图片地址，请换个提示词再试'
  } catch (e: any) {
    imageError.value = e?.message ?? String(e)
  } finally {
    imageBusy.value = false
  }
}

// ---------- 对话渠道：试对话 ----------
// 与「试出图」对称：chat-duckduckgo / chat-pollinations 这类免登录对话渠道
// 没有账号区可展示，模型页以前只剩模型清单；这里给一块最小可用的试对话面板：
// 提示词 → 发送 → 回答留在页面上，渠道通不通一问便知。

/** 试对话的提示词 */
const chatProbePrompt = ref('')
/** 需要登录态的渠道临时填的令牌，只随本次请求发送，不落任何存储 */
const chatProbeToken = ref('')
/** 试对话进行中 */
const chatProbeBusy = ref(false)
/** 最近一次试对话的回答 */
const chatProbeAnswer = ref('')
/** 回答耗时（秒）：发送中实时跳动，回答落地后优先用后端统计的 elapsedMs */
const chatProbeElapsed = ref(0)
/** 试对话失败原因；429 限流 / 鉴权失败 / 地址错误单独给友好提示 */
const chatProbeError = ref('')
/** 选中的对话模型；渠道没有模型清单时为空（走渠道默认模型） */
const chatProbeModel = ref('')
/** 自定义提供商渠道试对话时临时指定的上游地址（OpenAI 兼容网关），只随本次请求发送 */
const chatProbeBaseUrl = ref('')
/** 回答已复制到剪贴板的短暂标记 */
const chatProbeCopied = ref(false)
/** 高级参数：系统提示词，随请求透传给上游 system 角色，仅本次请求生效、不落任何存储 */
const chatProbeSystem = ref('')
/** 高级参数折叠开关：默认收起，点开才出现系统提示词输入 */
const chatProbeAdvancedOpen = ref(false)
/** 在途试对话的中止句柄：点「取消」或切渠道时中断请求 */
const chatProbeAbort = ref<AbortController | null>(null)
/** 试对话会话序号：切渠道 / 重发都会自增，旧请求的迟到结果不再写回面板 */
let chatProbeSeq = 0
/** 发送中实时计时器句柄 */
let chatProbeTimer: number | null = null

/** 预设提示词：一键填充，免得每次现想验证语 */
const CHAT_PROBE_PRESETS = [
  { label: '打招呼', text: '你好，请用一句话介绍你自己' },
  { label: '写首诗', text: '以「小雨」为题写一首五言绝句' },
  { label: '算术题', text: '计算 17 × 23 等于多少？' },
  { label: '中译英', text: '把「今天天气不错」翻译成英文' },
]

/** 套用预设提示词（直接覆盖当前输入，填完即可发送） */
function applyChatProbePreset(text: string): void {
  chatProbePrompt.value = text
}

/** 提示词框内 Ctrl/⌘ + Enter 直接发送（与聊天软件一致的肌肉记忆） */
function onChatProbeKeydown(event: Event | KeyboardEvent): void {
  // el-input 把 keydown 声明为 Event | KeyboardEvent，运行时必为 KeyboardEvent，这里收窄一次
  if (!(event instanceof KeyboardEvent)) return
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault()
    void runChatProbe()
  }
}

/**
 * 把试对话失败翻译成可操作的人话；上游原文附在后面便于定位。
 *
 * <p>后端把上游异常统一包成「渠道试对话失败：…」抛出，上游网关的报错细节
 * （invalid key / insufficient quota / model not found 等）都在消息文本里，
 * 这里按状态码与关键词分级映射，不吞原文。</p>
 */
function chatProbeErrorText(e: unknown): string {
  const err = e as { message?: string; status?: number; code?: string; name?: string }
  const raw = String(err?.message ?? e ?? '').trim() || '请求失败'
  if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED' || /cancel|abort/i.test(raw)) {
    return '已取消本次试对话'
  }
  const status = Number(err?.status)
  if (status === 401 || /401|unauthorized|invalid.{0,12}key|incorrect api key/i.test(raw)) {
    return '鉴权失败（401）：API Key 或令牌无效，请检查后重试'
  }
  if (status === 402 || /payment required|insufficient|余额不足|额度不足|quota exceeded/i.test(raw)) {
    return `余额不足（402）：上游账户额度耗尽或未充值 —— ${raw}`
  }
  if (status === 403 || /403|forbidden/i.test(raw)) {
    return '访问被拒（403）：该凭据无权访问此模型或网关'
  }
  if (status === 404 || /404|not found/i.test(raw)) {
    return '上游不存在（404）：请检查接口地址与模型名'
  }
  if (status === 429 || /429|rate.?limit|限流|too many/i.test(raw)) {
    return '触发上游限流：免费渠道有调用频率限制，请稍等片刻再试'
  }
  if (err?.code === 'ECONNABORTED' || /timed? ?out|timeout|超时/i.test(raw)) {
    return `上游超时：网关长时间未返回回答 —— ${raw}`
  }
  if (/network|failed to fetch|request failed|connect|econnrefused|socket|连接|网络/i.test(raw)) {
    return `网络错误：连不上上游或后端代理 —— ${raw}`
  }
  return raw
}

/** 当前渠道是不是免登录对话渠道（kind=CHAT，后端 ChatChannelProvider SPI） */
const isChatChannel = computed(() => builtinKindOf(activeSummary()) === 'chat')

/** 试对话可选模型：渠道摘要里的模型清单（元数据 + 实时补拉），可能为空 */
const chatProbeModelOptions = computed(() => activeSummary()?.models ?? [])

/** 自定义提供商渠道：试对话可临时指定 OpenAI 兼容网关地址与 API Key */
const isCustomEndpointChannel = computed(() => activeChannel.value === 'chat-custom')

/** 令牌输入框标签：自定义提供商填 API Key，其余渠道填登录态令牌 */
const chatProbeTokenLabel = computed(() =>
  isCustomEndpointChannel.value ? 'API Key（Bearer，仅本次请求生效）' : '登录令牌（需要登录态的渠道才填）')

/** 换渠道时清掉上一渠道的试对话输入与回答；在途请求一并中止，回答不会落错面板 */
function resetChatProbe(): void {
  chatProbeSeq += 1
  chatProbeAbort.value?.abort()
  if (chatProbeTimer !== null) {
    window.clearInterval(chatProbeTimer)
    chatProbeTimer = null
  }
  chatProbeAbort.value = null
  chatProbePrompt.value = ''
  chatProbeToken.value = ''
  chatProbeSystem.value = ''
  chatProbeAnswer.value = ''
  chatProbeElapsed.value = 0
  chatProbeError.value = ''
  chatProbeBusy.value = false
  chatProbeModel.value = ''
  chatProbeBaseUrl.value = ''
  chatProbeCopied.value = false
}

/**
 * 发一次试对话。
 *
 * <p>后端 {@code POST /api/channels/{channel}/chat} 同步返回完整回答；
 * 常见失败（限流 / 鉴权 / 余额 / 地址 / 超时）映射成人话，其余原样展示，
 * 不做「对话成功」的假提示。发送中实时计时，可点「取消」中止在途请求。</p>
 */
async function runChatProbe(): Promise<void> {
  const prompt = chatProbePrompt.value.trim()
  if (!prompt || chatProbeBusy.value) return
  const channel = activeChannel.value
  if (!channel) return
  const seq = ++chatProbeSeq
  chatProbeBusy.value = true
  chatProbeError.value = ''
  chatProbeAnswer.value = ''
  chatProbeElapsed.value = 0
  const startedAt = Date.now()
  // 发送中实时计时：慢渠道不再黑盒干等
  chatProbeTimer = window.setInterval(() => {
    chatProbeElapsed.value = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
  }, 1000)
  const controller = new AbortController()
  chatProbeAbort.value = controller
  try {
    const res = await channelApi.chat(channel, {
      prompt,
      ...(chatProbeSystem.value.trim() ? { system: chatProbeSystem.value.trim() } : {}),
      ...(chatProbeModel.value ? { model: chatProbeModel.value } : {}),
      ...(chatProbeToken.value.trim() ? { token: chatProbeToken.value.trim() } : {}),
      ...(isCustomEndpointChannel.value && chatProbeBaseUrl.value.trim()
        ? { baseUrl: chatProbeBaseUrl.value.trim() } : {}),
    }, { signal: controller.signal })
    if (seq !== chatProbeSeq) return
    const out = (res as any)?.data ?? res
    chatProbeAnswer.value = String(out?.answer ?? '')
    const elapsedMs = Number(out?.elapsedMs)
    chatProbeElapsed.value = Number.isFinite(elapsedMs) && elapsedMs > 0
      ? Math.max(1, Math.round(elapsedMs / 1000))
      : Math.max(1, Math.round((Date.now() - startedAt) / 1000))
    if (!chatProbeAnswer.value) chatProbeError.value = '上游没有返回回答内容，请稍后再试'
  } catch (e) {
    if (seq !== chatProbeSeq) return
    chatProbeError.value = chatProbeErrorText(e)
  } finally {
    if (seq === chatProbeSeq) {
      if (chatProbeTimer !== null) {
        window.clearInterval(chatProbeTimer)
        chatProbeTimer = null
      }
      chatProbeAbort.value = null
      chatProbeBusy.value = false
    }
  }
}

/** 取消在途试对话：中止请求并停表，回答区保持为空 */
function cancelChatProbe(): void {
  chatProbeAbort.value?.abort()
}

/** 把回答复制到剪贴板（非安全上下文等场景静默失败，不打断阅读） */
async function copyChatProbeAnswer(): Promise<void> {
  if (!chatProbeAnswer.value) return
  try {
    await navigator.clipboard.writeText(chatProbeAnswer.value)
    chatProbeCopied.value = true
    window.setTimeout(() => { chatProbeCopied.value = false }, 1500)
  } catch {
    // 剪贴板不可用时保持静默
  }
}

/** 清掉当前回答与错误，回答区收起 */
function clearChatProbeResult(): void {
  chatProbeAnswer.value = ''
  chatProbeError.value = ''
  chatProbeElapsed.value = 0
  chatProbeCopied.value = false
}


// 渠道按「种类」与「支持的账号类型」两个正交维度描述：
//   kind = AI / SMS / EMAIL；accountTypes ⊂ { FIXED, TEMPORARY }。
// 历史响应缺省时按「AI + 仅固定账号」处理，保证向后兼容。
/** 渠道支持的账号类型（缺省仅固定账号） */
const accountTypesOf = (c?: ChannelSummary): string[] =>
  (c?.accountTypes ?? ['FIXED']).map((t) => String(t).toUpperCase())
/** 是否支持固定账号（长期绑定 / 授权） */
const supportsFixed = (c?: ChannelSummary): boolean => accountTypesOf(c).includes('FIXED')

/**
 * 渠道种类展示名。
 *
 * <p>渠道管理只有一种模型：渠道 + 账号。AI 账号渠道与免登录渠道在后台
 * 都提供 CHAT 能力（AI 走 AccountChannelAuthManager，免登录走 FreeChatClient），
 * 因此两者角标统一为 CHAT，不再单列「AI」种类。</p>
 */
const KIND_TEXT: Record<string, string> = {
  AI: 'CHAT',
  CHAT: 'CHAT',
  IMAGE: 'IMAGE',
  VIDEO: 'VIDEO',
  MODEL_3D: '3D',
  SMS: 'SMS',
  EMAIL: 'EMAIL',
}
const kindOf = (c?: ChannelSummary): string => String(c?.kind ?? 'AI').toUpperCase()
const kindText = (c?: ChannelSummary): string => KIND_TEXT[kindOf(c)] ?? kindOf(c)
/**
 * 是否有「渠道 + 账号」这一层。
 *
 * <p>免登录对话 / 文生图渠道（kind=CHAT/IMAGE）由 SPI 直接提供，没有账号表；
 * 网关型渠道（supportsUpstream）的账号在 magpie 里。只有普通 AI 账号渠道才有
 * 统一账号接口，别的渠道去请求只会拿到「未注册的渠道: image-duckduckgo」。</p>
 */
const accountsSupported = (c?: ChannelSummary): boolean =>
  kindOf(c) === 'AI' && !c?.supportsUpstream

/**
 * 模型清单是否可逐项配置（勾选 + 保存启用状态）。
 *
 * <p>AI 账号渠道与免登录对话 / 文生图渠道都有模型清单，都需要能配置；三者的
 * 启用状态都落在 {@code sys_ai_provider_model}（后端按渠道标识惰性建 provider 行），
 * 保存走同一个 {@code PUT /models/enabled}。短信 / 邮件渠道没有模型，自然不显示。</p>
 *
 * @param c 渠道摘要
 * @returns true 表示可勾选、可保存
 */
const modelsManageable = (c?: ChannelSummary): boolean => (c?.models ?? []).length > 0

/**
 * 模型能否从上游拉取。
 *
 * <p>AI 账号渠道有授权账号，{@code /list-models} 问的是该账号此刻可用模型；
 * 免登录对话 / 文生图 / 文生视频 / 图生 3D 渠道的模型由客户端内置，
 * 后端从各自的 SPI 注册表直接给出清单（不需要账号）。两类都能拉，
 * 只是短信 / 邮件渠道没有模型，不显示按钮。</p>
 *
 * @param c 渠道摘要
 * @returns true 表示可拉取
 */
const modelsPullable = (c?: ChannelSummary): boolean =>
  ['AI', 'CHAT', 'IMAGE', 'VIDEO', 'MODEL_3D'].includes(kindOf(c))

/**
 * 模型任务类型 → 中文短标签。
 *
 * <p>后端从免登录渠道 SPI 拉取时会把 {@code tasks} 一起落库，并在渠道摘要里透出；
 * 一个渠道同时有对话与出图模型时，卡片上必须能区分，否则用户只看到一串模型名。</p>
 */
const MODEL_TASK_LABELS: Record<string, string> = {
  chat: '对话',
  image_generation: '图片',
  video_generation: '视频',
  model_3d: '3D',
  embedding: '向量',
  rerank: '重排',
  audio_generation: '音频',
  speech_recognition: '语音识别',
}

/**
 * 模型能力标签。
 *
 * @param m 渠道模型行
 * @returns 中文短标签；无 tasks 时按渠道种类兜底
 */
const modelTaskLabel = (m: any): string => {
  const tasks = Array.isArray(m?.tasks) ? m.tasks : []
  for (const task of tasks) {
    const label = MODEL_TASK_LABELS[String(task ?? '').toLowerCase()]
    if (label) return label
  }
  const kind = kindOf(detailSummary())
  if (kind === 'IMAGE') return '图片'
  if (kind === 'VIDEO') return '视频'
  if (kind === 'MODEL_3D') return '3D'
  return '对话'
}

/** 能力标签的样式键：不同能力给不同配色，扫一眼就能分出对话与出图 */
const modelTaskKey = (m: any): string => {
  const label = modelTaskLabel(m)
  if (label === '图片') return 'image'
  if (label === '视频') return 'video'
  if (label === '3D') return 'model3d'
  if (label === '向量') return 'vector'
  if (label === '重排') return 'vector'
  if (label === '音频') return 'audio'
  if (label === '语音识别') return 'audio'
  return 'chat'
}

/**
 * 模型展示顺序：已启用的排前面，其余保持后台 sortOrder 原序。
 *
 * <p>草稿会实时改变启用状态，所以排序按 {@link modelEnabled} 计算，勾选后
 * 卡片会立刻上移；取消勾选则回落到未启用组。</p>
 */
const sortedModels = computed(() => {
  const models = [...(detailSummary()?.models ?? [])]
  return models
    .map((m, index) => ({ m, index }))
    .sort((a, b) => {
      const ea = modelEnabled(a.m) ? 0 : 1
      const eb = modelEnabled(b.m) ? 0 : 1
      return ea !== eb ? ea - eb : a.index - b.index
    })
    .map((item) => item.m)
})

/**
 * 模型卡一次画多少个。
 *
 * <p>渠道一般十几个模型，网关上游却能到 493 个（OpenRouter）。全画出来是一面
 * 没有重点的字墙，切页签也要等它排版；先给一屏，想看的点「展开全部」。</p>
 */
const MODEL_CARD_PAGE = 60

/** 当前这一页画到第几个模型 */
const modelLimit = ref<number>(MODEL_CARD_PAGE)

// ---------- 模型搜索 / 筛选 ----------
/** 模型搜索关键字：匹配模型 ID 与别名（网关上游动辄数百个模型，先缩小范围再勾选） */
const modelSearch = ref('')
/** 价格筛选：all=全部 / free=免费 / paid=付费（口径与模型卡的「免费」标签一致） */
const modelPriceFilter = ref<'all' | 'free' | 'paid'>('all')
/** 任务类型筛选：all=全部，其余取值是模型卡能力标签的样式键（chat / image / …） */
const modelTaskFilter = ref('all')

/** 当前渠道模型里实际出现过的任务类型（按模型卡同一套 modelTaskKey 归纳，保持口径一致） */
const modelTaskOptions = computed(() => {
  const ORDER = ['chat', 'image', 'video', 'model3d', 'vector', 'audio']
  const LABELS: Record<string, string> = {
    chat: '对话',
    image: '图片',
    video: '视频',
    model3d: '3D',
    vector: '向量/重排',
    audio: '音频/语音',
  }
  const present = new Set<string>()
  for (const m of detailSummary()?.models ?? []) present.add(modelTaskKey(m))
  return ORDER.filter((k) => present.has(k)).map((k) => ({ value: k, label: LABELS[k] }))
})

/** 搜索 + 价格 + 任务类型三重筛选后的模型清单（visibleModels 在它之上再分页） */
const filteredModels = computed(() => {
  const kw = modelSearch.value.trim().toLowerCase()
  return sortedModels.value.filter((m: any) => {
    if (kw && !String(m?.model ?? '').toLowerCase().includes(kw) && !String(m?.alias ?? '').toLowerCase().includes(kw)) return false
    if (modelPriceFilter.value === 'free' && !modelIsFree(m)) return false
    if (modelPriceFilter.value === 'paid' && modelIsFree(m)) return false
    if (modelTaskFilter.value !== 'all' && modelTaskKey(m) !== modelTaskFilter.value) return false
    return true
  })
})

/** 是否处于筛选状态（决定「无匹配」空态与收起按钮的口径） */
const modelFilterActive = computed(
  () => modelSearch.value.trim() !== '' || modelPriceFilter.value !== 'all' || modelTaskFilter.value !== 'all',
)

// 关键字 / 筛选一变，分页回到第一屏：避免上一个条件里「展开全部」的状态跨条件残留
watch([modelSearch, modelPriceFilter, modelTaskFilter], () => {
  modelLimit.value = MODEL_CARD_PAGE
})

/** 真正渲染的模型卡（筛选后的前 {@link MODEL_CARD_PAGE} 个，或用户已展开） */
const visibleModels = computed(() => filteredModels.value.slice(0, modelLimit.value))

/** 还有多少个（筛选后的）模型没画（为 0 时不显示「展开全部」） */
const modelHiddenCount = computed(() => Math.max(0, filteredModels.value.length - modelLimit.value))

// ---------- 渠道账号（/api/accounts，按 channelKey 归属） ----------
/*
 * 渠道管理只有一种模型：渠道 + 账号。
 * AI 账号渠道（AccountChannelAuthManager）与免登录渠道（FreeChatClient：
 * DuckDuckGo / Trae / Pollinations）都按同一套「账号」管理，不再给免登录渠道
 * 单独做对话 / 出图操作页。免登录渠道的密钥可留空或随意填。
 */
const accounts = ref<ChannelAccount[]>([])
const accountsLoading = ref(false)
const accountsError = ref('')

/** 拉取当前渠道下的账号 */
async function loadAccounts() {
  const channel = activeChannel.value
  if (!channel) {
    accounts.value = []
    return
  }
  /*
   * 网关型渠道（magpie）的账号由网关托管；免登录对话 / 文生图渠道没有账号表。
   * 这两类都直接跳过请求，避免拉出一片空列表或「未注册的渠道」。
   */
  if (!accountsSupported(activeSummary())) {
    accounts.value = []
    accountsLoading.value = false
    accountsError.value = ''
    return
  }
  accountsLoading.value = true
  accountsError.value = ''
  try {
    const rows = await channelApi.accounts(channel)
    // 切渠道期间返回的旧响应直接丢弃，避免串到新渠道下
    if (channel !== activeChannel.value) return
    accounts.value = Array.isArray(rows) ? rows : []
  } catch (e: any) {
    if (channel !== activeChannel.value) return
    accountsError.value = e?.message ?? String(e)
    accounts.value = []
  } finally {
    if (channel === activeChannel.value) accountsLoading.value = false
  }
}

/** 新增账号：走框架统一的 ReDialog 表单 */
const accountDialogVisible = ref(false)

function addAccount() {
  if (!activeChannel.value) return
  accountDialogVisible.value = true
}

/** 删除账号 */
async function removeAccount(account: ChannelAccount) {
  try {
    await message.confirm(
      `删除账号「${account.name || account.code || account.accountId}」？`,
      '删除账号',
      '删除',
    )
  } catch {
    return
  }
  try {
    await channelApi.deleteAccount(account.accountId)
    ElMessage.success('账号已删除')
    await loadAccounts()
  } catch (e: any) {
    ElMessage.error('删除失败：' + (e?.message ?? e))
  }
}

watch(activeChannel, () => {
  void loadAccounts()
  resetDetailTabs()
}, { immediate: false })

/* ==================== 网关托管账号行 ==================== */

/** 网关里的上游实例（展示名 / 状态灯 / 托管账号行都用它） */
const gatewayProviderRows = ref<MagpieProvider[]>([])
/** 上游 provider id，与 {@link gatewayProviderRows} 同源，方便按 id 判断 */
const gatewayProviders = ref<string[]>([])
/** 已安装的 magpie 插件规格 */
const gatewayPlugins = ref<string[]>([])
/**
 * 网关管理面的额度卡（含 {@code provider} + {@code user}）。
 *
 * <p>它是「网关里这一家上游登录了哪几个账号」的唯一可靠来源：上游 provider 行只有
 * {@code pluginAccounts} 计数，没有账号名。拿不到额度卡时托管行退回「一条上游一行」。</p>
 */
const gatewayQuotaCards = ref<MagpieQuota[]>([])

/**
 * 网关上游列表这次有没有读到（空串＝读到了）。
 *
 * <p>「读不到」和「一家都没接」必须分开：读不到时若继续沿用上一次的列表（或者上一次
 * 本来就是空的），左栏就会把「这次没读到」画成「待接入」，用户没有任何办法分辨。
 * 实测过一次：8848 代理指到另一套后端时，13 行整列「待接入」，被当成「数据丢了」查了半天。
 * 所以失败时清空列表，并把原因留在这里交给左栏显示，而不是让它静默冒充当前状态。</p>
 */
const gatewayIndexError = ref('')

/** 前端合成的网关托管行所用的连接 id（后端不存在这条记录） */
const GATEWAY_CONNECTION_ID = '__gateway__'

/**
 * 渠道在网关里命中的第一条上游实例（状态灯 / 图标用）；没有返回 undefined。
 *
 * <p>只保留一份实现：数量（角标）与状态（灯）必须来自同一个过滤结果，
 * 否则改一处就会出现「角标说已接入 2、灯说未绑定」这种自相矛盾的画面。</p>
 *
 * @param channel 业务渠道标识
 * @returns 命中的上游实例；没有时 undefined
 */
function hostedProviderOf(channel: string): MagpieProvider | undefined {
  return hostedProvidersOf(channel)[0]
}

/**
 * 某渠道在网关里命中的全部上游实例。
 *
 * <p>一个业务渠道可能对应多个上游（如 Trae 国内/国际两个实例），这里全部取回，
 * 账号行按「上游 + 账号」展开；命中不到时返回空数组。</p>
 *
 * @param channel 业务渠道标识
 * @returns 网关上游实例列表
 */
function hostedProvidersOf(channel: string): MagpieProvider[] {
  const ids = gatewayProviderIdsOf(channel)
  if (!ids.length) return []
  return gatewayProviderRows.value.filter((p) => ids.includes(String(p?.id ?? '')))
}

/**
 * 某个上游实例下已登录的账号（按额度卡的 {@code user} 去重，顺序即网关返回顺序）。
 *
 * @param provider 网关上游实例
 * @returns 账号名；没有账号明细时返回空数组
 */
function hostedAccountsOf(provider: MagpieProvider): string[] {
  const providerId = String(provider?.id ?? '')
  if (!providerId) return []
  const users: string[] = []
  for (const quota of gatewayQuotaCards.value) {
    if (String(quota?.provider ?? '') !== providerId) continue
    const user = String(quota?.user ?? '').trim()
    if (!user || users.includes(user)) continue
    users.push(user)
  }
  return users
}

/**
 * 合成一条网关托管账号行。
 *
 * @param channel  业务渠道标识
 * @param provider 网关上游实例
 * @param user     上游账号（空表示只按上游展示，不含账号明细）
 * @param primary  是否主行（只影响排序与高亮，不代表网关里的主账号）
 * @returns 展示用连接行
 */
function hostedRow(
  channel: string,
  provider: MagpieProvider,
  user: string,
  primary: boolean,
): ChannelConnectionSummary {
  const providerId = String(provider?.id ?? '')
  return {
    connectionId: user
      ? `${GATEWAY_CONNECTION_ID}:${providerId}:${user}`
      : `${GATEWAY_CONNECTION_ID}:${providerId}`,
    label: user || providerLabel(provider),
    account: user || undefined,
    provider: providerId,
    primary,
    status: 'valid',
    hasCredentials: true,
    hosted: true,
    channel,
  }
}

/**
 * 详情页要展示的账号行。
 *
 * <p><b>网关优先</b>：只要网关里已经有这个渠道的上游，就以网关为准，
 * 本地旧连接不再展示也不参与请求（数据仍在库里）。此前是「本地连接优先」，
 * 结果是过期连接把请求挡回原生实现——直连 minimax 余额 404、缺 access_token
 * 这类报错都来自那条路径。本地没有对应上游时才展示本地连接。</p>
 *
 * <p>同一上游在网关里可能登录多个账号：额度卡带 {@code user} 时一行一账号，
 * 每行按账号查自己的余额；拿不到账号明细时仍只展示一条上游行。</p>
 *
 * @param c 渠道摘要
 * @returns 真实连接，或若干条虚拟的托管行
 */
function displayConnections(c?: ChannelSummary): ChannelConnectionSummary[] {
  const local = sortedConnections(c)
  if (!c || c.supportsUpstream) return local
  const providers = hostedProvidersOf(c.channel)
  if (!providers.length) return local
  const rows: ChannelConnectionSummary[] = []
  for (const provider of providers) {
    const users = hostedAccountsOf(provider)
    if (!users.length) {
      rows.push(hostedRow(c.channel, provider, '', rows.length === 0))
      continue
    }
    for (const user of users) {
      rows.push(hostedRow(c.channel, provider, user, rows.length === 0))
    }
  }
  return rows
}

/**
 * 本地连接数（含被网关接管的旧连接）。
 *
 * @param c 渠道摘要
 * @returns 本地连接条数
 */
function localConnectionCount(c?: ChannelSummary): number {
  return (c?.connections ?? []).length
}

/**
 * 当前渠道是否由网关托管（展示出来的行全是网关托管行）。
 *
 * <p>网关优先：即使本地还留着旧连接，只要网关里有这个渠道的上游，就按托管处理。
 * magpie 只提供签到，没有成长任务接口，所以这类渠道不显示「任务」页签：
 * 显示出来只会是一个点开就报错的入口。</p>
 *
 * @param c 渠道摘要
 * @returns 有托管行且全部是托管行时 true
 */
function hostedOnly(c?: ChannelSummary): boolean {
  const list = displayConnections(c)
  return list.length > 0 && list.every((conn) => !!conn.hosted)
}

/* ==================== 来源标签（按「谁实现」分） ==================== */

/**
 * 渠道来源 = 这条渠道的能力由谁实现。
 *
 * <p>左栏里混着三种实现方，光看名字分不出来：</p>
 * <ul>
 *   <li>网关（magpie）—— 网关声明由它承载的渠道（登录 / 上游 key / 模型目录由网关负责），
 *       以及只存在于网关里、对不上业务渠道的上游实例</li>
 *   <li>本机 —— 不在网关承载名单里的渠道，由本服务的实现直连上游（例：eac）</li>
 *   <li>内置通道 —— 免登录对话 / 文生图，没有账号表，也不需要绑定</li>
 * </ul>
 *
 * <p>网关组里的角标印的是<b>接入数量</b>：网关里已经接了几条这个渠道的上游就印几，
 * 一条都没有时才印「待接入」。这比「已托管 / 待接入」两种状态有用——用户要知道的是
 * 接进来了几个，而不是一个笼统的「接好了」；0 条才是需要动手的那种情况，
 * 单独给一句话提醒。</p>
 *
 * <p>标签只说什么在提供能力，不出现实现类名或 SPI 名。</p>
 */
interface ChannelSource {
  /** 来源键（= 谁实现）：同时用于角标配色 */
  key: 'gateway' | 'local' | 'chat' | 'image' | 'video' | 'model3d' | 'upstream'
  /** 角标文字：网关＝接入数量（0 条时「待接入」），其余 2~3 个字 */
  label: string
  /** 网关里已接入的上游条数（只有网关行有；0 表示还没接） */
  count?: number
  /** 悬浮说明：讲清这条渠道的能力由谁提供 */
  hint: string
}

/**
 * 计算一个业务渠道的来源（谁实现的）。
 *
 * <p>判定顺序即优先级：内置通道（对话 / 出图）先于账号归属——它们没有账号表，
 * 不该被算成「没绑账号的账号渠道」；账号归属里网关优先——网关归属表命中就算网关渠道，
 * 角标印的是网关里已接入的上游条数，一条都没有才印「待接入」。</p>
 *
 * @param c 渠道摘要
 * @returns 来源（key / 角标 / 说明）
 */
function sourceOfChannel(c?: ChannelSummary): ChannelSource {
  if (!c) return { key: 'local', label: '账号', hint: '没有读到这个渠道的信息' }
  // 内置通道（对话 / 出图）先判：它们没有账号表，与状态灯同一判据（见 builtinKindOf）
  const builtin = builtinKindOf(c)
  // 免登录对话：由服务端内置对话通道实现，没有账号表
  if (builtin === 'chat') {
    return { key: 'chat', label: '对话', hint: '能力由服务端内置对话通道提供，不需要绑定账号' }
  }
  // 文生图：由服务端内置出图通道实现，没有账号表
  if (builtin === 'image') {
    return { key: 'image', label: '出图', hint: '能力由服务端内置出图通道提供，不需要绑定账号' }
  }
  // 文生视频：同样由内置视频通道实现，凭证按次携带，没有账号表
  if (builtin === 'video') {
    return { key: 'video', label: '视频', hint: '能力由服务端内置视频通道提供，不需要绑定账号' }
  }
  // 图生 3D：内置 3D 通道实现，没有账号表
  if (builtin === 'model3d') {
    return { key: 'model3d', label: '3D', hint: '能力由服务端内置 3D 通道提供，不需要绑定账号' }
  }
  const hosted = hostedProvidersOf(c.channel)
  const local = localConnectionCount(c)
  // 上游列表这次没读到：对「接了几条」既不能报数，也不能说「待接入」（那是相反的结论）
  if (gatewayIndexError.value && gatewayOwnedChannel(c.channel)) {
    return {
      key: 'gateway',
      label: '接入数未读到',
      hint: '这次没读到网关数据，接入数量暂时不知道；到左栏「网关」组里点「没有读到网关数据」重试',
    }
  }
  // 角标印接入数量：网关里接了几条这个渠道的上游就印几
  if (hosted.length > 0) {
    const names = hosted.map((p) => providerLabel(p)).join('、')
    const tail = local > 0 ? `；本页还留着 ${local} 条旧账号，不参与使用` : ''
    return {
      key: 'gateway',
      label: `已接入 ${hosted.length}`,
      count: hosted.length,
      hint: `能力由网关提供：网关里已接入 ${hosted.length} 条该渠道的上游（${names}）${tail}`,
    }
  }
  // 网关声明承载这条渠道、而网关里一条都没接：这才是需要动手的情况，单独给提示
  if (gatewayOwnedChannel(c.channel)) {
    return {
      key: 'gateway',
      label: '待接入',
      count: 0,
      hint: local > 0
        ? `网关可接管这个渠道，但网关里还没有它的上游（本页还有 ${local} 条本地账号在用）；点开去接入`
        : '网关可接管这个渠道，但网关里还没有它的上游；点开去接入',
    }
  }
  // 其余是本服务直连上游的实现：能不能用取决于绑没绑账号，那是状态不是来源
  return {
    key: 'local',
    label: local > 0 ? '本地账号' : '未绑定',
    count: local,
    hint: local > 0
      ? `由本服务直连上游，已绑定 ${local} 个账号`
      : '由本服务直连上游，还没有绑定账号',
  }
}

/** 当前选中渠道的来源（详情页头角标用） */
const activeSource = computed<ChannelSource>(() => sourceOfChannel(activeSummary()))

/**
 * 详情页头「来源」角标的文案。
 *
 * <p>左栏角标数的是「网关里接了几条这个渠道的上游」，账号区标题数的是「几个登录账号」。
 * 两个数字在详情页并排出现、又都不带单位时会被读成同一件事
 * （「已接入 1」紧挨着「已授权连接 3」）。页头这里把单位写出来。</p>
 */
const activeSourceChip = computed<{ label: string; hint: string }>(() => {
  const src = activeSource.value
  if (src.key === 'gateway' && typeof src.count === 'number' && src.count > 0) {
    return { label: `网关 ${src.count} 条上游`, hint: src.hint }
  }
  return { label: src.label, hint: src.hint }
})

/**
 * 当前渠道是否可以看积分。
 *
 * <p>本地有积分实现的渠道看后端能力位 {@code supportsCredit}；由网关承载的
 * 渠道本地不一定有实现，但 {@code /credit} 读数本来就是网关优先的，容量照样
 * 读得出来。只认能力位会把 Loomy 这类纯托管渠道的积分区整块藏掉——
 * 用户看到的就是「这家没有余额」，而实际上网关里有一张额度卡。</p>
 *
 * @param c 渠道摘要
 * @returns 需要显示 / 查询积分时 true
 */
function creditSupported(c?: ChannelSummary): boolean {
  if (!c) return false
  if (c.supportsCredit) return true
  return hostedProvidersOf(c.channel).length > 0
}

/* ==================== 详情页签（ReTabs） ==================== */

/**
 * 详情页签：账号 / 模型 / 积分 / 任务。
 *
 * <p>「积分」「任务」只在渠道具备对应 SPI 能力时出现——否则点进去是一片
 * 「该渠道不支持」，等于把内部实现细节漏给用户。能力来自后端
 * {@code /api/channels} 的 {@code supportsCredit} / {@code supportsTask}。</p>
 */
const detailTab = ref<string>('accounts')

// 页签与积分刷新的 watcher 放在 {@link detailSummary} 之后：其中一个带 immediate，
// 声明得更早会读到尚未初始化的 detailSummary（TDZ）。

// ---------- Magpie 托管收敛（左栏） ----------

/** 网关型渠道：能力位驱动，不按渠道名硬编码。 */
const gatewayChannel = computed(() => channels.value.find((c) => c.supportsUpstream))

/**
 * 网关自报的「承载了哪些业务渠道 → 对应哪些上游 provider id」。
 *
 * <p>只认后端随 {@code /api/channels} 下发的 {@code ownedChannels}：这就是
 * 「谁承载谁」的唯一真值。老后端 / 还没绑定网关时是空表——那时没有任何渠道被
 * 认成网关渠道，也不会把一条自己直连的渠道凭空画成「待接入」。</p>
 */
const gatewayOwnership = computed<Record<string, string[]>>(() => {
  const out: Record<string, string[]> = {}
  const raw = gatewayChannel.value?.ownedChannels
  if (!raw || typeof raw !== 'object') return out
  for (const [channel, ids] of Object.entries(raw)) {
    if (!Array.isArray(ids)) continue
    const list = ids.map((id) => String(id ?? '').trim()).filter(Boolean)
    const key = String(channel ?? '').trim().toLowerCase()
    if (key && list.length) out[key] = list
  }
  return out
})

/**
 * 某业务渠道在网关里对应的上游 provider id 候选（按优先级）。
 *
 * @param channel 业务渠道标识
 * @returns provider id 候选；网关没声明这个渠道时为空数组
 */
function gatewayProviderIdsOf(channel: string): string[] {
  const key = String(channel ?? '').trim().toLowerCase()
  return key ? gatewayOwnership.value[key] ?? [] : []
}

/** 该渠道是否由网关承载（网关自己声明的，不按渠道名硬编码） */
function gatewayOwnedChannel(channel: string): boolean {
  return gatewayProviderIdsOf(channel).length > 0
}

/**
 * 网关是否已经绑定（至少一条连接）。
 *
 * <p>没绑定时网关里一条上游都读不到，左栏「网关」组的渠道就全是 0 接入、整列印「待接入」。
 * 那是最容易误判成「数据丢了」的时刻，所以组头下面要先把原因写出来，并给出绑定入口。</p>
 */
const gatewayBound = computed(() => (gatewayChannel.value?.connections ?? []).length > 0)

/**
 * 已经可以整体交给 Magpie 的渠道。
 *
 * <p>条件缺一不可：</p>
 * <ol>
 *   <li>名单里有一个网关型渠道（能力位 {@code supportsUpstream}），它是收纳方；</li>
 *   <li>网关自己至少绑定了一个连接——没绑连接时跳过去只会看到「未绑定」；</li>
 *   <li>网关自报了这条渠道对应的上游 provider（{@code ownedChannels}）。</li>
 * </ol>
 *
 * <p>归属判定只认网关下发的 {@code ownedChannels}，前端不再留第二份对照表：
 * 网关给渠道换一个 provider 命名时，页面不该静默滑回「待接入」。</p>
 *
 * <p>网关优先：渠道即使还留着本地旧连接也算托管，旧连接不参与展示与请求，
 * 但数据保留在库里。</p>
 */
const managedChannels = computed(() => {
  const gateway = gatewayChannel.value
  if (!gateway || !(gateway.connections ?? []).length) return []
  return channels.value.filter((c) => gatewayOwnedChannel(c.channel))
})

/** 「Magpie 插件」分组是否展开（默认收起：44 个社区插件） */
const pluginOpen = ref(false)

/** 插件分组过滤词：44 行不靠滚动找，输入名字 / provider / 说明都能命中 */
const pluginFilter = ref('')

/**
 * 托管子项：渠道摘要 + 界面元数据（预设 / 插件）。
 *
 * <p>元数据可以没有：网关能承载一条渠道，不代表这里知道该用哪个预设或插件。
 * 那种情况下条目仍然成立，只是点开落到「上游」页签。</p>
 */
interface ManagedEntry {
  channel: ChannelSummary
  vendor?: MagpieOwnedVendor
}

const managedEntries = computed<ManagedEntry[]>(() =>
  managedChannels.value.map((channel) => ({
    channel,
    vendor: magpieOwnedOf(channel.channel),
  })),
)

/** 上游行的展示名：magpie 的 name 优先，没有就退回 provider id */
function providerLabel(provider: MagpieProvider): string {
  const name = String(provider?.name ?? '').trim()
  return name || String(provider?.id ?? '')
}

/**
 * 管理面回 200、但明确说「这次没读到」时，取一句能展示的原因。
 *
 * <p>后端在网关管理面连不上时不会报 HTTP 错，而是回
 * {@code {ok:false, manageable:false, providers:[], message:"..."}}——运维上这是
 * 「读不到」，语义上不是「一家都没接」。只看 HTTP 状态会把这两种情况混成一种，
 * 左栏就把 13 行全画成「待接入」，正好是相反的结论（见 {@link gatewayIndexError}）。</p>
 *
 * <p>{@code message} 末尾的括号里带着原始地址（可能含 {@code ?k=页面 Key}），
 * 只截结论句，避免把 Key 印进界面提示；完整内容仍进控制台。</p>
 *
 * @param out 接口返回体
 * @returns 不可读时的原因；能读到时为空串
 */
function gatewayUnreadableReason(out: any): string {
  if (!out || (out.ok !== false && out.manageable !== false)) return ''
  const raw = String(out.message ?? '').trim()
  // 「（渠道 HTTP 请求失败: GET http://…/?k=…）」是排障细节，不是给用户看的结论
  const cut = raw.indexOf('（渠道')
  const brief = cut > 0 ? raw.slice(0, cut).trim() : raw
  return brief || '网关管理面这次没读到：页面 Key 可能失效，或者管理面没在运行'
}

/**
 * 后端 {@code describe} 给的实际形态（模式 / 配置目录 / Key 来源）。
 *
 * <p>只存后端原话，不拿输入框的值补：拿不到就保持 {@code null}，表单顶部整行
 * 不显示，避免把「猜的」当成「后端确认的」。</p>
 */
const gatewayDescribe = ref<Record<string, any> | null>(null)

/** describe 里的 Key 来源 → 人话；未知来源返回空串，由调用方略过该项 */
function keySourceText(source: unknown): string {
  const value = String(source ?? '').trim()
  if (value === 'file') return '读自配置文件'
  if (value === 'credential') return '手工填写'
  if (value === 'none') return '未配置'
  return ''
}

/** 表单顶部的状态行；describe 还没拿到（或字段不全）时不显示 */
const gatewayDescribeLine = computed(() => {
  const describe = gatewayDescribe.value
  if (!describe) return ''
  const mode = String(describe.mode ?? '').trim()
  const modeText = mode === 'local' ? '本地' : mode === 'remote' ? '远程' : ''
  if (!modeText) return ''
  const parts = [`模式：${modeText}`]
  const configDir = String(describe.configDir ?? '').trim()
  if (configDir) parts.push(`配置目录：${configDir}`)
  // 本机网关才有的局域网地址：给他机/手机填，远程时后端不给，这里自然不显示
  if (gatewayLanUrls.value.length) parts.push(`局域网地址：${gatewayLanUrls.value.join('、')}`)
  const gatewaySource = keySourceText(describe.gatewayKeySource)
  const pageSource = keySourceText(describe.pageKeySource)
  if (gatewaySource) parts.push(`网关 Key：${gatewaySource}`)
  if (pageSource) parts.push(`页面 Key：${pageSource}`)
  return parts.join(' · ')
})

/**
 * 记下随上游列表一起下发的 describe 结果。
 *
 * <p>老后端（或管理面没开时）只回 baseUrl / pageUrl，没有 {@code mode}：
 * 这时清空缓存，状态行消失，而不是沿用上一次的结论。</p>
 *
 * @param out {@code /providers} 的响应体（也兼容 describe 嵌套一层）
 */
function applyGatewayDescribe(out: any): void {
  const source = out?.describe && typeof out.describe === 'object' ? out.describe : out
  const mode = String(source?.mode ?? '').trim()
  const known = mode === 'local' || mode === 'remote'
  gatewayDescribe.value = known ? (source as Record<string, any>) : null
  gatewayDescribeMode.value = known ? (mode as 'local' | 'remote') : ''
  gatewayDescribeBaseUrl.value = known ? String(source?.baseUrl ?? '').trim() : ''
  gatewayLanUrls.value = known && Array.isArray(source?.lanUrls)
    ? (source.lanUrls as unknown[]).map((u) => String(u)).filter(Boolean)
    : []
  gatewayConfigDir.value = known && typeof source?.configDir === 'string'
    ? String(source.configDir).trim()
    : ''
}

/** 清空 describe 结论（没绑定 / 这次没读到）：三个 ref 一起清，避免残留上一个连接的形态 */
function clearGatewayDescribe(): void {
  gatewayDescribe.value = null
  gatewayDescribeMode.value = ''
  gatewayDescribeBaseUrl.value = ''
  gatewayLanUrls.value = []
  gatewayConfigDir.value = ''
}

async function loadGatewayIndex(): Promise<void> {
  const gateway = gatewayChannel.value
  const conn = gateway?.connections?.find((c) => c.primary) ?? gateway?.connections?.[0]
  if (!gateway || !conn?.connectionId) {
    gatewayProviders.value = []
    gatewayProviderRows.value = []
    gatewayPlugins.value = []
    gatewayQuotaCards.value = []
    clearGatewayDescribe()
    // 没绑网关不是「读失败」：这里给的是「还没配」的落点，不是重试
    gatewayIndexError.value = ''
    return
  }
  const ref = { connectionId: conn.connectionId }
  const [prov, plug, quota] = await Promise.allSettled([
    channelApi.magpieProviders(gateway.channel, ref),
    channelApi.magpiePlugins(gateway.channel, ref),
    // 额度卡用来把「一家上游」展开成「一个账号一行」；管理面没开 / 页面 Key 失效时
    // 读不到，托管行退回一条上游行，页面不受影响。
    channelApi.magpieQuotas(gateway.channel, ref),
  ])
  if (prov.status === 'fulfilled') {
    const out = (prov.value as any)?.data ?? prov.value
    applyGatewayDescribe(out)
    const list = out?.providers ?? out?.result?.providers ?? []
    const rows = (Array.isArray(list) ? list : []).filter(
      (p: any) => p && typeof p === 'object',
    ) as MagpieProvider[]
    const unreadable = gatewayUnreadableReason(out)
    if (unreadable) {
      // 200 + ok:false：管理面没开 / 页面 Key 失效。当成「0 条上游」会把
      // 13 行托管渠道全画成「待接入」，用户看到的是「没绑定」这种反结论。
      gatewayProviderRows.value = []
      gatewayProviders.value = []
      gatewayIndexError.value = unreadable
      console.warn('[channel] 网关上游列表未读到', out)
    } else {
      gatewayProviderRows.value = rows
      gatewayProviders.value = rows
        .map((p: any) => String(p?.id ?? ''))
        .filter(Boolean)
      gatewayIndexError.value = ''
    }
  } else {
    clearGatewayDescribe()
    // 读不到就清空：沿用上一次的列表会把「这次没读到」画成「网关里就这些」，
    // 而上一次本来就可能是空的（首次进页面 / 刚绑上网关），那时整组都成了「待接入」。
    // 清空 + 留一条可重试的提示，用户才能分清「真没接」和「没读到」。
    gatewayProviderRows.value = []
    gatewayProviders.value = []
    gatewayIndexError.value = '网关数据这次没读到，页面 Key 可能失效了，或者网关没在运行'
    // 原始错误只进控制台（排障用），不进界面：里面可能带地址与实现名
    console.warn('[channel] 网关上游列表读取失败', prov.reason)
  }
  if (quota.status === 'fulfilled') {
    const out = (quota.value as any)?.data ?? quota.value
    const list = out?.result?.quotas ?? out?.quotas ?? []
    gatewayQuotaCards.value = Array.isArray(list) ? (list as MagpieQuota[]) : []
  } else {
    gatewayQuotaCards.value = []
  }
  if (plug.status === 'fulfilled') {
    const out = (plug.value as any)?.data ?? plug.value
    const state = out?.result ?? out
    gatewayPlugins.value = (state?.plugins ?? [])
      .map((p: any) => String(p?.spec ?? ''))
      .filter(Boolean)
  }
}

/** 网关里已经有这条渠道的上游时返回命中的 provider id */
function liveProvider(ids: string[]): string {
  return ids.find((id) => gatewayProviders.value.includes(id)) ?? ''
}

/** 插件是否已安装（规格可能带 {@code @版本} 后缀） */
function pluginInstalled(spec?: string): boolean {
  if (!spec) return false
  return gatewayPlugins.value.some((x) => x === spec || x.startsWith(spec + '@'))
}

/** 托管子项状态灯：网关已接上（有上游或插件已装）→ 绿，否则灰 */
function managedState(entry: ManagedEntry): 'online' | 'none' {
  return liveProvider(gatewayProviderIdsOf(entry.channel.channel))
    || pluginInstalled(entry.vendor?.plugin)
    ? 'online'
    : 'none'
}

/** 插件渠道状态灯：已装或有上游 → 绿 */
function pluginState(plugin: MagpiePluginChannel): 'online' | 'none' {
  return liveProvider(plugin.providers) || pluginInstalled(plugin.spec) ? 'online' : 'none'
}

/** 过滤后的插件渠道（名称 / provider / 说明都可搜） */
const pluginRows = computed<MagpiePluginChannel[]>(() => {
  const q = pluginFilter.value.trim().toLowerCase()
  if (!q) return MAGPIE_PLUGIN_CHANNELS
  return MAGPIE_PLUGIN_CHANNELS.filter((p) =>
    `${p.name} ${p.providers.join(' ')} ${p.summary}`.toLowerCase().includes(q),
  )
})

/** 从托管分组点进去的渠道 id（不是网关 id） */
const focusChannel = ref('')

/** 直接指定要定位的 provider（插件行没有对应原生渠道时用） */
const focusProviderId = ref('')
/** 直接指定备选 provider id */
const focusAltIds = ref<string[]>([])
/** 直接指定「新增上游」预填的 preset */
const focusPresetId = ref('')
/** 直接指定预填显示名 */
const focusLabelText = ref('')

/** 从插件分组点进去的插件（「插件」页签置顶 + 安装入口） */
const focusPluginSpec = ref('')
const focusPluginName = ref('')
const focusPluginSummary = ref('')
const focusPluginProviders = ref<string[]>([])

/**
 * 右栏正在看的「只存在于网关里的上游」。
 *
 * <p>右栏只有一种详情面板：渠道与上游共用同一套页头、页签、账号卡与模型卡。
 * 这个 id 非空时，面板的数据换成网关里那条上游（{@link upstreamSummary}）；
 * 空串表示看的是渠道。它不是网关页签的定位（{@code focusProviderId}）。</p>
 */
const activeUpstreamId = ref<string>('')

/** 当前上游实例：每次都从最新的网关上游清单里取，清单刷新后详情跟着更新 */
const activeUpstream = computed<MagpieProvider | undefined>(() => {
  const id = activeUpstreamId.value
  if (!id) return undefined
  return gatewayProviderRows.value.find((p) => String(p?.id ?? '') === id)
})

/** 右栏这一页是不是「只在网关里存在的上游」 */
const isUpstreamView = computed<boolean>(() => !!activeUpstream.value)

/**
 * 这条上游只能按 API Key 接入（网关里没有它的登录方式）。
 *
 * <p>纯 Key 上游不是「弱一点的上游」：网关对所有上游都开了同一个
 * {@code POST /api/signin}，但对这类上游只会回 400。页面上要先说清这一点，
 * 而不是给一个点下去就报 {@code 502 渠道上游返回非 2xx} 的「新增账号」。</p>
 */
const upstreamKeyOnly = computed<boolean>(() => isUpstreamView.value && !magpieCanSignin(activeUpstream.value))

/**
 * 模型选择草稿的键。
 *
 * <p>渠道用渠道标识，上游用 {@code up:<providerId>}：两种页签在同一份草稿里
 * 互不串台，切回渠道时勾选还是原来那批。</p>
 */
const detailDraftKey = computed<string>(() =>
  isUpstreamView.value ? `up:${activeUpstreamId.value}` : activeChannel.value,
)

/**
 * 这一页取数用的渠道标识。
 *
 * <p>上游不在本地渠道表里，额度与模型目录都要通过承载它的网关渠道（magpie）
 * 去取；渠道详情就是选中的那条渠道本身。</p>
 */
const detailChannel = computed<string>(() =>
  isUpstreamView.value ? String(gatewayChannel.value?.channel ?? '') : activeChannel.value,
)

/**
 * 上游协议文案：网关给哪几种基址就算哪几种。
 *
 * @param provider 网关上游实例
 * @returns 例如 {@code chat / anthropic}；一种都没有时为「自定义」
 */
function protocolTextOf(provider?: MagpieProvider): string {
  const p = provider ?? {}
  const list: string[] = []
  if (p.chat) list.push('chat')
  if (p.responses) list.push('responses')
  if (p.anthropic) list.push('anthropic')
  if (p.gemini) list.push('gemini')
  return list.length ? list.join(' / ') : '自定义'
}

/**
 * 上游的模型 id 列表。
 *
 * @param provider 网关上游实例（{@code models} 可能是字符串数组或 {@code [{id,name}]}）
 * @returns 去重后的模型 id
 */
function modelIdsOfProvider(provider?: MagpieProvider): string[] {
  const out: string[] = []
  for (const item of provider?.models ?? []) {
    if (typeof item === 'string' && item.trim()) out.push(item.trim())
    else if (item && typeof item === 'object' && item.id) out.push(String(item.id))
  }
  return Array.from(new Set(out))
}

/** 详情面板里的一行模型（与 {@link ChannelSummary.models} 的元素同形） */
type DetailModelRow = NonNullable<ChannelSummary['models']>[number]

/**
 * 上游模型目录 → 详情面板的模型行。
 *
 * <p>magpie 的 {@code provider.models} 是「目录 + 状态」：每个条目自带 {@code on}，
 * 表示这条模型此刻在网关里是否启用；{@code context} / {@code rate} / {@code list}
 * 是上下文窗口与资费。以前这里只取 id、把每一行都写成 {@code enabled:true}，
 * 页面于是成了只读的「网关目录」——勾选框没有意义，因为状态没读回来。</p>
 *
 * <p>只认 {@code on !== false}：老网关不带这个字段时按启用处理，与中国区
 * {@code models} 为纯字符串数组的历史形态一致。</p>
 *
 * @param provider 网关上游实例
 * @returns 可用于模型卡的模型行（按目录原序，重复 id 只留第一条）
 */
function upstreamModelRows(provider?: MagpieProvider): DetailModelRow[] {
  const rows: DetailModelRow[] = []
  const seen = new Set<string>()
  for (const raw of provider?.models ?? []) {
    if (typeof raw === 'string') {
      const id = raw.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      rows.push({ model: id, enabled: true })
      continue
    }
    if (!raw || typeof raw !== 'object' || !raw.id) continue
    const id = String(raw.id)
    if (seen.has(id)) continue
    seen.add(id)
    const row: DetailModelRow = { model: id, enabled: raw.on !== false }
    const name = String(raw.name ?? '').trim()
    if (name && name !== id) row.alias = name
    const context = Number(raw.context)
    if (Number.isFinite(context) && context > 0) row.contextWindow = context
    const rate = Number(raw.rate)
    if (Number.isFinite(rate) && rate > 0) row.rate = rate
    const list = raw.list ?? {}
    const input = Number(list.input)
    const output = Number(list.output)
    if (Number.isFinite(input)) row.priceInput = input
    if (Number.isFinite(output)) row.priceOutput = output
    if (raw.zero === true
      || (Number.isFinite(input) && Number.isFinite(output) && input === 0 && output === 0)) {
      row.free = true
    }
    rows.push(row)
  }
  return rows
}

/**
 * 上游是否由网关插件接管（登录与签到都走插件端点）。
 *
 * @returns 网关标记为插件接管、或登录账号来自插件时 true
 */
const upstreamPluginManaged = computed<boolean>(() => {
  const p = (activeUpstream.value ?? {}) as Record<string, any>
  const state = p.move?.state ?? p.moveState
  if (String(state ?? '') === 'plugin') return true
  const logins = Array.isArray(p.account?.logins) ? p.account.logins : []
  if (logins.some((row: any) => String(row?.agent ?? '').startsWith('plugin:'))) return true
  return String(p.chat ?? '').startsWith('plugin://')
})

/**
 * 上游详情要展示的账号行。
 *
 * <p>与托管渠道同一口径：网关额度卡带账号（{@code user}）时一个账号一张卡，
 * 拿不到账号明细时仍是「这条上游」一张卡。</p>
 */
const upstreamConnections = computed<ChannelConnectionSummary[]>(() => {
  const provider = activeUpstream.value
  if (!provider) return []
  const channel = String(gatewayChannel.value?.channel ?? '')
  const users = hostedAccountsOf(provider)
  if (!users.length) return [hostedRow(channel, provider, '', true)]
  return users.map((user, index) => hostedRow(channel, provider, user, index === 0))
})

/**
 * 把「只在网关里的上游」包装成渠道摘要。
 *
 * <p>包装的是详情面板需要的形状，不是再造一条渠道：账号来自网关额度卡，
 * 模型来自网关下发的目录，额度与登录仍然回网关取。能力位按网关的真实能力
 * 置位——上游没有本地签到实现（网关自己定时签到）；模型的启用状态读网关的
 * {@code provider.models[].on}，勾选后保存写回同一处。</p>
 */
const upstreamSummary = computed<ChannelSummary | undefined>(() => {
  const provider = activeUpstream.value
  if (!provider) return undefined
  return {
    channel: String(gatewayChannel.value?.channel ?? ''),
    displayName: providerLabel(provider),
    loginMethod: protocolTextOf(provider),
    kind: 'AI',
    // 与网关型渠道同一判据：账号由网关托管，不显示本地账号表
    supportsUpstream: true,
    supportsSignin: gatewayChannel.value?.supportsSignin ?? false,
    supportsCredit: true,
    supportsCheckin: false,
    supportsTask: false,
    // 启停位是网关的 off（true=停用），不是本地渠道的 enabled
    enabled: provider.off !== true,
    models: upstreamModelRows(provider),
    connections: upstreamConnections.value,
    ownedChannels: {},
  }
})

/** 右栏数据源：渠道摘要，或把上游包装成同一形状 */
const detailSummary = (): ChannelSummary | undefined => upstreamSummary.value ?? activeSummary()

/**
 * 官网地址（右栏页头「官网」入口）。
 *
 * <p>地址由后端按登记表下发：213 家模板都有主站，本地推理 / 路由组 / 自建渠道
 * 没有对外站点、字段缺省。这里只做「是不是一个能打开的 http(s) 地址」的过滤，
 * 拿不到就不渲染入口——绝不拼一个猜的地址，点开 404 比没有更糟。</p>
 */
const detailWebsite = computed<string>(() => {
  const raw = String(detailSummary()?.website ?? '').trim()
  return /^https?:\/\/[^\s]+$/i.test(raw) ? raw : ''
})

/**
 * 渠道 / 上游 / 模型清单变化时重建模型选择草稿。
 *
 * <p>放在 {@link detailDraftKey} 之后：{@code immediate} 会立刻执行，声明得更早会
 * 撞上暂时性死区。</p>
 */
watch(
  () => [detailDraftKey.value, (detailSummary()?.models ?? []).length] as const,
  () => {
    syncModelDraft()
    // 换到另一页（或模型目录变了）就先收成一屏，免得上一页的展开状态跟过来
    modelLimit.value = MODEL_CARD_PAGE
  },
  { immediate: true },
)

/**
 * 打开 / 关掉一个上游：页签回到「账号」。
 *
 * <p>刻意不清 `creditState`：那张表按 connectionId 存，上游的键是
 * {@code __gateway__:<providerId>[:<user>]}，不同上游互不覆盖；在这里清空反而
 * 会把刚开始读的那次额度请求写进一个已经换掉的空表（页面永远停在「尚未查询」）。</p>
 */
watch(activeUpstreamId, () => {
  if (isUpstreamView.value) detailTab.value = 'accounts'
})

/**
 * 切到「账号」页签时顺带拉一下它的积分读数（进度条 + 额度）：
 * 数据存在监听的 `creditState` 里，与「积分」页签共享同一份状态。
 *
 * @param _ 组合属性（detailTab），仅当切到账号页签时触发
 */
watch(detailTab, (_tab) => {
  if (_tab === 'accounts') {
    const list = displayConnections(detailSummary())
    if (!list.length || !creditSupported(detailSummary())) return
    void Promise.all(list.map((conn) => loadCredit(conn)))
  }
})

/**
 * 连接列表变化时自动拉一次积分。
 *
 * <p>此前只在「点账号页签」时触发：切渠道时 detailTab 若本来就是 accounts，
 * watch 不会重新触发，于是积分块永远停在「尚未查询」——看起来就是积分不显示。
 * 这里改为按 connectionId 集合变化触发，切换渠道、切换上游、绑定新账号都会刷新。</p>
 */
watch(
  () => displayConnections(detailSummary()).map((conn) => conn.connectionId).join('|'),
  () => {
    const summary = detailSummary()
    if (!creditSupported(summary)) return
    const list = displayConnections(summary)
    if (!list.length) return
    void Promise.all(list.map((conn) => loadCredit(conn)))
  },
  { immediate: true },
)

// ---------- 健康探针历史（只读） ----------
// 探针每分钟把最新态写进 sys_account_channel_health（upsert 覆盖），同时同事务追加
// 一行时序历史；这里经 /api/channels/health-history 读回，画延迟趋势与状态时间线。
/** 健康历史时间窗选项 */
const HEALTH_WINDOWS = [
  { hours: 6, label: '6小时' },
  { hours: 24, label: '24小时' },
  { hours: 168, label: '7天' },
]
const HEALTH_WINDOW_OPTIONS = HEALTH_WINDOWS.map(({ hours, label }) => ({
  value: String(hours),
  label,
}))
const HEALTH_MODE_OPTIONS = [
  { value: 'overview', label: '总览' },
  { value: 'detail', label: '详情' },
]
/** 健康页签可选的账号：只列真实连接——网关托管行没有可查的 connectionId */
const healthConns = computed(() => displayConnections(detailSummary()).filter((conn) => !conn.hosted))
const healthConnId = ref('')
const healthWindow = ref(24)
const healthLogs = ref<ChannelHealthLogPoint[]>([])
const healthLoading = ref(false)

/** 拉取选中账号在所选时间窗内的探针历史；选中账号失效时自动改选第一个 */
async function loadHealthHistory() {
  const conns = healthConns.value
  if (!conns.length) {
    healthLogs.value = []
    return
  }
  if (!conns.some((conn) => conn.connectionId === healthConnId.value)) {
    healthConnId.value = conns[0]!.connectionId
  }
  healthLoading.value = true
  try {
    healthLogs.value = await channelApi.healthHistory(healthConnId.value, healthWindow.value)
  } catch {
    // 健康历史是辅助信息：单路失败静默置空，页面按「暂无记录」渲染，不打断渠道页
    healthLogs.value = []
  } finally {
    healthLoading.value = false
  }
}

watch(detailTab, (tab) => {
  if (tab === 'health') void loadHealthHistory()
})
watch([healthConnId, healthWindow], () => {
  if (detailTab.value === 'health') void loadHealthHistory()
})
watch(
  () => healthConns.value.map((conn) => conn.connectionId).join('|'),
  () => {
    if (detailTab.value === 'health') void loadHealthHistory()
  },
)

/**
 * 延迟趋势图（手绘 SVG）几何：x=时间、y=延迟。
 *
 * <p>有延迟的点连成折线；探测失败（下线/限流常无延迟）的点落到基线附近标红，
 * 与底部状态色带互为印证。ReChart 面向拓扑/矩阵/桑基等视图，没有时间折线，
 * 这里按「实现要最简」直接手绘。</p>
 */
const healthChart = computed(() => {
  const W = 760
  const H = 176
  const padL = 44
  const logs = healthLogs.value
  const now = Date.now()
  const from = now - healthWindow.value * 3600_000
  const iw = W - padL - 12
  const ih = H - 14 - 24
  const x = (t: number) => padL + Math.max(0, Math.min(1, (t - from) / (now - from))) * iw
  const lats = logs.map((l) => l.latencyMs).filter((v): v is number => typeof v === 'number' && v >= 0)
  const maxLat = Math.max(10, ...lats) * 1.15
  const y = (v: number) => 14 + (1 - v / maxLat) * ih
  const pts = logs.filter((l) => typeof l.latencyMs === 'number' && l.latencyMs >= 0)
  return {
    W,
    H,
    padL,
    path: pts.map((l, i) => `${i ? 'L' : 'M'}${x(l.createdAt).toFixed(1)},${y(l.latencyMs!).toFixed(1)}`).join(' '),
    dots: pts.map((l) => ({ cx: x(l.createdAt), cy: y(l.latencyMs!), key: healthKey(l.state), t: l.createdAt, latency: l.latencyMs! })),
    downs: logs
      .filter((l) => !(typeof l.latencyMs === 'number' && l.latencyMs >= 0))
      .map((l) => ({ cx: x(l.createdAt), t: l.createdAt })),
    band: logs.map((l, i) => ({
      key: healthKey(l.state) || 'unknown',
      x: padL + (i * iw) / Math.max(logs.length, 1),
      w: iw / Math.max(logs.length, 1),
    })),
    ticks: [0, maxLat / 2, maxLat].map((v) => ({ v: Math.round(v), y: y(v) })),
    xlabels: [from, (from + now) / 2, now].map((t) => ({ t, x: x(t) })),
  }
})

/** 汇总指标：样本数 / 在线率 / 平均与最大延迟 / 异常次数（下线 + 限流） */
const healthStats = computed(() => {
  const logs = healthLogs.value
  const lats = logs.map((l) => l.latencyMs).filter((v): v is number => typeof v === 'number' && v >= 0)
  return {
    total: logs.length,
    onlineRate: logs.length ? Math.round((logs.filter((l) => l.state === 'ONLINE').length / logs.length) * 100) : null,
    down: logs.filter((l) => l.state === 'DOWN' || l.state === 'RATE_LIMITED').length,
    avg: lats.length ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : null,
    max: lats.length ? Math.max(...lats) : null,
  }
})

/** 最近探针记录：最新在前，最多 30 条 */
const healthRecent = computed(() => healthLogs.value.slice(-30).reverse())

// ---------- 健康操作（仅管理员）：立即探活 / 全部探活 / 人工熔断 ----------
// 探针与熔断是 AI 侧健康机的运维动作，端点早已存在（/v2/channels/**，
// @Permission("admin")），页面只补操作入口，后端零改动。按钮统一用 isAdminUser
// 包住：非管理员不渲染，绕过 UI 直发请求也会被后端 403。
/** 正在单连探活的连接（connectionId → true），按钮转圈用 */
const probingIds = ref<Record<string, boolean>>({})
/** 全部探活进行中 */
const probingAll = ref(false)

/**
 * 立即探活单个账号。
 *
 * <p>结论就地写回连接摘要（徽标立即变色），不整表重载——和改名同一口径：
 * 用户正在看的模型开关、积分读数不该因为一次探针被重置。探完若正是健康页签
 * 选中账号，顺带刷新它的历史与熔断位。</p>
 */
async function probeConnectionNow(conn: ChannelConnectionSummary) {
  if (!isAdminUser.value || conn.hosted || !conn.connectionId) return
  if (probingIds.value[conn.connectionId]) return
  probingIds.value = { ...probingIds.value, [conn.connectionId]: true }
  try {
    const row = await channelApi.probeConnection(conn.connectionId)
    const name = conn.label ?? conn.connectionId
    const latency =
      typeof row?.lastProbeLatency === 'number' && row.lastProbeLatency >= 0 ? `（${row.lastProbeLatency}ms）` : ''
    if (row?.state === 'ONLINE') ElMessage.success(`「${name}」探活在线${latency}`)
    else if (row?.state === 'WARNING') ElMessage.warning(`「${name}」探活告警${latency}`)
    else if (row?.state === 'RATE_LIMITED') ElMessage.warning(`「${name}」触发上游限流，请稍后再试`)
    else if (row?.state === 'DOWN') ElMessage.error(`「${name}」探活失败：${row?.lastProbeError || '连接不可用'}`)
    else ElMessage.info(`「${name}」探针结论：${healthLabel(row?.state) || row?.state || '未知'}`)
    conn.healthState = row?.state ?? conn.healthState
    conn.healthLastProbeAt = row?.lastProbeAt ?? Date.now()
    conn.healthLatency = row?.lastProbeLatency ?? null
    conn.healthCircuitState = row?.circuitState ?? conn.healthCircuitState
    if (healthConnId.value === conn.connectionId) {
      if (detailTab.value === 'health') void loadHealthHistory()
      void loadCircuit()
    }
  } catch (e: any) {
    ElMessage.error('探活失败：' + (e?.message ?? e))
  } finally {
    const next = { ...probingIds.value }
    delete next[conn.connectionId]
    probingIds.value = next
  }
}

/** 全部探活进度（done/total），按钮上显示 x/y */
const probeProgress = ref({ done: 0, total: 0 })

/**
 * 全部探活：前端受控并发池（同时 4 路）逐个调单连探活接口。
 *
 * <p>不用后端的全局探活接口：连接多时后端同步逐个探测，一个长尾就拖住整批；
 * 并发池把耗时压到约四分之一，进度 x/y 直接挂在按钮上，用户看得到还剩多少。
 * 单连结论就地写回连接摘要（徽标即时变色），失败静默计数，最后汇总一条消息。</p>
 */
async function probeAllNow() {
  if (!isAdminUser.value || probingAll.value) return
  const conns = healthConns.value
  if (!conns.length) return
  probingAll.value = true
  probeProgress.value = { done: 0, total: conns.length }
  let failed = 0
  const runOne = async (conn: ChannelConnectionSummary) => {
    try {
      const row = await channelApi.probeConnection(conn.connectionId)
      conn.healthState = row?.state ?? conn.healthState
      conn.healthLastProbeAt = row?.lastProbeAt ?? Date.now()
      conn.healthLatency = row?.lastProbeLatency ?? null
      conn.healthCircuitState = row?.circuitState ?? conn.healthCircuitState
      if (!row?.state || row.state === 'DOWN' || row.state === 'RATE_LIMITED') failed += 1
    } catch {
      failed += 1
    } finally {
      probeProgress.value = { ...probeProgress.value, done: probeProgress.value.done + 1 }
    }
  }
  try {
    const POOL = 4
    let cursor = 0
    const workers = Array.from({ length: Math.min(POOL, conns.length) }, async () => {
      while (cursor < conns.length) {
        await runOne(conns[cursor++]!)
      }
    })
    await Promise.all(workers)
    ElMessage.success(
      failed
        ? `探活完成：${conns.length - failed} 个正常，${failed} 个异常`
        : `已探活 ${conns.length} 个账号，全部正常`,
    )
    if (detailTab.value === 'health') {
      if (healthMode.value === 'overview') void loadHealthOverview()
      else {
        void loadHealthHistory()
        void loadCircuit()
      }
    }
  } finally {
    probingAll.value = false
  }
}

/** 选中账号的最新健康行（含人工熔断位）；健康页签工具条据此渲染熔断开关 */
const healthCircuitRow = ref<ChannelHealthState | null>(null)
const circuitSaving = ref(false)

/** 拉取选中账号的熔断状态；失败静默置空（非管理员 / 服务抖动时不渲染操作区即可） */
async function loadCircuit() {
  const id = healthConnId.value
  if (!id || !isAdminUser.value) {
    healthCircuitRow.value = null
    return
  }
  try {
    healthCircuitRow.value = await channelApi.getCircuit(id)
  } catch {
    healthCircuitRow.value = null
  }
}

watch(
  () => [detailTab.value, healthConnId.value] as const,
  ([tab]) => {
    if (tab === 'health') void loadCircuit()
  },
)

/** 人工熔断位的人话（AUTO 为缺省值：后端老数据可能不回该字段） */
const circuitLabel = (state?: string): string =>
  ({ AUTO: '自动跟随探针', OPEN: '已人工熔断', CLOSED: '已人工放行' })[state ?? 'AUTO'] ?? (state || '自动跟随探针')

/**
 * 设定选中账号的人工熔断位。
 *
 * <p>OPEN / CLOSED 是覆盖探针结论的强操作：弹确认框并允许填原因（可留空）；
 * 恢复 AUTO 不需要原因，直接执行。成功后就地同步连接摘要上的熔断徽标。</p>
 */
async function setConnectionCircuit(state: 'OPEN' | 'CLOSED' | 'AUTO') {
  const conn = healthConns.value.find((c) => c.connectionId === healthConnId.value)
  if (!conn || !isAdminUser.value || circuitSaving.value) return
  let reason = ''
  if (state !== 'AUTO') {
    const name = conn.label ?? conn.connectionId
    const tip = state === 'OPEN'
      ? `熔断后「${name}」不再参与路由（即使探针在线）。原因可留空。`
      : `放行后「${name}」无视探针结论继续路由（排障用）。原因可留空。`
    try {
      const { value } = await ElMessageBox.prompt(tip, state === 'OPEN' ? '人工熔断' : '人工放行', {
        inputPlaceholder: '原因（可留空）',
        confirmButtonText: state === 'OPEN' ? '确认熔断' : '确认放行',
        cancelButtonText: '取消',
        type: 'warning',
      })
      reason = String(value ?? '').trim()
    } catch {
      return
    }
  }
  circuitSaving.value = true
  try {
    const row = await channelApi.setCircuit(conn.connectionId, state, reason || undefined)
    healthCircuitRow.value = row
    conn.healthCircuitState = row?.circuitState ?? state
    ElMessage.success(
      state === 'AUTO'
        ? '已恢复自动跟随探针'
        : state === 'OPEN'
          ? '已人工熔断：该账号不再参与路由'
          : '已人工放行：排障期间无视探针结论',
    )
  } catch (e: any) {
    ElMessage.error('设置失败：' + (e?.message ?? e))
  } finally {
    circuitSaving.value = false
  }
}

// ---------- 健康页签增强（P1/P2）：总览矩阵 / 自动刷新 / 账号卡筛选排序 ----------
/** 视图模式：总览按连接一行看全渠道，详情看单个账号的趋势与记录 */
const healthMode = ref<'overview' | 'detail'>('overview')

/** 人工熔断三档（与后端契约一致）：AUTO 跟随探针 / OPEN 强制熔断 / CLOSED 强制放行 */
const CIRCUIT_OPTIONS = [
  { value: 'AUTO', label: '自动' },
  { value: 'OPEN', label: '熔断' },
  { value: 'CLOSED', label: '放行' },
] as const

/** 健康风险序：熔断 > 下线 > 限流 > 告警 > 未探测 > 在线（账号卡排序与总览矩阵共用） */
function connRiskRank(conn: ChannelConnectionSummary): number {
  if (conn.healthCircuitState === 'OPEN') return 0
  return (
    ({ DOWN: 1, RATE_LIMITED: 2, WARNING: 3, UNKNOWN: 4, ONLINE: 5 } as Record<string, number>)[
      conn.healthState ?? 'UNKNOWN'
    ] ?? 4
  )
}

/** 总览矩阵数据：connectionId → 该连接在所选时间窗内的探针历史 */
const healthOverviewLogs = ref<Record<string, ChannelHealthLogPoint[]>>({})
const healthOverviewLoading = ref(false)

/** 并发拉取全部账号的探针历史（4 路池）；单个失败按空处理，不拖垮整版 */
async function loadHealthOverview() {
  const conns = healthConns.value
  if (!conns.length) {
    healthOverviewLogs.value = {}
    return
  }
  healthOverviewLoading.value = true
  const next: Record<string, ChannelHealthLogPoint[]> = {}
  let cursor = 0
  const workers = Array.from({ length: Math.min(4, conns.length) }, async () => {
    while (cursor < conns.length) {
      const conn = conns[cursor++]!
      try {
        next[conn.connectionId] = await channelApi.healthHistory(conn.connectionId, healthWindow.value)
      } catch {
        next[conn.connectionId] = []
      }
    }
  })
  await Promise.all(workers)
  healthOverviewLogs.value = next
  healthOverviewLoading.value = false
}

/** 总览矩阵行：最新结论 + 在线率 + 均延迟 + 迷你趋势线，按风险序排列 */
const healthOverviewRows = computed(() => {
  const W = 120
  const H = 28
  return healthConns.value
    .map((conn) => {
      const logs = healthOverviewLogs.value[conn.connectionId] ?? []
      const lats = logs.map((l) => l.latencyMs).filter((v): v is number => typeof v === 'number' && v >= 0)
      const state = logs.length ? logs[logs.length - 1]!.state : conn.healthState ?? 'UNKNOWN'
      // sparkline：延迟点降采样到 ≤40 个画一条迷你折线；不足 2 点画不出来，给「无样本」
      const pts = logs.filter((l) => typeof l.latencyMs === 'number' && l.latencyMs >= 0)
      const step = Math.max(1, Math.ceil(pts.length / 40))
      const sampled = pts.filter((_, i) => i % step === 0)
      const maxLat = Math.max(1, ...sampled.map((l) => l.latencyMs!))
      const x = (i: number) => 2 + (sampled.length <= 1 ? 0 : (i / (sampled.length - 1)) * (W - 4))
      const y = (v: number) => H - 3 - (v / maxLat) * (H - 6)
      const path = sampled.map((l, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(l.latencyMs!).toFixed(1)}`).join(' ')
      return {
        conn,
        state,
        onlineRate: logs.length
          ? Math.round((logs.filter((l) => l.state === 'ONLINE').length / logs.length) * 100)
          : null,
        avgLatency: lats.length ? Math.round(lats.reduce((a, b) => a + b, 0) / lats.length) : null,
        spark: { path, w: W, h: H },
      }
    })
    .sort((a, b) => connRiskRank(a.conn) - connRiskRank(b.conn))
})

/** 总览行点击下钻：选中该账号并切到详情（历史与熔断位由既有 watcher 拉取） */
function drillDownHealth(conn: ChannelConnectionSummary) {
  healthConnId.value = conn.connectionId
  healthMode.value = 'detail'
}

/** 详情当前选中的账号（空态探活入口用） */
const selectedHealthConn = computed(
  () => healthConns.value.find((c) => c.connectionId === healthConnId.value) ?? null,
)

// ---------- 健康自动刷新（60s，仅页面可见且停在健康页签时） ----------
let healthTimer: ReturnType<typeof setInterval> | null = null

function stopHealthTimer() {
  if (healthTimer) {
    clearInterval(healthTimer)
    healthTimer = null
  }
}

function startHealthTimer() {
  stopHealthTimer()
  healthTimer = setInterval(() => {
    // 后台页签不刷：探针数据分钟级更新，回前台后下一个周期自然会追上
    if (document.visibilityState !== 'visible') return
    if (detailTab.value !== 'health') return
    if (healthMode.value === 'overview') void loadHealthOverview()
    else {
      void loadHealthHistory()
      void loadCircuit()
    }
  }, 60_000)
}

watch(healthMode, (mode) => {
  if (detailTab.value !== 'health') return
  if (mode === 'overview') void loadHealthOverview()
  else {
    void loadHealthHistory()
    void loadCircuit()
  }
})

watch(detailTab, (tab) => {
  // 进入健康页签启动自动刷新，离开即停；总览/详情各自的数据由上面的 watcher 补拉
  if (tab === 'health') {
    startHealthTimer()
    if (healthMode.value === 'overview') void loadHealthOverview()
  } else {
    stopHealthTimer()
  }
})

watch(healthWindow, () => {
  if (detailTab.value === 'health' && healthMode.value === 'overview') void loadHealthOverview()
})

watch(
  () => healthConns.value.map((conn) => conn.connectionId).join('|'),
  () => {
    if (detailTab.value === 'health' && healthMode.value === 'overview') void loadHealthOverview()
  },
)

onBeforeUnmount(stopHealthTimer)

// ---------- 账号卡筛选 / 排序：全部 / 异常 / 熔断 + 异常优先 ----------
const ACCOUNT_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'abnormal', label: '异常' },
  { key: 'circuit', label: '熔断' },
] as const
const accountHealthFilter = ref<'all' | 'abnormal' | 'circuit'>('all')
const accountRiskFirst = ref(false)

/**
 * 账号卡的展示行：先按筛选 chips 过滤，再按「异常优先」排序。
 *
 * <p>默认保持原序（主账号置顶、按绑定时间）；开启异常优先后风险高的账号顶到
 * 最前，同风险内仍保持主账号优先、绑定时间升序。</p>
 */
const accountCards = computed(() => {
  const rows = displayConnections(detailSummary())
  const f = accountHealthFilter.value
  const filtered =
    f === 'all'
      ? rows
      : rows.filter((conn) => (f === 'circuit' ? conn.healthCircuitState === 'OPEN' : connRiskRank(conn) <= 3))
  if (!accountRiskFirst.value) return filtered
  return [...filtered].sort(
    (a, b) =>
      connRiskRank(a) - connRiskRank(b) ||
      Number(!!b.primary) - Number(!!a.primary) ||
      (a.createdAt ?? 0) - (b.createdAt ?? 0),
  )
})

/** 页头图标：上游取网关内联的软件图标，渠道取本地品牌图 */
const detailIcon = computed<string>(() => {
  const provider = activeUpstream.value
  return provider ? upstreamIcon(provider) : channelIcon(activeChannel.value)
})

/** 页头色块 / 首字：与左栏行同一套画法 */
const detailBrand = computed<ChannelBrand>(() => {
  const provider = activeUpstream.value
  return provider ? upstreamBrand(provider) : brandOf(activeChannel.value)
})

/** 页头的登录方式 / 协议那一行 */
const detailMethod = computed<string>(() => {
  if (isUpstreamView.value) return protocolTextOf(activeUpstream.value)
  return brandOf(activeChannel.value).method || activeSummary()?.loginMethod || '—'
})

/** 页头的来源角标：上游写「网关上游」，渠道沿用接入数量那套文案 */
const detailSourceChip = computed<{ key: string; label: string; hint: string }>(() => {
  if (isUpstreamView.value) {
    return {
      key: 'gateway',
      label: '网关上游',
      hint: '这条上游只在网关里存在：凭据、账号、模型目录都由网关维护',
    }
  }
  const src = activeSource.value
  return { key: src.key, label: activeSourceChip.value.label, hint: activeSourceChip.value.hint }
})

/** 页头状态灯 */
const detailState = computed<'online' | 'stale' | 'none'>(() => {
  if (isUpstreamView.value) {
    if (activeUpstream.value?.off === true) return 'stale'
    return activeUpstream.value?.hasKey ? 'online' : 'none'
  }
  return channelState(activeSummary())
})

/** 页头状态文案 */
const detailStateText = computed<string>(() => {
  if (isUpstreamView.value) {
    if (activeUpstream.value?.off === true) return '已停用（网关不纳入路由）'
    return activeUpstream.value?.hasKey ? '在线（网关已配置凭据）' : '未配置凭据'
  }
  return channelStateText(activeSummary())
})

/** 该渠道的界面元数据（预设 / 插件）；没点托管子项、或后端没给元数据时为空 */
const focusVendor = computed(() =>
  focusChannel.value ? magpieOwnedOf(focusChannel.value) : undefined,
)

/** 从托管分组点进去时要高亮的 magpie provider id */
const focusProvider = computed(() =>
  focusProviderId.value || gatewayProviderIdsOf(focusChannel.value)[0] || '',
)

/** 备选 provider id（插件 / 预设两种装法，如 cline → clinepass） */
const focusAlt = computed(() =>
  focusAltIds.value.length ? focusAltIds.value : gatewayProviderIdsOf(focusChannel.value).slice(1),
)

/**
 * 网关里还没有该渠道的上游时，预填进「新增上游」的 preset。
 *
 * <p>只预填、不自动保存：新增上游是写操作，必须由用户补 key 后自己点保存。</p>
 */
const focusPreset = computed(() => focusPresetId.value || focusVendor.value?.preset || '')

/** 预填「新增上游」时用的显示名（左栏同一份 displayName） */
const focusLabel = computed(() => {
  if (focusLabelText.value) return focusLabelText.value
  const id = focusChannel.value
  if (!id) return ''
  return channels.value.find((c) => c.channel === id)?.displayName || id
})

/* ==================== 左栏：业务渠道 + 拖拽排序 ==================== */

/**
 * 左栏顺序的本地存储键。
 *
 * <p>只影响展示顺序，不改后端、不改变渠道启用状态：渠道清单来自 SPI 注册表，
 * 排序属于前端偏好。</p>
 */
const CHANNEL_ORDER_KEY = 'chm.rail.channel-order.v1'

/** 读取本地记住的渠道顺序；读不到 / 格式不对时返回空数组 */
function readChannelOrder(): string[] {
  try {
    const raw = localStorage.getItem(CHANNEL_ORDER_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** 左栏顺序（渠道 id）；新出现的渠道自动排在末尾 */
const channelOrder = ref<string[]>(readChannelOrder())

/** 正在拖拽的行键（渠道 id 或 up:&lt;providerId&gt;） */
const draggingRow = ref('')
/** 当前拖到的目标行键（用于画落点线） */
const dropTargetRow = ref('')

/**
 * 业务渠道：排除网关型渠道（支持上游管理的 magpie 之类）。
 *
 * <p>magpie 是「接入实现」而不是业务渠道：它自己维护上游 provider 与插件，
 * 用户在左栏要看到的是 Qoder / WorkBuddy / Trae 这些渠道本身。网关这个「实现」
 * 本身不出现在左栏，也不计入渠道数、不参与拖拽排序。</p>
 */
const businessChannels = computed<ChannelSummary[]>(() =>
  channels.value.filter((c) => !c.supportsUpstream),
)

/**
 * 只存在于网关里的上游（对不上任何业务渠道的那些，如 openrouter）。
 *
 * <p>网关里的上游就是渠道：能对上业务渠道的已经由渠道行承载，对不上的也要
 * 作为一行渠道出现在左栏同一张列表里，不另开分组、不叫「其它上游」。</p>
 */
const gatewayOnlyProviders = computed<MagpieProvider[]>(() => {
  // 只有「已经出现在某个渠道行里」的上游才算被承载。渠道 id 与 provider id 是两套
  // 命名空间，混进同一个集合会误伤：网关里若真有一条 id 恰好等于某个渠道名
  // （如 opencode）的上游，它既不在渠道行、又不进上游行，被静默吞掉。
  const present = new Set(
    channels.value.map((c) => String(c.channel ?? '').trim().toLowerCase()),
  )
  const carried = new Set<string>()
  for (const [channel, ids] of Object.entries(gatewayOwnership.value)) {
    // 归属表里有、但 /api/channels 里没有这条渠道时不排除：
    // 那些上游仍然只存在于网关，必须作为上游行出现，否则整条链路都看不到。
    if (!present.has(channel)) continue
    for (const id of ids) carried.add(id)
  }
  return gatewayProviderRows.value.filter((p) => {
    const id = String(p?.id ?? '').trim()
    return !!id && !carried.has(id)
  })
})

/**
 * 左栏一行：业务渠道，或只存在于网关里的上游。
 *
 * <p>两种行在同一张列表里、同一套样式与同一套拖拽顺序，用户不必知道某个名字
 * 是「渠道」还是「网关里的上游」——对渠道管理页来说它们都是渠道。</p>
 */
interface RailRow {
  /** 排序与选中用的稳定键：渠道用 channel，上游用 up:&lt;id&gt; */
  key: string
  /** 行类型 */
  kind: 'channel' | 'upstream'
  /** 渠道行携带的渠道摘要 */
  summary?: ChannelSummary
  /** 上游行携带的网关上游实例 */
  provider?: MagpieProvider
  /** 这一行的来源（左栏角标）：本机 / 托管 / 免登录 / 出图 / 上游 */
  source: ChannelSource
}

/** 左栏列表：业务渠道 + 只存在于网关里的上游，顺序由拖拽决定并记在本地 */
const railRows = computed<RailRow[]>(() => {
  const rows: RailRow[] = [
    ...businessChannels.value.map<RailRow>((c) => ({
      key: c.channel,
      kind: 'channel',
      summary: c,
      source: sourceOfChannel(c),
    })),
    ...gatewayOnlyProviders.value.map<RailRow>((p) => ({
      key: 'up:' + String(p.id),
      kind: 'upstream',
      provider: p,
      // 只存在于网关里的上游：来源就是网关本身，不用再按渠道算
      source: {
        key: 'upstream',
        label: '上游',
        hint: `网关里的一条上游实例${upstreamModelCount(p) ? `，提供 ${upstreamModelCount(p)} 个模型` : ''}`,
      } as ChannelSource,
    })),
  ]
  const rank = new Map(channelOrder.value.map((id, i) => [id, i]))
  return rows.sort((a, b) => {
    const ra = rank.get(a.key)
    const rb = rank.get(b.key)
    if (ra === undefined && rb === undefined) return 0
    if (ra === undefined) return 1
    if (rb === undefined) return -1
    return ra - rb
  })
})

/* ==================== 左栏分组（按「谁实现」） ==================== */

/** 左栏一个分组：同一实现方的行放在一起，组头点名实现方 */
interface RailGroup {
  /** 分组键：gateway / local / chat / image */
  key: string
  /** 组头文字 */
  label: string
  /** 组头右侧是否多给一个「配置网关」齿轮（只有网关组、且当前用户是管理员） */
  configurable: boolean
  /** 组内行（已按拖拽顺序排好） */
  rows: RailRow[]
}

/**
 * 分组定义（顺序即左栏从上到下的顺序）。
 *
 * <p>分组轴是「能力由谁实现」：网关归属表里的渠道（magpie 接管登录 / 上游 key / 模型目录）、
 * 不在归属表里的本机渠道、内置对话通道、内置出图通道。账号绑在本页还是网关里、绑没绑，
 * 都是同一组里的状态，不是分组。</p>
 *
 * <p>「网关」把两类行放在同一组里：网关可接管的业务渠道（行内印接入数量），以及只在网关里
 * 存在、对不上业务渠道的上游实例（行内印模型数）——对用户来说它们都是「网关里的东西」，
 * 所以同一张列表、同一套行、同一个拖拽顺序，谁也不收在折叠条后面。
 * 网关地址 / 页面 Key 只由组头右侧那个齿轮打开：组头本身和其它组一样只管折叠，
 * 免得想收组却弹出配置、想配置却在收组。</p>
 *
 * <p>顺序按「离用户最近」排：网关组在最上——配置网关的齿轮挂在它的组头上，跟着列表
 * 滚走就找不到了；随后是不走网关的本机渠道；内置通道没有账号可管，排在最后。</p>
 */
const GROUP_DEFS: Array<{
  key: string
  label: string
  sources: ChannelSource['key'][]
  configurable?: boolean
  /** 即使没有条目也显示（网关组：空的时候也要有「去配置网关」的落点） */
  always?: boolean
}> = [
  {
    key: 'gateway',
    label: '网关',
    sources: ['gateway', 'upstream'],
    configurable: true,
    always: true,
  },
  {
    key: 'local',
    label: '本机',
    sources: ['local'],
  },
  {
    key: 'chat',
    label: '免登录对话',
    sources: ['chat'],
  },
  {
    key: 'image',
    label: '文生图',
    sources: ['image'],
  },
  {
    key: 'video',
    label: '文生视频',
    sources: ['video'],
  },
  {
    key: 'model3d',
    label: '图生 3D',
    sources: ['model3d'],
  },
]

/** 左栏分组：空组不显示；组内顺序沿用拖拽顺序 */
const railGroups = computed<RailGroup[]>(() => {
  const rows = railRows.value
  const out: RailGroup[] = []
  for (const def of GROUP_DEFS) {
    const picked = rows.filter((row) => def.sources.includes(row.source.key))
    // 网关组恒在：没绑网关时它是唯一「点这里去配置」的落点
    if (!picked.length && def.always !== true) continue
    // 只有管理员能改网关地址：非管理员只看得到组头，不出现齿轮
    const configurable = def.configurable === true && isAdminUser.value
    out.push({
      key: def.key,
      label: def.label,
      configurable,
      rows: picked,
    })
  }
  return out
})

/** 被折叠的分组键：组头点击 = 折叠 / 展开本组（配置网关走组头右侧齿轮） */
const collapsedGroups = ref<string[]>([])

/**
 * 切换某个分组的折叠状态。
 *
 * @param key 分组键
 */
function toggleGroup(key: string): void {
  const i = collapsedGroups.value.indexOf(key)
  if (i >= 0) collapsedGroups.value.splice(i, 1)
  else collapsedGroups.value.push(key)
}

/**
 * 该分组当前是否折叠。
 *
 * @param group 分组
 * @returns 折叠时 true
 */
function groupCollapsed(group: RailGroup): boolean {
  return collapsedGroups.value.includes(group.key)
}

/**
 * 组头右侧的条数：这一组里有多少行。
 *
 * <p>网关组的两类行都是左栏的一行（业务渠道 + 只在网关里存在的上游），所以组头数的是
 * 屏幕上真的会出现的行数——不再有「折叠着的上游不算」那套第二口径。</p>
 *
 * @param group 分组
 * @returns 该组的行数
 */
function groupCount(group: RailGroup): number {
  return group.rows.length
}

/** 行内标记：网关组标出接入数量（0 条＝待接入）或模型数，本机组只标「未绑定」这个状态 */
interface RailTag {
  /** 标记文字 */
  label: string
  /** 配色键：gateway / pending / none */
  key: string
  /** 悬浮说明 */
  hint: string
}

/** 左栏渲染项：一行渠道或上游，附带行内标记 */
type RailDisplay = { key: string; row: RailRow; tag: RailTag | null }

/**
 * 一个分组实际渲染的行。
 *
 * <p>网关组里的两类行长一样、位置一样：业务渠道印<b>接入数量</b>（网关里接了几条这个渠道的
 * 上游），一条都没有时才印「待接入」；只在网关里存在的上游印<b>模型数</b>（这个上游提供几个
 * 模型），没有模型数就不印。上游不再收进折叠条——它和业务渠道在左栏是同一张渠道清单，
 * 收起来就等于这半张表只存在于一个三角形后面。</p>
 *
 * <p>组头已经点名的实现方（免登录对话 / 文生图）不再逐行重复。</p>
 *
 * @param group 分组
 * @returns 渲染行
 */
function displayRows(group: RailGroup): RailDisplay[] {
  if (groupCollapsed(group)) return []
  return group.rows.map((row) => {
    let tag: RailTag | null = null
    if (group.key === 'gateway') {
      // 上游行自己就是一条接入，印的是它能提供多少模型（与渠道行的接入数同一个位置）
      if (row.source.key === 'upstream') {
        const total = row.provider ? upstreamModelCount(row.provider) : 0
        const enabled = row.provider ? upstreamEnabledModelCount(row.provider) : 0
        tag = {
          label: `${total} 模型`,
          // 0 个模型和渠道行的「待接入」是同一种事：接进来了但用不了，用警示色
          key: total ? 'gateway' : 'pending',
          hint: total
            ? `网关里这个上游的模型目录共 ${total} 个，当前启用 ${enabled} 个`
            : '网关里这个上游没有读到模型，接进来也用不了',
        }
      } else if (gatewayIndexError.value) {
        // 接入数量这次没读到：印「待接入」等于说「网关里没有」，是相反的结论。
        // 组头有一条可重试的提示，这里就不逐行重复错误。
        tag = null
      } else {
        const pending = !row.source.count
        tag = {
          label: row.source.label,
          key: pending ? 'pending' : 'gateway',
          hint: row.source.hint,
        }
      }
    } else if (group.key === 'local' && !localConnectionCount(row.summary)) {
      tag = { label: '未绑定', key: 'none', hint: '还没有账号：点下方「新增账号」绑定' }
    }
    return { key: row.key, row, tag }
  })
}

/**
 * 左栏当前真正显示出来的行数（收起的组不计入）。
 *
 * <p>标题上的数字必须等于屏幕上能数出来的行：网关里的上游不再折叠，业务渠道和上游
 * 一起数进来。</p>
 */
const visibleRailRows = computed<number>(() =>
  railGroups.value.reduce((n, group) => n + displayRows(group).length, 0),
)

/**
 * 左栏标题计数的悬浮说明：数字不一致时说清差在哪。
 */
const railCountHint = computed<string>(() => {
  const total = railRows.value.length
  const shown = visibleRailRows.value
  if (shown === total) return `共 ${total} 个渠道`
  return `当前可见 ${shown} 行，共 ${total} 行：收起的组不计入可见数`
})

/**
 * 一行属于哪个分组：上游行归到「网关」组，其余按来源键。
 *
 * @param row 左栏行
 * @returns 分组键
 */
function groupKeyOf(row?: RailRow): string {
  if (!row) return ''
  return row.source.key === 'upstream' ? 'gateway' : row.source.key
}

/** 该行是否处于选中态（上游行：就是这个上游被打开时选中） */
function railActive(row: RailRow): boolean {
  if (row.kind === 'upstream') {
    return activeUpstreamId.value === String(row.provider?.id ?? '')
  }
  // 打开上游详情时，渠道行不该同时留一条高亮：右栏此时是那个上游
  if (activeUpstreamId.value) return false
  return row.summary?.channel === activeChannel.value
}

/**
 * 点开一个渠道：右侧永远展示该渠道自己的常规详情（账号 / 模型 / 积分 / 任务）。
 *
 * <p>后端是 magpie、cdp 还是原生 SPI 只是接入方式，不该改变左侧渠道行点击后的
 * 落点。以前「由 magpie 托管且本地没有连接」的渠道会跳到网关的上游 / 插件面板，
 * 用户点 Qoder 却看到一片 magpie 术语，等于把实现细节漏到渠道管理里。现在统一
 * 留在渠道详情；要给托管渠道加账号，点底部「新增账号」原地走网关绑定，
 * 网关自身上游 / 插件的管理入口留在账号区。</p>
 *
 * <p>只存在于网关里的上游行点开后，右栏仍是同一个详情面板，只是数据源换成
 * 网关里那条上游（{@link upstreamSummary}）：页头、账号卡、模型卡一套画法，
 * 不跳进网关的上游表格，也不再另写一页只有三节的只读页。</p>
 *
 * @param row 左栏行（渠道行或只存在于网关里的上游行）
 */
function onRailClick(row: RailRow): void {
  if (row.kind === 'upstream') {
    if (row.provider) openUpstreamDetail(row.provider)
    return
  }
  const c = row.summary
  if (!c) return
  activeUpstreamId.value = ''
  activeChannel.value = c.channel
  clearManagedFocus()
}

/**
 * 开始拖拽某一行。
 *
 * @param event 原生拖拽事件
 * @param key   行键（渠道 id 或 up:&lt;providerId&gt;）
 */
function onChannelDragStart(event: DragEvent, key: string): void {
  draggingRow.value = key
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', key)
  }
}

/**
 * 拖到某一行上方：记录落点，由模板画一条落点线。
 *
 * @param key 目标行键
 */
function onChannelDragOver(key: string): void {
  if (!draggingRow.value || draggingRow.value === key) return
  dropTargetRow.value = key
}

/**
 * 拖离某一行：清掉落点线。
 *
 * @param key 目标行键
 */
function onChannelDragLeave(key: string): void {
  if (dropTargetRow.value === key) dropTargetRow.value = ''
}

/**
 * 放下：把被拖的行移动到目标位置，并写入本地顺序。
 *
 * @param key 目标行键
 */
function onChannelDrop(key: string): void {
  const from = draggingRow.value
  onChannelDragEnd()
  if (!from || from === key) return
  const ids = railRows.value.map((r) => r.key)
  const fromIndex = ids.indexOf(from)
  const toIndex = ids.indexOf(key)
  if (fromIndex < 0 || toIndex < 0) return
  // 只在同一来源分组内换序：跨组拖拽会让人以为「拖一下就能换来源」，而来源是数据决定的
  const fromRow = railRows.value.find((r) => r.key === from)
  const toRow = railRows.value.find((r) => r.key === key)
  if (groupKeyOf(fromRow) !== groupKeyOf(toRow)) {
    // 静默不动会让人以为是拖拽失灵，这里明说一句
    ElMessage.info('来源不同的渠道不在同一组，只能在本组内调整顺序')
    return
  }
  ids.splice(fromIndex, 1)
  ids.splice(toIndex, 0, from)
  channelOrder.value = ids
  try {
    localStorage.setItem(CHANNEL_ORDER_KEY, JSON.stringify(ids))
  } catch {
    /* 隐私模式 / 配额满：顺序只在本次会话生效，不影响功能 */
  }
}

/** 结束拖拽：清掉落点与拖拽态 */
function onChannelDragEnd(): void {
  draggingRow.value = ''
  dropTargetRow.value = ''
}

/* ==================== 左右分栏：左栏宽度可拖拽 ==================== */

/** 左栏宽度偏好的本地存储键 */
const RAIL_WIDTH_KEY = 'chm.rail.width.v1'
/** 左栏最小宽度（px） */
const RAIL_MIN_WIDTH = 200
/** 左栏最大宽度（px） */
const RAIL_MAX_WIDTH = 560
/**
 * 默认宽度。
 *
 * <p>原来是 188px，「WorkBuddy（腾讯）」「DuckDuckGo 文生图」这类长名只能靠省略号，
 * 用户还得 hover 才知道是哪家。200 起才放得下常规渠道名，默认给 280。</p>
 */
const RAIL_DEFAULT_WIDTH = 280

/** 读取本地记住的左栏宽度；读不到 / 超界时回到默认值 */
function readRailWidth(): number {
  try {
    const raw = Number(localStorage.getItem(RAIL_WIDTH_KEY))
    if (!Number.isFinite(raw) || raw <= 0) return RAIL_DEFAULT_WIDTH
    return Math.min(RAIL_MAX_WIDTH, Math.max(RAIL_MIN_WIDTH, raw))
  } catch {
    return RAIL_DEFAULT_WIDTH
  }
}

/** 左栏当前宽度（px），拖拽时实时变化 */
const railWidth = ref<number>(readRailWidth())

/** 拖拽起点：鼠标 x 与起始宽度 */
let railResizeX = 0
let railResizeWidth = 0

/** 拖拽中：按鼠标位移改左栏宽度，并留出右栏最小可视宽度 */
function onRailResizeMove(e: MouseEvent): void {
  const room = window.innerWidth - 360
  const max = Math.min(RAIL_MAX_WIDTH, Math.max(RAIL_MIN_WIDTH, room))
  railWidth.value = Math.min(max, Math.max(RAIL_MIN_WIDTH, railResizeWidth + (e.clientX - railResizeX)))
}

/** 松手：移除全局监听并记住宽度 */
function stopRailResize(): void {
  document.removeEventListener('mousemove', onRailResizeMove)
  document.removeEventListener('mouseup', stopRailResize)
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
  try {
    localStorage.setItem(RAIL_WIDTH_KEY, String(Math.round(railWidth.value)))
  } catch {
    /* 隐私模式 / 配额满：宽度只在本次会话生效 */
  }
}

/** 按下分栏手柄：开始跟踪鼠标 */
function startRailResize(e: MouseEvent): void {
  railResizeX = e.clientX
  railResizeWidth = railWidth.value
  document.addEventListener('mousemove', onRailResizeMove)
  document.addEventListener('mouseup', stopRailResize)
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'
}

/** 双击手柄：复位默认宽度 */
function resetRailWidth(): void {
  railWidth.value = RAIL_DEFAULT_WIDTH
  try {
    localStorage.setItem(RAIL_WIDTH_KEY, String(RAIL_DEFAULT_WIDTH))
  } catch {
    /* 忽略 */
  }
}

/** 键盘微调（手柄可聚焦，←/→ 每次 ±16px） */
function nudgeRail(delta: number): void {
  const room = window.innerWidth - 360
  const max = Math.min(RAIL_MAX_WIDTH, Math.max(RAIL_MIN_WIDTH, room))
  railWidth.value = Math.min(max, Math.max(RAIL_MIN_WIDTH, railWidth.value + delta))
  try {
    localStorage.setItem(RAIL_WIDTH_KEY, String(Math.round(railWidth.value)))
  } catch {
    /* 忽略 */
  }
}

onBeforeUnmount(() => {
  document.removeEventListener('mousemove', onRailResizeMove)
  document.removeEventListener('mouseup', stopRailResize)
})

/** 左栏行的展示名：渠道用 displayName / channel，上游用网关里的 name / id */
function railRowName(row: RailRow): string {
  if (row.kind === 'upstream' && row.provider) return upstreamName(row.provider)
  return row.summary?.displayName || row.summary?.channel || ''
}

/** 上游渠道的展示名：网关里的 name 优先，没有就退回 id */
function upstreamName(provider: MagpieProvider): string {
  return providerLabel(provider)
}

/**
 * 上游行的品牌外观：能对上业务渠道（同一个 id）的直接复用渠道品牌，对不上的按名字
 * 散列一个稳定色。
 *
 * <p>为什么不统一用网关青：几十条上游同色分不出谁是谁。为什么不用灰色占位：业务渠道行
 * 没有官方图标时是「品牌色块 + 白色首字」，上游行必须是同一种画法，否则同一张列表里
 * 一眼就能挑出「哪些是上游」——而这两类行在左栏本该一样。</p>
 *
 * @param provider 网关上游实例
 * @returns 品牌色与首字
 */
function upstreamBrand(provider: MagpieProvider): ChannelBrand {
  const known = CHANNEL_BRANDS[String(provider?.id ?? '')]
  if (known) return known
  const name = upstreamName(provider).trim()
  const seed = [...name].reduce((n, ch) => n + (ch.codePointAt(0) ?? 0), 0)
  return {
    color: PLUGIN_BRAND_COLORS[seed % PLUGIN_BRAND_COLORS.length],
    glyph: name ? name.slice(0, 1).toUpperCase() : '·',
  }
}

/**
 * 上游渠道的真实软件图标（magpie 内联的 data URL）。
 *
 * @param provider 网关上游实例
 * @returns data URL；没有图标时返回空串（模板回落首字徽标）
 */
function upstreamIcon(provider: MagpieProvider): string {
  const dataUrl = provider?.iconDataUrl
  return typeof dataUrl === 'string' ? dataUrl : ''
}

/**
 * 渠道行的图标：本地官方资源优先，没有就复用网关里同一家的真实图标。
 *
 * <p>左栏现在把「只存在于网关里的上游」也当成渠道展示，两类行必须长一样：
 * 上游行能出 magpie 的品牌图，对应的业务渠道行（Loomy / Raccoon / WorkBuddy…）
 * 如果本地没落地官方 SVG，也该用同一张图，否则同一家在左栏出现两种标记。
 * 两边都没有时才回落品牌色 + 首字徽标。</p>
 *
 * @param channel 渠道标识
 * @returns 图标 URL（本地资源或 data URL）；没有时返回空串
 */
function channelIcon(channel: string): string {
  const local = brandOf(channel).icon
  if (local) return local
  const hosted = hostedProviderOf(channel)?.iconDataUrl
  return typeof hosted === 'string' ? hosted : ''
}

/** 网关里这个上游带的模型数（用于左栏徽标） */
function upstreamModelCount(provider: MagpieProvider): number {
  return Array.isArray(provider?.models) ? provider.models.length : 0
}

/**
 * 网关里这个上游已启用的模型数（{@code models[].on}）。
 *
 * <p>与 {@link upstreamModelCount} 一起画成「启用 N / 共 M」：只报目录总数会把
 * 「目录里有 14 个、实际只放 1 个」画成「14 个模型」，用户看不出真实供给。</p>
 *
 * @param provider 网关上游实例
 * @returns 已启用的模型数
 */
function upstreamEnabledModelCount(provider: MagpieProvider): number {
  let count = 0
  for (const item of provider?.models ?? []) {
    if (typeof item === 'string') count += 1
    else if (item && typeof item === 'object' && item.on !== false) count += 1
  }
  return count
}

/** 上游渠道的状态灯：禁用是网关的 off，配了凭据才在线 */
function upstreamState(provider: MagpieProvider): 'online' | 'stale' | 'none' {
  if (provider?.off === true) return 'stale'
  return provider?.hasKey ? 'online' : 'none'
}

/** 上游渠道状态灯文案 */
function upstreamStateText(provider: MagpieProvider): string {
  if (provider?.off === true) return '已停用（网关不纳入路由）'
  return provider?.hasKey ? '在线（网关已配置凭据）' : '未配置凭据'
}

/**
 * 点开一个只存在于网关里的上游渠道。
 *
 * <p>它在本地没有独立实现，登录、凭据、模型都由网关维护；但它也是一条渠道，
 * 点开就该有自己的一页（身份、凭据、账号额度、模型），而不是跳进网关的
 * 上游表格里高亮一行。这一页的模型勾选与启停直接写网关，其余写操作
 * （编辑 / 删除 / 绑定登录）仍留在网关那边。</p>
 *
 * @param provider 网关上游实例
 */
function openUpstreamDetail(provider: MagpieProvider): void {
  const id = String(provider?.id ?? '')
  if (!id) return
  activeUpstreamId.value = id
  // 上游详情和渠道详情是两种右栏内容：渠道那边的定位与预填不能留到这一页
  clearManagedFocus()
}

/** 清掉所有「刚才那一跳」的定位与预填 */
function clearManagedFocus(): void {
  focusChannel.value = ''
  focusProviderId.value = ''
  focusAltIds.value = []
  focusPresetId.value = ''
  focusLabelText.value = ''
  focusPluginSpec.value = ''
  focusPluginName.value = ''
  focusPluginSummary.value = ''
  focusPluginProviders.value = []
}

/** 记录一个插件行的定位（不触发任何写操作） */
function applyPluginFocus(plugin: MagpiePluginChannel): void {
  focusPluginSpec.value = plugin.spec
  focusPluginName.value = plugin.name
  focusPluginSummary.value = plugin.summary
  focusPluginProviders.value = [...plugin.providers]
}

/**
 * 切到网关渠道的某个页签。
 *
 * <p>{@code activeChannel} 的 watcher 会把页签复位到「账号」（{@code resetDetailTabs}），
 * 而 watcher 在本次同步代码之后才跑，所以页签和定位必须放到 {@code nextTick} 里，
 * 否则刚设好就被复位成「账号」。</p>
 *
 * @param tab   目标页签
 * @param apply 页签就位后再写定位（避免被 resetDetailTabs 清掉）
 */
function openGateway(tab: string, apply: () => void): void {
  const gateway = gatewayChannel.value
  if (!gateway) return
  // 进网关页签就是回到渠道上下文，右栏不再停在上游详情
  activeUpstreamId.value = ''
  activeChannel.value = gateway.channel
  void nextTick(() => {
    detailTab.value = tab
    apply()
  })
}

/**
 * 点开一个被托管渠道：
 *
 * <ul>
 *   <li>网关里已有 provider → 「上游」并高亮该行；</li>
 *   <li>没有 provider 但有预设 → 「上游」并打开新增、按 preset 预填（只预填）；</li>
 *   <li>两者都没有 → 「插件」页签，把接管插件置顶并给出安装入口。</li>
 * </ul>
 *
 * @param entry 托管子项
 */
function openManaged(entry: ManagedEntry): void {
  const { vendor, channel } = entry
  const ids = gatewayProviderIdsOf(channel.channel)
  const name = channel.displayName || channel.channel
  const hit = liveProvider(ids)
  if (hit) {
    openGateway('upstream', () => {
      clearManagedFocus()
      focusChannel.value = channel.channel
      focusProviderId.value = hit
      focusAltIds.value = ids.filter((x) => x !== hit)
      focusLabelText.value = name
    })
    return
  }
  if (vendor?.preset) {
    openGateway('upstream', () => {
      clearManagedFocus()
      focusChannel.value = channel.channel
      focusLabelText.value = name
    })
    return
  }
  const plugin = vendor?.plugin
    ? magpiePluginOfSpec(vendor.plugin)
    : magpiePluginOfProviders(ids)
  openGateway(plugin ? 'plugins' : 'upstream', () => {
    clearManagedFocus()
    focusChannel.value = channel.channel
    focusLabelText.value = name
    if (plugin) applyPluginFocus(plugin)
  })
}

/**
 * 网关托管的渠道：登录入口必须回到网关本身。
 *
 * <p>网关优先后本地连接不参与，页面上的「绑定登录态账号」只会新建一条马上被
 * 忽略的本地连接。这里直接打开网关「上游」并定位该渠道的 provider（没接上时
 * 落到新增 / 插件），由网关面板完成登录。</p>
 */
function openGatewayLogin(): void {
  const channel = activeChannel.value
  const entry = managedEntries.value.find((x) => x.channel.channel === channel)
  if (entry) {
    openManaged(entry)
    return
  }
  openGatewayRoot()
}

/**
 * 左栏入口：网关自己的「上游」页签。
 *
 * <p>渠道页不再常驻这个入口（底部改成「新增账号」），只在网关里还没有上游、
 * 需要先接入时由绑定弹窗带着用户进来。</p>
 */
function openGatewayRoot(): void {
  openGateway('upstream', () => clearManagedFocus())
}

/* ==================== 底部「新增账号」 ==================== */

/** 当前渠道能否新增账号：普通渠道走本页表单，网关托管渠道走 Magpie 绑定 */
const canAddAccount = computed(() => {
  const c = activeSummary()
  return !!c && (accountsSupported(c) || gatewayOwnedChannel(c.channel))
})

/**
 * 当前渠道是否交给 Magpie 处理。
 *
 * <p>判据是「网关里已经有这个渠道的上游」（托管行来源），而不是只看归属表：
 * opencode / kilo / cline / gemini 这类渠道在网关里通常是预设上游，网关没接时
 * 用户仍可以走本地账号表单。网关优先：接上了就按网关处理。</p>
 */
const activeMagpieOwned = computed(() => hostedOnly(activeSummary()))

/** 网关主连接：上游管理与登录都按它取凭据 */
const gatewayConnectionId = computed(() => {
  const gateway = gatewayChannel.value
  const conn = gateway?.connections?.find((x) => x.primary) ?? gateway?.connections?.[0]
  return conn?.connectionId ?? ''
})

/** 当前渠道在网关里的上游实例（新增账号时选绑定到哪一个；看上游时就是它自己） */
const activeMagpieProviders = computed(() =>
  activeUpstream.value ? [activeUpstream.value] : hostedProvidersOf(activeChannel.value),
)

/** Magpie 绑定弹窗显隐 */
const magpieBindVisible = ref(false)

/**
 * 「网关设置」弹窗显隐。
 *
 * <p>网关地址是所有托管渠道共用的基础设置，不该藏进某个渠道的账号表单里：
 * 新电脑上还没装网关的人需要一个显眼的入口，既能看到怎么下载，也能填地址。</p>
 */
const gatewaySettingsVisible = ref(false)

/** 打开网关设置：地址回显与探活由弹窗自己做 */
function openGatewaySettings(): void {
  gatewaySettingsVisible.value = true
}

/** 网关设置保存成功：连接摘要与上游索引都要重读 */
async function onGatewaySettingsSaved(): Promise<void> {
  await Promise.allSettled([loadChannels(), loadGatewayIndex()])
}

/**
 * 底部「新增账号」的唯一入口。
 *
 * <p>普通渠道弹本页的账号表单；Magpie 托管的渠道当场走网关绑定会话，
 * 不把用户送到网管页面去。</p>
 */
function openAddAccount(): void {
  // 上游详情：登录就绑到这条上游上（弹窗里只有它一个候选）
  if (isUpstreamView.value) {
    if (!gatewayConnectionId.value) {
      ElMessage.warning('还没有配置网关，请点左栏「网关」组头右侧的齿轮配置')
      return
    }
    // 纯 API Key 上游：网关没有登录实现，弹窗里也只能是一句 400。这里直接给结论。
    if (upstreamKeyOnly.value) {
      ElMessage.warning(MAGPIE_KEY_ONLY_REASON)
      return
    }
    magpieBindVisible.value = true
    return
  }
  if (!activeChannel.value) return
  if (activeMagpieOwned.value) {
    if (!gatewayConnectionId.value) {
      ElMessage.warning('还没有配置网关，请点左栏「网关」组头右侧的齿轮配置')
      return
    }
    magpieBindVisible.value = true
    return
  }
  addAccount()
}

/** 绑定成功：渠道摘要与网关索引都要重读（托管行按网关展开） */
async function onMagpieBound(): Promise<void> {
  magpieBindVisible.value = false
  await Promise.allSettled([loadChannels(), loadGatewayIndex()])
}

/** 弹窗里点「去网关接入上游」：回到网关「上游」，按当前渠道定位 */
function onMagpieManageUpstream(): void {
  magpieBindVisible.value = false
  openGatewayLogin()
}

/** 点开一个插件渠道：网关里已经有它的上游就去上游高亮，否则去「插件」页签置顶，
 * 由插件面板给出「安装」入口（安装要用户自己点并二次确认）。
 *
 * @param plugin 插件渠道
 */
function openPlugin(plugin: MagpiePluginChannel): void {
  const hit = liveProvider(plugin.providers)
  openGateway(hit ? 'upstream' : 'plugins', () => {
    clearManagedFocus()
    applyPluginFocus(plugin)
    if (hit) {
      focusProviderId.value = hit
      focusAltIds.value = plugin.providers.filter((x) => x !== hit)
      focusLabelText.value = plugin.name
    }
  })
}

/**
 * 托管子项的悬停提示。
 *
 * <p>两类渠道的「托管」含义不同：插件那批是登录、签到、额度都在网关；
 * 预设那批只是上游地址、key、模型目录在网关。提示语照实说，不把两者混为一谈。</p>
 */
function managedHint(entry: ManagedEntry): string {
  const name = entry.channel.displayName || entry.channel.channel
  if (entry.vendor?.preset) return `接入「${name}」的上游（预设 + API Key）`
  const plugin = entry.vendor?.plugin ? magpiePluginOfSpec(entry.vendor.plugin) : undefined
  return plugin
    ? `用插件「${plugin.name}」接管「${name}」的登录与签到`
    : `管理「${name}」的登录与签到`
}

/** 可选页签（随选中渠道能力变化） */
const detailTabs = computed(() => {
  const summary = detailSummary()
  // 上游与渠道同一套页签骨架；网关不提供成长任务与插件/上游子页，故只有账号 + 模型。
  if (isUpstreamView.value) {
    return [
      { name: 'accounts', label: '账号', icon: 'Connection' },
      { name: 'models', label: '模型', icon: 'DataAnalysis' },
    ]
  }
  const tabs = []
  // 免登录渠道（CHAT/IMAGE）没有账号表，页签从「模型」开始，避免点进账号就报错。
  if (accountsSupported(summary) || summary?.supportsUpstream || displayConnections(summary).length) {
    tabs.push({ name: 'accounts', label: '账号', icon: 'Connection' })
  }
  // 文生图渠道没有模型清单可配：页签直接叫「出图」，点进去就能写提示词试一张。
  tabs.push({
    name: 'models',
    label: kindOf(summary) === 'IMAGE' ? '出图' : '模型',
    icon: 'DataAnalysis',
  })
  // 健康探针历史：只对有真实连接（非网关托管行）的渠道开放——托管行没有可查的 connectionId。
  if (displayConnections(summary).some((conn) => !conn.hosted)) {
    tabs.push({ name: 'health', label: '健康', icon: 'Odometer' })
  }
  // 积分不再单独成页：额度已经画在账号卡片里，单开一页只是把同一份数据读两遍。
  if (summary?.supportsTask && !hostedOnly(summary)) {
    tabs.push({ name: 'tasks', label: '任务', icon: 'Trophy' })
  }
  // 网关型渠道：上游 provider / 插件由网关自己维护，本页通过管理面做增删改查。
  // 能力来自后端 supportsUpstream / supportsPlugins，不再按渠道名硬编码。
  if (summary?.supportsUpstream) {
    tabs.push({ name: 'upstream', label: '上游', icon: 'Coin' })
  }
  if (summary?.supportsPlugins) {
    tabs.push({ name: 'plugins', label: '插件', icon: 'Box' })
  }
  return tabs
})

/** 切渠道 / 切上游时把页签复位到「账号」并清掉上一条的积分 / 任务缓存 */
function resetDetailTabs() {
  const summary = detailSummary()
  detailTab.value = (
    isUpstreamView.value ||
    accountsSupported(summary) ||
    summary?.supportsUpstream ||
    displayConnections(summary).length
  )
    ? 'accounts'
    : 'models'
  // 托管 / 插件分组的定位高亮只对「刚才那一跳」有效，换渠道就清掉
  clearManagedFocus()
  creditState.value = {}
  taskState.value = {}
  // 出图结果带时效签名，跨渠道留着只会误导；换渠道即清空
  resetImageTest()
  // 试对话的回答同样不跨渠道保留
  resetChatProbe()
}

/** 积分 / 任务：按 connectionId 维度的加载与错误状态 */
const creditState = ref<Record<string, { loading?: boolean; error?: string; data?: any }>>({})
const taskState = ref<Record<string, { loading?: boolean; error?: string; rows?: any[] }>>({})

/**
 * 上游额度卡 → 账号卡上的积分读数。
 *
 * <p>网关只给「窗口 + 一句人话」（如 {@code 0 credits left}），不给剩余 / 总量；
 * 卡片本来就是「有读数照抄，没有就说未知」，所以不在前端编百分比。数字之外
 * 每项都带 {@code name}：一张卡经常同时有好几项（SenseNova Token Plan 的
 * 5 小时 / 每周 / 总额窗口，余额卡还可能是多币种），把 display 拼成一串
 * 「100 / 100 · 4,000」看不出哪个数属于哪一项，所以只有一项时才给
 * {@code text}，多项交给 {@link creditWindows} 每项一行、带类别与说明。</p>
 *
 * @param quota 管理面额度卡
 * @returns 与 {@code /credit} 同形的读数
 */
function quotaCredit(quota: MagpieQuota): Record<string, any> {
  const windows = Array.isArray(quota.windows) ? quota.windows : []
  const items = windows
    .map((window, index) => ({
      // 保留窗口的原始字段（trayKind / used / resetsAt / runsOutAt）：
      // creditWindowKind / creditWindowNote 要用它们说明「这是哪一种额度、何时重置」
      ...(window as Record<string, any>),
      name: String(window?.name ?? '').trim() || `额度 ${index + 1}`,
      display: String(window?.display ?? '').trim(),
    }))
    .filter((item) => item.display !== '')
  const readAt = Date.parse(String(quota.readAt ?? ''))
  const rawError = quota.error ? String(quota.error) : undefined
  const error = rawError ? quotaErrorText(rawError) : undefined
  return {
    // 读失败时给一个破折号：卡片上没有读数，但也不该把「读失败」画成「额度未知」
    text: items.length === 1 ? items[0].display : error ? '—' : undefined,
    windows: items,
    plan: quota.plan ? String(quota.plan) : undefined,
    updatedAt: Number.isFinite(readAt) ? readAt : undefined,
    error,
    // 上游自己不再提供读数（SiliconFlow 的余额查询就是这样）：这不是这次读失败，
    // 画成红色故障会让人一直点刷新，所以单独标出来，卡片换成中性说明条。
    retired: rawError ? creditQueryRetired(rawError) : false,
    // 网关指路的上游网页；老网关只把地址写进 error 原文里，一并读出来
    seeAt: creditSeeAt(quota, rawError),
    seeHint: rawError ? creditSeeHint(rawError) : '',
    // 自建余额源（网关查不到时才接管）给的读数：卡片上标出来，免得被当成网关口径
    source: String(quota.source ?? '').trim() === 'spi' ? 'spi' : undefined,
  }
}

/**
 * 上游是不是「已经下线了余额查询接口」，而不是这一次读失败。
 *
 * <p>magpie 的原话形如 {@code SiliconFlow retired its balance query (/v1/user/info)
 * and has no API for it in its place yet}：接口没了，重试多少次都一样。</p>
 *
 * @param raw 网关给的原始原因
 */
function creditQueryRetired(raw: string): boolean {
  return /retired\s+(its|the)\s+[^.;]*?(query|endpoint|api)/i.test(raw)
}

/**
 * 上游明确不提供读数时，卡片上给出的上游网页地址。
 *
 * <p>优先用额度卡上的 {@code seeAt}；老网关只把地址写在 {@code error} 原文里
 * （{@code … are on https://cloud.siliconflow.cn}），这里退一步读出来，链接才不至于丢。</p>
 *
 * @param quota 管理面额度卡
 * @param raw   网关给的原始原因
 * @returns 可点开的地址；都没有时给空串
 */
function creditSeeAt(quota: MagpieQuota, raw?: string): string {
  const given = String(quota.seeAt ?? '').trim()
  if (/^https?:\/\//i.test(given)) return given
  const hit = raw ? /https?:\/\/[^\s()（）]+/i.exec(raw) : null
  if (!hit) return ''
  // 原文里地址后面常紧跟中文标点或括号，别把它们算进链接
  return hit[0].replace(/[，。、；：！？）)\]]+$/, '')
}

/**
 * 上游给的「到哪儿看余额」的入口名（SiliconFlow 是「余额充值 → 代金券」）。
 *
 * <p>只取原文最后一对括号：前面那对通常是接口路径 {@code (/v1/user/info)}，
 * 不是给人看的入口名。</p>
 *
 * @param raw 网关给的原始原因
 * @returns 入口名；没有时给空串
 */
function creditSeeHint(raw: string): string {
  const groups = raw.match(/[（(][^()（）]+[)）]/g) ?? []
  if (!groups.length) return ''
  const last = groups[groups.length - 1].slice(1, -1).trim()
  return /^\/[^\s]*$/.test(last) ? '' : last
}

/**
 * 链接上只写域名：一行说明里塞整个 URL 会把文字挤断。
 *
 * @param url 地址
 * @returns 域名；解析不了原样返回
 */
function creditSeeHost(url: string): string {
  try {
    return new URL(url).host || url
  } catch {
    return url
  }
}

/**
 * 上游额度项的类别（这是哪一种积分）。
 *
 * <p>网关在窗口上带 {@code trayKind}，本来就是拿来区分窗口口径的，前缀就是周期：
 * {@code 5h:…} 5 小时、{@code 7d:…} 7 天、{@code month:…} 月度、
 * {@code name:…} 按名字（带 {@code trayExtra} 的是附加额度包）。
 * 卡片上只写窗口名（「通用积分池 · 5 hours」「Extra credits」）看不出是哪种周期额度，所以补一句类别。</p>
 *
 * @param window 额度窗口
 * @returns 类别文案
 */
function creditWindowKind(window: Record<string, any>): string {
  const tray = String(window?.trayKind ?? '').trim()
  const hours = /^(\d+)h(?::|$|\b)/i.exec(tray)
  if (hours) return `${hours[1]} 小时额度`
  const days = /^(\d+)d(?::|$|\b)/i.exec(tray)
  if (days) return days[1] === '1' ? '日额度' : days[1] === '7' ? '周额度' : `${days[1]} 天额度`
  const weeks = /^(\d+)w(?::|$|\b)/i.exec(tray)
  if (weeks) return `${weeks[1]} 周额度`
  if (/^month(?::|$|\b)/i.test(tray)) return '月度额度'
  // name: 前缀只是「托盘按窗口名显示」，附加额度包另有 trayExtra 标记
  if (window?.trayExtra === true) return '附加额度'
  return '额度'
}

/**
 * 未来的时间点（额度重置 / 预计用完），与 {@link shortTime} 的「多久以前」相对。
 *
 * @param ts 时间戳或 ISO 字符串
 * @returns 「今天 20:00」「11-14 08:00」；解析不了给空串
 */
function dueTimeText(ts: unknown): string {
  const value = typeof ts === 'string' ? Date.parse(ts) : Number(ts ?? 0)
  if (!Number.isFinite(value) || value <= 0) return ''
  const at = new Date(value)
  const now = new Date()
  const hm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
  const sameDay =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate()
  return sameDay ? `今天 ${hm}` : `${at.getMonth() + 1}-${String(at.getDate()).padStart(2, '0')} ${hm}`
}

/**
 * 一项额度「是什么」的说明：已用多少、什么时候重置、预计什么时候用完。
 *
 * <p>只用网关给的字段拼，不自己算剩余或编百分比：没有的就不写。</p>
 *
 * @param window 额度窗口
 * @returns 一句说明；没有任何可用字段时给空串
 */
function creditWindowNote(window: Record<string, any>): string {
  const parts: string[] = []
  const used = Number(window?.used)
  if (Number.isFinite(used) && used > 0) {
    parts.push(`已用 ${Math.round(used * 10) / 10}%`)
  }
  const reset = dueTimeText(window?.resetsAt)
  if (reset) parts.push(`${reset} 重置`)
  const runsOut = dueTimeText(window?.runsOutAt)
  if (runsOut) parts.push(`预计 ${runsOut} 用完`)
  return parts.join(' · ')
}

/**
 * 上游额度卡里的各项读数（名字 / 类别 / 说明）。
 *
 * <p>本地渠道的 {@code /credit} 有 remain / total，走原来的「剩余 / 总量」展示；
 * 只有 {@link quotaCredit} 会写 {@code windows}，所以这个函数对本地渠道恒为空。</p>
 *
 * @param credit 卡片积分读数
 * @returns 带名字与类别的读数项；没有就返回空数组
 */
function creditWindows(credit: any): Array<{ name: string; display: string; kind: string; note: string }> {
  const list = Array.isArray(credit?.windows) ? credit.windows : []
  return list
    .map((item: any) => ({
      name: String(item?.name ?? '').trim() || '额度',
      display: String(item?.display ?? '').trim(),
      kind: creditWindowKind(item ?? {}),
      note: creditWindowNote(item ?? {}),
    }))
    .filter((item: { display: string }) => item.display !== '')
}

/**
 * 额度失败的可读文案。
 *
 * <p>网关回的是上游的 HTTP 响应体（如 {@code 401 Unauthorized: {...}}），
 * 直接印出来像日志；常见几种换成一句人话，原文留在悬浮提示里。</p>
 *
 * @param raw 网关给的原始原因
 * @returns 一句可读的失败原因
 */
function quotaErrorText(raw: string): string {
  // 上游下线了这个接口（SiliconFlow 的余额查询就是这样）：不是这次读失败，
  // 原样印英文只会让人以为网关卡住，所以翻成一句事实。
  if (creditQueryRetired(raw)) {
    const api = /[（(](\/[^()（）\s]+)[)）]/.exec(raw)?.[1]
    return api
      ? `上游已下线余额查询接口（${api}），目前没有替代接口`
      : '上游已下线余额查询接口，目前没有替代接口'
  }
  if (/401|unauthorized/i.test(raw)) return '上游拒绝访问（401）：这个账号在网关里可能已失效'
  if (/404|not found/i.test(raw)) return '上游找不到这个接口（404）'
  if (/429|rate limit/i.test(raw)) return '上游限流（429）：稍后再读'
  return raw || '额度读取失败'
}

/**
 * 上游的额度读数：读网关额度卡里属于这条上游（和这个账号）的那张。
 *
 * @param conn  账号行（与渠道详情的托管行同一形状）
 * @param state 该行的积分状态
 */
async function loadUpstreamCredit(
  conn: ChannelConnectionSummary,
  state: { loading?: boolean; error?: string; data?: any },
): Promise<void> {
  const provider = String(conn.provider ?? '')
  try {
    const res = await channelApi.magpieQuotas(
      detailChannel.value,
      { connectionId: gatewayConnectionId.value },
      provider,
      conn.account || undefined,
    )
    const out = (res as any)?.data ?? res
    const list = ((out?.result?.quotas ?? out?.quotas ?? []) as MagpieQuota[]) ?? []
    const hit = list.find((q) => {
      const owner = String(q?.provider ?? '')
      const user = String(q?.user ?? '')
      return (!owner || owner === provider) && (!conn.account || !user || user === conn.account)
    }) ?? list[0]
    if (!hit) {
      state.data = undefined
      state.error = '网关里还没有这条上游的额度卡'
      return
    }
    state.data = quotaCredit(hit)
    if (state.data?.error) state.error = String(state.data.error)
  } catch (e: any) {
    state.error = e?.message ?? String(e)
  }
}

/**
 * 拉取某账号的积分快照。
 *
 * <p>刻意与「签到」分开：签到是动作（每天一次、有副作用），积分是读数。
 * 混在一起会让「看一眼余额」变成「顺手签到」。</p>
 *
 * @param conn 账号连接
 */
async function loadCredit(conn: ChannelConnectionSummary) {
  const key = conn.connectionId
  // ⚠️ 不能写 `creditState.value[key] ??= {}`：赋值表达式的值是右侧的原始对象，
  // 之后改 state.loading / state.data 都不会触发渲染（页面永远停在「查询中…」）。
  // 先建号，再通过 ref 读回来拿到 reactive 代理。
  if (!creditState.value[key]) creditState.value[key] = {}
  const state = creditState.value[key]
  state.loading = true
  state.error = ''
  try {
    if (isUpstreamView.value) {
      await loadUpstreamCredit(conn, state)
      return
    }
    const res = await channelApi.credit(detailChannel.value, accountRef(conn))
    const out = (res as any)?.data ?? res
    const credit = out?.credit ?? {}
    // 渠道没有注册积分能力 / 寻址失败时后端回 ok=false + message，不能当「已查询到空数据」
    if (out?.ok === false && !credit?.error) {
      state.data = undefined
      state.error = String(out?.message ?? '积分查询失败')
      return
    }
    state.data = credit
    if (state.data?.error) {
      state.error = String(state.data.error)
    }
  } catch (e: any) {
    state.error = e?.message ?? String(e)
  } finally {
    state.loading = false
  }
}

/**
 * 账号卡上的「刷新积分」。
 *
 * <p>渠道直接重读 {@code /credit}；上游要让网关重新去问上游（额度卡的
 * {@code readAt} 才会更新），再读回卡面。</p>
 *
 * @param conn 账号连接
 */
async function refreshCredit(conn: ChannelConnectionSummary): Promise<void> {
  if (!isUpstreamView.value) {
    await loadCredit(conn)
    return
  }
  const provider = String(conn.provider ?? '')
  if (provider) {
    try {
      await channelApi.magpieQuotaRefresh(
        detailChannel.value,
        provider,
        conn.account || undefined,
        { connectionId: gatewayConnectionId.value },
      )
    } catch (e: any) {
      ElMessage.error('刷新失败：' + (e?.message ?? e))
    }
  }
  await loadCredit(conn)
}

/** 「刷新全部余额」进行中：任一账号还在查就算进行中，按钮禁用防重复点 */
const refreshAllCreditBusy = ref(false)

/**
 * 一键刷新本渠道全部账号的积分读数。
 *
 * <p>多账号渠道此前只能逐个点刷新图标；这里并发拉取、互不阻塞，单个账号
 * 失败不影响其它账号（错误仍落在各自的卡片上）。上游已下线余额接口的账号
 * （retired）跳过：刷新也不会有读数。</p>
 */
async function refreshAllCredit(): Promise<void> {
  const conns = displayConnections(detailSummary()).filter(
    (conn) => !creditState.value[conn.connectionId]?.data?.retired,
  )
  if (!conns.length) return
  refreshAllCreditBusy.value = true
  try {
    await Promise.allSettled(conns.map((conn) => refreshCredit(conn)))
  } finally {
    refreshAllCreditBusy.value = false
  }
}

/**
 * 拉取某账号的成长任务清单（只读）。
 *
 * @param conn 账号连接
 */
async function loadTasks(conn: ChannelConnectionSummary) {
  const key = conn.connectionId
  // 同上：必须拿到 reactive 代理，`??=` 拿到的是原始对象，改它不会重渲染。
  if (!taskState.value[key]) taskState.value[key] = {}
  const state = taskState.value[key]
  state.loading = true
  state.error = ''
  try {
    const res = await channelApi.tasks(activeChannel.value, accountRef(conn))
    const out = (res as any)?.data ?? res
    state.rows = out?.tasks ?? []
    if (out?.ok === false && out?.message) {
      state.error = String(out.message)
    }
  } catch (e: any) {
    state.error = e?.message ?? String(e)
  } finally {
    state.loading = false
  }
}

/**
 * 领取单个任务奖励。
 *
 * @param conn 账号连接
 * @param task 任务行
 */
async function claimTask(conn: ChannelConnectionSummary, task: any) {
  const b = busyOf(activeChannel.value)
  b.sign = true
  try {
    const res = await channelApi.claimTask(activeChannel.value, {
      ...accountRef(conn),
      taskCode: String(task.code),
    })
    const out = (res as any)?.data ?? res
    const result = out?.result ?? {}
    if (result.claimed) {
      ElMessage.success(result.message ?? '奖励已领取')
    } else {
      ElMessage.info(result.message ?? '未产生新奖励')
    }
    await loadTasks(conn)
    await loadCredit(conn)
  } catch (e: any) {
    ElMessage.error('领取失败：' + (e?.message ?? e))
  } finally {
    b.sign = false
  }
}

/**
 * 一键做任务：报名未报名的 + 领取已达标的（幂等）。
 *
 * @param conn 账号连接
 */
async function runTasks(conn: ChannelConnectionSummary) {
  const b = busyOf(activeChannel.value)
  b.sign = true
  try {
    const res = await channelApi.runTasks(activeChannel.value, accountRef(conn))
    const out = (res as any)?.data ?? res
    const messages: string[] = out?.summary?.messages ?? []
    if (messages.length) {
      ElMessage.success(messages.join('；'))
    } else {
      ElMessage.info('当前没有可执行的任务')
    }
    await loadTasks(conn)
    await loadCredit(conn)
  } catch (e: any) {
    ElMessage.error('执行失败：' + (e?.message ?? e))
  } finally {
    b.sign = false
  }
}

/** 时间戳短格式（积分刷新时间 / 上次签到展示用） */
function shortTime(ts: number | string | null | undefined): string {
  const value = typeof ts === 'string' ? Date.parse(ts) : Number(ts ?? 0)
  if (!Number.isFinite(value) || value <= 0) return '—'
  const diff = Date.now() - value
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`
  return new Date(value).toLocaleDateString()
}

/** 单位文案：已知单位说人话，未知单位（percent / requests 等）原样透出 */
const creditUnitText = (unit?: string): string => {
  if (!unit) return ''
  if (unit === 'credit') return '积分'
  if (unit === 'token') return 'Token'
  if (unit === 'currency') return ''
  return unit
}

/**
 * 上下文窗口人类化：{@code 1048576} → {@code 1M}，{@code 200000} → {@code 200K}。
 *
 * <p>模型胶囊上直接印六位数字（1048576）会被挤成两行，也难一眼比较；
 * 真正的精度放进 {@code title}。</p>
 */
const contextWindowText = (value: unknown): string => {
  const size = Number(value)
  if (!Number.isFinite(size) || size <= 0) return ''
  if (size >= 1_000_000) {
    const scaled = size / 1_000_000
    return `${Math.round(scaled * 10) / 10}M`.replace('.0M', 'M')
  }
  if (size >= 1_000) {
    const scaled = size / 1_000
    return `${Math.round(scaled * 10) / 10}K`.replace('.0K', 'K')
  }
  return String(size)
}

/** 积分展示文案：有单位就带单位，缺失剩余时显示「未知」而不是 0 */
const creditText = (credit: any): string => {
  if (!credit) return '—'
  const unit = credit.unit === 'currency' ? (credit.currency ?? '') : creditUnitText(credit.unit)
  const total = credit.total
  const remainMissing = credit.remain === undefined || credit.remain === null || credit.remain === ''
  // 上游只给文案（"0 credits left" / "$0.0064" / "92 魔粒"）：原文就是最准的读数
  if (remainMissing && credit.text) return String(credit.text)
  // 上游只给了总量 / 只给了单位不一致的明细时，剩余就是「未知」，不能当 0 报给用户
  if (remainMissing) {
    return total === undefined || total === null || total === ''
      ? '额度未知'
      : `— / ${total}${unit ? ' ' + unit : ''}`
  }
  const remain = Number(credit.remain)
  // 单位只说一次：「3966 / 4653 积分」比「3966 积分 / 4653 积分」短一截；
  // 卡片窄到 350px 时这几十像素决定了百分比徽章会不会被挤到下一行。
  const suffix = unit ? ' ' + unit : ''
  return total === undefined || total === null || total === '' ? `${remain}${suffix}` : `${remain} / ${total}${suffix}`
}

/** 明细行文案：上游给了 display 就照抄，避免把 1.2k 换算错 */
const creditPkgText = (pkg: any): string => {
  if (!pkg) return '—'
  if (pkg.display !== undefined && pkg.display !== null && pkg.display !== '') {
    return String(pkg.display)
  }
  const unit = pkg.unit === 'currency' ? (pkg.currency ?? '') : creditUnitText(pkg.unit)
  const remain = pkg.remain
  const size = pkg.size
  const suffix = unit ? ' ' + unit : ''
  if (remain === undefined || remain === null) {
    return size === undefined || size === null ? (unit || '—') : `— / ${size}${suffix}`
  }
  return size === undefined || size === null ? `${remain}${suffix}` : `${remain}${suffix} / ${size}${suffix}`
}

/** 积分百分比（用于进度条；总量未知或为负时不显示） */
const creditPercent = (credit: any): number => {
  const total = Number(credit?.total ?? 0)
  const remain = Number(credit?.remain ?? 0)
  if (!total || total < 0) return 0
  return Math.max(0, Math.min(100, Math.round((remain / total) * 100)))
}

/**
 * 是否有可算比例的「剩余 / 总量」。
 *
 * <p>上游常常只给余额、不给总量（充值卡、订阅窗口），此时百分比恒为 0；
 * 直接展示「剩余 0%」会把「未知」说成「用光」。</p>
 */
const creditHasRatio = (credit: any): boolean => Number(credit?.total ?? 0) > 0

/** 顶部额度汇总的一项（按单位分组，不同单位不混算） */
interface CreditTotal {
  /** 单位（currency 时为币种代码） */
  unit: string
  /** 展示文案，如「1,234 / 2,000 积分」 */
  text: string
  /** 剩余比例（0~100）；没有总量时为 null，只显示数字 */
  percent: number | null
  /** 计入合计的账号数（有该单位的数字读数） */
  counted: number
  /** 有读数但只有文案、没进这个单位的账号数 */
  skipped: number
}

/**
 * 顶部汇总的口径说明（悬浮提示）。
 *
 * <p>卡片是「一个账号」，顶部是「这些账号按单位加起来」，两者数字本来就不会相等；
 * 但只在悬浮里说清还不够——还必须让用户看得见分母。以前顶部只印「剩余 3966 积分」
 * 配 82%，而唯一有额度的那张卡印着 85%，看起来像算错了。现在文案带 {@code / 总量}，
 * 百分比可以由这两个数字直接验算。</p>
 */
const creditTotalHint = (total: CreditTotal): string => {
  const scope = total.skipped > 0
    ? `${total.counted} 个账号计入，另有 ${total.skipped} 个账号没有这一单位的数字读数`
    : `${total.counted} 个账号合计`
  return `本渠道已查询到的剩余额度：同单位相加，积分 / Token / 货币不混算（${scope}）`
}

/**
 * 当前渠道的剩余额度汇总（顶部条）。
 *
 * <p>数据来自每张账号卡的 {@code /credit} 读数，只做「同单位相加」：
 * 积分 / token / 货币是三种量纲，混加会得到没有意义的数字。后端在
 * {@code units} 里已经按「单位 + 币种」分好桶（{@code currency:USD} 与
 * {@code currency:CNY} 也是两个桶），这里逐桶展示，一种单位一条。
 * 任一账号没有读数就不参与合计，避免把「未知」当成 0；全部未知时返回空数组，顶部不显示。</p>
 */
const creditTotals = computed<CreditTotal[]>(() => {
  const summary = detailSummary()
  if (!creditSupported(summary)) return []
  const groups = new Map<string, {
    unit: string
    currency: string
    remain: number
    total: number
    hasRemain: boolean
    hasTotal: boolean
  }>()
  // 每个账号（连接）实际进了哪些桶：用来算「几个账号计入 / 几个只有文案」，
  // 不能拿桶的累加次数当账号数（一个账号可能同时给积分和货币两个桶）。
  const contributors: Set<string>[] = []
  const addBucket = (unit: string, currency: string, remain: unknown, total: unknown, touched: Set<string>) => {
    const remainMissing = remain === undefined || remain === null || remain === ''
    const totalMissing = total === undefined || total === null || total === ''
    // 两个字段都没有的桶不显示：不能拿「未提供」画一条空账
    if (remainMissing && totalMissing) return
    const key = unit === 'currency' ? `currency:${currency}` : unit
    const group = groups.get(key) ?? {
      unit,
      currency,
      remain: 0,
      total: 0,
      hasRemain: false,
      hasTotal: false,
    }
    let added = false
    if (!remainMissing) {
      const value = Number(remain)
      if (Number.isFinite(value)) {
        group.remain += value
        group.hasRemain = true
        added = true
      }
    }
    if (!totalMissing) {
      const value = Number(total)
      if (Number.isFinite(value) && value > 0) {
        group.total += value
        group.hasTotal = true
        added = true
      }
    }
    groups.set(key, group)
    if (added) touched.add(key)
  }
  for (const conn of displayConnections(summary)) {
    const data = creditState.value[conn.connectionId]?.data
    if (!data || data.error) continue
    const touched = new Set<string>()
    // 新后端按单位分桶；旧后端没有 units，退回单条 unit / remain / total
    const units = Array.isArray(data.units) ? data.units : []
    if (units.length) {
      for (const bucket of units) {
        if (!bucket) continue
        addBucket(String(bucket.unit ?? ''), String(bucket.currency ?? ''), bucket.remain, bucket.total, touched)
      }
    } else {
      addBucket(String(data.unit ?? ''), String(data.currency ?? ''), data.remain, data.total, touched)
    }
    contributors.push(touched)
  }
  return [...groups.entries()]
    .filter(([, group]) => group.hasRemain || group.hasTotal)
    .map(([key, group]) => {
      const label = group.unit === 'currency' ? (group.currency || '货币') : creditUnitText(group.unit)
      const suffix = label ? ' ' + label : ''
      // 带上分母：顶部是「账号合计」，卡片是「单个账号」，只印剩余值会和卡片对不上
      const text = group.hasRemain
        ? (group.hasTotal
            ? `${compactNumber(group.remain)} / ${compactNumber(group.total)}${suffix}`
            : `${compactNumber(group.remain)}${suffix}`)
        : `— / ${compactNumber(group.total)}${suffix}`
      const counted = contributors.filter((keys) => keys.has(key)).length
      return {
        unit: group.unit === 'currency' ? (group.currency || 'currency') : group.unit,
        text,
        percent: group.hasRemain && group.hasTotal && group.total > 0
          ? Math.max(0, Math.min(100, Math.round((group.remain / group.total) * 100)))
          : null,
        counted,
        skipped: contributors.length - counted,
      }
    })
})

/** 任务进度百分比 */
const taskPercent = (task: any): number => {
  const target = Number(task?.target ?? 0)
  const current = Number(task?.current ?? 0)
  if (!target) return 0
  return Math.max(0, Math.min(100, Math.round((current / target) * 100)))
}

onMounted(() => {
  // 角色是登录后异步写入 @repo/core 的模块级缓存（非响应式），
  // setup 时读一次可能还是空角色，挂载时再确认一次。
  isAdminUser.value = isAdmin()
  loadChannels()
})

// 卸载时中止所有进行中的登录流，避免后端线程空转到超时、前端残留回调。
onBeforeUnmount(() => {
  for (const key of Object.keys(sseClients)) {
    sseSeq[key] = (sseSeq[key] ?? 0) + 1
    try {
      sseClients[key].close()
    } catch {
      /* 已关闭 */
    }
    delete sseClients[key]
  }
})

// 模板引用
const busyFor = (channel: string, key: 'sign' | 'models' | 'refresh' | 'login') =>
  busyOf(channel)[key] === true
</script>

<template>
  <div class="chm" data-page="channel">
    <!--
      不自带页头：本页既作 monitor 的独立路由，也被 AI 设置页内嵌，
      宿主已有自己的页头，重复一层只会白占高度（与账号资产页同一口径）。
      原先页头里的「刷新」下沉到左栏「渠道索引」标题行。
    -->

    <!-- 错误条 -->
    <ReErrorBar v-if="loadError" :message="loadError" retryText="重试" @retry="loadChannels" />

    <!--
      空态：整块 el-card 吃掉剩余高度，里面用标准 el-empty「暂无数据」——
      和其它页的空占位同一套观感，不再是一张小卡飘在页面中上部。
      具体原因写在 description 下面（服务端没登记渠道 ≠ 用户操作错了）。
    -->
    <el-card v-if="!loading && !channels.length" shadow="never" class="chm-empty">
      <ReEmpty description="暂无数据" :image-size="96">
        <p class="chm-empty__hint">
          <b>尚未注册任何渠道</b>：AI 账号渠道与免登录对话 / 文生图渠道都会出现在这里。
        </p>
        <p class="chm-empty__hint chm-empty__hint--muted">
          清单为空说明服务端还没有登记任何渠道，请联系管理员确认。
        </p>
      </ReEmpty>
    </el-card>

    <!-- 方案 A · 运维甲板：左渠道索引 + 右选中详情 -->
    <div v-else class="chm-deck">
      <!-- 左：渠道索引（官方图标 / 品牌徽标 + 状态灯） -->
      <aside class="chm-rail" :style="{ width: railWidth + 'px' }">
        <div class="chm-rail__head">
          <span>渠道索引</span>
          <span class="chm-rail__head-right">
            <b
              :title="railCountHint"
            >{{ visibleRailRows }}<template v-if="visibleRailRows !== railRows.length"> / {{ railRows.length }}</template></b>
            <!--
              刷新与详情面板里的图标钮是同一套控件（ReButton square / 24px）：
              以前这里是 20px 自绘原生 button，和面板里 24px 的钮并排差一档，
              也没有统一的 loading / 提示语行为。
            -->
            <ReButton
              layout="square"
              size="mini"
              icon="Refresh"
              tip="刷新渠道清单"
              :loading="loading"
              :disabled="loading"
              @click="loadChannels"
            />
          </span>
        </div>
        <!--
          全局设置：自动签到对所有支持签到的渠道生效（后端每天 00:30 后各签一次），
          所以画在页级、不塞进某个渠道的账号区——以前放在「已授权连接」标题行里，
          看起来像这个渠道自己的开关。没有可签到渠道时整行不出现。
        -->
        <div
          v-if="checkinChannelCount > 0"
          class="chm-rail__global"
          title="全局开关：所有支持签到的渠道每天 00:30 后自动签到一次"
        >
          <span class="chm-rail__global-label">自动签到<em>全部渠道</em></span>
          <el-switch
            size="small"
            :model-value="autoCheckin"
            :loading="autoCheckinLoading"
            @change="(v: boolean | string | number) => toggleAutoCheckin(!!v)"
          />
        </div>
        <!--
          左栏按「谁实现」分组：网关 / 本机 / 免登录对话 / 文生图。
          组头本身只做折叠 / 展开（与其它组一致）；网关地址 / 页面 Key 只从组头右侧
          那个齿轮进，两者不抢同一个点击：想收组点组头，想配置点齿轮。
        -->
        <!-- 渠道行单独滚动：底部入口固定在底部，不被长列表挤出视口 -->
        <div class="chm-rail__list">
          <div v-for="group in railGroups" :key="group.key" class="chm-rail__group">
            <div class="chm-rail__group-bar">
              <button
                type="button"
                class="chm-rail__group-head"
                :class="{ 'is-collapsed': groupCollapsed(group) }"
                :title="groupCollapsed(group) ? '展开「' + group.label + '」组' : '收起「' + group.label + '」组'"
                :aria-expanded="groupCollapsed(group) ? 'false' : 'true'"
                @click="toggleGroup(group.key)"
              >
                <span class="chm-rail__group-name">{{ group.label }}</span>
                <!--
                  网关组独有的来源角标：后端 describe 判定网关跑在本机时，标出
                  「配置目录就在本机」——和行内「已接入 N」那个数量角标分工不同。
                -->
                <span
                  v-if="group.key === 'gateway' && gatewayLocalChip"
                  class="chm-rail__group-src"
                  title="网关运行在本机：配置目录由后端从本机读取"
                >本机配置</span>
                <b v-if="groupCount(group)">{{ groupCount(group) }}</b>
                <el-icon class="chm-rail__group-fold" aria-hidden="true">
                  <ArrowRightIcon v-if="groupCollapsed(group)" />
                  <ArrowDownIcon v-else />
                </el-icon>
              </button>
              <!-- 组头唯一的非折叠动作：只有网关组、且只有管理员看得到 -->
              <button
                v-if="group.configurable"
                type="button"
                class="chm-rail__group-gear"
                title="配置网关：地址与页面 Key"
                aria-label="配置网关"
                @click="openGatewaySettings()"
              >
                <el-icon aria-hidden="true">
                  <SettingIcon />
                </el-icon>
              </button>
            </div>
            <!--
              网关数据没读到：先说是「没读到」，不要把它画成一列「待接入」——
              两者对用户是相反的结论。点这行重试。
            -->
            <template v-if="!groupCollapsed(group)">
            <button
              v-if="group.key === 'gateway' && gatewayIndexError"
              type="button"
              class="chm-rail__group-empty is-error"
              :title="gatewayIndexError"
              @click="loadGatewayIndex"
            >没有读到网关数据，点这里重试</button>
            <!-- 渠道清单还没回来 / 没读到：这时说「还没有配置网关」是错的 -->
            <div
              v-else-if="group.key === 'gateway' && !channelsLoaded && !loadError"
              class="chm-rail__group-empty is-static"
            >正在读取渠道清单…</div>
            <div
              v-else-if="group.key === 'gateway' && loadError"
              class="chm-rail__group-empty is-static"
            >渠道清单没读到，点左栏顶部的刷新再试</div>
            <!-- 网关组恒在：没绑网关时这里就是「去配置」的落点（非管理员只看提示） -->
            <button
              v-else-if="!groupCount(group) && group.configurable"
              type="button"
              class="chm-rail__group-empty"
              @click="openGatewaySettings"
            >还没有配置网关，点这里配置</button>
            <!--
              绑定了网关但还没接上游时，整组都是 0 接入：先说清原因，
              否则一列「待接入」看起来像数据没读出来。
            -->
            <button
              v-else-if="group.key === 'gateway' && !gatewayBound && group.configurable"
              type="button"
              class="chm-rail__group-empty"
              @click="openGatewaySettings"
            >网关还没绑定，下面都是 0 接入；点这里绑定</button>
            <!-- 非管理员改不了网关地址：给结论，不给一个点了也存不下的按钮 -->
            <div
              v-else-if="group.key === 'gateway' && !gatewayBound"
              class="chm-rail__group-empty is-static"
            >网关还没绑定，接入数量要等管理员绑定后才有</div>
            <div v-else-if="!groupCount(group)" class="chm-rail__group-empty is-static">
              网关里还没有接入渠道
            </div>
            </template>
            <template v-for="item in displayRows(group)" :key="item.key">
              <!--
                业务渠道与只在网关里存在的上游用同一个按钮、同一套行：没有折叠条、没有
                「其它上游」分组，按同一个拖拽顺序排在一起。
              -->
              <button
                type="button"
                class="chm-rail__item"
                :class="{
                  'is-active': railActive(item.row),
                  'is-dragging': draggingRow === item.row.key,
                  'is-drop-target': dropTargetRow === item.row.key && draggingRow !== item.row.key,
                }"
                draggable="true"
                :title="`${railRowName(item.row)}（拖拽调整顺序）`"
                @click="onRailClick(item.row)"
                @dragstart="onChannelDragStart($event, item.row.key)"
                @dragover.prevent="onChannelDragOver(item.row.key)"
                @dragleave="onChannelDragLeave(item.row.key)"
                @drop.prevent="onChannelDrop(item.row.key)"
                @dragend="onChannelDragEnd()"
              >
                <span class="chm-rail__grip" aria-hidden="true">⠿</span>
                <!-- 渠道行 / 上游行都用真实软件图标，取不到才回落品牌色首字徽标 -->
                <template v-if="item.row.kind === 'channel' && item.row.summary">
                  <span class="chm-rail__logo"
                        :class="{ 'is-ico': !!channelIcon(item.row.summary.channel) }"
                        :style="channelIcon(item.row.summary.channel) ? undefined : { background: brandOf(item.row.summary.channel).color }">
                    <img v-if="channelIcon(item.row.summary.channel)" :src="channelIcon(item.row.summary.channel)" :alt="item.row.summary.channel" />
                    <b v-else>{{ brandOf(item.row.summary.channel).glyph }}</b>
                  </span>
                  <span class="chm-rail__name" :title="item.row.summary.displayName || item.row.summary.channel">
                    {{ item.row.summary.displayName || item.row.summary.channel }}
                  </span>
                  <span
                    v-if="item.tag"
                    class="chm-rail__kind"
                    :class="'is-src-' + item.tag.key"
                    :title="item.tag.hint"
                  >{{ item.tag.label }}</span>
                  <span class="chm-rail__dot" :class="'is-' + channelState(item.row.summary)"
                        :title="channelStateText(item.row.summary)" />
                </template>
                <template v-else-if="item.row.provider">
                  <span class="chm-rail__logo"
                        :class="{ 'is-ico': !!upstreamIcon(item.row.provider) }"
                        :style="upstreamIcon(item.row.provider) ? undefined : { background: upstreamBrand(item.row.provider).color }">
                    <img v-if="upstreamIcon(item.row.provider)" :src="upstreamIcon(item.row.provider)" :alt="upstreamName(item.row.provider)" />
                    <b v-else>{{ upstreamBrand(item.row.provider).glyph }}</b>
                  </span>
                  <span class="chm-rail__name" :title="upstreamName(item.row.provider)">
                    {{ upstreamName(item.row.provider) }}
                  </span>
                  <span
                    v-if="item.tag"
                    class="chm-rail__kind"
                    :class="'is-src-' + item.tag.key"
                    :title="item.tag.hint"
                  >{{ item.tag.label }}</span>
                  <span class="chm-rail__dot" :class="'is-' + upstreamState(item.row.provider)"
                        :title="upstreamStateText(item.row.provider)" />
                </template>
              </button>
            </template>
          </div>
        </div>

        <!--
          底部常驻入口只剩「新增账号」：普通渠道弹本页账号表单，托管渠道当场走网关登录会话。
          网关地址 / 页面 Key 的入口在「网关」组头右侧的齿轮，
          这里再放一个「网关设置」只是同一件事的第二个按钮。

          看上游详情时收起：它绑的是「当前渠道」，右栏此刻不是某个渠道，
          留着会把账号加到用户看不见的那一条上。
        -->
        <div v-if="canAddAccount && !activeUpstream" class="chm-rail__foot">
          <button
            type="button"
            class="chm-rail__item chm-rail__item--util is-add-account"
            title="给当前渠道新增一个账号"
            @click="openAddAccount"
          >
            <span class="chm-rail__grip" aria-hidden="true">＋</span>
            <span class="chm-rail__logo is-add" aria-hidden="true">
              <el-icon><PlusIcon /></el-icon>
            </span>
            <span class="chm-rail__name">新增账号</span>
          </button>
        </div>
      </aside>

      <!--
        左右分栏拖拽手柄：只调左栏宽度（不改右栏内容）。
        宽度存本地偏好，刷新后保持；双击复位默认宽度。
      -->
      <div
        class="chm-deck__split"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖拽调整左栏宽度"
        :aria-valuenow="railWidth"
        :aria-valuemin="RAIL_MIN_WIDTH"
        :aria-valuemax="RAIL_MAX_WIDTH"
        title="拖拽调整左栏宽度（双击复位）"
        tabindex="0"
        @mousedown.prevent="startRailResize"
        @dblclick.prevent="resetRailWidth"
        @keydown.left.prevent="nudgeRail(-16)"
        @keydown.right.prevent="nudgeRail(16)"
      />

      <!--
        右：详情。渠道与「只在网关里存在的上游」共用同一个面板——
        页头、页签、账号卡、模型卡都是同一套，只有数据源不同（上游走网关）。
        以前上游是一张表格被高亮了一行，后来是一页只有三节的只读页；两种都
        和渠道详情对不上，用户得学两套看法。
      -->
      <section v-if="detailSummary()" class="chm-panel">
        <header class="chm-panel__head">
          <span class="chm-panel__logo"
                :class="{ 'is-ico': !!detailIcon }"
                :style="detailIcon ? undefined : { background: detailBrand.color }">
            <img v-if="detailIcon" :src="detailIcon" :alt="detailSummary()!.displayName || detailChannel" />
            <b v-else>{{ detailBrand.glyph }}</b>
          </span>
          <div class="chm-panel__title">
            <h3>{{ detailSummary()!.displayName || detailChannel }}</h3>
            <span>
              <i>{{ detailMethod }}</i>
              <!--
                不印后端标识：providerId 是网关侧的实例 id（如 qoder），priority 是
                路由用的整数（0 也是合法值，看起来像「优先级最低」）。两者对用户
                都没有可执行的含义，只说明「这行数据来自哪个字段」。
              -->
              <span
                class="chm-panel__chip"
                :class="'is-src-' + detailSourceChip.key"
                :title="detailSourceChip.hint"
              >{{ detailSourceChip.label }}</span>
              <template v-if="isUpstreamView">
                <span class="chm-panel__chip"
                      :title="`网关给这条上游的模型目录 ${(detailSummary()!.models ?? []).length} 个，其中 ${modelSelectedCount} 个已启用`">
                  {{ modelSelectedCount }} / {{ (detailSummary()!.models ?? []).length }} 模型
                </span>
                <span
                  v-if="upstreamPluginManaged"
                  class="chm-panel__chip"
                  title="这条上游由网关插件接管：登录与签到都走插件端点"
                >插件接管</span>
              </template>
              <template v-else>
                <span class="chm-panel__chip">{{ kindText(detailSummary()) }}</span>
                <span class="chm-panel__chip" v-if="detailSummary()!.supportsImage">可出图</span>
                <span class="chm-panel__chip" v-if="detailSummary()!.supportsCheckin">可签到</span>
                <span class="chm-panel__chip is-credit" v-if="creditSupported(detailSummary())">积分</span>
                <span class="chm-panel__chip is-task" v-if="detailSummary()!.supportsTask && !hostedOnly(detailSummary())">任务</span>
                <span class="chm-panel__chip is-free" v-if="detailBrand.free"
                      title="免登录 / 免费授权渠道，不产生费用">免费</span>
                <!--
                  渠道级健康徽标：取全部账号里最差的探针状态（DOWN > 限流 > 告警 > 未探测 > 在线）。
                  全渠道都没探测过就不显示；DOWN 时提示里会注明「路由已剔除」。
                -->
                <span
                  v-if="channelHealthLabel(detailSummary())"
                  class="chm-panel__chip"
                  :class="'is-health-' + channelHealthKey(detailSummary())"
                  :title="channelHealthHint(detailSummary())"
                >{{ channelHealthLabel(detailSummary()) }}</span>
              </template>
            </span>
          </div>
          <div class="chm-panel__state">
            <span class="chm-rail__dot" :class="'is-' + detailState" />
            {{ detailStateText }}
          </div>
          <!--
            官网入口（右侧顶部）：地址来自后端登记表，213 家模板默认就有主站。
            没有官网的渠道（本机 ONNX / 路由组 / 自建地址）不渲染这个入口，
            省得点开一个 404。
          -->
          <a
            v-if="detailWebsite"
            class="chm-panel__site"
            :href="detailWebsite"
            target="_blank"
            rel="noopener noreferrer"
            :title="`打开官网：${detailWebsite}`"
          >
            <el-icon aria-hidden="true"><LinkIcon /></el-icon>
            官网
          </a>
          <!--
            启停：渠道写本地 provider.enabled；上游写网关的 provider.off
            （/api/provider/{on|off}），两边都是真接口，不是本地假开关。
            关掉后该渠道 / 上游不参与路由，账号与模型配置都保留。
          -->
          <el-switch
            :model-value="detailSummary()!.enabled"
            class="chm-panel__switch"
            :title="detailSummary()!.enabled ? '已启用：可参与对话/出图路由' : '已停用：不参与路由'"
            @change="(v: boolean | string | number) => isUpstreamView
              ? toggleUpstreamEnabled(!!v)
              : toggleChannelEnabled(detailChannel, !!v)"
          />
        </header>

        <!--
          顶部额度汇总：把本渠道已查到的账号余额按单位合计。
          有总量才画进度条，只有余额时退化成数字（上游不给总量不是 0%）。
          单独占一行：网关渠道能同时有 5 种单位，塞进标题行会把标题挤成竖排。
        -->
        <div
          v-if="creditTotals.length"
          class="chm-total"
        >
          <div
            v-for="(total, idx) in creditTotals"
            :key="'chm-total-' + idx"
            class="chm-total__item"
            :title="creditTotalHint(total)"
          >
            <span class="chm-total__label">剩余</span>
            <span class="chm-total__value">{{ total.text }}</span>
            <span
              v-if="total.percent !== null"
              class="chm-total__bar"
              role="progressbar"
              :aria-valuenow="total.percent"
              aria-valuemin="0"
              aria-valuemax="100"
            ><i :style="{ width: total.percent + '%' }" /></span>
            <span v-if="total.percent !== null" class="chm-total__pct">{{ total.percent }}%</span>
            <!--
              口径写在屏上：这条 pill 是「若干账号按同一单位相加」，卡片是「一个账号」，
              两个数字本来就不会相等。以前只在悬浮里说明，同屏看 145/400 与两张
              账单容易当成算错。
            -->
            <span v-if="total.counted > 1" class="chm-total__scope">{{ total.counted }} 个账号合计</span>
            <span v-if="total.skipped > 0" class="chm-total__scope">另 {{ total.skipped }} 个未计入</span>
          </div>
        </div>

        <!--
          详情页签：账号 / 模型 /（积分）/（任务）。

          「积分」「任务」只在渠道具备对应 SPI 能力时出现——渠道之间能力差异很大
          （Cline 只有余额、Raccoon 只有自动发放、Trae 两者都有），
          无条件显示会让人点进一片「该渠道不支持」。
        -->
        <ReTabs
          v-model="detailTab"
          :tabs="detailTabs"
          :closable="false"
          size="small"
          id="channel-detail"
          class="chm-panel__tabs"
        >
          <template #default="{ tab }">
            <!-- ════════ 账号 ════════ -->
            <div v-if="tab.name === 'accounts'" class="chm-panel__tabbody">
              <!--
                统一账号区：所有渠道同一种模型 —— 渠道 + 账号。
                AI 账号渠道与免登录渠道（DuckDuckGo / Trae / Pollinations）都在这里
                添加 / 删除账号，不再为免登录渠道提供单独的对话 / 出图操作页。

                网关型渠道（magpie）例外：账号由网关自己托管，这里既不显示
                「添加账号」也不显示统一账号列表，只保留下面的「已授权账号」。
              -->
              <div v-if="accountsSupported(detailSummary()) && !hostedOnly(detailSummary())" class="chm-panel__block">
                <div class="chm-panel__sect-title">
                  <el-icon aria-hidden="true"><ConnectionIcon /></el-icon>
                  账号 <i>{{ accounts.length }}</i>
                  <!--
                    这一行不放大按钮：账号列表在切渠道、删除账号、加完账号后都会自动重拉
                    （loadAccounts），手动刷新是多余的；「＋ 新增账号」在左栏底部常驻
                    （openAddAccount → addAccount），也不需要第二个入口。
                  -->
                </div>

                <p v-if="accountsError" class="chm-panel__error">账号加载失败：{{ accountsError }}</p>

                <div class="chm-accs">
                  <div v-for="acc in accounts" :key="acc.accountId" class="chm-acc">
                    <span class="chm-acc__label" :title="acc.name || acc.code">
                      {{ acc.name || acc.code || acc.accountId }}
                    </span>
                    <span class="chm-acc__state" :class="{ 'is-stale': acc.hasSecret === false }">
                      {{ acc.hasSecret ? '已配置凭据' : '无凭据' }}
                    </span>
                    <span v-if="acc.username" class="chm-acc__expire">{{ acc.username }}</span>
                    <div class="chm-acc__actions">
                      <!--
                        与「已授权账号」卡同一套控件：ReButton square（24px 图标钮 + 悬浮提示）。
                        卡片里的动作按钮不做成文字按钮，免得每张卡都被「删除」两个字撑出一块。
                      -->
                      <ReButton layout="square" size="mini" type="danger" icon="Delete"
                                tip="删除账号" @click.stop="removeAccount(acc)" />
                    </div>
                  </div>
                  <div v-if="!accounts.length && !accountsLoading" class="chm-card__empty">
                    尚无账号，点左栏底部的「＋ 新增账号」创建
                  </div>
                </div>
              </div>

              <!--
                已绑定的登录态账号（AI 账号渠道的 OAuth / 设备码绑定）。
                与上面的统一账号是两条并存的凭据来源：统一账号供其它模块按
                accountId 引用，连接由渠道自己的授权流程产生。
              -->
              <div v-if="displayConnections(detailSummary()).length" class="chm-panel__block">
                <div class="chm-panel__sect-title" title="本渠道在这里有几个登录态账号：与页头的「网关 N 条上游」不是同一件事">
                  <el-icon aria-hidden="true"><ConnectionIcon /></el-icon>
                  已授权账号 <i>{{ displayConnections(detailSummary()).length }}</i>
                  <!-- 一键刷新全部余额：多账号渠道不必逐个点刷新图标；retired 账号自动跳过 -->
                  <button
                    v-if="creditSupported(detailSummary())"
                    type="button"
                    class="chm-models__op is-ghost chm-accs__refreshall"
                    :disabled="refreshAllCreditBusy"
                    @click.stop="refreshAllCredit()"
                  >{{ refreshAllCreditBusy ? '刷新中…' : '刷新全部余额' }}</button>
                  <!--
                    自动签到是全局开关，已挪到左栏标题下的页级一行（对所有渠道生效），
                    这里不再重复画一个看着像「本渠道设置」的开关。
                  -->
                </div>
                <!--
                  账号多时先筛再排：异常 = 告警/下线/限流/熔断；熔断 = 人工熔断位 OPEN。
                  「异常优先」把有风险的账号顶到最前（熔断 > 下线 > 限流 > 告警 > 未探测 > 在线）。
                -->
                <div v-if="displayConnections(detailSummary()).length > 1" class="chm-accs__filters">
                  <div class="chm-health__wins" role="group" aria-label="账号健康筛选">
                    <button
                      v-for="f in ACCOUNT_FILTERS"
                      :key="f.key"
                      type="button"
                      class="chm-health__win"
                      :class="{ 'is-on': accountHealthFilter === f.key }"
                      @click="accountHealthFilter = f.key"
                    >{{ f.label }}</button>
                  </div>
                  <label class="chm-accs__risk" title="熔断/下线/限流/告警的账号排在前面">
                    <el-switch v-model="accountRiskFirst" size="small" />
                    <span>异常优先</span>
                  </label>
                </div>
                <div class="chm-accs">
                  <article
                    v-for="conn in accountCards"
                    :key="conn.connectionId"
                    class="chm-acc"
                    :class="{ 'is-stale': connState(conn) !== 'valid', 'is-primary': conn.primary }"
                  >
                    <!-- 身份头：徽标 + 名称 + 身份/健康徽章 + 操作 -->
                    <header class="chm-acc__row">
                      <span class="chm-acc__avatar" aria-hidden="true">{{ (conn.label || '?').slice(0, 1).toUpperCase() }}</span>
                      <div class="chm-acc__ident">
                        <div class="chm-acc__titlerow">
                          <span class="chm-acc__label" :title="conn.label">{{ conn.label || '未命名' }}</span>
                          <span v-if="conn.primary && !conn.hosted" class="chm-acc__primary">主账号</span>
                          <span v-if="conn.hosted" class="chm-acc__state is-valid" title="账号已授权，可直接使用">已授权</span>
                          <span v-else class="chm-acc__state" :class="'is-' + connState(conn)">
                            {{ connStateText(conn) }}
                          </span>
                        </div>
                        <div class="chm-acc__sub">
                          <span
                            v-if="connExpireText(conn)"
                            class="chm-acc__expire"
                            :class="{ 'is-expired': connExpireText(conn) === '已过期' }"
                          >{{ connExpireText(conn) }}</span>
                          <!--
                            健康探针结论（只读）：AI 侧探针写入、账号模块转发的最近一次状态。
                            探针没覆盖到的连接（免登录渠道 / 探针关闭 / 尚未轮到）没有该字段，不显示。
                          -->
                          <span
                            v-if="healthLabel(conn.healthState)"
                            class="chm-acc__health"
                            :class="'is-' + healthKey(conn.healthState)"
                            :title="healthTip(conn)"
                          >{{ healthLabel(conn.healthState) }}</span>
                          <!--
                            人工熔断位徽标：只在 OPEN / CLOSED 两个非默认态出现——
                            熔断/放行是覆盖探针结论的强操作，账号卡上必须一眼可见；
                            AUTO 是常态，不占视觉。
                          -->
                          <span
                            v-if="conn.healthCircuitState === 'OPEN'"
                            class="chm-acc__circuit is-open"
                            title="已人工熔断：该账号不参与路由"
                          >熔断</span>
                          <span
                            v-else-if="conn.healthCircuitState === 'CLOSED'"
                            class="chm-acc__circuit is-closed"
                            title="已人工放行：排障期间无视探针结论"
                          >放行</span>
                          <span
                            v-if="conn.checkinAt"
                            class="chm-acc__checkin"
                            :title="conn.checkinMessage || ''"
                          >签到 {{ shortTime(conn.checkinAt) }}</span>
                          <span v-if="!conn.hosted && !connExpireText(conn) && !conn.checkinAt" class="chm-acc__muted">长期有效</span>
                        </div>
                      </div>
                      <!--
                        账号操作统一用 ReButton 的 square 布局（24px 正方形图标钮 + 悬浮提示）：
                        这张卡里的动作都是「对一个账号做一件事」，图标比文字短，行宽不会被按钮吃满。
                      -->
                      <div class="chm-acc__actions">
                        <ReButton v-if="!conn.hosted" layout="square" size="mini" icon="EditPen"
                                  tip="改名" @click.stop="renameAccount(detailChannel, conn)" />
                        <ReButton v-if="!conn.primary && !conn.hosted" layout="square" size="mini" icon="Star"
                                  tip="设为主账号" @click.stop="setPrimaryAccount(detailChannel, conn)" />
                        <ReButton v-if="!conn.hosted && detailSummary()!.supportsRefresh !== false"
                                  layout="square" size="mini" icon="Refresh" tip="刷新账号信息"
                                  :disabled="busyFor(detailChannel, 'refresh')"
                                  @click.stop="refreshAccount(detailChannel, conn)" />
                        <!--
                          立即探活（仅管理员）：手动触发一次 AI 侧探针，结论就地更新健康徽标。
                          与「刷新凭据」分开：探活只读上游可达性，不写凭据。
                        -->
                        <ReButton v-if="!conn.hosted && isAdminUser" layout="square" size="mini" icon="Odometer"
                                  tip="立即探活" :loading="probingIds[conn.connectionId]"
                                  @click.stop="probeConnectionNow(conn)" />
                        <!--
                          有积分能力的渠道：签到收进积分行（额度变化就在旁边）；
                          没有积分能力才把签到留在操作行里。
                        -->
                        <ReButton v-if="detailSummary()!.supportsCheckin && !creditSupported(detailSummary())"
                                  layout="square" size="mini" icon="Calendar" tip="签到"
                                  :disabled="busyFor(detailChannel, 'sign')"
                                  @click.stop="checkin(detailChannel, conn)" />
                        <ReButton v-if="!conn.hosted" layout="square" size="mini" type="danger" icon="Delete"
                                  tip="删除账号" @click.stop="deleteAccount(detailChannel, conn)" />
                      </div>
                    </header>

                    <!-- 积分：额度 + 进度 + 签到，一条读完 -->
                    <section v-if="creditSupported(detailSummary())" class="chm-acc__credit">
                      <div class="chm-credit__top">
                        <div class="chm-credit__num">
                          <span class="chm-credit__caption">积分</span>
                          <!--
                            自建余额源给的读数：标一个「自建」，和网关自己的数字区分开。
                            网关有读数时根本不会走自建源，所以这里出现就一定不是网关口径。
                          -->
                          <span
                            v-if="creditState[conn.connectionId]?.data?.source === 'spi'"
                            class="chm-credit__src"
                            title="这条读数来自本机配置的自建余额源，不是网关"
                          >自建</span>
                          <template v-if="creditState[conn.connectionId]?.data">
                            <!--
                              上游已经下线查询接口时，卡片上没有读数可写：直接说「不提供读数」，
                              比一个破折号清楚（破折号会被读成「还没查」）。
                            -->
                            <template v-if="creditState[conn.connectionId]!.data.retired">
                              <span class="chm-credit__caption">不提供读数</span>
                            </template>
                            <!--
                              一张额度卡里经常同时有好几项：上游订阅卡是「5 小时 / 每周 /
                              总额」几个窗口，余额卡还可能是多币种。之前把各项用「 · 」
                              拼成一串（「100 / 100 · 4,000」），看不出哪个数属于哪一项；
                              现在一项就标出它的名字，多项只写项数，下面逐项列名字 + 读数。
                            -->
                            <template v-else-if="creditWindows(creditState[conn.connectionId]!.data).length > 1">
                              <span class="chm-credit__value">
                                {{ creditWindows(creditState[conn.connectionId]!.data).length }} 项额度
                              </span>
                            </template>
                            <template v-else-if="creditWindows(creditState[conn.connectionId]!.data).length === 1">
                              <span class="chm-credit__win">{{ creditWindows(creditState[conn.connectionId]!.data)[0].name }}</span>
                              <span class="chm-credit__value">{{ creditWindows(creditState[conn.connectionId]!.data)[0].display }}</span>
                            </template>
                            <template v-else>
                              <span class="chm-credit__value">{{ creditText(creditState[conn.connectionId]!.data) }}</span>
                              <span
                                v-if="creditHasRatio(creditState[conn.connectionId]!.data)"
                                class="chm-credit__pct"
                                :class="{ 'is-low': creditPercent(creditState[conn.connectionId]!.data) <= 20 }"
                              >剩余 {{ creditPercent(creditState[conn.connectionId]!.data) }}%</span>
                            </template>
                          </template>
                          <span v-else-if="creditState[conn.connectionId]?.loading" class="chm-credit__caption">查询中…</span>
                          <!--
                            查过了但没读到数：写「—」而不是「尚未查询」。
                            下面那行才是原因（额度卡缺失、账号失效、上游 4xx）。
                          -->
                          <span v-else-if="creditState[conn.connectionId]?.error" class="chm-credit__caption">—</span>
                          <span v-else class="chm-credit__caption">尚未查询</span>
                        </div>
                        <div class="chm-credit__ops">
                          <!--
                            积分行的两个动作和账号操作行是同一套控件：ReButton square（24px 图标钮 + 悬浮提示）。
                            原先这里是自绘的原生 <button>，和旁边的账号操作按钮不是一套。
                          -->
                          <ReButton
                            layout="square"
                            size="mini"
                            icon="Refresh"
                            :tip="creditState[conn.connectionId]?.data?.retired
                              ? '上游不提供余额查询，刷新也没有读数'
                              : creditState[conn.connectionId]?.loading ? '正在查询积分' : '刷新积分'"
                            :loading="Boolean(creditState[conn.connectionId]?.loading)"
                            :disabled="Boolean(creditState[conn.connectionId]?.data?.retired)"
                            @click.stop="refreshCredit(conn)"
                          />
                          <ReButton
                            v-if="detailSummary()!.supportsCheckin"
                            layout="square"
                            size="mini"
                            icon="Calendar"
                            tip="签到"
                            :disabled="busyFor(detailChannel, 'sign')"
                            @click.stop="checkin(detailChannel, conn)"
                          />
                        </div>
                      </div>
                      <!--
                        读不到额度的原因。上游已经下线查询接口时（SiliconFlow 的 /v1/user/info），
                        再补一条指路：余额和代金券在它的云控制台，别让人以为是我们没连上。
                      -->
                      <p
                        v-if="creditState[conn.connectionId]?.error"
                        class="chm-credit__error"
                        :class="{ 'is-neutral': creditState[conn.connectionId]!.data?.retired }"
                      >
                        <span>{{ creditState[conn.connectionId]!.error }}</span>
                        <template v-if="creditState[conn.connectionId]!.data?.seeAt">
                          <span class="chm-credit__sep">·</span>
                          <span>余额请见</span>
                          <a
                            class="chm-credit__see"
                            :href="creditState[conn.connectionId]!.data.seeAt"
                            target="_blank"
                            rel="noopener noreferrer"
                          >{{ creditSeeHost(creditState[conn.connectionId]!.data.seeAt) }}</a>
                          <span v-if="creditState[conn.connectionId]!.data.seeHint">
                            （{{ creditState[conn.connectionId]!.data.seeHint }}）
                          </span>
                        </template>
                      </p>
                      <template v-else-if="creditState[conn.connectionId]?.data">
                        <div
                          v-if="creditHasRatio(creditState[conn.connectionId]!.data)"
                          class="chm-credit__bar"
                          role="progressbar"
                          :aria-valuenow="creditPercent(creditState[conn.connectionId]!.data)"
                          aria-valuemin="0"
                          aria-valuemax="100"
                        >
                          <i :style="{ width: creditPercent(creditState[conn.connectionId]!.data) + '%' }" />
                        </div>
                        <div class="chm-credit__meta">
                          <span v-if="creditState[conn.connectionId]!.data.plan">
                            套餐 {{ creditState[conn.connectionId]!.data.plan }}
                          </span>
                          <span v-if="creditState[conn.connectionId]!.data.exceeded" class="is-warn">额度已用尽</span>
                          <span v-if="creditState[conn.connectionId]!.data.updatedAt">
                            更新于 {{ shortTime(creditState[conn.connectionId]!.data.updatedAt) }}
                          </span>
                        </div>
                        <div
                          v-if="(creditState[conn.connectionId]!.data.packages ?? []).length"
                          class="chm-credit__pkgs"
                        >
                          <span
                            v-for="(pkg, idx) in creditState[conn.connectionId]!.data.packages"
                            :key="'pkg-' + idx"
                            class="chm-credit__pkg"
                          >
                            <b>{{ pkg.name || '额度包' }}</b>{{ creditPkgText(pkg) }}
                          </span>
                        </div>
                        <!--
                          上游一张卡好几项额度时逐项列：每项一行，写明「这是哪一种额度」
                          （月度 / 周 / 日 / 附加额度）和它的重置时间、预计用完时间，
                          右边是读数。之前这些项挤成一排胶囊、只有名字和数字，看不出
                          哪一项是什么周期的额度。只有一项时名字已经在大数字旁边，这里不重复。
                        -->
                        <div
                          v-if="creditWindows(creditState[conn.connectionId]!.data).length > 1"
                          class="chm-credit__wins"
                        >
                          <div
                            v-for="(win, idx) in creditWindows(creditState[conn.connectionId]!.data)"
                            :key="'win-' + idx"
                            class="chm-credit__win-row"
                          >
                            <span class="chm-credit__win-main">
                              <span class="chm-credit__win-name">{{ win.name }}</span>
                              <span class="chm-credit__win-kind">{{ win.kind }}</span>
                              <span v-if="win.note" class="chm-credit__win-note" :title="win.note">{{ win.note }}</span>
                            </span>
                            <span class="chm-credit__win-val">{{ win.display }}</span>
                          </div>
                        </div>
                        <p v-if="creditState[conn.connectionId]!.data.warning" class="chm-credit__warn">
                          {{ creditState[conn.connectionId]!.data.warning }}
                        </p>
                      </template>
                    </section>
                  </article>
                  <div v-if="!accountCards.length" class="chm-card__empty">没有符合筛选条件的账号</div>
                </div>
              </div>

              <!-- 绑定登录态账号（AI 账号渠道的授权流程） -->
              <div v-if="supportsFixed(detailSummary()) && !hostedOnly(detailSummary())" class="chm-panel__binds">
                <button
                  class="chm-panel__bindbtn"
                  type="button"
                  :disabled="busyFor(detailChannel, 'login')"
                  @click="openBindDialog(detailChannel)"
                >
                  <el-icon v-if="!busyFor(detailChannel, 'login')" class="chm-btn__icon" aria-hidden="true">
                    <PlusIcon />
                  </el-icon>
                  {{ busyFor(detailChannel, 'login') ? '登录中…' : '绑定登录态账号' }}
                </button>
              </div>
              <!--
                纯 API Key 上游：网关没有登录方式，给「新增账号」只会换来一句 400。
                这里直接说明它该怎么维护，不放注定失败的按钮。
              -->
              <div v-else-if="upstreamKeyOnly" class="chm-panel__binds">
                <p class="chm-panel__keyonly">{{ MAGPIE_KEY_ONLY_REASON }}</p>
              </div>
              <!--
                网关托管：账号在 Magpie 里。点这里当场发起网关登录会话（授权页在新窗口
                打开），不跳转到网关自己的管理页。看上游时，登录就绑到这条上游上
                （弹窗里只有它一个候选）。网关本身的上游 / 插件入口只在左栏组头的齿轮
                与「上游」「插件」页签，这里不再放次级链接。
              -->
              <div v-else-if="hostedOnly(detailSummary())" class="chm-panel__binds">
                <button
                  class="chm-panel__bindbtn"
                  type="button"
                  :disabled="!gatewayConnectionId"
                  @click="openAddAccount"
                >
                  <el-icon class="chm-btn__icon" aria-hidden="true"><PlusIcon /></el-icon>
                  新增账号
                </button>
              </div>
            </div>

            <!-- ════════ 模型 / 出图 ════════ -->
            <div v-else-if="tab.name === 'models'" class="chm-panel__tabbody">
              <!--
                首屏补取模型配置失败：以前这里是一句空 catch，模型区退回内置默认值，
                用户看到空清单会以为「这个渠道本来就没有模型」。
              -->
              <p v-if="!isUpstreamView && modelConfigErrors.includes(activeChannel)" class="chm-panel__error">
                模型配置没读到，下面的清单可能不全：点「拉取模型」重新同步上游目录。
              </p>
              <!--
                文生图渠道：DuckDuckGo / Trae 没有可配置的模型清单，页面以前只剩一句
                「未声明内置模型」。这里给一块能直接出图的面板，渠道到底通不通一眼可见。
              -->
              <div v-if="isImageChannel" class="chm-panel__block chm-img">
                <div class="chm-panel__sect-title">
                  <el-icon aria-hidden="true"><PictureIcon /></el-icon>
                  试出图
                  <span class="chm-img__tip">写一句提示词，点「生成」</span>
                </div>
                <label class="chm-img__field">
                  <span class="chm-img__label">提示词</span>
                  <el-input
                    v-model="imagePrompt"
                    type="textarea"
                    :rows="2"
                    resize="vertical"
                    placeholder="例如：黄昏下的雪山湖泊，写实摄影，柔和光线"
                  />
                </label>
                <div class="chm-img__row">
                  <label class="chm-img__field is-inline">
                    <span class="chm-img__label">比例</span>
                    <el-select v-model="imageRatio" class="chm-img__select">
                      <ReOption label="1:1" value="1:1" />
                      <ReOption label="4:3" value="4:3" />
                      <ReOption label="3:4" value="3:4" />
                      <ReOption label="16:9" value="16:9" />
                      <ReOption label="9:16" value="9:16" />
                    </el-select>
                  </label>
                  <label v-if="imageModelOptions.length" class="chm-img__field is-inline">
                    <span class="chm-img__label">模型</span>
                    <el-select
                      v-model="imageModel"
                      class="chm-img__select"
                      placeholder="默认"
                      clearable
                    >
                      <ReOption
                        v-for="m in imageModelOptions"
                        :key="m.model"
                        :label="m.alias || m.model"
                        :value="m.model"
                      />
                    </el-select>
                  </label>
                  <label class="chm-img__field is-inline is-grow">
                    <span class="chm-img__label">登录令牌（需要登录态的渠道才填）</span>
                    <el-input
                      v-model="imageToken"
                      type="password"
                      show-password
                      placeholder="可留空"
                    />
                  </label>
                  <ReButton
                    type="primary"
                    class="chm-img__run"
                    :loading="imageBusy"
                    :disabled="!imagePrompt.trim() || imageBusy"
                    @click="runImageTest"
                  >
                    {{ imageBusy ? '生成中…' : '生成' }}
                  </ReButton>
                </div>
                <p v-if="imageError" class="chm-img__error">{{ imageError }}</p>
                <div v-if="imageResults.length" class="chm-img__grid">
                  <a
                    v-for="(img, i) in imageResults"
                    :key="img.url + i"
                    class="chm-img__shot"
                    :href="img.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    :title="'打开原图 ' + (i + 1)"
                  >
                    <img :src="img.thumbUrl || img.url" :alt="`生成结果 ${i + 1}`" />
                  </a>
                </div>
              </div>

              <div v-else-if="isChatChannel" class="chm-panel__block chm-chatprobe">
                <!-- 对话渠道试对话面板：与「试出图」对称，渠道通不通一问便知 -->
                <div class="chm-panel__sect-title">
                  <el-icon aria-hidden="true"><ChatDotRoundIcon /></el-icon>
                  试对话
                  <span class="chm-img__tip">写一句话，点「发送」或 Ctrl+Enter，验证渠道连通</span>
                </div>
                <!-- 自定义提供商：网关地址由使用方自备，随本次请求生效、不落库 -->
                <label v-if="isCustomEndpointChannel" class="chm-img__field">
                  <span class="chm-img__label">接口地址（OpenAI 兼容网关）</span>
                  <el-input
                    v-model="chatProbeBaseUrl"
                    clearable
                    placeholder="留空使用 https://api.openai.com/v1"
                  />
                </label>
                <!-- 快速验证：一键填充预设提示词，免得每次现想验证语 -->
                <div class="chm-chatprobe__presets">
                  <span class="chm-img__label">快速验证</span>
                  <button
                    v-for="p in CHAT_PROBE_PRESETS"
                    :key="p.label"
                    type="button"
                    class="chm-chatprobe__chip"
                    @click="applyChatProbePreset(p.text)"
                  >
                    {{ p.label }}
                  </button>
                </div>
                <label class="chm-img__field">
                  <span class="chm-img__label">提示词</span>
                  <el-input
                    v-model="chatProbePrompt"
                    type="textarea"
                    :rows="2"
                    resize="vertical"
                    placeholder="例如：用一句话介绍你自己（Ctrl+Enter 发送）"
                    @keydown="onChatProbeKeydown"
                  />
                </label>
                <!-- 高级参数：默认收起，需要约束回答风格时才展开 -->
                <div class="chm-chatprobe__advanced">
                  <button
                    type="button"
                    class="chm-models__op"
                    @click="chatProbeAdvancedOpen = !chatProbeAdvancedOpen"
                  >
                    高级参数 {{ chatProbeAdvancedOpen ? '收起 ▴' : '展开 ▾' }}
                  </button>
                  <label v-show="chatProbeAdvancedOpen" class="chm-img__field">
                    <span class="chm-img__label">系统提示词（约束回答的角色与风格，仅本次请求生效）</span>
                    <el-input
                      v-model="chatProbeSystem"
                      type="textarea"
                      :rows="2"
                      resize="vertical"
                      placeholder="可留空。例如：你是一名严谨的技术顾问，回答尽量简短"
                    />
                  </label>
                </div>
                <div class="chm-img__row">
                  <label v-if="chatProbeModelOptions.length" class="chm-img__field is-inline">
                    <span class="chm-img__label">模型</span>
                    <el-select v-model="chatProbeModel" class="chm-img__select" placeholder="默认" clearable>
                      <ReOption
                        v-for="m in chatProbeModelOptions"
                        :key="m.model"
                        :label="m.alias || m.model"
                        :value="m.model"
                      />
                    </el-select>
                  </label>
                  <!-- 渠道没有内置模型清单（如自定义提供商）：模型名由使用方填写 -->
                  <label v-else class="chm-img__field is-inline">
                    <span class="chm-img__label">模型</span>
                    <el-input
                      v-model="chatProbeModel"
                      class="chm-img__select"
                      clearable
                      placeholder="如 gpt-4o-mini"
                    />
                  </label>
                  <label class="chm-img__field is-inline is-grow">
                    <span class="chm-img__label">{{ chatProbeTokenLabel }}</span>
                    <el-input v-model="chatProbeToken" type="password" show-password placeholder="可留空" />
                  </label>
                  <ReButton
                    type="primary"
                    class="chm-img__run"
                    :loading="chatProbeBusy"
                    :disabled="!chatProbePrompt.trim() || chatProbeBusy"
                    @click="runChatProbe()"
                  >
                    {{ chatProbeBusy ? `发送中 ${chatProbeElapsed}s` : '发送' }}
                  </ReButton>
                  <!-- 发送中才出现的取消：中止在途请求，慢渠道不必干等 -->
                  <ReButton v-if="chatProbeBusy" class="chm-img__run" @click="cancelChatProbe()">
                    取消
                  </ReButton>
                </div>
                <p v-if="chatProbeError" class="chm-img__error">{{ chatProbeError }}</p>
                <div v-if="chatProbeAnswer" class="chm-chatprobe__answer">
                  <div class="chm-chatprobe__head">
                    <span class="chm-chatprobe__meta">回答 · {{ chatProbeElapsed }}s</span>
                    <span class="chm-chatprobe__ops">
                      <button type="button" class="chm-models__op" @click="copyChatProbeAnswer()">
                        {{ chatProbeCopied ? '已复制' : '复制' }}
                      </button>
                      <button type="button" class="chm-models__op" @click="clearChatProbeResult()">清空</button>
                    </span>
                  </div>
                  <p>{{ chatProbeAnswer }}</p>
                </div>
              </div>

              <div
                v-if="!isImageChannel || (detailSummary()!.models ?? []).length || modelsPullable(detailSummary())"
                class="chm-panel__block"
              >
                <div class="chm-models__title">
                  <div class="chm-panel__sect-title">
                    <el-icon aria-hidden="true"><DataAnalysisIcon /></el-icon>
                    模型 <i>{{ (detailSummary()!.models ?? []).length }}</i>
                    <span v-if="(detailSummary()!.models ?? []).length"
                          class="chm-models__count">
                      已启用 {{ modelSelectedCount }} / {{ (detailSummary()!.models ?? []).length }}
                    </span>
                  </div>
                  <!-- 拉取 + 批量 + 保存只占一行：都是模型管理动作，不该拆成两个容器 -->
                  <div v-if="modelsPullable(detailSummary()) || (detailSummary()!.models ?? []).length"
                       class="chm-models__toolbar">
                    <!-- 托管渠道也允许拉取：后端按「网关优先」从网关上游 provider 取模型并落库 -->
                    <template v-if="modelsPullable(detailSummary())">
                      <button type="button" class="chm-models__op" :disabled="busyFor(detailChannel, 'models') || modelSaving"
                              @click.stop="pullModels(detailChannel)">
                        {{ busyFor(detailChannel, 'models') ? '拉取中…' : '拉取模型' }}
                      </button>
                      <span class="chm-models__sep" aria-hidden="true"></span>
                    </template>
                    <!--
                      逐项启用：渠道落在 sys_ai_provider_model，上游落在网关的
                      provider.models（保存时提交勾选后的整份清单）。两边共用同一套
                      草稿与按钮，用户不必学两套。
                    -->
                    <template v-if="!isUpstreamView || (detailSummary()!.models ?? []).length">
                      <button type="button" class="chm-models__op" @click.stop="setAllModelDraft('all')">全选</button>
                      <button type="button" class="chm-models__op" @click.stop="setAllModelDraft('free')">全选免费</button>
                      <button type="button" class="chm-models__op" @click.stop="setAllModelDraft('invert')">反选</button>
                      <button type="button" class="chm-models__op" @click.stop="setAllModelDraft('none')">全不选</button>
                      <span class="chm-models__sep" aria-hidden="true"></span>
                      <button type="button" class="chm-models__op is-primary"
                              :disabled="!modelChanges.length || modelSaving"
                              @click.stop="saveModelSelection()">
                        {{ modelSaving ? '保存中…' : modelChanges.length ? `保存 (${modelChanges.length})` : '保存' }}
                      </button>
                      <button v-if="modelChanges.length" type="button" class="chm-models__op is-ghost"
                              :disabled="modelSaving" @click.stop="resetModelDraft()">撤销</button>
                    </template>
                  </div>
                </div>
                <!-- 搜索 + 筛选：模型多的渠道（网关上游可达数百个）先缩小范围，再谈勾选 -->
                <div v-if="(detailSummary()!.models ?? []).length" class="chm-models__filter">
                  <el-input
                    v-model="modelSearch"
                    class="chm-models__search"
                    size="small"
                    clearable
                    placeholder="搜索模型名称或别名"
                    :prefix-icon="SearchIcon"
                  />
                  <div class="chm-models__segs" role="group" aria-label="按价格筛选">
                    <button type="button" class="chm-models__op" :class="{ 'is-primary': modelPriceFilter === 'all' }"
                            @click.stop="modelPriceFilter = 'all'">全部</button>
                    <button type="button" class="chm-models__op" :class="{ 'is-primary': modelPriceFilter === 'free' }"
                            @click.stop="modelPriceFilter = 'free'">免费</button>
                    <button type="button" class="chm-models__op" :class="{ 'is-primary': modelPriceFilter === 'paid' }"
                            @click.stop="modelPriceFilter = 'paid'">付费</button>
                  </div>
                  <el-select v-if="modelTaskOptions.length > 1" v-model="modelTaskFilter"
                             class="chm-models__task" size="small" aria-label="按任务类型筛选">
                    <ReOption label="全部类型" value="all" />
                    <ReOption v-for="opt in modelTaskOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
                  </el-select>
                </div>
                <!--
                  免登录 / 文生图渠道的模型是客户端内置表：不需要（也不能）从上游拉取，
                  但启用状态同样保存在后台，勾选后点「保存」即生效。
                -->
                <p v-if="!modelsPullable(detailSummary()) && (detailSummary()!.models ?? []).length"
                   class="chm-models__hint">
                  该渠道模型由客户端内置，无需拉取；勾选后点「保存」即可配置启用状态。
                </p>
                <!-- 上游的模型目录由网关下发：勾选后保存即写回网关，未勾选的网关不再提供 -->
                <p v-if="isUpstreamView" class="chm-models__hint">
                  模型目录由网关下发；勾选后点「保存」写回网关，未勾选的模型网关不再提供。
                </p>
                <p v-if="modelChanges.length" class="chm-models__dirty">
                  有 {{ modelChanges.length }} 处改动未保存，点右侧「保存」才会{{ isUpstreamView ? '写入网关' : '写入后台' }}。
                </p>
                <!-- 卡片：与「模型管理」页同一套信息密度（名称 / 标签 / 启用开关） -->
                <div class="chm-model-cards" role="group" aria-label="模型配置">
                  <article
                    v-for="m in visibleModels"
                    :key="m.model"
                    class="chm-mcard"
                    :class="{ 'is-off': !modelEnabled(m) }"
                  >
                    <header class="chm-mcard__head">
                      <span class="chm-mcard__name" :title="m.model">{{ m.alias || m.model }}</span>
                      <span v-if="m.alias && m.alias !== m.model" class="chm-mcard__id" :title="m.model">{{ m.model }}</span>
                    </header>
                    <div class="chm-mcard__tags">
                      <!-- 能力标签：一个渠道可能同时有对话与出图模型，先标能力再谈价格 -->
                      <span
                        class="chm-mtag is-task"
                        :class="`is-task-${modelTaskKey(m)}`"
                        :title="`任务类型：${modelTaskLabel(m)}`"
                      >{{ modelTaskLabel(m) }}</span>
                      <span v-if="modelIsFree(m)" class="chm-mtag is-free">免费</span>
                      <span v-if="m.rate" class="chm-mtag is-rate" title="计费倍率">{{ m.rate }}x 倍率</span>
                      <span
                        v-if="modelPriceText(m)"
                        class="chm-mtag is-price"
                        :title="modelPriceTitle(m)"
                      >{{ modelPriceText(m) }}</span>
                      <span
                        v-if="m.contextWindow"
                        class="chm-mtag is-ctx"
                        :title="`上下文窗口 ${m.contextWindow} tokens`"
                      >{{ contextWindowText(m.contextWindow) }} 上下文</span>
                      <span
                        v-if="!modelIsFree(m) && !m.rate && !modelPriceText(m)"
                        class="chm-mtag is-unknown"
                        title="上游没有提供价格或倍率，未把它当成免费"
                      >价格未配置</span>
                    </div>
                    <footer class="chm-mcard__foot">
                      <span class="chm-mcard__state">{{ modelEnabled(m) ? '已启用' : '未启用' }}</span>
                      <el-switch
                        :model-value="modelEnabled(m)"
                        size="small"
                        @change="toggleModelChip(m)"
                      />
                    </footer>
                  </article>
                  <div v-if="!(detailSummary()!.models ?? []).length" class="chm-card__empty">
                    {{ isUpstreamView
                      ? '网关还没有下发模型目录，点「拉取模型」让网关去上游同步'
                      : modelsPullable(detailSummary()) ? '该渠道暂无模型，点「拉取模型」同步上游目录' : '该渠道未声明内置模型' }}
                  </div>
                  <!-- 有模型但被搜索/筛选拦掉了：明说「没匹配」，别让人以为渠道没模型 -->
                  <div v-else-if="modelFilterActive && !filteredModels.length" class="chm-card__empty">
                    没有匹配的模型：换个关键字，或放宽「免费/付费 / 任务类型」筛选
                  </div>
                </div>
                <!--
                  网关上游可以一次给几百个模型（OpenRouter 493 个）。全画出来是一面
                  没有重点的字墙，所以先给一屏；这里明说还有多少，不把清单截断后
                  假装就这么几个。
                -->
                <button
                  v-if="modelHiddenCount > 0"
                  type="button"
                  class="chm-models__op chm-models__more"
                  @click.stop="modelLimit = filteredModels.length"
                >还有 {{ modelHiddenCount }} 个模型未显示，展开全部</button>
                <button
                  v-else-if="modelLimit > MODEL_CARD_PAGE"
                  type="button"
                  class="chm-models__op chm-models__more"
                  @click.stop="modelLimit = MODEL_CARD_PAGE"
                >收成一屏</button>
              </div>
            </div>

            <!-- ════════ 任务 ════════ -->
            <div v-else-if="tab.name === 'tasks'" class="chm-panel__tabbody">
              <div v-if="!displayConnections(detailSummary()).length" class="chm-card__empty">
                先绑定账号，才能查看成长任务
              </div>
              <div
                v-for="conn in displayConnections(detailSummary())"
                v-else
                :key="'task-' + conn.connectionId"
                class="chm-tasks"
              >
                <div class="chm-tasks__head">
                  <span class="chm-credit__label">{{ conn.label || '未命名' }}</span>
                  <button
                    class="chm-panel__pull"
                    type="button"
                    :disabled="taskState[conn.connectionId]?.loading"
                    @click.stop="loadTasks(conn)"
                  >{{ taskState[conn.connectionId]?.loading ? '加载中…' : '刷新任务' }}</button>
                  <button
                    class="chm-panel__pull is-primary"
                    type="button"
                    :disabled="busyFor(activeChannel, 'sign')"
                    @click.stop="runTasks(conn)"
                  >一键做任务</button>
                </div>
                <p v-if="taskState[conn.connectionId]?.error" class="chm-panel__error">
                  {{ taskState[conn.connectionId]!.error }}
                </p>
                <ul v-if="(taskState[conn.connectionId]?.rows ?? []).length" class="chm-tasks__list">
                  <li
                    v-for="task in taskState[conn.connectionId]!.rows"
                    :key="task.code"
                    class="chm-task"
                    :class="{ 'is-done': task.claimed }"
                  >
                    <div class="chm-task__main">
                      <span class="chm-task__title">{{ task.title || task.code }}</span>
                      <span v-if="task.description" class="chm-task__desc">{{ task.description }}</span>
                    </div>
                    <div v-if="Number(task.target ?? 0) > 0" class="chm-task__progress">
                      <div class="chm-credit__bar">
                        <i :style="{ width: taskPercent(task) + '%' }" />
                      </div>
                      <span class="chm-task__count">{{ task.current ?? 0 }} / {{ task.target }}</span>
                    </div>
                    <div class="chm-task__ops">
                      <span v-if="task.claimed" class="chm-task__badge is-done">已领取</span>
                      <span v-else-if="task.credit" class="chm-task__badge">+{{ task.credit }}</span>
                      <button
                        class="chm-panel__pull"
                        type="button"
                        :disabled="!task.claimable || busyFor(activeChannel, 'sign')"
                        @click.stop="claimTask(conn, task)"
                      >{{ task.claimable ? '领取' : '未达标' }}</button>
                    </div>
                  </li>
                </ul>
                <div v-else-if="!taskState[conn.connectionId]?.loading" class="chm-card__empty">
                  暂无任务（或尚未加载）
                </div>
              </div>
            </div>

            <!-- ════════ 上游（网关型渠道） ════════ -->
            <div v-else-if="tab.name === 'upstream'" class="chm-panel__tabbody">
              <MagpieProviderPanel
                :channel="activeChannel"
                :connections="activeSummary()!.connections ?? []"
                :signin-enabled="activeSummary()?.supportsSignin ?? false"
                :focus="focusProvider"
                :focus-alt="focusAlt"
                :preset="focusPreset"
                :preset-label="focusLabel"
                @changed="loadChannels()"
              />
            </div>

            <!-- ════════ 插件（网关型渠道） ════════ -->
            <div v-else-if="tab.name === 'plugins'" class="chm-panel__tabbody">
              <MagpiePluginPanel
                :channel="activeChannel"
                :connections="activeSummary()!.connections ?? []"
                :focus-spec="focusPluginSpec"
                :focus-name="focusPluginName"
                :focus-summary="focusPluginSummary"
                :focus-providers="focusPluginProviders"
                @changed="loadChannels()"
              />
            </div>

            <!-- ════════ 健康（探针历史，只读） ════════ -->
            <!--
              延迟趋势用页面内轻量 SVG 手绘（ReChart 面向拓扑/矩阵/桑基，没有时间折线视图）；
              数据来自 /api/channels/health-history（账号模块转发的探针时序历史，保留 7 天）。
            -->
            <div v-else-if="tab.name === 'health'" class="chm-panel__tabbody">
              <div class="chm-health">
                <!--
                  工具条分两组：左 = 视图切换（总览/详情）+ 账号 + 时间窗；
                  右 = 熔断位 + 全部探活 + 说明。页面可见时每 60s 静默跟进一次。
                -->
                <div class="chm-health__bar">
                  <div class="chm-health__bar-l">
                    <ReButtonGroup
                      class="chm-health__wins"
                      :model-value="healthMode"
                      :options="HEALTH_MODE_OPTIONS"
                      ariaLabel="健康视图"
                      density="compact"
                      @change="healthMode = $event as 'overview' | 'detail'"
                    />
                    <el-select v-if="healthMode === 'detail'" v-model="healthConnId" size="small" class="chm-health__conn" aria-label="选择账号查看健康历史">
                      <ReOption
                        v-for="conn in healthConns"
                        :key="conn.connectionId"
                        :label="conn.label || '未命名'"
                        :value="conn.connectionId"
                      />
                    </el-select>
                    <ReButtonGroup
                      class="chm-health__wins"
                      :model-value="String(healthWindow)"
                      :options="HEALTH_WINDOW_OPTIONS"
                      ariaLabel="时间窗"
                      density="compact"
                      @change="healthWindow = Number($event)"
                    />
                  </div>
                  <div class="chm-health__bar-r">
                    <!--
                      健康操作（仅管理员）：人工熔断位 + 全部探活。
                      端点在 AI 侧 /v2/channels/**（@Permission("admin")）；非管理员
                      不渲染这些控件，绕过 UI 直发请求也会被后端 403。
                    -->
                    <template v-if="isAdminUser && healthMode === 'detail' && healthCircuitRow">
                      <span
                        class="chm-health__circuit"
                        :class="'is-' + (healthCircuitRow.circuitState || 'AUTO').toLowerCase()"
                        :title="healthCircuitRow.circuitReason
                          ? `人工熔断位：${circuitLabel(healthCircuitRow.circuitState)} · 原因：${healthCircuitRow.circuitReason}`
                          : `人工熔断位：${circuitLabel(healthCircuitRow.circuitState)}`"
                      >{{ circuitLabel(healthCircuitRow.circuitState) }}</span>
                      <!-- 熔断三档分段开关：当前档高亮；OPEN/CLOSED 是覆盖探针的强操作，setConnectionCircuit 里弹确认 -->
                      <div class="chm-health__seg" role="group" aria-label="人工熔断开关">
                        <button
                          v-for="opt in CIRCUIT_OPTIONS"
                          :key="opt.value"
                          type="button"
                          class="chm-health__win"
                          :class="{ 'is-on': (healthCircuitRow.circuitState || 'AUTO') === opt.value }"
                          :aria-pressed="(healthCircuitRow.circuitState || 'AUTO') === opt.value"
                          :disabled="circuitSaving"
                          @click="setConnectionCircuit(opt.value)"
                        >{{ opt.label }}</button>
                      </div>
                    </template>
                    <ReButton v-if="isAdminUser && healthConns.length" class="chm-health__probeall"
                              size="small" :loading="probingAll" @click="probeAllNow">
                      {{ probingAll ? `探活中 ${probeProgress.done}/${probeProgress.total}` : '全部探活' }}
                    </ReButton>
                    <span class="chm-health__note" title="探针每分钟探测一次；历史保留 7 天，超期由定时任务清理">探针每分钟一次 · 历史保留 7 天</span>
                  </div>
                </div>
                <!--
                  总览：每个账号一行（结论 / 在线率 / 均延迟 / 迷你趋势），按风险序排列，
                  点行下钻到该账号的详情。多账号时先看这一眼，就不用挨个切着查。
                -->
                <div v-if="healthMode === 'overview'" class="chm-health__overview">
                  <div v-if="healthOverviewLoading && !healthOverviewRows.length" class="chm-health__skeleton" aria-label="健康总览加载中">
                    <span class="chm-skel" style="width: 42%"></span>
                    <span class="chm-skel" style="width: 68%"></span>
                    <span class="chm-skel" style="width: 55%"></span>
                    <span class="chm-skel" style="width: 61%"></span>
                  </div>
                  <div v-else-if="!healthOverviewRows.length" class="chm-card__empty">
                    该渠道没有可探活的本地账号——网关托管账号的健康在网关侧查看
                  </div>
                  <div v-else class="chm-health__matrix" role="list" aria-label="账号健康总览">
                    <button
                      v-for="row in healthOverviewRows"
                      :key="row.conn.connectionId"
                      type="button"
                      role="listitem"
                      class="chm-health__orow"
                      :title="`查看「${row.conn.label || '未命名'}」的探针趋势与记录`"
                      @click="drillDownHealth(row.conn)"
                    >
                      <span class="chm-acc__health" :class="'is-' + healthKey(row.state)">{{ healthLabel(row.state) || '未探测' }}</span>
                      <span class="chm-health__orow-name">{{ row.conn.label || '未命名' }}</span>
                      <span v-if="row.conn.healthCircuitState === 'OPEN'" class="chm-acc__circuit is-open">熔断</span>
                      <span class="chm-health__orow-metric">在线率 <b :class="{ 'is-bad': (row.onlineRate ?? 100) < 90 }">{{ row.onlineRate ?? '—' }}%</b></span>
                      <span class="chm-health__orow-metric">均延迟 <b>{{ row.avgLatency ?? '—' }}ms</b></span>
                      <svg v-if="row.spark.path" class="chm-health__spark" :viewBox="`0 0 ${row.spark.w} ${row.spark.h}`" aria-hidden="true">
                        <path :d="row.spark.path" />
                      </svg>
                      <span v-else class="chm-health__spark chm-health__spark--empty">无样本</span>
                      <el-icon class="chm-health__orow-go" aria-hidden="true"><ArrowRightIcon /></el-icon>
                    </button>
                  </div>
                </div>
                <!-- 详情：单个账号的延迟趋势 + 状态时间线 + 最近记录 -->
                <div v-else class="chm-health__detail">
                  <div v-if="healthLoading" class="chm-health__skeleton" aria-label="健康历史加载中">
                    <span class="chm-skel" style="width: 46%"></span>
                    <span class="chm-skel chm-skel--chart"></span>
                    <span class="chm-skel" style="width: 72%"></span>
                    <span class="chm-skel" style="width: 58%"></span>
                    <span class="chm-skel" style="width: 64%"></span>
                  </div>
                  <div v-else-if="!healthLogs.length" class="chm-health__empty">
                    <p>暂无探针历史——该账号可能尚未被探针覆盖，或所选时间窗内没有记录</p>
                    <!--
                      空态探活入口（仅管理员）：没有历史时与其干等下一轮探针，
                      不如当场探一次；结论会写回徽标并开始积累历史。
                    -->
                    <ReButton
                      v-if="isAdminUser && selectedHealthConn"
                      size="small"
                      :loading="!!probingIds[selectedHealthConn.connectionId]"
                      @click="probeConnectionNow(selectedHealthConn)"
                    >立即探活</ReButton>
                    <p v-else class="chm-health__empty-hint">探针每分钟自动运行，无需手动操作</p>
                  </div>
                  <template v-else>
                  <div class="chm-health__stats">
                    <span>样本 <b>{{ healthStats.total }}</b></span>
                    <span>在线率 <b :class="{ 'is-bad': (healthStats.onlineRate ?? 100) < 90 }">{{ healthStats.onlineRate ?? '—' }}%</b></span>
                    <span>平均延迟 <b>{{ healthStats.avg ?? '—' }}ms</b></span>
                    <span>最大延迟 <b>{{ healthStats.max ?? '—' }}ms</b></span>
                    <span>异常（下线/限流） <b :class="{ 'is-bad': healthStats.down > 0 }">{{ healthStats.down }}</b> 次</span>
                  </div>
                  <div class="chm-health__chart" role="img" aria-label="延迟趋势与状态时间线">
                    <svg :viewBox="`0 0 ${healthChart.W} ${healthChart.H}`" class="chm-hchart">
                      <!-- y 轴刻度线 -->
                      <g v-for="tk in healthChart.ticks" :key="'y' + tk.v">
                        <line class="chm-hchart__grid" :x1="healthChart.padL" :x2="healthChart.W - 12" :y1="tk.y" :y2="tk.y" />
                        <text class="chm-hchart__tick" :x="healthChart.padL - 6" :y="tk.y + 3" text-anchor="end">{{ tk.v }}</text>
                      </g>
                      <!-- 状态时间线色带：每个探针点一格，按结论着色 -->
                      <rect
                        v-for="(seg, i) in healthChart.band"
                        :key="'b' + i"
                        class="chm-hchart__seg"
                        :class="'is-' + seg.key"
                        :x="seg.x"
                        :y="healthChart.H - 20"
                        :width="Math.max(seg.w, 1)"
                        height="6"
                      />
                      <!-- 延迟折线与数据点 -->
                      <path class="chm-hchart__line" :d="healthChart.path" />
                      <circle
                        v-for="(d, i) in healthChart.dots"
                        :key="'d' + i"
                        class="chm-hchart__dot"
                        :class="'is-' + d.key"
                        :cx="d.cx"
                        :cy="d.cy"
                        r="2.5"
                      ><title>{{ shortTime(d.t) }} · {{ d.latency }}ms</title></circle>
                      <!-- 无延迟的异常点（下线/限流）落到基线标红 -->
                      <circle
                        v-for="(d, i) in healthChart.downs"
                        :key="'f' + i"
                        class="chm-hchart__dot is-down"
                        :cx="d.cx"
                        :cy="healthChart.H - 26"
                        r="3"
                      ><title>{{ shortTime(d.t) }} · 探测失败</title></circle>
                      <!-- x 轴时间标签：起点 / 中点 / 现在 -->
                      <text
                        v-for="(lb, i) in healthChart.xlabels"
                        :key="'t' + i"
                        class="chm-hchart__tick"
                        :x="lb.x"
                        :y="healthChart.H - 4"
                        :text-anchor="i === 0 ? 'start' : i === 2 ? 'end' : 'middle'"
                      >{{ shortTime(lb.t) }}</text>
                    </svg>
                    <div class="chm-health__legend">
                      <span><i class="chm-hchart__seg is-online"></i>在线</span>
                      <span><i class="chm-hchart__seg is-warning"></i>告警</span>
                      <span><i class="chm-hchart__seg is-down"></i>下线</span>
                      <span><i class="chm-hchart__seg is-ratelimited"></i>限流</span>
                      <span><i class="chm-hchart__seg is-unknown"></i>未探测</span>
                    </div>
                  </div>
                  <div class="chm-health__list">
                    <div class="chm-panel__sect-title">最近探针记录（最新在前）</div>
                    <ul>
                      <li v-for="(log, i) in healthRecent" :key="i" class="chm-health__row">
                        <span class="chm-health__time">{{ shortTime(log.createdAt) }}</span>
                        <span class="chm-acc__health" :class="'is-' + healthKey(log.state)">{{ healthLabel(log.state) || log.state }}</span>
                        <span class="chm-health__latency">{{ typeof log.latencyMs === 'number' && log.latencyMs >= 0 ? log.latencyMs + 'ms' : '—' }}</span>
                        <span v-if="log.httpStatus" class="chm-health__http">HTTP {{ log.httpStatus }}</span>
                        <span v-if="log.error" class="chm-health__error" :title="log.error">{{ log.error }}</span>
                      </li>
                    </ul>
                  </div>
                  </template>
                </div>
                </div>
              </div>
          </template>
        </ReTabs>
      </section>

      <!-- 选中渠道消失的兜底（列表刷新间隙） -->
      <section v-else class="chm-panel">
        <div class="chm-card__empty">正在加载渠道详情…</div>
      </section>
    </div>

    <!--
      绑定账号对话框：ReDialog（koi 平台壳），所有渠道统一。
      结构（2026-11 重构）：
        - #header：渠道身份（图标 + 名称 + 登录方式），不放计时器
        - 状态行：一句话说明「正在等什么 / 该做什么」，等待时右侧给秒数
        - 内容区：按登录方式只呈现用户当下要做的那一步
            设备码：授权码 + 复制 + 打开授权页
            扫码：二维码
            浏览器授权：打开授权页 + 链接兜底
            API key：带标签与说明的输入框 + 完成绑定
        - #footer：取消 / 重新发起
      拿到凭据（SSE done）自动关闭；用户在弹窗里不做任何账号粘贴（Loomy 微信扫码同其它渠道）。
    -->
    <ReDialog
      v-model="bindDialogVisible"
      width="520px"
      append-to-body
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      destroy-on-close
      class="chm-bind-dialog"
      @closed="closeBindDialog"
    >
      <!-- 头部：只留渠道身份与登录方式，不放计时器 / 仪表 -->
      <template #header>
        <div class="chm-bind__head">
          <span class="chm-bind__logo"
                :class="{ 'is-ico': !!brandOf(bindChannel).icon }"
                :style="brandOf(bindChannel).icon ? undefined : { background: brandOf(bindChannel).color }">
            <img v-if="brandOf(bindChannel).icon" :src="brandOf(bindChannel).icon" :alt="bindChannel" />
            <b v-else>{{ brandOf(bindChannel).glyph }}</b>
          </span>
          <div class="chm-bind__headtext">
            <b>{{ bindChannelLabel }}</b>
            <span>{{ brandOf(bindChannel).method || '账号绑定' }} · 绑定新账号</span>
          </div>
        </div>
      </template>

      <div class="chm-bind">
        <!-- 一句话状态：现在在做什么 / 该做什么，右侧只有安静的等待秒数 -->
        <div class="chm-bind__state" :class="'is-' + bindPhase">
          <span class="chm-bind__state-icon" aria-hidden="true" />
          <span class="chm-bind__state-text">{{ bindStatusText }}</span>
          <span v-if="bindPhase === 'waiting'" class="chm-bind__elapsed">已等待 {{ bindElapsed }}s</span>
          <span v-if="bindPhase === 'waiting' && bindExpiresLabel" class="chm-bind__expires"
                :class="{ 'is-expired': bindExpired }">{{ bindExpiresLabel }}</span>
        </div>

        <!-- 设备码：先给码，再给授权页入口 -->
        <section v-if="bindUserCode()" class="chm-bind__card">
          <p class="chm-bind__card-title">把授权码填到授权页</p>
          <div class="chm-bind__code-row">
            <b class="chm-bind__code-value">{{ bindUserCode() }}</b>
            <ReButton size="small" @click="copyBindCode()">复制</ReButton>
          </div>
          <p class="chm-bind__help">在授权页粘贴这串码并确认，完成后这里会自动关闭。</p>
        </section>

        <!-- 扫码 -->
        <section v-if="isQrBind() && qrImages[bindChannel]" class="chm-bind__card is-center">
          <img class="chm-bind__qr" :src="qrImages[bindChannel]" alt="登录二维码" />
          <p class="chm-bind__help">用微信「扫一扫」，在手机上确认授权。</p>
        </section>

        <!-- 授权页入口（设备码 / 浏览器授权） -->
        <section v-if="handleVerifyUrl(bindState[bindChannel]?.handle ?? {}) && !isQrBind() && !isApiKeyBind()"
                 class="chm-bind__cta">
          <ReButton type="primary" class="chm-bind__wide"
                     @click="openAuthWindow(handleVerifyUrl(bindState[bindChannel]?.handle ?? {}))">
            打开授权页
          </ReButton>
          <a class="chm-bind__link"
             :href="handleVerifyUrl(bindState[bindChannel]?.handle ?? {})"
             target="_blank" rel="noopener noreferrer">没有自动打开？点此进入</a>
        </section>

        <!-- 密钥 -->
        <section v-if="isApiKeyBind()" class="chm-bind__fields">
          <!-- 后端 describe 的实际形态：拿不到就整行不显示，不用输入框里的值代替 -->
          <p v-if="bindChannel === 'magpie' && gatewayDescribeLine" class="chm-bind__help">
            {{ gatewayDescribeLine }}
          </p>
          <template v-if="bindChannel === 'magpie'">
            <label class="chm-bind__field">
              <span>网关地址</span>
              <el-input :model-value="bindState[bindChannel]?.input?.baseUrl ?? ''"
                        @input="onBaseUrlInput"
                        placeholder="http://127.0.0.1:3425" />
              <em>对话、模型与配额走这里；也可以整条粘贴 magpie 的启动链接。</em>
            </label>
            <!-- 本机：Key 由后端从配置目录现读，只需要告诉它目录在哪 -->
            <label v-if="magpieFormMode === 'local'" class="chm-bind__field">
              <span>magpie 配置目录</span>
              <el-input :model-value="bindState[bindChannel]?.input?.configDir ?? ''"
                        @input="onConfigDirInput"
                        :placeholder="gatewayConfigDir || '%USERPROFILE%\\.config\\magpie'" />
              <em>本地会自动从该目录读取当前页面 Key 与网关 Key（web-page.json / settings.json）。</em>
            </label>
            <!-- 本机网卡的局域网地址：给手机 / 另一台电脑用，后端枚举得到，远程时为空 -->
            <p v-if="bindChannel === 'magpie' && magpieFormMode === 'local' && gatewayLanUrls.length"
               class="chm-bind__help">
              给别的设备用：{{ gatewayLanUrls.join('、') }}（magpie web 需绑 0.0.0.0:3430 并固定 MAGPIE_WEB_KEY）
            </p>
            <!-- 远程：两把 Key 都在远端，只能手填 -->
            <label v-else class="chm-bind__field">
              <span>页面 Key</span>
              <el-input :model-value="bindState[bindChannel]?.input?.pageKey ?? ''"
                        @input="onPageKeyInput"
                        placeholder="启动链接里的 k=…" />
            </label>
          </template>
          <label v-if="bindChannel !== 'magpie' || magpieFormMode === 'remote'" class="chm-bind__field">
            <span>{{ bindChannel === 'magpie' ? '网关 Key' : 'API Key' }}</span>
            <el-input :model-value="bindState[bindChannel]?.input?.apiKey ?? ''"
                      type="password"
                      show-password
                      @input="onApiKeyInput"
                      :placeholder="bindChannel === 'magpie'
                        ? '未开启鉴权可留空'
                        : '粘贴密钥；匿名通道填 public'" />
          </label>
          <p v-if="bindChannel === 'magpie' && magpieFormMode === 'remote'" class="chm-bind__help">
            远程只走 HTTP，需要这两把 Key：网关 Key 用于数据面，页面 Key 用于管理面。
          </p>
          <ReButton type="primary" class="chm-bind__wide" @click="submitBindInput()">完成绑定</ReButton>
        </section>

        <!-- 回调没自动收到时的兜底 -->
        <section v-if="bindState[bindChannel]?.handle?.callbackListening === false" class="chm-bind__card">
          <p class="chm-bind__card-title">授权后没有自动完成？</p>
          <p class="chm-bind__help">把浏览器地址栏里的完整回调地址粘贴到这里。</p>
          <div class="chm-bind__row">
            <el-input :model-value="bindState[bindChannel]?.handle?.callbackUrl ?? ''"
                      @input="onCallbackUrlInput"
                      placeholder="http://127.0.0.1:…/authorize?…" />
            <ReButton @click="submitBindInput()">提交</ReButton>
          </div>
        </section>
      </div>

      <template #footer>
        <ReButton text @click="closeBindDialog()">取消</ReButton>
        <ReButton :disabled="bindPhase === 'starting'" @click="restartBind()">重新发起</ReButton>
      </template>
    </ReDialog>

    <!-- 添加渠道账号：与 Cookie 池 / AppKey 同款 ReDialog 表单 -->
    <ChannelAccountDialog
      v-model="accountDialogVisible"
      :channel-key="activeChannel"
      :channel-name="activeSummary()?.displayName"
      @saved="loadAccounts()"
    />

    <!--
      新增账号（Magpie 托管渠道）：登录会话由网关持有，这里只展示授权地址并轮询状态。
      授权页在浏览器里打开，不跳转到网关管理页。
    -->
    <MagpieAccountBindDialog
      v-model="magpieBindVisible"
      :channel="activeChannel"
      :channel-name="activeSummary()?.displayName"
      :gateway-channel="gatewayChannel?.channel ?? ''"
      :connection-id="gatewayConnectionId"
      :providers="activeMagpieProviders"
      @bound="onMagpieBound"
      @manage-upstream="onMagpieManageUpstream"
    />

    <!--
      网关设置：地址 / 页面 Key 是全部托管渠道共用的基础配置。
      唯一入口是左栏「网关」组头右侧的齿轮；新电脑上还没装网关时，弹窗里也能直接去下载页。
    -->
    <MagpieGatewaySettingsDialog
      v-model="gatewaySettingsVisible"
      :gateway-channel="gatewayChannel?.channel ?? ''"
      :connection-id="gatewayConnectionId"
      @saved="onGatewaySettingsSaved"
    />
  </div>
</template>

<style scoped>
.chm {
  display: flex;
  flex-direction: column;
  gap: 16px;
  /* 撑满宿主：monitor 路由宿主给确定高度（与账号资产页同款 height:100%+min-height:0）；
     AI 设置页把它放进 ScrollContainer（内容滚动、contentElement 高度 auto），
     height:100% 会退化成内容高度，不破坏原有滚动语义。box-sizing 让 padding 不溢出 100%。 */
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  /* 页头已移除，顶部不再需要留白 */
  padding: 0 0 8px;
}
.chm-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 14px;
  border-radius: 6px;
  border: 1px solid var(--el-border-color, #dcdfe6);
  background: var(--el-fill-color-blank, #fff);
  color: var(--el-text-color-regular, #606266);
  font-size: 13px;
  cursor: pointer;
  transition: all .15s ease;
}
.chm-btn:hover {
  border-color: var(--el-color-primary-light-5, #a0cfff);
  color: var(--el-color-primary, #409eff);
}
.chm-btn--primary {
  border-color: var(--el-color-primary, #409eff);
  background: var(--el-color-primary, #409eff);
  color: #fff;
}
.chm-btn--primary:hover {
  background: var(--el-color-primary-light-3, #79bbff);
}
.chm-btn--primary:disabled {
  opacity: .55;
  cursor: not-allowed;
}
/* ============ 方案 A · 运维甲板（OPS·DECK） ============ */
.chm-deck {
  display: flex;
  /* 两栏之间只留分栏手柄本身，不再额外加缝（原来 8px + 手柄 = 12px 空档） */
  gap: 0;
  align-items: stretch;
  /* 吃掉 .chm 除页头外的全部剩余高度：左右两栏等高，右栏内部自己滚动 */
  flex: 1;
  min-height: 0;
}

/* 分栏手柄：常显一条 4px 圆角竖条 + 中间三点握把，hover / 拖拽加深 */
.chm-deck__split {
  flex: none;
  align-self: stretch;
  width: 11px;
  margin: 0 -1px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: col-resize;
  touch-action: none;
  outline: none;
}
.chm-deck__split::before {
  content: '';
  width: 4px;
  height: 44px;
  border-radius: 999px;
  background: var(--border-default, #e2e9f3);
  box-shadow: 0 0 0 1px var(--bg-container, #fff);
  transition: background-color .15s ease, height .15s ease;
}
.chm-deck__split::after {
  content: '';
  position: absolute;
  width: 2px;
  height: 22px;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  background-image: radial-gradient(circle, var(--text-tertiary, #94a3b8) 1px, transparent 1.2px);
  background-size: 2px 6px;
  background-repeat: repeat-y;
  pointer-events: none;
}
.chm-deck__split:hover::before,
.chm-deck__split:focus-visible::before,
.chm-deck__split:active::before {
  background: var(--brand-500, #3b82f6);
  height: 72px;
}
.chm-deck__split:hover::after,
.chm-deck__split:active::after {
  background-image: radial-gradient(circle, #fff 1px, transparent 1.2px);
}

/* ---- 左：渠道索引 ---- */
.chm-rail {
  flex: none;
  /* 宽度由 railWidth 内联控制（可拖拽，存本地偏好）；这里只留兜底值 */
  width: 280px;
  min-width: 200px;
  max-width: 560px;
  border: 1px solid var(--border-default, #e2e9f3);
  border-radius: 12px;
  background: var(--bg-container, #fff);
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* 高度由 .chm-deck 的 stretch 决定（撑满）；滚动交给 .chm-rail__list，
     这样底部的网关入口能常驻，不被长渠道列表顶出视口 */
  min-height: 0;
  overflow: hidden;
}
.chm-rail__head {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 8px 8px;
  font-size: 12px;
  font-weight: 700;
  color: var(--text-secondary, #475569);
  letter-spacing: .04em;
}
.chm-rail__head-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.chm-rail__head b {
  color: var(--text-tertiary, #94a3b8);
  font-variant-numeric: tabular-nums;
}
/* 渠道行滚动区：撑满标题与底部网关入口之间的空间 */
.chm-rail__list {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
  /* 滚动条占位不挤压行宽，避免文字抖动 */
  margin-right: -2px;
  padding-right: 2px;
}
/* 来源分组：组头（折叠 / 展开）与齿轮（仅网关组）并排，各管一件事，不抢同一个点击 */
.chm-rail__group {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.chm-rail__group + .chm-rail__group {
  margin-top: 6px;
}
.chm-rail__group-bar {
  display: flex;
  align-items: center;
  gap: 2px;
}
.chm-rail__group-head {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 6px 8px 2px;
  border: 0;
  background: transparent;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .04em;
  color: var(--text-tertiary, #94a3b8);
  text-align: left;
  /* 组头只折叠 / 展开本组：配置网关走右侧齿轮 */
  cursor: pointer;
  border-radius: 6px;
  transition: color .15s ease, background-color .15s ease;
}
.chm-rail__group-head:hover {
  color: var(--brand-600, #2563eb);
  background: var(--bg-hover, #f1f5fb);
}
.chm-rail__group-head b {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/*
 * 网关组头的「本机配置」角标：标出这条网关的配置目录就在本机。
 * 配色沿用行内「托管」角标的青色系，但更淡——它是来源说明，不是状态。
 */
.chm-rail__group-src {
  flex: none;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  font-weight: 500;
  letter-spacing: 0.04em;
  color: var(--status-success, #0f766e);
  background: color-mix(in srgb, var(--status-success, #0ea5a4) 13%, transparent);
}
/* 折叠后的组头：只留一行标题，颜色压暗表示「整组收起来了」 */
.chm-rail__group-head.is-collapsed {
  padding-bottom: 6px;
  color: var(--text-tertiary, #94a3b8);
}
/* 网关组独有的齿轮：整个组头唯一会弹配置的地方 */
.chm-rail__group-gear {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  font-size: 12px;
  color: var(--text-tertiary, #94a3b8);
  cursor: pointer;
  transition: color .15s ease, background-color .15s ease;
}
.chm-rail__group-gear:hover {
  color: var(--brand-600, #2563eb);
  background: var(--bg-hover, #f1f5fb);
}
.chm-rail__group-gear:focus-visible {
  outline: 2px solid var(--brand-600, #2563eb);
  outline-offset: 1px;
}
.chm-rail__group-fold {
  margin-left: auto;
  font-size: 11px;
  color: inherit;
}
/* 网关组为空时的落点：一条虚线提示，点它就是配置网关 */
.chm-rail__group-empty {
  margin: 2px 8px 0;
  padding: 10px 8px;
  border: 1px dashed var(--border-strong, #d3dceb);
  border-radius: 8px;
  background: transparent;
  font-size: 12px;
  color: var(--text-tertiary, #94a3b8);
  cursor: pointer;
  text-align: center;
  transition: border-color .15s ease, color .15s ease;
}
.chm-rail__group-empty:hover {
  border-color: var(--brand-600, #2563eb);
  color: var(--brand-600, #2563eb);
}
/* 非管理员看到的是静态提示，不是按钮：不要给出按不下去的视觉暗示 */
.chm-rail__group-empty.is-static {
  cursor: default;
}
.chm-rail__group-empty.is-static:hover {
  border-color: var(--border-strong, #d3dceb);
  color: var(--text-tertiary, #94a3b8);
}
/* 数据没读到：用警示色与实线，让人一眼看出这是「异常」而不是「空」 */
.chm-rail__group-empty.is-error {
  border-style: solid;
  border-color: color-mix(in srgb, var(--el-color-warning, #e6a23c) 55%, transparent);
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 12%, transparent);
  color: #b45309;
}
.chm-rail__group-empty.is-error:hover {
  border-color: var(--el-color-warning, #e6a23c);
  color: #b45309;
}
/* 刷新按钮已换成 ReButton square（24px），这里只留标题行与计数样式 */
.chm-rail__head-right .rs-btn {
  flex: none;
}
.chm-rail__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  text-align: left;
  color: var(--text-primary, #0f172a);
  transition: background-color .15s ease;
}
.chm-rail__item:hover {
  background: var(--bg-hover, #f1f5fb);
}
.chm-rail__item.is-active {
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 10%, transparent);
  font-weight: 600;
}
/* 拖拽排序：手柄在 hover 时显形，落点用顶部亮线提示 */
.chm-rail__grip {
  flex: none;
  width: 8px;
  opacity: 0;
  font-size: 11px;
  line-height: 1;
  color: var(--text-tertiary, #94a3b8);
  transition: opacity .12s ease;
}
.chm-rail__item:hover .chm-rail__grip {
  opacity: 1;
}
.chm-rail__item[draggable='true'] {
  cursor: grab;
}
.chm-rail__item.is-dragging {
  opacity: .45;
}
.chm-rail__item.is-drop-target {
  box-shadow: inset 0 2px 0 0 var(--brand-500, #3b82f6);
}
/* Magpie 托管分组：把已托管的 N 个渠道收敛成一行，展开才是子项 */
.chm-rail__item--group {
  color: var(--text-secondary, #475569);
}
.chm-rail__item--group.is-open {
  background: var(--bg-hover, #f1f5fb);
}
.chm-rail__logo.is-group {
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 14%, transparent);
}
.chm-rail__logo.is-group b {
  color: var(--brand-500, #3b82f6);
}
.chm-rail__chev {
  flex: none;
  width: 12px;
  text-align: center;
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
}
/* 托管行与普通渠道同版式；插件分组仍缩进一档表示归属 */
.chm-rail__item.is-plugin {
  padding-left: 18px;
}
.chm-rail__logo {
  flex: none;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  overflow: hidden;
}
.chm-rail__logo.is-ico {
  background: #fff;
  border: 1px solid var(--border-subtle, #eef2f8);
}
.chm-rail__logo img {
  width: 16px;
  height: 16px;
  object-fit: contain;
}
.chm-rail__logo b {
  color: #fff;
  font-size: 11px;
}
.chm-rail__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 渠道种类角标（AI / SMS / EMAIL） */
.chm-rail__kind {
  flex: none;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--text-secondary, #64748b);
  background: var(--fill-quaternary, #f1f5f9);
  letter-spacing: 0.04em;
}
/*
 * 来源角标配色：区分「这条渠道的能力由谁实现」，不表达状态（状态在右侧圆点）。
 * 托管=青（网关）、账号=中性灰、对话=绿、出图=紫、视频=橙、3D=蓝、未绑定=描边灰（状态）。
 */
.chm-rail__kind.is-src-gateway,
.chm-panel__chip.is-src-gateway {
  color: #0f766e;
  background: color-mix(in srgb, #0ea5a4 13%, transparent);
}
/* 网关可接管但还没接入：用警示色，点开就是去加一条上游 */
.chm-rail__kind.is-src-pending,
.chm-panel__chip.is-src-pending {
  color: #b45309;
  background: color-mix(in srgb, #f59e0b 16%, transparent);
}
.chm-rail__kind.is-src-local,
.chm-panel__chip.is-src-local {
  color: var(--text-secondary, #475569);
  background: var(--fill-quaternary, #f1f5f9);
}
.chm-rail__kind.is-src-chat,
.chm-panel__chip.is-src-chat {
  color: #15803d;
  background: color-mix(in srgb, #22c55e 14%, transparent);
}
.chm-rail__kind.is-src-image,
.chm-panel__chip.is-src-image {
  color: #6d28d9;
  background: color-mix(in srgb, #8b5cf6 13%, transparent);
}
.chm-rail__kind.is-src-video,
.chm-panel__chip.is-src-video {
  color: #c2410c;
  background: color-mix(in srgb, #f97316 13%, transparent);
}
.chm-rail__kind.is-src-model3d,
.chm-panel__chip.is-src-model3d {
  color: #1d4ed8;
  background: color-mix(in srgb, #3b82f6 12%, transparent);
}
.chm-rail__kind.is-src-none,
.chm-panel__chip.is-src-none {
  color: var(--text-tertiary, #94a3b8);
  background: transparent;
  box-shadow: inset 0 0 0 1px var(--border-default, #e2e9f3);
}
.chm-rail__dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-tertiary, #94a3b8);
}
.chm-rail__dot.is-online {
  background: #22c55e;
}
.chm-rail__dot.is-stale {
  background: #f59e0b;
}
.chm-rail__dot.is-none {
  background: #cbd5e1;
}
/* 插件分组：与「托管」同形，但用青色图标区分「社区插件」语义 */
.chm-rail__logo.is-group.is-plugin {
  background: color-mix(in srgb, #0ea5a4 15%, transparent);
}
.chm-rail__logo.is-group.is-plugin b {
  color: #0d9488;
}
/* 行内小标：目前只给「明确免费」的插件（如 OpenCode Zen Free） */
.chm-rail__chip {
  flex: none;
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--text-secondary, #64748b);
  background: var(--fill-quaternary, #f1f5f9);
}
.chm-rail__chip.is-free {
  color: #0f766e;
  background: color-mix(in srgb, #14b8a6 16%, transparent);
}
.chm-rail__item.is-add-account .chm-rail__grip {
  opacity: 1;
  width: 10px;
}
/* 底部常驻入口组：与上面的渠道列表用一条分隔线隔开 */
.chm-rail__foot {
  flex: none;
  margin-top: 6px;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle, #eef2f8);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.chm-rail__item--util {
  color: var(--text-secondary, #475569);
}
.chm-rail__item--util .chm-rail__grip {
  opacity: 1;
  width: 10px;
}
.chm-rail__logo.is-add {
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 12%, transparent);
  color: var(--brand-500, #3b82f6);
  font-size: 15px;
}
/* 插件过滤：44 行不靠滚动找 */
.chm-rail__filter {
  padding: 2px 8px 6px 18px;
}
.chm-rail__filter input {
  width: 100%;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--border-default, #e2e9f3);
  border-radius: 6px;
  background: var(--bg-container, #fff);
  color: var(--text-primary, #0f172a);
  font-size: 12px;
  outline: none;
}
.chm-rail__filter input:focus {
  border-color: var(--brand-500, #3b82f6);
}
.chm-rail__empty {
  margin: 0;
  padding: 6px 12px 8px 18px;
  font-size: 11.5px;
  color: var(--text-tertiary, #94a3b8);
}

/* ---- 右：选中渠道详情 ---- */
.chm-panel {
  flex: 1;
  min-width: 0;
  min-height: 0;
  border: 1px solid var(--border-default, #e2e9f3);
  border-radius: 12px;
  background: var(--bg-container, #fff);
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  /* 详情区吃满高度，内容超出时面板内部滚动，表头/KPI 不随整页滚动丢失 */
  overflow-y: auto;
}
.chm-panel__head {
  display: flex;
  align-items: center;
  gap: 12px;
  /* 网关渠道头上有 5 枚额度胶囊 + 若干能力标签：允许换行，
     否则 flex 会把标题挤成一条竖排文字（额度胶囊本身是 nowrap 的）。 */
  flex-wrap: wrap;
}
.chm-panel__logo {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 20px;
  font-weight: 800;
  overflow: hidden;
}
.chm-panel__logo.is-ico {
  background: #fff;
  border: 1px solid var(--border-subtle, #eef2f8);
}
.chm-panel__logo img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.chm-panel__logo b {
  color: #fff;
  font-size: 18px;
}
.chm-panel__title {
  /* 标题给一个基准宽度：额度胶囊很多时优先让它换到下一行，而不是缩到几像素 */
  flex: 1 1 260px;
  min-width: 0;
}
.chm-panel__title h3 {
  margin: 0 0 2px;
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary, #0f172a);
}
.chm-panel__title > span {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary, #475569);
  flex-wrap: wrap;
}
.chm-panel__title i {
  font-style: normal;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--text-secondary, #475569);
  background: var(--bg-fill, #f1f5fb);
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
}
.chm-panel__chip {
  display: inline-block;
  padding: 1px 6px;
  font-size: 11px;
  font-weight: 500;
  border-radius: 4px;
  background: color-mix(in srgb, var(--el-color-success, #67c23a) 14%, transparent);
  color: var(--el-color-success, #67c23a);
}
/* 能力标签：积分（琥珀）/ 任务（靛蓝），与「可签到」的绿色区分开 */
.chm-panel__chip.is-credit {
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 16%, transparent);
  color: var(--el-color-warning, #b88230);
}
.chm-panel__chip.is-task {
  background: color-mix(in srgb, var(--el-color-primary, #409eff) 16%, transparent);
  color: var(--el-color-primary, #337ecc);
}
/* 免费渠道徽标：免登录 / 免费授权，用青绿与「可出图 / 可签到」的默认绿区分 */
.chm-panel__chip.is-free {
  background: color-mix(in srgb, #14b8a6 16%, transparent);
  color: #0f9d8f;
}
/* 渠道级健康徽标：取全部账号里最差的探针状态，配色与账号卡健康徽标一致 */
.chm-panel__chip.is-health-online {
  background: color-mix(in srgb, var(--el-color-success, #67c23a) 14%, transparent);
  color: var(--el-color-success, #67c23a);
}
.chm-panel__chip.is-health-warning {
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 16%, transparent);
  color: var(--el-color-warning, #e6a23c);
}
.chm-panel__chip.is-health-ratelimited {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 10%, transparent);
  color: var(--el-color-danger, #f56c6c);
}
.chm-panel__chip.is-health-down {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 16%, transparent);
  color: var(--el-color-danger, #f56c6c);
  font-weight: 600;
}
.chm-panel__chip.is-health-unknown {
  background: color-mix(in srgb, var(--el-text-color-secondary, #909399) 14%, transparent);
  color: var(--el-text-color-secondary, #909399);
}

/* ===== 详情页签（ReTabs 容器） ===== */
.chm-panel__tabs {
  flex: 1 1 auto;
  min-height: 0;
}
.chm-panel__tabbody {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  overflow-y: auto;
  padding-top: 10px;
}

/* ===== 积分 ===== */
.chm-credit,
.chm-tasks {
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 10px;
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.chm-credit__head,
.chm-tasks__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.chm-credit__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #1e293b);
}
.chm-credit__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.chm-credit__value {
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary, #1e293b);
}
.chm-credit__bar {
  position: relative;
  height: 6px;
  border-radius: 3px;
  background: var(--el-fill-color, #f0f2f5);
  overflow: hidden;
}
.chm-credit__bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--el-color-primary, #409eff);
  transition: width 0.25s ease;
}
.chm-credit__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: var(--text-secondary, #64748b);
}
.chm-credit__meta .is-warn {
  color: var(--el-color-danger, #f56c6c);
}
.chm-credit__pkgs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.chm-credit__pkgval {
  font-variant-numeric: tabular-nums;
}
.chm-credit__warn {
  margin: 0;
  font-size: 11px;
  line-height: 1.6;
  color: var(--el-color-warning, #e6a23c);
}

/* ===== 任务 ===== */
.chm-tasks__list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.chm-task {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 8px;
  background: var(--el-fill-color-lighter, #fafbfc);
}
.chm-task.is-done {
  opacity: 0.62;
}
.chm-task__main {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.chm-task__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #1e293b);
}
.chm-task__desc {
  font-size: 11px;
  color: var(--text-secondary, #64748b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chm-task__progress {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  width: 120px;
}
.chm-task__progress .chm-credit__bar {
  flex: 1 1 auto;
}
.chm-task__count {
  flex: none;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary, #64748b);
}
.chm-task__ops {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
}
.chm-task__badge {
  padding: 1px 6px;
  font-size: 11px;
  font-weight: 600;
  border-radius: 4px;
  background: color-mix(in srgb, var(--el-color-primary, #409eff) 14%, transparent);
  color: var(--el-color-primary, #337ecc);
}
.chm-task__badge.is-done {
  background: color-mix(in srgb, var(--el-color-success, #67c23a) 14%, transparent);
  color: var(--el-color-success, #529b2e);
}
.chm-panel__pull.is-primary {
  color: var(--el-color-primary, #409eff);
  border-color: color-mix(in srgb, var(--el-color-primary, #409eff) 40%, transparent);
}
.chm-panel__state {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary, #475569);
  white-space: nowrap;
  flex: none;
}
.chm-panel__state .chm-rail__dot {
  width: 9px;
  height: 9px;
}
/* 顶部额度汇总：单独一行（网关渠道能同时有积分 / 货币 / token / requests 几种单位），
   pills 自己换行，不参与标题行的伸缩，窄屏也不挤压标题 */
.chm-total {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: none;
}
.chm-total__item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle, #eef2f8);
  background: var(--bg-elevated, #f8fafc);
  font-size: 12px;
  color: var(--text-secondary, #475569);
  white-space: nowrap;
}
.chm-total__label {
  color: var(--text-tertiary, #94a3b8);
}
.chm-total__value {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary, #1e293b);
}
.chm-total__bar {
  position: relative;
  width: 64px;
  height: 5px;
  border-radius: 3px;
  background: var(--el-fill-color, #f0f2f5);
  overflow: hidden;
}
.chm-total__bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--el-color-primary, #409eff);
  transition: width 0.25s ease;
}
.chm-total__pct {
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
  font-variant-numeric: tabular-nums;
}
/* 合计口径：这条 pill 由几个账号相加（卡片是单账号，两者不必相等） */
.chm-total__scope {
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
  padding-left: 6px;
  border-left: 1px solid var(--border-subtle, #eef2f8);
}
.chm-panel__switch {
  margin: 0;
  flex: none;
}
/* 官网入口：页头右侧的小胶囊链接，和「已启用」状态、开关同一条水平线 */
.chm-panel__site {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 3px 10px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle, #eef2f8);
  background: var(--bg-elevated, #f8fafc);
  font-size: 12px;
  font-weight: 500;
  color: var(--text-secondary, #475569);
  text-decoration: none;
  transition: color 0.2s ease, border-color 0.2s ease;
}
.chm-panel__site:hover {
  color: var(--el-color-primary, #409eff);
  border-color: color-mix(in srgb, var(--el-color-primary, #409eff) 40%, transparent);
}
.chm-panel__site .el-icon {
  font-size: 13px;
}

/* ---- KPI 行 ---- */
.chm-kpis {
  display: flex;
  gap: 10px;
}
.chm-kpi {
  flex: 1;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 10px;
  padding: 8px 12px;
  background: var(--bg-elevated, #f8fafc);
}
.chm-kpi b {
  display: block;
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary, #0f172a);
  font-variant-numeric: tabular-nums;
  line-height: 1.2;
}
.chm-kpi b.is-warn {
  color: var(--el-color-warning, #e6a23c);
}
.chm-kpi span {
  font-size: 12px;
  color: var(--text-secondary, #475569);
}

/* ---- 账号 / 模型区块 ---- */
.chm-panel__block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  /*
   * 账号卡网格按「区块自己的宽度」而不是视口切列。
   * 左栏可折叠、页面还能被宿主内嵌，视口宽 ≠ 卡片可用宽；
   * 以前用 @media (max-width:1100px) 判列，1280 视口下仍给两列 353px 的卡，
   * 读数、百分比徽章、三个图标钮全挤成一团。
   */
  container-type: inline-size;
}
.chm-panel__sect-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-regular, #475569);
  letter-spacing: .04em;
}
.chm-panel__sect-title i {
  font-style: normal;
  font-weight: 500;
  color: var(--text-tertiary, #94a3b8);
}
.chm-panel__sect-title .el-icon {
  color: var(--text-tertiary, #94a3b8);
}
/* 全局设置行：页级开关（自动签到），与当前选中渠道无关，
   排在「渠道索引」标题与渠道列表之间 */
.chm-rail__global {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0 8px 6px;
  padding: 5px 8px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 8px;
  background: var(--bg-elevated, #f8fafc);
  font-size: 12px;
  color: var(--text-secondary, #475569);
  cursor: help;
}
.chm-rail__global-label {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.chm-rail__global-label em {
  font-style: normal;
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
}
.chm-panel__pull {
  margin-left: auto;
  border: 1px solid var(--border-default, #e2e9f3);
  background: var(--bg-container, #fff);
  color: var(--text-regular, #475569);
  border-radius: 6px;
  padding: 3px 10px;
  font-size: 12px;
  cursor: pointer;
}
.chm-panel__pull:hover {
  border-color: var(--brand-400, #60a5fa);
  color: var(--brand-600, #2563eb);
}
.chm-panel__pull:disabled {
  opacity: .55;
  cursor: not-allowed;
}

.chm-card__empty {
  font-size: 12px;
  color: var(--text-tertiary, #94a3b8);
  padding: 8px;
  border: 1px dashed var(--border-default, #d3dceb);
  border-radius: 8px;
  text-align: center;
}
/*
 * 账号区一行两列：账号/连接是「看一眼状态」的密集信息，一行一个会被拉成整屏
 * 一张卡；三列又把「设为主账号 / 刷新 / 删除」那排按钮挤到换行，所以最多两列。
 * 列数按区块自身宽度回收（见 .chm-panel__block 的 container-type）：
 * 两张卡各留得下 400px 以上才并排，否则退回一列 —— 否则「读数 / 剩余% / 图标钮」
 * 三样会挤成两行，右边那张卡还常常出现一整行只有按钮。
 */
.chm-accs {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 8px;
}
@container (min-width: 860px) {
  .chm-accs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
/* 空态/说明行横跨整行，不被挤进第一列 */
.chm-accs > .chm-card__empty {
  grid-column: 1 / -1;
}
/* 文生图渠道的试出图面板：提示词 + 一行参数 + 结果网格 */
.chm-img__tip {
  margin-left: 6px;
  font-size: 12px;
  font-weight: 400;
  color: var(--text-tertiary, #94a3b8);
}
.chm-img__field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 10px;
}
.chm-img__label {
  font-size: 12px;
  color: var(--text-secondary, #475569);
}
.chm-img__row {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 12px;
}
.chm-img__row .chm-img__field {
  margin-top: 10px;
}
.chm-img__field.is-inline {
  flex: none;
  width: 150px;
}
.chm-img__field.is-grow {
  flex: 1 1 240px;
  min-width: 200px;
  width: auto;
}
.chm-img__select {
  width: 100%;
}
.chm-img__run {
  margin-bottom: 1px;
}
.chm-img__error {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-color-danger, #dc2626);
  word-break: break-word;
}
.chm-img__grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 12px;
}
.chm-img__shot {
  display: block;
  width: 180px;
  height: 180px;
  border-radius: 8px;
  overflow: hidden;
  border: 1px solid var(--border-default, #e2e9f3);
  background: var(--fill-quaternary, #f8fafc);
}
.chm-img__shot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
/* 对话渠道的试对话面板：回答块与出图结果网格同层级 */
.chm-chatprobe__answer {
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 8px;
  background: var(--fill-quaternary, #f8fafc);
}
.chm-chatprobe__meta {
  font-size: 11.5px;
  color: var(--text-tertiary, #94a3b8);
}
.chm-chatprobe__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.chm-chatprobe__ops {
  display: inline-flex;
  gap: 6px;
}
.chm-chatprobe__answer p {
  margin: 4px 0 0;
  font-size: 13px;
  line-height: 1.7;
  color: var(--text-primary, #0f172a);
  white-space: pre-wrap;
  word-break: break-word;
}
/* 快速验证 chips：轻量圆角按钮排，点一下把预设提示词填进输入框 */
.chm-chatprobe__presets {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}
.chm-chatprobe__chip {
  border: 1px solid var(--border-default, #e2e9f3);
  background: var(--bg-container, #fff);
  color: var(--text-regular, #475569);
  border-radius: 999px;
  padding: 2px 10px;
  font-size: 12px;
  line-height: 1.6;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s;
}
.chm-chatprobe__chip:hover {
  border-color: var(--el-color-primary, #409eff);
  color: var(--el-color-primary, #409eff);
}
/* 高级参数：默认收起的一小块，展开后只多一个系统提示词输入 */
.chm-chatprobe__advanced {
  margin-bottom: 10px;
}
.chm-chatprobe__advanced .chm-img__field {
  margin-top: 8px;
}
.chm-models {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.chm-models__title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
/* 模型管理工具栏：拉取 + 全选/反选/全不选，同行排列，不再被 margin-left: auto 挤向不太分明的位置 */
.chm-models__toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
}
/* 模型搜索/筛选行：关键字 + 价格分组 + 任务类型，模型多时先缩小范围再勾选 */
.chm-models__filter {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.chm-models__search {
  width: 220px;
  flex: none;
}
.chm-models__segs {
  display: flex;
  align-items: center;
  gap: 4px;
}
.chm-models__task {
  width: 132px;
  flex: none;
}
/* 「刷新全部余额」：挂在「已授权账号」标题行尾，靠右、比标题轻一档 */
.chm-accs__refreshall {
  margin-left: auto;
  padding: 2px 8px;
}
.chm-models__op {
  border: 1px solid var(--border-default, #e2e9f3);
  background: var(--bg-container, #fff);
  color: var(--text-regular, #475569);
  border-radius: 6px;
  padding: 3px 10px;
  font-size: 12px;
  cursor: pointer;
  transition: border-color .15s, color .15s;
}
.chm-models__op:hover:not(:disabled) {
  border-color: var(--brand-400, #60a5fa);
  color: var(--brand-600, #2563eb);
}
.chm-models__op:disabled {
  opacity: .55;
  cursor: not-allowed;
}
/* 内置模型说明：免登录 / 文生图渠道只读，不提供拉取与开关 */
.chm-models__hint {
  margin: 0 0 2px;
  font-size: 12px;
  color: var(--text-tertiary, #94a3b8);
}
/* 「还有 N 个模型未显示」：卡片网格下面的一条，占满整行、居中，不挤成第 N+1 张卡 */
.chm-models__more {
  display: block;
  width: 100%;
  margin-top: 8px;
  padding: 6px 10px;
  text-align: center;
  color: var(--text-secondary, #64748b);
}
/* 模型卡片网格：与「模型管理」页同一套信息密度（名称 / 标签 / 启用开关） */
.chm-model-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(232px, 1fr));
  align-items: start;
  gap: 10px;
}
.chm-model-cards > .chm-card__empty {
  grid-column: 1 / -1;
}
.chm-mcard {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 12px 10px;
  border: 1px solid var(--border-default, #e2e9f3);
  border-radius: 10px;
  background: var(--bg-container, #fff);
  overflow: hidden;
  transition: border-color .18s ease, box-shadow .18s ease, background-color .18s ease;
}
/* 顶部色带作为身份标记：启用为主色，停用降为灰阶 */
.chm-mcard::before {
  content: '';
  position: absolute;
  inset: 0 0 auto 0;
  height: 3px;
  background: linear-gradient(90deg, var(--brand-500, #3b82f6), #6d28d9);
}
.chm-mcard.is-off::before {
  background: linear-gradient(90deg, var(--border-strong, #d3dceb), var(--border-subtle, #eef2f8));
}
.chm-mcard:hover {
  border-color: color-mix(in srgb, var(--brand-500, #3b82f6) 32%, var(--border-default, #e2e9f3));
  box-shadow: 0 4px 12px rgba(15, 23, 42, .06);
}
.chm-mcard.is-off {
  background: color-mix(in srgb, var(--el-fill-color-light, #f5f7fa) 60%, #fff);
}
.chm-mcard__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.chm-mcard__name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #1e293b);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chm-mcard.is-off .chm-mcard__name {
  color: var(--text-secondary, #64748b);
}
.chm-mcard__id {
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chm-mcard__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-height: 18px;
}
.chm-mtag {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 18px;
  background: var(--el-fill-color, #f0f2f5);
  color: var(--text-secondary, #64748b);
  font-variant-numeric: tabular-nums;
}
.chm-mtag.is-free {
  background: color-mix(in srgb, var(--el-color-success, #67c23a) 15%, transparent);
  color: var(--el-color-success, #529b2e);
  font-weight: 600;
}
/* 能力标签：对话 / 图片 / 视频 / 3D 用各自配色，扫一眼就能把两类模型分开 */
.chm-mtag.is-task {
  font-weight: 600;
}
.chm-mtag.is-task-chat {
  background: color-mix(in srgb, var(--el-color-primary, #409eff) 12%, transparent);
  color: var(--el-color-primary, #337ecc);
}
.chm-mtag.is-task-image {
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 16%, transparent);
  color: #b45309;
}
.chm-mtag.is-task-video {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 14%, transparent);
  color: #c0392b;
}
.chm-mtag.is-task-model3d,
.chm-mtag.is-task-vector {
  background: color-mix(in srgb, var(--el-color-info, #909399) 16%, transparent);
  color: #4b5563;
}
.chm-mtag.is-task-audio {
  background: color-mix(in srgb, #8b5cf6 14%, transparent);
  color: #6d28d9;
}
.chm-mtag.is-rate {
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 15%, transparent);
  color: #b45309;
}
.chm-mtag.is-price {
  background: color-mix(in srgb, var(--el-color-primary, #409eff) 12%, transparent);
  color: var(--el-color-primary, #337ecc);
}
.chm-mtag.is-ctx {
  background: color-mix(in srgb, var(--el-fill-color, #f0f2f5) 70%, transparent);
}
.chm-mtag.is-unknown {
  background: transparent;
  border: 1px dashed var(--border-default, #e2e9f3);
  color: var(--text-tertiary, #94a3b8);
}
.chm-mcard__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle, #eef2f8);
}
.chm-mcard__state {
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
}
.chm-mcard:not(.is-off) .chm-mcard__state {
  color: var(--brand-600, #2563eb);
}
/* 工具条：计数 / 分隔 / 主按钮 / 撤销 / 未保存提示 */
.chm-models__count {
  margin-left: 6px;
  font-size: 11px;
  font-weight: 400;
  color: var(--text-tertiary, #94a3b8);
}
.chm-models__sep {
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: var(--border-default, #e2e9f3);
}
.chm-models__op.is-primary {
  border-color: var(--brand-600, #2563eb);
  background: var(--brand-600, #2563eb);
  color: #fff;
}
.chm-models__op.is-primary:hover:not(:disabled) {
  border-color: var(--brand-500, #3b82f6);
  background: var(--brand-500, #3b82f6);
  color: #fff;
}
.chm-models__op.is-primary:disabled {
  border-color: var(--border-default, #e2e9f3);
  background: var(--el-fill-color, #f0f2f5);
  color: var(--text-tertiary, #94a3b8);
  opacity: 1;
}
.chm-models__op.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--text-tertiary, #94a3b8);
}
.chm-models__dirty {
  margin: 0;
  font-size: 11.5px;
  color: var(--el-color-warning, #b45309);
}
.chm-acc {
  /* 卡片：身份头 + 积分条；本身不再是裸行 */
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1 1 auto;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 10px;
  background: var(--bg-container, #fff);
  transition: border-color .15s, box-shadow .15s;
}
.chm-acc:hover {
  border-color: var(--border-default, #e2e9f3);
}
.chm-acc__avatar {
  flex: none;
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 700;
  color: var(--brand-600, #2563eb);
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 12%, transparent);
}
.chm-acc__ident {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.chm-acc__titlerow {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  /* 与右侧 24px 的方形图标钮同高：卡头两行时，状态 tag 和图标钮才对得齐 */
  min-height: 24px;
}
.chm-acc__sub {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
}
.chm-acc__muted {
  color: var(--text-tertiary, #94a3b8);
}
.chm-acc__row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.chm-acc.is-stale {
  border-color: color-mix(in srgb, var(--el-color-warning, #e6a23c) 50%, transparent);
}
/* 主账号行：左侧品牌色描边，一眼能看出缺 label 的接口落在谁身上 */
.chm-acc.is-primary {
  border-color: color-mix(in srgb, var(--brand-500, #3b82f6) 45%, transparent);
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 4%, var(--bg-container, #fff));
}
.chm-acc__label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary, #0f172a);
  font-weight: 500;
}
.chm-acc__state {
  font-size: 11px;
  font-weight: 500;
  padding: 1px 8px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--el-text-color-secondary, #909399) 14%, transparent);
  color: var(--el-text-color-secondary, #909399);
}
.chm-acc__state.is-valid {
  background: color-mix(in srgb, var(--el-color-success, #67c23a) 14%, transparent);
  color: var(--el-color-success, #67c23a);
}
.chm-acc__state.is-stale {
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 14%, transparent);
  color: var(--el-color-warning, #e6a23c);
}
/* 统一账号区：加载失败提示 */
.chm-panel__error {
  margin: 0;
  font-size: 12px;
  color: var(--el-color-danger, #f56c6c);
}
.chm-acc__state.is-unknown {
  background: color-mix(in srgb, var(--el-text-color-secondary, #909399) 14%, transparent);
  color: var(--el-text-color-secondary, #909399);
}
/* 健康探针徽标：AI 侧探针的最近一次结论（只读），淡底配色与状态徽章同方案 */
.chm-acc__health {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 500;
  padding: 1px 8px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--el-text-color-secondary, #909399) 14%, transparent);
  color: var(--el-text-color-secondary, #909399);
}
.chm-acc__health.is-online {
  background: color-mix(in srgb, var(--el-color-success, #67c23a) 14%, transparent);
  color: var(--el-color-success, #67c23a);
}
.chm-acc__health.is-warning {
  background: color-mix(in srgb, var(--el-color-warning, #e6a23c) 16%, transparent);
  color: var(--el-color-warning, #e6a23c);
}
.chm-acc__health.is-ratelimited {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 10%, transparent);
  color: var(--el-color-danger, #f56c6c);
}
.chm-acc__health.is-down {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 16%, transparent);
  color: var(--el-color-danger, #f56c6c);
  font-weight: 600;
}
/* 人工熔断位徽标：只在 OPEN / CLOSED 非默认态出现（AUTO 不渲染），与健康徽标同排 */
.chm-acc__circuit {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 8px;
  border-radius: 99px;
}
.chm-acc__circuit.is-open {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 18%, transparent);
  color: var(--el-color-danger, #f56c6c);
}
.chm-acc__circuit.is-closed {
  background: color-mix(in srgb, var(--el-color-primary, #409eff) 14%, transparent);
  color: var(--el-color-primary, #409eff);
}

/* ===== 健康页签：延迟趋势（手绘 SVG 折线）+ 状态时间线 + 最近探针记录 ===== */
.chm-health {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.chm-health__bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.chm-health__conn {
  width: 220px;
}
.chm-health__wins {
  display: inline-flex;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 6px;
  overflow: hidden;
}
.chm-health__wins.re-button-group {
  gap: 0;
  padding: 0;
  background: transparent;
}
.chm-health__wins :deep(.re-button-group__option) {
  border: 0;
  border-radius: 0;
  background: transparent;
  padding: 4px 12px;
  color: var(--el-text-color-regular, #606266);
  font-size: 12px;
  line-height: 18px;
  box-shadow: none;
}
.chm-health__wins :deep(.re-button-group__option + .re-button-group__option) {
  border-left: 1px solid var(--el-border-color, #dcdfe6);
}
.chm-health__wins :deep(.re-button-group__option.is-active) {
  background: var(--el-color-primary, #409eff);
  color: #fff;
  box-shadow: none;
}
.chm-health__wins :deep(.re-button-group__option:focus-visible) {
  outline: none;
  box-shadow: var(--focus-ring);
}
.chm-health__win {
  border: 0;
  background: transparent;
  padding: 4px 12px;
  font-size: 12px;
  line-height: 18px;
  color: var(--el-text-color-regular, #606266);
  cursor: pointer;
}
.chm-health__win + .chm-health__win {
  border-left: 1px solid var(--el-border-color, #dcdfe6);
}
.chm-health__win.is-on {
  background: var(--el-color-primary, #409eff);
  color: #fff;
}
.chm-health__note {
  margin-left: auto;
  font-size: 11px;
  color: var(--el-text-color-secondary, #909399);
}
/* 健康操作区（仅管理员渲染）：熔断位徽标 + 三档开关 + 全部探活 */
.chm-health__circuit {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 99px;
  background: color-mix(in srgb, var(--el-text-color-secondary, #909399) 14%, transparent);
  color: var(--el-text-color-secondary, #909399);
}
.chm-health__circuit.is-open {
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 18%, transparent);
  color: var(--el-color-danger, #f56c6c);
}
.chm-health__circuit.is-closed {
  background: color-mix(in srgb, var(--el-color-primary, #409eff) 14%, transparent);
  color: var(--el-color-primary, #409eff);
}
.chm-health__circuit-ops {
  display: inline-flex;
  align-items: center;
}
.chm-health__probeall {
  margin-left: 2px;
}
.chm-health__stats {
  display: flex;
  gap: 18px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
}
.chm-health__stats b {
  color: var(--el-text-color-primary, #303133);
  font-variant-numeric: tabular-nums;
}
.chm-health__stats b.is-bad {
  color: var(--el-color-danger, #f56c6c);
}
.chm-health__chart {
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
  padding: 10px 10px 6px;
}
.chm-hchart {
  display: block;
  width: 100%;
  height: auto;
}
.chm-hchart__grid {
  stroke: var(--el-border-color-lighter, #ebeef5);
  stroke-width: 1;
}
.chm-hchart__tick {
  font-size: 10px;
  fill: var(--el-text-color-secondary, #909399);
}
.chm-hchart__line {
  fill: none;
  stroke: var(--el-color-primary, #409eff);
  stroke-width: 1.6;
  stroke-linejoin: round;
  stroke-linecap: round;
}
.chm-hchart__dot.is-online {
  fill: var(--el-color-success, #67c23a);
}
.chm-hchart__dot.is-warning {
  fill: var(--el-color-warning, #e6a23c);
}
.chm-hchart__dot.is-down {
  fill: var(--el-color-danger, #f56c6c);
}
.chm-hchart__dot.is-ratelimited {
  fill: var(--el-color-danger, #f56c6c);
  fill-opacity: 0.7;
}
.chm-hchart__dot.is-unknown {
  fill: var(--el-text-color-secondary, #909399);
}
/* 色带一格一结论：SVG rect 吃 fill、图例 <i> 吃 background，两处同色 */
.chm-hchart__seg {
  fill: var(--el-text-color-secondary, #909399);
  background: var(--el-text-color-secondary, #909399);
}
.chm-hchart__seg.is-online {
  fill: var(--el-color-success, #67c23a);
  background: var(--el-color-success, #67c23a);
}
.chm-hchart__seg.is-warning {
  fill: var(--el-color-warning, #e6a23c);
  background: var(--el-color-warning, #e6a23c);
}
.chm-hchart__seg.is-down {
  fill: var(--el-color-danger, #f56c6c);
  background: var(--el-color-danger, #f56c6c);
}
.chm-hchart__seg.is-ratelimited {
  fill: var(--el-color-danger, #f56c6c);
  fill-opacity: 0.7;
  background: var(--el-color-danger, #f56c6c);
  opacity: 0.7;
}
.chm-hchart__seg.is-unknown {
  fill: var(--el-text-color-secondary, #909399);
  background: var(--el-text-color-secondary, #909399);
}
.chm-health__legend {
  display: flex;
  gap: 14px;
  font-size: 11px;
  color: var(--el-text-color-secondary, #909399);
  padding: 6px 2px 0;
}
.chm-health__legend span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.chm-health__legend .chm-hchart__seg {
  width: 14px;
  height: 6px;
  border-radius: 1px;
  flex-shrink: 0;
}
.chm-health__row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 0;
  font-size: 12px;
  border-bottom: 1px dashed var(--el-border-color-lighter, #ebeef5);
}
.chm-health__time {
  color: var(--el-text-color-secondary, #909399);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.chm-health__latency {
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.chm-health__http {
  color: var(--el-text-color-secondary, #909399);
  flex-shrink: 0;
}
.chm-health__error {
  color: var(--el-color-danger, #f56c6c);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
/* 主账号徽章：与状态徽章同尺寸，但用品牌色区分「身份」而非「健康度」 */
.chm-acc__primary {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .2px;
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 12%, transparent);
  color: var(--brand-600, #2563eb);
}
/* 到期文案：接近到期用警告色，已过期用危险色 */
.chm-acc__expire {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--el-color-warning, #e6a23c);
  white-space: nowrap;
}
.chm-acc__expire.is-expired {
  color: var(--el-color-danger, #f56c6c);
  font-weight: 600;
}
/* 上次签到：中性色，只作「做过」的痕迹，不与到期告警抢注意力 */
.chm-acc__checkin {
  flex-shrink: 0;
  font-size: 11px;
  color: var(--text-tertiary, #94a3b8);
  white-space: nowrap;
  cursor: help;
}
.chm-acc__actions {
  display: flex;
  align-items: center;
  gap: 2px;
  /* 对齐第一行（名称 + 状态 tag），不再按两行整体的垂直居中 */
  align-self: flex-start;
}

/* 账号下方的积分块：额度 + 进度 + 签到 */
.chm-acc__credit {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 3%, var(--bg-elevated, #f8fafc));
  border: 1px solid var(--border-subtle, #eef2f8);
}
.chm-acc__credit .chm-credit__head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.chm-acc__credit .chm-credit__label {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-tertiary, #94a3b8);
  text-transform: uppercase;
  letter-spacing: .06em;
}
.chm-acc__credit .chm-credit__load {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--text-secondary, #475569);
  font-size: 11px;
  cursor: pointer;
}
.chm-acc__credit .chm-credit__load:hover:not(:disabled) {
  color: var(--brand-600, #2563eb);
}
.chm-acc__credit .chm-credit__load:disabled {
  opacity: .55;
  cursor: not-allowed;
}
.chm-acc__credit .chm-credit__error {
  margin: 0;
  font-size: 11.5px;
  color: var(--el-color-danger, #f56c6c);
}
/* 积分卡（「积分」页签） */
.chm-credit {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 10px;
  background: var(--bg-container, #fff);
}
.chm-credit__top {
  /*
   * 左侧「读数 + 百分比」一组，右侧动作钮一组。
   *
   * 以前整行是一个 flex-wrap：卡窄到 400px 以下时「剩余 85%」会单独掉到第二行、
   * 两个图标钮也跟着掉，卡里就出现一行只有按钮的空白。改成两列网格后，
   * 动作钮永远钉在第一行右侧；只有读数本身会在组内换行。
   */
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}
.chm-credit__num {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.chm-credit__caption {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-tertiary, #94a3b8);
  text-transform: uppercase;
  letter-spacing: .06em;
}
.chm-credit__top .chm-credit__value {
  font-size: 19px;
}
.chm-credit__pct {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--brand-700, #1d4ed8);
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 12%, transparent);
}
.chm-credit__pct.is-low {
  color: var(--el-color-danger, #f56c6c);
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 12%, transparent);
}
/*
 * 「自建」标记：这条读数来自宿主自己的余额源，不是网关给的。
 * 用描边而不是实底色——它只是一个来源提示，不该比读数本身更抢眼。
 */
.chm-credit__src {
  padding: 0 6px;
  border: 1px dashed var(--border-base, #dbe3ee);
  border-radius: 999px;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  color: var(--text-tertiary, #94a3b8);
  white-space: nowrap;
}
/*
 * 额度项的名字（只有一项时贴在读数前面）。
 *
 * 一张上游卡里可能同时有好几项（日 / 周 / 总额窗口、多币种余额），
 * 不标名字的话「100 / 100」到底是谁的额度说不清。
 */
.chm-credit__win {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-secondary, #475569);
  background: var(--el-fill-color-light, #f1f5f9);
}
/* 积分请求失败时给出原因（缺凭据 / 上游拒绝），不要只留一个空块 */
.chm-credit__error {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-color-danger, #f56c6c);
}
/*
 * 上游不再提供读数（如 SiliconFlow 下线了余额查询）：这是上游的事实，
 * 不是这次请求失败，用中性色，免得被当成故障一直重试。
 */
.chm-credit__error.is-neutral {
  color: var(--text-secondary, #475569);
}
/* 账号卡里的积分块先声明过红色（.chm-acc__credit .chm-credit__error），这里按更高优先级改回中性 */
.chm-acc__credit .chm-credit__error.is-neutral {
  color: var(--text-secondary, #475569);
}
.chm-credit__sep {
  margin: 0 4px;
  color: var(--text-tertiary, #94a3b8);
}
/* 指路上游官网的链接：和正文同一行，只在该看余额的地方给出来 */
.chm-credit__see {
  color: var(--brand-600, #2563eb);
  text-decoration: none;
}
.chm-credit__see:hover {
  text-decoration: underline;
}
/* 积分行右侧动作区：与账号操作行同一套 square 按钮（24px），保持一条视觉基线 */
.chm-credit__ops {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.chm-credit__pkg {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle, #eef2f8);
  background: var(--bg-elevated, #f8fafc);
  font-size: 11.5px;
  color: var(--text-regular, #475569);
  font-variant-numeric: tabular-nums;
}
.chm-credit__pkg b {
  font-weight: 500;
  color: var(--text-secondary, #64748b);
}
/*
 * 多项额度：一项一行。
 *
 * 之前一排胶囊（名字 + 读数）挤在一行，多币种 / 多窗口时读不出哪一项是什么额度；
 * 改成每项一行：左边名字 + 类别（月度 / 周 / 日 / 附加），中间一句说明
 * （已用多少、何时重置、预计何时用完），右边读数钉在右侧便于纵向比较。
 */
.chm-credit__wins {
  display: flex;
  flex-direction: column;
  margin-top: 2px;
}
.chm-credit__win-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: baseline;
  column-gap: 10px;
  padding: 5px 0;
  border-top: 1px dashed var(--border-subtle, #eef2f8);
}
.chm-credit__win-row:first-child {
  border-top: 0;
  padding-top: 2px;
}
.chm-credit__win-main {
  /* 名字 + 类别 + 说明：放不下时说明整句换到下一行，不做半句截断 */
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  column-gap: 8px;
  row-gap: 1px;
  min-width: 0;
}
.chm-credit__win-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary, #475569);
  white-space: nowrap;
}
.chm-credit__win-kind {
  padding: 0 6px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 500;
  line-height: 16px;
  color: var(--text-tertiary, #64748b);
  background: var(--el-fill-color-light, #f1f5f9);
  white-space: nowrap;
}
.chm-credit__win-note {
  font-size: 11.5px;
  color: var(--text-tertiary, #94a3b8);
  white-space: nowrap;
}
.chm-credit__win-val {
  font-size: 12.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--text-regular, #334155);
  white-space: nowrap;
}

/* ---- 绑定虚线框 ---- */
.chm-panel__bindbtn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  /* 与左栏底部同名入口（262×40）同高：同页两个「新增账号」不该差 4px */
  padding: 10px;
  min-height: 40px;
  /*
   * 就是一条「点这里新增」的虚线入口，不吸收剩余高度：之前把它 flex 拉满，
   * 内容少的时候会变成半屏高的空槽，看着像页面没加载完。
   */
  flex: 0 0 auto;
  font-size: 13px;
  color: var(--text-regular, #475569);
  background: transparent;
  border: 1px dashed var(--border-strong, #d3dceb);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color .15s, color .15s, background-color .15s;
}
.chm-panel__bindbtn:hover {
  border-color: var(--brand-600, #2563eb);
  color: var(--brand-600, #2563eb);
  background: color-mix(in srgb, var(--brand-500, #3b82f6) 6%, transparent);
}
.chm-panel__bindbtn:disabled {
  opacity: .55;
  cursor: not-allowed;
}
/* 新增入口容器（固定账号绑定 / 网关托管新增账号） */
.chm-panel__binds {
  display: flex;
  flex-direction: column;
  gap: 8px;
  /*
   * 内容比面板矮时，把剩下的高度交给「新增入口」：虚线槽拉满到面板底部，
   * 页面就吃满了高度，而不是内容顶在上半截、下面一片白。
   * 内容本身超出一屏时（flex 基线是内容高）它退回普通高度，由 tabbody 滚。
   */
  flex: 1 1 auto;
  min-height: 0;
}
/* 纯 API Key 上游的说明条：占住原本「新增账号」的位置，说明为什么没有这个入口 */
.chm-panel__keyonly {
  margin: 0;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary, #475569);
  background: var(--el-color-warning-light-9, #fdf6ec);
  border: 1px solid var(--el-color-warning-light-7, #faecd8);
  border-radius: 8px;
}
/* ---------- 绑定弹窗（ReDialog 重构） ---------- */
/* 外壳：ReDialog 默认 layout=el 是素面 Element 弹窗，这里补「运维甲板」风格外壳 */
.chm-bind-dialog {
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid var(--border-default, #e2e9f3);
  box-shadow: 0 24px 60px rgba(15, 23, 42, .16);
}
.chm-bind-dialog :deep(.el-dialog__header) {
  padding: 18px 22px 14px;
  margin-right: 0;
  border-bottom: 1px solid var(--border-subtle, #eef2f8);
}
.chm-bind-dialog :deep(.el-dialog__headerbtn) {
  top: 18px;
  right: 18px;
}
.chm-bind-dialog :deep(.el-dialog__body) {
  padding: 18px 22px 6px;
}
.chm-bind-dialog :deep(.el-dialog__footer) {
  padding: 4px 22px 18px;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.chm-bind {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

/* 头部：渠道身份 + 登录方式 */
.chm-bind__head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.chm-bind__logo {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  color: #fff;
  font-size: 17px;
  font-weight: 700;
  overflow: hidden;
}
.chm-bind__logo.is-ico {
  background: #fff;
  border: 1px solid var(--border-subtle, #eef2f8);
}
.chm-bind__logo img {
  width: 24px;
  height: 24px;
  object-fit: contain;
}
.chm-bind__logo b {
  color: #fff;
  font-size: 15px;
}
.chm-bind__headtext {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.chm-bind__headtext > b {
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary, #0f172a);
  line-height: 1.25;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chm-bind__headtext > span {
  font-size: 12px;
  color: var(--text-secondary, #475569);
}

/* 一句话状态行 */
.chm-bind__state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 9px;
  background: var(--bg-elevated, #f8fafc);
  font-size: 13px;
  color: var(--text-regular, #475569);
}
.chm-bind__state.is-error {
  border-color: color-mix(in srgb, var(--el-color-danger, #f56c6c) 40%, transparent);
  background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 5%, transparent);
  color: var(--el-color-danger, #f56c6c);
}
.chm-bind__state-icon {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--brand-500, #3b82f6);
  animation: chm-pulse 1.2s ease-in-out infinite;
}
.chm-bind__state.is-error .chm-bind__state-icon {
  background: var(--el-color-danger, #f56c6c);
  animation: none;
}
.chm-bind__state-text {
  flex: 1;
  min-width: 0;
}
.chm-bind__elapsed {
  flex: none;
  font-size: 11.5px;
  color: var(--text-tertiary, #94a3b8);
  font-variant-numeric: tabular-nums;
}
/* 设备码有效期倒计时：与「已等待」并排，过期转红引导重发 */
.chm-bind__expires {
  flex: none;
  font-size: 11.5px;
  color: var(--text-tertiary, #94a3b8);
  font-variant-numeric: tabular-nums;
}
.chm-bind__expires.is-expired {
  color: var(--el-color-danger, #f56c6c);
  font-weight: 600;
}
@keyframes chm-pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: .25; }
}

/* 阶段卡片 */
.chm-bind__card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 10px;
  background: var(--bg-elevated, #f8fafc);
}
.chm-bind__card.is-center {
  align-items: center;
  text-align: center;
}
.chm-bind__card-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #0f172a);
}
.chm-bind__help {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-tertiary, #94a3b8);
}
.chm-bind__code-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.chm-bind__code-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 26px;
  letter-spacing: 3px;
  padding: 5px 12px;
  border: 1px dashed var(--border-default, #e2e9f3);
  border-radius: 8px;
  background: var(--bg-container, #fff);
  color: var(--text-primary, #0f172a);
  user-select: all;
}
.chm-bind__qr {
  width: 200px;
  height: 200px;
  border: 1px solid var(--border-subtle, #eef2f8);
  border-radius: 10px;
  background: #fff;
}
.chm-bind__cta {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.chm-bind__wide {
  width: 100%;
}
.chm-bind__link {
  text-align: center;
  font-size: 12px;
  color: var(--brand-600, #2563eb);
  text-decoration: none;
}
.chm-bind__link:hover {
  text-decoration: underline;
}

/* 密钥表单 */
.chm-bind__fields {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.chm-bind__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12.5px;
}
.chm-bind__field > span {
  font-weight: 600;
  color: var(--text-primary, #0f172a);
}
.chm-bind__field > em {
  font-style: normal;
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--text-tertiary, #94a3b8);
}
.chm-bind__row {
  display: flex;
  align-items: center;
  gap: 8px;
}
/*
 * 空态：整块 el-card 吃掉 .chm 的剩余高度，里面居中放标准 el-empty「暂无数据」。
 *
 * el-card 的 body 默认是内容高度，这里让它撑满卡片，空占位才落在整块区域的中心，
 * 而不是贴在上沿、下面留一大片空白。
 */
.chm-empty {
  flex: 1;
  min-height: 0;
}
.chm-empty :deep(.el-card__body) {
  height: 100%;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}
.chm-empty__hint {
  margin: 2px 0 0;
  max-width: 520px;
  font-size: 12px;
  line-height: 1.7;
  text-align: center;
  color: var(--el-text-color-secondary, #909399);
}
.chm-empty__hint b {
  font-weight: 600;
  color: var(--text-primary, #0f172a);
}
.chm-empty__hint--muted {
  color: var(--text-tertiary, #94a3b8);
}

/* ===== 健康页签增强（P1+P2）：工具条分组 / 总览矩阵 / 分段熔断 / 骨架 / 账号卡筛选 ===== */
/* 工具条左右两组：左 = 视图切换 + 账号 + 时间窗；右 = 熔断位 + 全部探活 + 说明 */
.chm-health__bar-l,
.chm-health__bar-r {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.chm-health__bar-r {
  margin-left: auto;
}
.chm-health__bar-r .chm-health__note {
  margin-left: 0;
}
/* 熔断三档分段开关：复用时间窗按钮的画法；保存中禁用并降透明度 */
.chm-health__seg {
  display: inline-flex;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 6px;
  overflow: hidden;
}
.chm-health__seg .chm-health__win:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
/* 总览矩阵：每个账号一行（结论 / 名称 / 在线率 / 均延迟 / 迷你趋势），点行下钻 */
.chm-health__matrix {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 8px;
  overflow: hidden;
}
.chm-health__orow {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 9px 14px;
  border: 0;
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-size: 12px;
  color: var(--el-text-color-regular, #606266);
}
.chm-health__orow + .chm-health__orow {
  border-top: 1px solid var(--el-border-color-lighter, #ebeef5);
}
.chm-health__orow:hover {
  background: var(--el-fill-color-light, #f5f7fa);
}
.chm-health__orow-name {
  flex: 1 1 160px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
  color: var(--el-text-color-primary, #303133);
}
.chm-health__orow-metric {
  flex-shrink: 0;
  color: var(--el-text-color-secondary, #909399);
}
.chm-health__orow-metric b {
  color: var(--el-text-color-primary, #303133);
  font-variant-numeric: tabular-nums;
}
.chm-health__orow-metric b.is-bad {
  color: var(--el-color-danger, #f56c6c);
}
.chm-health__spark {
  flex-shrink: 0;
  width: 120px;
  height: 28px;
}
.chm-health__spark path {
  fill: none;
  stroke: var(--el-color-primary, #409eff);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.chm-health__spark--empty {
  font-size: 11px;
  color: var(--el-text-color-placeholder, #c0c4cc);
  text-align: center;
  line-height: 28px;
}
.chm-health__orow-go {
  flex-shrink: 0;
  color: var(--el-text-color-placeholder, #c0c4cc);
}
.chm-health__orow:hover .chm-health__orow-go {
  color: var(--el-color-primary, #409eff);
}
/* 加载骨架：比一句「加载中」更能表达页面即将长什么样 */
.chm-health__skeleton {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 4px 0;
}
.chm-skel {
  display: block;
  height: 14px;
  border-radius: 6px;
  background: linear-gradient(
    90deg,
    var(--el-fill-color-light, #f0f2f5) 25%,
    var(--el-fill-color, #f4f4f5) 37%,
    var(--el-fill-color-light, #f0f2f5) 63%
  );
  background-size: 400% 100%;
  animation: chm-skel 1.3s ease infinite;
}
.chm-skel--chart {
  height: 132px;
  border-radius: 8px;
}
@keyframes chm-skel {
  0% {
    background-position: 100% 0;
  }
  100% {
    background-position: 0 0;
  }
}
/* 详情空态：一句解释 + 管理员的「立即探活」入口 */
.chm-health__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 26px 0 22px;
  color: var(--el-text-color-secondary, #909399);
  font-size: 12px;
}
.chm-health__empty p {
  margin: 0;
}
.chm-health__empty-hint {
  color: var(--el-text-color-placeholder, #c0c4cc);
}
/* 账号卡筛选：chips 复用时间窗按钮的画法，右侧「异常优先」开关 */
.chm-accs__filters {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 8px 0 10px;
}
.chm-accs__risk {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary, #909399);
  cursor: pointer;
}

</style>
