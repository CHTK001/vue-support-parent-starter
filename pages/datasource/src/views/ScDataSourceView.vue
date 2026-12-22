<script setup lang="ts">
/**
 * 数据源中心（@pages/datasource）
 *
 * 左右两栏布局：
 *   左栏 —— 状态过滤 + 关键词搜索 + 数据源卡片列表 + 添加入口；
 *   右栏 —— 页头（面包屑 + 搜索 / 刷新 / 新增）+ 详情头 + 页签
 *           （概览 / 连接配置 / 监控指标 / 操作日志）。
 * 支持 JDBC/Redis/InfluxDB/Neo4j/Nacos/ZooKeeper/Nginx：
 * 列表 + 新增/编辑/删除 + 连通性测试 + 表结构浏览 + 按类型跳转对应管理页。
 * 数据来源：后端 spring-support-datasource-hub-starter 的 /ms/datasource/*。
 *
 * 视觉：koi 变量（--el-* / --metric-* / --status-*），颜色全部走令牌，暗色自动适配。
 *
 * @author CH
 * @since 4.0.0.42
 */
import { message } from "@repo/core";
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { LocationQueryRaw } from "vue-router";
import { ElCheckbox } from "element-plus";
// 组件全部显式引入：本页被采集台与监控台共用，两个应用都不保证全局注册 Re*，
// 只靠全局注册会出现「卡片能显示但按钮/表格不渲染」的问题。
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReEmpty from "@repo/ui/re-empty";
import ReForm from "@repo/ui/re-form";
import ReFlowGraph from "@repo/ui/re-flow-graph";
import type { FlowGraphData, FlowNode, FlowNodeTypeDef } from "@repo/ui/re-flow-graph";
import ReIcon from "@repo/ui/re-icon";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import ReRailSplit, { readRailWidth } from "@repo/ui/re-rail-split";
import ReSelect from "@repo/ui/re-select";
import ReSwitch from "@repo/ui/re-switch";
import ReTab from "@repo/ui/re-tab";
import ReTags from "@repo/ui/re-tabs";
import type { ReTabsItem } from "@repo/ui/re-tabs";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import { ReFormItem, ReAlert } from "@repo/ui/re-kit";
import { loader } from "@repo/ui/re-loader";
import ReTime, { formatDuration, relativeTime } from "@repo/ui/re-time";
import { costMs, http, unwrapResult } from "@repo/utils";
import { getConfig } from "@repo/config";
// 左栏右键菜单：同包内组件，采集台/监控台都能用（不能 import 宿主应用的东西）
import DsmContextMenu from "../components/console/DsmContextMenu.vue";
import DatasourceMetricPanel from "../metrics/DatasourceMetricPanel.vue";
import DatasourceOperLogPanel from "../metrics/DatasourceOperLogPanel.vue";
import DatasourceServerStatsPanel from "../metrics/DatasourceServerStatsPanel.vue";
import {
  fetchDataSources,
  createDataSource,
  updateDataSource,
  deleteDataSource,
  testDataSource,
  fetchDataSourceTypes,
  type CollectColumn,
  type CollectTable,
  type DataSourceInfo,
  type DataSourceTestResult,
  type DatasourceMetricPoint,
} from "../api";
// 表 / 字段选择与取数走共享件：这里不再自己拉表拉列，
// 顺带把「表有注释显示中文、副标题给表名」这条口径也一起接过来
import { TableSelect, ColumnSelect } from "../components/selectors";
import {
  deleteJdbcDriverJar,
  fetchDbProcesses,
  fetchDbSlowQueries,
  fetchInstalledMiddlewareTypes,
  fetchJdbcDriverJars,
  killDbProcess,
  killDbProcesses,
  mergeDataSource,
  toggleDataSourceSharedCollect,
  toggleDataSourceTop,
  uploadFileDb,
  uploadJdbcDriverJar,
  type DbProcessListResult,
  type DbProcessRow,
  type DbSlowQueryListResult,
  type DbSlowQueryRow,
} from "../api";
import { fetchDbDocumentHtml, fetchDbCapabilities, type DbCapabilities } from "../api/manageConsoles";
import {
  deleteDatasourceTunnel,
  fetchDatasourceTunnel,
  saveDatasourceTunnel,
} from "../api";
import type { DataSourceTunnel, JdbcDriverJar } from "../api";

import type { ReTableColumn } from "@repo/ui/re-table";
import type { ReTabItem } from "@repo/ui/re-tab";
// 状态口径与左栏筛选抽成纯函数模块：原先内联在本文件里，「异常」档没有判定分支
// 也无人能测出来。纯函数可被 node --test 直接覆盖（tests/datasourceStatus.test.mjs）。
import {
  filterDataSources,
  isAbnormal,
  isEnabled,
  statusCounts,
  type DataSourceStatusKey
} from "../datasourceStatus";
import { hasRoutePath, nearbyRoutePaths, preloadRouteComponent } from "../managerRoutes";
import { managerRouteCandidatesFor, SHARED_MANAGER_ROUTE_PATHS } from "../routes";
import { copyToClipboard } from "../utils/clipboard";
import ReSkeleton from "@repo/ui/re-skeleton";

/**
 * 宿主应用注入的额外页签（如监控台的「数据表」= 数据库管理器内嵌）。
 *
 * <p>本页位于共享包 @pages/datasource，采集台与监控台都在用，
 * 因此**不能**在这里 import 任何宿主应用自己的 view —— 采集台构建时会直接失败。
 * 需要把应用级页面并入数据源中心时，由宿主通过 extraTabs + 同名插槽注入：
 * 页签名即插槽名，插槽会收到当前选中的数据源。</p>
 */
const props = withDefaults(
  defineProps<{
    /** 追加到内置页签之后的宿主页签；插槽名 = name，插槽参数 = { datasource } */
    extraTabs?: ReTabItem[];
  }>(),
  { extraTabs: () => [] },
);

/** 左栏状态过滤键：all 全部 / online 在线 / abnormal 异常 / offline 离线 */
type StatusFilterKey = DataSourceStatusKey;

/** 左栏状态过滤项 */
interface StatusFilterItem {
  /** 过滤键 */
  key: StatusFilterKey;
  /** 展示文案 */
  label: string;
  /** 圆点颜色（应用层语义色，带令牌兜底） */
  color: string;
  /** 数量徽标；null 表示该口径无判定来源、不展示徽标（当前四个内置项都有值） */
  count: number | null;
}

interface DatasourceDetailRow {
  label: string;
  value: string;
  mono: boolean;
  time?: string | null;
}

const router = useRouter();
const route = useRoute();

/** 系统数据源（应用主库）的管理页：数据库管理台，不带 datasourceId 即表示主库 */
const SYSTEM_MANAGER_ROUTE = "/db-manager";

const list = ref<DataSourceInfo[]>([]);
const loading = ref(false);
const listLoadError = ref("");
const relationshipListReady = ref(false);
const types = ref<string[]>([]);

/**
 * 后端是否提供「共享给采集平台」能力。
 *
 * <p>当前台账 VO 带 {@code sharedCollect} 字段时，说明后端已部署对应迁移与
 * {@code /{id}/shared-collect} 端点；老后端不返回该字段，也没有对应列。
 * 此时不展示入口，避免用户点到必然 404 的菜单。</p>
 */
const sharedCollectSupported = computed(() =>
  list.value.some(item => Object.prototype.hasOwnProperty.call(item, "sharedCollect")),
);

/** 后端是否提供「支持 CDC 变更捕获」能力（同 sharedCollect 判定口径：列表任一行带字段即支持） */
const cdcSupportedSupported = computed(() =>
  list.value.some(item => Object.prototype.hasOwnProperty.call(item, "cdcSupported")),
);

/** 系统数据源伪条目：应用主库（app）不是台账里的行，始终固定在左栏首位 */
const SYSTEM_DATASOURCE: DataSourceInfo = {
  name: "应用主库",
  type: "app",
  status: 1,
  remark: "平台内置系统数据源",
};

/** 是否系统数据源（应用主库 app）；系统条目不进入台账，走平台内置只读语义 */
const isSystemSource = (item: DataSourceInfo | null | undefined): boolean => item?.type === "app";

/** 是否 Calcite 合并数据源：由「合并」动作独占创建，不能直接新增/编辑/置顶 */
const isCalciteSource = (item: DataSourceInfo | null | undefined): boolean =>
  item?.type === "calcite";

/** 该数据源是否存在可打开的管理页：类型未映射进 MANAGER_ROUTE_MAP = 管理页尚未开发 */
const hasManagerPage = (item: DataSourceInfo | null | undefined): boolean =>
  !!item && (isSystemSource(item) || managerRouteCandidatesFor(item.type).length > 0);

/**
 * 「打开管理」菜单项组：类型没有对应管理页时整组隐藏，
 * 避免用户点了才看到「开发中」的死胡同提示（openManager 里同名警告仅作兜底）。
 */
const manageMenuItems = (item: DataSourceInfo | null | undefined):
  { key: string; label: string; icon: string; divided?: boolean }[] =>
  hasManagerPage(item)
    ? [
        { key: "manage", label: "打开管理", icon: "View", divided: true },
        { key: "manage-full", label: "打开管理（新标签）", icon: "View" },
      ]
    : [];

/** 合并记录 database 字段保存的成员 id 列表（后端写入格式：{"members":[...]}） */
const calciteMemberIds = (item: DataSourceInfo | null | undefined): number[] => {
  if (item?.type !== "calcite" || typeof item.database !== "string") {
    return [];
  }
  try {
    const parsed = JSON.parse(item.database) as { members?: unknown };
    if (!Array.isArray(parsed.members)) {
      return [];
    }
    return parsed.members.filter((id): id is number => typeof id === "number");
  } catch {
    return [];
  }
};

// 新增/编辑弹窗
const dialogVisible = ref(false);
const editing = ref<DataSourceInfo | null>(null);
const form = ref<Partial<DataSourceInfo>>({});
const saving = ref(false);

/**
 * CDC 能力探测结果（后端 `GET /ms/monitor/datasync/cdc-capability`）。
 *
 * <p>后端 `CdcCapabilityRegistry` 按台账的 `cdcSupported` 门控：未勾选「支持 CDC」时
 * 直接返回不可用并给修复建议，所以这里只在「已保存且已勾选」时才允许探测，
 * 避免用户点了必然得到「未开启」的空跑。</p>
 */
interface CdcProbeCheck {
  name: string;
  passed: boolean;
  actual?: string | null;
  expect?: string | null;
}

interface CdcProbeResult {
  available: boolean;
  kind?: string | null;
  detail?: string | null;
  reasons?: string[];
  hints?: string[];
  checks?: CdcProbeCheck[];
}

const cdcProbe = ref<CdcProbeResult | null>(null);
const cdcProbing = ref(false);

/** 是否可探测：已保存（有 id）且**已保存的台账标记**与**弹窗里当前开关**都为开启 */
const cdcProbeReady = computed(() =>
  !!editing.value?.id && editing.value?.cdcSupported === 1 && form.value.cdcSupported === 1,
);

/** 探测按钮不可用时的原因（放 tip，不额外占一行说明） */
const cdcProbeDisabledTip = computed(() => {
  if (!editing.value?.id) {
    return "先保存数据源，再探测该库是否满足 CDC 前置条件";
  }
  if (form.value.cdcSupported !== 1 || editing.value?.cdcSupported !== 1) {
    return "先在上一行开启「支持 CDC 变更捕获」并保存，再探测";
  }
  return "探测该库是否满足 CDC 前置条件（只读，不改服务端配置）";
});

/** 切换数据源或重开弹窗时清掉上一次探测结果，避免张冠李戴 */
watch(editing, () => {
  cdcProbe.value = null;
});

/** 弹窗里把「支持 CDC 变更捕获」关掉时，立即作废上一次探测结论（旧结论会误导） */
watch(
  () => form.value.cdcSupported,
  (value) => {
    if (value !== 1) {
      cdcProbe.value = null;
    }
  },
);

/**
 * 丢掉某个数据源的探测结果。
 *
 * <p>台账开关被改（保存后）或弹窗里把开关关掉时，旧结论会变成误导：
 * 列表徽标还写着「CDC 可用」，而后端已经按「未开启」拒了。清掉再让用户重新探测。</p>
 *
 * @param id 数据源 ID
 */
function forgetCdcProbe(id?: number | null) {
  if (id == null) {
    return;
  }
  if (!(id in cdcStates.value)) {
    return;
  }
  const next = { ...cdcStates.value };
  delete next[id];
  cdcStates.value = next;
}

/**
 * 探测当前数据源的 CDC 可行性。
 *
 * <p>只读探测（后端查 `log_bin`/`binlog_format`/`wal_level` 等），失败时把真实原因与
 * 修复建议原样展示，不吞错也不伪造可用。</p>
 */
async function probeCdcCapability() {
  const id = editing.value?.id;
  if (!id || cdcProbing.value) {
    return;
  }
  cdcProbing.value = true;
  try {
    const res = await http()
      .get("/ms/monitor/datasync/cdc-capability")
      .query({ datasourceId: id })
      // 后端高压时会挂住请求：显式超时，避免按钮永远停在 loading（全局默认超时依赖部署配置）
      .timeout(20000)
      .then((r) => unwrapResult<CdcProbeResult>(r));
    cdcProbe.value = res ?? null;
    if (res) {
      cdcStates.value = { ...cdcStates.value, [id]: res };
    }
    if (res?.available) {
      message.success(`CDC 可用：${res.kind ?? "未知捕获方式"}`);
    } else {
      message.warning(res?.detail || "该数据源暂不满足 CDC 前置条件");
    }
  } catch (e) {
    cdcProbe.value = null;
    message.error(`探测失败：${(e as Error)?.message || "网络异常或服务暂不可用"}`);
  } finally {
    cdcProbing.value = false;
  }
}

/**
 * 列表行的 CDC 探测结果（按数据源 id）。
 *
 * <p>只在用户点「探测」后填充（不随列表自动探测）：每个数据源都要建一次连接，
 * 自动逐行探测会打爆源库。后端另有 60s 缓存，重复点选不会重复连库。</p>
 */
const cdcStates = ref<Record<number, CdcProbeResult>>({});
const cdcBatchProbing = ref(false);

/** 可探测的行：后端提供 CDC 字段、已保存且台账已开启 CDC */
const cdcProbeTargets = computed(() =>
  cdcSupportedSupported.value
    ? list.value.filter(item => !!item.id && item.cdcSupported === 1)
    : [],
);

/** 批量探测按钮的提示（禁用原因也走 tip，不额外占一行说明） */
const cdcBatchTip = computed(() => {
  if (loading.value && !list.value.length) {
    return "数据源列表加载中，稍后再探测";
  }
  if (!cdcSupportedSupported.value) {
    return "当前后端未提供「支持 CDC 变更捕获」字段，暂不能探测";
  }
  return cdcProbeTargets.value.length
    ? `探测 ${cdcProbeTargets.value.length} 个已开启 CDC 的数据源（只读，结果缓存 60 秒）`
    : "没有已开启「支持 CDC 变更捕获」的数据源可探测";
});

/** 行徽标：有探测结果才显示，工具提示带捕获方式或不可用原因 */
function cdcBadgeOf(item: DataSourceInfo): { ok: boolean; title: string } | null {
  const state = item.id != null ? cdcStates.value[item.id] : null;
  if (!state) {
    return null;
  }
  return state.available
    ? { ok: true, title: `CDC 可用（${state.kind || "未知捕获方式"}）` }
    : { ok: false, title: `CDC 不可用：${state.detail || "原因未知"}` };
}

/**
 * 批量探测已开启 CDC 的数据源。
 *
 * <p>小并发（3）逐个探测：每个源都要建一次连接，避免一次打满源库；
 * 失败只计数不中断，最后给一条汇总提示。</p>
 */
async function probeAllCdc() {
  if (cdcBatchProbing.value) {
    return;
  }
  const targets = [...cdcProbeTargets.value];
  if (!targets.length) {
    return;
  }
  cdcBatchProbing.value = true;
  let available = 0;
  let unavailable = 0;
  let failed = 0;
  try {
    const queue = targets;
    const workers = Array.from({ length: Math.min(3, queue.length) }, async () => {
      for (;;) {
        const item = queue.shift();
        if (!item?.id) {
          return;
        }
        try {
          const res = await http()
            .get("/ms/monitor/datasync/cdc-capability")
            .query({ datasourceId: item.id })
            // 单个源挂住不能拖死整批：显式超时，失败后继续下一个
            .timeout(20000)
            .then((r) => unwrapResult<CdcProbeResult>(r));
          if (res) {
            cdcStates.value = { ...cdcStates.value, [item.id]: res };
            if (res.available) {
              available += 1;
            } else {
              unavailable += 1;
            }
          }
        } catch {
          // 超时/网络错误**不是**「不可用」结论：只计失败，既不写徽标也不冒充结论
          failed += 1;
        }
      }
    });
    await Promise.all(workers);
    const failText = failed ? `，探测失败 ${failed} 个（超时或网络异常）` : "";
    if (available) {
      message.success(`CDC 可用 ${available} 个${unavailable ? `，不可用 ${unavailable} 个` : ""}${failText}`);
    } else if (unavailable) {
      message.warning(`CDC 探测完成：${unavailable} 个不可用${failText}`);
    } else {
      message.warning(`CDC 探测未得到结论：${failed} 个探测失败（超时或网络异常）`);
    }
  } finally {
    cdcBatchProbing.value = false;
  }
}

/** 新增弹窗模式：自定义数据源 / 系统数据源（应用主库） */
const createMode = ref<"custom" | "system">("custom");
const CREATE_MODE_OPTIONS = [
  { label: "自定义数据源", value: "custom" },
  { label: "系统数据源", value: "system" },
];

/** JDBC 驱动 / 中间件客户端 jar 库（后端管理的目录，本页只上传与选用） */
const driverJars = ref<JdbcDriverJar[]>([]);
/** 隐藏的文件选择 input 的 ref */
const driverJarInput = ref<HTMLInputElement | null>(null);
/** 正在上传的 jar 文件名，用于按钮上的等待态 */
const driverJarUploading = ref(false);

/**
 * 宿主自带实现的中间件类型兜底清单。
 *
 * <p>真正判断「要不要传 jar」以后端返回的已装配清单为准（含上传 jar 装配的）；
 * 这份常量只在后端清单还没取回来、或某个版本没有该接口时兜底，
 * 避免把自带的中间件误显示成「缺驱动」。</p>
 */
const BUILTIN_MIDDLEWARE_TYPES = new Set([
  "redis",
  "nacos",
  "neo4j",
  "influxdb",
  "etcd",
  "zookeeper",
  "mongodb",
  "nginx",
  "prometheus",
  "elasticsearch",
  // SkyWalking APM：实现打在产品里（引擎 com.chua.skywalking.support.engine.SkywalkingOtnlEngine，
  // Spring 侧 com.chua.starter.apm.skywalking.SkywalkingApmProvider），且不走
  // MiddlewareClientProvider 这条中间件 SPI —— 后端 /ms/monitor/middleware/types 里
  // 永远不会出现它。漏了这一项时，新增选 skywalking 会掉进「填实现类全名 + 上传客户端 jar」
  // 分支，等于让普通使用者自己写类名：内置能力不该出现在表单里。
  "skywalking",
]);

/**
 * 走 JDBC 协议的类型。
 *
 * <p>与后端 {@code DatasourceHubConstants.DS_JDBC_TYPES} 对齐：这几种只差 URL 前缀，
 * 共用同一套管理台。它们不是中间件，不能落到「上传中间件客户端」那个分支上。</p>
 */
const JDBC_FAMILY_TYPES = new Set(["jdbc", "clickhouse", "duckdb"]);

/** 本地表格文件（file）：无主机端口、走 FileEngine 只读分支，不是中间件（不要落到上传客户端分支） */
const FILE_TABLE_TYPES = new Set(["file"]);

/** 后端已装配的中间件类型（自带实现 + 上传 jar 装配的） */
const installedMiddlewareTypes = ref<Record<string, string>>({});

/** 当前类型是否需要「上传驱动 jar」（仅 jdbc，保持既有表单行为不变） */
const needsDriverJar = computed(() => form.value.type === "jdbc");

/** 当前类型是中间件，且宿主已自带实现 */
const isBuiltinMiddleware = computed(() => {
  const type = form.value.type;
  if (!type || JDBC_FAMILY_TYPES.has(type) || FILE_TABLE_TYPES.has(type)) return false;
  return Object.prototype.hasOwnProperty.call(installedMiddlewareTypes.value, type)
    || BUILTIN_MIDDLEWARE_TYPES.has(type);
});

/** 当前类型是中间件，且宿主没有内置实现 —— 需要上传单 jar 客户端 */
const needsMiddlewareJar = computed(
  () => !!form.value.type && !JDBC_FAMILY_TYPES.has(form.value.type) && !FILE_TABLE_TYPES.has(form.value.type) && !isBuiltinMiddleware.value,
);

/** 驱动 jar 下拉项：只列 JDBC 驱动，显示「文件名 + 入口类」，两者都要能看到 */
const driverJarOptions = computed(() =>
  driverJars.value
    .filter((jar) => (jar.kind ?? "jdbc") === "jdbc")
    .map((jar) => ({
      label: `${jar.jarName} · ${jar.driverClassName}`,
      value: jar.id,
    })),
);

/**
 * 驱动 jar 是否已成功加载过（弹窗间复用，避免每次打开都重复请求）。
 *
 * <p>驱动 jar 是可选增强：列表接口在部分后端可能尚未就绪（如台账表缺失），
 * 失败只置空列表、静默不打扰（与 loadInstalledMiddlewareTypes 同一口径），
 * 等驱动区真正出现时若还空着会再试一次。</p>
 */
const driverJarsLoaded = ref(false);

/**
 * 拉取驱动 jar 列表（按需、静默）。
 *
 * <p>失败只静默置空不提示：驱动 jar 是可选增强，拉不到列表不该让人连普通
 * MySQL 数据源都保存不了，更不该每次打开弹窗都弹一条错误。</p>
 */
const loadDriverJars = async () => {
  try {
    driverJars.value = await fetchJdbcDriverJars();
    driverJarsLoaded.value = true;
  } catch {
    driverJars.value = [];
  }
};

/**
 * 驱动 jar 下拉首次展开时按需加载。
 *
 * <p>新增弹窗打开时驱动区默认可见，但多数普通 JDBC 数据源根本不用上传驱动；
 * 只有用户真的展开下拉选驱动才请求列表。失败已由 loadDriverJars 静默置空，
 * 之后每次展开都会重试（driverJarsLoaded 只在成功后才置位）。</p>
 */
const onDriverJarVisible = (visible: boolean) => {
  if (!visible || driverJarsLoaded.value) return;
  void loadDriverJars();
};

/* ------------------------------ 驱动 jar 库管理 ------------------------------ */

/** 驱动库管理弹窗可见性 */
const driverLibVisible = ref(false);
/** 驱动库列表加载中 */
const driverLibLoading = ref(false);
/** 驱动库全量列表（JDBC 驱动 + 中间件客户端 jar） */
const driverLibRows = ref<JdbcDriverJar[]>([]);

/** 字节数 → 可读大小；空值/非数显示 — 而不是 0 B（没采到和 0 是两回事） */
const formatJarSize = (size: unknown): string => {
  const n = Number(size);
  if (size == null || !Number.isFinite(n)) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
};

/**
 * 拉取驱动库列表。
 *
 * <p>与表单里的 {@link loadDriverJars} 不同：这里是用户专程来管 jar 的场景，
 * 失败要明确提示，不能静默成一张空表。</p>
 */
const loadDriverLib = async (options?: { silent?: boolean }) => {
  const silent = options?.silent === true;
  if (!silent) driverLibLoading.value = true;
  try {
    driverLibRows.value = (await fetchJdbcDriverJars()) ?? [];
  } catch (e) {
    driverLibRows.value = [];
    message.error(`驱动 jar 列表加载失败：${(e as Error)?.message ?? String(e)}`);
  } finally {
    if (!silent) driverLibLoading.value = false;
  }
};

/** 打开驱动库管理弹窗并刷新列表 */
const openDriverLib = () => {
  driverLibVisible.value = true;
  void loadDriverLib();
};

/**
 * 删除驱动 jar。
 *
 * <p>仍被数据源引用时后端会拒绝并返回原因，这里原样转述给用户；
 * 删除成功后同步刷新表单用的 {@link driverJars} 下拉，避免刚删掉的 jar 还能被选到。</p>
 */
const removeDriverJar = async (jar: JdbcDriverJar) => {
  try {
    await message.confirm(`确定删除驱动 jar "${jar.jarName}" 吗？仍被数据源引用时后端会拒绝删除。`, "删除驱动 jar");
  } catch {
    return; // 用户取消
  }
  driverLibLoading.value = true;
  try {
    await deleteJdbcDriverJar(jar.id);
    message.success(`已删除 ${jar.jarName}`);
    // 静默更新：先本地摘行再回查，不闪整表 loading
    driverLibRows.value = driverLibRows.value.filter((r) => r.id !== jar.id);
    driverLibLoading.value = false;
    await loadDriverLib({ silent: true });
    await loadDriverJars();
  } catch (e) {
    message.error(`删除驱动 jar 失败：${(e as Error)?.message ?? String(e)}`);
  } finally {
    driverLibLoading.value = false;
  }
};

/** 驱动库表格列定义（sha256 只展示前 16 位，完整值点开卡片看 title） */
const driverLibColumns: ReTableColumn[] = [
  { prop: "jarName", label: "文件名", minWidth: 170, showOverflowTooltip: true },
  {
    prop: "kind",
    label: "类别",
    width: 130,
    formatter: row => (row.kind === "middleware" ? `中间件 · ${row.providerName ?? ""}` : "JDBC 驱动"),
  },
  { prop: "driverClassName", label: "入口类", minWidth: 200, showOverflowTooltip: true },
  { prop: "jarSize", label: "大小", width: 90, formatter: row => formatJarSize(row.jarSize) },
  {
    prop: "jarSha256",
    label: "SHA-256",
    minWidth: 150,
    showOverflowTooltip: true,
    formatter: row => (row.jarSha256 ? `${String(row.jarSha256).slice(0, 16)}…` : "—"),
  },
  {
    prop: "createTime",
    label: "上传时间",
    width: 160,
    formatter: row => (row.createTime ? String(row.createTime).replace("T", " ") : "—"),
  },
  { prop: "remark", label: "备注", minWidth: 110, showOverflowTooltip: true },
  { prop: "op", label: "操作", width: 70, align: "center" },
];

/**
 * 拉取「后端已装配的中间件类型」。
 *
 * <p>用于判断某个中间件要不要上传客户端 jar：在清单里就是自带的（含刚上传的），
 * 不在清单里才提示上传。取不到时退回内置兜底名单，不阻断表单。</p>
 */
const loadInstalledMiddlewareTypes = async () => {
  try {
    installedMiddlewareTypes.value = await fetchInstalledMiddlewareTypes();
  } catch {
    // 该接口可能尚未部署到当前后端；用内置名单兜底，不打扰使用者
    installedMiddlewareTypes.value = {};
  }
};

/**
 * 选了 jar 文件就上传，并自动选中它、把它登记的驱动类名填进表单。
 *
 * <p>自动填驱动类名是因为上传时后端已经校验过这个类能加载，
 * 让用户再手输一遍同一个字符串只会引入不一致。</p>
 *
 * @param event 文件选择事件
 */
const onPickDriverJar = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 允许重复上传同一个文件
  input.value = "";
  if (!file) return;
  const driverClass = (form.value.driverClassName ?? "").trim();
  const forMiddleware = needsMiddlewareJar.value;
  if (!driverClass) {
    message.warning(
      forMiddleware
        ? "先填中间件实现类全名，再上传 jar（后端要当场实例化这个类）"
        : "先填驱动类名，再上传 jar（后端要当场验证这个类能不能加载）",
    );
    return;
  }
  driverJarUploading.value = true;
  try {
    const saved = await uploadJdbcDriverJar(
      file,
      driverClass,
      file.name,
      forMiddleware ? "middleware" : "jdbc",
    );
    await loadDriverJars();
    // 中间件 jar 上传后后端会立即装配，刷新一次清单，让「已内置」的状态马上正确
    if (forMiddleware) await loadInstalledMiddlewareTypes();
    form.value.driverJarId = saved.id;
    form.value.driverClassName = saved.driverClassName;
    message.success(
      saved.providerName
        ? `已上传并启用 ${saved.providerName} 客户端 ${saved.jarName}`
        : `已上传并选中驱动 ${saved.jarName}`,
    );
  } catch (error) {
    message.error(`上传驱动 jar 失败: ${String((error as Error)?.message ?? error)}`);
  } finally {
    driverJarUploading.value = false;
  }
};

// ------------------------------ 文件库库文件上传 ------------------------------
// SQLite / DuckDB / H2 是「服务器上一个文件」的库：台账里存的是绝对路径。
// 让人先自己 scp 上去、再回来手打路径，是最容易出错的一步（路径打错、
// 目录不在 fileJdbcAllowedDirs 白名单内、文件权限不可写）。这里直接传、
// 后端落到受管目录、把绝对路径回填进表单，省掉手抄路径。

/** 库文件上传中 */
const fileDbUploading = ref(false);
/** 隐藏的库文件选择框 */
const fileDbInput = ref<HTMLInputElement | null>(null);

/**
 * 当前表单是不是「文件库」：决定要不要显示库文件上传入口。
 *
 * <p>DuckDB 是独立类型；SQLite / H2 挂在 {@code jdbc} 下，只能按驱动类名认
 * （台账里这两个类型的 database 字段存的是文件路径，没有 {@code jdbc:} 前缀可供判断）。</p>
 */
const isFileDbForm = computed(() => {
  if (form.value.type === "duckdb" || form.value.type === "file") return true;
  if (form.value.type !== "jdbc") return false;
  const driver = (form.value.driverClassName ?? "").toLowerCase();
  return driver.includes("sqlite") || driver.includes("org.h2");
});

/**
 * 选择库文件后立即上传，并把返回的绝对路径填进「库文件路径」。
 *
 * @param event 文件选择事件
 */
const onPickFileDb = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  // 允许重复上传同一个文件
  input.value = "";
  if (!file) return;
  fileDbUploading.value = true;
  try {
    const saved = await uploadFileDb(file);
    form.value.database = saved.path;
    message.success(`已上传 ${saved.name}，路径已回填`);
  } catch (error) {
    message.error(`上传库文件失败: ${String((error as Error)?.message ?? error)}`);
  } finally {
    fileDbUploading.value = false;
  }
};

// ------------------------------ JDBC 额外连接参数 ------------------------------
// JDBC 数据源建连串允许两种形态：库名（三段式，后端按 MySQL 模板拼）或整串 URL。
// 这里给「额外参数」一个结构化编辑器：一行 = ReSelect 参数名 + 值输入框。
// 保存时并入连接串的 query：整串 URL 形态原地合并；三段式按后端同款模板补默认参数
// 再叠加自定义行（同名覆盖）。这样 MySQL 的 useSSL / serverTimezone /
// allowPublicKeyRetrieval 之类不用整串手抄。

/** 额外参数行：键为空的行在保存时忽略 */
const extraParams = ref<Array<{ key: string; value: string }>>([]);

/** 常用 JDBC 连接参数预置（MySQL 系为主，兼顾各库高频项） */
/**
 * JDBC 连接参数白名单。
 *
 * <p>下拉里的每一项都是**任意 JDBC 驱动都可能认的参数名**，而不是某一个
 * 数据库的专属参数 —— 选驱动与填参数是两件独立的事：同一个 `connectTimeout`
 * MySQL / PostgreSQL / H2 都认，`ssl` 三家都有各自的实现。这里按「通用 / 各家专属」
 * 分组标注，只为让用户知道从哪来，不做按驱动类型过滤（过滤会让换驱动后
 * 之前配好的参数凭空消失，代价大于收益）。</p>
 *
 * <p><b>白名单列不全，所以下拉必须允许自定义</b>：各驱动有大量私有参数
 * （{@code oracle.jdbc.*}、{@code sqlserver.*}、{@code h2.*} 之类），
 * 靠枚举维护既不完整也易过时。故下拉开了 {@code allow-create}，
 * 敲什么就是什么，保存时原样进连接串。</p>
 */
const COMMON_JDBC_PARAMS: Array<{ label: string; value: string }> = [
  // ---- 通用（多数驱动都认） ----
  { label: "connectTimeout（连接超时，毫秒）", value: "connectTimeout" },
  { label: "socketTimeout（读超时，毫秒）", value: "socketTimeout" },
  { label: "loginTimeout（登录超时，秒）", value: "loginTimeout" },
  { label: "ssl（是否启用 SSL）", value: "ssl" },
  { label: "sslMode（PG/PG 风格：disable/require/verify-full）", value: "sslMode" },
  { label: "tcpKeepAlive（TCP 保活）", value: "tcpKeepAlive" },
  { label: "applicationName（驱动上报的应用名）", value: "ApplicationName" },
  { label: "currentSchema（当前 schema）", value: "currentSchema" },
  { label: "catalog（默认库）", value: "catalog" },
  { label: "properties（驱动自定义属性容器）", value: "properties" },
  { label: "user（用户名，部分驱动认）", value: "user" },
  { label: "password（密码，部分驱动认）", value: "password" },

  // ---- MySQL / MariaDB ----
  { label: "useSSL（MySQL，常配 false）", value: "useSSL" },
  { label: "serverTimezone（MySQL，如 Asia/Shanghai）", value: "serverTimezone" },
  { label: "characterEncoding（如 utf8 / utf8mb4）", value: "characterEncoding" },
  { label: "useUnicode（常配 true）", value: "useUnicode" },
  { label: "allowPublicKeyRetrieval（常配 true）", value: "allowPublicKeyRetrieval" },
  { label: "rewriteBatchedStatements（批处理重写）", value: "rewriteBatchedStatements" },
  { label: "zeroDateTimeBehavior（如 convertToNull）", value: "zeroDateTimeBehavior" },
  { label: "useInformationSchema（元数据走 information_schema）", value: "useInformationSchema" },
  { label: "useServerPrepStmts（服务端预编译）", value: "useServerPrepStmts" },
  { label: "cachePrepStmts（预编译缓存）", value: "cachePrepStmts" },
  { label: "prepStmtCacheSize（预编译缓存条数）", value: "prepStmtCacheSize" },
  { label: "prepStmtCacheSqlLimit（预编译 SQL 长度上限）", value: "prepStmtCacheSqlLimit" },
  { label: "useLocalSessionState（本地会话状态）", value: "useLocalSessionState" },
  { label: "useLocalTransactionState（本地事务状态）", value: "useLocalTransactionState" },
  { label: "elideSetAutoCommits（省略 setAutoCommit）", value: "elideSetAutoCommits" },
  { label: "autoReconnect（断线重连）", value: "autoReconnect" },
  { label: "tinyInt1isBit（tinyint(1) 映射为布尔）", value: "tinyInt1isBit" },
  { label: "nullCatalogMeansCurrent（常配 true）", value: "nullCatalogMeansCurrent" },
  { label: "allowMultiQueries（多语句）", value: "allowMultiQueries" },
  { label: "useAffectedRows（受影响行数语义）", value: "useAffectedRows" },
  { label: "useCursorFetch（游标分批拉取）", value: "useCursorFetch" },
  { label: "netTimeoutForStreamingResults（大结果集超时）", value: "netTimeoutForStreamingResults" },
  { label: "maxAllowedPacket（单包上限）", value: "maxAllowedPacket" },
  { label: "disableColumnStats（关统计）", value: "disableColumnStats" },
  { label: "cacheServerConfiguration（缓存服务器变量）", value: "cacheServerConfiguration" },
  { label: "maintainTimeStats（不统计维护时间）", value: "maintainTimeStats" },
  { label: "useOldAliasMetadataBehavior（旧别名元数据）", value: "useOldAliasMetadataBehavior" },
  { label: "useConfigs（按 profile 覆盖参数）", value: "useConfigs" },

  // ---- PostgreSQL ----
  { label: "sslmode（PG：disable/allow/prefer/require/verify-ca/verify-full）", value: "sslmode" },
  { label: "sslfactory（PG：org.postgresql.ssl.NonValidatingFactory）", value: "sslfactory" },
  { label: "sslrootcert（PG：CA 证书路径）", value: "sslrootcert" },
  { label: "sslcert（PG：客户端证书）", value: "sslcert" },
  { label: "sslkey（PG：客户端私钥）", value: "sslkey" },
  { label: "sslpassword（PG：私钥口令）", value: "sslpassword" },
  { label: "targetServerType（primary/any）", value: "targetServerType" },
  { label: "loadBalanceHosts（多主机轮询）", value: "loadBalanceHosts" },
  { label: "hostRecheckSeconds（主机存活复查间隔）", value: "hostRecheckSeconds" },
  { label: "connect_timeout（PG 连接超时，秒）", value: "connect_timeout" },
  { label: "options（PG 启动选项）", value: "options" },
  { label: "ApplicationName（PG 侧应用名）", value: "pgAppName" },
  { label: "loggerLevel（驱动日志级别）", value: "loggerLevel" },
  { label: "assumeMinServerVersion（假设的最低服务端版本）", value: "assumeMinServerVersion" },
  { label: "reWriteBatchedInserts（批量插入重写）", value: "reWriteBatchedInserts" },
  { label: "preferQueryMode（simple/extended）", value: "preferQueryMode" },
  { label: "stringtype（string 映射类型）", value: "stringtype" },
  { label: "DateStyle（日期字面量风格）", value: "DateStyle" },
  { label: "TimeZone（会话时区）", value: "TimeZone" },

  // ---- Oracle ----
  { label: "oracle.jdbc.ReadTimeout（Oracle 读超时，毫秒）", value: "oracle.jdbc.ReadTimeout" },
  { label: "oracle.net.CONNECT_TIMEOUT（Oracle 连接超时，毫秒）", value: "oracle.net.CONNECT_TIMEOUT" },
  { label: "oracle.jdbc.defaultNChar（默认 NCHAR）", value: "oracle.jdbc.defaultNChar" },
  { label: "oracle.jdbc.convertNCHARsToNvarchar（NCHAR 转换）", value: "oracle.jdbc.convertNCHARsToNvarchar" },
  { label: "oracle.jdbc.translationVariant（字符集变体）", value: "oracle.jdbc.translationVariant" },
  { label: "oracle.net.encryption_client（Oracle 加密）", value: "oracle.net.encryption_client" },
  { label: "oracle.net.crypto_checksum_client（校验和）", value: "oracle.net.crypto_checksum_client" },
  { label: "oracle.jdbc.fanEnabled（TAF 故障转移）", value: "oracle.jdbc.fanEnabled" },
  { label: "oracle.jdbc.implicitStatementCacheSize（隐式语句缓存）", value: "oracle.jdbc.implicitStatementCacheSize" },

  // ---- SQL Server ----
  { label: "encrypt（SQL Server 加密）", value: "encrypt" },
  { label: "trustServerCertificate（信任服务端证书）", value: "trustServerCertificate" },
  { label: "instanceName（命名实例）", value: "instanceName" },
  { label: "databaseName（默认库）", value: "databaseName" },
  { label: "sendTimeAsDatetime（时间按 datetime 发送）", value: "sendTimeAsDatetime" },
  { label: "responseBuffering（响应缓冲）", value: "responseBuffering" },
  { label: "selectMethod（游标/直接）", value: "selectMethod" },
  { label: "failoverPartner（故障转移伙伴）", value: "failoverPartner" },

  // ---- DB2 ----
  { label: "currentSchema（DB2 当前 schema）", value: "currentSchemaDB2" },
  { label: "retrieveMessagesFromServerOnGetMessage（DB2 取服务端消息）", value: "retrieveMessagesFromServerOnGetMessage" },
  { label: "progressiveStreaming（DB2 渐进流式）", value: "progressiveStreaming" },
  { label: "sslConnection（DB2 SSL）", value: "sslConnection" },

  // ---- H2 / 文件库 ----
  { label: "MODE（H2 兼容模式，如 MySQL/PostgreSQL）", value: "MODE" },
  { label: "DB_CLOSE_DELAY（H2 常开库，-1）", value: "DB_CLOSE_DELAY" },
  { label: "AUTO_SERVER（H2 多进程共享）", value: "AUTO_SERVER" },
  { label: "DATABASE_TO_UPPER（H2 标识符大小写）", value: "DATABASE_TO_UPPER" },
  { label: "CASE_INSENSITIVE_IDENTIFIERS（H2 不敏感标识）", value: "CASE_INSENSITIVE_IDENTIFIERS" },
  { label: "NON_KEYWORDS（H2 非关键字）", value: "NON_KEYWORDS" },
  { label: "IFEXISTS（H2 建表前判存在）", value: "IFEXISTS" },
  { label: "ACCESS_MODE_DATA（H2 内存表模式）", value: "ACCESS_MODE_DATA" },

  // ---- SQLite ----
  { label: "journal_mode（SQLite：WAL/MEMORY）", value: "journal_mode" },
  { label: "synchronous（SQLite 同步级别）", value: "synchronous" },
  { label: "busy_timeout（SQLite 忙等毫秒）", value: "busy_timeout" },
  { label: "cache_size（SQLite 页缓存，KB）", value: "cache_size" },
  { label: "foreign_keys（SQLite 外键开关）", value: "foreign_keys" },
];

/** 下拉选项 = 预置项 + 当前行里未预置的自定义键（编辑整串 URL 时让旧参数可见可选） */
const extraParamOptions = computed(() => {
  const seen = new Set(COMMON_JDBC_PARAMS.map((p) => p.value));
  const extra = extraParams.value
    .filter((r) => r.key && !seen.has(r.key))
    .map((r) => ({ label: `${r.key}（当前）`, value: r.key }));
  return [...COMMON_JDBC_PARAMS, ...extra];
});

/** 追加一行额外参数 */
const addExtraParam = () => {
  extraParams.value.push({ key: "", value: "" });
};

/** 删除一行额外参数 */
const removeExtraParam = (index: number) => {
  extraParams.value.splice(index, 1);
};

/** 解析整串 JDBC URL 的 query 为编辑行（保持原始文本，不做百分号解码/编码，往返不丢字节） */
const parseJdbcExtraParams = (url: string): Array<{ key: string; value: string }> => {
  const qIndex = url.indexOf("?");
  if (qIndex < 0) return [];
  const rows: Array<{ key: string; value: string }> = [];
  for (const seg of url.slice(qIndex + 1).split("&")) {
    if (!seg) continue;
    const eq = seg.indexOf("=");
    const key = (eq >= 0 ? seg.slice(0, eq) : seg).trim();
    if (!key) continue;
    rows.push({ key, value: eq >= 0 ? seg.slice(eq + 1).trim() : "" });
  }
  return rows;
};

/** 后端三段式拼装用的默认参数（与 DatasourceServiceImpl.resolveJdbcUrl 同款，并入时不丢） */
const MYSQL_URL_DEFAULTS: Array<[string, string]> = [
  ["useUnicode", "true"],
  ["characterEncoding", "utf8"],
  ["serverTimezone", "Asia/Shanghai"],
];

/**
 * 保存前把额外参数并入 form.database（仅 jdbc 类型）。
 *
 * @returns 值非法时为 false，调用方应中止保存
 */
const applyJdbcExtraParams = (): boolean => {
  if (form.value.type !== "jdbc") return true;
  const rows = extraParams.value
    .map((r) => ({ key: (r.key ?? "").trim(), value: (r.value ?? "").trim() }))
    .filter((r) => r.key !== "");
  const blankKeyWithValue = extraParams.value.some(
    (r) => !(r.key ?? "").trim() && (r.value ?? "").trim() !== ""
  );
  if (blankKeyWithValue) {
    message.warning("有一行额外参数只填了值、没选参数名");
    return false;
  }
  const badValue = rows.find((r) => /[&#?\s]/.test(r.value));
  if (badValue) {
    message.warning(`参数 ${badValue.key} 的值里不能有空格或 & ? # 分隔符`);
    return false;
  }
  /* 参数名同样要拦分隔符：下拉开了 allow-create，用户能敲任意文本。
     key 里混进 & 会凭空多出一个参数、混进 = 会把 key 和值错位，
     而后端 resolveJdbcUrl 对整串 URL 是原样透传的（只做文件库路径白名单），
     不会替我们兜住 query 结构的破坏。 */
  const badKey = rows.find((r) => /[&#?=\s]/.test(r.key));
  if (badKey) {
    message.warning(`参数名「${badKey.key}」里不能有空格或 & ? # = 分隔符`);
    return false;
  }
  const db = (form.value.database ?? "").trim();
  if (rows.length === 0 && !db.toLowerCase().startsWith("jdbc:")) return true;
  const query = new Map<string, string>();
  let base: string;
  if (db.toLowerCase().startsWith("jdbc:")) {
    // 整串 URL：保留 URL 本体（host/port/库名以 URL 为准），query 完全由行决定
    const qIndex = db.indexOf("?");
    base = qIndex >= 0 ? db.slice(0, qIndex) : db;
  } else {
    // 三段式：与后端同模板拼 mysql 串，再叠加行（同名覆盖默认）
    const host = (form.value.host ?? "").trim();
    if (!host || !db) {
      message.warning("填额外参数时需要主机地址与库名（或直接把完整 JDBC URL 粘进库名）");
      return false;
    }
    const port = form.value.port ?? 3306;
    base = `jdbc:mysql://${host}:${port}/${db}`;
    for (const [k, v] of MYSQL_URL_DEFAULTS) query.set(k, v);
  }
  // 同名参数会被 Map 覆盖、只留最后一条，用户却看不出哪条被吞了 —— 先拦下来说清楚
  const seenKeys = new Set<string>();
  const dupKey = rows.find((r) => (seenKeys.has(r.key) ? true : (seenKeys.add(r.key), false)));
  if (dupKey) {
    message.warning(`参数「${dupKey.key}」重复填写了，只会保留最后一条`);
    return false;
  }
  for (const r of rows) query.set(r.key, r.value);
  const qs = [...query.entries()].map(([k, v]) => `${k}=${v}`).join("&");
  form.value.database = qs ? `${base}?${qs}` : base;
  return true;
};

// 测试连接
const testing = ref<number | null>(null);
let listTestRequestSeq = 0;
let listLoadRequestSeq = 0;
let datasourceViewDisposed = false;
/** 正在置顶/取消置顶的数据源 ID（切换按钮加载态） */
const tryingTop = ref<number | null>(null);

// 左栏筛选 / 右栏选中（纯前端交互状态）
/** 左栏与页头共享的搜索关键词 */
const keyword = ref("");
/** 左栏当前状态过滤键 */
const statusKey = ref<StatusFilterKey>("all");
/** 资源栏沿用主机资产的分栏交互，宽度与折叠偏好独立保存。 */
const railWidth = ref(readRailWidth("datasource.rail.width.v1", 268));
const railCollapsed = ref(localStorage.getItem("datasource.rail.collapsed") === "1");
const toggleRail = () => {
  railCollapsed.value = !railCollapsed.value;
  localStorage.setItem("datasource.rail.collapsed", railCollapsed.value ? "1" : "0");
};
const collapsedTypes = ref(new Set<string>());
const toggleTypeGroup = (type: string) => {
  const next = new Set(collapsedTypes.value);
  if (next.has(type)) next.delete(type);
  else next.add(type);
  collapsedTypes.value = next;
};
/** 右栏当前页签 */
const activeTab = ref("overview");
/** 工作区主视图：关系画布或所选连接的档案页签。 */
const activeWorkspaceTab = ref("relationships");
const workspaceTabs = ref<ReTabsItem[]>([
  { name: "relationships", label: "数据关系", icon: "Connection", closable: false },
]);
const openWorkspaceTab = (name: string) => {
  if (!workspaceTabs.value.some(tab => tab.name === name)) {
    workspaceTabs.value = [...workspaceTabs.value, {
      name: "details",
      label: "连接档案",
      icon: "Coin",
      closable: true,
    }];
  }
  activeWorkspaceTab.value = name;
};
const closeWorkspaceTab = (name: string) => {
  workspaceTabs.value = workspaceTabs.value.filter(tab => tab.name !== name);
  if (activeWorkspaceTab.value === name) {
    activeWorkspaceTab.value = workspaceTabs.value[0]?.name ?? "";
  }
};
/** 当前选中的数据源 ID；未选中时详情回落到列表第一条 */
const currentId = ref<number | null>(null);
watch(currentId, () => { ++listTestRequestSeq; }, { flush: "sync" });
/** 是否选中系统数据源（应用主库）；与「未显式选择」回落第一条台账不同 */
const systemSelected = ref(false);

/**
 * 从地址栏还原左栏选中项（列表加载完后执行一次）。
 *
 * <p>「本机数据源也要地址栏参数」：刷新后 URL 上的 datasourceId（密文，路由层已解成明文）
 * 定位回左栏选中行；URL 没带时保持既有行为（回落第一条）。</p>
 */
/** 本次实例是否已因「地址栏选中项」打开过连接档案（只在首次还原时打开一次） */
let detailsOpenedFromUrl = false;
const restoreSelectionFromUrl = () => {
  // 注意区分「地址栏没有 datasourceId」与「datasourceId=0」：
  // 0 是「应用主库（本机数据源）」的合法选中值，不能被当成没选。
  if (!("datasourceId" in route.query)) return;
  const fromUrl = Number(route.query.datasourceId);
  if (!Number.isFinite(fromUrl) || fromUrl < 0) return;
  // 选中态来自地址栏时连带把「连接档案」页签打开：宿主壳按 fullPath 重建页面组件，
  // 点选数据源会先改 URL、随后整页重挂载，不在这里打开的话用户点一次只能看到关系画布，
  // 得再点一次才进档案（刷新同理）。只在首次还原时打开，后续列表刷新不抢回页签。
  const openDetailsOnce = () => {
    if (detailsOpenedFromUrl) return;
    detailsOpenedFromUrl = true;
    openWorkspaceTab("details");
  };
  // 地址栏带 detailTab 时恢复到指定档案页签（overview/connection/metrics/logs 等）；
  // 未带时保持既有行为（停在概览），不猜测默认页签。
  const detailTab = String(route.query.detailTab ?? "").trim();
  if (fromUrl === 0) {
    systemSelected.value = true;
    currentId.value = null;
    openDetailsOnce();
    // 系统数据源同样有连接档案页签（无 SSH 隧道），切页签会改写 detailTab 并触发宿主重建，
    // 不在这里还原的话点一下「操作日志」就跳回概览。
    if (detailTab && detailTab !== "overview" && detailTab !== "tunnel") {
      activeTab.value = detailTab;
    }
    return;
  }
  const found = list.value.find(d => d.id === fromUrl);
  if (found) {
    systemSelected.value = isSystemSource(found);
    currentId.value = found.id ?? null;
    openDetailsOnce();
    if (detailTab && detailTab !== "overview") {
      activeTab.value = detailTab;
    }
  }
};
/** 概览趋势里的最新采样点，供趋势下方「其它信息」面板展示服务器指标 */
const latestMetric = ref<DatasourceMetricPoint | null>(null);

/**
 * 数据源类型图标和语义色（统一走 koi 变量）。
 *
 * <p>{@code mark} 是类型面板/卡片上用的品牌缩写徽标（如数据库「MY / PG / RE」），
 * 代替原先全类型同一个 Coin 图标的做法 —— 用户按类型找数据源时，
 * 一眼能识别是什么中间件，而不是靠文字再读一遍。徽标是纯色圆形 + 缩写，
 * 内联渲染、零外部资源依赖，颜色仍走 koi 令牌。</p>
 *
 * <p>{@code brand} 是该软件的真实 logo（simple-icons 的 24×24 单 path，MIT 许可，
 * 内联零外部依赖）。有品牌图的类型（Redis / Kafka / Nginx / Neo4j 等）在左栏列表
 * 与详情头渲染品牌 logo；通用 JDBC 与未收录品牌（如 Nacos / ZooKeeper）保持
 * {@code mark} 缩写徽标兜底。</p>
 */
const TYPE_META: Record<
  string,
  { icon: string; mark: string; color: string; label: string; brand?: string }
> = {
  jdbc: { icon: "Coin", mark: "DB", color: "var(--metric-cpu, var(--el-color-primary))", label: "JDBC 数据库" },
  redis: { icon: "Coin", mark: "RE", color: "var(--metric-redis, var(--el-color-danger))", label: "Redis", brand: "M22.71 13.145c-1.66 2.092-3.452 4.483-7.038 4.483-3.203 0-4.397-2.825-4.48-5.12.701 1.484 2.073 2.685 4.214 2.63 4.117-.133 6.94-3.852 6.94-7.239 0-4.05-3.022-6.972-8.268-6.972-3.752 0-8.4 1.428-11.455 3.685C2.59 6.937 3.885 9.958 4.35 9.626c2.648-1.904 4.748-3.13 6.784-3.744C8.12 9.244.886 17.05 0 18.425c.1 1.261 1.66 4.648 2.424 4.648.232 0 .431-.133.664-.365a100.49 100.49 0 0 0 5.54-6.765c.222 3.104 1.748 6.898 6.014 6.898 3.819 0 7.604-2.756 9.33-8.965.2-.764-.73-1.361-1.261-.73zm-4.349-5.013c0 1.959-1.926 2.922-3.685 2.922-.941 0-1.664-.247-2.235-.568 1.051-1.592 2.092-3.225 3.21-4.973 1.972.334 2.71 1.43 2.71 2.619z" },
  influxdb: { icon: "Coin", mark: "IN", color: "var(--el-color-success)", label: "InfluxDB", brand: "M23.778 14.482l-2.287-9.959c-.13-.545-.624-1.09-1.169-1.248L9.87.051C9.74 0 9.584 0 9.426 0c-.443 0-.909.18-1.222.443L.716 7.412C.3 7.776.092 8.504.222 9.024l2.445 10.662c.13.545.624 1.092 1.169 1.248l9.775 3.015c.13.051.285.051.443.051.443 0 .91-.18 1.223-.443l8.007-7.435c.418-.39.624-1.092.494-1.64zM10.962 2.417l7.175 2.21c.285.08.285.21 0 .286l-3.77.858c-.285.08-.674-.05-.883-.26l-2.626-2.834c-.235-.232-.184-.336.104-.26zm4.47 12.872c.079.286-.105.444-.39.365l-7.748-2.392c-.285-.079-.338-.313-.13-.52l5.93-5.514c.209-.209.443-.13.52.156zM2.667 8.267l6.293-5.85c.21-.209.545-.18.754.025L12.86 5.85c.209.21.18.545-.026.754l-6.293 5.85c-.21.21-.545.181-.754-.025L2.64 9.024a.536.536 0 01.026-.757zm1.536 9.284L2.54 10.244c-.08-.285.05-.34.234-.13L5.4 12.949c.209.209.285.624.209.909L4.462 17.55c-.079.285-.208.285-.26 0zm9.202 4.264l-8.217-2.522a.547.547 0 01-.364-.675l1.378-4.421a.547.547 0 01.675-.365l8.216 2.522c.285.079.443.39.364.675L14.08 21.45a.553.553 0 01-.674.365zm7.279-5.98L15.2 20.93c-.209.209-.31.13-.234-.155l1.144-3.694c.079-.285.39-.573.674-.624l3.77-.858c.288-.076.339.054.13.234zm.598-1.09l-4.523 1.039a.534.534 0 01-.65-.39l-1.922-8.372a.534.534 0 01.39-.65L19.1 5.335a.534.534 0 01.649.39l1.923 8.371c.079.31-.102.596-.39.65Z" },
  neo4j: { icon: "Coin", mark: "N4", color: "var(--metric-mem, var(--el-color-primary))", label: "Neo4j 图数据库", brand: "M9.629 13.227c-.593 0-1.139.2-1.58.533l-2.892-1.976a2.61 2.61 0 0 0 .101-.711 2.633 2.633 0 0 0-2.629-2.629A2.632 2.632 0 0 0 0 11.073a2.632 2.632 0 0 0 2.629 2.629c.593 0 1.139-.2 1.579-.533L7.1 15.145c-.063.226-.1.465-.1.711 0 .247.037.484.1.711l-2.892 1.976a2.608 2.608 0 0 0-1.579-.533A2.632 2.632 0 0 0 0 20.639a2.632 2.632 0 0 0 2.629 2.629 2.632 2.632 0 0 0 2.629-2.629c0-.247-.037-.485-.101-.711l2.892-1.976c.441.333.987.533 1.58.533a2.633 2.633 0 0 0 2.629-2.629c0-1.45-1.18-2.629-2.629-2.629ZM16.112.732c-4.72 0-7.888 2.748-7.888 8.082v3.802a3.525 3.525 0 0 1 3.071.008v-3.81c0-3.459 1.907-5.237 4.817-5.237s4.817 1.778 4.817 5.237v8.309H24V8.814C24 3.448 20.832.732 16.112.732Z" },
  nacos: { icon: "Coin", mark: "NA", color: "var(--metric-disk, var(--el-color-warning))", label: "Nacos 配置中心" },
  zookeeper: { icon: "Coin", mark: "ZK", color: "var(--el-color-warning)", label: "ZooKeeper" },
  kafka: { icon: "Coin", mark: "KA", color: "#333333", label: "Kafka", brand: "M9.71 2.136a1.43 1.43 0 0 0-2.047 0h-.007a1.48 1.48 0 0 0-.421 1.042c0 .41.161.777.422 1.039l.007.007c.257.264.616.426 1.019.426.404 0 .766-.162 1.027-.426l.003-.007c.261-.262.421-.629.421-1.039 0-.408-.159-.777-.421-1.042H9.71zM8.683 22.295c.404 0 .766-.167 1.027-.429l.003-.008c.261-.261.421-.631.421-1.036 0-.41-.159-.778-.421-1.044H9.71a1.42 1.42 0 0 0-1.027-.432 1.4 1.4 0 0 0-1.02.432h-.007c-.26.266-.422.634-.422 1.044 0 .406.161.775.422 1.036l.007.008c.258.262.617.429 1.02.429zm7.89-4.462c.359-.096.683-.33.882-.684l.027-.052a1.47 1.47 0 0 0 .114-1.067 1.454 1.454 0 0 0-.675-.896l-.021-.014a1.425 1.425 0 0 0-1.078-.132c-.36.091-.684.335-.881.686-.2.349-.241.75-.146 1.119.099.363.33.691.675.896h.002c.346.203.737.239 1.101.144zm-6.405-7.342a2.083 2.083 0 0 0-1.485-.627c-.58 0-1.103.242-1.482.627-.378.385-.612.916-.612 1.507s.233 1.124.612 1.514a2.08 2.08 0 0 0 2.967 0c.379-.39.612-.923.612-1.514s-.233-1.122-.612-1.507zm-.835-2.51c.843.141 1.6.552 2.178 1.144h.004c.092.093.182.196.265.299l1.446-.851a3.176 3.176 0 0 1-.047-1.808 3.149 3.149 0 0 1 1.456-1.926l.025-.016a3.062 3.062 0 0 1 2.345-.306c.77.21 1.465.721 1.898 1.482v.002c.431.757.518 1.626.313 2.408a3.145 3.145 0 0 1-1.456 1.928l-.198.118h-.02a3.095 3.095 0 0 1-2.154.201 3.127 3.127 0 0 1-1.514-.944l-1.444.848a4.162 4.162 0 0 1 0 2.879l1.444.846c.413-.47.939-.789 1.514-.944a3.041 3.041 0 0 1 2.371.319l.048.023v.002a3.17 3.17 0 0 1 1.408 1.906 3.215 3.215 0 0 1-.313 2.405l-.026.053-.003-.005a3.147 3.147 0 0 1-1.867 1.436 3.096 3.096 0 0 1-2.371-.318v-.006a3.156 3.156 0 0 1-1.456-1.927 3.175 3.175 0 0 1 .047-1.805l-1.446-.848a3.905 3.905 0 0 1-.265.294l-.004.005a3.938 3.938 0 0 1-2.178 1.138v1.699a3.09 3.09 0 0 1 1.56.862l.002.004c.565.572.914 1.368.914 2.243 0 .873-.35 1.664-.914 2.239l-.002.009a3.1 3.1 0 0 1-2.21.931 3.1 3.1 0 0 1-2.206-.93h-.002v-.009a3.186 3.186 0 0 1-.916-2.239c0-.875.35-1.672.916-2.243v-.004h.002a3.1 3.1 0 0 1 1.558-.862v-1.699a3.926 3.926 0 0 1-2.176-1.138l-.006-.005a4.098 4.098 0 0 1-1.173-2.874c0-1.122.452-2.136 1.173-2.872h.006a3.947 3.947 0 0 1 2.176-1.144V6.289a3.137 3.137 0 0 1-1.558-.864h-.002v-.004a3.192 3.192 0 0 1-.916-2.243c0-.871.35-1.669.916-2.243l.002-.002A3.084 3.084 0 0 1 8.683 0c.861 0 1.641.355 2.21.932v.002h.002c.565.574.914 1.372.914 2.243 0 .876-.35 1.667-.914 2.243l-.002.005a3.142 3.142 0 0 1-1.56.864v1.692zm8.121-1.129l-.012-.019a1.452 1.452 0 0 0-.87-.668 1.43 1.43 0 0 0-1.103.146h.002c-.347.2-.58.529-.677.896-.095.365-.054.768.146 1.119l.007.009c.2.347.519.579.874.673.357.103.755.059 1.098-.144l.019-.009a1.47 1.47 0 0 0 .657-.885 1.493 1.493 0 0 0-.141-1.118" },
  nginx: { icon: "Connection", mark: "NG", color: "var(--metric-net, var(--el-color-info))", label: "Nginx", brand: "M12 0L1.605 6v12L12 24l10.395-6V6L12 0zm6 16.59c0 .705-.646 1.29-1.529 1.29-.631 0-1.351-.255-1.801-.81l-6-7.141v6.66c0 .721-.57 1.29-1.274 1.29H7.32c-.721 0-1.29-.6-1.29-1.29V7.41c0-.705.63-1.29 1.5-1.29.646 0 1.38.255 1.83.81l5.97 7.141V7.41c0-.721.6-1.29 1.29-1.29h.075c.72 0 1.29.6 1.29 1.29v9.18H18z" },
  etcd: { icon: "Coin", mark: "ET", color: "var(--metric-net, var(--el-color-info))", label: "etcd 配置中心", brand: "M10.985 10.715A1.565 1.565 0 1 1 9.42 9.151a1.566 1.566 0 0 1 1.565 1.564zm2.023 0a1.565 1.565 0 1 0 1.565-1.564 1.564 1.564 0 0 0-1.565 1.564zm10.653 1.698a4.295 4.295 0 0 1-.346.013 4.517 4.517 0 0 1-1.986-.462 18.448 18.448 0 0 0 .267-3.515 18.184 18.184 0 0 0-2.274-2.695 4.519 4.519 0 0 1 1.603-1.717l.294-.182-.23-.26a11.977 11.977 0 0 0-4.182-3.05l-.319-.138-.08.336a4.506 4.506 0 0 1-1.135 2.058 18.19 18.19 0 0 0-3.277-1.35 18.126 18.126 0 0 0-3.272 1.348A4.495 4.495 0 0 1 7.594.745L7.512.408l-.317.139a12.091 12.091 0 0 0-4.182 3.05l-.23.259.294.182a4.512 4.512 0 0 1 1.599 1.708 18.322 18.322 0 0 0-2.27 2.685 18.435 18.435 0 0 0 .26 3.538 4.505 4.505 0 0 1-1.975.458 4.224 4.224 0 0 1-.346-.013L0 12.386l.032.344a11.904 11.904 0 0 0 1.609 4.924l.175.298.263-.223a4.502 4.502 0 0 1 2.132-.998 18.29 18.29 0 0 0 1.824 2.971 18.473 18.473 0 0 0 3.457.85 4.493 4.493 0 0 1-.287 2.36l-.132.319.338.075a12.048 12.048 0 0 0 2.59.286l2.59-.286.338-.075-.131-.32a4.487 4.487 0 0 1-.287-2.361 18.476 18.476 0 0 0 3.443-.848 18.208 18.208 0 0 0 1.826-2.974 4.51 4.51 0 0 1 2.143.999l.263.223.175-.296a11.877 11.877 0 0 0 1.607-4.924l.032-.343zm-7.958 4.209a13.981 13.981 0 0 1-7.416 0 14.189 14.189 0 0 1-2.256-7.013 14.118 14.118 0 0 1 2.687-2.558 14.333 14.333 0 0 1 3.279-1.784 14.377 14.377 0 0 1 3.27 1.779 14.226 14.226 0 0 1 2.7 2.576 14.293 14.293 0 0 1-.675 3.652 14.365 14.365 0 0 1-1.59 3.348z" },
  prometheus: { icon: "DataLine", mark: "PR", color: "#e6522c", label: "Prometheus", brand: "M12 0C5.373 0 0 5.372 0 12c0 6.627 5.373 12 12 12s12-5.373 12-12c0-6.628-5.373-12-12-12zm0 22.46c-1.885 0-3.414-1.26-3.414-2.814h6.828c0 1.553-1.528 2.813-3.414 2.813zm5.64-3.745H6.36v-2.046h11.28v2.046zm-.04-3.098H6.391c-.037-.043-.075-.086-.111-.13-1.155-1.401-1.427-2.133-1.69-2.879-.005-.025 1.4.287 2.395.511 0 0 .513.119 1.262.255-.72-.843-1.147-1.915-1.147-3.01 0-2.406 1.845-4.508 1.18-6.207.648.053 1.34 1.367 1.387 3.422.689-.951.977-2.69.977-3.755 0-1.103.727-2.385 1.454-2.429-.648 1.069.168 1.984.894 4.256.272.854.237 2.29.447 3.201.07-1.892.395-4.652 1.595-5.605-.529 1.2.079 2.702.494 3.424.671 1.164 1.078 2.047 1.078 3.716a4.642 4.642 0 01-1.11 2.996c.792-.149 1.34-.283 1.34-.283l2.573-.502s-.374 1.538-1.81 3.019z" },
  mongodb: { icon: "Coin", mark: "MO", color: "#4DB33D", label: "MongoDB", brand: "M17.193 9.555c-1.264-5.58-4.252-7.414-4.573-8.115-.28-.394-.53-.954-.735-1.44-.036.495-.055.685-.523 1.184-.723.566-4.438 3.682-4.74 10.02-.282 5.912 4.27 9.435 4.888 9.884l.07.05A73.49 73.49 0 0111.91 24h.481c.114-1.032.284-2.056.51-3.07.417-.296.604-.463.85-.693a11.342 11.342 0 003.639-8.464c.01-.814-.103-1.662-.197-2.218zm-5.336 8.195s0-8.291.275-8.29c.213 0 .49 10.695.49 10.695-.381-.045-.765-1.76-.765-2.405z" },
  elasticsearch: { icon: "Coin", mark: "ES", color: "#00bfb3", label: "Elasticsearch", brand: "M13.394 0C8.683 0 4.609 2.716 2.644 6.667h15.641a4.77 4.77 0 0 0 3.073-1.11c.446-.375.864-.785 1.247-1.243l.001-.002A11.974 11.974 0 0 0 13.394 0zM1.804 8.889a12.009 12.009 0 0 0 0 6.222h14.7a3.111 3.111 0 1 0 0-6.222zm.84 8.444C4.61 21.283 8.684 24 13.395 24c3.701 0 7.011-1.677 9.212-4.312l-.001-.002a9.958 9.958 0 0 0-1.247-1.243 4.77 4.77 0 0 0-3.073-1.11z" },
  // SkyWalking APM：宿主内置（引擎与 Spring 适配都在产物里，不需要上传客户端 jar），
  // 也不走 MiddlewareClientProvider 那条中间件 SPI，所以不做品牌 logo，用 SW 缩写徽标兜底。
  skywalking: { icon: "DataLine", mark: "SW", color: "#38bdf8", label: "SkyWalking APM" },
  // ClickHouse 与 DuckDB 都走 JDBC，管理台复用 /db-manager（打开表/设计表/查询同一套），
  // 所以这里只需补类型标识与配色；未收录品牌图时用 mark 缩写徽标兜底（同 nacos/zookeeper）。
  clickhouse: { icon: "Coin", mark: "CH", color: "#ffcc01", label: "ClickHouse" },
  duckdb: { icon: "Coin", mark: "DU", color: "#f0c808", label: "DuckDB 文件库" },
  file: { icon: "Coin", mark: "FL", color: "var(--el-color-primary)", label: "文件表" },
  // Calcite 合并数据源（跨库联合查询）：由「合并」动作独占创建，不进入新增表单的
  // 类型面板（后端 DS_TYPES 也不含它）。这里只提供列表/详情的徽标与配色。
  calcite: { icon: "Coin", mark: "CC", color: "var(--el-color-info)", label: "跨库合并" },
  // 系统数据源：应用主库（app）不是台账类型，这里只为左栏/详情提供统一的图标与标签
  app: { icon: "Coin", mark: "主", color: "var(--el-color-primary)", label: "应用主库" },
};

/** 类型有没有真实品牌 logo（无则用 mark 缩写徽标兜底） */
const typeBrand = (type: string): string | undefined => TYPE_META[type]?.brand;

const typeMeta = (type: string) =>
  TYPE_META[type] || { icon: "Coin", mark: "?", color: "var(--el-text-color-placeholder)", label: type };

/** InfluxDB 新增/编辑表单里的版本选项；v2 与 v3 查询语法不通用 */
const INFLUX_VERSION_OPTIONS = [
  { label: "2.x（Flux / Bucket / Organization）", value: "2" },
  { label: "3.x（SQL / InfluxQL / Database）", value: "3" },
];

/** InfluxDB 版本短标签，用于卡片/详情头 */
const influxVersionShort = (version?: string | null): string =>
  version === "2" ? "v2" : version === "3" ? "v3" : "";

/** InfluxDB 版本完整标签，用于连接配置详情 */
const influxVersionLabel = (version?: string | null): string =>
  version === "2"
    ? "2.x（Flux / Bucket）"
    : version === "3"
      ? "3.x（SQL / InfluxQL / Database）"
      : version || "未设置";

/**
 * 台账 version 字段的展示文案（右栏「版本」行与「连接配置」页签共用）。
 *
 * <p>同一列承担两种语义，按类型分开读：</p>
 * <ul>
 *   <li>influxdb：用户选的大版本 {@code 2}/{@code 3}，决定走 Flux 还是 InfluxQL，
 *       用 {@link influxVersionLabel} 译成人话；</li>
 *   <li>其余类型：最近一次「立即检测」探测到的服务端版本
 *       （{@code MySQL 8.4.13} / {@code ClickHouse 24.8.14.39} / {@code DuckDB v1.5.6}）。</li>
 * </ul>
 *
 * <p>⚠ 这里曾经读的是前端会话级 ref（{@code detectedVersion}）：切换数据源时不重置，
 * 于是「检测过 ClickHouse 之后点任何别的源，版本行都显示 ClickHouse 的版本」。
 * 版本已落台账，每条记录各存各的，刷新页面也不丢。</p>
 *
 * @param item 数据源台账条目
 * @returns 展示文案；无版本时为「—」
 */
const versionLabel = (item: DataSourceInfo): string => {
  if (item.type === "influxdb") {
    return influxVersionLabel(item.version);
  }
  return item.version?.trim() ? item.version.trim() : "—";
};

/** 数据源类型徽标：InfluxDB 额外显示 v2/v3，避免新增后分不清查询语法 */
const sourceTypeChip = (item: DataSourceInfo): string => {
  if (isSystemSource(item)) {
    return "系统";
  }
  if (isCalciteSource(item)) {
    return "跨库合并";
  }
  const base = item.type.toUpperCase();
  const ver = item.type === "influxdb" ? influxVersionShort(item.version) : "";
  return ver ? `${base} · ${ver}` : base;
};

/** 新增/编辑弹窗左侧类型搜索关键词 */
const typeKeyword = ref("");

/**
 * 左侧类型面板：按关键词过滤（匹配类型键或中文标签）。
 *
 * <p>搜索框为空时原样返回全部类型，保持与历史下拉一致的完整清单。</p>
 */
const filteredTypes = computed(() => {
  const kw = typeKeyword.value.trim().toLowerCase();
  if (!kw) {
    return types.value;
  }
  return types.value.filter((t) => {
    const meta = typeMeta(t);
    return t.toLowerCase().includes(kw) || meta.label.toLowerCase().includes(kw);
  });
});

/**
 * 各类型的一句话连接说明（右侧表单头部展示）。
 *
 * @param type 数据源类型键
 * @return 说明文案
 */
const typeDesc = (type: string): string => {
  const desc: Record<string, string> = {
    jdbc: "通过 JDBC 驱动连接关系型数据库（MySQL / PostgreSQL / Oracle / SQL Server / H2 / SQLite 等）",
    redis: "连接 Redis 缓存服务，用于键值读写与监控",
    influxdb: "连接 InfluxDB 时序数据库，新增时选择 v2 或 v3：v2 用 Flux/Bucket，v3 用 SQL/InfluxQL/Database，语法不通用",
    neo4j: "连接 Neo4j 图数据库（HTTP 接口），用于图查询",
    nacos: "连接 Nacos 配置中心，用于配置与服务发现",
    zookeeper: "连接 ZooKeeper 协调服务，用于节点与配置管理",
    kafka: "连接 Kafka 消息队列（Bootstrap 地址），用于 Topic/Partition 与只读查询",
    nginx: "连接 Nginx 服务器，可查看状态并控制进程启停",
    etcd: "连接 etcd 配置中心，用于键值存储",
    prometheus: "连接 Prometheus 监控服务，用于指标查询",
    mongodb: "连接 MongoDB 文档数据库，用于集合查询与文档查看",
    elasticsearch: "连接 Elasticsearch 集群（HTTP 接口），用于索引/字段浏览与只读查询",
    skywalking: "连接 SkyWalking OAP（HTTP 默认 12800，填 OAP 地址），用于服务、链路与告警观测",
    clickhouse: "连接 ClickHouse 列式分析库（HTTP 8123），打开表/设计表/查询复用数据库管理台",
    duckdb: "连接 DuckDB 单文件库（填磁盘路径），可直查 Parquet/CSV；没有主机与端口",
    file: "连接本地表格文件（CSV / JSON / TSV / XLSX 等填磁盘路径，文件名即表名）；没有主机与端口，只读查询",
  };
  return desc[type] ?? "填写连接信息以接入该类型的数据源";
};

/**
 * 左侧类型面板点选：切换类型并同步默认端口。
 *
 * <p>与历史下拉 @change 口径一致：新建时重置默认端口，编辑时保留原端口。</p>
 *
 * @param t 目标类型键
 */
const selectType = (t: string) => {
  if (form.value.type === t) {
    return;
  }
  form.value.type = t;
  onTypeChange(t);
};

/** 弹窗内「测试连接」：仅编辑态（已有 id）可用，新建态需先保存 */
const dialogTesting = ref(false);
const dialogTestResult = ref<DataSourceTestResult | null>(null);
const dialogFormDirty = computed(() => {
  const saved = editing.value;
  if (!saved) return false;
  const current = { ...form.value, sharedCollect: form.value.sharedCollect === 1 ? 1 : 0, cdcSupported: form.value.cdcSupported === 1 ? 1 : 0 };
  const original = { ...saved, sharedCollect: saved.sharedCollect === 1 ? 1 : 0, cdcSupported: saved.cdcSupported === 1 ? 1 : 0 };
  const keys = new Set([...Object.keys(current), ...Object.keys(original)]);
  if ([...keys].some(key => JSON.stringify(current[key as keyof typeof current]) !== JSON.stringify(original[key as keyof typeof original]))) {
    return true;
  }
  const savedParams = saved.type === "jdbc" ? parseJdbcExtraParams(saved.database ?? "") : [];
  return JSON.stringify(extraParams.value) !== JSON.stringify(savedParams);
});
let dialogTestRequestSeq = 0;
onBeforeUnmount(() => {
  datasourceViewDisposed = true;
  ++listTestRequestSeq;
  ++listLoadRequestSeq;
  ++dialogTestRequestSeq;
});
watch(() => JSON.stringify([dialogVisible.value, editing.value?.id, form.value, extraParams.value]), () => {
  ++dialogTestRequestSeq;
  dialogTestResult.value = null;
}, { flush: "sync" });
/** 弹窗内「高级设置」折叠态（备注等可选字段） */
const advancedOpen = ref(false);

/**
 * 弹窗内测试连接。
 *
 * <p>后端连通性测试按已落库的 id 进行（{@code testDataSource(id)}），
 * 新建态还没有 id，故先提示保存；编辑态有未保存修改时也不可测试旧配置。</p>
 */
const testInDialog = async () => {
  if (dialogTesting.value || testing.value !== null || batchTesting.value || datasourceViewDisposed) return;
  const id = editing.value?.id;
  if (id == null) {
    message.info("请先保存数据源，再测试连接");
    return;
  }
  if (dialogFormDirty.value) {
    message.info("当前连接配置有未保存的修改，请先保存再测试");
    return;
  }
  const seq = ++dialogTestRequestSeq;
  dialogTesting.value = true;
  dialogTestResult.value = null;
  try {
    const result = await testDataSource(id);
    if (seq !== dialogTestRequestSeq) return;
    dialogTestResult.value = result;
    if (result?.success) {
      message.success(result.message || "连接成功");
    } else {
      const raw = result?.message || "连接失败";
      const classified = classifyTestFailure(raw);
      message.error(`${classified.title}：${raw}。${classified.hint}`);
    }
    // 后端在测试时回写连接延迟，重新拉一次让其它视图同步最新值
    if (seq === dialogTestRequestSeq) await load();
  } catch (e) {
    if (seq === dialogTestRequestSeq) {
      const raw = String((e as Error)?.message ?? e);
      const classified = classifyTestFailure(raw);
      message.error(`${classified.title}：${classified.hint}`);
    }
  } finally {
    dialogTesting.value = false;
  }
};

/** 加载数据源列表 */
/** @param options.silent 静默刷新：不置 loading（删除后不闪整表遮罩） */
const load = async (options?: { silent?: boolean }) => {
  if (datasourceViewDisposed) return;
  const silent = options?.silent === true;
  const seq = ++listLoadRequestSeq;
  if (!silent) loading.value = true;
  try {
    const [data, typeList] = await Promise.all([fetchDataSources(), fetchDataSourceTypes()]);
    if (seq !== listLoadRequestSeq || datasourceViewDisposed) return;
    // 系统数据源（应用主库 app）不是台账行，不并入列表参与过滤/计数/批量，
    // 由左栏模板在列表区上方固定渲染一条只读伪条目（见 SYSTEM_DATASOURCE）。
    list.value = data ?? [];
    types.value = typeList ?? ["jdbc", "redis", "influxdb", "neo4j", "nacos", "zookeeper", "kafka", "elasticsearch"];
    syncSelection(list.value);
    restoreSelectionFromUrl();
    relationshipListReady.value = true;
    listLoadError.value = "";
  } catch (e) {
    if (seq === listLoadRequestSeq && !datasourceViewDisposed) {
      const err = e as { message?: string; msg?: string; code?: string; status?: number; response?: { status?: number; data?: { msg?: string; message?: string } } };
      const status = err?.status ?? err?.response?.status;
      const bodyMsg = err?.response?.data?.msg ?? err?.response?.data?.message;
      const rawMsg = bodyMsg || err?.msg || err?.message || "";
      const msg = /^[A-Za-z]*Error$/.test(rawMsg.trim()) ? "" : rawMsg.trim();
      listLoadError.value = msg
        ? (status && !msg.includes(String(status)) ? `${msg}（HTTP ${status}）` : msg)
        : status === 502 || status === 503 || status === 504
          ? `服务暂时不可用（HTTP ${status}），请确认对应后端服务已启动`
          : status
            ? `请求失败（HTTP ${status}）`
            : err?.code === "ERR_NETWORK"
              ? "网络连接失败，请确认对应后端服务已启动"
              : err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || err?.code === "ERR_TIMEOUT"
                ? "请求超时，请稍后重试"
                : "数据源列表加载失败，请稍后重试";
    }
  } finally {
    if (!silent && seq === listLoadRequestSeq && !datasourceViewDisposed) loading.value = false;
  }
};

/** 打开新增弹窗 */
const openCreate = () => {
  editing.value = null;
  createMode.value = "custom";
  // controlMode/controlTarget 显式给空串而不是不写：
  // 不写的话字段在 form 里缺失，编辑弹窗里的选择器拿不到当前值
  form.value = {
    type: "jdbc",
    name: "",
    host: "127.0.0.1",
    port: 3306,
    username: "",
    password: "",
    database: "",
    remark: "",
    version: "",
    controlMode: "",
    controlTarget: "",
    // 新增默认不共享：要不要开放给采集平台由用户显式打开
    sharedCollect: 0,
    // 新增默认未开启 CDC：让不让读变更日志由数据源负责人显式勾选
    cdcSupported: 0
  };
  extraParams.value = [];
  advancedOpen.value = false;
  dialogTestResult.value = null;
  // 驱动 jar 列表按需加载：等驱动区下拉首次展开时才请求（失败静默置空），
  // 避免新增弹窗一打开就因后端 jar 台账未就绪而弹错 / 白打一个请求。
  void loadInstalledMiddlewareTypes();
  dialogVisible.value = true;
};

/** 打开编辑弹窗 */
const openEdit = (item: DataSourceInfo) => {
  // 系统数据源没有台账记录，配置由平台统一维护（右键/头部菜单已过滤，这里兜底）
  if (isSystemSource(item)) {
    message.info("应用主库为平台内置数据源，不支持编辑");
    return;
  }
  // Calcite 合并记录由「跨库合并」动作独占创建，成员装配语义在 JSON 里；
  // 直接编辑会退回普通台账字段，把联邦连接改成不存在的主机/库名。
  if (isCalciteSource(item)) {
    message.info("合并数据源由跨库合并动作独占创建，不支持编辑；调整成员后打开管理台重开即生效");
    return;
  }
  editing.value = item;
  // sharedCollect 归一为 0/1：老数据没有该字段（undefined），开关需要确定的开/关值
  form.value = {
    ...item,
    sharedCollect: item.sharedCollect === 1 ? 1 : 0,
    cdcSupported: item.cdcSupported === 1 ? 1 : 0
  };
  // 整串 URL 形态的数据源：把已有 query 参数回显成可编辑行
  const dbText = typeof item.database === "string" ? item.database.trim() : "";
  extraParams.value = item.type === "jdbc" && dbText.toLowerCase().startsWith("jdbc:")
    ? parseJdbcExtraParams(dbText)
    : [];
  // 编辑既有数据源时也要能选 jar：老数据源没有这个字段，
  // 但用户可能正想给它换一个上传的驱动。仅编辑时预载（下拉首选驱动 jar 时需要回显），
  // 新增弹窗走「下拉首次展开才加载」的按需路径（失败静默，不弹错）。
  if (item.driverJarId != null) void loadDriverJars();
  void loadInstalledMiddlewareTypes();
  // 已经开启「共享给采集平台 / 支持 CDC 变更捕获」的源，编辑时自动展开高级设置：
  // 这两个开关和它们旁边的 CDC 探测入口都在折叠区里，否则用户改完还得自己找入口。
  advancedOpen.value = item.sharedCollect === 1 || item.cdcSupported === 1;
  dialogTestResult.value = null;
  dialogVisible.value = true;
};

/**
 * 跨库合并弹窗状态。
 *
 * <p>合并不是普通新增：成员配置落在合并记录的 JSON 里，由 Calcite 每次装配
 * 成联邦 schema。入口单独放按钮，不走新增表单——后端 DS_TYPES 不含 calcite，
 * 放进类型面板会让用户以为它是可直连的数据库。</p>
 */
const mergeDialogVisible = ref(false);
const mergeName = ref("");
const mergeMemberIds = ref<number[]>([]);
const mergeSaving = ref(false);

/** 可合并成员：JDBC 家族、且不是 calcite 本身（后端同样按 isJdbcFamily 校验） */
const mergeCandidates = computed<DataSourceInfo[]>(() =>
  list.value.filter(
    (item) => !isSystemSource(item) && !isCalciteSource(item) && JDBC_FAMILY_TYPES.has(item.type),
  ),
);

/** 打开跨库合并弹窗 */
const openMergeDialog = () => {
  mergeName.value = "";
  mergeMemberIds.value = [];
  // 首次进入列表还没拉回时先补一次，候选以最新台账为准
  if (!list.value.length) void load();
  mergeDialogVisible.value = true;
};

/** 勾选/取消勾选合并成员 */
const toggleMergeMember = (id: number | undefined): void => {
  if (id == null) return;
  mergeMemberIds.value = mergeMemberIds.value.includes(id)
    ? mergeMemberIds.value.filter((x) => x !== id)
    : [...mergeMemberIds.value, id];
};

/** 提交合并数据源，成功后刷新列表并定位到新记录 */
const submitMerge = async () => {
  if (!mergeName.value.trim()) {
    message.warning("请输入合并数据源名称");
    return;
  }
  if (!mergeMemberIds.value.length) {
    message.warning("请至少选择一个成员数据源");
    return;
  }
  mergeSaving.value = true;
  try {
    const created = await mergeDataSource(mergeName.value.trim(), mergeMemberIds.value);
    message.success(`已创建合并数据源「${created.name}」`);
    mergeDialogVisible.value = false;
    await load();
    if (created.id != null) {
      systemSelected.value = false;
      currentId.value = created.id;
      openWorkspaceTab("details");
    }
  } catch (e) {
    message.error(`创建合并数据源失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    mergeSaving.value = false;
  }
};

/** 保存 */
const save = async () => {
  // 系统数据源模式只说明影响查询、不落库；即使 footer 误触发也绝不提交台账
  if (!editing.value && createMode.value === "system") {
    message.info("系统数据源由平台内置，无需保存");
    return;
  }
  if (!form.value.name?.trim()) {
    message.warning("请输入数据源名称");
    return;
  }
  if (!form.value.type) {
    message.warning("请选择数据源类型");
    return;
  }
  if (form.value.type === "influxdb" && !editing.value && !form.value.version) {
    message.warning("请选择 InfluxDB 版本（2.x Flux / 3.x SQL）");
    return;
  }
  // DuckDB 没有主机/端口，库「名」就是磁盘路径：空着提交只会得到后端一句
  // 「必须填写库文件路径」，不如在前端当场说清
  if (form.value.type === "duckdb" && !form.value.database?.trim()) {
    message.warning("请填写 DuckDB 库文件路径（如 /data/warehouse.db 或 :memory:）");
    return;
  }
  if (form.value.type === "file" && !form.value.database?.trim()) {
    message.warning("请填写表格文件路径（如 /data/users.csv），文件名即表名");
    return;
  }
  if (!applyJdbcExtraParams()) return;
  saving.value = true;
  try {
    if (editing.value) {
      // id 声明为可选（新建时无 id），但更新必须落到某条既有记录
      if (editing.value.id == null) {
        message.warning("数据源缺少 ID，无法更新");
        return;
      }
      await updateDataSource(editing.value.id, form.value);
      // 台账开关可能刚被改过：丢掉该行旧的探测结论，避免列表徽标继续给出过期结论
      forgetCdcProbe(editing.value.id);
      message.success("更新成功");
    } else {
      await createDataSource(form.value);
      message.success("创建成功");
    }
    dialogVisible.value = false;
    await load();
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    saving.value = false;
  }
};

/** 删除 */
const remove = async (item: DataSourceInfo) => {
  try {
    await message.confirm(`确定删除数据源 "${item.name}" 吗？`, "删除确认");
  } catch {
    return;
  }
  try {
    if (item.id == null) {
      message.warning("数据源缺少 ID，无法删除");
      return;
    }
    await deleteDataSource(item.id);
    message.success("删除成功");
    // 静默更新：先摘掉该行再回查，不闪整表 loading
    list.value = list.value.filter((r) => r.id !== item.id);
    syncSelection(list.value);
    await load({ silent: true });
  } catch (e) {
    message.error(`删除失败: ${String((e as Error)?.message ?? e)}`);
  }
};

// ------------------------------ 左栏批量操作 ------------------------------
// 参考设备管理（DeviceView）的批量交互：勾选多条后浮出批量条，
// 批量置顶 / 批量删除 / 批量测试逐条调用既有单条接口（后端无批量端点），
// 全部结果用 Promise.allSettled 收敛，失败只提示条数不中断。

/** 左栏勾选的数据源 ID 集合（空集合 = 未进入批量模式） */
const selectionIds = ref<Set<number>>(new Set());

/** 是否处于批量操作模式：由右键菜单「批量选择 / 完成批量选择」进入/退出，
    未进入时卡片不显示勾选框 */
const batchMode = ref(false);

/** 切换批量模式：进入时清空上一轮勾选；退出时一并清空，避免残留选中态 */
const toggleBatchMode = () => {
  selectionIds.value = new Set();
  batchMode.value = !batchMode.value;
};

/** 勾选状态：列表刷新后按 id 对齐新对象（选中项可能在刷新中被删除） */
const syncSelection = (rows: DataSourceInfo[]) => {
  const alive = new Set(rows.map((r) => r.id).filter((id): id is number => id != null));
  selectionIds.value = new Set([...selectionIds.value].filter((id) => alive.has(id)));
};

/** 单条切换勾选 */
const toggleSelection = (id: number | undefined) => {
  if (id == null) return;
  const next = new Set(selectionIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectionIds.value = next;
};

/** 全选 / 取消全选（只作用于当前过滤后的可见列表） */
const toggleSelectAll = () => {
  const visible = filteredList.value.map((r) => r.id).filter((id): id is number => id != null);
  if (visible.length && visible.every((id) => selectionIds.value.has(id))) {
    selectionIds.value = new Set();
  } else {
    selectionIds.value = new Set(visible);
  }
};

/** 清空勾选（点批量条以外区域 / 弹窗关闭后调用） */
const clearSelection = () => {
  selectionIds.value = new Set();
};

/** 当前过滤后的可见列表是否已全部勾选（批量条「全选本页/取消全选」文案） */
const allVisibleSelected = computed(() => {
  const visible = filteredList.value.map((r) => r.id).filter((id): id is number => id != null);
  return visible.length > 0 && visible.every((id) => selectionIds.value.has(id));
});

/** 批量置顶 / 取消置顶（逐条调用单条接口；置顶项在左栏/全量列表排最前） */
const batchToggleTop = async (top: boolean) => {
  const allTargets = [...selectionIds.value];
  // calcite 合并记录由合并动作独占，不能置顶；整批勾选时先跳过再调接口，
  // 不给后端制造一批必然失败的请求。
  const targets = allTargets.filter((id) => {
    const row = list.value.find((r) => r.id === id);
    return row != null && !isCalciteSource(row);
  });
  if (allTargets.length !== targets.length) {
    message.warning("合并数据源不支持置顶，已跳过");
  }
  if (!targets.length) return;
  const label = top ? "置顶" : "取消置顶";
  const results = await Promise.allSettled(targets.map((id) => toggleDataSourceTop(id, top)));
  const ok = results.filter((r) => r.status === "fulfilled").length;
  message.success(`已${label} ${ok} 个数据源`);
  clearSelection();
  await load();
};

/** 批量删除 */
const batchRemove = async () => {
  const targets = [...selectionIds.value];
  if (!targets.length) return;
  const names = list.value.filter((r) => targets.includes(r.id ?? -1)).map((r) => r.name);
  try {
    await message.confirm(
      `确认删除选中的 ${targets.length} 个数据源（${names.slice(0, 3).join("、")}${names.length > 3 ? " 等" : ""}）？该操作不可恢复。`,
      "批量删除",
      "删除",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  const results = await Promise.allSettled(targets.map((id) => deleteDataSource(id)));
  const ok = results.filter((r) => r.status === "fulfilled").length;
  message.success(`已删除 ${ok} 个数据源`);
  clearSelection();
  // 静默更新：把删除成功的行先摘掉再回查，避免整表 loading 遮罩
  const removedIds = new Set(targets.filter((_, i) => results[i]?.status === "fulfilled"));
  if (removedIds.size) list.value = list.value.filter((r) => r.id == null || !removedIds.has(r.id));
  await load({ silent: true });
};

/** 批量启用/停用进行中：防止重复提交 */
const batchTogglingStatus = ref(false);

/**
 * 批量启用/停用：后端无批量端点，与批量置顶/删除/测试同口径逐条调用单条更新接口，
 * Promise.allSettled 收敛；已在目标状态的条目直接跳过，不给后端制造空转请求。
 * 载荷与 openEdit 同形（整行展开只改 status），口令等字段按「留空即不修改」语义处理。
 */
const batchToggleStatus = async (enable: boolean) => {
  if (batchTogglingStatus.value) return;
  const targets = [...selectionIds.value]
    .map((id) => ({ id, row: list.value.find((r) => r.id === id) }))
    .filter(
      (t): t is { id: number; row: DataSourceInfo } =>
        t.row != null && (enable ? t.row.status === 0 : t.row.status !== 0),
    );
  if (!targets.length) {
    message.info(enable ? "选中项均已处于启用状态" : "选中项均已处于停用状态");
    return;
  }
  batchTogglingStatus.value = true;
  try {
    const label = enable ? "启用" : "停用";
    const results = await Promise.allSettled(
      targets.map((t) => updateDataSource(t.id, { ...t.row, status: enable ? 1 : 0 })),
    );
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const fail = results.length - ok;
    if (fail > 0) {
      message.warning(`已${label} ${ok} 个，失败 ${fail} 个`);
    } else {
      message.success(`已${label} ${ok} 个数据源`);
    }
    clearSelection();
    await load();
  } finally {
    batchTogglingStatus.value = false;
  }
};

/** 批量测试连接进行中：防止重复提交 */
const batchTesting = ref(false);

/**
 * 批量测试连接：后端无批量端点，与批量置顶/删除同口径逐条调用单条接口，
 * Promise.allSettled 收敛；结束后统一汇报连通/失败条数并刷新台账
 * （连接延迟、最近测试时间由后端在测试时回写，随 load() 回填左栏徽标）。
 */
const batchTest = async () => {
  const selection = selectionIds.value;
  const targets = [...selectionIds.value];
  if (!targets.length || batchTesting.value || testing.value !== null || dialogTesting.value || datasourceViewDisposed) return;
  batchTesting.value = true;
  try {
    const results = await Promise.allSettled(targets.map((id) => testDataSource(id)));
    if (datasourceViewDisposed) return;
    const ok = results.filter((r) => r.status === "fulfilled" && r.value?.success).length;
    const fail = results.length - ok;
    if (fail > 0) {
      message.warning(`连通 ${ok} 个，失败 ${fail} 个`);
    } else {
      message.success(`已连通 ${ok} 个数据源`);
    }
    if (selectionIds.value === selection) clearSelection();
    await load();
  } finally {
    batchTesting.value = false;
  }
};

/** 卡片「更多」命令分发（收敛次要操作：浏览表结构 / 编辑 / 删除） */
const runCardCommand = (cmd: string, item: DataSourceInfo) => {
  // 系统数据源只读：schema/edit/delete 对它一律不适用（右键菜单已只留管理项，
  // 这里兜住「更多」下拉与头部命令分发两条旁路）
  if (isSystemSource(item)) {
    if (cmd === "schema") {
      message.info("应用主库为平台内置只读数据源，不支持浏览表结构");
    } else if (cmd === "edit") {
      message.info("应用主库为平台内置数据源，不支持编辑");
    } else if (cmd === "delete") {
      message.info("应用主库为平台内置数据源，不支持删除");
    }
    return;
  }
  if (isCalciteSource(item)) {
    if (cmd === "schema") {
      message.info("合并数据源不支持浏览单一表结构，请打开管理台查看联合 schema");
    } else if (cmd === "edit") {
      message.info("合并数据源由跨库合并动作独占创建，不支持编辑");
    }
    // delete 保留：合并记录同样允许删除
  }
  if (cmd === "schema") {
    void openSchema(item);
    return;
  }
  if (cmd === "edit") {
    openEdit(item);
    return;
  }
  if (cmd === "delete") {
    void remove(item);
  }
};

// ------------------------------ 左栏右键菜单 ------------------------------
/** 左栏项右侧状态点：口径与上面状态过滤完全一致（../datasourceStatus 纯函数） */
const datasourceStatusKeyOf = (item: DataSourceInfo): Exclude<DataSourceStatusKey, "all"> =>
  isAbnormal(item) ? "abnormal" : isEnabled(item) ? "online" : "offline";

const STATUS_TEXT: Record<string, string> = { online: "在线", abnormal: "异常", offline: "离线" };
const datasourceStatusTextOf = (item: DataSourceInfo): string => STATUS_TEXT[datasourceStatusKeyOf(item)] ?? "-";

/** 右键菜单挂的目标项：菜单项闭包都基于它，弹出期间不换目标 */
const ctxMenu = reactive({ visible: false, x: 0, y: 0, item: null as DataSourceInfo | null });

// ---------- 后端 SPI 能力（菜单显隐的唯一依据） ----------

/** 每个数据源的能力清单缓存：id → capabilities（null = 探测失败，按方言兜底） */
const capabilityCache = reactive<Record<number, DbCapabilities | null>>({});

/** 正在探测的数据源 id，防止右键连点时重复打同一个接口 */
const capabilityProbing = new Set<number>();

/**
 * 探测数据源的 SPI 能力（用户管理 / 进程 / 慢查询）。
 *
 * <p>能力的有无由后端引擎 SPI 决定：后端按方言协议在 {@code ServiceProvider} 里找
 * {@code UserManager} / {@code PermissionManager} 的实现，找得到才返回 true。
 * 老后端没有这个端点（404）时缓存 null，菜单回落到按方言的保守判断 ——
 * 入口不会因为「后端升级前」就整体消失。</p>
 *
 * @param item 数据源
 */
const probeCapabilities = async (item: DataSourceInfo) => {
  const id = item.id;
  if (id == null || id in capabilityCache || capabilityProbing.has(id)) {
    return;
  }
  capabilityProbing.add(id);
  try {
    capabilityCache[id] = await fetchDbCapabilities(id);
  } catch {
    capabilityCache[id] = null;
  } finally {
    capabilityProbing.delete(id);
  }
};

/**
 * 某项 SPI 能力是否可用。
 *
 * <p>以 {@code GET /ms/monitor/db/capabilities} 的返回为准；该端点不可用（老后端）时
 * 按方言保守兜底，避免「升级前后入口时有时无」。</p>
 *
 * @param key 能力键
 * @param item 数据源
 * @returns 是否可用
 */
const capabilityOf = (key: "users" | "processes" | "slowQueries", item: DataSourceInfo): boolean => {
  const caps = item.id == null ? null : capabilityCache[item.id];
  const decided = caps?.[key];
  if (typeof decided === "boolean") {
    return decided;
  }
  const dialect = dialectOf(item);
  const processFamily = dialect === "mysql" || dialect === "mariadb" || dialect === "postgresql";
  return key === "users" ? processFamily || dialect === "oracle" : processFamily;
};

/** 右键菜单：按数据源类型 + SPI 能力动态生成 */
const ctxMenuItems = computed(() => {
  const item = ctxMenu.item;
  // 页面级动作：批量选择 / 跨库合并不针对单条记录，对所有可管理数据源一致。
  // 放在菜单最上方，用分隔线与条目级动作（管理/测试/编辑/删除）分开。
  const pageActions: { key: string; label: string; icon: string; danger?: boolean; warning?: boolean; divided?: boolean }[] = [
    { key: "batch", label: batchMode.value ? "完成批量选择" : "批量选择", icon: "Finished" },
    { key: "merge", label: "跨库合并", icon: "Link" },
  ];
  // 系统数据源（应用主库 / 默认主数据源）：只读入口，编辑/删除/置顶不适用，
  // 但「检测连接」与其它数据源一致可用（后端对 id=0 走宿主 DataSource Bean 探活）；
  // 批量选择 / 跨库合并不是针对条目的动作，这里一并保留，保证列表任意位置右键都能进入
  if (item && isSystemSource(item)) {
    return [
      ...pageActions,
      { key: "manage", label: "打开管理", icon: "View", divided: true },
      { key: "manage-full", label: "打开管理（新标签）", icon: "View" },
      { key: "test", label: "检测连接", icon: "Connection" },
      { key: "docs", label: "查看数据库文档", icon: "Document" },
    ];
  }
  // Calcite 合并数据源：编辑/置顶由合并动作独占语义排除（后端同样拒绝），
  // 测试连接与删除保留；users/docs/processes/slowQueries 是普通 JDBC 专属项。
  if (item && isCalciteSource(item)) {
    return [
      ...pageActions,
      ...manageMenuItems(item),
      { key: "test", label: "检测连接", icon: "Connection" },
      { key: "delete", label: "删除数据源", icon: "Delete", danger: true, divided: true },
    ];
  }
  const base: { key: string; label: string; icon: string; danger?: boolean; warning?: boolean; divided?: boolean }[] = [
    ...pageActions,
    ...manageMenuItems(item),
    { key: "test", label: "检测连接", icon: "Connection" },
    {
      key: "top",
      label: item?.topFlag === 1 ? "取消置顶" : "置顶",
      icon: "Top",
      divided: true,
    },
    ...(sharedCollectSupported.value
      ? [{
          key: "shared",
          label: item?.sharedCollect === 1 ? "取消共享给采集平台" : "共享给采集平台",
          icon: "Share",
        }]
      : []),
  ];
  // JDBC 内核能力：用户管理入口对全部 JDBC 数据源显示（MySQL/MariaDB 原生支持，
  // 其余内核进入面板后由 DbUserManagePanel 的 supported=false 降级提示，避免入口
  // 依赖 capabilities SPI 探测而时有时无）；进程/慢查询仍按后端 SPI 能力显隐。
  if (item?.type === "jdbc") {
    base.push({ key: "users", label: "用户管理", icon: "User", warning: true });
    base.push({ key: "docs", label: "查看数据库文档", icon: "Document" });
    if (capabilityOf("processes", item)) {
      base.push({ key: "processes", label: "显示进程", icon: "Monitor" });
    }
    if (capabilityOf("slowQueries", item)) {
      base.push({ key: "slowQueries", label: "慢查询", icon: "Timer" });
    }
  }
  base.push({ key: "edit", label: "编辑数据源", icon: "EditPen" });
  base.push({ key: "delete", label: "删除数据源", icon: "Delete", danger: true, divided: true });
  return base;
});

/**
 * 识别 JDBC URL 的方言，用于进程/慢查询等 SPI 能力判断与驱动文档跳转。
 *
 * @param database 数据源 database 字段（jdbc 类型为完整 JDBC URL）
 * @returns mysql / mariadb / postgresql / oracle / sqlserver / 其他
 */
const jdbcDialect = (database: string): string => {
  const lower = (database ?? "").trim().toLowerCase();
  if (lower.startsWith("jdbc:mysql:")) return "mysql";
  if (lower.startsWith("jdbc:mariadb:")) return "mariadb";
  if (lower.startsWith("jdbc:postgresql:")) return "postgresql";
  if (lower.startsWith("jdbc:oracle:")) return "oracle";
  if (lower.startsWith("jdbc:sqlserver:")) return "sqlserver";
  // 新加的两个 JDBC 家族类型：单独给标识，避免被归到 other 后
  // 「显示进程 / 慢查询」等 SPI 能力判断拿到含糊输入
  if (lower.startsWith("jdbc:clickhouse:")) return "clickhouse";
  if (lower.startsWith("jdbc:duckdb:")) return "duckdb";
  return "other";
};

/**
 * 数据源条目 → 内核方言（「用户管理 / 显示进程 / 慢查询」这些 SPI 能力的判定依据）。
 *
 * <p>台账里 JDBC 有两种存法：整串 URL（{@code jdbc:mysql://…}）与三段式
 * （host + port + database 只存库名）。三段式由后端 {@code resolveJdbcUrl}
 * 用 **MySQL 模板**拼串，所以这类记录必然是 MySQL 系内核。</p>
 *
 * <p>⚠ 这里曾经直接写 {@code jdbcDialect(item.jdbcUrl ?? item.database)}：
 * 线上 {@code /ms/datasource/list} 目前并不返回 {@code jdbcUrl}（类型里承诺了、
 * 老后端没给），于是落到 {@code database} = 库名「report」上，被判成 {@code other}，
 * 「显示进程 / 慢查询」两个入口就**静默消失**（菜单只剩 7 项，也不报错）。
 * 现在按「整串 URL → 驱动类名 → 三段式按 MySQL 兜底」的顺序判定。</p>
 *
 * @param item 数据源台账条目
 * @returns mysql / mariadb / postgresql / oracle / sqlserver / other
 */
const dialectOf = (item: DataSourceInfo): string => {
  const url = (item.jdbcUrl ?? "").trim();
  if (/^jdbc:/i.test(url)) return jdbcDialect(url);
  const db = (item.database ?? "").trim();
  if (/^jdbc:/i.test(db)) return jdbcDialect(db);
  // 老后端不回 jdbcUrl：用驱动类名兜一层（三段式可以不填驱动，填了就能精确判）
  const cls = (item.driverClassName ?? "").toLowerCase();
  if (cls.includes("mariadb")) return "mariadb";
  if (cls.includes("mysql")) return "mysql";
  if (cls.includes("postgresql")) return "postgresql";
  if (cls.includes("oracle")) return "oracle";
  if (cls.includes("sqlserver") || cls.includes("mssql")) return "sqlserver";
  // 三段式 = 后端 MySQL 模板拼串，host 有值即可判定为 MySQL 系
  if (item.type === "jdbc" && (item.host ?? "").trim()) return "mysql";
  return jdbcDialect(db);
};

/**
 * 查看数据库文档（后端 DocumentProvider 生成 HTML）。
 *
 * <p>与「导出数据库文档」（DatabaseManagerView 的下载）同一条后端管线：
 * {@code DbDocumentController} 用 {@code DocumentParser("database")} 采集表结构，
 * 再交给 {@code DocumentProvider} SPI 渲染成 HTML。右键这里直接拿 HTML 文本、
 * 用 blob URL 在弹窗 iframe 里展示，不落盘、不离开页面。</p>
 *
 * <p>格式探测走 {@code /ms/monitor/db/document/formats}：html 渲染器未装配时
 * 后端会如实 501，这里给可读报错而不是白屏。</p>
 */
const dbDocVisible = ref(false);
const dbDocLoading = ref(false);
const dbDocError = ref("");
const dbDocUrl = ref("");
const dbDocSource = ref<DataSourceInfo | null>(null);

/** 打开「查看数据库文档」弹窗并渲染 HTML */
const openDbDocument = async (item: DataSourceInfo) => {
  if (item.id == null && !isSystemSource(item)) {
    message.warning("数据源缺少 ID，无法查看数据库文档");
    return;
  }
  dbDocSource.value = item;
  dbDocError.value = "";
  dbDocUrl.value = "";
  dbDocVisible.value = true;
  dbDocLoading.value = true;
  try {
    const html = await fetchDbDocumentHtml({ datasourceId: isSystemSource(item) ? 0 : item.id! });
    const blob = new Blob([html], { type: "text/html;charset=utf-8" });
    dbDocUrl.value = URL.createObjectURL(blob);
  } catch (e) {
    dbDocError.value = `文档生成失败：${(e as Error)?.message ?? String(e)}`;
  } finally {
    dbDocLoading.value = false;
  }
};

/**
 * 在数据源项上右键。
 * 顺手选中该项：菜单操作的是「被右键的那一项」，若右击 A 却作用在当前选中的 B 上，
 * 删除类操作会直接删错对象 —— 这是列表右键最常见的事故。
 */
const onItemContextMenu = (e: MouseEvent, item: DataSourceInfo) => {
  e.stopPropagation();
  selectSource(item);
  // 能力清单按需探测：菜单先按缓存/方言兜底渲染，接口返回后 computed 会自动补上/去掉入口
  void probeCapabilities(item);
  // 顺手预取该类型管理页的 chunk：菜单停留的这几百毫秒正好够 36~209KB 下完，
  // 等点「打开管理」时几乎瞬时（详见 openManager 的说明）。
  // 失败静默：预取只是加速，真打开时 openManager 会重新取并给出可重试的失败态。
  const managerRoute = resolveManagerRoute(item);
  if (managerRoute && hasRoutePath(router, managerRoute)) {
    void preloadRouteComponent(router, managerRoute).catch(() => undefined);
  }
  Object.assign(ctxMenu, { visible: true, x: e.clientX, y: e.clientY, item });
};

const onItemMenuSelect = (key: string) => {
  const item = ctxMenu.item;
  ctxMenu.item = null;
  if (!item) return;
  if (key === "batch") {
    toggleBatchMode();
    return;
  }
  if (key === "merge") {
    openMergeDialog();
    return;
  }
  if (key === "top" && isCalciteSource(item)) {
    message.info("合并数据源不支持置顶");
    return;
  }
  if (key === "edit" && isCalciteSource(item)) {
    message.info("合并数据源由跨库合并动作独占创建，不支持编辑");
    return;
  }
  if (key === "manage") {
    openManager(item);
    return;
  }
  if (key === "manage-full") {
    openFullManager(item);
    return;
  }
  if (key === "users") {
    openUserManager(item);
    return;
  }
  if (key === "test") {
    void test(item);
    return;
  }
  if (key === "top") {
    void toggleTop(item);
    return;
  }
  if (key === "shared") {
    void toggleSharedCollect(item);
    return;
  }
  if (key === "docs") {
    void openDbDocument(item);
    return;
  }
  if (key === "processes") {
    void openProcesses(item);
    return;
  }
  if (key === "slow" || key === "slowQueries") {
    void openSlowQueries(item);
    return;
  }
  if (key === "edit") {
    openEdit(item);
    return;
  }
  if (key === "delete") {
    void remove(item);
  }
};

// ------------------------------ 表结构浏览 ------------------------------
// 入库节点要按真实列配字段映射，这里给同一个能力一个可见入口。
// 表清单与列元数据都交给共享的 TableSelect / ColumnSelect 取，
// 本页只保留「当前看哪张表、这些列怎么展示」两件事。

const schemaVisible = ref(false);
const schemaError = ref<string | null>(null);
const schemaSourceId = ref<number | null>(null);
const schemaSourceName = ref("");
const schemaTable = ref("");
/** 当前聚焦的字段：只用于在列结构里定位到某一个字段，不参与建表 */
const schemaColumn = ref("");
const schemaTables = ref<CollectTable[]>([]);
const schemaColumns = ref<CollectColumn[]>([]);

/** 表下拉实例：刷新按钮靠它重拉表清单 */
const schemaTablePicker = ref<InstanceType<typeof TableSelect> | null>(null);

/** 打开某数据源的表结构浏览 */
const openSchema = async (item: DataSourceInfo) => {
  if (item.id == null) {
    message.warning("数据源缺少 ID，无法浏览表结构");
    return;
  }
  schemaSourceId.value = item.id;
  schemaSourceName.value = item.name;
  schemaTable.value = "";
  schemaTables.value = [];
  schemaColumns.value = [];
  schemaError.value = null;
  schemaVisible.value = true;
};

/**
 * 表清单到达：默认选第一张表，省掉用户先点一次下拉才能看到列。
 *
 * <p>只在「还没选过」时自动选；用户主动清空后再回调不应该又替他选回来。</p>
 */
const onSchemaTables = (rows: CollectTable[]) => {
  schemaTables.value = rows;
  if (!schemaTable.value && rows.length) {
    schemaTable.value = rows[0].name;
  }
};

/** 列元数据到达 */
const onSchemaColumns = (rows: CollectColumn[]) => {
  schemaColumns.value = rows;
};

/** 取数失败：说清楚原因，别让空表格被当成「这张表没有列」 */
const onSchemaError = (message: string) => {
  schemaError.value = message;
  schemaTables.value = [];
  schemaColumns.value = [];
};

// ------------------------------ 显示进程（需求 4） ------------------------------
const processVisible = ref(false);
const processLoading = ref(false);
const processSource = ref<DataSourceInfo | null>(null);
const processSupported = ref(true);
const processMessage = ref("");
/** 进程列表 */
const processRows = ref<DbProcessRow[]>([]);
/** 选中待关闭的进程 ID 集合 */
const processSelection = ref<Set<string>>(new Set());
/** 正在关闭的进程 ID 集合（单条关闭的加载态） */
const processKilling = ref<Set<string>>(new Set());
const processKillAllLoading = ref(false);

/** 打开「显示进程」弹窗并加载列表 */
const openProcesses = async (item: DataSourceInfo) => {
  if (item.id == null) {
    message.warning("数据源缺少 ID，无法查看进程");
    return;
  }
  processSource.value = item;
  processVisible.value = true;
  processSupported.value = true;
  processMessage.value = "";
  processRows.value = [];
  processSelection.value = new Set();
  processLoading.value = true;
  try {
    const result: DbProcessListResult = await fetchDbProcesses(item.id);
    processSupported.value = !!result.supported;
    processMessage.value = result.message ?? "";
    processRows.value = result.processes ?? [];
  } catch (e) {
    processMessage.value = String((e as Error)?.message ?? e);
    processSupported.value = false;
  } finally {
    processLoading.value = false;
  }
};

/** 进程列定义（宽度合计控制在弹窗 960px 内，避免操作列被横向滚动挡掉） */
const processColumns: ReTableColumn[] = [
  { prop: "_sel", label: "", width: 40, slot: "col-sel", align: "center" },
  { prop: "pid", label: "PID", width: 72 },
  { prop: "user", label: "用户", minWidth: 82 },
  { prop: "host", label: "客户端", minWidth: 150 },
  { prop: "db", label: "库", minWidth: 90 },
  { prop: "command", label: "命令/状态", minWidth: 100 },
  { prop: "time", label: "时长(s)", width: 72 },
  { prop: "info", label: "正在执行", minWidth: 170 },
  { prop: "_op", label: "操作", width: 72, slot: "col-op", align: "center" },
];

/** 切换单条进程选中 */
const toggleProcessSelect = (pid: string) => {
  if (processSelection.value.has(pid)) {
    processSelection.value.delete(pid);
  } else {
    processSelection.value.add(pid);
  }
  processSelection.value = new Set(processSelection.value);
};

/** 全选 / 取消全选 */
const toggleProcessSelectAll = () => {
  const pids = processRows.value.map(r => r.pid);
  if (processSelection.value.size === pids.length) {
    processSelection.value = new Set();
  } else {
    processSelection.value = new Set(pids);
  }
};

/** 刷新进程列表 */
const reloadProcesses = async () => {
  const item = processSource.value;
  if (!item?.id) return;
  processLoading.value = true;
  try {
    const result: DbProcessListResult = await fetchDbProcesses(item.id);
    processSupported.value = !!result.supported;
    processMessage.value = result.message ?? "";
    processRows.value = result.processes ?? [];
    processSelection.value = new Set();
  } catch (e) {
    processMessage.value = String((e as Error)?.message ?? e);
  } finally {
    processLoading.value = false;
  }
};

/** 关闭单个进程 */
const killOneProcess = async (pid: string) => {
  const item = processSource.value;
  if (!item?.id) return;
  processKilling.value = new Set([...processKilling.value, pid]);
  try {
    await killDbProcess(item.id, pid);
    message.success(`已关闭进程 ${pid}`);
    await reloadProcesses();
  } catch (e) {
    message.error(`关闭失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    processKilling.value = new Set([...processKilling.value].filter(p => p !== pid));
  }
};

/** 批量关闭选中的进程 */
const killSelectedProcesses = async () => {
  const item = processSource.value;
  if (!item?.id) return;
  const pids = [...processSelection.value];
  if (pids.length === 0) {
    message.warning("请先勾选要关闭的进程");
    return;
  }
  try {
    await message.confirm(`确认关闭选中的 ${pids.length} 个进程？`, "批量关闭进程", "关闭", "取消", "warning");
  } catch {
    return;
  }
  processKillAllLoading.value = true;
  try {
    const result = await killDbProcesses(item.id, pids);
    message.success(result.message || `已关闭 ${result.successCount} 个进程`);
    await reloadProcesses();
  } catch (e) {
    message.error(`批量关闭失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    processKillAllLoading.value = false;
  }
};

// ------------------------------ 慢查询（需求 1.7） ------------------------------
const slowQueryVisible = ref(false);
const slowQueryLoading = ref(false);
const slowQuerySource = ref<DataSourceInfo | null>(null);
const slowQuerySupported = ref(true);
const slowQueryMessage = ref("");
const slowQueryRows = ref<DbSlowQueryRow[]>([]);

/** 打开「慢查询」弹窗并加载列表 */
const openSlowQueries = async (item: DataSourceInfo) => {
  if (item.id == null) {
    message.warning("数据源缺少 ID，无法查看慢查询");
    return;
  }
  slowQuerySource.value = item;
  slowQueryVisible.value = true;
  slowQuerySupported.value = true;
  slowQueryMessage.value = "";
  slowQueryRows.value = [];
  slowQueryLoading.value = true;
  try {
    const result: DbSlowQueryListResult = await fetchDbSlowQueries(item.id);
    slowQuerySupported.value = !!result.supported;
    slowQueryMessage.value = result.message ?? "";
    slowQueryRows.value = result.rows ?? [];
  } catch (e) {
    slowQueryMessage.value = String((e as Error)?.message ?? e);
    slowQuerySupported.value = false;
  } finally {
    slowQueryLoading.value = false;
  }
};

/** 慢查询列定义 */
const slowQueryColumns: ReTableColumn[] = [
  { prop: "digest", label: "语句（摘要）", minWidth: 320, slot: "col-digest" },
  { prop: "host", label: "客户端 IP", width: 140, slot: "col-host", align: "center" },
  { prop: "avgMs", label: "平均耗时(ms)", width: 120 },
  { prop: "maxMs", label: "最大耗时(ms)", width: 120 },
  { prop: "calls", label: "次数", width: 90 },
  { prop: "lastAt", label: "最近执行", width: 170, slot: "col-last", align: "center" },
];

/**
 * 复制慢查询语句。
 *
 * <p>慢查询的语句是**摘要**（{@code performance_schema} 把字面量替换成 {@code ?}），
 * 长度经常超出列宽被省略号截断，没法手动选中复制；给一个复制图标比让用户
 * 拖宽列再 Ctrl+C 现实得多。</p>
 *
 * @param text 语句摘要
 */
async function copySlowQuery(text: string): Promise<void> {
  if (!text) {
    return;
  }
  if (await copyToClipboard(text)) {
    message.success("语句已复制");
  } else {
    message.warning("复制失败，请手动选中复制");
  }
}

/** 刷新慢查询列表 */
const reloadSlowQueries = async () => {
  const item = slowQuerySource.value;
  if (!item?.id) return;
  slowQueryLoading.value = true;
  try {
    const result: DbSlowQueryListResult = await fetchDbSlowQueries(item.id);
    slowQuerySupported.value = !!result.supported;
    slowQueryMessage.value = result.message ?? "";
    slowQueryRows.value = result.rows ?? [];
  } catch (e) {
    slowQueryMessage.value = String((e as Error)?.message ?? e);
  } finally {
    slowQueryLoading.value = false;
  }
};

/** 手动刷新表清单 */
const refreshSchemaTables = () => {
  schemaError.value = null;
  schemaTablePicker.value?.reload();
};

/** 列元数据表格列定义 */
const schemaColumnDefs = computed<ReTableColumn[]>(() => [
  { prop: "position", label: "#", width: 60, align: "center" },
  { prop: "name", label: "列名", minWidth: 160 },
  { prop: "typeName", label: "类型", width: 140 },
  { prop: "size", label: "长度", width: 80, align: "center" },
  { prop: "nullable", label: "可空", width: 90, slot: "nullable", align: "center" },
  { prop: "primaryKey", label: "主键", width: 80, slot: "primaryKey", align: "center" },
]);

/** 测试连接 */
const test = async (item: DataSourceInfo) => {
  if (testing.value !== null || dialogTesting.value || batchTesting.value || datasourceViewDisposed) return;
  // 系统数据源（应用主库 / 默认主数据源）不在台账里，后端按宿主默认主库哨兵 0 探活
  const system = isSystemSource(item);
  const id = system ? 0 : item.id;
  if (id == null) {
    message.warning("数据源缺少 ID，无法测试");
    return;
  }
  const seq = ++listTestRequestSeq;
  testing.value = id;
  try {
    const result = await testDataSource(id);
    if (seq !== listTestRequestSeq || datasourceViewDisposed) return;
    if (system) {
      // 主库没有台账行，测试结果不回写台账：留在本页给概览卡片 / 版本 / 最近检测使用
      systemTest.value = result ?? null;
    } else {
      // 后端在测试时把连接延迟/会话延迟/服务端版本回写台账，这里重新拉一次：
      // 概览卡片与「版本」行都从台账取，保证显示的就是这一条自己的数据
      await load();
      if (seq !== listTestRequestSeq || datasourceViewDisposed) return;
    }
    if (result?.success) {
      const detail = describeLatency(result);
      const versionHint = result?.version ? `，服务端版本 ${result.version}` : "";
      message.success(detail ? `${result.message || "连接成功"}（${detail}${versionHint}）` : `${result.message || "连接成功"}${versionHint}`);
    } else {
      const raw = result?.message || "连接失败";
      const classified = classifyTestFailure(raw);
      message.error(`${classified.title}：${raw}。${classified.hint}`);
    }
  } catch (e) {
    if (seq === listTestRequestSeq && !datasourceViewDisposed) {
      const raw = String((e as Error)?.message ?? e);
      const classified = classifyTestFailure(raw);
      message.error(`${classified.title}：${classified.hint}`);
    }
  } finally {
    testing.value = null;
  }
};

/** 卡片连通性徽标：仅「测过且连通」显示延迟读数；未测试/失败不显示（失败由状态灯表达，避免把「没测过」误报成故障） */
const latencyBadgeOf = (item: DataSourceInfo): string | null => {
  if (item.lastTestOk !== 1 || item.connectLatencyMs == null) {
    return null;
  }
  return `${item.connectLatencyMs}ms`;
};

/** 左栏卡片最近测试相对时间：无时间不显示，有则补「· 3 分钟前」帮助判断陈旧度 */
const lastTestRelativeOf = (item: DataSourceInfo): string => {
  if (!item.lastTestTime) return "";
  return relativeTime(item.lastTestTime);
};

/** 徽标悬浮提示：连接/会话延迟 + 最近测试时间（数据均由后端测试时回写） */
const latencyTitleOf = (item: DataSourceInfo): string => {
  const parts: string[] = [];
  if (item.connectLatencyMs != null) parts.push(`连接 ${item.connectLatencyMs}ms`);
  if (item.sessionLatencyMs != null) parts.push(`会话 ${item.sessionLatencyMs}ms`);
  if (item.lastTestTime) parts.push(`测试于 ${item.lastTestTime}`);
  return parts.join(" · ") || "已连通";
};

/**
 * 置顶 / 取消置顶数据源。
 *
 * <p>置顶是用户偏好：置顶项在左栏与全量列表排在前面。切换成功后重新拉列表，
 * 保持当前选中项不变（置顶后它可能已经移到列表更靠前的位置，
 * 而 current 是「当前选中 id」的派生值，重拉后仍指向同一数据源）。</p>
 */
const toggleTop = async (item: DataSourceInfo) => {
  if (isCalciteSource(item)) {
    message.info("合并数据源不支持置顶");
    return;
  }
  if (item.id == null) {
    message.warning("数据源缺少 ID，无法置顶");
    return;
  }
  const next = item.topFlag === 1 ? false : true;
  tryingTop.value = item.id;
  try {
    const updated = await toggleDataSourceTop(item.id, next);
    message.success(next ? `「${updated.name ?? item.name}」已置顶` : `已取消「${updated.name ?? item.name}」的置顶`);
    // 置顶改变了列表顺序：重拉让左侧与选中态反映新的排序（回落后端按置顶优先排序）
    await load();
  } catch (e) {
    message.error(`置顶失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    tryingTop.value = null;
  }
};

/**
 * 共享 / 取消共享数据源给采集平台。
 *
 * <p>注册标记只影响采集台的数据源下拉可见性，不改变数据源本身的连接配置；
 * 切换成功后局部更新当前行，避免整表重拉。</p>
 */
const toggleSharedCollect = async (item: DataSourceInfo) => {
  if (item.id == null) {
    message.warning("数据源缺少 ID，无法切换共享状态");
    return;
  }
  const next = item.sharedCollect === 1 ? false : true;
  try {
    const updated = await toggleDataSourceSharedCollect(item.id, next);
    message.success(
      next
        ? `已将「${updated.name ?? item.name}」共享给采集平台`
        : `已取消「${updated.name ?? item.name}」的采集平台共享`,
    );
    // 局部同步：列表里同一行的标记立即更新（含卡片徽标与右键菜单文案）
    item.sharedCollect = next ? 1 : 0;
    const index = list.value.findIndex(row => row.id === item.id);
    if (index >= 0) list.value[index] = { ...list.value[index], sharedCollect: next ? 1 : 0 };
  } catch (e) {
    message.error(`切换共享状态失败: ${String((e as Error)?.message ?? e)}`);
  }
};

/** 连接档案页签切换时同步地址栏（刷新/分享可回到同一页签）。 */
watch(activeTab, (tab) => {
  if (!current.value || !("datasourceId" in route.query)) return;
  if (String(route.query.detailTab ?? "") === tab) return;
  const query: LocationQueryRaw = { ...(route.query ?? {}) };
  query.detailTab = tab;
  void router.replace({ path: route.path, query }).catch(() => {});
});

/** 测试连接结果分类：把后端原始文案归成用户可行动的三类，避免只显示 HTTP 状态码。 */
const classifyTestFailure = (raw: string): { title: string; hint: string } => {
  const text = String(raw || "").trim();
  if (/403|权限|forbidden|unauthor|无权|未授权/i.test(text)) {
    return { title: "无权限", hint: "当前账号或连接凭据无权访问该数据源，请检查账号权限与密码后重试。" };
  }
  if (/000|502|503|timeout|timed out|connect|network|网络|超时|不可达|拒绝连接|econn/i.test(text)) {
    return { title: "网络不可达", hint: "无法连接数据源服务，请检查地址、端口、网络与服务状态后重试。" };
  }
  if (/500|busy|繁忙|稍后|too many|429/i.test(text)) {
    return { title: "服务繁忙", hint: "服务暂时繁忙，请稍后重试。" };
  }
  return { title: "连接失败", hint: text || "请检查连接配置后重试。" };
};

/** 把测试结果里的两个延迟拼成一句可读文本 */
function describeLatency(result: DataSourceTestResult): string {
  const parts: string[] = [];
  // 延迟是真耗时，格式与全站其它耗时展示同源（ReTime 的 formatDuration）
  if (typeof result?.connectLatencyMs === "number") {
    parts.push(`连接 ${formatDuration(costMs(result.connectLatencyMs))}`);
  }
  if (typeof result?.sessionLatencyMs === "number") {
    parts.push(`会话 ${formatDuration(costMs(result.sessionLatencyMs))}`);
  }
  return parts.join(" / ");
}

/**
 * 某数据源「打开管理」实际要去的路径。
 *
 * <p>候选链来自 {@link managerRouteCandidatesFor}（首选 + 回落），按当前路由表
 * 取第一个已注册的：SkyWalking 直接打开本包自带的 {@code /skywalking} 深潜页。
 * 不再跳到 APM 控制中心（2026-12-19 起 {@code @pages/apm} 已删除）。</p>
 *
 * @param item 数据源条目
 * @returns 已注册的管理页路径；一个都没注册时返回 undefined
 */
const resolveManagerRoute = (item: DataSourceInfo): string | undefined => {
  // 系统数据源（应用主库）没有类型管理页，统一走数据库管理台
  if (isSystemSource(item)) {
    return hasRoutePath(router, SYSTEM_MANAGER_ROUTE) ? SYSTEM_MANAGER_ROUTE : undefined;
  }
  return managerRouteCandidatesFor(item.type).find(path => hasRoutePath(router, path));
};

/** 数据源运行时管理页路径（@pages/datasource-hub；宿主未注册该路由时入口不显示） */
const RUNTIME_HUB_ROUTE = "/datasource-hub";

/** 当前宿主注册了运行时管理页路由才显示入口（与「打开管理」同口径：没注册不硬跳） */
const runtimeHubAvailable = computed(() => hasRoutePath(router, RUNTIME_HUB_ROUTE));

/** 跳转数据源运行时管理页（联邦 / 分片规则的运行期配置） */
const openRuntimeHub = () => {
  router.push(RUNTIME_HUB_ROUTE);
};

/**
 * 打开对应类型的管理页面。
 *
 * <p>类型→路径的映射（{@link managerRouteCandidatesFor}）与这些路径的路由声明（{@code routes.ts}）
 * 同出一处：映射写在本包、路由也由本包的 {@code createDatasourceManageRoutes} 产出，
 * 宿主只做合并。两处一旦分开声明就会漂 —— 历史上正是宿主各抄一份、漏了 Prometheus，
 * 导致「打开管理」对 Prometheus 稳定报「未注册」。</p>
 *
 * <p>宿主**不一定**注册了全部管理页（单宿主应用只 merge 自己需要的那些），
 * 没注册时**不能硬跳** —— 2026-10-05 实测落 /404?datasourceId=1。
 * 这里先查当前路由表，没有就给提示，不产生 404。候选链首选未注册时按回落顺序继续找，
 * 所以同一个类型在不同宿主里可以落到不同的可用页面（见 {@link resolveManagerRoute}）。</p>
 *
 * <p><strong>提示必须自带定位信息</strong>：只说「未注册 /prometheus 管理页」，
 * 这句话在「路由真的没有」和「路由有但路径写法不一致」两种情况下长得一模一样，
 * 而两者的修法完全不同。失败时把同前缀的已注册路径一并报出来（见 {@link managerRoutes}）。</p>
 *
 * <p><strong>为什么先取包再跳</strong>：管理页都是懒路由，首次打开才现拉 chunk ——
 * 实测公共链路下 JDBC 控制台 209KB JS 要 2.7s，其它 36~73KB 要 1.0~1.2s。
 * 原先直接 {@code router.push}，这段时间界面毫无变化（用户以为没点上，重复点击）。
 * 现在点击当帧先用 {@code loader} 盖一层遮罩（早于任何重活，遮罩必然先画出来），
 * 再把目标路由的组件 chunk 取回来，最后才跳，路由确认并完成一次渲染后收遮罩。</p>
 *
 * <p><strong>取包失败也要有出口</strong>：发版后旧 chunk 变 404 是最常见的失败，
 * 原实现这种情况下点完就是彻底没反应。现在遮罩切成失败态并给「重试」，
 * 同时补一条 toast 说明原因。</p>
 */
const openManager = (item: DataSourceInfo) => {
  // 系统数据源（应用主库）走 /db-manager 且不传 datasourceId：
  // DatabaseManagerView.resolveDatasourceId 无有效 id 时回落 0 = 容器主 DataSource。
  const system = isSystemSource(item);
  const candidates = system ? [SYSTEM_MANAGER_ROUTE] : managerRouteCandidatesFor(item.type);
  const route = candidates.find(path => hasRoutePath(router, path));
  if (!route) {
    if (candidates.length === 0) {
      message.warning(`类型 ${item.type} 的管理页面开发中`);
      return;
    }
    const near = nearbyRoutePaths(router, candidates[0]);
    message.warning(
      `当前应用未注册 ${candidates.join(" / ")} 管理页，无法打开「${item.type}」管理界面`
      + (near.length ? `（已注册的同前缀路由：${near.join("、")}）` : ""),
    );
    return;
  }

  /** 共享页不认 datasourceId，塞进去只会变成一条无意义参数 */
  const carriesDatasourceId = !system && !SHARED_MANAGER_ROUTE_PATHS.includes(route);

  /**
   * 一次完整的「取包 → 跳转 → 等新页渲染」。
   */
  const go = async (): Promise<void> => {
    await preloadRouteComponent(router, route);
    await router.push({ path: route, query: carriesDatasourceId ? { datasourceId: item.id } : {} });
    // push 只保证「导航已确认」，此刻新页面还没渲染出来；
    // 立刻收遮罩会露出旧页面一帧，所以等一次渲染。
    await nextTick();
  };

  /**
   * 取包失败后的恢复动作：**整页刷新**，而不是再 import 一次。
   *
   * <p>浏览器会按 URL 记住「这个模块加载失败」，同一个 document 里再 import
   * 同一个地址必然立刻再失败 —— 2026-10 实测：把目标 chunk 拦成 404 后，
   * 解开拦截点「重试」仍然秒失败，只有刷新页面才恢复。所以「重试」必须走刷新，
   * 否则发版后旧 chunk 变 404 的用户会卡在一个永远重试失败的按钮上。</p>
   *
   * <p>刷新前先把目标地址写进 hash：刷新完直接落在用户想去的那一页，
   * 不用回到列表再点一次。<b>地址必须由路由层生成</b>（{@code router.resolve}），
   * 不能手工拼 {@code ?datasourceId=5}——那样会绕过 stringifyQuery 把明文写进地址栏。</p>
   */
  const recover = (): void => {
    const resolved = router.resolve({ path: route, query: carriesDatasourceId ? { datasourceId: item.id } : {} });
    // resolved.fullPath 已带 base（hash 模式下形如 /#/redis?datasourceId=enc1~...），
    // 直接用它替换整段 hash，加密由路由层保证。
    const nextHash = resolved.fullPath.startsWith("#") ? resolved.fullPath : `#${resolved.fullPath}`;
    if (location.hash !== nextHash) {
      location.replace(`${location.pathname}${location.search}${nextHash}`);
    }
    location.reload();
  };

  const handle = loader.open({
    text: `正在打开「${item.name ?? item.type}」管理台…`,
    // 不传 variant：跟随主题配置里选中的全局动画（与首屏、请求层同款）
    size: "lg",
    // 120ms 内就绪的不闪：chunk 已缓存时本来就不该出现遮罩
    delay: 120,
    // 最短展示时长，避免「闪一下就没」的抖动
    minDuration: 320,
    // 兜底：chunk 一直下不来时不要把界面永久盖住
    timeout: 20000,
    // 标记为路由级：用户中途点侧栏切走时由 attachRouterLoader 收掉，
    // 否则遮罩会盖在新页面上（见 @repo/ui/re-loader 的 router.ts 事故说明）
    routerScoped: true,
    retryable: true,
    onRetry: recover,
  });

  go().then(
    () => handle.close("auto"),
    (e: unknown) => {
      // 遮罩切失败态（自带「重试」入口），这里只补一条可读原因。
      // 浏览器原文（Failed to fetch dynamically imported module: <整条 URL>）
      // 对使用者没有信息量，而这条的真实成因九成是「发版后旧资源已不存在」。
      const raw = (e as Error)?.message ?? String(e);
      const stale = /dynamically imported module|module script failed/i.test(raw);
      const friendly = stale
        ? "管理台资源加载失败（多为版本已更新），点「重试」会刷新页面后重新打开"
        : raw;
      handle.error(new Error(friendly));
      message.error(`打开「${item.type}」管理台失败：${friendly}`);
    },
  );
};

/**
 * 打开管理（新标签·全屏）：新标签页打开整页控制台，无顶部/左侧导航。
 *
 * <p>本包产出的管理页都有同名的「/full」standalone 变体（见 {@link routes.ts} 的
 * {@code createDatasourceManageRoutes}，standalone=true 注册为顶层路由、不套 layout）。
 * 用 {@code window.open} 新开标签：既有应用仍在原页签，控制台独占一个新标签，屏幕不挤。</p>
 *
 * <p><b>共享页没有 /full 变体</b>：这类页面直接开本体，不硬拼一个不存在的
 * {@code <path>/full}，否则「打开管理（新标签）」会在监控台上稳定报「未注册」。</p>
 */
const openFullManager = (item: DataSourceInfo) => {
  const system = isSystemSource(item);
  const candidates = system ? [SYSTEM_MANAGER_ROUTE] : managerRouteCandidatesFor(item.type);
  if (candidates.length === 0) {
    message.warning(`类型 ${item.type} 的管理页面开发中`);
    return;
  }
  // 先找本包产出的全屏变体；都没有再看是否存在可直开的共享页
  const fullRoute = candidates.map(base => `${base}/full`).find(path => hasRoutePath(router, path));
  const sharedRoute = candidates.find(
    path => SHARED_MANAGER_ROUTE_PATHS.includes(path) && hasRoutePath(router, path),
  );
  const route = fullRoute ?? sharedRoute;
  if (!route) {
    const expected = candidates.map(base => `${base}/full`).join(" / ");
    const near = nearbyRoutePaths(router, candidates[0]);
    message.warning(
      `当前应用未注册 ${expected} 全屏管理页，无法在新标签打开「${item.type}」管理界面`
      + (near.length ? `（已注册的同前缀路由：${near.join("、")}）` : ""),
    );
    return;
  }
  // 共享页不认 datasourceId；本包产出的全屏页靠它定位数据源
  const query = !system && !SHARED_MANAGER_ROUTE_PATHS.includes(route)
    ? { datasourceId: item.id }
    : {};
  const href = router.resolve({ path: route, query }).href;
  window.open(href, "_blank", "noopener");
};

/**
 * 打开用户管理（新标签·全屏 + 定位用户页签）。
 *
 * <p>仅 MySQL/MariaDB 显示该入口（SPI 判断在右键菜单处已做）。打开的是
 * {@code /db-manager/full?datasourceId=X&panel=users}：控制台加载后
 * 由 DatabaseManagerView 识别 {@code panel=users} 自动打开用户管理页签。</p>
 */
const openUserManager = (item: DataSourceInfo) => {
  const fullRoute = "/db-manager/full";
  if (!hasRoutePath(router, fullRoute)) {
    message.warning(`当前应用未注册 ${fullRoute}，无法打开用户管理`);
    return;
  }
  const href = router.resolve({
    path: fullRoute,
    query: { datasourceId: item.id, panel: "users" },
  }).href;
  window.open(href, "_blank", "noopener");
};

/**
 * nginx 进程控制方式选项。
 *
 * <p>空串代表「自动探测」，与后端 {@code datasource_info_control_mode} 为空时的语义一致
 * （即本字段引入前的行为）。刻意不叫「自动」两个字：它是缺省值而非一个独立能力，
 * 叫「自动」会让人以为存在一个会主动猜测的实现。</p>
 */
const controlModeOptions = [
  { label: "自动探测", value: "" },
  { label: "systemd 托管（systemctl 启停）", value: "systemd" },
  { label: "本地目录（nginx -s 与裸启动）", value: "local" }
];

/** 根据类型显示默认端口 */
const defaultPort = (type: string): number => {
  const ports: Record<string, number> = {
    jdbc: 3306,
    redis: 6379,
    influxdb: 8086,
    neo4j: 7474,
    nacos: 8848,
    zookeeper: 2181,
    kafka: 9092,
    nginx: 80,
    etcd: 2379,
    prometheus: 9090,
    mongodb: 27017,
    elasticsearch: 9200,
    // clickhouse-jdbc 走 HTTP 协议，默认 8123（不是原生 TCP 的 9000）
    clickhouse: 8123,
    // duckdb 是单文件库，没有端口；这里给 0 只是让表单不填一个假端口，
    // 该类型的端口输入框本来就不渲染
    duckdb: 0,
    // file 同为无主机端口的本地文件，端口输入框不渲染，给 0 占位
    file: 0,
    // SkyWalking OAP 的 HTTP/GraphQL 端口（后端 DatasourceHubConstants.SKYWALKING_DEFAULT_PORT
    // 同为 12800；11800 是 gRPC 上报口，不是这里要连的那个）
    skywalking: 12800,
  };
  return ports[type] ?? 3306;
};

/** 类型变化时更新默认端口 */
const onTypeChange = (type: string) => {
  if (!editing.value) {
    form.value.port = defaultPort(type);
  }
  // 控制方式只对 nginx 有意义。这里切走时不清空：清掉会让用户切回 nginx 时丢掉刚填的单元名，
  // 留着也不脏——后端 copy() 有类型闸门，非 nginx 的请求这两个字段一律置空（实测踩过：
  // 原先后端只校验取值在不在白名单、没看 type，直调 PUT 把 nginx 改成 jdbc 后
  // controlMode=systemd 被照单全收地留在库里）。
};

// ------------------------------ 视图派生数据 ------------------------------

/*
 * 启用口径与 API 层保持一致（见 api/index.ts 的 fetchDatasourceOptions）：
 * status 为 0 表示停用，其余（含 null 未标注）视为启用。
 *
 * <p>口径与筛选已抽到 ../datasourceStatus（纯函数、有单元测试）。
 * 此前这里写着「现有数据模型没有『异常』的判定来源」，实际 api/index.ts 早有
 * lastTestOk 字段（0 失败 / 1 连通 / null 未测试），于是「异常」页签被渲染、
 * 可点击，却因缺少筛选分支而永远为空——注释的错误前提掩盖了缺陷。</p>
 */

/** 当前选中的数据源；未显式选择或所选项已不存在时回落到第一条 */
const current = computed<DataSourceInfo | null>(() => {
  if (systemSelected.value) {
    return SYSTEM_DATASOURCE;
  }
  if (!list.value.length) {
    return null;
  }
  return list.value.find(item => item.id === currentId.value) ?? list.value[0];
});

/**
 * 系统数据源（应用主库 / 默认主数据源）最近一次本页检测结果。
 *
 * <p>它不在台账里，后端 {@code POST /ms/datasource/0/test} 走宿主的 DataSource Bean
 * 探活、不回写台账，所以结果只能留在本页展示（最近测试 / 延迟 / 版本）。</p>
 */
const systemTest = ref<DataSourceTestResult | null>(null);

/**
 * 当前详情实际访问的后端数据源 ID。
 *
 * <p>系统数据源没有台账行，测试 / 指标 / 操作日志统一用宿主默认主库哨兵 0。</p>
 */
const detailDatasourceId = computed<number | undefined>(() =>
  isSystemSource(current.value) ? 0 : current.value?.id,
);

/** 详情动作（测试连接 / 立即检测）是否正在执行：系统数据源按 id=0 记 */
const detailTesting = computed<boolean>(
  () => testing.value !== null && testing.value === detailDatasourceId.value,
);

/** 详情页「最近检测时间」：系统数据源取本页检测结果，其余读台账回写字段 */
const detailLastTestTime = computed<string>(() => {
  if (isSystemSource(current.value)) {
    return systemTest.value?.testedAt ?? "";
  }
  return current.value?.lastTestTime ?? "";
});

/** 详情页「连接延迟」毫秒数：系统数据源取本页检测结果 */
const detailConnectLatencyMs = computed<number | null>(() => {
  if (isSystemSource(current.value)) {
    return systemTest.value?.connectLatencyMs ?? null;
  }
  return current.value?.connectLatencyMs ?? null;
});

/** 详情页「会话延迟」毫秒数：系统数据源取本页检测结果 */
const detailSessionLatencyMs = computed<number | null>(() => {
  if (isSystemSource(current.value)) {
    return systemTest.value?.sessionLatencyMs ?? null;
  }
  return current.value?.sessionLatencyMs ?? null;
});

/** 左栏按状态和关键词过滤；类型通过资源分组呈现。 */
const filteredList = computed<DataSourceInfo[]>(() =>
  filterDataSources(list.value, statusKey.value, keyword.value),
);

/** 关系画布的数据源节点：应用主库和真实台账连接；Calcite 联邦作为关系汇点单独呈现。 */
const relationshipSources = computed<DataSourceInfo[]>(() => [
  SYSTEM_DATASOURCE,
  ...list.value.filter(item => !isCalciteSource(item)),
]);

/** 联邦节点只读取台账中保存的成员 ID，不推测或补造任何关系。 */
const relationshipFederations = computed(() =>
  list.value.filter(isCalciteSource).map((item, index) => {
    const memberIds = calciteMemberIds(item);
    const memberIndexes = memberIds
      .map(id => relationshipSources.value.findIndex(source => source.id === id))
      .filter(sourceIndex => sourceIndex >= 0)
      .filter((sourceIndex, index, indexes) => indexes.indexOf(sourceIndex) === index);
    return { item, index, memberIds, memberIndexes };
  }),
);

/** 画布连线：仅为台账 ID 可匹配到的真实成员绘制。 */
const relationshipLinks = computed(() =>
  relationshipFederations.value.flatMap(federation =>
    federation.memberIndexes.map(sourceIndex => ({
      key: `${federation.item.id ?? federation.item.name}-${sourceIndex}`,
      sourceIndex,
      federationIndex: federation.index,
    })),
  ),
);

/** 只适配展示数据；成员规则与连线来源仍以服务端保存的成员 ID 为准。 */
const relationshipNodeId = (item: DataSourceInfo) => isSystemSource(item) ? "system" : `source-${item.id}`;
const relationshipNodeTypes = computed<FlowNodeTypeDef[]>(() => [
  ...Object.entries(TYPE_META).map(([type, meta]) => ({ type, label: meta.label, color: meta.color })),
  { type: "federation", label: "Calcite 联邦", color: "var(--metric-message)" },
]);
/**
 * 关系画布布局：台账连接数会长到十几条，单列排布会被 fit 缩成一条竖线（两侧大片空白），
 * 因此按「接近正方形的网格」铺开，联邦节点单独占右侧一列（连线从左到右）。
 */
const REL_COL_W = 236;
const REL_ROW_H = 104;
const REL_COLS_MAX = 4;
const REL_GRID_LEFT = 60;
const REL_GRID_TOP = 60;
const REL_FED_GAP = 140;

const relationshipGraphData = computed<FlowGraphData>(() => {
  const sources = relationshipSources.value;
  const federations = relationshipFederations.value;
  const cols = Math.max(1, Math.min(REL_COLS_MAX, Math.ceil(Math.sqrt(Math.max(1, sources.length)))));
  const federationsX = REL_GRID_LEFT + cols * REL_COL_W + REL_FED_GAP;
  return {
    nodes: [
      ...sources.map((source, index) => ({
        id: relationshipNodeId(source), type: source.type, label: source.name,
        x: REL_GRID_LEFT + (index % cols) * REL_COL_W,
        y: REL_GRID_TOP + Math.floor(index / cols) * REL_ROW_H,
        data: { presentation: {
          summary: `${sourceTypeChip(source)} · ${formatAddress(source)}`,
          badges: [isSystemSource(source) ? "内置" : datasourceStatusTextOf(source)],
        } },
      })),
      ...federations.map(federation => ({
        id: relationshipNodeId(federation.item), type: "federation", label: federation.item.name,
        x: federationsX, y: REL_GRID_TOP + federation.index * REL_ROW_H,
        data: { presentation: {
          summary: `${federation.memberIds.length} 个已配置成员 · ${federation.memberIndexes.length} 个可见连接`,
        } },
      })),
    ],
    edges: relationshipLinks.value.map(link => ({
      id: link.key,
      from: relationshipNodeId(relationshipSources.value[link.sourceIndex]),
      to: relationshipNodeId(relationshipFederations.value[link.federationIndex].item),
      fromPort: "right", toPort: "left", kind: "condition",
    })),
  };
});
const relationshipGraphRef = ref<{ fit: () => void } | null>(null);
let relationshipNeedsFit = true;
const fitInitialRelationshipGraph = async () => {
  await nextTick();
  if (!relationshipListReady.value || !relationshipNeedsFit || !relationshipGraphRef.value) return;
  relationshipGraphRef.value.fit();
  relationshipNeedsFit = false;
};
const onRelationshipReady = () => {
  relationshipNeedsFit = true;
  void fitInitialRelationshipGraph();
};
const onRelationshipNodeClick = (node: FlowNode) => {
  const source = [SYSTEM_DATASOURCE, ...list.value].find(item => relationshipNodeId(item) === node.id);
  if (source) selectSource(source);
};

/**
 * 左栏滚动分页：全量 filteredList 留在内存，只挂载前 railLimit 条，滚到底或点击
 * 列表末尾的「还有 N 条」再追加一批，避免大台账一次性铺出全部 DOM。
 * 计数 / 全选 / 选中态仍走全量 filteredList，不受渲染上限影响。
 */
const RAIL_PAGE = 30;
const railLimit = ref(RAIL_PAGE);
const pagedList = computed<DataSourceInfo[]>(() => filteredList.value.slice(0, railLimit.value));
const groupedSources = computed(() => {
  const groups = new Map<string, DataSourceInfo[]>();
  for (const item of pagedList.value) {
    const members = groups.get(item.type) ?? [];
    members.push(item);
    groups.set(item.type, members);
  }
  return [...groups.entries()].map(([type, items]) => {
    const counts = statusCounts(items);
    return {
      type,
      label: typeMeta(type).label,
      items,
      online: counts.online,
      abnormal: counts.abnormal,
      offline: counts.offline,
    };
  });
});
watch(() => current.value?.type, type => {
  if (type && collapsedTypes.value.has(type)) toggleTypeGroup(type);
});
const railHiddenCount = computed(() => Math.max(0, filteredList.value.length - pagedList.value.length));
const loadMoreRail = () => {
  railLimit.value = Math.min(filteredList.value.length, railLimit.value + RAIL_PAGE);
};
const onRailScroll = (e: Event) => {
  const el = e.target as HTMLElement;
  // 筛选 / 数据变化重置批次时容器已归顶（scrollTop=0），DOM 收缩派生的钳制 scroll
  // 不能算触底，否则 railLimit 会被立刻推回全量、首批语义失效。
  if (el.scrollTop <= 0) return;
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 24) loadMoreRail();
};
// 筛选 / 台账变化后回到首批，避免沿用上一批的渲染上限。
// 同步把滚动容器归顶：DOM 从「已铺 N 行」缩短成「首批 30 行」时，浏览器会钳制
// 残留的 scrollTop 并派发一次原生 scroll，若不归顶会被 onRailScroll 当成触底、
// 立刻把 railLimit 推回全量，「筛选后回到首批」的语义就失效了（人眼验收真实复现）。
const railListRef = ref<HTMLElement | null>(null);
watch(filteredList, () => {
  railLimit.value = RAIL_PAGE;
  if (railListRef.value) railListRef.value.scrollTop = 0;
});

/** 左栏状态过滤项与计数；三类互斥可加（online + abnormal + offline === all） */
const sourceCounts = computed(() => statusCounts(list.value));

/** 异常聚合：按类型汇总启用中最近测试失败的数据源（原因文案后端未返回，不臆造分因） */
const abnormalGroups = computed(() => {
  const groups = new Map<string, { type: string; label: string; count: number; names: string[]; latestTestTime?: string | null }>();
  for (const item of list.value) {
    if (!isAbnormal(item)) continue;
    const type = item.type || "未知类型";
    const row = groups.get(type) ?? { type, label: typeMeta(type).label, count: 0, names: [], latestTestTime: null as string | null };
    row.count++;
    if (row.names.length < 3) row.names.push(item.name);
    if (item.lastTestTime && (!row.latestTestTime || item.lastTestTime > row.latestTestTime)) {
      row.latestTestTime = item.lastTestTime;
    }
    groups.set(type, row);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count);
});
const statusFilters = computed<StatusFilterItem[]>(() => {
  const counts = sourceCounts.value;
  return [
    { key: "all", label: "全部", color: "var(--brand-500, var(--el-color-primary))", count: counts.all },
    { key: "online", label: "在线", color: "var(--status-success, var(--el-color-success))", count: counts.online },
    { key: "abnormal", label: "异常", color: "var(--status-warning, var(--el-color-warning))", count: counts.abnormal },
    { key: "offline", label: "离线", color: "var(--status-error, var(--el-color-danger))", count: counts.offline },
  ];
});

/**
 * 「操作日志」页签入口开关。
 *
 * <p>2026-10-26 验收通过：后端 {@code GET /ms/datasource/oper-log/{id}} 返回真实数据
 * （实测 4 条 TOGGLETOP/TEST/DELETE），面板能渲染、能按操作码过滤、能翻页，
 * 因此放开入口（页签条 + 概览里的「查看操作日志」按钮同时出现）。</p>
 *
 * <p>已知限制：操作人来自令牌还原（{@code AuthClientExecute.getUserResult}），
 * 而令牌→用户的映射在进程内存里 —— <b>应用重启后、用户重新登录前，新写日志的
 * 操作人为空</b>。其余字段（动作/对象/结果/耗时/IP）不受影响。</p>
 */
const OPER_LOG_ENTRY_VISIBLE = true;

/** 右栏页签定义：内置页签 + 宿主注入页签（extraTabs 追加在后面）；系统数据源无 SSH 隧道 */
const tabItems = computed<ReTabItem[]>(() => [
  { name: "overview", label: "概览" },
  { name: "connection", label: "连接配置" },
  ...(isSystemSource(current.value) ? [] : [{ name: "tunnel", label: "SSH 隧道" }]),
  { name: "metrics", label: "监控指标" },
  ...(OPER_LOG_ENTRY_VISIBLE ? [{ name: "logs", label: "操作日志" }] : []),
  ...props.extraTabs,
]);

/** 概览「运行状态」卡片文案：与左栏三态口径同源（正常 / 异常 / 已停用） */
const runtimeText = computed<string>(() => {
  const item = current.value;
  if (!item) {
    return "—";
  }
  if (isAbnormal(item)) {
    return "异常";
  }
  return isEnabled(item) ? "正常" : "已停用";
});

/** 详情头状态徽标文案：与左栏三态口径同源（在线 / 异常 / 已停用） */
const detailBadgeText = computed<string>(() => {
  const item = current.value;
  if (!item) {
    return "—";
  }
  if (isSystemSource(item)) {
    return "系统内置";
  }
  if (isAbnormal(item)) {
    return "异常";
  }
  return isEnabled(item) ? "在线" : "已停用";
});

/** 详情头状态徽标样式：is-on 在线 / is-warn 异常 / is-off 已停用 */
const detailBadgeClass = computed<string>(() => {
  const item = current.value;
  if (!item) {
    return "is-off";
  }
  if (isSystemSource(item)) {
    return "is-on";
  }
  if (isAbnormal(item)) {
    return "is-warn";
  }
  return isEnabled(item) ? "is-on" : "is-off";
});

/** 毫秒数转卡片文案；无值时统一显示占位符，避免出现 0ms 误导 */
function formatLatency(value?: number | null): string {
  const cost = costMs(value);
  return cost == null ? "—" : formatDuration(cost);
}

/** 连接延迟卡片值：后端点「测试连接」时回写台账；系统数据源取本页检测结果 */
const connectLatencyText = computed<string>(() => formatLatency(detailConnectLatencyMs.value));

/** 会话延迟卡片值 */
const sessionLatencyText = computed<string>(() => formatLatency(detailSessionLatencyMs.value));

/** 趋势面板图例里的最近一次延迟：取后端最近回写的真实探测值。 */
const latencyLegendText = computed<string>(() => {
  const v = detailConnectLatencyMs.value;
  return typeof v === "number" ? `${v}ms` : "-";
});

/** 最近测试是否已过期：超过 24 小时仍显示「在线」会误导，详情头改为琥珀色提示。 */
const lastTestStale = computed<boolean>(() => {
  const raw = detailLastTestTime.value;
  if (!raw) return false;
  const ts = Date.parse(raw.replace(" ", "T"));
  return Number.isFinite(ts) && Date.now() - ts > 24 * 60 * 60 * 1000;
});
const lastTestStaleText = computed<string>(() => (lastTestStale.value ? "数据可能已过期，请重新测试" : ""));

/** 地址展示：host(:port)；缺省时回落占位符 */
const formatAddress = (item: DataSourceInfo): string => {
  if (isSystemSource(item)) {
    return "平台内置 · 无需配置";
  }
  // Calcite 合并记录没有单一主机：显示成员数，比孤零零的占位符更有信息量
  if (isCalciteSource(item)) {
    const ids = calciteMemberIds(item);
    return ids.length ? `联邦查询 · ${ids.length} 个成员库` : "联邦查询";
  }
  // DuckDB 是单文件库：没有主机与端口，卡片上的「地址」就是磁盘路径。
  // 不特殊处理的话会渲染出一个孤零零的冒号（host 空 + port 空）。
  // file（本地表格文件即表）同理：没有主机端口，地址直接显示文件路径。
  if (item.type === "duckdb" || item.type === "file") {
    return item.database?.trim() || "—";
  }
  if (!item.host) {
    return "—";
  }
  return item.port != null ? `${item.host}:${item.port}` : item.host;
};

watch([relationshipListReady, relationshipGraphData], () => void fitInitialRelationshipGraph(), { flush: "post" });

/** 概览「连接配置」键值行（地址 / 配置路径 / 用户 / 备注 / 来源类型） */
const configRows = computed<DatasourceDetailRow[]>(() => {
  const item = current.value;
  if (!item) {
    return [];
  }
  // 系统数据源（应用主库 / 默认主数据源）：没有台账行，展示平台内置口径与本次检测到的版本
  if (isSystemSource(item)) {
    return [
      { label: "地址", value: formatAddress(item), mono: true },
      { label: "版本", value: systemTest.value?.version || "—", mono: false },
      { label: "配置路径", value: "平台内置（部署侧维护）", mono: true },
      { label: "用户", value: "—", mono: false },
      { label: "备注", value: item.remark || "平台内置系统数据源", mono: false },
      { label: "来源类型", value: typeMeta(item.type).label, mono: false },
    ];
  }
  // 版本行口径（两类语义，各存各的，互不串台）：
  //  - influxdb：台账存用户选的大版本 2/3（决定走 Flux 还是 InfluxQL）；
  //  - 其余类型：台账存「立即检测」探测到的服务端版本（MySQL 8.4.13 / ClickHouse 24.8.14.39）。
  // 曾经这里读的是前端一个会话级 ref：切数据源不重置，于是检测过 ClickHouse 之后
  // 点任何别的源都显示 ClickHouse 的版本 —— 现在统一读台账，切谁显示谁的。

  const versionText = versionLabel(item);
  const calciteIds = calciteMemberIds(item);
  return [
    { label: "地址", value: formatAddress(item), mono: true },
    { label: "版本", value: versionText, mono: false },
    {
      label: isCalciteSource(item) ? "成员" : "配置路径",
      value: isCalciteSource(item)
        ? calciteIds.length
          ? `${calciteIds.length} 个成员库`
          : "—"
        : item.database || "—",
      mono: true
    },
    { label: "用户", value: item.username || "—", mono: false },
    { label: "备注", value: item.remark || "—", mono: false },
    { label: "来源类型", value: typeMeta(item.type).label, mono: false },
  ];
});

/** 「连接配置」页签的完整参数行（只用现有字段，不新造接口） */
const connectionRows = computed<DatasourceDetailRow[]>(() => {
  const item = current.value;
  if (!item) {
    return [];
  }
  // 系统数据源（应用主库 / 默认主数据源）：没有台账行，数据源 ID 用宿主默认主库哨兵 0
  if (isSystemSource(item)) {
    return [
      { label: "数据源 ID", value: "0（默认主数据源）", mono: true },
      { label: "地址", value: formatAddress(item), mono: true },
      { label: "版本", value: systemTest.value?.version || "—", mono: false },
      { label: "配置路径", value: "平台内置（部署侧维护）", mono: true },
      { label: "用户", value: "—", mono: false },
      { label: "驱动类", value: "—", mono: true },
      { label: "状态", value: "启用（系统内置）", mono: false },
      { label: "备注", value: item.remark || "平台内置系统数据源", mono: false },
      { label: "创建时间", value: "—", mono: true, time: "" },
      { label: "更新时间", value: "—", mono: true, time: "" },
    ];
  }
  // 版本口径与概览一致，统一从台账字段取（influxdb 是 2/3，其余是探测到的服务端版本）
  const versionText = versionLabel(item);
  const calciteIds = calciteMemberIds(item);
  return [
    { label: "数据源 ID", value: item.id != null ? String(item.id) : "—", mono: true },
    { label: "地址", value: isCalciteSource(item) ? formatAddress(item) : item.type === "duckdb" || item.type === "file" ? "本地文件（无主机端口）" : formatAddress(item), mono: item.type !== "duckdb" && item.type !== "file" },
    { label: "版本", value: versionText, mono: false },
    { label: isCalciteSource(item) ? "成员" : item.type === "duckdb" ? "库文件路径" : item.type === "file" ? "表格文件路径" : "配置路径", value: isCalciteSource(item) ? (calciteIds.length ? `${calciteIds.length} 个成员库` : "—") : item.database || "—", mono: true },
    { label: "用户", value: item.username || "—", mono: false },
    { label: "驱动类", value: item.driverClassName || "—", mono: true },
    { label: "状态", value: item.status === 0 ? "已停用" : "启用", mono: false },
    { label: "备注", value: item.remark || "—", mono: false },
    { label: "创建时间", value: item.createTime || "—", mono: true, time: item.createTime },
    { label: "更新时间", value: item.updateTime || "—", mono: true, time: item.updateTime },
  ];
});

/** 左栏选中数据源（按 id 定位，列表刷新后仍能保持选中） */
const selectSource = (item: DataSourceInfo) => {
  systemSelected.value = isSystemSource(item);
  currentId.value = item.id ?? null;
  // 系统数据源没有 SSH 隧道页签：从别的数据源的隧道页切过来时回落概览
  if (isSystemSource(item) && activeTab.value === "tunnel") {
    activeTab.value = "overview";
  }
  syncSelectedSourceToUrl(item);
  openWorkspaceTab("details");
  // 系统数据源不走 SPI 能力探测（无台账 id，也不需要进程/慢查询入口）
  if (!isSystemSource(item)) {
    // 顺手预取 SPI 能力清单：右键菜单打开时通常已经拿到结果，不会先闪一下兜底项
    void probeCapabilities(item);
  }
};

/**
 * 把左栏选中项写回地址栏（应用主库不写 datasourceId）。
 *
 * <p>刷新后地址栏上的 datasourceId 仍在，选中项从 URL 还原 —— 不用重新点一次。
 * 走 router.replace 让路由层的 stringifyQuery 加密，地址栏里只见密文。
 * 路径固定用当前 route.path（列表页本身），只改 query。</p>
 */
const syncSelectedSourceToUrl = (item: DataSourceInfo): void => {
  // 应用主库（本机数据源）用 datasourceId=0 表示：刷新后据此还原「选中本机主库」，
  // 不再因为清掉参数而回落到台账第一条。
  const target = isSystemSource(item) ? 0 : Number(item.id ?? 0);
  const existing = Number(route.query.datasourceId);
  const existingTab = String(route.query.detailTab ?? "");
  if ("datasourceId" in route.query && existing === target && existingTab === activeTab.value) return;
  const query: LocationQueryRaw = { ...(route.query ?? {}) };
  query.datasourceId = String(target);
  // 连接档案页签同步进地址栏：刷新后停在同一页签，不再回落概览。
  query.detailTab = activeTab.value;
  void router.replace({ path: route.path, query }).catch(() => {
    // 地址栏回写失败（如浏览器历史已关）不影响页面继续工作
  });
};

/**
 * 头部「更多」命令分发。
 *
 * 头部合并了原先的「面包屑行」与「详情头卡」，两处的操作都收进这一个下拉：
 * - refresh：页面级（刷新列表），未选中数据源时也要可用
 * - drivers：驱动库管理（全局能力），未选中数据源时也要可用
 * - schema / edit / delete：依赖选中项，交给既有的 runCardCommand 复用
 */
const runHeadCommand = (cmd: string) => {
  if (cmd === "refresh") {
    void load();
    return;
  }
  if (cmd === "drivers") {
    openDriverLib();
    return;
  }
  if (!current.value) {
    return;
  }
  runCardCommand(cmd, current.value);
};

/* ==================== SSH 隧道（高级配置） ==================== */

/** 隧道表单：字段与后端 DataSourceTunnelDTO 一一对应 */
interface TunnelForm {
  /** 已存在的隧道 ID；null 表示还没配过隧道 */
  id: number | null;
  name: string;
  /** LOCAL 本地转发(-L) / REMOTE 反向转发(-R) / DYNAMIC 动态 SOCKS5 */
  type: string;
  sshHost: string;
  sshPort: number | null;
  sshUsername: string;
  /** PASSWORD 口令 / KEY 私钥 */
  sshAuthType: string;
  /** 口令：查询接口不回显，留空表示沿用库里已存的值 */
  sshPassword: string;
  /** 私钥：PEM 文本或私钥文件路径（查询接口会回显） */
  sshPrivateKey: string;
  /** 私钥口令：同样不回显，留空即不改 */
  sshPassphrase: string;
  /** 本地端口；null = 由后端自动分配 */
  localPort: number | null;
  remoteHost: string;
  remotePort: number | null;
  bindAddress: string;
  /** 1 启用 / 0 停用 */
  status: number;
}

/** 空表单：默认值与后端一致（LOCAL + 口令认证 + 停用） */
const emptyTunnel = (): TunnelForm => ({
  id: null,
  name: "",
  type: "LOCAL",
  sshHost: "",
  sshPort: 22,
  sshUsername: "",
  sshAuthType: "PASSWORD",
  sshPassword: "",
  sshPrivateKey: "",
  sshPassphrase: "",
  localPort: null,
  remoteHost: "",
  remotePort: null,
  bindAddress: "",
  status: 0,
});

const tunnel = ref<TunnelForm>(emptyTunnel());
const tunnelLoading = ref(false);
const tunnelSaving = ref(false);

const TUNNEL_TYPES = [
  { label: "本地转发 (-L)", value: "LOCAL" },
  { label: "反向转发 (-R)", value: "REMOTE" },
  { label: "动态 SOCKS5 (-D)", value: "DYNAMIC" }
];
const TUNNEL_AUTHS = [
  { label: "口令", value: "PASSWORD" },
  { label: "私钥", value: "KEY" }
];
/** DYNAMIC 走 SOCKS5 代理，不指定远端目标 */
const tunnelIsDynamic = computed(() => tunnel.value.type === "DYNAMIC");
const tunnelIsKeyAuth = computed(() => tunnel.value.sshAuthType === "KEY");

/**
 * 读当前数据源的隧道配置。
 *
 * <p>后端未配置时 data 为 null，表单落到空表单而不是报错：一个数据源
 * 允许没有隧道，未配置是正常状态而非异常。</p>
 *
 * @param id 数据源 ID
 */
const loadTunnel = async (id: number) => {
  tunnelLoading.value = true;
  try {
    const data = await fetchDatasourceTunnel(id);
    if (!data) {
      tunnel.value = emptyTunnel();
      return;
    }
    tunnel.value = {
      id: data.id ?? null,
      name: data.name ?? "",
      type: data.type || "LOCAL",
      sshHost: data.sshHost ?? "",
      sshPort: data.sshPort ?? 22,
      sshUsername: data.sshUsername ?? "",
      sshAuthType: data.sshAuthType || "PASSWORD",
      // 口令类字段查询接口不回显，这里留空，保存时后端按「空=不改」处理
      sshPassword: "",
      sshPrivateKey: data.sshPrivateKey ?? "",
      sshPassphrase: "",
      localPort: data.localPort ?? null,
      remoteHost: data.remoteHost ?? "",
      remotePort: data.remotePort ?? null,
      bindAddress: data.bindAddress ?? "",
      status: data.status ?? 0
    };
  } catch (e) {
    message.error(`读取隧道配置失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    tunnelLoading.value = false;
  }
};

/** 保存隧道；校验口径与后端 validate 保持一致（后端拒绝的这里先拦下） */
const saveTunnel = async () => {
  const id = current.value?.id;
  if (id == null) {
    return;
  }
  const f = tunnel.value;
  if (!f.sshHost.trim()) {
    message.warning("请填写 SSH 服务器地址");
    return;
  }
  if (!f.sshUsername.trim()) {
    message.warning("请填写 SSH 用户名");
    return;
  }
  if (!tunnelIsDynamic.value) {
    if (!f.remoteHost.trim()) {
      message.warning("请填写远端目标主机（数据库地址）");
      return;
    }
    if (!f.remotePort || f.remotePort <= 0) {
      message.warning("请填写远端目标端口");
      return;
    }
  }
  if (tunnelIsKeyAuth.value && !f.sshPrivateKey.trim()) {
    message.warning("私钥认证请填写私钥（PEM 文本或私钥文件路径）");
    return;
  }
  tunnelSaving.value = true;
  try {
    await saveDatasourceTunnel(id, { ...f } as Partial<DataSourceTunnel>);
    message.success("隧道配置已保存");
    await loadTunnel(id);
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    tunnelSaving.value = false;
  }
};

/** 删除隧道：删除后该数据源的连接测试改为直连 */
const removeTunnel = async () => {
  const id = current.value?.id;
  if (id == null) {
    return;
  }
  try {
    await message.confirm("删除后该数据源的连接测试将直连目标库（内网不可达时会失败），确定删除？", "删除隧道");
  } catch {
    return;
  }
  tunnelSaving.value = true;
  try {
    await deleteDatasourceTunnel(id);
    message.success("隧道已删除");
    await loadTunnel(id);
  } catch (e) {
    message.error(`删除失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    tunnelSaving.value = false;
  }
};

/**
 * 隧道配置只属于「SSH 隧道」页签，跟着页签按需加载。
 *
 * <p>串在「选中数据源变化」上即时预取是不对的：一进数据源页、每选一条数据源都会
 * 发一次 {@code GET /ms/datasource/tunnel/{id}}，哪怕用户从头到尾没打开过隧道页签。
 * 后端没有隧道能力时这条请求直接 500，控制台飘红，而用户当前看的「概览」页签
 * 与它毫无关系 —— 现象就是「点开主页，隧道页的接口也在加载」。</p>
 *
 * <p>改为同时观察「选中项 + 当前页签」：只有真的停在隧道页签时才读；停在别的页签
 * 不预取；切到隧道页签或在该页签下换数据源时读一份新的。{@code loadTunnel} 自己不做
 * 缓存，所以页签每次进入都拿到最新配置。</p>
 */
watch(
  [() => current.value?.id ?? null, () => activeTab.value] as const,
  ([id, tab]) => {
    if (id == null) {
      tunnel.value = emptyTunnel();
      return;
    }
    if (tab !== "tunnel") {
      return;
    }
    void loadTunnel(id);
  },
  { immediate: true }
);

onMounted(load);
</script>

<template>
  <div class="ds">
    <div class="ds-layout">
      <!-- 左栏与主机资产页同构：固定工具头、分组资源列表、底部折叠。 -->
      <aside class="ds-side" :class="{ 'is-collapsed': railCollapsed }" :style="{ width: railCollapsed ? undefined : `${railWidth}px` }" aria-label="数据源资源目录">
        <div v-if="railCollapsed" class="ds-rail-strip">
          <button type="button" class="ds-rail-strip__count" aria-label="展开数据源列表" @click="toggleRail"><b>{{ filteredList.length }}</b><span>/{{ list.length }}</span></button>
          <span class="ds-rail-strip__dots"><i class="is-online" :title="`在线 ${sourceCounts.online}`" /><i class="is-abnormal" :title="`异常 ${sourceCounts.abnormal}`" /><i class="is-offline" :title="`离线 ${sourceCounts.offline}`" /></span>
          <span class="ds-rail-strip__gap" />
          <button type="button" class="ds-rail-tool" aria-label="展开资源目录" @click="toggleRail"><ReIcon name="ArrowRight" :size="12" /></button>
        </div>
        <div v-show="!railCollapsed" class="ds-rail-head">
          <div class="ds-rail-head__row">
            <span class="ds-rail-head__title">资源目录</span>
            <span class="ds-rail-head__count">{{ filteredList.length }}<i>/{{ list.length }}</i></span>
            <span class="ds-rail-head__gap" />
            <button type="button" class="ds-rail-tool" :class="{ 'is-on': batchMode }" aria-label="批量选择数据源" :aria-pressed="batchMode" title="批量选择数据源" @click="toggleBatchMode"><ReIcon name="Select" :size="12" /></button>
            <button type="button" class="ds-rail-tool" aria-label="刷新数据源列表" title="刷新列表" :disabled="loading" @click="load()"><ReIcon name="RefreshRight" :size="12" /></button>
            <button
              type="button"
              class="ds-rail-tool"
              :class="{ 'is-on': Object.keys(cdcStates).length > 0 }"
              aria-label="批量探测 CDC 能力"
              :title="cdcBatchTip"
              :disabled="!cdcProbeTargets.length || cdcBatchProbing"
              @click="probeAllCdc"
            >
              <span v-if="cdcBatchProbing" class="ds-rail-tool__spin"><ReIcon name="Loading" :size="12" /></span>
              <ReIcon v-else name="Aim" :size="12" />
            </button>
            <button type="button" class="ds-rail-tool is-primary" aria-label="添加数据源" title="添加数据源" @click="openCreate"><ReIcon name="Plus" :size="12" /></button>
          </div>
            <ReInput
              v-model="keyword"
              class="ds-side__search"
              prefix-icon="Search"
              placeholder="搜索名称 / 地址 / 类型"
              clearable
            />
          <div class="ds-rail-filters" role="group" aria-label="按状态过滤数据源">
            <button v-for="filter in statusFilters" :key="filter.key" type="button" class="ds-rail-chip" :class="{ 'is-active': statusKey === filter.key }" :aria-pressed="statusKey === filter.key" @click="statusKey = filter.key"><span>{{ filter.label }}</span><b>{{ filter.count }}</b></button>
          </div>
          <div v-if="abnormalGroups.length" class="ds-rail-abnormal" aria-label="异常数据源聚合">
            <button
              v-for="group in abnormalGroups"
              :key="group.type"
              type="button"
              class="ds-rail-abnormal__item"
              :title="`${group.label}：${group.names.join('、')}${group.count > group.names.length ? ` 等 ${group.count} 条` : ''}${group.latestTestTime ? `；最近测试 ${group.latestTestTime}` : ''}`"
              @click="statusKey = 'abnormal'"
            >
              <span>{{ group.label }}异常 {{ group.count }}</span>
              <small>{{ group.names.join('、') }}{{ group.count > group.names.length ? ` 等 ${group.count} 条` : "" }}</small>
            </button>
          </div>

          <!-- 批量操作条：批量模式下固定显示，随勾选数量联动；
               右键菜单「完成批量选择」或批量条右侧 ✕ 都会退出批量模式并清空勾选。 -->
          <div v-if="batchMode" class="ds-side__batch">
            <span class="ds-side__batch-text">
              已选 {{ selectionIds.size }} 个
              <button type="button" class="ds-side__batch-all" @click="toggleSelectAll">
                {{ allVisibleSelected ? "取消全选" : "全选本页" }}
              </button>
            </span>
            <span class="ds-side__batch-ops">
              <ReButton icon="Top" :show-text="true" size="small" :disabled="selectionIds.size === 0" @click="batchToggleTop(true)">批量置顶</ReButton>
              <ReButton icon="Connection" :show-text="true" size="small" :disabled="selectionIds.size === 0" :loading="batchTesting" @click="batchTest">批量测试</ReButton>
              <ReButton icon="Open" :show-text="true" size="small" :disabled="selectionIds.size === 0" :loading="batchTogglingStatus" @click="batchToggleStatus(true)">批量启用</ReButton>
              <ReButton icon="TurnOff" :show-text="true" size="small" :disabled="selectionIds.size === 0" :loading="batchTogglingStatus" @click="batchToggleStatus(false)">批量停用</ReButton>
              <ReButton icon="Delete" :show-text="true" size="small" type="danger" plain :disabled="selectionIds.size === 0" @click="batchRemove">批量删除</ReButton>
              <button type="button" class="ds-side__batch-close" title="退出批量" @click="toggleBatchMode">
                <ReIcon name="Close" :size="12" />
              </button>
            </span>
          </div>

        </div>
        <!-- 系统条目与台账分组共用滚动区，不参与台账筛选和批量操作。 -->
        <div v-show="!railCollapsed" ref="railListRef" class="ds-side__list" @scroll="onRailScroll">
          <div class="ds-rail-group__label">系统数据源</div>
          <div class="ds-item-row ds-item-row--system">
            <button
              type="button"
              class="ds-item"
              :class="{ 'is-active': current === SYSTEM_DATASOURCE }"
              :aria-pressed="current === SYSTEM_DATASOURCE"
              @click="selectSource(SYSTEM_DATASOURCE)"
              @contextmenu.prevent="onItemContextMenu($event, SYSTEM_DATASOURCE)"
            >
              <span class="ds-item__icon" :style="{ '--tile': typeMeta('app').color }">
                <b class="ds-mark">{{ typeMeta('app').mark }}</b>
              </span>
              <span class="ds-item__body">
                <span class="ds-item__row">
                  <b class="ds-item__name" :title="SYSTEM_DATASOURCE.name">{{ SYSTEM_DATASOURCE.name }}</b>
                </span>
                <span class="ds-item__addr mono">{{ formatAddress(SYSTEM_DATASOURCE) }}</span>
              </span>
              <i class="ds-item__dot is-online" title="系统内置" aria-hidden="true" />
            </button>
          </div>

            <ReSkeleton v-if="loading && !list.length" class="ds-side__skeleton" :rows="5" animated />
            <ReEmpty v-else-if="!filteredList.length" description="暂无匹配的数据源" :image-size="60" />
            <template v-else>
              <section v-for="group in groupedSources" :key="group.type" class="ds-rail-group">
                <button type="button" class="ds-rail-group__head" :aria-expanded="!collapsedTypes.has(group.type)" @click="toggleTypeGroup(group.type)">
                  <ReIcon :name="collapsedTypes.has(group.type) ? 'ArrowRight' : 'ArrowDown'" :size="11" />
                  <i class="ds-rail-group__dot" :style="{ background: typeMeta(group.type).color }" />
                  <span>{{ group.label }}</span><small><b>{{ group.online }}</b>/{{ group.items.length }}<span v-if="group.abnormal" class="ds-rail-group__abnormal"> · 异常 {{ group.abnormal }}</span><span v-if="group.offline" class="ds-rail-group__offline"> · 离线 {{ group.offline }}</span></small>
                </button>
                <template v-if="!collapsedTypes.has(group.type)">
              <div
                v-for="item in group.items"
                :key="item.id ?? item.name"
                class="ds-item-row"
                :class="{
                  'is-batch': batchMode,
                  'is-checked': batchMode && (item.id ?? -1) !== -1 && selectionIds.has(item.id ?? -1),
                }"
              >
                <!-- 批量勾选框：视觉落在卡片内部左上角，DOM 保持在按钮外，避免 button 内嵌 input -->
                <ElCheckbox
                  v-if="batchMode"
                  class="ds-item-row__check"
                  :model-value="(item.id ?? -1) !== -1 && selectionIds.has(item.id ?? -1)"
                  :aria-label="`勾选 ${item.name}`"
                  @change="toggleSelection(item.id)"
                />
                <button
                  type="button"
                  class="ds-item"
                  :class="{ 'is-active': current === item, 'is-batch': batchMode }"
                  :aria-pressed="current === item"
                  @click="selectSource(item)"
                  @contextmenu.prevent="onItemContextMenu($event, item)"
                >
                  <span class="ds-item__icon" :style="{ '--tile': typeMeta(item.type).color }">
                    <svg
                      v-if="typeBrand(item.type)" viewBox="0 0 24 24" fill="currentColor" class="ds-brand"
                      aria-hidden="true"
                    >
                      <path :d="typeBrand(item.type)" />
                    </svg>
                    <b v-else class="ds-mark">{{ typeMeta(item.type).mark }}</b>

                  </span>
                  <span class="ds-item__body">
                    <span class="ds-item__row">
                      <b class="ds-item__name" :title="item.name">{{ item.name }}</b>
                      <span v-if="item.topFlag === 1" class="ds-item__pin" title="已置顶">顶</span>
                      <span v-if="item.sharedCollect === 1" class="ds-item__pin ds-item__pin--shared" title="已共享给采集平台">采</span>
                      <span
                        v-if="cdcBadgeOf(item)"
                        class="ds-item__cdc"
                        :class="cdcBadgeOf(item)?.ok ? 'is-ok' : 'is-off'"
                        :title="cdcBadgeOf(item)?.title"
                      >CDC</span>
                    </span>
                    <span class="ds-item__addr mono">{{ formatAddress(item) }}<span v-if="lastTestRelativeOf(item)" class="ds-item__last-test"> · {{ lastTestRelativeOf(item) }}</span></span>
                  </span>
                  <span
                    v-if="latencyBadgeOf(item)"
                    class="ds-item__latency mono"
                    :title="latencyTitleOf(item)"
                  >{{ latencyBadgeOf(item) }}</span>
                  <span
                    class="ds-item__status"
                    :class="`is-${datasourceStatusKeyOf(item)}`"
                    :title="datasourceStatusTextOf(item)"
                  >{{ datasourceStatusTextOf(item) }}</span>
                  <i
                    class="ds-item__dot"
                    :class="`is-${datasourceStatusKeyOf(item)}`"
                    :title="datasourceStatusTextOf(item)"
                    aria-hidden="true"
                  />
                </button>
              </div>
                </template>
              </section>
              <button
                v-if="railHiddenCount > 0"
                type="button"
                class="ds-side__more"
                @click="loadMoreRail"
              >
                还有 {{ railHiddenCount }} 条 · 点击加载更多
              </button>
            </template>
          </div>

        <div v-show="!railCollapsed" class="ds-rail-foot">
          <span class="ds-rail-foot__summary" aria-label="数据源状态摘要"><span><i class="is-online" />{{ sourceCounts.online }} 在线</span><span><i class="is-abnormal" />{{ sourceCounts.abnormal }} 异常</span><span><i class="is-offline" />{{ sourceCounts.offline }} 离线</span></span>
          <button type="button" class="ds-rail-tool" aria-label="收起数据源列表" title="收起数据源列表" @click="toggleRail"><ReIcon name="ArrowLeft" :size="12" /></button>
        </div>

        <!-- 左栏数据源右键菜单（打开管理 / 编辑 / 删除）。
             右键时同步选中该项：不选中却对另一项做操作，是最容易让人误删的交互。 -->
        <DsmContextMenu
          v-model:visible="ctxMenu.visible"
          :x="ctxMenu.x"
          :y="ctxMenu.y"
          :items="ctxMenuItems"
          @select="onItemMenuSelect"
        />
      </aside>
      <ReRailSplit v-show="!railCollapsed" v-model:width="railWidth" class="ds-rail-split" storage-key="datasource.rail.width.v1" :min="240" :default-width="268" label="拖拽调整数据源列表宽度" />

      <!-- 查看数据库文档（后端 DocumentProvider 生成 HTML → blob URL → iframe 弹窗） -->
      <ReDialog
        v-model="dbDocVisible"
        :title="`数据库文档 · ${dbDocSource?.name ?? ''}`"
        width="1180px"
        class="ds-db-doc"
      >
        <div class="ds-db-doc__body">
          <div v-if="dbDocLoading" class="ds-db-doc__loading">文档生成中…</div>
          <p v-else-if="dbDocError" class="ds-db-doc__error">{{ dbDocError }}</p>
          <iframe
            v-else-if="dbDocUrl"
            :src="dbDocUrl"
            class="ds-db-doc__frame"
            title="数据库文档"
          />
        </div>
      </ReDialog>

      <!-- 跨库合并（Calcite 联邦查询）：非普通新增，独立弹窗收拢名称 + 成员勾选。
           成员过滤口径与后端校验一致：JDBC 家族、且不能是 app / calcite 本身。 -->
      <ReDialog v-model="mergeDialogVisible" title="跨库合并" width="560px" class="ds-merge-dialog">
        <div class="ds-merge">
          <ReFormItem label="合并数据源名称" required>
            <ReInput
              v-model="mergeName"
              :maxlength="60"
              placeholder="如 生产分析库（MySQL + ClickHouse）"
              clearable
            />
          </ReFormItem>

          <ReFormItem label="成员数据源" required>
            <p class="ds-merge__hint">
              选 2 个及以上 JDBC 族数据源组合成联邦查询（成员仍是独立数据源，
              此处只登记合并关系）。可合并成员：
            </p>
            <div class="ds-merge__members">
              <template v-if="mergeCandidates.length">
                <label v-for="member in mergeCandidates" :key="member.id ?? member.name" class="ds-merge__member">
                  <ElCheckbox
                    :model-value="member.id != null && mergeMemberIds.includes(member.id)"
                    :aria-label="`选择成员 ${member.name}`"
                    @change="toggleMergeMember(member.id)"
                  />
                  <span class="ds-merge__member-icon" :style="{ '--tile': typeMeta(member.type).color }">
                    <b class="ds-mark">{{ typeMeta(member.type).mark }}</b>
                  </span>
                  <span class="ds-merge__member-body">
                    <b>{{ member.name }}</b>
                    <span class="ds-merge__member-meta mono">{{ formatAddress(member) }}</span>
                  </span>
                </label>
              </template>
              <p v-else class="ds-merge__empty">
                暂无可合并成员：需要先创建至少一个 JDBC 族（JDBC / ClickHouse / DuckDB）数据源。
              </p>
            </div>
          </ReFormItem>
        </div>
        <template #footer>
          <ReButton class="ds-pill" @click="mergeDialogVisible = false"><template #icon><ReIcon name="Close" :size="12" /></template>取消</ReButton>
          <ReButton type="primary" class="ds-pill" :loading="mergeSaving" data-testid="ds-merge-submit" @click="submitMerge">
            <template #icon><ReIcon name="Check" :size="12" /></template>创建合并数据源
          </ReButton>
        </template>
      </ReDialog>

      <!-- 右栏：主机资产页同款工作区骨架，主视图由顶部页签切换。 -->
      <div class="ds-main">
        <ReTags
          v-model="activeWorkspaceTab"
          :tabs="workspaceTabs"
          layout="idea"
          header-only
          @close="closeWorkspaceTab"
          aria-label="数据中心工作区"
          class="ds-main__tabs"
        />

        <!-- 关系画布：目录与连接档案之间的联邦上下文。关系只来自台账保存的 Calcite 成员 ID，
             不在前端推断、补造或模拟连线；点击任一节点会复用左栏的选中逻辑。 -->
        <section v-if="activeWorkspaceTab === 'relationships'" class="ds-relations" aria-labelledby="ds-relations-title">
          <div class="ds-relations__head">
            <div>
              <div class="ds-section-kicker">数据关系</div>
              <h3 id="ds-relations-title" class="ds-relations__title">连接联邦画布</h3>
              <p class="ds-relations__hint">拖动空白处平移，滚轮缩放，点击节点查看连接档案</p>
            </div>
            <div class="ds-relations__summary" aria-label="联邦关系摘要">
              <span><i class="ds-relations__legend-dot ds-relations__legend-dot--source" />{{ relationshipSources.length }} 个连接</span>
              <span><i class="ds-relations__legend-dot ds-relations__legend-dot--federation" />{{ relationshipFederations.length }} 个联邦</span>
              <span><i class="ds-relations__legend-line" />{{ relationshipLinks.length }} 条成员关系</span>
              <ReButton icon="Connection" :show-text="true" size="small" :disabled="!!listLoadError || loading" :tip="listLoadError ? '数据源列表未加载成功，请先重试加载' : undefined" @click="openMergeDialog">创建联邦</ReButton>
              <ReButton v-if="runtimeHubAvailable" icon="Operation" :show-text="true" size="small" @click="openRuntimeHub">运行时管理</ReButton>
            </div>
          </div>

          <div
            class="ds-relations__canvas"
            role="group"
            aria-label="数据源与联邦关系图"
          >
            <ReFlowGraph
              ref="relationshipGraphRef"
              :data="relationshipGraphData"
              :node-types="relationshipNodeTypes"
              readonly
              :editable="false"
              :show-palette="false"
              :show-properties="false"
              :menu-items="[]"
              :wheel-zoom-requires-modifier="false"
              toolbar-visibility="always"
              toolbar-position="bottom"
              height="100%"
              @ready="onRelationshipReady"
              @node-click="onRelationshipNodeClick"
            />
            <div v-if="listLoadError" class="ds-relations__empty" role="alert">
              <ReIcon name="WarningFilled" :size="18" />
              <span>数据源列表加载失败：{{ listLoadError }}</span>
              <button type="button" class="ds-text-action" @click="load()">重新加载列表</button>
            </div>
            <div v-else-if="!relationshipFederations.length" class="ds-relations__empty">
              <ReIcon name="Connection" :size="18" />
              <span>尚未配置 Calcite 联邦关系</span>
              <button type="button" class="ds-text-action" :disabled="loading" @click="openMergeDialog">创建联邦关系</button>
            </div>

          </div>
        </section>

        <div v-else class="ds-main__detail">
        <div class="ds-selection" role="group" aria-label="当前连接与操作">
          <div class="ds-selection__subject">
            <strong :title="current?.name">{{ current?.name ?? "连接档案" }}</strong>
            <template v-if="current">
              <span class="ds-detail__chip" :style="{ '--tile': typeMeta(current.type).color }">{{ sourceTypeChip(current) }}</span>
              <span class="ds-detail__badge" :class="detailBadgeClass">
                <span class="ds-detail__badge-dot" />{{ detailBadgeText }}
              </span>
              <span v-if="detailLastTestTime" class="ds-detail__last-test mono" :class="{ 'is-stale': lastTestStale }" :title="lastTestStale ? `最近测试 ${detailLastTestTime}，已超过 24 小时，请重新测试` : `最近测试 ${detailLastTestTime}${detailConnectLatencyMs != null ? ` · 连接 ${detailConnectLatencyMs}ms` : ''}`">
                最近测试 <ReTime :value="detailLastTestTime" format="YYYY-MM-DD HH:mm:ss" :relative="true" /><template v-if="detailConnectLatencyMs != null"> · {{ connectLatencyText }}</template><span v-if="lastTestStale" class="ds-detail__stale">（{{ lastTestStaleText }}）</span>
              </span>
              <span v-else class="ds-detail__last-test">未测试</span>
            </template>
          </div>
          <div class="ds-selection__actions">
            <!-- 系统数据源（默认主数据源，id=0）同样可测：后端 doTest 对 0 走宿主的 DataSource Bean 探活 -->
            <ReButton v-if="current" icon="Lightning" :show-text="true" :loading="detailTesting" @click="test(current)">测试连接</ReButton>
            <ReButton v-if="current && hasManagerPage(current)" icon="View" :show-text="true" type="primary" @click="openManager(current)">打开管理</ReButton>
            <ElDropdown trigger="click" placement="bottom-end" @command="(cmd: string | number | object) => runHeadCommand(cmd as string)">
              <!-- 裸 el-button 避免 ReButton tooltip 与 ElDropdown 的 OnlyChild 嵌套。 -->
              <ReButton class="ds-head__more" text aria-label="更多连接操作"><ReIcon name="MoreFilled" :size="16" /></ReButton>
              <template #dropdown>
                <ElDropdownMenu>
                  <ElDropdownItem command="refresh"><ReIcon name="RefreshRight" />刷新列表</ElDropdownItem>
                  <ElDropdownItem command="drivers"><ReIcon name="Box" />驱动库管理</ElDropdownItem>
                  <template v-if="current && !isSystemSource(current)">
                    <ElDropdownItem v-if="current.type === 'jdbc'" command="schema" divided><ReIcon name="Grid" />浏览表结构</ElDropdownItem>
                    <ElDropdownItem v-if="!isCalciteSource(current)" command="edit"><ReIcon name="EditPen" />编辑数据源</ElDropdownItem>
                    <ElDropdownItem command="delete" divided style="color: var(--el-color-danger)"><ReIcon name="Delete" />删除数据源</ElDropdownItem>
                  </template>
                </ElDropdownMenu>
              </template>
            </ElDropdown>
          </div>
        </div>

        <template v-if="current">
          <!-- 系统数据源（应用主库 / 默认主数据源）说明卡：只读语义不变，但和台账数据源一样
               可展开概览 / 连接配置 / 监控指标 / 操作日志页签并测试连接。
               它没有台账行，所有按 id 访问的接口统一用宿主默认主库哨兵 0（detailDatasourceId）。 -->
          <div v-if="isSystemSource(current)" class="ds-system">
            <section class="ds-panel ds-system__intro">
              <h3 class="ds-panel__title">平台内置系统数据源（默认主数据源）</h3>
              <p class="ds-panel__hint">
                应用主库由平台启动时统一初始化、配置由部署侧维护，应用查询默认走它。
                它是系统内置数据源：不支持在这里新增、编辑、删除或手动配置，
                需要调整只能改部署配置后重启生效；连接测试与详情页签照常可用。
              </p>
              <dl class="ds-kv">
                <div class="ds-kv__row">
                  <dt class="ds-kv__label">数据源</dt>
                  <dd class="ds-kv__value">{{ SYSTEM_DATASOURCE.name }}</dd>
                </div>
                <div class="ds-kv__row">
                  <dt class="ds-kv__label">类型</dt>
                  <dd class="ds-kv__value">{{ sourceTypeChip(SYSTEM_DATASOURCE) }}</dd>
                </div>
                <div class="ds-kv__row">
                  <dt class="ds-kv__label">地址</dt>
                  <dd class="ds-kv__value">{{ formatAddress(SYSTEM_DATASOURCE) }}</dd>
                </div>
                <div class="ds-kv__row">
                  <dt class="ds-kv__label">数据源 ID</dt>
                  <dd class="ds-kv__value mono">0（默认主数据源）</dd>
                </div>
                <div class="ds-kv__row">
                  <dt class="ds-kv__label">状态</dt>
                  <dd class="ds-kv__value">系统内置</dd>
                </div>
              </dl>
            </section>
            <div class="ds-system__actions">
              <ReButton type="primary" icon="View" :show-text="true" @click="openManager(current)">打开管理</ReButton>
              <ReButton icon="View" :show-text="true" @click="openFullManager(current)">打开管理（新标签）</ReButton>
            </div>
          </div>

          <!-- 页签：下划线式（UI 稿：页签条自带一条贯通的底线，激活项压主色下划线） -->
          <ReTab v-model="activeTab" layout="underline" :tabs="tabItems" stretch>
            <!-- 概览：统计卡 + （趋势 | 连接配置）双栏 -->
            <template #overview>
              <div class="ds-overview">
                <div class="ds-stats">
                  <div class="ds-metric"><span>连接延迟</span><strong>{{ connectLatencyText }}</strong></div>
                  <div class="ds-metric"><span>会话延迟</span><strong>{{ sessionLatencyText }}</strong></div>
                  <div class="ds-metric ds-metric--time">
                    <span>最后检测</span>
                    <strong v-if="detailLastTestTime" class="ds-metric__time-value">
                      <ReTime :value="detailLastTestTime" format="YYYY-MM-DD HH:mm:ss" :relative="true" />
                    </strong>
                    <strong v-else class="ds-metric__empty">未测试</strong>
                  </div>
                  <div class="ds-metric ds-metric--status">
                    <span>运行状态</span>
                    <strong class="ds-metric__status-value" :class="detailBadgeClass">
                      <i class="ds-state-glyph" aria-hidden="true"><b /><b /><b /></i>
                      {{ runtimeText }}
                    </strong>
                  </div>
                </div>

                <div class="ds-overview-grid">
                  <!-- 左列：趋势图占满剩余高度，下方固定一块“其它信息”服务器指标 -->
                  <div class="ds-overview-left">
                    <section class="ds-panel ds-panel--trend">
                      <header class="ds-panel__head">
                        <h3 class="ds-panel__title">连接延迟趋势</h3>
                        <div class="ds-panel__legend">
                          <span class="ds-legend"><i class="ds-legend__dot" />连接延迟</span>
                          <span class="ds-legend ds-legend--count"><i class="ds-legend__dot ds-legend__dot--dashed" />连接数</span>
                          <span class="ds-legend ds-legend--muted"><i class="ds-legend__dot" />最近 {{ latencyLegendText }}</span>
                        </div>
                      </header>
                      <div class="ds-trend">
                        <DatasourceMetricPanel :datasource-id="detailDatasourceId" embedded @latest="latestMetric = $event" />
                      </div>
                    </section>

                    <section class="ds-panel ds-panel--server-stats">
                      <DatasourceServerStatsPanel
                        :datasource-id="detailDatasourceId"
                        :type="current.type"
                        :url="current.database"
                        :driver-class-name="current.driverClassName"
                        :latest="latestMetric"
                      />
                    </section>
                  </div>

                  <!-- 右：连接配置 + 常用动作 -->
                  <section class="ds-panel">
                    <h3 class="ds-panel__title">连接配置</h3>
                    <dl class="ds-kv">
                      <div v-for="row in configRows" :key="row.label" class="ds-kv__row">
                        <dt class="ds-kv__label">{{ row.label }}</dt>
                        <dd class="ds-kv__value" :class="{ mono: row.mono }">{{ row.value }}</dd>
                      </div>
                    </dl>
                    <div class="ds-panel__actions">
                      <ReButton
                        class="ds-panel__primary"
                        type="primary"
                        icon="RefreshRight"
                        :show-text="true"
                        :loading="detailTesting"
                        @click="test(current)"
                      >立即检测</ReButton>
                      <!-- 系统数据源（默认主数据源）只读：不提供编辑 / 置顶 / SSH 隧道；打开管理保留 -->
                      <ReButton v-if="!isSystemSource(current)" class="ds-pill" icon="EditPen" :show-text="true" @click="openEdit(current)">编辑连接配置</ReButton>
                      <ReButton v-if="!isSystemSource(current)" class="ds-pill" icon="Connection" :show-text="true" @click="activeTab = 'tunnel'">SSH 隧道</ReButton>
                      <ReButton
                        v-if="!isSystemSource(current)"
                        class="ds-pill"
                        icon="Top"
                        :show-text="true"
                        :loading="tryingTop === current.id"
                        @click="toggleTop(current)"
                      >{{ current.topFlag === 1 ? "取消置顶" : "置顶" }}</ReButton>
                      <ReButton v-if="isSystemSource(current)" class="ds-pill" icon="View" :show-text="true" @click="openManager(current)">打开管理</ReButton>
                      <!-- 入口开关与页签条同源：页签藏了，这里也不能留一个跳不到的面包屑 -->
                      <ReButton v-if="OPER_LOG_ENTRY_VISIBLE" class="ds-pill" icon="Document" :show-text="true" @click="activeTab = 'logs'">查看操作日志</ReButton>
                    </div>
                  </section>
                </div>
              </div>
            </template>

            <!-- 连接配置：完整参数表（只用现有字段） -->
            <template #connection>
              <section class="ds-panel">
                <h3 class="ds-panel__title">连接配置</h3>
                <dl class="ds-kv">
                  <div v-for="row in connectionRows" :key="row.label" class="ds-kv__row">
                    <dt class="ds-kv__label">{{ row.label }}</dt>
                    <dd class="ds-kv__value" :class="{ mono: row.mono }">
                      <ReTime
                        v-if="row.time !== undefined"
                        :value="row.time"
                        format="YYYY-MM-DD HH:mm:ss"
                        placeholder="—"
                      />
                      <template v-else>{{ row.value }}</template>
                    </dd>
                  </div>
                </dl>
              </section>
            </template>

            <!-- SSH 隧道：目标库内网不可直连时的中转配置（一条数据源至多一条） -->
            <template #tunnel>
              <section class="ds-panel">
                <h3 class="ds-panel__title">SSH 隧道</h3>
                <p class="ds-panel__hint">
                  目标库只能从内网访问时，配置隧道后连接测试会先打开隧道、再经隧道本地端口去连目标库。
                  SSH 口令与私钥口令保存后不再回显，留空即保持原值。
                </p>
                <div v-if="tunnelLoading" class="ds-placeholder-text">正在读取隧道配置…</div>
                <ReForm v-else label-position="top" class="ds-form ds-tunnel-form">
                  <div class="ds-tunnel-row">
                    <ReFormItem label="启用" class="is-full">
                      <ReSwitch
                        v-model="tunnel.status"
                        :active-value="1"
                        :inactive-value="0"
                        active-text="启用"
                        inactive-text="停用"
                        aria-label="启用隧道"
                      />
                    </ReFormItem>
                    <ReFormItem label="隧道名称" class="is-full">
                      <ReInput v-model="tunnel.name" placeholder="如 生产 MySQL 跳板" />
                    </ReFormItem>
                    <ReFormItem label="隧道类型" required>
                      <ReSelect v-model="tunnel.type" :options="TUNNEL_TYPES" />
                    </ReFormItem>
                    <ReFormItem label="认证方式">
                      <ReSelect v-model="tunnel.sshAuthType" :options="TUNNEL_AUTHS" />
                    </ReFormItem>
                  </div>

                  <h4 class="ds-sub-title">SSH 服务器</h4>
                  <div class="ds-tunnel-row">
                    <ReFormItem label="地址" required>
                      <ReInput v-model="tunnel.sshHost" placeholder="跳板机地址，如 10.0.0.9" />
                    </ReFormItem>
                    <ReFormItem label="端口">
                      <ReInputNumber
                        :model-value="tunnel.sshPort ?? undefined"
                        :min="1"
                        :max="65535"
                        style="width: 100%"
                        @update:model-value="tunnel.sshPort = $event ?? null"
                      />
                    </ReFormItem>
                    <ReFormItem label="用户名" required>
                      <ReInput v-model="tunnel.sshUsername" placeholder="如 tunnel" />
                    </ReFormItem>
                  </div>

                  <template v-if="tunnelIsKeyAuth">
                    <ReFormItem label="私钥" required class="is-full">
                      <ReInput
                        v-model="tunnel.sshPrivateKey"
                        type="textarea"
                        :rows="4"
                        placeholder="-----BEGIN OPENSSH PRIVATE KEY----- 全文，或本机私钥文件路径"
                      />
                    </ReFormItem>
                    <ReFormItem label="私钥口令" class="is-full">
                      <ReInput v-model="tunnel.sshPassphrase" type="password" show-password placeholder="留空表示不修改" />
                    </ReFormItem>
                  </template>
                  <ReFormItem v-else label="SSH 口令" class="is-full">
                    <ReInput v-model="tunnel.sshPassword" type="password" show-password placeholder="留空表示不修改" />
                  </ReFormItem>

                  <h4 class="ds-sub-title">转发</h4>
                  <div class="ds-tunnel-row">
                    <ReFormItem label="本地端口">
                      <ReInputNumber
                        :model-value="tunnel.localPort ?? undefined"
                        :min="1"
                        :max="65535"
                        placeholder="留空自动分配"
                        style="width: 100%"
                        @update:model-value="tunnel.localPort = $event ?? null"
                      />
                    </ReFormItem>
                    <ReFormItem label="绑定地址">
                      <ReInput v-model="tunnel.bindAddress" placeholder="留空用 127.0.0.1" />
                    </ReFormItem>
                    <template v-if="!tunnelIsDynamic">
                      <ReFormItem label="远端目标主机" required>
                        <ReInput v-model="tunnel.remoteHost" placeholder="数据库地址，如 10.0.0.20" />
                      </ReFormItem>
                      <ReFormItem label="远端目标端口" required>
                        <ReInputNumber
                          :model-value="tunnel.remotePort ?? undefined"
                          :min="1"
                          :max="65535"
                          style="width: 100%"
                          @update:model-value="tunnel.remotePort = $event ?? null"
                        />
                      </ReFormItem>
                    </template>
                  </div>

                  <div class="ds-tunnel-actions">
                    <ReButton type="primary" icon="Check" :loading="tunnelSaving" @click="saveTunnel">保存隧道</ReButton>
                    <ReButton
                      v-if="tunnel.id"
                      type="danger"
                      icon="Delete"
                      :loading="tunnelSaving"
                      @click="removeTunnel"
                    >删除隧道</ReButton>
                    <span v-if="tunnel.id" class="ds-tunnel-id mono">已配置隧道 #{{ tunnel.id }}</span>
                  </div>
                </ReForm>
              </section>
            </template>

            <!-- 监控指标：SSE 实时推送 + 首屏趋势 -->
            <template #metrics>
              <DatasourceMetricPanel :datasource-id="detailDatasourceId" />
            </template>

            <!-- 操作日志：功能已通（GET /ms/datasource/oper-log/{id} + 表格见
                 DatasourceOperLogPanel），入口按需求先不露出。
                 重新露出只需把下面注释掉的一行加回 tabItems。 -->
            <template #logs>
              <DatasourceOperLogPanel :datasource-id="detailDatasourceId" />
            </template>

            <!-- 宿注入页签：插槽名与 extraTabs[].name 一致。
                 ReTab 的 capsule 布局不透传插槽参数，所以这里不接 ReTab 给的参数，
                 而是直接闭包引用本页的 current —— 它是本页自己的 ref，天然跟着左栏选中项变。

                 这里必须写 props.extraTabs：defineProps 的返回值赋给 props 之后，
                 各个 prop 不会单独暴露给模板；写裸 extraTabs 拿到的是 undefined，
                 v-for 遍历 undefined 会让宿主页签整个不渲染，而且不报错，
                 只表现为「页签莫名其妙不出现」，极难定位。 -->
            <template v-for="t in props.extraTabs" #[t.name]>
              <slot :name="t.name" :datasource="current" />
            </template>
          </ReTab>
        </template>

        <ReEmpty v-else description="暂无数据源，点击「新增数据源」创建" :image-size="80" class="ds-main__empty" />
        </div>

        <div class="ds-main__status" aria-label="数据源状态摘要">
          <span><i class="is-online" />{{ sourceCounts.online }} 在线</span>
          <span><i class="is-abnormal" />{{ sourceCounts.abnormal }} 异常</span>
          <span><i class="is-offline" />{{ sourceCounts.offline }} 离线</span>
          <span class="ds-main__status-current">当前连接：{{ current?.name ?? "未选择" }}</span>
          <span v-if="current" class="ds-main__status-latency">连接延迟 {{ connectLatencyText }}</span>
        </div>
      </div>
    </div>

    <!-- 新增/编辑弹窗 -->
    <ReDialog v-model="dialogVisible" :title="editing ? '编辑数据源' : '新增数据源'" width="860px" class="ds-create-dialog">
      <div class="ds-create">
        <!-- 顶部：数据源模式分栏（新增态可选「自定义 / 系统」；编辑态只面向自定义数据源，不显示） -->
        <div v-if="!editing" class="ds-create__mode-row">
          <ReSegmented
            v-model="createMode"
            :options="CREATE_MODE_OPTIONS"
            block
            size="small"
            class="ds-create__mode"
            aria-label="数据源模式"
          />
        </div>

        <template v-if="editing || createMode === 'custom'">
        <!-- 主体：左右两栏（类型面板 | 连接表单） -->
        <div class="ds-create__body">
        <!-- 左栏：数据源类型选择（搜索 + 类型列表） -->
        <aside class="ds-create__side">
          <div class="ds-create__search">
            <ReInput v-model="typeKeyword" placeholder="搜索类型" clearable size="small">
              <template #prefix><ReIcon name="Search" :size="14" /></template>
            </ReInput>
          </div>
          <div class="ds-create__types">
            <button
              v-for="t in filteredTypes"
              :key="t"
              type="button"
              class="ds-type-item"
              :class="{ 'is-active': form.type === t }"
              :data-testid="`ds-type-${t}`"
              @click="selectType(t)"
            >
              <span class="ds-type-item__tile" :style="{ '--tile': typeMeta(t).color }">
                <b class="ds-mark ds-mark--sm">{{ typeMeta(t).mark }}</b>
              </span>
              <span class="ds-type-item__label">{{ typeMeta(t).label }}</span>
            </button>
            <p v-if="!filteredTypes.length" class="ds-create__none">无匹配类型</p>
          </div>
        </aside>

        <!-- 右栏：连接表单 -->
        <section class="ds-create__main">
          <header class="ds-create__head">
            <span class="ds-create__tile" :style="{ '--tile': typeMeta(form.type || '').color }">
              <b class="ds-mark ds-mark--md">{{ typeMeta(form.type || '').mark }}</b>
            </span>
            <div class="ds-create__heading">
              <div class="ds-create__name">{{ typeMeta(form.type || '').label }}</div>
              <div class="ds-create__desc">{{ typeDesc(form.type || '') }}</div>
            </div>
            <span class="ds-create__badge">{{ (form.type || "").toUpperCase() }}</span>
          </header>

          <ReForm label-position="top" class="ds-form ds-create__form">
            <ReFormItem label="名称" required class="is-full">
              <ReInput v-model="form.name" placeholder="例如：生产 MySQL" />
            </ReFormItem>
            <!-- DuckDB 是单文件嵌入式库：没有主机、端口、账号，只填库文件路径。
                 其余类型保持「主机 + 端口 + 账号」那一套。 -->
            <template v-if="form.type !== 'duckdb' && form.type !== 'file'">
              <ReFormItem label="主机地址" required>
                <ReInput v-model="form.host" placeholder="127.0.0.1" />
              </ReFormItem>
              <ReFormItem :label="form.type === 'neo4j' ? '端口 (HTTP)' : '端口'" required>
                <ReInputNumber
                  :model-value="form.port ?? undefined"
                  :min="1"
                  :max="65535"
                  style="width: 100%"
                  @update:model-value="form.port = $event"
                />
              </ReFormItem>
              <ReFormItem label="用户名" required>
                <ReInput v-model="form.username" placeholder="数据库用户名" />
              </ReFormItem>
              <ReFormItem label="密码" :required="!editing">
                <ReInput
                  v-model="form.password"
                  type="password"
                  show-password
                  :placeholder="editing ? '留空表示不修改' : '数据库密码'"
                />
                <!-- 口令不回显（接口出参已清空），编辑时必须说清「留空=不改」，
                     否则用户以为口令丢了，或者以为空着会清空口令 -->
                <p v-if="editing" class="ds-form-hint">
                  {{ editing.passwordSet ? "当前已设置口令，留空保存则保持不变" : "当前未设置口令" }}
                </p>
              </ReFormItem>
            </template>
            <ReFormItem
              v-if="form.type === 'duckdb' || form.type === 'file'"
              :label="form.type === 'file' ? '表格文件路径' : '库文件路径'"
              required
              class="is-full"
              data-testid="ds-duckdb-path-field"
            >
              <div class="ds-driver-jar">
                <ReInput v-model="form.database" :placeholder="form.type === 'file' ? '/data/users.csv（如 /data/users.csv）' : '/data/warehouse.db 或 :memory:'" class="ds-driver-jar-select" />
                <input ref="fileDbInput" class="ds-driver-jar-file" type="file" :accept="form.type === 'file' ? '.csv,.tsv,.json,.json5,.xlsx,.xls' : '.db,.db3,.sqlite,.sqlite3,.duckdb,.mv.db,.h2.db,.sdb'" @change="onPickFileDb" />
                <ReButton size="small" :loading="fileDbUploading" @click="fileDbInput?.click()">上传库文件</ReButton>
              </div>
              <p v-if="form.type === 'file'" class="ds-form-hint">
                指向服务器上的表格文件（CSV / JSON / TSV / XLSX 等），文件名去扩展名即表名。
                路径须落在应用允许的目录内，越界会被拒绝保存。管理台只读查询，不写入源文件。
              </p>
              <p v-else class="ds-form-hint">
                绝对路径指向磁盘上的 .db 文件（不存在则建连时创建）；也可填 <code>:memory:</code> 建临时库。
                路径须落在应用允许的目录内，越界会被拒绝保存。上传的库文件落到应用的
                <code>data/file-db</code> 目录（默认单文件上限 64MB），上传后自动回填路径。
              </p>
            </ReFormItem>
            <ReFormItem
              v-if="form.type !== 'duckdb' && form.type !== 'file'"
              :label="form.type === 'neo4j' ? '图数据库名' : '数据库/库名'"
              class="is-full"
            >
              <div :class="{ 'ds-driver-jar': isFileDbForm }">
                <ReInput
                  v-model="form.database"
                  :class="{ 'ds-driver-jar-select': isFileDbForm }"
                  :placeholder="form.type === 'neo4j' ? '留空按 neo4j；填完整 http(s):// 地址时按反向代理前缀处理' : '数据库名 / Redis DB 编号 / Kafka 可选上下文'"
                />
                <template v-if="isFileDbForm">
                  <input ref="fileDbInput" class="ds-driver-jar-file" type="file" accept=".db,.db3,.sqlite,.sqlite3,.duckdb,.mv.db,.h2.db,.sdb" @change="onPickFileDb" />
                  <ReButton size="small" :loading="fileDbUploading" @click="fileDbInput?.click()">上传库文件</ReButton>
                </template>
              </div>
              <p v-if="isFileDbForm" class="ds-form-hint">
                SQLite / H2 文件库这里填服务器上的库文件路径；点「上传库文件」可直接上传并回填绝对路径。
              </p>
            </ReFormItem>
            <!-- InfluxDB v2/v3 查询语法不通用，新增时必须明确版本 -->
            <ReFormItem v-if="form.type === 'influxdb'" label="InfluxDB 版本" required class="is-full" data-testid="ds-influx-version-field">
              <ReSelect
                v-model="form.version"
                :options="INFLUX_VERSION_OPTIONS"
                placeholder="选择服务端版本"
                data-testid="ds-influx-version"
              />
              <div class="ds-form-hint">
                v2 使用 Flux 与 Bucket；v3 使用 SQL/InfluxQL 与 Database，两者语法不通用。
              </div>
            </ReFormItem>
            <!-- 驱动 jar：JDBC 驱动与「单 jar 的中间件客户端」共用同一条上传通道。
                 上传时后端会**当场加载一次入口类**，失败就连文件带台账一起回滚，
                 不会留下「传上去了、一用就报 ClassNotFound」的半成品。
                 宿主自带的中间件（Redis / Nacos / Neo4j …）不显示上传入口。 -->
            <template v-if="needsDriverJar">
              <ReFormItem label="驱动类名" class="is-full">
                <ReInput v-model="form.driverClassName" placeholder="org.h2.Driver（留空则用所选 jar 上登记的类名）" />
              </ReFormItem>
              <ReFormItem label="驱动 jar" class="is-full">
                <div class="ds-driver-jar">
                  <ReSelect
                    v-model="form.driverJarId"
                    :options="driverJarOptions"
                    placeholder="用内置驱动（应用 classpath 上的）"
                    clearable
                    class="ds-driver-jar-select"
                    @visible-change="onDriverJarVisible"
                  />
                  <input ref="driverJarInput" class="ds-driver-jar-file" type="file" accept=".jar" @change="onPickDriverJar" />
                  <ReButton size="small" @click="driverJarInput?.click()">上传 jar</ReButton>
                </div>
                <div class="ds-form-hint">
                  文件库（H2 / SQLite）也要在这里选驱动：它们不在应用 classpath 上。
                </div>
              </ReFormItem>
            </template>
            <!-- 中间件客户端：产物里不带这些依赖（体积与许可各异），由使用者传单 jar。
                 后端会把上传的 jar 单独建类加载器并立刻并入中间件注册表；
                 实现按自身 name() 全局装配，所以这里不给"选哪个 jar"的下拉，
                 免得让人以为选中的那个才有用。 -->
            <template v-else-if="needsMiddlewareJar">
              <ReFormItem label="实现类全名" class="is-full">
                <ReInput
                  v-model="form.driverClassName"
                  placeholder="实现 MiddlewareClientProvider 的类，如 com.example.KafkaClientProvider"
                />
              </ReFormItem>
              <ReFormItem label="客户端 jar" class="is-full">
                <div class="ds-driver-jar">
                  <span class="ds-driver-jar-state">尚未装配该类型的客户端</span>
                  <input ref="driverJarInput" class="ds-driver-jar-file" type="file" accept=".jar" @change="onPickDriverJar" />
                  <ReButton size="small" :loading="driverJarUploading" @click="driverJarInput?.click()">上传 jar</ReButton>
                </div>
                <div class="ds-form-hint">
                  只接受「自带全部依赖的单 jar」；上传后立即生效，不需要重启。
                </div>
              </ReFormItem>
            </template>
            <ReFormItem v-else-if="isBuiltinMiddleware" label="客户端" class="is-full">
              <div class="ds-form-hint ds-form-hint--inline">
                宿主已内置该中间件的客户端，无需上传 jar。
              </div>
            </ReFormItem>
            <!-- 额外连接参数只对 JDBC 有意义（并入连接串 query），其它类型不显示 -->
            <template v-if="form.type === 'jdbc'">
              <!-- 额外连接参数：MySQL 等的扩展参数（useSSL / serverTimezone / …）。
                   左 ReSelect 选常用参数名，右填值；保存时并入 JDBC 连接串：
                   整串 URL 原地合并 query，三段式按后端同款模板补默认参数后再叠加。 -->
              <ReFormItem label="额外参数" class="is-full">
                <div class="ds-xparam">
                  <div v-for="(row, i) in extraParams" :key="i" class="ds-xparam__row">
                    <ReSelect
                      v-model="row.key"
                      class="ds-xparam__key"
                      :options="extraParamOptions"
                      placeholder="选择或输入参数名"
                      filterable
                      allow-create
                      clearable
                      :data-testid="`dsm-xparam-key-${i}`"
                    />
                    <ReInput
                      v-model="row.value"
                      class="ds-xparam__value"
                      placeholder="参数值，如 false / Asia/Shanghai"
                      :data-testid="`dsm-xparam-value-${i}`"
                    />
                    <ReButton
                      layout="square"
                      icon="Delete"
                      type="danger"
                      tip="删除此参数"
                      :data-testid="`dsm-xparam-del-${i}`"
                      @click="removeExtraParam(i)"
                    />
                  </div>
                  <div class="ds-xparam__foot">
                    <ReButton size="small" data-testid="dsm-xparam-add" @click="addExtraParam">
                      <template #icon><ReIcon name="Plus" :size="12" /></template>
                      添加参数
                    </ReButton>
                    <span class="ds-form-hint">
                      追加到 JDBC 连接串；同名参数覆盖后端默认值。值里不要带空格或 &amp; ? #
                    </span>
                  </div>
                </div>
              </ReFormItem>
            </template>
            <!-- 进程控制方式：只对 nginx 有意义。
                 留空 = 自动探测（后端认得出托管单元且当前用户有免密 systemctl 权限才走 systemd），
                 这是本字段引入前的行为，老数据源保持留空即可保持不变。 -->
            <template v-if="form.type === 'nginx'">
              <ReFormItem label="控制方式" class="is-full">
                <ReSelect
                  v-model="form.controlMode"
                  :options="controlModeOptions"
                  placeholder="自动探测"
                />
              </ReFormItem>
              <ReFormItem
                v-if="form.controlMode === 'systemd'"
                label="托管单元名"
                class="is-full"
              >
                <ReInput
                  v-model="form.controlTarget"
                  placeholder="例如 nginx.service；留空则由后端自动探测"
                />
              </ReFormItem>
              <p v-if="form.controlMode === 'local'" class="ds-control-hint">
                直接在本机执行 <code>nginx -s stop</code> 与裸启动，不经过 systemctl。
                停止后进程不再受任何进程管理器托管，机器重启不会自动拉起。
              </p>
              <p v-else-if="form.controlMode === 'systemd'" class="ds-control-hint">
                启停交给 <code>systemctl</code>。仍要求 SSH 用户对该单元有免密 sudo 权限，没有时自动退回本地目录方式。
              </p>
              <p v-else class="ds-control-hint">
                由后端自动判断：认得出托管单元且 SSH 用户有该单元的免密 sudo 权限才走 systemd，否则用本地目录方式。
              </p>
            </template>
            <!-- 连接测试：编辑态直接测已落库数据源；新建态需先保存（后端按 id 测试） -->
            <div class="ds-create__test">
              <ReButton size="small" :loading="dialogTesting" :disabled="!editing || dialogFormDirty" @click="testInDialog">
                <template #icon><ReIcon name="Connection" :size="12" /></template>
                测试连接
              </ReButton>
              <span v-if="dialogTestResult" class="ds-create__test-result" :class="dialogTestResult.success ? 'is-ok' : 'is-fail'">
                <ReIcon :name="dialogTestResult.success ? 'CircleCheck' : 'CircleClose'" :size="13" />
                {{ dialogTestResult.success ? (dialogTestResult.message || "连接成功") : (dialogTestResult.message || "连接失败") }}
              </span>
              <span v-else-if="!editing" class="ds-create__test-hint">保存数据源后即可测试连接</span>
              <span v-else-if="dialogFormDirty" class="ds-create__test-hint">请先保存修改，再测试连接</span>
            </div>
            <!-- 高级设置：备注等可选字段 -->
            <div class="ds-create__advanced">
              <button type="button" class="ds-create__advanced-toggle" @click="advancedOpen = !advancedOpen">
                <ReIcon :name="advancedOpen ? 'ArrowDown' : 'ArrowRight'" :size="12" />
                高级设置
              </button>
              <ReForm v-if="advancedOpen" label-position="top" class="ds-form ds-create__advanced-form">
                <ReFormItem label="备注" class="is-full">
                  <ReInput v-model="form.remark" placeholder="可选备注信息" />
                </ReFormItem>
                <ReFormItem v-if="sharedCollectSupported" label="共享给采集平台" class="is-full">
                  <ReSwitch
                    :model-value="form.sharedCollect ?? 0"
                    :active-value="1"
                    :inactive-value="0"
                    active-text="已注册：采集台数据源下拉只列已注册行"
                    inactive-text="未注册"
                    aria-label="共享给采集平台"
                    @update:model-value="(value: string | number | boolean) => { form.sharedCollect = value === 1 || value === true ? 1 : 0; }"
                  />
                </ReFormItem>
                <ReFormItem v-if="cdcSupportedSupported" label="支持 CDC 变更捕获" class="is-full">
                  <div class="ds-cdc">
                    <ReSwitch
                      :model-value="form.cdcSupported ?? 0"
                      :active-value="1"
                      :inactive-value="0"
                      active-text="已开启：允许同步向导对该库配置 CDC 变更捕获"
                      inactive-text="未开启：同步向导不可对它配 CDC"
                      aria-label="支持 CDC 变更捕获"
                      @update:model-value="(value: string | number | boolean) => { form.cdcSupported = value === 1 || value === true ? 1 : 0; }"
                    />
                    <div class="ds-cdc__probe">
                      <ReButton
                        layout="square"
                        icon="Aim"
                        :tip="cdcProbeDisabledTip"
                        aria-label="探测 CDC 能力"
                        :loading="cdcProbing"
                        :disabled="!cdcProbeReady"
                        @click="probeCdcCapability"
                      />
                      <!-- 禁用原因必须看得见：禁用态按钮的 tooltip 在多数浏览器里不触发，光靠 tip 等于没有说明 -->
                      <span v-if="!cdcProbeReady" class="ds-cdc__need">{{ cdcProbeDisabledTip }}</span>
                      <ReTag v-if="cdcProbe" :type="cdcProbe.available ? 'success' : 'danger'" size="small">
                        {{ cdcProbe.available ? (cdcProbe.kind || "可用") : "不可用" }}
                      </ReTag>
                      <span v-if="cdcProbe?.detail" class="ds-cdc__detail">{{ cdcProbe.detail }}</span>
                    </div>
                    <ul v-if="cdcProbe?.reasons?.length" class="ds-cdc__list ds-cdc__list--block">
                      <li v-for="reason in cdcProbe.reasons" :key="reason">{{ reason }}</li>
                    </ul>
                    <ul v-if="cdcProbe?.hints?.length" class="ds-cdc__list">
                      <li v-for="hint in cdcProbe.hints" :key="hint">{{ hint }}</li>
                    </ul>
                    <!-- 逐项检查（log_bin / binlog_format / binlog_row_image / 复制权限）：
                         后端本来就返回，之前只在同步向导里展示，数据源这边看不到「哪一项没过」 -->
                    <div v-if="cdcProbe?.checks?.length" class="ds-cdc__checks">
                      <ReTag
                        v-for="check in cdcProbe.checks"
                        :key="check.name"
                        :type="check.passed ? 'success' : 'danger'"
                        size="small"
                        :title="`实测 ${check.actual || '-'}，要求 ${check.expect || '-'}`"
                      >{{ check.name }}: {{ check.actual || "-" }}</ReTag>
                    </div>
                  </div>
                </ReFormItem>
              </ReForm>
            </div>
          </ReForm>
        </section>
        </div>
        </template>

        <!-- 系统数据源模式：平台内置只读说明。不落台账、不提供连接表单，
             提示影响查询语义即可，footer 也只有「知道了」。 -->
        <div v-else class="ds-create__system">
          <ReAlert
            title="系统数据源由平台内置，无需配置"
            type="info"
            :closable="false"
            show-icon
          >
            <p class="ds-create__system-text">
              应用主库（app）由平台启动时统一初始化，配置来自部署侧，这里只是说明它：
              应用查询默认走该系统数据源，切换/修改需调整部署配置后重启生效，
              无法在数据源中心新增或编辑。
            </p>
          </ReAlert>
        </div>
      </div>
      <template #footer>
        <template v-if="editing || createMode === 'custom'">
          <ReButton class="ds-pill" @click="dialogVisible = false"><template #icon><ReIcon name="Close" :size="12" /></template>取消</ReButton>
          <ReButton type="primary" class="ds-pill" :loading="saving" @click="save"><template #icon><ReIcon name="Check" :size="12" /></template>保存</ReButton>
        </template>
        <ReButton v-else class="ds-pill" type="primary" @click="dialogVisible = false">知道了</ReButton>
      </template>
    </ReDialog>

    <!-- 表结构浏览：入库节点按这里的真实列配字段映射。
         需求：顶部工具条改一行（表选择 + 刷新 + 计数同排），宽度拉宽，
         弹窗形态改为抽屉（ReDrawer）更能容纳长表清单与列表格。 -->
    <ReDrawer
      v-model="schemaVisible"
      :title="`${schemaSourceName} · 表结构`"
      size="680px"
      footer-hidden
      data-testid="ds-schema-drawer"
    >
      <div class="ds-schema">
        <div class="ds-schema__bar">
          <span class="ds-schema__label">表</span>
          <!-- 共享表选择器：自取表清单，有表注释时显示中文、副标题给真实表名 -->
          <TableSelect
            ref="schemaTablePicker"
            class="ds-schema__select"
            :datasource="schemaSourceId ? String(schemaSourceId) : ''"
            v-model="schemaTable"
            @loaded="onSchemaTables"
            @error="onSchemaError"
          />
          <ReButton  class="ds-pill" icon="RefreshRight" :show-text="true" @click="refreshSchemaTables">刷新</ReButton>
          <span class="ds-schema__count">共 {{ schemaTables.length }} 张表</span>
        </div>

        <p v-if="schemaError" class="ds-schema__error">{{ schemaError }}</p>

        <!-- 共享字段选择器：与表下拉联动，换表自动重取列并清空已选字段 -->
        <ColumnSelect
          v-else
          class="ds-schema__select ds-schema__column"
          :datasource="schemaSourceId ? String(schemaSourceId) : ''"
          v-model="schemaColumn"
          :table="schemaTable"
          @loaded="onSchemaColumns"
          @error="onSchemaError"
        />

        <ReTable
          v-if="!schemaError"
          :columns="schemaColumnDefs"
          :data="schemaColumns"
          row-key="name"
          size="mini"
          empty-text="选择一张表查看列结构"
        >
          <template #nullable="{ row }">
            <ReTag  effect="plain" :type="row.nullable ? 'info' : 'warning'">
              {{ row.nullable ? "可空" : "NOT NULL" }}
            </ReTag>
          </template>
          <template #primaryKey="{ row }">
            <ReTag v-if="row.primaryKey"  effect="plain" type="danger">主键</ReTag>
          </template>
        </ReTable>
      </div>
    </ReDrawer>

    <!-- 显示进程：进程列表 + 关闭 / 批量关闭（仅 MySQL/MariaDB/PostgreSQL 内核显示入口） -->
    <!-- 驱动 jar 库管理：全量列表 + 删除。上传仍走新增/编辑表单——那里能当场
         验证入口类可加载；这里的删除会被后端引用校验挡住，前端只管确认与提示。 -->
    <ReDialog v-model="driverLibVisible" title="驱动 jar 库" width="960px">
      <div class="ds-process">
        <div class="ds-process__bar">
          <ReButton
            layout="square"
            icon="Refresh"
            tip="刷新"
            data-testid="ds-driverlib-refresh"
            :loading="driverLibLoading"
            @click="loadDriverLib()"
          />
          <span class="ds-process__count">共 {{ driverLibRows.length }} 个 jar</span>
          <span class="ds-process__spacer" />
          <span class="ds-driverlib-hint">上传入口在「新增 / 编辑数据源」表单的驱动区</span>
        </div>
        <ReTable
          :data="driverLibRows"
          :columns="driverLibColumns"
          :loading="driverLibLoading"
          row-key="id"
          size="mini"
          stripe
          border
          :layout-table="{ height: '380px' }"
        >
          <template #col-op="{ row }">
            <ReButton
              layout="square"
              size="small"
              type="danger"
              icon="Delete"
              tip="删除该 jar"
              data-testid="ds-driverlib-delete"
              @click="removeDriverJar(row)"
            />
          </template>
        </ReTable>
      </div>
      <template #footer>
        <ReButton @click="driverLibVisible = false">关闭</ReButton>
      </template>
    </ReDialog>

    <ReDialog v-model="processVisible" :title="`显示进程 · ${processSource?.name ?? ''}`" width="960px">
      <div class="ds-process">
        <div class="ds-process__bar">
          <ReButton
            layout="square"
            icon="Refresh"
            tip="刷新"
            data-testid="ds-process-refresh"
            :loading="processLoading"
            @click="reloadProcesses"
          />
          <span class="ds-process__count">共 {{ processRows.length }} 个进程</span>
          <span class="ds-process__spacer" />
          <ReButton
            layout="square"
            icon="Select"
            tip="全选 / 取消全选"
            data-testid="ds-process-selectall"
            @click="toggleProcessSelectAll"
          />
          <ReButton
            type="danger"
            :loading="processKillAllLoading"
            :disabled="processSelection.size === 0"
            data-testid="ds-process-batch-kill"
            @click="killSelectedProcesses"
          >
            <template #icon><ReIcon name="Delete" :size="13" /></template>
            关闭选中 ({{ processSelection.size }})
          </ReButton>
        </div>

        <p v-if="!processSupported" class="ds-process__error">
          {{ processMessage || "该数据库内核不支持进程管理（仅 MySQL/MariaDB/PostgreSQL 支持）" }}
        </p>
        <ReTable
          v-else
          :data="processRows"
          :columns="processColumns"
          :loading="processLoading"
          row-key="pid"
          size="mini"
          stripe
          border
          :layout-table="{ height: '380px' }"
        >
          <template #col-sel="{ row }">
            <ElCheckbox
              :model-value="processSelection.has(row.pid)"
              @change="toggleProcessSelect(row.pid)"
            />
          </template>
          <template #col-op="{ row }">
            <ReButton
              layout="square"
              size="small"
              type="danger"
              icon="Delete"
              tip="关闭该进程"
              data-testid="ds-process-kill"
              :loading="processKilling.has(row.pid)"
              @click="killOneProcess(row.pid)"
            />
          </template>
        </ReTable>
      </div>
      <template #footer>
        <ReButton @click="processVisible = false">关闭</ReButton>
      </template>
    </ReDialog>

    <!-- 慢查询：按平均耗时降序（入口显隐由后端 SPI capability 决定） -->
    <ReDialog v-model="slowQueryVisible" :title="`慢查询 · ${slowQuerySource?.name ?? ''}`" width="960px">
      <div class="ds-process">
        <div class="ds-process__bar">
          <ReButton
            layout="square"
            icon="Refresh"
            tip="刷新"
            data-testid="ds-slow-refresh"
            :loading="slowQueryLoading"
            @click="reloadSlowQueries"
          />
          <span class="ds-process__count">共 {{ slowQueryRows.length }} 条（按平均耗时降序）</span>
        </div>

        <p v-if="!slowQuerySupported" class="ds-process__error">
          {{ slowQueryMessage || "该数据库内核不支持慢查询分析" }}
        </p>
        <div v-else-if="!slowQueryLoading && slowQueryRows.length === 0" class="ds-process__empty">
          <p class="ds-process__empty-title">暂无慢查询记录</p>
          <p class="ds-process__empty-tip">当前数据源在统计窗口内没有超过阈值的慢查询。可能原因：阈值未触发、统计窗口刚重置，或该内核未开启慢查询统计。</p>
        </div>
        <ReTable
          v-else-if="slowQueryRows.length > 0"
          :data="slowQueryRows"
          :columns="slowQueryColumns"
          :loading="slowQueryLoading"
          row-key="id"
          size="mini"
          stripe
          border
          :layout-table="{ height: '420px' }"
        >
          <template #col-digest="{ row }">
            <span class="ds-slow-stmt">
              <span class="ds-slow-stmt__text mono" :title="row.digest">{{ row.digest }}</span>
              <button
                type="button"
                class="ds-slow-stmt__copy"
                :aria-label="`复制语句：${row.digest}`"
                title="复制语句"
                @click.stop="copySlowQuery(row.digest)"
              >
                <ReIcon name="CopyDocument" :size="13" />
              </button>
            </span>
          </template>
          <template #col-host="{ row }">
            <span v-if="row.host" class="mono" :title="row.host">{{ row.host }}</span>
            <span v-else class="ds-process__muted" title="该来源（按摘要聚合）没有客户端主机">—</span>
          </template>
          <template #col-last="{ row }">
            <span v-if="row.lastAt" class="mono">{{ row.lastAt }}</span>
            <span v-else class="ds-process__muted">—</span>
          </template>
        </ReTable>
      </div>
      <template #footer>
        <ReButton @click="slowQueryVisible = false">关闭</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped lang="scss">
/* ============================================================
   数据源中心（独立页面包）—— 全部使用 koi / Element 令牌
   左右两栏：左栏状态过滤 + 列表，右栏详情 + 页签
   ============================================================ */
/* 浅灰画布：卡片用 --bg-container 浮在上面（UI 稿的层次感来源）。
   颜色全部走 koi 令牌（packages/theme tokens.css），亮暗色自动跟随。 */
.ds {
  /* height 而非 min-height：把可视高度钉死在链路上，左栏卡片与右栏页签
     的内部滚动才真正生效 —— 用 min-height 时整页会被长内容撑开，
     左栏「添加数据源」按钮跟着内容掉出可视区。
     宿主容器没有高度约束时 height:100% 退化为 auto，行为与原来一致，不会更差。 */
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-page, #f6f7fb);
  border-radius: var(--radius-xl, 16px);
}

/* ---------------- 左右两栏布局 ---------------- */
/* align-items 用默认的 stretch：两栏等高，左栏吃满右栏撑出来的高度。
   写 flex-start 会让左栏按自身内容收尾，右栏很长时下方留一大片空白。 */
.ds-layout {
  display: flex;
  align-items: stretch;
  /* 栏间距由 ReRailSplit 的 11px 宽度统一提供，与主机资产页一致。 */
  gap: 0;
  /* 吃掉 .ds 的剩余高度，左栏才有机会落到底 */
  flex: 1 1 auto;
  min-height: 0;
}
.ds-side {
  /* 宽度由资源栏的持久化状态控制；flex-basis:auto 才会采用下方绑定的 width。 */
  flex: 0 0 auto;
  max-width: clamp(260px, 24vw, 340px);
  min-width: 0;
  /* 与右栏 .ds-main 同理：这一环不断，.ds-side-card 的 min-height:0 就传不下去，
     右栏内容一长，左栏卡片会被一起顶高而不是自己内部滚动。 */
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.ds-main {
  flex: 1 1 auto;
  min-width: 0;
  /* 必须显式写 0：flex 子项默认 min-height:auto，会拒绝收缩到内容高度以下。
     缺这一行时，页签面板里嵌入的「数据库管理器」有 100+ 张表时会把本栏顶到
     视口之外，整页跟着长出滚动条，左栏数据源列表被顶出可视区。
     写了 0 之后，ReTab 的 flex:1 + min-height:0 钳位链才真正生效，
     超出部分由内层面板自己滚动。 */
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl, 16px);
  box-shadow: var(--shadow-sm);
}
.ds-main :deep(.re-tab-underline__nav) {
  padding-inline: 32px;
}
.ds-main :deep(.re-tab-underline__panel) {
  padding: 24px 32px;
}

/* ---------------- 左栏 ---------------- */
/* 白卡片落在浅灰画布上：卡片壳只写一次，左右两栏共用同一套规格 */
.ds-side-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  /* 撑满左栏高度；min-height:0 让内部列表能真正收缩并滚动，而不是把卡片顶高 */
  flex: 1 1 auto;
  min-height: 0;
  background: var(--bg-container, #fff);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-xl, 16px);
  box-shadow: var(--shadow-md, 0 4px 12px rgba(15, 18, 33, 0.06));
  transition: background-color var(--el-transition-duration, 0.2s);
}

/* 左栏目录头：把数量、状态概览和筛选控件拆成清晰的视觉层级。 */
.ds-directory-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.ds-directory-label {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 650;
}
.ds-directory-label__icon {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  color: var(--brand-500);
  background: color-mix(in srgb, var(--brand-500) 12%, transparent);
  border-radius: var(--radius-md, 8px);
}
.ds-directory-count {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  color: var(--text-tertiary);
  white-space: nowrap;
}
.ds-directory-count strong {
  color: var(--text-primary);
  font-size: 17px;
  font-variant-numeric: tabular-nums;
}
.ds-directory-count small {
  font-size: 11px;
}
.ds-directory-summary {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 12px;
  padding: 0 2px;
  color: var(--text-tertiary);
  font-size: 11px;
}
.ds-directory-summary span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.ds-directory-summary i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--text-tertiary);
}
.ds-directory-summary i.is-online { background: var(--pulse-online); }
.ds-directory-summary i.is-abnormal { background: var(--pulse-unknown); }
.ds-directory-summary i.is-offline { background: var(--pulse-offline); }

/* 状态过滤：一行四段 el-segmented（原「纵向四行」ul 列表改版，省出一整行高度）。
   block + size=small：窄栏（260~340px）里四段横向排布不换行。 */
.ds-status {
  width: 100%;
}
/* 插槽内容渲染在 .el-segmented__item-label（flex:1 居中、nowrap）内部，
   覆盖成行内 flex：圆点 + 标签 + 计数水平排布、整体居中。
   选中项文字是白色（--el-segmented-item-selected-color），
   标签/计数用继承色（color: inherit）即可自动适配滑块的「白字」态。 */
.ds-status :deep(.el-segmented__item-label) {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.ds-status__dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.ds-status__label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-status__count {
  flex: none;
  font-size: 12px;
  color: inherit;
  opacity: 0.85;
  font-variant-numeric: tabular-nums;
}

/* 分隔线 */
.ds-side__divider {
  height: 1px;
  background: var(--border-subtle, #eef0f6);
}

/* 左栏搜索行：搜索框 + 类型下拉同一行收缩。
   搜索框吃弹性宽度，类型下拉固定 110px —— 窄栏里两控件并排不换行，
   状态过滤与列表上方因此只占一行，纵向空间留给数据源卡片。 */
.ds-side__search-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ds-side__search-row .ds-side__search {
  flex: 1 1 auto;
  min-width: 0;
}
.ds-side__type {
  flex: 0 0 110px;
  width: 110px;
}
.ds-side__type :deep(.el-select__wrapper),
.ds-side__type :deep(.el-input__wrapper) {
  padding-left: 6px;
  padding-right: 6px;
}


/* 左栏列表：吃掉卡片剩余高度，超出独立滚动，
   这样「添加数据源」按钮始终贴在卡片底部，不会被长列表顶走 */
.ds-side__list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  /* 细滚动条：默认粗滚动条在 260~340px 的窄栏里视觉过重，
     6px 圆角条既可见又不抢数据源卡片的注意力 */
  scrollbar-width: thin;
  scrollbar-color: var(--border-default, #e3e6ef) transparent;
}
.ds-side__list::-webkit-scrollbar {
  width: 6px;
}
.ds-side__list::-webkit-scrollbar-track {
  background: transparent;
}
.ds-side__list::-webkit-scrollbar-thumb {
  background: var(--border-default, #e3e6ef);
  border-radius: var(--el-border-radius-round, 9999px);
}
.ds-side__list::-webkit-scrollbar-thumb:hover {
  background: var(--text-tertiary, #6b7280);
}
/* 首屏加载骨架：替代纯文本「加载中…」，行密度对齐左栏卡片 */
.ds-side__skeleton {
  padding: 10px 2px;
}

/* 数据源卡片：图标块 + 名称/徽标 + 地址 + 右侧状态点。
   批量模式：勾选框绝对定位在卡片内部左上角（视觉在卡片里，DOM 在按钮外），
   卡片按钮批量模式左移出勾选框的空间，避免文字压住勾选框。 */
.ds-item-row {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 2px;
  min-width: 0;
}
/* 系统数据源伪条目：与列表区之间留出呼吸间距，区别于可增删的台账行 */
.ds-item-row--system {
  flex: 0 0 auto;
  margin: 2px 0 6px;
  padding-bottom: 6px;
  border-bottom: 1px dashed var(--border-subtle, #eef0f6);
}
/* 批量勾选框：视觉落在卡片内部（左上角），用绝对定位脱离 flex 流；
   行容器是相对定位锚点。不参与卡片点击（点击卡片仍是选中详情）。 */
.ds-item-row__check {
  position: absolute;
  z-index: 2;
  top: 50%;
  left: 4px;
  transform: translateY(-50%);
}
.ds-item-row .ds-item {
  flex: 1 1 auto;
  min-width: 0;
}
/* 批量模式：卡片左移出勾选框空间，勾选框不被图标/文字遮挡 */
.ds-item-row.is-batch .ds-item {
  padding-left: 34px;
}
.ds-item-row.is-checked .ds-item {
  background: color-mix(in srgb, var(--el-color-primary) 6%, transparent);
  border-color: color-mix(in srgb, var(--el-color-primary) 24%, transparent);
}
.ds-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  font-family: inherit;
  font-size: 13px;
  text-align: left;
  color: var(--text-primary, #1f2430);
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-md, 8px);
  cursor: pointer;
  transition:
    background-color var(--el-transition-duration, 0.2s),
    border-color var(--el-transition-duration, 0.2s);
}
.ds-item:hover {
  background: var(--bg-hover, #f1f2f8);
}
.ds-item.is-active {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
}

/* 批量操作条（仅勾选后显示，浮在列表顶部） */
.ds-side__batch {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 8px;
  padding: 6px 8px;
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 24%, transparent);
  border-radius: var(--radius-lg, 12px);
  background: color-mix(in srgb, var(--el-color-primary) 6%, transparent);
  font-size: 12px;
  color: var(--text-secondary, #5c6270);
}
.ds-side__batch-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.ds-side__batch-all {
  padding: 0;
  border: 0;
  background: none;
  color: var(--el-color-primary);
  font-size: 12px;
  cursor: pointer;
}
.ds-side__batch-all:hover {
  text-decoration: underline;
}
.ds-side__batch-ops {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 4px;
  margin-left: auto;
}
.ds-side__batch-close {
  display: inline-grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: var(--text-tertiary, #6b7280);
  cursor: pointer;
}
.ds-side__batch-close:hover {
  background: var(--bg-hover, #f1f2f8);
  color: var(--text-primary, #1f2430);
}
.ds-item__icon {
  display: grid;
  place-items: center;
  flex: none;
  width: 26px;
  height: 26px;
  --tile: var(--el-color-primary);
  color: var(--tile);
  border-radius: var(--radius-md, 8px);
  background: color-mix(in srgb, var(--tile) 12%, transparent);
}
/* 真实品牌 logo：内联 SVG，随类型色渲染；无品牌的类型退回 mark 缩写徽标 */
.ds-brand {
  width: 20px;
  height: 20px;
  display: block;
}
.ds-brand--lg {
  width: 26px;
  height: 26px;
}
/* 类型品牌徽标：品牌色圆底 + 白色缩写，代替原先全类型同一个 Coin 图标 */
.ds-mark {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 4px;
  border-radius: 9999px;
  background: var(--tile);
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1;
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
}
.ds-mark--sm { min-width: 16px; height: 16px; font-size: 8px; padding: 0 2px; }
.ds-mark--md { min-width: 24px; height: 24px; font-size: 11px; }
.ds-mark--lg { min-width: 26px; height: 26px; font-size: 12px; }
.ds-item__body {
  display: flex;
  flex-direction: column;
  gap: 1px;
  flex: 1 1 auto;
  min-width: 0;
}
.ds-item__row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ds-item__name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.ds-item__chip {
  flex: none;
  padding: 0 6px;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  --tile: var(--el-color-primary);
  color: var(--tile);
  background: color-mix(in srgb, var(--tile) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--tile) 40%, transparent);
  border-radius: var(--el-border-radius-round, 9999px);
}
/* 置顶徽标：橙色「顶」字小圆点，置顶项在列表最前面才被看到 */
.ds-item__pin {
  flex: none;
  min-width: 16px;
  height: 16px;
  padding: 0 3px;
  display: inline-grid;
  place-items: center;
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  color: #fff;
  background: var(--metric-warn, var(--el-color-warning));
  border-radius: var(--el-border-radius-round, 9999px);
}
/* 共享给采集平台徽标：与置顶徽标同形不同色，一眼区分两种标记 */
.ds-item__pin--shared {
  background: var(--metric-ok, var(--el-color-success));
}
/* CDC 探测徽标：色块填充态表达探测结论，文字提示在 title 里带捕获方式或原因 */
.ds-item__cdc {
  flex: none;
  height: 14px;
  padding: 0 4px;
  display: inline-grid;
  place-items: center;
  font-size: 9px;
  font-weight: 700;
  line-height: 1;
  letter-spacing: 0.02em;
  border-radius: var(--el-border-radius-round, 9999px);
  border: 1px solid currentColor;
}
.ds-item__cdc.is-ok {
  color: var(--metric-ok, var(--el-color-success));
  background: color-mix(in srgb, var(--metric-ok, var(--el-color-success)) 12%, transparent);
}
.ds-item__cdc.is-off {
  color: var(--sev-p1-text, var(--el-color-danger));
  background: color-mix(in srgb, var(--sev-p1-text, var(--el-color-danger)) 12%, transparent);
}
.ds-item__addr {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11px;
  color: var(--text-tertiary, #6b7280);
}
.ds-item__last-test {
  color: var(--text-tertiary);
  font-size: 10px;
}
/* 右侧在线状态点：名称过长时先压缩名字，状态点永远可见 */
.ds-item__dot {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--pulse-offline, #9aa3b2);
}
.ds-item__dot.is-online {
  background: var(--pulse-online, #2fbf71);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--pulse-online) 18%, transparent);
}
.ds-item__dot.is-abnormal {
  background: var(--pulse-alarm, #f04a5d);
}
.ds-item__dot.is-offline {
  background: var(--pulse-offline, #9aa3b2);
}
/* 连通性徽标：最近一次测试的连接延迟（仅「测过且连通」出现），位于状态点左侧 */
.ds-item__latency {
  flex: none;
  margin-right: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 16px;
  color: var(--pulse-online, #2fbf71);
  background: color-mix(in srgb, var(--pulse-online, #2fbf71) 12%, transparent);
}
/* 状态文字：与状态点双通道表达，避免只靠颜色识别在线/异常/离线 */
.ds-item__status {
  flex: none;
  margin-right: 4px;
  font-size: 11px;
  line-height: 16px;
  color: var(--text-tertiary, #6b7280);
  white-space: nowrap;
}
.ds-item__status.is-online { color: var(--pulse-online, #2fbf71); }
.ds-item__status.is-abnormal { color: var(--pulse-alarm, #f04a5d); }
.ds-item__status.is-offline { color: var(--pulse-offline, #9aa3b2); }

/* 底部新增按钮（虚线边框） */
.ds-side__add {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  padding: 11px 10px;
  /* 不参与列表的伸缩：列表吃掉剩余高度后，本按钮自然停在卡片底部 */
  flex: none;
  font-family: inherit;
  font-size: 13px;
  color: var(--text-secondary, #5c6270);
  background: transparent;
  border: 1px dashed var(--border-default, #e3e6ef);
  border-radius: var(--radius-lg, 12px);
  cursor: pointer;
  transition:
    color var(--el-transition-duration, 0.2s),
    border-color var(--el-transition-duration, 0.2s),
    background-color var(--el-transition-duration, 0.2s);
}
.ds-side__add:hover {
  color: var(--el-color-primary);
  border-color: color-mix(in srgb, var(--el-color-primary) 45%, transparent);
  background: color-mix(in srgb, var(--el-color-primary) 7%, transparent);
}

/* 「还有 N 条 · 点击加载更多」：弱化的一行，不抢数据源卡片的视觉 */
.ds-side__more {
  display: block;
  width: 100%;
  padding: 8px;
  border: 0;
  background: transparent;
  color: inherit;
  opacity: 0.65;
  font-family: inherit;
  font-size: 12px;
  text-align: center;
  cursor: pointer;
  transition:
    color var(--el-transition-duration, 0.2s),
    opacity var(--el-transition-duration, 0.2s);
}
.ds-side__more:hover {
  opacity: 1;
  color: var(--el-color-primary);
}

/* 驱动库管理弹窗工具条右侧的说明文字 */
.ds-driverlib-hint {
  font-size: 12px;
  color: var(--text-tertiary, #8a90a0);
}

/* ReInput 内部为元素透传，搜索框宽度需用 :deep 命中 el-input 根 */
.ds-side :deep(.ds-side__search) {
  width: 100%;
}

/* ---------------- 右栏整卡（头部 + 页签 + 内容） ---------------- */
/* 头部、页签条、内容合成一张卡：页签条的底线要贯通整卡宽度，
   所以内距分别挂在 .ds-head 与页签面板上，不能挂在整卡上。 */
.ds-main-card {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  background: var(--bg-container, #fff);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-xl, 16px);
  box-shadow: var(--shadow-md, 0 4px 12px rgba(15, 18, 33, 0.06));
  overflow: hidden;
}
/* 页签面板：库内默认只有 padding-top，左右下内距在这里补齐 */
.ds-main-card :deep(.re-tab-underline__panel) {
  padding: 16px 20px 20px;
}

.ds-head {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 16px 20px 14px;
  border-bottom: 1px solid var(--border-subtle, #eef0f6);
}
.ds-head__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.ds-head__main {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  min-width: 0;
}
/* 头部左侧的类型图标块：36px 圆角方块，底色由类型色淡染 */
.ds-head__tile {
  display: grid;
  place-items: center;
  flex: none;
  width: 40px;
  height: 40px;
  --tile: var(--el-color-primary);
  color: var(--tile);
  border-radius: var(--radius-lg, 12px);
  background: color-mix(in srgb, var(--tile) 14%, transparent);
}
.ds-crumb {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-tertiary, #6b7280);
}
.ds-crumb__icon {
  color: var(--el-color-primary);
}
.ds-crumb__arrow {
  color: var(--text-tertiary, #6b7280);
  opacity: 0.7;
}
.ds-head__actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ds-head :deep(.ds-head__search) {
  width: 220px;
}

/* ---------------- 联邦关系画布 ---------------- */
/*
 * 这是目录与连接档案之间的上下文层：它不替代详情页，只把真实成员关系
 * 提到当前连接的上方。画布随工作区填满剩余高度，节点数量增长时由画布缩放与平移浏览。
 */
.ds-relations {
  flex: none;
  padding: 18px 20px 20px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-elevated);
}
.ds-relations__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 14px;
}
.ds-section-kicker {
  margin-bottom: 4px;
  color: var(--text-tertiary);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: .12em;
  text-transform: uppercase;
}
.ds-relations__title {
  margin: 0;
  color: var(--text-primary);
  font-size: 15px;
  font-weight: 650;
  letter-spacing: -.02em;
}
.ds-relations__hint {
  margin: 4px 0 0;
  color: var(--text-tertiary);
  font-size: 11px;
}
.ds-relations__summary {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px 14px;
  color: var(--text-secondary);
  font-size: 11px;
  line-height: 28px;
}
.ds-relations__summary > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.ds-relations__legend-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--text-tertiary);
}
.ds-relations__legend-dot--source { background: var(--brand-500); }
.ds-relations__legend-dot--federation { background: var(--metric-message); }
.ds-relations__legend-line {
  width: 18px;
  height: 1px;
  background: var(--brand-300);
}
.ds-relations__canvas {
  position: relative;
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: var(--bg-container);
}
.ds-relations__empty {
  position: absolute;
  top: 46px;
  right: 2%;
  width: 30%;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  color: var(--text-tertiary);
  font-size: 11px;
}
.ds-text-action {
  min-height: 24px;
  padding: 2px 4px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--brand-600);
  font-size: inherit;
  cursor: pointer;
}
.ds-text-action:hover { text-decoration: underline; }

.ds-selection {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  min-width: 0;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border-subtle);
}
.ds-selection__subject {
  display: flex;
  flex: 1 1 240px;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}
.ds-selection__subject > strong {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 600;
}
.ds-selection__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

/* ---------------- 资源栏：与主机资产页同构 ----------------
   这里不是给旧卡片加装饰，而是把左侧变成独立 rail：宽度由 ReRailSplit
   控制，列表独立滚动，分组可折叠，底部固定收起入口。右侧工作区不参与
   左栏内容高度计算。 */
.ds-side {
  flex: 0 0 auto;
  width: 268px;
  max-width: none;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl, 16px);
  box-shadow: var(--shadow-sm);
  transition: width var(--ease-out, 180ms) ease;
}
.ds-side.is-collapsed {
  flex: 0 0 44px;
  width: 44px !important;
}
.ds-side.is-collapsed + .ds-rail-split {
  display: none;
}
.ds-rail-head {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-bottom: 1px solid var(--border-subtle);
}
.ds-rail-head__row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ds-rail-head__title {
  color: var(--text-primary);
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
}
.ds-rail-head__count {
  color: var(--brand-500);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.ds-rail-head__count i {
  color: var(--text-tertiary);
  font-style: normal;
  font-weight: 400;
}
.ds-rail-head__gap,
.ds-rail-strip__gap {
  flex: 1;
}
.ds-rail-tool {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  color: var(--text-secondary);
  background: var(--bg-hover);
  border: 0;
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
  transition: color var(--ease-out, 150ms) ease, background var(--ease-out, 150ms) ease;
}
.ds-rail-tool:hover:not(:disabled),
.ds-rail-tool.is-on {
  color: var(--brand-500);
  background: var(--brand-50);
}
.ds-rail-tool.is-primary {
  color: var(--text-inverse);
  background: var(--brand-500);
}
.ds-rail-tool:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}
.ds-rail-tool__spin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  animation: ds-cdc-spin 900ms linear infinite;
}
@keyframes ds-cdc-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .ds-rail-tool__spin {
    animation: none;
  }
}
.ds-rail-filters {
  display: flex;
  gap: 3px;
  padding: 3px;
  background: var(--bg-hover);
  border-radius: var(--radius-full, 9999px);
}
.ds-rail-chip {
  display: inline-flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  height: 24px;
  padding: 0 3px;
  color: var(--text-secondary);
  font-size: 11px;
  white-space: nowrap;
  background: transparent;
  border: 0;
  border-radius: var(--radius-full, 9999px);
  cursor: pointer;
}
.ds-rail-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-rail-chip b {
  color: var(--text-tertiary);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.ds-rail-chip.is-active {
  color: var(--brand-500);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
}
.ds-rail-chip.is-active b {
  color: var(--brand-500);
}
.ds-rail-abnormal {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.ds-rail-abnormal__item {
  display: flex;
  align-items: baseline;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  color: var(--status-warning);
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm, 6px);
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}
.ds-rail-abnormal__item:hover { border-color: var(--status-warning); }
.ds-rail-abnormal__item span { flex: none; font-weight: 600; }
.ds-rail-abnormal__item small {
  min-width: 0;
  overflow: hidden;
  color: var(--text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-rail-strip {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  min-height: 0;
  padding: 12px 0 10px;
}
.ds-rail-strip__count {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 2px 0;
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  background: transparent;
  border: 0;
  cursor: pointer;
}
.ds-rail-strip__count b {
  color: var(--brand-500);
  font-size: 13px;
}
.ds-rail-strip__dots {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.ds-rail-strip__dots i,
.ds-rail-foot__summary i {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.ds-rail-strip__dots i.is-online,
.ds-rail-foot__summary i.is-online { background: var(--pulse-online); }
.ds-rail-strip__dots i.is-abnormal,
.ds-rail-foot__summary i.is-abnormal { background: var(--pulse-unknown); }
.ds-rail-strip__dots i.is-offline,
.ds-rail-foot__summary i.is-offline { background: var(--pulse-offline); }
.ds-rail-group__label {
  flex: none;
  padding: 10px 10px 3px;
  color: var(--text-tertiary);
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.ds-rail-group {
  margin-bottom: 3px;
}
.ds-rail-group__head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 7px;
  color: var(--text-secondary);
  font-size: 12px;
  text-align: left;
  background: transparent;
  border: 0;
  border-radius: var(--radius-sm, 6px);
  cursor: pointer;
}
.ds-rail-group__head:hover {
  background: var(--bg-hover);
}
.ds-rail-group__head > span {
  flex: 1;
  overflow: hidden;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-rail-group__head small {
  color: var(--text-tertiary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.ds-rail-group__head small b {
  color: var(--status-success);
}
.ds-rail-group__abnormal { color: var(--status-warning); }
.ds-rail-group__offline { color: var(--status-error); }
.ds-rail-group__dot {
  flex: none;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.ds-side__list {
  gap: 2px;
  padding: 6px;
}
.ds-item {
  gap: 8px;
  padding: 6px 8px;
  border-radius: var(--radius-md, 8px);
}
.ds-item__icon {
  width: 26px;
  height: 26px;
  border-radius: var(--radius-sm, 6px);
}
.ds-item__body {
  gap: 1px;
}
.ds-item__name {
  font-size: 12.5px;
}
.ds-item__addr {
  font-size: 11px;
}
.ds-item__chip {
  display: none;
}
.ds-rail-foot {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 7px 9px;
  border-top: 1px solid var(--border-subtle);
}
.ds-rail-foot__summary {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 4px 8px;
  color: var(--text-tertiary);
  font-size: 10px;
}
.ds-rail-foot__summary span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
/* ---------------- 右栏：主机资产页同款工作区 ---------------- */
.ds-main {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-xl, 16px);
  box-shadow: var(--shadow-sm);
}
.ds-main__tabs {
  --re-tabs-radius: calc(var(--radius-xl, 16px) - 1px);
  flex: none;
}
.ds-main :deep(.re-tabs__bar) {
  border-bottom-color: var(--border-subtle);
}
.ds-main :deep(.re-tabs__list) {
  padding-inline: 12px;
}
.ds-main__detail {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.ds-main__detail > :deep(.re-tab-underline) {
  flex: 1 1 auto;
  min-height: 0;
}
.ds-main__detail :deep(.re-tab-underline__nav) {
  padding-inline: 20px;
}
.ds-main__detail :deep(.re-tab-underline__panel) {
  min-height: 0;
  overflow: auto;
  padding: 18px 20px;
}
.ds-relations {
  flex: 1 1 auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 0;
  overflow: hidden;
  padding: 0;
  background: transparent;
  border-bottom: 0;
}
.ds-relations__head {
  flex: none;
  margin-bottom: 0;
  padding: 18px 20px 0;
}
.ds-relations__empty {
  top: 16px;
  right: 16px;
  width: auto;
  max-width: 50%;
  padding: 8px;
  background: var(--bg-container);
  border-radius: var(--radius-md);
}
.ds-main__status {
  display: flex;
  flex: none;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 16px;
  min-height: 38px;
  padding: 5px 14px;
  border-top: 1px solid var(--border-subtle);
  color: var(--text-tertiary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.ds-main__status > span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.ds-main__status i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.ds-main__status i.is-online { background: var(--pulse-online); }
.ds-main__status i.is-abnormal { background: var(--pulse-unknown); }
.ds-main__status i.is-offline { background: var(--pulse-offline); }
.ds-main__status-current {
  min-width: 0;
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ds-main__status-latency {
  margin-left: auto;
}

@media (max-width: 720px) {
  .ds-relations {
    padding: 0;
  }
  .ds-relations__head {
    flex-direction: column;
    gap: 10px;
    padding: 16px 16px 0;
  }
  .ds-relations__summary {
    justify-content: flex-start;
  }
  .ds-selection {
    padding-inline: 16px;
  }
}

/* 「更多」触发器：与相邻按钮同规格（32px 高、无内边距） */
.ds-head__more {
  width: 32px;
  height: 32px;
  padding: 0;
  margin: 0;
  color: var(--el-text-color-regular);
}
.ds-head__more:hover {
  color: var(--el-color-primary);
}
.ds-detail__name {
  margin: 0;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  /* 20px：UI 稿的标题是一行紧凑字号；28px 会把长数据源名挤成两行，头卡高度跟着跳 */
  font-size: 20px;
  font-weight: 700;
  line-height: 1.3;
  letter-spacing: -0.01em;
  color: var(--text-primary, #1f2430);
}
.ds-detail__chip {
  flex: none;
  padding: 2px 10px;
  font-size: 11px;
  font-weight: 600;
  line-height: 18px;
  --tile: var(--el-color-primary);
  color: var(--tile);
  background: color-mix(in srgb, var(--tile) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--tile) 40%, transparent);
  border-radius: var(--el-border-radius-round, 9999px);
}
.ds-detail__badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  font-size: 12px;
  font-weight: 600;
  line-height: 18px;
  --badge: var(--el-text-color-secondary);
  color: var(--badge);
  background: color-mix(in srgb, var(--badge) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--badge) 45%, transparent);
  border-radius: var(--el-border-radius-round, 9999px);
}
.ds-detail__badge.is-on {
  --badge: var(--status-success, var(--el-color-success));
}
.ds-detail__badge.is-warn {
  --badge: var(--status-warning, var(--el-color-warning));
}
.ds-detail__badge.is-off {
  --badge: var(--status-error, var(--el-color-danger));
}
.ds-detail__badge-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}
.ds-detail__last-test {
  flex: none;
  font-size: 11px;
  color: var(--text-tertiary);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.ds-detail__last-test.is-stale {
  color: var(--status-warning, var(--el-color-warning));
}
.ds-detail__stale {
  color: var(--status-warning, var(--el-color-warning));
}

/* ---------------- 概览：统计卡 + 双栏面板 ---------------- */
/* 概览页的「连接配置」区块要吃掉统计卡以下的剩余高度，否则切页签时整页高度跳变 */
.ds-overview {
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1 1 auto;
  min-height: 0;
}
.ds-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
}
.ds-metric {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  min-height: 76px;
  padding: 14px 16px;
  background: var(--bg-container);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg, 12px);
}
.ds-metric > span {
  color: var(--text-tertiary);
  font-size: 11px;
  letter-spacing: .02em;
}
.ds-metric > strong {
  min-width: 0;
  overflow: hidden;
  color: var(--text-primary);
  font-size: 17px;
  font-weight: 650;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-metric__time-value,
.ds-metric__time-value :deep(.re-time) {
  display: flex;
  flex-direction: column;
  gap: 5px;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-metric__time-value :deep(.re-time__relative) {
  margin-top: 0;
  font-weight: 400;
  line-height: 1.4;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-metric__empty {
  color: var(--text-tertiary) !important;
  font-weight: 500 !important;
}
.ds-metric__status-value {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
}
.ds-metric__status-value.is-on { color: var(--status-success); }
.ds-metric__status-value.is-warn { color: var(--status-warning); }
.ds-metric__status-value.is-off { color: var(--status-error); }
.ds-state-glyph {
  display: inline-grid;
  grid-template-columns: repeat(3, 3px);
  align-items: end;
  gap: 2px;
  width: 13px;
  height: 14px;
}
.ds-state-glyph b {
  display: block;
  height: 7px;
  background: currentColor;
  border-radius: 2px 2px 1px 1px;
  opacity: .48;
}
.ds-state-glyph b:nth-child(2) { height: 11px; opacity: .72; }
.ds-state-glyph b:nth-child(3) { height: 14px; opacity: 1; }
/* 统一卡片规格：白底 + 1px 边框 + 12px 圆角（内部排版由 ReStatCard 决定） */
.ds-stats :deep(.re-stat-card) {
  background: var(--bg-container, #fff);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-lg, 12px);
}

/* 概览双栏：左趋势（可撑宽）+ 右配置（定宽）。窄屏回落单列。 */
.ds-overview-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.55fr) minmax(320px, 1fr);
  gap: 16px;
  flex: 1 1 auto;
  min-height: 0;
}
@media (max-width: 1180px) {
  .ds-overview-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* 左列内部：趋势面板吃剩余高度，“其它信息”按内容高度贴在下边 */
.ds-overview-left {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  min-height: 0;
}

/* ---------------- 面板 / 键值表 ---------------- */
.ds-panel {
  padding: 16px;
  background: var(--bg-container, #fff);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-lg, 12px);
  /* 吃满页签面板的可用高度（ReTab stretch → .re-tab-underline__panel）。
     转纵向 flex 是为了让标题与键值表成为两行可控子项；
     键值行按内容自然排、不加滚动，字段更多时面板会被内容顶高而不是压缩行距。 */
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
}
.ds-panel__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
.ds-panel__title {
  margin: 0 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
  flex-shrink: 0;
}
.ds-panel__head .ds-panel__title {
  margin-bottom: 0;
}
/* 图例：色点 + 文案，弱化项用三级文字色 */
.ds-panel__legend {
  display: flex;
  align-items: center;
  gap: 14px;
  font-size: 12px;
  color: var(--text-secondary, #5c6270);
}
.ds-legend {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.ds-legend--muted {
  color: var(--text-tertiary, #6b7280);
}
/* 连接数图例：虚线段示意曲线线型，色与图内连接数序列一致 */
.ds-legend--count {
  color: var(--text-secondary, #5c6270);
}
.ds-legend__dot--dashed {
  background: var(--metric-redis, var(--el-color-danger));
  /* 用渐变画出「虚线段」质感，与实心的延迟图例区分 */
  background-image: linear-gradient(
    90deg,
    currentColor 0 40%,
    transparent 40% 60%,
    currentColor 60% 100%
  );
  opacity: 0.85;
}
.ds-legend__dot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: var(--metric-cpu, var(--el-color-primary));
}
.ds-legend--muted .ds-legend__dot {
  background: var(--border-default, #e3e6ef);
}
/* 趋势画布：嵌入的指标面板（embedded 模式）纵向吃满面板剩余高度，
   空态时占位高度兜底，避免空态把双栏压扁 */
.ds-trend {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 240px;
  margin-top: 12px;
}
.ds-trend :deep(.ds-metrics) {
  flex: 1 1 auto;
  min-height: 0;
}
/* “其它信息”面板按内容高度，不让它抢趋势的伸缩空间 */
.ds-panel--server-stats {
  flex: 0 1 auto;
}
/* 面板底部动作：主按钮整行，下方三个次级动作纵向排布 */
.ds-panel__actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 16px;
  flex-shrink: 0;
}
.ds-panel__actions :deep(.rs-btn),
.ds-panel__actions :deep(.el-button) {
  width: 100%;
  margin-left: 0;
}
.ds-kv {
  margin: 0;
}
.ds-kv__row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 10px 0;
}
.ds-kv__row + .ds-kv__row {
  border-top: 1px solid var(--border-subtle, #eef0f6);
}
.ds-kv__label {
  flex: 0 0 96px;
  margin: 0;
  font-size: 13px;
  color: var(--text-tertiary, #6b7280);
}
.ds-kv__value {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: 13px;
  color: var(--text-primary, #1f2430);
  /* dd 在部分全局重置里是右对齐，这里显式拉回左对齐：
     标签列定宽后，值紧跟标签才是 UI 稿的样子，贴到卡片右边会读成另一列 */
  text-align: left;
  word-break: break-all;
}

/* 页签占位（监控指标 / 操作日志暂无数据来源）：同样吃满可用高度并居中，
   否则四个页签高度不一致，切页签时内容区会跳 */
.ds-placeholder {
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  align-items: center;
  justify-content: center;
  padding: 24px 0;
}
.ds-main__empty {
  padding: 48px 0;
}

/* 系统数据源只读面板：没有台账 id，用静态信息替代所有依赖 id 的页签 */
.ds-system {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow-y: auto;
  padding: 16px 20px 20px;
}
.ds-system__intro {
  flex: 0 0 auto;
}
.ds-system__intro .ds-panel__hint {
  margin-bottom: 4px;
}
.ds-system__actions {
  flex: 0 0 auto;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.ds-system__actions :deep(.rs-btn) {
  width: auto;
  margin-left: 0;
}

/* ---------------- SSH 隧道表单 ---------------- */
/* .ds-form 本身是两列栅格：分组容器、子标题、操作条都必须跨满整行，
   否则只会占掉第一格，把下面的字段挤到第二列去 */
.ds-tunnel-form > .ds-tunnel-row,
.ds-tunnel-form > .ds-sub-title,
.ds-tunnel-form > .ds-tunnel-actions {
  grid-column: 1 / -1;
}
.ds-tunnel-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  column-gap: 18px;
}
/* 表单项下的说明行：口令不回显，必须讲清「留空=不修改」 */
.ds-form-hint {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}

/* 单独占一行、不带表单控件的提示（如「宿主已内置客户端」）：
   去掉上边距，避免和 ReFormItem 的 label 之间出现一段没来由的空档 */
.ds-form-hint--inline {
  margin: 0;
  padding: 6px 0;
}
.ds-sub-title {
  margin: 4px 0 12px;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--el-text-color-secondary);
}
.ds-panel__hint {
  margin: 0 0 16px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
.ds-placeholder-text {
  padding: 18px 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.ds-tunnel-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-top: 4px;
}
.ds-tunnel-id {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* ---------------- 新增/编辑弹窗：左右两栏 ----------------
   左侧类型面板（搜索 + 类型列表）+ 右侧连接表单。整体贴满弹窗 body
   （去掉 koi ReDialog 默认 8px 内边距），左栏淡色底 + 右边框分隔，右栏白底表单。
   固定高度让左右两栏各自内部滚动，而不是把整弹窗撑出滚动条。 */
.ds-create-dialog :deep(.el-dialog__body) { padding: 0 !important; }
.ds-create-dialog :deep(.dialog-content-wrapper) { padding-right: 0; overflow: hidden; }
.ds-create-dialog :deep(.dialog-content-wrapper > *) { padding-right: 0; }

/* CDC 能力探测：开关 + 方形探测按钮 + 结果标签；原因/建议各一组短列表 */
.ds-cdc {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}
.ds-cdc__probe {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ds-cdc__detail {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
}
/* 探测前置条件：禁用态按钮的 tooltip 多数浏览器不触发，原因必须直接可见 */
.ds-cdc__need {
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.5;
}
.ds-cdc__list {
  margin: 0;
  padding-left: 18px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
}
.ds-cdc__list--block {
  color: var(--sev-p1-text);
}
/* 逐项检查：与同步向导同口径的 chip 列表（成功绿 / 未过红） */
.ds-cdc__checks {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.ds-create {
  display: flex;
  flex-direction: column;
  height: min(540px, calc(92vh - 150px));
  min-height: 420px;
}
/* 顶部模式分栏：不占两栏滚动高度，切换后只换主体 */
.ds-create__mode-row {
  flex: 0 0 auto;
  padding: 12px 16px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.ds-create__mode {
  max-width: 380px;
}
/* 主体：类型面板 | 连接表单，吃满剩余高度让两栏各自滚动 */
.ds-create__body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: stretch;
}

/* 系统数据源模式：只读说明区，不再展示连接表单 */
.ds-create__system {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
  padding: 20px 24px;
  background: var(--el-fill-color-light, #f5f7fa);
}
.ds-create__system .el-alert {
  width: 100%;
  max-width: 620px;
}
.ds-create__system-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.8;
  color: var(--el-text-color-regular);
}

/* 左栏：类型选择 */
.ds-create__side {
  flex: 0 0 232px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 12px;
  background: var(--el-fill-color-light, #f5f7fa);
  border-right: 1px solid var(--el-border-color-lighter);
  min-width: 0;
}
.ds-create__search { flex: 0 0 auto; }
.ds-create__types {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-right: 2px;
}
.ds-create__none {
  margin: 10px 0;
  font-size: 12px;
  text-align: center;
  color: var(--el-text-color-placeholder);
}
.ds-type-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 7px 10px;
  border: 1px solid transparent;
  border-radius: var(--el-border-radius-base, 6px);
  background: transparent;
  cursor: pointer;
  text-align: left;
  transition: background 0.15s, border-color 0.15s;
}
.ds-type-item:hover { background: var(--el-fill-color, #f0f2f5); }
.ds-type-item.is-active {
  background: var(--el-color-primary-light-9, #ecf5ff);
  border-color: var(--el-color-primary-light-7, #d9ecff);
}
.ds-type-item__tile {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: var(--el-border-radius-base, 6px);
  color: #fff;
  background: var(--tile, var(--el-color-primary));
}
.ds-type-item__label {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  color: var(--el-text-color-regular);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-type-item.is-active .ds-type-item__label {
  color: var(--el-color-primary);
  font-weight: 600;
}

/* 右栏：连接表单 */
.ds-create__main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 16px 20px 8px;
}
.ds-create__head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-bottom: 14px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.ds-create__tile {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: var(--el-border-radius-base, 8px);
  color: #fff;
  background: var(--tile, var(--el-color-primary));
}
.ds-create__heading { flex: 1 1 auto; min-width: 0; }
.ds-create__name {
  font-size: 15px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--el-text-color-primary);
}
.ds-create__desc {
  margin-top: 3px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
.ds-create__badge {
  flex: 0 0 auto;
  padding: 2px 8px;
  border-radius: var(--el-border-radius-base, 4px);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9, #ecf5ff);
  border: 1px solid var(--el-color-primary-light-8, #e0efff);
}
.ds-create__form { margin-top: 8px; }

/* 测试连接行 + 高级设置行：跨满两列 */
.ds-create__test,
.ds-create__advanced { grid-column: 1 / -1; }
.ds-create__test {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 2px 0 12px;
}
.ds-create__test-result {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
}
.ds-create__test-result.is-ok { color: var(--el-color-success); }
.ds-create__test-result.is-fail { color: var(--el-color-danger); }
.ds-create__test-hint { font-size: 12px; color: var(--el-text-color-placeholder); }
.ds-create__advanced-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.ds-create__advanced-toggle:hover { color: var(--el-color-primary); }
.ds-create__advanced-form { margin-top: 4px; }

/* 窄屏：左右两栏改为上下堆叠，类型面板限高避免占满整屏 */
@media (max-width: 720px) {
  .ds-create { flex-direction: column; height: auto; min-height: 0; }
  .ds-create__body { flex-direction: column; }
  .ds-create__side {
    flex: 0 0 auto;
    border-right: none;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }
  .ds-create__types { max-height: 180px; }
  .ds-create__main { overflow: visible; }
  .ds-create__system { padding: 16px; }
}

/* ---------------- 弹窗表单 ---------------- */
.ds-form {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 18px;
}
.ds-form :deep(.el-form-item) { margin-bottom: 16px; }
.ds-form :deep(.is-full) { grid-column: 1 / -1; }

/* 控制方式下方的说明：与 ReFormItem 的 label 同字号弱化一档，
   整行占满（.is-full 的 grid-column 会传染给相邻兄弟，这里显式复位） */
.ds-control-hint {
  grid-column: 1 / -1;
  margin: -8px 0 16px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
.ds-control-hint code {
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--el-fill-color-light);
  font-family: Consolas, Monaco, monospace;
  font-size: 11px;
}
.ds-form :deep(.el-form-item__label) {
  width: auto !important;
  height: auto;
  margin-bottom: 6px;
  padding: 0;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  color: var(--el-text-color-regular);
}
.ds-form :deep(.el-form-item__content) { margin-left: 0 !important; }

/* ---------------- 跨库合并（Calcite 联邦查询） ---------------- */
.ds-merge {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.ds-merge__hint {
  margin: 0 0 8px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
/* 成员候选列表：最高 46vh 内部滚动，成员多时不把弹窗撑出屏 */
.ds-merge__members {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: min(46vh, 420px);
  overflow-y: auto;
  padding: 2px;
}
.ds-merge__member {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-border-radius-base, 8px);
  background: var(--el-fill-color-lighter, #fafafa);
  cursor: pointer;
  transition:
    border-color var(--el-transition-duration, 0.15s) ease,
    background-color var(--el-transition-duration, 0.15s) ease;
}
.ds-merge__member:hover {
  border-color: color-mix(in srgb, var(--el-color-primary) 45%, transparent);
  background: var(--el-fill-color-light, #f5f7fa);
}
.ds-merge__member-icon {
  flex: 0 0 auto;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  color: #fff;
  background: var(--tile, var(--el-color-primary));
}
.ds-merge__member-body {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ds-merge__member-body b {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.ds-merge__member-meta {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}
.ds-merge__empty {
  margin: 0;
  padding: 10px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-placeholder);
}

/* ---------------- 表结构浏览 ---------------- */
.ds-schema { display: flex; flex-direction: column; gap: 10px; }
.ds-schema__bar { display: flex; align-items: center; gap: 8px; }
.ds-schema__label { font-size: 13px; color: var(--el-text-color-regular); flex: 0 0 auto; }
.ds-schema__select { flex: 0 0 300px; }
/* 字段栏单独一行：表名与字段名都较长，并排会把两张下拉都压窄 */
.ds-schema__column { flex: 1 1 auto; margin-bottom: 8px; }
.ds-schema__count { margin-left: auto; font-size: 12px; color: var(--el-text-color-secondary); }
.ds-schema__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

/* ---------------- 显示进程（需求 4） ---------------- */
.ds-process {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ds-process__bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ds-process__count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.ds-process__spacer {
  flex: 1 1 auto;
}
.ds-process__error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}
.ds-process__muted {
  color: var(--el-text-color-placeholder);
}
.ds-process__empty {
  padding: 24px 16px;
  text-align: center;
}
.ds-process__empty-title {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.ds-process__empty-tip {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}
/* 慢查询语句格：语句可能很长，必须让省略号生效，复制图标固定在右侧不参与压缩。
   图标默认半透明，hover 行或图标本身才提亮 —— 常显会喧宾夺主，看不见也不影响发现。 */
.ds-slow-stmt {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  width: 100%;
}
.ds-slow-stmt__text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ds-slow-stmt__copy {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.ds-slow-stmt:hover .ds-slow-stmt__copy,
.ds-slow-stmt__copy:focus-visible {
  opacity: 1;
}
.ds-slow-stmt__copy:hover {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}
.ds-pill { border-radius: var(--el-radius-full, 9999px) !important; }

/* 查看数据库文档弹窗：iframe 占满弹窗高，出错/加载中给出可读提示 */
.ds-db-doc__body {
  height: 620px;
  display: flex;
  flex-direction: column;
}
.ds-db-doc__loading {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--el-text-color-placeholder);
  font-size: 13px;
}
.ds-db-doc__error {
  flex: 1;
  margin: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1.5;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}
.ds-db-doc__frame {
  flex: 1;
  width: 100%;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: #fff;
}

.mono {
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

/* ---------------- 查看数据库文档 ---------------- */
.ds-doc-dialog :deep(.el-dialog__body) {
  padding: 0;
  overflow: hidden;
}
.ds-doc-body {
  display: flex;
  flex-direction: column;
  height: 70vh;
  min-height: 420px;
}
.ds-doc-frame {
  flex: 1;
  border: none;
  background: #fff;
  width: 100%;
}
.ds-doc-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

/* 窄屏才切成上下布局；桌面宽度与主机资产页一致，始终保持左右工作区。 */
@media (max-width: 600px) {
  .ds-layout {
    flex-direction: column;
    gap: 12px;
  }
  .ds-side {
    flex: 0 0 auto;
    width: 100% !important;
    max-width: none;
    height: 260px;
    max-height: 38vh;
  }
  .ds-side.is-collapsed {
    flex: 0 0 100%;
    width: 100% !important;
    height: 44px;
    min-height: 44px;
    max-height: 44px;
  }
  .ds-side.is-collapsed .ds-rail-strip {
    flex-direction: row;
    padding: 5px 12px;
  }
  .ds-side.is-collapsed .ds-rail-strip__dots {
    flex-direction: row;
  }
  .ds-side.is-collapsed + .ds-rail-split,
  .ds-rail-split {
    display: none;
  }
  .ds-main {
    flex: 1 1 auto;
    min-height: 360px;
  }
  .ds-head__actions {
    flex: 1 1 auto;
    justify-content: flex-end;
  }
}
@media (max-width: 640px) {
  .ds-head__actions {
    width: 100%;
    justify-content: flex-start;
    flex-wrap: wrap;
  }
  .ds-head :deep(.ds-head__search) {
    width: 100%;
  }
  .ds-kv__label {
    flex-basis: 96px;
  }
}
/* KPI 四卡降级成两列。
   断点同样后移到 1280px：左栏占了 340、菜单占了约 220，
   视口 1280 时右栏只剩约 720，四张 KPI 卡各 165px，
   「连接延迟 6.16 秒」这类值会折行，所以在这之前就该降成两列。 */
@media (max-width: 1280px) {
  .ds-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .ds-stats {
    grid-template-columns: 1fr;
  }
  .ds-form {
    grid-template-columns: 1fr;
  }
}

/* ---------------- 动效降级（prefers-reduced-motion） ----------------
   逐个列出本文件自带 transition 的选择器，不写 `*` / `.ds *` 通配：
   通配会把卡片里 ReStatCard / ReInput / el-dropdown 内部的合法过渡一起掐掉。
   本文件这些选择器都只带 transition（无 animation），故只关 transition。 */
@media (prefers-reduced-motion: reduce) {
  .ds-side-card,
  .ds-item,
  .ds-side__add {
    transition: none;
  }
}

/* ---------------- 键盘焦点可见性 ---------------- */
.ds button:focus-visible,
.ds [tabindex="0"]:focus-visible {
  outline: 2px solid var(--brand-500);
  outline-offset: -2px;
  box-shadow: var(--focus-ring);
}
/* ---------------- JDBC 驱动 jar 上传 ---------------- */
.ds-driver-jar {
  display: flex;
  gap: 8px;
  align-items: center;
  width: 100%;
}

.ds-driver-jar-select {
  flex: 1;
  min-width: 0;
}

/* 中间件客户端：没有「选哪个 jar」的下拉，用一段状态文字占住左侧，
   让上传按钮靠右对齐，和 JDBC 那行的视觉节奏一致 */
.ds-driver-jar-state {
  flex: 1;
  min-width: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

/* 文件 input 只作为「点击上传」的触发点，不直接暴露给用户：
   各浏览器的 file input 很难一致地藏起来，而它又是唯一可靠的取文件方式 */
.ds-driver-jar-file {
  display: none;
}

/* ---------------- JDBC 额外连接参数编辑器 ---------------- */
.ds-xparam {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}

.ds-xparam__row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ds-xparam__key {
  width: 230px;
  flex: 0 0 auto;
}

.ds-xparam__value {
  flex: 1;
  min-width: 0;
}

.ds-xparam__foot {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
</style>
