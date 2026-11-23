<template>
  <ReDialog
    v-model="visible"
    title="从配置导入"
    width="720px"
    align-center
    append-to-body
    :close-on-click-modal="false"
    :close-on-press-escape="!importing"
    :show-close="!importing"
    class="config-import"
  >
    <template #header>
      <div class="ci-header">
        <div class="ci-header-ico">
          <el-icon :size="20"><UploadOutlined /></el-icon>
        </div>
        <div class="ci-header-text">
          <span class="ci-header-title">从配置导入供应商</span>
          <span class="ci-header-sub">读取 opencode / cc-switch / Claude settings / .env，批量创建供应商与模型</span>
        </div>
      </div>
    </template>

    <!-- 第一步：选择文件（支持拖拽与粘贴） -->
    <div
      v-if="entries.length === 0"
      class="ci-pick"
      :class="{ dragover }"
      @dragover.prevent="dragover = true"
      @dragleave="dragover = false"
      @drop.prevent="onDrop"
    >
      <p class="ci-pick-desc">支持以下配置来源：</p>
      <ul class="ci-pick-list">
        <li><b>opencode</b>：opencode.json / opencode.jsonc（读取其中的 provider 配置）</li>
        <li><b>cc-switch</b>：cc-switch.db / .sqlite（读取 providers 表）</li>
        <li><b>Claude</b>：settings.json（读取 env 中的 ANTHROPIC_* 配置）</li>
        <li><b>.env</b>：环境变量文件（ANTHROPIC_* / OPENAI_* / BASE_URL 等）</li>
      </ul>
      <p v-if="parseError" class="ci-error">{{ parseError }}</p>
      <div class="ci-pick-actions">
        <el-button type="primary" round :loading="reading" @click="fileInput?.click()">
          <template #icon><UploadOutlined /></template>
          选择配置文件
        </el-button>
        <input
          ref="fileInput"
          type="file"
          accept=".json,.jsonc,.db,.sqlite,.sqlite3,.env"
          class="ci-file-input"
          @change="onFileChange"
        />
      </div>
      <p class="ci-pick-hint">
        也可把文件拖到此处，或直接 Ctrl+V 粘贴配置内容；解析在浏览器本地完成，确认预览后才会创建供应商。
      </p>
    </div>

    <!-- 第二步：预览确认 -->
    <div v-else class="ci-preview">
      <div class="ci-summary">
        <span class="ci-file-name" :title="fileName">{{ fileName }}</span>
        <span class="ci-sep">·</span>
        <span>共 <b>{{ entries.length }}</b> 项</span>
        <span class="ci-sep">·</span>
        <span>可导入 <b>{{ importable.length }}</b> 项</span>
        <span v-if="skippedCount" class="ci-sep">·</span>
        <span v-if="skippedCount">跳过 <b>{{ skippedCount }}</b> 项</span>
        <span v-if="dupCount" class="ci-sep">·</span>
        <span v-if="dupCount"><b>{{ dupCount }}</b> 项与现有供应商同地址</span>
        <el-button size="small" text round class="ci-repick" :disabled="importing" @click="resetFile">
          换一个文件
        </el-button>
      </div>

      <div class="ci-toolbar">
        <el-checkbox
          :model-value="allChecked"
          :indeterminate="someChecked && !allChecked"
          :disabled="importing"
          @change="toggleAll"
        >
          全选可导入项
        </el-checkbox>
        <template v-if="dupCount > 0">
          <span class="ci-toolbar-label">同地址处理：</span>
          <el-radio-group v-model="dupStrategy" size="small" :disabled="importing">
            <el-radio-button value="skip">跳过</el-radio-button>
            <el-radio-button value="overwrite">覆盖更新</el-radio-button>
            <el-radio-button value="create">仍新建</el-radio-button>
          </el-radio-group>
        </template>
      </div>

      <div class="ci-list">
        <div
          v-for="e in entries"
          :key="e.key"
          class="ci-row"
          :class="{ skip: !!e.skip }"
        >
          <el-checkbox
            class="ci-row-check"
            :model-value="!!checked[e.key]"
            :disabled="!!e.skip || importing"
            @change="(v: any) => setChecked(e, v)"
          />
          <ProviderLogo class="ci-row-logo" :pid="brandPid(e)" :name="e.name" size="sm" />
          <div class="ci-row-main">
            <div class="ci-row-line1">
              <span class="ci-row-name">{{ e.name }}</span>
              <span class="ci-row-tag src">{{ e.source }}</span>
              <el-select
                v-model="e.platform"
                class="ci-row-plat"
                size="small"
                :disabled="importing || !!e.skip"
                title="平台 / 协议（可修改）"
              >
                <el-option label="custom · OpenAI 兼容" value="custom" />
                <el-option label="anthropic · Claude" value="anthropic" />
              </el-select>
              <span class="ci-row-tag" :class="e.hasKey ? 'key-ok' : 'key-none'">
                {{ e.hasKey ? `密钥 ${maskSecret(e.apiKey)}` : '无密钥' }}
              </span>
              <span v-if="isDup(e)" class="ci-row-tag dup">已存在同地址</span>
              <el-button
                v-if="e.models.length"
                text
                size="small"
                class="ci-row-expand"
                :disabled="importing"
                @click="expanded[e.key] = !expanded[e.key]"
              >
                {{ expanded[e.key] ? '收起模型' : `${e.models.length} 个模型` }}
                <span class="ci-expand-icon" :class="{ open: !!expanded[e.key] }">▾</span>
              </el-button>
            </div>
            <div class="ci-row-line2">
              <span class="ci-row-url" :title="e.baseUrl">{{ e.baseUrl || '（无地址）' }}</span>
            </div>
            <div v-if="!expanded[e.key]" class="ci-row-line3">
              <span v-if="e.models.length" class="ci-row-models" :title="modelSummary(e)">
                已选 {{ e.models.filter((m) => isModelChecked(e, m)).length }}/{{ e.models.length }}
                个模型：{{ modelSummary(e) }}
              </span>
              <span v-else class="ci-row-models none">无模型（可稍后手动添加）</span>
            </div>
            <div v-if="e.skip" class="ci-row-skip">跳过：{{ e.skip }}</div>
            <!-- 模型明细：按模型勾选 -->
            <div v-if="expanded[e.key] && e.models.length" class="ci-models">
              <label v-for="m in e.models" :key="m.id" class="ci-model-item">
                <el-checkbox
                  :model-value="isModelChecked(e, m)"
                  :disabled="importing"
                  @change="(v: any) => (modelChecked[modelKey(e, m)] = !!v)"
                />
                <span class="ci-model-name" :title="m.name">{{ m.name }}</span>
                <span class="ci-model-id" :title="m.id">{{ m.id }}</span>
                <span class="ci-model-meta">
                  {{ TASK_LABEL[m.task] || m.task }}
                  <template v-if="m.contextWindow"> · 上下文 {{ fmtTokens(m.contextWindow) }}</template>
                  <template v-if="m.maxOutputTokens"> · 输出 {{ fmtTokens(m.maxOutputTokens) }}</template>
                </span>
              </label>
            </div>
          </div>
        </div>
      </div>

      <div v-if="importing" class="ci-progress">
        <el-progress :percentage="progressPct" :stroke-width="8" />
        <p class="ci-progress-text">{{ progressText }}</p>
      </div>

      <!-- 结果报告：成功 / 部分成功 / 失败明细，失败项可重试 -->
      <div v-if="report.length && !importing" class="ci-report">
        <div class="ci-report-head">
          <span>
            导入结果：成功 <b>{{ reportOkCount }}</b> 个供应商、<b>{{ reportModelOkCount }}</b> 个模型
          </span>
          <span v-if="reportFailCount" class="ci-report-fail">
            失败/不完整 <b>{{ reportFailCount }}</b> 项
          </span>
        </div>
        <ul class="ci-report-list">
          <li v-for="r in report" :key="r.key" class="ci-report-item" :class="r.status">
            <span class="ci-report-name">{{ r.name }}</span>
            <span class="ci-report-status">{{ STATUS_LABEL[r.status] }}</span>
            <span v-if="reportDetail(r)" class="ci-report-detail">{{ reportDetail(r) }}</span>
          </li>
        </ul>
      </div>

      <p v-if="importError" class="ci-error">{{ importError }}</p>
    </div>

    <template #footer>
      <div class="ci-footer">
        <span v-if="entries.length && !importing" class="ci-footer-tip">
          将创建/更新 {{ selectedEntries.length }} 个供应商、{{ selectedModelCount }} 个模型
        </span>
        <span v-else class="ci-footer-tip"></span>
        <span class="ci-footer-btns">
          <el-button v-if="importing" round type="warning" plain @click="cancelRequested = true">
            停止导入
          </el-button>
          <el-button v-if="canRetry" round type="warning" @click="retryFailed">
            重试失败项（{{ retryEntries.length }}）
          </el-button>
          <el-button v-if="entries.length && !importing" round @click="visible = false">
            取消
          </el-button>
          <el-button
            v-if="entries.length && !importing"
            type="primary"
            round
            :disabled="selectedEntries.length === 0"
            @click="startImport"
          >
            开始导入
          </el-button>
          <el-button v-if="!entries.length" round :loading="reading" @click="visible = false">
            关闭
          </el-button>
        </span>
      </div>
    </template>
  </ReDialog>
</template>

<script setup lang="ts">
/**
 * 从配置文件批量导入供应商（opencode jsonc / cc-switch SQLite /
 * Claude settings.json / .env）。
 *
 * <p>交互：选文件 / 拖拽 / 粘贴 → 本地解析（parseAnyConfig / sql.js WASM）→
 * 预览（按地址判重、密钥脱敏、平台可改、模型明细按模型勾选）→ 确认后逐个
 * createProvider / updateProvider + createModel，带进度条与中途停止；结束后出
 * 结果报告，失败/不完整项可重试（复用已建供应商、只补缺失模型）。
 * 解析与创建的共用逻辑分别在 {@link module:configImport} 与 model.api.ts，
 * 本组件只做编排。</p>
 */
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { UploadOutlined } from '@vicons/material'
import ReDialog from '@repo/ui/re-dialog'
import { message } from '@repo/core'
import { adminApi } from '@/framework/context'
import { apiService } from '../../services/ApiService'
import ProviderLogo from './ProviderLogo.vue'
import { resolveProviderBrand } from './providerIcons'
import initSqlJs from 'sql.js'
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import {
  parseAnyConfig,
  ccSwitchRowsToEntries,
  dedupeEntryNames,
  maskSecret,
  type ImportEntry,
} from './configImport'

const emit = defineEmits<{ imported: [count: number] }>()

const visible = ref(false)
/** 解析出的全部条目（含跳过项，预览时透明展示） */
const entries = ref<ImportEntry[]>([])
/** 勾选状态（key → 是否导入） */
const checked = ref<Record<string, boolean>>({})
/** 模型级勾选（`${entryKey}::${modelId}` → 是否导入该模型） */
const modelChecked = ref<Record<string, boolean>>({})
/** 模型明细展开状态（entryKey → 是否展开） */
const expanded = ref<Record<string, boolean>>({})
/** 现有供应商：归一化地址 → { id, name }（判重与覆盖更新用） */
const existingByUrl = ref<Map<string, { id: string; name: string }>>(new Map())
/** 同地址条目的处理策略：跳过（默认）/ 覆盖更新 / 仍新建 */
const dupStrategy = ref<'skip' | 'overwrite' | 'create'>('skip')
const parseError = ref('')
const importError = ref('')
const reading = ref(false)
const importing = ref(false)
const progressText = ref('')
const progressPct = ref(0)
/** 中途停止标记：当前条目完成后不再处理后续条目 */
const cancelRequested = ref(false)
/** 来源文件名（粘贴 / 拖入文本时为占位说明） */
const fileName = ref('')
const fileInput = ref<HTMLInputElement | null>(null)
const dragover = ref(false)

/** 单个模型的导入结果 */
interface ModelOutcome {
  id: string
  name: string
  ok: boolean
  error?: string
}
/** 单个供应商条目的导入结果（结果报告与重试用） */
interface EntryOutcome {
  key: string
  name: string
  status: 'ok' | 'partial' | 'failed' | 'skipped'
  detail: string
  providerId?: string
  models: ModelOutcome[]
}
const report = ref<EntryOutcome[]>([])
/** 重试种子：上次已建供应商 id 与已建模型（重试时复用 / 跳过） */
interface ImportSeed {
  providerId?: string
  createdModels: string[]
}

const importable = computed(() => entries.value.filter((e) => !e.skip))
const skippedCount = computed(() => entries.value.filter((e) => e.skip).length)
const dupCount = computed(() => entries.value.filter((e) => isDup(e)).length)
const selectedEntries = computed(() => importable.value.filter((e) => checked.value[e.key]))
const selectedModelCount = computed(() =>
  selectedEntries.value.reduce((n, e) => n + e.models.filter((m) => isModelChecked(e, m)).length, 0),
)
const allChecked = computed(
  () => importable.value.length > 0 && importable.value.every((e) => checked.value[e.key]),
)
const someChecked = computed(() => importable.value.some((e) => checked.value[e.key]))

const reportOkCount = computed(
  () => report.value.filter((r) => r.status === 'ok' || r.status === 'partial').length,
)
const reportModelOkCount = computed(() =>
  report.value.reduce((n, r) => n + r.models.filter((m) => m.ok).length, 0),
)
const reportFailCount = computed(
  () => report.value.filter((r) => r.status === 'failed' || r.status === 'partial').length,
)
const canRetry = computed(() => !importing.value && reportFailCount.value > 0)
const retryEntries = computed(() =>
  report.value
    .filter((r) => r.status === 'failed' || r.status === 'partial')
    .map((r) => entries.value.find((e) => e.key === r.key))
    .filter((e): e is ImportEntry => !!e),
)

const STATUS_LABEL: Record<EntryOutcome['status'], string> = {
  ok: '成功',
  partial: '部分成功',
  failed: '失败',
  skipped: '跳过',
}
const TASK_LABEL: Record<string, string> = {
  chat: '对话',
  image_generation: '文生图',
  video_generation: '文生视频',
}

/** 现有供应商加载 promise：粘贴/选文件可能早于接口返回，默认勾选前先等它落定（判重项默认不勾选） */
let existingReady: Promise<void> = Promise.resolve()

const open = () => {
  entries.value = []
  checked.value = {}
  modelChecked.value = {}
  expanded.value = {}
  parseError.value = ''
  importError.value = ''
  progressText.value = ''
  progressPct.value = 0
  report.value = []
  fileName.value = ''
  cancelRequested.value = false
  dupStrategy.value = 'skip'
  visible.value = true
  existingReady = loadExisting()
}
defineExpose({ open })

/** 拉现有供应商（地址 → id），用于预览判重与覆盖更新（失败不打断，只是少了重复标记） */
const loadExisting = async () => {
  try {
    const body: any = await adminApi.get('/api/providers?enabled_only=0')
    const list = Array.isArray(body) ? body : body?.data || []
    const map = new Map<string, { id: string; name: string }>()
    for (const p of list) {
      const u = normUrl(p.base_url ?? p.baseUrl)
      if (u && !map.has(u)) {
        map.set(u, { id: String(p.provider_id ?? p.id ?? ''), name: String(p.name ?? '') })
      }
    }
    existingByUrl.value = map
  } catch {
    existingByUrl.value = new Map()
  }
}

/** 地址归一化：小写、去尾斜杠，仅用于重复提示 */
const normUrl = (u: unknown) => String(u ?? '').trim().toLowerCase().replace(/\/+$/, '')

const isDup = (e: ImportEntry) => !!e.baseUrl && existingByUrl.value.has(normUrl(e.baseUrl))

const setChecked = (e: ImportEntry, v: unknown) => {
  checked.value[e.key] = !!v
}

const toggleAll = (v: unknown) => {
  const on = !!v
  for (const e of importable.value) checked.value[e.key] = on
}

const modelKey = (e: ImportEntry, m: { id: string }) => `${e.key}::${m.id}`
const isModelChecked = (e: ImportEntry, m: { id: string }) =>
  modelChecked.value[modelKey(e, m)] !== false
const setAllModelsChecked = (e: ImportEntry, v: boolean) => {
  for (const m of e.models) modelChecked.value[modelKey(e, m)] = v
}

const modelSummary = (e: ImportEntry) => {
  const names = e.models.map((m) => m.name)
  const s = names.join('、')
  return s.length > 80 ? `${s.slice(0, 80)}…` : s
}

/** 预览行品牌图标：与模型管理列表同一套品牌解析 */
const brandPid = (e: ImportEntry) =>
  resolveProviderBrand({ platform: e.platform, name: e.name, base_url: e.baseUrl })

const fmtTokens = (n: number | null) => {
  if (n == null) return ''
  if (n >= 1000000) return `${(n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(n % 1000 === 0 ? 0 : 1)}K`
  return String(n)
}

const resetFile = () => {
  entries.value = []
  checked.value = {}
  modelChecked.value = {}
  expanded.value = {}
  parseError.value = ''
  importError.value = ''
  report.value = []
  fileName.value = ''
}

// ==================== 文件读取与解析 ====================

const onFileChange = async (ev: Event) => {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) await handleFile(file)
  // 清空选择，同一文件重新选择也能触发 change
  input.value = ''
}

/** 拖拽导入：文件走 handleFile，纯文本走粘贴同款解析 */
const onDrop = async (ev: DragEvent) => {
  dragover.value = false
  if (importing.value || reading.value) return
  const file = ev.dataTransfer?.files?.[0]
  if (file) {
    await handleFile(file)
    return
  }
  const text = ev.dataTransfer?.getData('text/plain') || ''
  if (text.trim()) handleConfigText(text, '（拖入内容）')
}

/** 预览前的粘贴导入：Ctrl+V 直接解析剪贴板文本（jsonc / settings.json / .env） */
const onDocPaste = (ev: ClipboardEvent) => {
  if (!visible.value || entries.value.length > 0 || reading.value || importing.value) return
  const text = ev.clipboardData?.getData('text/plain') || ''
  if (!text.trim()) return
  ev.preventDefault()
  handleConfigText(text, '（粘贴内容）')
}
onMounted(() => document.addEventListener('paste', onDocPaste))
onBeforeUnmount(() => document.removeEventListener('paste', onDocPaste))

const handleFile = async (file: File) => {
  reading.value = true
  parseError.value = ''
  importError.value = ''
  try {
    const name = file.name.toLowerCase()
    if (/\.(db|sqlite|sqlite3)$/.test(name)) {
      applyParsed(await parseSqliteFile(await file.arrayBuffer()), file.name)
      return
    }
    const text = await file.text()
    // 扩展名不可信时的兜底：内容带 SQLite 魔数就按 cc-switch 库解析
    if (text.slice(0, 15) === 'SQLite format 3') {
      applyParsed(await parseSqliteFile(await file.arrayBuffer()), file.name)
      return
    }
    handleConfigText(text, file.name)
  } catch (err: any) {
    parseError.value = `读取失败：${err?.message || err}`
    entries.value = []
  } finally {
    reading.value = false
  }
}

/** 文本形态配置（jsonc / settings.json / .env）→ 解析并进入预览 */
const handleConfigText = (text: string, name: string) => {
  parseError.value = ''
  importError.value = ''
  try {
    applyParsed(parseAnyConfig(text), name)
  } catch (err: any) {
    parseError.value = `解析失败：${err?.message || err}`
    entries.value = []
  }
}

/** 解析结果落地：初始化勾选（跳过项、同地址项默认不选）与模型明细勾选 */
const applyParsed = async (parsed: ImportEntry[], name: string) => {
  entries.value = parsed
  fileName.value = name
  checked.value = {}
  modelChecked.value = {}
  expanded.value = {}
  report.value = []
  parseError.value = parsed.length ? '' : '没有从文件中解析出供应商配置'
  // 粘贴/拖入可能发生在「现有供应商」接口返回之前，先等判重底表就绪再定默认勾选
  await existingReady
  for (const e of parsed) {
    if (e.skip) continue
    // 判重项默认不勾选：是否导入同地址项由用户显式选择（配合「同地址处理」策略）
    checked.value[e.key] = !isDup(e)
    setAllModelsChecked(e, true)
  }
}

/** cc-switch SQLite → providers 行 → 导入草稿（sql.js WASM，同 filesystem 预览口径） */
const parseSqliteFile = async (buf: ArrayBuffer): Promise<ImportEntry[]> => {
  const SQL = await initSqlJs({ locateFile: (f: string) => (f.endsWith('.wasm') ? sqlWasmUrl : f) })
  const db = new SQL.Database(new Uint8Array(buf))
  try {
    const res = db.exec(
      'SELECT id, app_type, name, settings_config, website_url, category FROM providers',
    )
    if (!res.length) return []
    const cols = res[0].columns
    const rows = res[0].values.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])))
    const list = ccSwitchRowsToEntries(rows)
    dedupeEntryNames(list)
    return list
  } finally {
    db.close()
  }
}

// ==================== 导入执行 ====================

const startImport = () => runImport(selectedEntries.value, {})

/** 重试：只跑上次失败/不完整的条目，复用已建供应商 id、跳过已建模型 */
const retryFailed = () => {
  const seeds: Record<string, ImportSeed> = {}
  for (const r of report.value) {
    if (r.providerId) {
      seeds[r.key] = {
        providerId: r.providerId,
        createdModels: r.models.filter((m) => m.ok).map((m) => m.id),
      }
    }
  }
  runImport(retryEntries.value, seeds)
}

const runImport = async (list: ImportEntry[], seeds: Record<string, ImportSeed>) => {
  if (!list.length || importing.value) return
  importing.value = true
  importError.value = ''
  report.value = []
  cancelRequested.value = false
  progressPct.value = 0
  let okProviders = 0
  let okModels = 0
  for (let i = 0; i < list.length; i++) {
    if (cancelRequested.value) break
    const e = list[i]
    const seed = seeds[e.key]
    progressText.value = `正在导入（${i + 1}/${list.length}）：${e.name}`
    const outcome: EntryOutcome = { key: e.key, name: e.name, status: 'ok', detail: '', models: [] }
    try {
      let pid = seed?.providerId || ''
      // 1) 供应商：新建 / 覆盖更新已有 / 复用重试种子
      if (!pid) {
        const dup = isDup(e)
        if (dup && dupStrategy.value === 'skip') {
          outcome.status = 'skipped'
          outcome.detail = '已存在同地址供应商，按当前策略跳过'
          report.value.push(outcome)
          progressPct.value = Math.round(((i + 1) / list.length) * 100)
          continue
        }
        if (dup && dupStrategy.value === 'overwrite') {
          const exist = existingByUrl.value.get(normUrl(e.baseUrl))
          pid = exist?.id || ''
          if (!pid) throw new Error('未找到同地址的现有供应商')
          const upd: Record<string, unknown> = {
            name: e.name,
            base_url: e.baseUrl,
            auth_scheme: e.hasKey ? 'api_key' : 'none',
          }
          if (e.hasKey) upd.credentials = { api_key: e.apiKey }
          const res: any = await apiService.updateProvider(pid, upd)
          if (res && typeof res === 'object' && res.success === false) {
            throw new Error(res.message || '更新供应商失败')
          }
          outcome.detail = '覆盖更新已有供应商'
        } else {
          const payload: Record<string, unknown> = {
            platform: e.platform,
            name: e.name,
            base_url: e.baseUrl,
            auth_scheme: e.hasKey ? 'api_key' : 'none',
            enabled: true,
            initial_model: null,
            extra: {},
          }
          // 无密钥时不带 credentials：空 {api_key:''} 会被后端当成「已配置 1 个 key」
          if (e.hasKey) payload.credentials = { api_key: e.apiKey }
          const res: any = await apiService.createProvider(payload)
          // rawApi 不解包：正常是 { success/code, data } 信封，真正实体在 data 里
          const data = res && typeof res === 'object' && 'data' in res ? res.data : res
          pid = String(data?.provider_id || data?.id || '')
          if (!pid) throw new Error('创建供应商未返回 id')
        }
      }
      outcome.providerId = pid
      // 2) 覆盖更新 / 重试时先汇集已有模型，只补建缺失的（避免重复创建报错）
      const existingModels = new Set<string>(seed?.createdModels || [])
      if (outcome.detail === '覆盖更新已有供应商') {
        try {
          const detail: any = await adminApi.get(`/api/providers/${encodeURIComponent(pid)}`)
          const d = detail && typeof detail === 'object' && 'data' in detail ? detail.data : detail
          for (const m of d?.models || []) {
            const mid = String(m?.model || m?.id || '')
            if (mid) existingModels.add(mid)
          }
        } catch {
          /* 拉不到现有清单就全量尝试创建，重复报错按模型失败记录、可重试 */
        }
      }
      // 3) 逐个创建模型：单个失败记录明细后继续，不再拖垮整条供应商
      for (const m of e.models) {
        if (existingModels.has(m.id)) continue
        try {
          await apiService.createModel({
            providerId: pid,
            modelName: m.id,
            alias: m.name || m.id,
            sort_order: 0,
            config: { contextWindow: m.contextWindow, maxOutputTokens: m.maxOutputTokens },
            capabilities: [{ task: m.task, traits: [] }],
            enabled: true,
          })
          outcome.models.push({ id: m.id, name: m.name, ok: true })
          okModels++
        } catch (err: any) {
          outcome.models.push({
            id: m.id,
            name: m.name,
            ok: false,
            error: String(err?.message || err),
          })
        }
      }
      // 供应商已建成（含覆盖更新）：有模型失败记「部分成功」，否则成功
      outcome.status = outcome.models.some((m) => !m.ok) ? 'partial' : 'ok'
      okProviders++
    } catch (err: any) {
      outcome.status = 'failed'
      outcome.detail = String(err?.message || err)
    }
    report.value.push(outcome)
    progressPct.value = Math.round(((i + 1) / list.length) * 100)
  }
  importing.value = false
  progressText.value = ''
  // 只要创建成功就通知父组件刷新列表：部分失败也要让新供应商出现在列表里
  if (okProviders > 0) emit('imported', okProviders)
  if (reportFailCount.value === 0 && !cancelRequested.value) {
    message.success(`已从配置导入 ${okProviders} 个供应商、${okModels} 个模型`)
    visible.value = false
  } else if (cancelRequested.value) {
    importError.value = '已停止导入：之后的条目未执行，已完成的保留。'
  }
}

/** 结果报告明细：失败原因 / 覆盖说明 / 模型级失败清单 */
const reportDetail = (r: EntryOutcome) => {
  const parts: string[] = []
  if (r.detail) parts.push(r.detail)
  const failed = r.models.filter((m) => !m.ok)
  if (failed.length) {
    parts.push(`模型失败：${failed.map((m) => `${m.name}（${m.error}）`).join('、')}`)
  }
  return parts.join('；')
}
</script>

<style scoped>
.ci-header {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
}
.ci-header-ico {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: var(--el-radius-lg, 12px);
  color: var(--el-color-white);
  background: linear-gradient(135deg, var(--el-color-primary) 0%, var(--el-color-primary-light-3) 100%);
  box-shadow: 0 2px 8px color-mix(in srgb, var(--el-color-primary) 25%, transparent);
  flex-shrink: 0;
}
.ci-header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ci-header-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--el-text-color-primary);
}
.ci-header-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ---- 第一步：选文件（支持拖拽） ---- */
.ci-pick {
  padding: 6px 2px 2px;
  border: 1.5px dashed transparent;
  border-radius: var(--el-radius-lg, 12px);
  transition: border-color 0.15s, background-color 0.15s;
}
.ci-pick.dragover {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.ci-pick-desc {
  margin: 0 0 6px;
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.ci-pick-list {
  margin: 0 0 14px;
  padding-left: 18px;
  font-size: 12.5px;
  line-height: 1.9;
  color: var(--el-text-color-secondary);
}
.ci-pick-actions {
  display: flex;
  align-items: center;
}
.ci-file-input {
  display: none;
}
.ci-pick-hint {
  margin: 12px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-placeholder);
}

/* ---- 第二步：预览 ---- */
.ci-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.ci-summary b {
  color: var(--el-color-primary);
}
.ci-file-name {
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-primary);
  font-weight: 600;
}
.ci-sep {
  opacity: 0.5;
}
.ci-repick {
  margin-left: auto;
}
.ci-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 2px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.ci-toolbar-label {
  margin-left: auto;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.ci-list {
  max-height: 320px;
  overflow-y: auto;
}
.ci-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 2px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.ci-row:last-child {
  border-bottom: none;
}
.ci-row.skip {
  opacity: 0.55;
}
.ci-row-check {
  margin-top: 2px;
}
.ci-row-logo {
  margin-top: 2px;
  flex-shrink: 0;
}
.ci-row-main {
  flex: 1;
  min-width: 0;
}
.ci-row-line1 {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.ci-row-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  word-break: break-all;
}
.ci-row-tag {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  height: 18px;
  border-radius: 9px;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}
.ci-row-tag.src {
  font-family: var(--el-font-family, monospace);
}
.ci-row-tag.key-ok {
  background: var(--el-color-success-light-9);
  color: var(--el-color-success);
}
.ci-row-tag.key-none {
  background: var(--el-color-warning-light-9);
  color: var(--el-color-warning);
}
.ci-row-tag.dup {
  background: var(--el-color-info-light-9);
  color: var(--el-color-info);
}
.ci-row-plat {
  width: 168px;
}
.ci-row-plat :deep(.el-select__wrapper) {
  min-height: 24px;
  font-size: 12px;
}
.ci-row-expand {
  margin-left: auto;
  padding: 0 4px;
  height: auto;
  font-size: 12px;
  color: var(--el-color-primary);
}
.ci-expand-icon {
  display: inline-block;
  margin-left: 3px;
  font-size: 10px;
  transition: transform 0.15s;
}
.ci-expand-icon.open {
  transform: rotate(180deg);
}
.ci-row-line2 {
  margin-top: 3px;
}
.ci-row-url {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}
.ci-row-line3 {
  margin-top: 2px;
}
.ci-row-models {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.ci-row-models.none {
  color: var(--el-text-color-placeholder);
}
.ci-row-skip {
  margin-top: 3px;
  font-size: 12px;
  color: var(--el-color-danger);
}

/* ---- 模型明细（按模型勾选） ---- */
.ci-models {
  margin-top: 6px;
  padding: 4px 10px;
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ci-model-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 0;
  font-size: 12px;
  min-width: 0;
  cursor: default;
}
.ci-model-name {
  color: var(--el-text-color-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 220px;
  flex-shrink: 0;
}
.ci-model-id {
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family, monospace);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.ci-model-meta {
  margin-left: auto;
  color: var(--el-text-color-placeholder);
  white-space: nowrap;
  flex-shrink: 0;
}

/* ---- 进度条 / 结果报告 ---- */
.ci-progress {
  margin-top: 10px;
}
.ci-progress-text {
  margin: 4px 0 0;
  font-size: 12.5px;
  color: var(--el-color-primary);
}
.ci-report {
  margin-top: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.ci-report-head {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--el-text-color-primary);
}
.ci-report-head b {
  color: var(--el-color-success);
}
.ci-report-fail,
.ci-report-fail b {
  color: var(--el-color-danger);
}
.ci-report-list {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  max-height: 140px;
  overflow-y: auto;
}
.ci-report-item {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 2px 0;
  font-size: 12px;
}
.ci-report-name {
  color: var(--el-text-color-primary);
  flex-shrink: 0;
}
.ci-report-status {
  flex-shrink: 0;
}
.ci-report-item.ok .ci-report-status {
  color: var(--el-color-success);
}
.ci-report-item.partial .ci-report-status {
  color: var(--el-color-warning);
}
.ci-report-item.failed .ci-report-status {
  color: var(--el-color-danger);
}
.ci-report-item.skipped .ci-report-status {
  color: var(--el-color-info);
}
.ci-report-detail {
  color: var(--el-text-color-secondary);
  word-break: break-all;
  min-width: 0;
}

.ci-error {
  margin: 10px 0 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--el-color-danger);
  word-break: break-all;
}

/* ---- footer ---- */
.ci-footer {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
}
.ci-footer-tip {
  flex: 1;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.ci-footer-btns {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}
</style>
