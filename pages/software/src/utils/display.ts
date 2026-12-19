/**
 * 展示与解析小工具（@pages/software）。
 *
 * <p>只做「取值 -> 可读文本」的纯函数，不参与任何业务判定；
 * 名称缺失时给出明确占位，不回落到裸 ID。</p>
 */

/** 名称优先，空白/空串给占位（界面不显示裸 ID） */
export function displayName(value: string | null | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  return v.length > 0 ? v : fallback;
}

/** 从 setField 中取 0/1 状态文本 */
export function enabledText(value: number | undefined, on = "启用", off = "停用"): string {
  return value === 1 ? on : off;
}

/**
 * 枚举值 -> 中文展示。
 *
 * <p>后端存的是 `software / official / windows / any` 这类稳定英文枚举（匹配键、筛选值都
 * 依赖它们），界面不该把枚举原样上屏。这里是**唯一**的展示层映射：未知值原样返回
 * （不吞真实数据），空值给明确占位。</p>
 */
function mapEnum(raw: string | null | undefined, dict: Record<string, string>, fallback: string): string {
  const v = (raw ?? "").trim();
  if (!v) return fallback;
  return dict[v.toLowerCase()] ?? v;
}

const CATEGORY_TEXT: Record<string, string> = {
  software: "软件",
  library: "库",
  driver: "驱动",
  runtime: "运行时",
  tool: "工具",
};

const VENDOR_TEXT: Record<string, string> = {
  official: "官方",
  github: "GitHub",
  community: "社区",
  mirror: "镜像",
  vendor: "厂商",
};

const PLATFORM_TEXT: Record<string, string> = {
  windows: "Windows",
  win: "Windows",
  linux: "Linux",
  macos: "macOS",
  darwin: "macOS",
  android: "Android",
  any: "通用",
  all: "通用",
};

const ARCHITECTURE_TEXT: Record<string, string> = {
  any: "通用",
  all: "通用",
  universal: "通用",
  x64: "64 位",
  amd64: "64 位",
  x86: "32 位",
  arm64: "ARM64",
  aarch64: "ARM64",
};

/** 分类展示（software → 软件） */
export function categoryText(value: string | null | undefined): string {
  return mapEnum(value, CATEGORY_TEXT, "分类未知");
}

/** 来源展示（official → 官方） */
export function vendorText(value: string | null | undefined): string {
  return mapEnum(value, VENDOR_TEXT, "来源未知");
}

/** 平台展示（windows → Windows / any → 通用） */
export function platformText(value: string | null | undefined): string {
  return mapEnum(value, PLATFORM_TEXT, "平台未知");
}

/** 架构展示（any → 通用 / x64 → 64 位） */
export function architectureText(value: string | null | undefined): string {
  return mapEnum(value, ARCHITECTURE_TEXT, "架构未知");
}

/** 提供商类型展示（software → 单软件 / suite → 软件集） */
export function providerTypeText(value: string | null | undefined): string {
  return mapEnum(value, { software: "单软件", suite: "软件集" }, "单软件");
}

/** JSON 数组字符串 -> string[]（非法/空视为空数组） */
export function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.map((v) => String(v)).filter((v) => v.length > 0);
  } catch {
    return [];
  }
}

/** JSON 对象字符串 -> Record（非法/空返回 null） */
export function parseJsonObject(raw: string | null | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 字节数 -> 人类可读（10240 -> 10 KB），未知返回占位 */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || Number.isNaN(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
}

/** 时间字符串 -> 中文可读（空返回占位） */
export function formatTime(raw: string | null | undefined): string {
  const v = (raw ?? "").trim();
  if (!v) return "—";
  return v.replace("T", " ").replace(/\.\d+$/, "");
}

/**
 * 标签串 -> 标签数组。
 *
 * <p>后端 tags 可能是 JSON 数组字符串（如 `["a","b"]`，空值 `"[]"`），
 * 也可能是逗号/空白分隔的裸串；两种都要按真实内容解析，
 * 不能把 `"[]"` 当成一个标签渲染出去。</p>
 */
export function splitTags(raw: string | null | undefined): string[] {
  const value = (raw ?? "").trim();
  if (!value) return [];
  if (value.startsWith("[")) {
    return parseJsonArray(value);
  }
  return value
    .split(/[,，;\s]+/)
    .map((v) => v.trim())
    .filter((v) => v.length > 0);
}
