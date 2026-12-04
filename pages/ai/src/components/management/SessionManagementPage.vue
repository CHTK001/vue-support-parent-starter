<template>
  <!--
    会话管理（只读）
    ─ 默认只看本人会话（含已归档），管理员可切到「全部用户」；
    ─ 详情只展示已持久化的消息，不提供发送、停止或任何修改入口；
    ─ 数据来自独立只读接口 /v2/session-management，不复用聊天读写链路。
  -->
  <RePage
    fill
    title="会话管理"
    subtitle="只读查看已持久化会话与消息；管理员可切换查看全部账号"
  >
    <template #actions>
      <ReSegmented
        v-if="canViewAll"
        v-model="scope"
        :options="scopeOptions"
        aria-label="查看范围"
        @change="onScopeChange"
      />
      <ReButton :loading="loading" @click="refresh">
        <el-icon><Refresh /></el-icon>
        刷新
      </ReButton>
    </template>

    <div class="sm-filters" role="search" aria-label="会话筛选">
      <ReInput
        v-model="keyword"
        class="sm-filters__keyword"
        placeholder="搜索标题 / 模型 / 会话编号"
        aria-label="搜索会话"
        clearable
        @keyup.enter="applyFilter"
        @clear="applyFilter"
      />
      <ReSelect
        v-model="archive"
        class="sm-filters__archive"
        :data="archiveOptions"
        aria-label="归档范围"
      />
      <ReButton type="primary" @click="applyFilter">
        搜索
      </ReButton>
      <ReButton @click="resetFilter">
        重置
      </ReButton>
    </div>

    <ReErrorState
      v-if="listError"
      type="error"
      description="会话列表加载失败"
      retry-text="重新加载"
      @retry="refresh"
    />
    <ReTable
      v-else
      :data="tableData"
      :columns="columns"
      :loading="loading"
      :pagination="true"
      :loader="loadPage"
      :params="tableParams"
      :page-sizes="[10, 20, 50, 100]"
      :toolbar="false"
      :config="{ selection: { enable: false } }"
      :layout-table="{ minHeight: 0 }"
      stripe
      style="width: 100%"
      @row-dblclick="openDetail"
    >
      <template #col-session="{ row }">
        <div class="sm-cell-stack">
          <span class="sm-cell-title">{{ row.title || '未命名会话' }}</span>
          <span class="sm-cell-sub">#{{ row.id }}</span>
        </div>
      </template>
      <template #col-archived="{ row }">
        <ReTag :type="row.archived ? 'info' : 'success'">
          {{ row.archived ? '已归档' : '进行中' }}
        </ReTag>
      </template>
      <template #col-updatedAt="{ row }">
        <span class="sm-cell-sub">{{ formatTime(row.updatedAt) || '—' }}</span>
      </template>
      <template #col-actions="{ row }">
        <ReButton
          size="small"
          :aria-label="`查看会话 ${row.title || row.id}`"
          @click="openDetail(row)"
        >
          查看
        </ReButton>
      </template>
    </ReTable>
  </RePage>

  <ReDrawer
    v-model="detailVisible"
    :title="detailTitle"
    size="620px"
    show-window-shell
    close-only
  >
    <div class="sm-detail">
      <div v-if="detailLoading && !detail" class="sm-hint" role="status" aria-busy="true">
        加载会话详情…
      </div>
      <ReErrorState
        v-else-if="detailError"
        type="error"
        size="compact"
        description="会话详情加载失败"
        retry-text="重新加载"
        @retry="loadDetail"
      />
      <template v-else-if="detail">
        <dl class="sm-summary">
          <div class="sm-summary__row">
            <dt>会话编号</dt>
            <dd>#{{ detail.session.id }}</dd>
          </div>
          <div class="sm-summary__row">
            <dt>归属账号</dt>
            <dd>{{ detail.session.userId || '—' }}</dd>
          </div>
          <div class="sm-summary__row">
            <dt>模型</dt>
            <dd>{{ detail.session.modelId || '—' }}</dd>
          </div>
          <div class="sm-summary__row">
            <dt>状态</dt>
            <dd>{{ detail.session.archived ? '已归档' : '进行中' }}</dd>
          </div>
          <div class="sm-summary__row">
            <dt>创建时间</dt>
            <dd>{{ formatTime(detail.session.createdAt) || '—' }}</dd>
          </div>
          <div class="sm-summary__row">
            <dt>更新时间</dt>
            <dd>{{ formatTime(detail.session.updatedAt) || '—' }}</dd>
          </div>
          <div class="sm-summary__row">
            <dt>消息总数</dt>
            <dd>{{ detail.messageCount }}</dd>
          </div>
        </dl>

        <div class="sm-messages">
          <div class="sm-messages__head">
            <h3 class="sm-messages__title">已持久化消息</h3>
            <span class="sm-cell-sub">只读，共 {{ messageTotal }} 条</span>
          </div>
          <div class="sm-filters">
            <ReInput
              v-model="messageKeyword"
              class="sm-filters__keyword"
              placeholder="按正文关键字过滤"
              aria-label="搜索消息正文"
              clearable
              @keyup.enter="applyMessageFilter"
              @clear="applyMessageFilter"
            />
            <ReButton type="primary" @click="applyMessageFilter">
              搜索
            </ReButton>
          </div>

          <div v-if="messageLoading && !messages.length" class="sm-hint" role="status" aria-busy="true">
            加载消息…
          </div>
          <ReErrorState
            v-else-if="messageError"
            type="error"
            size="compact"
            description="消息加载失败"
            retry-text="重新加载"
            @retry="loadMessages"
          />
          <ul v-else-if="messages.length" class="sm-msg-list" aria-label="已持久化消息">
            <li v-for="item in messages" :key="item.id" class="sm-msg">
              <div class="sm-msg__head">
                <ReTag :type="roleTone(item.role)">{{ roleLabel(item.role) }}</ReTag>
                <span class="sm-msg__meta">{{ item.modelName || '—' }}</span>
                <span class="sm-msg__meta">{{ formatTime(item.createdAt) }}</span>
              </div>
              <pre class="sm-msg__body">{{ item.content }}</pre>
            </li>
          </ul>
          <p v-else class="sm-hint">该会话还没有已持久化的消息。</p>

          <RePagination
            v-if="messageTotal > messagePageSize"
            v-model:current-page="messagePage"
            :page-size="messagePageSize"
            :total="messageTotal"
            :page-sizes="[20, 50, 100]"
            layout="total, sizes, prev, pager, next"
            @current-change="loadMessages"
            @size-change="onMessageSizeChange"
          />
        </div>
      </template>
    </div>
  </ReDrawer>
</template>

<script setup lang="ts">
/**
 * 会话管理页（只读）。
 *
 * <p>三个独立状态区互不拖累：列表、详情、消息各自持有 loading / error 与请求序号，
 * 慢响应迟到时按序号丢弃，避免旧结果覆盖新选择。</p>
 *
 * <p>范围（本人 / 全部用户）以服务端返回的 {@code canViewAll} 为准：普通账号看不到
 * 切换控件，即使手工构造 {@code scope=all} 也会被后端 403 拒绝。</p>
 */
import { computed, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import ReTable from '@repo/ui/re-table'
import type { ReTableColumn, RePageResult } from '@repo/ui/re-table'
import RePage from '@/components/ui/RePage.vue'
import ReButton from '@repo/ui/re-button'
import ReInput from '@repo/ui/re-input'
import ReSelect from '@repo/ui/re-select'
import ReSegmented from '@repo/ui/re-segmented'
import ReDrawer from '@repo/ui/re-drawer'
import ReTag from '@repo/ui/re-tag'
import ReErrorState from '@repo/ui/re-error-state'
import RePagination from '@repo/ui/re-pagination'
import { apiService } from '@/services/ApiService'
import type {
  SessionManagementArchive,
  SessionManagementDetail,
  SessionManagementItem,
  SessionManagementMessage,
  SessionManagementScope,
} from '@/types/session'

/** 列表状态 */
const loading = ref(false)
const listError = ref('')
const tableData = ref<SessionManagementItem[]>([])
const canViewAll = ref(false)
let listSeq = 0
let appliedRows: SessionManagementItem[] = []
let appliedTotal = 0

/** 筛选条件：keyword 为输入值，appliedKeyword 为已提交值 */
const keyword = ref('')
const appliedKeyword = ref('')
const archive = ref<SessionManagementArchive>('all')
const scope = ref<SessionManagementScope>('mine')
/** 显式搜索/刷新计数：值变化即让 ReTable 重新取数（autoReload 跟随 params） */
const searchTick = ref(0)

const scopeOptions = [
  { label: '我的会话', value: 'mine' },
  { label: '全部用户', value: 'all' },
]
const archiveOptions = [
  { label: '全部状态', value: 'all' },
  { label: '进行中', value: 'active' },
  { label: '已归档', value: 'archived' },
]

/** 传给 ReTable 的查询参数（变化后表格自动重新取数） */
const tableParams = computed(() => ({
  scope: scope.value,
  archive: archive.value,
  keyword: appliedKeyword.value,
  tick: searchTick.value,
}))

const columns: ReTableColumn[] = [
  { prop: 'title', label: '会话', minWidth: 240, slot: 'session' },
  { prop: 'userId', label: '归属账号', width: 130 },
  { prop: 'modelId', label: '模型', minWidth: 180, showOverflowTooltip: true },
  { prop: 'archived', label: '状态', width: 110, slot: 'archived' },
  { prop: 'updatedAt', label: '更新时间', width: 180, slot: 'updatedAt' },
  { prop: 'actions', label: '操作', width: 110, slot: 'actions' },
]

/** RePageResult 的泛型默认是 Record<string, unknown>，具体行类型在这里收口 */
const pageResult = (rows: SessionManagementItem[]): RePageResult =>
  ({ total: appliedTotal, records: rows as unknown as Record<string, unknown>[] })

/** ReTable 远程取数：总数与分页共享同一份筛选条件（由后端完成） */
async function loadPage({ page, pageSize }: { page: number; pageSize: number }): Promise<RePageResult> {
  const seq = ++listSeq
  loading.value = true
  listError.value = ''
  try {
    const res: any = await apiService.fetchManagedSessions({
      scope: scope.value,
      archive: archive.value,
      keyword: appliedKeyword.value || undefined,
      page,
      pageSize,
    })
    if (seq !== listSeq) {
      // 过期响应：交回上一次已落地的数据，不覆盖新筛选结果
      return pageResult(appliedRows)
    }
    canViewAll.value = Boolean(res?.canViewAll)
    const items: SessionManagementItem[] = Array.isArray(res?.items) ? res.items : []
    appliedRows = items
    appliedTotal = Number(res?.total) || 0
    tableData.value = items
    return pageResult(items)
  } catch (error: any) {
    if (seq === listSeq) {
      listError.value = describeError(error, '会话列表加载失败')
    }
    return pageResult(appliedRows)
  } finally {
    if (seq === listSeq) loading.value = false
  }
}

/** 重新取数（用户显式刷新：条件不变也要再来一次） */
function refresh() {
  listError.value = ''
  searchTick.value += 1
}

/** 输入框回车会经 ReInput 的原生透传双触发，这里用时间窗去重，避免一次搜索打两遍接口 */
let lastApplyAt = 0
function applyFilter() {
  const now = Date.now()
  if (now - lastApplyAt < 300) return
  lastApplyAt = now
  appliedKeyword.value = keyword.value.trim()
  refresh()
}

function resetFilter() {
  keyword.value = ''
  appliedKeyword.value = ''
  archive.value = 'all'
  refresh()
}

function onScopeChange() {
  refresh()
}

// 归档筛选是即时生效的：选中即重新取数（输入框仍需回车/搜索按钮提交）
watch(archive, () => applyFilter())

/** 详情与消息状态 */
const detailVisible = ref(false)
const detailLoading = ref(false)
const detailError = ref('')
const detail = ref<SessionManagementDetail | null>(null)
const activeSessionId = ref('')
let detailSeq = 0

const messageLoading = ref(false)
const messageError = ref('')
const messages = ref<SessionManagementMessage[]>([])
const messageKeyword = ref('')
const appliedMessageKeyword = ref('')
const messagePage = ref(1)
const messagePageSize = ref(20)
const messageTotal = ref(0)
let messageSeq = 0

const detailTitle = computed(() => detail.value?.session?.title || '会话详情')

async function openDetail(row: SessionManagementItem) {
  activeSessionId.value = row.id
  detailVisible.value = true
  detail.value = null
  detailError.value = ''
  messages.value = []
  messageKeyword.value = ''
  appliedMessageKeyword.value = ''
  messagePage.value = 1
  messageTotal.value = 0
  await Promise.all([loadDetail(), loadMessages()])
}

async function loadDetail() {
  if (!activeSessionId.value) return
  const seq = ++detailSeq
  detailLoading.value = true
  detailError.value = ''
  try {
    const res: any = await apiService.fetchManagedSession(activeSessionId.value)
    if (seq !== detailSeq) return
    detail.value = res || null
  } catch (error: any) {
    if (seq !== detailSeq) return
    detailError.value = describeError(error, '会话详情加载失败')
  } finally {
    if (seq === detailSeq) detailLoading.value = false
  }
}

async function loadMessages() {
  if (!activeSessionId.value) return
  const seq = ++messageSeq
  messageLoading.value = true
  messageError.value = ''
  try {
    const res: any = await apiService.fetchManagedSessionMessages(activeSessionId.value, {
      keyword: appliedMessageKeyword.value || undefined,
      page: messagePage.value,
      pageSize: messagePageSize.value,
    })
    if (seq !== messageSeq) return
    messages.value = Array.isArray(res?.items) ? res.items : []
    messageTotal.value = Number(res?.total) || 0
  } catch (error: any) {
    if (seq !== messageSeq) return
    messages.value = []
    messageTotal.value = 0
    messageError.value = describeError(error, '消息加载失败')
  } finally {
    if (seq === messageSeq) messageLoading.value = false
  }
}

/** 消息过滤：同样对 ReInput 回车双触发做时间窗去重 */
let lastMessageApplyAt = 0
function applyMessageFilter() {
  const now = Date.now()
  if (now - lastMessageApplyAt < 300) return
  lastMessageApplyAt = now
  appliedMessageKeyword.value = messageKeyword.value.trim()
  messagePage.value = 1
  void loadMessages()
}

function onMessageSizeChange(size: number) {
  messagePageSize.value = size
  messagePage.value = 1
  void loadMessages()
}

/** 错误文案：区分未登录 / 无权限 / 不存在，其余回落到通用提示 */
function describeError(error: any, fallback: string): string {
  const status = error?.response?.status ?? error?.status
  if (status === 401) return '请先登录后再查看会话'
  if (status === 403) return '仅管理员可查看全部用户会话'
  if (status === 404) return '会话不存在或已被删除'
  const message = typeof error?.message === 'string' ? error.message.trim() : ''
  return message || fallback
}

/** 毫秒时间戳 → 本地时间文本 */
function formatTime(value: unknown): string {
  if (value === null || value === undefined || value === '') return ''
  const text = String(value).trim()
  const ms = /^\d+$/.test(text) ? Number(text) : new Date(text).getTime()
  if (!Number.isFinite(ms) || ms <= 0) return ''
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

function roleLabel(role: string): string {
  if (role === 'user') return '用户'
  if (role === 'assistant') return '助手'
  if (role === 'system') return '系统'
  if (role === 'tool') return '工具'
  return role || '未知'
}

function roleTone(role: string): 'success' | 'info' | 'warning' | 'danger' | 'primary' {
  if (role === 'assistant') return 'primary'
  if (role === 'user') return 'success'
  if (role === 'tool') return 'warning'
  return 'info'
}
</script>

<style scoped>
.sm-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}

.sm-filters__keyword {
  width: 280px;
  max-width: 100%;
}

.sm-filters__archive {
  width: 160px;
}

.sm-cell-stack {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.sm-cell-title {
  overflow: hidden;
  color: var(--text-primary);
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sm-cell-sub {
  color: var(--text-secondary);
  font-size: 12px;
}

.sm-detail {
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
}

.sm-hint {
  margin: 0;
  padding: 12px 0;
  color: var(--text-secondary);
  font-size: 13px;
}

.sm-summary {
  display: grid;
  gap: 8px 20px;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  margin: 0;
}

.sm-summary__row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.sm-summary__row dt {
  flex: none;
  color: var(--text-secondary);
  font-size: 12px;
}

.sm-summary__row dd {
  margin: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sm-messages {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.sm-messages__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}

.sm-messages__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 600;
}

.sm-msg-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sm-msg {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-fill);
}

.sm-msg__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.sm-msg__meta {
  color: var(--text-secondary);
  font-size: 12px;
}

.sm-msg__body {
  margin: 0;
  color: var(--text-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.7;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
