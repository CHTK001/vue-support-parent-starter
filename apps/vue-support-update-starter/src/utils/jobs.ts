/** 页面之间共享后端任务快照；提交成功即可显示，无需等待下一帧 SSE。 */
import { reactive } from "vue";
import { createJob, getJobs, type Job, type JobCreateBody } from "@/api/update";

export const taskState = reactive({
  jobs: [] as Job[],
  lastCreatedId: "",
});

let revision = 0;
const awaitingSnapshot = new Set<string>();

export function rememberJob(job: Job) {
  revision++;
  const index = taskState.jobs.findIndex((item) => item.id === job.id);
  if (index < 0) taskState.jobs.unshift(job);
  else taskState.jobs[index] = { ...taskState.jobs[index], ...job, logs: job.logs ?? taskState.jobs[index].logs };
}

export function acceptJobsSnapshot(jobs: Job[]) {
  revision++;
  const ids = new Set(jobs.map((job) => job.id));
  for (const id of ids) awaitingSnapshot.delete(id);
  const submitted = taskState.jobs.filter((job) => awaitingSnapshot.has(job.id));
  const previous = new Map(taskState.jobs.map((job) => [job.id, job]));
  taskState.jobs = [...submitted, ...jobs.map((job) => {
    const old = previous.get(job.id);
    return old ? { ...old, ...job, logs: job.logs ?? old.logs } : job;
  })];
}

/** 首屏 HTTP 快照若晚于 SSE 或任务提交返回，放弃该旧响应。 */
export async function fetchJobsSnapshot() {
  const startedAt = revision;
  const jobs = (await getJobs()) || [];
  if (startedAt === revision) acceptJobsSnapshot(jobs);
  return taskState.jobs;
}

export async function submitJob(body: JobCreateBody): Promise<Job> {
  const job = await createJob(body);
  awaitingSnapshot.add(job.id);
  rememberJob(job);
  taskState.lastCreatedId = job.id;
  return job;
}
