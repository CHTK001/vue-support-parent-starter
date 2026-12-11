/** 失败状态类型。 */
export type ErrorStateType = "error" | "server" | "network" | "auth" | "notFound" | "empty" | "loading";

/** 各失败状态的默认图标与文案。 */
export const ERROR_STATE_DEFAULTS: Record<ErrorStateType, { icon: string; title: string; description: string }> = {
  error: {
    icon: "CircleCloseFilled",
    title: "内容加载失败",
    description: "未能完成本次请求，请稍后重试。",
  },
  server: {
    icon: "Monitor",
    title: "服务器暂时不可用",
    description: "服务未能正常响应，请稍后重试。",
  },
  network: {
    icon: "Connection",
    title: "网络连接失败",
    description: "请检查网络连接后重新加载。",
  },
  auth: {
    icon: "Lock",
    title: "当前身份无权访问",
    description: "如需继续，请联系管理员开通访问权限。",
  },
  notFound: {
    icon: "DocumentDelete",
    title: "请求的内容不存在",
    description: "资源可能已被移除，或链接已经失效。",
  },
  empty: {
    icon: "Document",
    title: "暂无内容",
    description: "当前没有可展示的数据。",
  },
  loading: {
    icon: "Loading",
    title: "正在加载",
    description: "请稍候…",
  },
};
