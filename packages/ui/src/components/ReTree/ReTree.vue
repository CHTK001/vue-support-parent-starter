<template>
  <div
    class="re-tree"
    :class="[`re-tree--${effectiveDensity}`, { 're-tree--toolbar-visible': showToolbar, 're-tree--sticky': stickyParent, 're-tree--connector': connector }]"
    :style="rootStyle"
  >
    <div v-if="showToolbar" class="re-tree__toolbar">
      <el-button v-if="enableAdd" plain @click="addRoot">添加根节点</el-button>
      <el-button v-if="enableExpandAll" plain @click="expandAll">展开全部</el-button>
      <el-button v-if="enableCollapseAll" plain @click="collapseAll">收起全部</el-button>
      <slot name="toolbar-extra" />
    </div>

    <div class="re-tree__body" :class="{ 're-tree__body--scroll': !!bodyStyle }" :style="bodyStyle">
      <el-tree
        ref="treeRef"
        :data="treeData"
        :props="resolvedProps"
        :node-key="nodeKey"
        :empty-text="emptyText"
        :render-after-expand="renderAfterExpand"
        :check-strictly="checkStrictly"
        :default-expand-all="defaultExpandAll"
        :expand-on-click-node="expandOnClickNode"
        :check-on-click-node="checkOnClickNode"
        :check-descendants="checkDescendants"
        :auto-expand-parent="autoExpandParent"
        :default-checked-keys="defaultCheckedKeys"
        :default-expanded-keys="defaultExpandedKeys"
        :current-node-key="currentNodeKey"
        :show-checkbox="showCheckbox"
        :draggable="draggableComputed"
        :allow-drag="allowDrag"
        :allow-drop="allowDrop"
        :lazy="lazyComputed"
        :highlight-current="highlightCurrent"
        :load="loadFunction"
        :filter-node-method="filterNodeMethod"
        :accordion="accordion"
        :indent="indent"
        :icon="icon"
        :highlight-class="highlightClass"
        @node-click="onNodeClick"
        @node-contextmenu="onNodeContextmenu"
        @check-change="onCheckChange"
        @check="onCheck"
        @current-change="onCurrentChange"
        @node-expand="onNodeExpand"
        @node-collapse="onNodeCollapse"
        @node-drag-start="onNodeDragStart"
        @node-drag-enter="onNodeDragEnter"
        @node-drag-leave="onNodeDragLeave"
        @node-drag-over="onNodeDragOver"
        @node-drag-end="onNodeDragEnd"
        @node-drop="onNodeDrop"
      >
        <template #default="{ node, data }">
          <div
            class="re-tree__custom-node"
            :style="data.bgColor ? { backgroundColor: data.bgColor } : undefined"
          >
            <span v-if="iconVisible(data, node)" class="re-tree__node-icon" aria-hidden="true">
              <slot name="node-icon" :node="data" :elNode="node" :icon="iconNameOf(data, node)">
                <ReFileIcon :icon="iconNameOf(data, node)" :size="nodeIconSize" />
              </slot>
            </span>

            <span class="re-tree__node-label">
              <slot name="label" :node="data" :elNode="node">
                {{ node.label }}
              </slot>
            </span>

            <span v-if="editable || $slots.actions" class="re-tree__node-actions" @click.stop>
              <slot name="actions" :node="data" :elNode="node" :edit="() => handleEdit(node, data)" :remove="() => handleRemove(node, data)" :add="() => handleAdd(node, data)">
                <el-button v-if="enableAdd" link type="primary" @click.stop="handleAdd(node, data)">添加</el-button>
                <el-button v-if="enableEdit" link type="primary" @click.stop="handleEdit(node, data)">编辑</el-button>
                <el-button v-if="enableRemove" link type="danger" @click.stop="handleRemove(node, data)">删除</el-button>
              </slot>
            </span>
          </div>
        </template>
      </el-tree>
    </div>

    <ReDialog v-model="dialogVisible" :title="dialogTitle" width="400px">
      <el-form :model="formData" label-width="80px">
        <el-form-item label="名称">
          <el-input v-model="labelInput" />
        </el-form-item>
        <slot name="dialog-form" :form="formData" :node="editingNodeData" />
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmDialog">确定</el-button>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import {
  computed,
  ref,
  nextTick,
  watch,
  inject,
  provide } from "vue";
import { ElTree,
  ElButton,
  ElForm,
  ElFormItem,
  ElInput,
} from "element-plus";
import type Node from "element-plus/es/components/tree/src/model/node";
import type { TreeNodeData } from "element-plus";
import type { ReTreeItem, ReTreeEmitParams, ReTreeDragEvent, ReTreeNodeIconSpec, ReTreeLoader } from "./types";
import { useDataSource, http } from "@repo/core";
import { yieldToMain } from "@repo/utils";
import { resolveFileIconName } from "@repo/assets/file-icons";
import ReDialog from "../ReDialog";
import ReFileIcon from "../ReFileIcon";

interface ReTreeProps {
  // -- 数据源双模式 --
  /**
   * 静态数据（与 url/loader 互斥）。
   *
   * <p>传函数则等价于 {@link loader}，走远程加载（与 ReTable / ReSelect 的
   * 「data 传函数 = 加载器」约定一致）；根节点以 {@code null} 调用，
   * 子节点懒加载时以父节点数据调用。两者都传时以 data 的函数形态优先。</p>
   */
  data?: ReTreeItem[] | ReTreeLoader;
  /** 远程数据 url（便捷别名；统一口径为 data（数组｜函数）+ loader，同 ReTable / ReSelect） */
  url?: string;
  /** 远程数据加载器（与 data 传函数等价，url 为便捷别名） */
  loader?: ReTreeLoader;
  /** 远程默认展开的节点 id 列表（即初始展开级，影响懒加载） */
  defaultExpandedKeys?: (string | number)[];

  // -- el-tree 原生属性 --
  nodeKey?: string;
  emptyText?: string;
  renderAfterExpand?: boolean;
  checkStrictly?: boolean;
  defaultExpandAll?: boolean;
  expandOnClickNode?: boolean;
  checkOnClickNode?: boolean;
  checkDescendants?: boolean;
  autoExpandParent?: boolean;
  defaultCheckedKeys?: (string | number)[];
  currentNodeKey?: string | number;
  showCheckbox?: boolean;
  draggable?: boolean;
  allowDrag?: (node: Node) => boolean;
  allowDrop?: (draggingNode: Node, dropNode: Node, type: "inner" | "prev" | "next") => boolean;
  props?: { children?: string; label?: string; disabled?: string; isLeaf?: string; class?: string | ((data: TreeNodeData, node: Node) => string | Record<string, boolean>) };
  lazy?: boolean;
  highlightCurrent?: boolean;
  load?: (node: Node, resolve: (data: ReTreeItem[]) => void) => void;
  filterNodeMethod?: (value: string, data: TreeNodeData, node: Node) => boolean;
  accordion?: boolean;
  indent?: number;
  icon?: string | object;
  highlightClass?: string;

  // -- ReTree 自身扩展 --
  /**
   * 视觉密度：
   * - `compact`（默认）：IDE 侧栏树——13px、24px 行高、悬停整行浅底；
   * - `default`：14px / 32px 行高样式。
   * 折叠箭头两种密度都复用 Element Plus 的三角（不再自绘 chevron）。
   */
  /** 布局：el（默认，原生 el-tree 观感）/ koi（IDE 侧栏紧凑观感） */
  layout?: "el" | "koi";
  density?: "compact" | "default";
  /**
   * 吸顶父级：滚动时把当前可见节点的祖先行钉在视口顶部（IDE 文件树效果）。
   *
   * <p>钉住的是**真实节点行**（不是叠一层假行），因此选中、悬停、拖拽、右键都照常可用；
   * 各层级 top 由 CSS 变量 {@code --re-tree-row-h} 累加，两种 layout 共用同一套规则。</p>
   */
  stickyParent?: boolean;
  /**
   * 树自带滚动视口高度（数字按 px）。不传时跟随外部容器滚动，吸顶按「最近滚动容器」生效。
   */
  maxHeight?: number | string;
  /**
   * 节点图标（默认关闭，不改变既有页面观感）：
   * - `true`：按节点名称 / 后缀自动识别（文件夹、代码、md、xml、pdf、图片、压缩包……）；
   * - 函数：返回图标名（`code` / `md` / `folder` …）或 `{ name | ext | directory }`，返回 `null` 隐藏；
   * - `#node-icon` 插槽可完全接管渲染。
   *
   * 素材来自 {@code @repo/assets} 的 Fluent 文件图标（与 ReFileIcon / 文件管理器同一套）。
   */
  nodeIcon?: boolean | ((data: ReTreeItem, node: Node) => ReTreeNodeIconSpec | string | null);
  /** 节点图标尺寸（px），默认 16 */
  nodeIconSize?: number;
  /** 追加/覆盖「后缀 → 图标名」映射，优先于内置映射（如 `{ ts: "video" }` 改回 Fluent 默认） */
  nodeIconExt?: Record<string, string>;
  /**
   * 层级连接线（IDE 缩进引导线）：为每个节点画出祖先层级竖线，最多 12 层。
   *
   * <p>线是行内绝对定位伪元素 + 按层宽裁切，吸顶行滚动时线与行一起走，视觉连续。</p>
   */
  connector?: boolean;
  /**
   * 全树单条展开路径：展开任意节点时，其它不在其祖先链上的已展开节点自动收起
   * （祖先保持展开，所以被展开的节点始终可见）。
   *
   * <p>与 {@link accordion} 的区别：accordion 只约束「同级互斥」，本属性约束整棵树；
   * 初始 `defaultExpandAll` 不受约束，第一次手动展开后即收敛到单路径。</p>
   */
  expandUnique?: boolean;
  editable?: boolean;
  showToolbar?: boolean;
  enableAdd?: boolean;
  enableEdit?: boolean;
  enableRemove?: boolean;
  enableExpandAll?: boolean;
  enableCollapseAll?: boolean;
}

const props = withDefaults(defineProps<ReTreeProps>(), {
  data: undefined,
  url: undefined,
  loader: undefined,
  defaultExpandedKeys: () => [],

  nodeKey: "id",
  emptyText: "暂无数据",
  renderAfterExpand: true,
  checkStrictly: false,
  defaultExpandAll: false,
  expandOnClickNode: true,
  checkOnClickNode: false,
  checkDescendants: false,
  autoExpandParent: true,
  defaultCheckedKeys: () => [],
  showCheckbox: false,
  draggable: false,
  allowDrag: undefined,
  allowDrop: undefined,
  props: undefined,
  lazy: true, // 默认懒加载
  highlightCurrent: false,
  load: undefined,
  filterNodeMethod: undefined,
  accordion: false,
  indent: 16,
  icon: undefined,
  highlightClass: "",
  layout: "el",
  density: undefined,
  stickyParent: false,
  maxHeight: undefined,
  nodeIcon: false,
  nodeIconSize: 16,
  nodeIconExt: undefined,
  connector: false,
  expandUnique: false,
  editable: false,
  showToolbar: false,
  enableAdd: false,
  enableEdit: false,
  enableRemove: false,
  enableExpandAll: false,
  enableCollapseAll: false,
});

/** 密度：显式 density 优先；否则由 layout 推导（el→default，koi→compact） */
const effectiveDensity = computed<"compact" | "default">(
  () => props.density ?? (props.layout === "koi" ? "compact" : "default"),
);

const emit = defineEmits<{
  (e: "node-click", data: ReTreeItem, node: Node, event: MouseEvent): void;
  (e: "node-contextmenu", event: Event, data: ReTreeItem, node: Node): void;
  (e: "check-change", data: ReTreeItem, checked: boolean, indeterminate: boolean): void;
  (e: "check", data: ReTreeItem, checkedInfo: { checkedKeys: (string | number)[]; checkedNodes: ReTreeItem[]; halfCheckedKeys: (string | number)[]; halfCheckedNodes: ReTreeItem[] }): void;
  (e: "current-change", data: ReTreeItem | null, node: Node | null): void;
  (e: "node-expand", data: ReTreeItem, node: Node): void;
  (e: "node-collapse", data: ReTreeItem, node: Node): void;
  (e: "node-drag-start", node: Node, event: DragEvent): void;
  (e: "node-drag-enter", draggingNode: Node, dropNode: Node, event: DragEvent): void;
  (e: "node-drag-leave", draggingNode: Node, dropNode: Node, event: DragEvent): void;
  (e: "node-drag-over", draggingNode: Node, dropNode: Node, event: DragEvent): void;
  (e: "node-drag-end", draggingNode: Node, dropNode: Node | null, dropType: string | null, event: DragEvent): void;
  (e: "node-drop", draggingNode: Node, dropNode: Node, dropType: string, event: DragEvent): void;
  (e: "re-edit", payload: ReTreeEmitParams): void;
  (e: "re-remove", payload: ReTreeEmitParams): void;
  (e: "re-add", payload: ReTreeEmitParams): void;
  (e: "update:data", data: ReTreeItem[]): void;
}>();

/** el-tree 公开方法类型契约（本地宽松声明，规避官方类型与 ReTreeItem 的差异） */
interface ElTreeMethods {
  filter(value: string): void;
  getCheckedNodes(leafOnly?: boolean): TreeNodeData[];
  getCheckedKeys(leafOnly?: boolean): Array<string | number>;
  setCheckedKeys(keys: Array<string | number>, leafOnly?: boolean): void;
  setChecked(data: TreeNodeData | string | number, checked: boolean, deep?: boolean): void;
  getHalfCheckedNodes(): TreeNodeData[];
  getHalfCheckedKeys(): Array<string | number>;
  getCurrentKey(): string | number | null;
  getCurrentNode(): TreeNodeData | null;
  setCurrentKey(key: string | number): void;
  setCurrentNode(node: TreeNodeData): void;
  getNode(data: TreeNodeData | string | number): Node | undefined;
  remove(data: TreeNodeData | string | number): void;
  append(data: TreeNodeData, parent: TreeNodeData): void;
  insertBefore(data: TreeNodeData, ref: TreeNodeData): void;
  insertAfter(data: TreeNodeData, ref: TreeNodeData): void;
  updateKeyChildren(key: string | number, data: TreeNodeData[]): void;
}

/** 使用宽松的公开方法接口，匹配 el-tree 实例（官方类型不全，尤其是 expandAll/collapseAll） */
const treeRef = ref<ElTreeMethods | null>(null);

// ---- 数据源处理 ----
/**
 * 数据源类型：data 传数组 = local；data 传函数等价于 loader；url = url；loader = loader。
 * 优先级 data(函数) &gt; loader &gt; url，与 ReSelect / ReTable 的 data+loader 口径一致。
 */
const sourceType = computed<"local" | "url" | "loader">(() => {
  if (typeof props.data === "function") return "loader";
  if (Array.isArray(props.data)) return "local";
  if (typeof props.loader === "function") return "loader";
  if (props.url !== undefined) return "url";
  return "local";
});

/** 生效的远程加载器：data 传函数优先，其次 loader */
const activeLoader = computed<ReTreeLoader | undefined>(() =>
  typeof props.data === "function" ? props.data : props.loader,
);

const treeData = ref<ReTreeItem[]>(Array.isArray(props.data) ? props.data : []);

// 远程数据加载（首次加载根节点）——source 恒返回 ReTreeItem[]，避免混合 url 字符串破坏类型
const { loading: rootLoading, data: rootData, reload: rootReload } = useDataSource<ReTreeItem[]>(
  () => {
    if (sourceType.value === "url") {
      // url 模式：直接发请求拿根节点
      return http()
        .get(props.url!)
        .then(r => {
          const data = r.data;
          const arr = Array.isArray(data) ? data : (data as Record<string, unknown>).data ?? [];
          return arr as ReTreeItem[];
        })
        .catch(() => [] as ReTreeItem[]);
    }
    if (sourceType.value === "loader") {
      // loader / data 传函数：需要由外部提供根节点数据，根节点以 null 调用
      if (typeof activeLoader.value === "function") {
        return activeLoader.value(null as unknown as ReTreeItem) ?? [];
      }
      return [] as ReTreeItem[];
    }
    return Array.isArray(props.data) ? props.data : [];
  }
);

watch(rootData, (v) => {
  if (v) {
    treeData.value = v;
    emit("update:data", v);
  }
}, { immediate: true });

/**
 * 显式重新加载根节点。
 *
 * <p>先让一帧再取数：让树上的 loading 态先画出来，而不是「按下去没反应、
 * 过一会儿整棵树一起刷新」把主线程堵住（与 ReTable / ReSelect 同一口径）。</p>
 */
async function reloadTree(): Promise<void> {
  await yieldToMain();
  await rootReload();
}

// 本地模式下，外部 props.data 异步加载完成后需要同步到内部 treeData
watch(() => props.data, (v) => {
  if (sourceType.value === "local" && Array.isArray(v)) {
    treeData.value = v;
  }
});

// 懒加载函数（由 el-tree 的 load prop 触发）
const loadFunction = (node: Node, resolve: (data: ReTreeItem[]) => void) => {
  // 本地模式：children 已在 data 中提前给出，无需再走 load
  if (sourceType.value === "local") {
    const nodeData = node.data as ReTreeItem;
    const children = nodeData.children;
    resolve(children ?? []);
    return;
  }

  // 远程模式：调用 loader 或基于 url 拉取
  const parentId = node.key;
  if (props.url && parentId) {
    // url 模式：拼接 url + query?parentId=xxx
    const fullUrl = `${props.url}${props.url.includes("?") ? "&" : "?"}parentId=${encodeURIComponent(parentId)}`;
    http()
      .get(fullUrl)
      .then(r => {
        const data = r.data;
        const arr = Array.isArray(data) ? data : (data as Record<string, unknown>).data ?? [];
        resolve(arr as ReTreeItem[]);
      })
      .catch(() => resolve([]));
    return;
  }

  if (activeLoader.value && parentId) {
    Promise.resolve(activeLoader.value(node.data as ReTreeItem))
      .then(resolve)
      .catch(() => resolve([]));
    return;
  }

  resolve([]);
};

const lazyComputed = computed(() => sourceType.value !== "local" && !!props.lazy);

const options = computed(() => props.props || { children: "children", label: "label", disabled: "disabled" });

/** 吸顶最多覆盖 8 层：更深层的节点不参与吸顶（否则会被夹到同一 top 上互相覆盖） */
const MAX_STICKY_LEVEL = 8;

/** 连接线最多覆盖 12 层（更深层不再画线） */
const MAX_GUIDE_LEVEL = 12;

/** 根节点样式变量：缩进宽度供连接线按层计算 */
const rootStyle = computed<Record<string, string>>(() => ({
  "--re-tree-indent": `${props.indent}px`,
}));

/**
 * 滚动视口高度：只有显式给了 maxHeight 才让树自己滚。
 *
 * <p>没有自带滚动容器时 `position: sticky` 会跟随外层滚动——语义仍成立（祖先行钉在最近
 * 滚动容器顶部、随自身子树结束回位），但「钉在树自己的视口」需要树自己滚，故默认不接管高度。</p>
 */
const bodyStyle = computed<Record<string, string> | undefined>(() => {
  const value = props.maxHeight;
  if (value === undefined || value === null || value === "") return undefined;
  const maxHeight = typeof value === "number" ? `${value}px` : String(value);
  return { maxHeight, overflowY: "auto", overflowX: "hidden" };
});

/**
 * 节点根类名：吸顶要按层级累加 top，而 el-tree 只在节点根上收 `props.class`（数据里拿不到 level）。
 *
 * <p>与宿主传入的 `props.class` 合并——函数 / 字符串 / 对象三种形态都保留，只追加
 * `re-tree-node--lv-N`；未开启 stickyParent 时不加任何自有类。</p>
 */
function nodeClassOf(data: TreeNodeData, node: Node): string | Record<string, boolean> {
  const own: Record<string, boolean> = {};
  const level = node.level;
  const stickyLevel = props.stickyParent ? MAX_STICKY_LEVEL : 0;
  const guideLevel = props.connector ? MAX_GUIDE_LEVEL : 0;
  const maxLevel = Math.max(stickyLevel, guideLevel);
  if (maxLevel && level <= maxLevel) {
    own[`re-tree-node--lv-${level}`] = true;
  }
  if (iconVisible(data as ReTreeItem, node)) {
    own["re-tree-node--with-icon"] = true;
  }
  const userClass = options.value.class;
  if (!userClass) return own;
  const resolved = typeof userClass === "function" ? userClass(data, node) : userClass;
  if (!resolved) return own;
  if (typeof resolved === "string") return { [resolved]: true, ...own };
  return { ...resolved, ...own };
}

/**
 * 源码树里与 Fluent 默认映射冲突的后缀。
 *
 * <p>Fluent 的全量表按资源管理器口径：`.ts` 是 MPEG 传输流（渲染成 video）、`.tsx` / `.vue` /
 * `.svelte` 未收录；而用 ReTree 的多数是源码树，按「代码」渲染更符合预期。宿主可用
 * {@link nodeIconExt} 覆盖回来（例如 `{ ts: "video" }`）。</p>
 */
const SOURCE_EXT_ICONS: Record<string, string> = {
  ts: "code",
  tsx: "code",
  mts: "code",
  cts: "code",
  vue: "code",
  svelte: "code",
  astro: "code",
  mjs: "code",
  cjs: "code",
};

/** 取节点 label（按 props.label 字段，非字符串转显示串） */
function nodeLabelOf(data: ReTreeItem): string {
  const value = data[(options.value.label as string) || "label"];
  if (typeof value === "string") return value;
  return value === undefined || value === null ? "" : String(value);
}

/**
 * 节点图标名（`folder` / `code` / `md` / `xml` …）；空串表示不显示。
 *
 * <p>图标素材唯一实现在 {@code @repo/assets}（ReFileIcon / 文件管理器共用），这里只决定
 * 「用哪一张」：宿主映射 → 源码树内置覆盖 → Fluent 全量表。</p>
 */
function iconNameOf(data: ReTreeItem, node: Node): string {
  const spec = props.nodeIcon;
  if (!spec) return "";
  let resolved: string | ReTreeNodeIconSpec | null;
  if (typeof spec === "function") {
    resolved = spec(data, node);
    if (!resolved) return "";
    if (typeof resolved === "string") return resolved;
  } else {
    resolved = { name: nodeLabelOf(data), directory: !node.isLeaf };
  }
  if (resolved.directory) return "folder";
  const name = resolved.name ?? nodeLabelOf(data);
  const parts = name.split(".").slice(1);
  const ext = (resolved.ext ?? parts[parts.length - 1] ?? "").replace(/^\./, "").toLowerCase();
  const mapped = (ext ? props.nodeIconExt?.[ext] : undefined) ?? (ext ? SOURCE_EXT_ICONS[ext] : undefined);
  if (mapped) return mapped;
  return resolveFileIconName({ name, ext });
}

/** 该节点是否渲染图标（供模板 v-if 与自定义插槽共用同一判据） */
function iconVisible(data: ReTreeItem, node: Node): boolean {
  return Boolean(iconNameOf(data, node));
}

/** 当前 label 字段名（供表单 v-model 使用） */
const labelKey = computed(() => getLabelKey());

/**
 * 弹窗「名称」输入框的绑定值。
 *
 * <p>原来这里写的是 {@code v-model="(formData[labelKey] as string)"} —— 用 `as` 把类型
 * 直接糊过去。本仓对同一处问题（`ReTree/index.vue`）采用的是可写 computed 收口，
 * 这里与之一致：读时把非字符串按显示需要转成字符串，写时只改 {@link labelKey} 这一个字段，
 * 读写落在同一处，运行时行为和原先完全一致，同时不再靠 `as` 绕过类型检查。</p>
 *
 * <p>与 `CytoscapeGraph.vue` 里「宁可删掉调了不存在 API 的那行、也不用 `as any` 糊」
 * 是同一口径：`as` 只让检查闭嘴，不会让代码变对。</p>
 */
const labelInput = computed<string>({
  get() {
    const v = formData.value[labelKey.value];
    if (typeof v === "string") return v;
    return v === undefined || v === null ? "" : String(v);
  },
  set(v: string) {
    /* 用整体替换而不是就地写字段：formData 是 ref，替换同样触发响应式刷新，
       且不会与 `formData.value = { ...data }`（编辑时整体复制节点）那套写法冲突。 */
    formData.value = { ...formData.value, [labelKey.value]: v };
  },
});

const resolvedProps = computed(() => ({
  children: options.value.children || "children",
  label: options.value.label || "label",
  disabled: options.value.disabled || "disabled",
  isLeaf: options.value.isLeaf,
  class: nodeClassOf,
} as Record<string, unknown>));

const draggableComputed = computed(() => props.draggable);

// Dialog
const dialogVisible = ref(false);
const dialogTitle = ref("");
const editingNode = ref<Node | null>(null);
const editingNodeData = ref<ReTreeItem | null>(null);
const editingParentNode = ref<Node | null>(null);
const isEditing = ref(false);
const formData = ref<Record<string, unknown>>({});

function getNodeData(node: Node | null): ReTreeItem | null {
  return node?.data ?? null;
}

function getLabelKey(): string {
  return (options.value.label as string) || "label";
}

function findParent(tree: ReTreeItem[], target: ReTreeItem): ReTreeItem | null {
  for (const item of tree) {
    if (item.children?.includes(target)) return item;
    if (item.children) {
      const found = findParent(item.children, target);
      if (found) return found;
    }
  }
  return null;
}

function onNodeClick(data: ReTreeItem, node: Node, ..._rest: unknown[]): void {
  emit("node-click", data, node, _rest[0] as MouseEvent);
}

function onNodeContextmenu(event: Event, data: ReTreeItem, node: Node): void {
  emit("node-contextmenu", event, data, node);
}

function onCheckChange(data: ReTreeItem, checked: boolean, indeterminate: boolean): void {
  emit("check-change", data, checked, indeterminate);
}

function onCheck(data: ReTreeItem, checkedInfo: { checkedKeys: (string | number)[]; checkedNodes: ReTreeItem[]; halfCheckedKeys: (string | number)[]; halfCheckedNodes: ReTreeItem[] }): void {
  emit("check", data, checkedInfo);
}

function onCurrentChange(data: ReTreeItem | null, node: Node | null): void {
  emit("current-change", data, node);
}

function onNodeExpand(data: ReTreeItem, node: Node): void {
  emit("node-expand", data, node);
  if (props.expandUnique) collapseOutsidePath(node);
}

/**
 * 全树单路径：把「不在本次展开节点祖先链上」的已展开节点收起。
 *
 * <p>祖先必须保留，否则刚展开的节点会连同父级一起消失；停顿条件是虚拟根（level 0）。</p>
 */
function collapseOutsidePath(expanded: Node): void {
  const keep = new Set<Node>();
  let cursor: Node | null = expanded;
  while (cursor && cursor.level > 0) {
    keep.add(cursor);
    cursor = cursor.parent ?? null;
  }
  eachTreeNode((node) => {
    if (node.expanded && !keep.has(node)) node.collapse();
  });
}

function onNodeCollapse(data: ReTreeItem, node: Node): void {
  emit("node-collapse", data, node);
}

function onNodeDragStart(node: Node, event: DragEvent): void {
  emit("node-drag-start", node, event);
}

function onNodeDragEnter(draggingNode: Node, dropNode: Node, event: DragEvent): void {
  emit("node-drag-enter", draggingNode, dropNode, event);
}

function onNodeDragLeave(draggingNode: Node, dropNode: Node, event: DragEvent): void {
  emit("node-drag-leave", draggingNode, dropNode, event);
}

function onNodeDragOver(draggingNode: Node, dropNode: Node, event: DragEvent): void {
  emit("node-drag-over", draggingNode, dropNode, event);
}

function onNodeDragEnd(draggingNode: Node, dropNode: Node | null, dropType: string | null, event: DragEvent): void {
  emit("node-drag-end", draggingNode, dropNode, dropType, event);
}

function onNodeDrop(draggingNode: Node, dropNode: Node, dropType: string, event: DragEvent): void {
  emit("node-drop", draggingNode, dropNode, dropType, event);
}

// Custom actions
function handleAdd(node: Node, data: ReTreeItem): void {
  dialogTitle.value = `添加子节点到 "${node.label}"`;
  editingNode.value = node;
  editingNodeData.value = data;
  editingParentNode.value = node;
  isEditing.value = false;
  const labelKey = getLabelKey();
  formData.value = { [labelKey]: "" };
  dialogVisible.value = true;
}

function handleEdit(node: Node, data: ReTreeItem): void {
  dialogTitle.value = `编辑 "${node.label}"`;
  editingNode.value = node;
  editingNodeData.value = data;
  editingParentNode.value = node.parent;
  isEditing.value = true;
  formData.value = { ...data };
  dialogVisible.value = true;
}

/**
 * 删除一个节点。
 *
 * <p>踩过的坑：不能只用 {@code node.parent} 判断「有没有父节点」。el-tree 会给
 * **根层节点**也挂一个 parent —— 那是它内部的**虚拟根**，`level` 为 0，且它的 `data`
 * 是**整棵树的数组**而不是某个节点对象（见 element-plus `model/node.mjs` 里
 * `if (this.level === 0 && isArray(this.data)) children = this.data`）。
 * 于是 `parent.data[childrenKey]` 会算出 `undefined`，紧接着 `siblings.indexOf(data)`
 * 抛 `TypeError: Cannot read properties of undefined (reading 'indexOf')`；
 * 该异常被 Vue 的事件错误处理吞进 console，外层只表现为「点删除毫无反应」。
 *
 * <p>所以真正的判别式是 **{@code parent.level === 0}**（虚拟根），而不是 parent 是否存在：
 * 根层节点要落到 {@code treeData} 上删，其余节点删它真实的同级列表。
 */
function handleRemove(node: Node, data: ReTreeItem): void {
  const parent = node.parent;
  const childrenKey = options.value.children || "children";

  /* level 为 0 的是内部虚拟根：它的 data 是整棵树的数组，必须回到 treeData 上定位。
     另外 `siblings` 可能不是数组（自定义 children 键、或懒加载未展开），
     必须判类型后再 indexOf —— 否则同样会抛错并静默失败。 */
  const rawSiblings =
    parent && parent.level > 0
      ? ((parent.data as Record<string, unknown>)[childrenKey] as ReTreeItem[] | undefined)
      : treeData.value;
  const siblings = Array.isArray(rawSiblings) ? rawSiblings : undefined;
  if (siblings) {
    const idx = siblings.indexOf(data);
    if (idx > -1) siblings.splice(idx, 1);
  }

  treeData.value = [...treeData.value];
  emit("re-remove", { item: data, tree: treeData.value });
  emit("update:data", treeData.value);
}

function addRoot(): void {
  dialogTitle.value = "添加根节点";
  editingNode.value = null;
  editingNodeData.value = null;
  editingParentNode.value = null;
  isEditing.value = false;
  const labelKey = getLabelKey();
  formData.value = { [labelKey]: "" };
  dialogVisible.value = true;
}

function confirmDialog(): void {
  const childrenKey = options.value.children || "children";
  const labelKey = getLabelKey();

  if (isEditing.value && editingNodeData.value) {
    Object.assign(editingNodeData.value, formData.value);
    emit("re-edit", { item: editingNodeData.value, tree: treeData.value });
  } else if (editingParentNode.value) {
    const newNode: ReTreeItem = { ...formData.value, [childrenKey]: [] };
    const parentData = editingParentNode.value.data as Record<string, unknown>;
    const siblings = (parentData[childrenKey] as ReTreeItem[]) || [];
    siblings.push(newNode);
    parentData[childrenKey] = siblings;
    if (editingParentNode.value) {
      editingParentNode.value.expand();
    }
    emit("re-add", { item: newNode, tree: treeData.value });
  } else {
    const newNode: ReTreeItem = { ...formData.value, [childrenKey]: [] };
    treeData.value.push(newNode);
    treeData.value = [...treeData.value];
    emit("re-add", { item: newNode, tree: treeData.value });
  }
  emit("update:data", treeData.value);
  dialogVisible.value = false;
}

function filter(value: string): void {
  treeRef.value?.filter(value);
}

/**
 * 经 el-tree 的 `store.root.childNodes` 递归展开/折叠。
 *
 * Element Plus 2.14 的 ElTree 本身没有 `expandAll/collapseAll` 方法（旧声明与
 * 运行时不一致，直接调用会抛 `is not a function`）；节点模型上只有
 * `Node.expand()/collapse()` 与 `childNodes`，故这里按深度优先遍历实现同一契约。
 */
function eachTreeNode(callback: (node: Node) => void): void {
  const root = (treeRef.value as unknown as { store?: { root?: Node } } | null)?.store?.root;
  if (!root) return;
  const walk = (node: Node): void => {
    callback(node);
    for (const child of node.childNodes ?? []) walk(child);
  };
  for (const child of root.childNodes ?? []) walk(child);
}

/** 展开全部节点（工具栏按钮调用） */
function expandAll(): void {
  eachTreeNode((node) => node.expand());
}

/** 收起全部节点（工具栏按钮调用） */
function collapseAll(): void {
  eachTreeNode((node) => node.collapse());
}

function getCheckedNodes(leafOnly?: boolean): ReTreeItem[] {
  return (treeRef.value?.getCheckedNodes(leafOnly) ?? []) as ReTreeItem[];
}

function getCheckedKeys(leafOnly?: boolean): (string | number)[] {
  return treeRef.value?.getCheckedKeys(leafOnly) ?? [];
}

function setCheckedKeys(keys: (string | number)[], leafOnly?: boolean): void {
  treeRef.value?.setCheckedKeys(keys, leafOnly);
}

function setChecked(data: ReTreeItem | (string | number), checked: boolean, deep?: boolean): void {
  treeRef.value?.setChecked(data, checked, deep);
}

function getHalfCheckedNodes(): ReTreeItem[] {
  return (treeRef.value?.getHalfCheckedNodes() ?? []) as ReTreeItem[];
}

function getHalfCheckedKeys(): (string | number)[] {
  return treeRef.value?.getHalfCheckedKeys() ?? [];
}

function getCurrentKey(): string | number | undefined {
  const key = treeRef.value?.getCurrentKey();
  return key == null ? undefined : (key as string | number);
}

function getCurrentNode(): ReTreeItem | undefined {
  return treeRef.value?.getCurrentNode() as ReTreeItem | undefined;
}

function setCurrentKey(key: string | number): void {
  treeRef.value?.setCurrentKey(key);
}

function setCurrentNode(node: ReTreeItem): void {
  treeRef.value?.setCurrentNode(node as TreeNodeData);
}

function getNode(data: ReTreeItem | (string | number)): Node | undefined {
  return treeRef.value?.getNode(data as TreeNodeData | string | number);
}

function remove(data: ReTreeItem | (string | number)): void {
  treeRef.value?.remove(data as TreeNodeData | string | number);
}

function append(data: ReTreeItem, parent: ReTreeItem | (string | number)): void {
  const parentData = typeof parent === "object" ? parent : undefined;
  treeRef.value?.append(data as TreeNodeData, parentData as TreeNodeData);
}

function insertBefore(data: ReTreeItem, ref: ReTreeItem | (string | number)): void {
  const refData = typeof ref === "object" ? ref : undefined;
  treeRef.value?.insertBefore(data as TreeNodeData, refData as TreeNodeData);
}

function insertAfter(data: ReTreeItem, ref: ReTreeItem | (string | number)): void {
  const refData = typeof ref === "object" ? ref : undefined;
  treeRef.value?.insertAfter(data as TreeNodeData, refData as TreeNodeData);
}

function updateKey(oldKey: string | number, newKey: string | number): void {
  treeRef.value?.updateKeyChildren(oldKey, []);
}

function updateKeyChildren(key: string | number, data: ReTreeItem[]): void {
  treeRef.value?.updateKeyChildren(key, data);
}

function filterNodeMethodWrapper(value: string, data: TreeNodeData, node: Node): boolean {
  if (props.filterNodeMethod) {
    return props.filterNodeMethod(value, data, node);
  }
  return true;
}

defineExpose({
  filter,
  getCheckedNodes,
  getCheckedKeys,
  setCheckedKeys,
  setChecked,
  getHalfCheckedNodes,
  getHalfCheckedKeys,
  getCurrentKey,
  getCurrentNode,
  setCurrentKey,
  setCurrentNode,
  getNode,
  remove,
  append,
  insertBefore,
  insertAfter,
  updateKey,
  updateKeyChildren,
  filterNodeMethod: filterNodeMethodWrapper,
  reload: reloadTree,
  expandAll,
  collapseAll,
});
</script>

<style scoped>
.re-tree {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  font-size: 14px;
  color: var(--el-text-color-primary);
  user-select: none;
}

.re-tree__toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  margin-bottom: 4px;
}

.re-tree__custom-node {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  gap: 4px;
  padding: 0;
  border-radius: 4px;
  flex-wrap: nowrap;
}

.re-tree__node-icon {
  display: inline-flex;
  align-items: center;
  flex: none;
}

.re-tree__node-label {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  line-height: 1.4;
}

.re-tree__node-actions {
  display: none;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.re-tree__custom-node:hover .re-tree__node-actions {
  display: flex;
}

.re-tree :deep(.el-tree-node__content) {
  box-sizing: border-box;
  height: auto;
  min-height: 32px;
  padding: 2px 0;
  border-radius: 6px;
}

/*
 * 折叠三角对齐：Element Plus 三角的墨迹中心比 SVG 盒中心低约 0.75px
 * （getBBox + getScreenCTM 实测），按盒子居中会读成「箭头偏下」，统一上提 1px 对齐文字中线。
 * 两种 layout 现在共用同一个 svg 三角，所以规则不再区分 compact / el。
 */
.re-tree :deep(.el-tree-node__expand-icon) {
  position: relative;
  top: -1px;
}

/* 带节点图标时，三角相对 16px 图标仍显低，再上提 2px（-1 → -3） */
.re-tree :deep(.re-tree-node--with-icon > .el-tree-node__content) .el-tree-node__expand-icon {
  top: -3px;
}

/* ---------- compact（默认）：IDE 侧栏树，参照 Winc / VS Code 文件树 ---------- */
.re-tree--compact {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.re-tree--compact .re-tree__custom-node {
  gap: 5px;
  padding: 0;
  border-radius: 4px;
}

.re-tree--compact .re-tree__node-label {
  font-size: 13px;
  line-height: 20px;
}

.re-tree--compact :deep(.el-tree-node__content) {
  display: flex;
  align-items: center;
  height: 24px;
  min-height: 24px;
  margin: 0 8px;
  padding: 0 6px 0 0;
  border-radius: 6px;
  flex-wrap: nowrap;
}

.re-tree--compact :deep(.el-tree-node__content > *) {
  align-self: center;
}

.re-tree--compact .re-tree__custom-node {
  height: 24px;
  align-items: center;
}

.re-tree--compact .re-tree__node-label {
  display: flex;
  align-items: center;
  height: 20px;
  min-width: 0;
}

.re-tree--compact :deep(.el-tree-node__content:hover) {
  background: var(--ws-hover, var(--el-fill-color-light));
}

.re-tree--compact :deep(.el-tree-node.is-current > .el-tree-node__content) {
  color: var(--ws-text, var(--el-color-primary));
  background: var(--ws-selected-unfocused, var(--el-color-primary-light-9));
}

.re-tree--compact:focus-within :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--ws-selected, var(--el-color-primary-light-9));
}

/* 折叠箭头：两种 layout 统一用 Element Plus 的三角（koi 也显示 svg，不再自绘 chevron） */
.re-tree--compact :deep(.el-tree-node__expand-icon) {
  position: relative;
  width: 12px;
  height: 12px;
  padding: 0;
  margin-right: 1px;
  color: var(--el-text-color-secondary);
}

.re-tree--compact :deep(.el-tree-node__expand-icon svg) {
  width: 12px;
  height: 12px;
}

.re-tree--compact :deep(.el-tree-node__expand-icon.is-leaf) {
  visibility: hidden;
}

/* ---------- 层级连接线（connector）：祖先层竖线，el / koi 共用 ---------- */
.re-tree {
  --re-tree-guide-x: 12px;
  --re-tree-guide-color: var(--border-subtle, var(--el-border-color-lighter));
}

.re-tree--compact {
  --re-tree-guide-x: 6px;
}

.re-tree :deep(.re-tree-node--lv-2) {
  --re-tree-lv: 2;
}

.re-tree :deep(.re-tree-node--lv-3) {
  --re-tree-lv: 3;
}

.re-tree :deep(.re-tree-node--lv-4) {
  --re-tree-lv: 4;
}

.re-tree :deep(.re-tree-node--lv-5) {
  --re-tree-lv: 5;
}

.re-tree :deep(.re-tree-node--lv-6) {
  --re-tree-lv: 6;
}

.re-tree :deep(.re-tree-node--lv-7) {
  --re-tree-lv: 7;
}

.re-tree :deep(.re-tree-node--lv-8) {
  --re-tree-lv: 8;
}

.re-tree :deep(.re-tree-node--lv-9) {
  --re-tree-lv: 9;
}

.re-tree :deep(.re-tree-node--lv-10) {
  --re-tree-lv: 10;
}

.re-tree :deep(.re-tree-node--lv-11) {
  --re-tree-lv: 11;
}

.re-tree :deep(.re-tree-node--lv-12) {
  --re-tree-lv: 12;
}

.re-tree--connector :deep(.el-tree-node__content) {
  position: relative;
}

/* 线宽 =（层-1）× 缩进，正好覆盖全部祖先；吸顶行自带定位，sticky 规则会覆盖这里的 relative */
.re-tree--connector :deep(.el-tree-node__content)::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: var(--re-tree-guide-x);
  width: calc((var(--re-tree-lv, 1) - 1) * var(--re-tree-indent, 16px));
  background-image: repeating-linear-gradient(
    90deg,
    var(--re-tree-guide-color) 0 1px,
    transparent 1px var(--re-tree-indent, 16px)
  );
  pointer-events: none;
}

/* ---------- 滚动吸顶父级（stickyParent）：el / koi 两种 layout 共用 ---------- */
.re-tree {
  --re-tree-row-h: 32px;
}

.re-tree--compact {
  --re-tree-row-h: 24px;
}

.re-tree__body {
  position: relative;
}

.re-tree__body--scroll {
  overflow-y: auto;
  overflow-x: hidden;
}

/* el-tree 给 children 容器常驻 overflow:hidden，会让 sticky 把它当成滚动容器而完全失效 */
.re-tree--sticky :deep(.el-tree-node > .el-tree-node__children) {
  overflow: visible;
}

/*
 * 只有前 8 层参与吸顶：更深的层级不吸顶、正常滚动。
 * 若把所有层级都钉住，它们会被夹到第 8 层的同一个 top 上互相覆盖。
 */
.re-tree--sticky :deep(.re-tree-node--lv-1 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-2 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-3 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-4 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-5 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-6 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-7 > .el-tree-node__content),
.re-tree--sticky :deep(.re-tree-node--lv-8 > .el-tree-node__content) {
  position: sticky;
  background: var(--bg-container, var(--el-bg-color));
}

/* 层级越浅越靠上、越压在上层：祖先行按 (level-1) × 行高依次叠成路径条 */
.re-tree--sticky :deep(.re-tree-node--lv-1 > .el-tree-node__content) {
  top: 0;
  z-index: 9;
}

.re-tree--sticky :deep(.re-tree-node--lv-2 > .el-tree-node__content) {
  top: calc(1 * var(--re-tree-row-h));
  z-index: 8;
}

.re-tree--sticky :deep(.re-tree-node--lv-3 > .el-tree-node__content) {
  top: calc(2 * var(--re-tree-row-h));
  z-index: 7;
}

.re-tree--sticky :deep(.re-tree-node--lv-4 > .el-tree-node__content) {
  top: calc(3 * var(--re-tree-row-h));
  z-index: 6;
}

.re-tree--sticky :deep(.re-tree-node--lv-5 > .el-tree-node__content) {
  top: calc(4 * var(--re-tree-row-h));
  z-index: 5;
}

.re-tree--sticky :deep(.re-tree-node--lv-6 > .el-tree-node__content) {
  top: calc(5 * var(--re-tree-row-h));
  z-index: 4;
}

.re-tree--sticky :deep(.re-tree-node--lv-7 > .el-tree-node__content) {
  top: calc(6 * var(--re-tree-row-h));
  z-index: 3;
}

.re-tree--sticky :deep(.re-tree-node--lv-8 > .el-tree-node__content) {
  top: calc(7 * var(--re-tree-row-h));
  z-index: 2;
}

/* 吸顶行是实底，悬停/选中必须在它之上仍然可见 */
.re-tree--sticky :deep(.el-tree-node__content:hover) {
  background: var(--ws-hover, var(--el-fill-color-light));
}

.re-tree--sticky :deep(.el-tree--highlight-current .el-tree-node.is-current > .el-tree-node__content),
.re-tree--sticky :deep(.el-tree--highlight-current .el-tree-node.is-current > .el-tree-node__content:hover) {
  background: var(--el-color-primary-light-9);
}
</style>
