<script setup lang="ts">
/**
 * 请求调试台。
 *
 * <p>左侧是请求配置（方法 / 地址 / 查询参数 / 请求头 / 请求体），右侧「代码」页签
 * 由同一份配置实时生成等价的 {@code fetch} 调用，两者严格联动；点「发送」会
 * **真实发起 HTTP 请求**（浏览器 fetch），回显状态码、耗时、响应头与响应体。</p>
 *
 * <p>不做任何伪造：跨域被拦、地址不通、超时都按浏览器原始错误显示，
 * 状态码与耗时来自真实 {@link Response} 与 {@code performance.now()}。</p>
 */
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { msgError, msgSuccess } from '@repo/core'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReSelect from '@repo/ui/re-select'
import ReSegmented from '@repo/ui/re-segmented'
import ReTag from '@repo/ui/re-tag'

/** 键值对行：查询参数与请求头共用。 */
interface KeyValueRow {
  id: number
  key: string
  value: string
}

let rowSeed = 0
const makeRow = (key = '', value = ''): KeyValueRow => ({ id: ++rowSeed, key, value })

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const method = ref<string>('GET')
const url = ref<string>(`${typeof location !== 'undefined' ? location.origin : ''}/`)
const query = ref<KeyValueRow[]>([makeRow()])
const headers = ref<KeyValueRow[]>([makeRow('Accept', 'application/json')])
const body = ref<string>('')

const tab = ref<string>('response')
const TABS = [
  { label: '响应', value: 'response' },
  { label: '代码', value: 'code' },
  { label: '响应头', value: 'headers' },
]

const sending = ref(false)
const status = ref<number | null>(null)
const statusText = ref('')
const durationMs = ref<number | null>(null)
const sizeBytes = ref<number | null>(null)
const responseHeaders = ref<Array<[string, string]>>([])
const responseBody = ref('')
const failure = ref('')
const responseType = ref('')

/** 最近 8 次请求（真实结果）。 */
interface HistoryEntry {
  id: number
  method: string
  url: string
  status: number | null
  durationMs: number | null
  ok: boolean
  at: string
}
const history = ref<HistoryEntry[]>([])
let historySeed = 0

let controller: AbortController | null = null

const bodyDisabled = computed(() => ['GET', 'HEAD'].includes(method.value))

const paramsObject = computed(() => {
  const out: Record<string, string> = {}
  for (const row of query.value) {
    const key = row.key.trim()
    if (key) out[key] = row.value
  }
  return out
})

const headersObject = computed(() => {
  const out: Record<string, string> = {}
  for (const row of headers.value) {
    const key = row.key.trim()
    if (key) out[key] = row.value
  }
  return out
})

/** 拼出最终地址：基础地址 + 查询参数（真实 append 到 URL，不额外编码已存在的部分）。 */
const finalUrl = computed(() => {
  const base = url.value.trim()
  const entries = Object.entries(paramsObject.value)
  if (!entries.length) return base
  try {
    const parsed = new URL(base, typeof location !== 'undefined' ? location.href : undefined)
    for (const [key, value] of entries) parsed.searchParams.set(key, value)
    return parsed.toString()
  } catch {
    return base
  }
})

/** 与配置严格等价的 fetch 代码（代码页签内容）。 */
const generatedCode = computed(() => {
  const target = finalUrl.value || 'https://example.com/api'
  const lines: string[] = ['const response = await fetch(' + JSON.stringify(target) + ', {']
  lines.push(`  method: ${JSON.stringify(method.value)},`)
  const headerEntries = Object.entries(headersObject.value)
  if (headerEntries.length) {
    lines.push('  headers: {')
    for (const [key, value] of headerEntries) lines.push(`    ${JSON.stringify(key)}: ${JSON.stringify(value)},`)
    lines.push('  },')
  }
  if (!bodyDisabled.value && body.value.trim()) {
    lines.push(`  body: ${JSON.stringify(body.value)},`)
  }
  lines.push('})')
  lines.push('const data = await response.json()')
  return lines.join('\n')
})

function addRow(list: KeyValueRow[]): void {
  list.push(makeRow())
}

function removeRow(list: KeyValueRow[], id: number): void {
  const index = list.findIndex((row) => row.id === id)
  if (index >= 0) list.splice(index, 1)
  if (!list.length) list.push(makeRow())
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(2)} MB`
}

function prettyBody(text: string, contentType: string): string {
  // JSON 才美化；HTML / 纯文本保持原样，避免把非 JSON 内容改成无法识别的样子。
  if (!contentType.includes('json')) return text
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

async function send(): Promise<void> {
  const target = finalUrl.value
  if (!target) {
    msgError('请先填写请求地址')
    return
  }
  controller?.abort()
  controller = new AbortController()
  const timer = setTimeout(() => controller?.abort(), 20000)

  sending.value = true
  failure.value = ''
  status.value = null
  statusText.value = ''
  durationMs.value = null
  sizeBytes.value = null
  responseHeaders.value = []
  responseBody.value = ''
  responseType.value = ''

  const startedAt = performance.now()
  try {
    const init: RequestInit = { method: method.value, headers: headersObject.value, signal: controller.signal }
    if (!bodyDisabled.value && body.value.trim()) init.body = body.value
    const response = await fetch(target, init)
    const elapsed = performance.now() - startedAt
    const text = await response.text()

    status.value = response.status
    statusText.value = response.statusText
    durationMs.value = Math.round(elapsed)
    sizeBytes.value = new TextEncoder().encode(text).length
    responseType.value = response.headers.get('content-type') ?? ''
    const collected: Array<[string, string]> = []
    response.headers.forEach((value, key) => collected.push([key, value]))
    responseHeaders.value = collected.sort((a, b) => a[0].localeCompare(b[0]))
    responseBody.value = prettyBody(text, responseType.value)
    tab.value = 'response'

    history.value.unshift({
      id: ++historySeed,
      method: method.value,
      url: target,
      status: response.status,
      durationMs: Math.round(elapsed),
      ok: response.ok,
      at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    })
    history.value = history.value.slice(0, 8)
  } catch (error) {
    const elapsed = Math.round(performance.now() - startedAt)
    const message = error instanceof Error ? error.message : String(error)
    // AbortError 多数是 20s 超时；其余是浏览器的原始网络错误（含跨域被拦）。
    failure.value = message === 'The operation was aborted.' || message === 'signal is aborted without reason'
      ? `请求超时（20s）：${message}`
      : `请求失败：${message}`
    durationMs.value = elapsed
    tab.value = 'response'
    history.value.unshift({
      id: ++historySeed,
      method: method.value,
      url: target,
      status: null,
      durationMs: elapsed,
      ok: false,
      at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
    })
    history.value = history.value.slice(0, 8)
  } finally {
    clearTimeout(timer)
    sending.value = false
  }
}

function abort(): void {
  controller?.abort()
}

function restore(entry: HistoryEntry): void {
  url.value = entry.url
  method.value = entry.method
}

async function copyCode(): Promise<void> {
  const text = generatedCode.value
  try {
    await navigator.clipboard.writeText(text)
    msgSuccess('已复制请求代码')
  } catch {
    msgError('当前环境不允许写剪贴板')
  }
}

const statusType = computed(() => {
  if (status.value == null) return 'info'
  if (status.value >= 500) return 'danger'
  if (status.value >= 400) return 'warning'
  if (status.value >= 300) return 'info'
  return 'success'
})

onBeforeUnmount(() => controller?.abort())
</script>

<template>
  <main class="req-console">
    <header class="req-console__head">
      <div>
        <span class="req-console__eyebrow">HTTP 调试</span>
        <h1>请求调试台</h1>
        <p>左侧改配置，右侧「代码」页签实时同步；点「发送」真实发起请求，回显状态码、耗时与响应体。</p>
      </div>
      <div class="req-console__actions">
        <ReButton v-if="sending" type="danger" @click="abort">取消</ReButton>
        <ReButton type="primary" :loading="sending" @click="send">发送请求</ReButton>
      </div>
    </header>

    <section class="req-console__grid">
      <div class="req-console__panel">
        <h2 class="req-console__title">请求配置</h2>

        <div class="req-console__row req-console__row--method">
          <label class="req-console__field">
            <span>方法</span>
            <ReSelect v-model="method" :options="METHODS.map((item) => ({ label: item, value: item }))" aria-label="请求方法" />
          </label>
          <label class="req-console__field req-console__field--grow">
            <span>地址</span>
            <ReInput v-model="url" placeholder="https://host/path" aria-label="请求地址" />
          </label>
        </div>

        <section class="req-console__section">
          <div class="req-console__section-head">
            <h3>查询参数 <code>{{ Object.keys(paramsObject).length }}</code></h3>
            <ReButton layout="el" @click="addRow(query)">添加</ReButton>
          </div>
          <div v-for="row in query" :key="row.id" class="req-console__kv">
            <ReInput v-model="row.key" placeholder="参数名" :aria-label="`查询参数名 ${row.key || row.id}`" />
            <ReInput v-model="row.value" placeholder="值" :aria-label="`查询参数值 ${row.key || row.id}`" />
            <ReButton layout="square" type="danger" icon="Delete" tip="删除该参数" aria-label="删除该查询参数" @click="removeRow(query, row.id)" />
          </div>
        </section>

        <section class="req-console__section">
          <div class="req-console__section-head">
            <h3>请求头 <code>{{ Object.keys(headersObject).length }}</code></h3>
            <ReButton layout="el" @click="addRow(headers)">添加</ReButton>
          </div>
          <div v-for="row in headers" :key="row.id" class="req-console__kv">
            <ReInput v-model="row.key" placeholder="头名" :aria-label="`请求头名 ${row.key || row.id}`" />
            <ReInput v-model="row.value" placeholder="值" :aria-label="`请求头值 ${row.key || row.id}`" />
            <ReButton layout="square" type="danger" icon="Delete" tip="删除该请求头" aria-label="删除该请求头" @click="removeRow(headers, row.id)" />
          </div>
        </section>

        <section class="req-console__section">
          <div class="req-console__section-head">
            <h3>请求体</h3>
            <span class="req-console__hint">{{ bodyDisabled ? 'GET / HEAD 不带请求体' : '按原文发送' }}</span>
          </div>
          <ReInput
            v-model="body"
            type="textarea"
            :rows="6"
            :disabled="bodyDisabled"
            placeholder='{"name":"demo"}'
            aria-label="请求体"
            class="req-console__body"
          />
        </section>

        <p class="req-console__final">实际请求地址：<code>{{ finalUrl || '（未填写）' }}</code></p>
      </div>

      <div class="req-console__panel">
        <div class="req-console__section-head">
          <h2 class="req-console__title">结果</h2>
          <ReSegmented v-model="tab" :options="TABS" aria-label="结果视图" />
        </div>

        <div class="req-console__meta">
          <ReTag v-if="status != null" :type="statusType">{{ status }} {{ statusText }}</ReTag>
          <ReTag v-else-if="failure" type="danger">请求未完成</ReTag>
          <ReTag v-else type="info">尚未发送</ReTag>
          <span v-if="durationMs != null" class="req-console__stat">耗时 {{ durationMs }} ms</span>
          <span v-if="sizeBytes != null" class="req-console__stat">{{ formatBytes(sizeBytes) }}</span>
          <span v-if="responseType" class="req-console__stat">{{ responseType }}</span>
        </div>

        <template v-if="tab === 'response'">
          <p v-if="failure" class="req-console__error" role="alert">{{ failure }}</p>
          <pre v-else-if="responseBody" class="req-console__pre">{{ responseBody }}</pre>
          <p v-else class="req-console__empty">还没有响应。填好配置后点右上角「发送请求」。</p>
        </template>

        <template v-else-if="tab === 'code'">
          <div class="req-console__section-head">
            <h3>等价代码</h3>
            <ReButton layout="el" @click="copyCode">复制</ReButton>
          </div>
          <pre class="req-console__pre req-console__pre--code">{{ generatedCode }}</pre>
        </template>

        <template v-else>
          <table v-if="responseHeaders.length" class="req-console__table">
            <thead>
              <tr><th scope="col">名称</th><th scope="col">值</th></tr>
            </thead>
            <tbody>
              <tr v-for="[key, value] in responseHeaders" :key="key">
                <td>{{ key }}</td><td>{{ value }}</td>
              </tr>
            </tbody>
          </table>
          <p v-else class="req-console__empty">响应头只在请求成功返回后才有；跨域时浏览器会隐藏大部分头。</p>
        </template>
      </div>
    </section>

    <section class="req-console__history">
      <div class="req-console__section-head">
        <h2 class="req-console__title">最近请求</h2>
        <span class="req-console__hint">点一行回填地址与方法，请求体需自行重填</span>
      </div>
      <ul v-if="history.length" class="req-console__list">
        <li v-for="entry in history" :key="entry.id">
          <button type="button" class="req-console__history-row" @click="restore(entry)">
            <span class="req-console__history-method">{{ entry.method }}</span>
            <code class="req-console__history-url">{{ entry.url }}</code>
            <ReTag :type="entry.ok ? 'success' : 'danger'" size="small">{{ entry.status ?? 'ERR' }}</ReTag>
            <span class="req-console__stat">{{ entry.durationMs }} ms</span>
            <span class="req-console__stat">{{ entry.at }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="req-console__empty">发送一次请求后，这里会记录真实的地址、状态码与耗时。</p>
    </section>
  </main>
</template>

<style scoped>
.req-console {
  max-width: 1360px;
  margin: auto;
  padding: 24px;
  color: var(--text-primary);
}
.req-console__head,
.req-console__section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.req-console__head {
  align-items: flex-start;
  margin-bottom: 20px;
}
.req-console__eyebrow {
  color: var(--brand-500);
  font-size: 12px;
  letter-spacing: 0.4px;
}
.req-console h1 {
  font-size: 26px;
  margin: 6px 0 8px;
}
.req-console h2 {
  font-size: 16px;
  margin: 0;
}
.req-console h3 {
  font-size: 13px;
  margin: 0;
  color: var(--text-secondary);
}
.req-console p {
  font-size: 13px;
  line-height: 1.8;
  color: var(--text-secondary);
  margin: 0;
}
.req-console__actions {
  display: flex;
  gap: 10px;
  flex: none;
}
.req-console__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 18px;
  align-items: start;
}
.req-console__panel {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 18px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  min-width: 0;
}
.req-console__title {
  font-size: 15px;
  margin: 0;
}
.req-console__row {
  display: flex;
  gap: 12px;
}
.req-console__row--method .req-console__field:first-child {
  flex: 0 0 150px;
}
.req-console__field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--text-secondary);
  min-width: 0;
}
.req-console__field--grow {
  flex: 1 1 auto;
}
.req-console__section {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.req-console__kv {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) auto;
  gap: 8px;
  align-items: center;
}
.req-console__hint,
.req-console__stat {
  font-size: 12px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.req-console__final {
  font-size: 12px;
  color: var(--text-tertiary);
  word-break: break-all;
}
.req-console__final code {
  color: var(--text-secondary);
}
.req-console__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.req-console__pre {
  margin: 0;
  padding: 14px;
  max-height: 420px;
  overflow: auto;
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  font-family: var(--font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-primary);
  white-space: pre-wrap;
  word-break: break-word;
}
.req-console__pre--code {
  color: var(--text-secondary);
}
.req-console__error {
  padding: 12px 14px;
  background: color-mix(in srgb, var(--status-error) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--status-error) 32%, transparent);
  border-radius: var(--radius-md);
  color: var(--status-error);
  font-size: 12.5px;
  word-break: break-word;
}
.req-console__empty {
  padding: 20px 0;
  font-size: 12.5px;
  color: var(--text-tertiary);
}
.req-console__table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.req-console__table th,
.req-console__table td {
  padding: 8px 10px;
  text-align: left;
  border-bottom: 1px solid var(--border-subtle);
  vertical-align: top;
  word-break: break-all;
}
.req-console__table th {
  color: var(--text-tertiary);
  font-weight: 600;
}
.req-console__history {
  margin-top: 18px;
  padding: 18px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
}
.req-console__list {
  list-style: none;
  margin: 12px 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.req-console__history-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 9px 12px;
  background: var(--bg-fill);
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  color: var(--text-primary);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}
.req-console__history-row:hover {
  border-color: var(--brand-500);
}
.req-console__history-row:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: 2px;
}
.req-console__history-method {
  flex: 0 0 56px;
  font-weight: 600;
  color: var(--brand-600);
}
.req-console__history-url {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-secondary);
}
@media (max-width: 1080px) {
  .req-console__grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
@media (max-width: 640px) {
  .req-console {
    padding: 16px;
  }
  .req-console__row--method {
    flex-direction: column;
  }
  .req-console__kv {
    grid-template-columns: minmax(0, 1fr) auto;
  }
}
</style>
