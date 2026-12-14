<template>
  <div>
    <div class="toolbar">
      <ReButton type="primary" @click="openRuleDialog()">新建分片规则</ReButton>
      <ReButton :loading="refreshing === 'sharding'" @click="doRefresh('sharding')">手动刷新</ReButton>
      <el-input v-model="ruleKeyword" class="list-filter" size="small" clearable placeholder="按逻辑表 / 分片列 / 备注筛选" />
      <el-select v-model="ruleAlgorithmFilter" class="list-filter list-filter--narrow" size="small" clearable placeholder="算法">
        <ReOption label="MOD（取模）" value="MOD" />
        <ReOption label="INTERVAL（时间范围）" value="INTERVAL" />
      </el-select>
      <el-select v-model="ruleStatusFilter" class="list-filter list-filter--narrow" size="small" clearable placeholder="状态">
        <ReOption label="启用" value="1" />
        <ReOption label="停用" value="0" />
      </el-select>
    </div>
    <ReTable
      :data="ruleTableRows"
      :columns="ruleColumns"
      :loading="listLoading"
      :pagination="false"
      :toolbar="false"
      :virtual-scroll="true"
      expandable
      :layout-table="{ fill: false, height: 520 }"
      :settings="{ border: true, size: 'small' }"
      row-key="id"
      class="ds-rule-table"
      table-id="ds-sharding-rules"
      empty-text="暂无分片规则"
    >
      <template #expand="{ row }">
        <div class="expand-body">
          <div class="expand-title">分库成员明细（{{ ((row as unknown as DsShardingRule).dbMemberList ?? []).length }} 个）</div>
          <ReTable
            :data="((row as unknown as DsShardingRule).dbMemberList ?? []) as unknown as Array<Record<string, unknown>>"
            :columns="memberDetailColumns"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 320 }"
            :settings="{ border: true, size: 'small' }"
            class="ds-member-detail-table"
          >
            <template #col-url="{ row: m }">{{ (m as unknown as Record<string, unknown>).url || "（引用已注册数据源名，运行时解析）" }}</template>
            <template #col-username="{ row: m }">{{ (m as unknown as Record<string, unknown>).username || "-" }}</template>
            <template #col-driverClassName="{ row: m }">{{ (m as unknown as Record<string, unknown>).driverClassName || "自动探测" }}</template>
          </ReTable>
        </div>
      </template>
      <template #col-algorithm="{ row }">
        <ReTag size="small" type="info">{{ (row as unknown as DsShardingRule).algorithm }}</ReTag>
        <span v-if="(row as unknown as DsShardingRule).algorithm === 'MOD'" class="algo-detail">× {{ (row as unknown as DsShardingRule).shardCount }}</span>
        <span v-else class="algo-detail">{{ (row as unknown as DsShardingRule).timeUnit }} {{ (row as unknown as DsShardingRule).timeLower }}~{{ (row as unknown as DsShardingRule).timeUpper }}</span>
      </template>
      <template #col-memberCount="{ row }">{{ (row as unknown as DsShardingRule).dbMemberList?.length ?? 0 }}</template>
      <template #col-enabled="{ row }">
        <el-switch :model-value="(row as unknown as DsShardingRule).enabled === 1" :loading="togglingKey === `s-${(row as unknown as DsShardingRule).id}`"
          @change="(v: string | number | boolean) => toggleRule(row as unknown as DsShardingRule, Boolean(v))" />
      </template>
      <template #col-updatedAt="{ row }">{{ fmtTime((row as unknown as DsShardingRule).updatedAt) }}</template>
      <template #col-actions="{ row }">
        <ReButton layout="square" type="primary" icon="EditPen" tip="编辑" aria-label="编辑" @click="openRuleDialog(row as unknown as DsShardingRule)" />
        <ReButton layout="square" type="primary" icon="CopyDocument" tip="克隆" aria-label="克隆" @click="openRuleDialog(row as unknown as DsShardingRule, true)" />
        <ReButton layout="square" type="danger" icon="Delete" tip="删除" aria-label="删除" @click="removeRule(row as unknown as DsShardingRule)" />
      </template>
    </ReTable>

    <div class="sql-box">
      <div class="sql-title">分片 SQL 试跑（SELECT 类，最多返回 200 行）</div>
      <el-input v-model="sqlConsole.sql" type="textarea" :rows="3"
        placeholder="SELECT * FROM 逻辑表名 LIMIT 10" />
      <div class="sql-actions">
        <ReButton type="primary" :loading="sqlConsole.running" @click="sqlConsole.runQuery">试跑</ReButton>
        <ReButton :disabled="!sqlConsole.sample" @click="sqlConsole.fillSample">填入示例</ReButton>
        <ReButton :disabled="!sqlConsole.result" @click="sqlConsole.exportCsv">导出 CSV</ReButton>
        <el-select v-model="sqlConsole.historyPick" class="sql-history" size="small" clearable
          placeholder="试跑历史（选择回填）" @change="(v: unknown) => sqlConsole.applyHistory(v)">
          <ReOption v-for="(item, i) in sqlConsole.history" :key="`${item.at}-${i}`" :value="i"
            :label="`#${i + 1} ${fmtTime(item.at)} ${item.rowCount}行 ${item.elapsedMs}ms`" />
        </el-select>
        <el-select v-model="sqlConsole.bookmarkPick" class="sql-history" size="small" clearable
          placeholder="SQL 书签（选择回填）" @change="(v: unknown) => sqlConsole.applyBookmark(v)">
          <ReOption v-for="(b, i) in sqlConsole.bookmarks" :key="b.at" :value="i"
            :label="`#${i + 1} ${sqlConsole.excerpt(b.sql)}`" />
        </el-select>
        <ReButton size="small" :disabled="!sqlConsole.sql.trim()" @click="sqlConsole.addBookmark">收藏书签</ReButton>
        <ReButton size="small" type="danger" link :disabled="sqlConsole.bookmarkPick == null"
          @click="sqlConsole.removeBookmark(sqlConsole.bookmarkPick!)">删书签</ReButton>
      </div>
      <QueryResultTable :result="sqlConsole.result" :explain="isExplainSql(sqlConsole.sql)" />
      <div v-if="sqlConsole.error" class="sql-error">
        <div class="sql-error-title">试跑失败</div>
        <div>{{ sqlConsole.error }}</div>
      </div>
    </div>
  </div>

  <!-- 分片规则编辑弹窗 -->
  <el-dialog v-model="ruleDialogVisible" :title="ruleForm.id ? '编辑分片规则' : '新建分片规则'" width="1100px"
    append-to-body destroy-on-close>
    <el-form ref="ruleFormRef" :model="ruleForm" :rules="ruleRules" label-width="110px" size="default">
      <ReFormItem label="逻辑表名" prop="logicTable">
        <el-input v-model="ruleForm.logicTable" placeholder="同时作为物理表名前缀，如 t_order" style="width: 320px" />
      </ReFormItem>
      <ReFormItem label="分片列" prop="shardingColumn">
        <el-input v-model="ruleForm.shardingColumn" placeholder="如 user_id" style="width: 320px" />
      </ReFormItem>
      <ReFormItem label="分片算法">
        <ReRadioGroup v-model="ruleForm.algorithm" @change="routePreviewRows = []" layout="el">
          <ReRadioButton value="MOD">MOD（取模）</ReRadioButton>
          <ReRadioButton value="INTERVAL">INTERVAL（时间范围）</ReRadioButton>
        </ReRadioGroup>
      </ReFormItem>
      <ReFormItem v-if="ruleForm.algorithm === 'MOD'" label="分片数">
        <el-input-number v-model="ruleShardCount" :min="2" :max="1024" />
      </ReFormItem>
      <template v-else>
        <ReFormItem label="时间粒度">
          <el-select v-model="ruleForm.timeUnit" style="width: 200px" placeholder="选择时间粒度">
            <ReOption v-for="u in TIME_UNITS" :key="u" :value="u" :label="u" />
          </el-select>
        </ReFormItem>
        <ReFormItem label="时间下界">
          <ReDatePicker v-model="ruleTimeLower" type="date" value-format="YYYY-MM-DD"
            placeholder="默认 2000-01-01" />
        </ReFormItem>
        <ReFormItem label="时间上界">
          <ReDatePicker v-model="ruleTimeUpper" type="date" value-format="YYYY-MM-DD"
            placeholder="默认 2099-12-31" />
        </ReFormItem>
      </template>
      <ReFormItem label="启用">
        <el-switch v-model="ruleEnabled" />
      </ReFormItem>
      <ReFormItem label="备注">
        <el-input v-model="ruleForm.remark" style="width: 480px" />
      </ReFormItem>
    </el-form>
    <div class="member-head">
      分库成员（URL 留空 = 引用已注册数据源名，保存后由运行时解析；从台账选择自动带出连接参数，密码需手填；编辑时密码留空 = 保持原密码，填 - 清空密码）
      <ReButton size="small" type="primary" link @click="addRuleDb">+ 添加分库</ReButton>
    </div>
    <el-table :data="ruleDbs" border size="small">
      <el-table-column label="分库名" min-width="120">
        <template #default="{ row }"><el-input v-model="row.name" size="small" placeholder="如 ds_0" /></template>
      </el-table-column>
      <el-table-column label="台账数据源" min-width="180">
        <template #default="{ row }">
          <el-select v-model="row.sourceId" size="small" clearable filterable placeholder="选择台账库"
            @change="(v: unknown) => applyLedgerToDb(row as RuleDbRow, v)">
            <ReOption v-for="ds in ledger" :key="ds.id" :value="ds.id!" :label="ds.name" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="JDBC URL（可空=引用已注册名）" min-width="250">
        <template #default="{ row }"><el-input v-model="row.url" size="small" placeholder="jdbc:... 或留空" /></template>
      </el-table-column>
      <el-table-column label="用户名" min-width="110">
        <template #default="{ row }"><el-input v-model="row.username" size="small" /></template>
      </el-table-column>
      <el-table-column label="密码" min-width="110">
        <template #default="{ row }"><el-input v-model="row.password" size="small" type="password"
            show-password placeholder="编辑已有成员留空=保持原密码；新成员必填" /></template>
      </el-table-column>
      <el-table-column label="驱动类" min-width="170">
        <template #default="{ row }"><el-input v-model="row.driverClassName" size="small"
            placeholder="留空自动探测" /></template>
      </el-table-column>
      <el-table-column label="操作" width="100" fixed="right">
        <template #default="{ row, $index }">
          <ReButton link type="primary" size="small" :loading="testingKey === `rule-${$index}`"
            @click="testMemberConn('rule', row as RuleDbRow, $index)">测试</ReButton>
          <ReButton link type="danger" size="small" @click="ruleDbs.splice($index, 1)">删</ReButton>
        </template>
      </el-table-column>
    </el-table>
    <div class="member-head">路由预览（按当前草稿推算示例分片值的落点，不执行 SQL；支持逗号 / 空格分隔多个值）</div>
    <div class="route-preview">
      <el-input v-model="routePreviewValue" size="small" style="width: 260px"
        :placeholder="ruleForm.algorithm === 'INTERVAL' ? '示例分片值，如 2026-11-23, 2026-12-01' : '示例分片值，如 1001, 1002'" />
      <ReButton size="small" :loading="routePreviewing" @click="doRoutePreview">预览路由</ReButton>
    </div>
    <ReTable
      v-if="routePreviewRows.length"
      :data="routePreviewTableRows"
      :columns="routePreviewColumns"
      :pagination="false"
      :toolbar="false"
      :virtual-scroll="true"
      :layout-table="{ fill: false, height: 320 }"
      :settings="{ border: true, size: 'small' }"
      table-id="ds-sharding-route-preview"
      class="route-preview-table"
    >
      <template #col-dbMember="{ row }">{{ row.dbMember || "-" }}</template>
      <template #col-tableIndex="{ row }">{{ row.tableIndex ?? "-" }}</template>
      <template #col-note="{ row }">{{ row.note || "-" }}</template>
    </ReTable>
    <template #footer>
      <ReButton @click="ruleDialogVisible = false">取消</ReButton>
      <ReButton type="primary" :loading="saving" @click="submitRule">保存并生效</ReButton>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { ElButton, ElDatePicker, ElDialog, ElForm, ElFormItem, ElInput, ElInputNumber, ElMessage, ElOption, ElRadioButton, ElRadioGroup, ElSelect, ElSwitch, ElTable, ElTableColumn, ElTag } from "element-plus";
import type { FormInstance, FormRules } from "element-plus";
import QueryResultTable from "../../components/QueryResultTable";
import { useDsHubCore, type RuleDbRow } from "../../composables/useDsHubCore";
import { useSqlConsole } from "../../composables/useSqlConsole";
import { TIME_UNITS, errMsg, fmtTime, isConcurrencyConflict, isExplainSql } from "../../dsHubUtils";
import { querySharding, routePreview, saveShardingRule, type DsShardingRule, type RoutePreviewResult } from "../../api/dsHubApi";
import { ReOption, ReFormItem, ReRadioGroup, ReRadioButton } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReDatePicker from "@repo/ui/re-date-picker";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

defineOptions({ name: "DsHubShardingPanel" });

const {
  rules, ruleKeyword, ruleAlgorithmFilter, ruleStatusFilter, rulesFiltered, ledger, listLoading, refreshing,
  togglingKey, saving, testingKey, ensureLedger, loadAll, doRefresh, toggleRule, removeRule, testMemberConn,
} = useDsHubCore();

// ==================== SQL 试跑控制台（分片，B2 书签随控制台持久化） ====================
/** 分片示例 SQL：按当前逻辑表生成（走真实分片路由） */
const shardingSample = computed(() => {
  const rule = rules.value.find((r) => r.enabled === 1) ?? rules.value[0];
  return rule ? `SELECT * FROM ${rule.logicTable} LIMIT 10` : "";
});
const sqlConsole = useSqlConsole("sharding", (sql) => querySharding(sql), shardingSample, "分片SQL试跑");

// ==================== 分片规则编辑 ====================
const ruleDialogVisible = ref(false);
const ruleEnabled = ref(true);
const ruleShardCount = ref(16);
const ruleTimeLower = ref<string>("");
const ruleTimeUpper = ref<string>("");
const ruleForm = reactive<DsShardingRule>({
  logicTable: "", shardingColumn: "", algorithm: "MOD", shardCount: 16,
  timeUnit: "MONTH", timeLower: "", timeUpper: "", enabled: 1, remark: "",
});
const ruleFormRef = ref<FormInstance>();
const ruleRules: FormRules = {
  logicTable: [
    { required: true, message: "请填写逻辑表名", trigger: "blur" },
    { pattern: /^[A-Za-z_][A-Za-z0-9_]*$/, message: "仅限字母、数字、下划线，且以字母或下划线开头", trigger: "blur" },
  ],
  shardingColumn: [{ required: true, message: "请填写分片列", trigger: "blur" }],
};
const ruleDbs = ref<RuleDbRow[]>([]);

// 路由预览（按当前草稿推算，不落库不执行 SQL）
const routePreviewValue = ref("");
const routePreviewing = ref(false);
/** A7：多值预览聚合行（输入逗号/空格分隔多个分片值，逐值推算） */
interface RoutePreviewRow extends RoutePreviewResult {
  value: string;
}
const routePreviewRows = ref<RoutePreviewRow[]>([]);

/** ReTable 统一宽类型入口（与原 el-table 同一份分片规则筛选结果） */
const ruleTableRows = computed<Array<Record<string, unknown>>>(
  () => rulesFiltered.value as unknown as Array<Record<string, unknown>>
);

/** 分片规则列定义与原 el-table 主表逐列对齐（展开内容由 #expand 插槽提供） */
const ruleColumns: ReTableColumn[] = [
  { prop: "logicTable", label: "逻辑表", minWidth: 130 },
  { prop: "shardingColumn", label: "分片列", minWidth: 110 },
  { prop: "algorithm", label: "算法", slot: "algorithm", width: 170 },
  { prop: "memberCount", label: "分库数", slot: "memberCount", width: 80 },
  { prop: "enabled", label: "状态", slot: "enabled", width: 80 },
  { prop: "remark", label: "备注", minWidth: 120, showOverflowTooltip: true },
  { prop: "updatedAt", label: "更新时间", slot: "updatedAt", width: 160 },
  { prop: "actions", label: "操作", slot: "actions", width: 150, fixed: "right" },
];

/** ReTable 统一宽类型入口（与原 el-table 同一份预览结果，不做分页截断） */
const routePreviewTableRows = computed(() => routePreviewRows.value as unknown as Array<Record<string, unknown>>);

/** 路由预览列定义与原 el-table 逐列对齐 */
const routePreviewColumns: ReTableColumn[] = [
  { prop: "value", label: "分片值", minWidth: 120 },
  { prop: "physicalTable", label: "物理表", minWidth: 170 },
  { prop: "dbMember", label: "分库", slot: "dbMember", minWidth: 110 },
  { prop: "tableIndex", label: "分片下标", slot: "tableIndex", width: 90, align: "center" },
  { prop: "note", label: "说明", slot: "note", minWidth: 180, showOverflowTooltip: true },
];

/** 展开内嵌分库成员列定义与原 el-table 逐列对齐（只读详情，无编辑控件） */
const memberDetailColumns: ReTableColumn[] = [
  { prop: "name", label: "分库名", minWidth: 110 },
  { prop: "url", label: "JDBC URL", slot: "url", minWidth: 260, showOverflowTooltip: true },
  { prop: "username", label: "用户名", slot: "username", minWidth: 110 },
  { prop: "driverClassName", label: "驱动类", slot: "driverClassName", minWidth: 170 },
];

/**
 * 打开规则编辑弹窗。
 *
 * @param row 编辑 / 克隆来源行（新建时不传）
 * @param clone B1 克隆：复制规则与分库成员草稿、清空 id、逻辑表名加 _copy 后缀，保存即新建
 */
function openRuleDialog(row?: DsShardingRule, clone = false) {
  ensureLedger().catch(() => undefined);
  ruleForm.id = clone ? undefined : row?.id;
  ruleForm.logicTable = clone && row ? `${row.logicTable}_copy` : row?.logicTable ?? "";
  ruleForm.shardingColumn = row?.shardingColumn ?? "";
  ruleForm.algorithm = row?.algorithm ?? "MOD";
  ruleForm.timeUnit = row?.timeUnit ?? "MONTH";
  ruleForm.remark = row?.remark ?? "";
  ruleShardCount.value = row?.shardCount ?? 16;
  ruleTimeLower.value = row?.timeLower ?? "";
  ruleTimeUpper.value = row?.timeUpper ?? "";
  ruleEnabled.value = row?.enabled !== 0;
  ruleDbs.value = (row?.dbMemberList ?? []).map((m) => ({ ...m, sourceId: null }));
  routePreviewValue.value = "";
  routePreviewRows.value = [];
  ruleDialogVisible.value = true;
}

function addRuleDb() {
  ruleDbs.value.push({ name: "", url: "", username: "", password: "", driverClassName: "", sourceId: null });
}

function applyLedgerToDb(row: RuleDbRow, value: unknown) {
  const ds = ledger.value.find((d) => d.id === Number(value));
  if (!ds) return;
  row.url = ds.jdbcUrl || ds.database || "";
  row.username = ds.username ?? "";
  row.driverClassName = ds.driverClassName ?? "";
}

/** 由弹窗草稿构造分片规则提交体（路由预览与保存共用） */
function draftRule(dbs: RuleDbRow[]): DsShardingRule {
  return {
    ...ruleForm,
    shardCount: ruleForm.algorithm === "MOD" ? ruleShardCount.value : undefined,
    timeUnit: ruleForm.algorithm === "INTERVAL" ? ruleForm.timeUnit : undefined,
    timeLower: ruleForm.algorithm === "INTERVAL" ? ruleTimeLower.value || null : undefined,
    timeUpper: ruleForm.algorithm === "INTERVAL" ? ruleTimeUpper.value || null : undefined,
    dbMemberList: dbs.map((m) => ({
      name: m.name.trim(),
      url: m.url?.trim() || null,
      username: m.username || null,
      password: m.password || null,
      driverClassName: m.driverClassName || null,
    })),
  };
}

/** 按当前规则草稿预览路由（不执行 SQL）；A7：输入支持逗号/空格分隔多个分片值，逐值推算后聚合展示 */
async function doRoutePreview() {
  const values = routePreviewValue.value.split(/[\s,，]+/).map((v) => v.trim()).filter(Boolean);
  if (!values.length) {
    ElMessage.warning("请输入示例分片值");
    return;
  }
  const dbs = ruleDbs.value.filter((m) => m.name?.trim());
  if (!dbs.length) {
    ElMessage.warning("请先添加分库成员");
    return;
  }
  routePreviewing.value = true;
  try {
    const rows: RoutePreviewRow[] = [];
    for (const value of values) {
      const r = await routePreview({ rule: draftRule(dbs), value });
      rows.push({ ...r, value });
    }
    routePreviewRows.value = rows;
  } catch (e) {
    routePreviewRows.value = [];
    ElMessage.error(`路由预览失败：${errMsg(e)}`);
  } finally {
    routePreviewing.value = false;
  }
}

async function submitRule() {
  if (ruleFormRef.value && !(await ruleFormRef.value.validate().then(() => true).catch(() => false))) {
    return;
  }
  const dbs = ruleDbs.value.filter((m) => m.name?.trim());
  if (!dbs.length) {
    ElMessage.warning("请至少添加一个分库成员");
    return;
  }
  for (const m of dbs) {
    if (!m.name.trim()) {
      ElMessage.warning("分库名不能为空");
      return;
    }
  }
  saving.value = true;
  try {
    await saveShardingRule({ ...draftRule(dbs), enabled: ruleEnabled.value ? 1 : 0 });
    ElMessage.success("分片规则已保存并即时生效");
    ruleDialogVisible.value = false;
    await loadAll();
  } catch (e) {
    if (isConcurrencyConflict(e)) {
      // B5：配置已被他人修改——按提醒口径处理并重载列表
      ElMessage.warning(`保存失败：${errMsg(e)}`);
      ruleDialogVisible.value = false;
      await loadAll();
    } else {
      ElMessage.error(`保存失败：${errMsg(e)}`);
    }
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.list-filter {
  width: 220px;
}

.list-filter--narrow {
  width: 150px;
}

.expand-body {
  padding: 4px 12px 8px;
}

.expand-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-bottom: 6px;
}

.algo-detail {
  margin-left: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.sql-box {
  margin-top: 18px;
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 12px;
}

.sql-title {
  font-weight: 600;
  margin-bottom: 8px;
  font-size: 13px;
}

.sql-actions {
  margin: 8px 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.sql-error {
  margin-top: 8px;
  border: 1px solid var(--el-color-danger-light-7);
  background: var(--el-color-danger-light-9);
  border-radius: 6px;
  padding: 8px 12px;
  color: var(--el-color-danger);
  font-size: 12px;
  line-height: 1.7;
  word-break: break-all;
}

.sql-error-title {
  font-weight: 600;
  margin-bottom: 2px;
}

.member-head {
  font-size: 13px;
  font-weight: 600;
  margin: 4px 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.route-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 4px 0 12px;
}

.route-preview-table {
  margin-top: 4px;
}

/* SQL 试跑历史 / 书签下拉 */
.sql-history {
  width: 240px;
}
</style>
