<template>
  <div>
    <div class="toolbar">
      <ReButton type="primary" @click="openFederationDialog()">新建联邦</ReButton>
      <ReButton :loading="refreshing === 'calcite'" @click="doRefresh('calcite')">手动刷新</ReButton>
      <ReButton :loading="healthChecking" @click="onHealthCheck">健康检查</ReButton>
      <el-input v-model="fedKeyword" class="list-filter" size="small" clearable placeholder="按 Schema 名 / 备注筛选" />
    </div>
    <ReTable
      :data="federationTableRows"
      :columns="federationColumns"
      :loading="listLoading"
      :pagination="false"
      :toolbar="false"
      :virtual-scroll="true"
      expandable
      :layout-table="{ fill: false, height: 520 }"
      :settings="{ border: true, size: 'small' }"
      row-key="id"
      class="ds-federation-table"
      table-id="ds-calcite-federations"
      empty-text="暂无联邦"
    >
      <template #expand="{ row }">
        <div class="expand-body">
          <div class="expand-title">成员明细（{{ ((row as unknown as DsCalciteFederation).memberList ?? []).length }} 个）</div>
          <ReTable
            :data="((row as unknown as DsCalciteFederation).memberList ?? []) as unknown as Array<Record<string, unknown>>"
            :columns="memberDetailColumns"
            :pagination="false"
            :toolbar="false"
            :virtual-scroll="true"
            :layout-table="{ fill: false, height: 320 }"
            :settings="{ border: true, size: 'small' }"
            class="ds-member-detail-table"
          >
            <template #col-username="{ row: m }">{{ (m as unknown as Record<string, unknown>).username || "-" }}</template>
            <template #col-driverClassName="{ row: m }">{{ (m as unknown as Record<string, unknown>).driverClassName || "自动探测" }}</template>
          </ReTable>
        </div>
      </template>
      <template #col-memberCount="{ row }">{{ (row as unknown as DsCalciteFederation).memberList?.length ?? 0 }}</template>
      <template #col-enabled="{ row }">
        <el-switch :model-value="(row as unknown as DsCalciteFederation).enabled === 1" :loading="togglingKey === `f-${(row as unknown as DsCalciteFederation).id}`"
          @change="(v: string | number | boolean) => toggleFederation(row as unknown as DsCalciteFederation, Boolean(v))" />
      </template>
      <template #col-updatedAt="{ row }">{{ fmtTime((row as unknown as DsCalciteFederation).updatedAt) }}</template>
      <template #col-actions="{ row }">
        <ReButton layout="square" type="primary" icon="EditPen" tip="编辑" aria-label="编辑" @click="openFederationDialog(row as unknown as DsCalciteFederation)" />
        <ReButton layout="square" type="danger" icon="Delete" tip="删除" aria-label="删除" @click="removeFederation(row as unknown as DsCalciteFederation)" />
      </template>
    </ReTable>

    <div class="sql-box">
      <div class="sql-title">联邦 SQL 试跑（仅 SELECT / WITH / SHOW / EXPLAIN，最多返回 200 行）</div>
      <el-input v-model="sqlConsole.sql" type="textarea" :rows="3"
        placeholder="SELECT * FROM 联邦Schema.物理表名 LIMIT 10" />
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

  <!-- 联邦编辑弹窗 -->
  <el-dialog v-model="fedDialogVisible" :title="fedForm.id ? '编辑联邦' : '新建联邦'" width="1100px" append-to-body
    destroy-on-close>
    <el-form ref="fedFormRef" :model="fedForm" :rules="fedRules" label-width="110px" size="default">
      <ReFormItem label="Schema 名" prop="schemaName">
        <el-input v-model="fedForm.schemaName" placeholder="联邦对外 schema 名，如 fed_core" style="width: 320px" />
      </ReFormItem>
      <ReFormItem label="默认 Schema">
        <el-select v-model="fedForm.defaultSchema" clearable placeholder="SQL 未限定 schema 时使用" style="width: 320px">
          <ReOption v-for="m in fedMembers" :key="m.schemaName" :value="m.schemaName"
            :label="m.schemaName || '（未命名）'" />
        </el-select>
      </ReFormItem>
      <ReFormItem label="启用">
        <el-switch v-model="fedEnabled" />
      </ReFormItem>
      <ReFormItem label="备注">
        <el-input v-model="fedForm.remark" style="width: 480px" />
      </ReFormItem>
    </el-form>
    <div class="member-head">
      成员库（从数据源台账选择自动带出连接参数；台账密码不回显，新成员需手填；编辑时密码留空 = 保持原密码，填 - 清空密码）
      <ReButton size="small" type="primary" link @click="addFedMember">+ 添加成员</ReButton>
    </div>
    <el-table :data="fedMembers" border size="small">
      <el-table-column label="Schema 名" min-width="120">
        <template #default="{ row }"><el-input v-model="row.schemaName" size="small" placeholder="schema 名" /></template>
      </el-table-column>
      <el-table-column label="台账数据源" min-width="180">
        <template #default="{ row }">
          <el-select v-model="row.sourceId" size="small" clearable filterable placeholder="选择台账库"
            @change="(v: unknown) => applyLedgerToFedMember(row as FedMemberRow, v)">
            <ReOption v-for="ds in ledger" :key="ds.id" :value="ds.id!" :label="ds.name" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="JDBC URL" min-width="250">
        <template #default="{ row }"><el-input v-model="row.url" size="small" placeholder="jdbc:..." /></template>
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
          <ReButton link type="primary" size="small" :loading="testingKey === `fed-${$index}`"
            @click="testMemberConn('fed', row as FedMemberRow, $index)">测试</ReButton>
          <ReButton link type="danger" size="small" @click="fedMembers.splice($index, 1)">删</ReButton>
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <ReButton @click="fedDialogVisible = false">取消</ReButton>
      <ReButton type="primary" :loading="saving" @click="submitFederation">保存并生效</ReButton>
    </template>
  </el-dialog>

  <!-- 联邦成员健康检查弹窗 -->
  <el-dialog v-model="healthVisible" title="联邦成员健康检查（启用配置逐成员真实建连 + SELECT 1）" width="860px" append-to-body>
    <ReTable
      :data="healthTableRows"
      :columns="healthColumns"
      :loading="healthChecking"
      :pagination="false"
      :toolbar="false"
      :virtual-scroll="true"
      :layout-table="{ fill: false, height: 520 }"
      :settings="{ border: true, size: 'small' }"
      table-id="ds-calcite-health"
    >
      <template #col-ok="{ row }">
        <ReTag :type="row.ok ? 'success' : 'danger'" size="small">{{ row.ok ? "正常" : "异常" }}</ReTag>
      </template>
      <template #col-latency="{ row }">{{ row.latencyMs == null ? "-" : `${row.latencyMs}ms` }}</template>
      <template #col-server="{ row }">{{ row.server || "-" }}{{ row.version ? ` ${row.version}` : "" }}</template>
      <template #col-message="{ row }">{{ row.message || "-" }}</template>
    </ReTable>
    <ReEmpty v-if="!healthChecking && !healthRows.length" description="当前无启用联邦或无成员可检查" />
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, reactive } from "vue";
import type { FormInstance, FormRules } from "element-plus";
import QueryResultTable from "../../components/QueryResultTable";
import { useDsHubCore, type FedMemberRow } from "../../composables/useDsHubCore";
import { useSqlConsole } from "../../composables/useSqlConsole";
import { errMsg, fmtTime, isConcurrencyConflict, isExplainSql } from "../../dsHubUtils";
import { queryFederation, saveFederation, type DsCalciteFederation } from "../../api/dsHubApi";
import { ReOption, ReFormItem } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReEmpty from "@repo/ui/re-empty";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";
import { ElMessage } from "element-plus";

defineOptions({ name: "DsHubCalcitePanel" });

const {
  federations, fedKeyword, fedFiltered, ledger, listLoading, refreshing, togglingKey, saving, testingKey,
  healthChecking, healthRows, ensureLedger, loadAll, doRefresh, doFederationHealth, toggleFederation,
  removeFederation, testMemberConn,
} = useDsHubCore();

// ==================== SQL 试跑控制台（联邦，B2 书签随控制台持久化） ====================
/** 联邦示例 SQL：Calcite 不支持 SHOW TABLES，改用免表 SELECT 验证联邦链路连通（有联邦即给出） */
const calciteSample = computed(() => (federations.value.length ? "SELECT 1 AS ping" : ""));
const sqlConsole = useSqlConsole("calcite", (sql) => queryFederation(sql), calciteSample, "联邦SQL试跑");

// ==================== Calcite 联邦编辑 ====================
const fedDialogVisible = ref(false);
const fedEnabled = ref(true);
const fedForm = reactive<DsCalciteFederation>({ schemaName: "", defaultSchema: "", enabled: 1, remark: "" });
const fedFormRef = ref<FormInstance>();
const fedRules: FormRules = {
  schemaName: [
    { required: true, message: "请填写联邦 Schema 名", trigger: "blur" },
    { pattern: /^[A-Za-z_][A-Za-z0-9_]*$/, message: "仅限字母、数字、下划线，且以字母或下划线开头", trigger: "blur" },
  ],
};
const fedMembers = ref<FedMemberRow[]>([]);

function openFederationDialog(row?: DsCalciteFederation) {
  ensureLedger().catch(() => undefined);
  fedForm.id = row?.id;
  fedForm.schemaName = row?.schemaName ?? "";
  fedForm.defaultSchema = row?.defaultSchema ?? "";
  fedForm.remark = row?.remark ?? "";
  fedEnabled.value = row?.enabled !== 0;
  fedMembers.value = (row?.memberList ?? []).map((m) => ({ ...m, sourceId: null }));
  fedDialogVisible.value = true;
}

function addFedMember() {
  fedMembers.value.push({ schemaName: "", url: "", username: "", password: "", driverClassName: "", sourceId: null });
}

/** 台账行 → 联邦成员连接参数（密码后端不回传，保留手填） */
function applyLedgerToFedMember(row: FedMemberRow, value: unknown) {
  const ds = ledger.value.find((d) => d.id === Number(value));
  if (!ds) return;
  row.url = ds.jdbcUrl || ds.database || "";
  row.username = ds.username ?? "";
  row.driverClassName = ds.driverClassName ?? "";
}

async function submitFederation() {
  if (fedFormRef.value && !(await fedFormRef.value.validate().then(() => true).catch(() => false))) {
    return;
  }
  const members = fedMembers.value.filter((m) => m.schemaName?.trim() || m.url?.trim());
  if (!members.length) {
    ElMessage.warning("请至少添加一个联邦成员");
    return;
  }
  for (const m of members) {
    if (!m.schemaName?.trim() || !m.url?.trim()) {
      ElMessage.warning("每个成员都需要 Schema 名与 JDBC URL");
      return;
    }
  }
  saving.value = true;
  try {
    await saveFederation({
      ...fedForm,
      enabled: fedEnabled.value ? 1 : 0,
      memberList: members.map((m) => ({
        schemaName: m.schemaName.trim(),
        url: m.url.trim(),
        username: m.username || null,
        password: m.password || null,
        driverClassName: m.driverClassName || null,
      })),
    });
    ElMessage.success("联邦已保存并即时生效");
    fedDialogVisible.value = false;
    await loadAll();
  } catch (e) {
    if (isConcurrencyConflict(e)) {
      // B5：配置已被他人修改——按提醒口径处理并重载列表
      ElMessage.warning(`保存失败：${errMsg(e)}`);
      fedDialogVisible.value = false;
      await loadAll();
    } else {
      ElMessage.error(`保存失败：${errMsg(e)}`);
    }
  } finally {
    saving.value = false;
  }
}

// ==================== 联邦成员健康检查（弹窗归属本面板，核心只管数据） ====================
const healthVisible = ref(false);

/** ReTable 统一宽类型入口（与原 el-table 同一份联邦筛选结果） */
const federationTableRows = computed<Array<Record<string, unknown>>>(
  () => fedFiltered.value as unknown as Array<Record<string, unknown>>
);

/** 联邦主表列定义与原 el-table 逐列对齐（展开内容由 #expand 插槽提供） */
const federationColumns: ReTableColumn[] = [
  { prop: "schemaName", label: "Schema 名", minWidth: 130 },
  { prop: "defaultSchema", label: "默认 Schema", minWidth: 120 },
  { prop: "memberCount", label: "成员数", slot: "memberCount", width: 80 },
  { prop: "enabled", label: "状态", slot: "enabled", width: 80 },
  { prop: "remark", label: "备注", minWidth: 140, showOverflowTooltip: true },
  { prop: "updatedAt", label: "更新时间", slot: "updatedAt", width: 160 },
  { prop: "actions", label: "操作", slot: "actions", width: 120, fixed: "right" },
];

/** ReTable 统一宽类型入口（与原 el-table 同一份健康结果，不做分页截断） */
const healthTableRows = computed(() => healthRows.value as unknown as Array<Record<string, unknown>>);

/** 健康检查列定义与原 el-table 逐列对齐 */
const healthColumns: ReTableColumn[] = [
  { prop: "federationSchema", label: "联邦 Schema", minWidth: 120 },
  { prop: "member", label: "成员", minWidth: 110 },
  { prop: "ok", label: "状态", slot: "ok", width: 80, align: "center" },
  { prop: "latency", label: "时延", slot: "latency", width: 90, align: "right" },
  { prop: "server", label: "服务器", slot: "server", minWidth: 150 },
  { prop: "message", label: "说明", slot: "message", minWidth: 200, showOverflowTooltip: true },
];

/** 展开内嵌成员列定义与原 el-table 逐列对齐（只读详情，无编辑控件） */
const memberDetailColumns: ReTableColumn[] = [
  { prop: "schemaName", label: "Schema 名", minWidth: 120 },
  { prop: "url", label: "JDBC URL", minWidth: 260, showOverflowTooltip: true },
  { prop: "username", label: "用户名", slot: "username", minWidth: 110 },
  { prop: "driverClassName", label: "驱动类", slot: "driverClassName", minWidth: 170 },
];

function onHealthCheck() {
  healthVisible.value = true;
  doFederationHealth();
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

.expand-body {
  padding: 4px 12px 8px;
}

.expand-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-bottom: 6px;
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

/* SQL 试跑历史 / 书签下拉 */
.sql-history {
  width: 240px;
}
</style>
