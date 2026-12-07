<script setup lang="ts">
/**
 * 网络测速页（@pages/speedtest）。
 *
 * <p>三块能力，全部对接真实端点（monitor 后端 /ms/monitor/speedtest/**）：</p>
 * <ul>
 *   <li><b>能力摘要</b>：原生测速实现是否装配（libiperf）、已配置内网目标数、默认参数；</li>
 *   <li><b>目标清单</b>：内网显式配置 + 互联网实时解析（CSV 经 Redis 缓存）；</li>
 *   <li><b>测速执行</b>：按方向（down/up）、模式（per-ip/total）、时长、并发发起，测量经
 *       {@code SpeedTestProvider} SPI 走原生实现；未装配时后端明确报错，页面如实展示。</li>
 * </ul>
 *
 * <p>口径：首载骨架（不闪假空态）；整表失败用 ReErrorState 真实原因；结果不 mock；
 * 不显示内部 ID，只显示目标名称。</p>
 */
import { computed, onMounted, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReErrorState from "@repo/ui/re-error-state";
import ReInputNumber from "@repo/ui/re-input-number";
import ReSegmented from "@repo/ui/re-segmented";
import ReSkeleton from "@repo/ui/re-skeleton";
import ReSwitch from "@repo/ui/re-switch";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import {
  fetchSpeedTestCapability,
  fetchSpeedTestTargets,
  runSpeedTest,
  type SpeedTestCapability,
  type SpeedTestCategory,
  type SpeedTestDirection,
  type SpeedTestMode,
  type SpeedTestReport,
  type SpeedTestResult,
  type SpeedTestTarget,
} from "../api/speedtestApi";

/** 测速方向选项（后端 UI 口径：down/up） */
const directionOptions: Array<{ label: string; value: SpeedTestDirection }> = [
  { label: "下载", value: "down" },
  { label: "上传", value: "up" },
];

/** 输出模式选项（后端 UI 口径：per-ip/total） */
const modeOptions: Array<{ label: string; value: SpeedTestMode }> = [
  { label: "逐目标", value: "per-ip" },
  { label: "总计", value: "total" },
];

/** 报告行（ReTable 宽行类型一次性收敛，带索引签名满足 Record<string, unknown> 行契约） */
interface ReportRow {
  [key: string]: unknown;
  label: string;
  address: string;
  category: SpeedTestCategory;
  mbits: string;
  jitter: string;
  loss: string;
  statusType: "success" | "warning" | "danger" | "info";
  statusText: string;
}

/** 当前能力摘要（含默认参数回显） */
const capability = ref<SpeedTestCapability | null>(null);

/** 目标清单（内网 + 互联网） */
const targets = ref<SpeedTestTarget[]>([]);

/** 目标清单是否在途 */
const targetsLoading = ref(false);

/** 首载完成（含失败）：区分「还没拉过」与「确实为空」 */
const bootstrapped = ref(false);

/** 能力摘要加载失败原因 */
const loadError = ref<string | null>(null);

/** 执行中的测速请求 */
const running = ref(false);

/** 最近一次报告 */
const report = ref<SpeedTestReport | null>(null);

/** 执行失败原因（后端明确错误，如未装配原生能力） */
const runError = ref<string | null>(null);

/** 方向覆盖（null = 用后端默认） */
const direction = ref<SpeedTestDirection | null>(null);

/** 模式覆盖（null = 用后端默认） */
const mode = ref<SpeedTestMode | null>(null);

/** 时长覆盖（秒） */
const durationSeconds = ref<number | null>(null);

/** 并发覆盖 */
const parallelism = ref<number | null>(null);

/** 是否一并测互联网目标 */
const withInternet = ref(true);

/**
 * 有效方向（后端默认优先，前端未覆盖时用摘要里的默认值）。
 */
const effectiveDirection = computed<SpeedTestDirection>(
  () => direction.value ?? capability.value?.direction ?? "down",
);

/**
 * 有效模式。
 */
const effectiveMode = computed<SpeedTestMode>(() => mode.value ?? capability.value?.mode ?? "per-ip");

/**
 * 发起测速：参数留空传后端用配置默认值；后端未装配原生能力时明确报错，不做降级假数据。
 */
async function onRun(): Promise<void> {
  if (running.value) return;
  running.value = true;
  runError.value = null;
  try {
    report.value = await runSpeedTest({
      withInternet: withInternet.value,
      durationSeconds: durationSeconds.value ?? undefined,
      direction: direction.value ?? undefined,
      mode: mode.value ?? undefined,
      parallelism: parallelism.value ?? undefined,
    });
  } catch (e) {
    runError.value = e instanceof Error ? e.message : "测速请求失败，请稍后重试";
  } finally {
    running.value = false;
  }
}

/** 刷新能力摘要与目标清单 */
async function reload(): Promise<void> {
  targetsLoading.value = true;
  loadError.value = null;
  try {
    const [cap, list] = await Promise.all([fetchSpeedTestCapability(), fetchSpeedTestTargets()]);
    capability.value = cap;
    targets.value = list;
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : "能力摘要加载失败，请稍后重试";
  } finally {
    bootstrapped.value = true;
    targetsLoading.value = false;
  }
}

/** 结果表行（状态文案 + 类型收敛到这里，模板不重复判） */
const reportRows = computed<ReportRow[]>(() =>
  (report.value?.results ?? []).map((r: SpeedTestResult) => ({
    label: r.label || r.ip,
    address: `${r.ip}:${r.port}`,
    category: r.category,
    mbits: r.status === "SUCCESS" ? r.mbitsPerSecond.toFixed(2) : "—",
    jitter: r.jitterMillis != null ? `${r.jitterMillis.toFixed(1)} ms` : "—",
    loss: `${r.lossPercent.toFixed(1)}%`,
    statusType: r.status === "SUCCESS" ? "success" : r.status === "FAILED" ? "danger" : "warning",
    statusText: r.status === "SUCCESS" ? "成功" : r.status === "FAILED" ? "失败" : "不支持",
  })),
);

/** 报告表列（ReTable 契约：prop/label） */
const columns: ReTableColumn[] = [
  { prop: "label", label: "目标", minWidth: 180 },
  { prop: "address", label: "地址", width: 170 },
  { prop: "category", label: "分类", width: 90 },
  { prop: "mbits", label: "吞吐量 (Mbit/s)", width: 140, align: "right" },
  { prop: "jitter", label: "抖动", width: 100, align: "right" },
  { prop: "loss", label: "丢包", width: 90, align: "right" },
  { prop: "status", label: "状态", width: 90 },
];

/** 分类列文案（LAN/INTERNET 直显） */
function categoryText(row: ReportRow): string {
  return row.category === "LAN" ? "内网" : "互联网";
}

/** 互联网目标数（能力摘要口径） */
const internetCount = computed(() => capability.value?.internetCount ?? 0);

/** 总计模式汇总（per-ip 模式汇总为空，只展示明细） */
const showSummary = computed(() => effectiveMode.value === "total" && report.value?.summary != null);

onMounted(reload);
</script>

<template>
  <div class="st-wrap">
    <!-- 首载骨架：与真实面板同盒形，不在数据到达前闪「无目标」假空态 -->
    <ReSkeleton v-if="!bootstrapped" :rows="5" class="st-skeleton" />

    <!-- 整表失败：真实原因 + 重试，不伪造能力状态 -->
    <ReErrorState
      v-else-if="loadError"
      title="测速能力加载失败"
      :description="loadError"
      :retry-text="'重新加载'"
      @retry="reload"
    />

    <template v-else-if="capability">
      <!-- 未装配原生测速实现：如实说明，不展示可运行的假控件 -->
      <ReErrorState
        v-if="!capability.supported"
        title="测速原生能力未装配"
        description="请安装 utils-support-native-iperf 制品并重启后端后使用；当前不会展示任何模拟结果。"
        :retry-text="'重新检测'"
        @retry="reload"
      />

      <div v-else class="st-body">
        <!-- 参数区：方向 / 模式 / 时长 / 并发 / 互联网开关，回显后端默认值 -->
        <div class="st-band">
          <div class="st-band__group">
            <span class="st-band__label">方向</span>
            <ReSegmented
              :model-value="effectiveDirection"
              :options="directionOptions"
              size="small"
              @update:model-value="(v) => (direction = v as SpeedTestDirection)"
            />
          </div>
          <div class="st-band__group">
            <span class="st-band__label">输出</span>
            <ReSegmented
              :model-value="effectiveMode"
              :options="modeOptions"
              size="small"
              @update:model-value="(v) => (mode = v as SpeedTestMode)"
            />
          </div>
          <div class="st-band__group">
            <span class="st-band__label">时长（秒）</span>
            <ReInputNumber
              v-model="durationSeconds"
              :min="1"
              :max="300"
              :step="1"
              size="small"
              placeholder="默认"
            />
          </div>
          <div class="st-band__group">
            <span class="st-band__label">并发</span>
            <ReInputNumber
              v-model="parallelism"
              :min="1"
              :max="64"
              :step="1"
              size="small"
              placeholder="默认"
            />
          </div>
          <div class="st-band__group">
            <span class="st-band__label">含互联网目标</span>
            <ReSwitch v-model="withInternet" />
          </div>
          <!-- 操作按钮统一右对齐 -->
          <div class="st-band__actions">
            <ReButton type="primary" :loading="running" @click="onRun">开始测速</ReButton>
          </div>
        </div>

        <!-- 目标概览：内网已配置 + 互联网实时解析数 -->
        <div class="st-panels">
          <div class="st-panel">
            <div class="st-panel__head">
              <span>内网目标</span>
              <ReTag type="info" effect="light" round>{{ targets.length }} 个</ReTag>
            </div>
            <ReSkeleton v-if="targetsLoading" :rows="3" />
            <ul v-else-if="targets.length" class="st-list">
              <li v-for="t in targets.filter((x) => x.category === 'LAN')" :key="`${t.ip}:${t.port}`">
                <span class="st-list__label">{{ t.label || t.ip }}</span>
                <span class="st-list__addr">{{ t.ip }}:{{ t.port }}</span>
              </li>
              <li v-if="!targets.some((x) => x.category === 'LAN')" class="st-list__empty">
                未配置内网目标（ms_monitor_config 的 speedtest.lan.targets）
              </li>
            </ul>
            <div v-else class="st-panel__empty">正在解析目标…</div>
          </div>
          <div class="st-panel">
            <div class="st-panel__head">
              <span>互联网目标</span>
              <ReTag type="success" effect="light" round>{{ internetCount }} 个</ReTag>
            </div>
            <div class="st-panel__hint">
              已启用实时解析（CSV 目录经 Redis 缓存，5 分钟刷新）；关闭「含互联网目标」可只测内网。
            </div>
          </div>
        </div>

        <!-- 报告区：执行失败走真实错误；总计模式额外展示汇总 -->
        <div v-if="runError" class="st-run-error">
          <ReErrorState
            title="测速未执行"
            :description="runError"
            :retry-text="'重试'"
            @retry="onRun"
          />
        </div>
        <div v-else-if="report" class="st-report">
          <div v-if="showSummary" class="st-summary">
            <div class="st-summary__item">
              <span class="st-summary__label">合计吞吐</span>
              <span class="st-summary__value">{{ report.summary!.aggregateMbitsPerSecond.toFixed(2) }} Mbit/s</span>
            </div>
            <div class="st-summary__item">
              <span class="st-summary__label">平均吞吐</span>
              <span class="st-summary__value">{{ report.summary!.averageMbitsPerSecond.toFixed(2) }} Mbit/s</span>
            </div>
            <div class="st-summary__item">
              <span class="st-summary__label">成功 / 失败</span>
              <span class="st-summary__value">{{ report.summary!.success }} / {{ report.summary!.failed }}</span>
            </div>
          </div>
          <ReTable
            :data="reportRows"
            :columns="columns"
            engine="element"
            size="small"
            :pagination="false"
            :toolbar="false"
          >
            <template #col-category="{ row }">
              <ReTag type="info" effect="light" round>{{ categoryText(row) }}</ReTag>
            </template>
            <template #col-status="{ row }">
              <ReTag :type="row.statusType" effect="light" round>{{ row.statusText }}</ReTag>
            </template>
          </ReTable>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.st-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-4, 12px);
  padding: var(--space-4, 12px);
  color: var(--text-primary, var(--el-text-color-primary));
}

.st-skeleton {
  width: 100%;
}

.st-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-4, 12px);
}

.st-band {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-4, 12px) var(--space-6, 24px);
  padding: var(--space-4, 12px);
  border: 1px solid var(--border-color, var(--el-border-color));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-card, var(--el-bg-color));
}

.st-band__group {
  display: flex;
  align-items: center;
  gap: var(--space-2, 8px);
}

.st-band__label {
  font-size: 13px;
  color: var(--text-secondary, var(--el-text-color-secondary));
  white-space: nowrap;
}

.st-band__actions {
  margin-left: auto;
}

.st-panels {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
  gap: var(--space-4, 12px);
}

@media (max-width: 900px) {
  .st-panels {
    grid-template-columns: 1fr;
  }
}

.st-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-2, 8px);
  padding: var(--space-4, 12px);
  border: 1px solid var(--border-color, var(--el-border-color));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-card, var(--el-bg-color));
  min-height: 120px;
}

.st-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
}

.st-panel__hint {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
  line-height: 1.6;
}

.st-panel__empty {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.st-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow-y: auto;
}

.st-list li {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3, 12px);
  font-size: 13px;
}

.st-list__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.st-list__addr {
  color: var(--text-secondary, var(--el-text-color-secondary));
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.st-list__empty {
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.st-report {
  display: flex;
  flex-direction: column;
  gap: var(--space-3, 12px);
  padding: var(--space-4, 12px);
  border: 1px solid var(--border-color, var(--el-border-color));
  border-radius: var(--radius-md, 8px);
  background: var(--bg-card, var(--el-bg-color));
}

.st-summary {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-6, 24px);
}

.st-summary__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.st-summary__label {
  font-size: 12px;
  color: var(--text-secondary, var(--el-text-color-secondary));
}

.st-summary__value {
  font-size: 16px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.st-run-error {
  padding: var(--space-4, 12px);
}
</style>