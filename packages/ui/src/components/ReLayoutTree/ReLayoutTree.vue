<script setup lang="ts">
/**
 * ReLayoutTree —— 资源管理器文件树（Winc / VS Code 版式）。
 *
 * <p>24px 紧凑行、逐级缩进引导线、目录/文件图标、右侧 Git 状态字母、悬停整行浅底、
 * 选中行 Winc 选中淡蓝底（聚焦/未聚焦两档）、当前打开文件灰底；支持展开/收起、上下左右键盘导航、右键菜单事件。数据是纯静态树，
 * 不在这里发请求。</p>
 */
import { computed, ref, watch } from "vue";
import ReLayoutStrokeIcon from "../ReLayoutStrokeIcon/ReLayoutStrokeIcon.vue";
import type { ReLayoutTreeNode } from "./types";

defineOptions({ name: "ReLayoutTree", inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    /** 树数据 */
    nodes?: ReLayoutTreeNode[];
    /** 当前选中节点 id（v-model） */
    modelValue?: string;
    /** 展开的节点 id（v-model:expanded-keys）；不传则由组件内部维护 */
    expandedKeys?: string[];
    /** 默认展开全部（未传 expandedKeys 时生效） */
    defaultExpandAll?: boolean;
    /** 每级缩进（px），Winc 为 16 */
    indent?: number;
    /** 当前在编辑区打开的文件 id（整行铺 current_file 灰底，与选中蓝底区分） */
    currentFileId?: string;
    /** 是否画逐级引导线 */
    showGuides?: boolean;
    /** 搜索关键字（只保留命中节点及其祖先，命中路径自动展开） */
    keyword?: string;
    /** 是否折叠长路径（多段路径中间折成 …，悬停展开全名），Winc 同口径，默认开 */
    foldLongLabels?: boolean;
  }>(),
  {
    nodes: () => [],
    modelValue: "",
    expandedKeys: undefined,
    defaultExpandAll: true,
    indent: 16,
    currentFileId: "",
    showGuides: true,
    keyword: "",
    foldLongLabels: true,
  },
);

const emit = defineEmits<{
  (e: "update:modelValue", id: string): void;
  (e: "update:expandedKeys", keys: string[]): void;
  (e: "select", node: ReLayoutTreeNode): void;
  (e: "toggle", node: ReLayoutTreeNode, expanded: boolean): void;
  (e: "contextmenu", event: MouseEvent, node: ReLayoutTreeNode): void;
}>();

/* ---------- 展开状态 ---------- */

function collectKeys(nodes: ReLayoutTreeNode[], into: string[] = []): string[] {
  for (const node of nodes) {
    if (node.children?.length) {
      into.push(node.id);
      collectKeys(node.children, into);
    }
  }
  return into;
}

const innerExpanded = ref<string[]>(props.defaultExpandAll ? collectKeys(props.nodes) : []);

const expanded = computed(() => new Set(props.expandedKeys ?? innerExpanded.value));

function setExpanded(next: Set<string>): void {
  const keys = [...next];
  if (props.expandedKeys === undefined) innerExpanded.value = keys;
  emit("update:expandedKeys", keys);
}

watch(
  () => props.expandedKeys,
  (next) => {
    if (next === undefined) return;
    innerExpanded.value = [...next];
  },
);

watch(
  () => props.nodes,
  (next) => {
    if (props.expandedKeys !== undefined || !props.defaultExpandAll) return;
    innerExpanded.value = collectKeys(next);
  },
);

function toggle(node: ReLayoutTreeNode): void {
  if (!node.children?.length) return;
  const next = new Set(expanded.value);
  if (next.has(node.id)) next.delete(node.id);
  else next.add(node.id);
  setExpanded(next);
  emit("toggle", node, next.has(node.id));
}

/* ---------- 可见行 ---------- */

interface Row {
  node: ReLayoutTreeNode;
  depth: number;
  hasChildren: boolean;
  isOpen: boolean;
}

const rows = computed<Row[]>(() => {
  const list: Row[] = [];
  const kw = props.keyword.trim().toLowerCase();
  const matches = (node: ReLayoutTreeNode): boolean => {
    if (!kw) return true;
    if (node.label.toLowerCase().includes(kw)) return true;
    return Boolean(node.children?.some(matches));
  };
  const walk = (nodes: ReLayoutTreeNode[], depth: number): void => {
    for (const node of nodes) {
      if (kw && !matches(node)) continue;
      const hasChildren = Boolean(node.children?.length);
      const isOpen = hasChildren && (kw ? true : expanded.value.has(node.id));
      list.push({ node, depth, hasChildren, isOpen });
      if (isOpen) walk(node.children!, depth + 1);
    }
  };
  walk(props.nodes, 0);
  return list;
});

/* ---------- 选择与键盘 ---------- */

function select(node: ReLayoutTreeNode): void {
  if (node.disabled) return;
  if (node.id !== props.modelValue) emit("update:modelValue", node.id);
  emit("select", node);
}

const activeIndex = computed(() => rows.value.findIndex((row) => row.node.id === props.modelValue));

function focusRow(index: number): void {
  const row = rows.value[index];
  if (!row) return;
  select(row.node);
  const el = rootEl.value?.querySelector<HTMLElement>(`[data-index="${index}"]`);
  el?.focus({ preventScroll: false });
  el?.scrollIntoView({ block: "nearest" });
}

function onKeydown(event: KeyboardEvent): void {
  const index = activeIndex.value;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    focusRow(Math.min(rows.value.length - 1, index + 1));
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    focusRow(Math.max(0, index - 1));
  } else if (event.key === "ArrowRight") {
    const row = rows.value[index];
    if (!row) return;
    event.preventDefault();
    if (row.hasChildren && !row.isOpen) toggle(row.node);
    else if (row.hasChildren && row.isOpen) focusRow(Math.min(rows.value.length - 1, index + 1));
  } else if (event.key === "ArrowLeft") {
    const row = rows.value[index];
    if (!row) return;
    event.preventDefault();
    if (row.hasChildren && row.isOpen) toggle(row.node);
    else focusRow(Math.max(0, index - 1));
  } else if (event.key === "Enter" || event.key === " ") {
    const row = rows.value[index];
    if (!row) return;
    event.preventDefault();
    if (row.hasChildren) toggle(row.node);
    else select(row.node);
  } else if (event.key === "Home") {
    event.preventDefault();
    focusRow(0);
  } else if (event.key === "End") {
    event.preventDefault();
    focusRow(rows.value.length - 1);
  }
}

function onRowClick(row: Row): void {
  if (row.node.disabled) return;
  select(row.node);
  if (row.hasChildren) toggle(row.node);
}

const rootEl = ref<HTMLElement | null>(null);

/* ---------- 图标与配色 ---------- */

const icons: Record<string, string> = {
  java: "java",
  xml: "xml",
  md: "md",
  json: "json",
  yml: "yml",
  toml: "toml",
  properties: "properties",
  package: "package",
  npm: "npm",
  rust: "rust",
  go: "go",
  python: "python",
  code: "code",
  js: "js",
  ts: "ts",
  react: "react",
  kotlin: "kotlin",
  swift: "swift",
  c: "c",
  cpp: "cpp",
  csharp: "csharp",
  ruby: "ruby",
  dart: "dart",
  shell: "shell",
  docker: "docker",
  git: "git",
  lock: "lock",
  license: "license",
  info: "info",
  key: "key",
  table: "table",
  database: "database",
  image: "image",
  audio: "audio",
  video: "video",
  font: "font",
  archive: "archive",
  binary: "binary",
  data: "data",
  text: "text",
  tex: "tex",
  file: "file",
};

/** 按文件名认类型（Winc file_kind 口径：先整名，再扩展名） */
function kindOf(node: ReLayoutTreeNode): string {
  const name = node.label.toLowerCase();
  const stem = name.split(".")[0] ?? name;
  if (name === "dockerfile" || name.startsWith("dockerfile.") || name.endsWith(".dockerfile") || name === ".dockerignore") return "docker";
  if ((stem === "docker-compose" || stem === "compose") && (name.endsWith(".yml") || name.endsWith(".yaml"))) return "docker";
  if (name.startsWith(".git") || name === ".mailmap") return "git";
  if (name.endsWith(".lock") || name.endsWith(".lockb") || name.endsWith(".sum") || name === "cargo.lock") return "lock";
  if (name === "package.json") return "npm";
  if (name === "cargo.toml") return "rust";
  if (name === "go.mod" || name === "go.work") return "go";
  if (name === "pyproject.toml" || name === "setup.py" || name === "setup.cfg" || name === "pipfile") return "python";
  if (name === "composer.json") return "package";
  if (name === "pom.xml" || name === "build.gradle" || name === "build.gradle.kts" || name === "settings.gradle" || name === "settings.gradle.kts") return "package";
  if (name === "makefile" || name === "justfile" || name === "cmakelists.txt" || name === "gradlew" || name === "mvnw") return "shell";
  if (name.startsWith(".env.")) return "key";
  if (stem.startsWith("license") || stem.startsWith("licence") || stem === "copying") return "license";
  if (stem.startsWith("readme")) return "info";

  const ext = name.startsWith(".") && !name.slice(1).includes(".") ? name.slice(1) : (name.split(".").pop() ?? name);
  const byExt: Record<string, string> = {
    java: "java", xml: "xml", xsd: "xml", xsl: "xml", xslt: "xml", plist: "xml", props: "xml", targets: "xml", xib: "xml", storyboard: "xml", wsdl: "xml", xaml: "xml", axaml: "xml", rss: "xml", atom: "xml", kml: "xml", gpx: "xml",
    md: "md", markdown: "md", mdx: "md", qmd: "md",
    json: "json", jsonc: "json", json5: "json", jsonl: "json", ndjson: "json", geojson: "json", topojson: "json", jsonld: "json", har: "json", webmanifest: "json",
    yaml: "yml", yml: "yml",
    toml: "toml", ini: "properties", cfg: "properties", conf: "properties", config: "properties", properties: "properties", editorconfig: "properties",
    html: "code", htm: "code", xhtml: "code", vue: "code", svelte: "code", astro: "code", wxml: "code",
    css: "code", scss: "code", less: "code", sass: "code", styl: "code",
    js: "js", mjs: "js", cjs: "js", jsx: "react",
    ts: "ts", mts: "ts", cts: "ts", tsx: "react",
    py: "python", pyi: "python", pyw: "python", pyx: "python", ipynb: "python",
    rs: "rust", go: "go",
    kt: "kotlin", kts: "kotlin",
    scala: "code", sc: "code", groovy: "code", gradle: "code",
    swift: "swift", c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp", cxx: "cpp", hh: "cpp", hxx: "cpp",
    cs: "csharp", csx: "csharp",
    rb: "ruby", erb: "ruby", rake: "ruby", gemspec: "ruby",
    php: "code", lua: "code", luau: "code", dart: "dart", r: "code", jl: "code",
    sh: "shell", bash: "shell", zsh: "shell", fish: "shell", ksh: "shell", csh: "shell", mk: "shell", mak: "shell", cmake: "shell", just: "shell", nu: "shell",
    ps1: "shell", psm1: "shell", psd1: "shell", bat: "shell", cmd: "shell",
    sql: "database", psql: "database", mysql: "database", pgsql: "database",
    csv: "table", tsv: "table", psv: "table", xls: "table", xlsx: "table", numbers: "table", ods: "table",
    sqlite: "database", sqlite3: "database", db: "database", mdb: "database", duckdb: "database",
    png: "image", apng: "image", jpg: "image", jpeg: "image", jpe: "image", jfif: "image", gif: "image", webp: "image", bmp: "image", dib: "image", ico: "image", cur: "image", icns: "image", heic: "image", heif: "image", avif: "image", tif: "image", tiff: "image", psd: "image", raw: "image", cr2: "image", nef: "image", dng: "image", tga: "image", exr: "image", hdr: "image", jxl: "image", qoi: "image",
    svg: "image", svgz: "image", ai: "image", eps: "image", sketch: "image", fig: "image", xcf: "image", drawio: "image", excalidraw: "image",
    mp3: "audio", wav: "audio", flac: "audio", aac: "audio", m4a: "audio", ogg: "audio", oga: "audio", opus: "audio", aiff: "audio", aif: "audio", mid: "audio", midi: "audio", wma: "audio", caf: "audio",
    mp4: "video", m4v: "video", mov: "video", mkv: "video", webm: "video", avi: "video", wmv: "video", flv: "video", mpg: "video", mpeg: "video", "3gp": "video", ogv: "video",
    ttf: "font", otf: "font", woff: "font", woff2: "font", ttc: "font", eot: "font", pfb: "font",
    zip: "archive", tar: "archive", gz: "archive", tgz: "archive", bz2: "archive", tbz2: "archive", xz: "archive", txz: "archive", zst: "archive", lz4: "archive", "7z": "archive", rar: "archive", br: "archive", lz: "archive", lzma: "archive", zstd: "archive", tzst: "archive", tbz: "archive", z: "archive",
    exe: "binary", dll: "binary", so: "binary", dylib: "binary", a: "binary", lib: "binary", o: "binary", obj: "binary", bin: "binary", class: "binary", pyc: "binary", pyo: "binary", pyd: "binary", wasm: "binary", elf: "binary", pdb: "binary", node: "binary",
    lock: "lock", lockb: "lock",
    pem: "lock", crt: "lock", cer: "lock", der: "lock", p12: "lock", pfx: "lock", pub: "lock", asc: "lock", gpg: "lock", sig: "lock", keystore: "lock", jks: "lock", csr: "lock", key: "lock",
    txt: "text", text: "text", log: "text", out: "text", rtf: "text", nfo: "text",
    pdf: "text", doc: "text", docx: "text", pages: "text", odt: "text", epub: "text", ppt: "text", pptx: "text", odp: "text", diff: "text", patch: "text",
    tex: "tex", ltx: "tex", sty: "tex", cls: "tex", dtx: "tex",
    ftl: "data", po: "data", pot: "data", mo: "data", strings: "data", stringsdict: "data", xcstrings: "data", arb: "data", resx: "data", xlf: "data", xliff: "data",
    env: "key",
  };
  if (byExt[ext]) return byExt[ext];
  if (ext.endsWith("ignore")) return "data";
  return node.kind ?? "file";
}

function iconOf(node: ReLayoutTreeNode, open: boolean): string {
  if (node.kind === "root" || node.kind === "folder") return open ? "folder-open" : "folder";
  return icons[kindOf(node)] ?? "file";
}

/** 长路径折叠：多段路径（a / b / c）中间段收成 …，保留首段与末段；单段原样 */
function displayLabel(node: ReLayoutTreeNode): string {
  if (!props.foldLongLabels) return node.label;
  const trimmed = node.label.trim();
  if (!trimmed.includes(" / ")) return node.label;
  const parts = trimmed.split(/\s*\/\s*/).filter(Boolean);
  if (parts.length <= 2) return node.label;
  return `${parts[0]} / … / ${parts[parts.length - 1]}`;
}
</script>

<template>
  <div
    ref="rootEl"
    v-bind="$attrs"
    class="re-layout-tree"
    role="tree"
    tabindex="-1"
    :aria-label="'文件树'"
    @keydown="onKeydown"
  >
    <div
      v-for="(row, index) in rows"
      :key="row.node.id"
      class="re-layout-tree__row"
      :class="{
        'is-active': row.node.id === modelValue,
        'is-current-file': !!currentFileId && row.node.id === currentFileId,
        'is-disabled': row.node.disabled,
        'is-folder': row.hasChildren,
      }"
      :data-index="index"
      role="treeitem"
      :aria-level="row.depth + 1"
      :aria-selected="row.node.id === modelValue"
      :aria-expanded="row.hasChildren ? row.isOpen : undefined"
      :tabindex="row.node.id === modelValue ? 0 : -1"
      :style="{ paddingLeft: `${40 + row.depth * indent}px` }"
      @click="onRowClick(row)"
      @contextmenu.prevent="emit('contextmenu', $event, row.node)"
    >
      <template v-if="showGuides && row.depth > 0">
        <span
          v-for="level in row.depth"
          :key="level"
          class="re-layout-tree__guide"
          aria-hidden="true"
          :style="{ left: `${6 + (level - 1) * indent + 4}px` }"
        />
      </template>
      <span
        class="re-layout-tree__chevron"
        :class="{ 'is-open': row.isOpen, 'is-empty': !row.hasChildren }"
        :style="{ left: `${6 + row.depth * indent + 4}px` }"
        aria-hidden="true"
      >
        <ReLayoutStrokeIcon v-if="row.hasChildren" :name="row.isOpen ? 'chevron-down' : 'chevron-right'" :size="8" />
      </span>
      <span
        class="re-layout-tree__icon-wrap"
        :style="{ left: `${6 + row.depth * indent + 14}px` }"
      >
        <ReLayoutStrokeIcon
          :name="iconOf(row.node, row.isOpen)"
          :width="row.hasChildren ? 15 : 12"
          :height="row.hasChildren ? 12 : 15"
          class="re-layout-tree__icon"
          :class="`is-${kindOf(row.node)}`"
        />
      </span>
      <span class="re-layout-tree__label" :class="[{ 'is-folder-label': row.hasChildren }, row.node.status ? `is-git-${row.node.status.toLowerCase()}` : '']" :title="row.node.label"><template v-if="displayLabel(row.node) !== row.node.label"><span class="re-layout-tree__label-folded">{{ displayLabel(row.node) }}</span><span class="re-layout-tree__label-full">{{ row.node.label }}</span></template><template v-else>{{ row.node.label }}</template></span>
      <span class="re-layout-tree__actions" @click.stop>
        <slot name="actions" :node="row.node" :active="row.node.id === modelValue" :toggle="() => toggle(row.node)" />
      </span>
      <span v-if="row.node.status && row.hasChildren" class="re-layout-tree__status-dot" :class="`is-${row.node.status.toLowerCase()}`" aria-hidden="true" />
      <span v-else-if="row.node.status" class="re-layout-tree__status" :class="`is-${row.node.status.toLowerCase()}`">{{ row.node.status }}</span>
    </div>

    <p v-if="!rows.length" class="re-layout-tree__empty">
      <slot name="empty">没有可显示的文件</slot>
    </p>
  </div>
</template>

<style scoped>
.re-layout-tree {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 2px 0;
  color: var(--ws-text, var(--text-primary));
  font-size: 13px;
  user-select: none;
}

.re-layout-tree__row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0;
  box-sizing: border-box;
  width: auto;
  height: 24px;
  margin: 1px 8px 0;
  padding-right: 0;
  border-radius: 6px;
  cursor: pointer;
}

.re-layout-tree__row:hover {
  background: var(--ws-hover, var(--bg-hover));
}

/* 当前在编辑区打开的文件：灰底（current_file），被选中行覆盖时让位给选中蓝底 */
.re-layout-tree__row.is-current-file:not(.is-active) {
  background: var(--ws-current-file, var(--bg-hover));
}

.re-layout-tree__row.is-active {
  color: var(--ws-text, var(--text-primary));
  background: var(--ws-selected-unfocused, var(--ws-selected, var(--bg-elevated)));
}

/* 树获得键盘焦点时选中行用聚焦档（更深一档蓝） */
.re-layout-tree:focus-within .re-layout-tree__row.is-active {
  background: var(--ws-selected, var(--bg-elevated));
}

/* 选中行的左侧品牌条：用绝对定位的直条，不用 inset 阴影（圆角行会让阴影弯成括号） */
.re-layout-tree__row.is-active::before {
  content: "";
  position: absolute;
  top: 2px;
  bottom: 2px;
  left: 0;
  width: 2px;
  background: var(--ws-accent, var(--brand-500));
  border-radius: 1px;
  pointer-events: none;
}

.re-layout-tree__row.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.re-layout-tree__row:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 1px var(--brand-500);
}

/* 逐级引导线：从行左内边距起，每级一根 1px 竖线 */
.re-layout-tree__guide {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: var(--ws-separator, var(--border-subtle));
  pointer-events: none;
}

.re-layout-tree__chevron {
  position: absolute;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 8px;
  height: 12px;
  transform: translate(-50%, -50%);
  color: var(--ws-text-dim, var(--text-tertiary));
  transition: transform var(--duration-fast, 0.12s) ease;
  pointer-events: none;
}

.re-layout-tree__chevron.is-empty {
  visibility: hidden;
}

.re-layout-tree__icon-wrap {
  position: absolute;
  top: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 15px;
  height: 15px;
  margin-left: 0;
  transform: translateY(-50%);
  pointer-events: none;
}

.re-layout-tree__icon {
  flex: none;
  color: var(--ws-file-plain, var(--text-secondary));
}

.re-layout-tree__icon.is-root,
.re-layout-tree__icon.is-folder {
  color: var(--ws-folder, var(--text-secondary));
}

.re-layout-tree__icon.is-java {
  color: var(--ws-file-java, var(--status-warning));
}

.re-layout-tree__icon.is-xml {
  color: var(--ws-file-xml, var(--status-info, var(--brand-500)));
}

.re-layout-tree__icon.is-md {
  color: var(--ws-file-md, var(--text-secondary));
}

.re-layout-tree__icon.is-json {
  color: var(--ws-file-json, var(--status-warning));
}

.re-layout-tree__icon.is-yml {
  color: var(--ws-file-yml, var(--status-error));
}

.re-layout-tree__icon.is-properties {
  color: var(--ws-file-properties, var(--text-tertiary));
}

.re-layout-tree__icon.is-package,
.re-layout-tree__icon.is-npm,
.re-layout-tree__icon.is-rust,
.re-layout-tree__icon.is-go,
.re-layout-tree__icon.is-python,
.re-layout-tree__icon.is-code,
.re-layout-tree__icon.is-js,
.re-layout-tree__icon.is-ts,
.re-layout-tree__icon.is-react,
.re-layout-tree__icon.is-kotlin,
.re-layout-tree__icon.is-swift,
.re-layout-tree__icon.is-c,
.re-layout-tree__icon.is-cpp,
.re-layout-tree__icon.is-csharp,
.re-layout-tree__icon.is-ruby,
.re-layout-tree__icon.is-dart,
.re-layout-tree__icon.is-shell,
.re-layout-tree__icon.is-docker,
.re-layout-tree__icon.is-git,
.re-layout-tree__icon.is-lock,
.re-layout-tree__icon.is-license,
.re-layout-tree__icon.is-info,
.re-layout-tree__icon.is-key,
.re-layout-tree__icon.is-table,
.re-layout-tree__icon.is-database,
.re-layout-tree__icon.is-image,
.re-layout-tree__icon.is-audio,
.re-layout-tree__icon.is-video,
.re-layout-tree__icon.is-font,
.re-layout-tree__icon.is-archive,
.re-layout-tree__icon.is-binary,
.re-layout-tree__icon.is-data,
.re-layout-tree__icon.is-text,
.re-layout-tree__icon.is-tex,
.re-layout-tree__icon.is-toml {
  color: var(--ws-file-plain, var(--text-secondary));
}

.re-layout-tree__icon.is-npm {
  color: var(--ws-file-npm, var(--ws-file-package, var(--brand-500)));
}

.re-layout-tree__icon.is-docker {
  color: var(--ws-file-docker, var(--status-info, var(--brand-500)));
}

.re-layout-tree__icon.is-git {
  color: var(--ws-file-git, var(--status-error));
}

.re-layout-tree__icon.is-type-json {
  color: var(--ws-file-json, var(--status-warning));
}

.re-layout-tree__label.is-folder-label {
  color: var(--ws-text, var(--text-primary));
}

.re-layout-tree__label {
  flex: 1;
  min-width: 0;
  margin-left: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 20px;
}

/* 长路径折叠：常态显示首段…末段，悬停展开全名 */
.re-layout-tree__label-full {
  display: none;
}

.re-layout-tree__row:hover .re-layout-tree__label-full,
.re-layout-tree__row:focus-within .re-layout-tree__label-full {
  display: inline;
}

.re-layout-tree__row:hover .re-layout-tree__label-folded,
.re-layout-tree__row:focus-within .re-layout-tree__label-folded {
  display: none;
}

.re-layout-tree__label.is-git-m {
  color: var(--ws-git-modified, var(--status-warning));
}

.re-layout-tree__label.is-git-a,
.re-layout-tree__label.is-git-u {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__label.is-git-d {
  color: var(--ws-git-deleted, var(--status-error));
}

.re-layout-tree__label.is-git-c {
  color: var(--ws-git-conflict, var(--status-error));
}

.re-layout-tree__actions {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 2px;
  opacity: 0;
}

.re-layout-tree__row:hover .re-layout-tree__actions,
.re-layout-tree__row.is-active .re-layout-tree__actions,
.re-layout-tree__row:focus-within .re-layout-tree__actions {
  opacity: 1;
}

.re-layout-tree__status {
  flex: none;
  margin-right: 16px;
  font-size: 12px;
  line-height: 1;
  text-align: right;
}

.re-layout-tree__status-dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin-right: 16px;
  border-radius: 50%;
}

.re-layout-tree__status-dot.is-m {
  background: var(--ws-git-modified, var(--status-warning));
}

.re-layout-tree__status-dot.is-a,
.re-layout-tree__status-dot.is-u {
  background: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__status-dot.is-d {
  background: var(--ws-git-deleted, var(--status-error));
}

.re-layout-tree__status-dot.is-c {
  background: var(--ws-git-conflict, var(--status-error));
}

.re-layout-tree__status.is-m {
  color: var(--ws-git-modified, var(--status-warning));
}

.re-layout-tree__status.is-a {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__status.is-u {
  color: var(--ws-git-added, var(--status-success));
}

.re-layout-tree__status.is-d {
  color: var(--ws-git-deleted, var(--status-error));
}

.re-layout-tree__empty {
  margin: 24px 12px;
  color: var(--text-tertiary);
  font-size: 12px;
  text-align: center;
}
</style>
