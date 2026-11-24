<template>
  <div class="ds-hub">
    <div class="hub-back-row">
      <el-button size="small" link :icon="ArrowLeft" @click="goBackToCenter">返回数据源中心</el-button>
    </div>
    <el-tabs v-model="activeTab">
      <!-- ==================== 概览 ==================== -->
      <el-tab-pane label="概览" name="overview">
        <div class="ov-grid">
          <div class="ov-card">
            <div class="ov-num">{{ overview?.federationTotal ?? "-" }}</div>
            <div class="ov-label">联邦配置（启用 {{ overview?.federationEnabled ?? 0 }}）</div>
          </div>
          <div class="ov-card">
            <div class="ov-num">{{ overview?.shardingTotal ?? "-" }}</div>
            <div class="ov-label">分片规则（启用 {{ overview?.shardingEnabled ?? 0 }}）</div>
          </div>
          <div class="ov-card" :class="{ 'ov-card--clickable': overview?.activeFederationSchemas?.length }"
            title="点击查看生效成员明细" @click="openOverviewDetail('fed')">
            <div class="ov-num">{{ overview?.activeCalciteMembers ?? "-" }}</div>
            <div class="ov-label">生效联邦成员</div>
          </div>
          <div class="ov-card" :class="{ 'ov-card--clickable': overview?.activeRuleTables?.length }"
            title="点击查看生效逻辑表明细" @click="openOverviewDetail('rule')">
            <div class="ov-num">{{ overview?.activeShardingTables ?? "-" }}</div>
            <div class="ov-label">生效逻辑表</div>
          </div>
        </div>
        <div class="ov-grid ov-grid--sub">
          <div class="ov-card ov-card--clickable" title="点击查看物化视图页签" @click="activeTab = 'materialized'">
            <div class="ov-num">{{ overview?.materializedRoutes ?? "-" }}</div>
            <div class="ov-label">物化声明点</div>
          </div>
          <div class="ov-card ov-card--clickable" title="点击查看物化视图页签" @click="activeTab = 'materialized'">
            <div class="ov-num">{{ overview?.materializedCaches ?? "-" }}</div>
            <div class="ov-label">物化缓存数据源</div>
          </div>
          <div class="ov-card ov-card--clickable" title="点击查看分区路由页签" @click="activeTab = 'partition'">
            <div class="ov-num">{{ overview?.partitionSources ?? "-" }}</div>
            <div class="ov-label">分区源表</div>
          </div>
          <div class="ov-card ov-card--clickable" title="点击查看分区路由页签" @click="activeTab = 'partition'">
            <div class="ov-num">{{ overview?.partitionTables ?? "-" }}</div>
            <div class="ov-label">分区表总数</div>
          </div>
        </div>
        <div class="ov-status">
          <div>
            Calcite 最近刷新：{{ overview?.calciteLastRefreshAt || "尚未刷新" }}
            <el-tag v-if="overview?.calciteLastRefreshResult" :type="refreshTone(overview?.calciteLastRefreshResult)" size="small" class="ov-status-tag">{{ overview?.calciteLastRefreshResult }}</el-tag>
            <el-tag v-else size="small" type="info" class="ov-status-tag">尚未刷新</el-tag>
          </div>
          <div>
            分片最近刷新：{{ overview?.shardingLastRefreshAt || "尚未刷新" }}
            <el-tag v-if="overview?.shardingLastRefreshResult" :type="refreshTone(overview?.shardingLastRefreshResult)" size="small" class="ov-status-tag">{{ overview?.shardingLastRefreshResult }}</el-tag>
            <el-tag v-else size="small" type="info" class="ov-status-tag">尚未刷新</el-tag>
          </div>
        </div>
        <div class="ov-actions">
          <el-button :loading="refreshing === 'calcite'" @click="doRefresh('calcite')">手动刷新联邦</el-button>
          <el-button :loading="refreshing === 'sharding'" @click="doRefresh('sharding')">手动刷新分片</el-button>
          <el-button @click="loadAll">重新加载</el-button>
          <el-button :loading="exporting" @click="doExportConfig">导出配置</el-button>
          <el-button :loading="importing" @click="triggerImportConfig">导入配置</el-button>
          <input ref="importFileRef" type="file" accept="application/json,.json" class="hidden-file-input" @change="onImportFile" />
        </div>
      </el-tab-pane>

      <!-- ==================== Calcite 联邦 ==================== -->
      <el-tab-pane label="Calcite 联邦" name="calcite">
        <div class="toolbar">
          <el-button type="primary" @click="openFederationDialog()">新建联邦</el-button>
          <el-button :loading="refreshing === 'calcite'" @click="doRefresh('calcite')">手动刷新</el-button>
          <el-button :loading="healthChecking" @click="doFederationHealth">健康检查</el-button>
          <el-input v-model="fedKeyword" class="list-filter" size="small" clearable placeholder="按 Schema 名 / 备注筛选" />
        </div>
        <el-table v-loading="listLoading" :data="fedFiltered" border size="small">
          <el-table-column type="expand">
            <template #default="{ row }">
              <div class="expand-body">
                <div class="expand-title">成员明细（{{ (row.memberList ?? []).length }} 个）</div>
                <el-table :data="row.memberList ?? []" border size="small">
                  <el-table-column prop="schemaName" label="Schema 名" min-width="120" />
                  <el-table-column prop="url" label="JDBC URL" min-width="260" show-overflow-tooltip />
                  <el-table-column label="用户名" min-width="110">
                    <template #default="{ row: m }">{{ m.username || "-" }}</template>
                  </el-table-column>
                  <el-table-column label="驱动类" min-width="170">
                    <template #default="{ row: m }">{{ m.driverClassName || "自动探测" }}</template>
                  </el-table-column>
                </el-table>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="schemaName" label="Schema 名" min-width="130" />
          <el-table-column prop="defaultSchema" label="默认 Schema" min-width="120" />
          <el-table-column label="成员数" width="80">
            <template #default="{ row }">{{ row.memberList?.length ?? 0 }}</template>
          </el-table-column>
          <el-table-column label="状态" width="80">
            <template #default="{ row }">
              <el-switch :model-value="row.enabled === 1" :loading="togglingKey === `f-${row.id}`"
                @change="(v) => toggleFederation(row as DsCalciteFederation, Boolean(v))" />
            </template>
          </el-table-column>
          <el-table-column prop="remark" label="备注" min-width="140" show-overflow-tooltip />
          <el-table-column label="更新时间" width="160">
            <template #default="{ row }">{{ fmtTime(row.updatedAt) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="140" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="openFederationDialog(row as DsCalciteFederation)">编辑</el-button>
              <el-button link type="danger" size="small" @click="removeFederation(row as DsCalciteFederation)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>

        <div class="sql-box">
          <div class="sql-title">联邦 SQL 试跑（仅 SELECT / WITH / SHOW / EXPLAIN，最多返回 200 行）</div>
          <el-input v-model="calciteSql" type="textarea" :rows="3"
            placeholder="SELECT * FROM 联邦Schema.物理表名 LIMIT 10" />
          <div class="sql-actions">
            <el-button type="primary" :loading="running === 'calcite'" @click="runCalciteQuery">试跑</el-button>
            <el-button :disabled="!calciteSample" @click="fillCalciteSample">填入示例</el-button>
            <el-button :disabled="!calciteResult" @click="exportQueryCsv(calciteResult, '联邦SQL试跑')">导出 CSV</el-button>
            <el-select v-model="calciteHistoryPick" class="sql-history" size="small" clearable
              placeholder="试跑历史（选择回填）" @change="(v: unknown) => applySqlHistory('calcite', v)">
              <el-option v-for="(item, i) in calciteHistory" :key="`${item.at}-${i}`" :value="i"
                :label="`#${i + 1} ${fmtTime(item.at)} ${item.rowCount}行 ${item.elapsedMs}ms`" />
            </el-select>
          </div>
          <QueryResultTable :result="calciteResult" :explain="isExplainSql(calciteSql)" />
          <div v-if="calciteError" class="sql-error">
            <div class="sql-error-title">试跑失败</div>
            <div>{{ calciteError }}</div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ==================== 分库分表 ==================== -->
      <el-tab-pane label="分库分表" name="sharding">
        <div class="toolbar">
          <el-button type="primary" @click="openRuleDialog()">新建分片规则</el-button>
          <el-button :loading="refreshing === 'sharding'" @click="doRefresh('sharding')">手动刷新</el-button>
          <el-input v-model="ruleKeyword" class="list-filter" size="small" clearable placeholder="按逻辑表 / 分片列 / 备注筛选" />
          <el-select v-model="ruleAlgorithmFilter" class="list-filter list-filter--narrow" size="small" clearable placeholder="算法">
            <el-option label="MOD（取模）" value="MOD" />
            <el-option label="INTERVAL（时间范围）" value="INTERVAL" />
          </el-select>
          <el-select v-model="ruleStatusFilter" class="list-filter list-filter--narrow" size="small" clearable placeholder="状态">
            <el-option label="启用" value="1" />
            <el-option label="停用" value="0" />
          </el-select>
        </div>
        <el-table v-loading="listLoading" :data="rulesFiltered" border size="small">
          <el-table-column type="expand">
            <template #default="{ row }">
              <div class="expand-body">
                <div class="expand-title">分库成员明细（{{ (row.dbMemberList ?? []).length }} 个）</div>
                <el-table :data="row.dbMemberList ?? []" border size="small">
                  <el-table-column prop="name" label="分库名" min-width="110" />
                  <el-table-column label="JDBC URL" min-width="260" show-overflow-tooltip>
                    <template #default="{ row: m }">{{ m.url || "（引用已注册数据源名，运行时解析）" }}</template>
                  </el-table-column>
                  <el-table-column label="用户名" min-width="110">
                    <template #default="{ row: m }">{{ m.username || "-" }}</template>
                  </el-table-column>
                  <el-table-column label="驱动类" min-width="170">
                    <template #default="{ row: m }">{{ m.driverClassName || "自动探测" }}</template>
                  </el-table-column>
                </el-table>
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="logicTable" label="逻辑表" min-width="130" />
          <el-table-column prop="shardingColumn" label="分片列" min-width="110" />
          <el-table-column label="算法" width="170">
            <template #default="{ row }">
              <el-tag size="small" type="info">{{ row.algorithm }}</el-tag>
              <span v-if="row.algorithm === 'MOD'" class="algo-detail">× {{ row.shardCount }}</span>
              <span v-else class="algo-detail">{{ row.timeUnit }} {{ row.timeLower }}~{{ row.timeUpper }}</span>
            </template>
          </el-table-column>
          <el-table-column label="分库数" width="80">
            <template #default="{ row }">{{ row.dbMemberList?.length ?? 0 }}</template>
          </el-table-column>
          <el-table-column label="状态" width="80">
            <template #default="{ row }">
              <el-switch :model-value="row.enabled === 1" :loading="togglingKey === `s-${row.id}`"
                @change="(v) => toggleRule(row as DsShardingRule, Boolean(v))" />
            </template>
          </el-table-column>
          <el-table-column prop="remark" label="备注" min-width="120" show-overflow-tooltip />
          <el-table-column label="更新时间" width="160">
            <template #default="{ row }">{{ fmtTime(row.updatedAt) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="140" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="openRuleDialog(row as DsShardingRule)">编辑</el-button>
              <el-button link type="danger" size="small" @click="removeRule(row as DsShardingRule)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>

        <div class="sql-box">
          <div class="sql-title">分片 SQL 试跑（SELECT 类，最多返回 200 行）</div>
          <el-input v-model="shardingSql" type="textarea" :rows="3"
            placeholder="SELECT * FROM 逻辑表名 LIMIT 10" />
          <div class="sql-actions">
            <el-button type="primary" :loading="running === 'sharding'" @click="runShardingQuery">试跑</el-button>
            <el-button :disabled="!shardingSample" @click="fillShardingSample">填入示例</el-button>
            <el-button :disabled="!shardingResult" @click="exportQueryCsv(shardingResult, '分片SQL试跑')">导出 CSV</el-button>
            <el-select v-model="shardingHistoryPick" class="sql-history" size="small" clearable
              placeholder="试跑历史（选择回填）" @change="(v: unknown) => applySqlHistory('sharding', v)">
              <el-option v-for="(item, i) in shardingHistory" :key="`${item.at}-${i}`" :value="i"
                :label="`#${i + 1} ${fmtTime(item.at)} ${item.rowCount}行 ${item.elapsedMs}ms`" />
            </el-select>
          </div>
          <QueryResultTable :result="shardingResult" :explain="isExplainSql(shardingSql)" />
          <div v-if="shardingError" class="sql-error">
            <div class="sql-error-title">试跑失败</div>
            <div>{{ shardingError }}</div>
          </div>
        </div>
      </el-tab-pane>

      <!-- ==================== 物理表管理 ==================== -->
      <el-tab-pane label="物理表管理" name="tables">
        <div class="pt-rule">
          <el-select v-model="ptRuleId" placeholder="选择分片规则" style="width: 320px" @change="loadPhysicalTables">
            <el-option v-for="rule in rules" :key="rule.id" :value="rule.id!"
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
            <el-table v-loading="ptLoading" :data="ptRowsFiltered" border size="small">
              <el-table-column prop="db" label="分库" width="220" />
              <el-table-column label="物理表" min-width="400">
                <template #default="{ row }">
                  <template v-if="row.tables.length">
                    <el-tag v-for="t in row.tables" :key="t" size="small" class="pt-tag">{{ t }}</el-tag>
                  </template>
                  <span v-else class="pt-none">（无）</span>
                </template>
              </el-table-column>
            </el-table>
          </div>

          <div class="pt-section">
            <div class="pt-title">补建分片表（模板 DDL，表名写逻辑表名，执行时逐分片改写 + IF NOT EXISTS）</div>
            <el-input v-model="createDdl" type="textarea" :rows="5"
              :placeholder="`CREATE TABLE ${ptRule.logicTable} (\n  id BIGINT PRIMARY KEY,\n  ...\n)`" />
            <div class="pt-actions">
              <el-button @click="doPreviewCreate">预览 DDL</el-button>
              <el-button type="primary" @click="doApplyCreate">执行补建</el-button>
              <el-button :loading="templateGenerating" @click="doGenerateTemplate">生成模板</el-button>
              <span class="pt-hint">补建成功后自动刷新分片数据源，使新表纳入路由；「生成模板」按首个分库现有表结构生成样板 DDL</span>
            </div>
            <DdlResultTable :rows="createResults" :mode="createMode" />
          </div>

          <div class="pt-section">
            <div class="pt-title">追加列（ALTER TABLE 逻辑表名 ADD COLUMN ...，已存在同名列自动跳过）</div>
            <el-input v-model="addColumnDdl" type="textarea" :rows="3"
              :placeholder="`ALTER TABLE ${ptRule.logicTable} ADD COLUMN remark VARCHAR(255)`" />
            <div class="pt-actions">
              <el-button @click="doPreviewAddColumn">预览 DDL</el-button>
              <el-button type="primary" @click="doApplyAddColumn">执行追加</el-button>
            </div>
            <DdlResultTable :rows="addColumnResults" :mode="addColumnMode" />
          </div>
        </template>
      </el-tab-pane>

      <!-- ==================== 物化视图（SQL 物理化） ==================== -->
      <el-tab-pane label="物化视图" name="materialized" lazy>
        <el-alert type="info" :closable="false" show-icon class="pane-note"
          title="只读盘点：查询按注解阈值命中内存副本，未命中回落源库；当前实现写后刷新为 no-op，不具备主动重建副本能力。" />
        <template v-if="matConfig?.enabled">
          <div class="ov-grid">
            <div class="ov-card">
              <div class="ov-num">{{ matConfig.defaultThreshold }}</div>
              <div class="ov-label">默认行数阈值</div>
            </div>
            <div class="ov-card">
              <div class="ov-num">{{ matConfig.refreshIntervalSeconds > 0 ? `${matConfig.refreshIntervalSeconds}s` : "关闭" }}</div>
              <div class="ov-label">自动刷新间隔</div>
            </div>
            <div class="ov-card">
              <div class="ov-num">{{ matRoutes.length }}</div>
              <div class="ov-label">注解声明点</div>
            </div>
            <div class="ov-card">
              <div class="ov-num">{{ matCaches.length }}</div>
              <div class="ov-label">物化缓存数据源</div>
            </div>
          </div>
          <div class="ov-actions">
            <el-button :loading="matRefreshing" @click="doMaterializedRefresh">尝试触发刷新</el-button>
            <el-button :loading="matLoading" @click="loadMaterialized">重新加载</el-button>
          </div>
          <div class="member-head">注解声明点（@MaterializedRoute / @MaterializedRefresh）</div>
          <el-table :data="matRoutes" border size="small">
            <el-table-column label="类" prop="className" min-width="280" show-overflow-tooltip />
            <el-table-column label="方法" min-width="140">
              <template #default="{ row }">{{ row.classLevel ? "（类级）" : row.method }}</template>
            </el-table-column>
            <el-table-column label="注解" min-width="200">
              <template #default="{ row }">
                <el-tag v-for="a in row.annotations" :key="a" size="small" class="detail-tag">{{ a }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="阈值" width="90">
              <template #default="{ row }">{{ row.threshold ?? "默认" }}</template>
            </el-table-column>
            <el-table-column label="指定源库" min-width="120">
              <template #default="{ row }">{{ row.dataSource || "上下文/master" }}</template>
            </el-table-column>
          </el-table>
          <div class="member-head">
            物化缓存数据源（按前缀 {{ matConfig.cacheDataSourcePrefix }} 命中；未列出的名字路由时回落源库）
          </div>
          <el-table :data="matCaches" border size="small">
            <el-table-column label="数据源名" prop="name" min-width="200" />
            <el-table-column label="缓存键" prop="cacheKey" min-width="160" />
            <el-table-column label="实现类" prop="dataSourceClass" min-width="260" show-overflow-tooltip />
          </el-table>
        </template>
        <el-empty v-else-if="!matLoading"
          :description="matConfig === null ? '未取到物理化配置（后端未启用或接口异常）' : '后端未启用 SQL 物理化（plugin.datasource.materialized.enabled=false）'" />
      </el-tab-pane>

      <!-- ==================== 分区路由 ==================== -->
      <el-tab-pane label="分区路由" name="partition" lazy>
        <div class="pane-toolbar">
          <el-button type="primary" :loading="partLoading" @click="loadPartition">加载分区盘点</el-button>
          <span v-if="partInventory" class="pane-note-text">
            配置来源：{{ partInventory.configSource === "pay_partition_config"
              ? "pay_partition_config 配置表"
              : "information_schema 扫描（无前缀配置，前缀按「模式名_part」推定）" }}
          </span>
        </div>
        <template v-if="partInventory">
          <el-table :data="partInventory.tables" border size="small">
            <el-table-column label="源表" prop="sourceTable" min-width="150" />
            <el-table-column label="分区前缀" prop="partitionPrefix" min-width="170" />
            <el-table-column label="自动建分区" width="100">
              <template #default="{ row }">{{ row.autoCreateEnabled == null ? "-" : row.autoCreateEnabled ? "是" : "否" }}</template>
            </el-table-column>
            <el-table-column label="分区表数" width="90">
              <template #default="{ row }">{{ row.partitionTables?.length ?? 0 }}</template>
            </el-table-column>
            <el-table-column label="分区表明细" min-width="300">
              <template #default="{ row }">
                <template v-if="row.partitionTables?.length">
                  <el-tag v-for="t in row.partitionTables" :key="t" size="small" class="detail-tag">{{ t }}</el-tag>
                </template>
                <span v-else class="detail-empty">未发现</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="110" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="fillPartitionPreview(row as PartitionTableInfo)">预览区间</el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-empty v-if="!partInventory.tables.length" description="未发现分区配置或分区表" />
        </template>
        <div class="pane-preview">
          <div class="member-head">日期范围预览（按前缀+粒度推算分区表名并核对存在性，不执行 DDL）</div>
          <el-form inline>
            <el-form-item label="分区前缀">
              <el-input v-model="partPreviewForm.prefix" placeholder="如 t_order_part" style="width: 180px" />
            </el-form-item>
            <el-form-item label="粒度">
              <el-select v-model="partPreviewForm.granularity" style="width: 110px">
                <el-option label="MONTH" value="MONTH" />
                <el-option label="DAY" value="DAY" />
              </el-select>
            </el-form-item>
            <el-form-item label="开始日期">
              <el-date-picker v-model="partPreviewForm.start" type="date" value-format="YYYY-MM-DD" placeholder="yyyy-MM-dd" />
            </el-form-item>
            <el-form-item label="结束日期">
              <el-date-picker v-model="partPreviewForm.end" type="date" value-format="YYYY-MM-DD" placeholder="yyyy-MM-dd" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="partPreviewing" @click="doPartitionPreview">预览</el-button>
            </el-form-item>
          </el-form>
          <template v-if="partPreviewResult">
            <div class="route-preview-result">
              覆盖 {{ partPreviewResult.start }} ~ {{ partPreviewResult.end }}：推算 {{ partPreviewResult.total }} 个表名，其中已存在 {{ partPreviewResult.existingCount }} 个
              <el-switch v-model="partPreviewOnlyMissing" size="small" active-text="仅看不存在" class="part-filter-switch" />
            </div>
            <el-table :data="partPreviewRows" border size="small" max-height="320">
              <el-table-column label="表名" prop="name" min-width="220" />
              <el-table-column label="存在性" width="100">
                <template #default="{ row }">
                  <el-tag :type="row.exists ? 'success' : 'info'" size="small">{{ row.exists ? "已存在" : "不存在" }}</el-tag>
                </template>
              </el-table-column>
            </el-table>
          </template>
        </div>
      </el-tab-pane>
    </el-tabs>

    <!-- ==================== 联邦编辑弹窗 ==================== -->
    <el-dialog v-model="fedDialogVisible" :title="fedForm.id ? '编辑联邦' : '新建联邦'" width="1100px" append-to-body
      destroy-on-close>
      <el-form ref="fedFormRef" :model="fedForm" :rules="fedRules" label-width="110px" size="default">
        <el-form-item label="Schema 名" prop="schemaName">
          <el-input v-model="fedForm.schemaName" placeholder="联邦对外 schema 名，如 fed_core" style="width: 320px" />
        </el-form-item>
        <el-form-item label="默认 Schema">
          <el-select v-model="fedForm.defaultSchema" clearable placeholder="SQL 未限定 schema 时使用" style="width: 320px">
            <el-option v-for="m in fedMembers" :key="m.schemaName" :value="m.schemaName"
              :label="m.schemaName || '（未命名）'" />
          </el-select>
        </el-form-item>
        <el-form-item label="启用">
          <el-switch v-model="fedEnabled" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="fedForm.remark" style="width: 480px" />
        </el-form-item>
      </el-form>
      <div class="member-head">
        成员库（从数据源台账选择自动带出连接参数；台账密码不回显，新成员需手填；编辑时密码留空 = 保持原密码，填 - 清空密码）
        <el-button size="small" type="primary" link @click="addFedMember">+ 添加成员</el-button>
      </div>
      <el-table :data="fedMembers" border size="small">
        <el-table-column label="Schema 名" min-width="120">
          <template #default="{ row }"><el-input v-model="row.schemaName" size="small" placeholder="schema 名" /></template>
        </el-table-column>
        <el-table-column label="台账数据源" min-width="180">
          <template #default="{ row }">
            <el-select v-model="row.sourceId" size="small" clearable filterable placeholder="选择台账库"
              @change="(v: unknown) => applyLedgerToFedMember(row as FedMemberRow, v)">
              <el-option v-for="ds in ledger" :key="ds.id" :value="ds.id!" :label="ds.name" />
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
            <el-button link type="primary" size="small" :loading="testingKey === `fed-${$index}`"
              @click="testMemberConn('fed', row as FedMemberRow, $index)">测试</el-button>
            <el-button link type="danger" size="small" @click="fedMembers.splice($index, 1)">删</el-button>
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="fedDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitFederation">保存并生效</el-button>
      </template>
    </el-dialog>

    <!-- ==================== 分片规则编辑弹窗 ==================== -->
    <el-dialog v-model="ruleDialogVisible" :title="ruleForm.id ? '编辑分片规则' : '新建分片规则'" width="1100px"
      append-to-body destroy-on-close>
      <el-form ref="ruleFormRef" :model="ruleForm" :rules="ruleRules" label-width="110px" size="default">
        <el-form-item label="逻辑表名" prop="logicTable">
          <el-input v-model="ruleForm.logicTable" placeholder="同时作为物理表名前缀，如 t_order" style="width: 320px" />
        </el-form-item>
        <el-form-item label="分片列" prop="shardingColumn">
          <el-input v-model="ruleForm.shardingColumn" placeholder="如 user_id" style="width: 320px" />
        </el-form-item>
        <el-form-item label="分片算法">
          <el-radio-group v-model="ruleForm.algorithm" @change="routePreviewRows = []">
            <el-radio-button value="MOD">MOD（取模）</el-radio-button>
            <el-radio-button value="INTERVAL">INTERVAL（时间范围）</el-radio-button>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="ruleForm.algorithm === 'MOD'" label="分片数">
          <el-input-number v-model="ruleShardCount" :min="2" :max="1024" />
        </el-form-item>
        <template v-else>
          <el-form-item label="时间粒度">
            <el-select v-model="ruleForm.timeUnit" style="width: 200px" placeholder="选择时间粒度">
              <el-option v-for="u in TIME_UNITS" :key="u" :value="u" :label="u" />
            </el-select>
          </el-form-item>
          <el-form-item label="时间下界">
            <el-date-picker v-model="ruleTimeLower" type="date" value-format="YYYY-MM-DD"
              placeholder="默认 2000-01-01" />
          </el-form-item>
          <el-form-item label="时间上界">
            <el-date-picker v-model="ruleTimeUpper" type="date" value-format="YYYY-MM-DD"
              placeholder="默认 2099-12-31" />
          </el-form-item>
        </template>
        <el-form-item label="启用">
          <el-switch v-model="ruleEnabled" />
        </el-form-item>
        <el-form-item label="备注">
          <el-input v-model="ruleForm.remark" style="width: 480px" />
        </el-form-item>
      </el-form>
      <div class="member-head">
        分库成员（URL 留空 = 引用已注册数据源名，保存后由运行时解析；从台账选择自动带出连接参数，密码需手填；编辑时密码留空 = 保持原密码，填 - 清空密码）
        <el-button size="small" type="primary" link @click="addRuleDb">+ 添加分库</el-button>
      </div>
      <el-table :data="ruleDbs" border size="small">
        <el-table-column label="分库名" min-width="120">
          <template #default="{ row }"><el-input v-model="row.name" size="small" placeholder="如 ds_0" /></template>
        </el-table-column>
        <el-table-column label="台账数据源" min-width="180">
          <template #default="{ row }">
            <el-select v-model="row.sourceId" size="small" clearable filterable placeholder="选择台账库"
              @change="(v: unknown) => applyLedgerToDb(row as RuleDbRow, v)">
              <el-option v-for="ds in ledger" :key="ds.id" :value="ds.id!" :label="ds.name" />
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
            <el-button link type="primary" size="small" :loading="testingKey === `rule-${$index}`"
              @click="testMemberConn('rule', row as RuleDbRow, $index)">测试</el-button>
            <el-button link type="danger" size="small" @click="ruleDbs.splice($index, 1)">删</el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="member-head">路由预览（按当前草稿推算示例分片值的落点，不执行 SQL；支持逗号 / 空格分隔多个值）</div>
      <div class="route-preview">
        <el-input v-model="routePreviewValue" size="small" style="width: 260px"
          :placeholder="ruleForm.algorithm === 'INTERVAL' ? '示例分片值，如 2026-11-23, 2026-12-01' : '示例分片值，如 1001, 1002'" />
        <el-button size="small" :loading="routePreviewing" @click="doRoutePreview">预览路由</el-button>
      </div>
      <el-table v-if="routePreviewRows.length" :data="routePreviewRows" border size="small" class="route-preview-table">
        <el-table-column label="分片值" prop="value" min-width="120" />
        <el-table-column label="物理表" prop="physicalTable" min-width="170" />
        <el-table-column label="分库" min-width="110">
          <template #default="{ row }">{{ row.dbMember || "-" }}</template>
        </el-table-column>
        <el-table-column label="分片下标" min-width="90">
          <template #default="{ row }">{{ row.tableIndex ?? "-" }}</template>
        </el-table-column>
        <el-table-column label="说明" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">{{ row.note || "-" }}</template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="ruleDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitRule">保存并生效</el-button>
      </template>
    </el-dialog>

    <!-- ==================== 概览下钻明细弹窗 ==================== -->
    <el-dialog v-model="detailVisible" :title="detailTitle" width="560px" append-to-body>
      <el-input v-model="detailFilter" size="small" clearable placeholder="按名称过滤明细" class="detail-filter" />
      <template v-if="detailFiltered.length">
        <el-tag v-for="item in detailFiltered" :key="item" size="small" class="detail-tag">{{ item }}</el-tag>
      </template>
      <span v-else class="detail-empty">{{ detailItems.length ? "无匹配明细" : "暂无生效数据" }}</span>
    </el-dialog>

    <!-- ==================== 联邦成员健康检查弹窗 ==================== -->
    <el-dialog v-model="healthVisible" title="联邦成员健康检查（启用配置逐成员真实建连 + SELECT 1）" width="860px" append-to-body>
      <el-table v-loading="healthChecking" :data="healthRows" border size="small">
        <el-table-column prop="federationSchema" label="联邦 Schema" min-width="120" />
        <el-table-column prop="member" label="成员" min-width="110" />
        <el-table-column label="状态" width="80">
          <template #default="{ row }">
            <el-tag :type="row.ok ? 'success' : 'danger'" size="small">{{ row.ok ? "正常" : "异常" }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="时延" width="90">
          <template #default="{ row }">{{ row.latencyMs == null ? "-" : `${row.latencyMs}ms` }}</template>
        </el-table-column>
        <el-table-column label="服务器" min-width="150">
          <template #default="{ row }">{{ row.server || "-" }}{{ row.version ? ` ${row.version}` : "" }}</template>
        </el-table-column>
        <el-table-column label="说明" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">{{ row.message || "-" }}</template>
        </el-table-column>
      </el-table>
      <el-empty v-if="!healthChecking && !healthRows.length" description="当前无启用联邦或无成员可检查" />
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ArrowLeft } from "@element-plus/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { FormInstance, FormRules } from "element-plus";
import { ElAlert, ElButton, ElDatePicker, ElDialog, ElEmpty, ElForm, ElFormItem, ElInput, ElInputNumber, ElOption, ElRadioButton, ElRadioGroup, ElSelect, ElSwitch, ElTabPane, ElTable, ElTableColumn, ElTabs, ElTag } from "element-plus";
import { fetchDataSources, type DataSourceInfo } from "@pages/datasource/src/api";
import QueryResultTable from "../components/QueryResultTable";
import DdlResultTable from "../components/DdlResultTable";
import {
  applyAddColumn, applyCreate, deleteFederation, deleteShardingRule, exportConfig, federationHealth,
  fetchMaterializedConfig, fetchOverview, generateTemplate, importConfig, listFederations,
  listMaterializedCaches, listMaterializedRoutes, listPartitionTables, listPhysicalTables,
  listShardingRules, previewAddColumn, previewCreate, previewPartitionRange, queryFederation, querySharding,
  refreshFederations, refreshMaterialized, refreshSharding, routePreview, saveFederation, saveShardingRule,
  testConnection,
  type DdlStepResult, type DsCalciteFederation, type DsQueryResult, type DsRuntimeOverview,
  type DsShardingRule, type FederationHealthRow, type FederationMember, type MaterializedCache,
  type MaterializedConfig, type MaterializedRoutePoint, type PartitionInventory,
  type PartitionPreviewResult, type PartitionTableInfo, type RoutePreviewResult, type ShardingDbMember,
} from "../api/dsHubApi";

defineOptions({ name: "DsHubView" });

const TIME_UNITS = ["YEAR", "QUARTER", "MONTH", "WEEK", "DAY", "HOUR"] as const;

// ==================== 全局状态 ====================
const route = useRoute();
const router = useRouter();
const TAB_NAMES = ["overview", "calcite", "sharding", "tables", "materialized", "partition"] as const;
type TabName = (typeof TAB_NAMES)[number];

/** A1 页签持久化：与路由 query.tab 双向同步，刷新 / 分享链接可直达指定页签 */
const activeTab = ref<TabName>(normalizeTab(route.query.tab));

function normalizeTab(v: unknown): TabName {
  return TAB_NAMES.includes(v as TabName) ? (v as TabName) : "overview";
}

watch(activeTab, (tab) => {
  if (route.query.tab !== tab) {
    router.replace({ query: { ...route.query, tab } }).catch(() => undefined);
  }
});

watch(() => route.query.tab, (v) => {
  const tab = normalizeTab(v);
  if (activeTab.value !== tab) {
    activeTab.value = tab;
  }
});

/** A8 返回数据源中心 */
function goBackToCenter() {
  router.push("/datasource");
}

const overview = ref<DsRuntimeOverview | null>(null);
const federations = ref<DsCalciteFederation[]>([]);
const rules = ref<DsShardingRule[]>([]);
const saving = ref(false);
const refreshing = ref<"" | "calcite" | "sharding">("");
const running = ref<"" | "calcite" | "sharding">("");
const listLoading = ref(false);

// 台账（惰性加载）
const ledger = ref<DataSourceInfo[]>([]);
let ledgerLoaded = false;
async function ensureLedger(): Promise<DataSourceInfo[]> {
  if (!ledgerLoaded) {
    ledger.value = await fetchDataSources();
    ledgerLoaded = true;
  }
  return ledger.value;
}

// ==================== 物化视图 / 分区路由（页签首次激活时惰性加载） ====================
const matConfig = ref<MaterializedConfig | null>(null);
const matRoutes = ref<MaterializedRoutePoint[]>([]);
const matCaches = ref<MaterializedCache[]>([]);
const matLoading = ref(false);
const matRefreshing = ref(false);
let matLoaded = false;

async function loadMaterialized() {
  matLoading.value = true;
  try {
    const [config, routes, caches] = await Promise.all([
      fetchMaterializedConfig(),
      listMaterializedRoutes(),
      listMaterializedCaches(),
    ]);
    matConfig.value = config;
    matRoutes.value = routes ?? [];
    matCaches.value = caches ?? [];
  } catch (e) {
    ElMessage.error(`物化盘点加载失败：${errMsg(e)}`);
  } finally {
    matLoading.value = false;
  }
}

async function doMaterializedRefresh() {
  matRefreshing.value = true;
  try {
    const r = await refreshMaterialized();
    if (r?.supported) {
      ElMessage.success("刷新已触发");
    } else {
      ElMessage.warning(r?.message || "当前实现不支持主动刷新");
    }
  } catch (e) {
    ElMessage.error(`刷新失败：${errMsg(e)}`);
  } finally {
    matRefreshing.value = false;
  }
}

const partInventory = ref<PartitionInventory | null>(null);
const partLoading = ref(false);
const partPreviewing = ref(false);
const partPreviewResult = ref<PartitionPreviewResult | null>(null);
const partPreviewForm = reactive({ prefix: "", granularity: "MONTH", start: "", end: "" });
let partLoaded = false;

async function loadPartition() {
  partLoading.value = true;
  try {
    partInventory.value = await listPartitionTables();
  } catch (e) {
    ElMessage.error(`分区盘点加载失败：${errMsg(e)}`);
  } finally {
    partLoading.value = false;
  }
}

/** 用盘点行的前缀填充预览表单 */
function fillPartitionPreview(row: PartitionTableInfo) {
  partPreviewForm.prefix = row.partitionPrefix;
  partPreviewResult.value = null;
}

async function doPartitionPreview() {
  if (!partPreviewForm.prefix?.trim()) {
    ElMessage.warning("请先填写分区前缀");
    return;
  }
  if (!partPreviewForm.start || !partPreviewForm.end) {
    ElMessage.warning("请选择开始与结束日期");
    return;
  }
  if (partPreviewForm.end < partPreviewForm.start) {
    ElMessage.warning("结束日期不能早于开始日期");
    return;
  }
  partPreviewing.value = true;
  try {
    partPreviewResult.value = await previewPartitionRange({ ...partPreviewForm });
  } catch (e) {
    ElMessage.error(`预览失败：${errMsg(e)}`);
  } finally {
    partPreviewing.value = false;
  }
}

/** A5：预览结果「仅看不存在」开关与过滤后的行 */
const partPreviewOnlyMissing = ref(false);
const partPreviewRows = computed(() => {
  const tables = partPreviewResult.value?.tables ?? [];
  return partPreviewOnlyMissing.value ? tables.filter((t) => !t.exists) : tables;
});

// 新页签首次激活时加载数据（与台账惰性加载同口径）
watch(activeTab, (tab) => {
  if (tab === "materialized" && !matLoaded) {
    matLoaded = true;
    loadMaterialized();
  }
  if (tab === "partition" && !partLoaded) {
    partLoaded = true;
    loadPartition();
  }
});

// ==================== 工具 ====================
function fmtTime(epoch?: number | null): string {
  if (!epoch) return "-";
  const d = new Date(epoch);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** B5：乐观锁冲突（配置已被他人修改）判别 */
function isConcurrencyConflict(e: unknown): boolean {
  return errMsg(e).includes("已被他人修改");
}

/** 正则元字符转义（删除确认按名称精确匹配用） */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 将 Blob 触发浏览器下载（CSV 导出 / 配置导出共用） */
function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** 文件名时间戳：yyyyMMdd-HHmmss */
function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** EXPLAIN 语句按执行计划样式呈现（A2） */
function isExplainSql(sql: string): boolean {
  return sql.trim().toUpperCase().startsWith("EXPLAIN");
}

/** A2：SQL 试跑结果导出 CSV（纯前端生成，带 BOM 便于 Excel 识别 UTF-8） */
function exportQueryCsv(result: DsQueryResult | null, name: string) {
  if (!result) return;
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [result.columns.map(esc).join(",")];
  for (const row of result.rows) {
    lines.push(row.map(esc).join(","));
  }
  lines.push(`# ${name}：${result.rowCount} 行 · ${result.elapsedMs}ms · 导出于 ${stamp()}`);
  downloadBlob(new Blob([`\uFEFF${lines.join("\r\n")}`], { type: "text/csv;charset=utf-8" }),
    `${name}-${stamp()}.csv`);
}

// ==================== 加载 ====================
async function loadOverview() {
  try {
    overview.value = await fetchOverview();
  } catch (e) {
    ElMessage.error(`加载概览失败：${errMsg(e)}`);
  }
}

async function loadFederations() {
  try {
    federations.value = await listFederations();
  } catch (e) {
    ElMessage.error(`加载联邦配置失败：${errMsg(e)}`);
  }
}

async function loadRules() {
  try {
    rules.value = await listShardingRules();
  } catch (e) {
    ElMessage.error(`加载分片规则失败：${errMsg(e)}`);
  }
}

async function loadAll() {
  listLoading.value = true;
  try {
    await Promise.all([loadOverview(), loadFederations(), loadRules()]);
  } finally {
    listLoading.value = false;
  }
}

// ==================== A3：列表筛选 ====================
/** 联邦列表按 Schema 名 / 备注关键字筛选 */
const fedKeyword = ref("");
const fedFiltered = computed(() => {
  const kw = fedKeyword.value.trim().toLowerCase();
  if (!kw) return federations.value;
  return federations.value.filter((f) =>
    f.schemaName?.toLowerCase().includes(kw) || f.remark?.toLowerCase().includes(kw));
});

/** 分片规则列表筛选：关键字（逻辑表 / 分片列 / 备注）+ 算法 + 状态 */
const ruleKeyword = ref("");
const ruleAlgorithmFilter = ref<string | null>(null);
const ruleStatusFilter = ref<string | null>(null);
const rulesFiltered = computed(() => {
  const kw = ruleKeyword.value.trim().toLowerCase();
  return rules.value.filter((r) => {
    if (ruleAlgorithmFilter.value && r.algorithm !== ruleAlgorithmFilter.value) return false;
    if (ruleStatusFilter.value && String(r.enabled ?? 1) !== ruleStatusFilter.value) return false;
    if (!kw) return true;
    return r.logicTable?.toLowerCase().includes(kw) || r.shardingColumn?.toLowerCase().includes(kw)
      || r.remark?.toLowerCase().includes(kw);
  });
});

onMounted(() => {
  loadAll();
  // 直链带 ?tab= 进入非默认页签时补触发惰性加载（watch 只响应变化，首挂载不触发）
  if (activeTab.value === "materialized" && !matLoaded) {
    matLoaded = true;
    loadMaterialized();
  }
  if (activeTab.value === "partition" && !partLoaded) {
    partLoaded = true;
    loadPartition();
  }
});

// ==================== 概览下钻明细 ====================
const detailVisible = ref(false);
const detailTitle = ref("");
const detailItems = ref<string[]>([]);
const detailFilter = ref("");
const detailFiltered = computed(() => {
  const kw = detailFilter.value.trim().toLowerCase();
  if (!kw) return detailItems.value;
  return detailItems.value.filter((item) => item.toLowerCase().includes(kw));
});

/** 点击概览「生效」卡片查看明细；无生效数据时不弹窗 */
function openOverviewDetail(kind: "fed" | "rule") {
  const items = kind === "fed"
    ? overview.value?.activeFederationSchemas ?? []
    : overview.value?.activeRuleTables ?? [];
  if (!items.length) return;
  detailTitle.value = kind === "fed" ? "生效联邦成员 Schema" : "生效分片逻辑表";
  detailItems.value = items;
  detailFilter.value = "";
  detailVisible.value = true;
}

// ==================== 概览：刷新状态着色 / 配置导入导出 / 健康检查 ====================
/** A8：最近刷新结果文案 → 标签色调（刷新失败红、有效绿、无启用/摘除灰、其余琥珀） */
function refreshTone(text?: string | null): "success" | "warning" | "danger" | "info" {
  const t = text ?? "";
  if (t.startsWith("刷新失败")) return "danger";
  if (t.startsWith("有效")) return "success";
  if (t.includes("无启用") || t.includes("已摘除")) return "info";
  return "warning";
}

const exporting = ref(false);

/** B4：导出全部联邦与分片规则配置（管理端备份语义，文件含密码） */
async function doExportConfig() {
  exporting.value = true;
  try {
    const data = await exportConfig();
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      `ds-runtime-config-${stamp()}.json`);
    ElMessage.success("配置已导出（含成员密码，请妥善保管）");
  } catch (e) {
    ElMessage.error(`导出失败：${errMsg(e)}`);
  } finally {
    exporting.value = false;
  }
}

const importing = ref(false);
const importFileRef = ref<HTMLInputElement>();

function triggerImportConfig() {
  importFileRef.value?.click();
}

async function onImportFile(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  let payload: { federations?: DsCalciteFederation[]; rules?: DsShardingRule[] };
  try {
    payload = JSON.parse(await file.text());
  } catch {
    ElMessage.error("导入文件不是合法 JSON");
    return;
  }
  const fedCount = payload.federations?.length ?? 0;
  const ruleCount = payload.rules?.length ?? 0;
  if (!fedCount && !ruleCount) {
    ElMessage.warning("导入文件中没有联邦或分片规则数据");
    return;
  }
  try {
    await ElMessageBox.confirm(
      `将导入 ${fedCount} 条联邦配置、${ruleCount} 条分片规则（按名称覆盖同名校），并立即刷新运行时；文件中的成员密码会一并写入配置。确定继续？`,
      "导入配置", { type: "warning", confirmButtonText: "导入", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  importing.value = true;
  try {
    const r = await importConfig(payload);
    ElMessage.success(
      `导入完成：联邦 ${r.federations ?? 0} 条、规则 ${r.rules ?? 0} 条；联邦刷新：${r.federationRefresh ?? "-"}；分片刷新：${r.shardingRefresh ?? "-"}`);
    await loadAll();
  } catch (e) {
    ElMessage.error(`导入失败：${errMsg(e)}`);
  } finally {
    importing.value = false;
  }
}

// B1：联邦成员健康检查
const healthChecking = ref(false);
const healthVisible = ref(false);
const healthRows = ref<FederationHealthRow[]>([]);

async function doFederationHealth() {
  healthChecking.value = true;
  healthVisible.value = true;
  try {
    healthRows.value = await federationHealth();
  } catch (e) {
    healthRows.value = [];
    ElMessage.error(`健康检查失败：${errMsg(e)}`);
  } finally {
    healthChecking.value = false;
  }
}

async function doRefresh(kind: "calcite" | "sharding") {
  // 高危确认：刷新会按当前配置重建运行时数据源与路由
  try {
    await ElMessageBox.confirm(
      kind === "calcite"
        ? "刷新将按当前启用配置重建 Calcite 联邦数据源与路由，过程中联邦 SQL 试跑可能短暂失败。确定继续？"
        : "刷新将按当前启用规则重建分片数据源与路由，过程中分片查询可能短暂失败。确定继续？",
      "手动刷新", { type: "warning", confirmButtonText: "刷新", cancelButtonText: "取消" },
    );
  } catch {
    return; // 用户取消
  }
  refreshing.value = kind;
  try {
    const res = kind === "calcite" ? await refreshFederations() : await refreshSharding();
    ElMessage.success(`刷新完成：${res.message || "OK"}`);
    await loadAll();
  } catch (e) {
    ElMessage.error(`刷新失败：${errMsg(e)}`);
  } finally {
    refreshing.value = "";
  }
}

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
interface FedMemberRow extends FederationMember {
  sourceId?: number | null;
}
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

async function removeFederation(row: DsCalciteFederation) {
  try {
    await ElMessageBox.prompt(
      `高危操作：将删除联邦「${row.schemaName}」，立即生效且不可恢复。请输入 Schema 名「${row.schemaName}」确认：`,
      "删除联邦", {
        type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消",
        inputPattern: new RegExp(`^${escapeRegExp(row.schemaName)}$`),
        inputErrorMessage: `输入与「${row.schemaName}」不一致，未执行删除`,
      });
  } catch {
    return; // 用户取消
  }
  try {
    await deleteFederation(row.id!);
    ElMessage.success("联邦已删除并即时生效");
    await loadAll();
  } catch (e) {
    ElMessage.error(`删除失败：${errMsg(e)}`);
  }
}

// ==================== 行内启停（翻转 enabled 直接保存生效） ====================
const togglingKey = ref("");

async function toggleFederation(row: DsCalciteFederation, next: boolean) {
  if (!row.id || togglingKey.value) return;
  togglingKey.value = `f-${row.id}`;
  try {
    await saveFederation({ ...row, enabled: next ? 1 : 0 });
    ElMessage.success(`联邦「${row.schemaName}」已${next ? "启用" : "停用"}`);
    await loadAll();
  } catch (e) {
    if (isConcurrencyConflict(e)) {
      ElMessage.warning(`启停失败：${errMsg(e)}`);
      await loadAll();
    } else {
      ElMessage.error(`启停失败：${errMsg(e)}`);
    }
  } finally {
    togglingKey.value = "";
  }
}

async function toggleRule(row: DsShardingRule, next: boolean) {
  if (!row.id || togglingKey.value) return;
  togglingKey.value = `s-${row.id}`;
  try {
    await saveShardingRule({ ...row, enabled: next ? 1 : 0 });
    ElMessage.success(`分片规则「${row.logicTable}」已${next ? "启用" : "停用"}`);
    await loadAll();
  } catch (e) {
    if (isConcurrencyConflict(e)) {
      ElMessage.warning(`启停失败：${errMsg(e)}`);
      await loadAll();
    } else {
      ElMessage.error(`启停失败：${errMsg(e)}`);
    }
  } finally {
    togglingKey.value = "";
  }
}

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
interface RuleDbRow extends ShardingDbMember {
  sourceId?: number | null;
}
const ruleDbs = ref<RuleDbRow[]>([]);

// 路由预览（按当前草稿推算，不落库不执行 SQL）
const routePreviewValue = ref("");
const routePreviewing = ref(false);
/** A7：多值预览聚合行（输入逗号/空格分隔多个分片值，逐值推算） */
interface RoutePreviewRow extends RoutePreviewResult {
  value: string;
}
const routePreviewRows = ref<RoutePreviewRow[]>([]);

function openRuleDialog(row?: DsShardingRule) {
  ensureLedger().catch(() => undefined);
  ruleForm.id = row?.id;
  ruleForm.logicTable = row?.logicTable ?? "";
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

// ==================== 连接测试 / 路由预览 ====================
const testingKey = ref("");

/** 测试单个成员连接（保存前预检，不落库） */
async function testMemberConn(kind: "fed" | "rule", row: FedMemberRow | RuleDbRow, index: number) {
  const url = row.url?.trim();
  if (!url) {
    ElMessage.warning("请先填写该成员的 JDBC URL（URL 留空的引用型分库成员由后端按已注册数据源解析）");
    return;
  }
  const key = `${kind}-${index}`;
  testingKey.value = key;
  try {
    const r = await testConnection({
      url,
      username: row.username || null,
      password: row.password || null,
      driverClassName: row.driverClassName || null,
    });
    if (r.ok) {
      ElMessage.success(`连接成功：${r.server ?? "unknown"} ${r.version ?? ""} · ${r.latencyMs}ms`);
    } else {
      ElMessage.error(`连接失败：${r.message}`);
    }
  } catch (e) {
    ElMessage.error(`连接测试失败：${errMsg(e)}`);
  } finally {
    testingKey.value = "";
  }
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

async function removeRule(row: DsShardingRule) {
  try {
    await ElMessageBox.prompt(
      `高危操作：将删除分片规则「${row.logicTable}」，立即生效且不可恢复。请输入逻辑表名「${row.logicTable}」确认：`,
      "删除分片规则", {
        type: "warning", confirmButtonText: "确认删除", cancelButtonText: "取消",
        inputPattern: new RegExp(`^${escapeRegExp(row.logicTable)}$`),
        inputErrorMessage: `输入与「${row.logicTable}」不一致，未执行删除`,
      });
  } catch {
    return; // 用户取消
  }
  try {
    await deleteShardingRule(row.id!);
    ElMessage.success("分片规则已删除并即时生效");
    if (ptRuleId.value === row.id) {
      ptRuleId.value = null;
      resetPhysicalEditor();
    }
    await loadAll();
  } catch (e) {
    ElMessage.error(`删除失败：${errMsg(e)}`);
  }
}

// ==================== SQL 试跑 ====================
const calciteSql = ref("");
const shardingSql = ref("");
const calciteResult = ref<DsQueryResult | null>(null);
const shardingResult = ref<DsQueryResult | null>(null);
const calciteError = ref("");
const shardingError = ref("");

// A2：试跑历史（会话内最近 N 条成功记录，供选择回填；不落库）
const SQL_HISTORY_LIMIT = 20;
interface SqlHistoryItem {
  sql: string;
  at: number;
  rowCount: number;
  elapsedMs: number;
}
const calciteHistory = ref<SqlHistoryItem[]>([]);
const shardingHistory = ref<SqlHistoryItem[]>([]);
const calciteHistoryPick = ref<number | null>(null);
const shardingHistoryPick = ref<number | null>(null);

function pushCalciteHistory(sql: string, result: DsQueryResult) {
  calciteHistory.value = [{ sql, at: Date.now(), rowCount: result.rowCount, elapsedMs: result.elapsedMs },
    ...calciteHistory.value.filter((h) => h.sql !== sql)].slice(0, SQL_HISTORY_LIMIT);
}

function pushShardingHistory(sql: string, result: DsQueryResult) {
  shardingHistory.value = [{ sql, at: Date.now(), rowCount: result.rowCount, elapsedMs: result.elapsedMs },
    ...shardingHistory.value.filter((h) => h.sql !== sql)].slice(0, SQL_HISTORY_LIMIT);
}

/** 选择历史记录回填输入框 */
function applySqlHistory(kind: "calcite" | "sharding", index: unknown) {
  const item = (kind === "calcite" ? calciteHistory : shardingHistory).value[Number(index)];
  if (!item) return;
  if (kind === "calcite") {
    calciteSql.value = item.sql;
    calciteHistoryPick.value = null;
  } else {
    shardingSql.value = item.sql;
    shardingHistoryPick.value = null;
  }
}

/** 联邦示例 SQL：Calcite 不支持 SHOW TABLES，改用免表 SELECT 验证联邦链路连通（有联邦即给出） */
const calciteSample = computed(() => (federations.value.length ? "SELECT 1 AS ping" : ""));

function fillCalciteSample() {
  if (calciteSample.value) {
    calciteSql.value = calciteSample.value;
  }
}

/** 分片示例 SQL：按当前逻辑表生成（走真实分片路由） */
const shardingSample = computed(() => {
  const rule = rules.value.find((r) => r.enabled === 1) ?? rules.value[0];
  return rule ? `SELECT * FROM ${rule.logicTable} LIMIT 10` : "";
});

function fillShardingSample() {
  if (shardingSample.value) {
    shardingSql.value = shardingSample.value;
  }
}

async function runCalciteQuery() {
  if (!calciteSql.value.trim()) {
    ElMessage.warning("请输入 SQL");
    return;
  }
  running.value = "calcite";
  calciteError.value = "";
  try {
    const sql = calciteSql.value.trim();
    calciteResult.value = await queryFederation(sql);
    pushCalciteHistory(sql, calciteResult.value);
  } catch (e) {
    calciteResult.value = null;
    calciteError.value = errMsg(e);
    ElMessage.error(`试跑失败：${errMsg(e)}`);
  } finally {
    running.value = "";
  }
}

async function runShardingQuery() {
  if (!shardingSql.value.trim()) {
    ElMessage.warning("请输入 SQL");
    return;
  }
  running.value = "sharding";
  shardingError.value = "";
  try {
    const sql = shardingSql.value.trim();
    shardingResult.value = await querySharding(sql);
    pushShardingHistory(sql, shardingResult.value);
  } catch (e) {
    shardingResult.value = null;
    shardingError.value = errMsg(e);
    ElMessage.error(`试跑失败：${errMsg(e)}`);
  } finally {
    running.value = "";
  }
}

// ==================== 物理表管理 ====================
const ptRuleId = ref<number | null>(null);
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
</script>

<style scoped>
.ds-hub {
  padding: 12px 16px;
}

.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.ov-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}

.ov-card {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 16px;
  text-align: center;
}

.ov-num {
  font-size: 28px;
  font-weight: 600;
  line-height: 1.2;
}

.ov-label {
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.ov-card--clickable {
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.ov-card--clickable:hover {
  border-color: var(--el-color-primary);
  box-shadow: var(--el-box-shadow-light);
}

.detail-tag {
  margin: 0 8px 8px 0;
}

.detail-empty {
  color: var(--el-text-color-secondary);
}

.ov-status {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.9;
  margin-bottom: 12px;
}

.ov-actions {
  display: flex;
  gap: 8px;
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
}

.sql-meta {
  margin-top: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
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

.route-preview-result {
  font-size: 13px;
  color: var(--el-color-success);
}

.algo-detail {
  margin-left: 6px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}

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

:deep(.ddl-result) {
  margin-top: 4px;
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

.ddl-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.ddl-stat.ddl-ok {
  color: var(--el-color-success);
}

.ddl-stat.ddl-bad {
  color: var(--el-color-danger);
}

.ddl-stat.ddl-warn {
  color: var(--el-color-warning);
}
.pane-note {
  margin-bottom: 12px;
}

.pane-note-text {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.pane-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.pane-preview {
  margin-top: 16px;
}

/* ===== 第二轮增强（A1–A9 / B1–B5） ===== */
.hub-back-row {
  margin-bottom: 8px;
}

/* 概览二级盘点卡：数字略小，与主盘点卡区分 */
.ov-grid--sub .ov-num {
  font-size: 22px;
}

.ov-status-tag {
  margin-left: 8px;
}

.hidden-file-input {
  display: none;
}

/* SQL 试跑历史下拉 */
.sql-history {
  width: 240px;
}

/* 列表筛选输入 */
.list-filter {
  width: 220px;
}

.list-filter--narrow {
  width: 150px;
}

/* 列表展开行成员明细 */
.expand-body {
  padding: 4px 12px 8px;
}

.expand-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin-bottom: 6px;
}

/* 物理表 tag 过滤输入（与标题同行） */
.pt-filter {
  width: 220px;
}

.part-filter-switch {
  margin-left: 12px;
}

.route-preview-table {
  margin-top: 4px;
}

.detail-filter {
  margin-bottom: 10px;
}
</style>
