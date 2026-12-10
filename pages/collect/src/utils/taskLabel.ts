/**
 * 采集结果 / 检索结果的「运行 ID → 运行编号」映射。
 *
 * <p>结果表只存 `collectRecordTaskId`（数据库主键），把裸 ID 当名称显示既不符合
 * 「UI 只显示业务名称」的口径，也看不出这是哪次运行。运行表里有业务编号
 * `collectTaskNo`，但结果接口不下发它，所以这里按 taskId 精确补齐：</p>
 *
 * - 用 `/task/detail` 逐个取编号（比拉台账分页准：老运行不会因为不在最近一页而漏掉）；
 * - 同一批并发上限 4，结果缓存 10 分钟（运行编号生成后不再变）；
 * - 取不到时返回空串，由调用方显示「运行信息不可用」，**不回退成裸 ID**；
 * - 单页最多补 `MAX_LOOKUP` 个，超出说明列表页太大，应改为后端下发编号。
 *
 * 说明：后端结果接口补上 `collectRecordTaskNo` 后可整体删除本文件。
 */
import { getTask } from "../api/collectApi";

/** 单次补名最多查多少个任务；再多说明该由后端下发编号 */
const MAX_LOOKUP = 60;
/** 并发上限：结果页一屏 20 行，4 路并发已足够，不把详情接口打成串 */
const CONCURRENCY = 4;
/** 缓存过期时间：运行编号一旦生成不再变化，长缓存只为省掉重复请求 */
const CACHE_TTL_MS = 10 * 60 * 1000;

const cache = new Map<number, { no: string; at: number }>();
/** 正在查询的 taskId → 共享同一个请求，避免同一行重复打详情接口 */
const inflight = new Map<number, Promise<void>>();

function cached(taskId: number): string | null {
  const hit = cache.get(taskId);
  if (!hit) {
    return null;
  }
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(taskId);
    return null;
  }
  return hit.no;
}

async function loadOne(taskId: number): Promise<void> {
  try {
    const task = await getTask(taskId);
    const no = task?.collectTaskNo;
    if (no) {
      cache.set(taskId, { no: String(no), at: Date.now() });
    }
  } catch {
    // 单条取不到不影响整页：调用方按缺映射显示占位
  }
}

/**
 * 补齐一批运行编号。
 *
 * @param taskIds 当前页出现的结果行任务 ID
 */
export async function ensureTaskNos(taskIds: number[]): Promise<void> {
  const targets = [...new Set(taskIds.filter(id => Number.isFinite(id) && id > 0))]
    .filter(id => cached(id) === null)
    .slice(0, MAX_LOOKUP);
  if (!targets.length) {
    return;
  }
  const reused = targets
    .map(id => inflight.get(id))
    .filter((task): task is Promise<void> => Boolean(task));
  const fresh = targets.filter(id => !inflight.has(id));
  const workers: Promise<void>[] = [];
  for (let i = 0; i < fresh.length; i += CONCURRENCY) {
    const chunk = fresh.slice(i, i + CONCURRENCY);
    for (const id of chunk) {
      const task = loadOne(id).finally(() => inflight.delete(id));
      inflight.set(id, task);
      workers.push(task);
    }
    await Promise.all(chunk.map(id => inflight.get(id) ?? Promise.resolve()));
  }
  await Promise.all([...reused, ...workers]);
}

/** 读运行编号；没有映射时返回空串（调用方据此显示占位，不显示裸 ID） */
export function taskNoOf(taskId: unknown): string {
  const id = Number(taskId);
  if (!Number.isFinite(id)) {
    return "";
  }
  return cached(id) ?? "";
}

/** 「运行信息不可用」占位，与「名称取不到就明确占位」的展示口径一致 */
export const TASK_NO_PLACEHOLDER = "运行信息不可用";
