<template>
  <!-- 每个 Agent 独立持久化；能力地图与工作簿编辑当前选中记录。 -->
  <div class="agent-settings-panel">
    <div class="agent-layout" :class="{ 'agent-layout--embedded': embedded }">
    <nav v-if="!embedded" class="agent-catalog" aria-label="选择 Agent" @keydown="onCatalogKeydown">
      <p class="agent-section-label">Agent 目录 · {{ settingsState === 'loading' ? '读取中' : settingsState === 'error' ? agents.length ? `${agents.length}（上次读取）` : '未读取' : agents.length }}</p>
      <el-input v-model="catalogKeyword" class="agent-catalog-search" clearable aria-label="搜索 Agent 目录" placeholder="搜索名称、模型或状态" :disabled="saving || settingsState === 'loading'" />
      <div class="agent-catalog-filters" role="group" aria-label="目录筛选">
        <ReSegmented v-model="catalogFilter" :options="catalogFilterOptions" :disabled="saving || settingsState === 'loading'" aria-label="目录状态筛选" />
        <el-select v-model="catalogSort" class="agent-catalog-sort" aria-label="目录排序" :disabled="saving || settingsState === 'loading'">
          <ReOption label="按名称" value="name" />
          <ReOption label="按更新优先" value="dirty" />
          <ReOption label="按启用优先" value="enabled" />
        </el-select>
      </div>
      <p v-if="settingsState === 'loading'" class="agent-catalog-loading" role="status" aria-live="polite">正在读取 Agent 目录…</p>
      <p v-else-if="(catalogKeyword.trim() || catalogFilter !== 'all') && settingsState === 'ready'" class="agent-catalog-result" role="status">找到 {{ filteredAgents.length }} 个 Agent</p>
      <button v-for="item in filteredAgents" :key="item.agent_id" type="button" class="agent-catalog-item"
        :data-agent-id="item.agent_id"
        :class="{ 'is-active': selectedId === item.agent_id }" :aria-current="selectedId === item.agent_id ? 'true' : undefined"
        :tabindex="catalogTabIndex(item.agent_id)" :disabled="saving" @click="selectAgent(item.agent_id)">
        <el-icon aria-hidden="true"><Cpu /></el-icon>
        <span><strong>{{ item.name }}</strong><small>{{ draftChangedLabel(item.agent_id) || (item.enabled === false ? '已停用' : '独立配置') }}</small></span>
        <span v-if="draftChanged(item.agent_id)" class="agent-change-count" aria-label="有未保存的改动">{{ draftChangedCount(item.agent_id) }}</span>
      </button>
      <div v-if="settingsState === 'error' && !agents.length" class="agent-catalog-failed" role="alert">
        <p>目录读取失败，请重试后再筛选。</p>
        <ReButton size="small" @click="loadSettings">重新加载</ReButton>
      </div>
      <p v-else-if="(catalogKeyword.trim() || catalogFilter !== 'all') && !filteredAgents.length && settingsState === 'ready'" class="agent-catalog-empty" role="status">未找到匹配的 Agent，请调整搜索或筛选</p>
      <p v-else-if="!filteredAgents.length && settingsState === 'ready' && !catalogKeyword.trim() && catalogFilter === 'all'" class="agent-catalog-empty" role="status">暂无 Agent，点击下方「创建 Agent」添加</p>
      <button type="button" class="agent-catalog-item agent-catalog-create" :data-agent-id="NEW_ID" :class="{ 'is-active': selectedId === NEW_ID }"
        :aria-current="selectedId === NEW_ID ? 'true' : undefined"
        :tabindex="catalogTabIndex(NEW_ID)"
        :disabled="saving || settingsState === 'loading' || settingsState === 'error'" @click="createAgentDraft">
        <el-icon aria-hidden="true"><Plus /></el-icon><span>{{ selectedId === NEW_ID || drafts[NEW_ID] ? '新 Agent 草稿' : '创建 Agent' }}</span>
      </button>
    </nav>
    <div class="agent-detail">
    <ReErrorState v-if="settingsState === 'error'" size="compact" title="Agent 列表读取失败" :description="settingsError" retry-text="重新加载" @retry="loadSettings" />
    <div v-else-if="!selectedId" class="agent-empty" role="status">
      <el-icon aria-hidden="true"><Cpu /></el-icon>
      <p>{{ settingsState === 'loading' ? '正在读取 Agent…' : '创建第一个 Agent' }}</p>
      <span>每个 Agent 都有自己的名称、工具、技能和执行边界。</span>
      <ReButton v-if="settingsState === 'ready'" type="primary" @click="createAgentDraft">创建 Agent</ReButton>
    </div>
    <div v-else class="agent-workbook">
      <nav class="agent-bookmarks" role="tablist" aria-label="Agent 配置分组" @keydown="onBookmarkKeydown">
        <button
          v-for="group in editorGroups"
          :key="group.id"
          type="button"
          class="agent-bookmark"
          role="tab"
          :id="`bookmark-${group.id}`"
          :data-group="group.id"
          :aria-selected="activeGroup === group.id"
          :tabindex="activeGroup === group.id ? 0 : -1"
          :class="{ 'is-active': activeGroup === group.id }"
          aria-controls="agent-workbook-editor"
          @click="activeGroup = group.id"
        >
          <el-icon aria-hidden="true"><component :is="group.icon" /></el-icon>
          <span>{{ group.label }}</span>
          <span v-if="groupChangedCount(group.keys) > 0" class="agent-change-count" :aria-label="`${group.label}有 ${groupChangedCount(group.keys)} 项未保存`">{{ groupChangedCount(group.keys) }}</span>
        </button>
      </nav>

      <div class="agent-spread">
        <section class="agent-sheet agent-sheet--map" aria-label="Agent 能力与已保存基线">
          <AgentCapabilityMap
            v-if="settingsState === 'ready'"
            v-model="activeGroup"
            :agent-name="form.agentName"
            :identity-changed="groupChanged(['agentName', 'providerId', 'model', 'runtimeProvider', 'enabled'])"
            :identity-changed-count="groupChangedCount(['agentName', 'providerId', 'model', 'runtimeProvider', 'enabled'])"
            :nodes="capabilityNodes"
          />
          <p v-if="settingsState === 'ready'" class="agent-map-caption">选择能力节点，在右页编辑。连线表示配置归属。</p>
          <div v-else class="agent-load-state" role="status" aria-live="polite">
            <span>{{ settingsState === 'loading' ? '正在读取 Agent 配置…' : 'Agent 配置读取失败，重试后可继续编辑。' }}</span>
            <ReButton v-if="settingsFailed" size="small" @click="loadSettings">重新加载配置</ReButton>
          </div>

          <div class="agent-saved-state">
            <p class="agent-section-label">{{ selectedId === NEW_ID ? '新 Agent · 尚未保存' : `${saved.agentName} · 已保存配置` }}</p>
            <div class="agent-status" :class="`is-${statusState}`" role="status" aria-live="polite">
              <span class="agent-status__dot" aria-hidden="true" />
              <div class="agent-status__body">
                <span class="agent-status__label">{{ statusLabel }}</span>
                <span v-if="statusDetail" class="agent-status__detail">{{ statusDetail }}</span>
              </div>
              <ReButton size="small" :disabled="selectedId === NEW_ID" :loading="statusLoading" @click="refreshStatus">重新检测</ReButton>
            </div>
            <p v-if="baselineState === 'loading'" class="agent-map-caption" role="status">正在读取运行时基线…</p>
            <ReErrorState v-else-if="baselineState === 'error'" size="compact" title="运行时基线读取失败" description="运行时基线暂不可用。" retry-text="重试基线" @retry="loadBaseline" />
            <template v-else-if="selectedId !== NEW_ID">
              <button type="button" class="agent-baseline-toggle" :aria-expanded="baselineOpen" @click="baselineOpen = !baselineOpen">{{ baselineOpen ? '收起已保存基线' : '查看已保存基线' }}（{{ baselineItems.length }} 项）</button>
              <dl v-if="baselineOpen" class="agent-baseline" aria-label="当前 Agent 已保存的运行时配置">
                <div v-for="item in baselineItems" :key="item.label" class="agent-baseline__item" :class="`is-${item.tone}`">
                  <dt>{{ item.label }}</dt>
                  <dd>{{ item.value }}</dd>
                </div>
              </dl>
            </template>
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
          <div v-show="settingsState === 'ready' && activeGroup === 'identity'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-identity`">
            <SettingsRow stack label="Agent 名称" description="为这个 Agent 设置唯一名称。创建并保存后，可按名称解析该 Agent。">
              <div class="agent-name-controls">
                <el-input
                  v-model="form.agentName"
                  class="agent-name-select"
                  clearable
                  aria-label="Agent 名称"
                  placeholder="输入 Agent 唯一名称"
                  :disabled="saving"
                  :aria-invalid="!!nameError"
                  aria-describedby="agent-name-error"
                />
                <p v-if="nameError" id="agent-name-error" class="agent-field-error" role="alert">{{ nameError }}</p>
                <ReButton :disabled="selectedId === NEW_ID || form.agentName.trim() !== saved.agentName || saving" :loading="testing" @click="testResolve">测试解析</ReButton>
              </div>
            </SettingsRow>
            <SettingsRow stack label="Agent 引擎" description="引擎负责执行，渠道和模型负责推理。两者可独立组合，实际支持范围由下方能力清单说明。">
              <el-select v-model="form.runtimeProvider" class="agent-wide-select" aria-label="Agent 引擎" :disabled="saving" :loading="runtimesLoading">
                <ReOption label="继承全局引擎" value="" />
                <ReOption v-if="unlistedRuntime" :value="unlistedRuntime" :label="`${unlistedRuntime}（目录暂不可用）`" disabled />
                <ReOption v-for="item in runtimeProviders" :key="item.id" :value="item.id" :label="`${item.name}${item.available ? '' : `（不可用：${item.reason || '目录暂不可用'}）`}`" :disabled="!item.available" />
              </el-select>
              <p v-if="runtimesError" class="agent-field-error" role="status">{{ runtimesError }} <ReButton size="small" @click="loadRuntimeProviders">重试</ReButton></p>
              <p v-if="selectedRuntime?.reason" class="agent-runtime-note" role="status">{{ selectedRuntime.reason }}</p>
              <div v-if="selectedRuntime" class="agent-runtime-features" aria-label="所选引擎声明的能力">
                <span v-for="feature in selectedRuntime.features" :key="feature">{{ runtimeFeatureLabel(feature) }}</span>
                <span v-if="!selectedRuntime.features.length">引擎未声明能力</span>
              </div>
              <p v-if="readOnlyRuntime" class="agent-runtime-note" role="status">原生只读限制始终生效，平台 Shell 设置不会开启原生写入能力。其它配置的支持范围以能力清单为准；引擎和模型品牌可独立选择。</p>
            </SettingsRow>
            <SettingsRow stack label="绑定模型" description="选择渠道和模型。同名模型按渠道分别列出；启用前必须完成绑定。">
              <el-select v-model="selectedModelKey" filterable clearable class="agent-wide-select" aria-label="绑定模型"
                :disabled="saving" :loading="modelsLoading" placeholder="选择渠道 / 模型"
                :aria-invalid="!!modelError" aria-describedby="agent-model-error">
                <ReOption v-if="unlistedModel" :value="unlistedModel.key" :label="unlistedModel.label" disabled />
                <ReOption v-for="item in modelOptions" :key="item.key" :value="item.key" :label="item.label" />
              </el-select>
              <p v-if="modelError" id="agent-model-error" class="agent-field-error" role="alert">{{ modelError }}</p>
              <p v-if="modelsError" class="agent-field-error" role="status">{{ modelsError }} <ReButton size="small" @click="loadModels">重试</ReButton></p>
            </SettingsRow>
            <SettingsRow stack label="启用 Agent" description="启用后注册独立实例；停用后保留配置并释放该实例的私有连接。">
              <div class="agent-switch-control"><ReSegmented v-model="form.enabled" :options="booleanOptions" :disabled="saving" aria-label="启用 Agent" /></div>
            </SettingsRow>
            <SettingsRow v-if="parentAgentId || currentRecord?.parent_id" stack label="执行顺序" description="子 Agent 在父级清单中的顺序，由后端保存与排序。">
              <ReInputNumber layout="default" v-model="form.sortOrder" :disabled="saving" aria-label="子 Agent 执行顺序" :min="0" :max="2147483647" :precision="0" controls-position="right" />
            </SettingsRow>
            <div v-if="testResult" class="agent-test" :class="testResult.ok ? 'is-ok' : 'is-fail'" role="status" aria-live="polite">
              <el-icon :size="14" aria-hidden="true"><component :is="testResult.ok ? CircleCheckFilled : CircleCloseFilled" /></el-icon>
              <span>{{ testResult.text }}</span>
            </div>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'prompts'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-prompts`">
            <SettingsRow stack label="Agent 描述" description="用于识别该 Agent 的用途和职责。">
              <el-input v-model="form.description" :disabled="saving" type="textarea" :rows="3" aria-label="Agent 描述" />
            </SettingsRow>
            <SettingsRow stack label="角色" description="设置 Agent 承担的角色。">
              <el-input v-model="form.role" :disabled="saving" aria-label="Agent 角色" />
            </SettingsRow>
            <SettingsRow stack label="系统指令" description="完整系统提示词留空时，由运行时根据指令和定义生成提示词。">
              <el-input v-model="form.instruction" :disabled="saving" type="textarea" :rows="6" aria-label="Agent 系统指令" />
            </SettingsRow>
            <SettingsRow stack label="完整系统提示词" description="填写后覆盖自动生成的系统提示词；清空后恢复自动生成。">
              <el-input v-model="form.systemPrompt" :disabled="saving" type="textarea" :rows="8" aria-label="Agent 完整系统提示词" />
            </SettingsRow>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'tools'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-tools`">
            <SettingsRow stack label="Shell 工具" description="允许使用命令工具，仍受账号权限和审批约束。引擎无法表达禁用限制时，后端会拒绝执行。">
              <div class="agent-switch-control"><ReSegmented v-model="form.shellTool" :options="booleanOptions" :disabled="saving" aria-label="Shell 工具" /></div>
              <p v-if="readOnlyRuntime" class="agent-runtime-note" role="status">原生只读限制始终生效；开启平台 Shell 不会赋予原生写入能力，实际支持范围以引擎能力清单为准。</p>
            </SettingsRow>
            <SettingsRow stack label="MCP 工具" description="独立控制这个 Agent 的 MCP 能力；继承运行时默认当前为关闭。">
              <el-select v-model="form.mcpMode" :disabled="saving" class="agent-mode-select" aria-label="MCP 工具">
                <ReOption label="继承运行时默认（关闭）" value="inherit" />
                <ReOption label="打开" value="on" />
                <ReOption label="强制关闭" value="off" />
              </el-select>
            </SettingsRow>
            <SettingsRow
              stack
              label="MCP 服务器清单"
              description="继承目录只连接已启用服务器；仅用所选项时，空清单表示不连接。"
              :disabled="form.mcpMode === 'off'"
            >
              <el-select v-model="form.mcpInherit" class="agent-mode-select" aria-label="MCP 清单来源" :disabled="saving || form.mcpMode === 'off'">
                <ReOption label="继承已启用目录" :value="true" /><ReOption label="仅用所选项（可为空）" :value="false" />
              </el-select>
              <el-select
                v-if="!form.mcpInherit"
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
                <template #empty><div class="agent-name-empty">{{ mcpError ? 'MCP 目录未读取' : mcpLoading ? '正在读取 MCP 目录' : '尚未登记 MCP 服务器' }}</div></template>
                <ReOption
                  v-for="item in mcpServers"
                  :key="item.id"
                  :label="item.enabled ? item.name : `${item.name}（已停用）`"
                  :value="item.id"
                />
              </el-select>
              <p v-if="mcpError" class="agent-field-error" role="status">{{ mcpError }} <ReButton size="small" @click="loadMcpServers">重试</ReButton></p>
            </SettingsRow>
            <p v-if="form.mcpMode === 'off'" class="agent-chapter-note">MCP 已强制关闭。服务器清单保留，重新开启后可继续编辑。</p>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'collaboration'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-collaboration`">
            <SettingsRow stack label="编排模式" description="按引擎能力选择。PIPELINE / FAN_OUT 仅编排子 Agent；主 Agent 可限总 Token，决策、重试、压缩与规划须在子 Agent 配置，主 Agent 开启将被拒绝。">
              <el-select v-model="form.mode" class="agent-wide-select" :disabled="saving" aria-label="Agent 编排模式">
                <ReOption label="沿用现有编排规则" value="" />
                <ReOption label="SINGLE · 单 Agent" value="SINGLE" />
                <ReOption label="ROUTER · 路由选择" value="ROUTER" />
                <ReOption label="AUTO · 自主委派" value="AUTO" />
                <ReOption label="PIPELINE · 顺序编排子 Agent" value="PIPELINE" />
                <ReOption label="FAN_OUT · 并行编排子 Agent" value="FAN_OUT" />
                <ReOption label="PLAN_AND_EXECUTE · 规划后执行" value="PLAN_AND_EXECUTE" />
              </el-select>
            </SettingsRow>
            <SettingsRow stack label="子代理委派" description="打开后装配此 Agent 下已启用的子代理；关闭时仅执行主 Agent。继承默认当前为关闭。">
              <el-select v-model="form.subAgentMode" :disabled="saving" class="agent-mode-select" aria-label="子代理委派">
                <ReOption label="继承运行时默认（关闭）" value="inherit" />
                <ReOption label="打开" value="on" />
                <ReOption label="强制关闭" value="off" />
              </el-select>
            </SettingsRow>
            <SettingsRow stack label="默认技能" description="继承目录使用已启用技能；仅用所选项时，空清单表示不注入技能。">
              <el-select v-model="form.skillsInherit" class="agent-mode-select" aria-label="技能清单来源" :disabled="saving">
                <ReOption label="继承已启用目录" :value="true" /><ReOption label="仅用所选项（可为空）" :value="false" />
              </el-select>
              <el-select
                v-if="!form.skillsInherit"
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
                placeholder="未选择 = 不注入技能"
              >
                <template #empty><div class="agent-name-empty">{{ skillsError ? '技能目录未读取' : skillsLoading ? '正在读取技能目录' : '尚未安装技能' }}</div></template>
                <ReOption
                  v-for="item in skills"
                  :key="item.id"
                  :label="item.enabled ? item.name : `${item.name}（已停用）`"
                  :value="item.id"
                />
              </el-select>
              <p v-if="skillsError" class="agent-field-error" role="status">{{ skillsError }} <ReButton size="small" @click="loadSkills">重试</ReButton></p>
            </SettingsRow>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'thinking'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-thinking`">
            <SettingsRow stack label="记忆体" description="默认在当前 Agent 实例内保留会话上下文；长期保存由 AI 业务后端管理。关闭记忆需所选引擎支持。">
              <div class="agent-switch-control">
                <ReSegmented v-model="form.memory" :options="booleanOptions" :disabled="saving" aria-label="记忆体" />
              </div>
            </SettingsRow>
            <SettingsRow stack label="允许规划" description="控制这个 Agent 的规划能力，具体执行方式由所选运行时提供。">
              <div class="agent-switch-control">
                <ReSegmented v-model="form.planning" :options="booleanOptions" :disabled="saving" aria-label="允许规划" />
              </div>
            </SettingsRow>
            <SettingsRow stack label="规划子任务上限" description="0 表示沿用运行时默认值。">
              <ReInputNumber layout="default" v-model="form.planMaxTask" :disabled="saving" aria-label="规划子任务上限" :min="0" :max="2147483647" :precision="0" controls-position="right" />
            </SettingsRow>
            <SettingsRow stack label="上下文压缩" description="按消息数量压缩上下文；原生 CLI 可能自行管理压缩，以引擎能力为准。">
              <div class="agent-switch-control"><ReSegmented v-model="form.compressionEnabled" :options="booleanOptions" :disabled="saving" aria-label="Agent 上下文压缩" /></div>
            </SettingsRow>
            <SettingsRow stack label="压缩触发消息数" :disabled="!form.compressionEnabled">
              <ReInputNumber layout="default" v-model="form.compressionThreshold" :disabled="saving || !form.compressionEnabled" aria-label="压缩触发消息数" :min="2" :max="2147483647" :precision="0" controls-position="right" :aria-invalid="!!compressionError" aria-describedby="agent-compression-error" />
              <p v-if="compressionError" id="agent-compression-error" class="agent-field-error" role="alert">{{ compressionError }}</p>
            </SettingsRow>
            <SettingsRow stack label="偏差纠正轮数" :disabled="!form.compressionEnabled">
              <ReInputNumber layout="default" v-model="form.deviationThreshold" :disabled="saving || !form.compressionEnabled" aria-label="偏差纠正轮数" :min="1" :max="2147483647" :precision="0" controls-position="right" />
            </SettingsRow>
            <SettingsRow stack label="压缩时保留消息数" description="保留最近消息；须小于压缩触发消息数。" :disabled="!form.compressionEnabled">
              <ReInputNumber layout="default" v-model="form.retainMessages" :disabled="saving || !form.compressionEnabled" aria-label="压缩时保留消息数" :min="0" :max="2147483647" :precision="0" controls-position="right" />
            </SettingsRow>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'decision'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-decision`">
            <p v-if="decisionRuntimeWarning" class="agent-chapter-note" role="status">{{ decisionRuntimeWarning }}</p>
            <SettingsRow stack label="AI 决策" description="为这个 Agent 配置独立决策客户端。关闭时沿用基础审批规则；开启后由配置的决策模型提供能力。">
              <div class="agent-switch-control"><ReSegmented v-model="form.decisionEnabled" :options="booleanOptions" :disabled="saving" aria-label="启用 AI 决策" /></div>
            </SettingsRow>
            <SettingsRow stack label="决策供应商" description="决策协议独立于对话模型，候选来自已启用的渠道目录。" :disabled="!form.decisionEnabled">
              <el-select v-model="form.decisionProviderId" filterable clearable class="agent-wide-select" :disabled="saving || !form.decisionEnabled" :loading="decisionsLoading" aria-label="决策供应商" placeholder="选择决策供应商" :aria-invalid="!!decisionProviderError" aria-describedby="agent-decision-error" @change="form.decisionModel = ''">
                <ReOption v-if="unlistedDecision" :value="unlistedDecision" :label="`${unlistedDecision}（目录暂不可选）`" disabled />
                <ReOption v-for="item in decisionProviders" :key="item.provider_id" :value="item.provider_id || ''" :label="`${item.name || item.provider_id}${item.model ? ` / ${item.model}` : ''}`" />
              </el-select>
              <p v-if="decisionProviderError" id="agent-decision-error" class="agent-field-error" role="alert">{{ decisionProviderError }}</p>
              <p v-if="decisionsError" class="agent-field-error" role="status">{{ decisionsError }} <ReButton size="small" @click="loadDecisionProviders">重试</ReButton></p>
            </SettingsRow>
            <SettingsRow stack label="决策模型覆盖" description="选择当前决策渠道已启用的模型；留空使用渠道配置的默认决策模型。" :disabled="!form.decisionEnabled">
              <el-select v-model="form.decisionModel" filterable clearable class="agent-wide-select" :disabled="saving || !form.decisionEnabled" :loading="decisionsLoading" aria-label="决策模型覆盖" placeholder="留空使用渠道默认模型">
                <template #empty><div class="agent-name-empty">{{ decisionsError ? '模型目录未读取' : decisionsLoading ? '正在读取模型目录' : !form.decisionProviderId ? '请先选择决策供应商' : '所选渠道暂无已启用模型' }}</div></template>
                <ReOption v-if="unlistedDecisionModel" :value="unlistedDecisionModel" :label="`${unlistedDecisionModel}（目录暂不可选）`" disabled />
                <ReOption v-for="model in decisionModels" :key="model" :value="model" :label="model" />
              </el-select>
            </SettingsRow>
            <SettingsRow stack label="风险裁决" description="使用决策模型辅助评估工具调用；硬性拒绝及必须人工批准的规则仍生效。" :disabled="!form.decisionEnabled">
              <div class="agent-switch-control"><ReSegmented v-model="form.decisionRiskAssessment" :options="booleanOptions" :disabled="saving || !form.decisionEnabled" aria-label="AI 风险裁决" /></div>
            </SettingsRow>
            <SettingsRow stack label="决策工具" description="允许 Agent 通过决策工具调用该客户端。引擎不支持时，后端会明确提示。" :disabled="!form.decisionEnabled">
              <div class="agent-switch-control"><ReSegmented v-model="form.decisionTool" :options="booleanOptions" :disabled="saving || !form.decisionEnabled" aria-label="AI 决策工具" /></div>
            </SettingsRow>
            <SettingsRow stack label="高风险 AI 辅助批准" description="默认关闭。开启后高风险调用可交由 AI 评估；危险操作及硬性人工审批规则仍不会被绕过。" :disabled="!form.decisionEnabled || !form.decisionRiskAssessment">
              <div class="agent-switch-control"><ReSegmented v-model="form.decisionHighRisk" :options="booleanOptions" :disabled="saving || !form.decisionEnabled || !form.decisionRiskAssessment" aria-label="高风险 AI 辅助批准" /></div>
            </SettingsRow>
            <SettingsRow stack label="最低决策置信度" description="低于该值、结论不明确或客户端不可用时转人工确认。" :disabled="!form.decisionEnabled || !form.decisionRiskAssessment">
              <ReInputNumber layout="default" v-model="form.decisionConfidence" :disabled="saving || !form.decisionEnabled || !form.decisionRiskAssessment" aria-label="最低决策置信度" :min="0" :max="1" :step="0.05" :precision="2" controls-position="right" />
            </SettingsRow>
          </div>

          <div v-show="settingsState === 'ready' && activeGroup === 'limits'" class="agent-chapter-fields" role="tabpanel" :aria-labelledby="`bookmark-limits`">
            <SettingsRow stack label="工具循环轮数上限" description="0=沿用运行时默认。数值越大，耗时与费用也越高。">
              <ReInputNumber layout="default" v-model="form.maxToolIterations" :disabled="saving" aria-label="工具循环轮数上限" :min="0" :max="2147483647" :step="1" :precision="0" controls-position="right" />
            </SettingsRow>
            <SettingsRow stack label="Token 预算上限" description="0=不设预算；支持 0 至 9223372036854775807 的整数。由所选运行时执行预算限制。">
              <el-input
                v-model="form.maxTotalTokens"
                :disabled="saving"
                aria-label="Token 预算上限"
                inputmode="numeric"
                :aria-invalid="!!budgetError"
                aria-describedby="agent-budget-error"
              />
              <p v-if="budgetError" id="agent-budget-error" class="agent-field-error" role="status">{{ budgetError }}</p>
            </SettingsRow>
            <SettingsRow stack label="失败重试次数" description="0 表示不自动重试；会产生副作用的操作请谨慎设置。">
              <ReInputNumber layout="default" v-model="form.maxRetries" :disabled="saving" aria-label="失败重试次数" :min="0" :max="2147483647" :precision="0" controls-position="right" />
            </SettingsRow>
            <SettingsRow stack label="重试退避方式">
              <el-select v-model="form.retryBackoff" class="agent-wide-select" :disabled="saving || !form.maxRetries" aria-label="重试退避方式">
                <ReOption label="固定等待" value="FIXED" /><ReOption label="线性递增" value="LINEAR" /><ReOption label="指数递增" value="EXPONENTIAL" />
              </el-select>
            </SettingsRow>
            <SettingsRow stack label="基础等待时间（毫秒）">
              <ReInputNumber layout="default" v-model="form.retryBaseDelay" :disabled="saving || !form.maxRetries" aria-label="重试基础等待毫秒" :min="0" :max="2147483647" :precision="0" controls-position="right" :aria-invalid="!!retryDelayError" aria-describedby="agent-retry-error" />
              <p v-if="retryDelayError" id="agent-retry-error" class="agent-field-error" role="alert">{{ retryDelayError }}</p>
            </SettingsRow>
            <SettingsRow stack label="最大等待时间（毫秒）" description="不得小于基础等待时间。">
              <ReInputNumber layout="default" v-model="form.retryMaxDelay" :disabled="saving || !form.maxRetries" aria-label="重试最大等待毫秒" :min="0" :max="2147483647" :precision="0" controls-position="right" />
            </SettingsRow>
          </div>

          <div class="agent-editor-foot">
            <div v-if="settingsState === 'ready' && (dirty || saveError || executionError)" class="agent-dirty-strip" :class="{ 'is-error': !!(saveError || executionError) }" role="status" aria-live="polite">
              <span class="agent-dirty-strip__text">{{ saveError || executionError || (dirty ? `${changedCount} 项未保存` : '草稿与已保存配置一致') }}</span>
              <button v-if="dirty" type="button" class="agent-error-link" :aria-expanded="changeDetailOpen" @click="changeDetailOpen = !changeDetailOpen">{{ changeDetailOpen ? '收起变更' : '查看变更' }}（{{ changedCount }} 项）</button>
            </div>
            <p v-if="budgetError" class="agent-field-error" role="alert">{{ budgetError }} <button type="button" class="agent-error-link" @click="focusBookmark('limits')">定位到执行边界</button></p>
            <p class="agent-editor-foot__context">仅保存到当前 Agent。切换 Agent 会保留各自草稿，左页摘要展示当前记录的已保存值。</p>
            <div v-if="dirty && changedGroups.length && changeDetailOpen" class="agent-change-detail">
              <div class="agent-change-list">
                <div v-for="group in changedGroupDetails" :key="group.id" class="agent-change-group">
                  <button type="button" class="agent-change-group__label" @click="focusBookmark(group.id)">{{ group.label }} · {{ group.count }} 项</button>
                  <div class="agent-change-group__items">
                    <span v-for="detail in group.items" :key="detail.label" class="agent-change-item">
                      <span class="agent-change-item__label">{{ detail.label }}</span>
                      <span class="agent-change-item__from">{{ detail.from }}</span>
                      <span class="agent-change-item__arrow" aria-hidden="true">→</span>
                      <span class="agent-change-item__to">{{ detail.to }}</span>
                    </span>
                  </div>
                  <ReButton size="small" :disabled="saving" @click="restoreGroup(group.id)">恢复本组</ReButton>
                </div>
              </div>
            </div>
            <div class="agent-actions" aria-label="保存 Agent 配置">
              <span class="agent-actions__hint" :class="{ 'is-dirty': dirty }" role="status" aria-live="polite">
                {{ settingsState !== 'ready' ? '等待读取已保存配置' : dirty ? '有未保存改动' : '草稿与已保存配置一致' }}
              </span>
              <ReButton :disabled="!dirty || saving" @click="resetForm">撤销改动</ReButton>
              <ReButton type="primary" :loading="saving" :disabled="(!dirty && selectedId !== NEW_ID) || !form.agentName.trim() || settingsState !== 'ready'" @click="save">{{ selectedId === NEW_ID ? '创建 Agent' : '保存配置' }}</ReButton>
            </div>
            <div v-if="selectedId !== NEW_ID" class="agent-danger-zone">
              <span class="agent-danger-zone__hint">删除后不可恢复</span>
              <ReButton type="danger" plain size="small" :loading="deleting" :disabled="saving || deleting" @click="removeCurrentAgent">删除 Agent</ReButton>
            </div>
          </div>
        </section>
      </div>
    </div>
    </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { Component } from 'vue'
import { message } from '@repo/core'
import { Aim, CircleCheckFilled, CircleCloseFilled, Collection, Connection, Cpu, Plus, Share } from '@element-plus/icons-vue'
import { adminApi, cachedUserInfo } from '@/framework/context'
import { agentApi, mcpApi } from '@/services/javaApi'
import { apiService } from '@/services/ApiService'
import AgentCapabilityMap from './AgentCapabilityMap.vue'
import SettingsRow from './SettingsRow.vue'
import { ReOption } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'
import ReErrorState from '@repo/ui/re-error-state'
import ReInputNumber from '@repo/ui/re-input-number'
import ReSegmented from '@repo/ui/re-segmented'
import { agentPayload, asSwitch, boundedAgentRead, cloneForm, createForm, decimalText, normalizeForm, runtimeFeatureLabel, runtimeProvidersFromResponse, unwrapAgentResponse } from './agentSettings.config'
import { registerSettingsPanel, type SettingsPanelSaveState } from '@/composables/useSettingsSaveStatus'
import type { AgentForm, CapabilitySwitch, ManagedAgent, RuntimeProvider } from './agentSettings.config'
import type { DecisionProvider } from '@/services/modules/decision.api'

/**
 * 状态徽标四态：
 * - ok      已保存名称解析成功（附实现类与运行态）
 * - unset   尚未配置名称（后端 INVALID_PARAM）
 * - missing 已保存名称在注册表里不存在（后端 NOT_FOUND）
 * - error   检测请求本身失败（网络/权限等）
 */
type StatusState = 'loading' | 'ok' | 'unset' | 'missing' | 'error'

/** 运行时基线快照（GET /api/agents/runtime/baseline） */
interface RuntimeBaseline {
  agentName: string | null
  mcp: CapabilitySwitch
  mcpServers: string[] | null
  subAgent: CapabilitySwitch
  defaultSkills: string[] | null
  memory: boolean
  planning: boolean
  maxToolIterations: number
  maxTotalTokens: string
  requiresAgent: boolean
  extended: AgentForm
}

interface SelectOption {
  id: string
  name: string
  enabled: boolean
}

const EMPTY_BASELINE: RuntimeBaseline = {
  agentName: null,
  mcp: 'inherit',
  mcpServers: null,
  subAgent: 'inherit',
  defaultSkills: null,
  memory: true,
  planning: false,
  maxToolIterations: 0,
  maxTotalTokens: '0',
  requiresAgent: false,
  extended: createForm(),
}

const props = withDefaults(defineProps<{
  embedded?: boolean
  agentId?: string
  parentAgentId?: string
  initialSortOrder?: number
}>(), { embedded: false, agentId: '', parentAgentId: '', initialSortOrder: 0 })
const emit = defineEmits<{ saved: [record: ManagedAgent]; saving: [busy: boolean]; deleted: [id: string]; dirty: [isDirty: boolean] }>()
let disposed = false

const form = reactive<AgentForm>(createForm())
const booleanOptions: Array<{ label: string; value: boolean }> = [
  { label: '开启', value: true },
  { label: '关闭', value: false },
]
/** 保存基线：用于 dirty 判定与「撤销改动」 */
const saved = ref<AgentForm>(createForm())

const NEW_ID = '__new__'
const agents = ref<ManagedAgent[]>([])
const catalogKeyword = ref('')
const catalogFilter = ref<'all' | 'enabled' | 'disabled' | 'dirty'>('all')
const catalogSort = ref<'name' | 'dirty' | 'enabled'>('name')
const catalogFilterOptions: Array<{ label: string; value: 'all' | 'enabled' | 'disabled' | 'dirty' }> = [
  { label: '全部', value: 'all' },
  { label: '已启用', value: 'enabled' },
  { label: '已停用', value: 'disabled' },
  { label: '有未保存', value: 'dirty' },
]
const filteredAgents = computed(() => {
  const keyword = catalogKeyword.value.trim().toLowerCase()
  const byKeyword = keyword ? agents.value.filter((item) => [
    item.name,
    item.model,
    item.provider_id,
    item.enabled === false ? '已停用' : '已启用 独立配置',
    item.enabled === false ? 'disabled' : 'enabled',
  ].some((value) => String(value ?? '').toLowerCase().includes(keyword))) : agents.value
  const byFilter = byKeyword.filter((item) => {
    if (catalogFilter.value === 'all') return true
    if (catalogFilter.value === 'enabled') return item.enabled !== false
    if (catalogFilter.value === 'disabled') return item.enabled === false
    return draftChanged(item.agent_id)
  })
  const sorted = [...byFilter]
  if (catalogSort.value === 'name') sorted.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'))
  else if (catalogSort.value === 'dirty') sorted.sort((a, b) => Number(draftChanged(b.agent_id)) - Number(draftChanged(a.agent_id)) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'))
  else sorted.sort((a, b) => Number(b.enabled !== false) - Number(a.enabled !== false) || String(a.name || '').localeCompare(String(b.name || ''), 'zh-CN'))
  return sorted
})
const selectedId = ref('')
const drafts = reactive<Record<string, AgentForm>>({})
let selectionRevision = 0
let settingsRevision = 0
const unwrap = (response: unknown): any => unwrapAgentResponse(response)
const currentRecord = computed(() => agents.value.find((item) => item.agent_id === selectedId.value))
const draftChanged = (id: string): boolean => {
  const draft = selectedId.value === id ? form : drafts[id]
  return !!draft && JSON.stringify(draft) !== JSON.stringify(normalizeForm(agents.value.find((item) => item.agent_id === id)))
}
const draftChangedCount = (id: string): number => {
  if (!draftChanged(id)) return 0
  const draft = selectedId.value === id ? form : drafts[id]
  const baseline = normalizeForm(agents.value.find((item) => item.agent_id === id))
  if (!draft) return 0
  return (Object.keys(baseline) as (keyof AgentForm)[]).filter((key) => JSON.stringify(draft[key]) !== JSON.stringify(baseline[key])).length
}
const draftChangedLabel = (id: string): string => {
  const count = draftChangedCount(id)
  return count > 0 ? `${count} 项未保存` : ''
}

function rememberDraft(): void {
  if (!selectedId.value) return
  if (dirty.value) drafts[selectedId.value] = cloneForm(form)
  else delete drafts[selectedId.value]
  persistDrafts()
}

/** 草稿跨弹窗关闭保留：会话级持久化，按当前用户 + 记录隔离；基线指纹不一致时丢弃，避免覆盖新基线。 */
const DRAFT_STORAGE_PREFIX = 'ai-agent-draft:v1:'
function draftStorageKey(id: string): string {
  const user = cachedUserInfo<Record<string, unknown>>()
  const uid = String(user?.sysUserId ?? user?.userId ?? user?.id ?? user?.sysUserUsername ?? 'anon')
  const scope = props.embedded ? `embedded:${props.agentId || 'new'}:${props.parentAgentId || ''}` : 'catalog'
  return `${DRAFT_STORAGE_PREFIX}${uid}:${scope}:${id}`
}
function draftFingerprint(formValue: AgentForm): string {
  return JSON.stringify(formValue)
}
function persistDrafts(): void {
  try {
    for (const id of Object.keys(drafts)) {
      sessionStorage.setItem(draftStorageKey(id), JSON.stringify({
        baseline: draftFingerprint(normalizeForm(agents.value.find((item) => item.agent_id === id))),
        draft: drafts[id],
        updatedAt: Date.now(),
      }))
    }
    // 清掉已不存在的同前缀键（嵌入/目录各自作用域）
    const prefixes = [draftStorageKey('__probe__').split(':').slice(0, -1).join(':') + ':']
    for (const prefix of prefixes) {
      const keys: string[] = []
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const key = sessionStorage.key(i)
        if (key?.startsWith(prefix)) keys.push(key)
      }
      for (const key of keys) {
        const id = key.slice(prefix.length)
        if (!drafts[id]) sessionStorage.removeItem(key)
      }
    }
  } catch { /* 隐私模式/配额满时降级为内存草稿 */ }
}
function clearPersistedDraft(id: string): void {
  try { sessionStorage.removeItem(draftStorageKey(id)) } catch { /* ignore */ }
}
function loadPersistedDraft(id: string): AgentForm | null {
  try {
    const raw = sessionStorage.getItem(draftStorageKey(id))
    if (!raw) return null
    const parsed = JSON.parse(raw) as { baseline?: string; draft?: AgentForm }
    if (!parsed.draft) return null
    const baseline = draftFingerprint(normalizeForm(agents.value.find((item) => item.agent_id === id)))
    if (parsed.baseline && parsed.baseline !== baseline) {
      clearPersistedDraft(id)
      return null
    }
    return normalizeForm({ ...parsed.draft })
  } catch {
    return null
  }
}

function selectAgent(id: string): void {
  if (saving.value) return
  rememberDraft()
  selectionRevision++
  selectedId.value = id
  const record = agents.value.find((item) => item.agent_id === id)
  saved.value = normalizeForm(record)
  const restored = drafts[id] ?? loadPersistedDraft(id)
  if (restored && !drafts[id] && JSON.stringify(restored) !== JSON.stringify(saved.value)) drafts[id] = cloneForm(restored)
  Object.assign(form, cloneForm(restored ?? saved.value))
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
const mcpError = ref('')
const skills = ref<SelectOption[]>([])
const skillsLoading = ref(false)
const skillsError = ref('')
const saveError = ref('')
const modelsError = ref('')
const modelsLoading = ref(false)
const modelOptions = ref<Array<{ key: string; label: string; providerId: string; model: string }>>([])
const runtimeProviders = ref<RuntimeProvider[]>([])
const runtimesLoading = ref(false)
const runtimesError = ref('')
const decisionProviders = ref<DecisionProvider[]>([])
const decisionsLoading = ref(false)
const decisionsError = ref('')
const selectedRuntime = computed(() => runtimeProviders.value.find((item) => item.id === form.runtimeProvider))
const readOnlyRuntime = computed(() => selectedRuntime.value?.features.includes('native-read-only') === true)
const decisionRuntimeWarning = computed(() => {
  const runtime = selectedRuntime.value
  if (!runtime || !form.decisionEnabled) return ''
  const missing = [
    form.decisionRiskAssessment && !runtime.features.includes('decision-risk') ? '风险裁决' : '',
    form.decisionTool && !runtime.features.includes('decision-tool') ? '决策工具' : '',
  ].filter(Boolean)
  return missing.length ? `${runtime.name} 未声明${missing.join('、')}能力，后端会校验该组合。可调整能力配置或另选引擎；渠道和模型选择不会被自动修改。` : ''
})
const unlistedRuntime = computed(() => form.runtimeProvider && !selectedRuntime.value ? form.runtimeProvider : '')
const decisionModels = computed(() => decisionProviders.value.find((item) => item.provider_id === form.decisionProviderId)?.models ?? [])
const unlistedDecisionModel = computed(() => form.decisionModel && !decisionModels.value.includes(form.decisionModel)
  ? form.decisionModel : '')
const unlistedDecision = computed(() => form.decisionProviderId && !decisionProviders.value.some((item) => item.provider_id === form.decisionProviderId)
  ? form.decisionProviderId : '')
const runtimeName = (id: string): string => runtimeProviders.value.find((item) => item.id === id)?.name || id || '继承全局引擎'
const selectedModelKey = computed({
  get: () => form.providerId && form.model ? JSON.stringify([form.providerId, form.model]) : '',
  set: (key: string) => {
    const option = modelOptions.value.find((item) => item.key === key)
    form.providerId = option?.providerId ?? ''
    form.model = option?.model ?? ''
  },
})
const unlistedModel = computed(() => selectedModelKey.value && !modelOptions.value.some((item) => item.key === selectedModelKey.value)
  ? { key: selectedModelKey.value, label: `${form.providerId} / ${form.model}（目录暂不可选）` } : null)

const budgetError = computed(() => {
  const text = decimalText(form.maxTotalTokens)
  return !/^\d+$/.test(text) || text.length > 19 || (text.length === 19 && text > '9223372036854775807')
    ? '请输入 Long 范围内的非负整数' : ''
})
const formatTokens = (value: string): string => value.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const executionError = computed(() => {
  if (form.decisionEnabled && !form.decisionProviderId) return '启用 AI 决策前请选择决策供应商'
  if (form.decisionEnabled && !form.decisionRiskAssessment && !form.decisionTool) return '启用 AI 决策后，至少开启风险评估或决策工具之一'
  if (form.decisionEnabled && (!Number.isFinite(form.decisionConfidence) || form.decisionConfidence < 0 || form.decisionConfidence > 1)) return '决策最低置信度须在 0 到 1 之间'
  if (form.retryMaxDelay < form.retryBaseDelay) return '最大重试等待不能小于基础等待时间'
  if (form.compressionThreshold < 2 || form.deviationThreshold < 1 || form.retainMessages < 0 || form.retainMessages >= form.compressionThreshold) return '压缩阈值至少为 2，纠正轮数至少为 1，保留消息数须小于压缩阈值'
  return ''
})
const executionErrorGroup = computed(() => {
  if (!executionError.value) return ''
  return /决策/.test(executionError.value) ? 'decision' : 'limits'
})
const executionErrorGroupLabel = computed(() => executionErrorGroup.value === 'decision' ? 'AI 决策' : executionErrorGroup.value === 'limits' ? '执行边界' : '')
/** 字段级错误：名称/模型/决策供应商/压缩/重试延时，字段下方与控件 aria-invalid 同源 */
const nameError = computed(() => !form.agentName.trim() ? '请输入 Agent 名称' : '')
const modelError = computed(() => form.enabled && (!form.providerId || !form.model) ? '启用前请选择渠道和模型' : '')
const decisionProviderError = computed(() => form.decisionEnabled && !form.decisionProviderId ? '启用 AI 决策前请选择决策供应商' : '')
const compressionError = computed(() => (form.compressionThreshold < 2 || form.deviationThreshold < 1 || form.retainMessages < 0 || form.retainMessages >= form.compressionThreshold)
  ? '压缩阈值至少为 2，纠正轮数至少为 1，保留消息数须小于压缩阈值' : '')
const retryDelayError = computed(() => form.retryMaxDelay < form.retryBaseDelay ? '最大重试等待不能小于基础等待时间' : '')
const saveErrorField = computed(() => {
  if (!saveError.value) return ''
  if (nameError.value && saveError.value === nameError.value) return 'Agent 名称'
  if (modelError.value && saveError.value === modelError.value) return '绑定模型'
  if (decisionProviderError.value && saveError.value === decisionProviderError.value) return '决策供应商'
  if (compressionError.value && saveError.value === compressionError.value) return '压缩触发消息数'
  if (retryDelayError.value && saveError.value === retryDelayError.value) return '重试基础等待毫秒'
  if (budgetError.value && saveError.value === budgetError.value) return 'Token 预算上限'
  return ''
})
const saveErrorGroup = computed(() => {
  if (!saveError.value) return ''
  if (budgetError.value && saveError.value === budgetError.value) return 'limits'
  if (executionError.value && saveError.value === executionError.value) return executionErrorGroup.value
  if (/名称|渠道和模型|模型/.test(saveError.value)) return 'identity'
  if (/决策/.test(saveError.value)) return 'decision'
  if (/Token|预算|重试|压缩|工具循环/.test(saveError.value)) return 'limits'
  if (/MCP|Shell/.test(saveError.value)) return 'tools'
  if (/子代理|技能|编排/.test(saveError.value)) return 'collaboration'
  if (/记忆|规划/.test(saveError.value)) return 'thinking'
  if (/角色|指令|提示/.test(saveError.value)) return 'prompts'
  return ''
})
const saveErrorGroupLabel = computed(() => {
  const group = editorGroups.find((item) => item.id === saveErrorGroup.value)
  return group ? group.label : ''
})

const baseline = ref<RuntimeBaseline>({ ...EMPTY_BASELINE })
const baselineState = ref<'loading' | 'ready' | 'error'>('loading')
const baselineOpen = ref(false)
const settingsState = ref<'loading' | 'ready' | 'error'>('loading')
/** 模板的 v-else 分支会把 settingsState 收窄成 'loading'，用 computed 避开字面量比较（TS2367） */
const settingsFailed = computed(() => settingsState.value === 'error')
const settingsError = ref('')
const statusLoading = ref(false)
const testing = ref(false)
const saving = ref(false)
const deleting = ref(false)
watch(saving, (busy) => emit('saving', busy), { flush: 'sync' })
const statusState = ref<StatusState>('loading')
const statusLabel = ref('检测中…')
const statusDetail = ref('')
const testResult = ref<{ ok: boolean; text: string } | null>(null)
watch(() => form.agentName, () => { testResult.value = null }, { flush: 'sync' })
watch(form, () => { saveError.value = '' })

/** 有改动才允许保存（含「清空即撤销」） */
const dirty = computed(() => JSON.stringify(form) !== JSON.stringify(saved.value))

// 上报壳层保存状态：dirty 含「切到别的 Agent 时 rememberDraft 留下的草稿」——
// 本组件内多 Agent 草稿是合法保留，壳层拦截只看当前选中项的 dirty（见下方 watch）。
const panelState = reactive<SettingsPanelSaveState>({
  id: 'agent-config',
  dirty: false,
  saving: false,
  savedAt: null,
  error: '',
})
const unregisterPanel = registerSettingsPanel(panelState)
onBeforeUnmount(unregisterPanel)

watch([dirty, saving, saveError], () => {
  panelState.dirty = dirty.value || Object.keys(drafts).length > 0
  panelState.saving = saving.value
  panelState.error = saveError.value
  emit('dirty', dirty.value)
  // 持续落盘：当前选中项一变脏即写会话存储，弹窗关闭/重开不丢（基线指纹校验在恢复时做）
  if (dirty.value && selectedId.value) {
    drafts[selectedId.value] = cloneForm(form)
    persistDrafts()
  }
}, { flush: 'post' })

/** 父弹窗确认放弃时调用：清内存与会话存储中的当前草稿，回到已保存基线。 */
function discardCurrentDraft(): void {
  if (!selectedId.value) return
  delete drafts[selectedId.value]
  clearPersistedDraft(selectedId.value)
  persistDrafts()
  Object.assign(form, cloneForm(saved.value))
  testResult.value = null
}
defineExpose({ discardCurrentDraft })

/** 三态能力开关的中文短标签 */
const capabilityText = (value: CapabilitySwitch): string =>
  value === 'on' ? '打开' : value === 'off' ? '强制关闭' : '继承默认（关闭）'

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
  { id: 'identity', label: '运行时身份', description: '引擎与模型分别选择，组合能否执行以运行时能力和上游协议为准。', icon: Cpu, keys: ['agentName', 'providerId', 'model', 'runtimeProvider', 'sortOrder', 'enabled'] },
  { id: 'prompts', label: '角色与指令', description: '维护 Agent 的描述、职责和完整系统提示词。', icon: Collection, keys: ['description', 'role', 'instruction', 'systemPrompt'] },
  { id: 'tools', label: '工具接入', description: '独立控制 MCP 能力、服务器清单与 Shell 工具。', icon: Connection, keys: ['mcpMode', 'mcpInherit', 'mcpServers', 'shellTool'] },
  { id: 'collaboration', label: '协作与技能', description: '设置编排模式、子代理委派与技能清单。', icon: Share, keys: ['subAgentMode', 'skillsInherit', 'defaultSkills', 'mode'] },
  { id: 'thinking', label: '记忆与规划', description: '配置记忆、规划和上下文压缩；能力由所用运行时提供。', icon: Collection, keys: ['memory', 'planning', 'planMaxTask', 'compressionEnabled', 'compressionThreshold', 'deviationThreshold', 'retainMessages'] },
  { id: 'decision', label: 'AI 决策', description: '独立配置决策供应商、风险裁决和决策工具；保留硬性审批约束。', icon: Aim, keys: ['decisionEnabled', 'decisionProviderId', 'decisionModel', 'decisionRiskAssessment', 'decisionTool', 'decisionHighRisk', 'decisionConfidence'] },
  { id: 'limits', label: '执行边界', description: '设置工具轮数、Token 预算及失败重试行为。', icon: Aim, keys: ['maxToolIterations', 'maxTotalTokens', 'maxRetries', 'retryBaseDelay', 'retryMaxDelay', 'retryBackoff'] },
]
const currentGroup = computed(() => editorGroups.find((group) => group.id === activeGroup.value) ?? editorGroups[0]!)
const groupChanged = (keys: readonly (keyof AgentForm)[]): boolean =>
  keys.some((key) => JSON.stringify(form[key]) !== JSON.stringify(saved.value[key]))
const groupChangedCount = (keys: readonly (keyof AgentForm)[]): number =>
  keys.filter((key) => JSON.stringify(form[key]) !== JSON.stringify(saved.value[key])).length
const changedGroups = computed(() => editorGroups.filter((group) => groupChangedCount(group.keys) > 0).map((group) => group.label))
const changedCount = computed(() =>
  (Object.keys(form) as (keyof AgentForm)[]).filter((key) => groupChanged([key])).length,
)
const changeDetailOpen = ref(false)
const fieldLabels: Partial<Record<keyof AgentForm, string>> = {
  agentName: 'Agent 名称',
  description: 'Agent 描述',
  role: '角色',
  instruction: '系统指令',
  systemPrompt: '完整系统提示词',
  providerId: '绑定渠道',
  model: '绑定模型',
  runtimeProvider: 'Agent 引擎',
  sortOrder: '执行顺序',
  enabled: '启用状态',
  mcpMode: 'MCP 工具',
  mcpInherit: 'MCP 清单来源',
  mcpServers: 'MCP 服务器清单',
  subAgentMode: '子代理委派',
  skillsInherit: '技能清单来源',
  defaultSkills: '默认技能',
  memory: '记忆体',
  planning: '允许规划',
  mode: '编排模式',
  shellTool: 'Shell 工具',
  planMaxTask: '规划子任务上限',
  maxToolIterations: '工具循环轮数上限',
  maxTotalTokens: 'Token 预算上限',
  decisionEnabled: 'AI 决策',
  decisionProviderId: '决策供应商',
  decisionModel: '决策模型覆盖',
  decisionRiskAssessment: '风险裁决',
  decisionTool: '决策工具',
  decisionHighRisk: '高风险 AI 辅助批准',
  decisionConfidence: '最低决策置信度',
  maxRetries: '失败重试次数',
  retryBackoff: '重试退避方式',
  retryBaseDelay: '基础等待时间',
  retryMaxDelay: '最大等待时间',
  compressionEnabled: '上下文压缩',
  compressionThreshold: '压缩触发消息数',
  deviationThreshold: '偏差纠正轮数',
  retainMessages: '保留消息数',
}
const formatChangeValue = (value: unknown): string => {
  if (value == null || value === '') return '（空）'
  if (Array.isArray(value)) return value.length ? value.join('、') : '（空）'
  if (typeof value === 'boolean') return value ? '开启' : '关闭'
  const text = String(value)
  return text.length > 48 ? `${text.slice(0, 48)}…` : text
}
const changedGroupDetails = computed(() => editorGroups.map((group) => {
  const changedKeys = group.keys.filter((key) => JSON.stringify(form[key]) !== JSON.stringify(saved.value[key]))
  return {
    id: group.id,
    label: group.label,
    count: changedKeys.length,
    fields: changedKeys.map((key) => fieldLabels[key] || String(key)),
    items: changedKeys.map((key) => ({
      label: fieldLabels[key] || String(key),
      from: formatChangeValue(saved.value[key]),
      to: formatChangeValue(form[key]),
    })),
  }
}).filter((group) => group.count > 0))

/** 只恢复某一分组的字段，其它分组的未保存改动保留。 */
function restoreGroup(groupId: string): void {
  const group = editorGroups.find((item) => item.id === groupId)
  if (!group) return
  for (const key of group.keys) {
    ;(form as unknown as Record<string, unknown>)[key] = cloneForm(saved.value)[key]
  }
  rememberDraft()
  testResult.value = null
}

function focusBookmark(groupId: string): void {
  activeGroup.value = groupId
  const el = document.querySelector<HTMLButtonElement>(`.agent-bookmark[data-group="${CSS.escape(groupId)}"]`)
  el?.focus()
  const editor = document.querySelector<HTMLElement>('#agent-workbook-editor')
  editor?.scrollIntoView?.({ block: 'nearest' })
}

/** 目录 roving：选中项为唯一 Tab 落点，方向键漫游、回车由原生 button 触发选中。 */
function catalogTabIndex(agentId: string): number {
  const focused = filteredAgents.value.find((item) => item.agent_id === selectedId.value)
  if (focused) return agentId === focused.agent_id ? 0 : -1
  return agentId === filteredAgents.value[0]?.agent_id ? 0 : -1
}

function onCatalogKeydown(event: KeyboardEvent): void {
  const target = event.target as HTMLElement | null
  const currentBtn = target?.closest<HTMLButtonElement>('.agent-catalog-item')
  if (!currentBtn) return
  const items = Array.from(document.querySelectorAll<HTMLButtonElement>('.agent-catalog-item:not([disabled])'))
  if (!items.length) return
  const index = items.indexOf(currentBtn)
  if (index < 0) return
  let nextIndex = index
  if (event.key === 'ArrowDown') nextIndex = (index + 1) % items.length
  else if (event.key === 'ArrowUp') nextIndex = (index - 1 + items.length) % items.length
  else if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = items.length - 1
  else if (event.key === 'Enter' || event.key === ' ') return
  else return
  event.preventDefault()
  items[nextIndex]?.focus()
  const nextId = items[nextIndex]?.dataset.agentId
  if (nextId) selectAgent(nextId)
}

/** 保存失败后按错误分组定位到分组内首个具体控件并描边，保证焦点落在字段而非书签。 */
const groupErrorFieldLabel: Record<string, string> = {
  identity: 'Agent 名称',
  prompts: 'Agent 描述',
  tools: 'MCP 工具',
  collaboration: '编排模式',
  thinking: '记忆体',
  decision: '决策供应商',
  limits: 'Token 预算上限',
}

function focusErrorField(groupId: string, fieldLabel?: string): void {
  focusBookmark(groupId)
  const label = fieldLabel || saveErrorField.value || groupErrorFieldLabel[groupId]
  const editor = document.querySelector<HTMLElement>('#agent-workbook-editor')
  if (!label || !editor) return
  requestAnimationFrame(() => {
    const candidates = Array.from(editor.querySelectorAll<HTMLElement>('[aria-label], input, textarea, select, button'))
      .filter((el) => el.offsetParent !== null)
    const labelled = candidates.find((el) => (el.getAttribute('aria-label') || '').trim() === label)
    // EP/Re 组件的 aria-label 常落在 wrapper 上：优先聚焦内部真实 input/select/textarea/button
    const inner = labelled?.matches('input, textarea, select, button') ? labelled : labelled?.querySelector<HTMLElement>('input, textarea, select, button')
    const field = inner ?? labelled
    if (!field) return
    field.scrollIntoView?.({ block: 'center' })
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) field.focus()
    else if (field instanceof HTMLElement) field.focus()
    field.classList.add('is-error-field')
    window.setTimeout(() => field.classList.remove('is-error-field'), 2600)
  })
}

function onBookmarkKeydown(event: KeyboardEvent): void {
  const keys = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End']
  if (!keys.includes(event.key)) return
  const target = event.target as HTMLElement | null
  const currentId = target?.closest<HTMLButtonElement>('.agent-bookmark')?.dataset.group || activeGroup.value
  const index = editorGroups.findIndex((group) => group.id === currentId)
  if (index < 0) return
  event.preventDefault()
  let nextIndex = index
  if (event.key === 'Home') nextIndex = 0
  else if (event.key === 'End') nextIndex = editorGroups.length - 1
  else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % editorGroups.length
  else nextIndex = (index - 1 + editorGroups.length) % editorGroups.length
  focusBookmark(editorGroups[nextIndex]!.id)
}

/** 全部从草稿派生，避免把节点摘要误读为服务端运行状态。 */
const capabilityNodes = computed(() => {
  const summaries: Record<string, { value: string; detail: string }> = {
    prompts: {
      value: form.agentName?.trim() ? '已配置' : '未命名',
      detail: form.systemPrompt?.trim() ? '完整提示词已填写' : form.instruction?.trim() ? '系统指令已填写' : '沿用自动生成',
    },
    tools: {
      value: capabilityText(form.mcpMode),
      detail: form.mcpMode === 'off' ? '服务器选择已暂停' : form.mcpInherit ? '继承已启用目录' : form.mcpServers.length ? `${form.mcpServers.length} 项独立选择` : '不连接服务器',
    },
    collaboration: {
      value: capabilityText(form.subAgentMode),
      detail: form.skillsInherit ? '继承已启用目录' : form.defaultSkills.length ? `${form.defaultSkills.length} 项默认技能` : '不注入技能',
    },
    thinking: { value: form.memory ? '记忆开启' : '记忆关闭', detail: form.planning ? '允许只读规划' : '未开启规划' },
    decision: {
      value: form.decisionEnabled ? '决策已开启' : '决策关闭',
      detail: form.decisionEnabled ? (form.decisionProviderId ? '供应商已选择' : '待选供应商') : '沿用基础审批规则',
    },
    limits: {
      value: form.maxToolIterations > 0 ? `工具循环 ${form.maxToolIterations} 轮` : '运行时默认轮数',
      detail: budgetError.value ? '预算格式待修正' : decimalText(form.maxTotalTokens) !== '0' ? `${formatTokens(decimalText(form.maxTotalTokens))} Token` : 'Token 预算不限',
    },
  }
  return editorGroups.filter((group) => ['prompts', 'tools', 'collaboration', 'thinking', 'decision', 'limits'].includes(group.id)).map((group) => ({
    id: group.id,
    label: group.label,
    icon: group.icon,
    ...summaries[group.id]!,
    changed: groupChanged(group.keys),
    changedCount: groupChangedCount(group.keys),
  }))
})

/** 摘要仅显示当前记录已保存的配置。 */
const baselineItems = computed(() => [
  { label: '状态', value: saved.value.enabled ? '启用' : '停用', tone: saved.value.enabled ? 'on' : 'off' },
  { label: '绑定模型', value: saved.value.model ? `${saved.value.providerId} / ${saved.value.model}` : '未绑定', tone: 'inherit' },
  { label: '引擎', value: runtimeName(baseline.value.extended.runtimeProvider), tone: 'inherit' },
  { label: '编排模式', value: baseline.value.extended.mode || '沿用运行时', tone: 'inherit' },
  { label: 'AI 决策', value: baseline.value.extended.decisionEnabled ? baseline.value.extended.decisionProviderId || '继承会话' : '关闭', tone: baseline.value.extended.decisionEnabled ? 'on' : 'off' },
  { label: '决策工具', value: baseline.value.extended.decisionEnabled && baseline.value.extended.decisionTool ? '开启' : '关闭', tone: 'inherit' },
  { label: 'MCP', value: capabilityText(baseline.value.mcp), tone: capabilityTone(baseline.value.mcp) },
  { label: '子代理', value: capabilityText(baseline.value.subAgent), tone: capabilityTone(baseline.value.subAgent) },
  { label: '记忆体', value: baseline.value.memory ? '开启' : '关闭', tone: baseline.value.memory ? 'on' : 'off' },
  { label: '规划', value: baseline.value.planning ? '允许' : '不允许', tone: baseline.value.planning ? 'on' : 'off' },
  { label: '工具轮数', value: baseline.value.maxToolIterations > 0 ? baseline.value.maxToolIterations : '运行时默认', tone: baseline.value.maxToolIterations > 0 ? 'on' : 'off' },
  { label: 'MCP 清单', value: baseline.value.mcpServers == null ? '继承已启用目录' : `${baseline.value.mcpServers.length} 项`, tone: 'inherit' },
  { label: '技能清单', value: baseline.value.defaultSkills == null ? '继承已启用目录' : `${baseline.value.defaultSkills.length} 项`, tone: 'inherit' },
  { label: 'Token 预算', value: baseline.value.maxTotalTokens !== '0' ? formatTokens(baseline.value.maxTotalTokens) : '不限', tone: baseline.value.maxTotalTokens !== '0' ? 'on' : 'off' },
  { label: 'Agent 运行时', value: baseline.value.requiresAgent ? '必需' : '按需', tone: baseline.value.requiresAgent ? 'on' : 'off' },
  { label: 'Shell 工具', value: baseline.value.extended.shellTool ? '允许（仍受审批约束）' : '禁用', tone: 'inherit' },
  { label: '失败重试', value: `${baseline.value.extended.maxRetries} 次`, tone: 'inherit' },
  { label: '上下文压缩', value: baseline.value.extended.compressionEnabled ? '开启' : '关闭', tone: 'inherit' },
])

/** 取实现类短名（全限定名最后一段），展示更清爽 */
const shortImpl = (impl: unknown): string => {
  if (typeof impl !== 'string' || !impl) return '未知'
  return impl.split('.').pop() || impl
}

/** 按当前记录的已保存名称检测，异步结果只回写发起检测的 Agent。 */
async function refreshStatus(): Promise<void> {
  if (statusLoading.value || selectedId.value === NEW_ID || !saved.value.agentName) return
  if (!saved.value.enabled) {
    statusState.value = 'unset'
    statusLabel.value = '已停用'
    statusDetail.value = '配置已保留，运行时实例不注册'
    return
  }
  const revision = selectionRevision
  const name = saved.value.agentName
  statusLoading.value = true
  try {
    const res: any = await boundedAgentRead(agentApi.resolveConfigured(name), 'Agent 状态')
    if (revision !== selectionRevision) return
    const data = unwrap(res) ?? {}
    const agent = data.agent ?? {}
    statusState.value = 'ok'
    const shownName = data.name || saved.value.agentName || '（未命名）'
    statusLabel.value = `解析成功：${shownName}`
    statusDetail.value = `实现 ${shortImpl(agent.impl)} · ${data.runtime ? '运行中' : '未托管运行态'}`
  } catch (e: any) {
    if (revision !== selectionRevision) return
    const code = e?.response?.data?.code ?? e?.code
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

/** 刷新当前托管记录的基线摘要。 */
async function loadBaseline(): Promise<void> {
  if (selectedId.value === NEW_ID) return
  const revision = selectionRevision
  baselineState.value = 'loading'
  try {
    const res: any = await boundedAgentRead(agentApi.runtimeBaseline(saved.value.agentName), 'Agent 运行时基线')
    if (revision !== selectionRevision) return
    const data = unwrap(res) ?? {}
    baseline.value = {
      agentName: typeof data.agentName === 'string' ? data.agentName : null,
      mcp: asSwitch(data.mcp),
      mcpServers: Array.isArray(data.mcpServers) ? data.mcpServers.map(String) : null,
      subAgent: asSwitch(data.subAgent),
      defaultSkills: Array.isArray(data.defaultSkills) ? data.defaultSkills.map(String) : null,
      memory: data.memory !== false,
      planning: !!data.planning,
      maxToolIterations: Number(data.maxToolIterations) || 0,
      maxTotalTokens: decimalText(data.maxTotalTokens),
      requiresAgent: !!data.requiresAgent,
      extended: normalizeForm({
        strategy: {
          runtime_provider: data.runtimeProvider, mode: data.mode, shell_tool: data.shellTool,
          plan_max_task: data.planMaxTask, decision: data.decision, retry: data.retry, compression: data.compression,
        },
      }),
    }
    baselineState.value = 'ready'
  } catch {
    // 请求失败时显示不可用，不能把初始化默认值当作已保存的基线。
    if (revision === selectionRevision) baselineState.value = 'error'
  }
}

/** MCP 服务器选项（基线白名单用；停用的也列出但标注，避免「明明登记过却选不到」） */
async function loadMcpServers(): Promise<void> {
  if (mcpLoading.value) return
  mcpLoading.value = true
  mcpError.value = ''
  try {
    const res: any = await boundedAgentRead(mcpApi.list(), 'MCP 目录')
    const raw = unwrap(res) ?? []
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    mcpServers.value = items
      .map((s: any) => ({
        id: String(s?.mcp_server_id ?? s?.id ?? ''),
        name: String(s?.name ?? s?.mcp_server_id ?? '未命名 MCP'),
        enabled: s?.enabled !== false,
      }))
      .filter((s: SelectOption) => s.id !== '')
  } catch (error: any) {
    mcpError.value = error?.message || 'MCP 目录读取失败'
  } finally {
    mcpLoading.value = false
  }
}

/** 已安装技能选项（基线默认技能用） */
async function loadSkills(): Promise<void> {
  if (skillsLoading.value) return
  skillsLoading.value = true
  skillsError.value = ''
  try {
    const res: any = await boundedAgentRead(apiService.fetchSkills(), '技能目录')
    const raw = unwrap(res) ?? {}
    const items = Array.isArray(raw) ? raw : Array.isArray(raw?.items) ? raw.items : []
    skills.value = items
      .map((s: any) => ({
        id: String(s?.id ?? s?.name ?? ''),
        name: String(s?.manifest?.name ?? s?.name ?? s?.id ?? '未命名技能'),
        enabled: s?.enabled !== false,
      }))
      .filter((s: SelectOption) => s.id !== '')
  } catch (error: any) {
    skillsError.value = error?.message || '技能目录读取失败'
  } finally {
    skillsLoading.value = false
  }
}

async function loadModels(): Promise<void> {
  if (modelsLoading.value) return
  modelsLoading.value = true
  modelsError.value = ''
  try {
    const providers = unwrap(await boundedAgentRead(adminApi.get('/api/providers?enabled_only=1', { timeout: 15000, noToast: true }), '模型目录'))
    if (!Array.isArray(providers)) throw new Error('模型目录格式错误')
    modelOptions.value = providers.flatMap((provider: any) => (Array.isArray(provider.models) ? provider.models : [])
      .filter((model: any) => provider.provider_id && model.model && model.enabled !== false)
      .map((model: any) => {
        const providerId = String(provider.provider_id)
        const name = String(model.model)
        return { key: JSON.stringify([providerId, name]), providerId, model: name, label: `${provider.name || providerId} / ${name}` }
      })).sort((a, b) => a.label.localeCompare(b.label))
  } catch (error: any) {
    modelsError.value = error?.message || '模型目录读取失败'
  } finally {
    modelsLoading.value = false
  }
}

async function loadRuntimeProviders(): Promise<void> {
  if (runtimesLoading.value) return
  runtimesLoading.value = true
  runtimesError.value = ''
  try {
    runtimeProviders.value = runtimeProvidersFromResponse(await boundedAgentRead(adminApi.get('/api/agents/runtime/providers', { timeout: 15000, noToast: true }), 'Agent 引擎目录'))
  } catch (error: any) {
    runtimesError.value = error?.message || 'Agent 引擎目录读取失败'
  } finally {
    runtimesLoading.value = false
  }
}

async function loadDecisionProviders(): Promise<void> {
  if (decisionsLoading.value) return
  decisionsLoading.value = true
  decisionsError.value = ''
  try {
    const items = await boundedAgentRead(apiService.listDecisionProviders(), '决策供应商目录')
    decisionProviders.value = items.filter((item) => typeof item.provider_id === 'string' && item.provider_id !== '')
  } catch (error: any) {
    decisionsError.value = error?.message || '决策供应商目录读取失败'
  } finally {
    decisionsLoading.value = false
  }
}

/** 按已保存名称验证注册表解析结果。 */
async function testResolve(): Promise<void> {
  const revision = selectionRevision
  const name = (form.agentName || '').trim()
  if (!name) return
  testing.value = true
  try {
    const res: any = await boundedAgentRead(agentApi.resolveConfigured(name), 'Agent 解析')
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

/** 删除当前已保存 Agent；先确认，取消时不发 DELETE，成功后本地移除并刷新目录。 */
async function removeCurrentAgent(): Promise<void> {
  const id = selectedId.value
  if (!id || id === NEW_ID || saving.value || deleting.value) return
  const record = currentRecord.value
  const name = record?.name || saved.value.agentName || '当前 Agent'
  try {
    await message.confirm(`确定删除 Agent「${name}」吗？删除后不可恢复。`, '删除 Agent', '删除', '取消', 'warning')
  } catch {
    return
  }
  deleting.value = true
  saveError.value = ''
  try {
    const parentId = props.parentAgentId || record?.parent_id
    if (parentId) await agentApi.deleteSubAgent(parentId, id)
    else await agentApi.delete(id)
  } catch (error: any) {
    saveError.value = error?.message || '删除失败'
    message.error(error?.message || '删除失败')
    return
  } finally {
    deleting.value = false
  }
  agents.value = agents.value.filter((item) => item.agent_id !== id)
  delete drafts[id]
  clearPersistedDraft(id)
  persistDrafts()
  emit('deleted', id)
  message.success('Agent 已删除')
  if (props.embedded) {
    selectedId.value = ''
    saved.value = createForm()
    Object.assign(form, createForm())
    testResult.value = null
    statusState.value = 'unset'
    statusLabel.value = '已删除'
    statusDetail.value = '当前 Agent 已删除，请关闭弹窗或从列表重新选择。'
    return
  }
  if (agents.value.length) selectAgent(agents.value[0]!.agent_id)
  else {
    selectedId.value = ''
    saved.value = createForm()
    Object.assign(form, createForm())
    testResult.value = null
    statusState.value = 'unset'
    statusLabel.value = '已删除'
    statusDetail.value = '目录中已无 Agent，可创建新的 Agent。'
  }
  void loadSettings()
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
    if (!name) { activeGroup.value = 'identity'; throw new Error('请输入 Agent 名称') }
    if (budgetError.value) { activeGroup.value = 'limits'; throw new Error(budgetError.value) }
    if (executionError.value) { activeGroup.value = executionErrorGroup.value || 'limits'; throw new Error(executionError.value) }
    if (form.enabled && (!form.providerId || !form.model)) { activeGroup.value = 'identity'; throw new Error('启用前请选择渠道和模型') }
    const payload = agentPayload(form, currentRecord.value)
    const parentId = props.parentAgentId || currentRecord.value?.parent_id
    const response = parentId
      ? id === NEW_ID ? await agentApi.addSubAgent(parentId, payload) : await agentApi.updateSubAgent(parentId, id, payload)
      : id === NEW_ID ? await agentApi.create(payload) : await agentApi.update(id, payload)
    const record = unwrap(response) as ManagedAgent
    if (!record?.agent_id) throw new Error('保存响应缺少 Agent 标识，请重新加载核对')
    agents.value = id === NEW_ID ? [...agents.value, record] : agents.value.map((item) => item.agent_id === id ? record : item)
    delete drafts[id]
    clearPersistedDraft(id)
    persistDrafts()
    selectedId.value = record.agent_id
    selectionRevision++
    // 写入成功后记录本次提交值；数组深拷贝，避免草稿修改污染已保存快照。
    const next = normalizeForm(record)
    saved.value = next
    Object.assign(form, cloneForm(next))
    testResult.value = null
    panelState.savedAt = Date.now()
    message.success(id === NEW_ID ? 'Agent 已创建' : '当前 Agent 配置已保存')
    emit('saved', record)
    if (props.embedded) return
    // 保存后重读：以服务端解析结果为准，避免「界面值」与「生效值」两处真相
    await Promise.all([refreshStatus(), loadBaseline()])
  } catch (e: any) {
    saveError.value = e?.message || '保存失败'
    message.error(e?.message || '保存失败')
    const group = saveErrorGroup.value
    if (group) {
      activeGroup.value = group
      requestAnimationFrame(() => focusErrorField(group, saveErrorField.value || undefined))
    }
  } finally {
    saving.value = false
  }
}

async function loadSettings(): Promise<void> {
  const revision = ++settingsRevision
  const previousId = selectedId.value
  if (settingsState.value === 'ready') rememberDraft()
  settingsState.value = 'loading'
  settingsError.value = ''
  try {
    const raw = props.embedded
      ? props.agentId ? [unwrap(await boundedAgentRead(agentApi.get(props.agentId), 'Agent 配置'))] : []
      : unwrap(await boundedAgentRead(agentApi.list(), 'Agent 列表'))
    if (revision !== settingsRevision) return
    if (!Array.isArray(raw)) throw new Error('Agent 列表响应格式不正确')
    agents.value = raw
    settingsState.value = 'ready'
    if (props.embedded) activeGroup.value = 'identity'
    if (props.embedded && !props.agentId) {
      selectAgent(NEW_ID)
      form.sortOrder = props.initialSortOrder
      activeGroup.value = 'identity'
    } else if (previousId === NEW_ID || agents.value.some((item) => item.agent_id === previousId)) selectAgent(previousId)
    else if (agents.value.length) selectAgent(agents.value[0]!.agent_id)
    else selectedId.value = ''
  } catch (error: any) {
    if (revision !== settingsRevision) return
    settingsState.value = 'error'
    settingsError.value = error?.message || 'Agent 列表读取失败'
  }
}

onMounted(async () => {
  // 目录接口逐个加载：后端单次 4~9 秒，5 个并发会一起撞上 15 秒读取预算，
  // 表现为「全部读取超时」并连带挡住模型绑定。逐个加载时每项都落在预算内。
  void (async () => {
    await loadRuntimeProviders()
    if (disposed) return
    await loadModels()
    if (disposed) return
    await loadMcpServers()
    if (disposed) return
    await loadSkills()
    if (disposed) return
    await loadDecisionProviders()
  })()
  await loadSettings()
})
onBeforeUnmount(() => {
  disposed = true
  selectionRevision++
  settingsRevision++
})
</script>

<style scoped>
.agent-layout { display: grid; grid-template-columns: 190px minmax(0, 1fr); align-items: stretch; gap: var(--space-4); }
.agent-layout--embedded { grid-template-columns: minmax(0, 1fr); }
.agent-detail { min-width: 0; container: agent-workbook / inline-size; }
.agent-catalog { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
.agent-catalog-search { width: 100%; }
.agent-catalog-filters { display: flex; flex-direction: column; gap: var(--space-2); }
.agent-catalog-sort { width: 100%; }
.agent-catalog-result { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); }
.agent-catalog-loading { margin: 0; padding: var(--space-3); border: 1px dashed var(--border-default); border-radius: var(--radius-md); color: var(--text-tertiary); font-size: var(--font-size-caption); text-align: center; }
.agent-catalog-failed { display: flex; flex-direction: column; gap: var(--space-2); padding: var(--space-3); border: 1px solid var(--sev-p0-border); border-radius: var(--radius-md); background: var(--sev-p0-bg); color: var(--text-secondary); font-size: var(--font-size-caption); }
.agent-catalog-failed p { margin: 0; }
.agent-catalog-empty { margin: 0; padding: var(--space-3); border: 1px dashed var(--border-default); border-radius: var(--radius-md); color: var(--text-tertiary); font-size: var(--font-size-caption); text-align: center; }
.agent-catalog-item { display: flex; align-items: center; gap: var(--space-3); width: 100%; min-height: 64px; padding: var(--space-3); border: 1px solid var(--border-default); border-radius: var(--radius-lg); background: var(--bg-container); color: var(--text-secondary); font: inherit; cursor: pointer; }
.agent-catalog-item > span { display: flex; flex-direction: column; gap: var(--space-1); text-align: left; }
.agent-catalog-item strong { color: var(--text-primary); font-size: var(--font-size-small); overflow-wrap: anywhere; }
.agent-catalog-item small { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.agent-catalog-item.is-active { border-color: var(--brand-400); background: var(--brand-50); color: var(--brand-600); }
.agent-catalog-create { border-style: dashed; }
.agent-catalog-item:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; box-shadow: var(--focus-ring); }
.agent-catalog-item:disabled { cursor: default; opacity: .6; }
.agent-baseline-toggle {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font: inherit;
  font-size: var(--font-size-caption);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.agent-baseline-toggle:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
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
  align-items: stretch;
}

.agent-bookmarks {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3) 0;
  border: 1px solid var(--border-default);
  border-right: 0;
  border-radius: var(--radius-lg) 0 0 var(--radius-lg);
  background: var(--bg-elevated);
  min-width: 0;
}

.agent-bookmark {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: 104px;
  width: 100%;
  min-width: 0;
  padding: var(--space-3) var(--space-2);
  border: 0;
  border-radius: var(--radius-md);
  color: var(--text-secondary);
  background: transparent;
  font: inherit;
  font-size: var(--font-size-small);
  writing-mode: vertical-rl;
  cursor: pointer;
  transition:
    color var(--duration-fast) var(--ease-out),
    background-color var(--duration-fast) var(--ease-out);
}

.agent-bookmark:hover { color: var(--brand-600); background: var(--bg-hover); }
.agent-bookmark.is-active { color: var(--brand-600); background: var(--brand-50); }
.agent-bookmark:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; z-index: 1; }
.agent-change-dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--status-warning); }
.agent-change-count {
  flex-shrink: 0;
  min-width: 20px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--sev-p2-bg);
  border: 1px solid var(--sev-p2-border);
  color: var(--sev-p2-text);
  font-size: var(--font-size-caption);
  font-weight: 600;
  line-height: 1.4;
  text-align: center;
}
.agent-error-link {
  margin-left: var(--space-2);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.agent-error-link:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
.agent-change-summary { margin: 0; color: var(--sev-p2-text); font-size: var(--font-size-caption); line-height: 1.6; }
.agent-change-detail { display: flex; flex-direction: column; gap: var(--space-2); }
.agent-change-summary-button {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--brand-600);
  font: inherit;
  font-size: var(--font-size-caption);
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.agent-change-summary-button:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
.agent-change-list { display: flex; flex-direction: column; gap: var(--space-1); }
.agent-change-group { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); }
.agent-change-group__label {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-primary);
  font: inherit;
  font-size: var(--font-size-caption);
  font-weight: 600;
  cursor: pointer;
}
.agent-change-group__label:focus-visible { outline: 2px solid var(--brand-500); outline-offset: -2px; }
.agent-change-group__fields { color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.6; }
.agent-change-group__items { display: flex; flex-direction: column; gap: var(--space-1); flex-basis: 100%; }
.agent-change-item { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2); font-size: var(--font-size-caption); line-height: 1.6; }
.agent-change-item__label { color: var(--text-secondary); font-weight: 600; }
.agent-change-item__from { color: var(--text-tertiary); overflow-wrap: anywhere; }
.agent-change-item__arrow { color: var(--text-tertiary); }
.agent-change-item__to { color: var(--text-primary); overflow-wrap: anywhere; }
.agent-danger-zone {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px dashed var(--border-subtle);
}
.agent-danger-zone__hint { color: var(--text-tertiary); font-size: var(--font-size-caption); }

.agent-spread {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
  min-width: 0;
  border: 1px solid var(--border-default);
  /* 左侧与书签栏合为一整块：去掉左上/左下圆角，避免出现接缝阴影 */
  border-radius: 0 var(--radius-xl) var(--radius-xl) 0;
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
.agent-field-error { margin: 0; color: var(--status-error); font-size: var(--font-size-small); line-height: 1.7; overflow-wrap: anywhere; }
.agent-name-empty { padding: var(--space-3) 0; text-align: center; font-size: var(--font-size-small); color: var(--text-tertiary); }
.agent-switch-control { display: flex; align-items: center; gap: var(--space-3); font-size: var(--font-size-small); color: var(--text-secondary); }
.agent-runtime-note { margin: 0; color: var(--text-secondary); font-size: var(--font-size-small); line-height: 1.7; overflow-wrap: anywhere; }
.agent-runtime-features { display: flex; flex-wrap: wrap; gap: var(--space-2); }
.agent-runtime-features > span { color: var(--text-secondary); background: var(--bg-fill); border-radius: var(--radius-sm); padding: var(--space-1) var(--space-2); font-size: var(--font-size-caption); }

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
  position: sticky;
  bottom: 0;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin-top: auto;
  padding: var(--space-5) 18px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-container);
}
.agent-dirty-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--radius-md);
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
  font-size: var(--font-size-caption);
  line-height: 1.6;
}
.agent-dirty-strip.is-error { border-color: var(--sev-p0-border); background: var(--sev-p0-bg); color: var(--sev-p0-text); }
.agent-dirty-strip__text { overflow-wrap: anywhere; }
.agent-chapter-fields .is-error-field { outline: 2px solid var(--status-error); outline-offset: -2px; box-shadow: inset 0 0 0 1px var(--status-error); }
.agent-editor-foot__context { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-caption); line-height: 1.8; }
.agent-actions { display: flex; justify-content: flex-end; align-items: center; flex-wrap: wrap; gap: var(--space-2); }
.agent-actions > .el-button + .el-button { margin-left: 0; }
.agent-actions__hint { flex-basis: 100%; font-size: var(--font-size-caption); color: var(--text-tertiary); line-height: 1.6; }
.agent-actions__hint.is-dirty { color: var(--sev-p2-text); }

/* 按设置宿主实际可用宽度折页；窄内容列也能进入单列布局。 */
@container agent-settings (max-width: 600px) {
  .agent-layout { grid-template-columns: minmax(0, 1fr); }
  .agent-catalog { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .agent-catalog > .agent-section-label, .agent-catalog-search, .agent-catalog-result, .agent-catalog-empty { grid-column: 1 / -1; }
}

@container agent-workbook (max-width: 760px) {
  .agent-workbook { grid-template-columns: minmax(0, 1fr); }
  .agent-bookmarks { flex-direction: row; flex-wrap: nowrap; overflow-x: auto; padding: var(--space-2) var(--space-3); gap: var(--space-1); margin-bottom: 0; border: 1px solid var(--border-default); border-bottom: 0; border-radius: var(--radius-lg) var(--radius-lg) 0 0; }
  .agent-bookmark { width: auto; min-width: 44px; min-height: 44px; flex: 0 0 auto; writing-mode: horizontal-tb; padding: var(--space-2) var(--space-3); }
  .agent-spread { grid-template-columns: minmax(0, 1fr); border-radius: 0 0 var(--radius-xl) var(--radius-xl); }
  .agent-sheet--map { border-radius: var(--radius-xl) var(--radius-xl) 0 0; padding: var(--space-4); }
  .agent-sheet--editor { border-left: 0; border-top: 1px solid var(--border-default); min-height: 480px; }
  .agent-baseline { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

@container agent-workbook (max-width: 380px) {
  .agent-sheet--map { padding: var(--space-3); }
  .agent-baseline { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (prefers-reduced-motion: reduce) {
  .agent-bookmark { transition: none; }
}
</style>
