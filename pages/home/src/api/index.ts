/**
 * @pages/home —— AI 图像生成工作台 API。
 *
 * <p>真实对接后端 {@code /v2/ai/generate/*}（与 @pages/ai 的 generate.api.ts
 * 同一套后端契约；本包自带轻量实现，走 @repo/utils 的 http + unwrapResult，
 * 不反向依赖 pages/ai）。</p>
 *
 * <p>内联媒体地址（{@code /v2/ai/generate/tasks/{id}/media/{i}}）<b>已含 /v2
 * 前缀</b>，取图时不能再拼 baseURL；且地址不带令牌，需走 blob 加载器附
 * Authorization 头取字节，见 {@link ../utils/authImage.ts}。</p>
 */
import { http, unwrapResult } from "@repo/utils";

/** 模型级生成参数（后端 capabilities[].generate 节点） */
export interface GenerateModelConfig {
  /** 是否支持参考图（图生图） */
  referenceImage: boolean;
  /** 是否支持负面提示词 */
  negativePrompt: boolean;
  /** 是否支持随机种子 */
  seed: boolean;
  /** 单次生成张数上限 */
  maxCount: number;
  /** 可用分辨率列表 */
  sizes: string[];
  /** 可用视频时长（秒） */
  durations: number[];
  /** 推理步数下限 */
  stepsMin: number | null;
  /** 推理步数上限 */
  stepsMax: number | null;
  /** 推理步数默认值 */
  stepsDefault: number | null;
  /** 模型支持的风格 key 列表；为空表示沿用前端默认风格表 */
  styles?: string[];
  /** 是否支持 style 参数；未声明支持时前端不展示风格选择、提交也不带 style */
  style?: boolean;
}

/** 可选生成模型 */
export interface GenerateModel {
  model: string;
  alias: string | null;
  providerId: string;
  providerName: string;
  type: "image" | "video";
  config: GenerateModelConfig;
}

/** 生成任务状态 */
export type GenerateTaskStatus =
  | "PENDING"
  | "RUNNING"
  | "SUCCESS"
  | "FAILED"
  | "CANCELED";

/** 生成任务视图 */
export interface GenerateTask {
  taskId: string;
  type: "image" | "video";
  status: GenerateTaskStatus;
  progress: number | null;
  prompt: string;
  /** 后端拼接后的完整提示词（风格描述 + 用户提示词）；无风格时与 prompt 同值 */
  finalPrompt: string | null;
  negativePrompt: string | null;
  model: string;
  size: string | null;
  duration: number | null;
  count: number | null;
  seed: number | null;
  style: string | null;
  referenceImage: string | null;
  /** 参考图原始像素宽（仅创建任务那次响应携带，历史列表为 null） */
  referenceWidth?: number;
  /** 参考图原始像素高 */
  referenceHeight?: number;
  /** 生成耗时（毫秒）：后端实测，不是前端估算 */
  elapsedMillis: number | null;
  urls: string[];
  errorMessage: string | null;
  createdAt: number | null;
  updatedAt: number | null;
}

/** 创建生成任务入参 */
export interface CreateGenerateTask {
  type: "image" | "video";
  model: string;
  prompt: string;
  /** 风格描述文本（选中风格对应的文案），由后端拼接到用户提示词前 */
  stylePrompt?: string;
  negativePrompt?: string;
  size?: string;
  count?: number;
  duration?: number;
  seed?: number;
  style?: string;
  quality?: string;
  steps?: number;
  /** 参考图（data URL 或 base64），前端已按长边缩放过 */
  referenceImage?: string;
  /** 参考图的原始像素宽高（前端缩放前的尺寸，用于渲染还原比例） */
  referenceWidth?: number;
  referenceHeight?: number;
}

/** 可选生成模型（含模型级生成参数） */
export async function fetchGenerateModels(
  type: "image" | "video" = "image",
): Promise<GenerateModel[]> {
  const res = await http().get("/v2/ai/generate/models").query({ type });
  return unwrapResult<GenerateModel[]>(res) ?? [];
}

/** 创建生成任务 */
export async function createGenerateTask(data: CreateGenerateTask): Promise<GenerateTask> {
  const res = await http().post("/v2/ai/generate/tasks").data(data as unknown as Record<string, unknown>);
  const task = unwrapResult<GenerateTask>(res);
  if (!task) {
    throw new Error("创建生成任务失败");
  }
  return task;
}

/** 查询单个生成任务（后端每次向 provider 回源，用于进行中任务的轮询） */
export async function fetchGenerateTask(taskId: string): Promise<GenerateTask | null> {
  const res = await http().get(`/v2/ai/generate/tasks/${encodeURIComponent(taskId)}`);
  return unwrapResult<GenerateTask | null>(res);
}

/** 取消生成任务 */
export async function cancelGenerateTask(taskId: string): Promise<boolean> {
  const res = await http().post(`/v2/ai/generate/tasks/${encodeURIComponent(taskId)}/cancel`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 删除单条生成记录（进行中的会先收敛为取消态） */
export async function deleteGenerateTask(taskId: string): Promise<boolean> {
  const res = await http().delete(`/v2/ai/generate/tasks/${encodeURIComponent(taskId)}`);
  return unwrapResult<boolean>(res) ?? false;
}

/** 生成任务历史（滚动分页：offset 为跳过条数） */
export async function fetchGenerateHistory(
  limit = 30,
  offset = 0,
): Promise<GenerateTask[]> {
  const res = await http()
    .get("/v2/ai/generate/tasks")
    .query({ limit: String(limit), offset: String(Math.max(0, offset)) });
  return unwrapResult<GenerateTask[]>(res) ?? [];
}
