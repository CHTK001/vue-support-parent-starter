<template>
  <div class="usage-config">
    <ReAlert type="info" :closable="false" show-icon class="usage-intro">
      配置用量记录、定时聚合、时间轮调度与显示单位；保存后实时生效。
    </ReAlert>

    <!-- 用量统计 -->
    <SettingsCard title="用量统计">
      <SettingsRow v-for="item in switchItems" :key="item.field"
        :label="item.label" :description="item.desc">
        <ReSegmented v-model="item.value" :options="booleanOptions" />
      </SettingsRow>
    </SettingsCard>

    <!-- 聚合与调度 -->
    <SettingsCard title="聚合与调度">
      <SettingsRow label="余额定时刷新" description="开启后按下方「余额刷新间隔」自动刷新已启用供应商的余额快照；关闭后仅在打开余额面板或手动同步时查询">
        <ReSegmented v-model="byField('credit_refresh_enabled').value" :options="booleanOptions" />
      </SettingsRow>
      <SettingsRow label="余额刷新间隔" description="余额定时刷新的执行周期，最小 60 秒，默认 300（5 分钟）；保存后下一轮生效">
        <ReNumberInput v-model="byField('credit_refresh_interval').value"
          :min="60" :step="60" controls-position="right" />
      </SettingsRow>
      <SettingsRow label="定时聚合间隔" description="最小 60 秒，默认 3600（1 小时）">
        <ReNumberInput v-model="byField('usage_report_interval').value"
          :min="60" :step="60" controls-position="right" />
      </SettingsRow>
      <SettingsRow label="Provider 白名单"
        description="选择需要采集的外部数据源，留空 = 全部启用。小米 MiMo（mimo）同时覆盖 MiMo Code 命令行与 MiMo 桌面软件，两者同源，无需分别勾选。">
        <el-select v-model="selectedProviders" multiple collapse-tags collapse-tags-tooltip
          clearable placeholder="留空 = 全部启用" class="w-full" :loading="parsersLoading">
          <ReOption v-for="p in usageParsers" :key="p.name" :label="parserLabel(p)" :value="p.name" />
        </el-select>
      </SettingsRow>
      <SettingsRow label="用量解析目录">
        <el-input v-model="byField('usage_parse_dirs').value" clearable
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
      </SettingsRow>
      <div v-if="!parsersLoading && usageParsers.length === 0" class="parsers-empty">
        未读取到已注册的数据源解析器，白名单将按「全部启用」处理。
      </div>
    </SettingsCard>

    <!-- 单位设置 -->
    <SettingsCard title="单位设置">
      <SettingsRow label="货币单位" description="用量管理页所有费用显示的货币">
        <el-select v-model="byField('usage_currency').value">
          <ReOption v-for="opt in byField('usage_currency').options"
            :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </SettingsRow>
      <SettingsRow label="货币自动换算" description="开启后切换货币按汇率换算金额，关闭则仅切换符号">
        <ReSegmented v-model="byField('usage_currency_auto_convert').value" :options="booleanOptions" />
      </SettingsRow>
      <template v-if="byField('usage_currency_auto_convert').value">
        <SettingsRow label="美元汇率 (CNY / USD)" description="1 美元可兑换的人民币数量">
          <ReNumberInput v-model="byField('usage_rate_usd').value"
            :min="0.01" :step="0.1" :precision="3" controls-position="right" />
        </SettingsRow>
        <SettingsRow label="欧元汇率 (CNY / EUR)" description="1 欧元可兑换的人民币数量">
          <ReNumberInput v-model="byField('usage_rate_eur').value"
            :min="0.01" :step="0.1" :precision="3" controls-position="right" />
        </SettingsRow>
      </template>
      <SettingsRow label="Token 显示量级" description="自动缩写（K/M/B）或完整数值">
        <el-select v-model="byField('usage_token_scale').value">
          <ReOption v-for="opt in byField('usage_token_scale').options"
            :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
      </SettingsRow>
    </SettingsCard>

    <!-- 数据同步 -->
    <SettingsCard title="数据同步">
      <div class="sync-wrap">
        <ReAlert v-if="syncAllProgress.running"
          :title="`全量回填进行中：已处理 ${syncAllProgress.processed} / ${syncAllProgress.total}（${syncAllProgress.percent}%）`"
          :type="syncAllProgress.error ? 'error' : 'info'" :closable="false" show-icon />
        <div class="sync-actions">
          <ReButton type="primary" :loading="syncAllLoading" @click="handleSyncAll">
            {{ syncAllProgress.running ? '全量回填进行中…' : '立即全量同步' }}
          </ReButton>
          <ReButton v-if="syncAllProgress.running" @click="handleCancelSyncAll">取消</ReButton>
        </div>
      </div>
    </SettingsCard>

    <div class="actions-bar">
      <ReButton @click="load">重置</ReButton>
      <ReButton type="primary" :loading="saving" @click="save">保存配置</ReButton>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import { http } from '@repo/utils';
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { onClickOutside } from '@vueuse/core';

import { usageApi } from '@/services/javaApi';
import SettingsCard from './SettingsCard.vue';
import SettingsRow from './SettingsRow.vue';
import ReNumberInput from '@/components/ui/ReNumberInput.vue';
import { ReAlert, ReOption } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';
import ReSegmented from '@repo/ui/re-segmented';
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

// credit_refresh_enabled 在「聚合与调度」卡片单独渲染，不进「用量统计」的开关清单
const switchItems = computed(() => schema.filter((i) => i.type === 'switch'
  && i.field !== 'usage_currency_auto_convert' && i.field !== 'credit_refresh_enabled'));

/** 六个二态配置统一使用 Booleans 选项，保存时仍提交 JSON boolean。 */
const booleanOptions: Array<{ label: string; value: boolean }> = [
  { label: '开启', value: true },
  { label: '关闭', value: false },
];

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

async function loadParsers() {
  parsersLoading.value = true;
  try {
    const res: any = await usageApi.parsers();
    const list = res?.data || [];
    usageParsers.value = Array.isArray(list)
      ? list.filter((p: any) => p && p.name)
      : [];
  } catch (e: any) {
    usageParsers.value = [];
    message.warning('读取数据源列表失败，白名单将按「全部启用」处理');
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

async function load() {
  try {
    const res = await usageApi.config();
    const list = res?.data || res;
    if (Array.isArray(list)) {
      for (const row of list) {
        const item = schema.find((i) => i.field === row.field);
        if (item) item.value = coerce(item, row.value);
      }
    }
  } catch (e: any) {
    message.error('加载用量配置失败：' + (e?.message || e));
  }
}

async function save() {
  saving.value = true;
  try {
    const fields = schema.map((item) => ({
      field: item.field,
      value: item.value,
      valueType: item.valueType,
      description: item.desc || '',
    }));
    await usageApi.updateConfig({ fields });
    message.success('用量配置已保存');
    await load();
  } catch (e: any) {
    message.error('保存用量配置失败：' + (e?.message || e));
  } finally {
    saving.value = false;
  }
}

// ===== 手动全量同步（SSE） =====
const syncAllLoading = ref(false);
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
  loadParsers();
});
onBeforeUnmount(closeEventSource);
</script>

<style scoped>
.usage-intro { margin-bottom: 18px; }
/* 白名单读取失败/为空时的兜底说明。静默留空会被误解成「没装任何工具」，
   而真实原因往往是接口失败，用户无从下手。 */
.parsers-empty {
  padding: 8px 18px 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.sync-wrap { padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.sync-actions { display: flex; gap: 12px; }

.actions-bar { display: flex; justify-content: flex-end; gap: 10px; margin-top: 6px; }
</style>
