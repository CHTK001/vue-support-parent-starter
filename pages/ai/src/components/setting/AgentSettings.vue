<template>
  <!--
    Agent 配置面板 —— 「系统设置 → Agent 配置」（管理员专属）。

    自绘面板（先例：BrowserSettings / AppearanceSettings）：不经
    DefaultModelSettings 通用渲染器，直接读 /v2/settings/agent 并把
    agent.agent_name 写回全局层；同时用 /api/agents/runtime/* 提供
    「测试解析」（保存前验证名称能否命中 AgentRegistry）与状态徽标。
  -->
  <div class="agent-settings-panel">
    <!-- 运行状态：当前已保存配置的解析结果 -->
    <SettingsCard
      title="运行状态"
      subtitle="按已保存的唯一名称实时解析 AgentRegistry，验证后端能否命中该 Agent"
    >
      <div class="agent-status" :class="`is-${statusState}`">
        <span class="agent-status__dot" aria-hidden="true" />
        <div class="agent-status__body">
          <span class="agent-status__label">{{ statusLabel }}</span>
          <span v-if="statusDetail" class="agent-status__detail">{{ statusDetail }}</span>
        </div>
        <el-button size="small" :loading="statusLoading" @click="refreshStatus">重新检测</el-button>
      </div>
    </SettingsCard>

    <!-- 唯一名称：下拉选择已注册 Agent + 保存前测试解析 -->
    <SettingsCard
      title="Agent 唯一名称"
      subtitle="后端按该名称从 AgentRegistry 解析运行时 Agent；保存前可先测试解析"
    >
      <SettingsRow
        label="Agent 名称"
        description="从已注册 Agent 中选择；也可直接输入新名称，用「测试解析」验证后再保存"
      >
        <div class="agent-name-controls">
          <el-select
            v-model="agentName"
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
          <el-button :disabled="!agentName" :loading="testing" @click="testResolve">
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

      <SettingsRow label="保存" description="写入全局层（sys_ai_global_setting）；清空名称即撤销配置">
        <el-button type="primary" :loading="saving" :disabled="!dirty" @click="save">
          保存配置
        </el-button>
      </SettingsRow>
    </SettingsCard>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { message } from '@repo/core'
import { CircleCheckFilled, CircleCloseFilled } from '@element-plus/icons-vue'
import { agentApi } from '@/services/javaApi'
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

const agentName = ref('')
const savedName = ref('')
const agentNames = ref<string[]>([])
const namesLoading = ref(false)
const statusLoading = ref(false)
const testing = ref(false)
const saving = ref(false)
const statusState = ref<StatusState>('loading')
const statusLabel = ref('检测中…')
const statusDetail = ref('')
const testResult = ref<{ ok: boolean; text: string } | null>(null)

/** 有改动才允许保存（含「清空即撤销」） */
const dirty = computed(() => (agentName.value || '').trim() !== (savedName.value || '').trim())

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
    statusLabel.value = `解析成功：${data.name ?? (savedName.value || '（未命名）')}`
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

/** 保存前测试解析：直接验证当前输入名称能否命中注册表（不读库） */
async function testResolve(): Promise<void> {
  const name = (agentName.value || '').trim()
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

/** 保存到全局层（管理员）；空值传 null = 撤销配置 */
async function save(): Promise<void> {
  saving.value = true
  try {
    const value = (agentName.value || '').trim()
    await apiService.updateGroupSettings('agent', { agent_name: value || null })
    savedName.value = value
    testResult.value = null
    message.success('Agent 配置已保存')
    await refreshStatus()
  } catch (e: any) {
    message.error(e?.message || '保存失败')
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  loadNames()
  try {
    const settings: any = await apiService.fetchGroupSettings('agent')
    const name = typeof settings?.agent_name === 'string' ? settings.agent_name : ''
    agentName.value = name
    savedName.value = name
  } catch {
    // 后端不可用时保持空配置，状态徽标会显示检测失败
  }
  await refreshStatus()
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

/* 名称行控件 */
.agent-name-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.agent-name-select {
  width: 220px;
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
</style>
