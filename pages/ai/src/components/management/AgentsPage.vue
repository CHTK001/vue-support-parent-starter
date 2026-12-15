<template>
  <RePage data-page="agents" title="Agent管理" subtitle="智能体清单、工具绑定与系统提示词">
    <template #actions>
      <ReButton @click="installDialogVisible = true">
        <el-icon><Download /></el-icon> 安装智能体
      </ReButton>
      <ReButton type="primary" @click="handleAdd">
        <el-icon><Plus /></el-icon> 新增Agent
      </ReButton>
    </template>

    <div class="agent-list-toolbar">
      <el-input v-model="agentKeyword" class="agent-list-search" clearable aria-label="搜索 Agent 列表" placeholder="搜索名称、描述、模型或引擎" :disabled="loading" />
      <ReSegmented v-model="agentFilter" :options="agentFilterOptions" :disabled="loading" aria-label="Agent 状态筛选" />
      <ReButton :loading="loading" @click="loadAgents"><el-icon><Refresh /></el-icon> 刷新</ReButton>
    </div>
    <p v-if="agentKeyword.trim() || agentFilter !== 'all'" class="agent-list-result" role="status">找到 {{ filteredAgentRows.length }} 个 Agent</p>
    <!-- Agent列表：裸 el-table → ReTable（默认引擎已是 vxe；原表带 border 走
         ReTable 默认省略；页面无分页 → :pagination="false"；toolbar 关闭；无 height → minHeight 抑制）。 -->
    <ReErrorState v-if="agentsError" size="compact" title="Agent 列表读取失败" :description="agentsError" @retry="loadAgents" />
    <ReTable
      v-else
      :data="filteredAgentRows"
      :columns="agentColumns"
      :loading="loading"
      :layout-table="{ minHeight: 0 }"
      style="width: 100%"
      :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
      :empty-text="agentKeyword.trim() || agentFilter !== 'all' ? '没有符合筛选的 Agent' : '暂无Agent，点击右上角「新增Agent」创建'"
    >
      <template #empty>
        <div class="agent-empty">
          <template v-if="agentKeyword.trim() || agentFilter !== 'all'">
            <p class="agent-empty__title">没有符合筛选的 Agent</p>
            <p class="agent-empty__desc">调整关键词或状态筛选，或清空后查看全部。</p>
            <ReButton @click="clearAgentListFilter">清空筛选</ReButton>
          </template>
          <template v-else>
            <p class="agent-empty__title">暂无 Agent</p>
            <p class="agent-empty__desc">还没有创建任何 Agent，点击右上角「新增Agent」即可配置第一个智能体。</p>
            <ReButton type="primary" @click="handleAdd">新增Agent</ReButton>
          </template>
        </div>
      </template>
      <template #col-description="{ row }">
        <span v-if="row.description" class="agent-cell-text" :title="row.description">{{ row.description }}</span>
        <span v-else class="agent-cell-none">—</span>
      </template>
      <template #col-model="{ row }">
        <span v-if="row.model" class="agent-cell-text" :title="row.model">{{ row.model }}</span>
        <span v-else class="agent-cell-none">未绑定</span>
      </template>
      <template #col-runtime="{ row }">
        <el-tooltip v-if="row.runtimeDetail" placement="top" :show-after="150">
          <template #content>
            <div class="agent-runtime-tip">{{ row.runtimeDetail }}</div>
          </template>
          <div class="agent-runtime" :class="row.runtimeStateClass">
            <span class="agent-runtime__dot" aria-hidden="true" />
            <span class="agent-runtime__name">{{ row.runtimeLabel || row.runtimeStateLabel || '—' }}</span>
            <span v-if="row.runtimeFeatures" class="agent-runtime__count">{{ row.runtimeFeatures }}</span>
            <span v-else-if="!row.runtimeProvider" class="agent-runtime__count agent-runtime__count--none">继承平台</span>
            <span v-else class="agent-runtime__count agent-runtime__count--none">未声明能力</span>
          </div>
        </el-tooltip>
        <div v-else class="agent-runtime" :class="row.runtimeStateClass">
          <span class="agent-runtime__dot" aria-hidden="true" />
          <span class="agent-runtime__name">{{ row.runtimeLabel || row.runtimeStateLabel || '—' }}</span>
          <span v-if="row.runtimeFeatures" class="agent-runtime__count">{{ row.runtimeFeatures }}</span>
          <span v-else-if="!row.runtimeProvider" class="agent-runtime__count agent-runtime__count--none">继承平台</span>
          <span v-else class="agent-runtime__count agent-runtime__count--none">未声明能力</span>
        </div>
      </template>
      <template #col-registered="{ row }">
        <ReTag v-if="row.registeredModelName" type="success">{{ row.registeredModelName }}</ReTag>
        <span v-else class="agent-registered-none">未注册</span>
      </template>
      <template #col-type="{ row }">
        <ReTag :type="row.type === 'master' ? 'warning' : 'info'" >
          {{ row.type === 'master' ? '主Agent' : '子Agent' }}
        </ReTag>
      </template>
      <template #col-status="{ row }">
        <ReTag :type="row.enabled ? 'success' : 'danger'" >
          {{ row.enabled ? '启用' : '禁用' }}
        </ReTag>
      </template>
      <!-- 操作列统一 ReButton square（纯图标 + tooltip） -->
      <template #col-actions="{ row }">
        <div class="row-actions">
          <ReButton layout="square" type="primary" :icon="Share" tip="工作流配置" aria-label="工作流配置" @click="handleConfig(row)" />
          <ReButton layout="square" type="success" :icon="Promotion" :tip="row.registeredModelName ? `已注册为模型 ${row.registeredModelName}，点击更新注册` : '注册为模型'" :aria-label="row.registeredModelName ? `更新模型注册 ${row.registeredModelName}` : '注册为模型'" @click="handleRegister(row)" />
          <ReButton layout="square" type="warning" :icon="Edit" tip="编辑" :aria-label="`编辑 ${row.name || 'Agent'}`" @click="handleEdit(row)" />
          <ReButton layout="square" type="default" :icon="CopyDocument" :loading="copyingRow === String(row.id)" :disabled="copyingRow === String(row.id)" :tip="copyingRow === String(row.id) ? '复制中…' : '复制为新 Agent'" :aria-label="`复制为新 Agent ${row.name || ''}`" @click="handleCopyAsNew(row)" />
          <ReButton layout="square" type="danger" :icon="Delete" tip="删除" :aria-label="`删除 ${row.name || 'Agent'}`" @click="handleDelete(row)" />
        </div>
      </template>
    </ReTable>

    <!-- 已安装的智能体包（磁盘 + 落库状态） -->
    <div class="section-header">
      <h3>已安装的智能体包</h3>
      <ReButton @click="loadPackages" :loading="loadingPackages">
        <el-icon><Refresh /></el-icon> 刷新
      </ReButton>
    </div>
    <!-- 已安装的智能体包：裸 el-table → ReTable（border 走默认省略；分页/工具栏关闭） -->
    <ReErrorState v-if="packagesError" size="compact" title="智能体包读取失败" :description="packagesError" @retry="loadPackages" />
    <ReTable
      v-else
      :data="packageList"
      :columns="packageColumns"
      :loading="loadingPackages"
      :layout-table="{ minHeight: 0 }"
      style="width: 100%"
      :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
      empty-text="暂无已安装的智能体包，点击右上角「安装智能体」导入"
    >
      <template #empty>
        <div class="agent-empty">
          <p class="agent-empty__title">暂无已安装的智能体包</p>
          <p class="agent-empty__desc">点击右上角「安装智能体」，从市场或本地目录导入。</p>
          <ReButton type="primary" @click="installDialogVisible = true">安装智能体</ReButton>
        </div>
      </template>
      <template #col-packageModel="{ row }">
        <span v-if="row.model" class="agent-cell-text" :title="row.model">{{ row.model }}</span>
        <span v-else class="agent-cell-none">未绑定</span>
      </template>
      <template #col-packageSubAgents="{ row }">
        <span v-if="row.sub_agents != null && row.sub_agents !== ''">{{ row.sub_agents }}</span>
        <span v-else class="agent-cell-none">—</span>
      </template>
      <template #col-source="{ row }">
        <ReTag v-if="row.source" :type="row.source === 'builtin' ? 'info' : 'success'">{{ row.source }}</ReTag>
        <span v-else class="agent-cell-none">—</span>
      </template>
      <template #col-installed="{ row }">
        <ReTag :type="row.installed ? 'success' : 'warning'">{{ row.installed ? '是' : '否' }}</ReTag>
      </template>
      <template #col-enabled="{ row }">
        <!--
          内置（builtin）智能体包不可停用：后端 toggle 只认用户安装包，
          对 build/coordinator/plan 恒回 404「智能体不存在」（2026-10-07 逐按钮
          sweep 实测：3 个内置包开关全 404 + 报错 toast）。给一个点了必失败的
          开关不如直接禁用并说明原因；用户包（source=user）保持原行为。
        -->
        <ReSegmented
          :model-value="row.enabled"
          :options="packageEnabledOptions"
          :disabled="row.source === 'builtin'"
          :title="row.source === 'builtin' ? '内置智能体不支持启停' : ''"
          :aria-label="row.source === 'builtin' ? '内置智能体不支持启停' : '智能体包启停'"
          @update:model-value="(v: any) => handleTogglePackage(row, v)"
        />
      </template>
      <template #col-actions="{ row }">
        <div class="row-actions">
          <ReButton layout="square" type="danger" :icon="Delete" tip="卸载" :aria-label="`卸载智能体包 ${row.name || ''}`" @click="handleUninstallPackage(row)" />
        </div>
      </template>
    </ReTable>

    <!-- 新增/编辑弹窗 -->
    <ReDialog v-model="editDialogVisible" :title="editingId ? '编辑Agent' : '新增Agent'" width="min(1280px, 96vw)" top="4vh"
      :show-close="!editorSaving" :close-on-click-modal="!editorSaving" :close-on-press-escape="!editorSaving"
      @update:model-value="onEditDialogModelChange">
      <AgentSettings v-if="editDialogVisible" ref="editSettingsRef" :key="editingId || 'new-agent'" embedded :agent-id="editingId || undefined"
        @saving="editorSaving = $event" @dirty="editorDirty = $event" @saved="handleAgentSaved" @deleted="handleAgentDeleted" />
    </ReDialog>

    <!-- 工作流配置弹窗 -->
    <ReDialog v-model="configDialogVisible" :title="`工作流配置 - ${currentAgent?.name || ''}`" width="900px" top="5vh">
      <el-tabs v-model="configTab" type="border-card">
        <!-- 子Agent管理 -->
        <el-tab-pane label="子Agent管理" name="sub-agents">
          <div class="sub-agents-toolbar">
            <ReButton type="primary" @click="handleAddSubAgent">
              <el-icon><Plus /></el-icon> 添加子Agent
            </ReButton>
            <ReButton @click="loadSubAgents" :loading="loadingSubAgents">
              <el-icon><Refresh /></el-icon> 刷新
            </ReButton>
          </div>
          <!-- 子Agent表：裸 el-table → ReTable（border 走默认；对话框内无分页） -->
          <ReErrorState v-if="subAgentsError" size="compact" title="子 Agent 读取失败" :description="subAgentsError" @retry="loadSubAgents" />
          <ReTable
            v-else
            :data="subAgentList"
            :columns="subAgentColumns"
            :loading="loadingSubAgents"
            :layout-table="{ minHeight: 0 }"
            class="agents-table-gap"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
            empty-text="暂无子Agent，点击「添加子Agent」创建"
          >
            <template #empty>
              <div class="agent-empty">
                <p class="agent-empty__title">暂无子 Agent</p>
                <p class="agent-empty__desc">点击上方「添加子Agent」创建第一个子智能体。</p>
                <ReButton type="primary" @click="handleAddSubAgent">添加子Agent</ReButton>
              </div>
            </template>
            <template #col-actions="{ row }">
              <div class="row-actions">
                <ReButton layout="square" type="warning" :icon="Edit" tip="编辑" :aria-label="`编辑子 Agent ${row.name || ''}`" @click="handleEditSubAgent(row)" />
                <ReButton layout="square" type="danger" :icon="Delete" tip="删除" :aria-label="`删除子 Agent ${row.name || ''}`" @click="handleDeleteSubAgent(row)" />
              </div>
            </template>
          </ReTable>
        </el-tab-pane>

        <!-- 编排配置 -->
        <el-tab-pane label="编排配置" name="orchestration">
          <ReAlert
            title="按依赖顺序串行执行子Agent，上一节点的输出作为下一节点的输入。运行测试会先保存当前编排，并实际调用所选模型。"
            type="info"
            :closable="false"
            class="agents-alert-gap"
          />
          <div class="orchestration-toolbar">
            <ReButton type="primary" @click="saveOrchestration" :loading="savingOrchestration" :disabled="!!orchestrationJsonError">保存编排</ReButton>
            <ReButton type="success" @click="formatOrchestrationConfig" :disabled="loadingOrchestration">格式化 JSON</ReButton>
            <ReButton type="success" @click="runOrchestration" :loading="runningOrchestration" :disabled="!!orchestrationJsonError || !orchestrationInput.trim()">运行测试</ReButton>
            <ReButton @click="loadOrchestration" :loading="loadingOrchestration">重新加载</ReButton>
          </div>
          <section class="orch-section" aria-label="编排测试输入区">
            <p class="orch-section__title">测试输入</p>
            <el-input v-model="orchestrationInput" aria-label="编排测试输入" placeholder="输入本次测试任务" />
          </section>
          <section class="orch-section" aria-label="编排配置 JSON 区">
            <div class="orch-section__head">
              <p class="orch-section__title">编排配置</p>
              <span v-if="orchestrationJsonError" class="orch-section__error" role="alert">{{ orchestrationJsonError }}</span>
              <span v-else-if="orchestrationConfig.trim()" class="orch-section__ok" role="status">JSON 格式正确</span>
            </div>
            <el-input
              v-model="orchestrationConfig"
              type="textarea"
              :rows="14"
              placeholder='{"nodes":[{"id":"Agent标识"}],"edges":[]}'
              class="orchestration-code"
              :class="{ 'is-invalid': !!orchestrationJsonError }"
              aria-label="编排 JSON 配置"
              :aria-invalid="!!orchestrationJsonError"
            />
          </section>
          <section v-if="orchestrationResult || orchestrationError" class="orch-section" aria-label="编排执行结果区">
            <p class="orch-section__title">执行结果</p>
            <ReAlert v-if="orchestrationError" :title="orchestrationError" type="error" :closable="false" />
            <template v-else>
              <ReAlert title="本次编排执行结果" type="success" :closable="false" />
              <pre class="orchestration-result">{{ JSON.stringify(orchestrationResult, null, 2) }}</pre>
            </template>
          </section>
        </el-tab-pane>

        <!-- 注册为模型 -->
        <el-tab-pane label="注册为模型" name="register">
          <ReAlert
            title="将Agent注册为模型后，可在模型管理中选择该Agent作为模型提供服务"
            type="info"
            :closable="false"
            class="agents-alert-gap"
          />
          <ReErrorState v-if="registeredModelError" size="compact" title="模型注册状态读取失败" :description="registeredModelError" @retry="loadRegisteredModel" />
          <p v-else-if="loadingRegisteredModel" role="status">正在读取模型注册状态…</p>
          <ReDescriptions :column="1" border v-else-if="registeredModel">
            <ReDescriptionsItem label="模型名称">{{ registeredModel.modelName || '-' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="模型编码">{{ registeredModel.modelCode || '-' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="提供商">{{ registeredModel.provider || 'agent' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="状态">
              <ReTag type="success" >已注册</ReTag>
            </ReDescriptionsItem>
          </ReDescriptions>
          <ReEmpty v-else description="尚未注册为模型" />
          <div v-if="!registeredModelError && !loadingRegisteredModel" class="agents-register-actions">
            <ReButton v-if="!registeredModel" type="primary" @click="registerAsModel" :loading="registering">注册为模型</ReButton>
            <ReButton v-else type="danger" @click="unregisterModel" :loading="unregistering">取消注册</ReButton>
          </div>
        </el-tab-pane>
      </el-tabs>
    </ReDialog>

    <!-- 子Agent编辑弹窗 -->
    <ReDialog v-model="subAgentDialogVisible" :title="editingSubId ? '编辑子Agent' : '添加子Agent'" width="min(1280px, 96vw)" top="4vh"
      :show-close="!subEditorSaving" :close-on-click-modal="!subEditorSaving" :close-on-press-escape="!subEditorSaving"
      @update:model-value="onSubDialogModelChange">
      <AgentSettings v-if="subAgentDialogVisible && currentAgent?.id" ref="subSettingsRef" :key="`${currentAgent.id}:${editingSubId || 'new'}`" embedded
        :agent-id="editingSubId || undefined" :parent-agent-id="currentAgent.id" :initial-sort-order="subAgentList.length + 1"
        @saving="subEditorSaving = $event" @dirty="subEditorDirty = $event" @saved="handleSubAgentSaved" @deleted="handleSubAgentDeleted" />
    </ReDialog>

    <!-- 安装智能体 -->
    <ReDialog v-model="installDialogVisible" title="安装智能体" width="720px" top="6vh">
      <el-tabs v-model="installTab">
        <!-- 市场 -->
        <el-tab-pane label="市场" name="market">
          <div class="install-toolbar">
            <el-select v-model="marketSource" placeholder="来源" style="width: 160px" clearable :disabled="searchingMarket" aria-label="市场来源">
              <ReOption v-for="s in marketSourceList" :key="s.source" :label="s.display_name || s.source" :value="s.source" />
            </el-select>
            <el-input v-model="marketKeyword" placeholder="关键词，可空" style="width: 220px" clearable aria-label="市场搜索关键词" :disabled="searchingMarket" @keyup.enter="handleMarketSearch" />
            <ReButton type="primary" @click="handleMarketSearch" :loading="searchingMarket" :disabled="searchingMarket">搜索</ReButton>
          </div>
          <!-- 市场表：裸 el-table → ReTable（border 走默认；对话框内无分页） -->
          <ReTable
            :data="marketItems"
            :columns="marketColumns"
            :loading="searchingMarket"
            :layout-table="{ minHeight: 0 }"
            class="agents-table-gap"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
            empty-text="未匹配到市场智能体，可调整关键词后重试"
          >
            <template #empty>
              <div class="agent-empty">
                <p class="agent-empty__title">未匹配到市场智能体</p>
                <p class="agent-empty__desc">调整关键词后重试，或改用「本地导入」。</p>
              </div>
            </template>
            <template #col-actions="{ row }">
              <div class="row-actions">
                <ReButton layout="square" type="primary" :icon="Download" :tip="installingRow === rowKey(row) ? '安装中…' : '安装'" :disabled="installingRow === rowKey(row)" :loading="installingRow === rowKey(row)" :aria-label="`安装 ${row.name || '智能体'}`"
                  @click="handleInstallFromMarket(row)" />
              </div>
            </template>
          </ReTable>
        </el-tab-pane>

        <!-- 本地导入 -->
        <el-tab-pane label="本地导入" name="local">
          <ReAlert
            title="智能体包为目录 + AGENT.md（YAML frontmatter + 正文），子智能体放 agents/<name>/AGENT.md"
            type="info"
            :closable="false"
            class="agents-alert-gap-sm"
          />
          <el-form label-width="90px">
            <ReFormItem label="目录路径">
              <el-input v-model="importPath" placeholder="如 G:\\work\\agents\\builtin\\coordinator" />
            </ReFormItem>
          </el-form>
          <ReButton type="primary" @click="handleImportPath" :loading="importing">导入目录</ReButton>
          <ReDivider>或</ReDivider>
          <el-upload :auto-upload="false" :show-file-list="false" accept=".zip" :on-change="handleZipSelected">
            <ReButton :loading="importing">选择 zip 上传</ReButton>
          </el-upload>
          <div class="install-hint" v-if="installHint">{{ installHint }}</div>
        </el-tab-pane>
      </el-tabs>
    </ReDialog>
  </RePage>
</template>

<script setup lang="ts">
import { usePopup } from "@/composables/usePopup";
import { ref, computed, onMounted } from 'vue';
import { ElAutocomplete } from 'element-plus';
import { Plus, Refresh, Download, Edit, Delete, Share, Promotion, CopyDocument } from '@element-plus/icons-vue';
import ReTable from '@repo/ui/re-table';
import type { ReTableColumn } from '@repo/ui/re-table';
import { agentApi } from '@/services/javaApi';
import ReDialog from '@repo/ui/re-dialog';
import AgentSettings from '../setting/AgentSettings.vue';
import RePage from '@/components/ui/RePage.vue';
import ReButton from '@repo/ui/re-button';
import { ReFormItem, ReOption, ReAlert, ReDescriptions, ReDescriptionsItem, ReDivider } from '@repo/ui/re-kit';
import ReTag from '@repo/ui/re-tag';
import ReEmpty from '@repo/ui/re-empty';
import ReErrorState from '@repo/ui/re-error-state';
import ReSegmented from '@repo/ui/re-segmented';
import { boundedAgentRead, runtimeFeatureLabel, runtimeProvidersFromResponse, unwrapAgentResponse } from '../setting/agentSettings.config';
import type { RuntimeProvider } from '../setting/agentSettings.config';

// 反馈统一入口：toast 走 usePopup（内部已适配 @repo/core 的 (文案, options) 签名）
const popup = usePopup();
const { toast } = popup;

// ==================== 四张表的列配置（原模板里的 el-table-column 收敛为数组） ====================
/** Agent 列表：类型 / 状态 / 操作原本无 prop 或带默认插槽 → slot。 */
const agentColumns: ReTableColumn[] = [
  { prop: 'name', label: 'Agent名称', minWidth: 150 },
  { prop: 'description', label: '描述', minWidth: 200, slot: 'description' },
  { prop: 'runtime', label: '运行状态', width: 190, slot: 'runtime' },
  { prop: 'registered', label: '已注册模型', width: 150, slot: 'registered' },
  { prop: 'model', label: '绑定模型', minWidth: 120, slot: 'model' },
  { prop: 'type', label: '类型', width: 100, slot: 'type' },
  { prop: 'status', label: '状态', width: 80, slot: 'status' },
  { prop: 'actions', label: '操作', width: 250, fixed: 'right', slot: 'actions' },
];

/** 智能体包列表：来源 / 已落库 / 启用 / 操作 → slot（后三列原为无 prop 的模板列）。 */
const packageColumns: ReTableColumn[] = [
  { prop: 'name', label: '包名', minWidth: 140 },
  { prop: 'description', label: '描述', minWidth: 200, showOverflowTooltip: true },
  { prop: 'model', label: '绑定模型', minWidth: 120, slot: 'packageModel' },
  { prop: 'source', label: '来源', width: 90, slot: 'source' },
  { prop: 'sub_agents', label: '子智能体', width: 90, align: 'center', slot: 'packageSubAgents' },
  { prop: 'installed', label: '已落库', width: 80, align: 'center', slot: 'installed' },
  { prop: 'enabled', label: '启用', width: 80, align: 'center', slot: 'enabled' },
  { prop: 'actions', label: '操作', width: 100, fixed: 'right', slot: 'actions' },
];

/** 子 Agent 表（工作流配置弹窗）。 */
const subAgentColumns: ReTableColumn[] = [
  { prop: 'name', label: '子Agent名称', minWidth: 150 },
  { prop: 'model', label: '绑定模型', minWidth: 120 },
  { prop: 'role', label: '角色', width: 120 },
  { prop: 'order', label: '执行顺序', width: 100, align: 'center' },
  { prop: 'systemPrompt', label: '系统提示词', minWidth: 180, showOverflowTooltip: true },
  { prop: 'actions', label: '操作', width: 150, fixed: 'right', slot: 'actions' },
];

/** 安装市场表（安装智能体弹窗）。 */
const marketColumns: ReTableColumn[] = [
  { prop: 'name', label: '名称', minWidth: 140 },
  { prop: 'description', label: '描述', minWidth: 180, showOverflowTooltip: true },
  { prop: 'model', label: '模型', width: 120 },
  { prop: 'display_source', label: '来源', width: 110 },
  { prop: 'actions', label: '操作', width: 90, fixed: 'right', slot: 'actions' },
];

// ==================== Agent列表 ====================
const agentList = ref<any[]>([]);
const loading = ref(false);
const agentsError = ref('');

/**
 * Agent 引擎目录（含每个引擎支持的能力位）。
 *
 * <p>后端 `/api/agents/runtime/providers` 是能力位的唯一来源；列表页只做展示，
 * 不在前端推断「某引擎支持什么」。取不到时引擎列退化为「未知引擎」，
 * 但仍按策略里的 runtime_provider 显示用户实际选的值，不伪造能力。</p>
 */
const runtimeProviders = ref<RuntimeProvider[]>([]);

const runtimeById = computed(() => {
  const map = new Map<string, RuntimeProvider>();
  for (const provider of runtimeProviders.value) {
    map.set(provider.id.toLowerCase(), provider);
  }
  return map;
});

/**
 * 运行时快照索引（GET /api/agents/runtime）。
 *
 * <p>列表页只用它区分三态：托管中有实例（运行中）、已停用、无实例（未启动）。
 * 快照为空数组是合法态（比如刚启动、还没有实例被托管），此时不能把所有
 * Agent 都标成异常——退回「按配置展示引擎、状态未知」。</p>
 */
const runtimeSnapshotById = ref<Map<string, any>>(new Map());

/** 运行时快照是否成功拉取过（区分「快照为空」与「还没拉」）。 */
const runtimeSnapshotLoaded = ref(false);

const loadRuntimeSnapshot = async () => {
  try {
    const raw = unwrapAgentResponse(await boundedAgentRead(agentApi.runtimeSnapshot(), '运行时快照'));
    const map = new Map<string, any>();
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item?.id) map.set(String(item.id), item);
      }
    }
    runtimeSnapshotById.value = map;
    runtimeSnapshotLoaded.value = true;
  } catch {
    // 快照读不到不阻断列表：运行态退化为「状态未知」，仍按配置值显示引擎。
    runtimeSnapshotById.value = new Map();
    runtimeSnapshotLoaded.value = false;
  }
};

const loadRuntimeProviders = async () => {
  try {
    runtimeProviders.value = runtimeProvidersFromResponse(
      await boundedAgentRead(agentApi.runtimeProviders(), 'Agent 引擎目录'),
    );
  } catch {
    // 目录读不到不阻断列表：引擎列仍显示配置值，只是没有能力位明细。
    runtimeProviders.value = [];
  }
};

/**
 * 解析一条 Agent 的引擎展示信息。
 *
 * <p>`runtime_provider` 为空表示「继承平台选择」，此时显示继承而不是某个具体引擎；
 * 显式指定但目录里不存在（未安装/已下线）时显示「未注册」，提示配置可能失效。
 *
 * @param agent 归一化后的 Agent
 * @return 展示文案、能力计数与悬浮明细
 */
const resolveRuntime = (agent: any) => {
  // 运行态三态：以托管快照为准（有实例=运行中、已停用、无实例=未启动）；
  // 快照没拉到时退化为「状态未知」，不拿配置值冒充运行态。
  const snap = agent?.id ? runtimeSnapshotById.value.get(String(agent.id)) : null;
  let runtimeState = 'unknown';
  let runtimeStateClass = 'agent-runtime--unknown';
  if (runtimeSnapshotLoaded.value) {
    if (agent.enabled === false) {
      runtimeState = 'disabled';
      runtimeStateClass = 'agent-runtime--disabled';
    } else if (snap) {
      runtimeState = 'running';
      runtimeStateClass = 'agent-runtime--running';
    } else {
      runtimeState = 'idle';
      runtimeStateClass = 'agent-runtime--idle';
    }
  }
  const stateLabel = runtimeState === 'running' ? '运行中' : runtimeState === 'idle' ? '未启动' : runtimeState === 'disabled' ? '已停用' : '状态未检测';

  const wrap = (base: { runtimeLabel: string; runtimeFeatures: string; runtimeDetail: string }) => ({
    ...base,
    runtimeState,
    runtimeStateLabel: stateLabel,
    runtimeStateClass,
    runtimeLabel: stateLabel
      ? `${stateLabel} · ${base.runtimeLabel}`
      : base.runtimeLabel,
  });

  const selected = String(agent.runtimeProvider || '').trim();
  if (!selected) {
    return wrap({ runtimeLabel: '继承平台', runtimeFeatures: '', runtimeDetail: '' });
  }
  const provider = runtimeById.value.get(selected.toLowerCase());
  if (!provider) {
    return wrap({
      runtimeLabel: selected,
      runtimeFeatures: '',
      runtimeDetail: `引擎 ${selected} 未注册（可能未安装或已下线）`,
    });
  }
  const features = provider.features;
  const detail = [
    `${provider.name}（${provider.id}）`,
    provider.available ? '可用' : `不可用${provider.reason ? `：${provider.reason}` : ''}`,
    features.length ? features.map(runtimeFeatureLabel).join(' · ') : '未声明能力',
    stateLabel ? `运行态：${stateLabel}` : '',
  ].filter(Boolean).join('\n');
  return wrap({
    runtimeLabel: provider.name,
    runtimeFeatures: features.length ? `${features.length} 项能力` : '未声明能力',
    runtimeDetail: detail,
  });
};

/**
 * 后端 /api/agents/managed 出参是下划线蛇形（agent_id/parent_id/...），
 * 列表与表单用的是驼峰。这里统一归一化，避免字段名不一致导致「建了看不到」。
 */
const normalizeAgent = (a: any) => {
  const strategy = a.strategy || {};
  return {
    id: a.agent_id ?? a.id,
    agentId: a.agent_id ?? a.id,
    parentId: a.parent_id ?? null,
    name: a.name,
    description: a.description,
    model: a.model,
    providerId: a.provider_id,
    // 引擎来自 strategy.runtime_provider（与表单 normalizeForm 同口径）。
    runtimeProvider: String(strategy.runtime_provider || ''),
    // 有 parent_id 即为子 Agent（后端以层级而非类型字段区分）
    type: a.parent_id ? 'sub' : 'master',
    role: a.role,
    instruction: a.instruction,
    systemPrompt: a.system_prompt ?? '',
    mcpIds: a.mcp_ids ?? null,
    skillIds: a.skill_ids ?? null,
    strategy,
    enabled: a.enabled !== false,
    sortOrder: a.sort_order,
    subAgents: a.sub_agents || [],
    registeredModelName: a.registered_model_name || null,
  };
};

// 引擎展示由派生计算得出：引擎目录晚于列表到达时会自动刷新，不会瞬时误判「未注册」。
const agentRows = computed(() =>
  agentList.value.map((agent) => ({ ...agent, ...resolveRuntime(agent) })),
);

const agentKeyword = ref('');
const agentFilter = ref<'all' | 'enabled' | 'disabled' | 'registered' | 'unregistered'>('all');
const agentFilterOptions: Array<{ label: string; value: 'all' | 'enabled' | 'disabled' | 'registered' | 'unregistered' }> = [
  { label: '全部', value: 'all' },
  { label: '已启用', value: 'enabled' },
  { label: '已停用', value: 'disabled' },
  { label: '已注册模型', value: 'registered' },
  { label: '未注册', value: 'unregistered' },
];
const filteredAgentRows = computed(() => {
  const keyword = agentKeyword.value.trim().toLowerCase();
  return agentRows.value.filter((row) => {
    if (agentFilter.value === 'enabled' && !row.enabled) return false;
    if (agentFilter.value === 'disabled' && row.enabled) return false;
    if (agentFilter.value === 'registered' && !row.registeredModelName) return false;
    if (agentFilter.value === 'unregistered' && row.registeredModelName) return false;
    if (!keyword) return true;
    return [row.name, row.description, row.model, row.providerId, row.runtimeProvider, row.runtimeLabel, row.runtimeFeatures]
      .some((value) => String(value ?? '').toLowerCase().includes(keyword));
  });
});
const clearAgentListFilter = () => {
  agentKeyword.value = '';
  agentFilter.value = 'all';
};

const loadAgents = async () => {
  if (loading.value) return;
  loading.value = true;
  agentsError.value = '';
  try {
    const raw = unwrapAgentResponse(await boundedAgentRead(agentApi.list(), 'Agent 列表'));
    if (!Array.isArray(raw)) throw new Error('Agent 列表响应格式不正确');
    agentList.value = raw.map(normalizeAgent);
    // 列表落地后再取一次快照，保证运行态与列表同源（不额外阻塞首屏）
    void loadRuntimeSnapshot();
  } catch (error: any) {
    agentsError.value = error?.message || 'Agent 列表读取失败';
  } finally {
    loading.value = false;
  }
};

// ==================== 智能体安装包 ====================
const packageList = ref<any[]>([]);
const loadingPackages = ref(false);
const packagesError = ref('');
const packageEnabledOptions: Array<{ label: string; value: boolean }> = [
  { label: '开启', value: true },
  { label: '关闭', value: false },
];

const loadPackages = async () => {
  if (loadingPackages.value) return;
  loadingPackages.value = true;
  packagesError.value = '';
  try {
    const raw = unwrapAgentResponse(await boundedAgentRead(agentApi.packages(), '智能体包'));
    if (!Array.isArray(raw)) throw new Error('智能体包响应格式不正确');
    packageList.value = raw;
  } catch (error: any) {
    packagesError.value = error?.message || '智能体包读取失败';
  } finally {
    loadingPackages.value = false;
  }
};

const handleTogglePackage = async (row: any, enabled: boolean) => {
  try {
    await agentApi.togglePackage(row.name, enabled);
    toast.success(enabled ? '已启用' : '已禁用');
    await Promise.all([loadPackages(), loadAgents()]);
  } catch (e: any) {
    toast.error('切换失败: ' + (e?.message || ''));
  }
};

const handleUninstallPackage = async (row: any) => {
  const confirmed = await popup.confirm('确认卸载', `确定卸载智能体包 "${row.name}" 吗？将同时删除库中记录。`);
  if (!confirmed) return;
  try {
    await agentApi.uninstallPackage(row.name);
    toast.success('已卸载');
    await Promise.all([loadPackages(), loadAgents()]);
  } catch (e: any) {
    toast.error('卸载失败: ' + (e?.message || ''));
  }
};

// ==================== 安装弹窗 ====================
const installDialogVisible = ref(false);
const installTab = ref('market');
const installHint = ref('');

// 市场
const marketSource = ref<string | undefined>(undefined);
const marketSourceList = ref<any[]>([]);
const marketKeyword = ref('');
const marketItems = ref<any[]>([]);
const searchingMarket = ref(false);
const installingRow = ref('');
const rowKey = (row: any) => `${row?.source || ''}:${row?.path || row?.url || row?.name || ''}`;

const loadMarketSources = async () => {
  try {
    const res = await agentApi.marketSources();
    const raw = res?.data || res || [];
    marketSourceList.value = Array.isArray(raw) ? raw : [];
  } catch (e) {
    marketSourceList.value = [];
  }
};

const handleMarketSearch = async () => {
  if (searchingMarket.value) return;
  searchingMarket.value = true;
  try {
    const res = await agentApi.marketSearch({ keyword: marketKeyword.value || undefined });
    const data = res?.data || res || {};
    let items = Array.isArray(data.items) ? data.items : [];
    if (marketSource.value) {
      items = items.filter((i: any) => i.source === marketSource.value);
    }
    marketItems.value = items;
  } catch (e: any) {
    marketItems.value = [];
    toast.error('检索失败: ' + (e?.message || ''));
  } finally {
    searchingMarket.value = false;
  }
};

const handleInstallFromMarket = async (row: any) => {
  const key = rowKey(row);
  if (installingRow.value) return;
  installingRow.value = key;
  installing.value = true;
  try {
    await agentApi.installPackage({ source: row.source, path: row.path, url: row.url });
    toast.success(`已安装 ${row.name}`);
    installHint.value = `已安装：${row.name}`;
    await Promise.all([loadPackages(), loadAgents(), handleMarketSearch()]);
  } catch (e: any) {
    toast.error('安装失败: ' + (e?.message || ''));
  } finally {
    installing.value = false;
    if (installingRow.value === key) installingRow.value = '';
  }
};

// 本地导入
const importPath = ref('');
const importing = ref(false);
const installing = ref(false);

const handleImportPath = async () => {
  if (!importPath.value) {
    toast.warning('请输入目录路径');
    return;
  }
  importing.value = true;
  try {
    const res = await agentApi.importPackage({ path: importPath.value });
    const data = res?.data || res || {};
    installHint.value = `已安装：${data.name}（子智能体 ${(data.sub_agents || []).length} 个）`;
    toast.success('导入成功');
    await Promise.all([loadPackages(), loadAgents()]);
  } catch (e: any) {
    toast.error('导入失败: ' + (e?.message || ''));
  } finally {
    importing.value = false;
  }
};

const handleZipSelected = async (uploadFile: any) => {
  const file = uploadFile?.raw;
  if (!file) return;
  importing.value = true;
  try {
    const fd = new FormData();
    fd.append('file', file);
    const res = await agentApi.importPackage(fd);
    const data = res?.data || res || {};
    installHint.value = `已安装：${data.name}（子智能体 ${(data.sub_agents || []).length} 个）`;
    toast.success('上传安装成功');
    await Promise.all([loadPackages(), loadAgents()]);
  } catch (e: any) {
    toast.error('上传安装失败: ' + (e?.message || ''));
  } finally {
    importing.value = false;
  }
};

// ==================== 新增/编辑 ====================
const editDialogVisible = ref(false);
const editingId = ref<string | null>(null);
const editorSaving = ref(false);
const subEditorSaving = ref(false);
const editorDirty = ref(false);
const subEditorDirty = ref(false);
const editorClosingConfirmed = ref(false);
const subEditorClosingConfirmed = ref(false);
const editSettingsRef = ref<{ discardCurrentDraft?: () => void } | null>(null);
const subSettingsRef = ref<{ discardCurrentDraft?: () => void } | null>(null);

const confirmDiscardEditor = async () => popup.confirm('放弃未保存的修改？', '当前编辑尚未保存，关闭后将丢失本次修改。确定关闭吗？');
const onEditDialogModelChange = async (visible: boolean) => {
  if (visible || !editDialogVisible.value) return;
  if (editorClosingConfirmed.value) return;
  if (!editorDirty.value || editorSaving.value) return;
  const confirmed = await confirmDiscardEditor();
  if (!confirmed) {
    editDialogVisible.value = true;
    return;
  }
  editorClosingConfirmed.value = true;
  editSettingsRef.value?.discardCurrentDraft?.();
  editorDirty.value = false;
  editDialogVisible.value = false;
};
const onSubDialogModelChange = async (visible: boolean) => {
  if (visible || !subAgentDialogVisible.value) return;
  if (subEditorClosingConfirmed.value) return;
  if (!subEditorDirty.value || subEditorSaving.value) return;
  const confirmed = await confirmDiscardEditor();
  if (!confirmed) {
    subAgentDialogVisible.value = true;
    return;
  }
  subEditorClosingConfirmed.value = true;
  subSettingsRef.value?.discardCurrentDraft?.();
  subEditorDirty.value = false;
  subAgentDialogVisible.value = false;
};

const handleAdd = () => {
  editingId.value = null;
  editorSaving.value = false;
  editorDirty.value = false;
  editorClosingConfirmed.value = false;
  editDialogVisible.value = true;
};

const handleEdit = (row: any) => {
  editingId.value = row.id;
  editorSaving.value = false;
  editorDirty.value = false;
  editorClosingConfirmed.value = false;
  editDialogVisible.value = true;
};

const copyingRow = ref('');
const lastCopiedName = ref('');
const handleCopyAsNew = async (row: any) => {
  if (!row?.id || copyingRow.value) return;
  copyingRow.value = String(row.id);
  try {
    const res: any = await agentApi.get(row.id);
    const detail = res?.data || res || {};
    const payload: Record<string, unknown> = JSON.parse(JSON.stringify({
      name: detail.name || row.name,
      description: detail.description ?? row.description ?? '',
      role: detail.role ?? row.role ?? '',
      instruction: detail.instruction ?? row.instruction ?? '',
      system_prompt: detail.system_prompt ?? detail.systemPrompt ?? row.systemPrompt ?? '',
      provider_id: detail.provider_id ?? row.providerId ?? '',
      model: detail.model ?? row.model ?? '',
      enabled: false,
      mcp_ids: detail.mcp_ids ?? row.mcpIds ?? null,
      skill_ids: detail.skill_ids ?? row.skillIds ?? null,
      strategy: detail.strategy ?? row.strategy ?? {},
      sort_order: detail.sort_order ?? row.sortOrder ?? 0,
    }));
    const baseName = String(payload.name || row.name || 'Agent').trim() || 'Agent';
    const existing = new Set(agentRows.value.map((item: any) => String(item.name || '')));
    let candidate = `${baseName}-副本`;
    let suffix = 2;
    while (existing.has(candidate)) candidate = `${baseName}-副本-${suffix++}`;
    payload.name = candidate;
    await agentApi.create(payload);
    lastCopiedName.value = candidate;
    toast.success(`已复制为新 Agent：${candidate}`);
    await loadAgents();
  } catch (e: any) {
    toast.error('复制失败: ' + (e?.message || '请稍后重试'));
  } finally {
    copyingRow.value = '';
  }
};

const handleAgentSaved = async () => {
  editorDirty.value = false;
  editorClosingConfirmed.value = true;
  editDialogVisible.value = false;
  await loadAgents();
};

const handleAgentDeleted = async () => {
  editorDirty.value = false;
  editorClosingConfirmed.value = true;
  editDialogVisible.value = false;
  await loadAgents();
};

const handleDelete = async (row: any) => {
  const confirmed = await popup.confirm('确认删除', `确定删除Agent "${row.name}" 吗？`);
  if (!confirmed) return;
  try {
    await agentApi.delete(row.id);
    toast.success('删除成功');
    await loadAgents();
  } catch (e: any) {
    toast.error('删除失败: ' + (e?.message || ''));
  }
};

// ==================== 工作流配置 ====================
const configDialogVisible = ref(false);
const configTab = ref('sub-agents');
const currentAgent = ref<any>(null);

const handleConfig = (row: any) => {
  currentAgent.value = row;
  subAgentList.value = [];
  orchestrationConfig.value = '';
  registeredModel.value = null;
  registeredModelError.value = '';
  configTab.value = 'sub-agents';
  configDialogVisible.value = true;
  loadSubAgents();
  loadOrchestration();
  loadRegisteredModel();
};

// ==================== 子Agent管理 ====================
const subAgentList = ref<any[]>([]);
const loadingSubAgents = ref(false);
const subAgentsError = ref('');
const subAgentDialogVisible = ref(false);
const editingSubId = ref<string | null>(null);

/** 后端 Agent 响应使用 snake_case；表格与表单使用稳定的 camelCase 视图模型。 */
const normalizeSubAgent = (agent: any) => ({
  ...agent,
  id: agent.agent_id ?? agent.id,
  order: agent.sort_order ?? agent.order ?? 0,
  systemPrompt: agent.system_prompt ?? agent.systemPrompt ?? '',
});

/**
 * GET /{agentId}/sub-agents 在当前后端不存在（返回 405）。
 * 已有 GET /{agentId} 明确通过 toResponse(..., true) 带完整 sub_agents，
 * 刷新和首次加载统一使用已存在的详情契约，避免依赖不存在的路由。
 */
const loadSubAgents = async () => {
  if (!currentAgent.value?.id) return;
  const agentId = currentAgent.value.id;
  loadingSubAgents.value = true;
  subAgentsError.value = '';
  try {
    const res = await agentApi.get(agentId);
    if (currentAgent.value?.id !== agentId) return;
    const data = res?.data || res || {};
    const subAgents = Array.isArray(data.sub_agents) ? data.sub_agents : [];
    subAgentList.value = subAgents.map(normalizeSubAgent);
    currentAgent.value = { ...currentAgent.value, subAgents: subAgentList.value };
  } catch (e: any) {
    if (currentAgent.value?.id !== agentId) return;
    subAgentList.value = [];
    subAgentsError.value = e?.message || '加载子Agent失败，请重试';
  } finally {
    if (currentAgent.value?.id === agentId) loadingSubAgents.value = false;
  }
};

const handleAddSubAgent = () => {
  editingSubId.value = null;
  subEditorSaving.value = false;
  subEditorDirty.value = false;
  subEditorClosingConfirmed.value = false;
  subAgentDialogVisible.value = true;
};

const handleEditSubAgent = (row: any) => {
  editingSubId.value = row.id;
  subEditorSaving.value = false;
  subEditorDirty.value = false;
  subEditorClosingConfirmed.value = false;
  subAgentDialogVisible.value = true;
};

const handleSubAgentSaved = async () => {
  subEditorDirty.value = false;
  subEditorClosingConfirmed.value = true;
  subAgentDialogVisible.value = false;
  await Promise.all([loadSubAgents(), loadAgents()]);
};

const handleSubAgentDeleted = async () => {
  subEditorDirty.value = false;
  subEditorClosingConfirmed.value = true;
  subAgentDialogVisible.value = false;
  await Promise.all([loadSubAgents(), loadAgents()]);
};

const handleDeleteSubAgent = async (row: any) => {
  if (!currentAgent.value?.id) return;
  const confirmed = await popup.confirm('确认删除', `确定删除子Agent "${row.name}" 吗？`);
  if (!confirmed) return;
  try {
    await agentApi.deleteSubAgent(currentAgent.value.id, row.id);
    toast.success('删除成功');
    await loadSubAgents();
  } catch (e: any) {
    toast.error('删除失败: ' + (e?.message || ''));
  }
};

// ==================== 编排配置 ====================
const orchestrationConfig = ref('');
const savingOrchestration = ref(false);
const runningOrchestration = ref(false);
const loadingOrchestration = ref(false);
const orchestrationInput = ref('');
const orchestrationResult = ref<Record<string, unknown> | null>(null);
const orchestrationError = ref('');

const parseOrchestration = () => {
  const config = JSON.parse(orchestrationConfig.value);
  if (!config || !Array.isArray(config.nodes) || !Array.isArray(config.edges)) {
    throw new Error('编排必须包含 nodes 和 edges 数组');
  }
  return config;
};

/** 编排 JSON 实时校验：空值不算错（未填写），非空时语法/结构错误即时提示并禁用保存。 */
const orchestrationJsonError = computed(() => {
  const text = orchestrationConfig.value.trim();
  if (!text) return '';
  try {
    const config = JSON.parse(text);
    if (!config || !Array.isArray(config.nodes) || !Array.isArray(config.edges)) {
      return '编排必须包含 nodes 和 edges 数组';
    }
    return '';
  } catch (error: any) {
    return `JSON 格式错误：${error?.message || '无法解析'}`;
  }
});

const formatOrchestrationConfig = () => {
  if (orchestrationJsonError.value) {
    toast.warning(orchestrationJsonError.value);
    return;
  }
  if (!orchestrationConfig.value.trim()) return;
  try {
    orchestrationConfig.value = JSON.stringify(parseOrchestration(), null, 2);
    toast.success('已格式化编排 JSON');
  } catch (error: any) {
    toast.error(`格式化失败: ${error?.message || ''}`);
  }
};

const loadOrchestration = async () => {
  if (!currentAgent.value?.id) return;
  const agentId = currentAgent.value.id;
  loadingOrchestration.value = true;
  orchestrationResult.value = null;
  orchestrationError.value = '';
  try {
    const res = await agentApi.getOrchestration(agentId);
    if (currentAgent.value?.id !== agentId) return;
    const data = res?.data || res;
    orchestrationConfig.value = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  } catch (e: any) {
    orchestrationError.value = '加载编排失败: ' + (e.message || '请重试');
  } finally {
    if (currentAgent.value?.id === agentId) loadingOrchestration.value = false;
  }
};

const saveOrchestration = async () => {
  if (!currentAgent.value?.id) return;
  if (savingOrchestration.value || runningOrchestration.value || loadingOrchestration.value) return;
  savingOrchestration.value = true;
  try {
    const config = parseOrchestration();
    await agentApi.saveOrchestration(currentAgent.value.id, config);
    orchestrationError.value = '';
    toast.success('编排配置保存成功');
  } catch (e: any) {
    orchestrationError.value = '保存失败: ' + (e.message || '请检查 JSON 后重试');
  } finally {
    savingOrchestration.value = false;
  }
};

const runOrchestration = async () => {
  if (!currentAgent.value?.id) return;
  if (savingOrchestration.value || runningOrchestration.value || loadingOrchestration.value) return;
  if (!orchestrationInput.value.trim()) {
    toast.warning('请输入测试任务');
    return;
  }
  const agentId = currentAgent.value.id;
  const input = orchestrationInput.value;
  runningOrchestration.value = true;
  orchestrationResult.value = null;
  orchestrationError.value = '';
  try {
    await agentApi.saveOrchestration(agentId, parseOrchestration());
    const result = await agentApi.runOrchestration(agentId, { input });
    if (currentAgent.value?.id !== agentId) return;
    orchestrationResult.value = result?.data ?? result;
    toast.success('编排执行完成');
  } catch (e: any) {
    orchestrationError.value = '运行失败: ' + (e.message || '请检查编排与测试输入后重试');
  } finally {
    runningOrchestration.value = false;
  }
};

// ==================== 注册为模型 ====================
const registeredModel = ref<any>(null);
const loadingRegisteredModel = ref(false);
const registeredModelError = ref('');
const registering = ref(false);
const unregistering = ref(false);

const loadRegisteredModel = async () => {
  if (!currentAgent.value?.id) return;
  const agentId = currentAgent.value.id;
  loadingRegisteredModel.value = true;
  registeredModelError.value = '';
  try {
    const res = await boundedAgentRead(agentApi.getRegisteredModel(agentId), '模型注册状态');
    if (currentAgent.value?.id !== agentId) return;
    // 接口恒返回 { registered, modelName, ... }，未注册时 registered=false。
    // 只按 data 真假赋给 registeredModel 会把「未注册」也当成已注册渲染，
    // 这里必须以 registered 位为准。
    const data = unwrapAgentResponse(res) as { registered?: boolean } | null;
    if (!data || typeof data.registered !== 'boolean') throw new Error('模型注册状态响应格式不正确');
    registeredModel.value = data && data.registered === true ? data : null;
  } catch (error: any) {
    if (currentAgent.value?.id === agentId) registeredModelError.value = error?.message || '模型注册状态读取失败';
  } finally {
    if (currentAgent.value?.id === agentId) loadingRegisteredModel.value = false;
  }
};

const handleRegister = async (row: any) => {
  currentAgent.value = row;
  try {
    await agentApi.registerAsModel(row.id);
    toast.success('Agent已注册为模型');
    await loadRegisteredModel();
  } catch (e: any) {
    toast.error('注册失败: ' + (e.message || ''));
  }
};

const registerAsModel = async () => {
  if (!currentAgent.value?.id) return;
  registering.value = true;
  try {
    await agentApi.registerAsModel(currentAgent.value.id);
    toast.success('注册成功');
    await loadRegisteredModel();
  } catch (e: any) {
    toast.error('注册失败: ' + (e.message || ''));
  } finally {
    registering.value = false;
  }
};

const unregisterModel = async () => {
  if (!currentAgent.value?.id) return;
  unregistering.value = true;
  try {
    await agentApi.unregisterModel(currentAgent.value.id);
    toast.success('已取消注册');
    registeredModel.value = null;
  } catch (e: any) {
    toast.error('取消失败: ' + (e.message || ''));
  } finally {
    unregistering.value = false;
  }
};

onMounted(() => {
  loadAgents();
  loadRuntimeSnapshot();
  loadPackages();
  loadMarketSources();
  loadRuntimeProviders();
});
</script>

<style scoped>
/* 页面外壳（留白 / 标题 / 操作区）已收口到 RePage，原来的 .agents-page /
   .page-header / .page-header-actions 一并删除（留着会与 RePage 的留白叠加）。 */

.sub-agents-toolbar {
  display: flex;
  gap: var(--space-2);
}

.orchestration-toolbar {
  display: flex;
  gap: var(--space-2);
}
.agents-table-gap { margin-top: var(--space-3); }
.agents-alert-gap { margin-bottom: var(--space-5); }
.agents-alert-gap-sm { margin-bottom: var(--space-3); }
.agents-editor-gap { margin-top: var(--space-3); }
.agents-register-actions { margin-top: var(--space-5); }
.orchestration-code { font-family: var(--font-family-mono); font-size: var(--font-size-small); }

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: var(--space-6) 0 var(--space-3);
}

.agent-list-toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
  margin-bottom: var(--space-2);
}
.agent-list-search { flex: 1 1 240px; min-width: 180px; }
.agent-list-result { margin: 0 0 var(--space-2); color: var(--text-tertiary); font-size: var(--font-size-caption); }

.section-header h3 {
  margin: 0;
  font-size: var(--font-size-body);
  font-weight: 600;
  color: var(--text-primary);
}

.install-toolbar {
  display: flex;
  gap: var(--space-2);
  align-items: center;
  flex-wrap: wrap;
}

.install-hint {
  margin-top: var(--space-2);
  font-size: var(--font-size-small);
  color: var(--sev-p3-text);
}

.agent-type-hint {
  margin-top: var(--space-1);
  font-size: var(--font-size-caption);
  line-height: 1.5;
  color: var(--text-tertiary);
}

/* 运行状态列：名称 + 能力计数；顶部圆点区分「运行中 / 未启动 / 已停用 / 未知」。 */
.agent-runtime {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  cursor: default;
}

.agent-runtime__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--pulse-offline);
  flex: 0 0 auto;
}

.agent-runtime--running .agent-runtime__dot {
  background: var(--pulse-online);
}

.agent-runtime--running .agent-runtime__name {
  color: var(--sev-p3-text);
}

.agent-runtime--idle .agent-runtime__name,
.agent-runtime--disabled .agent-runtime__name {
  color: var(--text-disabled);
}

.agent-runtime__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
}

.agent-runtime.is-inherit .agent-runtime__name {
  color: var(--text-secondary);
}

.agent-registered-none {
  color: var(--text-disabled);
  font-size: var(--font-size-caption);
}

.agent-cell-none {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.agent-cell-text {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: bottom;
}

.agent-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-7) var(--space-4);
  text-align: center;
}

.agent-empty__title {
  margin: 0;
  font-weight: 600;
  color: var(--text-primary);
}

.agent-empty__desc {
  margin: 0;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

.agent-runtime-tip {
  max-width: 320px;
  white-space: pre-line;
  line-height: 1.6;
}

.agent-runtime__count--none {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.orch-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-4);
}

.orch-section__head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.orch-section__title {
  margin: 0;
  font-size: var(--font-size-small);
  font-weight: 600;
  color: var(--text-primary);
}

.orch-section__error {
  color: var(--status-error);
  font-size: var(--font-size-caption);
  overflow-wrap: anywhere;
}

.orch-section__ok {
  color: var(--sev-p3-text);
  font-size: var(--font-size-caption);
}

.orchestration-code.is-invalid :deep(textarea) {
  outline: 2px solid var(--status-error);
  outline-offset: -2px;
}

.orchestration-result {
  max-height: 280px;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text-primary);
  background: var(--bg-fill);
  border-radius: var(--radius-md);
}
</style>
