<template>
  <!-- 每个 Agent 独立持久化；能力地图与工作簿编辑当前选中记录。 -->
  <div class="agent-settings-panel">
    <nav class="agent-catalog" aria-label="选择 Agent">
      <button v-for="item in agents" :key="item.agent_id" type="button" class="agent-catalog-item"
        :class="{ 'is-active': selectedId === item.agent_id }" :aria-pressed="selectedId === item.agent_id"
        :disabled="saving" @click="selectAgent(item.agent_id)">
        <el-icon aria-hidden="true"><Cpu /></el-icon>
        <span><strong>{{ item.name }}</strong><small>{{ draftChanged(item.agent_id) ? '有未保存的配置' : item.enabled === false ? '已停用' : '独立配置' }}</small></span>
        <span v-if="draftChanged(item.agent_id)" class="agent-change-dot" aria-label="有未保存的改动" />
      </button>
      <button type="button" class="agent-catalog-item agent-catalog-create" :class="{ 'is-active': selectedId === NEW_ID }"
        :disabled="saving || settingsState === 'loading' || settingsState === 'error'" @click="createAgentDraft">
        <el-icon aria-hidden="true"><Plus /></el-icon><span>{{ selectedId === NEW_ID || drafts[NEW_ID] ? '新 Agent 草稿' : '创建 Agent' }}</span>
      </button>
    </nav>
    <div v-if="settingsState === 'error'" class="agent-load-state" role="status">Agent 列表读取失败。<el-button @click="loadSettings">重新加载</el-button></div>
    <div v-else-if="!selectedId" class="agent-empty" role="status">
      <el-icon aria-hidden="true"><Cpu /></el-icon>
      <p>{{ settingsState === 'loading' ? '正在读取 Agent…' : '创建第一个 Agent' }}</p>
      <span>每个 Agent 都有自己的名称、工具、技能和执行边界。</span>
      <el-button v-if="settingsState === 'ready'" type="primary" @click="createAgentDraft">创建 Agent</el-button>
    </div>
    <div v-else class="agent-workbook">
      <nav class="agent-bookmarks" aria-label="Agent 配置分组">
        <button
          v-for="group in editorGroups"
          :key="group.id"
          type="button"
          class="agent-bookmark"
          :class="{ 'is-active': activeGroup === group.id }"
          :aria-pressed="activeGroup === group.id"
          aria-controls="agent-workbook-editor"
          @click="activeGroup = group.id"
        >
          <el-icon aria-hidden="true"><component :is="group.icon" /></el-icon>
          <span>{{ group.label }}</span>
          <span v-if="groupChanged(group.keys)" class="agent-change-dot" aria-label="有未保存的改动" />
        </button>
      </nav>

      <div class="agent-spread">
        <section class="agent-sheet agent-sheet--map" aria-label="Agent 能力与已保存基线">
          <AgentCapabilityMap
            v-if="settingsState === 'ready'"
            v-model="activeGroup"
            :agent-name="form.agentName"
            :identity-changed="groupChanged(['agentName'])"
            :nodes="capabilityNodes"
          />
          <p v-if="settingsState === 'ready'" class="agent-map-caption">选择能力节点，在右页编辑。连线表示配置归属。</p>
          <div v-else class="agent-load-state" role="status" aria-live="polite">
            <span>{{ settingsState === 'loading' ? '正在读取 Agent 配置…' : 'Agent 配置读取失败，重试后可继续编辑。' }}</span>
            <el-button v-if="settingsState === 'error'" size="small" @click="loadSettings">重新加载配置</el-button>
          </div>

          <div class="agent-saved-state">
            <p class="agent-section-label">{{ selectedId === NEW_ID ? '新 Agent · 尚未保存' : `${saved.agentName} · 已保存配置` }}</p>
            <div class="agent-status" :class="`is-${statusState}`" role="status" aria-live="polite">
              <span class="agent-status__dot" aria-hidden="true" />
              <div class="agent-status__body">
                <span class="agent-status__label">{{ statusLabel }}</span>
                <span v-if="statusDetail" class="agent-status__detail">{{ statusDetail }}</span>
              </div>
              <el-button size="small" :disabled="selectedId === NEW_ID" :loading="statusLoading" @click="refreshStatus">重新检测</el-button>
            </div>
            <p v-if="baselineState === 'loading'" class="agent-map-caption" role="status">正在读取运行时基线…</p>
            <div v-else-if="baselineState === 'error'" class="agent-load-state" role="status">
              <span>运行时基线暂不可用。</span>
              <el-button size="small" @click="loadBaseline">重试基线</el-button>
            </div>
            <dl v-else-if="selectedId !== NEW_ID" class="agent-baseline" aria-label="当前 Agent 已保存的运行时配置">
              <div v-for="item in baselineItems" :key="item.label" class="agent-baseline__item" :class="`is-${item.tone}`">
                <dt>{{ item.label }}</dt>
                <dd>{{ item.value }}</dd>
              </div>
            </dl>
          </div>
        </section>

        <section id="agent-workbook-editor" class="agent-sheet agent-sheet--editor" aria-labelledby="agent-chapter-title">
          <div class="agent-chapter-intro">
            <span class="agent-section-label">{{ selectedId === NEW_ID ? '创建 Agent' : saved.agentName }} · 独立配置</span>
            <div class="agent-chapter-heading">
              <el-icon aria-hidden="true"><component :is="currentGroup.icon" /></el-icon>
              <h2 id="agent-chapter-title">{{ currentGroup.label }}</h2>
            </div>
            <p>{{ currentGroup.description }}</p>
          </div>

          <!-- v-show 只切换编辑分组；全部字段持续绑定同一份草稿。 -->
          <div v-show="settingsState === 'ready' && activeGroup === 'identity'" class="agent-chapter-fields">
            <SettingsRow stack label="Agent 名称" description="为这个 Agent 设置唯一名称。创建并保存后，可按名称解析该 Agent。">
              <div class="agent-name-controls">
                <el-input
                  v-model="form.agentName"
                  class="agent-name-select"
                  clearable
                  aria-label="Agent 名称"
                  placeholder="输入 Agent 唯一名称"
                  :disabled="saving"
                />
                <el-button :disabled="selectedId === NEW_ID || form.agentName.trim() !== saved.agentName || saving" :loading="testing" @click="testResolve">测试解析</el-button>
              </div>
            </SettingsRow>
            <div v-if="testResult" class="agent-test" :class="testResult.ok ? 'is-ok' : 'is-fail'" role="status" aria-live="polite">
              <el-icon :size="14" aria-hidden="true"><component :is="testResult.ok ? CircleCheckFilled : CircleCloseFilled" /></el-icon>
              <span>{{ testResult.text }}</span>
            </div>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'tools'" class="agent-chapter-fields">
            <SettingsRow stack label="MCP 工具" description="沿用角色/会话配置；默认打开仅在角色未配置时生效；强制关闭时角色无法自行打开">
              <el-select v-model="form.mcpMode" :disabled="saving" class="agent-mode-select" aria-label="MCP 工具">
                <el-option label="沿用角色配置" value="inherit" />
                <el-option label="默认打开" value="on" />
                <el-option label="强制关闭" value="off" />
              </el-select>
            </SettingsRow>
            <SettingsRow
              stack
              label="MCP 服务器清单"
              description="仅连接此 Agent 选中的服务器；空清单表示不连接。角色/会话的显式选择仍优先。"
              :disabled="form.mcpMode === 'off'"
            >
              <el-select
                v-model="form.mcpServers"
                class="agent-wide-select"
                multiple
                filterable
                clearable
                collapse-tags
                collapse-tags-tooltip
                aria-label="MCP 服务器清单"
                :disabled="saving || form.mcpMode === 'off'"
                :loading="mcpLoading"
                placeholder="选择此 Agent 可使用的服务器"
              >
                <template #empty><div class="agent-name-empty">尚未登记 MCP 服务器</div></template>
                <el-option
                  v-for="item in mcpServers"
                  :key="item.id"
                  :label="item.enabled ? item.name : `${item.name}（已停用）`"
                  :value="item.id"
                />
              </el-select>
            </SettingsRow>
            <p v-if="form.mcpMode === 'off'" class="agent-chapter-note">MCP 已强制关闭。服务器清单保留，重新开启后可继续编辑。</p>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'collaboration'" class="agent-chapter-fields">
            <SettingsRow stack label="子代理委派" description="沿用角色配置；默认打开仅在角色未配置时生效（AUTO 路由）；强制关闭时角色无法自行打开">
              <el-select v-model="form.subAgentMode" :disabled="saving" class="agent-mode-select" aria-label="子代理委派">
                <el-option label="沿用角色配置" value="inherit" />
                <el-option label="默认打开" value="on" />
                <el-option label="强制关闭" value="off" />
              </el-select>
            </SettingsRow>
            <SettingsRow stack label="默认技能" description="角色未选技能时注入这些技能；角色已选技能时以角色为准，不叠加">
              <el-select
                v-model="form.defaultSkills"
                class="agent-wide-select"
                multiple
                filterable
                clearable
                collapse-tags
                collapse-tags-tooltip
                aria-label="默认技能"
                :loading="skillsLoading"
                :disabled="saving"
                placeholder="留空 = 不注入默认技能"
              >
                <template #empty><div class="agent-name-empty">尚未安装技能</div></template>
                <el-option
                  v-for="item in skills"
                  :key="item.id"
                  :label="item.enabled ? item.name : `${item.name}（已停用）`"
                  :value="item.id"
                />
              </el-select>
            </SettingsRow>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'thinking'" class="agent-chapter-fields">
            <SettingsRow stack label="记忆体" description="仅 agentscope / langchain4j 运行时生效；opencode 在独立进程内自管会话记忆">
              <div class="agent-switch-control">
                <el-switch v-model="form.memory" :disabled="saving" aria-label="记忆体" />
                <span>{{ form.memory ? '开启' : '关闭' }}</span>
              </div>
            </SettingsRow>
            <SettingsRow stack label="允许规划" description="开启后会话可进入只读规划模式：先调研出计划，用户批准后才执行写入类操作">
              <div class="agent-switch-control">
                <el-switch v-model="form.planning" :disabled="saving" aria-label="允许规划" />
                <span>{{ form.planning ? '允许' : '不允许' }}</span>
              </div>
            </SettingsRow>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'limits'" class="agent-chapter-fields">
            <SettingsRow stack label="工具循环轮数上限" description="0=沿用运行时默认（一般 5 轮）。数值越大，耗时与费用也越高；规划模式固定为 10 轮">
              <el-input-number v-model="form.maxToolIterations" :disabled="saving" aria-label="工具循环轮数上限" :min="0" :max="50" :step="1" controls-position="right" />
            </SettingsRow>
            <SettingsRow stack label="Token 预算上限" description="0=不设预算；超限即熔断收尾。会话目标自带的预算优先于本项">
              <el-input-number
                v-model="form.maxTotalTokens"
                :disabled="saving"
                aria-label="Token 预算上限"
                :min="0"
                :max="100000000"
                :step="10000"
                controls-position="right"
              />
            </SettingsRow>
          </div>

          <div class="agent-editor-foot">
            <p class="agent-editor-foot__context">仅保存到当前 Agent。切换 Agent 会保留各自草稿，左页摘要展示当前记录的已保存值。</p>
            <div class="agent-actions" aria-label="保存 Agent 配置">
              <span class="agent-actions__hint" :class="{ 'is-dirty': dirty }" role="status" aria-live="polite">
                {{ settingsState !== 'ready' ? '等待读取已保存配置' : dirty ? `${changedCount} 项未保存` : '草稿与已保存配置一致' }}
              </span>
              <el-button :disabled="!dirty || saving" @click="resetForm">撤销改动</el-button>
              <el-button type="primary" :loading="saving" :disabled="(!dirty && selectedId !== NEW_ID) || !form.agentName.trim() || settingsState !== 'ready'" @click="save">{{ selectedId === NEW_ID ? '创建 Agent' : '保存配置' }}</el-button>
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import type { Component } from 'vue'
import { message } from '@repo/core'
import { Aim, CircleCheckFilled, CircleCloseFilled, Collection, Connection, Cpu, Plus, Share } from '@element-plus/icons-vue'
import { agentApi, mcpApi } from '@/services/javaApi'
import { apiService } from '@/services/ApiService'
import AgentCapabilityMap from './AgentCapabilityMap.vue'
import SettingsRow from './SettingsRow.vue'

/**
 * 状态徽标四态：
 * - ok      已保存名称解析成功（附实现类与运行态）
 * - unset   尚未配置名称（后端 INVALID_PARAM）
 * - missing 已保存名称在注册表里不存在（后端 NOT_FOUND）
 * - error   检测请求本身失败（网络/权限等）
 */
type StatusState = 'loading' | 'ok' | 'unset' | 'missing' | 'error'

/** 三态能力开关（与后端 AgentRuntimeProfile.CapabilitySwitch 同口径） */
type CapabilitySwitch = 'inherit' | 'on' | 'off'

/** 运行时基线快照（GET /api/agents/runtime/baseline） */
interface RuntimeBaseline {
  agentName: string | null
  mcp: CapabilitySwitch
  mcpServers: string[]
  subAgent: CapabilitySwitch
  defaultSkills: string[]
  memory: boolean
  planning: boolean
  maxToolIterations: number
  maxTotalTokens: number
  requiresAgent: boolean
}

/** 表单模型：与 agent 分组的 9 个字段一一对应 */
interface AgentForm {
  agentName: string
  mcpMode: CapabilitySwitch
  mcpServers: string[]
  subAgentMode: CapabilitySwitch
  defaultSkills: string[]
  memory: boolean
  planning: boolean
  maxToolIterations: number
  maxTotalTokens: number
}

interface SelectOption {
  id: string
  name: string
  enabled: boolean
}

const EMPTY_BASELINE: RuntimeBaseline = {
  agentName: null,
  mcp: 'inherit',
  mcpServers: [],
  subAgent: 'inherit',
  defaultSkills: [],
  memory: true,
  planning: false,
  maxToolIterations: 0,
  maxTotalTokens: 0,
  requiresAgent: false,
}

const createForm = (): AgentForm => ({
  agentName: '',
  mcpMode: 'inherit',
  mcpServers: [],
  subAgentMode: 'inherit',
  defaultSkills: [],
  memory: true,
  planning: false,
  maxToolIterations: 0,
  maxTotalTokens: 0,
})

const form = reactive<AgentForm>(createForm())
/** 保存基线：用于 dirty 判定与「撤销改动」 */
const saved = ref<AgentForm>(createForm())

interface ManagedAgent {
  agent_id: string
  name: string
  enabled?: boolean
  mcp_ids?: string[]
  skill_ids?: string[]
  strategy?: Record<string, unknown>
}
const NEW_ID = '__new__'
const agents = ref<ManagedAgent[]>([])
const selectedId = ref('')
const drafts = reactive<Record<string, AgentForm>>({})
let selectionRevision = 0
const unwrap = (response: any): any => response?.data?.data ?? response?.data ?? response
const currentRecord = computed(() => agents.value.find((item) => item.agent_id === selectedId.value))
const draftChanged = (id: string): boolean => {
  const draft = selectedId.value === id ? form : drafts[id]
  return !!draft && JSON.stringify(draft) !== JSON.stringify(normalizeForm(agents.value.find((item) => item.agent_id === id)))
}

function rememberDraft(): void {
  if (selectedId.value) drafts[selectedId.value] = cloneForm(form)
}

function selectAgent(id: string): void {
  if (saving.value) return
  rememberDraft()
  selectionRevision++
  selectedId.value = id
  const record = agents.value.find((item) => item.agent_id === id)
  saved.value = normalizeForm(record)
  Object.assign(form, cloneForm(drafts[id] ?? saved.value))
  testResult.value = null
  testing.value = false
  statusLoading.value = false
  statusState.value = id === NEW_ID ? 'unset' : 'loading'
  statusLabel.value = id === NEW_ID ? '保存后注册' : '检测中…'
  statusDetail.value = id === NEW_ID ? '为新 Agent 设置名称与能力，然后创建。' : ''
  baseline.value = { ...EMPTY_BASELINE }
  baselineState.value = 'ready'
  if (id !== NEW_ID) void Promise.all([refreshStatus(), loadBaseline()])
}

function createAgentDraft(): void {
  selectAgent(NEW_ID)
  activeGroup.value = 'identity'
}
const mcpServers = ref<SelectOption[]>([])
const mcpLoading = ref(false)
const skills = ref<SelectOption[]>([])
const skillsLoading = ref(false)

const baseline = ref<RuntimeBaseline>({ ...EMPTY_BASELINE })
const baselineState = ref<'loading' | 'ready' | 'error'>('loading')
const settingsState = ref<'loading' | 'ready' | 'error'>('loading')
const statusLoading = ref(false)
const testing = ref(false)
const saving = ref(false)
const statusState = ref<StatusState>('loading')
const statusLabel = ref('检测中…')
const statusDetail = ref('')
const testResult = ref<{ ok: boolean; text: string } | null>(null)
watch(() => form.agentName, () => { testResult.value = null }, { flush: 'sync' })

/** 字段级规范化：把后端可能回的空值/字符串统一成表单类型 */
const normalizeForm = (source: any): AgentForm => {
  const base = createForm()
  if (!source || typeof source !== 'object') return base
  const strategy = source.strategy ?? {}
  const asSwitch = (v: unknown): CapabilitySwitch => {
    const s = String(v ?? '').trim().toLowerCase()
    return s === 'on' || s === 'off' ? s : 'inherit'
  }
  const asBool = (v: unknown, fallback: boolean): boolean => {
    if (typeof v === 'boolean') return v
    const s = String(v ?? '').trim().toLowerCase()
    if (s === 'true' || s === '1' || s === 'yes' || s === 'on') return true
    if (s === 'false' || s === '0' || s === 'no' || s === 'off') return false
    return fallback
  }
  const asList = (v: unknown): string[] => {
    if (Array.isArray(v)) return v.map((x) => String(x ?? '').trim()).filter(Boolean)
    return String(v ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean)
  }
  const asInt = (v: unknown, fallback = 0): number => {
    const n = Number(String(v ?? '').trim())
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback
  }
  return {
    agentName: typeof source.name === 'string' ? source.name : '',
    mcpMode: asSwitch(strategy.mcp_mode ?? (strategy.mcp === undefined ? 'inherit' : asBool(strategy.mcp, true) ? 'on' : 'off')),
    mcpServers: asList(source.mcp_ids),
    subAgentMode: asSwitch(strategy.sub_agent_mode),
    defaultSkills: asList(source.skill_ids),
    memory: asBool(strategy.memory, true),
    planning: asBool(strategy.planning, false),
    maxToolIterations: asInt(strategy.max_tool_iterations),
    maxTotalTokens: asInt(strategy.max_total_tokens ?? strategy.max_tokens),
  }
}

/** 深拷贝表单（数组字段不能与「已保存」快照共用引用，否则撤销会改到快照） */
const cloneForm = (source: AgentForm): AgentForm => ({
  ...source,
  mcpServers: [...source.mcpServers],
  defaultSkills: [...source.defaultSkills],
})

/** 有改动才允许保存（含「清空即撤销」） */
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(saved.value))

/** 三态能力开关的中文短标签 */
const capabilityText = (value: CapabilitySwitch): string =>
  value === 'on' ? '默认打开' : value === 'off' ? '强制关闭' : '沿用角色'

/** 三态能力开关的色调 */
const capabilityTone = (value: CapabilitySwitch): string =>
  value === 'on' ? 'on' : value === 'off' ? 'off' : 'inherit'

/** 书签与能力图共用定位；只有展示状态，后端配置契约保持在原表单中。 */
const activeGroup = ref('tools')
const editorGroups: {
  id: string
  label: string
  description: string
  icon: Component
  keys: (keyof AgentForm)[]
}[] = [
  { id: 'identity', label: '运行时身份', description: '设置唯一名称，并在保存前验证注册表解析结果。', icon: Cpu, keys: ['agentName'] },
  { id: 'tools', label: '工具接入', description: '确定 MCP 的默认策略，以及未显式指定服务器时使用的基线清单。', icon: Connection, keys: ['mcpMode', 'mcpServers'] },
  { id: 'collaboration', label: '协作与技能', description: '配置子代理委派与默认技能；角色已有明确选择时，按对应覆盖规则处理。', icon: Share, keys: ['subAgentMode', 'defaultSkills'] },
  { id: 'thinking', label: '记忆与规划', description: '控制上下文记忆和只读规划入口，具体能力取决于所用运行时。', icon: Collection, keys: ['memory', 'planning'] },
  { id: 'limits', label: '执行边界', description: '设置单轮工具循环与 Token 消耗上限，0 表示不接管。', icon: Aim, keys: ['maxToolIterations', 'maxTotalTokens'] },
]
const currentGroup = computed(() => editorGroups.find((group) => group.id === activeGroup.value) ?? editorGroups[0]!)
const groupChanged = (keys: readonly (keyof AgentForm)[]): boolean =>
  keys.some((key) => JSON.stringify(form[key]) !== JSON.stringify(saved.value[key]))
const changedCount = computed(() =>
  (Object.keys(form) as (keyof AgentForm)[]).filter((key) => groupChanged([key])).length,
)

/** 全部从草稿派生，避免把节点摘要误读为服务端运行状态。 */
const capabilityNodes = computed(() => {
  const summaries: Record<string, { value: string; detail: string }> = {
    tools: {
      value: capabilityText(form.mcpMode),
      detail: form.mcpMode === 'off' ? '服务器选择已暂停' : form.mcpServers.length ? `${form.mcpServers.length} 项独立选择` : '未选择服务器',
    },
    collaboration: {
      value: capabilityText(form.subAgentMode),
      detail: form.defaultSkills.length ? `${form.defaultSkills.length} 项默认技能` : '不注入默认技能',
    },
    thinking: { value: form.memory ? '记忆开启' : '记忆关闭', detail: form.planning ? '允许只读规划' : '未开启规划' },
    limits: {
      value: form.maxToolIterations > 0 ? `工具循环 ${form.maxToolIterations} 轮` : '运行时默认轮数',
      detail: form.maxTotalTokens > 0 ? `${form.maxTotalTokens.toLocaleString()} Token` : 'Token 预算不限',
    },
  }
  return editorGroups.filter((group) => group.id !== 'identity').map((group) => ({
    id: group.id,
    label: group.label,
    icon: group.icon,
    ...summaries[group.id]!,
    changed: groupChanged(group.keys),
  }))
})

/** 保留服务端返回的七项基线；不从草稿推断任何生效状态。 */
const baselineItems = computed(() => [
  { label: 'MCP', value: capabilityText(baseline.value.mcp), tone: capabilityTone(baseline.value.mcp) },
  { label: '子代理', value: capabilityText(baseline.value.subAgent), tone: capabilityTone(baseline.value.subAgent) },
  { label: '记忆体', value: baseline.value.memory ? '开启' : '关闭', tone: baseline.value.memory ? 'on' : 'off' },
  { label: '规划', value: baseline.value.planning ? '允许' : '不允许', tone: baseline.value.planning ? 'on' : 'off' },
  { label: '工具轮数', value: baseline.value.maxToolIterations > 0 ? baseline.value.maxToolIterations : '运行时默认', tone: baseline.value.maxToolIterations > 0 ? 'on' : 'off' },
  { label: 'Token 预算', value: baseline.value.maxTotalTokens > 0 ? baseline.value.maxTotalTokens.toLocaleString() : '不限', tone: baseline.value.maxTotalTokens > 0 ? 'on' : 'off' },
  { label: 'Agent 运行时', value: baseline.value.requiresAgent ? '必需' : '按需', tone: baseline.value.requiresAgent ? 'on' : 'off' },
])

/** 取实现类短名（全限定名最后一段），展示更清爽 */
const shortImpl = (impl: unknown): string => {
  if (typeof impl !== 'string' || !impl) return '未知'
  return impl.split('.').pop() || impl
}

/** 按当前记录的已保存名称检测，异步结果只回写发起检测的 Agent。 */
async function refreshStatus(): Promise<void> {
  if (selectedId.value === NEW_ID || !saved.value.agentName) return
  const revision = selectionRevision
  const name = saved.value.agentName
  statusLoading.value = true
  try {
    const res: any = await agentApi.resolveConfigured(name)
    if (revision !== selectionRevision) return
    const data = unwrap(res) ?? {}
    const agent = data.agent ?? {}
    statusState.value = 'ok'
    const shownName = data.name || saved.value.agentName || '（未命名）'
    statusLabel.value = `解析成功：${shownName}`
    statusDetail.value = `实现 ${shortImpl(agent.impl)} · ${data.runtime ? '运行中' : '未托管运行态'}`
  } catch (e: any) {
    if (revision !== selectionRevision) return
    const code = e?.response?.data?.code
    const msg = e?.message || String(e)
    if (code === 'INVALID_PARAM') {
      statusState.value = 'unset'
      statusLabel.value = '尚未配置'
      statusDetail.value = '保存唯一名称后，后端才能解析到运行时 Agent'
    } else if (code === 'NOT_FOUND') {
      statusState.value = 'missing'
      statusLabel.value = '名称未注册'
      statusDetail.value = msg
    } else {
      statusState.value = 'error'
      statusLabel.value = '检测失败'
      statusDetail.value = msg
    }
  } finally {
    if (revision === selectionRevision) statusLoading.value = false
  }
}

/** 刷新基线摘要（与后端装配会话 Agent 的解析入口同源） */
async function loadBaseline(): Promise<void> {
  if (selectedId.value === NEW_ID) return
  const revision = selectionRevision
  baselineState.value = 'loading'
  try {
    const res: any = await agentApi.runtimeBaseline(saved.value.agentName)
    if (revision !== selectionRevision) return
    const data = unwrap(res) ?? {}
    const asSwitch = (v: unknown): CapabilitySwitch => {
      const s = String(v ?? '').trim().toLowerCase()
      return s === 'on' || s === 'off' ? s : 'inherit'
    }
    baseline.value = {
      agentName: typeof data.agentName === 'string' ? data.agentName : null,
      mcp: asSwitch(data.mcp),
      mcpServers: Array.isArray(data.mcpServers) ? data.mcpServers.map(String) : [],
      subAgent: asSwitch(data.subAgent),
      defaultSkills: Array.isArray(data.defaultSkills) ? data.defaultSkills.map(String) : [],
      memory: data.memory !== false,
      planning: !!data.planning,
      maxToolIterations: Number(data.maxToolIterations) || 0,
      maxTotalTokens: Number(data.maxTotalTokens) || 0,
      requiresAgent: !!data.requiresAgent,
    }
    baselineState.value = 'ready'
  } catch {
    // 请求失败时显示不可用，不能把初始化默认值当作已保存的基线。
    if (revision === selectionRevision) baselineState.value = 'error'
  }
}

/** MCP 服务器选项（基线白名单用；停用的也列出但标注，避免「明明登记过却选不到」） */
async function loadMcpServers(): Promise<void> {
  mcpLoading.value = true
  try {
    const res: any = await mcpApi.list()
    const raw = unwrap(res) ?? []
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    mcpServers.value = items
      .map((s: any) => ({
        id: String(s?.mcp_server_id ?? s?.id ?? ''),
        name: String(s?.name ?? s?.mcp_server_id ?? '未命名 MCP'),
        enabled: s?.enabled !== false,
      }))
      .filter((s: SelectOption) => s.id !== '')
  } catch {
    mcpServers.value = []
  } finally {
    mcpLoading.value = false
  }
}

/** 已安装技能选项（基线默认技能用） */
async function loadSkills(): Promise<void> {
  skillsLoading.value = true
  try {
    const res: any = await apiService.fetchSkills()
    const raw = unwrap(res) ?? {}
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    skills.value = items
      .map((s: any) => ({
        id: String(s?.id ?? s?.name ?? ''),
        name: String(s?.manifest?.name ?? s?.name ?? s?.id ?? '未命名技能'),
        enabled: s?.enabled !== false,
      }))
      .filter((s: SelectOption) => s.id !== '')
  } catch {
    skills.value = []
  } finally {
    skillsLoading.value = false
  }
}

/** 保存前测试解析：直接验证当前输入名称能否命中注册表（不读库） */
async function testResolve(): Promise<void> {
  const revision = selectionRevision
  const name = (form.agentName || '').trim()
  if (!name) return
  testing.value = true
  try {
    const res: any = await agentApi.resolveConfigured(name)
    if (revision !== selectionRevision || form.agentName.trim() !== name) return
    const data = unwrap(res) ?? {}
    const agent = data.agent ?? {}
    testResult.value = {
      ok: true,
      text: `解析成功：${data.name ?? name} → 实现 ${shortImpl(agent.impl)}${data.runtime ? '（运行中）' : ''}`,
    }
  } catch (e: any) {
    if (revision === selectionRevision && form.agentName.trim() === name) testResult.value = { ok: false, text: e?.message || '解析失败' }
  } finally {
    if (revision === selectionRevision) testing.value = false
  }
}

/** 撤销改动：回到最近一次保存/加载的基线 */
function resetForm(): void {
  Object.assign(form, cloneForm(saved.value))
  rememberDraft()
  testResult.value = null
}

/** 只更新当前记录，保留该记录不在本工作簿编辑的策略字段。 */
async function save(): Promise<void> {
  if (saving.value || settingsState.value !== 'ready' || (!dirty.value && selectedId.value !== NEW_ID)) return
  const id = selectedId.value
  saving.value = true
  try {
    const name = (form.agentName || '').trim()
    const payload: Record<string, unknown> = {
      name,
      mcp_ids: [...form.mcpServers],
      skill_ids: [...form.defaultSkills],
      strategy: {
        ...currentRecord.value?.strategy,
        mcp_mode: form.mcpMode,
        sub_agent_mode: form.subAgentMode,
        memory: form.memory,
        planning: form.planning,
        max_tool_iterations: form.maxToolIterations,
        max_total_tokens: form.maxTotalTokens,
      },
    }
    const response = id === NEW_ID ? await agentApi.create(payload) : await agentApi.update(id, payload)
    const record = unwrap(response) as ManagedAgent
    if (!record?.agent_id) throw new Error('保存响应缺少 Agent 标识，请重新加载核对')
    agents.value = id === NEW_ID ? [...agents.value, record] : agents.value.map((item) => item.agent_id === id ? record : item)
    delete drafts[id]
    selectedId.value = record.agent_id
    selectionRevision++
    // 写入成功后记录本次提交值；数组深拷贝，避免草稿修改污染已保存快照。
    const next = normalizeForm(record)
    saved.value = next
    Object.assign(form, cloneForm(next))
    testResult.value = null
    message.success(id === NEW_ID ? 'Agent 已创建' : '当前 Agent 配置已保存')
    // 保存后重读：以服务端解析结果为准，避免「界面值」与「生效值」两处真相
    await Promise.all([refreshStatus(), loadBaseline()])
  } catch (e: any) {
    message.error(e?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

async function loadSettings(): Promise<void> {
  const previousId = selectedId.value
  if (settingsState.value === 'ready') rememberDraft()
  settingsState.value = 'loading'
  try {
    const raw = unwrap(await agentApi.list())
    if (!Array.isArray(raw)) throw new Error('Agent 列表响应格式不正确')
    agents.value = raw
    settingsState.value = 'ready'
    if (previousId === NEW_ID || agents.value.some((item) => item.agent_id === previousId)) selectAgent(previousId)
    else if (agents.value.length) selectAgent(agents.value[0]!.agent_id)
    else selectedId.value = ''
  } catch {
    settingsState.value = 'error'
  }
}

onMounted(async () => {
  void loadMcpServers()
  void loadSkills()
  await loadSettings()
})
</script>

<style scoped>
.agent-catalog { display: flex; flex-wrap: wrap; gap: var(--space-2); margin-bottom: var(--space-4); }
.agent-catalog-item { display: flex; align-items: center; gap: var(--space-3); min-height: 64px; padding: var(--space-3) var(--space-4); border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); color: var(--text-secondary); font: inherit; cursor: pointer; }
.agent-catalog-item > span { display: flex; flex-direction: column; gap: var(--space-1); text-align: left; }
.agent-catalog-item strong { color: var(--text-primary); font-size: var(--font-size-small); overflow-wrap: anywhere; }
.agent-catalog-item small { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.agent-catalog-item.is-active { border-color: var(--brand-400); background: var(--brand-50); color: var(--brand-600); }
.agent-catalog-create { border-style: dashed; }
.agent-catalog-item:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; }
.agent-catalog-item:disabled { cursor: default; opacity: .6; }
.agent-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--space-4); min-height: 380px; color: var(--text-secondary); }
.agent-empty > .el-icon { font-size: 2rem; color: var(--brand-500); }
.agent-empty p { margin: 0; color: var(--text-primary); }
.agent-settings-panel {
  container: agent-settings / inline-size;
  min-width: 0;
  color: var(--text-primary);
}

.agent-workbook {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr);
  align-items: start;
}

.agent-bookmarks {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-6);
}

.agent-bookmark {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: 104px;
  width: 44px;
  padding: var(--space-3) var(--space-2);
  border: 1px solid var(--border-default);
  border-right: 0;
  border-radius: var(--radius-md) 0 0 var(--radius-md);
  color: var(--text-secondary);
  background: var(--bg-fill);
  font: inherit;
  font-size: var(--font-size-small);
  writing-mode: vertical-rl;
  cursor: pointer;
  transition:
    color var(--duration-fast) var(--ease-out),
    background-color var(--duration-fast) var(--ease-out);
}

.agent-bookmark:hover { color: var(--brand-600); background: var(--bg-hover); }
.agent-bookmark.is-active { color: var(--brand-600); background: var(--brand-50); border-color: var(--brand-400); }
.agent-bookmark:focus-visible { outline: 2px solid var(--brand-500); outline-offset: 2px; z-index: 1; }
.agent-change-dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--status-warning); }

.agent-spread {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  min-width: 0;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-xl);
  background: var(--bg-container);
  box-shadow: var(--shadow-md);
}

.agent-sheet {
  min-width: 0;
  box-sizing: border-box;
}

.agent-sheet--map {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-6);
  background: var(--bg-elevated);
  border-radius: var(--radius-xl) 0 0 var(--radius-xl);
}

.agent-map-caption { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.7; }
.agent-load-state { display: flex; align-items: flex-start; flex-direction: column; gap: var(--space-3); color: var(--text-secondary); font-size: var(--font-size-small); line-height: 1.8; }
.agent-saved-state { display: flex; flex-direction: column; gap: var(--space-3); margin-top: auto; }
.agent-section-label { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.6; }

.agent-sheet--editor {
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--border-default);
  min-height: 720px;
}

.agent-chapter-intro {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-6) 18px var(--space-4);
}

.agent-chapter-heading { display: flex; align-items: center; gap: var(--space-3); }
.agent-chapter-heading > .el-icon { color: var(--brand-600); font-size: var(--font-size-heading); }
.agent-chapter-heading h2 { margin: 0; font-size: var(--font-size-heading); font-weight: 650; line-height: 1.4; }
.agent-chapter-intro > p { margin: 0; color: var(--text-secondary); font-size: var(--font-size-small); line-height: 1.8; }

/* SettingsRow 自带行内留白，编辑区不再叠加外层 padding。 */
.agent-chapter-fields { min-width: 0; }
.agent-chapter-fields :deep(.set-row-text) { padding-right: 0; }
.agent-chapter-fields :deep(.set-row-desc) { display: block; overflow: visible; }
.agent-chapter-fields :deep(.el-input-number) { width: 100%; }
.agent-chapter-note { margin: var(--space-3) 18px; color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.8; }

/* 服务端解析状态与草稿节点分开呈现。 */
.agent-status {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-container);
}

.agent-status__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--text-tertiary);
}

.agent-status__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  flex: 1 1 120px;
  min-width: 0;
}

.agent-status__label {
  font-size: var(--font-size-small);
  font-weight: 600;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.agent-status__detail {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
  overflow-wrap: anywhere;
  line-height: 1.6;
}

.agent-status.is-ok { border-color: var(--sev-p3-border); background: var(--sev-p3-bg); }
.agent-status.is-ok .agent-status__dot { background: var(--status-success); }
.agent-status.is-unset { border-color: var(--sev-p2-border); background: var(--sev-p2-bg); }
.agent-status.is-unset .agent-status__dot { background: var(--status-warning); }
.agent-status.is-missing, .agent-status.is-error { border-color: var(--sev-p0-border); background: var(--sev-p0-bg); }
.agent-status.is-missing .agent-status__dot, .agent-status.is-error .agent-status__dot { background: var(--status-error); }

.agent-baseline {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3) var(--space-4);
  margin: 0;
  padding-top: var(--space-3);
}

.agent-baseline__item {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}
.agent-baseline dt { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.agent-baseline dd { margin: 0; font-size: var(--font-size-small); line-height: 1.6; overflow-wrap: anywhere; }
.agent-baseline__item.is-on dd { color: var(--sev-p3-text); }
.agent-baseline__item.is-off dd, .agent-baseline__item.is-inherit dd { color: var(--text-secondary); }

.agent-name-controls { display: flex; width: 100%; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.agent-name-select { flex: 1 1 170px; min-width: 0; }
.agent-mode-select, .agent-wide-select { width: 100%; }
.agent-name-empty { padding: var(--space-3) 0; text-align: center; font-size: var(--font-size-small); color: var(--text-tertiary); }
.agent-switch-control { display: flex; align-items: center; gap: var(--space-3); font-size: var(--font-size-small); color: var(--text-secondary); }

.agent-test {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  margin: var(--space-2) 18px;
  padding: var(--space-3);
  border: 1px solid var(--sev-p3-border);
  border-radius: var(--radius-md);
  font-size: var(--font-size-small);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.agent-test .el-icon { flex-shrink: 0; margin-top: 3px; }
.agent-test.is-ok { color: var(--sev-p3-text); background: var(--sev-p3-bg); }
.agent-test.is-fail { color: var(--sev-p0-text); background: var(--sev-p0-bg); border-color: var(--sev-p0-border); }

.agent-editor-foot {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-top: auto;
  padding: var(--space-5) 18px;
  border-top: 1px solid var(--border-subtle);
}
.agent-editor-foot__context { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.8; }
.agent-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.agent-actions > .el-button + .el-button { margin-left: 0; }
.agent-actions__hint { flex-basis: 100%; font-size: var(--font-size-caption); color: var(--text-tertiary); line-height: 1.6; }
.agent-actions__hint.is-dirty { color: var(--sev-p2-text); }

/* 按设置宿主实际可用宽度折页；窄内容列也能进入单列布局。 */
@container agent-settings (max-width: 760px) {
  .agent-workbook { grid-template-columns: minmax(0, 1fr); }
  .agent-bookmarks { flex-direction: row; flex-wrap: wrap; padding-top: 0; gap: var(--space-1); margin-bottom: var(--space-2); }
  .agent-bookmark { width: auto; min-width: 44px; min-height: 44px; writing-mode: horizontal-tb; border-right: 1px solid var(--border-default); border-radius: var(--radius-md); padding: var(--space-2) var(--space-3); }
  .agent-bookmark.is-active { border-color: var(--brand-400); }
  .agent-spread { grid-template-columns: minmax(0, 1fr); }
  .agent-sheet--map { border-radius: var(--radius-xl) var(--radius-xl) 0 0; padding: var(--space-4); }
  .agent-sheet--editor { border-left: 0; border-top: 1px solid var(--border-default); min-height: 480px; }
  .agent-baseline { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@container agent-settings (max-width: 380px) {
  .agent-sheet--map { padding: var(--space-3); }
  .agent-baseline { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (prefers-reduced-motion: reduce) {
  .agent-bookmark { transition: none; }
}
</style>
