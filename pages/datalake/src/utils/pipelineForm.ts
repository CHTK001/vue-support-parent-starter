/** 结构化编辑只修改 Sink 清单，保留其它阶段与每个目标的未知扩展参数。 */
export interface PipelineSinkForm {
  type: string;
  config: Record<string, unknown>;
}

function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function readPipelineSinks(base: Record<string, unknown>): PipelineSinkForm[] {
  const sinks = object(object(base.stages).default).sink;
  return Array.isArray(sinks) ? sinks.map(value => {
    const config = object(value);
    return { type: typeof config.type === "string" ? config.type : "", config: { ...config } };
  }) : [];
}

export function writePipelineSinks(base: Record<string, unknown>, sinks: PipelineSinkForm[]): string {
  const stages = object(base.stages);
  return JSON.stringify({ ...base, stages: { ...stages, default: {
    ...object(stages.default), sink: sinks.filter(sink => sink.type).map(sink => ({ ...sink.config, type: sink.type })),
  } } }, null, 2);
}
