/**
 * 按后端能力声明筛选对话模型；未声明能力的历史行继续展示。
 * 此函数只决定目录展示，模型可用性与执行权限仍以后端为准。
 */
export function isChatCapableModel(model: unknown): boolean {
  const capabilities = model && typeof model === "object" && "capabilities" in model
    ? model.capabilities
    : undefined;
  if (!Array.isArray(capabilities) || capabilities.length === 0) return true;
  return capabilities.some((capability: unknown) => {
    if (capability && typeof capability === "object" && "task" in capability) {
      return capability.task === "chat";
    }
    return capability === "chat";
  });
}
