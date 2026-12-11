<script setup lang="ts">
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import ReButton from '../ui/ReButton.vue'
import ReCard from '../ui/ReCard.vue'

type SectionKey = 'chat' | 'agents' | 'models' | 'knowledge' | 'runs' | 'settings' | 'usage'
type ContentSection = Exclude<SectionKey, 'chat'>
type VariantKey = 'atlas' | 'studio' | 'signal' | 'canvas' | 'console'
type DisplayState = 'normal' | 'loading' | 'empty' | 'error'
type RecordStatus = 'Active' | 'Attention' | 'Paused'

interface DemoRecord {
  id: string
  name: string
  summary: string
  status: RecordStatus
  owner: string
  updated: string
  metric: string
  scope: string
  tags: string[]
}

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  time: string
}

const variants: { id: VariantKey; name: string; direction: string }[] = [
  { id: 'atlas', name: 'Atlas', direction: '导航台账' },
  { id: 'studio', name: 'Studio', direction: '卡片工作室' },
  { id: 'signal', name: 'Signal', direction: '活动流' },
  { id: 'canvas', name: 'Canvas', direction: '可视画布' },
  { id: 'console', name: 'Console', direction: '紧凑控制台' },
]

const sections: { id: SectionKey; label: string; title: string; subtitle: string; action: string }[] = [
  { id: 'chat', label: 'Chat', title: '会话工作区', subtitle: '在本地演示界面中测试发送、停止、重试与附件操作。', action: '导出会话' },
  { id: 'agents', label: 'Agents', title: 'Agents', subtitle: '查看助手状态、负责人、运行范围与最近变更。', action: '新建 Agent' },
  { id: 'models', label: 'Models', title: 'Models', subtitle: '按供应商与能力维护可用模型。', action: '添加模型' },
  { id: 'knowledge', label: 'Knowledge', title: 'Knowledge', subtitle: '管理知识源、索引状态与覆盖范围。', action: '添加知识源' },
  { id: 'runs', label: 'Runs', title: 'Runs', subtitle: '检查最近运行、耗时、执行上下文与结果。', action: '新建运行' },
  { id: 'settings', label: 'Settings', title: 'Settings', subtitle: '编辑工作区偏好并在当前演示状态中保存。', action: '编辑设置' },
  { id: 'usage', label: 'Usage', title: 'Usage', subtitle: '对照令牌量、请求数、费用和统计范围。', action: '导出用量' },
]

const pageMetrics: Record<ContentSection, { label: string; value: string; hint: string }[]> = {
  agents: [
    { label: '可用 Agent', value: '12', hint: '10 个运行中' },
    { label: '今日运行', value: '248', hint: '较昨日 +18%' },
    { label: '平均耗时', value: '8.4 s', hint: '过去 24 小时' },
  ],
  models: [
    { label: '已接入模型', value: '18', hint: '来自 6 个提供方' },
    { label: '默认路由', value: '4', hint: '按任务类型' },
    { label: '可用率', value: '99.2%', hint: '过去 7 天' },
  ],
  knowledge: [
    { label: '知识源', value: '24', hint: '6 个待同步' },
    { label: '已索引片段', value: '18.6k', hint: '最近同步 4 分钟前' },
    { label: '存储空间', value: '2.4 GB', hint: '共 10 GB' },
  ],
  runs: [
    { label: '今日运行', value: '1,284', hint: '成功率 98.7%' },
    { label: '平均耗时', value: '12.6 s', hint: '较上周 -1.8 s' },
    { label: '等待队列', value: '3', hint: '最长等待 42 秒' },
  ],
  settings: [
    { label: '工作区', value: 'Studio North', hint: '个人工作区' },
    { label: '默认模型', value: 'Claude Sonnet', hint: '自动路由已启用' },
    { label: '保存状态', value: '已同步', hint: '本地演示状态' },
  ],
  usage: [
    { label: '本月令牌', value: '8.42M', hint: '预算使用 62%' },
    { label: '请求数', value: '24,891', hint: '过去 30 天' },
    { label: '预估费用', value: '$128.40', hint: '较上月 -8%' },
  ],
}

const demoRecords = reactive<Record<ContentSection, DemoRecord[]>>({
  agents: [
    { id: 'ag-01', name: 'Research Partner', summary: '收集资料并整理带引用的研究简报。', status: 'Active', owner: 'Mina Chen', updated: '4 分钟前', metric: '42 runs', scope: 'Workspace', tags: ['Research', 'Web'] },
    { id: 'ag-02', name: 'Release Shepherd', summary: '检查变更清单并准备发布说明。', status: 'Active', owner: 'Noah Park', updated: '22 分钟前', metric: '18 runs', scope: 'Engineering', tags: ['Release', 'Git'] },
    { id: 'ag-03', name: 'Support Triage', summary: '对新工单分类并草拟回复。', status: 'Attention', owner: 'Ari Flores', updated: '1 小时前', metric: '7 runs', scope: 'Customer Care', tags: ['Support', 'Drafts'] },
    { id: 'ag-04', name: 'Meeting Notes', summary: '提炼决策、负责人和后续事项。', status: 'Active', owner: 'Mina Chen', updated: '昨天', metric: '31 runs', scope: 'Workspace', tags: ['Notes', 'Calendar'] },
    { id: 'ag-05', name: 'Data Steward', summary: '检查表格字段、格式和异常值。', status: 'Paused', owner: 'Eli Morgan', updated: '昨天', metric: '12 runs', scope: 'Analytics', tags: ['Data', 'Sheets'] },
    { id: 'ag-06', name: 'Product Writer', summary: '把产品变更整理成面向用户的文案。', status: 'Active', owner: 'Noah Park', updated: '2 天前', metric: '26 runs', scope: 'Product', tags: ['Writing', 'Docs'] },
  ],
  models: [
    { id: 'md-01', name: 'Claude Sonnet 4.5', summary: '复杂任务与日常编程的默认平衡模型。', status: 'Active', owner: 'Anthropic', updated: '8 分钟前', metric: '128k ctx', scope: 'Global', tags: ['Reasoning', 'Vision'] },
    { id: 'md-02', name: 'GPT-5.1', summary: '面向分析、编码和工具编排。', status: 'Active', owner: 'OpenAI', updated: '19 分钟前', metric: '256k ctx', scope: 'Global', tags: ['Tools', 'Reasoning'] },
    { id: 'md-03', name: 'Gemini 2.5 Flash', summary: '低延迟多模态批处理路由。', status: 'Active', owner: 'Google', updated: '42 分钟前', metric: '1M ctx', scope: 'Team', tags: ['Fast', 'Vision'] },
    { id: 'md-04', name: 'DeepSeek V3', summary: '成本优化的通用推理备选项。', status: 'Attention', owner: 'DeepSeek', updated: '2 小时前', metric: '64k ctx', scope: 'Team', tags: ['Economy', 'Code'] },
    { id: 'md-05', name: 'Local Embed v2', summary: '为内部文档生成向量表示。', status: 'Paused', owner: 'Workspace', updated: '3 天前', metric: '3.2k dim', scope: 'Private', tags: ['Embedding', 'Local'] },
  ],
  knowledge: [
    { id: 'kb-01', name: 'Product handbook', summary: '产品规范、功能说明与发布记录。', status: 'Active', owner: 'Product', updated: '4 分钟前', metric: '4,182 chunks', scope: 'Workspace', tags: ['Docs', 'Synced'] },
    { id: 'kb-02', name: 'Engineering playbook', summary: '架构决策、服务手册与排障流程。', status: 'Active', owner: 'Platform', updated: '18 分钟前', metric: '8,940 chunks', scope: 'Engineering', tags: ['Git', 'Synced'] },
    { id: 'kb-03', name: 'Customer interviews', summary: '访谈纪要与主题标签。', status: 'Attention', owner: 'Research', updated: '1 小时前', metric: '1,208 chunks', scope: 'Research', tags: ['Audio', 'Review'] },
    { id: 'kb-04', name: 'Brand library', summary: '语气、用词和视觉资产说明。', status: 'Active', owner: 'Brand', updated: '昨天', metric: '646 chunks', scope: 'Workspace', tags: ['PDF', 'Synced'] },
    { id: 'kb-05', name: 'Legacy FAQ', summary: '旧版帮助中心内容，等待归档。', status: 'Paused', owner: 'Customer Care', updated: '5 天前', metric: '2,102 chunks', scope: 'Archived', tags: ['HTML', 'Legacy'] },
  ],
  runs: [
    { id: 'run-4318', name: 'Weekly market scan', summary: '汇总本周竞品公告与产品变化。', status: 'Active', owner: 'Research Partner', updated: '刚刚', metric: '9.2 s', scope: 'Research', tags: ['Complete', 'Scheduled'] },
    { id: 'run-4317', name: 'Support queue digest', summary: '按主题统计 86 条新工单。', status: 'Active', owner: 'Support Triage', updated: '6 分钟前', metric: '14.8 s', scope: 'Customer Care', tags: ['Complete', 'Email'] },
    { id: 'run-4316', name: 'Release checklist', summary: '检查 2 项文档变更并生成摘要。', status: 'Attention', owner: 'Release Shepherd', updated: '21 分钟前', metric: '31.4 s', scope: 'Engineering', tags: ['Needs review', 'Git'] },
    { id: 'run-4315', name: 'Usage reconciliation', summary: '按团队对齐令牌和预算记录。', status: 'Active', owner: 'Data Steward', updated: '47 分钟前', metric: '5.7 s', scope: 'Analytics', tags: ['Complete', 'CSV'] },
    { id: 'run-4314', name: 'Interview themes', summary: '提取 12 份访谈中的常见需求。', status: 'Paused', owner: 'Research Partner', updated: '昨天', metric: '—', scope: 'Research', tags: ['Cancelled', 'Audio'] },
  ],
  settings: [
    { id: 'st-01', name: 'Workspace name', summary: '当前工作区显示名称。', status: 'Active', owner: 'You', updated: '今天 09:14', metric: 'Studio North', scope: 'Workspace', tags: ['General', 'Visible'] },
    { id: 'st-02', name: 'Default model', summary: '新会话默认使用的模型。', status: 'Active', owner: 'You', updated: '昨天', metric: 'Claude Sonnet 4.5', scope: 'Workspace', tags: ['Models', 'Routing'] },
    { id: 'st-03', name: 'Weekly summary', summary: '每周一发送工作区摘要。', status: 'Paused', owner: 'You', updated: '3 天前', metric: 'Monday · 09:00', scope: 'Personal', tags: ['Notifications', 'Email'] },
    { id: 'st-04', name: 'Data retention', summary: '演示保留期限设置。', status: 'Active', owner: 'Admin', updated: '1 周前', metric: '90 days', scope: 'Workspace', tags: ['Privacy', 'Policy'] },
  ],
  usage: [
    { id: 'us-01', name: 'Engineering', summary: '模型调用主要来自代码与发布任务。', status: 'Active', owner: 'Noah Park', updated: '实时', metric: '3.24M tokens', scope: 'This month', tags: ['38% of total', '$48.20'] },
    { id: 'us-02', name: 'Research', summary: '网页检索和长文档分析。', status: 'Active', owner: 'Mina Chen', updated: '实时', metric: '2.81M tokens', scope: 'This month', tags: ['33% of total', '$42.10'] },
    { id: 'us-03', name: 'Customer Care', summary: '工单分类与回复草拟。', status: 'Attention', owner: 'Ari Flores', updated: '实时', metric: '1.62M tokens', scope: 'This month', tags: ['19% of total', '$24.60'] },
    { id: 'us-04', name: 'Product', summary: '规格整理与文档校对。', status: 'Active', owner: 'Eli Morgan', updated: '实时', metric: '0.75M tokens', scope: 'This month', tags: ['10% of total', '$13.50'] },
  ],
})

const messages = reactive<ChatMessage[]>([
  { id: 'msg-1', role: 'user', text: '帮我整理本周研究资料，并列出值得进一步验证的三个结论。', time: '09:42' },
  { id: 'msg-2', role: 'assistant', text: '我会先归纳现有资料，再把结论、依据和待验证问题分开整理。这个预览使用本地演示数据，不会调用真实模型。', time: '09:42' },
  { id: 'msg-3', role: 'assistant', text: '当前资料里有 4 个来源可供引用。你可以继续发送消息，也可以尝试附件和重试操作。', time: '09:43' },
])

const activeVariant = ref<VariantKey>('atlas')
const activeSection = ref<SectionKey>('chat')
const displayState = ref<DisplayState>('normal')
const searchText = ref('')
const statusFilter = ref<'All' | RecordStatus>('All')
const sortKey = ref<keyof DemoRecord>('updated')
const sortAscending = ref(false)
const currentPage = ref(1)
const pageSize = ref(5)
const selectedRecord = ref<DemoRecord | null>(null)
const drawerOpen = ref(false)
const dialogMode = ref<'editor' | 'confirm' | null>(null)
const pendingDeleteId = ref('')
const toastMessage = ref('')
const chatDraft = ref('')
const chatAttachments = ref<string[]>([])
const chatGenerating = ref(false)
const contextTab = ref<'Sources' | 'Run details'>('Sources')
const formError = ref('')
const timerIds: ReturnType<typeof setTimeout>[] = []
const draft = reactive({
  name: '',
  summary: '',
  owner: '',
  metric: '',
  scope: '',
  tags: '',
  status: 'Active' as RecordStatus,
})

let toastTimer: ReturnType<typeof setTimeout> | undefined
let stateTimer: ReturnType<typeof setTimeout> | undefined

const activePage = computed(() => sections.find((section) => section.id === activeSection.value) ?? sections[0])
const contentSection = computed<ContentSection>(() => (activeSection.value === 'chat' ? 'agents' : activeSection.value))
const filteredRecords = computed(() => {
  if (activeSection.value === 'chat') return []
  const query = searchText.value.trim().toLocaleLowerCase()
  const records = demoRecords[activeSection.value].filter((record) => {
    const matchesQuery = !query || JSON.stringify(record).toLocaleLowerCase().includes(query)
    const matchesStatus = statusFilter.value === 'All' || record.status === statusFilter.value
    return matchesQuery && matchesStatus
  })
  const direction = sortAscending.value ? 1 : -1
  return [...records].sort((left, right) =>
    getSortValue(left, sortKey.value).localeCompare(getSortValue(right, sortKey.value), undefined, { numeric: true }) * direction,
  )
})
const pageCount = computed(() => Math.max(1, Math.ceil(filteredRecords.value.length / pageSize.value)))
const pageRecords = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  return filteredRecords.value.slice(start, start + pageSize.value)
})
const firstVisibleRow = computed(() => (filteredRecords.value.length ? (currentPage.value - 1) * pageSize.value + 1 : 0))
const lastVisibleRow = computed(() => Math.min(currentPage.value * pageSize.value, filteredRecords.value.length))
const chatUserMessageCount = computed(() => messages.filter((message) => message.role === 'user').length)

watch(pageCount, (count) => {
  if (currentPage.value > count) currentPage.value = count
})

function getSortValue(record: DemoRecord, key: keyof DemoRecord): string {
  const value = record[key]
  return Array.isArray(value) ? value.join(' ') : String(value)
}

function chooseSection(section: SectionKey): void {
  activeSection.value = section
  searchText.value = ''
  statusFilter.value = 'All'
  currentPage.value = 1
  closeDrawer()
  showToast(`${sections.find((item) => item.id === section)?.label} 演示页已打开`)
}

function chooseState(state: DisplayState): void {
  if (stateTimer) clearTimeout(stateTimer)
  displayState.value = state
  if (state === 'loading') {
    stateTimer = setTimeout(() => {
      if (displayState.value === 'loading') displayState.value = 'normal'
    }, 1700)
  }
}

function retryLoad(): void {
  chooseState('loading')
  showToast('正在重新加载本地演示数据')
}

function updateSearch(value: string): void {
  searchText.value = value
  currentPage.value = 1
}

function changeStatusFilter(value: 'All' | RecordStatus): void {
  statusFilter.value = value
  currentPage.value = 1
}

function updatePageSize(event: Event): void {
  pageSize.value = Number((event.target as HTMLSelectElement).value)
  currentPage.value = 1
}

function changeSort(key: keyof DemoRecord): void {
  if (sortKey.value === key) sortAscending.value = !sortAscending.value
  else {
    sortKey.value = key
    sortAscending.value = true
  }
}

function toggleRecord(record: DemoRecord): void {
  record.status = record.status === 'Active' ? 'Paused' : 'Active'
  showToast(`${record.name} 已${record.status === 'Active' ? '启用' : '暂停'}（本地演示）`)
}

function openDetails(record: DemoRecord): void {
  selectedRecord.value = record
  drawerOpen.value = true
}

function closeDrawer(): void {
  drawerOpen.value = false
  selectedRecord.value = null
}

function openEditor(record?: DemoRecord): void {
  selectedRecord.value = record ?? null
  Object.assign(draft, {
    name: record?.name ?? '',
    summary: record?.summary ?? '',
    owner: record?.owner ?? 'You',
    metric: record?.metric ?? '',
    scope: record?.scope ?? 'Workspace',
    tags: record?.tags.join(', ') ?? '',
    status: record?.status ?? 'Active',
  })
  formError.value = ''
  dialogMode.value = 'editor'
}

function saveRecord(): void {
  const name = draft.name.trim()
  if (!name) {
    formError.value = '请填写名称后再保存。'
    return
  }
  if (activeSection.value === 'chat') return
  const nextRecord: DemoRecord = {
    id: selectedRecord.value?.id ?? `${activeSection.value.slice(0, 2)}-${Date.now()}`,
    name,
    summary: draft.summary.trim() || '演示记录，尚未补充说明。',
    owner: draft.owner.trim() || 'You',
    metric: draft.metric.trim() || '—',
    scope: draft.scope.trim() || 'Workspace',
    tags: draft.tags.split(',').map((tag) => tag.trim()).filter(Boolean),
    status: draft.status,
    updated: '刚刚',
  }
  const records = demoRecords[activeSection.value]
  const existingIndex = records.findIndex((record) => record.id === nextRecord.id)
  if (existingIndex >= 0) records.splice(existingIndex, 1, nextRecord)
  else records.unshift(nextRecord)
  currentPage.value = 1
  dialogMode.value = null
  selectedRecord.value = null
  drawerOpen.value = false
  showToast(`${name} 已保存到当前本地演示`)
}

function requestDelete(record: DemoRecord): void {
  pendingDeleteId.value = record.id
  dialogMode.value = 'confirm'
}

function confirmDelete(): void {
  if (activeSection.value !== 'chat') {
    const records = demoRecords[activeSection.value]
    const index = records.findIndex((record) => record.id === pendingDeleteId.value)
    if (index >= 0) records.splice(index, 1)
  }
  dialogMode.value = null
  pendingDeleteId.value = ''
  closeDrawer()
  showToast('演示记录已移除')
}

function exportRows(): void {
  if (activeSection.value === 'chat') {
    downloadFile('chat-demo.txt', messages.map((message) => `${message.time} ${message.role}: ${message.text}`).join('\n'))
  } else {
    const header = ['ID', 'Name', 'Summary', 'Status', 'Owner', 'Updated', 'Metric', 'Scope', 'Tags']
    const rows = filteredRecords.value.map((record) => [record.id, record.name, record.summary, record.status, record.owner, record.updated, record.metric, record.scope, record.tags.join('; ')])
    downloadFile(`${activeSection.value}-demo.csv`, [header, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n'))
  }
  showToast('已生成演示导出文件')
}

function csvEscape(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

function downloadFile(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function addAttachments(event: Event): void {
  const files = Array.from((event.target as HTMLInputElement).files ?? [])
  chatAttachments.value = [...chatAttachments.value, ...files.map((file) => file.name)]
  ;(event.target as HTMLInputElement).value = ''
  if (files.length) showToast(`${files.length} 个附件已加入本地演示草稿`)
}

function removeAttachment(index: number): void {
  chatAttachments.value.splice(index, 1)
  showToast('附件已从草稿移除')
}

function sendMessage(): void {
  const text = chatDraft.value.trim()
  if (!text && !chatAttachments.value.length) {
    showToast('先输入消息或添加附件')
    return
  }
  const attachmentText = chatAttachments.value.length ? `\n附件：${chatAttachments.value.join(', ')}` : ''
  messages.push({ id: `msg-${Date.now()}`, role: 'user', text: `${text || '请查看附件'}${attachmentText}`, time: nowTime() })
  chatDraft.value = ''
  chatAttachments.value = []
  generateReply()
}

function generateReply(targetId?: string): void {
  if (chatGenerating.value) return
  chatGenerating.value = true
  if (targetId) {
    const target = messages.find((message) => message.id === targetId)
    if (target) target.text = '正在重试本地演示回复…'
  } else {
    messages.push({ id: `msg-${Date.now()}-reply`, role: 'assistant', text: '正在整理本地演示回复…', time: nowTime() })
  }
  const timer = setTimeout(() => {
    const latestAssistant = targetId ? messages.find((message) => message.id === targetId) : [...messages].reverse().find((message) => message.role === 'assistant')
    if (latestAssistant) latestAssistant.text = '这是本地演示回复：资料已按主题整理，并为每条结论保留了可追溯的来源位置。当前交互不会发送网络请求。'
    chatGenerating.value = false
  }, 1100)
  timerIds.push(timer)
}

function stopGeneration(): void {
  if (!chatGenerating.value) return
  const timer = timerIds.pop()
  if (timer) clearTimeout(timer)
  const pending = [...messages].reverse().find((message) => message.role === 'assistant' && message.text.startsWith('正在'))
  if (pending) pending.text = '已停止生成。你可以稍后重试这条消息。'
  chatGenerating.value = false
  showToast('演示生成已停止')
}

function retryChat(messageId: string): void {
  generateReply(messageId)
  showToast('已开始本地演示重试')
}

async function copyMessage(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    showToast('回复已复制')
  } catch {
    showToast('当前浏览器未开放剪贴板权限')
  }
}

function nowTime(): string {
  return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit' }).format(new Date())
}

function showToast(message: string): void {
  toastMessage.value = message
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toastMessage.value = '' }, 2600)
}

onBeforeUnmount(() => {
  if (toastTimer) clearTimeout(toastTimer)
  if (stateTimer) clearTimeout(stateTimer)
  timerIds.forEach(clearTimeout)
})
</script>

<template>
  <div class="variant-preview" :class="`layout-${activeVariant}`">
    <header class="preview-toolbar">
      <div class="preview-identity">
        <span class="preview-mark">A</span>
        <div>
          <strong>AI Workspace</strong>
          <span class="preview-caption">内页版式探索</span>
        </div>
      </div>
      <div class="variant-picker" role="tablist" aria-label="选择内页布局">
        <button
          v-for="variant in variants"
          :key="variant.id"
          type="button"
          role="tab"
          :aria-selected="activeVariant === variant.id"
          :class="{ 'is-active': activeVariant === variant.id }"
          @click="activeVariant = variant.id"
        >
          <span>{{ variant.name }}</span>
          <small>{{ variant.direction }}</small>
        </button>
      </div>
      <div class="state-picker" aria-label="预览页面状态">
        <span>状态</span>
        <button v-for="state in (['normal', 'loading', 'empty', 'error'] as const)" :key="state" type="button" :aria-pressed="displayState === state" :class="{ 'is-active': displayState === state }" @click="chooseState(state)">
          {{ { normal: '正常', loading: '加载', empty: '空态', error: '错误' }[state] }}
        </button>
      </div>
    </header>

    <div class="preview-workbench">
      <nav class="section-nav" aria-label="AI 功能页">
        <div class="nav-heading">WORKSPACE</div>
        <button
          v-for="section in sections"
          :key="section.id"
          type="button"
          :class="{ 'is-active': activeSection === section.id }"
          :aria-current="activeSection === section.id ? 'page' : undefined"
          @click="chooseSection(section.id)"
        >
          <span class="nav-glyph">{{ { chat: '◌', agents: '✳', models: '◇', knowledge: '▤', runs: '↗', settings: '⚙', usage: '▥' }[section.id] }}</span>
          <span>{{ section.label }}</span>
          <span v-if="section.id === 'runs'" class="nav-count">3</span>
        </button>
        <div class="nav-footnote"><span class="status-dot" /> Local preview</div>
      </nav>

      <main class="page-main">
        <header class="page-heading">
          <div>
            <p class="eyebrow">{{ activeVariant }} / {{ activePage.label }}</p>
            <h1>{{ activePage.title }}</h1>
            <p>{{ activePage.subtitle }}</p>
          </div>
          <div class="heading-actions">
            <span class="demo-badge"><span class="status-dot" /> 演示数据 · 不请求后端</span>
            <ReButton v-if="activeSection === 'chat' || activeSection === 'usage'" type="default" size="small" plain @click="exportRows">{{ activePage.action }}</ReButton>
            <ReButton v-else type="primary" size="small" @click="openEditor()">{{ activePage.action }}</ReButton>
          </div>
        </header>

        <div class="content-shell" :class="{ 'has-inspector': activeVariant === 'signal' }">
          <section class="page-content" :aria-label="activePage.title">
            <template v-if="activeSection === 'chat'">
              <div class="chat-layout">
                <aside class="conversation-list">
                  <div class="conversation-list-head">
                    <strong>最近会话</strong>
                    <button type="button" class="icon-button" aria-label="新建会话" @click="messages.splice(0, messages.length); showToast('已新建本地演示会话')">＋</button>
                  </div>
                  <button class="conversation-search" type="button" @click="showToast('会话搜索为本地演示交互')">⌕ <span>搜索会话</span></button>
                  <button class="conversation-item is-selected" type="button"><span class="conversation-dot" /><span><strong>本周研究资料</strong><small>刚刚 · {{ chatUserMessageCount }} 条提问</small></span><span class="more-mark">···</span></button>
                  <button class="conversation-item" type="button" @click="showToast('已切换到演示会话：产品发布准备')"><span class="conversation-dot muted" /><span><strong>产品发布准备</strong><small>昨天 · 8 条消息</small></span></button>
                  <button class="conversation-item" type="button" @click="showToast('已切换到演示会话：客户反馈整理')"><span class="conversation-dot muted" /><span><strong>客户反馈整理</strong><small>周一 · 12 条消息</small></span></button>
                  <div class="conversation-list-foot">本地演示会话不会同步</div>
                </aside>

                <section class="chat-thread" aria-label="对话内容">
                  <div class="thread-header">
                    <div><strong>本周研究资料</strong><span class="model-pill">Claude Sonnet 4.5 <span>⌄</span></span></div>
                    <button type="button" class="text-button" @click="contextTab = contextTab === 'Sources' ? 'Run details' : 'Sources'">{{ contextTab === 'Sources' ? '查看来源' : '查看运行详情' }}</button>
                  </div>
                  <div class="message-list" aria-live="polite">
                    <article v-for="message in messages" :key="message.id" class="message-row" :class="`message-${message.role}`">
                      <div class="message-avatar">{{ message.role === 'user' ? 'Y' : 'A' }}</div>
                      <div class="message-content">
                        <div class="message-meta"><strong>{{ message.role === 'user' ? 'You' : 'Assistant' }}</strong><time>{{ message.time }}</time></div>
                        <p>{{ message.text }}</p>
                        <div v-if="message.role === 'assistant'" class="message-actions">
                          <button type="button" @click="retryChat(message.id)">↻ 重试</button>
                          <button type="button" @click="copyMessage(message.text)">▣ 复制</button>
                          <button type="button" @click="showToast('回复已加入本地收藏')">☆ 收藏</button>
                        </div>
                      </div>
                    </article>
                    <div v-if="chatGenerating" class="generating-note"><span class="loading-pulse" /> 正在生成演示回复<span class="loading-dots">···</span></div>
                  </div>
                  <div class="composer">
                    <div v-if="chatAttachments.length" class="attachment-list">
                      <span v-for="(attachment, index) in chatAttachments" :key="`${attachment}-${index}`" class="attachment-chip">▧ {{ attachment }} <button type="button" :aria-label="`移除${attachment}`" @click="removeAttachment(index)">×</button></span>
                    </div>
                    <textarea v-model="chatDraft" aria-label="输入消息" placeholder="给 AI Workspace 发送消息…" rows="3" @keydown.enter.exact.prevent="sendMessage" />
                    <div class="composer-footer">
                      <div class="composer-tools">
                        <label class="attach-control">＋ 附件<input type="file" multiple @change="addAttachments" /></label>
                        <button type="button" @click="showToast('模型选择：Claude Sonnet 4.5')">模型 <span class="subtle-caret">⌄</span></button>
                        <button type="button" @click="showToast('工具选择已在本地演示中打开')">工具</button>
                      </div>
                      <div class="composer-send">
                        <span>Enter 发送 · Shift+Enter 换行</span>
                        <button v-if="chatGenerating" class="stop-button" type="button" @click="stopGeneration">■ 停止</button>
                        <button v-else class="send-button" type="button" aria-label="发送消息" @click="sendMessage">↑</button>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </template>

            <template v-else>
              <section class="metrics-row" aria-label="指标概览">
                <div v-for="metric in pageMetrics[contentSection]" :key="metric.label" class="metric-item">
                  <span>{{ metric.label }}</span>
                  <strong>{{ metric.value }}</strong>
                  <small>{{ metric.hint }}</small>
                </div>
              </section>

              <section class="record-tools" aria-label="列表筛选">
                <label class="search-field"><span>⌕</span><input :value="searchText" :aria-label="`搜索${activePage.label}`" placeholder="按名称、负责人或标签搜索" @input="updateSearch(($event.target as HTMLInputElement).value)" /><button v-if="searchText" type="button" aria-label="清除搜索" @click="updateSearch('')">×</button></label>
                <div class="filter-chips" aria-label="状态筛选">
                  <button v-for="filter in (['All', 'Active', 'Attention', 'Paused'] as const)" :key="filter" type="button" :aria-pressed="statusFilter === filter" :class="{ 'is-active': statusFilter === filter }" @click="changeStatusFilter(filter)">{{ { All: '全部', Active: '运行中', Attention: '需关注', Paused: '已暂停' }[filter] }}</button>
                </div>
                <button class="export-button" type="button" @click="exportRows">↧ 导出</button>
              </section>

              <div v-if="displayState === 'loading'" class="state-panel loading-panel" role="status"><span class="loading-pulse" /><strong>正在整理演示数据</strong><span>页面会在片刻后自动显示本地内容。</span><div class="skeleton-line wide" /><div class="skeleton-line" /><div class="skeleton-line short" /></div>
              <div v-else-if="displayState === 'error'" class="state-panel error-panel" role="alert"><span class="state-symbol">!</span><strong>暂时无法载入这组演示数据</strong><span>这是一个本地模拟错误，不涉及服务请求。</span><button type="button" class="primary-button" @click="retryLoad">重试载入</button></div>
              <div v-else-if="displayState === 'empty' || filteredRecords.length === 0" class="state-panel empty-panel"><span class="state-symbol">⌕</span><strong>{{ displayState === 'empty' ? '这里暂时没有演示记录' : '没有匹配的结果' }}</strong><span>{{ displayState === 'empty' ? '切回正常状态查看预置内容。' : '试试其他关键词或清除筛选条件。' }}</span><button type="button" class="text-button" @click="chooseState('normal'); updateSearch(''); changeStatusFilter('All')">显示演示数据</button></div>
              <template v-else>
                <div v-if="activeVariant === 'studio'" class="studio-grid">
                  <ReCard v-for="record in pageRecords" :key="record.id" class="record-card studio-card">
                    <template #header><div class="record-card-heading"><span class="record-icon">{{ record.name.slice(0, 1) }}</span><span class="status-pill" :data-status="record.status">{{ { Active: '运行中', Attention: '需关注', Paused: '已暂停' }[record.status] }}</span></div></template>
                    <h2>{{ record.name }}</h2><p class="record-summary">{{ record.summary }}</p>
                    <dl class="record-fields"><div><dt>ID</dt><dd>{{ record.id }}</dd></div><div><dt>负责人</dt><dd>{{ record.owner }}</dd></div><div><dt>最近更新</dt><dd>{{ record.updated }}</dd></div><div><dt>计量</dt><dd>{{ record.metric }}</dd></div><div><dt>范围</dt><dd>{{ record.scope }}</dd></div><div class="tags-field"><dt>标签</dt><dd><span v-for="tag in record.tags" :key="tag" class="tag-chip">{{ tag }}</span></dd></div></dl>
                    <template #footer><div class="card-actions"><button type="button" @click="openDetails(record)">查看详情</button><button type="button" @click="toggleRecord(record)">{{ record.status === 'Active' ? '暂停' : '启用' }}</button><button type="button" class="more-action" :aria-label="`编辑${record.name}`" @click="selectedRecord = record; openEditor(record)">编辑</button></div></template>
                  </ReCard>
                </div>

                <div v-else-if="activeVariant === 'signal'" class="signal-stream">
                  <article v-for="record in pageRecords" :key="record.id" class="signal-record">
                    <div class="signal-marker"><span :data-status="record.status" /></div>
                    <div class="signal-record-main"><div class="signal-title-row"><span class="signal-time">{{ record.updated }}</span><span class="status-pill" :data-status="record.status">{{ { Active: '运行中', Attention: '需关注', Paused: '已暂停' }[record.status] }}</span></div><h2>{{ record.name }}</h2><p>{{ record.summary }}</p><div class="signal-details"><span><b>ID</b>{{ record.id }}</span><span><b>负责人</b>{{ record.owner }}</span><span><b>计量</b>{{ record.metric }}</span><span><b>范围</b>{{ record.scope }}</span></div><div class="tag-list"><span v-for="tag in record.tags" :key="tag" class="tag-chip">{{ tag }}</span></div><div class="signal-actions"><button type="button" @click="openDetails(record)">打开记录 →</button><button type="button" @click="toggleRecord(record)">{{ record.status === 'Active' ? '暂停' : '启用' }}</button><button type="button" @click="openEditor(record)">编辑</button></div></div>
                  </article>
                </div>

                <div v-else-if="activeVariant === 'canvas'" class="canvas-grid">
                  <article v-for="(record, index) in pageRecords" :key="record.id" class="canvas-card" :class="{ 'is-wide': index === 0 || index === 3 }">
                    <div class="canvas-card-top"><span class="canvas-index">{{ record.id }}</span><span class="status-pill" :data-status="record.status">{{ { Active: '运行中', Attention: '需关注', Paused: '已暂停' }[record.status] }}</span></div>
                    <h2>{{ record.name }}</h2><p class="record-summary">{{ record.summary }}</p>
                    <div class="canvas-measure"><span>计量 <strong>{{ record.metric }}</strong></span><span>范围 <strong>{{ record.scope }}</strong></span></div>
                    <div class="canvas-card-bottom"><span>负责人 · {{ record.owner }}</span><span>更新 · {{ record.updated }}</span></div>
                    <div class="tag-list"><span v-for="tag in record.tags" :key="tag" class="tag-chip">{{ tag }}</span></div>
                    <div class="card-actions"><button type="button" @click="openDetails(record)">详情</button><button type="button" @click="toggleRecord(record)">{{ record.status === 'Active' ? '暂停' : '启用' }}</button><button type="button" @click="openEditor(record)">编辑</button></div>
                  </article>
                </div>

                <div v-else class="table-wrap" :class="{ 'is-console': activeVariant === 'console' }">
                  <table class="records-table">
                    <thead><tr>
                      <th><button type="button" @click="changeSort('name')">名称 <span>{{ sortKey === 'name' ? (sortAscending ? '↑' : '↓') : '↕' }}</span></button></th>
                      <th>描述</th>
                      <th><button type="button" @click="changeSort('status')">状态 <span>{{ sortKey === 'status' ? (sortAscending ? '↑' : '↓') : '↕' }}</span></button></th>
                      <th><button type="button" @click="changeSort('owner')">负责人 <span>{{ sortKey === 'owner' ? (sortAscending ? '↑' : '↓') : '↕' }}</span></button></th>
                      <th><button type="button" @click="changeSort('updated')">最近更新 <span>{{ sortKey === 'updated' ? (sortAscending ? '↑' : '↓') : '↕' }}</span></button></th>
                      <th><button type="button" @click="changeSort('metric')">计量 <span>{{ sortKey === 'metric' ? (sortAscending ? '↑' : '↓') : '↕' }}</span></button></th>
                      <th>范围 / 标签</th><th>操作</th>
                    </tr></thead>
                    <tbody><tr v-for="record in pageRecords" :key="record.id">
                      <td><button type="button" class="record-link" @click="openDetails(record)"><strong>{{ record.name }}</strong><small>{{ record.id }}</small></button></td>
                      <td class="description-cell">{{ record.summary }}</td>
                      <td><span class="status-pill" :data-status="record.status">{{ { Active: '运行中', Attention: '需关注', Paused: '已暂停' }[record.status] }}</span></td>
                      <td>{{ record.owner }}</td><td>{{ record.updated }}</td><td>{{ record.metric }}</td>
                      <td><span>{{ record.scope }}</span><small class="table-tags">{{ record.tags.join(' · ') }}</small></td>
                      <td><div class="row-actions"><button type="button" :aria-pressed="record.status === 'Active'" :title="record.status === 'Active' ? '暂停' : '启用'" @click="toggleRecord(record)"><span class="switch-track" :class="{ 'is-on': record.status === 'Active' }"><span /></span></button><button type="button" :aria-label="`查看${record.name}`" @click="openDetails(record)">↗</button><button type="button" :aria-label="`编辑${record.name}`" @click="openEditor(record)">···</button></div></td>
                    </tr></tbody>
                  </table>
                </div>

                <footer class="pagination-bar">
                  <span>显示 {{ firstVisibleRow }}–{{ lastVisibleRow }} 条，共 {{ filteredRecords.length }} 条</span>
                  <div class="pagination-controls"><label>每页<select :value="pageSize" aria-label="每页条数" @change="updatePageSize"><option :value="5">5</option><option :value="10">10</option><option :value="20">20</option></select></label><button type="button" aria-label="上一页" :disabled="currentPage <= 1" @click="currentPage = Math.max(1, currentPage - 1)">‹</button><span>{{ currentPage }} / {{ pageCount }}</span><button type="button" aria-label="下一页" :disabled="currentPage >= pageCount" @click="currentPage = Math.min(pageCount, currentPage + 1)">›</button></div>
                </footer>
              </template>
            </template>
          </section>

          <aside v-if="activeVariant === 'signal'" class="signal-inspector" aria-label="演示活动">
            <div class="inspector-heading"><div><span class="live-mark" /> <strong>活动摘要</strong></div><button type="button" class="icon-button" aria-label="更多活动操作" @click="showToast('活动摘要已刷新（演示）')">↻</button></div>
            <p class="inspector-intro">工作区的最近变化与运行脉冲。</p>
            <div class="activity-item"><span class="activity-dot green" /><div><strong>Agent run completed</strong><p>Research Partner · 12 秒</p><small>刚刚</small></div></div>
            <div class="activity-item"><span class="activity-dot amber" /><div><strong>Review requested</strong><p>Release checklist 等待确认</p><small>21 分钟前</small></div></div>
            <div class="activity-item"><span class="activity-dot blue" /><div><strong>Knowledge synced</strong><p>Engineering playbook 更新 18 段</p><small>34 分钟前</small></div></div>
            <button type="button" class="text-button" @click="showToast('已打开完整活动流演示')">查看全部活动 →</button>
            <div class="inspector-summary"><span>今日请求</span><strong>1,284</strong><small>成功率 98.7%</small></div>
          </aside>
        </div>
      </main>
    </div>

    <Transition name="fade">
      <div v-if="drawerOpen && selectedRecord" class="overlay" @click.self="closeDrawer">
        <aside class="detail-drawer" role="dialog" aria-modal="true" :aria-label="`${selectedRecord.name} 详情`">
          <header><div><span class="eyebrow">{{ activePage.label }} / {{ selectedRecord.id }}</span><h2>{{ selectedRecord.name }}</h2></div><button type="button" class="icon-button" aria-label="关闭详情" @click="closeDrawer">×</button></header>
          <p class="drawer-summary">{{ selectedRecord.summary }}</p>
          <span class="status-pill" :data-status="selectedRecord.status">{{ { Active: '运行中', Attention: '需关注', Paused: '已暂停' }[selectedRecord.status] }}</span>
          <dl class="drawer-fields"><div><dt>记录 ID</dt><dd>{{ selectedRecord.id }}</dd></div><div><dt>负责人</dt><dd>{{ selectedRecord.owner }}</dd></div><div><dt>最近更新</dt><dd>{{ selectedRecord.updated }}</dd></div><div><dt>计量</dt><dd>{{ selectedRecord.metric }}</dd></div><div><dt>范围</dt><dd>{{ selectedRecord.scope }}</dd></div><div><dt>标签</dt><dd><span v-for="tag in selectedRecord.tags" :key="tag" class="tag-chip">{{ tag }}</span></dd></div></dl>
          <div class="drawer-note"><strong>演示状态</strong><p>此详情来自本地 mock 数据。修改只保存在当前页面内存中。</p></div>
          <footer><button type="button" class="danger-button" @click="requestDelete(selectedRecord!)">删除演示记录</button><ReButton type="primary" size="small" @click="openEditor(selectedRecord!)">编辑记录</ReButton></footer>
        </aside>
      </div>
    </Transition>

    <Transition name="fade">
      <div v-if="dialogMode" class="overlay dialog-overlay" @click.self="dialogMode = null">
        <section v-if="dialogMode === 'editor'" class="editor-dialog" role="dialog" aria-modal="true" aria-labelledby="editor-title">
          <header><div><span class="eyebrow">LOCAL DEMO</span><h2 id="editor-title">{{ draft.name ? '编辑演示记录' : activePage.action }}</h2></div><button type="button" class="icon-button" aria-label="关闭表单" @click="dialogMode = null">×</button></header>
          <form @submit.prevent="saveRecord">
            <label class="form-field"><span>名称 <b>*</b></span><input v-model="draft.name" autofocus :aria-invalid="!!formError" placeholder="例如：Research Partner" @input="formError = ''" /><small v-if="formError" class="form-error">{{ formError }}</small></label>
            <label class="form-field"><span>描述</span><textarea v-model="draft.summary" rows="3" placeholder="说明这个项目或记录的用途" /></label>
            <div class="form-row"><label class="form-field"><span>负责人</span><input v-model="draft.owner" placeholder="负责人" /></label><label class="form-field"><span>计量</span><input v-model="draft.metric" placeholder="例如：42 runs" /></label></div>
            <div class="form-row"><label class="form-field"><span>范围</span><input v-model="draft.scope" placeholder="Workspace" /></label><label class="form-field"><span>状态</span><select v-model="draft.status"><option value="Active">运行中</option><option value="Attention">需关注</option><option value="Paused">已暂停</option></select></label></div>
            <label class="form-field"><span>标签</span><input v-model="draft.tags" placeholder="逗号分隔，例如 Research, Web" /></label>
            <p class="form-note">保存只更新当前浏览器中的演示数据，不会写入服务。</p>
            <footer><button type="button" class="secondary-button" @click="dialogMode = null">取消</button><button type="submit" class="primary-button">保存更改</button></footer>
          </form>
        </section>
        <section v-else class="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
          <span class="confirm-symbol">!</span><h2 id="confirm-title">移除这条演示记录？</h2><p>只会从当前页面的本地演示数据中移除，不会影响服务端资料。</p><footer><button type="button" class="secondary-button" @click="dialogMode = null">取消</button><button type="button" class="danger-solid-button" @click="confirmDelete">确认移除</button></footer>
        </section>
      </div>
    </Transition>

    <Transition name="toast"><div v-if="toastMessage" class="toast-message" role="status">✓ {{ toastMessage }}</div></Transition>
  </div>
</template>

<style scoped>
.variant-preview {
  --preview-page: var(--bg-page, #f6f7fb);
  --preview-surface: var(--bg-container, #fff);
  --preview-raised: var(--bg-elevated, #fbfbff);
  --preview-border: var(--border-default, #e3e6ef);
  --preview-soft-border: var(--border-subtle, #eef0f6);
  --preview-text: var(--text-primary, #1f2430);
  --preview-muted: var(--text-secondary, #5c6270);
  --preview-subtle: var(--text-tertiary, #6b7280);
  --preview-brand: var(--brand-500, #6d5dfc);
  --preview-brand-soft: var(--brand-50, #f6f4ff);
  --preview-success: var(--status-success, #2fbf71);
  --preview-warning: var(--status-warning, #f59e0b);
  --preview-error: var(--status-error-text, #9b1c2e);
  min-height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--preview-page);
  color: var(--preview-text);
  font-size: 13px;
}

.preview-toolbar { display: flex; align-items: center; gap: 24px; min-height: 72px; padding: 10px 26px; border-bottom: 1px solid var(--preview-border); background: var(--preview-surface); }
.preview-identity { display: flex; align-items: center; gap: 10px; min-width: 192px; }
.preview-mark { display: grid; place-items: center; width: 34px; height: 34px; border-radius: var(--radius-md, 8px); background: var(--brand-gradient, var(--preview-brand)); color: var(--text-inverse, #fff); font-size: 16px; font-weight: 700; }
.preview-identity strong, .preview-identity .preview-caption { display: block; }
.preview-identity strong { font-size: 13px; }
.preview-caption { margin-top: 3px; color: var(--preview-subtle); font-size: 11px; }
.variant-picker { display: flex; align-self: stretch; align-items: center; gap: 4px; min-width: 0; }
.variant-picker button { display: flex; flex-direction: column; gap: 3px; padding: 8px 12px; border: 1px solid transparent; border-radius: var(--radius-md, 8px); background: transparent; color: var(--preview-muted); cursor: pointer; text-align: left; white-space: nowrap; }
.variant-picker button span { color: var(--preview-text); font-size: 12px; font-weight: 650; }
.variant-picker button small { color: var(--preview-subtle); font-size: 10px; }
.variant-picker button:hover { background: var(--preview-page); }
.variant-picker button.is-active { border-color: var(--preview-border); background: var(--preview-raised); }
.variant-picker button.is-active span { color: var(--preview-brand); }
.state-picker { display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin-left: auto; white-space: nowrap; }
.state-picker > span { margin-right: 4px; color: var(--preview-subtle); font-size: 11px; }
.state-picker button { padding: 6px 8px; border: 1px solid transparent; border-radius: var(--radius-sm, 6px); background: transparent; color: var(--preview-muted); cursor: pointer; font-size: 11px; }
.state-picker button.is-active { border-color: var(--preview-border); background: var(--preview-page); color: var(--preview-text); }

.preview-workbench { display: grid; flex: 1; min-height: 0; grid-template-columns: 176px minmax(0, 1fr); }
.section-nav { display: flex; flex-direction: column; gap: 4px; padding: 22px 12px 16px; border-right: 1px solid var(--preview-border); background: var(--preview-surface); }
.nav-heading { padding: 0 11px 10px; color: var(--preview-subtle); font-size: 9px; font-weight: 700; letter-spacing: .12em; }
.section-nav > button { display: flex; align-items: center; gap: 10px; min-height: 37px; padding: 0 10px; border: 0; border-radius: var(--radius-md, 8px); background: transparent; color: var(--preview-muted); cursor: pointer; text-align: left; }
.section-nav > button:hover { background: var(--preview-page); color: var(--preview-text); }
.section-nav > button.is-active { background: var(--preview-brand-soft); color: var(--preview-brand); font-weight: 650; }
.nav-glyph { width: 18px; color: currentColor; font-size: 15px; text-align: center; }
.nav-count { display: grid; place-items: center; min-width: 18px; height: 18px; margin-left: auto; border-radius: 9px; background: var(--preview-page); color: var(--preview-muted); font-size: 10px; }
.nav-footnote { display: flex; align-items: center; gap: 7px; margin: auto 6px 0; padding-top: 14px; border-top: 1px solid var(--preview-soft-border); color: var(--preview-subtle); font-size: 10px; }
.status-dot { display: inline-block; width: 7px; height: 7px; flex: none; border-radius: 50%; background: var(--preview-success); }
.page-main { min-width: 0; padding: 28px 30px 38px; }
.page-heading { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
.eyebrow { margin: 0 0 7px; color: var(--preview-subtle); font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.page-heading h1 { margin: 0; font-size: 23px; font-weight: 650; letter-spacing: -.035em; }
.page-heading p:not(.eyebrow) { margin: 7px 0 0; color: var(--preview-muted); font-size: 12px; }
.heading-actions { display: flex; align-items: center; gap: 12px; flex: none; }
.demo-badge { display: inline-flex; align-items: center; gap: 7px; color: var(--preview-muted); font-size: 10px; white-space: nowrap; }
.heading-actions :deep(.re-button) { min-height: 31px; padding: 0 11px; font-size: 11px; }
.heading-actions :deep(.re-button--primary:not(.is-link)) { background: var(--preview-brand); }
.heading-actions :deep(.re-button--primary:not(.is-link):hover) { background: var(--brand-600, #5a4bd9); }
.heading-actions :deep(.re-button--default) { border-color: var(--preview-border); color: var(--preview-text); }
.content-shell { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 20px; }
.page-content { min-width: 0; }
.metrics-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 20px; }
.metric-item { display: grid; gap: 5px; min-width: 0; padding: 14px 16px; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }
.metric-item > span { color: var(--preview-muted); font-size: 11px; }
.metric-item strong { font-size: 21px; font-weight: 650; letter-spacing: -.025em; }
.metric-item small { color: var(--preview-subtle); font-size: 10px; }
.record-tools { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
.search-field { display: flex; align-items: center; gap: 8px; width: min(300px, 38%); height: 34px; padding: 0 10px; border: 1px solid var(--preview-border); border-radius: var(--radius-md, 8px); background: var(--preview-surface); color: var(--preview-subtle); }
.search-field input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--preview-text); font: inherit; font-size: 11px; }
.search-field input::placeholder { color: var(--preview-subtle); }
.search-field > button { border: 0; background: transparent; color: var(--preview-subtle); cursor: pointer; }
.filter-chips { display: flex; align-items: center; gap: 4px; min-width: 0; overflow-x: auto; }
.filter-chips button { padding: 6px 9px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--preview-muted); cursor: pointer; font-size: 10px; white-space: nowrap; }
.filter-chips button.is-active { background: var(--preview-brand-soft); color: var(--preview-brand); }
.export-button, .text-button { border: 0; background: transparent; color: var(--preview-muted); cursor: pointer; font: inherit; font-size: 11px; white-space: nowrap; }
.export-button { margin-left: auto; }
.export-button:hover, .text-button:hover { color: var(--preview-brand); }
.table-wrap { overflow: auto; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }
.records-table { width: 100%; border-collapse: collapse; text-align: left; }
.records-table th { height: 40px; padding: 0 11px; border-bottom: 1px solid var(--preview-border); background: var(--preview-raised); color: var(--preview-subtle); font-size: 10px; font-weight: 600; white-space: nowrap; }
.records-table th button { display: inline-flex; align-items: center; gap: 5px; padding: 0; border: 0; background: transparent; color: inherit; cursor: pointer; font: inherit; }
.records-table th button:hover { color: var(--preview-brand); }
.records-table td { max-width: 220px; padding: 11px; border-bottom: 1px solid var(--preview-soft-border); color: var(--preview-muted); font-size: 10px; vertical-align: middle; }
.records-table tbody tr:last-child td { border-bottom: 0; }
.records-table tbody tr:hover { background: color-mix(in srgb, var(--preview-brand-soft) 35%, transparent); }
.records-table td small { display: block; margin-top: 4px; color: var(--preview-subtle); font-size: 9px; }
.record-link { display: grid; gap: 4px; padding: 0; border: 0; background: transparent; color: var(--preview-text); cursor: pointer; text-align: left; }
.record-link strong { max-width: 170px; overflow: hidden; font-size: 10px; font-weight: 650; text-overflow: ellipsis; white-space: nowrap; }
.record-link:hover strong { color: var(--preview-brand); }
.description-cell { min-width: 180px; line-height: 1.5; }
.table-tags { max-width: 140px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.status-pill { display: inline-flex; align-items: center; min-height: 21px; padding: 0 8px; border-radius: 999px; background: var(--preview-page); color: var(--preview-muted); font-size: 9px; white-space: nowrap; }
.status-pill[data-status='Active'] { background: color-mix(in srgb, var(--preview-success) 13%, var(--preview-surface)); color: color-mix(in srgb, var(--preview-success) 72%, var(--preview-text)); }
.status-pill[data-status='Attention'] { background: color-mix(in srgb, var(--preview-warning) 16%, var(--preview-surface)); color: color-mix(in srgb, var(--preview-warning) 70%, var(--preview-text)); }
.status-pill[data-status='Paused'] { background: var(--preview-page); color: var(--preview-subtle); }
.row-actions { display: flex; align-items: center; justify-content: flex-end; gap: 5px; }
.row-actions button { display: grid; place-items: center; min-width: 24px; height: 25px; padding: 0 4px; border: 0; border-radius: var(--radius-sm, 6px); background: transparent; color: var(--preview-subtle); cursor: pointer; }
.row-actions button:hover { background: var(--preview-page); color: var(--preview-brand); }
.switch-track { display: inline-flex; align-items: center; width: 25px; height: 14px; padding: 2px; border-radius: 9px; background: var(--preview-border); transition: background .18s ease; }
.switch-track > span { width: 10px; height: 10px; border-radius: 50%; background: var(--preview-surface); transition: transform .18s ease; }
.switch-track.is-on { background: var(--preview-brand); }
.switch-track.is-on > span { transform: translateX(11px); }
.pagination-bar { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 2px 0; color: var(--preview-subtle); font-size: 10px; }
.pagination-controls { display: flex; align-items: center; gap: 8px; }
.pagination-controls label { display: flex; align-items: center; gap: 5px; }
.pagination-controls select { padding: 4px 5px; border: 1px solid var(--preview-border); border-radius: var(--radius-sm, 6px); background: var(--preview-surface); color: var(--preview-text); }
.pagination-controls button, .icon-button { display: grid; place-items: center; width: 27px; height: 27px; border: 1px solid var(--preview-border); border-radius: var(--radius-sm, 6px); background: var(--preview-surface); color: var(--preview-muted); cursor: pointer; font-size: 15px; }
.pagination-controls button:hover:not(:disabled), .icon-button:hover { border-color: var(--preview-brand); color: var(--preview-brand); }
.pagination-controls button:disabled { opacity: .42; cursor: default; }
.state-panel { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px; min-height: 250px; padding: 24px; border: 1px dashed var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); text-align: center; }
.state-panel strong { font-size: 13px; }
.state-panel > span:not(.loading-pulse):not(.state-symbol) { color: var(--preview-subtle); font-size: 11px; }
.state-symbol { display: grid; place-items: center; width: 34px; height: 34px; margin-bottom: 3px; border-radius: 50%; background: var(--preview-page); color: var(--preview-muted); font-size: 18px; }
.error-panel .state-symbol, .confirm-symbol { background: color-mix(in srgb, var(--preview-error) 10%, var(--preview-surface)); color: var(--preview-error); }
.primary-button, .secondary-button, .danger-button, .danger-solid-button { min-height: 31px; padding: 0 12px; border: 1px solid var(--preview-border); border-radius: var(--radius-md, 8px); background: var(--preview-surface); color: var(--preview-text); cursor: pointer; font: inherit; font-size: 11px; }
.primary-button { border-color: var(--preview-brand); background: var(--preview-brand); color: var(--text-inverse, #fff); }
.skeleton-line { width: 66%; height: 8px; margin-top: 8px; border-radius: 6px; background: var(--preview-page); animation: shimmer 1s ease-in-out infinite alternate; }
.skeleton-line.wide { width: 80%; margin-top: 14px; }
.skeleton-line.short { width: 42%; }
@keyframes shimmer { to { opacity: .45; } }

.studio-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.studio-card { min-width: 0; }
.studio-card :deep(.koi-card__header) { padding: 11px 15px; }
.studio-card :deep(.koi-card__body) { padding: 15px; }
.studio-card :deep(.koi-card__footer) { padding: 8px 13px; }
.record-card-heading { display: flex; align-items: center; justify-content: space-between; }
.record-icon { display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--radius-md, 8px); background: var(--preview-brand-soft); color: var(--preview-brand); font-weight: 700; }
.studio-card h2, .canvas-card h2, .signal-record h2 { margin: 0; color: var(--preview-text); font-size: 14px; font-weight: 650; }
.record-summary { min-height: 32px; margin: 6px 0 13px; color: var(--preview-muted); font-size: 11px; line-height: 1.5; }
.record-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; margin: 0; }
.record-fields > div { min-width: 0; }
.record-fields dt { margin-bottom: 4px; color: var(--preview-subtle); font-size: 9px; }
.record-fields dd { margin: 0; color: var(--preview-text); font-size: 10px; overflow-wrap: anywhere; }
.record-fields .tags-field { grid-column: 1 / -1; }
.tag-chip { display: inline-block; margin: 2px 4px 2px 0; padding: 3px 6px; border-radius: 5px; background: var(--preview-page); color: var(--preview-muted); font-size: 9px; }
.card-actions { display: flex; align-items: center; gap: 11px; }
.card-actions button, .signal-actions button { padding: 4px 0; border: 0; background: transparent; color: var(--preview-muted); cursor: pointer; font: inherit; font-size: 10px; }
.card-actions button:hover, .signal-actions button:hover { color: var(--preview-brand); }
.card-actions .more-action { margin-left: auto; }

.signal-stream { position: relative; display: grid; gap: 0; padding: 2px 0 0 16px; }
.signal-stream::before { position: absolute; top: 14px; bottom: 14px; left: 5px; width: 1px; background: var(--preview-border); content: ''; }
.signal-record { position: relative; display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 12px; padding: 5px 0 20px; }
.signal-marker { position: relative; z-index: 1; display: flex; justify-content: center; padding-top: 5px; }
.signal-marker span { width: 10px; height: 10px; border: 2px solid var(--preview-surface); border-radius: 50%; background: var(--preview-brand); box-shadow: 0 0 0 1px var(--preview-border); }
.signal-marker span[data-status='Attention'] { background: var(--preview-warning); }
.signal-marker span[data-status='Paused'] { background: var(--preview-subtle); }
.signal-record-main { padding: 15px 17px; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }
.signal-title-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.signal-time { color: var(--preview-subtle); font-size: 10px; }
.signal-record h2 { margin-bottom: 5px; }
.signal-record p { margin: 0; color: var(--preview-muted); font-size: 11px; line-height: 1.5; }
.signal-details { display: flex; flex-wrap: wrap; gap: 9px 18px; margin-top: 14px; color: var(--preview-text); font-size: 10px; }
.signal-details span { display: inline-flex; gap: 5px; }
.signal-details b { color: var(--preview-subtle); font-size: 9px; font-weight: 500; }
.tag-list { display: flex; flex-wrap: wrap; margin-top: 7px; }
.signal-actions { display: flex; gap: 15px; margin-top: 9px; padding-top: 9px; border-top: 1px solid var(--preview-soft-border); }
.has-inspector { grid-template-columns: minmax(0, 1fr) 240px; }
.signal-inspector { position: sticky; top: 12px; min-width: 0; padding: 15px; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }
.inspector-heading { display: flex; align-items: center; justify-content: space-between; }
.inspector-heading > div { display: flex; align-items: center; gap: 7px; font-size: 11px; }
.live-mark { width: 7px; height: 7px; border-radius: 50%; background: var(--preview-success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--preview-success) 12%, transparent); }
.inspector-heading .icon-button { width: 24px; height: 24px; }
.inspector-intro { margin: 9px 0 15px; color: var(--preview-subtle); font-size: 10px; line-height: 1.5; }
.activity-item { display: grid; grid-template-columns: 9px 1fr; gap: 8px; padding: 11px 0; border-top: 1px solid var(--preview-soft-border); }
.activity-dot { width: 7px; height: 7px; margin-top: 4px; border-radius: 50%; background: var(--preview-subtle); }
.activity-dot.green { background: var(--preview-success); }.activity-dot.amber { background: var(--preview-warning); }.activity-dot.blue { background: #0ea5e9; }
.activity-item strong { font-size: 10px; font-weight: 600; }
.activity-item p, .activity-item small { display: block; margin: 4px 0 0; color: var(--preview-subtle); font-size: 9px; line-height: 1.4; }
.inspector-summary { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: 5px; margin-top: 18px; padding: 14px 0 0; border-top: 1px solid var(--preview-border); }
.inspector-summary span, .inspector-summary small { color: var(--preview-subtle); font-size: 9px; }.inspector-summary strong { font-size: 20px; }.inspector-summary small { grid-column: 1 / -1; }

.canvas-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-auto-flow: dense; gap: 12px; }
.canvas-card { display: flex; flex-direction: column; min-width: 0; min-height: 230px; padding: 15px; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }
.canvas-card.is-wide { grid-column: span 2; }
.canvas-card-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 13px; }
.canvas-index { color: var(--preview-subtle); font-family: var(--el-font-family-monospace, monospace); font-size: 9px; }
.canvas-card h2 { font-size: 13px; }
.canvas-card .record-summary { min-height: auto; }
.canvas-measure { display: flex; flex-wrap: wrap; gap: 8px 20px; margin: auto 0 12px; padding: 10px 0; border-top: 1px solid var(--preview-soft-border); border-bottom: 1px solid var(--preview-soft-border); color: var(--preview-subtle); font-size: 9px; }
.canvas-measure span { display: grid; gap: 4px; }.canvas-measure strong { color: var(--preview-text); font-size: 11px; font-weight: 600; }
.canvas-card-bottom { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; color: var(--preview-subtle); font-size: 9px; }
.canvas-card .card-actions { margin-top: 9px; padding-top: 8px; border-top: 1px solid var(--preview-soft-border); }
.is-console .records-table th { height: 33px; padding: 0 8px; font-family: var(--el-font-family-monospace, monospace); font-size: 9px; }
.is-console .records-table td { padding: 8px; font-size: 9px; }
.is-console .record-link strong { font-family: var(--el-font-family-monospace, monospace); font-size: 9px; }

.chat-layout { display: grid; grid-template-columns: 222px minmax(0, 1fr); min-height: 610px; overflow: hidden; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }
.conversation-list { display: flex; flex-direction: column; min-width: 0; padding: 15px 10px; border-right: 1px solid var(--preview-border); background: var(--preview-raised); }
.conversation-list-head { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 12px; font-size: 11px; }
.conversation-list-head .icon-button { width: 25px; height: 25px; }
.conversation-search { display: flex; align-items: center; gap: 8px; height: 31px; padding: 0 9px; border: 1px solid var(--preview-border); border-radius: var(--radius-md, 8px); background: var(--preview-surface); color: var(--preview-subtle); cursor: pointer; text-align: left; }
.conversation-search span { font-size: 10px; }
.conversation-item { display: flex; align-items: flex-start; gap: 8px; margin-top: 7px; padding: 9px 7px; border: 0; border-radius: var(--radius-md, 8px); background: transparent; color: var(--preview-muted); cursor: pointer; text-align: left; }
.conversation-item:hover, .conversation-item.is-selected { background: var(--preview-surface); }
.conversation-dot { width: 7px; height: 7px; flex: none; margin-top: 4px; border-radius: 50%; background: var(--preview-brand); }.conversation-dot.muted { background: var(--preview-border); }
.conversation-item > span:nth-child(2) { display: grid; min-width: 0; gap: 5px; }.conversation-item strong { overflow: hidden; color: var(--preview-text); font-size: 10px; font-weight: 550; text-overflow: ellipsis; white-space: nowrap; }.conversation-item small { color: var(--preview-subtle); font-size: 9px; }
.more-mark { margin-left: auto; color: var(--preview-subtle); }
.conversation-list-foot { margin-top: auto; padding: 12px 5px 0; border-top: 1px solid var(--preview-border); color: var(--preview-subtle); font-size: 9px; }
.chat-thread { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.thread-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 51px; padding: 0 18px; border-bottom: 1px solid var(--preview-soft-border); }
.thread-header > div { display: flex; align-items: center; gap: 9px; min-width: 0; }.thread-header strong { overflow: hidden; font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
.model-pill { display: inline-flex; align-items: center; gap: 8px; padding: 5px 8px; border: 1px solid var(--preview-border); border-radius: 999px; color: var(--preview-muted); font-size: 9px; white-space: nowrap; }
.message-list { flex: 1; min-height: 300px; overflow: auto; padding: 15px 20px; }
.message-row { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 10px; margin: 0 auto 18px; max-width: 720px; }
.message-avatar { display: grid; place-items: center; width: 25px; height: 25px; border-radius: 8px; background: var(--preview-brand-soft); color: var(--preview-brand); font-size: 10px; font-weight: 700; }.message-user .message-avatar { background: var(--preview-page); color: var(--preview-muted); }
.message-content { min-width: 0; }.message-meta { display: flex; align-items: baseline; gap: 8px; margin: 1px 0 7px; }.message-meta strong { font-size: 10px; }.message-meta time { color: var(--preview-subtle); font-size: 9px; }.message-content p { margin: 0; color: var(--preview-text); font-size: 11px; line-height: 1.65; white-space: pre-wrap; }
.message-actions { display: flex; gap: 11px; margin-top: 9px; }.message-actions button { padding: 2px 0; border: 0; background: transparent; color: var(--preview-subtle); cursor: pointer; font-size: 9px; }.message-actions button:hover { color: var(--preview-brand); }
.generating-note { display: flex; align-items: center; gap: 8px; max-width: 720px; margin: 0 auto; color: var(--preview-subtle); font-size: 10px; }.loading-pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--preview-brand); animation: pulse 1s ease infinite; }.loading-dots { letter-spacing: 2px; animation: blink 1s steps(2, start) infinite; }
@keyframes pulse { 50% { opacity: .3; transform: scale(.8); } }@keyframes blink { to { visibility: hidden; } }
.composer { margin: 0 17px 16px; padding: 10px 12px 8px; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }.composer textarea { display: block; width: 100%; min-height: 52px; resize: vertical; border: 0; outline: 0; background: transparent; color: var(--preview-text); font: inherit; font-size: 11px; line-height: 1.5; }.composer textarea::placeholder { color: var(--preview-subtle); }
.composer-footer, .composer-tools, .composer-send { display: flex; align-items: center; }.composer-footer { justify-content: space-between; gap: 12px; margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--preview-soft-border); }.composer-tools { flex-wrap: wrap; gap: 5px; }.composer-tools button, .attach-control { display: inline-flex; align-items: center; gap: 4px; padding: 5px 7px; border: 0; border-radius: var(--radius-sm, 6px); background: transparent; color: var(--preview-muted); cursor: pointer; font: inherit; font-size: 9px; }.composer-tools button:hover, .attach-control:hover { background: var(--preview-page); color: var(--preview-brand); }.attach-control input { display: none; }.subtle-caret { color: var(--preview-subtle); }.composer-send { gap: 10px; }.composer-send > span { color: var(--preview-subtle); font-size: 8px; white-space: nowrap; }.send-button, .stop-button { display: grid; place-items: center; min-width: 30px; height: 28px; border: 0; border-radius: var(--radius-md, 8px); background: var(--preview-brand); color: var(--text-inverse, #fff); cursor: pointer; }.send-button { font-size: 16px; }.stop-button { padding: 0 8px; background: var(--preview-page); color: var(--preview-text); font-size: 9px; }
.attachment-list { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 8px; }.attachment-chip { display: inline-flex; align-items: center; gap: 5px; padding: 4px 7px; border: 1px solid var(--preview-border); border-radius: var(--radius-sm, 6px); color: var(--preview-muted); font-size: 9px; }.attachment-chip button { padding: 0; border: 0; background: transparent; color: var(--preview-subtle); cursor: pointer; font-size: 13px; }

.overlay { position: fixed; z-index: 1200; inset: 0; display: flex; justify-content: flex-end; background: var(--overlay-bg, rgba(15, 18, 33, .48)); }
.detail-drawer { display: flex; flex-direction: column; width: min(430px, 94vw); height: 100%; padding: 24px; overflow-y: auto; background: var(--preview-surface); box-shadow: var(--shadow-overlay, 0 12px 32px rgba(15, 18, 33, .24)); }
.detail-drawer > header, .editor-dialog > header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }.detail-drawer h2, .editor-dialog h2, .confirm-dialog h2 { margin: 0; font-size: 18px; font-weight: 650; letter-spacing: -.02em; }.drawer-summary { margin: 18px 0 12px; color: var(--preview-muted); font-size: 12px; line-height: 1.6; }
.drawer-fields { display: grid; gap: 0; margin: 20px 0; border-top: 1px solid var(--preview-border); }.drawer-fields > div { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 10px; padding: 12px 0; border-bottom: 1px solid var(--preview-soft-border); }.drawer-fields dt { color: var(--preview-subtle); font-size: 10px; }.drawer-fields dd { margin: 0; color: var(--preview-text); font-size: 11px; overflow-wrap: anywhere; }.drawer-note { margin-top: auto; padding: 13px; border-radius: var(--radius-md, 8px); background: var(--preview-page); }.drawer-note strong { font-size: 10px; }.drawer-note p { margin: 5px 0 0; color: var(--preview-muted); font-size: 10px; line-height: 1.5; }.detail-drawer > footer, .editor-dialog form > footer, .confirm-dialog footer { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 20px; padding-top: 15px; border-top: 1px solid var(--preview-border); }.detail-drawer > footer { justify-content: space-between; }.detail-drawer > footer :deep(.re-button), .editor-dialog form > footer :deep(.re-button) { min-height: 32px; padding: 0 13px; }
.danger-button { color: var(--preview-error); }.danger-button:hover { border-color: var(--preview-error); }.danger-solid-button { border-color: var(--preview-error); background: var(--preview-error); color: white; }
.dialog-overlay { align-items: center; justify-content: center; padding: 20px; }.editor-dialog, .confirm-dialog { width: min(520px, 100%); max-height: min(90vh, 800px); overflow-y: auto; padding: 23px; border: 1px solid var(--preview-border); border-radius: var(--radius-xl, 16px); background: var(--preview-surface); box-shadow: var(--shadow-overlay, 0 12px 32px rgba(15, 18, 33, .24)); }.editor-dialog form { margin-top: 17px; }.form-field { display: grid; gap: 6px; min-width: 0; margin-bottom: 12px; color: var(--preview-muted); font-size: 10px; }.form-field > span b { color: var(--preview-error); }.form-field input, .form-field textarea, .form-field select { width: 100%; box-sizing: border-box; min-height: 34px; padding: 7px 9px; border: 1px solid var(--preview-border); border-radius: var(--radius-md, 8px); outline-color: var(--preview-brand); background: var(--preview-surface); color: var(--preview-text); font: inherit; font-size: 11px; }.form-field textarea { resize: vertical; }.form-field input[aria-invalid='true'] { border-color: var(--preview-error); }.form-error { color: var(--preview-error); font-size: 10px; }.form-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }.form-note { margin: 3px 0 0; color: var(--preview-subtle); font-size: 9px; }.confirm-dialog { width: min(380px, 100%); text-align: center; }.confirm-symbol { display: grid; place-items: center; width: 38px; height: 38px; margin: 0 auto 13px; border-radius: 50%; font-size: 18px; font-weight: 700; }.confirm-dialog p { color: var(--preview-muted); font-size: 11px; line-height: 1.6; }.confirm-dialog footer { justify-content: center; }.toast-message { position: fixed; z-index: 1300; right: 24px; bottom: 24px; max-width: min(420px, calc(100vw - 32px)); padding: 11px 15px; border: 1px solid var(--preview-border); border-radius: var(--radius-md, 8px); background: var(--preview-surface); color: var(--preview-text); box-shadow: var(--shadow-md, 0 4px 12px rgba(15, 18, 33, .06)); font-size: 11px; }
.fade-enter-active, .fade-leave-active, .toast-enter-active, .toast-leave-active { transition: opacity .16s ease, transform .16s ease; }.fade-enter-from, .fade-leave-to, .toast-enter-from, .toast-leave-to { opacity: 0; }.toast-enter-from, .toast-leave-to { transform: translateY(5px); }

.layout-studio .preview-workbench { grid-template-columns: minmax(0, 1fr); }.layout-studio .section-nav { flex-direction: row; align-items: center; gap: 3px; padding: 13px 25px; border-right: 0; border-bottom: 1px solid var(--preview-border); }.layout-studio .nav-heading, .layout-studio .nav-footnote { display: none; }.layout-studio .section-nav > button { min-height: 32px; padding: 0 10px; }.layout-studio .nav-glyph { display: none; }.layout-studio .page-main { padding-top: 24px; }.layout-studio .page-heading { align-items: center; }.layout-studio .metrics-row { grid-template-columns: repeat(3, minmax(0, 1fr)); }.layout-studio .metric-item { grid-template-columns: 1fr auto; align-items: baseline; }.layout-studio .metric-item strong { grid-column: 2; grid-row: 1 / span 2; }.layout-studio .metric-item small { grid-column: 1; }
.layout-signal .preview-workbench { grid-template-columns: 158px minmax(0, 1fr); }.layout-signal .section-nav { padding-inline: 9px; }.layout-signal .section-nav > button { min-height: 34px; gap: 7px; font-size: 11px; }.layout-signal .page-main { padding: 23px; }.layout-signal .page-heading { align-items: flex-start; }.layout-signal .metrics-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; padding: 5px 0 16px; border-bottom: 1px solid var(--preview-border); }.layout-signal .metric-item { border: 0; border-radius: 0; background: transparent; }.layout-signal .metric-item + .metric-item { border-left: 1px solid var(--preview-border); }
.layout-canvas .preview-workbench { grid-template-columns: minmax(0, 1fr); }.layout-canvas .section-nav { flex-direction: row; align-items: center; gap: 5px; padding: 14px 25px; border-right: 0; border-bottom: 1px solid var(--preview-border); background: var(--preview-page); }.layout-canvas .nav-heading, .layout-canvas .nav-footnote { display: none; }.layout-canvas .section-nav > button { flex-direction: column; justify-content: center; gap: 4px; min-width: 74px; min-height: 52px; padding: 5px 7px; font-size: 9px; }.layout-canvas .nav-glyph { width: auto; font-size: 16px; }.layout-canvas .page-main { padding: 24px 34px 42px; }.layout-canvas .metrics-row { grid-template-columns: auto auto auto; justify-content: start; gap: 28px; }.layout-canvas .metric-item { min-width: 145px; border: 0; border-left: 2px solid var(--preview-brand); border-radius: 0; background: transparent; }.layout-canvas .record-tools { padding: 9px; border: 1px solid var(--preview-border); border-radius: var(--radius-lg, 12px); background: var(--preview-surface); }.layout-canvas .canvas-card { min-height: 246px; padding: 17px; }
.layout-console { background: var(--preview-page); }.layout-console .preview-toolbar { min-height: 58px; gap: 15px; padding-inline: 16px; }.layout-console .preview-mark { width: 27px; height: 27px; border-radius: 5px; font-size: 12px; }.layout-console .preview-identity { min-width: 154px; }.layout-console .variant-picker button { padding: 6px 8px; }.layout-console .variant-picker button small { display: none; }.layout-console .state-picker button { padding: 4px 6px; }.layout-console .preview-workbench { grid-template-columns: 132px minmax(0, 1fr); }.layout-console .section-nav { gap: 1px; padding: 14px 7px; background: var(--preview-raised); }.layout-console .section-nav > button { min-height: 30px; gap: 6px; padding-inline: 7px; border-radius: 4px; font-family: var(--el-font-family-monospace, monospace); font-size: 10px; }.layout-console .nav-heading { padding-inline: 7px; font-family: var(--el-font-family-monospace, monospace); }.layout-console .nav-glyph { width: 15px; font-size: 12px; }.layout-console .page-main { padding: 17px 20px 25px; }.layout-console .page-heading { margin-bottom: 16px; }.layout-console .page-heading h1 { font-family: var(--el-font-family-monospace, monospace); font-size: 18px; }.layout-console .page-heading p:not(.eyebrow) { font-size: 10px; }.layout-console .metrics-row { gap: 0; margin-bottom: 13px; padding: 7px 0; border-block: 1px solid var(--preview-border); }.layout-console .metric-item { padding: 7px 12px; border: 0; border-radius: 0; background: transparent; }.layout-console .metric-item + .metric-item { border-left: 1px solid var(--preview-border); }.layout-console .metric-item strong { font-family: var(--el-font-family-monospace, monospace); font-size: 17px; }.layout-console .search-field { height: 29px; border-radius: 5px; }.layout-console .filter-chips button { padding: 5px 7px; border-radius: 4px; font-family: var(--el-font-family-monospace, monospace); }.layout-console .table-wrap { border-radius: 5px; }.layout-console .records-table tbody tr:hover { background: var(--preview-page); }

.layout-signal .chat-layout { grid-template-columns: 190px minmax(0, 1fr); }.layout-signal .conversation-list { padding-inline: 8px; }.layout-canvas .chat-layout { grid-template-columns: minmax(190px, 24%) minmax(0, 1fr); border-radius: var(--radius-xl, 16px); }.layout-canvas .message-list { padding: 22px 28px; }.layout-console .chat-layout { min-height: 540px; border-radius: 5px; }.layout-console .conversation-list { padding: 11px 7px; }.layout-console .thread-header { min-height: 40px; }.layout-console .message-list { padding: 12px; }.layout-console .composer { border-radius: 5px; }

@media (max-width: 1200px) {
  .preview-toolbar { flex-wrap: wrap; gap: 8px 18px; padding-block: 9px; }
  .preview-identity { min-width: 150px; }
  .variant-picker { order: 3; width: 100%; justify-content: center; }
  .variant-picker button { align-items: center; }
  .has-inspector { grid-template-columns: minmax(0, 1fr); }
  .signal-inspector { display: none; }
  .records-table { min-width: 850px; }
}
@media (max-width: 760px) {
  .preview-toolbar { padding-inline: 12px; }.preview-identity { min-width: 0; }.preview-identity .preview-caption { display: none; }.state-picker { gap: 1px; }.state-picker button { padding-inline: 5px; }.variant-picker { justify-content: flex-start; overflow-x: auto; }.variant-picker button { padding-inline: 9px; }
  .preview-workbench, .layout-signal .preview-workbench, .layout-console .preview-workbench { grid-template-columns: minmax(0, 1fr); }.section-nav, .layout-signal .section-nav, .layout-console .section-nav { flex-direction: row; gap: 3px; padding: 8px 10px; overflow-x: auto; border-right: 0; border-bottom: 1px solid var(--preview-border); }.nav-heading, .nav-footnote, .layout-studio .nav-heading, .layout-canvas .nav-heading, .layout-console .nav-heading { display: none; }.section-nav > button, .layout-studio .section-nav > button, .layout-signal .section-nav > button, .layout-console .section-nav > button { flex: none; min-height: 31px; padding-inline: 8px; font-size: 10px; }.layout-canvas .section-nav > button { min-width: 64px; min-height: 43px; }.nav-glyph, .layout-canvas .nav-glyph { display: inline; width: 15px; font-size: 12px; }
  .page-main, .layout-signal .page-main, .layout-canvas .page-main, .layout-console .page-main { padding: 18px 12px 26px; }.page-heading { align-items: flex-start; flex-direction: column; gap: 12px; margin-bottom: 17px; }.page-heading h1 { font-size: 20px; }.heading-actions { justify-content: space-between; width: 100%; }.demo-badge { font-size: 9px; }.metrics-row, .layout-signal .metrics-row, .layout-console .metrics-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; }.metric-item, .layout-signal .metric-item, .layout-console .metric-item { padding: 10px 8px; border: 1px solid var(--preview-border); border-radius: var(--radius-md, 8px); background: var(--preview-surface); }.metric-item strong { font-size: 16px; }.metric-item small { font-size: 8px; }.layout-studio .metric-item { display: block; }.record-tools { flex-wrap: wrap; gap: 7px; }.search-field { width: 100%; }.filter-chips { order: 3; width: 100%; }.export-button { margin-left: auto; }.studio-grid { grid-template-columns: minmax(0, 1fr); }.canvas-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }.canvas-card.is-wide { grid-column: span 2; }.chat-layout, .layout-signal .chat-layout, .layout-canvas .chat-layout, .layout-console .chat-layout { grid-template-columns: minmax(0, 1fr); min-height: 620px; }.conversation-list { display: none; }.thread-header { padding-inline: 12px; }.message-list { padding: 14px 10px; }.composer { margin-inline: 8px; }.composer-send > span { display: none; }.pagination-bar { align-items: flex-start; flex-direction: column; }.form-row { grid-template-columns: minmax(0, 1fr); gap: 0; }
}
@media (max-width: 430px) {
  .preview-identity strong { font-size: 11px; }.preview-mark { width: 28px; height: 28px; }.state-picker > span { display: none; }.page-heading p:not(.eyebrow) { max-width: 35ch; line-height: 1.5; }.metrics-row, .layout-signal .metrics-row, .layout-console .metrics-row { grid-template-columns: minmax(0, 1fr); }.metric-item, .layout-signal .metric-item, .layout-console .metric-item { grid-template-columns: 1fr auto; }.metric-item strong { grid-column: 2; grid-row: 1 / span 2; }.metric-item small { grid-column: 1; }.canvas-grid { grid-template-columns: minmax(0, 1fr); }.canvas-card.is-wide { grid-column: auto; }.composer-tools { gap: 0; }.thread-header .text-button { font-size: 9px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; transition-duration: .01ms !important; }
}
</style>
