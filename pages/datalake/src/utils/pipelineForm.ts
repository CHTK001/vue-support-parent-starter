/**
 * 结构化编辑处理阶段与 Sink 清单。
 *
 * 只重写 `stages.default` 下的 filter / parser / cleaner / standardizer / sink 五个键，
 * `stages` 里的其它键、以及每条配置的未知扩展参数原样保留——
 * 编排引擎会把这些额外字段当处理器参数读取，编辑器丢掉它们等于静默改坏配置。
 */

/** 单个处理段条目：type 为实现名，config 为除 name 外的全部参数 */
export interface PipelineProcessorForm {
  /** 实现名，对应 DSL 的 `name` 字段（如 `null`、`json`、`trim`） */
  type: string;
  /** 处理器参数（DSL 里 name 之外的字段原样保存） */
  config: Record<string, unknown>;
}

/** Sink 条目：type 为已注册 sink 类型，config 为同一条目的其余字段 */
export interface PipelineSinkForm {
  type: string;
  config: Record<string, unknown>;
}

/** 五个处理段的段名（按执行顺序）；decision 为编排决策段，条目是问题配置而非 SPI 实现选择 */
export const PIPELINE_STAGES = ["filter", "parser", "cleaner", "standardizer", "decision"] as const;

/** 处理段名 */
export type PipelineStageName = typeof PIPELINE_STAGES[number];

/** 处理段中文名，供界面展示 */
export const STAGE_LABELS: Record<string, string> = {
  filter: "过滤",
  parser: "解析",
  cleaner: "清洗",
  standardizer: "标准化",
  decision: "决策",
};

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/**
 * 读取某个处理段的条目。
 *
 * @param base 完整配置对象
 * @param stage 段名
 * @return 该段的条目列表
 */
export function readPipelineStage(base: Record<string, unknown>, stage: string): PipelineProcessorForm[] {
  const list = object(object(base.stages).default)[stage];
  return Array.isArray(list) ? list.map(value => {
    const config = { ...object(value) };
    const name = typeof config.name === "string" ? config.name : "";
    delete config.name;
    return { type: name, config };
  }) : [];
}

/**
 * 读取全部处理段的条目，按 PIPELINE_STAGES 顺序返回。
 *
 * @param base 完整配置对象
 * @return 段名 → 条目列表
 */
export function readPipelineStages(base: Record<string, unknown>): Record<string, PipelineProcessorForm[]> {
  const result: Record<string, PipelineProcessorForm[]> = {};
  for (const stage of PIPELINE_STAGES) {
    result[stage] = readPipelineStage(base, stage);
  }
  return result;
}

/**
 * 写回全部处理段，保留其它键与 Sink。
 *
 * @param base   完整配置对象
 * @param stages 段名 → 条目列表
 * @param sinks  投递目标列表
 * @return 序列化后的 DSL
 */
export function writePipelineStages(
  base: Record<string, unknown>,
  stages: Record<string, PipelineProcessorForm[]>,
  sinks: PipelineSinkForm[],
): string {
  const outer = object(base.stages);
  const current = object(outer.default);
  const next: Record<string, unknown> = { ...current };
  for (const stage of PIPELINE_STAGES) {
    next[stage] = (stages[stage] ?? [])
      .filter(item => item.type)
      .map(item => ({ ...item.config, name: item.type }));
  }
  next.sink = sinks.filter(sink => sink.type).map(sink => ({ ...sink.config, type: sink.type }));
  return JSON.stringify({ ...base, stages: { ...outer, default: next } }, null, 2);
}

/**
 * 读取投递目标。
 *
 * @param base 完整配置对象
 * @return Sink 列表
 */
export function readPipelineSinks(base: Record<string, unknown>): PipelineSinkForm[] {
  const sinks = object(object(base.stages).default).sink;
  return Array.isArray(sinks) ? sinks.map(value => {
    const config = object(value);
    return { type: typeof config.type === "string" ? config.type : "", config: { ...config } };
  }) : [];
}

/**
 * 写回投递目标（保留处理段与其它键）。
 *
 * @param base  完整配置对象
 * @param sinks 投递目标列表
 * @return 序列化后的 DSL
 */
export function writePipelineSinks(base: Record<string, unknown>, sinks: PipelineSinkForm[]): string {
  const outer = object(base.stages);
  const current = object(outer.default);
  return JSON.stringify({ ...base, stages: { ...outer, default: {
    ...current, sink: sinks.filter(sink => sink.type).map(sink => ({ ...sink.config, type: sink.type })),
  } } }, null, 2);
}
