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

    <!-- Agent列表：裸 el-table → ReTable（默认引擎已是 vxe；原表带 border 走
         ReTable 默认省略；页面无分页 → :pagination="false"；toolbar 关闭；无 height → minHeight 抑制）。 -->
    <ReTable
      :data="agentRows"
      :columns="agentColumns"
      :loading="loading"
      :layout-table="{ minHeight: 0 }"
      style="width: 100%"
      :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
      empty-text="暂无Agent，点击右上角「新增Agent」创建"
    >
      <template #col-id="{ row }">
        <span :title="row.id" class="agent-id">{{ row.id?.slice(0, 8) }}</span>
      </template>
      <template #col-runtime="{ row }">
        <el-tooltip v-if="row.runtimeDetail" placement="top" :show-after="150">
          <template #content>
            <div class="agent-runtime-tip">{{ row.runtimeDetail }}</div>
          </template>
          <div class="agent-runtime" :class="{ 'is-inherit': !row.runtimeProvider }">
            <span class="agent-runtime__name">{{ row.runtimeLabel }}</span>
            <span v-if="row.runtimeFeatures" class="agent-runtime__count">{{ row.runtimeFeatures }}</span>
          </div>
        </el-tooltip>
        <div v-else class="agent-runtime" :class="{ 'is-inherit': !row.runtimeProvider }">
          <span class="agent-runtime__name">{{ row.runtimeLabel }}</span>
          <span v-if="row.runtimeFeatures" class="agent-runtime__count">{{ row.runtimeFeatures }}</span>
        </div>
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
          <ReButton layout="square" type="primary" :icon="Share" tip="工作流配置" @click="handleConfig(row)" />
          <ReButton layout="square" type="success" :icon="Promotion" tip="注册为模型" @click="handleRegister(row)" />
          <ReButton layout="square" type="warning" :icon="Edit" tip="编辑" @click="handleEdit(row)" />
          <ReButton layout="square" type="danger" :icon="Delete" tip="删除" @click="handleDelete(row)" />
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
    <ReTable
      :data="packageList"
      :columns="packageColumns"
      :loading="loadingPackages"
      :layout-table="{ minHeight: 0 }"
      style="width: 100%"
      :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
      empty-text="暂无已安装的智能体包，点击右上角「安装智能体」导入"
    >
      <template #col-source="{ row }">
        <ReTag :type="row.source === 'builtin' ? 'info' : 'success'">{{ row.source }}</ReTag>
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
        <el-switch
          :model-value="row.enabled"
          :disabled="row.source === 'builtin'"
          :title="row.source === 'builtin' ? '内置智能体不支持启停' : ''"
          @change="(v: any) => handleTogglePackage(row, v)"
        />
      </template>
      <template #col-actions="{ row }">
        <div class="row-actions">
          <ReButton layout="square" type="danger" :icon="Delete" tip="卸载" @click="handleUninstallPackage(row)" />
        </div>
      </template>
    </ReTable>

    <!-- 新增/编辑弹窗 -->
    <ReDialog v-model="editDialogVisible" :title="editingId ? '编辑Agent' : '新增Agent'" width="600px">
      <el-form :model="editForm" label-width="120px">
        <ReFormItem label="Agent名称">
          <el-input v-model="editForm.name" placeholder="请输入Agent名称" />
        </ReFormItem>
        <ReFormItem label="描述">
          <el-input v-model="editForm.description" type="textarea" :rows="2" />
        </ReFormItem>
        <ReFormItem label="绑定模型">
          <el-select :model-value="modelKey(editForm)" filterable clearable :loading="loadingModels"
            placeholder="选择渠道与模型" style="width: 100%" @update:model-value="(value: string) => selectModel(editForm, value)">
            <ReOption v-for="option in modelOptions" :key="option.key" :label="option.label" :value="option.key" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="Agent类型">
          <el-select :model-value="editForm.type" disabled style="width: 100%">
            <ReOption label="主Agent" value="master" />
            <ReOption label="子Agent" value="sub" />
          </el-select>
          <div class="agent-type-hint">类型由层级（parent_id）决定，新增即主Agent；子Agent 请在工作流配置的「子Agent管理」中维护</div>
        </ReFormItem>
        <ReFormItem label="系统提示词">
          <el-input v-model="editForm.systemPrompt" type="textarea" :rows="3" />
        </ReFormItem>
        <ReFormItem label="启用">
          <el-switch v-model="editForm.enabled" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="editDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="saveAgent" :loading="saving">保存</ReButton>
      </template>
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
          <ReTable
            :data="subAgentList"
            :columns="subAgentColumns"
            :loading="loadingSubAgents"
            :layout-table="{ minHeight: 0 }"
            style="width: 100%; margin-top: 10px"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
            empty-text="暂无子Agent，点击「添加子Agent」创建"
          >
            <template #col-actions="{ row }">
              <div class="row-actions">
                <ReButton layout="square" type="warning" :icon="Edit" tip="编辑" @click="handleEditSubAgent(row)" />
                <ReButton layout="square" type="danger" :icon="Delete" tip="删除" @click="handleDeleteSubAgent(row)" />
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
            style="margin-bottom: 16px"
          />
          <div class="orchestration-toolbar">
            <ReButton type="primary" @click="saveOrchestration" :loading="savingOrchestration">保存编排</ReButton>
            <ReButton type="success" @click="runOrchestration" :loading="runningOrchestration">运行测试</ReButton>
            <ReButton @click="loadOrchestration" :loading="loadingOrchestration">重新加载</ReButton>
          </div>
          <div style="margin-top: 10px">
            <el-input v-model="orchestrationInput" aria-label="编排测试输入" placeholder="输入本次测试任务" />
            <el-input
              v-model="orchestrationConfig"
              type="textarea"
              :rows="18"
              placeholder='{"nodes":[{"id":"Agent标识"}],"edges":[]}'
              style="font-family: monospace; font-size: 12px"
            />
          </div>
          <ReAlert v-if="orchestrationResult" title="本次编排执行结果" type="success" :closable="false" />
          <pre v-if="orchestrationResult" class="orchestration-result">{{ JSON.stringify(orchestrationResult, null, 2) }}</pre>
        </el-tab-pane>

        <!-- 注册为模型 -->
        <el-tab-pane label="注册为模型" name="register">
          <ReAlert
            title="将Agent注册为模型后，可在模型管理中选择该Agent作为模型提供服务"
            type="info"
            :closable="false"
            style="margin-bottom: 16px"
          />
          <ReDescriptions :column="1" border v-if="registeredModel">
            <ReDescriptionsItem label="模型名称">{{ registeredModel.modelName || '-' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="模型编码">{{ registeredModel.modelCode || '-' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="提供商">{{ registeredModel.provider || 'agent' }}</ReDescriptionsItem>
            <ReDescriptionsItem label="状态">
              <ReTag type="success" >已注册</ReTag>
            </ReDescriptionsItem>
          </ReDescriptions>
          <ReEmpty v-else description="尚未注册为模型" />
          <div style="margin-top: 20px">
            <ReButton v-if="!registeredModel" type="primary" @click="registerAsModel" :loading="registering">注册为模型</ReButton>
            <ReButton v-else type="danger" @click="unregisterModel" :loading="unregistering">取消注册</ReButton>
          </div>
        </el-tab-pane>
      </el-tabs>
    </ReDialog>

    <!-- 子Agent编辑弹窗 -->
    <ReDialog v-model="subAgentDialogVisible" :title="editingSubId ? '编辑子Agent' : '添加子Agent'" width="500px">
      <el-form :model="subAgentForm" label-width="100px">
        <ReFormItem label="子Agent名称">
          <el-input v-model="subAgentForm.name" placeholder="请输入子Agent名称" />
        </ReFormItem>
        <ReFormItem label="绑定模型">
          <el-select :model-value="modelKey(subAgentForm)" filterable clearable :loading="loadingModels"
            placeholder="选择渠道与模型" style="width: 100%" @update:model-value="(value: string) => selectModel(subAgentForm, value)">
            <ReOption v-for="option in modelOptions" :key="option.key" :label="option.label" :value="option.key" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="角色">
          <el-input v-model="subAgentForm.role" placeholder="如：分析、总结、翻译" />
        </ReFormItem>
        <ReFormItem label="执行顺序">
          <ReNumberInput v-model="subAgentForm.order" :min="1" :max="100" />
        </ReFormItem>
        <ReFormItem label="系统提示词">
          <el-input v-model="subAgentForm.systemPrompt" type="textarea" :rows="3" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="subAgentDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="saveSubAgent" :loading="savingSubAgent">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 安装智能体 -->
    <ReDialog v-model="installDialogVisible" title="安装智能体" width="720px" top="6vh">
      <el-tabs v-model="installTab">
        <!-- 市场 -->
        <el-tab-pane label="市场" name="market">
          <div class="install-toolbar">
            <el-select v-model="marketSource" placeholder="来源" style="width: 160px" clearable>
              <ReOption v-for="s in marketSourceList" :key="s.source" :label="s.display_name || s.source" :value="s.source" />
            </el-select>
            <el-input v-model="marketKeyword" placeholder="关键词，可空" style="width: 220px" clearable @keyup.enter="handleMarketSearch" />
            <ReButton type="primary" @click="handleMarketSearch" :loading="searchingMarket">搜索</ReButton>
          </div>
          <!-- 市场表：裸 el-table → ReTable（border 走默认；对话框内无分页） -->
          <ReTable
            :data="marketItems"
            :columns="marketColumns"
            :loading="searchingMarket"
            :layout-table="{ minHeight: 0 }"
            style="width: 100%; margin-top: 10px"
            :config="{ selection: { enable: false }, pagination: { enable: false }, toolbar: { enable: false } }"
            empty-text="未匹配到市场智能体，可调整关键词后重试"
          >
            <template #col-actions="{ row }">
              <div class="row-actions">
                <ReButton layout="square" type="primary" :icon="Download" tip="安装"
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
            style="margin-bottom: 12px"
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
import { Plus, Refresh, Download, Edit, Delete, Share, Promotion } from '@element-plus/icons-vue';
import ReTable from '@repo/ui/re-table';
import type { ReTableColumn } from '@repo/ui/re-table';
import { adminApi } from '@/framework/context';
import { agentApi } from '@/services/javaApi';
import ReDialog from '@repo/ui/re-dialog';
import ReNumberInput from '@/components/ui/ReNumberInput.vue';
import RePage from '@/components/ui/RePage.vue';
import ReButton from '@repo/ui/re-button';
import { ReFormItem, ReOption, ReAlert, ReDescriptions, ReDescriptionsItem, ReDivider } from '@repo/ui/re-kit';
import ReTag from '@repo/ui/re-tag';
import ReEmpty from '@repo/ui/re-empty';
import { runtimeFeatureLabel } from '../setting/agentSettings.config';
import type { RuntimeProvider } from '../setting/agentSettings.config';

// 反馈统一入口：toast 走 usePopup（内部已适配 @repo/core 的 (文案, options) 签名）
const popup = usePopup();
const { toast } = popup;

// ==================== 四张表的列配置（原模板里的 el-table-column 收敛为数组） ====================
/** Agent 列表：类型 / 状态 / 操作原本无 prop 或带默认插槽 → slot。 */
const agentColumns: ReTableColumn[] = [
  { prop: 'id', label: 'ID', width: 100, slot: 'id' },
  { prop: 'name', label: 'Agent名称', minWidth: 150 },
  { prop: 'description', label: '描述', minWidth: 200, showOverflowTooltip: true },
  { prop: 'runtime', label: '运行引擎', width: 170, slot: 'runtime' },
  { prop: 'model', label: '绑定模型', minWidth: 120 },
  { prop: 'type', label: '类型', width: 100, slot: 'type' },
  { prop: 'status', label: '状态', width: 80, slot: 'status' },
  { prop: 'actions', label: '操作', width: 200, fixed: 'right', slot: 'actions' },
];

/** 智能体包列表：来源 / 已落库 / 启用 / 操作 → slot（后三列原为无 prop 的模板列）。 */
const packageColumns: ReTableColumn[] = [
  { prop: 'name', label: '包名', minWidth: 140 },
  { prop: 'description', label: '描述', minWidth: 200, showOverflowTooltip: true },
  { prop: 'model', label: '绑定模型', minWidth: 120 },
  { prop: 'source', label: '来源', width: 90, slot: 'source' },
  { prop: 'sub_agents', label: '子智能体', width: 90, align: 'center' },
  { prop: 'installed', label: '已落库', width: 80, align: 'center', slot: 'installed' },
  { prop: 'enabled', label: '启用', width: 80, align: 'center', slot: 'enabled' },
  { prop: 'actions', label: '操作', width: 100, fixed: 'right', slot: 'actions' },
];

/** 子 Agent 表（工作流配置弹窗）。 */
const subAgentColumns: ReTableColumn[] = [
  { prop: 'id', label: 'ID', width: 120, showOverflowTooltip: true },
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

/**
 * Agent 引擎目录（含每个引擎支持的能力位）。
 *
 * <p>后端 `/api/agents/runtime/providers` 是能力位的唯一来源；列表页只做展示，
 * 不在前端推断「某引擎支持什么」。取不到时引擎列退化为配置值，不伪造能力。</p>
 */
const runtimeProviders = ref<RuntimeProvider[]>([]);

const runtimeById = computed(() => {
  const map = new Map<string, RuntimeProvider>();
  for (const provider of runtimeProviders.value) {
    map.set(provider.id.toLowerCase(), provider);
  }
  return map;
});

const loadRuntimeProviders = async () => {
  try {
    const res: any = await agentApi.runtimeProviders();
    runtimeProviders.value = Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : [];
  } catch {
    // 目录读不到不阻断列表：引擎列仍显示配置值，只是没有能力位明细。
    runtimeProviders.value = [];
  }
};

/**
 * 解析一条 Agent 的引擎展示信息。
 *
 * <p>`runtime_provider` 为空表示「继承平台选择」，显示继承而不是某个具体引擎；
 * 显式指定但目录里不存在（未安装/已下线）时显示「未注册」，提示配置可能失效。</p>
 *
 * @param agent 归一化后的 Agent
 * @return 展示文案、能力计数与悬浮明细
 */
const resolveRuntime = (agent: any) => {
  const selected = String(agent.runtimeProvider || '').trim();
  if (!selected) {
    return { runtimeLabel: '继承平台', runtimeFeatures: '', runtimeDetail: '' };
  }
  const provider = runtimeById.value.get(selected.toLowerCase());
  if (!provider) {
    return {
      runtimeLabel: selected,
      runtimeFeatures: '',
      runtimeDetail: `引擎 ${selected} 未注册（可能未安装或已下线）`,
    };
  }
  const features = provider.features || [];
  const detail = [
    `${provider.name}（${provider.id}）`,
    provider.available ? '可用' : `不可用${provider.reason ? `：${provider.reason}` : ''}`,
    features.length ? features.map(runtimeFeatureLabel).join(' · ') : '未声明能力',
  ].join('\n');
  return {
    runtimeLabel: provider.name,
    runtimeFeatures: features.length ? `${features.length} 项能力` : '未声明能力',
    runtimeDetail: detail,
  };
};

/**
 * 后端 /api/agents/managed 出参是下划线蛇形（agent_id/parent_id/...），
 * 列表与表单用的是驼峰。这里统一归一化，避免字段名不一致导致「建了看不到」。
 */
const normalizeAgent = (a: any) => ({
  id: a.agent_id ?? a.id,
  agentId: a.agent_id ?? a.id,
  parentId: a.parent_id ?? null,
  name: a.name,
  description: a.description,
  model: a.model,
  providerId: a.provider_id,
  // 引擎来自 strategy.runtime_provider（与表单 normalizeForm 同口径）。
  runtimeProvider: String((a.strategy || {}).runtime_provider || ''),
  // 有 parent_id 即为子 Agent（后端以层级而非类型字段区分）
  type: a.parent_id ? 'sub' : 'master',
  role: a.role,
  instruction: a.instruction,
  systemPrompt: a.system_prompt || a.instruction || '',
  mcpIds: a.mcp_ids || [],
  skillIds: a.skill_ids || [],
  strategy: a.strategy || {},
  enabled: a.enabled !== false,
  sortOrder: a.sort_order,
  subAgents: a.sub_agents || [],
});

// 引擎展示由派生计算得出：引擎目录晚于列表到达时会自动刷新，不会瞬时误判「未注册」。
const agentRows = computed(() =>
  agentList.value.map((agent) => ({ ...agent, ...resolveRuntime(agent) })),
);

/** 表单 → 后端请求体（后端只认蛇形键） */
const toAgentPayload = (f: any) => ({
  name: f.name,
  description: f.description,
  model: f.model,
  provider_id: f.providerId,
  instruction: f.instruction,
  system_prompt: f.systemPrompt,
  mcp_ids: f.mcpIds,
  skill_ids: f.skillIds,
  strategy: f.strategy,
  enabled: f.enabled,
});

const loadAgents = async () => {
  loading.value = true;
  try {
    const res = await agentApi.list();
    const raw = res?.data || res || [];
    agentList.value = (Array.isArray(raw) ? raw : []).map(normalizeAgent);
  } catch (e) {
    agentList.value = [];
  } finally {
    loading.value = false;
  }
};

// ==================== 智能体安装包 ====================
const packageList = ref<any[]>([]);
const loadingPackages = ref(false);

const loadPackages = async () => {
  loadingPackages.value = true;
  try {
    const res = await agentApi.packages();
    const raw = res?.data || res || [];
    packageList.value = Array.isArray(raw) ? raw : [];
  } catch (e) {
    packageList.value = [];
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

// ==================== 绑定模型候选（新增/编辑、子Agent 弹窗共用） ====================
/** 后端供给目录中的渠道和模型联合标识，同名模型保留各自渠道。 */
const modelOptions = ref<Array<{ key: string; label: string; providerId: string; model: string }>>([]);
const loadingModels = ref(false);
const modelKey = (form: { providerId?: string; model: string }) =>
  form.providerId && form.model ? JSON.stringify([form.providerId, form.model]) : undefined;
const selectModel = (form: { providerId?: string; model: string }, value: string | undefined) => {
  const option = modelOptions.value.find((item) => item.key === value);
  form.providerId = option?.providerId ?? '';
  form.model = option?.model ?? '';
};

const loadModelOptions = async () => {
  loadingModels.value = true;
  try {
    const body: any = await adminApi.get('/api/providers?enabled_only=1');
    const providers = Array.isArray(body) ? body : body?.data || [];
    const options: typeof modelOptions.value = [];
    for (const p of providers) {
      if (!Array.isArray(p?.models)) continue;
      for (const m of p.models) {
        if (!m?.model || !p.provider_id) continue;
        const providerId = String(p.provider_id);
        const model = String(m.model);
        options.push({ key: JSON.stringify([providerId, model]), providerId, model,
          label: `${p.name || providerId} / ${model}` });
      }
    }
    modelOptions.value = options.sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    modelOptions.value = [];
    toast.error('模型目录加载失败，请稍后重试');
  } finally {
    loadingModels.value = false;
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
const saving = ref(false);
const editForm = ref({
  name: '',
  description: '',
  model: '',
  providerId: '',
  type: 'master',
  systemPrompt: '',
  enabled: true,
});

const handleAdd = () => {
  editingId.value = null;
  editForm.value = { name: '', description: '', model: '', providerId: '', type: 'master', systemPrompt: '', enabled: true };
  void loadModelOptions();
  editDialogVisible.value = true;
};

const handleEdit = (row: any) => {
  editingId.value = row.id;
  editForm.value = { ...row };
  void loadModelOptions();
  editDialogVisible.value = true;
};

const saveAgent = async () => {
  if (!editForm.value.name) {
    toast.warning('请输入Agent名称');
    return;
  }
  saving.value = true;
  try {
    const payload = toAgentPayload(editForm.value);
    if (editingId.value) {
      await agentApi.update(editingId.value, payload);
      toast.success('更新成功');
    } else {
      await agentApi.create(payload);
      toast.success('创建成功');
    }
    editDialogVisible.value = false;
    await loadAgents();
  } catch (e: any) {
    toast.error('保存失败: ' + (e.message || ''));
  } finally {
    saving.value = false;
  }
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
  configTab.value = 'sub-agents';
  configDialogVisible.value = true;
  loadSubAgents();
  loadOrchestration();
  loadRegisteredModel();
};

// ==================== 子Agent管理 ====================
const subAgentList = ref<any[]>([]);
const loadingSubAgents = ref(false);
const subAgentDialogVisible = ref(false);
const editingSubId = ref<string | null>(null);
const savingSubAgent = ref(false);
const subAgentForm = ref({
  name: '',
  model: '',
  providerId: '',
  role: '',
  order: 1,
  systemPrompt: '',
});

/** 后端 Agent 响应使用 snake_case；表格与表单使用稳定的 camelCase 视图模型。 */
const normalizeSubAgent = (agent: any) => ({
  ...agent,
  id: agent.agent_id ?? agent.id,
  order: agent.sort_order ?? agent.order ?? 0,
  systemPrompt: agent.system_prompt ?? agent.systemPrompt ?? agent.instruction ?? '',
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
    toast.error('加载子Agent失败: ' + (e?.message || ''));
  } finally {
    if (currentAgent.value?.id === agentId) loadingSubAgents.value = false;
  }
};

const handleAddSubAgent = () => {
  editingSubId.value = null;
  subAgentForm.value = {
    name: '',
    model: '',
    providerId: '',
    role: '',
    order: subAgentList.value.length + 1,
    systemPrompt: '',
  };
  subAgentDialogVisible.value = true;
  void loadModelOptions();
};

const handleEditSubAgent = (row: any) => {
  editingSubId.value = row.id;
  subAgentForm.value = {
    name: row.name || '',
    model: row.model || '',
    providerId: row.provider_id || row.providerId || '',
    role: row.role || '',
    order: row.order ?? 0,
    systemPrompt: row.systemPrompt || '',
  };
  subAgentDialogVisible.value = true;
  void loadModelOptions();
};

const toSubAgentPayload = () => ({
  name: subAgentForm.value.name,
  model: subAgentForm.value.model,
  provider_id: subAgentForm.value.providerId,
  role: subAgentForm.value.role,
  sort_order: Number(subAgentForm.value.order),
  system_prompt: subAgentForm.value.systemPrompt,
});

const saveSubAgent = async () => {
  if (!currentAgent.value?.id || !subAgentForm.value.name) {
    toast.warning('请输入子Agent名称');
    return;
  }
  savingSubAgent.value = true;
  try {
    const payload = toSubAgentPayload();
    if (editingSubId.value) {
      await agentApi.updateSubAgent(currentAgent.value.id, editingSubId.value, payload);
      toast.success('子Agent更新成功');
    } else {
      await agentApi.addSubAgent(currentAgent.value.id, payload);
      toast.success('子Agent添加成功');
    }
    subAgentDialogVisible.value = false;
    await loadSubAgents();
  } catch (e: any) {
    toast.error('保存失败: ' + (e.message || ''));
  } finally {
    savingSubAgent.value = false;
  }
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

const parseOrchestration = () => {
  const config = JSON.parse(orchestrationConfig.value);
  if (!config || !Array.isArray(config.nodes) || !Array.isArray(config.edges)) {
    throw new Error('编排必须包含 nodes 和 edges 数组');
  }
  return config;
};

const loadOrchestration = async () => {
  if (!currentAgent.value?.id) return;
  const agentId = currentAgent.value.id;
  loadingOrchestration.value = true;
  orchestrationResult.value = null;
  try {
    const res = await agentApi.getOrchestration(agentId);
    if (currentAgent.value?.id !== agentId) return;
    const data = res?.data || res;
    orchestrationConfig.value = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
  } catch (e: any) {
    toast.error('加载编排失败: ' + (e.message || ''));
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
    toast.success('编排配置保存成功');
  } catch (e: any) {
    toast.error('保存失败: ' + (e.message || ''));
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
  runningOrchestration.value = true;
  orchestrationResult.value = null;
  try {
    await agentApi.saveOrchestration(currentAgent.value.id, parseOrchestration());
    const result = await agentApi.runOrchestration(currentAgent.value.id, { input: orchestrationInput.value });
    orchestrationResult.value = result?.data ?? result;
    toast.success('编排执行完成');
  } catch (e: any) {
    toast.error('运行失败: ' + (e.message || ''));
  } finally {
    runningOrchestration.value = false;
  }
};

// ==================== 注册为模型 ====================
const registeredModel = ref<any>(null);
const registering = ref(false);
const unregistering = ref(false);

const loadRegisteredModel = async () => {
  if (!currentAgent.value?.id) return;
  const agentId = currentAgent.value.id;
  try {
    const res = await agentApi.getRegisteredModel(agentId);
    if (currentAgent.value?.id !== agentId) return;
    // 接口恒返回 { registered, modelName, ... }，未注册时 registered=false。
    // 只按 data 真假赋给 registeredModel 会把「未注册」也当成已注册渲染，
    // 这里必须以 registered 位为准。
    const data = res?.data ?? res ?? null;
    registeredModel.value = data && data.registered === true ? data : null;
  } catch (e) {
    if (currentAgent.value?.id === agentId) registeredModel.value = null;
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
  loadPackages();
  loadMarketSources();
  loadModelOptions();
  loadRuntimeProviders();
});
</script>

<style scoped>
/* 页面外壳（留白 / 标题 / 操作区）已收口到 RePage，原来的 .agents-page /
   .page-header / .page-header-actions 一并删除（留着会与 RePage 的留白叠加）。 */

.sub-agents-toolbar {
  display: flex;
  gap: 10px;
}

.orchestration-toolbar {
  display: flex;
  gap: 10px;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 24px 0 10px;
}

.section-header h3 {
  margin: 0;
  font-size: 15px;
}

.install-toolbar {
  display: flex;
  gap: 10px;
  align-items: center;
}

.install-hint {
  margin-top: 10px;
  font-size: 13px;
  color: var(--el-color-success);
}

.agent-type-hint {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

.agent-id {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* 运行引擎列：名称 + 能力计数；继承/未注册用弱化色区分「非显式选择」。 */
.agent-runtime {
  display: flex;
  flex-direction: column;
  gap: 2px;
  cursor: default;
}

.agent-runtime__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text-primary);
}

.agent-runtime__count {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

.agent-runtime.is-inherit .agent-runtime__name {
  color: var(--text-secondary);
}

.agent-runtime-tip {
  max-width: 320px;
  white-space: pre-line;
  line-height: 1.6;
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
