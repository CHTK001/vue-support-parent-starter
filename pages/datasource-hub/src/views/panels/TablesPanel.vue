<template>
  <div>
    <div class="pt-rule">
      <el-select v-model="ptRuleId" placeholder="选择分片规则" style="width: 320px" @change="loadPhysicalTables">
        <ReOption v-for="rule in rules" :key="rule.id" :value="rule.id!"
          :label="`${rule.logicTable}（${rule.algorithm}）`" />
      </el-select>
      <span class="pt-hint">仅开放受限 DDL：按规则幂等补建分片表（CREATE TABLE IF NOT EXISTS）与追加列（已存在即跳过）</span>
    </div>

    <template v-if="ptRule">
      <div class="pt-section">
        <div class="pt-title">
          <span>已存在物理表（information_schema 前缀匹配）</span>
          <el-input v-model="ptTagFilter" class="pt-filter" size="small" clearable placeholder="按分库 / 物理表名过滤" />
        </div>
        <ReTable
          :data="physicalRows"
          :columns="physicalColumns"
          :loading="ptLoading"
          :pagination="false"
          :toolbar="false"
          :virtual-scroll="true"
          :layout-table="{ fill: false, height: 420 }"
          :settings="{ border: true, size: 'small' }"
          table-id="ds-physical-tables"
        >
          <template #col-tables="{ row }">
            <template v-if="row.tables?.length">
              <ReTag v-for="t in (row.tables as string[])" :key="t" size="small" class="pt-tag">{{ t }}</ReTag>
            </template>
            <span v-else class="pt-none">（无）</span>
          </template>
        </ReTable>
      </div>

      <div class="pt-section">
        <div class="pt-title">补建分片表（模板 DDL，表名写逻辑表名，执行时逐分片改写 + IF NOT EXISTS）</div>
        <el-input v-model="createDdl" type="textarea" :rows="5"
          :placeholder="`CREATE TABLE ${ptRule.logicTable} (\n  id BIGINT PRIMARY KEY,\n  ...\n)`" />
        <div class="pt-actions">
          <ReButton @click="doPreviewCreate">预览 DDL</ReButton>
          <ReButton type="primary" @click="doApplyCreate">执行补建</ReButton>
          <ReButton :loading="templateGenerating" @click="doGenerateTemplate">生成模板</ReButton>
          <span class="pt-hint">补建成功后自动刷新分片数据源，使新表纳入路由；「生成模板」按首个分库现有表结构生成样板 DDL</span>
        </div>
        <DdlResultTable :rows="createResults" :mode="createMode" />
      </div>

      <div class="pt-section">
        <div class="pt-title">追加列（ALTER TABLE 逻辑表名 ADD COLUMN ...，已存在同名列自动跳过）</div>
        <el-input v-model="addColumnDdl" type="textarea" :rows="3"
          :placeholder="`ALTER TABLE ${ptRule.logicTable} ADD COLUMN remark VARCHAR(255)`" />
        <div class="pt-actions">
          <ReButton @click="doPreviewAddColumn">预览 DDL</ReButton>
          <ReButton type="primary" @click="doApplyAddColumn">执行追加</ReButton>
        </div>
        <DdlResultTable :rows="addColumnResults" :mode="addColumnMode" />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
/**
 * 物理表管理页签（A1 页签拆分）。
 *
 * <p>分片规则选择、已存在物理表盘点（tag 过滤）、受限 DDL（补建分片表 /
 * 追加列）的预览与执行、按现有表结构生成模板 DDL。状态与规则清单来自
 * useDsHubCore 单例；删除规则后由核心清空 ptRuleId，这里 watch 重置编辑器，
 * 与拆分前行为一致。</p>
 *
 * @author CH
 * @since 4.0.0.51
 */
import { computed, ref, watch } from "vue";
import { ElButton, ElInput, ElMessage, ElMessageBox, ElOption, ElSelect, ElTag } from "element-plus";
import {
  applyAddColumn,
  applyCreate,
  generateTemplate,
  listPhysicalTables,
  previewAddColumn,
  previewCreate,
  refreshSharding,
  type DdlStepResult,
} from "../../api/dsHubApi";
import { useDsHubCore } from "../../composables/useDsHubCore";
import { errMsg } from "../../dsHubUtils";
import DdlResultTable from "../../components/DdlResultTable";
import { ReOption } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReTag from "@repo/ui/re-tag";
import ReTable from "@repo/ui/re-table";
import type { ReTableColumn } from "@repo/ui/re-table";

const { rules, ptRuleId, loadAll } = useDsHubCore();

const ptTables = ref<Record<string, string[]>>({});
const ptLoading = ref(false);
const createDdl = ref("");
const addColumnDdl = ref("");
const createResults = ref<DdlStepResult[]>([]);
const addColumnResults = ref<DdlStepResult[]>([]);
const createMode = ref<"preview" | "applied">("preview");
const addColumnMode = ref<"preview" | "applied">("preview");
/** 最近一次预览成功时的 DDL 原文：执行前要求与当前草稿一致，防止预览后改动导致执行内容与预览不符 */
const createPreviewedDdl = ref("");
const addColumnPreviewedDdl = ref("");

const ptRule = computed(() => rules.value.find((r) => r.id === ptRuleId.value) ?? null);
const ptRows = computed(() =>
  Object.entries(ptTables.value).map(([db, tables]) => ({ db, tables })),
);

/** A4：物理表 tag 过滤——分库名命中保留整库，否则按物理表名过滤，过滤后无表的分库不展示 */
const ptTagFilter = ref("");
const ptRowsFiltered = computed(() => {
  const kw = ptTagFilter.value.trim().toLowerCase();
  if (!kw) return ptRows.value;
  return ptRows.value
    .map((row) => ({
      db: row.db,
      tables: row.db.toLowerCase().includes(kw)
        ? row.tables
        : row.tables.filter((t) => t.toLowerCase().includes(kw)),
    }))
    .filter((row) => row.tables.length > 0);
});

/** ReTable 统一宽类型入口（与原 el-table 同一份物理表盘点数据，不做分页截断） */
const physicalRows = computed(() => ptRowsFiltered.value as unknown as Array<Record<string, unknown>>);

/** 物理表列定义与原 el-table 逐列对齐 */
const physicalColumns: ReTableColumn[] = [
  { prop: "db", label: "分库", width: 220 },
  { prop: "tables", label: "物理表", slot: "tables", minWidth: 400 },
];

/** 切换规则/删除规则后清空上一规则的 DDL 草稿与结果，避免误用残留内容 */
function resetPhysicalEditor() {
  ptTables.value = {};
  createDdl.value = "";
  addColumnDdl.value = "";
  createResults.value = [];
  addColumnResults.value = [];
  createMode.value = "preview";
  addColumnMode.value = "preview";
  createPreviewedDdl.value = "";
  addColumnPreviewedDdl.value = "";
}

async function loadPhysicalTables() {
  resetPhysicalEditor();
  if (!ptRuleId.value) {
    return;
  }
  ptLoading.value = true;
  try {
    ptTables.value = await listPhysicalTables(ptRuleId.value);
  } catch (e) {
    ptTables.value = {};
    ElMessage.error(`加载物理表失败：${errMsg(e)}`);
  } finally {
    ptLoading.value = false;
  }
}

async function doPreviewCreate() {
  if (!ptRuleId.value) return;
  const ddl = createDdl.value.trim();
  if (!ddl) {
    ElMessage.warning("请先填写补建模板 DDL");
    return;
  }
  try {
    createResults.value = await previewCreate(ptRuleId.value, ddl);
    createPreviewedDdl.value = ddl;
    createMode.value = "preview";
  } catch (e) {
    ElMessage.error(`预览失败：${errMsg(e)}`);
  }
}

async function doApplyCreate() {
  if (!ptRuleId.value) return;
  const ddl = createDdl.value.trim();
  if (!ddl) {
    ElMessage.warning("请先填写补建模板 DDL");
    return;
  }
  if (createPreviewedDdl.value !== ddl) {
    ElMessage.warning("请先预览 DDL 并确认无误后再执行（预览后修改过 DDL 需重新预览）");
    return;
  }
  try {
    await ElMessageBox.confirm("确认执行补建？将对每个分片执行幂等 CREATE TABLE IF NOT EXISTS。", "执行补建", {
      type: "warning", confirmButtonText: "执行", cancelButtonText: "取消",
    });
  } catch {
    return; // 用户取消
  }
  try {
    createResults.value = await applyCreate(ptRuleId.value, createDdl.value.trim());
    createMode.value = "applied";
    const failed = createResults.value.filter((r) => r.success === false).length;
    if (failed) {
      ElMessage.warning(`补建完成，${failed} 个分库执行失败，详见结果表`);
    } else {
      ElMessage.success("补建完成，正在刷新分片数据源使新表纳入路由");
    }
    // 新物理表必须 refresh 重新 convert 才会纳入路由；A4：刷新失败单独提醒，不掩盖补建结果
    try {
      await refreshSharding();
    } catch {
      ElMessage.warning("补建成功但路由刷新失败，需手动刷新");
    }
    await Promise.all([loadPhysicalTables(), loadAll()]);
  } catch (e) {
    ElMessage.error(`补建失败：${errMsg(e)}`);
  }
}

/** B2/A4：按首个分库现有物理表结构生成补建模板 DDL（只读元数据，不执行 DDL） */
const templateGenerating = ref(false);
async function doGenerateTemplate() {
  if (!ptRuleId.value) return;
  templateGenerating.value = true;
  try {
    const r = await generateTemplate(ptRuleId.value);
    createDdl.value = r.ddl;
    ElMessage.success(`已按 ${r.db}.${r.sourceTable} 生成模板（${r.columnCount ?? "?"} 列），请预览确认后再执行`);
  } catch (e) {
    ElMessage.error(`生成模板失败：${errMsg(e)}`);
  } finally {
    templateGenerating.value = false;
  }
}

async function doPreviewAddColumn() {
  if (!ptRuleId.value) return;
  const ddl = addColumnDdl.value.trim();
  if (!ddl) {
    ElMessage.warning("请先填写追加列 DDL");
    return;
  }
  try {
    addColumnResults.value = await previewAddColumn(ptRuleId.value, ddl);
    addColumnPreviewedDdl.value = ddl;
    addColumnMode.value = "preview";
  } catch (e) {
    ElMessage.error(`预览失败：${errMsg(e)}`);
  }
}

async function doApplyAddColumn() {
  if (!ptRuleId.value) return;
  const ddl = addColumnDdl.value.trim();
  if (!ddl) {
    ElMessage.warning("请先填写追加列 DDL");
    return;
  }
  if (addColumnPreviewedDdl.value !== ddl) {
    ElMessage.warning("请先预览 DDL 并确认无误后再执行（预览后修改过 DDL 需重新预览）");
    return;
  }
  try {
    await ElMessageBox.confirm("确认执行追加列？已存在同名列的分库将自动跳过。", "执行追加列", {
      type: "warning", confirmButtonText: "执行", cancelButtonText: "取消",
    });
  } catch {
    return; // 用户取消
  }
  try {
    addColumnResults.value = await applyAddColumn(ptRuleId.value, addColumnDdl.value.trim());
    addColumnMode.value = "applied";
    const skipped = addColumnResults.value.filter((r) => r.skipped).length;
    const failed = addColumnResults.value.filter((r) => r.success === false).length;
    if (failed) {
      ElMessage.warning(`追加完成，${failed} 个分库执行失败，详见结果表`);
    } else if (skipped) {
      ElMessage.success(`追加完成（${skipped} 个分库列已存在，自动跳过）`);
    } else {
      ElMessage.success("追加完成");
    }
    await loadPhysicalTables();
  } catch (e) {
    ElMessage.error(`追加失败：${errMsg(e)}`);
  }
}

// 删除规则后核心会清空 ptRuleId：这里同步重置编辑器，避免残留上一规则的草稿与结果
watch(ptRuleId, () => {
  resetPhysicalEditor();
});
</script>

<style scoped>
.pt-rule {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.pt-hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

.pt-section {
  margin-top: 16px;
}

.pt-title {
  font-weight: 600;
  font-size: 13px;
  margin-bottom: 8px;
}

.pt-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0;
}

.pt-tag {
  margin: 0 6px 6px 0;
}

.pt-none {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

/* 物理表 tag 过滤输入（与标题同行） */
.pt-filter {
  width: 220px;
}

:deep(.ddl-result) {
  margin-top: 4px;
}
</style>
