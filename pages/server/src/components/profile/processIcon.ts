/**
 * 进程图标解析（与进程页 ArgusProcesses 同源）。
 *
 * <p>优先用静态资产目录里的官方图标（`src/assets/process-icons/<exe>.png/svg/ico`），
 * 其次按常见软件族取内置 16×16 字形，最后退回通用文件字形；同时给出按进程名散列出的
 * 色块底色。进程页与历史页共用同一份映射，图标保持一致的视觉口径。</p>
 */
const iconFiles = import.meta.glob("../../assets/process-icons/*.{png,svg,ico}", {
  eager: true,
  import: "default",
}) as Record<string, string>;

const iconMap = new Map<string, string>(
  Object.entries(iconFiles).map(([path, url]) => [
    (path.split("/").pop() || "").replace(/\.(png|svg|ico)$/i, "").toLowerCase(),
    url,
  ]),
);

/** 进程图标 URL：按 exe 名（去 .exe）或原名命中，未收录返回空串（由字形兜底） */
export function processIconUrl(name: string): string {
  const exe = (name || "").toLowerCase().replace(/\.exe$/i, "");
  return iconMap.get(exe) ?? iconMap.get((name || "").toLowerCase()) ?? "";
}

/** 按进程名散列出的色相（0~359） */
export function processTileHue(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % 360;
  return hash;
}

/** 图标底色/前景色用的 CSS 变量 */
export function processTileStyle(name: string): Record<string, string> {
  return { "--tile-hue": String(processTileHue(name)) };
}

/** 进程族字形（16×16 路径） */
const GLYPHS: Record<string, string> = {
  browser: "M8 3a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z M3.1 7.4h9.8 M8 3c1.6 1.4 2.4 3.2 2.4 5s-.8 3.6-2.4 5c-1.6-1.4-2.4-3.2-2.4-5S6.4 4.4 8 3Z",
  terminal: "M4 5.2 7 8l-3 2.8 M9 11h3.4",
  java: "M5 7.2h6v2.9A2.4 2.4 0 0 1 8.6 12.5H7.4A2.4 2.4 0 0 1 5 10.1V7.2Z M6.4 4.6c.9.6.2 1.2 0 1.9",
  node: "M8 2.6l4.6 2.6v5.6L8 13.4 3.4 10.8V5.2L8 2.6Z",
  python: "M8 2.8c-1.7 0-2.6.8-2.6 1.9v1.5h2.6v.6H4.6c-1 0-1.7.8-1.7 1.9s.7 1.9 1.7 1.9h.7V9.9c0-1 .8-1.7 1.8-1.7h2.2c.8 0 1.4-.6 1.4-1.4V4.7c0-1.1-.9-1.9-2.7-1.9Z M6.3 4.5h.01",
  db: "M4 5.2c0-1.1 1.8-2 4-2s4 .9 4 2-1.8 2-4 2-4-.9-4-2Z M4 5.2v5.6c0 1.1 1.8 2 4 2s4-.9 4-2V5.2",
  shield: "M8 2.6l4.6 1.8v3.9c0 3-4.6 5.1-4.6 5.1S3.4 11.3 3.4 8.3V4.4L8 2.6Z",
  code: "M6 5 3.6 8 6 11 M10 5l2.4 3L10 11",
  gear: "M8 5.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6Z M8 2.6v1.5 M8 11.9v1.5 M2.6 8h1.5 M11.9 8h1.5",
  folder: "M2.6 4.8h4l1.4 1.6h5.4v5.8H2.6V4.8Z",
  chat: "M3 4.4h7a1.6 1.6 0 0 1 1.6 1.9v3.2A1.6 1.6 0 0 1 10 10.8H6l-2.4 1.8V10.8H3A1.6 1.6 0 0 1 1.4 9.2V6A1.6 1.6 0 0 1 3 4.4Z",
  magnifier: "M7 3.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z M10 10l3.2 3.2",
  doc: "M4.6 2.8h3.9l2.9 2.9v7.5H4.6V2.8Z M8.4 2.9v3h3",
  box: "M3.4 5.6 8 3.1l4.6 2.5v4.8L8 12.9 3.4 10.4V5.6Z M3.4 5.6 8 8.1l4.6-2.5 M8 8.1v4.8",
  star: "M8 2.8l1.6 3.3 3.6.5-2.6 2.5.6 3.6L8 11l-3.2 1.7.6-3.6L2.8 6.6l3.6-.5L8 2.8Z",
  file: "M4.6 2.8h3.9l2.9 2.9v7.5H4.6V2.8Z M8.4 2.9v3h3",
};

/** 进程族：按名称关键字判定（浏览器 / 终端 / Java / Node / 数据库 / 安全 / 编辑器 / 系统 / 聊天…） */
export function processFamilyOf(name: string): string {
  const n = (name || "").toLowerCase();
  if (/chrome|msedge|edge|firefox|opera|brave|chromium/.test(n)) return "browser";
  if (/powershell|pwsh|cmd|conhost|wt\.exe|windowsterminal|bash|sh\.exe|terminal/.test(n)) return "terminal";
  if (/java|jdk|javaw/.test(n)) return "java";
  if (/node|deno|bun|npm|pnpm/.test(n)) return "node";
  if (/python|pythonw/.test(n)) return "python";
  if (/mysql|mysqld|sql|postgres|redis|mongo|oracle|mariadb/.test(n)) return "db";
  if (/msmpeng|defender|security|antivirus|360|huorong/.test(n)) return "shield";
  if (/code|devenv|idea|clion|webstorm|goland|pycharm|vim|emacs|cursor/.test(n)) return "code";
  if (/svchost|services|lsass|wininit|winlogon|dwm|fontdrvhost|spoolsv|taskhost|sihost|system|registry|smss|csrss/.test(n)) return "gear";
  if (/explorer/.test(n)) return "folder";
  if (/wechat|weixin|qq|dingtalk|feishu|wework|telegram|discord|slack/.test(n)) return "chat";
  if (/everything|search|listary|anytxt/.test(n)) return "magnifier";
  if (/wps|winword|excel|powerpnt|office|notepad/.test(n)) return "doc";
  if (/docker|dockerd|containerd|kubectl/.test(n)) return "box";
  if (/steam|argus|taskmgr/.test(n)) return "star";
  return "file";
}

/** 进程字形路径（16×16） */
export function processGlyphPath(name: string): string {
  return GLYPHS[processFamilyOf(name)] ?? GLYPHS.file;
}
