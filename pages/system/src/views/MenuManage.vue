<script setup lang="ts">
/**
 * 菜单管理页面 —— 参考主流后台菜单管理风格实现
 *
 * 布局（与设计方案一致）：
 *   - 左栏（300px）：菜单树卡片（搜索 + 统计 + 树 + 右键菜单）
 *   - 右栏：menu-workspace 上下两行
 *       · 上部：菜单详情卡片（hero 详情头 + el-descriptions 描述列表）
 *       · 下部：按钮权限卡片（按钮权限表格）
 *   - 新增 / 编辑：KoiDialog 风格弹窗（820x620，三区表单）
 *
 * 字段说明：目标站使用简写字段（menuName / name / auth / isVisible ...），
 * 后端为 sysMenuXxx，通过 toVM / toEntity 双向映射。
 */
import { message } from "@repo/core";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, defineAsyncComponent } from "vue";
import { ElMessageBox } from "element-plus";
import {
  Plus,
  Delete,
  Refresh,
  RefreshRight,
  Search,
  Edit,
  MoreFilled,
  Warning,
  Rank,
  Files,
  CopyDocument,
  Expand,
  Fold,
} from "@element-plus/icons-vue";
import { listMenuTree, saveMenu, updateMenu, deleteMenu, batchSaveMenuButtons, batchDeleteMenuButtons, evaluateMenuCondition, refreshMenuCache } from "../api/systemApi";
// (http 直连已迁移为 systemApi 具名函数，此处不再引入)
import type { SysMenu } from "../api/types";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { ReDescriptions, ReDescriptionsItem, ReRow, ReCol, ReFormItem, ReTreeSelect, ReRadioGroup, ReRadio, ReRadioButton, ReAlert, ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";

/**
 * 异步加载 ReIcon（与工程其他页面一致）。
 * 注意 `m.default` 本身已是异步组件，**不能**写成 `m.default()`：
 * 该调用会抛 "m.default is not a function"，图标位会静默空白。
 */
const ReIcon = defineAsyncComponent(() => import("@repo/ui/re-icon").then((m) => m.default));

/** 目标站菜单类型标签（1目录 2菜单 3按钮） */
const typeLabels: Record<number, string> = {
  1: "目录",
  2: "菜单",
  3: "按钮",
};

/** 目标站菜单类型选项（菜单类型字典） */
const typeOptions = [
  { label: "目录", value: 1 },
  { label: "菜单", value: 2 },
  { label: "按钮", value: 3 },
];

/** 徽标类型选项 */
const tagTypeOptions = [
  { label: "danger", value: "danger" },
  { label: "success", value: "success" },
  { label: "info", value: "info" },
  { label: "warning", value: "warning" },
  { label: "primary", value: "primary" },
];

/**
 * 动态显示条件类型选项
 *
 * <p>与后端 `MenuShowType` 枚举一一对应，未识别的值后端会退化为 ALWAYS（恒显示）。</p>
 */
const showTypeOptions = [
  { label: "始终显示", value: "ALWAYS" },
  { label: "类存在时显示", value: "CLASS" },
  { label: "SpEL 表达式为真时显示", value: "SPEL" },
  { label: "功能开关闭联", value: "SWITCH" },
  { label: "配置属性为真时显示", value: "PROPERTY" },
  { label: "Actuator 端点加载时显示", value: "ENDPOINT" },
];

/** 条件值输入框 placeholder，随条件类型变化；返回空串表示该类型不需要条件值 */
const showValuePlaceholder = computed<string>(() => {
  switch (form.value.showType) {
    case "CLASS":
      return "类全名，如 com.chua.starter.job.JobSchedulerApplication";
    case "SPEL":
      return "SpEL 表达式，可用 #env 读配置，如 #env.getProperty('plugin.job.enable') == 'true'";
    case "PROPERTY":
      return "Spring 配置键，如 plugin.job.console.enable";
    case "ENDPOINT":
      return "Actuator 端点标识，如 health、metrics、env；留空默认 health";
    default:
      return "";
  }
});

/** 徽标类型颜色映射 */
const tagTypeColor: Record<string, string> = {  danger: "var(--el-color-danger)",
  success: "var(--el-color-success)",
  info: "var(--el-color-info)",
  warning: "var(--el-color-warning)",
  primary: "var(--el-color-primary)",
};

/* ================== 字段映射 ================== */

/** 后端 SysMenu → 目标站视图模型 */
interface MenuVM {
  menuId?: number;
  parentId?: number;
  menuType?: number;
  menuName?: string;      // 节点标题
  name?: string;          // 路由名称
  path?: string;          // 路由地址
  auth?: string;          // 权限字符
  icon?: string;
  sort?: number;
  component?: string;     // 页面路径
  linkUrl?: string;       // iframe/外链 地址
  linkMode?: string;      // 承载方式: component普通页面 / iframe内嵌 / link外链跳转
  activeMenu?: string;    // 选中路由
  isVisible?: number;     // 1显示 0隐藏
  isRemind?: number;      // 1脱离菜单控制(只注册路由) 0作为菜单处理
  position?: string;      // 菜单位置: standard标准(侧边栏) top顶部(顶栏按钮, 强制脱离且不可改)
  isKeepAlive?: number;   // 1缓存 0不缓存
  isExpanded?: number;    // 单子菜单时父级显示方式: 0显示父级 1隐藏父级(子菜单直接显示)
  isHideTab?: number;     // 1隐藏 0显示
  isFixed?: number;       // 1固钉 0否
  isTag?: number;         // 菜单徽标: 1开启 0关闭
  tagType?: string;       // 徽标类型: danger/success/info/warning/primary
  tagName?: string;       // 徽标名称(留空显示圆点)
  showType?: string;      // 动态显示条件类型: ALWAYS/CLASS/SPEL/SWITCH/PROPERTY/ENDPOINT
  showValue?: string;     // 条件值: 类全名 / SpEL表达式 / 配置键 / Actuator端点标识
  showSwitch?: number;    // 开关型条件放行值: 1放行 0隐藏
  showKey?: string;       // 开关型条件联动的功能键(统一策略配置 type=FEATURE 的 biz_key)
  home?: number;          // 是否首页: 1是 0否（编辑时必须透传原值，否则会把首页标志清零）
  engine?: number;        // 是否 engine 布局主页: 1是 0否（内部概念，不进表单，仅透传防清零）
  redirect?: string;      // 路由重定向地址
  role?: string;          // 所属角色编码（只读展示，授权走角色管理页的菜单分配）
  children?: MenuVM[];
}

function toVM(m: SysMenu): MenuVM {
  // 用户后端类型: 0菜单 1iframe 2外链 3按钮 → 目标站: 1目录 2菜单 3按钮
  // 目录按结构判定（与后端 SysMenuServiceImpl 的 directoryIds、分配权限弹窗同一规则）：
  // 被「非按钮且未脱离菜单控制」的子节点引用为父级即目录，与 path/component 是否填写无关。
  // 外链 = linkUrl(frameSrc) 非空; iframe = perm 含 iframe
  const isIframe = (m.sysMenuPerm ?? "").includes("iframe");
  const isLink = Boolean(m.sysMenuFrameSrc?.trim());
  // 承载方式以后端 sysMenuType 为准：0普通 1iframe 2外链（按钮 type=3 单独处理）
  let linkMode = "component";
  if (m.sysMenuType === 1) linkMode = "iframe";
  else if (m.sysMenuType === 2) linkMode = "link";
  const isDirectory = (m.children ?? []).some(
    (child) => child.sysMenuType !== 3 && child.sysMenuRemind !== 1
  );
  let menuType: number;
  if (m.sysMenuType === 3) {
    menuType = 3;
  } else if (m.sysMenuType === 1 || m.sysMenuType === 2 || isLink || isIframe) {
    menuType = 2;
  } else if (m.sysMenuType === 0 && isDirectory) {
    menuType = 1;
  } else {
    menuType = 2;
  }
  return {
    menuId: m.sysMenuId,
    parentId: m.sysMenuPid ?? 0,
    menuType,
    menuName: m.sysMenuTitle,
    name: m.sysMenuName,
    path: m.sysMenuPath,
    auth: m.sysMenuPerm,
    icon: m.sysMenuIcon,
    sort: m.sysMenuSort,
    component: m.sysMenuComponent,
    linkUrl: m.sysMenuFrameSrc,
    linkMode,
    activeMenu: m.sysMenuActivePath,
    isVisible: m.sysMenuHidden === 1 ? 0 : 1,
    isRemind: m.sysMenuRemind ?? 0,
    // top / footer 都是「脱离菜单控制」的位置，standard 是普通侧边栏菜单
    position:
      m.sysMenuPosition === "top"
        ? "top"
        : m.sysMenuPosition === "footer"
          ? "footer"
          : "standard",
    isKeepAlive: m.sysMenuKeepAlive,
    // 未配置(NULL)时后端按「隐藏父级」处理，子菜单直接显示
    isExpanded: m.sysMenuShowParent ?? 1,
    isHideTab: m.sysMenuHiddenTag,
    isFixed: m.sysMenuFixedTag,
    isTag: m.sysMenuIsTag ?? 0,
    tagType: m.sysMenuTagType ?? "danger",
    tagName: m.sysMenuTagName,
    showType: m.sysMenuShowType ?? "ALWAYS",
    showValue: m.sysMenuShowValue,
    showSwitch: m.sysMenuShowSwitch ?? 1,
    showKey: m.sysMenuShowKey,
    home: m.sysMenuHome ?? 0,
    engine: m.sysMenuEngine ?? 0,
    redirect: m.sysMenuRedirect,
    role: m.sysMenuRole,
    children: m.children?.map(toVM),
  };
}

function toEntity(v: MenuVM): SysMenu {
  return {
    sysMenuId: v.menuId,
    sysMenuPid: v.parentId,
    sysMenuTitle: v.menuName,
    sysMenuName: v.name,
    sysMenuPath: v.path,
    sysMenuPerm: v.auth,
    sysMenuIcon: v.icon,
    sysMenuSort: v.sort,
    sysMenuComponent: v.component,
    // 仅 iframe/外链 承载时下发地址；普通页面不下发，避免被误判为外链
    sysMenuFrameSrc: v.linkMode === "component" ? undefined : v.linkUrl,
    sysMenuActivePath: v.activeMenu,
    sysMenuHidden: v.isVisible === 1 ? 0 : 1,
    // top / footer 均强制脱离菜单控制（后端 normalizeMenuPosition 也会再兜一次）
    sysMenuRemind: (v.position === "top" || v.position === "footer" ? 1 : v.isRemind) ?? 0,
    sysMenuPosition:
      v.position === "top" ? "top" : v.position === "footer" ? "footer" : "standard",
    sysMenuKeepAlive: v.isKeepAlive,
    sysMenuShowParent: v.isExpanded,
    sysMenuHiddenTag: v.isHideTab,
    sysMenuFixedTag: v.isFixed,
    sysMenuIsTag: v.isTag,
    sysMenuTagType: v.tagType,
    sysMenuTagName: v.tagName,
    // 动态显示条件：类型与值原样下发，判定在后端 MenuVisibilityEvaluator
    sysMenuShowType: v.showType ?? "ALWAYS",
    sysMenuShowValue: v.showValue,
    sysMenuShowSwitch: v.showSwitch ?? 1,
    sysMenuShowKey: v.showKey,
    // 后端类型：0普通菜单 1iframe 2外链 3按钮
    sysMenuType:
      v.menuType === 3
        ? 3
        : v.linkMode === "iframe"
          ? 1
          : v.linkMode === "link"
            ? 2
            : 0,
    // home/engine 必须透传原值：后端 updateById 对显式 0 会真实更新，
    // 写死 0 会把已有首页/engine 主页标志在每次编辑时静默清零
    sysMenuEngine: v.engine ?? 0,
    sysMenuHome: v.home ?? 0,
    // 路由重定向：留空不下发（非 null 更新策略下保持库中原值）
    sysMenuRedirect: v.redirect?.trim() ? v.redirect.trim() : undefined,
  };
}

/* ================== 数据 ================== */
const list = ref<MenuVM[]>([]);
const loading = ref(false);

/** 树配置 */
const treeProps = { children: "children", label: "menuName" };

/** 过滤掉按钮节点（目标站树只展示目录+菜单，按钮在右侧独立维护） */
function stripButtons(nodes: MenuVM[]): MenuVM[] {
  return nodes
    .filter((n) => n.menuType !== 3)
    .map((n) => ({ ...n, children: n.children?.length ? stripButtons(n.children) : [] }));
}

/** 搜索关键字 */
const keyword = ref("");
/** 过滤后的树（不含按钮节点） */
const filteredTree = computed<MenuVM[]>(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return stripButtons(list.value);
  const filterTree = (nodes: MenuVM[]): MenuVM[] =>
    nodes
      .filter((n) => n.menuType !== 3)
      .map((n) => {
        const self = (n.menuName ?? "").toLowerCase().includes(kw) || (n.name ?? "").toLowerCase().includes(kw) || (n.path ?? "").toLowerCase().includes(kw);
        const kids = n.children?.length ? filterTree(n.children) : [];
        if (self || kids.length) return { ...n, children: kids };
        return null;
      })
      .filter(Boolean) as MenuVM[];
  return filterTree(list.value);
});

/** 当前选中节点（详情） */
const current = ref<MenuVM | null>(null);
/** 当前选中节点的按钮权限 */
const buttonPerms = ref<MenuVM[]>([]);

/** 统计（不含按钮） */
const stats = computed(() => {
  const all = flattenTree(stripButtons(list.value));
  return {
    total: all.length,
    directory: all.filter((n) => n.menuType === 1).length,
    page: all.filter((n) => n.menuType === 2).length,
  };
});

function flattenTree(tree: MenuVM[]): MenuVM[] {
  const result: MenuVM[] = [];
  const walk = (nodes: MenuVM[]) => {
    nodes.forEach((n) => {
      result.push(n);
      if (n.children?.length) walk(n.children);
    });
  };
  walk(tree);
  return result;
}

/** 树展开 key */
const expandedKeys = ref<number[]>([]);
function collectAllKeys(nodes: MenuVM[]): number[] {
  const keys: number[] = [];
  const walk = (arr: MenuVM[]) => {
    arr.forEach((n) => {
      if (n.menuId != null) keys.push(n.menuId);
      if (n.children?.length) walk(n.children);
    });
  };
  walk(nodes);
  return keys;
}

/** 树展开状态：true 全部展开，false 全部收起 */
const expandAll = ref(true);
/** 树重建 key：切换展开状态后强制重渲染 el-tree */
const treeKey = ref(0);
function toggleExpandAll() {
  expandAll.value = !expandAll.value;
  treeKey.value += 1;
}

/** 搜索命中数（关键字非空时展示，帮助判断"没搜到"还是"就一条"） */
const searchHitCount = computed<number>(() => {
  if (!keyword.value.trim()) return 0;
  return flattenTree(filteredTree.value).length;
});

/** 搜索高亮：把名称按关键字切为 [前, 命中, 后] 三段，中段在模板里加高亮样式 */
function splitHighlight(text?: string): [string, string, string] {
  const s = text ?? "";
  const kw = keyword.value.trim();
  if (!kw) return [s, "", ""];
  const i = s.toLowerCase().indexOf(kw.toLowerCase());
  if (i < 0) return [s, "", ""];
  return [s.slice(0, i), s.slice(i, i + kw.length), s.slice(i + kw.length)];
}

/**
 * 搜索时自动展开命中节点的祖先链，并滚动定位到首个命中：
 * 「收起全部」后再搜索时，深层命中会被折叠状态挡住、看不到高亮。
 * 250ms 防抖跟随输入；展开经 default-expanded-keys + treeKey 重建生效。
 */
function collectHitKeys(nodes: MenuVM[], kw: string, ancestors: number[], out: Set<number>) {
  nodes.forEach((n) => {
    if (n.menuType === 3) return;
    const self =
      (n.menuName ?? "").toLowerCase().includes(kw) ||
      (n.name ?? "").toLowerCase().includes(kw) ||
      (n.path ?? "").toLowerCase().includes(kw);
    const chain = n.menuId != null ? [...ancestors, n.menuId] : ancestors;
    if (self) chain.forEach((k) => out.add(k));
    if (n.children?.length) collectHitKeys(n.children, kw, chain, out);
  });
}
/** 搜索命中时需要强制展开的祖先链 key（配合 treeKey 重建生效） */
const searchExpandedKeys = ref<number[]>([]);
let searchExpandTimer: ReturnType<typeof setTimeout> | null = null;
watch(keyword, (kw) => {
  if (searchExpandTimer) {
    clearTimeout(searchExpandTimer);
    searchExpandTimer = null;
  }
  const k = kw.trim().toLowerCase();
  if (!k) {
    searchExpandedKeys.value = [];
    return;
  }
  searchExpandTimer = setTimeout(async () => {
    searchExpandTimer = null;
    const keys = new Set<number>();
    collectHitKeys(list.value, k, [], keys);
    if (!keys.size) return;
    // el-tree 实例的 getNode(...).expand() 在当前版本上静默无效，
    // 改用本项目既有的 default-expanded-keys + treeKey 重建口径（与 toggleExpandAll 一致）
    searchExpandedKeys.value = [...keys];
    treeKey.value += 1;
    await nextTick();
    document.querySelector(".menu-tree .menu-tree-node__hit")?.closest(".el-tree-node")?.scrollIntoView({ block: "nearest" });
  }, 250);
});
onBeforeUnmount(() => {
  if (searchExpandTimer) clearTimeout(searchExpandTimer);
});

/** 树上条件徽标的短文案（完整说明放 el-tag 的 title 提示里） */
function conditionBadgeLabel(showType?: string): string {
  const map: Record<string, string> = {
    CLASS: "条件·类",
    SPEL: "条件·SpEL",
    SWITCH: "条件·开关",
    PROPERTY: "条件·配置",
    ENDPOINT: "条件·端点",
  };
  return (showType && map[showType]) || "条件";
}

/** 复制文本到剪贴板（127.0.0.1 属 secure context，clipboard API 可用） */
async function copyText(text?: string) {
  const v = (text ?? "").trim();
  if (!v) return;
  try {
    await navigator.clipboard.writeText(v);
    message.success(`已复制：${v}`);
  } catch {
    message.warning("复制失败，请手动复制");
  }
}

/** 条件试算进行中 / 最近一次结果（表单内联展示） */
const evaluating = ref(false);
const evaluateResult = ref<null | { visible: boolean }>(null);

/** 用后端同一个求值器即时试算：当前环境下按此条件配置的菜单是否可见 */
async function handleEvaluateCondition() {
  if (!form.value.showType || form.value.showType === "ALWAYS") return;
  evaluating.value = true;
  evaluateResult.value = null;
  try {
    const res = await evaluateMenuCondition({
      showType: form.value.showType,
      showValue: form.value.showValue,
      showSwitch: form.value.showSwitch ?? 1,
      showKey: form.value.showKey,
    });
    const visible = res?.data === true;
    evaluateResult.value = { visible };
    message.info(visible ? "试算结果：当前环境菜单可见" : "试算结果：当前环境菜单隐藏");
  } catch (e) {
    message.error((e as Error)?.message ?? "条件试算失败");
  } finally {
    evaluating.value = false;
  }
}

/* ================== 加载 ================== */
async function loadList() {
  loading.value = true;
  try {
    const res = await listMenuTree();
    list.value = ((res?.data ?? []) as SysMenu[]).map(toVM);
    expandedKeys.value = collectAllKeys(list.value);
    // 重新绑定当前选中节点：改完图标/名称后详情头与列表保持一致，不留在旧对象上
    const currentId = current.value?.menuId;
    if (currentId != null) {
      const fresh = findById(list.value, currentId);
      if (fresh) {
        current.value = fresh;
        buttonPerms.value = (fresh.children ?? []).filter((c) => c.menuType === 3);
      }
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "菜单列表加载失败");
  } finally {
    loading.value = false;
  }
}

function refresh() {
  loadList();
}

/** 菜单缓存刷新进行中（按钮 loading） */
const cacheRefreshing = ref(false);
/** 手动刷新后端菜单/路由缓存：改完菜单路由不生效时的兜底入口（前端只触发，刷新逻辑在后端） */
async function handleRefreshCache() {
  if (cacheRefreshing.value) return;
  cacheRefreshing.value = true;
  try {
    await refreshMenuCache();
    message.success("菜单缓存已刷新");
  } catch (e) {
    message.error((e as Error)?.message ?? "菜单缓存刷新失败");
  } finally {
    cacheRefreshing.value = false;
  }
}

/** 上移 / 下移：与相邻兄弟节点交换 sysMenuSort */
const moving = ref(false);
async function handleMove(dir: "up" | "down") {
  if (!current.value?.menuId) return;
  const curId = current.value.menuId;
  function findSiblings(nodes: MenuVM[]): MenuVM[] | null {
    if (nodes.some((n) => n.menuId === curId)) return nodes;
    for (const n of nodes) {
      if (n.children?.length) {
        const hit = findSiblings(n.children);
        if (hit) return hit;
      }
    }
    return null;
  }
  const siblings = findSiblings(list.value);
  if (!siblings || siblings.length < 2) {
    message.warning(dir === "up" ? "已是第一项" : "已是最后一项");
    return;
  }
  const sorted = [...siblings].sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const idx = sorted.findIndex((n) => n.menuId === curId);
  const target = dir === "up" ? sorted[idx - 1] : sorted[idx + 1];
  if (!target) {
    message.warning(dir === "up" ? "已是第一项" : "已是最后一项");
    return;
  }
  moving.value = true;
  try {
    // 交换后对同级按显示顺序归一 sort（与拖拽保存同一套口径），历史数据 sort 重复时也能正确生效
    const swapWith = dir === "up" ? idx - 1 : idx + 1;
    const reordered = [...sorted];
    const tmp = reordered[idx];
    reordered[idx] = reordered[swapWith];
    reordered[swapWith] = tmp;
    const updates: SysMenu[] = [];
    reordered.forEach((n, i) => {
      const newSort = (i + 1) * 10;
      if ((n.sort ?? 0) !== newSort) {
        updates.push({ ...toEntity(n), sysMenuSort: newSort });
      }
    });
    for (const u of updates) {
      // eslint-disable-next-line no-await-in-loop
      await updateMenu(u);
    }
    message.success(dir === "up" ? "已上移" : "已下移");
    await loadList();
  } catch (e) {
    message.error((e as Error)?.message ?? "排序调整失败");
  } finally {
    moving.value = false;
  }
}

/** 树节点动态类（目标站 tn()） */
function nodeClass(data: MenuVM): Record<string, boolean> {
  return {
    "is-hidden": String(data.isVisible) === "0",
    "is-link": isLink(data),
    "is-iframe": isIframe(data),
  };
}

/** 是否外链（linkUrl 非空） */
function isLink(m?: MenuVM | null): boolean {
  return Boolean(m?.linkUrl?.trim());
}

/** 是否 iframe（auth 含 iframe） */
function isIframe(m?: MenuVM | null): boolean {
  return Boolean((m?.auth ?? "").includes("iframe"));
}

/** 是否菜单类型（可维护按钮权限，目标站 menuType===2） */
const isMenuTypeNode = computed<boolean>(() => current.value != null && current.value.menuType === 2);

/** 节点点击：加载详情 + 按钮权限 */
async function onNodeClick(data: MenuVM) {
  current.value = data;
  // 按钮权限 = 原始数据(list 含按钮)中该节点的子节点 menuType=3
  const full = data.menuId != null ? findById(list.value, data.menuId) : null;
  buttonPerms.value = (full?.children ?? []).filter((c) => c.menuType === 3);
}

/* ================== 左侧树拖拽（el-tree 内置，手柄触发） ================== */
const menuTreeRef = ref();
const treeDragSaving = ref(false);

/**
 * 仅允许从节点前的拖拽手柄发起拖拽。
 * capture 阶段拦截：非手柄区域的 dragstart 直接取消，避免误拖文字/图标。
 */
function onTreeDragStartCapture(e: DragEvent) {
  const target = e.target as HTMLElement | null;
  if (!target?.closest(".menu-tree-node__drag-handle")) {
    e.preventDefault();
    e.stopPropagation();
  }
}

/** 允许被拖拽的节点：非按钮节点 */
function allowTreeDrag(node: any): boolean {
  return node?.data?.menuType !== 3;
}

/** 允许放置的位置：prev / inner / next 均支持，但禁止拖入自身子孙（避免成环） */
function allowTreeDrop(draggingNode: any, dropNode: any, _type: string): boolean {
  let p = dropNode;
  while (p) {
    if (p.data?.menuId != null && p.data.menuId === draggingNode?.data?.menuId) return false;
    p = p.parent;
  }
  return true;
}

/**
 * 拖拽完成：el-tree 内部节点顺序已更新。
 * - inner：拖入节点成为 dropNode 子级（pid = dropNode.menuId）
 * - prev/next：与 dropNode 同级（pid = dropNode 父级 menuId）
 * 按目标容器当前显示顺序重排 sort，并仅更新有变化的节点。
 */
async function onNodeDrop(draggingNode: any, dropNode: any, dropType: string) {
  const draggingData = draggingNode?.data as MenuVM;
  let newPid = 0;
  let targetContainer: any[] = [];
  if (dropType === "inner") {
    newPid = dropNode?.data?.menuId ?? 0;
    targetContainer = dropNode?.childNodes ?? [];
  } else {
    newPid = dropNode?.parent?.data?.menuId ?? 0;
    targetContainer = dropNode?.parent?.childNodes ?? [];
  }
  // 收集目标容器内按新顺序需要更新的节点（pid 或 sort 有变化）
  const updates: SysMenu[] = [];
  targetContainer.forEach((n: any, idx: number) => {
    const d = n.data as MenuVM;
    const newSort = (idx + 1) * 10;
    const pid = n.parent?.data?.menuId ?? 0;
    if (d.menuId === draggingData?.menuId || d.sort !== newSort || d.parentId !== pid) {
      updates.push({ ...toEntity(d), sysMenuPid: pid, sysMenuSort: newSort });
    }
  });
  treeDragSaving.value = true;
  try {
    for (const u of updates) {
      // eslint-disable-next-line no-await-in-loop
      await updateMenu(u);
    }
    message.success("菜单层级/排序已更新");
  } catch (e) {
    message.error((e as Error)?.message ?? "拖拽更新失败，已恢复原顺序");
  } finally {
    treeDragSaving.value = false;
    await loadList(); // 无论成功失败，重新拉取保证显示与库一致
    if (draggingData?.menuId != null) {
      const hit = findById(list.value, draggingData.menuId);
      if (hit) onNodeClick(hit);
    }
  }
}

/* ================== 弹窗 ================== */
const dialogVisible = ref(false);
const dialogTitle = ref("新增菜单节点");
const saving = ref(false);
const form = ref<MenuVM>({});

/** 条件要素变化后清掉上一次试算结果，避免展示过期结论（须在 form 声明之后注册） */
watch(
  () => [form.value.showType, form.value.showValue, form.value.showSwitch, form.value.showKey],
  () => {
    evaluateResult.value = null;
  },
);

const formRef = ref();

// 顶部 / 底部入口强制脱离菜单控制(remind=true)，且不允许修改
watch(
  () => form.value.position,
  (position) => {
    if (position === "top" || position === "footer") {
      form.value.isRemind = 1;
    }
  }
);

/** 表单校验规则（目标站 Ln，必填字段红色星号） */
const formRules = {
  parentId: [{ required: true, message: "请选择上级菜单", trigger: "blur" }],
  menuType: [{ required: true, message: "请选择菜单类型", trigger: "blur" }],
  menuName: [{ required: true, message: "请输入菜单名称", trigger: "blur" }],
  name: [{ required: true, message: "请输入路由name", trigger: "blur" }],
  path: [
    { required: true, message: "请输入菜单path", trigger: "blur" },
    { validator: (_r: unknown, v: string, cb: (e?: Error) => void) => { /^\/[a-zA-Z0-9:]+(\/[a-zA-Z0-9:]+)*$/.test(v) ? cb() : cb(new Error("菜单Path必须斜杠开头")); }, trigger: "blur" },
    // 同级 path 即时判重：仅做前端快速提示，最终判重以后端为准
    { validator: (_r: unknown, v: string, cb: (e?: Error) => void) => {
        const val = (v ?? "").trim();
        if (!val) return cb();
        const parentId = form.value.parentId ?? 0;
        const siblings = parentId === 0 ? list.value : findById(list.value, parentId)?.children ?? [];
        const dup = siblings.some((s) => s.menuType !== 3 && s.menuId !== form.value.menuId && (s.path ?? "") === val);
        dup ? cb(new Error("同级已存在相同 Path 的菜单")) : cb();
      }, trigger: "blur" },
  ],
  component: [{ validator: (_r: unknown, v: string, cb: (e?: Error) => void) => {
    const need = form.value.menuType === 2 && form.value.linkMode === "component";
    need && !v?.trim() ? cb(new Error("请输入页面路径")) : cb();
  }, trigger: "blur" }],
  linkUrl: [{ validator: (_r: unknown, v: string, cb: (e?: Error) => void) => {
    const f = form.value;
    if (f.menuType !== 2 || f.linkMode === "component") return cb();
    if (!v?.trim()) return cb(new Error("请输入地址"));
    if (!/^https?:\/\/.+/.test(v.trim())) return cb(new Error("地址需以 http:// 或 https:// 开头"));
    cb();
  }, trigger: "blur" }],
  icon: [{ required: true, message: "请选择目录/菜单图标", trigger: "blur" }],
  auth: [{ validator: (_r: unknown, v: string, cb: (e?: Error) => void) => { form.value.menuType === 3 && !v ? cb(new Error("请输入权限字符")) : cb(); }, trigger: "blur" }],
  sort: [{ required: true, message: "请输入排序号", trigger: "blur" }],
};

/** 新增节点的默认排序号：同级最大 sort + 10（避免默认 0 与输入框 min=1 冲突、避免挤在首位） */
function nextSiblingSort(parent?: MenuVM): number {
  let siblings: MenuVM[] = [];
  if (parent?.menuId != null) {
    const full = findById(list.value, parent.menuId);
    siblings = full?.children ?? [];
  } else {
    siblings = list.value;
  }
  const max = siblings.reduce((m, n) => Math.max(m, n.sort ?? 0), 0);
  return max + 10;
}

/** 新增 */
function handleAdd(parent?: MenuVM) {
  const t = parent?.menuType ?? 2;
  dialogTitle.value = "新增菜单节点";
  form.value = {
    parentId: parent?.menuId ?? 0,
    menuType: t === 3 ? 3 : t,
    icon: "",
    linkMode: "component",
    component: "",
    linkUrl: "",
    activeMenu: "",
    isVisible: 1,
    isRemind: 0,
    position: "standard",
    sort: nextSiblingSort(parent),
    isKeepAlive: 0,
    isExpanded: 1,
    isHideTab: 0,
    isFixed: 0,
    isTag: 0,
    tagType: "danger",
    tagName: undefined,
    showType: "ALWAYS",
    showValue: undefined,
    showSwitch: 1,
    showKey: undefined,
    home: 0,
    engine: 0,
    redirect: "",
  };
  dialogVisible.value = true;
}

/** 克隆进行中标记（按钮 loading） */
const cloning = ref(false);

/**
 * 克隆菜单节点：复制基本信息为新节点（名称/路由加副本后缀，排序取同级末位），
 * 原节点下的按钮权限一并克隆到新节点名下。
 */
async function handleClone(node?: MenuVM) {
  const source = node ?? current.value;
  if (!source?.menuId) {
    message.warning("请先选择菜单");
    return;
  }
  cloning.value = true;
  try {
    // 名称/路由加副本后缀；超长时截断，保证仍满足表单校验（name≤32、path 斜杠格式）
    const suffix = "Copy";
    const cloneName = (source.name ?? "menu").slice(0, 32 - suffix.length) + suffix;
    const basePath = (source.path ?? "/menu").replace(/\/+$/, "");
    const clonePath = `${basePath.slice(0, 32 - suffix.length - 1)}/${suffix.toLowerCase()}`;
    const clone: MenuVM = {
      ...JSON.parse(JSON.stringify(source)),
      menuId: undefined,
      children: [],
      menuName: `${source.menuName ?? "菜单"}副本`,
      name: cloneName,
      path: clonePath,
      // 克隆节点与源节点同级：同级集合 = 源节点的父级（根级源则取顶层列表）。
      // 不能把 source 当 parent 传下去——那会取到 source 的 children，得到 0+10。
      sort: nextSiblingSort((source.parentId ? findById(list.value, source.parentId) : undefined) ?? undefined),
      home: 0,
      engine: 0,
    };
    const res = await saveMenu(toEntity(clone));
    const newId = (res?.data as SysMenu | undefined)?.sysMenuId;
    // 按钮权限一并克隆（新节点 id 由 save 返回；拿不到时仅克隆节点本身）
    const buttons = (source.children ?? []).filter((c) => c.menuType === 3);
    if (newId && buttons.length) {
      await batchSaveMenuButtons(
        buttons.map((b) => ({
          sysMenuPid: newId,
          sysMenuTitle: b.menuName,
          sysMenuName: b.menuName,
          sysMenuPerm: b.auth,
          sysMenuType: 3,
          sysMenuSort: b.sort ?? 0,
          sysMenuHidden: b.isVisible === 1 ? 0 : 1,
        })),
      );
    }
    message.success(buttons.length ? `已克隆菜单及 ${buttons.length} 个按钮权限` : "已克隆菜单");
    await loadList();
    if (newId) {
      const hit = findById(list.value, newId);
      if (hit) onNodeClick(hit);
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "克隆失败");
  } finally {
    cloning.value = false;
  }
}

/** 编辑 */
function handleEdit(node?: MenuVM) {
  const target = node ?? current.value;
  if (!target?.menuId) {
    message.warning("请先选择菜单");
    return;
  }
  dialogTitle.value = "编辑菜单配置";
  form.value = JSON.parse(JSON.stringify(target));
  dialogVisible.value = true;
}

/** 保存 */
async function handleSubmit() {
  if (!form.value.menuName || !form.value.name) {
    message.warning("请输入菜单名称和路由名称");
    return;
  }
  try {
    await formRef.value?.validate();
  } catch {
    return;
  }
  saving.value = true;
  try {
    const entity = toEntity(form.value);
    if (form.value.menuId) {
      await updateMenu(entity);
      message.success("修改成功");
    } else {
      await saveMenu(entity);
      message.success("新增成功");
    }
    dialogVisible.value = false;
    await loadList();
    if (form.value.menuId) {
      const hit = findById(list.value, form.value.menuId);
      if (hit) onNodeClick(hit);
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "保存失败");
  } finally {
    saving.value = false;
  }
}

function findById(nodes: MenuVM[], id: number): MenuVM | null {
  for (const n of nodes) {
    if (n.menuId === id) return n;
    if (n.children?.length) {
      const hit = findById(n.children, id);
      if (hit) return hit;
    }
  }
  return null;
}

/** 统计后代节点数（含按钮权限），用于删除分支文案与提示 */
function countDescendants(node: MenuVM): number {
  return (node.children ?? []).reduce(
    (sum, child) => sum + 1 + countDescendants(child),
    0,
  );
}

/** 后序收集节点 id（先子后父）：避免先把父节点摘掉、子节点失去归属 */
function collectMenuIds(node: MenuVM): number[] {
  const ids: number[] = [];
  const walk = (current: MenuVM) => {
    (current.children ?? []).forEach(walk);
    if (current.menuId != null) ids.push(current.menuId);
  };
  walk(node);
  return ids;
}

/**
 * 删除菜单。
 *
 * 有子节点时给出两个分支：
 *  - 「当前及子节点」：后序删除整棵子树；
 *  - 「仅当前节点」：只删当前节点，子节点保留（父级被摘掉后由后端按顶层处理）。
 * 没有子节点时保持原来的单次确认。
 */
async function handleDelete(node?: MenuVM) {
  const target = node ?? current.value;
  const menuId = target?.menuId;
  if (!target || !menuId) {
    message.warning("请先选择菜单");
    return;
  }

  const descendants = countDescendants(target);
  let cascade = false;
  try {
    if (descendants > 0) {
      await ElMessageBox.confirm(
        `「${target.menuName}」下还有 ${descendants} 个子节点，请选择删除方式：`,
        "删除菜单",
        {
          type: "warning",
          distinguishCancelAndClose: true,
          confirmButtonText: `当前及 ${descendants} 个子节点`,
          cancelButtonText: "仅当前节点",
        },
      );
      cascade = true;
    } else {
      await ElMessageBox.confirm(`确认删除「${target.menuName}」？`, "提示", { type: "warning" });
    }
  } catch (action) {
    // 「仅当前节点」走的是 cancel；右上角关闭是 close，整体放弃
    if (action !== "cancel" || descendants === 0) return;
    cascade = false;
  }

  const ids = cascade ? collectMenuIds(target) : [menuId];
  try {
    for (const id of ids) {
      await deleteMenu(id);
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "删除失败");
    loadList();
    return;
  }

  message.success(cascade ? `已删除 ${ids.length} 个节点` : "删除成功");
  const currentId = current.value?.menuId;
  if (currentId != null && ids.includes(currentId)) {
    current.value = null;
    buttonPerms.value = [];
  }
  loadList();
}

/** 新增按钮权限（需选中菜单类型节点） */
function handleAddButton() {
  if (!current.value?.menuId) {
    message.warning("请先选择菜单");
    return;
  }
  if (String(current.value.menuType) !== "2") {
    message.warning("请选择菜单类型节点");
    return;
  }
  dialogTitle.value = "新增按钮权限";
  form.value = {
    parentId: current.value.menuId,
    menuType: 3,
    icon: "",
    isVisible: 0,
    sort: 0,
  };
  dialogVisible.value = true;
}

/** 编辑按钮权限 */
function handleEditButton(row: MenuVM) {
  dialogTitle.value = "编辑按钮权限";
  form.value = JSON.parse(JSON.stringify(row));
  dialogVisible.value = true;
}

/* ================== 按钮权限批量管理 ================== */
/** 表格多选选中的按钮 */
const selectedButtons = ref<MenuVM[]>([]);
/**
 * ReTable 的 selection-change 回传 Record&lt;string, unknown&gt;[]（el-table 原来回传 any[]），
 * 参数类型放宽后仍原样塞进 selectedButtons，取值口径不变。
 */
function onButtonSelectionChange(rows: MenuVM[] | Record<string, unknown>[]) {
  selectedButtons.value = rows as MenuVM[];
}

/**
 * 按钮权限表格列（原模板里的 7 个 el-table-column 收敛到这里）。
 *
 * <p>选择列 / 序号列不进列数组：分别由 ReTable 的 {@code show-selection} 与
 * {@code show-index} 提供（序号表头「序号」/ 宽 70 用 index-label / index-width 显式带上）。
 * 标题均为字面量，用普通常量即可。</p>
 */
const buttonPermColumns: ReTableColumn[] = [
  { prop: "menuName", label: "按钮名称", minWidth: 160, showOverflowTooltip: true, slot: "menuName" },
  { prop: "auth", label: "权限字符", minWidth: 180, showOverflowTooltip: true, slot: "auth" },
  { prop: "createTime", label: "创建时间", width: "180px", align: "center" },
  { prop: "action", label: "操作", align: "center", width: 130, fixed: "right", slot: "action" },
];

/** 批量新增按钮弹窗 */
const batchDialogVisible = ref(false);
const batchSaving = ref(false);
interface BatchButtonRow { menuName: string; auth: string; sort: number }
const batchRows = ref<BatchButtonRow[]>([{ menuName: "", auth: "", sort: 0 }]);

function handleOpenBatchAdd() {
  if (!current.value?.menuId) {
    message.warning("请先选择菜单");
    return;
  }
  if (String(current.value.menuType) !== "2") {
    message.warning("请选择菜单类型节点");
    return;
  }
  batchRows.value = [{ menuName: "", auth: "", sort: 0 }];
  batchDialogVisible.value = true;
}

function addBatchRow() {
  batchRows.value.push({ menuName: "", auth: "", sort: (batchRows.value.length + 1) * 10 });
}

function removeBatchRow(idx: number) {
  batchRows.value.splice(idx, 1);
}

/**
 * 按行引用删除批量行。
 *
 * <p>ReTable 的列插槽只回传 {@code row / value / editing}，拿不到 el-table 的
 * {@code $index}，所以删除按钮改为「按引用找下标」：行对象就是 batchRows 里的
 * 同一引用，indexOf 结果与原 $index 等价。</p>
 *
 * @param row 插槽回传的行（宽类型，内部收窄到 BatchButtonRow）
 */
function removeBatchRowByRef(row: Record<string, unknown>) {
  const idx = batchRows.value.indexOf(row as unknown as BatchButtonRow);
  if (idx > -1) removeBatchRow(idx);
}

/**
 * 批量新增按钮表格列（原模板里的 4 个 el-table-column 收敛到这里）。
 *
 * <p>原列全都没写 prop，按规格造稳定合成 prop：有真实字段的沿用字段名
 * （menuName / auth / sort），纯操作列用 {@code remove}。</p>
 */
const batchRowColumns: ReTableColumn[] = [
  { prop: "remove", label: "#", width: 60, align: "center", slot: "remove" },
  { prop: "menuName", label: "按钮名称", minWidth: 160, slot: "menuName" },
  { prop: "auth", label: "权限标识", minWidth: 200, slot: "auth" },
  { prop: "sort", label: "排序", width: 110, slot: "sort" },
];

/** 批量保存按钮 */
async function handleBatchSubmit() {
  const valid = batchRows.value.filter((r) => r.menuName.trim());
  if (!valid.length) {
    message.warning("请至少填写一个按钮名称");
    return;
  }
  // 权限标识查重（表单辅助校验，后端仍是判重权威）：批内互相重复，或与当前菜单已有按钮重复，提前拦截
  const existingAuths = new Set(
    buttonPerms.value.map((b) => (b.auth ?? "").trim()).filter(Boolean),
  );
  const seen = new Set<string>();
  for (const r of valid) {
    const auth = r.auth.trim();
    if (!auth) continue;
    if (seen.has(auth) || existingAuths.has(auth)) {
      message.warning(`权限标识「${auth}」重复，请修改后重新提交`);
      return;
    }
    seen.add(auth);
  }
  batchSaving.value = true;
  try {
    const items = valid.map((r) => ({
      sysMenuPid: current.value!.menuId,
      sysMenuTitle: r.menuName,
      sysMenuName: r.menuName,
      sysMenuPerm: r.auth,
      sysMenuType: 3,
      sysMenuSort: r.sort,
      sysMenuHidden: 0,
    }));
    await batchSaveMenuButtons(items as Record<string, unknown>[]);
    message.success(`已批量新增 ${items.length} 个按钮`);
    batchDialogVisible.value = false;
    await loadList();
    if (current.value?.menuId) {
      const hit = findById(list.value, current.value.menuId);
      if (hit) onNodeClick(hit);
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "批量保存失败");
  } finally {
    batchSaving.value = false;
  }
}

/** 批量删除按钮 */
async function handleBatchDeleteButtons() {
  if (!selectedButtons.value.length) {
    message.warning("请先勾选要删除的按钮");
    return;
  }
  try {
    await message.confirm(`确认删除选中的 ${selectedButtons.value.length} 个按钮？`, "提示");
  } catch {
    return;
  }
  try {
    const ids = selectedButtons.value.map((b) => b.menuId).filter(Boolean) as number[];
    await batchDeleteMenuButtons(ids);
    message.success("已批量删除");
    await loadList();
    if (current.value?.menuId) {
      const hit = findById(list.value, current.value.menuId);
      if (hit) onNodeClick(hit);
    }
  } catch (e) {
    message.error((e as Error)?.message ?? "批量删除失败");
  }
}

/** 树右键菜单 */
const contextMenuVisible = ref(false);
const contextMenuX = ref(0);
const contextMenuY = ref(0);
const contextNode = ref<MenuVM | null>(null);

/**
 * el-tree 的 node-contextmenu 事件签名是 (evt: Event, data, node, nodeInstance)，
 * 处理器第一个参数必须是 Event 的父类型（逆变），写 MouseEvent 会类型不匹配。
 * 这里按 Event 接收，再在内部收窄成 MouseEvent 取 clientX/clientY。
 */
function onNodeContextmenu(e: Event, data: MenuVM) {
  e.preventDefault();
  e.stopPropagation();
  onNodeClick(data);
  contextNode.value = data;
  const pt = e as MouseEvent;
  contextMenuX.value = pt.clientX;
  contextMenuY.value = pt.clientY;
  contextMenuVisible.value = true;
  // 节点靠树底部时，固定定位的右键菜单会溢出视口（克隆/删除点不到）；渲染后按实测尺寸收回视口内
  void nextTick().then(() => {
    const el = document.querySelector<HTMLElement>(".menu-context-menu");
    if (!el) return;
    contextMenuX.value = Math.max(4, Math.min(pt.clientX, window.innerWidth - el.offsetWidth - 4));
    contextMenuY.value = Math.max(4, Math.min(pt.clientY, window.innerHeight - el.offsetHeight - 4));
  });
}

function onContextMenuSelect(action: string) {
  contextMenuVisible.value = false;
  if (!contextNode.value) return;
  if (action === "add") handleAdd(contextNode.value);
  else if (action === "update") handleEdit(contextNode.value);
  else if (action === "clone") handleClone(contextNode.value);
  else if (action === "delete") handleDelete(contextNode.value);
  else if (action === "refresh") refresh();
}

/* ================== 详情 descriptions ================== */

/** 非按钮显示图标字段（目标站 menuType<3） */
const showIconField = computed<boolean>(() => Number(form.value.menuType) < 3);
/** 普通页面：显示组件路径（承载方式=component） */
const showComponentField = computed<boolean>(
  () => form.value.menuType === 2 && form.value.linkMode === "component"
);
/** iframe / 外链：显示地址输入（承载方式≠component） */
const showLinkField = computed<boolean>(
  () => form.value.menuType === 2 && form.value.linkMode !== "component"
);
/** 是否 iframe 承载（用于地址标签/提示文案） */
const isIframeLinkMode = computed<boolean>(() => form.value.linkMode === "iframe");

/** 详情 descriptions 字段（选中节点后展示） */
const detailItems = computed(() => {
  const c = current.value;
  if (!c) return [];
  const items: Array<{ label: string; value: string; copy?: string }> = [
    { label: "菜单名称", value: c.menuName ?? "-" },
    { label: "菜单类型", value: typeLabels[c.menuType ?? 0] ?? "-" },
    { label: "显示状态", value: c.isVisible === 1 ? "显示" : "隐藏" },
    { label: "路由名称", value: c.name ?? "-", copy: c.name },
    { label: "路由地址", value: c.path ?? "-", copy: c.path },
  ];
  if (c.menuType === 2) items.push({ label: "组件路径", value: c.component ?? "-", copy: c.component });
  items.push({ label: "权限字符", value: c.auth ?? "-", copy: c.auth });
  if (c.showType && c.showType !== "ALWAYS") {
    const label =
      showTypeOptions.find((o) => o.value === c.showType)?.label ?? c.showType;
    let value = c.showValue ?? "-";
    if (c.showType === "SWITCH") {
      value = c.showKey
        ? `功能键 ${c.showKey}（${c.showSwitch === 0 ? "隐藏" : "放行"}）`
        : c.showSwitch === 0
          ? "隐藏"
          : "放行";
    }
    items.push({ label: "显示条件", value: `${label}：${value}` });
  }
  if (c.menuType === 1 || c.menuType === 2) {
    items.push({ label: "单子菜单时父级", value: c.isExpanded === 1 ? "隐藏父级(子菜单直接显示)" : "显示父级" });
  }
  if (c.menuType === 2) {
    items.push({ label: "页面缓存", value: c.isKeepAlive === 1 ? "缓存" : "不缓存" });
    items.push({ label: "菜单控制", value: c.isRemind === 1 ? "脱离菜单(仅路由)" : "作为菜单" });
  }
  items.push({ label: "外链地址", value: c.linkUrl ?? "-" });
  items.push({ label: "选中路由", value: c.activeMenu ?? "-" });
  if (c.menuType !== 3) {
    items.push({ label: "重定向", value: c.redirect ?? "-" });
  }
  if (c.menuType === 2) {
    items.push({ label: "标签隐藏", value: c.isHideTab === 1 ? "隐藏" : "显示" });
  }
  items.push({ label: "显示排序", value: String(c.sort ?? 0) });
  items.push({ label: "菜单徽标", value: c.isTag === 1 ? (c.tagName || (c.tagType ?? "danger")) : "无" });
  if (c.role) {
    items.push({ label: "可见角色", value: c.role });
  }
  return items;
});

onMounted(() => {
  loadList();
  document.addEventListener("click", () => {
    contextMenuVisible.value = false;
  });
});
</script>

<template>
  <div class="menu-page">
    <!-- ==================== 左栏：菜单树（300px） ==================== -->
    <div class="menu-tree-card koi-card h-full flex flex-col">
      <div class="koi-card__body">
        <div class="menu-panel-header">
          <div class="menu-panel-head">
            <div class="menu-panel-title">
              <span class="menu-panel-title__icon">
                <el-icon><MoreFilled /></el-icon>
              </span>
              <div class="menu-panel-title__main">
                <div class="menu-panel-title__text">菜单管理</div>
              </div>
            </div>
            <div class="menu-action-group">
              <el-tooltip content="新增" placement="top">
                <ReButton v-admin type="primary" icon="Plus" circle plain @click="handleAdd()" />
              </el-tooltip>
              <el-tooltip content="删除" placement="top">
                <ReButton v-admin type="danger" icon="Delete" circle plain @click="handleDelete()" />
              </el-tooltip>
              <el-tooltip content="刷新" placement="top">
                <ReButton type="info" icon="Refresh" circle plain @click="refresh" />
              </el-tooltip>
              <el-tooltip content="刷新菜单缓存" placement="top">
                <ReButton v-admin class="menu-cache-refresh" type="warning" icon="RefreshRight" circle plain :loading="cacheRefreshing" @click="handleRefreshCache" />
              </el-tooltip>
            </div>
          </div>
          <div class="menu-panel-title__desc menu-tree-desc">维护目录、菜单与权限入口</div>

          <div class="menu-tree-toolbar">
            <el-input v-model="keyword" placeholder="搜索菜单名称/路由" clearable :prefix-icon="Search" />
            <div class="menu-tree-stats">
              <div class="menu-tree-stat"><strong>{{ stats.total }}</strong><span>节点</span></div>
              <div class="menu-tree-stat"><strong>{{ stats.directory }}</strong><span>目录</span></div>
              <div class="menu-tree-stat"><strong>{{ stats.page }}</strong><span>菜单</span></div>
              <div v-if="keyword.trim()" class="menu-tree-stat"><strong>{{ searchHitCount }}</strong><span>命中</span></div>
            </div>
            <ReButton class="menu-expand-toggle" link type="primary" :icon="expandAll ? Fold : Expand" @click="toggleExpandAll">
              {{ expandAll ? '收起全部' : '展开全部' }}
            </ReButton>
          </div>
        </div>

        <div v-loading="loading" class="menu-tree-wrap">
          <el-tree
            ref="menuTreeRef"
            :key="treeKey"
            class="menu-tree"
            :data="filteredTree"
            node-key="menuId"
            :props="treeProps"
            :default-expand-all="expandAll"
            :default-expanded-keys="expandAll ? expandedKeys : searchExpandedKeys"
            :expand-on-click-node="false"
            draggable
            :allow-drag="allowTreeDrag"
            :allow-drop="allowTreeDrop"
            highlight-current
            :current-node-key="current?.menuId"
            @dragstart.capture="onTreeDragStartCapture"
            @node-click="onNodeClick"
            @node-contextmenu="onNodeContextmenu"
            @node-drop="onNodeDrop"
          >
            <template #default="{ data }">
              <div class="menu-tree-node" :class="nodeClass(data)">
                <span class="menu-tree-node__drag-handle" title="拖拽调整排序/层级">
                  <el-icon><Rank /></el-icon>
                </span>
                <span class="menu-tree-node__icon">
                  <ReIcon :name="data.icon" :size="14" />
                </span>
                <div class="menu-tree-node__main">
                  <span class="menu-tree-node__name">
                    <template v-if="splitHighlight(data.menuName)[1]">
                      <span>{{ splitHighlight(data.menuName)[0] }}</span><mark class="menu-tree-node__hit">{{ splitHighlight(data.menuName)[1] }}</mark><span>{{ splitHighlight(data.menuName)[2] }}</span>
                    </template>
                    <template v-else>{{ data.menuName }}</template>
                  </span>
                  <span class="menu-tree-node__path">{{ data.path || '未配置路由' }}</span>
                </div>
                <div class="menu-tree-node__badges">
                  <ReTag
                    v-if="data.showType && data.showType !== 'ALWAYS'"
                    class="menu-tree-node__cond"
                    type="info"
                    effect="plain"
                    :title="`动态显示条件：${showTypeOptions.find(o => o.value === data.showType)?.label ?? data.showType}${data.showValue ? '：' + data.showValue : ''}`"
                  >
                    {{ conditionBadgeLabel(data.showType) }}
                  </ReTag>
                  <template v-if="data.isTag === 1">
                    <ReTag
                      v-if="data.tagName"
                      
                      :type="(data.tagType as any) || 'primary'"
                      effect="light"
                      round
                      disable-transitions
                      class="menu-tree-node__menu-badge"
                    >
                      {{ data.tagName }}
                    </ReTag>
                    <span
                      v-else
                      class="menu-tree-node__badge-dot"
                      :style="{ background: tagTypeColor[data.tagType ?? 'primary'] ?? tagTypeColor.primary }"
                    />
                  </template>
                  <ReTag v-if="data.menuType === 3"  type="warning" effect="light">按钮</ReTag>
                  <ReTag v-else-if="isLink(data)"  type="primary" effect="light">外链</ReTag>
                  <ReTag v-else-if="isIframe(data)"  type="success" effect="light">iframe</ReTag>
                </div>
              </div>
            </template>
          </el-tree>

          <!--
            树空态：el-tree 数据为空时只留一片白，用户不知道下一步该做什么。
            「后端确实没有」与「搜索没匹配上」分开措辞，避免把筛选问题误报成数据问题。
            复用已有的 refresh（内部就是 loadList）与 handleAdd，不新增脚本函数。
            page-empty 系列样式在 pages/system/src/styles/system-page.css 全局提供，本页不重复定义。
          -->
          <div v-if="!loading && !filteredTree.length" class="menu-tree-empty">
            <div class="page-empty">
              <span class="page-empty__icon">
                <ReIcon :name="list.length ? 'Search' : 'Menu'" :size="22" />
              </span>
              <span class="page-empty__title">
                {{ list.length ? '没有匹配的菜单' : '还没有菜单项' }}
              </span>
              <span class="page-empty__desc">
                {{ list.length
                  ? '换个关键字再试，或刷新重新拉取菜单树。'
                  : '先建一个顶级目录，再用它挂载下级菜单；菜单下的按钮权限在右侧维护。' }}
              </span>
              <span class="page-empty__actions">
                <ReButton v-if="!list.length" v-admin type="primary" icon="Plus" @click="handleAdd()">
                  新增顶级菜单
                </ReButton>
                <ReButton icon="Refresh" @click="refresh">刷新</ReButton>
              </span>
            </div>
          </div>
        </div>

        <!-- 树节点右键菜单 -->
        <teleport to="body">
          <div
            v-if="contextMenuVisible"
            class="menu-context-menu"
            :style="{ left: contextMenuX + 'px', top: contextMenuY + 'px' }"
            @click.stop
          >
            <!-- 右键菜单项是 div 模拟按钮：补 role / tabindex / 回车空格，键盘也能用 -->
            <div
              class="menu-context-menu__item"
              role="menuitem"
              tabindex="0"
              @click="onContextMenuSelect('add')"
              @keydown.enter="onContextMenuSelect('add')"
              @keydown.space.prevent="onContextMenuSelect('add')"
            >
              <el-icon><Plus /></el-icon><span>新增</span>
            </div>
            <div
              class="menu-context-menu__item"
              role="menuitem"
              tabindex="0"
              @click="onContextMenuSelect('update')"
              @keydown.enter="onContextMenuSelect('update')"
              @keydown.space.prevent="onContextMenuSelect('update')"
            >
              <el-icon><Edit /></el-icon><span>编辑</span>
            </div>
            <div
              class="menu-context-menu__item"
              role="menuitem"
              tabindex="0"
              @click="onContextMenuSelect('clone')"
              @keydown.enter="onContextMenuSelect('clone')"
              @keydown.space.prevent="onContextMenuSelect('clone')"
            >
              <el-icon><CopyDocument /></el-icon><span>克隆</span>
            </div>
            <div
              class="menu-context-menu__item menu-context-menu__item--danger"
              role="menuitem"
              tabindex="0"
              @click="onContextMenuSelect('delete')"
              @keydown.enter="onContextMenuSelect('delete')"
              @keydown.space.prevent="onContextMenuSelect('delete')"
            >
              <el-icon><Delete /></el-icon><span>删除</span>
            </div>
            <div class="menu-context-menu__divider" />
            <div
              class="menu-context-menu__item"
              role="menuitem"
              tabindex="0"
              @click="onContextMenuSelect('refresh')"
              @keydown.enter="onContextMenuSelect('refresh')"
              @keydown.space.prevent="onContextMenuSelect('refresh')"
            >
              <el-icon><Refresh /></el-icon><span>刷新</span>
            </div>
          </div>
        </teleport>
      </div>
    </div>

    <!-- ==================== 右栏 ==================== -->
    <div class="menu-workspace">
      <!-- 菜单详情卡片 -->
      <div class="menu-detail-card koi-card">
        <div class="koi-card__body">
          <div class="menu-panel-header">
            <div class="menu-panel-title">
              <span class="menu-panel-title__icon" :class="current?.menuType === 3 ? 'is-button' : 'is-detail'">
                <ReIcon v-if="current?.icon" :name="current.icon" :size="17" />
                <el-icon v-else><Edit /></el-icon>
              </span>
              <div class="menu-panel-title__main">
                <div class="menu-panel-title__text">菜单详情</div>
                <div class="menu-panel-title__desc">{{ current ? current.menuName : '请选择左侧菜单查看配置' }}</div>
              </div>
            </div>
            <div v-if="current" class="menu-detail-head-right">
              <div class="menu-detail-info">
                <span><em>路由</em><strong :title="current.path || '-'">{{ current.path || '-' }}</strong></span>
                <span><em>权限</em><strong :title="current.auth || '-'">{{ current.auth || '-' }}</strong></span>
                <span><em>按钮</em><strong>{{ buttonPerms.length }} 个</strong></span>
              </div>
              <div class="menu-action-group">
                <el-tooltip content="上移" placement="top"><ReButton v-admin type="primary" icon="ArrowUp" circle plain @click="handleMove('up')" /></el-tooltip>
                <el-tooltip content="下移" placement="top"><ReButton v-admin type="primary" icon="ArrowDown" circle plain @click="handleMove('down')" /></el-tooltip>
                <el-tooltip content="新增子菜单" placement="top">
                  <ReButton v-admin type="primary" icon="Plus" circle plain @click="handleAdd(current)" />
                </el-tooltip>
                <el-tooltip content="编辑" placement="top">
                  <ReButton v-admin type="success" icon="Edit" circle plain @click="handleEdit()" />
                </el-tooltip>
                <el-tooltip content="删除" placement="top">
                  <ReButton v-admin type="danger" icon="Delete" circle plain @click="handleDelete()" />
                </el-tooltip>
                <el-tooltip content="刷新" placement="top">
                  <ReButton type="info" icon="Refresh" circle plain @click="refresh" />
                </el-tooltip>
              </div>
            </div>
          </div>

          <div v-loading="loading" class="menu-detail-body">
            <!-- 未选中时占位 -->
            <ReEmpty v-if="!current" description="请选择菜单查看配置" :image-size="120" />
            <template v-else>
              <!-- 描述列表 -->
              <ReDescriptions class="menu-descriptions" :column="2" border>
                <ReDescriptionsItem v-for="item in detailItems" :key="item.label" :label="item.label">
                  <template v-if="item.label === '菜单徽标' && current?.isTag === 1">
                    <span v-if="current.tagName" class="menu-badge-preview" :style="{ background: tagTypeColor[current.tagType ?? 'danger'] ?? tagTypeColor.danger }">
                      {{ current.tagName }}
                    </span>
                    <span v-else class="menu-badge-dot" :style="{ background: tagTypeColor[current.tagType ?? 'danger'] ?? tagTypeColor.danger }" />
                  </template>
                  <template v-else>
                    <span class="menu-detail__value-row">
                      <span>{{ item.value }}</span>
                      <el-icon
                        v-if="item.copy"
                        class="menu-detail__copy"
                        title="点击复制"
                        @click="copyText(item.copy)"
                      ><CopyDocument /></el-icon>
                    </span>
                  </template>
                </ReDescriptionsItem>
              </ReDescriptions>
            </template>
          </div>
        </div>
      </div>

      <!-- 按钮权限卡片 -->
      <div class="menu-button-card koi-card">
        <div class="koi-card__body">
          <div class="menu-panel-header">
            <div class="menu-panel-title">
              <span class="menu-panel-title__icon is-button">
                <el-icon><MoreFilled /></el-icon>
              </span>
              <div>
                <div class="menu-panel-title__text">按钮权限</div>
                <div class="menu-panel-title__desc">{{ current && current.menuType === 2 ? '当前菜单下的按钮级权限' : '仅菜单类型可维护按钮权限' }}</div>
              </div>
            </div>
            <div class="menu-action-group menu-button-toolbar">
              <ReTag  effect="plain">{{ buttonPerms.length }} 项</ReTag>
              <el-tooltip content="新增按钮" placement="top">
                <ReButton v-admin type="primary" icon="Plus" circle plain :disabled="!isMenuTypeNode" @click="handleAddButton" />
              </el-tooltip>
              <el-tooltip content="批量新增" placement="top">
                <ReButton v-admin type="primary" icon="Files" circle plain :disabled="!isMenuTypeNode" @click="handleOpenBatchAdd" />
              </el-tooltip>
              <el-tooltip :content="selectedButtons.length ? `批量删除(${selectedButtons.length})` : '批量删除'" placement="top">
                <ReButton v-admin type="danger" icon="Delete" circle plain :disabled="!selectedButtons.length" @click="handleBatchDeleteButtons" />
              </el-tooltip>
              <el-tooltip content="刷新" placement="top">
                <ReButton type="info" icon="Refresh" circle plain :disabled="!isMenuTypeNode" @click="refresh" />
              </el-tooltip>
            </div>
          </div>

          <div class="menu-button-table">
            <!-- 未选中菜单类型节点时占位 -->
            <div v-if="!isMenuTypeNode" class="menu-button-placeholder">
              <span class="menu-button-placeholder__icon">
                <el-icon :size="20"><MoreFilled /></el-icon>
              </span>
              <div class="menu-button-placeholder__content">
                <strong>仅菜单类型可维护按钮权限</strong>
                <em>请选择左侧菜单类型节点，随后可新增、编辑和刷新按钮级权限。</em>
              </div>
            </div>
            <!-- 按钮权限表格 -->
            <!--
              表格统一 ReTable（替换裸 el-table）：engine="element" 沿用原 el-table 的 DOM 与
              边框/斑马纹样式，页面里 .menu-button-table 的既有覆盖照常生效；
              pagination=false —— 本表原本就没有分页；toolbar=false 不新增工具栏按钮；
              原 el-table 的 border 走 ReTable 默认（border: true），stripe 走同名 prop；
              type="selection" → show-selection，type="index"（表头「序号」/ 宽 70）→ show-index。
              .menu-button-table.el-table 这条「表格外壳」选择器已升为 .menu-button-table.re-table
              （ReTable 根是普通 div，不再是 el-table 本体）。
            -->
            <ReTable
              v-else
              :data="buttonPerms"
              :columns="buttonPermColumns"
              class="menu-button-table"
              engine="element"
              :layout-table="{ minHeight: 0 }"
              empty-text="暂无数据"
              stripe
              show-selection
              show-index
              index-label="序号"
              index-width="70px"
              @selection-change="onButtonSelectionChange"
              :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
            >
              <!--
                按钮权限空态：el-table 默认只写一句「暂无数据」，
                换成可操作版本，直接把「新建按钮权限」的出口放在空位上。
              -->
              <template #empty>
                <div class="page-empty">
                  <span class="page-empty__icon"><ReIcon name="Lock" :size="22" /></span>
                  <span class="page-empty__title">该菜单还没有按钮权限</span>
                  <span class="page-empty__desc">按钮权限用于细粒度控制页面上的操作入口，如新增、编辑、删除。</span>
                  <span class="page-empty__actions">
                    <ReButton v-admin type="primary" icon="Plus" @click="handleAddButton">新增按钮权限</ReButton>
                  </span>
                </div>
              </template>
              <template #col-menuName="{ row }">
                <div class="button-name-cell">
                  <span class="button-name-cell__icon">
                    <ReIcon :name="row.icon" :size="14" />
                  </span>
                  <div class="button-name-cell__content">
                    <strong>{{ row.menuName || '-' }}</strong>
                    <em>{{ row.auth }}</em>
                  </div>
                </div>
              </template>
              <template #col-auth="{ row }">
                <ReTag effect="plain" type="info">{{ row.auth }}</ReTag>
              </template>
              <template #col-action="{ row }">
                <div class="menu-table-actions">
                  <el-tooltip content="编辑" placement="top">
                    <ReButton v-admin type="primary" icon="Edit" circle plain @click="handleEditButton(row)" />
                  </el-tooltip>
                  <el-tooltip content="删除" placement="top">
                    <ReButton v-admin type="danger" icon="Delete" circle plain @click="handleDelete(row)" />
                  </el-tooltip>
                </div>
              </template>
            </ReTable>
          </div>
        </div>
      </div>
    </div>

    <!-- ==================== 新增 / 编辑 弹窗 ==================== -->
    <ReDialog
      v-model="dialogVisible"
      :title="dialogTitle"
      width="900px"
      :close-on-click-modal="false"
      destroy-on-close
      :confirm-loading="saving"
      :footer-hidden="false" @confirm="handleSubmit"
      @cancel="dialogVisible = false"
    >
      <div class="menu-form-shell">
        <div class="menu-form-intro">
          <div class="menu-form-intro__main">
            <strong>{{ dialogTitle }}</strong>
            <span>配置会同步影响路由、侧栏展示和权限鉴权。</span>
          </div>
          <span class="menu-form-intro__badge">{{ form.menuType === 3 ? '按钮权限' : typeLabels[form.menuType ?? 0] ?? '菜单' }}</span>
        </div>

        <el-form ref="formRef" class="menu-form" :model="form" :rules="formRules" label-width="110px" status-icon>
          <!-- 基础信息 -->
          <section class="menu-form-section">
            <div class="menu-form-section__title">基础信息</div>
            <ReRow :gutter="16">
              <ReCol :sm="24" :xs="24">
                <ReFormItem label="菜单上级" prop="parentId" required>
                  <ReTreeSelect
                    v-model="form.parentId"
                    :data="list"
                    :props="{ value: 'menuId', label: 'menuName', children: 'children' }"
                    check-strictly
                    clearable
                    filterable
                    placeholder="请选择菜单上级"
                    class="w-full"
                  />
                </ReFormItem>
              </ReCol>
              <ReCol :sm="24" :xs="24">
                <ReFormItem label="菜单类型" prop="menuType" required>
                  <ReRadioGroup v-model="form.menuType" class="menu-type-group" layout="el">
                    <ReRadio v-for="o in typeOptions" :key="o.value" :value="o.value" border>
                      {{ o.label }}
                    </ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="showIconField" :sm="12" :xs="24">
                <ReFormItem label="菜单图标" prop="icon" required>
                  <ReIconSelect v-model="form.icon" width="100%" />
                </ReFormItem>
              </ReCol>
              <ReCol :sm="showIconField ? 12 : 16" :xs="24">
                <ReFormItem label="菜单名称" prop="menuName" required>
                  <el-input v-model="form.menuName" placeholder="请输入菜单名称" maxlength="128" show-word-limit clearable />
                </ReFormItem>
              </ReCol>
              <ReCol :sm="8" :xs="24">
                <ReFormItem label="显示排序" prop="sort" required>
                  <el-input-number v-model="form.sort" class="w-full" :min="1" clearable />
                </ReFormItem>
              </ReCol>
            </ReRow>
          </section>

          <!-- 路由配置 -->
          <section class="menu-form-section">
            <div class="menu-form-section__title">路由配置</div>
            <ReRow :gutter="16">
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="路由名称" prop="name" required>
                  <div class="menu-form-help-field">
                    <el-tooltip content="路由名称必须全局唯一，对应 Vue Router 的 name 及页面缓存[例如：userPage]" placement="top">
                      <el-icon><Warning /></el-icon>
                    </el-tooltip>
                    <el-input v-model="form.name" placeholder="例如: userPage[唯一]" maxlength="32" show-word-limit clearable />
                  </div>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="路由Path" prop="path" required>
                  <div class="menu-form-help-field">
                    <el-tooltip content="菜单 path 必须以斜杠开头" placement="top">
                      <el-icon><Warning /></el-icon>
                    </el-tooltip>
                    <el-input v-model="form.path" placeholder="例如：/system/user[唯一]" maxlength="32" show-word-limit clearable />
                  </div>
                </ReFormItem>
              </ReCol>
              <!-- 承载方式（仅菜单类型） -->
              <ReCol v-if="form.menuType === 2" :span="24">
                <ReFormItem label="承载方式">
                  <ReRadioGroup v-model="form.linkMode" layout="el">
                    <ReRadioButton value="component">普通页面</ReRadioButton>
                    <ReRadioButton value="iframe">iframe 内嵌</ReRadioButton>
                    <ReRadioButton value="link">外链跳转</ReRadioButton>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="showComponentField" :sm="12" :xs="24">
                <ReFormItem label="页面路径" prop="component" required>
                  <div class="menu-form-help-field">
                    <el-tooltip content="对应 views 目录下的页面文件路径，无需斜杠开头[例如：system/user/index]" placement="top">
                      <el-icon><Warning /></el-icon>
                    </el-tooltip>
                    <el-input v-model="form.component" placeholder="system/user/index" maxlength="64" show-word-limit clearable />
                  </div>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="showComponentField" :sm="12" :xs="24">
                <ReFormItem label="选中路由" prop="activeMenu">
                  <div class="menu-form-help-field">
                    <el-tooltip content="隐藏页或详情页访问时，指定侧栏高亮的路由" placement="top">
                      <el-icon><Warning /></el-icon>
                    </el-tooltip>
                    <el-input v-model="form.activeMenu" placeholder="留空则高亮当前路由" clearable />
                  </div>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="showLinkField" :span="24">
                <ReFormItem :label="isIframeLinkMode ? 'iframe 地址' : '外链地址'" prop="linkUrl" required>
                  <div class="menu-form-help-field">
                    <el-tooltip
                      :content="isIframeLinkMode
                        ? '在系统内以 iframe 方式嵌入的页面地址，需以 http:// 或 https:// 开头'
                        : '点击菜单后新开窗口跳转的外链地址，需以 http:// 或 https:// 开头'"
                      placement="top"
                    >
                      <el-icon><Warning /></el-icon>
                    </el-tooltip>
                    <el-input
                      v-model="form.linkUrl"
                      :placeholder="isIframeLinkMode
                        ? '请输入 iframe 地址，如 https://example.com/page'
                        : '请输入外链地址，如 https://example.com'"
                      maxlength="256"
                      show-word-limit
                      clearable
                    />
                  </div>
                </ReFormItem>
              </ReCol>
            </ReRow>
          </section>

          <!-- 权限与状态 -->
          <section class="menu-form-section">
            <div class="menu-form-section__title">权限与状态</div>
            <ReRow :gutter="16">
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="权限字符" prop="auth" :required="form.menuType === 3">
                  <el-input v-model="form.auth" placeholder="如 system:user:add，留空自动生成" maxlength="128" show-word-limit clearable />
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="是否显示" prop="isVisible">
                  <ReRadioGroup v-model="form.isVisible" layout="el">
                    <ReRadio :value="1">显示</ReRadio>
                    <ReRadio :value="0">隐藏</ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="菜单位置" prop="position">
                  <ReRadioGroup v-model="form.position" layout="el">
                    <ReRadio value="standard">标准</ReRadio>
                    <ReRadio value="top">顶部</ReRadio>
                    <ReRadio value="footer">侧边栏底部</ReRadio>
                  </ReRadioGroup>
                  <span v-if="form.position === 'footer'" class="menu-position-tip">
                    底部入口：有子菜单则点击弹出弹框，无子菜单则直接跳转
                  </span>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="菜单控制" prop="isRemind">
                  <ReRadioGroup v-model="form.isRemind" :disabled="form.position === 'top' || form.position === 'footer'" layout="el">
                    <ReRadio :value="0">作为菜单</ReRadio>
                    <ReRadio :value="1">脱离菜单</ReRadio>
                  </ReRadioGroup>
                  <span v-if="form.position === 'top'" class="menu-position-tip">顶部菜单默认脱离(remind=true)，不可修改</span>
                  <span v-else-if="form.position === 'footer'" class="menu-position-tip">底部入口默认脱离(remind=true)，不可修改</span>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="是否缓存" prop="isKeepAlive">
                  <ReRadioGroup v-model="form.isKeepAlive" layout="el">
                    <ReRadio :value="1">缓存</ReRadio>
                    <ReRadio :value="0">不缓存</ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="form.menuType !== 3" :sm="12" :xs="24">
                <ReFormItem label="是否首页" prop="home">
                  <ReSwitch
                    layout="square"
                    v-model="form.home"
                    :active-value="1"
                    :inactive-value="0"
                    active-text="首页"
                    inactive-text="普通"
                    inline-prompt
                  />
                  <span class="menu-position-tip">设为首页后登录默认落在此菜单；整站只保留一个首页</span>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="form.menuType !== 3" :sm="12" :xs="24">
                <ReFormItem label="路由重定向" prop="redirect">
                  <el-input v-model="form.redirect" placeholder="如 /system/user，留空不重定向" maxlength="128" clearable />
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="标签隐藏" prop="isHideTab">
                  <ReRadioGroup v-model="form.isHideTab" layout="el">
                    <ReRadio :value="1">隐藏</ReRadio>
                    <ReRadio :value="0">显示</ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="单子菜单时父级" prop="isExpanded">
                  <ReRadioGroup v-model="form.isExpanded" layout="el">
                    <ReRadio :value="0">显示父级</ReRadio>
                    <ReRadio :value="1">隐藏父级(子菜单直接显示)</ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="是否固钉" prop="isFixed">
                  <ReRadioGroup v-model="form.isFixed" layout="el">
                    <ReRadio :value="1">是</ReRadio>
                    <ReRadio :value="0">否</ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
              </ReCol>
            </ReRow>
          </section>

          <!-- 动态显示条件：决定这条菜单在什么情况下才出现在用户菜单树里 -->
          <section class="menu-form-section">
            <div class="menu-form-section__title">动态显示条件</div>
            <ReAlert
              type="info"
              :closable="false"
              show-icon
              class="menu-form-hint"
              title="条件只在该菜单未配置时生效；条件求值出错时按放行处理，不会让菜单整片消失。"
            />
            <ReRow :gutter="16">
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="条件类型" prop="showType">
                  <el-select v-model="form.showType" class="w-full" placeholder="请选择条件类型">
                    <ReOption
                      v-for="o in showTypeOptions"
                      :key="o.value"
                      :label="o.label"
                      :value="o.value"
                    />
                  </el-select>
                </ReFormItem>
              </ReCol>
              <ReCol :sm="12" :xs="24">
                <ReFormItem
                  v-if="form.showType === 'SWITCH'"
                  label="放行开关"
                  prop="showSwitch"
                >
                  <ReRadioGroup v-model="form.showSwitch" layout="el">
                    <ReRadio :value="1">放行</ReRadio>
                    <ReRadio :value="0">隐藏</ReRadio>
                  </ReRadioGroup>
                </ReFormItem>
                <ReFormItem
                  v-else-if="showValuePlaceholder"
                  label="条件值"
                  prop="showValue"
                >
                  <ReInput
                    v-model="form.showValue"
                    :placeholder="showValuePlaceholder"
                    clearable
                  />
                </ReFormItem>
                <ReFormItem v-else label="条件值" prop="showValue">
                  <span class="menu-form-tip">当前类型无需条件值</span>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="form.showType === 'SWITCH'" :sm="12" :xs="24">
                <ReFormItem label="联动功能键" prop="showKey">
                  <ReInput
                    v-model="form.showKey"
                    placeholder="统一策略配置中 type=FEATURE 的业务键，留空则用上方放行开关"
                    clearable
                  />
                </ReFormItem>
              </ReCol>
            </ReRow>
            <div v-if="form.showType && form.showType !== 'ALWAYS'" class="menu-evaluate">
              <ReButton size="small" type="primary" plain :loading="evaluating" @click="handleEvaluateCondition">
                测试条件
              </ReButton>
              <span v-if="evaluateResult" class="menu-evaluate__result" :class="evaluateResult.visible ? 'is-visible' : 'is-hidden'">
                {{ evaluateResult.visible ? '当前环境下该菜单可见' : '当前环境下该菜单隐藏' }}
              </span>
              <span v-else class="menu-evaluate__tip">按当前登录用户与环境，即时试算该条件是否放行</span>
            </div>
          </section>

          <!-- 菜单徽标（独立区块，不与「权限与状态」混放） -->
          <section class="menu-form-section">
            <div class="menu-form-section__title">菜单徽标</div>
            <ReRow :gutter="16">
              <ReCol :sm="12" :xs="24">
                <ReFormItem label="开启徽标" prop="isTag">
                  <ReSwitch
                    layout="square"
                    v-model="form.isTag"
                    :active-value="1"
                    :inactive-value="0"
                    active-text="开启"
                    inactive-text="关闭"
                    inline-prompt
                  />
                </ReFormItem>
              </ReCol>
              <ReCol v-if="form.isTag === 1" :sm="12" :xs="24">
                <ReFormItem label="徽标类型" prop="tagType">
                  <el-select v-model="form.tagType" placeholder="请选择徽标类型" class="w-full">
                    <ReOption v-for="o in tagTypeOptions" :key="o.value" :label="o.label" :value="o.value" />
                  </el-select>
                </ReFormItem>
              </ReCol>
              <ReCol v-if="form.isTag === 1" :sm="24" :xs="24">
                <ReFormItem label="徽标名称">
                  <el-input
                    v-model="form.tagName"
                    placeholder="留空则显示圆点徽标；填写后显示文字徽标，如 New"
                    maxlength="20"
                    show-word-limit
                    clearable
                  />
                </ReFormItem>
              </ReCol>
            </ReRow>
          </section>
        </el-form>
      </div>
    </ReDialog>

    <!-- 批量新增按钮弹窗 -->
    <ReDialog
      v-model="batchDialogVisible"
      title="批量新增按钮"
      width="640px"
      :close-on-click-modal="false"
      destroy-on-close
      compact
      :confirm-loading="batchSaving"
      :footer-hidden="false" @confirm="handleBatchSubmit"
      @cancel="batchDialogVisible = false"
    >
      <ReAlert type="info" :closable="false" show-icon style="margin-bottom: 12px">
        将为当前选中菜单批量创建按钮权限（菜单类型为按钮），权限标识建议填写如 system:user:add。
      </ReAlert>
      <!-- 表格统一 ReTable（替换裸 el-table）：engine="element" 沿用原 el-table 的 DOM 与
           边框样式；pagination=false / toolbar=false —— 无分页、不新增工具栏按钮；
           原 el-table 的 border 走 ReTable 默认（border: true）；
           4 个原列均无 prop，造稳定合成 prop；删除按钮原用 $index，改为按行引用找下标。 -->
      <ReTable
        :data="batchRows"
        :columns="batchRowColumns"
        engine="element"
        :layout-table="{ minHeight: 0 }"
        style="width: 100%"
        :config="{ pagination: { enable: false }, toolbar: { enable: false } }"
      >
        <template #col-remove="{ row }">
          <ReButton type="danger" link :icon="Delete" @click="removeBatchRowByRef(row)" />
        </template>
        <template #col-menuName="{ row }">
          <el-input v-model="row.menuName" placeholder="如：新增" />
        </template>
        <template #col-auth="{ row }">
          <el-input v-model="row.auth" placeholder="如 system:user:add" />
        </template>
        <template #col-sort="{ row }">
          <el-input-number v-model="row.sort" :min="0" controls-position="right" style="width: 100%" />
        </template>
      </ReTable>
      <ReButton type="primary" plain icon="Plus" style="margin-top: 10px" @click="addBatchRow">添加一行</ReButton>
    </ReDialog>
  </div>
</template>

<script lang="ts">
import { defineComponent } from "vue";
export default defineComponent({
  name: "MenuManage",
});
</script>

<style scoped lang="scss">
/* ==================== 布局 ==================== */
.menu-page {
  display: flex;
  flex-direction: row;
  gap: 0;
  height: 100%;
  min-height: 0;
  min-width: 0;
}

/* 左栏：菜单树（与目标站一致 300px） */
.menu-tree-card {
  width: 300px;
  flex-shrink: 0;
  min-width: 0;
  min-height: 0;
}

/* 右栏：详情 + 按钮权限（上下两行） */
.menu-workspace {
  flex: 1;
  padding-left: 6px;
  display: grid;
  grid-template-rows: minmax(280px, 1fr) minmax(220px, 0.82fr);
  min-width: 0;
  min-height: 0;
  gap: 12px;
}

.koi-card {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  /* 原 10px 魔法值 → --el-radius-md（8px 档） */
  border-radius: var(--el-radius-md, 8px);
  min-height: 0;
  overflow: hidden;
}
.koi-card__body {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 14px 16px;
  min-height: 0;
  box-sizing: border-box;
}
.menu-tree-card .koi-card__body,
.menu-detail-card .koi-card__body,
.menu-button-card .koi-card__body {
  min-height: 0;
}
.h-full {
  height: 100%;
}
.flex {
  display: flex;
}
.flex-col {
  flex-direction: column;
}

/* ==================== 面板标题 ==================== */
.menu-panel-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}
.menu-tree-card .menu-panel-header {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}
/* 左栏标题行：标题在左、三个操作按钮贴右，同一行 */
.menu-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-width: 0;
}
.menu-tree-card .menu-panel-head .menu-panel-title {
  flex: 1;
  min-width: 0;
}
.menu-panel-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.menu-panel-title__main {
  min-width: 0;
}
.menu-panel-title__icon {
  width: 34px;
  height: 34px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  flex-shrink: 0;
  display: inline-flex;
  justify-content: center;
  align-items: center;
}
.menu-panel-title__icon.is-detail {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
  border-color: var(--el-color-success-light-7);
}
.menu-panel-title__icon.is-button {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
  border-color: var(--el-color-warning-light-7);
}
.menu-panel-title__text {
  color: var(--el-text-color-primary);
  font-size: 15px;
  font-weight: 700;
  line-height: 1.3;
}
.menu-panel-title__desc {
  max-width: 360px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.4;
  overflow: hidden;
}
/* 左栏说明行：标题行让位给按钮后，说明单独占一行 */
.menu-tree-desc {
  max-width: 100%;
}

/* ==================== 操作按钮（目标站：圆角正方形 + 靠右） ==================== */
.menu-action-group {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-shrink: 0;
}
.menu-action-group :deep(.el-button.is-circle) {
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  width: 30px;
  height: 30px;
  margin-left: 0;
  padding: 0;
}
.menu-action-group :deep(.el-tag) {
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  height: 28px;
  padding: 0 9px;
  line-height: 26px;
}

/* 按钮权限卡片工具栏：图标+tip，空间不足时整齐换行 */
.menu-button-toolbar {
  flex-wrap: wrap;
  justify-content: flex-end;
  row-gap: 6px;
}
.menu-button-toolbar :deep(.el-button) {
  margin-left: 0;
}

.menu-context-menu {
  position: fixed;
  z-index: 3000;
  min-width: 120px;
  padding: 4px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  /* 原 rgba(0, 0, 0, 0.12) → --el-box-shadow-light：跟随主题的浮层阴影，
     暗色下不会变成一团黑。这是浮层（popover）不是卡片，属于允许的浮起反馈。 */
  box-shadow: var(--el-box-shadow-light);
}
.menu-context-menu__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 13px;
  color: var(--el-text-color-primary);
  /* 原 6px 魔法值 → --el-radius-sm */
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  outline: none;
  transition: background var(--el-transition-duration-fast, 0.2s);
}
.menu-context-menu__item:hover {
  background: var(--el-fill-color-light);
}
/* 键盘可达：右键菜单项也能用 Tab 走到并看清焦点 */
.menu-context-menu__item:focus-visible {
  background: var(--el-fill-color-light);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.menu-context-menu__item--danger {
  color: var(--el-color-danger);
}
.menu-context-menu__divider {
  height: 1px;
  margin: 4px 8px;
  background: var(--el-border-color-lighter);
}

/* ==================== 菜单树 ==================== */
.menu-tree-toolbar {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 0 12px;
  width: 100%;
}
.menu-tree-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.menu-tree-stat {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 0;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
}
.menu-tree-stat strong {
  color: var(--el-text-color-primary);
  font-size: 15px;
  font-weight: 700;
}
.menu-tree-stat span {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
/* 展开/收起全部：右对齐的链式小按钮 */
.menu-expand-toggle {
  align-self: flex-end;
  padding: 0;
  height: auto;
}
/* 搜索命中高亮：mark 默认底色太重，改成主题色淡底 */
.menu-tree-node__hit {
  padding: 0 1px;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 14%, transparent);
  border-radius: 2px;
}
/* 动态显示条件徽标：比类型徽标更弱一档，避免喧宾夺主 */
.menu-tree-node__cond {
  flex: none;
  transform: scale(0.86);
  transform-origin: right center;
  white-space: nowrap;
}
/* 详情可复制字段 */
.menu-detail__value-row {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.menu-detail__copy {
  flex: none;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  transition: color var(--el-transition-duration-fast, 0.2s) ease;
}
.menu-detail__copy:hover {
  color: var(--el-color-primary);
}
/* 动态显示条件试算行 */
.menu-evaluate {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin-top: 4px;
  border: 1px dashed var(--el-border-color);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-lighter);
}
.menu-evaluate__tip {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.menu-evaluate__result {
  font-size: 12px;
  font-weight: 600;
}
.menu-evaluate__result.is-visible {
  color: var(--el-color-success);
}
.menu-evaluate__result.is-hidden {
  color: var(--el-color-warning);
}
.menu-tree-wrap {
  flex: 1;
  min-height: 0;
  padding-right: 2px;
  overflow: auto;
}
/* 树空态：撑满可视区并垂直居中，避免空态贴在顶部像没加载出来 */
.menu-tree-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100%;
  padding: 24px 4px;
}
.menu-tree :deep(.el-tree-node__content) {
  height: 40px;
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  padding-right: 8px;
  user-select: none;
  /* 节点整行可点（node-click），必须给手型光标 */
  cursor: pointer;
  outline: none;
  transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
}
.menu-tree :deep(.el-tree-node__content:hover) {
  background: var(--el-fill-color-light);
}
/* 键盘可达：Tab 到节点上时给焦点环；el-tree 用 tabindex 管理 roving 焦点 */
.menu-tree :deep(.el-tree-node__content:focus-visible) {
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
/* 展开 / 收起箭头：可点区域同样要手型光标 + 焦点环 */
.menu-tree :deep(.el-tree-node__expand-icon) {
  cursor: pointer;
  border-radius: var(--el-radius-xs, 4px);
  color: var(--el-text-color-secondary);
}
.menu-tree :deep(.el-tree-node__expand-icon:focus-visible) {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.menu-tree :deep(.el-tree-node.is-current > .el-tree-node__content) {
  background: var(--el-color-primary-light-9);
}
.menu-tree-node__drag-handle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 24px;
  margin-right: 2px;
  color: var(--el-text-color-placeholder);
  cursor: grab;
  flex-shrink: 0;
}
.menu-tree-node__drag-handle:active {
  cursor: grabbing;
  color: var(--el-color-primary);
}
.menu-tree-node {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-width: 0;
}
.menu-tree-node__icon {
  width: 28px;
  height: 28px;
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  flex-shrink: 0;
  display: inline-flex;
  justify-content: center;
  align-items: center;
}
.menu-tree-node__main {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 2px;
  min-width: 0;
}
.menu-tree-node__name,
.menu-tree-node__path {
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}
.menu-tree-node__name {
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}
.menu-tree-node__path {
  color: var(--el-text-color-secondary);
  font-size: 11px;
}
.menu-tree-node__badges {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.menu-tree-node__menu-badge {
  font-weight: 600;
}
.menu-tree-node__badge-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  /* 原 50% → --el-radius-full（圆形点） */
  border-radius: var(--el-radius-full, 9999px);
}

/* ==================== 菜单详情 ==================== */
.menu-detail-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-top: 6px;
}
/* 详情头部右侧：路由 / 权限 / 按钮 + 操作按钮 */
.menu-detail-head-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  min-width: 0;
  flex-shrink: 0;
}
.menu-detail-info {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.menu-detail-info span {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  max-width: 220px;
  padding: 3px 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
}
.menu-detail-info em {
  color: var(--el-text-color-secondary);
  flex-shrink: 0;
  font-size: 11px;
  font-style: normal;
}
.menu-detail-info strong {
  min-width: 0;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  overflow: hidden;
}
.menu-descriptions :deep(.el-descriptions__label) {
  width: 108px;
  color: var(--el-text-color-secondary);
}
.menu-badge-preview {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 10px;
  /* 原 #fff → --el-color-white */
  color: var(--el-color-white);
  /* 原 11px 魔法值 → --el-radius-md（8px 档） */
  border-radius: var(--el-radius-md, 8px);
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}
.menu-badge-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  /* 原 50% → --el-radius-full（圆形点） */
  border-radius: var(--el-radius-full, 9999px);
}

/* ==================== 按钮权限 ==================== */
.menu-button-table {
  flex: 1;
  min-height: 0;
  margin-top: 12px;
  overflow: auto;
}
/*
  表格外壳：原选择器是 .menu-button-table.el-table（裸 el-table 本体）。
  本页换用 ReTable 后，menu-button-table 类挂在 ReTable 根 div 上（不再是 el-table 本体），
  选择器随之升为 .menu-button-table.re-table，声明原样保留：1px 描边 + 圆角 + focus-within 变色。
  类选择器升到 (0,2,0) 是为了压过 ReTable 根自带的 border（.re-table），避免双层边框；
  koi 规约：卡片与表格都不加投影，区域层次靠边框表达。
*/
.menu-button-table.re-table {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-bg-color);
  overflow: hidden;
  transition: border-color var(--el-transition-duration-fast, 0.2s) ease;
}
.menu-button-table.re-table:focus-within {
  border-color: var(--el-color-primary-light-5);
}
.menu-button-placeholder {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 10px;
  min-height: 0;
  padding: 22px;
  border: 1px dashed var(--el-border-color);
  background: var(--el-fill-color-lighter);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  text-align: center;
}
.menu-button-placeholder__icon {
  width: 42px;
  height: 42px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  flex-shrink: 0;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  font-size: 20px;
}
.menu-button-placeholder__content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.menu-button-placeholder__content strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
  font-weight: 700;
}
.menu-button-placeholder__content em {
  max-width: 360px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-style: normal;
  line-height: 1.5;
}
.button-name-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.button-name-cell__icon {
  width: 30px;
  height: 30px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  flex-shrink: 0;
  display: inline-flex;
  justify-content: center;
  align-items: center;
}
.button-name-cell__content {
  display: flex;
  flex-direction: column;
  flex: 1;
  gap: 2px;
  min-width: 0;
}
.button-name-cell__content strong,
.button-name-cell__content em {
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.3;
  overflow: hidden;
}
.button-name-cell__content strong {
  color: var(--el-text-color-primary);
  font-size: 13px;
  font-weight: 600;
}
.button-name-cell__content em {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-style: normal;
}
.menu-table-actions {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.menu-table-actions :deep(.el-button.is-circle) {
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  width: 28px;
  height: 28px;
  margin-left: 0;
  padding: 0;
}

/* ==================== 弹窗表单 ==================== */
.menu-form-shell {
  padding: 0 2px 2px;
}
.menu-form-intro {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 14px;
  min-height: 58px;
  margin-bottom: 10px;
  padding: 10px 12px 10px 14px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
}
.menu-form-intro__main {
  min-width: 0;
}
.menu-form-intro__main strong,
.menu-form-intro__main span {
  display: block;
}
.menu-form-intro__main strong {
  color: var(--el-text-color-primary);
  font-size: 14px;
}
.menu-form-intro__main span {
  color: var(--el-text-color-secondary);
  margin-top: 4px;
  font-size: 12px;
}
.menu-form-intro__badge {
  min-width: 58px;
  height: 28px;
  color: var(--el-color-primary);
  white-space: nowrap;
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  flex-shrink: 0;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  padding: 0 12px;
  font-size: 12px;
  font-weight: 600;
  line-height: 1;
}
.menu-form :deep(.el-form-item) {
  margin-bottom: 16px;
}
.menu-form :deep(.el-form-item__label) {
  color: var(--el-text-color-regular);
  font-weight: 600;
}
.menu-form :deep(.el-input__wrapper),
.menu-form :deep(.el-select__wrapper),
.menu-form :deep(.el-input-number) {
  width: 100%;
}
.menu-form-section {
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
  /* 原 8px 魔法值 → --el-radius-md */
  border-radius: var(--el-radius-md, 8px);
  margin-bottom: 10px;
  padding: 12px 14px 0;
}
.menu-form-section__title {
  color: var(--el-text-color-primary);
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  font-size: 14px;
  font-weight: 700;
  line-height: 1.3;
}
.menu-form-hint {
  margin-bottom: 12px;
}
.menu-form-tip {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.6;
}
.menu-form-section__title::before {
  content: "";
  background: var(--el-color-primary);
  /* 原 4px 魔法值 → --el-radius-xs */
  border-radius: var(--el-radius-xs, 4px);
  width: 4px;
  height: 14px;
  display: inline-block;
}
.menu-form-help-field {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.menu-form-help-field > .el-icon {
  color: var(--el-color-warning);
  flex-shrink: 0;
}
.menu-type-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

/* 详情头部：窄屏时信息条与操作按钮折行，避免撑破标题 */
@media (max-width: 1280px) {
  .menu-detail-card .menu-panel-header {
    flex-wrap: wrap;
    row-gap: 8px;
  }
  .menu-detail-head-right {
    flex-shrink: 1;
    flex-wrap: wrap;
    row-gap: 8px;
  }
}

@media (max-width: 768px) {
  .menu-page {
    flex-direction: column;
  }
  .menu-tree-card {
    width: 100%;
    flex-shrink: 1;
  }
  .menu-workspace {
    grid-template-rows: minmax(240px, 1fr) minmax(200px, 0.8fr);
  }
}

/* 尊重系统「减少动态效果」偏好：把本页新增/沿用的过渡一并关掉 */
@media (prefers-reduced-motion: reduce) {
  .menu-context-menu__item,
  .menu-button-table.re-table,
  .menu-tree :deep(.el-tree-node__content) {
    transition: none;
  }
}
</style>
