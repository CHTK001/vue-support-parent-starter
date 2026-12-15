<template>
  <RePage data-page="app-keys" title="AppKey管理">
    <template #actions>
      <el-input
        v-model="searchKeyword"
        placeholder="搜索AppKey名称"
        clearable
        @keyup.enter="loadData"
        @clear="loadData"
      >
        <template #prefix><el-icon><Search /></el-icon></template>
      </el-input>
      <el-select v-model="statusFilter" aria-label="按状态筛选" style="width: 136px" @change="currentPage = 1">
        <ReOption label="全部状态" value="all" />
        <ReOption label="启用" value="enabled" />
        <ReOption label="停用" value="disabled" />
        <ReOption label="即将到期" value="soon" />
        <ReOption label="已到期" value="expired" />
      </el-select>
      <ReButton type="primary" @click="openCreateDialog">
        <el-icon><Plus /></el-icon> 新增AppKey
      </ReButton>
      <ReButton @click="loadData"><el-icon><Refresh /></el-icon> 刷新</ReButton>
      <ReButton v-if="selectedItems.length > 0" type="danger" plain :loading="batchDeleting"
        @click="batchDeleteItems">
        <el-icon><Delete /></el-icon> 批量删除({{ selectedItems.length }})
      </ReButton>
    </template>

    <div class="panel-card">
    <!-- 运行时读数（进程内，不持久化）：并发 / 实时 Token / 充值后余额增量都在下方表格里；
         这里只放「按提供商累计 Token」与读数状态，凭它知道数字是否还在跳 -->
    <div class="appkey-runtime-bar" role="status">
      <span v-if="runtimeError" class="appkey-runtime-bar__error" :title="runtimeError">
        实时读数：{{ runtimeError }}（显示上次读数）
      </span>
      <span v-else class="appkey-runtime-bar__hint">
        实时读数来自本进程内存，刷新后以台账为准
      </span>
      <div v-if="providerTokenRows.length" class="appkey-runtime-bar__providers">
        <span v-for="p in providerTokenRows" :key="p.provider" class="appkey-runtime-bar__chip"
          :title="`本进程累计 ${p.tokens.toLocaleString()} Token`">
          {{ p.provider }} · {{ formatTokens(p.tokens) }}
        </span>
      </div>
    </div>
    <!-- 表格统一 ReTable：默认引擎已是 vxe（不再显式写）。
         分页改用 ReTable 自带的 RePagination —— 此前是 :pagination="false" + 页面自写
         el-pagination；现在受控传 page/page-size/total，组件发 update:page 后本页去取数。
         原表没有 border → :settings="{ border: false }"；v-loading → :loading。 -->
    <ReTable
      :data="filteredData"
      :columns="appKeyColumns"
      :loading="loading"
      :pagination="true"
      :total="filteredData.length"
      :page="currentPage"
      :page-size="pageSize"
      :page-sizes="[10, 20, 50]"
      :toolbar="false"
      :layout-table="{ minHeight: 0 }"
      :settings="{ border: false }"
      :show-selection="true"
      stripe
      class="flat-table"
      style="width: 100%"
      @update:page="onPageChange"
      @selection-change="onSelectionChange"
    >
      <!-- 字段口径与后端 AiAppKeyDTO 一致：name / key / providerName / enabled / createdAt。
           此前用的是 appName / appKey / status / createTime，后端不认这 4 个名字，
           导致列表整列空白、编辑保存把名称写空。 -->
      <template #col-key="{ row }">
        <span class="key-text" :title="row.providerName || row.provider || ''">{{ shortKeyOf(row.key) }}</span>
        <ReButton link type="primary" @click="copyKey(row.key)">复制</ReButton>
      </template>
      <template #col-provider="{ row }">
        <span>{{ row.providerName || row.provider || '-' }}</span>
      </template>
      <template #col-enabled="{ row }">
        <!-- 启停走 PUT /v2/app-keys/{id}/toggle（后端只改状态列），不再要求进编辑弹窗 -->
        <el-switch
          :model-value="!!row.enabled"
          :loading="!!row.__toggling"
          @change="(val: any) => toggleEnabled(row, val)"
        />
      </template>
      <template #col-overdraft="{ row }">
        <ReTag :type="row.overdraftEnabled ? 'warning' : 'info'" size="small">
          {{ row.overdraftEnabled ? '开放' : '关闭' }}
        </ReTag>
      </template>
      <template #col-balance="{ row }">
        <span class="balance-text">{{ formatBalance(liveBalanceOf(row.key, row.balance)) }}</span>
        <span v-if="costDeltaOf(row.key) > 0" class="live-delta is-down"
          :title="`本次页面会话已消耗 ${costDeltaOf(row.key).toFixed(4)} 元（实时估算，刷新后以台账为准）`">
          −{{ formatBalance(costDeltaOf(row.key)) }}
        </span>
      </template>
      <template #col-concurrency="{ row }">
        <ReTag v-if="activeOf(row.key) > 0" type="success" size="small">
          并发 {{ activeOf(row.key) }}
        </ReTag>
        <span v-else class="live-idle">空闲</span>
      </template>
      <template #col-totalTokens="{ row }">
        <span class="live-tokens">{{ formatTokens(liveTokensOf(row.key, row.totalTokens)) }}</span>
        <span v-if="tokenDeltaOf(row.key) > 0" class="live-delta is-up"
          :title="`本次页面会话 +${tokenDeltaOf(row.key).toLocaleString()} Token（实时估算，刷新后以台账为准）`">
          +{{ formatTokens(tokenDeltaOf(row.key)) }}
        </span>
      </template>
      <!-- 操作列统一 ReButton square（纯图标 + tooltip），与知识库等页面一致 -->
      <template #col-actions="{ row }">
        <div class="row-actions">
          <ReButton layout="square" type="primary" :icon="Edit" tip="编辑" @click="openEditDialog(row)" />
          <ReButton layout="square" type="primary" :icon="Money" tip="充值" @click="openRechargeDialog(row)" />
          <ReButton layout="square" type="info" :icon="RefreshRight" tip="账单" @click="openLogsDialog(row)" />
          <ReButton layout="square" type="danger" :icon="Delete" tip="删除" @click="deleteItem(row)" />
        </div>
      </template>
    </ReTable>
    </div>

    <ReDialog v-model="dialogVisible" :title="isEdit ? '编辑AppKey' : '新增AppKey'" width="500px" append-to-body>
      <el-form :model="form" :rules="rules" ref="formRef" label-width="100px">
        <ReFormItem label="应用名称" prop="name">
          <el-input v-model="form.name" placeholder="请输入应用名称" />
        </ReFormItem>
        <ReFormItem label="AppKey" prop="key">
          <el-input v-model="form.key" :placeholder="isEdit ? '留空则不修改密钥' : '留空由服务端签发'" show-password />
        </ReFormItem>
        <ReFormItem label="提供商" prop="provider">
          <el-select v-model="form.provider" :loading="providersLoading" placeholder="请选择提供商" style="width: 100%">
            <ReOption v-for="p in providerOptions" :key="p.value" :label="p.label" :value="p.value" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="所属分组">
          <el-select
            v-model="form.groupId"
            clearable
            filterable
            :loading="groupsLoading"
            placeholder="选择分组（留空＝未分组）"
            style="width: 100%"
          >
            <ReOption v-for="g in groupOptions" :key="g.id" :label="g.name" :value="g.id" />
          </el-select>
          <span class="svc-form__hint">可用模型 = 分组清单 ∩ 本 Key 的限定模型</span>
        </ReFormItem>
        <ReFormItem label="限定模型">
          <el-select
            v-model="form.models"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :loading="modelsLoading"
            placeholder="留空＝随分组"
            style="width: 100%"
          >
            <el-option-group v-for="g in modelGroups" :key="g.key" :label="g.label">
              <ReOption v-for="code in g.models" :key="code" :label="code" :value="code" />
            </el-option-group>
          </el-select>
        </ReFormItem>
        <ReFormItem label="配额方式">
          <div class="appkey-seg" role="group" aria-label="配额方式">
            <button
              v-for="q in QUOTAS"
              :key="q.v"
              type="button"
              class="appkey-seg__btn"
              :class="{ 'is-active': form.quotaType === q.v }"
              :aria-pressed="form.quotaType === q.v"
              @click="form.quotaType = q.v"
            >{{ q.t }}</button>
          </div>
        </ReFormItem>
        <ReFormItem v-if="form.quotaType === 'time'" label="到期时间" required>
          <el-date-picker
            v-model="form.expireTime"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            placeholder="选择到期时间"
            style="width: 100%"
          />
        </ReFormItem>
        <ReFormItem v-if="form.quotaType === 'count'" label="可用次数" required>
          <el-input-number v-model="form.maxUse" :min="1" :step="100" style="width: 100%" />
          <span class="svc-form__hint">累计调用（含失败）用尽即失效</span>
        </ReFormItem>
        <ReFormItem v-if="form.quotaType === 'balance'" label="Token 总量" required>
          <el-input-number v-model="form.maxTokens" :min="1" :step="100000" style="width: 100%" />
          <span class="svc-form__hint">余额 = 总量 − 已耗 Token，用尽即失效</span>
        </ReFormItem>
        <ReFormItem label="IP 白名单">
          <el-input
            v-model="form.ipWhitelist"
            clearable
            placeholder="留空 = 不限制；多个用英文逗号分隔"
          />
          <span class="svc-form__hint">取不到客户端 IP 时不判定，避免误挡代理后的请求</span>
        </ReFormItem>
        <ReFormItem label="允许透支">
          <el-switch v-model="form.overdraftEnabled" />
          <span class="svc-form__hint">关闭时余额为负会被 402 拦下；开启后余额可继续走负</span>
        </ReFormItem>
        <ReFormItem label="状态">
          <el-switch v-model="form.enabled" />
        </ReFormItem>
        <ReFormItem label="备注">
          <el-input v-model="form.remark" type="textarea" :rows="2" placeholder="请输入备注" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="dialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="submitForm" :loading="submitting">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 充值弹窗：金额 + 备注，保存后回写余额页签 -->
    <ReDialog v-model="rechargeDialogVisible" :title="'AppKey 充值 · ' + currentAppKey.name"
      width="400px" append-to-body>
      <el-form :model="rechargeForm" :rules="rechargeRules" ref="rechargeFormRef" label-width="80px">
        <ReFormItem label="金额" prop="amount">
          <el-input-number v-model="rechargeForm.amount" :min="0" :step="100" :precision="2"
            :controls="false" style="width: 100%" placeholder="充值金额" />
        </ReFormItem>
        <ReFormItem label="备注" prop="remark">
          <el-input v-model="rechargeForm.remark" type="textarea" :rows="2" placeholder="充值备注（可选）" />
        </ReFormItem>
      </el-form>
      <template #footer>
        <ReButton @click="rechargeDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="submitRecharge" :loading="submitting">充值</ReButton>
      </template>
    </ReDialog>

    <!-- 充值/消费流水弹窗 -->
    <ReDialog v-model="logsDialogVisible" title="AppKey 充值/消费流水" width="700px" append-to-body>
      <ReTable
        :data="topupLogs"
        :columns="topupLogColumns"
        :loading="logsLoading"
        border
        :layout-table="{ minHeight: 0 }"
        :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
      >
        <template #col-type="{ row }">
          <ReTag :type="topupTypeTag(row.type)" size="small">
            {{ topupTypeLabel(row.type) }}
          </ReTag>
        </template>
        <template #col-amount="{ row }">
          <span :class="row.amount >= 0 ? 'charge-green' : 'charge-red'">
            {{ row.amount > 0 ? '+' : '' }}{{ row.amount }}
          </span>
        </template>
      </ReTable>
      <template #footer>
        <ReButton @click="logsDialogVisible = false">关闭</ReButton>
      </template>
    </ReDialog>
  </RePage>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { ref, computed, onMounted } from 'vue';
import { ElMessageBox } from 'element-plus';
import { Search, Plus, Refresh, Edit, Delete, Money, RefreshRight } from '@element-plus/icons-vue';
import ReTable from '@repo/ui/re-table';
import type { ReTableColumn } from '@repo/ui/re-table';
import { appKeyApi, groupApi, topupApi } from '@/services/javaApi';
import { adminApi } from '@/framework/context';
import ReDialog from '@repo/ui/re-dialog';
import RePage from '@/components/ui/RePage.vue';
import ReButton from '@repo/ui/re-button';
import { ReFormItem, ReOption } from '@repo/ui/re-kit';
import ReTag from '@repo/ui/re-tag';
import { useAppKeyRuntime } from '@/composables/useAppKeyRuntime';

/**
 * AppKey 运行时读数（进程内，不持久化）。
 *
 * <p>只用于「实时增量」：并发直接取后端 active；余额/Token 用
 * 「持久化台账值 ± 本次页面会话的进程内增量」计算。刷新页面即回到持久化值。</p>
 */
const {
  error: runtimeError,
  activeOf,
  liveBalanceOf,
  liveTokensOf,
  providerTokensOf,
  costDeltaOf,
  tokenDeltaOf,
} = useAppKeyRuntime();

/** Token 紧凑显示：万 / 亿 */
const formatTokens = (value?: number): string => {
  const n = Number(value) || 0;
  if (n >= 1e8) return `${(n / 1e8).toFixed(2)} 亿`;
  if (n >= 1e4) return `${(n / 1e4).toFixed(2)} 万`;
  return n.toLocaleString();
};

/** 按 provider 的进程累计 Token（只列有读数的，降序取前 6 个，避免把条撑满） */
const providerTokenRows = computed<Array<{ provider: string; tokens: number }>>(() => {
  const seen = new Set<string>();
  const rows: Array<{ provider: string; tokens: number }> = [];
  for (const row of dataList.value) {
    const provider = row?.provider;
    if (!provider || seen.has(provider)) continue;
    seen.add(provider);
    const tokens = providerTokensOf(provider);
    if (tokens > 0) rows.push({ provider, tokens });
  }
  return rows.sort((a, b) => b.tokens - a.tokens).slice(0, 6);
});

/**
 * 列配置：与原模板里的 el-table-column 一一对应。
 * prop 直接沿用后端 {@code AiAppKeyDTO} 的字段名（name / key / enabled / createdAt），
 * 不再做前端改名 —— 改名会让后端整列读不到值。
 */
const appKeyColumns: ReTableColumn[] = [
  { prop: 'name', label: '应用名称', minWidth: 150 },
  { prop: 'key', label: 'AppKey', minWidth: 200, slot: 'key' },
  { prop: 'provider', label: '提供商', minWidth: 120, slot: 'provider' },
  // 并发：本进程正在执行的调用数（后端内存读数，不持久化）
  { prop: 'concurrency', label: '并发', width: 100, align: 'center', slot: 'concurrency' },
  { prop: 'enabled', label: '状态', width: 100, align: 'center', slot: 'enabled' },
  { prop: 'balance', label: '余额', width: 150, align: 'right', slot: 'balance' },
  // 已用 Token：持久化值 + 本次页面会话的实时增量
  { prop: 'totalTokens', label: '已用 Token', width: 150, align: 'right', slot: 'totalTokens' },
  { prop: 'overdraftEnabled', label: '透支', width: 80, align: 'center', slot: 'overdraft' },
  // 每分钟单价（minuteRate）只是台账字段，目前没有计价消费方（AppKeyBilling 只按
  // sys_ai_pricing / 用量成本扣费）：标明「台账」避免用户以为设了就参与扣费
  { prop: 'minuteRate', label: '每分钟单价（台账）', width: 130, align: 'right' },
  { prop: 'totalCost', label: '累计费用', width: 110, align: 'right' },
  { prop: 'createdAt', label: '创建时间', minWidth: 160 },
  { prop: 'actions', label: '操作', width: 220, fixed: 'right', align: 'center', slot: 'actions' },
];

/**
 * 充值/消费流水列配置。
 *
 * <p>原先写成 {@code <ReTableColumn>} 子节点 —— 但 ReTable 并没有这个子组件，
 * 模板里会退化成未解析的 {@code <retablecolumn>} 原生元素：控制台报
 * 「Failed to resolve component: ReTableColumn」，流水弹窗打开后表头与单元格全空
 * （只有一行行占位）。ReTable 的唯一列来源是 {@code columns} + {@code #col-<prop>}
 * 插槽，这里按同一约定声明。</p>
 */
const topupLogColumns: ReTableColumn[] = [
  { prop: 'createdAt', label: '流水时间', minWidth: 160, align: 'center' },
  { prop: 'type', label: '类型', width: 100, align: 'center', slot: 'type' },
  { prop: 'amount', label: '金额(元)', minWidth: 110, align: 'right', slot: 'amount' },
  { prop: 'balanceBefore', label: '变动前余额', minWidth: 110, align: 'right' },
  { prop: 'balanceAfter', label: '变动后余额', minWidth: 110, align: 'right' },
  { prop: 'remark', label: '备注', minWidth: 160 },
];

const loading = ref(false);
/** AppKey 列表数据（ReTable 受控：分页由 ReTable 内部完成） */
const dataList = ref<any[]>([]);
/** 当前已选中的 AppKey 行（ReTable selection-change 返回跨页缓存的选区） */
const selectedItems = ref<any[]>([]);
/** 批量删除进行中（防连点重复提交） */
const batchDeleting = ref(false);

/** ReTable 多选变化：累计当前所有已选 AppKey 行 */
const onSelectionChange = (rows: any[]) => {
  selectedItems.value = rows;
};

/**
 * 多选取消/查询切换时清空选区。
 */
const clearSelection = () => {
  selectedItems.value = [];
};

const searchKeyword = ref('');
const currentPage = ref(1);
const pageSize = ref(20);
const dialogVisible = ref(false);
const isEdit = ref(false);
/** 正在编辑的原始行：update 是按字段全量覆盖，未编辑字段要回带 */
const editingRow = ref<any>(null);
const submitting = ref(false);
const formRef = ref();

/** 充值弹窗 */
const rechargeDialogVisible = ref(false);
const rechargeForm = ref({ amount: 0, remark: '' });
const rechargeFormRef = ref();
const rechargeRules = {
  amount: [
    { required: true, message: '请输入充值金额', trigger: 'blur' },
    { type: 'number', min: 0.01, message: '充值金额须正数', trigger: 'blur' },
  ],
};

/** 账单弹窗 */
const logsDialogVisible = ref(false);
const logsLoading = ref(false);
const topupLogs = ref<any[]>([]);
const currentAppKey = ref({ name: '', id: '' });

const defaultForm = () => ({
  id: '', name: '', key: '', provider: '', enabled: true, remark: '',
  groupId: null as number | null,
  models: [] as string[],
  quotaType: 'time',
  expireTime: '',
  maxUse: 1000,
  maxTokens: 1000000,
  ipWhitelist: '',
  overdraftEnabled: false,
});
const form = ref(defaultForm());
const statusFilter = ref('all');
const QUOTAS = [
  { v: 'time', t: '按时间' },
  { v: 'count', t: '按次数' },
  { v: 'balance', t: '按余额' },
] as const;
const groupOptions = ref<Array<{ id: number; name: string }>>([]);
const groupsLoading = ref(false);
const modelGroups = ref<Array<{ key: string; label: string; models: string[] }>>([]);
const modelsLoading = ref(false);
const providerOptions = ref<Array<{ label: string; value: string }>>([]);
const providersLoading = ref(false);

/** Key 只露尾部 8 位：与服务台账同一口径，明文只走复制动作 */
function shortKeyOf(t: string): string {
  const s = t || '';
  return s.length <= 12 ? s : '…' + s.slice(-8);
}

/** 状态只做展示筛选：停用 > 到期 > 即将到期 > 启用 */
function keyStateOf(item: any): string {
  if (!item?.enabled) return 'disabled';
  const exp = item?.expireTime ? new Date(String(item.expireTime).replace(' ', 'T')).getTime() : NaN;
  if (!isFinite(exp)) return 'enabled';
  const left = exp - Date.now();
  if (left <= 0) return 'expired';
  if (left <= 7 * 86400000) return 'soon';
  return 'enabled';
}

/** 配额方式只做前端表单分组，提交时只带当前方式那一项、其余显式 null */
function quotaOf(item: any): string {
  if (item?.expireTime) return 'time';
  if (item?.maxUse != null && Number(item.maxUse) > 0) return 'count';
  if (item?.maxTokens != null && Number(item.maxTokens) > 0) return 'balance';
  return 'time';
}

function splitModelsOf(raw: unknown): string[] {
  if (raw == null || raw === '') return [];
  const parts = Array.isArray(raw) ? raw.map(String) : String(raw).split(',');
  const seen: string[] = [];
  for (const p of parts) {
    const v = p.trim();
    if (v && !seen.includes(v)) seen.push(v);
  }
  return seen;
}
const rules = {
  name: [{ required: true, message: '请输入应用名称', trigger: 'blur' }],
  provider: [{ required: true, message: '请选择提供商', trigger: 'change' }],
};

/**
 * 过滤后的全量数据（**不再自己切片**）。
 *
 * <p>分页已交给 ReTable 内部完成：页面此前自己 slice + 配一页 el-pagination，
 * 两处都要维护页码/页长/总数，现已收口到组件内。</p>
 */
const filteredData = computed(() => {
  let result = dataList.value;
  if (searchKeyword.value) {
    result = result.filter((item) => item.name?.includes(searchKeyword.value));
  }
  if (statusFilter.value !== 'all') {
    result = result.filter((item) => keyStateOf(item) === statusFilter.value);
  }
  return result;
});

/** ReTable 分页页码变化（前端分页：组件自己切片，这里只需同步页码态） */
function onPageChange(page: number) {
  currentPage.value = page;
  // 翻页时旧行已不在当前页，清空选区避免误删
  clearSelection();
}

/**
 * 取出响应信封里的载荷。
 *
 * <p>{@code /v2/app-keys} 回 {@code {code,data,msg}}（客户端是 {@code unwrap:false}），
 * 但也可能直接回裸数组；两种都要能读，失败信封则抛出去让上层提示。</p>
 */
const unwrapList = (res: any): any[] => {
  if (res && res.success === false) throw new Error(res.msg || res.message || '请求被拒绝');
  if (Array.isArray(res)) return res;
  const body = res?.data ?? res;
  return Array.isArray(body) ? body : [];
};

const loadData = async () => {
  loading.value = true;
  try {
    const res: any = await appKeyApi.list();
    dataList.value = unwrapList(res);
  } catch (e: any) {
    message.error('加载失败: ' + (e.message || ''));
    dataList.value = [];
  } finally {
    loading.value = false;
    // 列表刷新后翻页/页长/搜索都会让旧选区失效，直接清空
    clearSelection();
  }
};

const copyKey = (key: string) => {
  navigator.clipboard.writeText(key);
  message.success('已复制到剪贴板');
};

/** 分组、模型与提供商候选与服务端同源：分组走 /v2/groups，模型与提供商走 /api/providers */
async function loadFormOptions() {
  groupsLoading.value = true;
  try {
    const res: any = await groupApi.list();
    groupOptions.value = unwrapList(res)
      .map((g: any) => ({
        id: Number(g.groupId ?? g.id),
        name: String(g.groupName ?? g.name ?? `分组 ${g.groupId ?? g.id}`),
      }))
      .filter((g: any) => isFinite(g.id));
  } catch {
    if (!groupOptions.value.length) groupOptions.value = [];
  } finally {
    groupsLoading.value = false;
  }

  modelsLoading.value = true;
  providersLoading.value = true;
  try {
    const body: any = await adminApi.get('/api/providers');
    const list = Array.isArray(body) ? body : (body?.data || []);
    const groups: Array<{ key: string; label: string; models: string[] }> = [];
    const providers: Array<{ label: string; value: string }> = [];
    const seen = new Set<string>();
    for (const p of list) {
      const arr = Array.isArray(p?.models) ? p.models : [];
      const codes: string[] = [];
      for (const m of arr) {
        if (!m) continue;
        const code = String(m.model || m.modelName || m.name || '').trim();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        codes.push(code);
      }
      const label = String(p.name || p.provider || p.platform || '未命名供应商');
      const value = String(p.platform || p.provider || p.provider_id || p.id || label);
      if (value && !providers.some((x) => x.value === value)) providers.push({ label, value });
      if (codes.length) {
        groups.push({
          key: String(p.provider_id || p.id || p.platform || groups.length),
          label,
          models: codes,
        });
      }
    }
    modelGroups.value = groups;
    providerOptions.value = providers;
  } catch {
    if (!modelGroups.value.length) modelGroups.value = [];
    if (!providerOptions.value.length) providerOptions.value = [];
  } finally {
    modelsLoading.value = false;
    providersLoading.value = false;
  }
}

const openCreateDialog = () => {
  isEdit.value = false;
  editingRow.value = null;
  form.value = defaultForm();
  loadFormOptions();
  dialogVisible.value = true;
};

const openEditDialog = (row: any) => {
  isEdit.value = true;
  editingRow.value = row;
  form.value = {
    id: row.id,
    name: row.name ?? '',
    key: row.key ?? '',
    provider: row.provider ?? '',
    enabled: row.enabled !== false,
    remark: row.remark ?? '',
    groupId: row.groupId ?? null,
    models: splitModelsOf(row.model),
    quotaType: quotaOf(row),
    expireTime: row.expireTime ? String(row.expireTime).replace('T', ' ') : '',
    maxUse: row.maxUse && Number(row.maxUse) > 0 ? Number(row.maxUse) : 1000,
    maxTokens: row.maxTokens && Number(row.maxTokens) > 0 ? Number(row.maxTokens) : 1000000,
    ipWhitelist: row.ipWhitelist ?? '',
    overdraftEnabled: row.overdraftEnabled === true,
  };
  loadFormOptions();
  dialogVisible.value = true;
};

/**
 * 表单 → 后端 DTO。
 *
 * <p>后端 {@code update} 是「按字段全量覆盖」（Name/Provider/Group/Model/MaxUse/MaxTokens/
 * IpWhitelist/Remark/ExpireDatetime 全部显式 set），所以本弹窗没编辑的字段必须在
 * {@link submitForm} 里原样带回，否则一次改名会把分组、模型限定与额度清空。</p>
 */
const buildPayload = () => {
  const f = form.value;
  const payload: Record<string, any> = {
    name: (f.name || '').trim(),
    provider: f.provider || null,
    enabled: !!f.enabled,
    remark: f.remark || null,
    groupId: f.groupId ?? null,
    model: (f.models || []).join(','),
    expireTime: f.quotaType === 'time' ? (f.expireTime || null) : null,
    maxUse: f.quotaType === 'count' ? Number(f.maxUse) : null,
    maxTokens: f.quotaType === 'balance' ? Number(f.maxTokens) : null,
    ipWhitelist: f.ipWhitelist && String(f.ipWhitelist).trim() ? String(f.ipWhitelist).trim() : null,
    overdraftEnabled: !!f.overdraftEnabled,
  };
  // 密钥留空 = 不修改（后端同样只在非空时才写 key/secret）
  if (f.key && f.key.trim()) payload.key = f.key.trim();
  return payload;
};

const submitForm = async () => {
  if (!formRef.value) return;
  await formRef.value.validate(async (valid: boolean) => {
    if (!valid) return;
    const f = form.value;
    if (f.quotaType === 'time' && !f.expireTime) { message.warning('请选择到期时间'); return; }
    if (f.quotaType === 'count' && !(Number(f.maxUse) > 0)) { message.warning('请填写大于 0 的可用次数'); return; }
    if (f.quotaType === 'balance' && !(Number(f.maxTokens) > 0)) { message.warning('请填写大于 0 的 Token 总量'); return; }
    submitting.value = true;
    try {
      if (isEdit.value) {
        // 表单字段已与服务端全量覆盖口径对齐；密钥留空不写，见 buildPayload
        await appKeyApi.update(form.value.id, buildPayload());
        message.success('更新成功');
      } else {
        await appKeyApi.create(buildPayload());
        message.success('创建成功');
      }
      dialogVisible.value = false;
      editingRow.value = null;
      loadData();
    } catch (e: any) {
      message.error('保存失败: ' + (e.message || ''));
    } finally {
      submitting.value = false;
    }
  });
};

/** 启停切换：后端只改状态列（enabled / status），不触发全量覆盖 */
const toggleEnabled = async (row: any, enabled: any) => {
  row.__toggling = true;
  try {
    await appKeyApi.toggle(row.id, !!enabled);
    row.enabled = !!enabled;
    message.success(enabled ? '已启用' : '已禁用');
  } catch (e: any) {
    message.error('操作失败: ' + (e.message || ''));
  } finally {
    row.__toggling = false;
  }
};

const deleteItem = async (row: any) => {
  try {
    await ElMessageBox.confirm(`确定删除「${row.name}」吗？`, '删除确认', { type: 'warning' });
    await appKeyApi.delete(row.id);
    message.success('删除成功');
    loadData();
  } catch (e) {
    if (e !== 'cancel') message.error('删除失败');
  }
};

/**
 * 批量删除 AppKey：改走后端一次性批量接口，归集同一批请求的脏活。
 */
const batchDeleteItems = async () => {
  const targets = selectedItems.value.filter((item: any) => !!item);
  if (!targets.length) return;
  try {
    await message.confirm(
      `确定删除所选 ${targets.length} 个 AppKey 吗？删除后将无法恢复。`,
      '批量删除',
      '删除',
      '取消',
      'warning',
    );
  } catch {
    return;
  }
  batchDeleting.value = true;
  try {
    const res: any = await appKeyApi.batchDelete(
      targets.map((item: any) => item.id),
    );
    const deleted = res?.data?.deletedCount ?? res?.deletedCount ?? targets.length;
    clearSelection();
    if (deleted === targets.length) {
      message.success('已删除 ' + targets.length + ' 个 AppKey');
    } else {
      message.warning(`已删除 ${deleted} 个 AppKey，${targets.length - deleted} 个失败`);
    }
  } finally {
    batchDeleting.value = false;
  }
  loadData();
};

/** 打开充值弹窗（保护归属守卫：充值仅消耗归属，不写面板） */
const openRechargeDialog = (row: any) => {
  currentAppKey.value = row;
  rechargeForm.value = { amount: 0, remark: '' };
  rechargeDialogVisible.value = true;
};

/** 充值到 AppKey（余额增加 + 记 RECHARGE 流水） */
const submitRecharge = async () => {
  if (!rechargeFormRef.value) return;
  await rechargeFormRef.value.validate(async (valid: boolean) => {
    if (!valid) return;
    submitting.value = true;
    try {
      await topupApi.recharge(currentAppKey.value.id, rechargeForm.value.amount, rechargeForm.value.remark);
      message.success('充值成功');
      rechargeDialogVisible.value = false;
      await loadData();
    } catch (e: any) {
      message.error('充值失败: ' + (e.message || ''));
    } finally {
      submitting.value = false;
    }
  });
};

/** 打开账单弹窗（充值/消费流水） */
const openLogsDialog = async (row: any) => {
  currentAppKey.value = row;
  logsLoading.value = true;
  logsDialogVisible.value = true;
  try {
    const res: any = await topupApi.list(currentAppKey.value.id);
    topupLogs.value = unwrapList(res);
  } catch (e: any) {
    message.error('账单加载失败: ' + (e.message || ''));
    topupLogs.value = [];
  } finally {
    logsLoading.value = false;
  }
};

/** 充值/退款类型标签 */
const topupTypeLabel = (type: string) => {
  switch (type) {
    case 'RECHARGE': return '充值';
    case 'CONSUME': return '消费';
    case 'REFUND': return '退款';
    case 'ADJUST': return '调整';
    default: return type;
  }
};

const topupTypeTag = (type: string) => {
  switch (type) {
    case 'RECHARGE': return 'success';
    case 'CONSUME': return 'primary';
    case 'REFUND': return 'warning';
    case 'ADJUST': return 'info';
    default: return 'info';
  }
};

const formatBalance = (balance?: number) => {
  return balance != null ? balance.toFixed(4) : '0.0000';
};

onMounted(() => loadData());
</script>

<style scoped>
/* 页面外壳（留白 / 标题 / 操作区）已收口到 RePage：
   原来这里的 .app-keys-page 自带 padding + overflow，与 RePage 叠加会出现
   「双层留白 + 双滚动条」，所以整段删掉，只留内容区样式。 */

.panel-card {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  /* 与用量页看板统一：8px 圆角（原来这里是 16px，一页一个圆角标准） */
  border-radius: var(--u-radius, 8px);
  padding: 16px 18px 14px;
  /* 表格容器是页面区块，不加投影 */
}
.flat-table { --el-table-border-color: var(--el-border-color-lighter); }
.flat-table :deep(th.el-table__cell) {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-weight: 600;
}
.key-text { font-family: ui-monospace, monospace; font-size: 13px; color: var(--el-text-color-secondary); margin-right: 8px; }
/** 账单面板：正/负金额分色 */
.charge-green { color: var(--el-color-success); }
.charge-red { color: var(--el-color-danger); }
.balance-text { font-variant-numeric: tabular-nums; }

/* 运行时读数条：说明数字来源 + 按提供商累计 Token 胶囊 */
.appkey-runtime-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 2px 10px;
  font-size: 12px;
}
.appkey-runtime-bar__hint { color: var(--text-tertiary); }
.appkey-runtime-bar__error { color: var(--status-danger, var(--sev-p1)); }
.appkey-runtime-bar__providers { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
.appkey-runtime-bar__chip {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 实时增量：余额为减项、Token 为加项，各自带一个轻量色标 */
.live-delta {
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.live-delta.is-up {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 12%, transparent);
}
.live-delta.is-down {
  color: var(--status-danger, var(--sev-p1));
  background: color-mix(in srgb, var(--status-danger, var(--sev-p1)) 12%, transparent);
}
.live-tokens { font-variant-numeric: tabular-nums; }
.live-idle { color: var(--text-tertiary); font-size: 12px; }
/* 注：原 .pagination-wrapper（页面自写 el-pagination 的容器）已随分页收口到 ReTable 内部而移除。 */

/* 配额方式分段：与服务台账同一形态，二态以上用分段而非三个单选 */
.appkey-seg { display: inline-flex; gap: 2px; padding: 2px; border-radius: 999px; background: var(--bg-fill, var(--el-fill-color-light)); }
.appkey-seg__btn {
  border: 0; border-radius: 999px; padding: 4px 14px; cursor: pointer;
  background: transparent; color: var(--text-secondary, var(--el-text-color-secondary));
  font-size: 13px; line-height: 1.4;
}
.appkey-seg__btn.is-active { background: var(--el-color-primary); color: var(--el-color-white, #fff); }
.svc-form__hint { display: block; margin-top: 4px; font-size: 12px; color: var(--text-tertiary, var(--el-text-color-secondary)); }
</style>
