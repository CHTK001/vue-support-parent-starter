<template>
  <div class="ds-hub">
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
        <div class="ov-status">
          <div>Calcite 最近刷新：{{ overview?.calciteLastRefreshAt || "尚未刷新" }}　{{ overview?.calciteLastRefreshResult || "" }}</div>
          <div>分片最近刷新：{{ overview?.shardingLastRefreshAt || "尚未刷新" }}　{{ overview?.shardingLastRefreshResult || "" }}</div>
        </div>
        <div class="ov-actions">
          <el-button :loading="refreshing === 'calcite'" @click="doRefresh('calcite')">手动刷新联邦</el-button>
          <el-button :loading="refreshing === 'sharding'" @click="doRefresh('sharding')">手动刷新分片</el-button>
          <el-button @click="loadAll">重新加载</el-button>
        </div>
      </el-tab-pane>

      <!-- ==================== Calcite 联邦 ==================== -->
      <el-tab-pane label="Calcite 联邦" name="calcite">
        <div class="toolbar">
          <el-button type="primary" @click="openFederationDialog()">新建联邦</el-button>
          <el-button :loading="refreshing === 'calcite'" @click="doRefresh('calcite')">手动刷新</el-button>
        </div>
        <el-table v-loading="listLoading" :data="federations" border size="small">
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
          </div>
          <QueryResultTable :result="calciteResult" />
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
        </div>
        <el-table v-loading="listLoading" :data="rules" border size="small">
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
          </div>
          <QueryResultTable :result="shardingResult" />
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
            <div class="pt-title">已存在物理表（information_schema 前缀匹配）</div>
            <el-table v-loading="ptLoading" :data="ptRows" border size="small">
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
              <span class="pt-hint">补建成功后自动刷新分片数据源，使新表纳入路由</span>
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
            </div>
            <el-table :data="partPreviewResult.tables" border size="small" max-height="320">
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
    <el-dialog v-model="fedDialogVisible" :title="fedForm.id ? '编辑联邦' : '新建联邦'" width="920px" append-to-body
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
    <el-dialog v-model="ruleDialogVisible" :title="ruleForm.id ? '编辑分片规则' : '新建分片规则'" width="920px"
      append-to-body destroy-on-close>
      <el-form ref="ruleFormRef" :model="ruleForm" :rules="ruleRules" label-width="110px" size="default">
        <el-form-item label="逻辑表名" prop="logicTable">
          <el-input v-model="ruleForm.logicTable" placeholder="同时作为物理表名前缀，如 t_order" style="width: 320px" />
        </el-form-item>
        <el-form-item label="分片列" prop="shardingColumn">
          <el-input v-model="ruleForm.shardingColumn" placeholder="如 user_id" style="width: 320px" />
        </el-form-item>
        <el-form-item label="分片算法">
          <el-radio-group v-model="ruleForm.algorithm" @change="routePreviewResult = null">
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
        分库成员（URL 留空 = 引用已注册数据源名；从台账选择自动带出连接参数，密码需手填；编辑时密码留空 = 保持原密码，填 - 清空密码）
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
      <div class="member-head">路由预览（按当前草稿推算示例分片值的落点，不执行 SQL）</div>
      <div class="route-preview">
        <el-input v-model="routePreviewValue" size="small" style="width: 220px"
          :placeholder="ruleForm.algorithm === 'INTERVAL' ? '示例分片值，如 2026-11-23' : '示例分片值，如 1001'" />
        <el-button size="small" :loading="routePreviewing" @click="doRoutePreview">预览路由</el-button>
        <span v-if="routePreviewResult" class="route-preview-result">
          物理表 <b>{{ routePreviewResult.physicalTable }}</b>
          <template v-if="routePreviewResult.dbMember"> · 分库 <b>{{ routePreviewResult.dbMember }}</b></template>
          <template v-if="routePreviewResult.note"> · {{ routePreviewResult.note }}</template>
        </span>
      </div>
      <template #footer>
        <el-button @click="ruleDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitRule">保存并生效</el-button>
      </template>
    </el-dialog>

    <!-- ==================== 概览下钻明细弹窗 ==================== -->
    <el-dialog v-model="detailVisible" :title="detailTitle" width="560px" append-to-body>
      <template v-if="detailItems.length">
        <el-tag v-for="item in detailItems" :key="item" size="small" class="detail-tag">{{ item }}</el-tag>
      </template>
      <span v-else class="detail-empty">暂无生效数据</span>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, onMounted, reactive, ref, watch, type PropType, type VNode } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import type { FormInstance, FormRules } from "element-plus";
import { ElAlert, ElButton, ElDatePicker, ElDialog, ElEmpty, ElForm, ElFormItem, ElInput, ElInputNumber, ElOption, ElRadioButton, ElRadioGroup, ElSelect, ElSwitch, ElTabPane, ElTable, ElTableColumn, ElTabs, ElTag } from "element-plus";
import { fetchDataSources, type DataSourceInfo } from "@pages/datasource/src/api";
import {
  applyAddColumn, applyCreate, deleteFederation, deleteShardingRule, fetchMaterializedConfig, fetchOverview,
  listFederations, listMaterializedCaches, listMaterializedRoutes, listPartitionTables, listPhysicalTables,
  listShardingRules, previewAddColumn, previewCreate, previewPartitionRange, queryFederation, querySharding,
  refreshFederations, refreshMaterialized, refreshSharding, routePreview, saveFederation, saveShardingRule,
  testConnection,
  type DdlStepResult, type DsCalciteFederation, type DsQueryResult, type DsRuntimeOverview,
  type DsShardingRule, type FederationMember, type MaterializedCache, type MaterializedConfig,
  type MaterializedRoutePoint, type PartitionInventory, type PartitionPreviewResult, type PartitionTableInfo,
  type RoutePreviewResult, type ShardingDbMember,
} from "../api/dsHubApi";

defineOptions({ name: "DsHubView" });

const TIME_UNITS = ["YEAR", "QUARTER", "MONTH", "WEEK", "DAY", "HOUR"] as const;

// ==================== 全局状态 ====================
const activeTab = ref("overview");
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
  partPreviewing.value = true;
  try {
    partPreviewResult.value = await previewPartitionRange({ ...partPreviewForm });
  } catch (e) {
    ElMessage.error(`预览失败：${errMsg(e)}`);
  } finally {
    partPreviewing.value = false;
  }
}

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

/** 正则元字符转义（删除确认按名称精确匹配用） */
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** SQL 试跑结果表：rows 是数组的数组，按列下标转成行对象渲染 */
const QueryResultTable = defineComponent({
  props: { result: { type: Object as PropType<DsQueryResult | null>, default: null } },
  setup(props) {
    const rows = computed(() =>
      (props.result?.rows ?? []).map((r) =>
        Object.fromEntries(r.map((v, i) => [String(i), v] as [string, unknown])),
      ),
    );
    const fmt = (v: unknown): string => (v === null || v === undefined ? "NULL" : String(v));
    return () => {
      if (!props.result) return null as unknown as VNode;
      return h("div", { class: "qr" }, [
        h(ElTable, { data: rows.value, border: true, size: "small", maxHeight: 360 }, {
          default: () => props.result!.columns.map((c, i) =>
            h(ElTableColumn, { key: i, label: c, prop: String(i), minWidth: 120 }, {
              default: ({ row }: { row: Record<string, unknown> }) => fmt(row[String(i)]),
            }),
          ),
        }),
        h("div", { class: "sql-meta" },
          `${props.result.rowCount} 行${props.result.truncated ? "（已截断，仅显示前 200 行）" : ""} · ${props.result.elapsedMs}ms`),
      ]);
    };
  },
});

/** DDL 执行/预览结果表（顶部汇总 + 预览/已执行徽标） */
const DdlResultTable = defineComponent({
  props: {
    rows: { type: Array as PropType<DdlStepResult[]>, default: () => [] },
    mode: { type: String as PropType<"preview" | "applied">, default: "applied" },
  },
  setup(props) {
    const stat = computed(() => ({
      success: props.rows.filter((r) => !r.skipped && r.success === true).length,
      failed: props.rows.filter((r) => r.success === false).length,
      skipped: props.rows.filter((r) => r.skipped).length,
      pending: props.rows.filter((r) => !r.skipped && r.success !== true && r.success !== false).length,
    }));
    return () => {
      if (!props.rows.length) return null as unknown as VNode;
      const s = stat.value;
      const summary = h("div", { class: "ddl-summary" }, [
        h(ElTag, { size: "small", type: props.mode === "preview" ? "info" : "success" },
          () => (props.mode === "preview" ? "预览（未执行）" : "已执行")),
        h("span", `共 ${props.rows.length} 项`),
        h("span", { class: "ddl-stat ddl-ok" }, `成功 ${s.success}`),
        h("span", { class: "ddl-stat ddl-bad" }, `失败 ${s.failed}`),
        h("span", { class: "ddl-stat ddl-warn" }, `跳过 ${s.skipped}`),
        s.pending > 0 ? h("span", { class: "ddl-stat ddl-mute" }, `待执行 ${s.pending}`) : null,
      ]);
      const table = h(ElTable, { data: props.rows, border: true, size: "small", class: "ddl-result" }, {
        default: () => [
          h(ElTableColumn, { prop: "db", label: "分库", minWidth: 160 }),
          h(ElTableColumn, { prop: "table", label: "物理表", minWidth: 160 }),
          h(ElTableColumn, { label: "结果", width: 110 }, {
            default: ({ row }: { row: DdlStepResult }) => {
              if (row.skipped) return h(ElTag, { size: "small", type: "warning" }, () => "跳过");
              if (row.success === true) return h(ElTag, { size: "small", type: "success" }, () => "成功");
              if (row.success === false) return h(ElTag, { size: "small", type: "danger" }, () => "失败");
              return h(ElTag, { size: "small", type: "info" }, () => "待执行");
            },
          }),
          h(ElTableColumn, { prop: "message", label: "说明", minWidth: 160, showOverflowTooltip: true }),
          h(ElTableColumn, { prop: "sql", label: "SQL", minWidth: 260, showOverflowTooltip: true }),
        ],
      });
      return h("div", [summary, table]);
    };
  },
});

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

onMounted(loadAll);

// ==================== 概览下钻明细 ====================
const detailVisible = ref(false);
const detailTitle = ref("");
const detailItems = ref<string[]>([]);

/** 点击概览「生效」卡片查看明细；无生效数据时不弹窗 */
function openOverviewDetail(kind: "fed" | "rule") {
  const items = kind === "fed"
    ? overview.value?.activeFederationSchemas ?? []
    : overview.value?.activeRuleTables ?? [];
  if (!items.length) return;
  detailTitle.value = kind === "fed" ? "生效联邦成员 Schema" : "生效分片逻辑表";
  detailItems.value = items;
  detailVisible.value = true;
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
    ElMessage.error(`保存失败：${errMsg(e)}`);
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
    ElMessage.error(`启停失败：${errMsg(e)}`);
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
    ElMessage.error(`启停失败：${errMsg(e)}`);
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
const routePreviewResult = ref<RoutePreviewResult | null>(null);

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
  routePreviewResult.value = null;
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

/** 按当前规则草稿预览路由（不执行 SQL） */
async function doRoutePreview() {
  if (!routePreviewValue.value.trim()) {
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
    routePreviewResult.value = await routePreview({
      rule: {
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
      },
      value: routePreviewValue.value.trim(),
    });
  } catch (e) {
    routePreviewResult.value = null;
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
    await saveShardingRule({
      ...ruleForm,
      shardCount: ruleForm.algorithm === "MOD" ? ruleShardCount.value : undefined,
      timeUnit: ruleForm.algorithm === "INTERVAL" ? ruleForm.timeUnit : undefined,
      timeLower: ruleForm.algorithm === "INTERVAL" ? ruleTimeLower.value || null : undefined,
      timeUpper: ruleForm.algorithm === "INTERVAL" ? ruleTimeUpper.value || null : undefined,
      enabled: ruleEnabled.value ? 1 : 0,
      dbMemberList: dbs.map((m) => ({
        name: m.name.trim(),
        url: m.url?.trim() || null,
        username: m.username || null,
        password: m.password || null,
        driverClassName: m.driverClassName || null,
      })),
    });
    ElMessage.success("分片规则已保存并即时生效");
    ruleDialogVisible.value = false;
    await loadAll();
  } catch (e) {
    ElMessage.error(`保存失败：${errMsg(e)}`);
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
    calciteResult.value = await queryFederation(calciteSql.value.trim());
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
    shardingResult.value = await querySharding(shardingSql.value.trim());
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
    // 新物理表必须 refresh 重新 convert 才会纳入路由
    try {
      await refreshSharding();
    } catch {
      /* 刷新失败不掩盖补建结果 */
    }
    await Promise.all([loadPhysicalTables(), loadAll()]);
  } catch (e) {
    ElMessage.error(`补建失败：${errMsg(e)}`);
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
</style>
