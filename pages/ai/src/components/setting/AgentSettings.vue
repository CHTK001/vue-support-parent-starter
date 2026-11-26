<template>
  <!--
    Agent 配置面板 —— 「系统设置 → Agent 配置」（管理员专属）。

    会话底层就是 Agent，所以这一页不是「选个名称」的占位页，而是**所有会话
    Agent 的运行时基线**：MCP 工具、子代理委派、默认技能、记忆体、规划、
    工具循环轮数与 Token 预算。每一项都由后端装配会话 Agent 时真实读取
    （AiChatFacadeServiceImpl#maybeWrapAgent → AgentRuntimeProfile），改完下一轮
    对话即生效；默认值全部为「不接管」，不动配置时行为与改造前完全一致。

    自绘面板（先例：BrowserSettings / AppearanceSettings）：不经
    DefaultModelSettings 通用渲染器，直接读 /v2/settings/agent 并把各字段写回
    全局层；同时用 /api/agents/runtime/* 提供「测试解析」（保存前验证名称能否
    命中 AgentRegistry）与基线快照。
  -->
  <div class="agent-settings-panel">
    <!-- 运行状态：当前已保存配置的解析结果 -->
    <SettingsCard
      title="运行状态"
      subtitle="按已保存的唯一名称实时解析 AgentRegistry，并展示当前生效的运行时基线"
    >
      <div class="agent-status" :class="`is-${statusState}`">
        <span class="agent-status__dot" aria-hidden="true" />
        <div class="agent-status__body">
          <span class="agent-status__label">{{ statusLabel }}</span>
          <span v-if="statusDetail" class="agent-status__detail">{{ statusDetail }}</span>
        </div>
        <el-button size="small" :loading="statusLoading" @click="refreshStatus">重新检测</el-button>
      </div>

      <!-- 基线摘要：让「现在到底是什么配置」不靠控件也能一眼查到 -->
      <div class="agent-baseline">
        <span class="agent-baseline__item" :class="`is-${capabilityTone(baseline.mcp)}`">
          MCP：{{ capabilityText(baseline.mcp) }}
        </span>
        <span class="agent-baseline__item" :class="`is-${capabilityTone(baseline.subAgent)}`">
          子代理：{{ capabilityText(baseline.subAgent) }}
        </span>
        <span class="agent-baseline__item" :class="baseline.memory ? 'is-on' : 'is-off'">
          记忆体：{{ baseline.memory ? '开启' : '关闭' }}
        </span>
        <span class="agent-baseline__item" :class="baseline.planning ? 'is-on' : 'is-off'">
          规划：{{ baseline.planning ? '允许' : '不允许' }}
        </span>
        <span class="agent-baseline__item" :class="baseline.maxToolIterations > 0 ? 'is-on' : 'is-off'">
          工具轮数：{{ baseline.maxToolIterations > 0 ? baseline.maxToolIterations : '运行时默认' }}
        </span>
        <span class="agent-baseline__item" :class="baseline.maxTotalTokens > 0 ? 'is-on' : 'is-off'">
          Token 预算：{{ baseline.maxTotalTokens > 0 ? baseline.maxTotalTokens : '不限' }}
        </span>
        <span
          class="agent-baseline__item"
          :class="baseline.requiresAgent ? 'is-on' : 'is-off'"
          :title="baseline.requiresAgent
            ? '基线要求了 Agent 能力，会话即使没有工作间也会构建 Agent 运行时'
            : '基线未要求任何 Agent 能力，纯聊天会直连模型（不加 Agent 开销）'"
        >
          Agent 运行时：{{ baseline.requiresAgent ? '必需' : '按需' }}
        </span>
      </div>
    </SettingsCard>

    <!-- 唯一名称：下拉选择已注册 Agent + 保存前测试解析 -->
    <SettingsCard
      title="运行时 Agent"
      subtitle="后端按该名称从 AgentRegistry 解析运行时 Agent；保存前可先测试解析"
    >
      <SettingsRow
        label="Agent 名称"
        description="从已注册 Agent 中选择；也可直接输入新名称，用「测试解析」验证后再保存"
      >
        <div class="agent-name-controls">
          <el-select
            v-model="form.agentName"
            class="agent-name-select"
            filterable
            allow-create
            clearable
            placeholder="选择已注册 Agent"
            :loading="namesLoading"
          >
            <template #empty>
              <div class="agent-name-empty">尚无已注册 Agent</div>
            </template>
            <el-option v-for="item in agentNames" :key="item" :label="item" :value="item" />
          </el-select>
          <el-button :disabled="!form.agentName" :loading="testing" @click="testResolve">
            测试解析
          </el-button>
        </div>
      </SettingsRow>

      <!-- 测试解析结果（就地展示，不发全局提示） -->
      <div v-if="testResult" class="agent-test" :class="testResult.ok ? 'is-ok' : 'is-fail'">
        <el-icon :size="14">
          <component :is="testResult.ok ? CircleCheckFilled : CircleCloseFilled" />
        </el-icon>
        <span>{{ testResult.text }}</span>
      </div>
    </SettingsCard>

    <!-- Agent 能力基线 -->
    <SettingsCard
      title="Agent 能力基线"
      subtitle="会话 Agent 的默认能力开关；角色/会话已显式配置时以角色为准（平台 OFF 始终优先）"
    >
      <SettingsRow
        label="MCP 工具"
        description="inherit=沿用角色/会话配置；on=角色未配置时打开；off=强制关闭（角色无法自行打开）"
      >
        <el-select v-model="form.mcpMode" class="agent-mode-select">
          <el-option label="沿用角色配置" value="inherit" />
          <el-option label="默认打开" value="on" />
          <el-option label="强制关闭" value="off" />
        </el-select>
      </SettingsRow>

      <SettingsRow
        label="MCP 服务器清单"
        description="留空=连接全部已启用服务器；填写后作为基线白名单，角色/会话的显式选择仍优先"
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
          :disabled="form.mcpMode === 'off'"
          :loading="mcpLoading"
          placeholder="留空 = 全部已启用服务器"
        >
          <template #empty>
            <div class="agent-name-empty">尚未登记 MCP 服务器</div>
          </template>
          <el-option
            v-for="item in mcpServers"
            :key="item.id"
            :label="item.enabled ? item.name : `${item.name}（已停用）`"
            :value="item.id"
          />
        </el-select>
      </SettingsRow>

      <SettingsRow
        label="子代理委派"
        description="inherit=沿用角色配置；on=角色未配置时打开（AUTO 路由）；off=强制关闭"
      >
        <el-select v-model="form.subAgentMode" class="agent-mode-select">
          <el-option label="沿用角色配置" value="inherit" />
          <el-option label="默认打开" value="on" />
          <el-option label="强制关闭" value="off" />
        </el-select>
      </SettingsRow>

      <SettingsRow
        label="默认技能"
        description="角色未选技能时注入这些技能；角色已选技能时以角色为准（不叠加，避免意外扩权）"
      >
        <el-select
          v-model="form.defaultSkills"
          class="agent-wide-select"
          multiple
          filterable
          clearable
          collapse-tags
          collapse-tags-tooltip
          :loading="skillsLoading"
          placeholder="留空 = 不注入默认技能"
        >
          <template #empty>
            <div class="agent-name-empty">尚未安装技能</div>
          </template>
          <el-option
            v-for="item in skills"
            :key="item.id"
            :label="item.enabled ? item.name : `${item.name}（已停用）`"
            :value="item.id"
          />
        </el-select>
      </SettingsRow>

      <SettingsRow
        label="记忆体"
        description="仅 agentscope / langchain4j 运行时生效；opencode 在独立进程内自管会话记忆"
      >
        <el-switch v-model="form.memory" />
      </SettingsRow>

      <SettingsRow
        label="允许规划"
        description="开启后会话可进入只读规划模式：先调研出计划，用户批准后才执行写入类操作"
      >
        <el-switch v-model="form.planning" />
      </SettingsRow>
    </SettingsCard>

    <!-- 执行约束 -->
    <SettingsCard
      title="执行约束"
      subtitle="控制单轮 Agent 的工具循环深度与 Token 消耗上限；0 表示不接管"
    >
      <SettingsRow
        label="工具循环轮数上限"
        description="0=沿用运行时默认（一般 5 轮）。数值越大单轮可做的工具调用越多，耗时与费用也越高；规划模式固定为 10 轮"
      >
        <el-input-number v-model="form.maxToolIterations" :min="0" :max="50" :step="1" controls-position="right" />
      </SettingsRow>

      <SettingsRow
        label="Token 预算上限"
        description="0=不设预算；超限即熔断收尾。会话目标自带的预算优先于本项"
      >
        <el-input-number
          v-model="form.maxTotalTokens"
          :min="0"
          :max="100000000"
          :step="10000"
          controls-position="right"
        />
      </SettingsRow>
    </SettingsCard>

    <!-- 保存 -->
    <div class="agent-actions">
      <span v-if="dirty" class="agent-actions__hint">有未保存的改动</span>
      <el-button :disabled="!dirty || saving" @click="resetForm">撤销改动</el-button>
      <el-button type="primary" :loading="saving" :disabled="!dirty" @click="save">
        保存配置
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { message } from '@repo/core'
import { CircleCheckFilled, CircleCloseFilled } from '@element-plus/icons-vue'
import { agentApi, mcpApi } from '@/services/javaApi'
import { apiService } from '@/services/ApiService'
import SettingsCard from './SettingsCard.vue'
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

const agentNames = ref<string[]>([])
const namesLoading = ref(false)
const mcpServers = ref<SelectOption[]>([])
const mcpLoading = ref(false)
const skills = ref<SelectOption[]>([])
const skillsLoading = ref(false)

const baseline = ref<RuntimeBaseline>({ ...EMPTY_BASELINE })
const statusLoading = ref(false)
const testing = ref(false)
const saving = ref(false)
const statusState = ref<StatusState>('loading')
const statusLabel = ref('检测中…')
const statusDetail = ref('')
const testResult = ref<{ ok: boolean; text: string } | null>(null)

/** 字段级规范化：把后端可能回的空值/字符串统一成表单类型 */
const normalizeForm = (source: any): AgentForm => {
  const base = createForm()
  if (!source || typeof source !== 'object') return base
  /*
   * 后端 /v2/settings/{group} 回的是**原始字符串**（sys_ai_global_setting.value 列），
   * 不是类型化 JSON：布尔是 "true"/"false"，清单是 "a,b"。直接 !!value 会把
   * "false" 判成 true、把 "a,b" 判成非数组而丢空——必须按字符串解析。
   */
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
    agentName: typeof source.agent_name === 'string' ? source.agent_name : '',
    mcpMode: asSwitch(source.agent_mcp_mode),
    mcpServers: asList(source.agent_mcp_servers),
    subAgentMode: asSwitch(source.agent_sub_agent_mode),
    defaultSkills: asList(source.agent_default_skills),
    memory: asBool(source.agent_memory, true),
    planning: asBool(source.agent_planning, false),
    maxToolIterations: asInt(source.agent_max_tool_iterations),
    maxTotalTokens: asInt(source.agent_max_total_tokens),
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

/** 取实现类短名（全限定名最后一段），展示更清爽 */
const shortImpl = (impl: unknown): string => {
  if (typeof impl !== 'string' || !impl) return '未知'
  return impl.split('.').pop() || impl
}

/** 检测当前已保存配置的解析状态（/configured 不带 name → 后端读库） */
async function refreshStatus(): Promise<void> {
  statusLoading.value = true
  try {
    const res: any = await agentApi.resolveConfigured()
    const data = res?.data ?? res ?? {}
    const agent = data.agent ?? {}
    statusState.value = 'ok'
    const shownName = data.name || saved.value.agentName || '（未命名）'
    statusLabel.value = `解析成功：${shownName}`
    statusDetail.value = `实现 ${shortImpl(agent.impl)} · ${data.runtime ? '运行中' : '未托管运行态'}`
  } catch (e: any) {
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
    statusLoading.value = false
  }
}

/** 刷新基线摘要（与后端装配会话 Agent 的解析入口同源） */
async function loadBaseline(): Promise<void> {
  try {
    const res: any = await agentApi.runtimeBaseline()
    const data = res?.data ?? res ?? {}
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
  } catch {
    // 基线是辅助信息：读不到时保持默认快照，不打断配置流程
    baseline.value = { ...EMPTY_BASELINE }
  }
}

/** 已注册 Agent 名称清单（下拉选项，字典序） */
async function loadNames(): Promise<void> {
  namesLoading.value = true
  try {
    const res: any = await agentApi.runtimeNames()
    const raw = res?.data ?? res ?? []
    agentNames.value = Array.isArray(raw) ? raw.map(String) : []
  } catch {
    // 拉取失败保持空选项（下拉内展示空态），不打断配置流程
    agentNames.value = []
  } finally {
    namesLoading.value = false
  }
}

/** MCP 服务器选项（基线白名单用；停用的也列出但标注，避免「明明登记过却选不到」） */
async function loadMcpServers(): Promise<void> {
  mcpLoading.value = true
  try {
    const res: any = await mcpApi.list()
    const raw = res?.data ?? res ?? []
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
    const raw = res?.data ?? res ?? {}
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
  const name = (form.agentName || '').trim()
  if (!name) return
  testing.value = true
  try {
    const res: any = await agentApi.resolveConfigured(name)
    const data = res?.data ?? res ?? {}
    const agent = data.agent ?? {}
    testResult.value = {
      ok: true,
      text: `解析成功：${data.name ?? name} → 实现 ${shortImpl(agent.impl)}${data.runtime ? '（运行中）' : ''}`,
    }
  } catch (e: any) {
    testResult.value = { ok: false, text: e?.message || '解析失败' }
  } finally {
    testing.value = false
  }
}

/** 撤销改动：回到最近一次保存/加载的基线 */
function resetForm(): void {
  Object.assign(form, cloneForm(saved.value))
  testResult.value = null
}

/** 保存到全局层（管理员）；空值传 null = 撤销该字段配置 */
async function save(): Promise<void> {
  saving.value = true
  try {
    const name = (form.agentName || '').trim()
    const payload: Record<string, unknown> = {
      agent_name: name || null,
      agent_mcp_mode: form.mcpMode,
      agent_mcp_servers: form.mcpServers.length ? form.mcpServers.join(',') : null,
      agent_sub_agent_mode: form.subAgentMode,
      agent_default_skills: form.defaultSkills.length ? form.defaultSkills.join(',') : null,
      agent_memory: form.memory,
      agent_planning: form.planning,
      agent_max_tool_iterations: form.maxToolIterations,
      agent_max_total_tokens: form.maxTotalTokens,
    }
    await apiService.updateGroupSettings('agent', payload)
    // 以服务端回读为准重建「已保存」快照：数组字段必须深拷贝，否则撤销会改到快照
    const next = cloneForm({ ...form, agentName: name })
    saved.value = next
    Object.assign(form, cloneForm(next))
    testResult.value = null
    message.success('Agent 配置已保存')
    // 保存后重读：以服务端解析结果为准，避免「界面值」与「生效值」两处真相
    await Promise.all([refreshStatus(), loadBaseline()])
  } catch (e: any) {
    message.error(e?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  void loadNames()
  void loadMcpServers()
  void loadSkills()
  try {
    const settings: any = await apiService.fetchGroupSettings('agent')
    // 后端回的是「两层 data」信封（{success,data:{field->value}}，成功时无 code 键，
    // 框架 unwrapBody 不拆），与 GeneralSettings / SearchSettings 同口径取内层。
    const next = normalizeForm(settings?.data ?? settings)
    Object.assign(form, cloneForm(next))
    saved.value = cloneForm(next)
  } catch {
    // 后端不可用时保持空配置，状态徽标会显示检测失败
  }
  await Promise.all([refreshStatus(), loadBaseline()])
})
</script>

<style scoped>
.agent-settings-panel {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 状态徽标：四态用 sev-p* 令牌着色（明暗主题各自有定义） */
.agent-status {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
  transition:
    border-color 0.2s var(--ease-out),
    background 0.2s var(--ease-out);
}

.agent-status__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--text-tertiary);
}

.agent-status__body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.agent-status__label {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
}

.agent-status__detail {
  font-size: 12px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.agent-status.is-ok {
  border-color: var(--sev-p3-border);
  background: var(--sev-p3-bg);
}

.agent-status.is-ok .agent-status__dot {
  background: var(--status-success);
  box-shadow: 0 0 0 3px var(--sev-p3-border);
}

.agent-status.is-unset {
  border-color: var(--sev-p2-border);
  background: var(--sev-p2-bg);
}

.agent-status.is-unset .agent-status__dot {
  background: var(--status-warning);
  box-shadow: 0 0 0 3px var(--sev-p2-border);
}

.agent-status.is-missing {
  border-color: var(--sev-p0-border);
  background: var(--sev-p0-bg);
}

.agent-status.is-missing .agent-status__dot {
  background: var(--status-error);
  box-shadow: 0 0 0 3px var(--sev-p0-border);
}

/* 基线摘要：一行一枚小徽标，状态用 koi 令牌着色 */
.agent-baseline {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.agent-baseline__item {
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.5;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
  color: var(--text-secondary);
  white-space: nowrap;
}

.agent-baseline__item.is-on {
  color: var(--sev-p3-text);
  border-color: var(--sev-p3-border);
  background: var(--sev-p3-bg);
}

.agent-baseline__item.is-off {
  color: var(--text-tertiary);
  border-color: var(--border-subtle);
  background: var(--bg-elevated);
}

.agent-baseline__item.is-inherit {
  color: var(--text-secondary);
  border-color: var(--border-strong, var(--border-subtle));
  background: var(--bg-elevated);
}

/* 名称行控件 */
.agent-name-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.agent-name-select {
  width: 220px;
}

.agent-mode-select {
  width: 100%;
}

.agent-wide-select {
  width: 100%;
}

.agent-name-empty {
  padding: 12px 0;
  text-align: center;
  font-size: 12px;
  color: var(--text-tertiary);
}

/* 测试解析结果 */
.agent-test {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 8px 0 4px;
  padding: 8px 12px;
  border-radius: var(--radius-md);
  font-size: 12px;
}

.agent-test.is-ok {
  color: var(--sev-p3-text);
  background: var(--sev-p3-bg);
  border: 1px solid var(--sev-p3-border);
}

.agent-test.is-fail {
  color: var(--sev-p0-text);
  background: var(--sev-p0-bg);
  border: 1px solid var(--sev-p0-border);
}

/* 底部操作条 */
.agent-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  padding: 4px 2px 0;
}

.agent-actions__hint {
  margin-right: auto;
  font-size: 12px;
  color: var(--status-warning);
}
</style>
