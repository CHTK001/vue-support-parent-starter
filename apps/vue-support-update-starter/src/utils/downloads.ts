/**
 * 跨页下载任务状态
 *
 * 单软件下载、批量更新、已安装软件的「下载对应版本」都以「任务」提交
 * （后端 /api/jobs/create）：任务页可见进度与日志，各业务页按状态键共享
 * 「下载中 / 安装中」——切页 / 回退都不丢，直到任务完成或取消。
 *
 * 状态是模块级单例（reactive），不随页面组件挂载卸载销毁；轮询在终态自动停止。
 */
import { reactive } from "vue";
import { getJob, type Job } from "@/api/update";
import { fetchJobsSnapshot, rememberJob, submitJob } from "./jobs";

/** 一个正在跟踪的下载任务 */
export interface TrackedDownload {
  jobId: string;
  /** 软件名（后端下载目标；已安装页为 matchedType） */
  name: string;
  version?: string | null;
  /** 任务状态（QUEUED / RUNNING / DONE / FAILED / CANCELLED） */
  state: string;
  message?: string;
  /** 下载完成后是否静默安装 */
  install?: boolean;
  /** 包源标识（重新打开页面按任务 params 还原状态时用） */
  source?: string;
}

export const downloads = reactive({
  /** 状态键 → 正在进行的任务（终态后移除） */
  active: {} as Record<string, TrackedDownload>,
  /** 任务结算计数：页面 watch 它来刷新清单（下载完成会改变软件状态） */
  settled: 0,
});

/** 状态键 → 轮询定时器（终态或重新提交时清理，避免重复轮询） */
const timers: Record<string, number> = {};

/** 终态集合：这些状态下不再需要跟踪 */
function isTerminal(state: string): boolean {
  return state === "DONE" || state === "FAILED" || state === "CANCELLED";
}

/** 该状态键当前是否有任务在跑（页面行级 loading 依据） */
export function isDownloading(key: string): boolean {
  return !!downloadFor(key);
}

/** 正在下载的软件数（统计条用） */
export function activeDownloadCount(): number {
  return new Set(Object.values(downloads.active).map((task) => task.jobId || task.name)).size;
}

/** 状态键 → 当前任务的展示文案（无任务时返回空串） */
export function downloadLabel(key: string): string {
  const t = downloadFor(key);
  if (!t) return "";
  if (t.state === "SUBMITTING") return "提交中";
  if (t.state === "QUEUED") return "排队中";
  return t.install ? "下载 / 安装中" : "下载中";
}

/** 按多个状态键取任务（同一次会话用行级键，重载后按软件名键恢复） */
export function downloadFor(...keys: Array<string | null | undefined>): TrackedDownload | undefined {
  for (const k of keys) {
    if (k && downloads.active[k]) return downloads.active[k];
    const task = Object.values(downloads.active).find((item) => item.name === k);
    if (task) return task;
  }
  return undefined;
}

/** 轮询单任务，直到终态（失败的取任务详情异常忽略，下一拍重试） */
function poll(jobId: string, key: string) {
  const tick = async () => {
    try {
      const j: Job = await getJob(jobId);
      const cur = downloads.active[key];
      if (!cur || cur.jobId !== jobId) return;
      rememberJob(j);
      cur.state = j.state;
      cur.message = j.message;
      if (isTerminal(j.state)) {
        delete timers[key];
        delete downloads.active[key];
        downloads.settled++;
        return;
      }
    } catch {
      /* 后端重启瞬间取不到任务：下一拍再试 */
    }
    if (downloads.active[key]?.jobId !== jobId) return;
    timers[key] = window.setTimeout(tick, 1500);
  };
  timers[key] = window.setTimeout(tick, 1000);
}

/** 提交下载任务的选项 */
export interface StartDownloadOptions {
  /** 下载完成后静默安装（MSI / 可判定参数的安装程序） */
  install?: boolean;
  /** 跨页状态键：默认=软件名；已安装页用「行唯一键」，避免同类型多行互相覆盖 loading */
  key?: string;
  /** 包源标识（npm / maven / winget …）：决定后端走哪个 SPI 源下载与安装 */
  source?: string;
}

/**
 * 提交单软件下载任务（version 为空 = 最新版）。
 *
 * 同一状态键已有任务在跑时不重复提交，直接返回 null（按钮已按 isDownloading 置 loading）。
 */
export async function startDownloadJob(
  name: string,
  version?: string | null,
  opts: StartDownloadOptions = {},
): Promise<Job | null> {
  const key = opts.key || name;
  if (downloadFor(key, name)) return null;
  downloads.active[key] = {
    jobId: "", name, version, state: "SUBMITTING", install: !!opts.install, source: opts.source,
  };
  let j: Job;
  try {
    j = await submitJob({
      type: "download", name, version: version || undefined, install: opts.install, source: opts.source,
    });
  } catch (error) {
    delete downloads.active[key];
    throw error;
  }
  if (isTerminal(j.state)) {
    delete downloads.active[key];
    downloads.settled++;
    return j;
  }
  downloads.active[key] = {
    jobId: j.id,
    name,
    version: version || null,
    state: j.state,
    install: !!opts.install,
    source: opts.source,
  };
  if (timers[key]) window.clearTimeout(timers[key]);
  poll(j.id, key);
  return j;
}

/** 从真实任务参数恢复运行中的下载；不依赖浏览器伪造或持久化的任务进度。 */
export async function restoreDownloadJobs() {
  const jobs = await fetchJobsSnapshot();
  for (const job of jobs) {
    const name = job.params?.name;
    if (job.type !== "download" || !name || isTerminal(job.state) || downloadFor(name)) continue;
    downloads.active[name] = {
      jobId: job.id,
      name,
      version: job.params?.version,
      state: job.state,
      message: job.message,
      install: job.params?.install === "true",
      source: job.params?.source,
    };
    poll(job.id, name);
  }
}
