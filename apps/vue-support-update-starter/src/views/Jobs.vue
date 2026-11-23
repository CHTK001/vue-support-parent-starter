<template>
  <div class="up-page">
    <div class="up-toolbar">
      <el-button type="primary" @click="createCheck">检查更新</el-button>
      <el-button @click="createUpdate">下载全部更新</el-button>
      <span class="up-msg" :class="msgCls">{{ jobMsg }}</span>
    </div>

    <el-card shadow="never">
      <el-table :data="jobs" v-loading="loading" empty-text="暂无任务。检查 / 更新 / 下载类操作会在这里显示实时进度。">
        <el-table-column prop="id" label="ID" width="150" show-overflow-tooltip />
        <el-table-column prop="type" label="类型" width="130" />
        <el-table-column label="标题" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">{{ row.title }}</template>
        </el-table-column>
        <el-table-column label="状态" width="170">
          <template #default="{ row }">
            <el-tag :type="jobStateTagType(row.state)" size="small">{{ row.state }}</el-tag>
            <div v-if="row.error" class="up-meta up-err">{{ row.error }}</div>
          </template>
        </el-table-column>
        <el-table-column label="进度" width="190">
          <template #default="{ row }">
            <el-progress
              :percentage="row.progress < 0 ? 0 : row.progress"
              :status="progressStatus(row.state)"
              :stroke-width="8"
            />
            <span class="up-meta">{{ progressText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="消息" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">{{ row.message || '-' }}</template>
        </el-table-column>
        <el-table-column label="时间" width="180">
          <template #default="{ row }">
            <div>{{ fmtTime(row.startedAt || row.createdAt) }}</div>
            <div v-if="row.finishedAt" class="up-meta">{{ fmtTime(row.finishedAt) }}</div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="130" fixed="right">
          <template #default="{ row }">
            <el-button v-if="jobCancellable(row)" link type="danger" @click="cancel(row.id)">取消</el-button>
            <el-button link type="primary" @click="showJob(row.id)">日志</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-card shadow="never" class="up-sched-card">
      <div class="up-card-title">定时自动检查</div>
      <div class="up-toolbar">
        <span class="up-label">启用定时检查</span>
        <el-switch v-model="sched.enabled" />
        <span class="up-label" style="margin-left: 16px">间隔（分钟）</span>
        <el-input-number v-model="sched.intervalMinutes" :min="1" :max="10080" :step="30" />
        <el-button type="primary" @click="saveSched">保存定时设置</el-button>
      </div>
      <div class="up-sub">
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
            <el-tag :type="jobStateTagType(current.state)" size="small">{{ current.state }}</el-tag>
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
 */
import { onMounted, onUnmounted, reactive, ref } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { getJobs, getJob, createJob, cancelJob, getSchedule, saveSchedule, type Job, type ScheduleInfo } from "@/api/update";
import { errMsg } from "@/api/http";
import { jobStateTagType, jobCancellable, fmtTime } from "@/utils/tags";

const jobs = ref<Job[]>([]);
const loading = ref(false);
const jobMsg = ref("");
const msgCls = ref("");

const sched = reactive({ enabled: false, intervalMinutes: 360 });
const schedInfo = ref<ScheduleInfo>({ enabled: false, intervalMinutes: 360 });

const logVisible = ref(false);
const current = ref<Job | null>(null);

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
  try {
    const j = await createJob({ type: "check" });
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
    await loadJobs();
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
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
  try {
    const j = await createJob({ type: "update" });
    jobMsg.value = "已提交任务 " + j.id + "：" + j.title;
    msgCls.value = "ok";
    await loadJobs();
  } catch (e) {
    jobMsg.value = "提交失败: " + errMsg(e);
    msgCls.value = "err";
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
  color: var(--el-text-color-secondary);
}
.up-sched-card {
  margin-top: 14px;
}
.up-log {
  background: var(--el-fill-color-darker);
  color: var(--el-text-color-primary);
  padding: 14px;
  border-radius: 8px;
  overflow: auto;
  font-size: 12px;
  max-height: 420px;
  margin: 0;
}
</style>
