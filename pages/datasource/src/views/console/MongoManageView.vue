
<template>
  <div class="dsm tel-page data-workspace data-console" :class="{ 'is-fullscreen': isFullscreen }">
    <!-- Winc 工作台外壳：顶栏（品牌徽标 / 标题 / 状态 / 工具）+ 资源管理器 + 内容区 + Winc 状态栏 -->
    <DsWincWorkbench
      v-model:orientation="layoutOrientation"
      title="MongoDB 文档管理"
      icon="Coin"
      badge="MG"
      :status-text="loading ? '刷新中' : gap ? '读取失败' : '就绪'"
      :status-tone="gap ? 'error' : loading ? 'loading' : 'running'"
      :meta="source ? `${source.host}:${source.port || 27017}` : ''"
      :show-tabs="false"
      sidebar-title="资源管理器"
      sidebar-icon="Coin"
      :sidebar-width="320"
      :sidebar-min="260"
      :sidebar-max="560"
      storage-key="mongo-left-width"
      :loading="loading"
      refresh-tip="刷新"
      refresh-test-id="dsm-btn-refresh"
      :feature-panel="wincF"
      :show-sidebar="wincF.isOn('panel-sidebar')"
      language="MongoDB"
      :workspace="source ? source.name : '未选择数据源'"
      :breadcrumb="['数据源中心', source ? source.name : '未选择数据源', '集合数据']"
      @refresh="refresh"
    >
      <template #toolbar>
        <ReButton v-if="wincF.isOn('btn-layout')"
          layout="square"
          :icon="layoutOrientation === 'horizontal' ? 'Sort' : 'Operation'"
          :tip="layoutOrientation === 'horizontal' ? '切换为上下分屏' : '切换为左右分栏'"
          aria-label="切换左右或上下排布"
          data-testid="dsm-layout-toggle"
          @click="toggleLayoutOrientation"
        />

        <div v-if="wincF.isOn('btn-db')" class="dsm-db-select" data-testid="dsm-db-select">
          <ReSelect
            v-model="activeDatabase"
            :options="dbOptions"
            :disabled="databases.length === 0"
            :placeholder="databases.length ? '选择逻辑库' : (gap ? '未读取到库' : '—')"
            filterable
            @change="onDbChange"
          />
        </div>
        <ReButton v-if="wincF.isOn('btn-test')" size="small" icon="Connection" tip="测试连接" show-text data-testid="dsm-btn-test" :disabled="!source" :loading="testing" @click="testConnection">测试连接</ReButton>
        <ReButton v-if="wincF.isOn('btn-write')" size="small" icon="EditPen" tip="写入操作" show-text data-testid="dsm-btn-write" :disabled="!source" @click="openWrite">写入操作</ReButton>
        <DsAutoRefreshSwitch v-if="wincF.isOn('btn-auto')" v-model="autoRefreshInterval" :countdown="autoRefreshCountdown" />
      </template>

      <template #sidebar>
        <div class="dsm-sidebar">
        <!-- 集合名过滤 -->
        <div class="dsm-search-section">
          <ReInput v-model="collectionFilter" placeholder="集合名过滤" @keyup.enter="loadCollections" />
          <ReButton type="primary" size="small" :loading="loading" @click="loadCollections"><template #icon><ReIcon name="Search" size="12" /></template>查询</ReButton>
        </div>

        <div class="dsm-view-bar">
          <span class="dsm-view-count">{{ filteredCollections.length }} 集合</span>
        </div>

        <!-- 集合列表；顶部细扫描条 = 加载中（切库/刷新时自动重读） -->
        <div class="dsm-key-list">
          <div class="dsm-scan-bar" :class="{ 'is-active': loading }" data-testid="dsm-scan-bar"><span /></div>
          <div
            v-for="row in filteredCollections"
            :key="row.name"
            class="dsm-tree-node"
            :class="{ active: activeCollection === row.name }"
            :title="row.name"
            data-testid="dsm-collection-node"
            @click="selectCollection(row.name)"
          >
            <ReIcon name="Document" size="13" class="dsm-tree-icon" />
            <span class="dsm-tree-label">{{ row.name }}</span>
            <span class="dsm-tree-count">{{ row.estimatedCount == null ? "—" : row.estimatedCount }}</span>
          </div>
          <div v-if="filteredCollections.length === 0" class="dsm-tree-node">
            <span class="dsm-tree-label">{{ gap ? "未读取到集合" : "该库暂无集合" }}</span>
          </div>
        </div>
        </div>
      </template>

      <MiddlewareGap v-if="gap" :text="gap" @retry="refresh" />

      <div v-else class="dsm-content">
        <!-- 统计卡：逻辑库数 + 集合数（有数据时展示，顶部 3px 色条） -->
        <div class="stat-grid" v-if="databases.length || collections.length">
          <div class="stat-card" style="--accent: var(--brand-500, var(--apm-accent))">
            <div class="stat-label">逻辑库</div>
            <div class="stat-value">{{ databases.length }}</div>
            <div class="stat-trend">可切换</div>
          </div>
          <div class="stat-card" style="--accent: var(--status-success, var(--apm-success))">
            <div class="stat-label">集合总数</div>
            <div class="stat-value">{{ collections.length }}</div>
            <div class="stat-trend">{{ filteredCollections.length }} 匹配</div>
          </div>
        </div>
      <!-- 顶部信息带：视觉（圆角/透明边框/双层投影）由模板上的 re-surface 类统一提供，这里只留布局 -->
      <div class="dsm-info-card re-surface">
        <div class="dsm-info-row"><span class="dsm-info-label">数据源</span><span class="dsm-info-value">{{ source ? source.name : "未选择" }}</span></div>
        <div class="dsm-info-row"><span class="dsm-info-label">连接地址</span><span class="dsm-info-value mono">{{ source ? `${source.host || "127.0.0.1"}:${source.port || 27017}` : "—" }}</span></div>
        <div class="dsm-info-row"><span class="dsm-info-label">当前库</span><span class="dsm-info-value mono" data-testid="dsm-active-database">{{ activeDatabase || "—" }}</span></div>
        <div class="dsm-info-row"><span class="dsm-info-label">集合数</span><span class="dsm-info-value mono">{{ collections.length }}</span></div>
        <div class="dsm-info-row">
          <span class="dsm-info-label">状态</span>
          <ReTag :type="gap ? 'danger' : 'success'">{{ gap ? "读取失败" : "正常" }}</ReTag>
        </div>
        <div class="dsm-info-row"><span class="dsm-info-label">服务端版本</span><span class="dsm-info-value mono">{{ version || "未探测" }}</span></div>
      </div>

      <!-- 只读查询面板：Mongo Shell 表达式（find/findOne/count/countDocuments/aggregate） -->
      <div class="dsm-query-panel">
        <div class="dsm-query-toolbar">
          <ReButton size="small" type="primary" icon="VideoPlay" tip="执行（Ctrl+Enter）" show-text data-testid="dsm-btn-exec" :disabled="!source || !queryText.trim()" :loading="queryRunning" @click="executeQuery">执行</ReButton>
          <ReButton size="small" icon="Delete" tip="清空编辑器" show-text data-testid="dsm-btn-clear" :disabled="!queryText" @click="clearQuery">清空</ReButton>
          <span class="dsm-spacer" />
          <span class="dsm-query-hint">集合名与只读方法输入即提示；仅支持 find/findOne/count/countDocuments/aggregate</span>
        </div>
        <DbSqlEditor
          v-model="queryText"
          language="mongo"
          :keywords="collectionNames"
          data-testid="dsm-mongo-editor"
          @execute="executeQuery"
        />
        <!-- 服务端拒绝 / 网络错误 -->
        <div v-if="queryError" class="dsm-query-error" data-testid="dsm-query-error">{{ queryError }}</div>
        <div class="dsm-query-result" data-testid="dsm-query-result">
          <div class="dsm-query-header">
            查询结果
            <span v-if="queryResult.rowCount > 0" class="dsm-query-meta">
              {{ queryResult.rowCount }} 行 · {{ queryResult.executionTimeMs }} ms
              <DsQueryTruncatedHint
                :truncated="queryResult.truncated"
                :shown="queryResult.rows.length"
                :total="queryResult.totalRows"
                dialect="mongo"
              />
            </span>
          </div>
          <!-- 高度交给 ReTable 的 fill 模式（缺省开启）：本面板是 flex 列，表头在上、
               表体吃掉剩余高度并在内部滚动。原来这里写 height="280px"，那是**普通 HTML 属性**，
               ReTable 只认 layout-table 里的 height —— 它既没生效，又让人误以为表格被钉死在 280px。 -->
          <ReTable v-if="queryResult.columns.length > 0" :data="queryResult.rows" :columns="queryResult.columns" stripe border @row-click="onRowClick" :config="{ pagination: { enable: false } }"/>
          <!-- 空状态收小：el-empty 默认 image-size 160，加上上下 40px padding 整体接近 300px，
               塞进这个 260px 起的面板会被 overflow:hidden 从底部切掉 —— 截图里连「暂无数据」的
               说明文字都看不见。收小插图 + 允许极窄时自己滚，就不再被裁。 -->
          <ReEmpty v-else :image-size="88" description="点击左侧集合或输入 db.<集合>.find() 执行查询；点击结果行可查看完整文档" />
        </div>
      </div>
      </div>
    </DsWincWorkbench>

    <!-- 文档查看弹窗：按 _id 拉完整文档 -->
    <ReDialog v-model="docVisible" :title="`文档 - ${activeCollection}`" width="720px">
      <pre v-if="docText" class="dsm-doc-json" data-testid="dsm-doc-json">{{ docText }}</pre>
      <div v-else class="dsm-empty-inline">正在读取…</div>
    </ReDialog>

    <!-- 写入操作：建库/集合、插入/更新/删除文档、删集合/库 -->
    <ReDialog v-model="writeVisible" title="MongoDB 写入操作" width="760px">
      <div class="dsm-write-form">
        <div class="dsm-form-item">
          <label>操作</label>
          <ReSelect v-model="writeForm.action" :options="writeActions" data-testid="dsm-write-action" />
        </div>
        <div class="dsm-form-item">
          <label>逻辑库</label>
          <ReInput v-model="writeForm.database" placeholder="留空使用数据源默认库" data-testid="dsm-write-database" />
        </div>
        <div class="dsm-form-item" v-if="writeForm.action !== 'dropDatabase'">
          <label>集合</label>
          <ReInput v-model="writeForm.collection" placeholder="集合名" data-testid="dsm-write-collection" />
        </div>
        <div class="dsm-form-item" v-if="writeForm.action === 'update' || writeForm.action === 'delete'">
          <label>文档 _id</label>
          <ReInput v-model="writeForm.id" placeholder="ObjectId 或字符串主键" data-testid="dsm-write-id" />
        </div>
        <div class="dsm-form-item" v-if="writeForm.action === 'insert' || writeForm.action === 'update'">
          <label>文档 JSON</label>
          <textarea v-model="writeForm.document" class="dsm-write-json" rows="10" placeholder='{"name":"demo","status":"ACTIVE"}' data-testid="dsm-write-document" />
        </div>
        <div v-if="writeError" class="dsm-query-error" data-testid="dsm-write-error">{{ writeError }}</div>
        <pre v-if="writeResult" class="dsm-write-result" data-testid="dsm-write-result">{{ JSON.stringify(writeResult, null, 2) }}</pre>
      </div>
      <template #footer>
        <ReButton @click="writeVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="writeSaving" data-testid="dsm-write-submit" @click="submitWrite">执行</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
/**
 * MongoDB 数据源管理页（datasourceId 版控制台）。
 *
 * <p>只读取与操作「数据源管理」里登记的 mongodb 数据源，后端走
 * {@code /ms/monitor/mongodb}（官方同步驱动，每次请求临时建连、客户端按连接串缓存）。
 * 页面定位是「最小闭环」：逻辑库/集合浏览 + Mongo Shell 只读查询 + 文档查看；
 * CRUD、索引与 runCommand 不在本版范围内。</p>
 *
 * <p>查询口径与后端白名单一致：仅 find/findOne/count/countDocuments/aggregate
 * （可链 .limit/.skip/.sort），写方法与 $out/$merge 阶段由服务端拒绝。</p>
 *
 * @author CH
 * @since 4.0.0.43
 */
import "@repo/ui/surface";
import { message } from "@repo/core";
import { computed, onMounted, reactive, ref } from "vue";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReEmpty from "@repo/ui/re-empty";
import ReIcon from "@repo/ui/re-icon";
import ReInput from "@repo/ui/re-input";
import ReSelect from "@repo/ui/re-select";
import ReTable from "@repo/ui/re-table";
import ReTag from "@repo/ui/re-tag";
import DsWincWorkbench from "../../components/console/winc/DsWincWorkbench.vue";
import { useWincFeatures } from "../../composables/useWincFeatures";
import MiddlewareGap from "../../components/console/MiddlewareGap.vue";
import DsAutoRefreshSwitch from "../../components/console/DsAutoRefreshSwitch.vue";
import DsQueryTruncatedHint from "../../components/console/DsQueryTruncatedHint.vue";
import { useAutoRefresh } from "../../composables/useAutoRefresh";
import { useConsoleFullscreen } from "../../composables/useConsoleFullscreen";
import DbSqlEditor from "../../components/console/DbSqlEditor.vue";
import { useMiddlewareSource } from "../../utils/middlewareSource";
import {
  executeMongoQuery,
  fetchMongoCollections,
  fetchMongoDatabases,
  fetchMongoDocument,
  testMongoConnection,
  writeMongo,
  type MongoCollection,
  type MongoDatabase,
  type MongoQueryResult as MongoQueryResultShape,
  type MongoRow,
} from "../../api/mongoManageApi";

defineOptions({ name: "MongoManageView" });

/** ReTable 列定义 */
type Column = { prop: string; label: string; width?: number | string; minWidth?: number };

const { datasourceId, source, gap, bind, fail, ready } = useMiddlewareSource();
/** MongoManageView: standalone /full route -> pure-component immersive mode */
const { isFullscreen } = useConsoleFullscreen();

/**
 * MongoDB 控制台「功能面板」：面板 / 按钮逐项开关，按「当前用户 + mongodb」持久化。
 */
const wincF = useWincFeatures("mongodb", [
  { id: "panel-sidebar", label: "资源管理器", hint: "数据库 / 集合 / 文档树", group: "panel" },
  { id: "btn-layout", label: "分屏方向切换", hint: "左右分栏 / 上下分屏", group: "button" },
  { id: "btn-db", label: "数据库选择", hint: "切换当前逻辑库", group: "button" },
  { id: "btn-test", label: "测试连接", group: "button" },
  { id: "btn-write", label: "写入操作", group: "button" },
  { id: "btn-auto", label: "自动刷新", group: "button" },
]);

/** 逻辑库列表 */
const databases = ref<MongoDatabase[]>([]);
/** 当前逻辑库（shell 里的 db 所指） */
const activeDatabase = ref("");
/** 集合列表 */
const collections = ref<MongoCollection[]>([]);
/** 集合名过滤（侧栏） */
const collectionFilter = ref("");
/** 当前选中集合（查询面板按它补全） */
const activeCollection = ref("");
/** 服务端版本（测试连接后回填） */
const version = ref("");

/** 库/集合读取中 */
/** 工作区排布：左右分栏 / 上下分屏（尺寸与排布记忆由 ReLayout 负责） */
const layoutOrientation = ref<"horizontal" | "vertical">("horizontal");

/** 切换资源管理器与编辑区的相对位置 */
function toggleLayoutOrientation(): void {
  layoutOrientation.value = layoutOrientation.value === "horizontal" ? "vertical" : "horizontal";
}

const loading = ref(false);
/** 测试连接中 */
const testing = ref(false);


/** 逻辑库下拉选项（空库带标记） */
const dbOptions = computed(() => databases.value.map(d => ({
  label: d.empty ? `${d.name}（空库）` : d.name,
  value: d.name,
})));

/** 集合名补全候选（编辑器输入即提示） */
const collectionNames = computed(() => collections.value.map(c => c.name));

/** 按过滤词筛集合（大小写不敏感） */
const filteredCollections = computed(() => {
  const kw = collectionFilter.value.trim().toLowerCase();
  if (!kw) return collections.value;
  return collections.value.filter(c => c.name.toLowerCase().includes(kw));
});

// ==================== 查询面板 ====================

/** 查询编辑器文本（Mongo Shell 表达式） */
const queryText = ref("");
/** 查询执行中 */
const queryRunning = ref(false);
/** 最近一次查询错误（服务端拒绝/网络错误） */
const queryError = ref("");
/** 最近一次查询结果（列由行键并集推导） */
const queryResult = ref<{
  columns: Column[];
  rows: Record<string, unknown>[];
  rowCount: number;
  totalRows: number;
  truncated: boolean;
  executionTimeMs: number;
}>({ columns: [], rows: [], rowCount: 0, totalRows: 0, truncated: false, executionTimeMs: 0 });

/** 文档查看弹窗状态 */
const docVisible = ref(false);
/** 文档 JSON 文本 */
const docText = ref("");

// ==================== 写入操作 ====================
/** 写入弹窗 */
const writeVisible = ref(false);
/** 写入执行中 */
const writeSaving = ref(false);
/** 写入错误 */
const writeError = ref("");
/** 写入结果 */
const writeResult = ref<Record<string, unknown> | null>(null);
/** 写入表单 */
const writeForm = reactive({ action: "createCollection", database: "", collection: "", id: "", document: "" });
/** 写入动作选项 */
const writeActions = [
  { label: "建库/建集合", value: "createCollection" },
  { label: "插入文档", value: "insert" },
  { label: "更新文档", value: "update" },
  { label: "删除文档", value: "delete" },
  { label: "删除集合", value: "dropCollection" },
  { label: "删除库", value: "dropDatabase" },
];

/**
 * 把返回行里的对象/数组值转成 JSON 文本，便于表格展示
 * @param rows 原始行
 * @returns 展示行
 */
function stringifyRows(rows: MongoRow[]): Record<string, unknown>[] {
  return (rows || []).map(row => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) {
      out[key] = value !== null && typeof value === "object" ? JSON.stringify(value) : value;
    }
    return out;
  });
}

/**
 * 由返回行的键推导表格列。
 *
 * <p>与 Neo4j 控制台取首行键不同，这里取<b>全部行的键并集</b>：MongoDB 同一集合
 * 的文档结构可以不同（动态 schema），只按首行推导会让后续行的字段在表里消失。</p>
 *
 * @param rows 行数据
 * @returns 列定义
 */
function toColumns(rows: Record<string, unknown>[]): Column[] {
  const keys: string[] = [];
  for (const row of rows || []) {
    for (const key of Object.keys(row)) {
      if (!keys.includes(key)) keys.push(key);
    }
  }
  return keys.map(key => ({ prop: key, label: key, minWidth: 140 }));
}

/**
 * 执行查询面板里的只读 shell 表达式。
 */
async function executeQuery(): Promise<void> {
  const expression = queryText.value.trim();
  if (!expression) {
    message.warning("请输入查询语句");
    return;
  }
  queryRunning.value = true;
  queryError.value = "";
  try {
    const result: MongoQueryResultShape = await executeMongoQuery({
      datasourceId: datasourceId.value,
      database: activeDatabase.value || undefined,
      expression,
    });
    const rows = stringifyRows(result?.rows || []);
    queryResult.value = {
      columns: toColumns(rows),
      rows,
      rowCount: result?.rowCount ?? rows.length,
      totalRows: result?.totalRows ?? rows.length,
      truncated: !!result?.truncated,
      executionTimeMs: result?.executionTimeMs ?? 0,
    };
    ready();
  } catch (e) {
    queryResult.value = { columns: [], rows: [], rowCount: 0, totalRows: 0, truncated: false, executionTimeMs: 0 };
    queryError.value = String((e as Error)?.message ?? e);
  } finally {
    queryRunning.value = false;
  }
}

/** 清空查询编辑器与结果 */
function clearQuery(): void {
  queryText.value = "";
  queryError.value = "";
  queryResult.value = { columns: [], rows: [], rowCount: 0, totalRows: 0, truncated: false, executionTimeMs: 0 };
}

/**
 * 点击结果行查看完整文档（按 _id 拉取）。
 *
 * @param row 结果行
 */
async function onRowClick(row: Record<string, unknown>): Promise<void> {
  const id = String(row._id ?? "");
  if (!id || id === "undefined") {
    message.warning("该行没有 _id，无法查看完整文档");
    return;
  }
  docText.value = "";
  docVisible.value = true;
  try {
    const doc = await fetchMongoDocument({
      datasourceId: datasourceId.value,
      database: activeDatabase.value || undefined,
      collection: activeCollection.value,
      id,
    });
    docText.value = JSON.stringify(doc ?? {}, null, 2);
    ready();
  } catch (e) {
    docVisible.value = false;
    fail(e, "/ms/monitor/mongodb/document");
  }
}

// ==================== 数据加载 ====================

/** 系统库（默认不进业务视角） */
const SYSTEM_DATABASES = new Set(["admin", "config", "local"]);

/**
 * 读取逻辑库列表并挑选默认库。
 *
 * <p>默认库优先取数据源行配置的库（{@code source.database}），否则取第一个非系统库，
 * 全部都是系统库时用第一个。挑选结果会带上当前库的集合。</p>
 */
async function loadDatabases(): Promise<void> {
  if (!datasourceId.value) return;
  try {
    databases.value = (await fetchMongoDatabases(datasourceId.value)) || [];
  } catch (e) {
    databases.value = [];
    fail(e, "/ms/monitor/mongodb/databases");
    return;
  }
  ready();
  const names = databases.value.map(d => d.name);
  if (names.length === 0) return;
  // MongoDB 数据源的 database 字段是**鉴权库**（建连时 authSource），通常是 admin，
  // 不是业务视角的库。若照搬「配置库优先」，控制台每次都会开在 admin 的系统集合上，
  // 下面「避开系统库」的意图反而成了死代码。口径：配置库是**非系统库**才优先，
  // 否则取第一个业务库，全是系统库时退回第一个。
  const configured = (source.value?.database || "").trim();
  const pick = configured && names.includes(configured) && !SYSTEM_DATABASES.has(configured)
    ? configured
    : (names.find(n => !SYSTEM_DATABASES.has(n)) || names[0]);
  activeDatabase.value = pick;
  await loadCollections();
}

/**
 * 读取当前库的集合列表。
 */
async function loadCollections(): Promise<void> {
  if (!datasourceId.value || !activeDatabase.value) return;
  try {
    collections.value = (await fetchMongoCollections(datasourceId.value, activeDatabase.value)) || [];
    ready();
  } catch (e) {
    collections.value = [];
    fail(e, "/ms/monitor/mongodb/collections");
  }
}

/** 逻辑库下拉切换：重置选中与结果，重读集合 */
function onDbChange(value: string | number | null | undefined): void {
  if (value === "" || value == null) return;
  activeDatabase.value = String(value);
  activeCollection.value = "";
  collectionFilter.value = "";
  clearQuery();
  void loadCollections();
}

/**
 * 点击集合：填入 {@code db.<集合>.find()} 并立即执行（最小闭环：点一下就能看到文档）。
 *
 * @param name 集合名
 */
function selectCollection(name: string): void {
  activeCollection.value = name;
  queryText.value = `db.${name}.find()`;
  void executeQuery();
}

/**
 * 测试连接（走 MongoDB 管理探测：ping + buildInfo）。
 */
async function testConnection(): Promise<void> {
  if (!datasourceId.value) return;
  testing.value = true;
  try {
    const result = await testMongoConnection({ datasourceId: datasourceId.value });
    if (result?.connected) {
      version.value = result.version || "";
      message.success(result.version ? `连接成功 · MongoDB ${result.version}` : "连接成功");
      ready();
    } else {
      message.error(result?.message || "连接失败");
    }
  } catch (e) {
    fail(e, "/ms/monitor/mongodb/test");
  } finally {
    testing.value = false;
  }
}

/**
 * 全量刷新：重新绑定数据源并重读库与集合。
 */
async function refresh(): Promise<void> {
  loading.value = true;
  try {
    await bind("mongodb");
    if (!source.value) return;
    await loadDatabases();
  } finally {
    loading.value = false;
  }
}

/**
 * 打开写入弹窗：默认带当前库/集合，避免重复输入。
 */
function openWrite(): void {
  writeForm.action = "createCollection";
  writeForm.database = activeDatabase.value || "";
  writeForm.collection = activeCollection.value || "";
  writeForm.id = "";
  writeForm.document = "";
  writeError.value = "";
  writeResult.value = null;
  writeVisible.value = true;
}

/**
 * 提交写入操作。
 */
async function submitWrite(): Promise<void> {
  writeError.value = "";
  writeResult.value = null;
  if (!writeForm.database.trim()) {
    writeError.value = "逻辑库不能为空";
    return;
  }
  if (writeForm.action !== "dropDatabase" && !writeForm.collection.trim()) {
    writeError.value = "集合不能为空";
    return;
  }
  if ((writeForm.action === "update" || writeForm.action === "delete") && !writeForm.id.trim()) {
    writeError.value = "文档 _id 不能为空";
    return;
  }
  if ((writeForm.action === "insert" || writeForm.action === "update") && !writeForm.document.trim()) {
    writeError.value = "文档 JSON 不能为空";
    return;
  }
  writeSaving.value = true;
  try {
    const result = await writeMongo({
      datasourceId: datasourceId.value,
      action: writeForm.action,
      database: writeForm.database.trim(),
      collection: writeForm.collection.trim(),
      id: writeForm.id.trim(),
      document: writeForm.document,
    });
    writeResult.value = result;
    message.success("写入操作已完成");
    // 异步刷新：连续写操作时不要在弹窗内 await 整页重载，否则后续控件会被重建/卡住。
    void refresh();
  } catch (e) {
    writeError.value = (e as Error)?.message || String(e);
  } finally {
    writeSaving.value = false;
  }
}

onMounted(() => {
  void refresh();
});

/**
 * 自动刷新：按档位重读逻辑库与集合。
 *
 * <p>默认关闭。Mongo 页的刷新是「重新绑定 + 全量读库」，对目标实例是一次
 * {@code listDatabases} 级别的调用，用户没主动开就不该按节奏打。</p>
 */
const {
  interval: autoRefreshInterval,
  countdown: autoRefreshCountdown,
} = useAutoRefresh({
  onRefresh: refresh,
  storageKey: "datasource.mongo",
});

</script>

<style scoped>
/* ========================================================
   MongoDB 文档管理 · koi 令牌
   颜色/圆角/阴影/过渡取 koi 令牌，--apm-* 兜底（hotsport 不加载 koi，var(--koi, var(--apm-*)) 不会崩）
   ======================================================== */
.dsm { display: flex; flex-direction: column; height: 100%; min-height: 100%; background: var(--bg-fill, var(--apm-neutral-bg)); }

/* 页头（ReSectionHead 根元素承接 class，内部标题/描述/操作区通过 :deep 定制） */
.page-head { flex-wrap: wrap; }
.page-head :deep(.re-section-head__title) { font-size: 16px; font-weight: 600; letter-spacing: 0.2px; color: var(--text-primary, var(--apm-fg)); }
.page-head :deep(.re-section-head__desc) { color: var(--text-tertiary, var(--apm-muted)); line-height: 1.5; }
.page-head :deep(.re-section-head__actions) { flex-wrap: wrap; align-items: center; gap: 8px; }

.dsm-db-select { width: 220px; flex-shrink: 0; }

/* 统计卡：4 列网格，大数字 + 顶部 3px 色条 */
.stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.stat-card { position: relative; overflow: hidden; background: var(--bg-container, var(--apm-panel)); border: 1px solid var(--border-subtle, var(--apm-border-soft)); border-radius: var(--radius-lg, var(--apm-radius-lg)); padding: 16px 20px; box-shadow: var(--shadow-sm, var(--apm-shadow-card)); transition: box-shadow var(--transition-base, var(--apm-t-base)), transform var(--transition-base, var(--apm-t-base)); }
.stat-card::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px; background: var(--accent, var(--brand-500, var(--apm-accent))); border-radius: var(--radius-lg, var(--apm-radius-lg)) var(--radius-lg, var(--apm-radius-lg)) 0 0; }
.stat-card:hover { box-shadow: var(--shadow-md, var(--apm-shadow-card-hover)); transform: translateY(-1px); }
.stat-label { font-size: 12px; color: var(--text-secondary, var(--apm-fg-regular)); font-weight: 500; margin-bottom: 8px; letter-spacing: 0.02em; }
.stat-value { font-size: 28px; font-weight: 700; font-variant-numeric: tabular-nums; color: var(--text-primary, var(--apm-fg)); line-height: 1.1; margin-bottom: 6px; }
.stat-trend { font-size: 11px; color: var(--text-tertiary, var(--apm-muted)); font-weight: 500; }

/* 股体分栏 */
.dsm-body { flex: 1; min-height: 0; overflow: hidden; }
.dsm-sidebar { border: 1px solid var(--border-subtle, var(--apm-border-soft)); border-radius: var(--radius-md, var(--apm-radius-md)); background: var(--bg-container, var(--apm-panel)); overflow: hidden; flex-shrink: 0; display: flex; flex-direction: column; }
.dsm-search-section { display: flex; gap: 6px; padding: 10px 12px; border-bottom: 1px solid var(--border-subtle, var(--apm-border-soft)); }
.dsm-search-section > *:first-child { flex: 1; }
.dsm-view-bar { display: flex; align-items: center; gap: 4px; padding: 8px 12px; border-bottom: 1px solid var(--border-subtle, var(--apm-border-soft)); }
.dsm-view-count { font-size: 12px; color: var(--text-tertiary, var(--apm-muted)); }
.dsm-key-list { flex: 1; padding: 6px 0; min-height: 80px; overflow-y: auto; }
.dsm-tree-node { position: relative; display: flex; align-items: center; gap: 6px; padding: 6px 12px; cursor: pointer; transition: background 0.15s var(--ease-out); background: var(--bg-container, var(--apm-panel)); }
.dsm-tree-node:hover { background: var(--bg-hover, var(--apm-panel-active)); }
.dsm-tree-node.active { background: var(--bg-hover, var(--apm-panel-active)); color: var(--brand-600, var(--apm-accent)); }
.dsm-tree-icon { flex-shrink: 0; }
.dsm-tree-label { flex: 1; font-size: 13px; color: var(--text-primary, var(--apm-fg)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsm-tree-count { font-size: 11px; color: var(--text-tertiary, var(--apm-muted)); background: var(--bg-fill, var(--apm-neutral-bg)); padding: 1px 6px; border-radius: var(--radius-sm, var(--apm-radius-sm)); }
/* 列表顶部扫描条：加载中走动画（切库/刷新集合时） */
.dsm-scan-bar { position: sticky; top: 0; z-index: 2; height: 2px; overflow: hidden; background: transparent; opacity: 0; transition: opacity 0.15s; }
.dsm-scan-bar.is-active { opacity: 1; }
.dsm-scan-bar span { display: block; width: 40%; height: 100%; background: linear-gradient(90deg, transparent, var(--brand-500, var(--apm-accent)), transparent); transform: translateX(-100%); }
.dsm-scan-bar.is-active span { animation: dsm-scan-slide 1s linear infinite; }
@keyframes dsm-scan-slide { to { transform: translateX(350%); } }
.dsm-content { flex: 1; display: flex; flex-direction: column; gap: 16px; overflow-y: auto; }
/* 顶部信息带：视觉（圆角/边框/投影/底色）由模板上的 re-surface 类统一提供，这里只留网格布局 */
.dsm-info-card { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; flex-shrink: 0; }
.dsm-info-row { display: flex; flex-direction: column; gap: 4px; }
.dsm-info-label { font-size: 12px; color: var(--text-tertiary, var(--apm-muted)); }
.dsm-info-value { font-size: 14px; font-weight: 500; color: var(--text-primary, var(--apm-fg)); }
/* 查询面板：编辑器 + 操作行 + 结果区纵向排列，结果区吃掉剩余高度 */
.dsm-query-panel { flex: 1; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.dsm-query-toolbar { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.dsm-spacer { flex: 1; }
.dsm-query-hint { font-size: 12px; color: var(--text-secondary, var(--apm-fg-regular)); }
.dsm-query-error { padding: 10px 14px; font-size: 13px; color: var(--status-error, var(--apm-danger)); background: color-mix(in srgb, var(--status-error, var(--apm-danger)) 8%, transparent); border: 1px solid color-mix(in srgb, var(--status-error, var(--apm-danger)) 30%, transparent); border-radius: 6px; word-break: break-all; flex-shrink: 0; }
.dsm-query-result { flex: 1; display: flex; flex-direction: column; min-height: 260px; border: 1px solid var(--border-subtle, var(--apm-border-soft)); border-radius: var(--radius-md, var(--apm-radius-md)); background: var(--bg-container, var(--apm-panel)); overflow: hidden; }
.dsm-query-result :deep(.dsm-table-wrap) { flex: 1; min-height: 0; }
/* 空状态也必须能装下：它是 flex 子项，默认 flex-shrink:1 但内容（插图 + 说明）撑得比面板高，
   面板又是 overflow:hidden，结果就是说明文字被从底部切掉。这里让它吃满剩余高度、
   装不下时自己滚，而不是被静默裁掉。 */
.dsm-query-result :deep(.re-empty),
.dsm-query-result :deep(.el-empty) { flex: 1 1 0; min-height: 0; overflow: auto; padding: 12px 0; }
.dsm-query-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 12px; font-size: 13px; font-weight: 500; color: var(--text-secondary, var(--apm-fg-regular)); background: var(--bg-fill, var(--apm-neutral-bg)); border-bottom: 1px solid var(--border-subtle, var(--apm-border-soft)); flex-shrink: 0; }
.dsm-query-meta { font-size: 12px; font-weight: 400; color: var(--text-tertiary, var(--apm-muted)); }
/* 文档查看：美化 JSON */
.dsm-doc-json { margin: 0; padding: 12px; background: var(--bg-fill, var(--apm-neutral-bg)); border-radius: var(--radius-sm, var(--apm-radius-sm)); font-family: "JetBrains Mono", "Consolas", monospace; font-size: 12px; line-height: 1.6; color: var(--text-primary, var(--apm-fg)); white-space: pre-wrap; word-break: break-all; overflow: auto; max-height: 60vh; }
.dsm-write-form { display: flex; flex-direction: column; gap: 12px; }
.dsm-write-form .dsm-form-item { display: flex; flex-direction: column; gap: 6px; }
.dsm-write-form label { font-size: 13px; color: var(--text-secondary, var(--apm-fg-regular)); }
.dsm-write-json { width: 100%; min-height: 160px; resize: vertical; padding: 10px 12px; border: 1px solid var(--border-subtle, var(--apm-border-soft)); border-radius: var(--radius-sm, var(--apm-radius-sm)); background: var(--bg-fill, var(--apm-neutral-bg)); color: var(--text-primary, var(--apm-fg)); font-family: "JetBrains Mono", "Consolas", monospace; font-size: 12px; line-height: 1.6; box-sizing: border-box; }
.dsm-write-result { margin: 0; padding: 12px; background: var(--bg-fill, var(--apm-neutral-bg)); border-radius: var(--radius-sm, var(--apm-radius-sm)); font-family: "JetBrains Mono", "Consolas", monospace; font-size: 12px; line-height: 1.6; color: var(--text-primary, var(--apm-fg)); white-space: pre-wrap; word-break: break-all; max-height: 240px; overflow: auto; }
.dsm-empty-inline { padding: 16px; color: var(--text-tertiary, var(--apm-muted)); font-size: 13px; }
.mono { font-family: "JetBrains Mono", "Consolas", monospace; }

/* 响应式：≤768px 2 列统计 + 侧栏收拢 */
@media (max-width: 768px) {
  .stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .dsm-body { flex-direction: column; }
  .dsm-sidebar { width: 100% !important; max-height: 40vh; }
}

/* 尊重「减少动态效果」偏好 */
@media (prefers-reduced-motion: reduce) {
  .stat-card, .stat-card:hover, .dsm-tree-node { transition: none; transform: none; }
  .dsm-scan-bar.is-active span { animation: none; }
}
/* ReLayout 工作区：外壳负责宽度/边框/底色，内层只保留自己的滚动链 */
.dsm-sidebar {
  width: 100%;
  height: 100%;
  min-height: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}
.dsm-content {
  height: 100%;
  min-height: 0;
}
</style>
