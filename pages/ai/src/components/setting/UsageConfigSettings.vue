<template>
  <div class="usage-config" :class="{ 'is-loading': loading, 'is-load-failed': loadFailed }">
    <ReAlert type="info" :closable="false" show-icon class="usage-intro">
      配置用量记录、定时聚合、时间轮调度与显示单位；保存后实时生效。
    </ReAlert>

    <ReAlert v-if="loadFailed" type="error" :closable="false" show-icon class="usage-load-error">
      <template #title>
        <span>用量配置读取失败，当前显示的是默认值，不能直接保存。</span>
        <ReButton size="small" :loading="loading" @click="load(true)">重新读取</ReButton>
      </template>
    </ReAlert>

    <ReAlert v-else-if="slowLoading" type="info" :closable="false" show-icon class="usage-load-slow">
      <template #title>
        <span>用量配置读取较慢（已等待 {{ slowSeconds }} 秒），控件暂不可编辑。</span>
        <ReButton size="small" :loading="loading" @click="load(true)">重新读取</ReButton>
      </template>
    </ReAlert>

    <!-- 用量统计 -->
    <SettingsCard title="用量统计">
      <SettingsRow v-for="item in switchItems" :key="item.field"
        :label="item.label" :description="item.desc"
        :risk="riskFor(item.field)" :risk-tip="riskTipFor(item.field)">
        <ReSegmented v-model="item.value" :options="booleanOptions"
          :disabled="controlsDisabled" :aria-label="`${item.label}，开启或关闭`" />
      </SettingsRow>
    </SettingsCard>

    <!-- 聚合与调度 -->
    <SettingsCard title="聚合与调度">
      <SettingsRow label="余额定时刷新" description="开启后按下方「余额刷新间隔」自动刷新已启用供应商的余额快照；关闭后仅在打开余额面板或手动同步时查询">
        <ReSegmented v-model="byField('credit_refresh_enabled').value" :options="booleanOptions"
          :disabled="controlsDisabled" aria-label="余额定时刷新，开启或关闭" />
      </SettingsRow>
      <SettingsRow label="余额刷新间隔" description="余额定时刷新的执行周期，最小 60 秒，默认 300（5 分钟）；保存后下一轮生效"
        :risk="riskFor('credit_refresh_interval')" :risk-tip="riskTipFor('credit_refresh_interval')"
        :disabled="controlsDisabled || !byField('credit_refresh_enabled').value"
        :readout="String(byField('credit_refresh_interval').value) + ' 秒（' + formatDuration(byField('credit_refresh_interval').value) + '）'">
        <ReNumberInput v-model="byField('credit_refresh_interval').value"
          :min="60" :step="60" controls-position="right"
          :disabled="controlsDisabled || !byField('credit_refresh_enabled').value" />
      </SettingsRow>
      <SettingsRow label="定时聚合间隔" description="最小 60 秒，默认 3600（1 小时）"
        :risk="riskFor('usage_report_interval')" :risk-tip="riskTipFor('usage_report_interval')"
        :readout="String(byField('usage_report_interval').value) + ' 秒（' + formatDuration(byField('usage_report_interval').value) + '）'">
        <ReNumberInput v-model="byField('usage_report_interval').value"
          :min="60" :step="60" controls-position="right"
          :disabled="controlsDisabled" />
      </SettingsRow>
      <SettingsRow label="Provider 白名单"
        description="选择需要采集的外部数据源，留空 = 全部启用。小米 MiMo（mimo）同时覆盖 MiMo Code 命令行与 MiMo 桌面软件，两者同源，无需分别勾选。"
        :risk="riskFor('usage_sync_providers')" :risk-tip="riskTipFor('usage_sync_providers')"
        :disabled="controlsDisabled" :readout="providerReadout">
        <div class="provider-select">
          <ReSelect v-model="selectedProviders" layout="el" multiple collapse-tags collapse-tags-tooltip
            filterable clearable placeholder="留空 = 全部启用" class="w-full" :loading="parsersLoading"
            :disabled="controlsDisabled" aria-label="Provider 白名单" :data="providerOptions" @change="validateProviders" />
          <div v-if="parsersLoadFailed" class="provider-error">
            数据源列表读取失败，白名单暂按「全部启用」处理。
            <ReButton size="small" :loading="parsersLoading" @click="loadParsers(true)">重新读取</ReButton>
          </div>
          <div v-else-if="unknownSelectedProviders.length" class="provider-warning">
            已保存但当前未注册：{{ unknownSelectedProviders.join('、') }}
          </div>
          <div v-else-if="selectedProviders.length" class="provider-quick-actions">
            <ReButton text size="small" native-type="button"
              :disabled="controlsDisabled || selectedProviders.length === usageParsers.length"
              @click="selectAllProviders">全部启用（清空选择）</ReButton>
            <ReButton text size="small" native-type="button"
              :disabled="controlsDisabled || !selectedProviders.length" @click="clearProviders">清空选择</ReButton>
          </div>
        </div>
      </SettingsRow>
      <SettingsRow label="用量解析目录" :badge="parseDirsIssues.length ? '需检查' : undefined" badge-tone="danger">
        <div class="parse-dirs-editor">
          <el-input v-model="byField('usage_parse_dirs').value" clearable
            :disabled="controlsDisabled" :aria-invalid="parseDirsIssues.length > 0"
            :aria-describedby="parseDirsIssues.length ? 'usage-parse-dirs-error' : undefined"
            placeholder="留空 = 仅解析当前用户主目录；多个目录用逗号/分号分隔，支持 ~账号 简写（如 ~alice）">
          <template #suffix>
            <span ref="parseDirsHelpTrigger">
              <el-tooltip placement="top" :visible="parseDirsHelpOpen" :trigger-keys="[]"
                :show-after="0" :hide-after="0"
                content="逗号/分号分隔的附加用户主目录，支持 ~账号 简写（如 ~alice → C:\Users\alice），用于解析其它系统账号下的本地工具用量；当前用户主目录始终参与解析，无需填写。">
                <ReButton text circle size="small" native-type="button" :icon="QuestionFilled"
                  tip="用量解析目录说明" aria-label="用量解析目录说明"
                  @focus="parseDirsHelpOpen = true" @click="parseDirsHelpOpen = true"
                  @blur="parseDirsHelpOpen = false" @keydown.esc.stop="parseDirsHelpOpen = false" />
              </el-tooltip>
            </span>
          </template>
        </el-input>
          <div v-if="parseDirsIssues.length" id="usage-parse-dirs-error" class="field-error" role="alert">
            {{ parseDirsIssues.join('；') }}
          </div>
          <div v-else-if="parsedDirs.length" class="parse-dirs-preview">
            将解析 {{ parsedDirs.length + 1 }} 个主目录：当前用户 + {{ parsedDirs.map(expandParseDir).join('、') }}
          </div>
        </div>
      </SettingsRow>
      <div v-if="!parsersLoading && usageParsers.length === 0 && !parsersLoadFailed" class="parsers-empty">
        未读取到已注册的数据源解析器，白名单将按「全部启用」处理。
      </div>
    </SettingsCard>

    <!-- 单位设置 -->
    <SettingsCard title="单位设置">
      <SettingsRow label="货币单位" description="用量管理页所有费用显示的货币"
        :risk="riskFor('usage_currency')" :risk-tip="riskTipFor('usage_currency')">
        <ReSelect v-model="byField('usage_currency').value" layout="el" :disabled="controlsDisabled" aria-label="货币单位" :data="byField('usage_currency').options" />
      </SettingsRow>
      <SettingsRow label="货币自动换算" description="开启后切换货币按汇率换算金额，关闭则仅切换符号"
        :readout="currencyPreview">
        <ReSegmented v-model="byField('usage_currency_auto_convert').value" :options="booleanOptions"
          :disabled="controlsDisabled || byField('usage_currency').value === 'CNY'"
          aria-label="货币自动换算，开启或关闭" />
      </SettingsRow>
      <template v-if="byField('usage_currency_auto_convert').value">
        <SettingsRow label="美元汇率 (CNY / USD)" description="1 美元可兑换的人民币数量"
          :risk="riskFor('usage_rate_usd')" :risk-tip="riskTipFor('usage_rate_usd')"
          :disabled="controlsDisabled || byField('usage_currency').value === 'CNY'">
          <ReNumberInput v-model="byField('usage_rate_usd').value"
            :min="0.01" :step="0.1" :precision="3" controls-position="right"
            :disabled="controlsDisabled || byField('usage_currency').value === 'CNY'" />
        </SettingsRow>
        <SettingsRow label="欧元汇率 (CNY / EUR)" description="1 欧元可兑换的人民币数量"
          :risk="riskFor('usage_rate_eur')" :risk-tip="riskTipFor('usage_rate_eur')"
          :disabled="controlsDisabled || byField('usage_currency').value === 'CNY'">
          <ReNumberInput v-model="byField('usage_rate_eur').value"
            :min="0.01" :step="0.1" :precision="3" controls-position="right"
            :disabled="controlsDisabled || byField('usage_currency').value === 'CNY'" />
        </SettingsRow>
      </template>
      <SettingsRow label="Token 显示量级" description="自动缩写（K/M/B）或完整数值">
        <ReSegmented v-model="byField('usage_token_scale').value" :options="tokenScaleOptions"
          :disabled="controlsDisabled" aria-label="Token 显示量级" />
      </SettingsRow>
    </SettingsCard>

    <!-- 数据同步 -->
    <SettingsCard title="数据同步">
      <div class="sync-wrap">
        <div class="sync-desc">全量回填会重新聚合全部历史用量到日汇总表（耗时取决于数据量，期间可点「取消」终止）。执行期间请勿重复触发；已聚合的汇总会被覆盖重算，明细不受影响。</div>
        <ReAlert v-if="syncAllProgress.running || syncAllProgress.error"
          :title="syncAllProgress.error ? `全量回填失败：${syncAllProgress.error}` : `全量回填进行中：已处理 ${syncAllProgress.processed} / ${syncAllProgress.total}（${syncAllProgress.percent}%）`"
          :type="syncAllProgress.error ? 'error' : 'info'" :closable="false" show-icon />
        <el-progress v-if="syncAllProgress.running" :percentage="syncAllProgress.percent" :stroke-width="8" />
        <div v-if="syncOutcome" class="sync-outcome">{{ syncOutcome }}</div>
        <div class="sync-actions">
          <ReButton type="primary" :loading="syncAllLoading" :disabled="syncAllProgress.running" @click="handleSyncAll">
            {{ syncAllProgress.running ? '全量回填进行中…' : '立即全量同步' }}
          </ReButton>
          <ReButton v-if="syncAllProgress.running" @click="handleCancelSyncAll">取消</ReButton>
        </div>
      </div>
    </SettingsCard>

    <div class="actions-bar" :class="{ 'is-loading': loading }">
      <span v-if="!loading && dirtyFields.length" class="dirty-summary">已修改 {{ dirtyFields.length }} 项</span>
      <span v-else-if="loading" class="dirty-summary is-loading-hint">正在读取服务端值…</span>
      <ReButton :disabled="controlsDisabled || !dirtyFields.length || loading" @click="handleReset">恢复服务端值</ReButton>
      <ReButton type="primary" :loading="saving" :disabled="controlsDisabled || !dirtyFields.length || !!validationError" @click="save">
        {{ saving ? '保存中…' : '保存配置' }}
      </ReButton>
    </div>
    <div v-if="validationError" class="save-error" role="alert">{{ validationError }}</div>
  </div>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { http } from '@repo/utils';
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { registerSettingsPanel, type SettingsPanelSaveState } from '@/composables/useSettingsSaveStatus';
import { onClickOutside } from '@vueuse/core';

import { usageApi } from '@/services/javaApi';
import SettingsCard from './SettingsCard.vue';
import SettingsRow from './SettingsRow.vue';
import ReNumberInput from '@repo/ui/re-input-number';
import { ReAlert } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';
import ReSegmented from '@repo/ui/re-segmented';
import ReSelect from '@repo/ui/re-select';
import { QuestionFilled } from '@element-plus/icons-vue';

interface SettingSchema {
  field: string;
  label: string;
  valueType: 'BOOLEAN' | 'NUMBER' | 'STRING';
  type: 'switch' | 'number' | 'text' | 'select';
  value: any;
  desc?: string;
  options?: { value: string; label: string }[];
}

const schema = reactive<SettingSchema[]>([
  { field: 'enable_usage_analysis', label: '用量统计开关', valueType: 'BOOLEAN', type: 'switch', value: true, desc: '关闭后跳过定时同步与聚合' },
  { field: 'enable_usage_recorder', label: '会话用量统计开关', valueType: 'BOOLEAN', type: 'switch', value: true, desc: '关闭后不记录每次调用到明细表' },
  // 「连接器聊天用量开关」（enable_connector_usage）已随后端 2026-11-10 的删除一并下线：
  // 该字段不再出现在 UsageGlobalSettingProvider 定义里，也没有任何消费方。
  { field: 'usage_timewheel_enabled', label: '后台时间轮调度', valueType: 'BOOLEAN', type: 'switch', value: false, desc: '开启后用量同步改用时间轮调度' },
  { field: 'credit_refresh_enabled', label: '余额定时刷新', valueType: 'BOOLEAN', type: 'switch', value: true, desc: '开启后按「余额刷新间隔」自动刷新已启用供应商的余额快照；关闭后仅在打开余额面板或手动同步时查询' },
  { field: 'credit_refresh_interval', label: '余额刷新间隔', valueType: 'NUMBER', type: 'number', value: 300, desc: '余额定时刷新的执行周期（秒），最小 60 秒，默认 300（5 分钟）' },
  { field: 'credit_renew_enabled', label: '余额令牌自动续期', valueType: 'BOOLEAN', type: 'switch', value: true, desc: '开启后到期前自动用无头浏览器回访上游门户静默续期令牌（仅账密登录且平台支持的供应商生效），失败推送告警' },
  { field: 'usage_report_interval', label: '定时聚合间隔', valueType: 'NUMBER', type: 'number', value: 3600 },
  { field: 'usage_sync_providers', label: 'Provider 白名单', valueType: 'STRING', type: 'text', value: '' },
  { field: 'usage_parse_dirs', label: '用量解析目录', valueType: 'STRING', type: 'text', value: '', desc: '逗号/分号分隔的附加用户主目录，支持 ~账号 简写；当前用户主目录始终参与解析，无需填写' },
  {
    field: 'usage_currency', label: '货币单位', valueType: 'STRING', type: 'select', value: 'CNY',
    options: [
      { value: 'CNY', label: '人民币 ¥ (CNY)' },
      { value: 'USD', label: '美元 $ (USD)' },
      { value: 'EUR', label: '欧元 € (EUR)' },
    ],
  },
  {
    field: 'usage_token_scale', label: 'Token 显示量级', valueType: 'STRING', type: 'select', value: 'auto',
    options: [
      { value: 'auto', label: '自动缩写（K / M / B）' },
      { value: 'raw', label: '完整数值' },
    ],
  },
  { field: 'usage_currency_auto_convert', label: '货币自动换算', valueType: 'BOOLEAN', type: 'switch', value: true, desc: '开启后切换货币按汇率换算金额' },
  { field: 'usage_rate_usd', label: '美元汇率', valueType: 'NUMBER', type: 'number', value: 7.1 },
  { field: 'usage_rate_eur', label: '欧元汇率', valueType: 'NUMBER', type: 'number', value: 7.8 },
]);

const loading = ref(true);
const loadFailed = ref(false);
const slowLoading = ref(false);
const slowSeconds = ref(0);
let slowTimer: ReturnType<typeof setInterval> | null = null;
function startSlowWatch() {
  stopSlowWatch();
  slowLoading.value = false;
  slowSeconds.value = 0;
  const startedAt = Date.now();
  slowTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - startedAt) / 1000);
    slowSeconds.value = elapsed;
    slowLoading.value = elapsed >= 10;
  }, 1000);
}
function stopSlowWatch() {
  if (slowTimer) { clearInterval(slowTimer); slowTimer = null; }
  slowLoading.value = false;
  slowSeconds.value = 0;
}
const parsersLoadFailed = ref(false);
const parsersLoaded = ref(false);
const baselineSnapshot = ref<Record<string, any>>({});
const controlsDisabled = computed(() => loading.value || loadFailed.value);

// credit_refresh_enabled 在「聚合与调度」卡片单独渲染，不进「用量统计」的开关清单
const switchItems = computed(() => schema.filter((i) => i.type === 'switch'
  && i.field !== 'usage_currency_auto_convert' && i.field !== 'credit_refresh_enabled'));

/** 六个二态配置统一使用 Booleans 选项，保存时仍提交 JSON boolean。 */
const booleanOptions: Array<{ label: string; value: boolean }> = [
  { label: '开启', value: true },
  { label: '关闭', value: false },
];

const tokenScaleOptions: Array<{ label: string; value: string }> = [
  { label: '自动缩写（K / M / B）', value: 'auto' },
  { label: '完整数值', value: 'raw' },
];

const dirtyFields = computed(() => schema
  .filter((item) => !Object.is(item.value, baselineSnapshot.value[item.field]))
  .map((item) => item.field));

function riskFor(field: string): 'high' | 'medium' | undefined {
  if (['enable_usage_analysis', 'enable_usage_recorder', 'usage_timewheel_enabled'].includes(field)) return 'medium';
  if (field === 'usage_sync_providers') return 'medium';
  if (field === 'usage_currency') return 'medium';
  if (field === 'credit_refresh_interval' || field === 'usage_report_interval') return 'medium';
  if (field === 'usage_rate_usd' || field === 'usage_rate_eur') return 'medium';
  return undefined;
}

function riskTipFor(field: string): string {
  if (field === 'enable_usage_analysis') return '关闭后停止定时同步与聚合，已记录数据仍保留，后续可重新开启。';
  if (field === 'enable_usage_recorder') return '关闭期间的调用不会写入用量明细，之后无法补记。';
  if (field === 'usage_timewheel_enabled') return '调度方式变更在保存后下一轮生效，请留意同步是否按新方式运行。';
  if (field === 'usage_sync_providers') return '收窄白名单后未选中的数据源将不再采集用量；留空 = 全部启用。';
  if (field === 'usage_currency') return '切换货币会影响用量管理页全部费用显示口径；开启自动换算时按汇率换算金额。';
  if (field === 'credit_refresh_interval') return '间隔越小余额刷新越频繁（最小 60 秒），频繁刷新可能增加上游接口压力。';
  if (field === 'usage_report_interval') return '间隔越小聚合越频繁（最小 60 秒），会影响数据库负载。';
  if (field === 'usage_rate_usd' || field === 'usage_rate_eur') return '汇率会影响换算后金额的显示值，保存前请确认数值正确。';
  return '';
}

function formatDuration(seconds: unknown): string {
  const n = Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return '未设置';
  if (n % 3600 === 0 && n >= 3600) return `${n / 3600} 小时`;
  if (n % 60 === 0 && n >= 60) return `${n / 60} 分钟`;
  return `${n} 秒`;
}

const parseDirsHelpTrigger = ref<HTMLElement | null>(null);
const parseDirsHelpOpen = ref(false);
onClickOutside(parseDirsHelpTrigger, () => {
  parseDirsHelpOpen.value = false;
});

function byField(field: string) {
  return schema.find((i) => i.field === field)!;
}

// ==================== 数据源白名单 ====================
/**
 * 白名单从自由文本框换成按 SPI 注册表生成的多选。
 *
 * <p>原来是逗号分隔的文本框，用户必须先知道解析器的内部英文名（mimo / opencode /
 * goose…）才能填，写错一个字母就静默失效且无任何提示。这里直接拉
 * {@code GET /v2/usage/parsers}（后端把 Spring Bean 与 SPI 两路解析器合并后的目录），
 * 存的是数组、保存时再 join(',')，对后端契约零改动。</p>
 */
const usageParsers = ref<Array<{ name: string; type: string; enabled: boolean }>>([]);
const parsersLoading = ref(false);

/** 逗号分隔串 <-> 数组双向绑定 */
const selectedProviders = computed<string[]>({
  get: () => byField('usage_sync_providers').value
    ? String(byField('usage_sync_providers').value).split(',').map((s) => s.trim()).filter(Boolean)
    : [],
  set: (val) => { byField('usage_sync_providers').value = (val || []).join(','); },
});

/** 已知解析器补中文名，未知的原样显示英文 SPI 名（不要隐藏，避免用户无从选择） */
const PARSER_LABELS: Record<string, string> = {
  system: '本系统',
  magpie: 'Magpie 网关',
  scnet: 'SCNet 超算互联网',
  mimo: '小米 MiMo（Code 命令行 + 桌面软件）',
  opencode: 'OpenCode',
  'claude-code': 'Claude Code',
  codex: 'Codex CLI',
  'codex++': 'Codex++',
  'gemini-cli': 'Gemini CLI',
  qwen: 'Qwen Code',
  droid: 'Droid',
  goose: 'Goose',
  kilo: 'Kilo Code（CLI）',
  'kilo-code': 'Kilo Code（VS Code 扩展）',
  'roo-code': 'Roo Code',
  cline: 'Cline',
  'copilot-cli': 'Copilot CLI',
  zed: 'Zed',
  lmstudio: 'LM Studio',
  grok: 'Grok',
  // 以下为后端已注册、此前只能显示 SPI 英文名的数据源（含各家 agent 软件）。
  // 新增 UsageParser 时把 @Spi 别名补在这里，白名单才不会出现裸英文名。
  acode: 'Acode',
  antigravity: 'Antigravity',
  anythingllm: 'AnythingLLM',
  atomcode: 'AtomCode',
  ccswitch: 'CC Switch',
  'claude-science': 'Claude Science',
  codebuddy: 'CodeBuddy',
  'command-code': 'Command Code',
  continue: 'Continue',
  craft: 'Craft Agents',
  crush: 'Crush',
  doubao: '豆包 Doubao',
  dsh: 'DeepSeek Harness (DSH)',
  'every-code': 'Every Code',
  hermes: 'Hermes',
  joycode: 'JoyCode',
  kimi: 'Kimi',
  'kimi-code': 'Kimi Code',
  kiro: 'Kiro',
  omp: 'oh-my-pi (OMP)',
  openclaw: 'OpenClaw',
  pi: 'Pi',
  'prime-agent': 'Prime Agent',
  qoder: 'Qoder',
  'qoder-cn': 'Qoder 国内版',
  reasonix: 'Reasonix',
  'trae-cn': 'Trae 国内版',
  unsloth: 'Unsloth',
  vscode: 'VS Code',
  workbuddy: 'WorkBuddy',
  zcode: 'ZCode',
};
function parserLabel(p: { name: string }) {
  return PARSER_LABELS[p.name] || p.name;
}

function parserLabelWithState(p: { name: string; enabled?: boolean }) {
  return p.enabled === false ? `${parserLabel(p)}（已停用）` : parserLabel(p);
}

function selectAllProviders() {
  selectedProviders.value = [];
}

function clearProviders() {
  selectedProviders.value = [];
}

const unknownSelectedProviders = computed(() => {
  if (parsersLoading.value || parsersLoadFailed.value) return [];
  const known = new Set(usageParsers.value.map((item) => item.name));
  return selectedProviders.value.filter((name) => !known.has(name));
});

const providerReadout = computed(() => {
  if (parsersLoading.value) return '正在读取数据源…';
  if (parsersLoadFailed.value) return '数据源读取失败，按全部启用处理';
  if (unknownSelectedProviders.value.length) {
    return `已选 ${selectedProviders.value.length} 个（含未注册 ${unknownSelectedProviders.value.length} 个）`;
  }
  if (!selectedProviders.value.length) return '全部启用';
  return `已选 ${selectedProviders.value.length}/${usageParsers.value.length} 个`;
});

const parsedDirs = computed(() => String(byField('usage_parse_dirs').value || '')
  .split(/[,;]/).map((item) => item.trim()).filter(Boolean));

function expandParseDir(dir: string): string {
  if (dir === '~') return '当前用户主目录';
  if (dir.startsWith('~/') || dir.startsWith('~\\')) return `当前用户主目录${dir.slice(1)}`;
  if (dir.startsWith('~')) {
    const match = dir.match(/^~([^\\/]+)(.*)$/);
    return match ? `~${match[1]} 的主目录${match[2] || ''}` : dir;
  }
  return dir;
}

const parseDirsIssues = computed(() => {
  const raw = String(byField('usage_parse_dirs').value || '');
  if (!raw.trim()) return [];
  const segments = raw.split(/[,;]/).map((item) => item.trim());
  const issues: string[] = [];
  if (segments.some((item) => !item)) issues.push('存在空目录项，请删除多余分隔符');
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const item of segments.filter(Boolean)) {
    const key = item.toLocaleLowerCase();
    if (seen.has(key)) duplicates.push(item); else seen.add(key);
  }
  if (duplicates.length) issues.push(`存在重复目录：${duplicates.join('、')}`);
  const tildeInvalid = segments.filter(Boolean).filter((item) => item.includes('~') && !(/^(~|~[^\\/]+([\\/].*)?)$/.test(item)));
  if (tildeInvalid.length) issues.push(`“~账号”写法不正确：${tildeInvalid.join('、')}`);
  return [...new Set(issues)];
});

const currencyPreview = computed(() => {
  const currency = String(byField('usage_currency').value || 'CNY');
  const autoConvert = Boolean(byField('usage_currency_auto_convert').value);
  const usd = Number(byField('usage_rate_usd').value);
  const eur = Number(byField('usage_rate_eur').value);
  if (currency === 'CNY') return '当前为人民币 ¥100';
  if (!autoConvert) {
    const symbol = currency === 'USD' ? '$' : '€';
    return `当前显示 ${symbol}100（仅切换符号，不换算金额）`;
  }
  if (!Number.isFinite(usd) || usd <= 0 || !Number.isFinite(eur) || eur <= 0) return '汇率无效，无法预览';
  if (currency === 'USD') return `¥100 ≈ $${(100 / usd).toFixed(2)}`;
  return `¥100 ≈ €${(100 / eur).toFixed(2)}`;
});

const validationError = computed(() => {
  if (parseDirsIssues.value.length) return `用量解析目录需要检查：${parseDirsIssues.value.join('；')}`;
  if (byField('credit_refresh_enabled').value) {
    const creditInterval = Number(byField('credit_refresh_interval').value);
    if (!Number.isFinite(creditInterval) || creditInterval < 60) return '余额刷新间隔不能小于 60 秒';
  }
  const reportInterval = Number(byField('usage_report_interval').value);
  if (!Number.isFinite(reportInterval) || reportInterval < 60) return '定时聚合间隔不能小于 60 秒';
  const currency = String(byField('usage_currency').value || 'CNY');
  const usd = Number(byField('usage_rate_usd').value);
  const eur = Number(byField('usage_rate_eur').value);
  if (byField('usage_currency_auto_convert').value && currency !== 'CNY') {
    if (currency === 'USD' && (!Number.isFinite(usd) || usd <= 0)) return '美元汇率必须是大于 0 的数字';
    if (currency === 'EUR' && (!Number.isFinite(eur) || eur <= 0)) return '欧元汇率必须是大于 0 的数字';
  }
  return '';
});

function validateProviders() {
  // 白名单选择由 ReSelect 约束为已注册项；保留入口供后续服务端值校验扩展。
}

const providerOptions = computed(() => usageParsers.value.map((p) => ({
  label: parserLabelWithState(p),
  value: p.name,
})));

async function loadParsers(retry = false) {
  if (retry) parsersLoadFailed.value = false;
  parsersLoading.value = true;
  try {
    const res: any = await usageApi.parsers();
    const list = res?.data || [];
    usageParsers.value = Array.isArray(list)
      ? list.filter((p: any) => p && p.name)
      : [];
    parsersLoaded.value = true;
    parsersLoadFailed.value = false;
  } catch (e: any) {
    usageParsers.value = [];
    parsersLoaded.value = false;
    parsersLoadFailed.value = true;
  } finally {
    parsersLoading.value = false;
  }
}

const saving = ref(false);

function coerce(item: SettingSchema, raw: any) {
  if (item.valueType === 'BOOLEAN') return String(raw) === 'true';
  if (item.valueType === 'NUMBER') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : item.value;
  }
  return raw == null ? '' : String(raw);
}

function snapshotValues() {
  return Object.fromEntries(schema.map((item) => [item.field, item.value]));
}

function restoreBaseline() {
  for (const item of schema) {
    if (item.field in baselineSnapshot.value) item.value = baselineSnapshot.value[item.field];
  }
}

async function load(retry = false) {
  loading.value = true;
  loadFailed.value = false;
  startSlowWatch();
  try {
    const res = await usageApi.config();
    const list = res?.data || res;
    if (!Array.isArray(list)) throw new Error('配置响应格式不正确');
    for (const row of list) {
      const item = schema.find((i) => i.field === row.field);
      if (item) item.value = coerce(item, row.value);
    }
    baselineSnapshot.value = snapshotValues();
    loadFailed.value = false;
    return true;
  } catch (e: any) {
    loadFailed.value = true;
    if (!retry) message.error('加载用量配置失败：' + (e?.message || e));
    return false;
  } finally {
    loading.value = false;
    stopSlowWatch();
  }
}

async function handleReset() {
  const count = dirtyFields.value.length;
  if (!count) return;
  try {
    await message.confirm(
      `将丢弃未保存的 ${count} 项修改，并恢复服务端已保存值。继续吗？`,
      '恢复服务端值',
      '恢复',
      '取消',
      'warning',
    );
  } catch {
    return;
  }
  restoreBaseline();
  message.success('已恢复服务端值');
}

async function save() {
  if (controlsDisabled.value || !dirtyFields.value.length || validationError.value) return;
  const dirty = new Set(dirtyFields.value);
  if (!byField('credit_refresh_enabled').value) dirty.delete('credit_refresh_interval');
  const submitted = Object.fromEntries(
    schema.filter((item) => dirty.has(item.field)).map((item) => [item.field, item.value]),
  );
  saving.value = true;
  try {
    const fields = schema
      .filter((item) => dirty.has(item.field))
      .map((item) => ({
        field: item.field,
        value: item.value,
        valueType: item.valueType,
        description: item.desc || '',
      }));
    await usageApi.updateConfig({ fields });
    // 保存已成功：先推进已提交字段的基线，再回读；回读失败时这批字段不再算未保存。
    for (const [field, value] of Object.entries(submitted)) baselineSnapshot.value[field] = value;
    panelState.savedAt = Date.now();
    panelState.error = '';
    const refreshed = await load(true);
    if (!refreshed) {
      baselineSnapshot.value = { ...baselineSnapshot.value, ...submitted };
      message.warning('用量配置已保存，但重新读取失败；当前显示可能不是服务端最新值，请点“重新读取”确认。');
      return;
    }
    message.success('用量配置已保存');
  } catch (e: any) {
    panelState.error = e?.message || String(e);
    message.error('保存用量配置失败：' + (e?.message || e));
  } finally {
    saving.value = false;
  }
}

// ===== 手动全量同步（SSE） =====
const syncAllLoading = ref(false);
const syncOutcome = ref('');
const syncAllProgress = reactive({
  running: false, total: 0, processed: 0, percent: 0, error: '',
});

/**
 * SSE 连接句柄。
 *
 * <p>用共享的 {@code http().sse()}（fetch-based）而不是裸 {@code new EventSource}：
 * 本项目 /v2/** 全部靠 {@code x-oauth-token} 头鉴权，而裸 EventSource **无法设置请求头**，
 * 建连会直接 401 —— 页面表现是「点了全量回填，进度永远停在 0%」，控制台只有一条不显眼的报错。
 * 共享客户端已内置鉴权头（Authorization + x-oauth-token 双写）、空心跳过滤与事件解析。</p>
 */
let es: { close: () => void } | null = null;

function closeEventSource() {
  if (es) {
    es.close();
    es = null;
  }
}

async function handleSyncAll() {
  if (syncAllProgress.running) return;
  try {
    await message.confirm(
      '将重新聚合全部历史用量到日汇总表，耗时取决于数据量；已聚合的汇总会被覆盖重算，明细不受影响。继续吗？',
      '立即全量同步',
      '开始同步',
      '取消',
      'warning',
    );
  } catch {
    return;
  }
  syncAllLoading.value = true;
  try {
    await usageApi.syncAll();
    Object.assign(syncAllProgress, {
      running: true, total: 0, processed: 0, percent: 0, error: '',
    });
    closeEventSource();
    // parseData 默认 JSON.parse，onMessage 拿到的 ev.data 已是对象；空心跳帧已被底层丢弃
    es = http()
      .get('/v2/usage/task-status/stream')
      .sse<any>({
        onMessage: (ev) => {
          const d = ev.data;
          if (!d || typeof d !== 'object') return;
          if (d.total) syncAllProgress.total = d.total;
          if (d.processed != null) syncAllProgress.processed = d.processed;
          if (d.total) syncAllProgress.percent = Math.min(100, Math.round((d.processed / d.total) * 100));
          if (d.status === 'done' || d.status === 'completed' || d.status === 'cancelled') {
            syncAllProgress.running = false;
            closeEventSource();
            if (d.status === 'cancelled') {
              syncOutcome.value = '上次全量回填已取消。';
            } else {
              syncOutcome.value = `上次全量回填已完成：处理 ${d.processed ?? syncAllProgress.processed} / ${d.total ?? syncAllProgress.total}。`;
            }
            message.success(d.status === 'cancelled' ? '全量回填已取消' : '全量回填完成');
          }
          if (d.status === 'failed' || d.error) {
            syncAllProgress.running = false;
            syncAllProgress.error = d.error || '任务失败';
            closeEventSource();
            message.error('全量回填失败：' + (d.error || ''));
          }
        },
        onError: () => {
          if (syncAllProgress.running) {
            syncAllProgress.running = false;
            closeEventSource();
          }
        },
        // 任务状态流是「跑完即结束」的短流程，不做长重连（避免任务结束后又连一条新的）
        reconnect: false,
      });
  } catch (e: any) {
    message.error('触发全量同步失败：' + (e?.message || e));
  } finally {
    syncAllLoading.value = false;
  }
}

async function handleCancelSyncAll() {
  try {
    await usageApi.cancelSyncAll();
    message.success('已请求取消全量回填');
  } catch (e: any) {
    message.error('取消失败：' + (e?.message || e));
  }
}

onMounted(() => {
  load();
  loadParsers(true);
  window.addEventListener('beforeunload', beforeUnload);
});

// 镜像到壳层注册表：与本页既有 onBeforeRouteLeave 并存（壳层拦「切到别的设置页签」，
 // 本地拦「离开设置中心」），dirty 统一看 dirtyFields 长度。
// 镜像到壳层注册表：切页签、离开设置中心和刷新由 SystemSettings 统一拦截，本页不再本地确认。
const panelState = reactive<SettingsPanelSaveState>({
  id: 'usage',
  dirty: false,
  saving: false,
  savedAt: null,
  error: '',
});
const unregisterPanel = registerSettingsPanel(panelState);
onBeforeUnmount(unregisterPanel);
watch([dirtyFields, saving], () => {
  panelState.dirty = dirtyFields.value.length > 0;
  panelState.saving = saving.value;
}, { flush: 'post' });

function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirtyFields.value.length) return;
  event.preventDefault();
  event.returnValue = '';
}

onBeforeUnmount(() => {
  stopSlowWatch();
  closeEventSource();
  window.removeEventListener('beforeunload', beforeUnload);
});
</script>

<style scoped>
.usage-config { padding-bottom: 72px; }
.usage-intro { margin-bottom: 18px; }
/* 白名单读取失败/为空时的兜底说明。静默留空会被误解成「没装任何工具」，
   而真实原因往往是接口失败，用户无从下手。 */
.parsers-empty {
  padding: 8px 18px 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.sync-wrap { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.sync-desc { font-size: 12px; line-height: 1.6; color: var(--el-text-color-secondary); }
.sync-actions { display: flex; gap: 12px; }
.sync-outcome { font-size: 12px; color: var(--el-text-color-secondary); }

.provider-select { width: 100%; min-width: 0; }
.provider-quick-actions { display: flex; gap: 4px; margin-top: 2px; }
.provider-error { display: flex; align-items: center; gap: 8px; margin-top: 6px; font-size: 12px; color: var(--el-color-danger); }
.provider-warning { margin-top: 6px; font-size: 12px; color: var(--el-color-warning); }

.parse-dirs-editor { width: 100%; min-width: 0; }
.parse-dirs-preview { margin-top: 6px; font-size: 12px; line-height: 1.6; color: var(--el-text-color-secondary); overflow-wrap: anywhere; }
.field-error { margin-top: 6px; font-size: 12px; line-height: 1.6; color: var(--el-color-danger); }

.usage-load-error :deep(.el-alert__title) { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.usage-load-slow { margin-bottom: 18px; }
.usage-load-slow :deep(.el-alert__title) { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.actions-bar {
  position: sticky; bottom: 0; z-index: 3;
  display: flex; align-items: center; justify-content: flex-end; gap: 10px;
  margin-top: 10px; padding: 12px 0 4px;
  background: var(--el-bg-color);
}
.dirty-summary { margin-right: auto; font-size: 12px; color: var(--el-color-warning); font-weight: 600; }
.save-error { margin-top: 6px; font-size: 12px; color: var(--el-color-danger); text-align: right; }

.usage-config.is-loading { opacity: .72; }
.usage-config.is-loading :deep(.usage-config *) { pointer-events: none; }
.usage-config.is-load-failed { opacity: .88; }

@media (prefers-reduced-motion: reduce) {
  .usage-config * { transition: none !important; animation: none !important; }
}
</style>
