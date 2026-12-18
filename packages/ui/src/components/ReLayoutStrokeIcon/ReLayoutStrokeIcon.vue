<script lang="ts">
/** 描边图标名全集：供 ReLayoutTabs / ReLayoutStatusBar 判断宿主 icon 是否走描边渲染 */
export const STROKE_ICON_NAMES: ReadonlySet<string> = new Set([
  "chevron-right", "chevron-down", "folder", "folder-open", "file", "root", "workspace",
  "java", "xml", "md", "json", "yml", "toml", "properties", "package", "npm", "rust", "go",
  "python", "code", "js", "ts", "react", "kotlin", "swift", "c", "cpp", "csharp", "ruby",
  "dart", "shell", "docker", "git", "lock", "license", "info", "key", "table", "database",
  "image", "audio", "video", "font", "archive", "binary", "data", "text", "tex",
  "close", "plus", "search", "branch", "settings", "function", "method", "class", "variable", "module", "heading",
  "sidebar", "files",
]);
</script>

<script setup lang="ts">
import { computed } from "vue";
/**
 * ReLayoutStrokeIcon —— Winc 式细描边图标（内联 SVG，非字形）。
 *
 * <p>几何口径同 Winc `icons.rs`：图标以中心定位的 16×16 视图框绘制，笔宽 1.25、
 * 圆头圆角；箭头用更细的 1.2。颜色走 `currentColor`，由调用方用 koi 令牌接管。
 * 文件类记号在 11px 见方内绘制（与目录外形同尺寸），目录类按 15×12 外形居中。</p>
 */
defineOptions({ name: "ReLayoutStrokeIcon", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 图标名：chevron-right / chevron-down / folder / folder-open / file / java / xml / md / json / yml / toml / properties / package / npm / rust / go / python / code / js / ts / react / kotlin / swift / c / cpp / csharp / ruby / dart / shell / docker / git / lock / license / info / key / table / database / image / audio / video / font / archive / binary / data / text / tex / root / close / plus / search / branch / workspace / settings / function / method / class / variable / module / heading / sidebar / files */
    name?: string;
    /** 宽 px（不传按 name 内置口径：文件 12、目录 15、其余 12） */
    width?: number;
    /** 高 px（不传按 name 内置口径） */
    height?: number;
    /** 尺寸（px，同时设宽高；优先于 width/height） */
    size?: number;
  }>(),
  { name: "file", width: 0, height: 0, size: 0 },
);

/** 按名给内置口径宽高（Winc FILE_WIDTH=12、FOLDER_WIDTH=15） */
function fallbackSize(name: string): { w: number; h: number } {
  if (name === "folder" || name === "folder-open" || name === "workspace") return { w: 15, h: 12 };
  if (name === "chevron-right" || name === "chevron-down") return { w: 8, h: 12 };
  if (name === "sidebar" || name === "files") return { w: 14, h: 14 };
  return { w: 12, h: 15 };
}

const box = computed(() => {
  const base = fallbackSize(props.name);
  const w = props.size > 0 ? props.size : props.width > 0 ? props.width : base.w;
  const h = props.size > 0 ? props.size : props.height > 0 ? props.height : base.h;
  return { w, h };
});

/** 16×16 视图内的描边路径（单条 path，调用方按语义取色） */
const path = computed(() => PATHS[props.name] ?? PATHS.file);

const PATHS: Record<string, string> = {
  "chevron-right": "M6 4.5 L10 8 L6 11.5",
  "chevron-down": "M4.5 6 L8 10 L11.5 6",
  folder: "M2.5 5.5 a1.5 1.5 0 0 1 1.5 -1.5 h2.2 l1.4 1.8 h4.9 a1.5 1.5 0 0 1 1.5 1.5 v4.2 a1.5 1.5 0 0 1 -1.5 1.5 h-9 a1.5 1.5 0 0 1 -1.5 -1.5 z",
  "folder-open": "M2.5 5.5 a1.5 1.5 0 0 1 1.5 -1.5 h2.2 l1.4 1.8 h4.9 a1.5 1.5 0 0 1 1.5 1.5 v0.8 L3.2 11.4 a1.3 1.3 0 0 1 -1.3 -1.3 z M2.5 8.2 L13.5 7.4",
  file: "M5 2.5 h4.2 L12 5.3 v7.2 a1.5 1.5 0 0 1 -1.5 1.5 h-5.5 a1.5 1.5 0 0 1 -1.5 -1.5 z M9 2.6 v3 h3",
  root: "M2.5 5.5 a1.5 1.5 0 0 1 1.5 -1.5 h2.2 l1.4 1.8 h4.9 a1.5 1.5 0 0 1 1.5 1.5 v4.2 a1.5 1.5 0 0 1 -1.5 1.5 h-9 a1.5 1.5 0 0 1 -1.5 -1.5 z",
  workspace: "M2.5 5.5 a1.5 1.5 0 0 1 1.5 -1.5 h2.2 l1.4 1.8 h4.9 a1.5 1.5 0 0 1 1.5 1.5 v4.2 a1.5 1.5 0 0 1 -1.5 1.5 h-9 a1.5 1.5 0 0 1 -1.5 -1.5 z",
  java: "M8 2.6 c1.6 0.9 2.6 2.5 2.6 4.4 c0 2.7 -2 5 -4.6 5.4 M5.4 11.4 c-1.5 0.5 -2.4 1.2 -2.8 2.2 M11 11 c1.3 0.5 2 1.2 2.4 2.1 M6.4 8.9 h3.4 M6.1 10.6 h3.4",
  xml: "M5 3.2 L3.4 8 L5 12.8 M11 3.2 L12.6 8 L11 12.8",
  md: "M6.2 3.6 L4.8 12.4 M11.2 3.6 L9.8 12.4 M3.6 6.6 h9 M3 9.6 h9",
  json: "M6 3.4 c-1.8 0 -2.4 0.9 -2.4 2.4 v1.4 c0 1.2 -0.6 1.4 -1.2 1.8 c0.6 0.4 1.2 0.6 1.2 1.8 v1.4 c0 1.5 0.6 2.4 2.4 2.4 M10 3.4 c1.8 0 2.4 0.9 2.4 2.4 v1.4 c0 1.2 0.6 1.4 1.2 1.8 c-0.6 0.4 -1.2 0.6 -1.2 1.8 v1.4 c0 1.5 -0.6 2.4 -2.4 2.4",
  yml: "M4 3 h8 M6 6.5 h6 M8 10 h2 M4 12.5 h8",
  toml: "M4 3 h8 M6 6.5 h6 M8 10 h2 M4 12.5 h8",
  properties: "M5 4.5 h6 M5 8 h6 M5 11.5 h4",
  package: "M8 2.6 L13 5.2 v5.6 L8 13.4 L3 10.8 V5.2 z M3 5.2 L8 7.8 L13 5.2 M8 7.8 v5.6",
  npm: "M8 2.6 L13 5.2 v5.6 L8 13.4 L3 10.8 V5.2 z M3 5.2 L8 7.8 L13 5.2 M8 7.8 v5.6",
  rust: "M8 3 v2.4 M3.8 8.2 h2.4 M9.8 8.2 h2.4 M5 5.4 L6.7 7.1 M11 5.4 L9.3 7.1 M5 11 L6.7 9.3 M11 11 L9.3 9.3 M8 13 v0",
  go: "M3 8 a5 5 0 1 1 5 5 M8 5.2 a2.8 2.8 0 1 1 -2.8 2.8 M8 4.2 L9.2 2.8",
  python: "M8 2.8 a2.6 2.6 0 1 1 -2.6 2.6 h2.6 v2.6 a2.6 2.6 0 1 0 2.6 -2.6 H8 V2.8 z M5.4 4.4 h0.01 M11 10.4 h0.01",
  code: "M5.4 5.2 L3 8 L5.4 10.8 M10.6 5.2 L13 8 L10.6 10.8",
  js: "M4.6 3.4 h6.8 v9.2 H4.6 z M4.6 6.4 h3.4 M11.4 10.2 v0.01 M11.4 12.6 v0.01",
  ts: "M4.6 3.4 h6.8 v9.2 H4.6 z M4.6 6.4 h3.4 M6.2 10.4 h3.4",
  react: "M8 8 m-1.4 0 a1.4 1.4 0 1 0 2.8 0 a1.4 1.4 0 1 0 -2.8 0 M8 2.8 c2.6 0 4.7 2.3 4.7 5.2 c0 2.9 -2.1 5.2 -4.7 5.2 c-2.6 0 -4.7 -2.3 -4.7 -5.2 c0 -2.9 2.1 -5.2 4.7 -5.2 M2.8 5.4 c2.3 1.2 5.4 1.2 10.4 0 M8 13.2 c-1.2 -2.3 -1.3 -5 -0.6 -10.4",
  kotlin: "M8 3 L13 12.6 H3 z M3 8 h4.6",
  swift: "M9.5 3.4 c-2.6 -0.9 -5.5 0.4 -6 3 c-0.4 2.2 1.1 3.6 2.5 4.3 c-0.5 1.1 -1.3 2.2 -2.4 2.9 M10.8 5.2 c1.5 0.7 2.3 2 1.8 3.9 c-0.6 2.3 -2.9 3.2 -5 2.6",
  c: "M5 3.4 h6.8 v9.2 H5 z M8 5.8 v5",
  cpp: "M4 3.4 h8 v9.2 H4 z M7 6.2 h2 M11 10.4 v0.01 M11 12.6 v0.01 M8 6.2 v4.2",
  csharp: "M8 2.8 L11.4 4.4 v3.6 c0 2.4 -1.6 4.3 -3.4 5.2 c-1.8 -0.9 -3.4 -2.8 -3.4 -5.2 V4.4 z M8 6.2 v4 M6 8.2 h4",
  ruby: "M5.2 13.4 L8 2.6 L10.8 13.4 M5.2 8 h5.6",
  dart: "M10.6 3.4 L4.2 9.4 h3.4 L5.4 12.6 L11.8 6.6 H8.4 z",
  shell: "M4 5.2 L6.8 8 L4 10.8 M8.2 11.2 h3.4",
  docker: "M2.8 8.2 h10.4 v2 a1.6 1.6 0 0 1 -1.6 1.6 H4.4 a1.6 1.6 0 0 1 -1.6 -1.6 z M5 8.2 V5.8 M8 8.2 V4.6 M11 8.2 V5.8",
  git: "M8 2.8 a1.3 1.3 0 1 0 0 2.6 a1.3 1.3 0 1 0 0 -2.6 z M3.8 6.2 a1.3 1.3 0 1 0 0 2.6 a1.3 1.3 0 1 0 0 -2.6 z M12.2 6.2 a1.3 1.3 0 1 0 0 2.6 a1.3 1.3 0 1 0 0 -2.6 z M8 5.4 v4.6 M3.8 8.8 v2.4 M12.2 8.8 v2.4 M3.8 11.2 a1.3 1.3 0 1 0 2.6 0",
  lock: "M5.6 8 V6.4 a2.4 2.4 0 0 1 4.8 0 V8 M4.4 8 h7.2 v5 H4.4 z M8 10 v1.2",
  license: "M8 2.8 L11 4.6 v4 c0 2.1 -1.4 3.7 -3 4.4 c-1.6 -0.7 -3 -2.3 -3 -4.4 v-4 z M5.8 8 L7.4 9.6 L10.2 6.8",
  info: "M8 3.2 a4.8 4.8 0 1 0 0 9.6 a4.8 4.8 0 1 0 0 -9.6 z M8 7.2 v3 M8 5.6 v0.01",
  key: "M10.2 4.4 a2.6 2.6 0 1 1 -2.6 2.6 M8.4 6.8 L3.2 12 M3.2 12 h2.2 M5.4 9.8 h1.8",
  table: "M3.4 4.4 h9.2 v7.2 H3.4 z M3.4 7.6 h9.2 M7.6 4.4 v7.2",
  database: "M8 3.2 c2.9 0 5.2 0.9 5.2 2.4 c0 1.5 -2.3 2.4 -5.2 2.4 s-5.2 -0.9 -5.2 -2.4 c0 -1.5 2.3 -2.4 5.2 -2.4 M2.8 5.6 v4.8 c0 1.5 2.3 2.4 5.2 2.4 s5.2 -0.9 5.2 -2.4 V5.6 M2.8 8 c0 1.5 2.3 2.4 5.2 2.4 s5.2 -0.9 5.2 -2.4",
  image: "M3.2 4.2 h9.6 v7.6 H3.2 z M3.2 10.4 L6.4 7.2 L8.8 9.6 L11 7.4 L12.8 9.6 M5.8 6 v0.01",
  audio: "M6.4 12.4 V5.8 L12 4.6 v6.4 M6.4 12.4 a1.6 1.6 0 1 1 -3.2 0 a1.6 1.6 0 1 1 3.2 0 M12 11 a1.6 1.6 0 1 1 -3.2 0 a1.6 1.6 0 1 1 3.2 0",
  video: "M3.4 5.4 a1.4 1.4 0 0 1 1.4 -1.4 h6.4 a1.4 1.4 0 0 1 1.4 1.4 v5.2 a1.4 1.4 0 0 1 -1.4 1.4 H4.8 a1.4 1.4 0 0 1 -1.4 -1.4 z M6.6 6.6 L10.4 8 L6.6 9.4 z",
  font: "M4 12.6 L8 3.4 L12 12.6 M5.2 9.4 h5.6",
  archive: "M4.4 3.2 h7.2 M5.2 3.2 v2.4 h5.6 V3.2 M4.8 5.6 h6.4 v5.2 a1.4 1.4 0 0 1 -1.4 1.4 H6.2 a1.4 1.4 0 0 1 -1.4 -1.4 z M8 5.6 v2.8 M10 8.4 h0.01",
  binary: "M5 2.5 h4.2 L12 5.3 v7.2 a1.5 1.5 0 0 1 -1.5 1.5 h-5.5 a1.5 1.5 0 0 1 -1.5 -1.5 z M9 2.6 v3 h3 M5.6 8.4 h0.01 M8 8.4 h0.01 M10.4 8.4 h0.01 M5.6 10.8 h0.01 M8 10.8 h0.01 M10.4 10.8 h0.01",
  data: "M5.4 4.4 h5.2 M8 8 v0.01 M8 11.6 v0.01 M5.4 8 h1.2 M5.4 11.6 h1.2",
  text: "M5 2.5 h4.2 L12 5.3 v7.2 a1.5 1.5 0 0 1 -1.5 1.5 h-5.5 a1.5 1.5 0 0 1 -1.5 -1.5 z M9 2.6 v3 h3 M5.6 7.6 h4.8 M5.6 10 h3.4",
  tex: "M4.6 4.4 h6.8 M8 4.4 v6.4 M5.4 12.4 h5.2",
  close: "M4.6 4.6 L11.4 11.4 M11.4 4.6 L4.6 11.4",
  plus: "M8 3.4 v9.2 M3.4 8 h9.2",
  search: "M7.2 3.4 a3.8 3.8 0 1 0 0 7.6 a3.8 3.8 0 1 0 0 -7.6 z M10.4 10.4 L12.8 12.8",
  branch: "M8 2.8 a1.3 1.3 0 1 0 0 2.6 a1.3 1.3 0 1 0 0 -2.6 z M3.8 6.2 a1.3 1.3 0 1 0 0 2.6 a1.3 1.3 0 1 0 0 -2.6 z M12.2 6.2 a1.3 1.3 0 1 0 0 2.6 a1.3 1.3 0 1 0 0 -2.6 z M8 5.4 v4.6 M3.8 8.8 v1.2 M12.2 8.8 v1.2",
  settings: "M8 4.6 a3.4 3.4 0 1 0 0 6.8 a3.4 3.4 0 1 0 0 -6.8 z M8 2.8 v1.6 M8 11.6 v1.6 M2.8 8 h1.6 M11.6 8 h1.6 M4.2 4.2 L5.4 5.4 M10.6 10.6 L11.8 11.8 M11.8 4.2 L10.6 5.4 M5.4 10.6 L4.2 11.8",
  function: "M8 2.8 c1.5 0.8 2.4 2.3 2.4 4 c0 2.5 -1.9 4.6 -4.4 5 M5.6 10.6 c-1.4 0.5 -2.2 1.1 -2.6 2 M10.4 10.6 c1.2 0.5 1.8 1.1 2.2 2",
  method: "M3.4 8 L6.6 5.2 v5.6 z M8.4 4.4 h4.2 M8.4 8 h4.2 M8.4 11.6 h4.2",
  class: "M8 2.6 L13 5.2 v5.6 L8 13.4 L3 10.8 V5.2 z M8 7.8 v5.6 M3 5.2 L8 7.8 L13 5.2",
  variable: "M4.6 12.4 L8 3.6 L11.4 12.4 M5.6 9.6 h4.8",
  module: "M4 3.4 h8 v9.2 H4 z M6 6.4 h4 M6 9 h2.8",
  heading: "M4.4 5.2 h7.2 M4.4 8 h5.4 M4.4 10.8 h3.2",
  sidebar: "M4.7 3.2 h6.6 a1.9 1.9 0 0 1 1.9 1.9 v5.8 a1.9 1.9 0 0 1 -1.9 1.9 H4.7 a1.9 1.9 0 0 1 -1.9 -1.9 V5.1 a1.9 1.9 0 0 1 1.9 -1.9 z M6.7 3.2 V12.8",
  files: "M6.5 5.2 V4.5 a1.1 1.1 0 0 1 1.1 -1.1 h2.5 l2.2 2.2 v6.2 M4.6 6.4 h3.5 l2.2 2.2 v3.8 a1.1 1.1 0 0 1 -1.1 1.1 H5.7 a1.1 1.1 0 0 1 -1.1 -1.1 z M8.1 6.4 v2.2 h2.2",
};
</script>

<template>
  <svg
    class="re-layout-stroke-icon"
    :width="box.w"
    :height="box.h"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.25"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    <path :d="path" />
  </svg>
</template>

<style scoped>
.re-layout-stroke-icon {
  display: inline-block;
  flex: none;
  vertical-align: middle;
}
</style>
