/**
 * 配置导入的共享类型、来源目录与工具。
 *
 * <p>解析逻辑已下沉到后端：spring-support-account-starter 的
 * ChannelConfigImportParser SPI（POST /api/providers/import/parse）按
 * source 分发解析。前端只负责选来源、把文件字节以 base64 上传、预览
 * 勾选确认后走既有 /api/providers 管理接口创建供应商。</p>
 *
 * <p>本文件保持<b>零依赖、不碰 DOM / 网络</b>：只有类型、来源目录与
 * 脱敏工具，Node 探针可直接加载验证。</p>
 */

/** 模型能力任务类型（与 buildProviderModelBody 的 capabilities[].task 对齐） */
export type ImportTask = 'chat' | 'image_generation' | 'video_generation'

/** 导入来源标识（与后端 ChannelConfigImportParser SPI 扩展名一致） */
export type ImportSource =
  | 'opencode'
  | 'cc-switch'
  | 'claude-settings'
  | 'env'
  | 'magpie'
  | 'cursor'
  | 'gemini-cli'
  | 'codex-cli'

/** 一个待导入模型（与后端 ChannelImportModelDraft 同构） */
export interface ImportModelDraft {
  /** 模型 id（上游调用名） */
  id: string
  /** 展示名（缺省同 id） */
  name: string
  /** 上下文窗口（token），未知为 null */
  contextWindow: number | null
  /** 最大输出（token），未知为 null */
  maxOutputTokens: number | null
  /** 能力任务类型 */
  task: ImportTask
}

/** 一个待导入供应商（草稿，与后端 ChannelImportEntry 同构） */
export interface ImportEntry {
  /** 来源内唯一键（如 opencode:<id> / cc-switch:<app>:<id>），勾选用 */
  key: string
  /** 来源 */
  source: ImportSource
  /** 建议供应商名（同批重名时后端已追加序号后缀） */
  name: string
  /** 平台：custom（OpenAI 兼容）/ anthropic（Anthropic Messages） */
  platform: string
  /** 上游地址；空串 = 不可导入 */
  baseUrl: string
  /** API Key；空串 = 无密钥（auth_scheme 落 none，导入后需补填） */
  apiKey: string
  /** 是否带密钥 */
  hasKey: boolean
  /** 模型清单（可为空：供应商先建，模型稍后手动添加） */
  models: ImportModelDraft[]
  /** 非空 = 跳过原因（该条不可导入，仅预览展示） */
  skip?: string
}

/** 导入来源目录（el-segmented 选项与说明文案） */
export interface ImportSourceMeta {
  /** 来源标识（SPI 扩展名） */
  value: ImportSource
  /** 界面短名 */
  label: string
  /** 一句话说明 */
  desc: string
  /** 期望文件（提示用户该选哪些文件） */
  files: string
}

/** 支持的配置来源（顺序即 el-segmented 展示顺序） */
export const IMPORT_SOURCES: ImportSourceMeta[] = [
  {
    value: 'opencode',
    label: 'OpenCode',
    desc: '读取 opencode.json / opencode.jsonc 中的 provider 配置',
    files: 'opencode.json、opencode.jsonc',
  },
  {
    value: 'cc-switch',
    label: 'CC Switch',
    desc: '读取 cc-switch SQLite 库中的 providers 表（claude / codex / openclaw 三种形态）',
    files: 'cc-switch.db、*.sqlite',
  },
  {
    value: 'claude-settings',
    label: 'Claude',
    desc: '读取 Claude Code settings.json 的 env.ANTHROPIC_* 配置',
    files: 'settings.json',
  },
  {
    value: 'env',
    label: '.env',
    desc: '读取环境变量文件（ANTHROPIC_* / OPENAI_* / BASE_URL 等）',
    files: '.env、.env.local',
  },
  {
    value: 'magpie',
    label: 'Magpie',
    desc: '读取 Magpie providers.json 中的供应商清单（key / chat / baseAPI / models）',
    files: 'providers.json',
  },
  {
    value: 'cursor',
    label: 'Cursor',
    desc: '读取 Cursor state.vscdb（无公开导出格式，按键名启发式识别，best-effort）',
    files: 'state.vscdb',
  },
  {
    value: 'gemini-cli',
    label: 'Gemini CLI',
    desc: '读取 Gemini CLI settings.json（密钥通常在系统钥匙串或环境变量，可导出项有限）',
    files: 'settings.json',
  },
  {
    value: 'codex-cli',
    label: 'Codex CLI',
    desc: '读取 Codex CLI 的 config.toml（base_url / model）与 auth.json（OPENAI_API_KEY），需同时选择两个文件',
    files: 'config.toml、auth.json',
  },
]

/**
 * 密钥脱敏展示：保留首 4 尾 4，中间打码；过短只留前 2 位。
 * 预览行展示用，避免整段密钥暴露在界面上。
 */
export function maskSecret(v: string): string {
  const s = String(v ?? '').trim()
  if (!s) return ''
  if (s.length <= 8) return `${s.slice(0, 2)}••••`
  return `${s.slice(0, 4)}••••••${s.slice(-4)}`
}
