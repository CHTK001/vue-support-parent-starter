<!--
  执行通知配置（全局）。

  通知是平台级配置，不再按采集器 / 流程隔离：所有采集器共用这一份清单，
  触发时按「时机」投递。所以这里没有「适用流程」列，也没有流程筛选 ——
  后端表里已经没有流程列，界面上更不该留一个改不动的影子字段。

  后端语义必须在界面上体现：
  1. 渠道清单来自 /notice/channels（Spring Bean + SPI 注册表），前端不写死渠道，
     接收目标输入框的提示直接取渠道自带的 targetHint；
  2. 触发时机只有 SUCCESS/FAILURE/ALWAYS，STOPPED/SKIPPED 仅 ALWAYS 会发；
  3. 投递在后台线程串行执行，失败只写进「最近结果」，不改变任务终态；
  4. 试运行（TEST 触发）不发通知，所以配好渠道后用「试发」按钮验证。
-->
<script setup lang="ts">
import { computed, onActivated, reactive, ref } from "vue";
import { ElTooltip } from "element-plus";
import { msgError, msgInfo, msgSuccess, msgWarning } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReEmpty from "@repo/ui/re-empty";
import ReInput from "@repo/ui/re-input";
import ReIcon from "@repo/ui/re-icon";
import ReSelect from "@repo/ui/re-select";
import ReSegmented from "@repo/ui/re-segmented";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { formatDuration } from "@repo/ui/re-time";
import { costMs } from "@repo/utils";
import type { ReOption } from "@repo/ui/re-select";
import type { ReTableColumn, ReTableSearchConfig } from "@repo/ui/re-table";
import {
  deleteNotice,
  fetchNoticeChannels,
  listNotices,
  saveNotice,
  testNotice,
  updateNotice,
} from "../api/collectApi";
import { COLLECT_ACTIONS } from "../constants/actionColumns";
import { confirmAction, errText, useCollectView } from "../composables/useCollectView";
import type { CollectNotice, CollectNotifyChannel, CollectNotifyResult } from "../types/collect";

defineOptions({ name: "CollectNotice" });

/** keep-alive 命中后挂载只跑一次，重进页面靠激活钩子取新数据 */
let firstActivation = true;
onActivated(() => {
  if (firstActivation) {
    firstActivation = false;
    return;
  }
  void reload();
});

/** 触发时机，与后端 CollectNotifyTiming 一致 */
const TIMINGS: { value: string; label: string; tag: "success" | "danger" | "warning" }[] = [
  { value: "SUCCESS", label: "仅成功", tag: "success" },
  { value: "FAILURE", label: "仅失败", tag: "danger" },
  { value: "ALWAYS", label: "每次执行后", tag: "warning" },
];

/** 标题与正文里可用的模板变量 */
const TEMPLATE_VARS = "${flowName} ${flowId} ${taskId} ${taskNo} ${status} ${statusText} ${trigger} "
  + "${cost} ${nodeCount} ${requestCount} ${recordCount} ${error} ${beginTime} ${endTime} ${executorId}";
const ENABLED_OPTIONS = [{ label: "停用", value: 0 }, { label: "启用", value: 1 }];

const rows = ref<CollectNotice[]>([]);
const channels = ref<CollectNotifyChannel[]>([]);
const visible = ref(false);
const saving = ref(false);
const updatingEnabledId = ref<number | null>(null);
const testingId = ref<number | null>(null);
const form = reactive({
  collectNoticeId: null as number | null,
  collectNoticeName: "",
  collectNoticeChannel: "",
  collectNoticeTarget: "",
  collectNoticeTiming: "FAILURE",
  collectNoticeSubject: "",
  collectNoticeContent: "",
  collectNoticeEnabled: 1,
});

/** 渠道标识到显示名 */
const channelLabels = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {};
  for (const channel of channels.value) {
    map[channel.value] = channel.label;
  }
  return map;
});

/** 渠道下拉，label 用后端注册表的显示名 */
const channelOptions = computed<ReOption[]>(() => channels.value.map(c => ({ label: c.label, value: c.value })));

/** 时机下拉 */
const timingOptions = computed<ReOption[]>(() => TIMINGS.map(t => ({ label: t.label, value: t.value })));

const columns = computed<ReTableColumn[]>(() => [
  { prop: "collectNoticeName", label: "名称", minWidth: 140, showOverflowTooltip: true },
  { prop: "collectNoticeChannel", label: "渠道", width: 100, slot: "channel" },
  { prop: "collectNoticeTarget", label: "接收目标", minWidth: 200, showOverflowTooltip: true },
  { prop: "collectNoticeTiming", label: "时机", width: 110, slot: "timing", align: "center" },
  { prop: "collectNoticeEnabled", label: "启用", width: 112, slot: "enabled", align: "center" },
  { prop: "collectNoticeLastResult", label: "最近结果", minWidth: 220, slot: "last" },
  { prop: "collectNoticeLastTime", label: "最近发送", width: 176 },
  { prop: "action", label: "操作", width: 140, slot: "action", fixed: "right" },
]);

/** 内置搜索区的草稿值：点「查询」才生效，与运行记录 / 采集结果页同一套语义 */
const searchModel = ref<Record<string, unknown>>({
  keyword: "",
  collectNoticeChannel: "",
});

/** 最近一次点「查询」真正生效的条件 */
const applied = ref<{ keyword: string; channel: string }>({ keyword: "", channel: "" });

const SEARCH = computed<ReTableSearchConfig>(() => ({
  title: "搜索通知",
  showRefreshBtn: false,
  filters: [
    { key: "keyword", label: "关键字", type: "input", placeholder: "按名称 / 接收目标搜索" },
    {
      key: "collectNoticeChannel",
      label: "渠道",
      type: "select",
      placeholder: "全部渠道",
      options: [{ label: "全部渠道", value: "" }, ...channelOptions.value],
      attrs: { clearable: false },
    },
  ],
}));

/** 清单一次性拉全，内置搜索只在前端过滤 */
const viewRows = computed(() => {
  const text = applied.value.keyword.trim().toLowerCase();
  return rows.value.filter(row => {
    if (applied.value.channel !== "" && String(row.collectNoticeChannel ?? "") !== applied.value.channel) {
      return false;
    }
    if (!text) {
      return true;
    }
    return `${row.collectNoticeName ?? ""} ${row.collectNoticeTarget ?? ""}`.toLowerCase().includes(text);
  });
});

/** 点「查询」：把草稿值提交给过滤逻辑（ReTable 不会替整表加载的页面回源） */
function applySearch(): void {
  applied.value = {
    keyword: String(searchModel.value.keyword ?? ""),
    channel: String(searchModel.value.collectNoticeChannel ?? ""),
  };
}

/** 点「重置」：草稿与生效条件一起归零，不依赖事件先后 */
function resetSearch(): void {
  searchModel.value = { keyword: "", collectNoticeChannel: "" };
  applied.value = { keyword: "", channel: "" };
}

const filtering = computed(() => Boolean(applied.value.keyword) || applied.value.channel !== "");

const { loading, reload } = useCollectView(async () => {
  const [notices, registered] = await Promise.all([listNotices(), fetchNoticeChannels()]);
  rows.value = notices ?? [];
  channels.value = registered ?? [];
  if (!form.collectNoticeChannel && channels.value.length) {
    form.collectNoticeChannel = channels.value[0].value;
  }
});

/** 当前所选渠道的目标填写提示，未选渠道时给通用说明 */
const targetHint = computed<string>(() => {
  const matched = channels.value.find(c => c.value === form.collectNoticeChannel);
  return matched?.targetHint || "接收目标";
});

function timingLabel(timing?: string | null): string {
  return TIMINGS.find(t => t.value === timing)?.label ?? (timing || "—");
}

function timingTag(timing?: string | null): "success" | "danger" | "warning" | "info" {
  return TIMINGS.find(t => t.value === timing)?.tag ?? "info";
}

function openCreate(): void {
  form.collectNoticeId = null;
  form.collectNoticeName = "";
  form.collectNoticeChannel = channels.value[0]?.value ?? "";
  form.collectNoticeTarget = "";
  form.collectNoticeTiming = "FAILURE";
  form.collectNoticeSubject = "";
  form.collectNoticeContent = "";
  form.collectNoticeEnabled = 1;
  visible.value = true;
}

function openEdit(input: Record<string, unknown>): void {
  const row = input as unknown as CollectNotice;
  form.collectNoticeId = row.collectNoticeId ?? null;
  form.collectNoticeName = row.collectNoticeName ?? "";
  form.collectNoticeChannel = row.collectNoticeChannel ?? "";
  form.collectNoticeTarget = row.collectNoticeTarget ?? "";
  form.collectNoticeTiming = row.collectNoticeTiming ?? "FAILURE";
  form.collectNoticeSubject = row.collectNoticeSubject ?? "";
  form.collectNoticeContent = row.collectNoticeContent ?? "";
  form.collectNoticeEnabled = row.collectNoticeEnabled ?? 1;
  visible.value = true;
}

async function save(): Promise<void> {
  if (!form.collectNoticeName.trim()) {
    msgWarning("请填写通知名称");
    return;
  }
  if (!form.collectNoticeChannel) {
    msgWarning("请选择渠道");
    return;
  }
  if (!form.collectNoticeTarget.trim()) {
    msgWarning(targetHint.value);
    return;
  }
  saving.value = true;
  try {
    const dto: CollectNotice = {
      collectNoticeId: form.collectNoticeId,
      collectNoticeName: form.collectNoticeName.trim(),
      collectNoticeChannel: form.collectNoticeChannel,
      collectNoticeTarget: form.collectNoticeTarget.trim(),
      collectNoticeTiming: form.collectNoticeTiming,
      collectNoticeSubject: form.collectNoticeSubject,
      collectNoticeContent: form.collectNoticeContent,
      collectNoticeEnabled: form.collectNoticeEnabled,
    };
    if (form.collectNoticeId) {
      await updateNotice(dto);
      msgSuccess("通知配置已更新");
    } else {
      await saveNotice(dto);
      msgSuccess("通知配置已创建");
    }
    visible.value = false;
    await reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    saving.value = false;
  }
}

async function toggleEnabled(input: Record<string, unknown>, enabled: string | number | boolean): Promise<void> {
  const row = input as unknown as CollectNotice;
  const next = Number(enabled);
  if (!row.collectNoticeId || updatingEnabledId.value !== null || next === (row.collectNoticeEnabled ?? 1)) {
    return;
  }
  updatingEnabledId.value = row.collectNoticeId;
  let confirmed = false;
  try {
    confirmed = await confirmAction(`确认${next === 1 ? "启用" : "停用"}通知「${row.collectNoticeName}」？`, "更改通知状态");
    if (!confirmed) return;
    await updateNotice({ ...row, collectNoticeEnabled: next });
    msgSuccess(next === 1 ? "已启用" : "已停用");
  } catch (error) {
    msgError(errText(error));
  } finally {
    if (confirmed) await reload();
    updatingEnabledId.value = null;
  }
}

async function test(input: Record<string, unknown>): Promise<void> {
  const row = input as unknown as CollectNotice;
  if (!row.collectNoticeId) {
    return;
  }
  testingId.value = row.collectNoticeId;
  try {
    const result: CollectNotifyResult | null = await testNotice(row.collectNoticeId);
    if (result?.success) {
      // 耗时走 ReTime 同一份格式化，空值不编造 0
      const cost = costMs(result.durationMillis);
      const costText = cost != null ? `（${formatDuration(cost)}）` : "";
      msgSuccess(`试发成功${result.messageId ? ` · ${result.messageId}` : ""}${costText}`);
    } else {
      msgError(`试发失败：${result?.errorMessage ?? "渠道无响应"}`);
    }
    await reload();
  } catch (error) {
    msgError(errText(error));
  } finally {
    testingId.value = null;
  }
}

async function remove(input: Record<string, unknown>): Promise<void> {
  const row = input as unknown as CollectNotice;
  if (!row.collectNoticeId || !(await confirmAction(`确认删除通知「${row.collectNoticeName}」？`, "删除通知"))) {
    return;
  }
  try {
    await deleteNotice(row.collectNoticeId);
    msgSuccess("通知已删除");
    await reload();
  } catch (error) {
    msgError(errText(error));
  }
}

function showHelp(): void {
  msgInfo(`标题与正文留空即用平台默认模板。可用变量：${TEMPLATE_VARS}`);
}
</script>

<template>
  <div class="collect-page notice-page">
    <!--
      页面只有一张表：没有页头，也没有统计卡。模板变量说明收进表格工具栏，
      与主操作（新建通知）同一条线，不再让一段描述单独占一整行。
    -->

    <ReTable
      class="collect-card"
      table-id="collect-notice"
      :loading="loading"
      :data="viewRows"
      :columns="columns"
      row-key="collectNoticeId"
      v-model:search-model="searchModel"
      :search="SEARCH"
      :empty-text="filtering ? '没有匹配的通知，换个条件或点「重置」' : '暂无通知配置'"
      stripe
      @search="applySearch"
      @search-reset="resetSearch"
      @refresh="reload"
      :config="{ pagination: { enable: false } }"
    >
      <template #toolbar>
        <ReButton size="small" type="primary" icon="Plus" title="新建通知" @click="openCreate">新建通知</ReButton>
        <ReButton size="small" icon="QuestionFilled" title="查看标题与正文可用的模板变量" @click="showHelp">
          模板变量
        </ReButton>
        <span class="collect-hint">
          <template v-if="filtering">命中 {{ viewRows.length }} / {{ rows.length }} 条 · </template>
          所有采集器共用一份清单 · 任务进入终态后按时机异步投递 · 投递失败只记在「最近结果」，不改任务终态
        </span>
      </template>

      <template #empty="{ description }">
        <ReEmpty class="notice-empty" role="status" :image-size="88" :description="description">
          <p class="notice-empty__hint">
            {{ filtering ? '调整查询条件，或点击「重置」查看全部通知。' : '点击上方「新建通知」，配置接收渠道和通知时机。' }}
          </p>
        </ReEmpty>
      </template>

      <template #channel="{ row }">
        <ReTag  effect="plain">{{ channelLabels[row.collectNoticeChannel as string] ?? row.collectNoticeChannel }}</ReTag>
      </template>
      <template #timing="{ row }">
        <ReTag  :type="timingTag(row.collectNoticeTiming as string | undefined)">
          {{ timingLabel(row.collectNoticeTiming as string | undefined) }}
        </ReTag>
      </template>
      <template #enabled="{ row }">
        <ReSegmented
          :model-value="row.collectNoticeEnabled ?? 1"
          :options="ENABLED_OPTIONS"
          :disabled="updatingEnabledId !== null"
          size="small"
          :aria-label="`通知 ${row.collectNoticeName} 启用状态`"
          @update:model-value="(v: string | number | boolean) => toggleEnabled(row, v)"
        />
      </template>
      <template #last="{ row }">
        <span
          class="collect-cell-ellipsis"
          :title="`${row.collectNoticeLastResult ?? ''}\n${row.collectNoticeLastTime ?? ''}`"
        >
          {{ row.collectNoticeLastResult || "—" }}
        </span>
      </template>
      <template #action="{ row }">
        <ReButton v-bind="COLLECT_ACTIONS.editNotice" layout="square" @click="openEdit(row)"/>
        <ReButton
          v-bind="COLLECT_ACTIONS.testNotice"
          layout="square"
          :loading="testingId === row.collectNoticeId"
          @click="test(row)"
        />
        <ReButton v-bind="COLLECT_ACTIONS.deleteNotice" layout="square" @click="remove(row)"/>
      </template>
    </ReTable>

    <ReDialog
      v-model="visible"
      :title="form.collectNoticeId ? '编辑通知' : '新建通知'"
      :width="640"
      :close-on-click-modal="false"
    >
      <div class="collect-form">
        <div class="collect-form__item">
          <span class="collect-form__label"><i class="req">*</i>名称</span>
          <ReInput v-model="form.collectNoticeName"  maxlength="64" placeholder="如 生产失败告警"/>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label"><i class="req">*</i>渠道</span>
          <ReSelect
            v-model="form.collectNoticeChannel"
            
            style="width: 100%"
            :options="channelOptions"
            placeholder="选择已注册的渠道"
          />
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label"><i class="req">*</i>接收目标</span>
          <ReInput v-model="form.collectNoticeTarget" :placeholder="targetHint">
            <template #suffix>
              <ElTooltip :content="targetHint" :trigger="['hover', 'focus', 'click']" placement="top">
                <button type="button" class="collect-input-tip" aria-label="接收目标填写说明"><ReIcon name="InfoFilled" :size="14" /></button>
              </ElTooltip>
            </template>
          </ReInput>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">触发时机</span>
          <ReSelect v-model="form.collectNoticeTiming" style="width: 100%" :options="timingOptions"/>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">标题模板</span>
          <ReInput v-model="form.collectNoticeSubject" placeholder="留空使用默认标题">
            <template #suffix>
              <ElTooltip content="留空使用默认标题：【数据采集】${flowName} ${statusText}。正文说明中可查看全部模板变量。" :trigger="['hover', 'focus', 'click']" placement="top">
                <button type="button" class="collect-input-tip" aria-label="标题模板填写说明"><ReIcon name="InfoFilled" :size="14" /></button>
              </ElTooltip>
            </template>
          </ReInput>
        </div>
        <div class="collect-form__item collect-form__item--stack">
          <span class="collect-form__label">正文模板</span>
          <ReInput
            v-model="form.collectNoticeContent"
            layout="modern"
            class="content-input"
            type="textarea"
            :rows="4"
            placeholder="留空用平台默认正文，支持 ${} 变量"
          >
            <template #suffix>
              <ElTooltip :content="`留空使用默认正文。手动停止与跳过的任务仅在「每次执行后」通知；试运行不发通知。可用模板变量：${TEMPLATE_VARS}`" :trigger="['hover', 'focus', 'click']" placement="top">
                <button type="button" class="collect-input-tip" aria-label="正文模板填写说明"><ReIcon name="InfoFilled" :size="14" /></button>
              </ElTooltip>
            </template>
          </ReInput>
        </div>
        <div class="collect-form__item">
          <span class="collect-form__label">启用</span>
          <ReSegmented v-model="form.collectNoticeEnabled" :options="ENABLED_OPTIONS" aria-label="通知启用状态" />
        </div>
      </div>
      <template #footer="{ cancel }">
        <ReButton size="small" @click="cancel">取消</ReButton>
        <ReButton size="small" type="primary" :loading="saving" @click="save">保存</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
/*
 * 本页是 ReTable（受控列 + 多个具名单元格插槽）+ ReDialog 表单，
 * 模板结构重写成卡片网格会拆掉 #channel/#timing/#enabled/#last/#action 这些脚本绑定的插槽，
 * 所以数据与插槽原样保留，外壳只保留一张表；样式一律走 koi 令牌。
 */
.notice-page {
  gap: var(--gap-md, 12px);
}

.notice-empty {
  max-width: 100%;
}

.notice-empty :deep(.el-empty__description p) {
  color: var(--text-primary);
  font-weight: 600;
  white-space: normal;
}

.notice-empty__hint {
  max-width: 28ch;
  margin: 0;
  color: var(--text-secondary);
  line-height: 1.6;
  text-align: center;
  white-space: normal;
  overflow-wrap: anywhere;
}

.content-input :deep(textarea) {
  font-family: ui-monospace, sfmono-regular, consolas, "Courier New", monospace;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-primary);
  background: var(--bg-fill);
  border-radius: var(--radius-sm);
}

.collect-vars {
  font-family: ui-monospace, sfmono-regular, consolas, "Courier New", monospace;
  word-break: break-all;
  font-size: 11px;
  color: var(--text-tertiary);
}

/* ===== 尊重减少动态效果 ===== */
@media (prefers-reduced-motion: reduce) {
  .collect-vars,
  .content-input :deep(textarea) {
    animation: none;
    transition: none;
  }
}
</style>
