<template>
  <div class="up-page">
    <!-- 顶部渐变缎带：标题 + 全局操作 + 五项任务指标 -->
    <section class="up-ribbon">
      <div class="up-ribbon-top">
        <div class="up-ribbon-head">
          <h2 class="up-ribbon-title">任务 / 定时</h2>
          <p class="up-ribbon-sub">检查 / 更新任务进度 · 取消 · 定时自动检查</p>
        </div>
        <div class="up-ribbon-actions">
          <el-button class="up-ghost-btn" :loading="checkSubmitting" @click="createCheck">检查更新</el-button>
          <el-button class="up-solid-btn" :loading="updateSubmitting" @click="createUpdate">下载全部更新</el-button>
        </div>
      </div>

      <div class="up-kpis">
        <div class="up-kpi">
          <span class="up-kpi-value">{{ counts.all }}</span>
          <span class="up-kpi-label">全部任务</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ counts.queued }}</span>
          <span class="up-kpi-label">排队中</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ counts.running }}</span>
          <span class="up-kpi-label">运行中</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ counts.done }}</span>
          <span class="up-kpi-label">已完成</span>
        </div>
        <div class="up-kpi">
          <span class="up-kpi-value">{{ counts.failed }}</span>
          <span class="up-kpi-label">失败</span>
        </div>
      </div>
    </section>

    <!-- 过滤条：状态筛选 + 轮询说明 + 操作消息 -->
    <el-card shadow="never" class="up-filter-card">
      <div class="up-toolbar">
        <el-select v-model="filterState" class="up-state" placeholder="全部状态" clearable>
          <el-option label="排队中" value="QUEUED" />
          <el-option label="运行中" value="RUNNING" />
          <el-option label="已完成" value="DONE" />
          <el-option label="失败" value="FAILED" />
          <el-option label="已取消" value="CANCELLED" />
        </el-select>
        <span class="up-meta">{{ filteredJobs.length }} / {{ jobs.length }} 个任务 · 每 2 秒自动刷新</span>
        <span class="up-msg" :class="msgCls">{{ jobMsg }}</span>
      </div>
    </el-card>

    <!-- 数据卡：任务列表（ReTable），行悬停展开「取消 / 日志」 -->
    <el-card shadow="never" class="up-data-card">
      <div class="up-table-wrap">
        <ReTable
          :data="jobRows"
          :columns="jobColumns"
          :loading="loading"
          :settings="{ border: false }"
          :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
          empty-text="暂无任务。检查 / 更新 / 下载类操作会在这里显示实时进度。"
          :layout-table="{ fill: true }"
          table-id="update-jobs"
        >
          <template #col-state="{ row }">
            <span class="up-st">
              <i class="up-dot" :class="jobStateDot(stateOf(row))" />
              {{ jobStateText(stateOf(row)) }}
            </span>
            <div v-if="asJob(row).error" class="up-meta up-err">{{ asJob(row).error }}</div>
          </template>
          <template #col-progress="{ row }">
            <el-progress
              :percentage="Math.max(0, asJob(row).progress)"
              :status="progressStatus(stateOf(row))"
              :stroke-width="8"
            />
            <span class="up-meta">{{ progressText(asJob(row)) }}</span>
          </template>
          <template #col-time="{ row }">
            <div>{{ fmtTime(timeOf(row)) }}</div>
            <div v-if="asJob(row).finishedAt" class="up-meta">{{ fmtTime(asJob(row).finishedAt) }}</div>
          </template>
          <template #col-ops="{ row }">
            <span class="up-row-actions">
              <el-button v-if="jobCancellable(stateOf(row))" link type="danger" size="small" @click="cancel(asJob(row).id)">取消</el-button>
              <el-button link type="primary" size="small" @click="showJob(asJob(row).id)">日志</el-button>
            </span>
          </template>
        </ReTable>
      </div>
    </el-card>

    <!-- 定时自动检查：同样是数据卡（组件自带内边距，不再外包一层） -->
    <el-card shadow="never" class="up-data-card up-sched-card">
      <template #header>
        <span class="up-sched-title">定时自动检查</span>
      </template>
      <div class="up-toolbar">
        <span class="up-label">启用定时检查</span>
        <el-switch v-model="sched.enabled" />
        <span class="up-label">间隔（分钟）</span>
        <el-input-number v-model="sched.intervalMinutes" :min="1" :max="10080" :step="30" />
        <el-button type="primary" @click="saveSched">保存定时设置</el-button>
      </div>
      <div class="up-sub up-sched-info">
        上次自动检查: {{ schedInfo.lastAutoCheckAt ? fmtTime(schedInfo.lastAutoCheckAt) : '尚未执行' }}
        <template v-if="schedInfo.lastAutoCheckSummary"><br />结果: {{ schedInfo.lastAutoCheckSummary }}</template>
        <br />{{ schedInfo.nextCheckAt ? '下次检查: ' + fmtTime(schedInfo.nextCheckAt) : '（未启用）' }}
      </div>
    </el-card>

    <!-- 任务日志弹窗（原静态页 alert 的等价弹窗） -->
    <el-dialog v-model="logVisible" :title="'任务日志：' + (current?.id || '')" width="760px" top="6vh">
      <template v-if="current">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="标题">{{ current.title }}</el-descriptions-item>
          <el-descriptions-item label="状态">
            <span class="up-st">
              <i class="up-dot" :class="jobStateDot(current.state)" />
              {{ jobStateText(current.state) }}
            </span>
          </el-descriptions-item>
          <el-descriptions-item label="错误" :span="2">
            <span class="up-mono">{{ current.error || '-' }}</span>
          </el-descriptions-item>
        </el-descriptions>
        <div class="up-sub" style="margin-top: 12px">--- 日志（最近 {{ (current.logs || []).length }} 条）---</div>
        <pre class="up-log">{{ (current.logs || []).join('\n') || '（无）' }}</pre>
      </template>
      <template #footer>
        <el-button @click="logVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
/**
 * 任务 / 定时页
 *
 * 对应旧静态页 tab-jobs：任务列表 2s 轮询（仅本页激活时）、进度条、取消
 * （仅 QUEUED/RUNNING）、日志弹窗；顶部「检查 / 更新」按钮；定时设置卡
 * （GET/POST /api/schedule）。
 *
 * 指标为任务列表的真实状态计数；状态以圆点 + 中文文案呈现（指挥台风格）。
 */
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { getJobs, getJob, createJob, cancelJob, getSchedule, saveSchedule, type Job, type ScheduleInfo } from "@/api/update";
import { errMsg } from "@/api/http";
import { jobCancellable, jobStateDot, jobStateText, fmtTime } from "@/utils/tags";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

const jobs = ref<Job[]>([]);
const loading = ref(false);
const checkSubmitting = ref(false);
const updateSubmitting = ref(false);
const jobMsg = ref("");
const msgCls = ref("");

// ---------- ReTable 列定义与行工具（插槽行是 Record<string, unknown>，经工具函数收窄） ----------

const jobRows = computed(() => filteredJobs.value as unknown as Record<string, unknown>[]);

const jobColumns = computed<ReTableColumn[]>(() => [
  { prop: "id", label: "ID", width: 140, showOverflowTooltip: true },
  { prop: "type", label: "类型", width: 110 },
  { prop: "title", label: "标题", minWidth: 180, showOverflowTooltip: true },
  { prop: "state", label: "状态", width: 150 },
  { prop: "progress", label: "进度", width: 170 },
  {
    prop: "message",
    label: "消息",
    minWidth: 180,
    showOverflowTooltip: true,
    formatter: (row) => asJob(row).message || "-",
  },
  { prop: "time", label: "时间", width: 160 },
  { prop: "ops", label: "操作", width: 120, align: "right", fixed: "right" },
]);

function asJob(row: unknown): Job {
  return row as Job;
}

function stateOf(row: unknown): string {
  return (row as Job).state || "";
}

function timeOf(row: unknown): string {
  const j = row as Job;
  return j.startedAt || j.createdAt || "";
}

const sched = reactive({ enabled: false, intervalMinutes: 360 });
const schedInfo = ref<ScheduleInfo>({ enabled: false, intervalMinutes: 360 });

const logVisible = ref(false);
const current = ref<Job | null>(null);

/** 本地状态筛选（不发请求，仅收窄已加载任务） */
const filterState = ref("");
const filteredJobs = computed(() => {
  const s = filterState.value || "";
  return s ? jobs.value.filter((j) => j.state === s) : jobs.value;
});

/** 任务状态计数（真实列表聚合） */
const counts = computed(() => ({
  all: jobs.value.length,
  queued: jobs.value.filter((j) => j.state === "QUEUED").length,
  running: jobs.value.filter((j) => j.state === "RUNNING").length,
  done: jobs.value.filter((j) => j.state === "DONE").length,
  failed: jobs.value.filter((j) => j.state === "FAILED").length,
}));

let timer: ReturnType<typeof setInterval> | null = null;

/** 进度文本：progress=-1 表示无进度；total>0 时附计数 */
function progressText(j: Job): string {
  const pct = j.progress < 0 ? "—" : j.progress + "%";
  const cnt = j.total > 0 ? "（" + j.done + "/" + j.total + "）" : "";
  return pct + cnt;
}

/** 进度条状态色 */
function progressStatus(state: Job["state"]): "success" | "exception" | "warning" | undefined {
  if (state === "DONE") return "success";
  if (state === "FAILED") return "exception";
  if (state === "CANCELLED") return "warning";
  return undefined;
}

async function loadJobs() {
  try {
    jobs.value = (await getJobs()) || [];
  } catch {
    /* 轮询失败静默（后端重启瞬间） */
  }
}

async function loadSchedule() {
  try {
    const s = await getSchedule();
    schedInfo.value = s;
    sched.enabled = !!s.enabled;
    sched.intervalMinutes = s.intervalMinutes ?? 360;
  } catch (e) {
    jobMsg.value = "定时设置加载失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 提交全量检查任务 */
async function createCheck() {
  checkSubmitting.value = true;
  try {
    const j = await createJob({ type: "check" });
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
    await loadJobs();
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    checkSubmitting.value = false;
  }
}

/** 提交全量更新任务（需确认） */
async function createUpdate() {
  try {
    await ElMessageBox.confirm("确认提交下载全部更新任务？将逐项联网解析并下载新版本安装包。", "下载全部更新", {
      type: "warning",
      confirmButtonText: "确认提交",
      cancelButtonText: "取消",
    });
  } catch {
    return; // 用户取消
  }
  updateSubmitting.value = true;
  try {
    const j = await createJob({ type: "update" });
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
    await loadJobs();
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
  } finally {
    updateSubmitting.value = false;
  }
}

/** 取消任务 */
async function cancel(id: string) {
  try {
    const r = await cancelJob(id);
    jobMsg.value = r.message;
    msgCls.value = r.cancelled ? "ok" : "err";
    await loadJobs();
  } catch (e) {
    jobMsg.value = "取消失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

/** 打开任务日志弹窗 */
async function showJob(id: string) {
  try {
    current.value = await getJob(id);
    logVisible.value = true;
  } catch (e) {
    ElMessage.error("查询失败: " + errMsg(e));
  }
}

/** 保存定时设置 */
async function saveSched() {
  try {
    const s = await saveSchedule({ enabled: sched.enabled, intervalMinutes: sched.intervalMinutes });
    jobMsg.value = "定时设置已保存";
    msgCls.value = "ok";
    if (s) schedInfo.value = s;
    await loadSchedule();
  } catch (e) {
    jobMsg.value = "保存失败: " + errMsg(e);
    msgCls.value = "err";
  }
}

onMounted(() => {
  loadJobs();
  loadSchedule();
  // 2s 轮询，仅本视图存活期间运行（路由切走即卸载）
  timer = setInterval(() => {
    loadJobs();
  }, 2000);
});

onUnmounted(() => {
  if (timer) clearInterval(timer);
  timer = null;
});
</script>

<style scoped>
.up-label {
  font-size: 13px;
  color: var(--text-secondary);
}

.up-state {
  width: 150px;
}

.up-sched-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

/* 定时卡采用带表头的数据卡：内边距由 el-card 自身提供（压过数据卡的 0 内边距） */
.el-card.up-sched-card {
  --el-card-padding: 14px;
}

.up-sched-info {
  margin: 10px 0 0;
}

.up-log {
  background: var(--el-fill-color-darker);
  color: var(--el-text-color-primary);
  padding: 14px;
  border-radius: var(--radius-md);
  overflow: auto;
  font-size: 12px;
  max-height: 420px;
  margin: 0;
}
</style>