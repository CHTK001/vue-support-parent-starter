
<template>
  <div class="dbm data-workspace data-console" :class="{ 'is-embedded': embedded, 'dbm--fullscreen': isFullscreen }">
    <!-- Winc 工作台外壳：顶栏（JD 徽标 / 标题 / 连接状态 / 窗口动作）+ 连接树侧栏 + 编辑器动作工具条 + 页签编辑区 + 大纲 + Winc 状态栏 -->
    <DsWincWorkbench
      v-model:orientation="layoutOrientation"
      v-model:show-sidebar="showSidebar"
      class="dbm-winc"
      title="数据库管理"
      icon="Coin"
      badge="JD"
      :status-text="wincStatusText"
      :status-tone="wincStatusTone"
      :meta="currentDatasourceName"
      :show-tabs="false"
      :sidebar-title="currentDatasourceName"
      sidebar-icon="Coin"
      :sidebar-width="300"
      :sidebar-min="240"
      :sidebar-max="560"
      storage-key="dbm.explorer.width.v1"
      panel-title="大纲"
      :loading="null"
      language="SQL"
      :workspace="currentDatasourceName"
      :breadcrumb="dbmBreadcrumb"
      :status-items="dbmStatusItems"
      :popout-query="{ datasourceId: currentDatasourceId }"
      :feature-panel="wincF"
    >
      <!-- 侧栏头业务动作（折叠开关由 DsWincWorkbench 自带；原 .dbm-explorer-head 的标题改由 explorer-head 承载） -->
      <template #explorer-actions>
        <ReButton layout="square" size="small" icon="Plus" tip="新建查询" aria-label="新建查询" @click="openNewQuery" />
        <ReButton layout="square" size="small" icon="Refresh" tip="刷新连接树" aria-label="刷新连接树" @click="refreshTree" />
      </template>

      <template #sidebar>
      <!-- 左侧连接树 -->
      <!-- v-show 而非 v-if：保留树的展开状态与滚动位置，切回来不用重新点开 -->
      <div class="dbm-sidebar" @contextmenu.prevent="onSidebarContextMenu">
        <!-- 树头部：搜索 + 计数。层级 / 右键菜单 / 懒加载都沿用原实现，
             搜索只做过滤与自动展开，清空后回到原来的展开状态。 -->
        <div class="dbm-tree-head">
          <div class="dbm-tree-search" :class="{ 'is-active': !!treeQuery }">
            <ReIcon name="Search" :size="13" class="dbm-tree-search__icon" />
            <input
              ref="treeSearchRef"
              v-model="treeQuery"
              class="dbm-tree-search__input"
              type="text"
              placeholder="搜索库 / 表 / 视图 / 字段"
              aria-label="搜索库 / 表 / 视图 / 字段"
              data-testid="dbm-tree-search"
            />
            <button
              v-if="treeQuery"
              type="button"
              class="dbm-tree-search__clear"
              title="清空搜索"
              aria-label="清空搜索"
              @click="treeQuery = ''"
            >
              <ReIcon name="Close" :size="12" />
            </button>
          </div>
          <div class="dbm-tree-empty-filter" role="group" aria-label="按空表筛选">
            <button type="button" :class="{ 'is-active': treeEmptyFilter === 'all' }" @click="treeEmptyFilter = 'all'">全部</button>
            <button type="button" :class="{ 'is-active': treeEmptyFilter === 'empty' }" @click="treeEmptyFilter = 'empty'">仅空表</button>
            <button type="button" :class="{ 'is-active': treeEmptyFilter === 'nonempty' }" @click="treeEmptyFilter = 'nonempty'">仅非空</button>
          </div>
        </div>
        <!-- 数据源清单（台账）失败只降级成提示条：默认主数据源走宿主 DataSource Bean，
             不依赖 /ms/datasource/list，树与表照常加载，这里给一个重试入口把清单补回来。 -->
        <div v-if="datasourceListError" class="dbm-ds-warn" role="status" data-testid="dbm-ds-warn">
          <ReIcon name="WarningFilled" :size="13" class="dbm-ds-warn__icon" />
          <span class="dbm-ds-warn__text" :title="datasourceListError">{{ datasourceListError }}，仅显示默认主数据源</span>
          <button
            type="button"
            class="dbm-ds-warn__retry"
            :disabled="loadingDatasources"
            @click="loadDatasources"
          >重试</button>
        </div>
        <div class="dbm-tree" @contextmenu.prevent="onSidebarContextMenu">
          <!-- 数据源根节点 -->
          <div
            class="dbm-tree-node dbm-tree-root"
            @click="toggleNode('root')"
            @contextmenu.prevent="onRootContextMenu($event)"
          >
            <ReIcon :name="expandedNodes.has('root') ? 'ArrowDown' : 'ArrowRight'" :size="12" class="dbm-arrow" />
            <ReIcon name="Connection" :size="15" class="dbm-tree-icon dbm-root-icon" />
            <span class="dbm-tree-label">{{ currentDatasourceName }}</span>
            <span v-if="databases.length" class="dbm-tree-count">{{ databases.length }}</span>
          </div>

          <template v-if="expandedNodes.has('root')">
            <template v-for="db in databases" :key="db">
            <div v-if="treeDbVisible(db)" class="dbm-db-wrap">
              <!-- 库节点 -->
              <div
                class="dbm-tree-node dbm-db-node"
                :class="{ active: activeDatabase === db && !activeTable }"
                @click="toggleNode('db:' + db)"
                @contextmenu.prevent="onDatabaseContextMenu($event, db)"
              >
                <ReIcon :name="treeOpen('db:' + db) ? 'ArrowDown' : 'ArrowRight'" :size="12" class="dbm-arrow" />
                <ReIcon name="Coin" :size="15" class="dbm-tree-icon dbm-db-icon" />
                <span class="dbm-tree-label">{{ dbLabel(db) }}</span>
                <span v-if="tablesByDb[db]" class="dbm-tree-count">{{ tablesOf(db).length + viewsOf(db).length }}</span>
              </div>

              <!-- 表 / 视图（挂在本库之下，Navicat 式平铺：分组计数头「表（N）」第九批按需移除，
                   表用 Grid 图标、视图用 View 图标即可区分） -->
              <div v-if="treeOpen('db:' + db)" class="dbm-tree-children">
                <!-- 懒加载占位：展开库要等一次网络往返，没有这行时子树是空的，
                     和「这个库确实没表」长得一模一样 -->
                <div v-if="tablesLoading[db]" class="dbm-tree-loading">
                  <span class="dbm-spinner" />
                  <span>加载表…</span>
                </div>
                <template v-for="table in treeTables(db)" :key="db + '.T.' + table.name">
                  <div
                    class="dbm-tree-node dbm-table-node"
                    :class="{ active: activeTable === table.name && activeDatabase === db }"
                    @click="selectTable(table.name, db)"
                    @contextmenu.prevent="onTableContextMenu($event, table.name, db)"
                  >
                    <ReIcon
                      :name="tableOpen(db, table.name) ? 'ArrowDown' : 'ArrowRight'"
                      :size="12"
                      class="dbm-arrow"
                      @click.stop="toggleTable(table.name, db)"
                    />
                    <ReIcon name="Grid" :size="14" class="dbm-tree-icon dbm-table-icon" />
                    <span class="dbm-tree-label" :title="table.remark || table.name">{{ table.name }}</span>
                    <span
                      v-if="tableRowCounts[db + '.' + table.name] !== undefined"
                      class="dbm-tree-count dbm-table-row-count"
                      :class="{ 'is-empty': tableRowCounts[db + '.' + table.name] === 0 }"
                      :title="tableRowCounts[db + '.' + table.name] === 0 ? '0 行（空表）' : `约 ${tableRowCounts[db + '.' + table.name]} 行`"
                    >{{ tableRowCounts[db + '.' + table.name] === 0 ? "0 行" : tableRowCounts[db + '.' + table.name] }}</span>
                    <span v-if="table.remark" class="dbm-tree-remark">{{ table.remark }}</span>
                  </div>
                  <div v-if="tableOpen(db, table.name)" class="dbm-tree-children">
                    <div v-if="columnLoading[db + '.' + table.name]" class="dbm-tree-loading dbm-tree-loading--nested">
                      <span class="dbm-spinner" />
                      <span>加载字段…</span>
                    </div>
                    <div v-for="col in columnsOf(db, table.name)" :key="col.name" class="dbm-tree-node dbm-column-node">
                      <ReIcon
                        :name="col.isPrimaryKey ? 'Key' : 'Document'"
                        :size="13"
                        class="dbm-tree-icon"
                        :class="col.isPrimaryKey ? 'dbm-pk-icon' : 'dbm-col-icon'"
                      />
                      <span class="dbm-tree-label" :title="col.remark || col.name">{{ col.name }}</span>
                      <span class="dbm-tree-type">{{ col.type }}</span>
                      <!-- 字段备注就地编辑：popover 锚在这一行，点哪列在哪列旁边改。
                           以前用 ElMessageBox.prompt —— 整页压暗、视线要从树挪到屏幕中央，
                           改完再挪回来，纯属打断。
                           trigger 必须关掉：用 click 时「我们的 @click 打开」和
                           「popover 自己的 click 切换」会各跑一次，点了立刻又收起，
                           看起来就是闪一下。element-plus 2.14 已移除 trigger="manual"，
                           故用 :trigger="[]"（数组不含任何触发类型，等价于完全不触发）。
                           开关只由 toggleRemarkEditor 负责，
                           关闭走 取消/保存 或点别处（见 onDocumentClickCloseRemark）。 -->
                      <el-popover
                        :visible="remarkEditor.visible && remarkEditor.key === remarkKey(db, table.name, col.name)"
                        placement="right"
                        :width="288"
                        :trigger="[]"
                        popper-class="dbm-remark-popper"
                        @update:visible="(v: boolean) => onRemarkVisible(db, table.name, col.name, v)"
                      >
                        <template #reference>
                          <button
                            type="button"
                            class="dbm-col-remark-btn"
                            :title="col.remark ? `编辑备注（当前：${col.remark}）` : '编辑备注'"
                            :aria-label="`编辑 ${col.name} 的备注`"
                            @click.stop="toggleRemarkEditor(db, table.name, col.name, col.remark || '')"
                          >
                            <ReIcon name="EditPen" :size="12" />
                          </button>
                        </template>
                        <div class="dbm-remark-pop" @click.stop>
                          <div class="dbm-remark-pop__title">{{ table.name }}.{{ col.name }}</div>
                          <el-input
                            v-model="remarkEditor.text"
                            size="small"
                            type="textarea"
                            :rows="3"
                            placeholder="输入字段备注（JDBC 直接改列注释）"
                            @keyup.ctrl.enter="saveRemarkEditor"
                          />
                          <div class="dbm-remark-pop__actions">
                            <ReButton size="small" @click="closeRemarkEditor">取消</ReButton>
                            <ReButton size="small" type="primary" :loading="remarkEditor.saving" @click="saveRemarkEditor">保存</ReButton>
                          </div>
                        </div>
                      </el-popover>
                    </div>
                  </div>
                </template>

                <!-- 对象分类节点（存储过程 / 函数 / 触发器 / 事件，Navicat 式分组）。
                     分类与表同级：这里**不能**带 dbm-tree-children（那个类会加
                     一层 14px 缩进，看起来就成了「最后一个表的子集」）。
                     首个分类带 is-first，与上面表清单之间画一条分隔线。 -->
                <template v-for="(cat, catIndex) in DB_OBJECT_CATEGORIES" :key="'cat:' + db + '.' + cat.value">
                  <div
                    class="dbm-tree-node dbm-object-category-node"
                    :class="{
                      active: expandedObjects.has('obj:' + db + ':' + cat.value),
                      'is-first': catIndex === 0,
                    }"
                    @click="toggleObjectNode(db, cat.value)"
                  >
                    <ReIcon
                      :name="objectNodeExpanded(db, cat.value) ? 'ArrowDown' : 'ArrowRight'"
                      :size="12"
                      class="dbm-arrow"
                    />
                    <ReIcon :name="cat.icon" :size="14" class="dbm-tree-icon dbm-col-icon" />
                    <span class="dbm-tree-label">{{ cat.label }}</span>
                    <span class="dbm-tree-remark">{{ objectCountOf(db, cat.value) }}</span>
                    <ReIcon
                      name="Plus"
                      :size="12"
                      class="dbm-tree-add"
                      title="新建"
                      @click.stop="openObjectDefinition(cat.value, '', db)"
                    />
                  </div>
                  <div v-if="objectNodeExpanded(db, cat.value)" class="dbm-tree-children">
                    <div v-if="objectListLoading['obj:' + db + ':' + cat.value]" class="dbm-tree-loading dbm-tree-loading--nested">
                      <span class="dbm-spinner" />
                      <span>加载{{ cat.label }}…</span>
                    </div>
                    <div v-else-if="objectErrorOf(db, cat.value)" class="dbm-tree-hint">
                      {{ objectErrorOf(db, cat.value) }}
                    </div>
                    <ReEmpty v-else-if="!treeObjectsOf(db, cat.value).length" :description="treeQuery ? '无匹配对象' : '无对象'" :image-size="24" />
                    <div
                      v-for="obj in treeObjectsOf(db, cat.value)"
                      :key="'obj:' + db + ':' + cat.value + ':' + obj.name"
                      class="dbm-tree-node dbm-table-node"
                      @click="openObjectDefinition(cat.value, obj.name, db)"
                    >
                      <span class="dbm-arrow" />
                      <ReIcon :name="cat.icon" :size="13" class="dbm-tree-icon dbm-col-icon" />
                      <span class="dbm-tree-label" :title="obj.definer ? `DEFINER=${obj.definer}` : obj.name">{{ obj.name }}</span>
                      <span v-if="cat.value === 'trigger'" class="dbm-tree-remark">
                        {{ obj.timing }}·{{ obj.event }}
                      </span>
                      <span v-else-if="cat.value === 'event' && obj.status" class="dbm-tree-remark">
                        {{ obj.status }}
                      </span>
                    </div>
                  </div>
                </template>

                <template v-for="view in treeViews(db)" :key="db + '.V.' + view.name">
                  <div
                    class="dbm-tree-node dbm-table-node"
                    :class="{ active: activeTable === view.name && activeDatabase === db }"
                    @click="selectTable(view.name, db)"
                    @contextmenu.prevent="onTableContextMenu($event, view.name, db, true)"
                  >
                    <ReIcon
                      :name="tableOpen(db, view.name) ? 'ArrowDown' : 'ArrowRight'"
                      :size="12"
                      class="dbm-arrow"
                      @click.stop="toggleTable(view.name, db)"
                    />
                    <ReIcon name="View" :size="14" class="dbm-tree-icon dbm-view-icon" />
                    <span class="dbm-tree-label" :title="view.remark || view.name">{{ view.name }}</span>
                    <span v-if="view.remark" class="dbm-tree-remark">{{ view.remark }}</span>
                  </div>
                  <div v-if="tableOpen(db, view.name)" class="dbm-tree-children">
                    <div v-for="col in columnsOf(db, view.name)" :key="col.name" class="dbm-tree-node dbm-column-node">
                      <ReIcon name="Document" :size="13" class="dbm-tree-icon dbm-col-icon" />
                      <span class="dbm-tree-label" :title="col.remark || col.name">{{ col.name }}</span>
                      <span class="dbm-tree-type">{{ col.type }}</span>
                    </div>
                  </div>
                </template>
              </div>
            </div>
            </template>
          </template>
        </div>
      </div>
      </template>

      <!-- 数据库工作区：原 dbm-toolbar 降为编辑器动作工具条（表名/查找/过滤/新增/导出/分页/数据源切换），其下为页签编辑器 -->
      <div class="dbm-main">
  <!-- 顶部工具栏
       页面级动作只留数据源切换与一个刷新：新建查询 / 新建库表 / 导入数据已下沉到右键菜单
       （表 / 库 / 空白 三套），与 Navicat 的操作面一致。
       表页签激活时把表名 / 模式 / 动作 / 分页全部挂到 hero：
       左侧吃下表名 + 字段-注释-类型 + 数据模式 + 新增/导出/刷新/清空，
       右侧在刷新树之后跟上分页条 —— 网格上方不再单独占行，数据区多出一整行。 -->
  <div class="dbm-toolbar re-surface re-surface--dense">
    <!-- IDE 活动图标行：位置对齐 VSCode「活动栏置顶」的截图。
         每个图标都绑定既有动作，不新增业务能力。 -->
    <div v-if="wincF.isOn('ide-actions')" class="dbm-ide-actions" role="toolbar" aria-label="控制台快捷入口">
      <ReButton
        layout="square"
        size="small"
        icon="Coin"
        tip="资源管理器"
        aria-label="资源管理器"
        :type="showSidebar ? 'primary' : ''"
        data-testid="dbm-ide-explorer"
        @click="showSidebar = !showSidebar"
      />
      <ReButton
        layout="square"
        size="small"
        icon="Search"
        tip="搜索表 / 视图 / 字段"
        aria-label="搜索表 / 视图 / 字段"
        data-testid="dbm-ide-search"
        @click="focusTreeSearch"
      />
      <ReButton
        layout="square"
        size="small"
        icon="EditPen"
        tip="新建查询"
        aria-label="新建查询"
        data-testid="dbm-ide-new-query"
        @click="openNewQuery"
      />
      <ReButton
        layout="square"
        size="small"
        icon="Refresh"
        tip="刷新连接树"
        aria-label="刷新连接树"
        data-testid="dbm-ide-refresh"
        @click="refreshTree"
      />
      <span class="dbm-ide-actions__spacer" />
      <ReButton
        layout="square"
        size="small"
        icon="Setting"
        tip="列显示设置"
        aria-label="列显示设置"
        data-testid="dbm-ide-columns"
        @click="openColumnViewDialog"
      />
    </div>
    <!-- 表数据视图的名字 / 模式 / 动作已上迁到这里：网格上方不再单独占一整行工具条，
          数据区因此多出一整行。标记 dbm-table-toolbar 锚类是为了让验收套件
          （.dbm-table-toolbar 下的按钮选择器）继续命中这簇控件；分页器在
          右侧簇的 .dbm-pager-bar 里，套件按其自身作用域选择，不走本锚类。 -->
    <template v-if="activeTabObj && activeTabObj.type === 'table'">
      <div v-if="wincF.isOn('table-hero')" class="dbm-toolbar-left dbm-table-toolbar">
        <span class="dbm-crumbs" data-testid="dbm-crumbs">
          <span class="dbm-crumb">{{ currentDatasourceName }}</span>
          <span class="dbm-crumb-sep" aria-hidden="true">›</span>
          <span class="dbm-table-name dbm-crumb dbm-crumb--current">{{ qualified(activeTabObj) }}</span>
        </span>
        <ReButton v-if="wincF.isOn('btn-find')"
          layout="square"
          icon="ZoomIn"
          tip="在当前页查找（Ctrl+F）"
          data-testid="dbm-find-open"
          @click="openFind"
        />
        <!-- 过滤入口：WHERE / 全表搜索 / 高级筛选整体收进抽屉（原网格上方的过滤横条已移除，
             数据区因此多出一整行）。过滤是否生效改由这枚按钮表达 —— 激活态描边 +
             条件计数徽标，数据被筛过这件事仍摆在明面上。 -->
        <button v-if="wincF.isOn('btn-filter')"
          type="button"
          class="dbm-filter-trigger"
          :class="{ 'is-active': filterActive }"
          data-testid="dbm-filter-open"
          @click="openFilterDrawer"
        >
          <ReIcon name="Filter" :size="13" />
          <span>过滤</span>
          <span v-if="filterActive" class="dbm-filter-trigger__count" data-testid="dbm-filter-count">{{ filterConditionCount }}</span>
        </button>
        <!-- 显示模式不再在顶栏占一排胶囊：表头 / 行显示开关都收进「表头右键」菜单
             （同一份状态源，不是两份实现）。
             顶栏只留表名与动作，数据区多出一整行高度。 -->
        <span class="dbm-spacer" />
        <ReButton v-if="!isCurrentFileTable" layout="square" type="primary" icon="Plus" tip="新增行" @click="openAddRowDialog" />
        <ReButton v-if="wincF.isOn('btn-export')"
          layout="square"
          icon="Download"
          :tip="isCurrentFileTable ? '导出只读 CSV' : '导出数据'"
          @click="openExportDialog(activeTabObj.tableName, activeTabObj.database)"
        />
        <ReButton layout="square" icon="Refresh" tip="刷新数据" @click="refreshTableData" />
        <ReButton
          v-if="!isCurrentFileTable && wincF.isOn('btn-truncate')"
          layout="square"
          type="danger"
          plain
          icon="Delete"
          tip="清空表"
          @click="confirmTruncate(activeTabObj.tableName, activeTabObj.database)"
        />
        <!-- 全空列折叠提示与行选择操作：原挂在网格上方的过滤条尾部，
             过滤条移除后上收到顶栏（语义不变：徽标可点开列显示设置恢复）。 -->
        <span
          v-if="autoHiddenColumns.length"
          class="dbm-filter-badge dbm-autohide-badge"
          :title="`已自动折叠全空列：${autoHiddenColumns.join('、')}（点击恢复）`"
          @click="openColumnViewDialog"
        >空列折叠 {{ autoHiddenColumns.length }}</span>
        <span v-if="selection.length" class="dbm-sel-count">已选 {{ selection.length }} 行</span>
        <ReButton
          v-if="selection.length && !isCurrentFileTable"
          layout="square"
          type="danger"
          plain
          icon="Delete"
          :tip="`删除选中的 ${selection.length} 行`"
          @click="deleteSelectedRows"
        />
      </div>
    </template>
    <template v-else>
      <div class="dbm-toolbar-left">
        <span class="dbm-toolbar-hint">右键表 / 库 / 空白处可执行新建、导入导出等操作</span>
      </div>
    </template>
    <div class="dbm-toolbar-right">
      <!-- 刷新连接树必须保持 DOM 第一位：套件用 .dbm-toolbar-right .rs-btn :first 命中它 -->
      <ReButton layout="square" icon="Refresh" tip="刷新连接树" data-testid="dsm-btn-refresh" @click="refreshTree" />
      <ReButton v-if="wincF.isOn('btn-credential')"
        layout="square"
        :icon="dbCredentials ? 'FilterFilled' : 'Filter'"
        :tip="dbCredentials ? `按 Bean ${dbBeanId} / 账号 ${dbCredentials.username || '默认账号'} 筛选可见库` : '按数据源 Bean 与数据库账号筛选可见库'"
        data-testid="dbm-credential-filter"
        @click="openCredentialFilter"
      />
      <!-- 隐藏 / 显示左侧连接树：300px 的树在宽表下吃掉近三分之一横向空间，
           列一多就只能横向滚。开关状态与表头/行显示同级，落在 dbm-view-pref 里，
           F5 后保持。放在刷新之后而不是之前 —— 上面的 .rs-btn :first 契约不能破。 -->
      <ReButton
        layout="square"
        :icon="showSidebar ? 'Fold' : 'Expand'"
        :tip="showSidebar ? '隐藏左侧树' : '显示左侧树'"
        data-testid="dbm-toggle-sidebar"
        @click="showSidebar = !showSidebar"
      />
      <ReButton v-if="wincF.isOn('btn-layout')"
        layout="square"
        :icon="layoutOrientation === 'horizontal' ? 'Sort' : 'Operation'"
        :tip="layoutOrientation === 'horizontal' ? '切换为上下分屏' : '切换为左右分栏'"
        aria-label="切换左右或上下排布"
        data-testid="dbm-layout-toggle"
        @click="toggleLayoutOrientation"
      />
      <!-- 单元格编辑撤销 / 重做：只对当前页签生效（切页签即清栈）。
           键盘 Ctrl+Z / Ctrl+Y 走同一个入口，按钮是为了可发现。 -->
      <span v-if="activeTabObj && activeTabObj.type === 'table' && !isCurrentFileTable && wincF.isOn('btn-undo-redo')" class="dbm-toolbar-sep" />
      <template v-if="activeTabObj && activeTabObj.type === 'table' && !isCurrentFileTable && wincF.isOn('btn-undo-redo')">
        <ReButton
          layout="square"
          icon="RefreshLeft"
          tip="撤销上一次单元格编辑（Ctrl+Z）"
          :disabled="!canUndoCell"
          data-testid="dbm-undo"
          @click="undoCellEdit"
        />
        <ReButton
          layout="square"
          icon="RefreshRight"
          tip="重做（Ctrl+Y / Ctrl+Shift+Z）"
          :disabled="!canRedoCell"
          data-testid="dbm-redo"
          @click="redoCellEdit"
        />
      </template>
      <!-- 表视图设置簇：与 .dbm-table-view 同一 v-if 条件，表页签激活才出现。
           表名/模式/动作那簇已上迁到左侧（.dbm-table-toolbar 锚类），
           翻页器也跟上来 —— 网格上方不再留任何工具条。
           每页条数不在这里选：它是分页模式的一部分，收在「分页模式」面板里，
           同一件事只有一个入口，不会出现「翻页器改成 50、面板里还写着 20」。 -->
      <template v-if="activeTabObj && activeTabObj.type === 'table'">
        <div v-if="wincF.isOn('pager')" class="dbm-pager-bar">
          <RePagination
            v-if="showTotal"
            v-model:current-page="tableData.page"
            :total="tableData.total"
            :page-size="tableData.pageSize"
            pagination-layout="total, prev, pager, next"
            @current-change="onPageChange"
          />
          <span v-else class="dbm-simple-pager">
            <ReButton
              layout="square"
              icon="ArrowLeft"
              tip="上一页"
              :disabled="tableData.page <= 1"
              @click="onPageChange(tableData.page - 1)"
            />
            <span class="dbm-hint">第 {{ tableData.page }} 页（未统计总数）</span>
            <ReButton
              layout="square"
              icon="ArrowRight"
              tip="下一页"
              :disabled="!tableHasNext"
              @click="onPageChange(tableData.page + 1)"
            />
          </span>
          <!-- 持久统计：当前页行数 + 本次加载耗时。行数按「后端实际返回」算，
               不按 pageSize 猜 —— 末页 / 过滤后行数本来就少于页容量。 -->
          <span class="dbm-pager-stat" data-testid="dbm-pager-stat">
            {{ tableData.rows.length }} 行 · {{ tableLoadElapsedMs }} ms
          </span>
        </div>
      </template>
      <!-- 表视图设置簇：与 .dbm-table-view 同一 v-if 条件，表页签激活才出现 -->
      <template v-if="activeTabObj && activeTabObj.type === 'table' && wincF.isOn('btn-table-view')">
        <!-- 分页模式：把「统计总数」「每页条数」收进一个面板，而不是在顶栏摆一排开关。
             注意这不是「启用分页」的开关 —— 分页始终存在，能切的只有「怎么翻」：
             统计总数（COUNT，换来总页数）与每页条数。 -->
        <el-popover
          v-model:visible="pagerPanelVisible"
          placement="bottom-end"
          :width="272"
          trigger="click"
          popper-class="dbm-pager-popper"
        >
          <template #reference>
            <ReButton
              layout="square"
              icon="Sort"
              :tip="`分页模式：${showTotal ? '统计总数' : '逐页翻（不统计总数）'} · 每页 ${tableData.pageSize} 条`"
              data-testid="dbm-pager-mode"
            />
          </template>
          <div class="dbm-pager-config">
            <div class="dbm-pager-config__title">分页模式</div>
            <div class="dbm-pager-config__row">
              <span class="dbm-pager-config__label">统计总数</span>
              <ReRadioGroup v-model="showTotalValue" :capsule="false" size="small" aria-label="统计总数">
                <ReRadioButton value="yes">是</ReRadioButton>
                <ReRadioButton value="no">否</ReRadioButton>
              </ReRadioGroup>
            </div>
            <p class="dbm-pager-config__hint">
              选「否」跳过 COUNT(*)，只保留上一页 / 下一页：大表翻页更快，代价是看不到总页数。
            </p>
            <div class="dbm-pager-config__row">
              <span class="dbm-pager-config__label">每页条数</span>
              <ReSelect :model-value="tableData.pageSize" style="width: 108px" @change="onPageSizeChange">
                <ReOption v-for="s in PAGER_SIZES" :key="s" :label="`${s} 条`" :value="s" />
              </ReSelect>
            </div>
          </div>
        </el-popover>
        <ReButton layout="square" icon="Operation" tip="列显示设置（显示 / 固定列）" @click="openColumnViewDialog" />
        <ReButton layout="square" icon="SetUp" tip="恢复默认设置（视图偏好与各表筛选条件）" @click="resetViewSettings" />
      </template>
      <!-- 数据源选择已删除：独立路由 /db-manager 由外层数据源中心带 datasourceId 进入，
           页内再放一个下拉会和外层左栏的选择打架（两个可改同一个值）。
           这里只读展示当前浏览的数据源，切换请回到外层列表。 -->
      <!-- 未提交事务的常驻收尾入口。
           事务不挂在页签上（它绑数据源 + 库），但提交/回滚原来只长在查询视图的工具条里：
           用户切到表页签、或把查询页签关掉，那个事务就变成「后端还开着、界面上点不到」。
           这里把状态与两个收尾动作提到顶栏，任何页签下都能看到并处理。
           查询视图里那套按钮保留 —— 那里的上下文最直接，不该为了统一把它拆掉。 -->
      <span v-if="txId" class="dbm-tx-chip" data-testid="dbm-tx-chip">
        <ReIcon name="WarningFilled" :size="13" class="dbm-tx-chip__icon" />
        <span class="dbm-tx-chip__text">未提交事务 · {{ txDatabase || "默认库" }}</span>
        <ReButton layout="square" type="success" icon="Select" tip="提交事务" :disabled="txBusy || queryInFlight > 0" @click="commitTx" />
        <ReButton layout="square" type="danger" plain icon="CloseBold" tip="回滚事务" :disabled="txBusy || queryInFlight > 0" @click="rollbackTx" />
      </span>
      <!-- 数据源切换：切换后写回地址栏（加密），刷新不再需要重新点一次。
           内嵌模式下数据源由宿主持有，仍显示只读 chip；data-testid 沿用 dbm-ds-chip。 -->
      <ReSelect v-if="!embedded && wincF.isOn('btn-ds-select')"
        class="dbm-ds-select"
        data-testid="dbm-ds-chip"
        size="small"
        :model-value="String(currentDatasourceId ?? 0)"
        :placeholder="currentDatasourceName"
        :loading="loadingDatasources"
        :teleported="true"
        @update:model-value="onDatasourcePick"
      >
        <ReOption v-for="ds in datasourceOptions" :key="'dsc' + ds.value" :label="ds.label" :value="ds.value" />
      </ReSelect>
      <span v-else class="dbm-ds-chip" data-testid="dbm-ds-chip">
        <ReIcon name="Coin" :size="13" />
        {{ currentDatasourceName }}
      </span>
</div>
  </div>
    <!-- 右侧内容区 -->
    <div class="dbm-content" @contextmenu="onContentBlankContextMenu">
      <!-- 标签页（第九批：支持右键关闭当前/其他/全部） -->
      <div class="dbm-tabs" @contextmenu.prevent>
        <div
          v-for="tab in tabs"
          :key="tab.id"
          class="dbm-tab"
          :class="{ active: activeTab === tab.id }"
          @click="selectTab(tab.id)"
          @contextmenu.prevent="onTabContextMenu($event, tab.id)"
        >
          <ReIcon
            :name="tab.type === 'query' ? 'Edit' : tab.type === 'object'
              ? (DB_OBJECT_CATEGORIES.find(c => c.value === tab.objectCategory)?.icon ?? 'Document')
              : tab.type === 'users' ? 'User' : 'Grid'"
            size="12"
          />
          <span class="dbm-tab-title" :title="tab.title">{{ tab.title }}</span>
          <ReIcon name="Close" size="12" class="dbm-tab-close" @click.stop="closeTab(tab.id)" />
        </div>
        <!-- 页签条常驻 + 号：与 VSCode 的新建标签位置一致，动作复用「新建查询」 -->
        <ReButton
          layout="square"
          size="small"
          icon="Plus"
          tip="新建查询"
          aria-label="新建查询"
          class="dbm-tab-add"
          data-testid="dbm-tab-add"
          @click="openNewQuery"
        />
      </div>

      <!-- 表数据视图：表名/模式/动作/分页已全部上迁到顶部工具条（要求 1），
            过滤收进顶栏「过滤」按钮的抽屉；这里只剩可选的当前页查找条 + 表格本身。 -->
      <div v-if="activeTabObj && activeTabObj.type === 'table'" class="dbm-table-view">
        <!-- 过滤条已移除：WHERE / 全表搜索 / 高级筛选收进顶栏「过滤」按钮的数据过滤抽屉，
             网格上方只剩可选的当前页查找条，数据区多出一整行。 -->
        <!-- 当前页查找：只搜已加载的这一页，不改服务端过滤条件。
             Enter 下一个、Shift+Enter 上一个、Esc 关闭。 -->
        <ReSearch
          v-if="findOpen"
          class="dbm-find-bar"
          data-testid="dbm-find-bar"
          title="当前页查找"
          :show-search-btn="false"
          :show-reset-btn="false"
          padding="0"
          :bordered="false"
        >
          <template #default>
            <span class="dbm-find-input-wrap">
              <ReIcon name="ZoomIn" :size="13" class="dbm-find-icon" />
              <ReInput
                v-model="findQuery"
                data-testid="dbm-find-input"
                class="dbm-filter-input"
                placeholder="在当前页查找（Enter 下一个 / Esc 关闭）"
                aria-label="在当前页查找"
                clearable
                @keyup.enter="onFindEnter"
                @keyup.esc="closeFind"
              />
            </span>
          </template>
          <template #actions>
            <span class="dbm-find-count" data-testid="dbm-find-count" aria-live="polite">
              {{ findMatches.length ? `${findCursor + 1}/${findMatches.length}` : "0/0" }}
            </span>
            <ReButton layout="square" icon="ArrowUp" tip="上一个（Shift+Enter）" aria-label="查找上一个" @click="stepFind(-1)" />
            <ReButton layout="square" icon="ArrowDown" tip="下一个（Enter）" aria-label="查找下一个" @click="stepFind(1)" />
            <ReButton layout="square" icon="Close" tip="关闭（Esc）" aria-label="关闭当前页查找" @click="closeFind" />
          </template>
        </ReSearch>
        <!-- 行/单元格操作走右键菜单（无操作列）；列可拖拽调序 —— ReTable 默认关闭，控制台这里开 -->
        <!-- 表头右键用 ReTable 的 @header-contextmenu 事件（不是原生 @contextmenu）：
             它把「右键的是哪一列」一起给出来，「设置列宽…」「调整列宽以适应内容」
             都需要知道目标列；而且两套引擎（vxe / element）都会走到同一个事件上。
             ReTable 自己不 preventDefault，浏览器默认菜单要在这里拦。
             单元格区域不受影响 —— ReTable 自己的 .re-ctx-menu 照旧走 context-menu-select。 -->
        <!-- 高度：不开查找时吃满视图；开查找时让出查找条（32px 高 + 4px 下边距 + 10px gap = 46px）。
             过滤条已移除进抽屉，网格上方只剩这一条可选的查找栏。 -->
        <ReTable
          ref="dataGridRef"
          :data="tableData.rows"
          :columns="tableColumns"
          :row-key="gridRowKey"
          :loading="tableLoading"
          :pagination="false"
          :border="true"
          column-draggable
          :table-id="tableGridId"
          :header-show-overflow-tooltip="true"
          show-selection
          show-index
          index-label="#"
          index-width="46"
          index-align="center"
          index-fixed="left"
          stripe
          size="mini"
          :height="findOpen ? 'calc(100% - 46px)' : '100%'"
          :context-menu="isCurrentFileTable ? undefined : gridMenuItems"
          area-select
          :area-clip="false"
          @header-contextmenu="onGridHeaderContextMenu"
          @selection-change="onSelectionChange"
          @sort-change="onSortChange"
          @context-menu-select="onGridMenuSelect"
        >
          <template v-for="col in tableData.columns" :key="'cell-' + col" #[`col-${col}`]="{ row, value }">
            <div v-if="editingCell && editingCell.row === row && editingCell.column === col" class="dbm-cell-edit" @click.stop>
              <!-- 日期 / 时间列：弹选择器、选完即存（autoCommit）。
                   以前这里一律是文本框，DATETIME / TIME 得手敲 "2026-10-26 12:00:00"，
                   格式敲错就直接写进库或报错。 -->
              <DbTemporalEditor
                v-if="temporalKindOf(col, editingCell.value)"
                :type="columnTypes.get(col)"
                :model-value="editingCell.value"
                size="small"
                autofocus
                auto-commit
                @update:model-value="setEditingCellValue"
                @commit="saveCell(row, col)"
                @cancel="cancelCell"
              />
              <div v-else class="dbm-cell-edit__row">
                <ReInput
                  :model-value="editingCell.value"
                  autofocus
                  focus-right
                  type="text"
                  @update:model-value="setEditingCellValue"
                  @keyup.enter="onCellEnter($event, row, col)"
                  @keyup.esc="cancelCell"
                  @blur="onEditBlur(row, col)"
                />
                <!-- 显式确认：✓ 保存 / × 取消。失焦与 Enter 已经能提交，
                     但「改完想确认」没有可见落点，用户只能凭手感赌 blur 会提交；
                     这两个按钮把保存 / 取消变成显式动作。
                     @mousedown.prevent 同 NULL 按钮：不让按下瞬间先触发 blur 提交。 -->
                <button
                  type="button"
                  class="dbm-cell-null-btn dbm-cell-save-btn"
                  title="保存（Enter）"
                  data-testid="dbm-cell-save"
                  @mousedown.prevent
                  @click.stop="saveCell(row, col)"
                >✓</button>
                <button
                  type="button"
                  class="dbm-cell-null-btn dbm-cell-cancel-btn"
                  title="取消（Esc）"
                  data-testid="dbm-cell-cancel"
                  @mousedown.prevent
                  @click.stop="cancelCell"
                >×</button>
                <!-- 显式写 NULL：清空输入框保存的是空串（所见即所得），
                     NULL 变成一个需要明确点一下的动作，不再靠「清空」去猜。
                     数字列没有空串语义，空就是 NULL，不需要这个按钮；
                     主键列通常 NOT NULL，给了按钮也是点了必报错，直接不渲染。
                     @mousedown.prevent 必须加：否则按下瞬间输入框先 blur 提交，
                     等 click 到达时编辑器已经关了。 -->
                <button
                  v-if="!isNumericCol(col) && !pkColumns.has(col)"
                  type="button"
                  class="dbm-cell-null-btn"
                  title="写入 NULL（清空输入框则保存为空字符串）"
                  data-testid="dbm-cell-null"
                  @mousedown.prevent
                  @click.stop="saveCellNull(row, col)"
                >NULL</button>
              </div>
            </div>
            <!-- 二进制 / 长文本：不进格内编辑，走 Blob Viewer -->
            <div
              v-else-if="isBinaryCol(col) || isLongTextCol(col)"
              class="dbm-cell-box"
            >
              <button
                type="button"
                class="dbm-cell-blob"
                :aria-label="`打开 ${col} 的内容查看器`"
                @click.stop="openBlobViewer(row, col, value)"
              >
                <ReIcon :name="blobIcon(col, value)" :size="12" />
                <span class="dbm-cell-blob-text">{{ blobSummary(col, value) }}</span>
              </button>
            </div>
            <div v-else class="dbm-cell-box">
              <span
                class="dbm-cell-value"
                :class="{
                  'dbm-cell-pk': pkColumns.has(col),
                  'dbm-cell-null': isNullCell(value),
                  'dbm-cell-empty': isEmptyStringCell(value),
                  'dbm-cell-hit': findHit?.row === row && findHit?.column === col,
                }"
                :title="cellTitles.get(col) || ''"
                @click="isCurrentFileTable ? undefined : startEditCell(row, col, value)"
              >{{ formatCellValue(value) }}</span>
              <span v-if="showRowComments && columnComment(col)" class="dbm-cell-comment">{{ columnComment(col) }}</span>
            </div>
          </template>
          <template v-for="col in tableData.columns" :key="'hdr-' + col" #[`header-${col}`]>
            <div class="dbm-header-main" :title="headerTip(col)">
              <span class="dbm-header-label">{{ headerLabel(col) }}</span>
              <!-- 排序指示常驻：未排序时不可见但**占位**，hover 才淡显 ——
                   否则「能不能排」得先点一下才知道（用户反馈：hover 表头看不到排序图标）。
                   用 opacity 而不是 v-if，是因为 v-if 会让图标在排序切换的瞬间
                   增删节点，列宽随之抖动；占位写法列宽恒定。 -->
              <span
                class="dbm-sort-icon"
                :class="{
                  'is-idle': sortState.prop !== col || !sortState.order,
                  'is-desc': sortState.prop === col && sortState.order === 'DESC',
                }"
                aria-hidden="true"
              >{{ sortState.prop === col && sortState.order === "DESC" ? "▼" : "▲" }}</span>
            </div>
            <!-- 注释 / 类型是补充行，不是字段名的替代：两个开关各自独立，可同时显示 -->
            <div v-if="showHeaderComments && columnComment(col)" class="dbm-header-sub">
              {{ columnComment(col) }}
            </div>
            <div v-if="showHeaderTypes && columnTypeLabel(col)" class="dbm-header-sub dbm-header-type">
              {{ columnTypeLabel(col) }}
            </div>
          </template>
        </ReTable>
      </div>
      <!-- 表设计视图
           表名 + 子页签 + 动作合成**一行**：此前是「工具条」与「动作条」两行，
           且两个「刷新」按钮指向同一个动作。主内容区因此少掉约 36px。 -->
      <div v-if="activeTabObj && activeTabObj.type === 'design'" class="dbm-design-view">
        <div v-if="isCurrentFileTable" class="dbm-col-hint">表格文件数据源仅支持只读浏览：表结构由文件表头决定，不支持设计与 DDL。请关闭此页签。</div>
        <div class="dbm-design-toolbar">
          <span class="dbm-table-name">{{ qualified(activeTabObj) }}</span>
          <div class="dbm-subtabs">
            <span class="dbm-subtab" :class="{ active: designSubTab === 'columns' }" @click="designSubTab = 'columns'">表结构</span>
            <span class="dbm-subtab" :class="{ active: designSubTab === 'indexes' }" @click="openIndexes">索引</span>
            <span class="dbm-subtab" :class="{ active: designSubTab === 'foreignKeys' }" @click="openForeignKeys">外键</span>
            <span class="dbm-subtab" :class="{ active: designSubTab === 'versions' }" @click="designSubTab = 'versions'">版本</span>
          </div>
          <div class="dbm-col-actions">
            <template v-if="designSubTab === 'columns'">
              <ReButton layout="square" type="primary" icon="Plus" tip="新增列" @click="openColumnDialog('add')" />
              <ReButton
                layout="square"
                type="primary"
                plain
                icon="Check"
                :tip="designDirtyCount > 0 ? `保存 ${designDirtyCount} 处改动` : '保存（无改动）'"
                :disabled="designDirtyCount === 0"
                @click="saveDesignAll"
              />
              <ReButton layout="square" icon="Setting" tip="表属性" @click="openTableOptionsDialog" />
              <ReButton layout="square" icon="Key" tip="设置主键" @click="openPkDialog" />
            </template>
            <template v-else-if="designSubTab === 'indexes'">
              <ReButton layout="square" type="primary" icon="Plus" tip="新建索引" @click="openIndexDialog" />
            </template>
            <template v-else-if="designSubTab === 'versions'">
              <ReButton layout="square" type="primary" icon="Plus" tip="拍快照" @click="openDbSchemaVersion" />
            </template>
            <template v-else>
              <ReButton layout="square" type="primary" icon="Plus" tip="新增外键" @click="openAddForeignKey" />
            </template>
            <ReButton layout="square" icon="Refresh" tip="刷新" @click="reloadDesignArea" />
          </div>
        </div>

        <template v-if="designSubTab === 'columns'">
          <div class="dbm-col-hint">单元格可直接编辑，改动行高亮，保存后生效</div>
          <!-- 表结构网格：与「新建表（设计表）」共用同一个 DesignColumnGrid，
               列清单只在组件里维护一份（此前这里是手写 flex 网格，缺小数位且与弹窗各自为政）。 -->
          <DesignColumnGrid
            :rows="designRows"
            mode="existing"
            :loading="designLoading"
            :is-dirty="isDesignDirty"
            :max-height="designGridHeight"
            empty-text="暂无字段"
            @save-row="saveDesignRow"
            @remove-row="row => removeColumn(row as never)"
            @open-column="row => openColumnDialog('edit', row)"
            @reorder="onDesignReorder"
          />
        </template>

        <template v-else-if="designSubTab === 'indexes'">
          <div class="dbm-col-hint">索引与主键都是真实约束，创建后立即对写入与查询计划生效</div>
          <ReTable
            :data="indexes"
            :columns="indexColumnDefs"
            :loading="indexLoading"
            :pagination="false"
            stripe
            border
            size="mini"
            column-draggable
            height="calc(100% - 70px)"
          >
            <template #col-actions="{ row }">
              <ReButton layout="square" type="danger" icon="Delete" tip="删除索引" @click="removeIndex(row)" />
            </template>
          </ReTable>
        </template>

        <!-- 版本（DDL 结构快照 / 回滚） -->
        <template v-else-if="designSubTab === 'versions'">
          <DbSchemaVersionPanel
            v-if="activeTabObj"
            :table-name="activeTabObj.tableName ?? ''"
            :database="activeTabObj.database"
            :datasource-id="currentDatasourceId"
          />
        </template>

        <!-- 外键（可增删，Navicat 外键页签） -->
        <template v-else>
          <div class="dbm-col-hint">外键是真实约束，新增后立即对写入生效</div>
          <ReTable
            :data="foreignKeys"
            :columns="foreignKeyColumnDefs"
            :loading="fkLoading"
            :pagination="false"
            stripe
            border
            size="mini"
            column-draggable
            height="calc(100% - 70px)"
          >
            <template #col-fk-actions="{ row }">
              <ReButton layout="square" type="danger" icon="Delete" tip="删除外键" @click="removeForeignKey(row)" />
            </template>
          </ReTable>
        </template>
      </div>

      <!-- SQL 查询视图 -->
      <div v-if="activeTabObj && activeTabObj.type === 'query'" class="dbm-query-view">
        <div class="dbm-query-editor">
          <div class="dbm-query-toolbar">
            <ReButton layout="square" type="primary" icon="VideoPlay" tip="执行（Ctrl+Enter）" :disabled="activeQueryRunning" @click="executeQuery" />
            <ReButton v-if="!isCurrentFileTable" layout="square" icon="Files" tip="执行脚本（逐条出结果）" :disabled="activeQueryRunning" @click="executeScript" />
            <ReButton v-if="!isCurrentFileTable" layout="square" icon="Tickets" tip="执行计划" :disabled="activeQueryRunning" @click="executeExplain" />
            <ReButton layout="square" icon="Operation" tip="查询参数" @click="openParamDialog" />
            <!-- 事务开关：关着时一切照旧（各自独立自动提交），
                 开着时执行会挂进一个未提交的事务，由「提交/回滚」收尾 -->
            <label v-if="!isCurrentFileTable" class="dbm-switch dbm-tx-switch" :class="{ on: txWanted || !!txId }">
              <ReSwitch v-model="txWanted" aria-label="事务" />
              <span>事务</span>
            </label>
            <template v-if="txId">
              <ReButton layout="square" type="success" icon="Select" tip="提交事务" @click="commitTx" />
              <ReButton layout="square" type="danger" plain icon="CloseBold" tip="回滚事务" @click="rollbackTx" />
            </template>
            <ReButton
              v-else-if="txBusy"
              layout="square"
              icon="Loading"
              tip="正在开启事务"
              disabled
            />
            <span class="dbm-spacer" />
            <ReButton layout="square" icon="MagicStick" tip="格式化 SQL" @click="formatSql" />
            <ReButton layout="square" icon="Download" tip="保存为 SQL 文件" @click="saveSqlFile" />
            <ReButton layout="square" icon="Upload" tip="打开 SQL 文件" @click="openSqlFile" />
            <ReButton layout="square" icon="Clock" tip="查询历史" @click="toggleHistory" />
            <!-- 第九批 7.2：SQL 模板（保存/回填，落 localStorage）；
                 text2sql 入口按后端探测结果 available 显示（有整个功能才出现） -->
            <ReButton layout="square" icon="DocumentAdd" tip="保存为 SQL 模板" @click="saveSqlTemplate" />
            <ReButton layout="square" icon="Collection" tip="SQL 模板列表" @click="toggleTemplates" />
            <ReButton
              v-if="dbAi.available"
              layout="square"
              icon="ChatDotSquare"
              tip="AI 生成 SQL（text2sql）"
              @click="openAiDialog"
            />
            <!-- 第九批 8.1：执行超时可配（默认 120s > 后端语句级 60s，
                 让后端超时先报、错误信息可读；原全局 10s 会把慢查询在前端掐断） -->
            <ReSelect v-model="execTimeoutSec" class="dbm-timeout-select" style="width: 96px">
              <ReOption v-for="opt in execTimeoutOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
            </ReSelect>
            <ReSelect v-model="activeTabObj.database" placeholder="目标库" style="width: 200px">
              <ReOption v-for="db in databases" :key="db" :label="dbLabel(db)" :value="db" />
            </ReSelect>
            <!-- 打开 .sql：隐藏的原生 file input。不能用按钮直接触发，
                 因为要拿到 file 对象必须走 input[type=file] 的 change 事件 -->
            <input
              ref="sqlFileInputRef"
              type="file"
              accept=".sql,text/plain"
              class="dbm-hidden-input"
              @change="onSqlFilePicked"
            />
          </div>
          <DbSqlEditor
            v-model="activeSqlModel"
            syntax="koi"
            :tables="getTablesForDb(activeTabObj.database || activeDatabase).map(t => t.name)"
            :column-resolver="resolveColumnsForTable"
            class="dbm-sql-component"
            @execute="executeQuery"
          />
        </div>
        <div class="dbm-query-result">
          <!-- 多结果集页签：只有「执行脚本」且脚本里有多条语句时才出现。
               单条执行的形状保持不变（data.columns/data.rows），
               6 个既有 UI 套件按 .dbm-result-message 与表头断言，不受影响 -->
          <div v-if="resultSets.length > 1" class="dbm-result-set-tabs">
            <button
              v-for="(r, i) in resultSets"
              :key="i"
              type="button"
              class="dbm-result-set-tab"
              :class="{ active: activeResultSet === i }"
              @click="selectResultSet(i)"
            >{{ resultSetLabel(r, i) }}</button>
          </div>
          <div class="dbm-result-header">
            <span v-if="queryResult.message" class="dbm-result-message">{{ queryResult.message }}</span>
            <span v-else-if="queryResult.rowCount !== undefined" class="dbm-result-message">
              查询完成，共 {{ queryResult.rowCount }} 行
              <DsQueryTruncatedHint
                v-if="queryResult.truncated"
                :truncated="true"
                :shown="queryResult.rows?.length ?? 0"
                :total="queryResult.rowCount"
                dialect="sql"
              />
            </span>
            <span v-else-if="queryResult.affectedRows !== undefined" class="dbm-result-message">执行完成，影响 {{ queryResult.affectedRows }} 行</span>
            <span class="dbm-spacer" />
            <ReSelect
              v-if="queryResult.columns && queryResult.columns.length > 0"
              v-model="queryExportFormat"
              placeholder="导出结果"
              style="width: 128px"
            >
              <ReOption label="导出 CSV" value="csv" />
              <ReOption label="导出 TSV" value="tsv" />
              <ReOption label="导出 JSON" value="json" />
              <ReOption label="导出 XML" value="xml" />
            </ReSelect>
          </div>
          <ReTable
            v-if="queryResult.columns && queryResult.columns.length > 0"
            ref="queryGridRef"
            :data="queryResult.rows || []"
            :columns="queryColumns"
            :pagination="false"
            :table-id="queryGridId"
            stripe
            border
            size="mini"
            column-draggable
            height="calc(100% - 40px)"
          />
          <!-- 失败的那条没有结果集，但**必须把原因整段显示出来**：
               只在标题栏放一句「执行失败」时，长 SQL + 长错误信息会被截断，
               用户看不出是哪条语句、错在哪个库。 -->
          <div v-else-if="activeResultIsFailure" class="dbm-result-error">
            <div class="dbm-result-error-title">第 {{ activeResultSet + 1 }} 条执行失败</div>
            <pre class="dbm-result-error-body">{{ queryResult.message }}</pre>
          </div>
          <div v-else-if="activeResultIsUpdate" class="dbm-result-plain">
            第 {{ activeResultSet + 1 }} 条是更新语句，没有结果集（影响 {{ queryResult.affectedRows ?? 0 }} 行）
          </div>
          <ReEmpty v-else description="执行 SQL 后显示结果" />
        </div>
        <!-- 查询历史：落 localStorage（刷新后仍在），点条目回填编辑器 -->
        <div v-if="historyVisible" class="dbm-history">
          <div class="dbm-history-head">
            <span class="dbm-hint">查询历史（{{ queryHistory.length }} 条）</span>
            <span class="dbm-spacer" />
            <ReButton layout="square" icon="Delete" tip="清空查询历史" @click="clearQueryHistory" />
            <ReButton layout="square" icon="Close" tip="关闭查询历史" @click="historyVisible = false" />
          </div>
          <div class="dbm-history-list">
            <div
              v-for="(h, i) in queryHistory"
              :key="i"
              class="dbm-history-item"
              :title="h.sql"
              @click="loadFromHistory(h.sql)"
            >
              <span class="dbm-history-time">{{ h.at }}</span>
              <span class="dbm-history-sql">{{ h.sql }}</span>
              <span class="dbm-history-meta">{{ h.summary }}</span>
            </div>
            <ReEmpty v-if="queryHistory.length === 0" description="还没有执行记录" />
          </div>
        </div>

        <!-- SQL 模板（第九批 7.2：保存当前编辑器 SQL，点条目回填；与查询历史互斥显示） -->
        <div v-if="templatesVisible" class="dbm-history dbm-tpl-panel">
          <div class="dbm-history-head">
            <span class="dbm-hint">SQL 模板（{{ sqlTemplates.length }} 个）</span>
            <span class="dbm-spacer" />
            <ReButton layout="square" icon="Close" tip="关闭模板列表" @click="templatesVisible = false" />
          </div>
          <div class="dbm-history-list">
            <div
              v-for="t in sqlTemplates"
              :key="t.name"
              class="dbm-history-item dbm-tpl-item"
              :title="t.sql"
              @click="loadSqlTemplate(t)"
            >
              <span class="dbm-history-time">{{ t.at }}</span>
              <span class="dbm-tpl-name">{{ t.name }}</span>
              <span class="dbm-history-sql">{{ t.sql }}</span>
              <ReIcon name="Delete" size="14" class="dbm-tpl-del" @click.stop="removeSqlTemplate(t.name)" />
            </div>
            <ReEmpty v-if="sqlTemplates.length === 0" description="还没有保存的模板" />
          </div>
        </div>
      </div>

      <!-- ER 图页签：三栏 Inspector（左表清单 · 中画布 · 右检查器） -->
      <ErWorkspace
        v-if="activeTabObj && activeTabObj.type === 'er'"
        class="dbm-er-workspace"
        :tables="erTables"
        :relations="erRelations"
        :cols="erTableCols"
        :loading="erLoading"
        :error="erError"
        :qualified="qualifiedEr"
        :filter="erTableFilter"
        :layout="erLayout"
        :show-labels="erShowLabels"
        :layout-choices="ER_LAYOUT_CHOICES"
        @update:filter="erTableFilter = $event"
        @update:layout="erLayout = $event"
        @update:show-labels="erShowLabels = $event"
        @reload="loadErDiagram"
        @export="exportErDot"
        @ensure-cols="ensureErCols"
        @open-cols="openErColumns"
      />

      <!-- 右键「ER 图」弹框：筛选 + 按钮一行，图工具栏全部方形图标按钮，无底部删除 -->
      <ReDialog
        v-model="erExportDialogVisible"
        title="ER 图（表关系）"
        width="92%"
        top="6vh"
        class="dbm-er-dialog"
      >
        <ErWorkspace
          class="dbm-er-workspace dbm-er-workspace--dialog"
          compact
          :tables="erTables"
          :relations="erRelations"
          :cols="erTableCols"
          :loading="erLoading"
          :error="erError"
          :qualified="qualifiedEr"
          :filter="erTableFilter"
          :layout="erLayout"
          :show-labels="erShowLabels"
          :layout-choices="ER_LAYOUT_CHOICES"
          @update:filter="erTableFilter = $event"
          @update:layout="erLayout = $event"
          @update:show-labels="erShowLabels = $event"
          @reload="loadErDiagram"
          @export="exportErDot"
          @ensure-cols="ensureErCols"
          @open-cols="openErColumns"
        />
        <template #footer>
          <ReButton type="primary" icon="Download" :show-text="true" @click="exportErDot">导出 DOT</ReButton>
        </template>
      </ReDialog>

      <!-- 双击节点后的列清单（页签与弹框两个 ER 视图共用；必须挂在这两个视图之外，
           否则右键 ER 弹框打开时页签分支未挂载，列清单弹窗永远弹不出来） -->
      <ReDialog v-model="erColumnsVisible" :title="`${erPickedTable} 的列`" width="520px">
        <div class="dbm-er-cols">
          <div
            v-for="c in erPickedColumns"
            :key="c.name"
            class="dbm-er-col-row"
          >
            <span class="dbm-er-col-name">{{ c.name }}</span>
            <span class="dbm-er-col-type">{{ c.type }}</span>
            <span class="dbm-er-col-flags">
              <span v-if="c.isPrimaryKey" class="dbm-er-flag pk">PK</span>
              <span v-if="c.nullable" class="dbm-er-flag null">可空</span>
            </span>
          </div>
          <ReEmpty v-if="erPickedColumns.length === 0" description="没有列信息" />
        </div>
        <template #footer>
          <ReButton
            type="primary"
            @click="openErTableData(erPickedTable)"
          >打开该表数据</ReButton>
        </template>
      </ReDialog>

      <!-- 对象定义页签（存储过程 / 函数 / 触发器 / 事件） -->
  <div v-if="activeTabObj && activeTabObj.type === 'object'" class="dbm-object-view">
    <div class="dbm-object-toolbar">
      <span class="dbm-table-name">
        {{ objectTabTitle }}
      </span>
      <span class="dbm-hint">整段 DDL 直接交给数据库执行，保存即生效</span>
      <span class="dbm-spacer" />
      <ReButton
        v-if="activeTabObj.objectName"
        layout="square"
        type="danger"
        plain
        icon="Delete"
        tip="删除该对象"
        :disabled="objectSaving || objectDeleting"
        @click="deleteCurrentObject"
      />
      <ReButton
        layout="square"
        type="primary"
        icon="Check"
        tip="保存定义"
        :loading="objectSaving"
        :disabled="objectDeleting"
        @click="() => saveObjectDefinition()"
      />
    </div>
    <div v-if="objectLoading" class="dbm-import-preview-hint">正在读取定义…</div>
    <ReInput
      v-else
      v-model="objectDefinition"
      type="textarea"
      class="dbm-mono dbm-object-editor"
      :rows="26"
      :disabled="objectDeleting"
      placeholder="CREATE PROCEDURE / FUNCTION / TRIGGER / EVENT …"
    />
  </div>

  <!-- 空状态 -->
      <div
        v-if="activeTabObj && activeTabObj.type === 'users'"
        class="dbm-users-view"
      >
        <DbUserManagePanel :datasource-id="currentDatasourceId" data-testid="dbm-users-panel" />
      </div>
      <!-- 首屏加载占位：数据源清单与第一次拉树都还没回来时，页签必然为 0。
           没有这一档，用户第一眼看到的就是「加载完成但没有任何数据」的空态。
           占位必须排在空态前面，否则空态先被渲染出来，加载动画根本没机会出现。 -->
      <div
        v-else-if="bootLoading"
        class="dbm-empty dbm-boot-loading"
        data-testid="dbm-boot-loading"
      >
        <span class="dbm-spinner dbm-spinner--lg" />
        <p class="dbm-empty-text">正在加载数据源与表结构…</p>
      </div>
      <!-- 加载失败必须与「真的没有数据」区分开：否则后端挂了也显示
           「从左侧选择表查看数据」，用户会以为库被清空了。 -->
      <div
        v-else-if="bootError"
        class="dbm-empty dbm-boot-error"
        data-testid="dbm-boot-error"
      >
        <ReIcon name="WarningFilled" size="48" class="dbm-empty-icon" />
        <p class="dbm-empty-text">{{ bootError }}</p>
        <ReButton size="small" icon="Refresh" :show-text="true" @click="loadDatasources">重试</ReButton>
      </div>
      <div v-else-if="tabs.length === 0" class="dbm-empty" data-testid="dbm-empty">
        <ReIcon name="Grid" size="64" class="dbm-empty-icon" />
        <p class="dbm-empty-text">从左侧选择表查看数据，或点击"新建查询"执行 SQL</p>
      </div>
    </div>
      </div>

      <template v-if="outlineVisible" #panel>
        <div v-if="outlineTab" class="dbm-outline">
          <ReTree
            :data="outlineNodes"
            node-key="id"
            :props="{ label: 'label' }"
            :show-toolbar="false"
            :default-expand-all="true"
            :expand-on-click-node="false"
            density="compact"
            :indent="12"
            empty-text="这张表还没有字段"
          >
            <template #label="{ node }">
              <span class="dbm-outline-row">
                <span class="dbm-outline-name" :title="node.label">{{ node.label }}</span>
                <span class="dbm-outline-type" :title="node.type">{{ node.type }}</span>
              </span>
            </template>
          </ReTree>
        </div>
        <p v-else class="dbm-outline-empty">打开一张表后，这里会显示它的字段大纲</p>
      </template>
    </DsWincWorkbench>

    <!-- 表头右键菜单（对齐 Navicat 的表头菜单，砍掉复制/粘贴那组：那是单元格的活儿，
         表头上复制整列值没有明确语义）。菜单项由 headerMenuItems 计算，走通用
         ReContextMenu：贴边翻转、分组标题、勾选列、右侧说明都在组件里，
         这里不再手算高度和二次夹取视口。 -->
    <ReContextMenu
      ref="headerMenuRef"
      :items="headerMenuItems"
      :min-width="208"
      :max-width="300"
      @select="onHeaderMenuSelect"
    />

    <!-- 右键菜单（对齐 Navicat：表 / 库 / 页签 / 空白 五套动作）。
         菜单项由 treeMenuItems 计算，走通用 ReContextMenu：二级「复制」由组件渲染成
         hover 展开的子面板并自动翻转贴边，本页不再自绘、也不再手算高度与二次夹取。 -->
    <ReContextMenu
      ref="treeMenuRef"
      :items="treeMenuItems"
      :min-width="200"
      :max-width="300"
      @select="onTreeMenuSelect"
    />

    <!-- 复制实时进度：宿主装了全局过程浮层时由 ProcessHost 统一渲染（页面切走仍可见），
         没有宿主时本页兜底；粘贴即出现，成功两秒后自动消失，失败留在原地给「重试」 -->
    <Teleport to="body">
      <ReProgressDialog
        v-if="!copyHostMounted && copyProcessTasks.length"
        layout="floating"
        :tasks="copyProcessTasks"
        @close="dismissCopyTask"
      >
        <template #actions>
          <button
            v-if="copyCanCancel"
            type="button"
            class="dbm-copy-act"
            data-action="copy-dock-cancel"
            :disabled="copyCancelling"
            @click="requestCancelCopy"
          >
            {{ copyCancelling ? "正在取消…" : "取消复制" }}
          </button>
          <button
            v-if="copyFinished && copySucceeded"
            type="button"
            class="dbm-copy-act primary"
            data-action="copy-dock-locate"
            @click="locateCopyTarget"
          >
            查看目标表
          </button>
          <button
            v-if="copyFinished && !copySucceeded"
            type="button"
            class="dbm-copy-act primary"
            data-action="copy-dock-retry"
            @click="retryLastCopy"
          >
            重试
          </button>
        </template>
      </ReProgressDialog>
    </Teleport>

    <!-- 结构同步（Navicat 复刻：选择源/目标 → 比较 → 差异 → 部署执行，SSE 实时日志） -->
    <ReDialog
      v-model="syncVisible"
      title="结构同步"
      width="980px"
      top="6vh"
      class="dbm-sync-dialog"
      :close-on-click-modal="false"
      :show-close="!syncComparing"
    >
      <div class="dbm-sync">
        <!-- ========== 顶部方向条（图 1 / 3 / 4 / 5 均保留）：源 连接.库 → 目标 连接.库 ========== -->
        <div class="dbm-sync-direction">
          <span class="dbm-sync-direction-side dbm-sync-direction-side--src">
            <span class="dbm-sync-db-icon dbm-sync-db-icon--src" />
            <span class="dbm-sync-conn">{{ syncOverviewSrc }}</span>
          </span>
          <ReIcon name="Right" :size="18" class="dbm-sync-direction-arrow" />
          <span class="dbm-sync-direction-side dbm-sync-direction-side--dst">
            <span class="dbm-sync-conn">{{ syncOverviewDst }}</span>
            <span class="dbm-sync-db-icon dbm-sync-db-icon--dst" />
          </span>
        </div>

        <!-- 中间内容区：唯一可滚动区域（底部操作条不参与滚动，永远贴底可见）。
             这里必须有 overflow:auto —— 否则矮视口下内容比弹窗 body 高，
             .el-dialog__body 的 overflow:hidden 会把底部操作条整条裁掉。 -->
        <div class="dbm-sync-body">

        <!-- ========== 视图一：选择源 / 目标（图 1） ========== -->
        <template v-if="syncView === 'select' || syncView === 'compare'">
          <div class="dbm-sync-panes">
            <!-- 源面板 -->
            <div class="dbm-sync-pane dbm-sync-pane--src">
              <div class="dbm-sync-pane-title">源</div>
              <div class="dbm-sync-field">
                <span class="dbm-sync-field-label">连接</span>
                <ReSelect
                  v-model="syncSrcDs"
                  placeholder="选择数据源（连接）"
                  class="dbm-sync-ds-select"
                  @change="onSyncSrcDsChange"
                >
                  <ReOption v-for="ds in syncDsOptions" :key="'ss' + ds.id" :label="dsLabel(ds)" :value="ds.id ?? ''" />
                </ReSelect>
              </div>
              <div class="dbm-sync-field">
                <span class="dbm-sync-field-label">数据库</span>
                <ReSelect
                  v-model="syncSrcDb"
                  placeholder="选择数据库"
                  class="dbm-sync-db-select"
                  :disabled="!syncSrcDbs.length"
                  @change="onSyncSrcDbChange"
                >
                  <ReOption v-for="db in syncSrcDbs" :key="'sb' + db" :label="dbLabel(db)" :value="db" />
                </ReSelect>
              </div>
              <div class="dbm-sync-info">
                <div v-for="f in syncSrcInfo" :key="f.k" class="dbm-sync-info-row">
                  <span class="dbm-sync-info-k">{{ f.k }}</span>
                  <span class="dbm-sync-info-v">{{ f.v }}</span>
                </div>
              </div>
            </div>

            <!-- 双向切换：源/目标左右并排，所以用**水平**双向箭头（ep `Switch` ⇄）。
                 之前用的 `Sort` 是竖向双箭头（↑↓），在左右布局里读起来像「排序」而不是「互换」。 -->
            <div class="dbm-sync-swap">
              <ReButton layout="square" icon="Switch" tip="交换源与目标" @click="swapSyncSides" />
            </div>

            <!-- 目标面板 -->
            <div class="dbm-sync-pane dbm-sync-pane--dst">
              <div class="dbm-sync-pane-title">目标</div>
              <div class="dbm-sync-field">
                <span class="dbm-sync-field-label">连接</span>
                <ReSelect
                  v-model="syncDstDs"
                  placeholder="选择数据源（连接）"
                  class="dbm-sync-ds-select"
                  @change="onSyncDstDsChange"
                >
                  <ReOption v-for="ds in syncDsOptions" :key="'sd' + ds.id" :label="dsLabel(ds)" :value="ds.id ?? ''" />
                </ReSelect>
              </div>
              <div class="dbm-sync-field">
                <span class="dbm-sync-field-label">数据库</span>
                <ReSelect
                  v-model="syncDstDb"
                  placeholder="选择数据库"
                  class="dbm-sync-db-select"
                  :disabled="!syncDstDbs.length"
                  @change="onSyncDstDbChange"
                >
                  <ReOption v-for="db in syncDstDbs" :key="'tb' + db" :label="dbLabel(db)" :value="db" />
                </ReSelect>
              </div>
              <div class="dbm-sync-info">
                <div v-for="f in syncDstInfo" :key="f.k" class="dbm-sync-info-row">
                  <span class="dbm-sync-info-k">{{ f.k }}</span>
                  <span class="dbm-sync-info-v">{{ f.v }}</span>
                </div>
              </div>
            </div>
          </div>

          <ReInput
            v-model="syncTableFilter"
            class="dbm-mono dbm-sync-filter"
            placeholder="只比较匹配的表（支持 % 与 _，留空为全部）"
            clearable
          />
          <ReEmpty v-if="syncDiffError" :description="syncDiffError" />
        </template>

        <!-- ========== 视图三：差异（图 3：源对象 / 操作 / 目标对象 三列，按操作分组折叠） ========== -->
        <template v-else-if="syncView === 'diff'">
          <div class="dbm-sync-groups">
            <div
              v-for="g in syncGroups"
              :key="g.key"
              class="dbm-sync-group"
              :class="g.key"
            >
              <div class="dbm-sync-group-head" @click="syncGroupOpen[g.key] = !syncGroupOpen[g.key]">
                <ReIcon :name="syncGroupOpen[g.key] ? 'ArrowDown' : 'ArrowRight'" :size="14" class="dbm-sync-group-caret" />
                <span class="dbm-sync-group-name">{{ g.name }}</span>
                <span class="dbm-sync-group-selected">已选择 {{ g.checkedCount }} 个（共 {{ g.items.length }} 个）</span>
                <span class="dbm-sync-group-actions" @click.stop>
                  <ReButton size="small" text @click="setGroupChecked(g.key, true)">全选</ReButton>
                  <ReButton size="small" text @click="setGroupChecked(g.key, false)">全不选</ReButton>
                  <ReButton size="small" text @click="invertGroupChecked(g.key)">反选</ReButton>
                </span>
              </div>
              <div v-if="syncGroupOpen[g.key]" class="dbm-sync-group-items">
                <div class="dbm-sync-grid-row dbm-sync-grid-row--head">
                  <span class="dbm-sync-grid-src">源对象</span>
                  <span class="dbm-sync-grid-op">操作</span>
                  <span class="dbm-sync-grid-dst">目标对象</span>
                </div>
                <div
                  v-for="(d, i) in g.items"
                  :key="g.key + i"
                  class="dbm-sync-grid-row"
                  :class="{ 'dbm-sync-grid-row--checked': d.checked }"
                >
                  <span class="dbm-sync-grid-src">
                    <input
                      v-model="d.checked"
                      type="checkbox"
                      class="dbm-sync-diff-check"
                      :aria-label="`勾选 ${d.object}`"
                    >
                    <span class="dbm-sync-diff-obj">{{ syncGridObj(d) }}</span>
                  </span>
                  <span class="dbm-sync-grid-op">
                    <span class="dbm-sync-diff-op" :class="syncOpClass(d)">
                      {{ syncOpIcon(d) }} {{ syncOpVerb(d) }}
                    </span>
                  </span>
                  <span class="dbm-sync-grid-dst">
                    <span class="dbm-sync-diff-obj">{{ syncGridObj(d) }}</span>
                    <span class="dbm-sync-diff-detail">{{ d.detail }}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </template>

        <!-- ========== 视图四：部署执行（图 4：部署脚本 tab；图 5：消息日志 tab + 进度统计） ========== -->
        <template v-else>
          <div class="dbm-sync-tabs">
            <div
              class="dbm-sync-tab"
              :class="{ active: syncDeployTab === 'script' }"
              @click="switchSyncDeployTab('script')"
            >
              部署脚本
            </div>
            <div
              class="dbm-sync-tab"
              :class="{ active: syncDeployTab === 'log' }"
              @click="switchSyncDeployTab('log')"
            >
              消息日志
            </div>
          </div>

          <!-- 部署脚本 tab：可编辑脚本区，SQL 语法高亮（图 4） -->
          <div v-if="syncDeployTab === 'script'" class="dbm-sync-script-panel">
            <div class="dbm-sync-script-head">
              <span>部署脚本</span>
              <span class="dbm-spacer" />
              <ReButton layout="square" size="small" icon="CopyDocument" tip="复制部署脚本" aria-label="复制部署脚本" data-testid="dbm-copy-sync-script" @click="copyText(syncDeployScript)" />
            </div>
            <div class="dbm-sync-sql-editor">
              <!-- 下层：语法高亮预览（随上层 textarea 滚动同步） -->
              <pre
                ref="syncSqlHlEl"
                class="dbm-sync-sql-hl"
                aria-hidden="true"
              ><code v-html="sqlHighlight(syncDeployScript)"></code></pre>
              <!-- 上层：透明文字 textarea，负责编辑/滚动/选择（文字色透明、光标可见） -->
              <textarea
                v-model="syncDeployScript"
                class="dbm-sync-sql-input"
                spellcheck="false"
                wrap="off"
                @input="syncSqlScroll"
                @scroll="syncSqlScroll"
              />
            </div>
          </div>

          <!-- 消息日志 tab：进度统计 + SSE 逐条日志（图 5） -->
          <div v-else class="dbm-sync-log-panel">
            <div class="dbm-sync-run-stats">
              <span>进度：{{ syncRunDone ? syncRunTotal : syncRunOk + syncRunFail }}</span>
              <span>成功：{{ syncRunOk }}</span>
              <span>错误：{{ syncRunFail }}</span>
              <span>时间：{{ ((syncRunElapsed || 0) / 1000).toFixed(1) }}s</span>
            </div>
            <div ref="syncLogEl" class="dbm-sync-log">
              <div
                v-for="(line, i) in syncLog"
                :key="i"
                class="dbm-sync-log-line"
                :class="line.ok === undefined ? '' : line.ok ? 'dbm-sync-log-line--ok' : 'dbm-sync-log-line--fail'"
              >
                <template v-if="line.ok === undefined">
                  <span class="dbm-sync-log-no">{{ line.no }}</span>
                  <span class="dbm-sync-log-sql">{{ line.sql }}</span>
                  <span class="dbm-sync-log-msg">{{ line.msg }}</span>
                </template>
                <template v-else>
                  <span class="dbm-sync-log-no">{{ line.no }}</span>
                  <span class="dbm-sync-log-flag">{{ line.ok ? "✓" : "✗" }}</span>
                  <span class="dbm-sync-log-sql">{{ line.sql }}</span>
                  <span v-if="line.affected !== undefined" class="dbm-sync-log-msg">影响 {{ line.affected }} 行</span>
                  <span v-if="line.error" class="dbm-sync-log-msg">{{ line.error }}</span>
                </template>
              </div>
            </div>
          </div>
        </template>

        </div><!-- /.dbm-sync-body 中间内容区结束 -->

        <!-- ========== 底部导航（图 1：保存/加载/选项 + 比较；图 3：上一步/重新比较/下一步；图 4/5：开始） ========== -->
        <div class="dbm-sync-foot">
          <template v-if="syncView === 'select' || syncView === 'diff' || syncView === 'deploy'">
            <ReButton size="small" plain icon="Download" @click="saveSyncProfile">保存配置文件</ReButton>
            <ReButton size="small" plain icon="Upload" @click="loadSyncProfile">加载配置文件</ReButton>
            <ReButton size="small" plain icon="Setting" @click="syncOptVisible = true">部署选项</ReButton>
            <span class="dbm-spacer" />
          </template>
          <template v-if="syncView === 'select'">
            <ReButton
              size="small"
              type="primary"
              icon="Search"
              :loading="syncLoading"
              :disabled="!canCompare"
              @click="runStructureDiff"
            >
              比较
            </ReButton>
          </template>
          <template v-else-if="syncView === 'diff'">
            <ReButton size="small" plain @click="syncView = 'select'">上一步</ReButton>
            <ReButton size="small" plain icon="Refresh" @click="runStructureDiff">重新比较</ReButton>
            <ReButton
              size="small"
              type="primary"
              :disabled="!syncDeployScript.trim()"
              @click="goDeploy"
            >
              下一步
            </ReButton>
          </template>
          <template v-else-if="syncView === 'deploy'">
            <ReButton size="small" plain :disabled="syncRunning" @click="backFromDeploy">上一步</ReButton>
            <ReButton
              size="small"
              plain
              icon="Refresh"
              :disabled="syncRunning"
              @click="recompareFromDeploy"
            >
              重新比较
            </ReButton>
            <ReButton
              v-if="!syncRunDone"
              size="small"
              type="primary"
              icon="VideoPlay"
              :loading="syncRunning"
              :disabled="!syncDeployScript.trim() && !syncRunning"
              @click="syncRunning ? stopSyncRun() : runStructureSync()"
            >
              {{ syncRunning ? "停止" : "开始" }}
            </ReButton>
            <ReButton v-else size="small" type="primary" @click="closeSync">完成</ReButton>
          </template>
        </div>

        <!-- ========== 视图二：比较中（图 2：居中遮罩弹窗，背后面板保留） ==========
             必须挂在 .dbm-sync 直属层（不在 .dbm-sync-body 里，否则会被滚动区裁切），
             且**不能**插在 select / diff / deploy 三段之间：那会打断 v-if → v-else-if 链，
             让差异页在「选择」步骤里也跟着渲染。 -->
        <div v-if="syncView === 'compare'" class="dbm-sync-compare-mask">
          <div class="dbm-sync-compare">
            <ReIcon name="Refresh" :size="36" class="dbm-sync-compare-spin" />
            <div class="dbm-sync-compare-title">正在比较数据库…</div>
            <div class="dbm-sync-compare-sub">{{ syncComparePhase }}</div>
            <div class="dbm-sync-compare-track">
              <div class="dbm-sync-compare-bar" :style="{ width: syncComparePct + '%' }" />
            </div>
            <ReButton plain size="small" @click="cancelSyncCompare">取消</ReButton>
          </div>
        </div>
      </div>

      <!-- 选项弹窗 -->
      <ReDialog v-model="syncOptVisible" title="选项" width="420px" append-to-body>
        <div class="dbm-sync-opt">
          <label class="dbm-sync-opt-row">
            <input v-model="syncOptStopOnError" type="checkbox" class="dbm-sync-opt-check">
            执行时遇错即停
          </label>
          <label class="dbm-sync-opt-row">
            <input v-model="syncOptIncludeExtra" type="checkbox" class="dbm-sync-opt-check">
            包含「目标多出的对象」的删除语句（DROP）
          </label>
        </div>
        <template #footer>
          <ReButton @click="syncOptVisible = false">关闭</ReButton>
        </template>
      </ReDialog>
    </ReDialog>

    <!-- 导出数据库文档（表结构 / 主键 / 外键，渲染走后端既有的 DocumentProvider SPI） -->
    <ReDialog v-model="docExportVisible" title="导出数据库文档" width="520px">
      <div class="dbm-doc-export">
        <div class="dbm-doc-row">
          <span class="dbm-doc-label">目标库</span>
          <span class="dbm-doc-value">{{ docExportDatabase }}</span>
        </div>
        <div class="dbm-doc-row">
          <span class="dbm-doc-label">文档格式</span>
          <select v-model="docExportFormat" class="dbm-doc-select">
            <option v-for="f in docExportFormats" :key="f.format" :value="f.format">
              {{ DOC_FORMAT_LABELS[f.format] ?? f.format }}
            </option>
          </select>
        </div>
        <div class="dbm-doc-row">
          <span class="dbm-doc-label">模板样式</span>
          <select v-model="docExportTemplate" class="dbm-doc-select" :disabled="!docTemplateApplicable">
            <option v-for="t in docExportTemplates" :key="t" :value="t">{{ DOC_TEMPLATE_LABELS[t] ?? t }}</option>
          </select>
        </div>
        <p v-if="!docTemplateApplicable" class="dbm-doc-hint">
          {{ DOC_FORMAT_LABELS[docExportFormat] ?? docExportFormat }} 由服务端固定版式渲染，模板样式不生效。
        </p>
        <p class="dbm-doc-hint">
          导出内容为本库全部表与视图的字段、类型、主键与外键（不含数据行）。
          <br />
          格式由服务端已装配的渲染器决定；PDF 还需要服务端装有 wkhtmltopdf，否则会明确报错而不是给你一个空文件。
        </p>
        <p v-if="docExportFormatsError" class="dbm-doc-error">{{ docExportFormatsError }}</p>
      </div>
      <template #footer>
        <ReButton @click="docExportVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="docExportLoading" :disabled="!docExportFormats.length" @click="doDocumentExport">
          导出
        </ReButton>
      </template>
    </ReDialog>

    <!-- 在线查看数据库文档（右键「查看文档」/ 根节点「查看数据库文档」：markdown → HTML 弹窗预览） -->
    <ReDialog
      v-model="docPreviewVisible"
      :title="docPreviewDatabase ? `${docPreviewDatabase} · 数据库文档` : `${currentDatasourceName || '数据源'} · 数据库文档`"
      width="85%"
      top="6vh"
      class="dbm-doc-preview-dialog"
    >
      <div v-if="docPreviewLoading" class="dbm-doc-preview-loading">正在渲染文档…</div>
      <div v-else-if="docPreviewError" class="dbm-doc-preview-error">
        <p>预览失败：{{ docPreviewError }}</p>
        <ReButton type="primary" @click="doDocumentExport">改为下载文档</ReButton>
      </div>
      <!-- 预览用 html 模板渲染（自带版式与导航脚本），因此必须放行脚本；
           但**不能**同时给 allow-same-origin：srcdoc + allow-scripts +
           allow-same-origin 等于没有沙箱，文档里的脚本能反向操作父页面。
           只给 allow-scripts 时 iframe 是 opaque origin，脚本能渲染自家
           文档，却读不到宿主的 storage / DOM。 -->
      <iframe
        v-else-if="docPreviewContent"
        :srcdoc="docPreviewContent"
        class="dbm-doc-preview-iframe"
        sandbox="allow-scripts"
        title="数据库文档预览"
      />
    </ReDialog>

    <!-- 列显示设置（Navicat 的字段显示 / 固定列） -->
    <ReDialog v-model="columnViewDialogVisible" title="列显示设置" width="440px">
      <div class="dbm-colset">
        <div class="dbm-colset-head">
          <span class="dbm-colset-hint">
            勾选 = 显示，📌 = 固定在左侧。偏好按「库.表」保存，只影响这张表。
          </span>
          <span class="dbm-spacer" />
          <ReButton size="small" @click="setAllColumnsVisible">全部显示</ReButton>
        </div>
        <div class="dbm-colset-list">
          <label
            v-for="c in columnViewDraft"
            :key="c.name"
            class="dbm-colset-row"
            :class="{ hidden: !c.visible }"
          >
            <input
              v-model="c.visible"
              type="checkbox"
              class="dbm-colset-check"
              :aria-label="`显示列 ${c.name}`"
            >
            <span class="dbm-colset-name">{{ headerLabel(c.name) }}</span>
            <span class="dbm-spacer" />
            <button
              type="button"
              class="dbm-colset-pin"
              :class="{ on: c.pinned && c.visible }"
              :disabled="!c.visible"
              :aria-label="`${c.pinned && c.visible ? '取消固定' : '固定'}列 ${c.name}`"
              :title="c.pinned && c.visible ? '取消固定' : '固定在左侧'"
              @click.prevent="c.pinned = !c.pinned"
            >📌</button>
          </label>
        </div>
      </div>
      <template #footer>
        <ReButton type="danger" plain @click="resetColumnViewSettings">恢复默认</ReButton>
        <ReButton @click="columnViewDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="applyColumnViewSettings">应用</ReButton>
      </template>
    </ReDialog>

    <!-- 设置列宽（对齐 Navicat 的「设置列宽…」）
         网格本来只有拖拽调宽一条路：想把 8 列对齐成一样宽得拖 8 次，还不准。
         这里给数字输入，宽度由 ReTable 落盘（与拖拽同一个存档键，按「库.表」分）。 -->
    <ReDialog v-model="colWidthDialogVisible" title="设置列宽" width="460px">
      <div class="dbm-colset">
        <div class="dbm-colset-head">
          <span class="dbm-colset-hint">
            单位像素，范围 {{ COL_WIDTH_MIN }}–{{ COL_WIDTH_MAX }}。偏好按「库.表」保存。
          </span>
          <span class="dbm-spacer" />
          <ReButton size="small" @click="fillColWidthDraftByContent">按内容填一遍</ReButton>
        </div>
        <div class="dbm-colset-list">
          <label v-for="c in colWidthDraft" :key="c.prop" class="dbm-colset-row">
            <span class="dbm-colset-name">{{ c.label }}</span>
            <span class="dbm-spacer" />
            <ReInputNumber
              v-model="c.width"
              :min="COL_WIDTH_MIN"
              :max="COL_WIDTH_MAX"
              :step="10"
              size="small"
              class="dbm-colwidth-input"
            />
          </label>
        </div>
      </div>
      <template #footer>
        <ReButton type="danger" plain @click="resetColWidthSettings">恢复默认</ReButton>
        <ReButton @click="colWidthDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="applyColWidthSettings">应用</ReButton>
      </template>
    </ReDialog>

    <!-- BLOB / 二进制 / 长文本查看器（Navicat 的 Blob Viewer） -->
    <ReDialog v-model="blobVisible" :title="blobTitle" width="760px">
      <div class="dbm-blob">
        <div class="dbm-blob-head">
          <span class="dbm-blob-meta">{{ blobMeta }}</span>
          <span class="dbm-spacer" />
          <ReButton
            layout="square"
            icon="DocumentCopy"
            tip="复制为 base64"
            @click="copyText(blobBase64)"
          />
          <ReButton
            v-if="blobImageSrc"
            layout="square"
            icon="Download"
            tip="下载原始文件"
            @click="downloadBlob"
          />
        </div>
        <div class="dbm-blob-tabs">
          <ReButtonGroup
            class="dbm-blob-mode"
            density="compact"
            ariaLabel="二进制内容查看方式"
            :options="blobModeOptions"
            :model-value="blobMode"
            @update:model-value="setBlobMode"
          />
          <span class="dbm-spacer" />
          <label class="dbm-switch">
            <ReSwitch v-model="blobEditing" aria-label="编辑二进制内容" />
            <span>编辑</span>
          </label>
        </div>
        <!-- 图片视图 -->
        <div v-if="blobMode === 'image'" class="dbm-blob-image">
          <img v-if="blobImageSrc" :src="blobImageSrc" alt="二进制内容预览" />
          <ReEmpty v-else description="不是可识别的图片格式" />
        </div>
        <!-- 文本视图（可编辑） -->
        <ReInput
          v-else-if="blobMode === 'text'"
          v-model="blobText"
          type="textarea"
          :rows="16"
          class="dbm-mono dbm-blob-text"
          :readonly="!blobEditing"
        />
        <!-- HEX 视图（只读：手改 hex 的收益远低于出错风险） -->
        <pre v-else class="dbm-blob-hex">{{ blobHex }}</pre>
      </div>
      <template #footer>
        <!-- 长文本 / 二进制列没有格内编辑器，NULL 只能从这里写。
             与网格里的 NULL 按钮同一语义：显式动作，不靠「清空文本」去猜。 -->
        <ReButton
          v-if="!isNullCell(blobRow?.[blobColumn])"
          type="danger"
          plain
          :loading="blobSaving"
          data-testid="dbm-blob-null"
          @click="saveBlobNull"
        >置为 NULL</ReButton>
        <ReButton
          v-if="blobEditing"
          type="primary"
          :loading="blobSaving"
          @click="saveBlob"
        >保存</ReButton>
      </template>
    </ReDialog>

    <!-- 数据过滤抽屉：WHERE / 全表搜索 / 高级筛选集中一处（原网格上方的过滤横条整体搬进来，
         过滤是否生效由顶栏「过滤」按钮上的计数徽标表达）。各条件最终按 AND 组合进同一条 where 通道。 -->
    <ReDrawer v-model="filterDrawerOpen" title="数据过滤" :size="520" data-testid="dbm-filter-drawer">
      <div class="dbm-filter-drawer">
        <section class="dbm-filter-sec">
          <div class="dbm-filter-sec__head">
            <span class="dbm-filter-sec__title">WHERE 条件</span>
            <span class="dbm-filter-sec__hint">留空不过滤 · Enter 立即应用</span>
          </div>
          <span class="dbm-filter-where">
            <ReInput
              v-model="filterWhere"
              class="dbm-mono"
              placeholder="例：status = 1 AND name LIKE 'a%'"
              clearable
              @keyup.enter="applyFilter"
            />
          </span>
        </section>
        <section class="dbm-filter-sec">
          <div class="dbm-filter-sec__head">
            <span class="dbm-filter-sec__title">全表搜索</span>
            <span class="dbm-filter-sec__hint">任意列包含关键词 · 与 WHERE 按 AND 组合</span>
          </div>
          <span class="dbm-filter-search">
            <ReIcon name="Search" :size="13" class="dbm-filter-search__icon" />
            <ReInput
              v-model="tableSearchQuery"
              data-testid="dbm-table-search"
              class="dbm-mono"
              placeholder="关键词（Enter 立即应用）"
              clearable
              @keyup.enter="applyFilter"
            />
          </span>
        </section>
        <section class="dbm-filter-sec">
          <div class="dbm-filter-sec__head">
            <span class="dbm-filter-sec__title">高级筛选</span>
            <span class="dbm-filter-sec__hint">列 + 运算符 + 值 · 多条按 AND 组合</span>
          </div>
          <div class="dbm-filter-list">
            <div
              v-for="(row, i) in filterDraft"
              :key="i"
              class="dbm-filter-row"
              :data-filter-row="i"
            >
              <ReSelect
                v-model="row.column"
                placeholder="列"
                style="width: 190px"
                filterable
              >
                <ReOption
                  v-for="c in filterColumns"
                  :key="c.name"
                  :label="columnOptionLabel(c)"
                  :value="c.name"
                />
              </ReSelect>
              <ReSelect
                v-model="row.op"
                placeholder="运算符"
                style="width: 140px"
              >
                <ReOption v-for="o in DB_FILTER_OPS" :key="o" :label="o" :value="o" />
              </ReSelect>
              <template v-if="dbFilterTakesNoValue(row.op)">
                <span class="dbm-filter-novalue">该运算符不需要值</span>
              </template>
              <template v-else>
                <ReInput
                  v-model="row.value"
                  :placeholder="dbFilterTakesMultipleValues(row.op) ? '多个值用逗号分隔' : '值'"
                  class="dbm-mono"
                />
                <ReInput
                  v-if="dbFilterNeedsValue2(row.op)"
                  v-model="row.value2"
                  placeholder="上界"
                  class="dbm-mono"
                />
              </template>
              <ReButton
                layout="square"
                type="danger"
                plain
                icon="Delete"
                tip="删除这一条条件"
                @click="filterDraft.splice(i, 1)"
              />
            </div>
            <ReEmpty v-if="filterDraft.length === 0" description="还没有条件，点「添加条件」开始" />
          </div>
          <ReButton
            icon="Plus"
            :show-text="true"
            @click="filterDraft.push({ column: '', op: '=', value: '', value2: '' })"
          >添加条件</ReButton>
        </section>
        <section v-if="activeFilters.length" class="dbm-filter-sec">
          <div class="dbm-filter-sec__head">
            <span class="dbm-filter-sec__title">已生效条件</span>
            <span class="dbm-filter-sec__hint">点 × 移除并立即重新查询</span>
          </div>
          <div class="dbm-filter-chips" data-testid="dbm-filter-chips">
            <span v-for="(f, i) in activeFilters" :key="i" class="dbm-filter-chip">
              <span class="dbm-filter-chip__text">{{ f.column }} {{ f.op }} {{ f.value }}{{ f.value2 ? ` AND ${f.value2}` : "" }}</span>
              <ReIcon name="Close" :size="12" class="dbm-filter-chip__close" @click="removeActiveFilter(i)" />
            </span>
          </div>
        </section>
      </div>
      <template #footer>
        <ReButton type="danger" plain icon="RefreshLeft" :show-text="true" data-testid="dbm-filter-clear" @click="clearDrawerFilters">清空条件</ReButton>
        <span class="dbm-filter-footer-spacer" />
        <ReButton :show-text="true" @click="filterDrawerOpen = false">关闭</ReButton>
        <ReButton type="primary" icon="Search" :show-text="true" data-testid="dbm-filter-apply" @click="applyDrawerFilters">应用并查询</ReButton>
      </template>
    </ReDrawer>

    <!-- 新建表弹窗：设计表网格（列 → 结构化入参），SQL 拼装在方言层，前端不拼 MySQL-only 语句 -->
    <CreateTableDialog
      v-model="createTableVisible"
      :database="newTableDatabase"
      :datasource-id="currentDatasourceId"
      @created="(db: string) => loadTables(db)"
    />

    <!-- 按数据库账号筛选可见库：凭据只保留在当前组件内存中。 -->
    <ReDialog v-model="credentialFilterVisible" title="按数据库账号筛选可见库" width="440px">
      <div class="dbm-create-form">
        <div class="dbm-form-item">
          <label>运行时数据源 Bean</label>
          <ReSelect v-model="credentialBeanId" placeholder="请选择 DataSource Bean" filterable :loading="credentialSourceLoading" data-testid="dbm-credential-bean">
            <ReOption v-for="source in dbSources" :key="source.id" :label="source.id" :value="source.id" />
          </ReSelect>
        </div>
        <div class="dbm-form-item">
          <label>数据库账号</label>
          <ReInput v-model="credentialDraft.username" placeholder="留空则使用数据源已配置账号" data-testid="dbm-credential-username" />
        </div>
        <div class="dbm-form-item">
          <label>数据库密码</label>
          <ReInput v-model="credentialDraft.password" type="password" show-password placeholder="请输入数据库密码" data-testid="dbm-credential-password" />
        </div>
        <p class="dbm-hint">账号仅用于本次连接与可见库筛选，不保存到数据源配置。</p>
      </div>
      <template #footer>
        <ReButton data-testid="dbm-credential-clear" @click="clearCredentialFilter">清除筛选</ReButton>
        <ReButton @click="credentialFilterVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="credentialFilterLoading" data-testid="dbm-credential-apply" @click="applyCredentialFilter">应用并刷新</ReButton>
      </template>
    </ReDialog>

    <!-- 新建数据库弹窗 -->
    <ReDialog v-model="createDbVisible" title="新建数据库" width="480px">
      <div class="dbm-create-form">
        <div class="dbm-form-item">
          <label>数据库名</label>
          <ReInput v-model="newDbName" placeholder="请输入数据库名" />
        </div>
        <div class="dbm-form-item">
          <label>字符集</label>
          <ReSelect v-model="newDbCharset" style="width: 100%">
            <ReOption label="utf8mb4" value="utf8mb4" />
            <ReOption label="utf8" value="utf8" />
            <ReOption label="gbk" value="gbk" />
            <ReOption label="latin1" value="latin1" />
          </ReSelect>
        </div>
        <div class="dbm-form-item">
          <label>排序规则</label>
          <ReInput v-model="newDbCollation" placeholder="如 utf8mb4_general_ci" />
        </div>
      </div>
      <template #footer>
        <ReButton @click="createDbVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="creatingDb" @click="createDatabase">创建</ReButton>
      </template>
    </ReDialog>

    <!-- 添加用户弹窗 -->
    <ReDialog v-model="createUserVisible" title="添加用户" width="520px">
      <div class="dbm-create-form">
        <div class="dbm-form-item">
          <label>用户名</label>
          <ReInput v-model="userForm.username" placeholder="请输入用户名" data-testid="dbm-user-username" />
        </div>
        <div class="dbm-form-item">
          <label>主机</label>
          <ReInput v-model="userForm.host" placeholder="如 localhost / %" data-testid="dbm-user-host" />
        </div>
        <div class="dbm-form-item">
          <label>密码</label>
          <ReInput v-model="userForm.password" type="password" show-password placeholder="请输入密码" data-testid="dbm-user-password" />
        </div>
        <div class="dbm-form-item">
          <label>确认密码</label>
          <ReInput v-model="userForm.confirmPassword" type="password" show-password placeholder="请再次输入密码" data-testid="dbm-user-confirm" />
        </div>
        <div class="dbm-form-item">
          <label>授予权限</label>
          <div class="dbm-user-grants">
            <ElCheckboxGroup v-model="userForm.grants">
              <label v-for="g in USER_GRANTS" :key="g" class="dbm-user-grant">
                <ElCheckbox :value="g" />
                <span>{{ g }}</span>
              </label>
            </ElCheckboxGroup>
          </div>
          <span class="dbm-hint">勾选后追加 <code>GRANT ... ON *.* TO 'user'@'host'</code></span>
        </div>
      </div>
      <template #footer>
        <ReButton @click="createUserVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="creatingUser" @click="createUser">创建</ReButton>
      </template>
    </ReDialog>

    <!-- 导入向导：七步流程（对齐 Navicat），具体交互全在 DbImportWizard 里 -->
    <DbImportWizard
      v-model="importVisible"
      :datasource-id="currentDatasourceId"
      :database="importDatabase"
      :table-name="importTableName"
      @done="onImportDone"
    />

    <!-- 导出向导：三步流程（格式与范围 → 过滤与排序 → 下载），交互全在 DbExportWizard 里 -->
    <DbExportWizard
      v-model="exportVisible"
      :datasource-id="currentDatasourceId"
      :database="exportDatabase"
      :table-name="exportTable"
    />

    <!-- 新增外键弹窗 -->
    <ReDialog v-model="fkDialogVisible" title="新增外键" width="560px">
      <div class="dbm-create-form">
        <div class="dbm-form-item">
          <label>约束名</label>
          <ReInput v-model="fkForm.name" class="dbm-mono" placeholder="例：fk_child_parent" />
        </div>
        <div class="dbm-form-item">
          <label>本表列</label>
          <ReSelect v-model="fkForm.column" filterable placeholder="选择列" style="width: 100%">
            <ReOption v-for="c in designTableColumns()" :key="c.name" :label="`${c.name} (${c.type})`" :value="c.name" />
          </ReSelect>
        </div>
        <div class="dbm-form-item">
          <label>引用表</label>
          <ReSelect v-model="fkForm.refTable" filterable placeholder="选择表" style="width: 100%">
            <ReOption
              v-for="t in tablesOf(activeTabObj?.database ?? '')"
              :key="t.name"
              :label="t.name"
              :value="t.name"
            />
          </ReSelect>
        </div>
        <div class="dbm-form-item">
          <label>引用列</label>
          <ReSelect v-model="fkForm.refColumn" filterable placeholder="选择列" style="width: 100%">
            <ReOption
              v-for="c in fkRefColumns"
              :key="c.name"
              :label="`${c.name} (${c.type})`"
              :value="c.name"
            />
          </ReSelect>
        </div>
        <div class="dbm-form-item">
          <label>ON UPDATE</label>
          <ReSelect v-model="fkForm.onUpdate" style="width: 100%">
            <ReOption v-for="a in FK_ACTIONS" :key="'u' + a" :label="a" :value="a" />
          </ReSelect>
        </div>
        <div class="dbm-form-item">
          <label>ON DELETE</label>
          <ReSelect v-model="fkForm.onDelete" style="width: 100%">
            <ReOption v-for="a in FK_ACTIONS" :key="'d' + a" :label="a" :value="a" />
          </ReSelect>
        </div>
      </div>
      <template #footer>
        <ReButton @click="fkDialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="fkSaving" @click="submitAddForeignKey">创建</ReButton>
      </template>
    </ReDialog>
  </div>

  <!-- 编辑/新增行弹窗 -->
  <ReDialog v-model="rowDialogVisible" :title="rowDialogMode === 'edit' ? '编辑行' : '新增行'" width="50%">
    <ReForm label-width="180px">
      <ReFormItem v-for="col in tableData.columns" :key="col" :label="col">
        <span v-if="rowDialogMode === 'add' && isAutoIncrement(col)" class="dbm-auto-hint">自增，留空自动生成</span>
        <ReInputNumber v-else-if="isNumericCol(col)" v-model="rowForm[col]" :placeholder="`输入 ${col}`" style="width: 100%" />
        <DbTemporalEditor
          v-else-if="temporalKindOf(col, rowForm[col])"
          :type="columnTypes.get(col)"
          :model-value="rowForm[col]"
          clearable
          @update:model-value="rowForm[col] = $event"
        />
        <ReInput v-else-if="longTextColumns.has(col)" v-model="rowForm[col]" type="textarea" :rows="3" :placeholder="`输入 ${col}`" />
        <ReInput v-else v-model="rowForm[col]" :placeholder="`输入 ${col}`" />
      </ReFormItem>
    </ReForm>
    <template #footer>
      <ReButton @click="rowDialogVisible = false">取消</ReButton>
      <ReButton type="primary" :loading="rowSaving" @click="saveRow">保存</ReButton>
    </template>
  </ReDialog>

  <!-- 新增/修改列弹窗：属性维度对齐 Navicat「列属性」页 -->
  <ReDialog
    v-model="columnDialogVisible"
    :title="columnDialogMode === 'add' ? '新增列' : '修改列'"
    width="640px"
  >
    <div class="dbm-create-form">
      <div class="dbm-form-item">
        <label>列名</label>
        <ReInput v-model="columnForm.columnName" :disabled="columnDialogMode === 'edit'" placeholder="请输入列名" />
      </div>
      <div class="dbm-form-item">
        <label>类型</label>
        <ReSelect v-model="columnForm.type" filterable :options="columnTypeSelectOptions" />
      </div>
      <div v-if="columnNeedsSize" class="dbm-form-item">
        <label>长度</label>
        <ReInputNumber v-model="columnForm.size" :min="1" :max="65535" controls-position="right" />
      </div>
      <div v-if="columnAllowsScale" class="dbm-form-item">
        <label>小数位</label>
        <ReInputNumber v-model="columnForm.scale" :min="0" :max="30" controls-position="right" />
      </div>
      <div v-if="columnAllowsUnsigned" class="dbm-form-item">
        <label>无符号</label>
        <BooleanSegmented v-model="columnForm.unsigned" aria-label="无符号" />
      </div>
      <div
        v-if="columnForm.unsigned && columnForm.type !== 'FLOAT' && columnForm.type !== 'DOUBLE'"
        class="dbm-form-item"
      >
        <label>补零</label>
        <BooleanSegmented v-model="columnForm.zerofill" aria-label="补零" />
      </div>
      <div v-if="columnIsEnum" class="dbm-form-item">
        <label>{{ columnForm.type === "SET" ? "集合取值" : "枚举取值" }}</label>
        <ReInput
          v-model="columnForm.enumValues"
          type="textarea"
          :rows="3"
          placeholder="每行一个取值，也可用逗号分隔。例：待审&#10;通过&#10;驳回"
        />
      </div>
      <template v-if="columnIsChar">
        <div class="dbm-form-item">
          <label>字符集</label>
          <ReSelect
            v-model="columnForm.charset"
            filterable
            clearable
            placeholder="留空则跟随表"
            :options="charsetOptions"
            @update:model-value="onColumnCharsetChange"
          />
        </div>
        <div class="dbm-form-item">
          <label>排序规则</label>
          <ReSelect
            v-model="columnForm.collation"
            filterable
            clearable
            placeholder="留空则跟随表"
            :options="columnCollationOptions.map(c => ({ label: c.collation, value: c.collation }))"
          />
        </div>
      </template>
      <div class="dbm-form-item">
        <label>可空</label>
        <BooleanSegmented v-model="columnForm.nullable" aria-label="可空" />
      </div>
      <div v-if="columnAllowsUnsigned" class="dbm-form-item">
        <label>自动递增</label>
        <BooleanSegmented v-model="columnForm.autoIncrement" aria-label="自动递增" />
      </div>
      <div class="dbm-form-item">
        <label>默认值</label>
        <ReInput v-model="columnForm.defaultValue" placeholder="留空则不设置默认值" />
      </div>
      <div v-if="/DATE|TIME/.test(columnForm.type)" class="dbm-form-item">
        <label>自动更新</label>
        <ReSelect
          v-model="columnForm.onUpdate"
          :options="onUpdateOptions"
        />
      </div>
      <div class="dbm-form-item">
        <label>注释</label>
        <ReInput v-model="columnForm.comment" placeholder="列注释（可选）" />
      </div>
    </div>
    <template #footer>
      <ReButton @click="columnDialogVisible = false">取消</ReButton>
      <ReButton type="primary" @click="saveColumn">保存</ReButton>
    </template>
  </ReDialog>

  <!-- 新建索引弹窗：类型 / 列序 / 前缀长度 / 主键索引 -->
  <ReDialog v-model="indexDialogVisible" title="新建索引" width="600px">
    <div class="dbm-create-form">
      <div v-if="!indexForm.primary" class="dbm-form-item">
        <label>索引名</label>
        <ReInput v-model="indexForm.indexName" placeholder="请输入索引名" />
      </div>
      <div class="dbm-form-item">
        <label>索引类型</label>
        <ReSelect v-model="indexForm.indexType" :options="indexTypeOptions" />
      </div>
      <div class="dbm-form-item">
        <label>索引列</label>
        <div class="dbm-idx-cols">
          <ReSelect
            v-model="indexForm.columns"
            multiple
            placeholder="可多选；选择顺序即复合索引的列序"
            :options="designColumnOptions"
          />
          <div v-if="indexForm.columns.length > 1" class="dbm-idx-order">
            <span class="dbm-idx-order-label">列序</span>
            <span v-for="(c, i) in indexForm.columns" :key="c" class="dbm-idx-order-item">
              <span class="dbm-idx-order-no">{{ i + 1 }}</span>{{ c }}
              <button
                type="button"
                class="dbm-idx-order-move"
                aria-label="把该列上移"
                :disabled="i === 0"
                @click="moveIndexColumn(i, -1)"
              >
                <ReIcon name="ArrowUp" :size="11" />
              </button>
              <button
                type="button"
                class="dbm-idx-order-move"
                aria-label="把该列下移"
                :disabled="i === indexForm.columns.length - 1"
                @click="moveIndexColumn(i, 1)"
              >
                <ReIcon name="ArrowDown" :size="11" />
              </button>
            </span>
          </div>
        </div>
      </div>
      <div v-if="indexForm.columns.length > 0" class="dbm-form-item">
        <label>前缀长度</label>
        <div class="dbm-idx-prefix">
          <div v-for="(c, i) in indexForm.columns" :key="c" class="dbm-idx-prefix-row">
            <span class="dbm-idx-order-no">{{ i + 1 }}</span>
            <span class="dbm-mono dbm-idx-prefix-name">{{ c }}</span>
            <ReInputNumber
              v-model="indexForm.prefixes[i]"
              :min="0"
              :max="3072"
              size="small"
              controls-position="right"
            />
          </div>
          <span class="dbm-hint">0 表示整列（仅字符 / 二进制列可用前缀）</span>
        </div>
      </div>
      <div v-if="!indexForm.primary" class="dbm-form-item">
        <label>唯一索引</label>
        <BooleanSegmented v-model="indexForm.unique" aria-label="唯一索引" />
      </div>
      <div class="dbm-form-item">
        <label>设为主键</label>
        <BooleanSegmented v-model="indexForm.primary" aria-label="设为主键" />
      </div>
    </div>
      <template #footer>
        <ReButton @click="indexDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="saveIndex">{{ indexForm.primary ? "设为主键" : "创建" }}</ReButton>
      </template>
    </ReDialog>

    <!-- 查询参数弹窗：把脚本里的 ${name} 收集出来一次性填值后执行 -->
    <ReDialog v-model="paramDialogVisible" title="查询参数" width="520px">
      <div class="dbm-create-form">
        <div v-if="paramNames.length === 0" class="dbm-hint">
          当前脚本里没有 <code>${name}</code> 形式的占位符，无需填参数。
        </div>
        <div
          v-for="name in paramNames"
          :key="name"
          class="dbm-form-item dbm-params-row"
          :data-param-name="name"
        >
          <label>{{ name }}</label>
          <ReInput
            v-model="paramValues[name]"
            :placeholder="'${' + name + '}'"
          />
        </div>
      </div>
      <template #footer>
        <ReButton @click="paramDialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="runWithParams">执行</ReButton>
      </template>
    </ReDialog>

    <!-- 第九批 7.2：AI text2sql。生成结果只落预览区，点「应用到编辑器」才写 SQL，绝不自动执行 -->
    <ReDialog v-model="aiDialogVisible" title="AI 生成 SQL" width="640px">
      <div class="dbm-ai-body">
        <ReInput
          v-model="aiPrompt"
          type="textarea"
          :rows="4"
          placeholder="用自然语言描述要查的数据，例如：查每张表的行数"
        />
        <div class="dbm-ai-hint">
          <span>模型：{{ dbAi.model || '未识别' }}</span>
          <span v-if="aiContextHint" class="dbm-ai-ctx" :title="aiContextHint">结构上下文：{{ aiContextHint }}</span>
        </div>
        <pre v-if="aiSql" class="dbm-ai-sql" data-testid="dbm-ai-sql">{{ aiSql }}</pre>
      </div>
      <template #footer>
        <ReButton :loading="aiBusy" type="primary" @click="generateAiSql">生成 SQL</ReButton>
        <ReButton v-if="aiSql" type="success" @click="applyAiSql">应用到编辑器</ReButton>
      </template>
    </ReDialog>

  <!-- 表属性弹窗 -->
  <ReDialog v-model="optionsDialogVisible" title="表属性" width="560px">
    <div class="dbm-create-form">
      <div class="dbm-form-item">
        <label>存储引擎</label>
        <ReSelect v-model="optionsForm.engine" filterable :options="engineOptions" />
      </div>
      <div class="dbm-form-item">
        <label>字符集</label>
        <ReSelect
          v-model="optionsForm.charset"
          filterable
          clearable
          placeholder="留空则不改"
          :options="charsetOptions"
          @update:model-value="onOptionsCharsetChange"
        />
      </div>
      <div class="dbm-form-item">
        <label>排序规则</label>
        <ReSelect
          v-model="optionsForm.collation"
          filterable
          clearable
          placeholder="留空则不改"
          :options="optionsCollationOptions"
        />
      </div>
      <div class="dbm-form-item">
        <label>自增起始</label>
        <ReInputNumber v-model="optionsForm.autoIncrement" :min="1" placeholder="不设置则不改" />
      </div>
      <div class="dbm-form-item">
        <label>表注释</label>
        <ReInput v-model="optionsForm.comment" type="textarea" :rows="2" placeholder="表注释（可选）" />
      </div>
    </div>
    <template #footer>
      <ReButton @click="optionsDialogVisible = false">取消</ReButton>
      <ReButton type="primary" :loading="optionsSaving" @click="saveTableOptions">保存</ReButton>
    </template>
  </ReDialog>

  <!-- 主键设置弹窗 -->
  <ReDialog v-model="pkDialogVisible" title="设置主键" width="520px">
    <div class="dbm-pk-hint">
      按住列名拖动可调整顺序，<strong>顺序即复合主键的列序</strong>；不选任何列表示清除主键。
    </div>
    <ReSelect
      v-model="pkDialogColumns"
      multiple
      style="width: 100%"
      placeholder="选择构成主键的列"
      :options="designColumns.map(c => ({ label: c.name, value: c.name }))"
    />
    <div v-if="pkDialogColumns.length > 1" class="dbm-idx-order">
      <span class="dbm-idx-order-label">列序</span>
      <span v-for="(c, i) in pkDialogColumns" :key="c" class="dbm-idx-order-item">
        <span class="dbm-idx-order-no">{{ i + 1 }}</span>{{ c }}
        <button
          type="button"
          class="dbm-idx-order-move"
          aria-label="把该列上移"
          :disabled="i === 0"
          @click="movePkColumn(i, -1)"
        >
          <ReIcon name="ArrowUp" :size="11" />
        </button>
        <button
          type="button"
          class="dbm-idx-order-move"
          aria-label="把该列下移"
          :disabled="i === pkDialogColumns.length - 1"
          @click="movePkColumn(i, 1)"
        >
          <ReIcon name="ArrowDown" :size="11" />
        </button>
      </span>
    </div>
    <template #footer>
      <ReButton @click="pkDialogVisible = false">取消</ReButton>
      <ReButton type="primary" :loading="pkSaving" @click="savePrimaryKey">
        {{ pkDialogColumns.length === 0 ? '清除主键' : '保存主键' }}
      </ReButton>
    </template>
  </ReDialog>

    <!-- 建表语句弹窗 -->
    <ReDialog v-model="ddlVisible" title="建表语句" width="680px">
      <div class="dbm-create-form">
        <textarea class="dbm-sql-editor dbm-ddl" readonly :value="ddlText" />
      </div>
      <template #footer>
        <ReButton layout="square" type="primary" icon="CopyDocument" tip="复制建表语句" aria-label="复制建表语句" data-testid="dbm-copy-ddl" @click="copyText(ddlText)" />
      </template>
    </ReDialog>
  </template>

<script setup lang="ts">
/**
 * 数据库管理页
 *
 * 提供数据源/数据库/表/视图的浏览、SQL 查询执行、表结构查看与建表/删表操作。
 * @author CH
 * @since 4.0.0
 */
import { message } from "@repo/core";
import { dismissProcessTask, http, isProcessHostMounted, setProcessTaskActions } from "@repo/utils";
// 卡片视觉统一底座（16px 圆角/透明边框/双层投影，--dense 为 12px/10px 内距档）
import "@repo/ui/surface";
import { ref, computed, onMounted, onBeforeUnmount, reactive, watch, nextTick } from "vue";
import { ElCheckbox, ElCheckboxGroup } from "element-plus";
import { CopyDocument } from "@element-plus/icons-vue";
import ReButton from "@repo/ui/re-button";
import ReButtonGroup from "@repo/ui/re-button-group";
import type { ReButtonGroupOption } from "@repo/ui/re-button-group";
import ReDialog from "@repo/ui/re-dialog";
import ReDrawer from "@repo/ui/re-drawer";
import ReEmpty from "@repo/ui/re-empty";
import ReForm from "@repo/ui/re-form";
import ReIcon from "@repo/ui/re-icon";
import ReInput from "@repo/ui/re-input";
import ReInputNumber from "@repo/ui/re-input-number";
import RePagination from "@repo/ui/re-pagination";
import ReSearch from "@repo/ui/re-search";
import ReSelect from "@repo/ui/re-select";
import ReTree from "@repo/ui/re-tree";
import DsWincWorkbench from "../../components/console/winc/DsWincWorkbench.vue";
import { useWincFeatures } from "../../composables/useWincFeatures";
import ReSwitch from "../../components/console/ConsoleSwitch.vue";
import BooleanSegmented from "../../components/console/BooleanSegmented.vue";
import DesignColumnGrid from "../../components/console/DesignColumnGrid.vue";
import ErWorkspace from "../../components/console/ErWorkspace.vue";
import DbTemporalEditor from "../../components/console/DbTemporalEditor.vue";
import type { DesignColumnRow } from "../../components/console/designColumnModel";
// 类型分组与长度/小数位/UNSIGNED 适用范围：与「设计表」建表对话框共用一份
import { COLUMN_TYPE_GROUPS, SCALE_ALLOWED, SIZE_REQUIRED, UNSIGNED_ALLOWED, formatColumnTypeLabel } from "../../utils/columnTypes";
// 日期 / 时间列的形态识别：格内编辑与行弹窗共用同一份判定，避免两处漂移
import { resolveTemporalKind, toTemporalPickerValue } from "../../utils/dbTemporal";
import type { DbTemporalKind } from "../../utils/dbTemporal";
// 「管理台可见」类型判定：jdbc / clickhouse / duckdb / file（后端非 JDBC 只读分支）
import { isJdbcFamilyType, isDbManagerType, isFileTableType } from "../../jdbcTypes";
import ReTable from "@repo/ui/re-table";
import type { ReTableContextMenuItem } from "@repo/ui/re-table";
import ReContextMenu from "@repo/ui/re-context-menu";
import ReProgressDialog from "@repo/ui/re-progress-dialog";
import type { ReContextMenuItem } from "@repo/ui/re-context-menu";
import type { ProgressSnapshot } from "@repo/ui/re-progress-dialog";
import { ReFormItem, ReOption, ReRadioGroup, ReRadioButton } from "@repo/ui/re-kit";
import DbSqlEditor from "../../components/console/DbSqlEditor.vue";
import CreateTableDialog from "../../components/console/CreateTableDialog.vue";
import DbUserManagePanel from "../../components/console/DbUserManagePanel.vue";
import DbImportWizard from "../../components/console/DbImportWizard.vue";
import DbExportWizard from "../../components/console/DbExportWizard.vue";
import DbSchemaVersionPanel from "../../components/console/DbSchemaVersionPanel.vue";
import DsQueryTruncatedHint from "../../components/console/DsQueryTruncatedHint.vue";
// 数据源下拉走共享件：中文口径与停用项剔除规则全站一份
import { DatasourceSelect } from "@pages/datasource";
import type { CollectOption } from "@pages/datasource";
import { useRoute, useRouter, onBeforeRouteLeave } from "vue-router";
import type { LocationQueryRaw } from "vue-router";
import { ElMessageBox } from "element-plus";
import {
  fetchDbDatabases,
  fetchDbSources,
  fetchVisibleDbDatabases,
  type DbConnectionProperties,
  type DbSourceInfo,
  fetchDbTables,
  fetchTableColumns,
  fetchTableData,
  DB_FILTER_OPS,
  dbFilterNeedsValue2,
  dbFilterTakesNoValue,
  dbFilterTakesMultipleValues,
  fetchTableDdl,
  fetchForeignKeys,
  executeDbSql,
  dropDbTable,
  dropDbView,
  renameDbTable,
  createDbDatabase,
  dropDbDatabase,
  type DbTableInfo,
  type DbColumnInfo,
  type DbTableDataResult,
  type DbQueryResult,
  type DbForeignKeyInfo,
  fetchErDiagram,
  type DbErTable,
  type DbErRelation,
  compareDbStructure,
  fetchDbAiStatus,
  requestDbText2Sql,
  type DbAiStatus,
  dbDocumentFormats,
  downloadDbDocument,
  previewDbDocument,
  type DbDocumentFormat,
} from "../../api/manageConsoles";
import type { DataSourceInfo } from "@pages/datasource";
import type { Tab, TabDataSnapshot, DbTableClipboard } from "../../types/dbmTab";
import type {
  Column,
  ColumnPref,
  ColumnAttrSource,
  DesignRow,
  CellEditRecord,
  DataGridWidthApi,
  SyncDiffRow,
  StructureSyncLine,
} from "../../types/dbmTable";
import {
  DEFAULT_DATASOURCE,
  USER_GRANTS,
  EXPORT_MIME,
  COLUMN_PREF_KEY,
  WIDE_TABLE_AUTO_HIDE_MIN,
  MAX_FIXED_COLUMNS,
  designGridHeight,
  indexColumnDefs,
  FOREIGN_KEY_RULE,
  FK_ACTIONS,
  ON_UPDATE_OPTIONS,
  indexTypeOptions,
  BLOB_MODE_LABELS,
  STRING_LIKE_TYPE,
  MAX_CELL_UNDO,
  execTimeoutOptions,
  ER_LAYOUT_CHOICES,
  SYNC_KIND_LABELS,
  SYNC_EXTRA_KINDS,
  GROUP_ACTION_ORDER,
  GROUP_TYPE_ORDER,
  DOC_FORMAT_LABELS,
  DOC_TEMPLATE_LABELS,
  TAB_SNAPSHOT_MAX_AGE_MS,
  COL_WIDTH_MIN,
  COL_WIDTH_MAX,
  COPY_AUTO_CLOSE_MS,
} from "../../constants/dbmConstants";
import { columnTypeOptions } from "../../constants/dbmColumnType";
import { copyStepDefs } from "../../constants/dbmCopy";
import {
  GRID_MENU_TABLE,
  GRID_MENU_VIEW,
  buildTableMenuItems,
  buildDatabaseMenuItems,
  buildRootMenuItems,
  buildTabMenuItems,
  buildBlankMenuItems,
} from "../../constants/dbmMenu";
import { formatCellValue, isNullCell, isEmptyStringCell } from "../../utils/dbmCellFormat";
import { base64ToBytes, bytesToHex, bytesToText, sniffImageMime, formatBytes, bytesToBase64 } from "../../utils/dbmBinary";
import {
  objectNodeKey,
  categoryLabel,
  tableNodeKey,
  remarkKey,
  headerLabel,
  resultSetLabel,
  dbLabel,
  tabTitle,
  qualified,
  dsLabel,
} from "../../utils/dbmLabels";
import { normalizeColumnType } from "../../utils/dbmColumnType";
import { sqlLiteral, sqlWhereEq, sqlHighlight } from "../../utils/dbmSql";
import { describeResult, describeBatch } from "../../utils/dbmResult";
import { downloadText, promptValue, readGridAreaText, isTextEditingTarget, isDbmLoadingTarget } from "../../utils/dbmDom";
import { copyStepStateLabel } from "../../utils/dbmCopy";
import { normalizePrefixes, writeBackSilently } from "../../utils/dbmStructure";
import { documentErrorMessage } from "../../utils/dbmDocument";
import { legacyCopy } from "../../utils/clipboard";
import { useDbmTableFilters } from "../../composables/useDbmTableFilters";
import { useDbmPageFind } from "../../composables/useDbmPageFind";
import { useDbmSqlLibrary } from "../../composables/useDbmSqlLibrary";
import { useDbmExecutionTimeout } from "../../composables/useDbmExecutionTimeout";
import { useDbmDatasourceBootstrap } from "../../composables/useDbmDatasourceBootstrap";
import {
  updateDbCell,
  fetchDbIndexes,
  createDbIndex,
  dropDbIndex,
  truncateDbTable,
  addDbColumn,
  modifyDbColumn,
  dropDbColumn,
  DB_OBJECT_CATEGORIES,
  fetchDbObjectSummary,
  fetchDbObjects,
  fetchDbObjectDefinition,
  saveDbObject,
  dropDbObject,
  addDbForeignKey,
  dropDbForeignKey,
  type DbIndexInfo,
  type DbObjectCategory,
  type DbObjectInfo,
  type DbCollationItem,
  fetchDbTableOptions,
  updateDbTableOptions,
  fetchDbTableOptionValues,
  setDbTablePrimaryKey,
  copyDbTable,
  cancelDbCopy,
  fetchDbCopyTasks,
  type DbCopyTaskSnapshot,
} from "../../api/dbManageApi";
import {
  attachCopyListener,
  ensureDbCopyProcessBridge,
} from "../../utils/processBridge";
import {
  loadViewPref,
  saveViewPref,
  loadTablePref,
  saveTablePref,
  clearTablePref,
  pruneTablePrefs,
  resetAllPrefs,
} from "../../api/dbViewPref";
import {
  executeDbSqlBatch,
  scanSqlParams,
  beginDbTx,
  commitDbTx,
  rollbackDbTx,
  fetchDbTxStatus,
  type DbBatchResult,
  type DbStatementResult,
} from "../../api/dbQueryApi";

const route = useRoute();
const router = useRouter();

/**
 * 组件属性。
 *
 * <p>内嵌到数据源中心（{@link ScDataCenterView}）时由宿主传入 datasourceId，
 * 并跟随宿主左栏的选中项切换；独立路由（/db-manager）则回落到 URL 上的
 * datasourceId。两处都不传时用默认主数据源。</p>
 */
const props = withDefaults(
  defineProps<{
    /** 宿主持有的数据源 ID；优先级高于路由 query */
    datasourceId?: number;
    /** 内嵌模式：隐藏与宿主重复的数据源下拉，并按宿主的栅格撑满高度 */
    embedded?: boolean;
  }>(),
  { datasourceId: undefined, embedded: false },
);
const { embedded } = props;

/** 全屏模式（/db-manager/full 等 standalone 路由）：无应用外壳，高度应吃满视口 */
const isFullscreen = computed(() => route.meta?.standalone === true);

// 数据源
const datasources = ref<DataSourceInfo[]>([DEFAULT_DATASOURCE]);
const currentDatasourceId = ref<number>(DEFAULT_DATASOURCE.id ?? 0);
const currentDatasourceName = computed(() => {
  const ds = datasources.value.find(d => d.id === currentDatasourceId.value);
  return ds ? ds.name : DEFAULT_DATASOURCE.name;
});

/** 当前数据源是否为本地表格文件（type=file，只读浏览）。 */
const currentDatasourceType = computed(() => {
  const ds = datasources.value.find(d => d.id === currentDatasourceId.value);
  return ds ? String(ds.type || "").toLowerCase() : "";
});
const isCurrentFileTable = computed(() => isFileTableType(currentDatasourceType.value));

/**
 * 非 JDBC 的数据源类型：它们各自有专属管理页（Redis/Influx/Nacos…），
 * 混进本控制台的数据源下拉只会在切换后报「不支持的连接」。
 */
const MIDDLEWARE_DATASOURCE_TYPES = new Set([
  "redis", "influxdb", "neo4j", "nacos", "zookeeper", "etcd",
  "nginx", "prometheus", "mongodb", "skywalking", "elasticsearch", "kafka",
]);

/**
 * 数据源下拉选项。
 *
 * <p>副标题给类型与地址：台账里有十几项时，光看名字分不出是哪个库。</p>
 *
 * <p>可见口径 = JDBC 家族或 file 表格文件（{@link isDbManagerType}）：中间件有专属页，
 * 不进本下拉；file 虽非 JDBC，但后端有只读分支、文件名即表，纳入后可在同一棵树浏览，
 * 不再在本页静默回落到默认主库。排除名单仍保留为中间件兜底（与 isDbManagerType 同向）。</p>
 */
const datasourceOptions = computed<CollectOption[]>(() =>
  datasources.value
    // 本控制台只讲 JDBC 与本地文件表：Redis/Mongo/Nacos 这类中间件有自己的管理页，切过来会直接报错，
    // 所以这里按类型排除交集，而不是让用户先选到再看到一片红色错误。
    .filter(ds => !MIDDLEWARE_DATASOURCE_TYPES.has(String(ds.type || "").toLowerCase())
      && ((ds.id ?? 0) === 0 || isDbManagerType(ds.type)))
    .map(ds => {
      const parts = [ds.type, ds.database || ds.host].filter(Boolean);
      return {
        value: String(ds.id ?? 0),
        label: ds.name,
        description: parts.length ? parts.join(" · ") : "",
    };
  }),
);

/** 选中数据源：组件给的是字符串，这里转回 number —— 本页的 id 要直接喂给各 API */
function onDatasourcePick(value: string | number | (string | number)[] | null): void {
  const datasourceId = Number(Array.isArray(value) ? value[0] : value) || 0;
  if (datasourceId === currentDatasourceId.value) return;
  void (async () => {
    const objectTabs = tabs.value
      .filter(tab => tab.type === "object")
      .map(tab => tab.id);
    if (!await guardObjectDefinitions(objectTabs, "切换数据源前，请先处理未保存的定义。")) return;
    currentDatasourceId.value = datasourceId;
    syncDatasourceToUrl(datasourceId);
  })();
}

/**
 * 把当前选中的数据源写回地址栏（standalone 模式且非内嵌时）。
 *
 * <p>刷新后地址栏上的 datasourceId 仍在，直接从 URL 还原选中项 —— 不用重新点一次。
 * 走 router.replace 让路由层的 stringifyQuery 加密，地址栏里只见密文。
 * 内嵌模式下 URL 归宿主持有，这里不写。</p>
 */
function syncDatasourceToUrl(datasourceId: number): void {
  if (embedded) return;
  const target = Number(datasourceId) || 0;
  const existing = Number(route.query.datasourceId) || 0;
  if (target === existing) return;
  // 换数据源后旧表不再属于当前连接：表定位参数一并清掉，避免刷新去打开别库的同名表
  void router.replace({
    path: route.path,
    query: { ...withoutTableQuery(route.query), datasourceId: target },
  }).catch(() => {
    // 地址栏回写失败（如浏览器历史已关）不影响页面继续工作
  });
}

/** 去掉表定位参数（table/db）的查询对象，返回类型符合 LocationQueryRaw */
function withoutTableQuery(query: LocationQueryRaw): LocationQueryRaw {
  const next: LocationQueryRaw = {};
  for (const [key, value] of Object.entries(query)) {
    if (key === "table" || key === "db") continue;
    next[key] = value as LocationQueryRaw[string];
  }
  return next;
}

// 连接树
const databases = ref<string[]>([]);
/** 按库缓存表列表，避免展开第二个库时显示上一个库的表 */
const tablesByDb = reactive<Record<string, DbTableInfo[]>>({});

/**
 * 正在拉表列表的库。
 *
 * <p>展开库是懒加载（网络往返），此前展开后既没有占位也没有转圈：几百毫秒里
 * 子树是空的，看起来和「这个库没有表」一模一样。树上给出「加载中…」一行，
 * 用户才知道数据在路上。</p>
 */
const tablesLoading = reactive<Record<string, boolean>>({});
let datasourceGeneration = 0;
let treeRequestSequence = 0;
const tableRequestSequences = new Map<string, number>();
const objectSummaryRequestSequences = new Map<string, number>();
const objectListRequestSequences = new Map<string, number>();

function datasourceRequestIsCurrent(datasourceId: number, generation: number): boolean {
  return !dbmDisposed
    && datasourceGeneration === generation
    && currentDatasourceId.value === datasourceId;
}

function advanceDatasourceGeneration(): void {
  datasourceGeneration++;
  treeRequestSequence++;
  tableRequestSequences.clear();
  objectSummaryRequestSequences.clear();
  objectListRequestSequences.clear();
  Object.keys(tablesLoading).forEach(key => { tablesLoading[key] = false; });
  Object.keys(objectListLoading).forEach(key => { objectListLoading[key] = false; });
}

/* ==================== 数据库对象（存储过程 / 函数 / 触发器 / 事件） ==================== */

/** 每个库的四类对象清单 */
const objectsByDb = reactive<Record<string, Record<string, DbObjectInfo[]>>>({});
/** 每个库的四类对象计数（树节点角标） */
const objectCounts = reactive<Record<string, Record<string, number>>>({});
/** 某一类读不到时的原因（权限不足 / 内核无此概念），显示在节点上 */
const objectErrors = reactive<Record<string, Record<string, string>>>({});
/**
 * 正在拉清单的对象分类（键为 {@link objectNodeKey}）。
 *
 * <p>和 {@link tablesLoading} 同一个理由：展开是懒加载，没有占位的那几百毫秒
 * 看起来就是「这一类没有任何对象」。</p>
 */
const objectListLoading = reactive<Record<string, boolean>>({});

/** 拉取某库的对象清单与计数（展开分类节点时调用）。 */
async function loadDbObjects(db: string): Promise<void> {
  if (!db) return;
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  const requestKey = `${datasourceId}:${db}`;
  const requestSequence = (objectSummaryRequestSequences.get(requestKey) ?? 0) + 1;
  objectSummaryRequestSequences.set(requestKey, requestSequence);
  try {
    const summary = await fetchDbObjectSummary(datasourceId, db);
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || objectSummaryRequestSequences.get(requestKey) !== requestSequence) return;
    objectCounts[db] = summary.counts as unknown as Record<string, number>;
    objectErrors[db] = (summary.errors ?? {}) as unknown as Record<string, string>;
  } catch (e) {
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || objectSummaryRequestSequences.get(requestKey) !== requestSequence) return;
    objectCounts[db] = { procedure: 0, function: 0, trigger: 0, event: 0 };
    objectErrors[db] = {};
  }
}

/** 拉取某库某一类的对象清单。 */
async function loadDbObjectList(db: string, category: DbObjectCategory): Promise<void> {
  if (!db) return;
  if (!objectsByDb[db]) objectsByDb[db] = {};
  const key = objectNodeKey(db, category);
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  const requestKey = `${datasourceId}:${key}`;
  const requestSequence = (objectListRequestSequences.get(requestKey) ?? 0) + 1;
  objectListRequestSequences.set(requestKey, requestSequence);
  objectListLoading[key] = true;
  try {
    const objects = await fetchDbObjects(category, datasourceId, db);
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || objectListRequestSequences.get(requestKey) !== requestSequence) return;
    objectsByDb[db][category] = objects;
  } catch (e) {
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || objectListRequestSequences.get(requestKey) !== requestSequence) return;
    objectsByDb[db][category] = [];
    const hint = String((e as Error)?.message ?? e);
    if (!objectErrors[db]) objectErrors[db] = {};
    objectErrors[db][category] = hint;
  } finally {
    if (datasourceRequestIsCurrent(datasourceId, generation)
      && objectListRequestSequences.get(requestKey) === requestSequence) {
      objectListLoading[key] = false;
    }
  }
}

/** 某库某一类的对象清单 */
function objectsOf(db: string, category: DbObjectCategory): DbObjectInfo[] {
  return objectsByDb[db]?.[category] ?? [];
}

/** 某库某一类的对象数（清单未拉时回落到计数接口的值） */
function objectCountOf(db: string, category: DbObjectCategory): number {
  const loaded = objectsByDb[db]?.[category];
  if (loaded) return loaded.length;
  return objectCounts[db]?.[category] ?? 0;
}

/** 某库某一类的读取错误 */
function objectErrorOf(db: string, category: DbObjectCategory): string {
  return objectErrors[db]?.[category] ?? "";
}


/** 分类节点是否展开（用 dbm-tree 的箭头判断，避免与表节点状态混在一起） */
function objectNodeExpanded(db: string, category: DbObjectCategory): boolean {
  return expandedObjects.value.has(objectNodeKey(db, category));
}

/** 已展开的对象分类节点 */
const expandedObjects = ref(new Set<string>());

/**
 * 展开/收起对象分类节点：展开时才拉清单（避免每个库都打 4 个请求）。
 */
async function toggleObjectNode(db: string, category: DbObjectCategory): Promise<void> {
  const key = objectNodeKey(db, category);
  if (expandedObjects.value.has(key)) {
    expandedObjects.value.delete(key);
  } else {
    expandedObjects.value.add(key);
    await loadDbObjectList(db, category);
  }
  expandedObjects.value = new Set(expandedObjects.value);
}

/** 对象页签正在编辑的定义 */
interface ObjectDefinitionState {
  datasourceId: number;
  definition: string;
  savedDefinition: string;
  dirty: boolean;
  loading: boolean;
  saving: boolean;
  deleting: boolean;
  requestId: number;
}

/** 每个对象页签各自持有工作副本与已保存基线。 */
const objectDefinitionStates = reactive(new Map<string, ObjectDefinitionState>());
const objectDefinitionGuards = new Set<string>();
function objectState(tabId = activeTab.value): ObjectDefinitionState | undefined {
  return objectDefinitionStates.get(tabId);
}
const objectDefinition = computed({
  get: () => objectState()?.definition ?? "",
  set: (definition: string) => {
    const state = objectState();
    if (!state || state.deleting) return;
    state.definition = definition;
    state.dirty = definition !== state.savedDefinition;
  },
});
const objectDirty = computed(() => !!objectState()?.dirty);
const anyObjectDefinitionDirty = computed(() => [...objectDefinitionStates.values()].some(state => state.dirty));
const hasPendingObjectDefinition = computed(() => [...objectDefinitionStates.values()].some(state => state.dirty || state.saving || state.deleting));
const objectLoading = computed(() => !!objectState()?.loading);
const objectSaving = computed(() => !!objectState()?.saving);
const objectDeleting = computed(() => !!objectState()?.deleting);

/**
 * 打开对象定义页签。
 *
 * @param category 类别
 * @param name 对象名（新建时为空）
 * @param db 所属库
 */
async function guardObjectDefinition(tabId: string, action: string): Promise<boolean> {
  const state = objectState(tabId);
  if (state?.saving || state?.deleting) return false;
  if (!state?.dirty) return true;
  return guardObjectDefinitions([tabId], action);
}

async function guardObjectDefinitions(tabIds: string[], action: string): Promise<boolean> {
  const candidates = [...new Set(tabIds)]
    .map(tabId => ({ tabId, state: objectState(tabId) }))
    .filter((entry): entry is { tabId: string; state: ObjectDefinitionState } => !!entry.state);
  if (candidates.some(({ state }) => state.saving || state.deleting)) return false;
  const pending = candidates.filter(({ state }) => state.dirty);
  if (pending.length === 0) return true;
  if (pending.some(({ tabId, state }) => state.saving || state.deleting || objectDefinitionGuards.has(tabId))) return false;
  pending.forEach(({ tabId }) => objectDefinitionGuards.add(tabId));
  try {
    const names = pending
      .map(({ tabId }) => tabs.value.find(tab => tab.id === tabId)?.title ?? "对象定义")
      .join("、");
    let choice: "save" | "discard";
    try {
      await ElMessageBox.confirm(
        `以下定义有未保存的修改：${names}。${action}`,
        "未保存的对象定义",
        {
          confirmButtonText: "保存并继续",
          cancelButtonText: "放弃修改",
          distinguishCancelAndClose: true,
          closeOnClickModal: false,
          type: "warning",
        },
      );
      choice = "save";
    } catch (e) {
      if (e !== "cancel") return false;
      choice = "discard";
    }
    if (pending.some(({ tabId, state }) => objectDefinitionStates.get(tabId) !== state || state.saving || state.deleting)) return false;
    if (choice === "save") {
      for (const { tabId, state } of pending) {
        if (!await saveObjectDefinition(tabId) || state.dirty) return false;
      }
      return true;
    }
    for (const { state } of pending) {
      state.definition = state.savedDefinition;
      state.dirty = false;
    }
    return true;
  } finally {
    pending.forEach(({ tabId }) => objectDefinitionGuards.delete(tabId));
  }
}

async function openObjectDefinition(category: DbObjectCategory, name: string, db: string): Promise<void> {
  const tab: Tab = {
    id: `${category}:${db}.${name}`,
    type: "object",
    title: name ? `${name}` : `新建${categoryLabel(category)}`,
    database: db,
    objectCategory: category,
    objectName: name,
  };
  const existing = tabs.value.find(t => t.id === tab.id);
  if (!await guardObjectDefinitionBeforeSwitch(tab.id, "打开其他对象定义前，")) return;
  if (!existing) {
    tabs.value.push(tab);
  }
  activeTab.value = tab.id;
  if (objectDefinitionStates.has(tab.id)) return;
  const initialState: ObjectDefinitionState = {
    datasourceId: currentDatasourceId.value,
    definition: "",
    savedDefinition: "",
    dirty: false,
    loading: !!name,
    saving: false,
    deleting: false,
    requestId: 0,
  };
  objectDefinitionStates.set(tab.id, initialState);
  // Reactive Map 会代理对象值；后续身份比较统一使用 Map 返回的代理。
  const state = objectDefinitionStates.get(tab.id)!;
  if (name) {
    const datasourceId = currentDatasourceId.value;
    const requestId = ++state.requestId;
    try {
      const definition = await fetchDbObjectDefinition(category, name, datasourceId, db);
      if (state.requestId !== requestId || objectDefinitionStates.get(tab.id) !== state
        || currentDatasourceId.value !== datasourceId
        || !tabs.value.some(item => item.id === tab.id)) return;
      state.definition = definition;
      state.savedDefinition = definition;
    } catch (e) {
      if (state.requestId === requestId && objectDefinitionStates.get(tab.id) === state
        && currentDatasourceId.value === datasourceId) {
        message.error(`读取定义失败: ${String((e as Error)?.message ?? e)}`);
      }
    } finally {
      if (state.requestId === requestId) state.loading = false;
    }
  } else {
    const definition = objectTemplateOf(category, db);
    state.definition = definition;
    state.savedDefinition = definition;
  }
}

/** 当前页签离开前的对象守卫；非对象页签或仍留在当前对象时不提示。 */
async function guardObjectDefinitionBeforeSwitch(nextTabId: string, action: string): Promise<boolean> {
  const current = activeTabObj.value;
  if (!current || current.type !== "object" || current.id === nextTabId) return true;
  return guardObjectDefinition(current.id, action);
}


/**
 * 对象页签的标题。
 *
 * <p>放computed 而不是写在模板表达式里：模板里既不能用 TypeScript 的非空断言
 * {@code !}，也不适合拼多段逻辑。vue-tsc 不报错但 Babel 会在编译期炸掉，
 * 表现为页面整块白屏、树节点一个都不渲染。</p>
 */
const objectTabTitle = computed(() => {
  const tab = activeTabObj.value;
  if (tab?.objectName) {
    return `定义 ${tab.objectName}`;
  }
  return `新建${tab?.objectCategory ? categoryLabel(tab.objectCategory) : "对象"}`;
});

/**
 * 新建对象的默认骨架。
 *
 * <p>两点必须注意：</p>
 * <ol>
 *   <li><b>反引号里只能包名字</b>：写成 {@code `db.p_new`} 会把点号写进对象名 ——
 *       内核会建出一个名字真叫 {@code db.p_new} 的对象。库由会话定位
 *       （保存请求已带 database，后端会先 USE）。</li>
 *   <li><b>不要拿占位词当库名</b>：早先写死字面量 {@code db}，用户直接保存会得到
 *       {@code Access denied … to database 'information_schema'} 这种与上下文无关的权限错误。</li>
 * </ol>
 *
 * @param category 类别
 * @param db 目标库名
 * @returns 完整 DDL 骨架
 */
function objectTemplateOf(category: DbObjectCategory, db: string): string {
  const quoted = (n: string): string => `\`${n}\``;
  const table = tablesOf(db)[0]?.name;
  switch (category) {
    case "procedure":
      return `CREATE PROCEDURE ${quoted("p_new")}()\nBEGIN\n  SELECT 1;\nEND`;
    case "function":
      return `CREATE FUNCTION ${quoted("f_new")}(p INT) RETURNS INT DETERMINISTIC\nBEGIN\n  RETURN p;\nEND`;
    case "trigger":
      return table
        ? `-- 作用表：${table}\nCREATE TRIGGER ${quoted("tg_new")} BEFORE INSERT ON ${quoted(table)}\nFOR EACH ROW\nBEGIN\n  SET NEW.id = NEW.id;\nEND`
        : `-- 先在左侧展开本库，这里会自动填入第一张表名\nCREATE TRIGGER ${quoted("tg_new")} BEFORE INSERT ON ${quoted("your_table")}\nFOR EACH ROW\nBEGIN\nEND`;
    default:
      return `CREATE EVENT ${quoted("ev_new")} ON SCHEDULE EVERY 1 DAY\nDO\n  SELECT 1`;
  }
}

/**
 * 保存对象定义（存在同名则先删后建）。
 */
async function saveObjectDefinition(tabId = activeTab.value): Promise<boolean> {
  const tab = tabs.value.find(item => item.id === tabId);
  const state = objectState(tabId);
  if (!tab || tab.type !== "object" || !tab.objectCategory) return false;
  if (!state) return false;
  if (state.saving) return false;
  if (objectDefinitionStates.get(tabId) !== state) return false;
  const submittedDefinition = state.definition;
  const definition = submittedDefinition.trim();
  if (!definition) {
    message.warning("定义不能为空");
    return false;
  }
  const datasourceId = state.datasourceId;
  state.saving = true;
  try {
    await saveDbObject(
      tab.objectCategory,
      definition,
      { datasourceId, database: tab.database },
      true
    );
    if (objectDefinitionStates.get(tabId) !== state) return false;
    message.success("已保存");
    state.savedDefinition = submittedDefinition;
    state.dirty = state.definition !== submittedDefinition;
    if (tab.database && currentDatasourceId.value === datasourceId) {
      await loadDbObjects(tab.database);
      await loadDbObjectList(tab.database, tab.objectCategory);
    }
    return true;
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
    return false;
  } finally {
    state.saving = false;
  }
}

/**
 * 删除当前对象。
 */
async function deleteCurrentObject(): Promise<void> {
  const tab = activeTabObj.value;
  if (!tab || tab.type !== "object" || !tab.objectCategory || !tab.objectName) return;
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  const state = objectDefinitionStates.get(tab.id);
  if (!state) return;
  if (!await guardObjectDefinition(tab.id, "删除此对象前，请先处理未保存的定义。")) return;
  if (!datasourceRequestIsCurrent(datasourceId, generation)
    || objectDefinitionStates.get(tab.id) !== state
    || !tabs.value.includes(tab)) return;
  state.deleting = true;
  try {
    try {
      await message.confirm(`确定删除 ${categoryLabel(tab.objectCategory)}「${tab.objectName}」？`, "确认删除");
    } catch {
      return;
    }
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || objectDefinitionStates.get(tab.id) !== state
      || !tabs.value.includes(tab)) return;
    await dropDbObject(
      tab.objectCategory,
      tab.objectName,
      { datasourceId, database: tab.database },
      true
    );
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || objectDefinitionStates.get(tab.id) !== state
      || !tabs.value.includes(tab)) return;
    message.success("已删除");
    if (tab.database) {
      await loadDbObjects(tab.database);
      if (datasourceRequestIsCurrent(datasourceId, generation)) {
        await loadDbObjectList(tab.database, tab.objectCategory);
      }
    }
    if (datasourceRequestIsCurrent(datasourceId, generation)
      && objectDefinitionStates.get(tab.id) === state
      && tabs.value.includes(tab)) {
      await closeTab(tab.id, true);
    }
  } catch (e) {
    if (datasourceRequestIsCurrent(datasourceId, generation)) {
      message.error(`删除失败: ${String((e as Error)?.message ?? e)}`);
    }
  } finally {
    state.deleting = false;
  }
}
/** 当前选中的库，跨库查看数据/执行 SQL 都以它为准 */
const activeDatabase = ref("");
const expandedNodes = ref(new Set<string>(["root"]));

// ==================== 树：表展开字段 ====================
/** 已展开的表节点（db.table） */
const expandedTables = ref(new Set<string>());
/** 表字段缓存（展开表时懒加载） */
const tableColumnsCache = reactive<Record<string, DbColumnInfo[]>>({});
/** 正在拉字段的表（键为 {@link tableNodeKey}），树上给「加载中…」占位 */
const columnLoading = reactive<Record<string, boolean>>({});

// ==================== 树：搜索过滤 ====================
/** 侧栏搜索词：命中库 / 表 / 视图 / 字段名与备注 */
const treeQuery = ref("");
/** 空表筛选：all=全部 / empty=仅空表 / nonempty=仅非空表（行数已知时生效；未知行数不误伤） */
const treeEmptyFilter = ref<"all" | "empty" | "nonempty">("all");
/** 搜索框引用：活动栏的「搜索」图标把焦点交给它，不另造一套搜索弹层 */
const treeSearchRef = ref<HTMLInputElement | null>(null);
/** 活动栏搜索入口：树被隐藏时先展开，再把焦点落到搜索框 */
function focusTreeSearch(): void {
  showSidebar.value = true;
  void nextTick(() => treeSearchRef.value?.focus());
}
/** 归一化后的搜索词（空串表示不过滤）。用 computed 收口：一次搜索每帧只 trim+lowercase 一遍，
 *  而不是在每个库 / 表 / 视图 / 字段的 treeHit 调用里重复计算（旧实现 treeKeyword() 被高频调
 *  用，每次都对原始 query 重新 trim().toLowerCase()）。 */
const treeKeywordNorm = computed<string>(() => treeQuery.value.trim().toLowerCase());
function treeKeyword(): string {
  return treeKeywordNorm.value;
}
/** 任一段文本命中搜索词（无搜索词恒命中）。改为两个具名参数：旧 `...texts` 每次调用都分配
 *  一个数组再 `.some()` 建闭包，树里上千节点逐个判定时是可观的临时对象压力。 */
function treeHit(a?: string | undefined | null, b?: string | undefined | null): boolean {
  const q = treeKeywordNorm.value;
  if (!q) return true;
  if (a && a.toLowerCase().includes(q)) return true;
  if (b && b.toLowerCase().includes(q)) return true;
  return false;
}
/**
 * 搜索中强制展开：只影响渲染，不写回 expandedNodes / expandedTables，
 * 清空搜索后树回到原来的展开状态。
 * @param key 节点键（db:xxx）
 */
function treeOpen(key: string): boolean {
  return expandedNodes.value.has(key) || !!treeKeyword();
}
/**
 * 表 / 视图节点是否展开。搜索中只自动展开「字段已加载」的表：
 * 字段还没拉过的表强行展开是一段空白，反而像加载失败。
 * @param db 库名
 * @param table 表或视图名
 */
function tableOpen(db: string, table: string): boolean {
  if (expandedTables.value.has(db + "." + table)) return true;
  return !!treeKeyword() && columnsOf(db, table).length > 0;
}
/**
 * 库节点是否保留：库名命中则整库保留，否则看库内的表 / 视图 / 已加载字段是否命中
 * @param db 库名
 */
function treeDbVisible(db: string): boolean {
  if (!treeKeyword() && treeEmptyFilter.value === "all") return true;
  if (treeHit(db)) return true;
  return getTablesForDb(db).some(t => tablePassesEmptyFilter(db, t.name) && (treeHit(t.name, t.remark) || columnsOf(db, t.name).some(c => treeHit(c.name, c.remark))));
}
/** 空表筛选判定：行数未知时不隐藏（避免把没展开过的表误当空表藏掉） */
function tablePassesEmptyFilter(db: string, table: string): boolean {
  if (treeEmptyFilter.value === "all") return true;
  const count = tableRowCounts.value[db + '.' + table];
  if (count === undefined) return true;
  return treeEmptyFilter.value === "empty" ? count === 0 : count > 0;
}
/**
 * 搜索过滤后的表清单（库名命中时不过滤）
 * @param db 库名
 */
function treeTables(db: string): DbTableInfo[] {
  const list = tablesOf(db);
  const byEmpty = list.filter(t => tablePassesEmptyFilter(db, t.name));
  if (treeHit(db)) return byEmpty;
  return byEmpty.filter(t => treeHit(t.name, t.remark) || columnsOf(db, t.name).some(c => treeHit(c.name, c.remark)));
}
/**
 * 搜索过滤后的视图清单（库名命中时不过滤）
 * @param db 库名
 */
function treeViews(db: string): DbTableInfo[] {
  const list = viewsOf(db);
  if (treeHit(db)) return list;
  return list.filter(t => treeHit(t.name, t.remark) || columnsOf(db, t.name).some(c => treeHit(c.name, c.remark)));
}
/**
 * 搜索过滤后的对象清单（存储过程 / 函数 / 触发器 / 事件）
 * @param db 库名
 * @param category 对象分类
 */
function treeObjectsOf(db: string, category: DbObjectCategory): DbObjectInfo[] {
  const list = objectsOf(db, category);
  if (treeHit(db)) return list;
  return list.filter(o => treeHit(o.name, o.definer));
}


/**
 * 展开/收起表节点并懒加载字段
 * @param table 表名
 * @param db    库名
 */
async function toggleTable(table: string, db: string): Promise<void> {
  const key = tableNodeKey(db, table);
  if (expandedTables.value.has(key)) {
    expandedTables.value.delete(key);
    return;
  }
  expandedTables.value.add(key);
  void ensureTableRowCount(db, table);
  if (!tableColumnsCache[key]) {
    tableColumnsCache[key] = [];
    columnLoading[key] = true;
    try {
      // 与数据网格共用同一份列元数据缓存：刚浏览过的表再展开字段时不再重新请求
      tableColumnsCache[key] = await loadTableColumnsCached(db, table);
    } catch (e) {
      message.error(`加载字段失败: ${String((e as Error)?.message ?? e)}`);
    } finally {
      columnLoading[key] = false;
    }
  }
}

/**
 * 已加载的表字段
 * @param db    库名
 * @param table 表名
 */
function columnsOf(db: string, table: string): DbColumnInfo[] {
  const treeColumns = tableColumnsCache[tableNodeKey(db, table)];
  if (treeColumns?.length) return treeColumns;
  return tableMetaCache.get(tableMetaKey(db, table)) || treeColumns || [];
}

/**
 * 表节点行数徽标缓存：键 = {@code 库.表}，值 = 行数（缺失 = 还没取过）。
 *
 * <p>取一次总数是全表扫描（COUNT(*)/COUNT(1)），懒加载 + 缓存防止每次展开
 * 树都要打一遍；表数据页签打开 / 刷新时顺带刷新（数据可能已经变了）。</p>
 */
const tableRowCounts = ref<Record<string, number>>({});

/** 行数徽标请求是否在途：防止同表连点展开时并发打两遍 COUNT */
const tableRowCountLoading = ref<Record<string, boolean>>({});

/**
 * 懒加载某张表的行数（仅当还没有缓存时）。
 *
 * @param db    库名
 * @param table 表名
 */
async function ensureTableRowCount(db: string, table: string): Promise<void> {
  const key = tableNodeKey(db, table);
  if (key in tableRowCounts.value || tableRowCountLoading.value[key]) return;
  tableRowCountLoading.value[key] = true;
  try {
    // countTotal=true 只求 total，pageSize=1 不拖整页数据：
    // 后端按 count 参数跳过 COUNT 的时机是相反的 —— count=true 才会算总数
    const result = await fetchTableData(table, 1, 1, undefined, undefined, currentDatasourceId.value, db, true);
    if (result.total !== undefined) {
      // 0 也缓存：空表也是「已知行数」，否则每次展开都重复打一遍 COUNT
      tableRowCounts.value[key] = result.total;
    }
  } catch {
    // 行数是锦上添花的装饰，失败静默：树不能因为 COUNT 挂了就用不了
  } finally {
    tableRowCountLoading.value[key] = false;
  }
}

/**
 * 主动刷新某张表的行数徽标（表数据页签打开 / 数据刷新时调用）。
 *
 * @param db    库名
 * @param table 表名
 */
function refreshTableRowCount(db: string, table: string): void {
  delete tableRowCounts.value[tableNodeKey(db, table)];
  void ensureTableRowCount(db, table);
}
const activeTable = ref<string>("");

// 标签页
const tabs = ref<Tab[]>([]);
const activeTab = ref<string>("");
const activeTabObj = computed(() => tabs.value.find(t => t.id === activeTab.value));

/**
 * 页签切换统一维护地址栏里的表定位。
 *
 * <p>只在「表页签」时写 {@code db}/{@code table}（刷新/分享能回到同一张表），
 * 切到查询 / 结构 / 用户等其他页签即清掉，避免刷新后弹回旧表。
 * 放在这里而不是每个 opener 里，是因为打开页签的入口有七八处。</p>
 */
watch(activeTabObj, (tab) => {
  if (!tab) {
    return;
  }
  if (tab.type === "table" && tab.tableName) {
    syncTableToUrl(tab.tableName, tab.database || "");
  } else {
    clearTableFromUrl();
  }
});

/**
 * 「大纲」面板的数据：当前表页签的字段清单。
 *
 * <p>与 Winc 的大纲同位（ReLayout 的 #panel 折叠位）。只有 table 页签有字段可列，
 * 查询 / 设计 / ER 等页签返回 null，面板显示引导文案。</p>
 */
const outlineTab = computed(() =>
  activeTabObj.value?.type === "table" && activeTabObj.value.tableName && activeTabObj.value.database
    ? activeTabObj.value
    : null,
);

/** 切到表页签时补拉列缓存（表数据加载通常已顺带取过，这里只兜底） */
watch(
  () => (outlineTab.value ? `${outlineTab.value.database}\u0000${outlineTab.value.tableName}` : ""),
  (key) => {
    const tab = outlineTab.value;
    if (!key || !tab?.database || !tab.tableName) return;
    if (!columnsOf(tab.database, tab.tableName).length) void loadTableColumnsCached(tab.database, tab.tableName);
  },
  { immediate: true },
);

const outlineNodes = computed(() =>
  outlineTab.value?.database && outlineTab.value.tableName
    ? columnsOf(outlineTab.value.database, outlineTab.value.tableName).map(column => ({
        id: column.name,
        label: column.name,
        type: column.type,
        pk: column.isPrimaryKey === true,
      }))
    : [],
);

/**
 * 当前查询标签的 SQL 绑定项。
 *
 * <p>{@link Tab#sql} 为可选字段，而 {@code DbSqlEditor} 的 v-model 契约为必填
 * {@code string}，此处以空串兜底并在写入时回填到当前标签，避免可选值直接参与双向绑定。
 *
 * @return 查询标签 SQL 的可读写计算属性
 */
const activeSqlModel = computed<string>({
  get: () => activeTabObj.value?.sql ?? "",
  set: (v: string) => {
    const t = activeTabObj.value;
    if (t) {
      t.sql = v;
    }
  },
});

// 表数据
/**
 * 视图偏好（F5：从本地存储恢复，见 dbViewPref.ts）。
 *
 * <p>声明放在这里而不是紧贴使用处：{@code tableData.pageSize} 在下面就要用到它，
 * 放到使用处后面会变成「先用后声明」。</p>
 *
 * <p>整体读一次、各字段取用 —— 这样「某个字段被写坏」只影响那一个字段，
 * 不会把整份偏好一起拖成默认值。</p>
 */
const viewPref = loadViewPref();

const tableData = reactive<DbTableDataResult>({ columns: [], rows: [], total: 0, page: 1, pageSize: viewPref.pageSize });

/**
 * 逐页翻模式（不统计总数）下「是否还有下一页」。
 *
 * <p>不能只看「本页是否装满」：装满也可能是最后一页，按 {@code rows.length < pageSize}
 * 判末页会把下一页按钮留成可点，点过去得到一张空表，用户以为数据被删了。
 * 这里把判定收成一处，并在真翻到空页时自动退回上一页（见 {@code loadTableData}），
 * 让「不统计总数」与「统计总数」两种模式的翻页手感一致。</p>
 */
const tableHasNext = ref(true);

/**
 * 最近一次表数据加载耗时（毫秒）。
 *
 * <p>只在「请求真正生效」时更新：过期响应（seq 不匹配）不计数，
 * 否则切表瞬间旧请求晚到会把耗时统计污染成上一张表的值。</p>
 */
const tableLoadElapsedMs = ref(0);

// ==================== 数据视图：表头/行显示开关 + 总数开关 ====================
/**
 * 表头显示：**字段名恒显示**，注释与类型是两个独立开关，可以同时打开。
 *
 * <p>早前是四选一的单选（字段 / 注释 / 字段+注释 / 类型），互斥带来的直接后果
 * 是「既看注释又看类型」这种再正常不过的组合没有选项 —— 用户选了注释就丢了类型。
 * 拆成两个开关后四种组合都可达，而且「字段名恒在」：注释不再是替代字段名，
 * 只是它下面的一行补充信息，表名/字段名永远不会被注释挤掉。</p>
 */
const showHeaderComments = ref(viewPref.showHeaderComments);
/** 表头是否在字段名下方显示列数据库类型（与注释可同时开） */
const showHeaderTypes = ref(viewPref.showHeaderTypes);
/** 行显示：数据恒显示，注释作为每个单元格下方的补充行（独立开关） */
const showRowComments = ref(viewPref.showRowComments);

/**
 * 左侧连接树是否显示（工具栏「隐藏左侧树」开关）。
 *
 * <p>宽表场景下 300px 的树吃掉近三分之一横向空间，列一多就只能横向滚；
 * 需要看树时再点回来。状态落在 dbViewPref 里，F5 后保持。</p>
 */
const showSidebar = ref(viewPref.showSidebar);
/** 工作区排布：左右分栏 / 上下分屏（尺寸与排布记忆由 ReLayout 负责） */
const layoutOrientation = ref<'horizontal' | 'vertical'>('horizontal');

/**
 * JDBC 控制台「功能面板」：面板 / 按钮逐项开关，按「当前用户 + dbm」持久化。
 * 模板里统一用 wincF.isOn("<id>") 判断，未登记的 id 默认开启。
 */
const wincF = useWincFeatures("dbm", [
  { id: "ide-actions", label: "活动图标行", hint: "资源管理器 / 搜索 / 新建查询 / 刷新 / 列显示设置", group: "panel" },
  { id: "table-hero", label: "表上下文动作条", hint: "面包屑 / 查找 / 过滤 / 新增行 / 导出 / 刷新数据 / 清空表", group: "panel" },
  { id: "pager", label: "分页条", hint: "页码 / 上一页 / 下一页 / 行数 · 耗时", group: "panel" },
  { id: "outline", label: "大纲面板", hint: "当前表的字段清单（仅表页签且已取到字段时出现）", group: "panel" },
  { id: "btn-find", label: "表内查找", hint: "Ctrl+F 在当前页查找", group: "button" },
  { id: "btn-filter", label: "过滤", hint: "WHERE / 全表搜索 / 高级筛选抽屉", group: "button" },
  { id: "btn-export", label: "导出数据", hint: "导出当前表数据（文件表导出只读 CSV）", group: "button" },
  { id: "btn-truncate", label: "清空表", hint: "危险操作，二次确认后执行", group: "button" },
  { id: "btn-table-view", label: "表视图设置", hint: "分页模式 / 列显示设置 / 恢复默认设置", group: "button" },
  { id: "btn-undo-redo", label: "撤销 / 重做", hint: "单元格编辑撤销栈（Ctrl+Z / Ctrl+Y）", group: "button" },
  { id: "btn-credential", label: "凭据筛选", hint: "按数据源 Bean 与数据库账号筛选可见库", group: "button" },
  { id: "btn-layout", label: "分屏方向切换", hint: "左右分栏 / 上下分屏", group: "button" },
  { id: "btn-ds-select", label: "数据源切换", hint: "关闭后只读展示当前数据源", group: "button" },
]);

/** 大纲面板只在「表页签激活 + 取到字段 + 功能开启」时渲染；否则 ReLayout 不出现底部面板与拖拽条 */
const outlineVisible = computed(() => !!outlineTab.value && outlineNodes.value.length > 0 && wincF.isOn("outline"));

/** Winc 顶栏连接状态：连接中 / 连接失败 / 就绪（沿用状态栏原有的同一份判定） */
const wincStatusText = computed(() => (bootError.value ? "连接失败" : bootLoading.value ? "连接中" : "就绪"));
const wincStatusTone = computed<"running" | "stopped" | "error" | "loading" | "unknown">(() =>
  bootError.value ? "error" : bootLoading.value ? "loading" : "running",
);

/** Winc 状态栏左侧面包屑：数据源中心 › 数据源 › 当前库 › 当前页签 */
const dbmBreadcrumb = computed(() => {
  const parts = ["数据源中心", currentDatasourceName.value];
  if (activeTabObj.value?.database) parts.push(activeTabObj.value.database);
  parts.push(activeTabObj.value?.title || "工作台");
  return parts;
});

/** Winc 状态栏右侧附加项：只展示真实状态（当前页行数 / 页码 / 已选行数 / 未提交事务） */
const dbmStatusItems = computed(() => {
  const items: { id: string; label: string; title?: string }[] = [];
  if (activeTabObj.value?.type === "table") {
    items.push({ id: "rows", label: `${tableData.rows.length} 行`, title: "当前页行数" });
    items.push({ id: "page", label: `第 ${tableData.page} 页`, title: "当前页码" });
  }
  if (selection.value.length) items.push({ id: "selected", label: `已选 ${selection.value.length} 行`, title: "已选行数" });
  if (txId.value) items.push({ id: "tx", label: `未提交事务 · ${txDatabase.value || "默认库"}`, title: "未提交事务" });
  return items;
});

/** 切换资源管理器与编辑区的相对位置 */
function toggleLayoutOrientation(): void {
  layoutOrientation.value = layoutOrientation.value === 'horizontal' ? 'vertical' : 'horizontal';
}

/** 是否统计总数（关闭后跳过 COUNT，走「上一页/下一页」模式） */
const showTotal = ref(viewPref.showTotal);

/** 可选的每页条数（收在「分页模式」面板里，翻页器不再重复给一份） */
const PAGER_SIZES = [20, 50, 100, 200, 500];

/** 「分页模式」面板是否展开（点击外面即关闭，由 el-popover 自己管） */
const pagerPanelVisible = ref(false);

/** 把 boolean 的 showTotal 转成 ReRadio 分段档能用的字符串，双向同步 */
const showTotalValue = computed<string>({
  get: () => (showTotal.value ? "yes" : "no"),
  set: (v: string) => {
    showTotal.value = v === "yes";
  },
});
/** 列注释映射（表头/行显示模式） */
const columnComments = reactive<Record<string, string>>({});

/**
 * 列备注内联编辑状态（popover）。
 *
 * <p>用 {@code key}（库.表.列）标识当前正在编辑的节点：树里同时挂着一堆字段节点，
 * 每个节点都有自己的 popover 实例，靠 key 只让目标那个展开，其余保持关闭。</p>
 */
const remarkEditor = reactive({
  visible: false,
  key: "",
  db: "",
  table: "",
  column: "",
  text: "",
  saving: false,
});


/**
 * 打开列备注编辑器。
 *
 * @param db            库名
 * @param tableName     表名
 * @param columnName    列名
 * @param currentRemark 当前备注
 */
function openRemarkEditor(db: string, tableName: string, columnName: string, currentRemark: string): void {
  remarkEditor.visible = true;
  remarkEditor.key = remarkKey(db, tableName, columnName);
  remarkEditor.db = db;
  remarkEditor.table = tableName;
  remarkEditor.column = columnName;
  remarkEditor.text = currentRemark || "";
}

/**
 * 点笔图标：同一列再点一次收起，换一列则直接切过去。
 *
 * <p>popover 用的是 {@code trigger="manual"}，开关只有这一个入口 ——
 * 早先 tap 一次会「打开又自动关」：我们的 @click 打开，popover 自己的
 * click 触发器又切换了一次。</p>
 *
 * @param db            库名
 * @param tableName     表名
 * @param columnName    列名
 * @param currentRemark 当前备注（新打开时作为初值）
 */
function toggleRemarkEditor(db: string, tableName: string, columnName: string, currentRemark: string): void {
  if (remarkEditor.visible && remarkEditor.key === remarkKey(db, tableName, columnName)) {
    remarkEditor.visible = false;
    return;
  }
  openRemarkEditor(db, tableName, columnName, currentRemark);
}

/**
 * 点 popover 以外的地方收起备注编辑器（manual 触发器不会自己关）。
 *
 * @param e 文档点击事件
 */
function onDocumentClickCloseRemark(e: MouseEvent): void {
  if (!remarkEditor.visible) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest(".dbm-remark-popper, .dbm-col-remark-btn")) return;
  remarkEditor.visible = false;
}

/**
 * popover 自己请求显隐时（Esc / 组件内部收起）同步到状态。
 *
 * <p>只处理「关闭」：打开由 {@link toggleRemarkEditor} 负责（它要先写 key 与初值）。</p>
 *
 * @param db         库名
 * @param tableName  表名
 * @param columnName 列名
 * @param visible    目标可见性
 */
function onRemarkVisible(db: string, tableName: string, columnName: string, visible: boolean): void {
  if (visible) return;
  if (remarkEditor.key === remarkKey(db, tableName, columnName)) {
    remarkEditor.visible = false;
  }
}

/** 关闭列备注编辑器（不保存） */
function closeRemarkEditor(): void {
  remarkEditor.visible = false;
}

/** 保存 popover 里的备注 */
async function saveRemarkEditor(): Promise<void> {
  if (remarkEditor.saving) return;
  remarkEditor.saving = true;
  try {
    const ok = await saveColumnRemark(remarkEditor.db, remarkEditor.table, remarkEditor.column, remarkEditor.text || "");
    if (ok) closeRemarkEditor();
  } finally {
    remarkEditor.saving = false;
  }
}

/**
 * 保存列备注。
 *
 * <p>走 {@code MODIFY COLUMN}（列定义里只改 comment）：这是 JDBC 侧唯一能改注释的通道，
 * 不需要整表重建。类型必须原样带回去，否则 MySQL 会按空类型改列。</p>
 *
 * @param db        库名
 * @param tableName 表名
 * @param column    列名
 * @param remark    备注文本
 * @returns 是否保存成功（失败时保持 popover 打开，用户改完可以直接重试）
 */
async function saveColumnRemark(db: string, tableName: string, column: string, remark: string): Promise<boolean> {
  try {
    await modifyDbColumn(tableName, column, {
      columnName: column,
      type: columnTypes.value.get(column) || "",
      comment: remark,
      datasourceId: currentDatasourceId.value,
      database: db,
    });
    columnComments[column] = remark;
    // 树上的字段节点也要跟着变（否则保存成功、树上仍是旧备注/无备注）
    const cached = tableColumnsCache[tableNodeKey(db, tableName)];
    const target = cached?.find(c => c.name === column);
    if (target) target.remark = remark;
    // 元数据缓存里那份也同步改掉：注释刚写进库，没必要为它再取一次列清单
    const metaItem = tableMetaCache
      .get(tableMetaKey(db, tableName))
      ?.find(c => c.name === column);
    if (metaItem) metaItem.remark = remark;
    message.success("备注已保存");
    return true;
  } catch (e) {
    message.error(`保存备注失败: ${String((e as Error)?.message ?? e)}`);
    return false;
  }
}

/** 筛选与排序共用原有表数据、列缓存、加载和偏好持久化入口。 */
const {
  filterWhere, tableSearchQuery, combinedWhere, filterDrawerOpen, sortState, resetTableQueryState,
  applySortState, onSortChange, applyFilter, clearFilter, clearDrawerFilters, activeFilters,
  filterActive, filterConditionCount, filterDraft, filterColumns, openFilterDrawer, removeActiveFilter,
  applyDrawerFilters,
} = useDbmTableFilters({
  tableData, activeTabObj, activeDatabase, loadTableColumnsCached, loadTableData, persistTablePref,
});
/** 当前选中的行 */
const selection = ref<Record<string, unknown>[]>([]);

/**
 * 记录表格多选（批量删除用）
 * @param rows 选中行
 */
function onSelectionChange(rows: Record<string, unknown>[]): void {
  selection.value = rows ?? [];
}

/**
 * 下拉里的列选项标签：带类型与注释，避免同名列（大小写不同）分不清。
 *
 * @param c 列
 * @returns 标签文本
 */
function columnOptionLabel(c: { name: string; type?: string; remark?: string }): string {
  const type = c.type ? `（${c.type}${c.remark ? " · " + c.remark : ""}）` : "";
  return `${c.name}${type}`;
}

/** 批量删除选中行（按主键定位；无主键时按全列等值定位） */
async function deleteSelectedRows(): Promise<void> {
  const tab = activeTabObj.value;
  const rows = selection.value;
  if (!tab?.tableName || rows.length === 0) return;
  try {
    await message.confirm(`确定删除选中的 ${rows.length} 行吗？`, "批量删除确认");
  } catch {
    return;
  }
  try {
    // 统计后端真实影响行数，而不是拿请求条数当成功依据。
    // 并发场景下（别人刚删过其中几行）DELETE 会影响 0 行，
    // 原先直接报「已删除 N 行」属于谎报，用户会以为已经清干净。
    let affected = 0;
    for (const row of rows) {
      const keys = Object.keys(row);
      if (keys.length === 0) continue;
      const wheres = keys.map(k => sqlWhereEq(k, (row as Record<string, unknown>)[k])).join(" AND ");
      const res = await executeDbSql(`DELETE FROM ${tab.tableName} WHERE ${wheres}`, currentDatasourceId.value, tab.database);
      affected += typeof res?.affectedRows === "number" ? res.affectedRows : 0;
    }
    if (affected < rows.length) {
      message.warning(`已删除 ${affected} 行；请求的 ${rows.length} 行中有 ${rows.length - affected} 行未命中（可能已被他人删除）`);
    } else {
      message.success(`已删除 ${affected} 行`);
    }
    selection.value = [];
    // 静默刷新：批量删除后不亮整表 loading 遮罩
    await silentRefreshTableData(tab);
  } catch (e) {
    message.error(`批量删除失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/**
 * 取列注释
 * @param col 列名
 */
function columnComment(col: string): string {
  return columnComments[col] || "";
}

/**
 * 列类型展示文本（带长度 / 精度）。
 *
 * <p>与 {@code columnTypes} 分开：那里是裸类型名，供编辑控件与校验用；
 * 这里只给「看的」地方用（表头补充行、悬浮提示），例如 {@code VARCHAR(255)}、
 * {@code DECIMAL(10,2)}。整数 / 日期时间仍显示裸名 —— 元数据给的是 JDBC 显示宽度，
 * 拼上去是假信息（见 {@link formatColumnTypeLabel}）。</p>
 *
 * @param col 列名
 * @returns 展示文本；没有元数据时为空串
 */
function columnTypeLabel(col: string): string {
  return columnTypeLabels.value.get(col) || columnTypes.value.get(col) || "";
}

/**
 * 当前开关下，表头里真正显示的那几行补充文本。
 *
 * <p>自适应列宽只量 {@code label}（字段名），不把这两行一起量进去，
 * 双击手柄之后注释 / 类型照样被省略号截断，看着像「自适应没生效」。</p>
 *
 * @param col 列名
 * @returns 需要参与测宽的文本（空行已过滤）
 */
function headerFitLinesFor(col: string): string[] {
  const lines: string[] = [];
  if (showHeaderComments.value) {
    const comment = columnComment(col);
    if (comment) lines.push(comment);
  }
  if (showHeaderTypes.value) {
    const type = columnTypeLabel(col);
    if (type) lines.push(type);
  }
  return lines;
}


/**
 * 当前打开的是不是视图。
 *
 * <p>视图只能 SELECT：行级的编辑 / 删除 / INSERT / UPDATE / TRUNCATE / DROP TABLE
 * 打在它上面一律被内核拒绝。与其让用户逐个点出失败，不如按对象类型收菜单。</p>
 */
const activeIsView = computed(() => {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return false;
  const db = tab.database || activeDatabase.value;
  return (getTablesForDb(db).find(t => t.name === tab.tableName)?.type || "TABLE").toUpperCase() === "VIEW";
});



const gridMenuItems = computed<ReTableContextMenuItem[]>(() => {
  const base = activeIsView.value ? GRID_MENU_VIEW : GRID_MENU_TABLE;
  // 多选时在「复制该行（插入副本）」之前插入「复制选中的 N 行为 INSERT」：
  // 批量复制是复制该行的高频升级形态，放最前面最顺手。
  if (selection.value.length > 1) {
    return [
      { key: "copy-insert-selection", label: `复制选中的 ${selection.value.length} 行为 INSERT`, icon: CopyDocument },
      ...base,
    ];
  }
  return base;
});

/**
 * 生成 SELECT 语句（视图行唯一的复制形态：视图不可写，复制出来只能是查它的语句）
 * @param row 行数据
 */
function rowToSelect(row: Record<string, unknown>): string {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return "";
  const cols = tableData.columns.length ? tableData.columns : Object.keys(row);
  const where = cols
    .filter(c => row[c] !== null && row[c] !== undefined && row[c] !== "")
    .map(c => `\`${c}\` = ${sqlLiteral(row[c])}`)
    .join(" AND ");
  const proj = cols.map(c => `\`${c}\``).join(", ");
  return where ? `SELECT ${proj} FROM \`${tab.tableName}\` WHERE ${where};` : `SELECT ${proj} FROM \`${tab.tableName}\`;`;
}

/**
 * 生成 INSERT 语句（Navicat 式复制为 SQL）
 * @param row 行数据
 */
function rowToInsert(row: Record<string, unknown>): string {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return "";
  const cols = tableData.columns.length ? tableData.columns : Object.keys(row);
  const values = cols.map(c => sqlLiteral(row[c])).join(", ");
  return `INSERT INTO ${tab.tableName} (${cols.map(c => `\`${c}\``).join(", ")}) VALUES (${values});`;
}

/**
 * 把多行拼成一条多值 INSERT（Navicat 式复制选中的 N 行为 INSERT）。
 *
 * <p>列以第一行为准：网格里每行的列序一致，直接取首行键即可；
 * 空选择 / 空表直接返回空串，不弹「复制的是一堆空行」。</p>
 *
 * <p>自增列按 {@link duplicateRow} 同一口径剔除：多选复制的典型用途就是
 * 「把这份数据再插一份」，带着自增 ID 插回去必然撞主键。单行「复制为
 * INSERT 语句」保留全列（那是一份所见即所得的完整语句）。</p>
 *
 * @param rows 选中行
 * @returns 多值 INSERT；无行时返回空串
 */
function rowsToInsert(rows: Record<string, unknown>[]): string {
  const tab = activeTabObj.value;
  if (!tab?.tableName || rows.length === 0) return "";
  const cols = (tableData.columns.length ? tableData.columns : Object.keys(rows[0])).filter(c => !isAutoIncrement(c));
  const values = rows.map(r => `(${cols.map(c => sqlLiteral(r[c])).join(", ")})`).join(",\n  ");
  return `INSERT INTO ${tab.tableName} (${cols.map(c => `\`${c}\``).join(", ")}) VALUES\n  ${values};`;
}

/**
 * 生成 UPDATE 语句（无主键时按全列等值定位）
 * @param row 行数据
 */
function rowToUpdate(row: Record<string, unknown>): string {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return "";
  const cols = tableData.columns.length ? tableData.columns : Object.keys(row);
  const setCols = cols.filter(c => !pkColumns.value.has(c));
  const whereCols = pkColumns.value.size ? cols.filter(c => pkColumns.value.has(c)) : cols;
  const setSql = setCols.map(c => `\`${c}\` = ${sqlLiteral(row[c])}`).join(", ");
  const whereSql = whereCols.map(c => sqlWhereEq(c, row[c])).join(" AND ");
  return `UPDATE ${tab.tableName} SET ${setSql || "/* 无可更新列 */"} WHERE ${whereSql};`;
}

/**
 * 复制该行为新行（清掉自增列后插入）
 * @param row 行数据
 */
async function duplicateRow(row: Record<string, unknown>): Promise<void> {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  const cols = (tableData.columns.length ? tableData.columns : Object.keys(row)).filter(c => !isAutoIncrement(c));
  const values = cols.map(c => sqlLiteral(row[c])).join(", ");
  try {
    await executeDbSql(
      `INSERT INTO ${tab.tableName} (${cols.map(c => `\`${c}\``).join(", ")}) VALUES (${values})`,
      currentDatasourceId.value,
      tab.database,
    );
    message.success("已插入副本行");
    await refreshTableData();
  } catch (e) {
    message.error(`插入副本失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/**
 * 处理网格右键菜单动作
 * @param item 菜单项
 * @param ctx  右键上下文（含行数据）
 */
function onGridMenuSelect(item: { key: string }, ctx: { row: Record<string, unknown> }): void {
  const tab = activeTabObj.value;
  switch (item.key) {
    case "edit": openEditRowDialog(ctx.row); break;
    case "duplicate": void duplicateRow(ctx.row); break;
    case "copy-insert": void copyText(rowToInsert(ctx.row)); break;
    case "copy-insert-selection": void copyText(rowsToInsert(selection.value)); break;
    case "copy-update": void copyText(rowToUpdate(ctx.row)); break;
    case "copy-json": void copyText(JSON.stringify(ctx.row, null, 2)); break;
    case "copy-select": void copyText(rowToSelect(ctx.row)); break;
    case "delete": void deleteRow(ctx.row); break;
    case "refresh": refreshTableData(); break;
    case "truncate": if (tab) void confirmTruncate(tab.tableName, tab.database); break;
    case "drop": if (tab?.tableName) void (activeIsView.value ? deleteView(tab.tableName, tab.database) : deleteTable(tab.tableName, tab.database)); break;
    default: break;
  }
}

// ==================== 新建数据库 ====================
const createDbVisible = ref(false);
const newDbName = ref("");
const newDbCharset = ref("utf8mb4");
const newDbCollation = ref("utf8mb4_general_ci");
const creatingDb = ref(false);

const openCreateDatabase = () => {
  newDbName.value = "";
  createDbVisible.value = true;
};

/**
 * 切换字符集时同步默认排序规则建议
 */
const onCharsetChange = () => {
  newDbCollation.value = `${newDbCharset.value}_general_ci`;
};

const createDatabase = async () => {
  if (!newDbName.value.trim()) {
    message.warning("请输入数据库名称");
    return;
  }
  const name = newDbName.value.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(name)) {
    message.warning("数据库名只能由字母、数字和下划线组成，且不能以数字开头");
    return;
  }
  creatingDb.value = true;
  try {
    await createDbDatabase({
      name,
      datasourceId: currentDatasourceId.value,
      charset: newDbCharset.value || undefined,
      collation: newDbCollation.value || undefined,
    });
    message.success("数据库创建成功");
    createDbVisible.value = false;
    await loadTree();
  } catch (e) {
    message.error(`创建失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    creatingDb.value = false;
  }
};

// ==================== 添加用户 ====================

const createUserVisible = ref(false);
const creatingUser = ref(false);
const userForm = reactive<{
  username: string;
  host: string;
  password: string;
  confirmPassword: string;
  grants: string[];
}>({
  username: "",
  host: "%",
  password: "",
  confirmPassword: "",
  grants: [],
});

/** 打开添加用户弹窗（默认库只为展示，用户名/主机/权限为全局对象） */
const openCreateUser = (_database?: string) => {
  userForm.username = "";
  userForm.host = "%";
  userForm.password = "";
  userForm.confirmPassword = "";
  userForm.grants = [];
  createUserVisible.value = true;
};

/**
 * 创建数据库用户：拼 `CREATE USER` + 可选 `GRANT`，走通用 DDL 通道执行。
 *
 * <p>通用 SQL 执行通道（{@code /db/execute}）与设计表/建库同一权限级别，可执行任意 DDL。
 * 语句不限定方言：MySQL / MariaDB 用 {@code 'user'@'host'}；PostgreSQL 的语法不同，
 * 执行失败会由后端回显服务端错误，因此先做内核无关的基础校验。</p>
 */
const createUser = async () => {
  const username = userForm.username.trim();
  const host = (userForm.host.trim() || "%").trim();
  const password = userForm.password;
  if (!username) {
    message.warning("请输入用户名");
    return;
  }
  if (!/^[A-Za-z0-9_$.]+$/.test(username)) {
    message.warning("用户名只能包含字母、数字、下划线、$ 和点");
    return;
  }
  if (!/^[A-Za-z0-9_$.%\-]+$/.test(host)) {
    message.warning("主机名不合法");
    return;
  }
  if (userForm.password !== userForm.confirmPassword) {
    message.warning("两次输入的密码不一致");
    return;
  }
  creatingUser.value = true;
  try {
    const stmts: string[] = [];
    // 无密码时 MySQL 的 IDENTIFIED BY '' 会被当成空密码，直接省略 IDENTIFIED BY
    const create = password
      ? `CREATE USER '${username}'@'${host}' IDENTIFIED BY '${password.replace(/'/g, "''")}'`
      : `CREATE USER '${username}'@'${host}'`;
    stmts.push(create);
    if (userForm.grants.length > 0) {
      const grants = userForm.grants.join(", ");
      stmts.push(`GRANT ${grants} ON *.* TO '${username}'@'${host}'`);
    }
    // 逐条执行：MySQL 的 Statement.execute 不支持一次多条（需 allowMultiQueries），
    // 拆开虽多一次往返，但任何一条失败都能准确定位
    for (const stmt of stmts) {
      await executeDbSql(stmt, currentDatasourceId.value);
    }
    message.success("用户创建成功");
    createUserVisible.value = false;
  } catch (e) {
    message.error(`创建用户失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    creatingUser.value = false;
  }
};

// ==================== 导入向导 ====================
/**
 * 导入向导（对齐 Navicat）：选文件 → 预览解析结果 → 字段映射 → 执行 + 错误报告。
 *
 * <p>解析与写入都走后端 {@code /db/import}，前端**不再拼 SQL**：
 * 早期实现在前端逐条拼 INSERT 再调 {@code /db/execute}，既绕过了批量写入与
 * 类型转换，也让「一行坏数据」会中断整批，且 CSV 引号/换行解析不正确。</p>
 */
const importVisible = ref(false);
/** 从右键入口带进来的目标表（可空：库节点/空白处进来时为空） */
const importTableName = ref("");
/** 从右键入口带进来的库 */
const importDatabase = ref("");

/**
 * 打开导入向导。
 *
 * <p>这里只负责「从哪个库/哪张表进来的」，七步流程、文件解析、字段映射、
 * 导入模式与执行日志全在 {@code DbImportWizard} 里 —— 早期把整套流程内联在
 * 本视图里，既让文件膨胀，也因为前端自己拼 SQL 而无法支持导入模式与批量写入。</p>
 *
 * @param tableName 预填的目标表，可为空
 * @param database  目标库，为空时取当前选中的库
 */
const openImportData = async (tableName?: string, database?: string) => {
  const db = database || activeDatabase.value;
  if (!db) {
    message.warning("请先在左侧选择一个数据库");
    return;
  }
  importDatabase.value = db;
  // 表列表是展开树节点时才缓存的，未展开过要补一次，否则向导第 4 步的目标表下拉是空的
  if (!tablesByDb[db]?.length) {
    await loadTables(db);
  }
  // 只有从「某张表」的右键进来才预填表名。从根节点/空白处进来时不能拿库里
  // 第一张表兜底 —— 那会让用户毫无察觉地把数据追加进一张不相干的表。
  importTableName.value = tableName || "";
  importVisible.value = true;
};

/**
 * 导入成功后的收尾：刷新该库的表清单（新建表时要能立刻看到）并打开展示数据。
 *
 * @param payload 向导回传的目标表与库
 */
function onImportDone(payload: { table: string; database: string }): void {
  const db = payload.database || importDatabase.value;
  if (db) {
    void loadTables(db);
  }
  if (payload.table) {
    openTableData(payload.table, db);
  }
}

/**
 * 「导入数据」通用入口。
 *
 * <p>三个右键入口共用它：表节点（带表名）、库节点（只带库名，表名留空由用户填）、
 * 空白处（两个都不带）。</p>
 */
const openImportDataFromToolbar = () => openImportData();

/**
 * 「导出数据」通用入口（工具栏 / 空白处右键共用）。
 *
 * <p>空白处右键时手里只有「当前页签」，所以按页签取表名：数据页签 / 设计页签都带
 * {@code tableName}；查询页签、对象定义页签没有表可导，此时不传参 ——
 * {@link openExportDialog} 自己会提示「请先选择要导出的表」，比在菜单里藏掉更可发现。</p>
 */
const openExportDataFromToolbar = () => {
  const tab = activeTabObj.value;
  if (tab && (tab.type === "table" || tab.type === "design") && tab.tableName) {
    openExportDialog(tab.tableName, tab.database);
    return;
  }
  openExportDialog();
};

/**
 * 右键菜单入口：针对某张表
 * @param tableName 表名，可为空
 * @param database 库名
 */
const openImportDataFor = (tableName: string, database: string) => openImportData(tableName || undefined, database);

/**
 * 右键菜单入口：只针对某个库（表名留空，导入向导第一步让用户填）。
 *
 * @param database 库名
 */
const openImportDataForDb = (database: string) => openImportData(undefined, database);

/**
 * 右键菜单入口：刷新某张表所在库的表清单。
 *
 * <p>表节点上的「刷新」刷的是**它所在的库**而不是单张表 —— 树是按库缓存表清单的
 * （`tablesByDb`），只刷一张表没有对应的数据源可刷。</p>
 *
 * @param database 库名
 */
function refreshTableInTree(database?: string): void {
  if (!database) {
    refreshTree();
    return;
  }
  void loadTables(database);
}

/** 切换数据源 → 重载树与库列表 */
watch(currentDatasourceId, () => {
  advanceDatasourceGeneration();
  // 启动 / 内嵌宿主切换时的赋值由 loadDatasources 自己收尾，这里不再重拉一次树
  if (loadingDatasources.value) return;
  void onDatasourceChange();
}, { flush: "sync" });

/** 新建库对话框里选了字符集 → 刷新可选排序规则 */
watch(newDbCharset, () => {
  onCharsetChange();
});

// ==================== 导出向导 ====================
/**
 * 导出向导的入口状态。
 *
 * <p>格式、内容范围、过滤条件全在 {@code DbExportWizard} 里，这里只记住「导出哪张表」。
 * 早期这套参数内联在本视图，和导入向导各写一套控件 —— 改一处总忘另一处。</p>
 */
const exportVisible = ref(false);
const exportTable = ref("");
const exportDatabase = ref("");

/**
 * 从工具栏/右键打开导出向导
 * @param tableName 表名
 * @param database  库名
 */
function openExportDialog(tableName?: string, database?: string): void {
  if (!tableName) {
    message.warning("请先选择要导出的表");
    return;
  }
  exportTable.value = tableName;
  exportDatabase.value = database || activeDatabase.value;
  exportVisible.value = true;
}



// ==================== 行编辑 ====================


const rowDialogVisible = ref(false);
const rowDialogMode = ref<'edit' | 'add'>('add');
const rowForm = ref<Record<string, any>>({});
const rowSaving = ref(false);
const editingRow = ref<Record<string, any> | null>(null);

const openAddRowDialog = () => {
  rowDialogMode.value = 'add';
  rowForm.value = {};
  tableData.columns.forEach(col => { rowForm.value[col] = ''; });
  editingRow.value = null;
  rowDialogVisible.value = true;
};

const openEditRowDialog = (row: Record<string, any>) => {
  rowDialogMode.value = 'edit';
  // 表单值与「定位原值」都换成可读的时间格式串：SET 与 WHERE 必须同源，
  // 否则 WHERE 里的毫秒数在 MySQL 上永远匹配不到（详见 normalizeRowValues）
  const normalized = normalizeRowValues(row);
  rowForm.value = { ...normalized };
  editingRow.value = normalized;
  rowDialogVisible.value = true;
};

const saveRow = async () => {
  if (!activeTabObj.value) return;
  rowSaving.value = true;
  try {
    const tableName = activeTabObj.value.tableName;
    const database = activeTabObj.value.database || activeDatabase.value;
    if (rowDialogMode.value === 'add') {
      // 新增行：留空字段直接省略，交给自增主键/默认值接管
      const cols = Object.keys(rowForm.value).filter(k => rowForm.value[k] !== "" && rowForm.value[k] != null);
      const vals = cols.map(c => sqlLiteral(rowForm.value[c]));
      const sql = `INSERT INTO ${tableName} (${cols.join(', ')}) VALUES (${vals.join(', ')})`;
      await executeDbSql(sql, currentDatasourceId.value, database);
      message.success('新增行成功');
    } else {
      // 编辑行：构建 UPDATE SQL（无主键元数据时退化为全字段等值定位）
      const sets = Object.keys(rowForm.value).map(k => `${k} = ${sqlLiteral(rowForm.value[k])}`);
      const wheres = Object.keys(editingRow.value || {}).map(k => sqlWhereEq(k, editingRow.value?.[k]));
      const sql = `UPDATE ${tableName} SET ${sets.join(', ')} WHERE ${wheres.join(' AND ')}`;
      const res = await executeDbSql(sql, currentDatasourceId.value, database);
      if (res?.affectedRows === 0) {
        message.warning('未匹配到任何行，数据可能已被其他会话修改，请刷新后重试');
      } else {
        message.success('更新行成功');
      }
    }
    rowDialogVisible.value = false;
    await refreshTableData();
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    rowSaving.value = false;
  }
};

const deleteRow = async (row: Record<string, any>) => {
  if (!activeTabObj.value) return;
  try {
    await message.confirm('确定删除这一行吗？', '删除确认');
  } catch {
    return;
  }
  try {
    const tableName = activeTabObj.value.tableName;
    const keys = Object.keys(row);
    if (keys.length === 0) {
      message.warning('该行无可定位字段，已取消删除');
      return;
    }
    const wheres = keys.map(k => sqlWhereEq(k, row[k])).join(' AND ');
    const sql = `DELETE FROM ${tableName} WHERE ${wheres}`;
    const res = await executeDbSql(sql, currentDatasourceId.value, activeTabObj.value.database || activeDatabase.value);
    if (res?.affectedRows === 0) {
      message.warning('未匹配到任何行，数据可能已被其他会话修改，请刷新后重试');
    } else {
      message.success('删除行成功');
    }
    // 静默刷新：删除后不亮整表 loading 遮罩（切表竞态由 silentRefreshTableData 的序号守卫处理）
    await silentRefreshTableData(activeTabObj.value);
  } catch (e) {
    message.error(`删除失败: ${String((e as Error)?.message ?? e)}`);
  }
};

const exportTableCsv = () => {
  if (tableData.rows.length === 0) {
    message.warning('没有数据可导出');
    return;
  }
  const headers = tableData.columns.join(',');
  const rows = tableData.rows.map((row: any) =>
    tableData.columns.map(col => `"${String(row[col] ?? '').replace(/"/g, '""')}"`).join(',')
  );
  const csv = '\ufeff' + headers + '\n' + rows.join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${activeTabObj.value?.tableName || 'table'}-${Date.now()}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  message.success('导出成功');
};
const tableLoading = ref(false);
/**
 * 表数据请求序号：只接受最后一次请求的结果。
 *
 * <p>切表/刷新的请求是并发的，先发的请求可能后到。没有这个护栏时，旧响应会把
 * {@code tableData}（列/行）写回上一张表，表现为「页签已切到新表、网格表头却还是旧表的列」，
 * 并且 {@code loadPkInfo} 也会把主键集合写成旧表的——直接导致「主键列不可编辑」误判。
 * 2026-10-02 验收复现。</p>
 */
const tableDataReqSeq = ref(0);

// ---------- E2 列显示 / 固定列 / 排序标志 ----------
const columnPrefs = ref<Record<string, ColumnPref>>({});

/** 读列偏好；存储被写坏时降级为空对象而不是抛错（偏好丢了不该打不开表） */
function loadColumnPrefs(): Record<string, ColumnPref> {
  try {
    const raw = localStorage.getItem(COLUMN_PREF_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}
columnPrefs.value = loadColumnPrefs();

/** 当前表的偏好键 */
function columnPrefKey(): string {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return "";
  return `${tab.database || activeDatabase.value}.${tab.tableName}`;
}


/**
 * 每张表的全空列判定只做一次。
 *
 * <p>判定依据是首次加载到的样本页，但结果按表缓存：翻页、排序、刷新都不再重新判定，
 * 避免表头在翻页时忽隐忽现。</p>
 */
const autoHiddenColumnsByTable = new Map<string, string[]>();

/**
 * 计算某张表首次加载时的全空列。
 *
 * @param key 列的偏好键（库.表）
 * @returns 全空列名列表；样本不足或全表皆空时返回空数组
 */
function resolveAutoHiddenColumns(key: string): string[] {
  const cached = autoHiddenColumnsByTable.get(key);
  if (cached) {
    return cached;
  }
  const columns = tableData.columns;
  const rows = tableData.rows;
  // 样本太少（加载中或最后一页只有零星行）不判定，避免误折叠
  if (columns.length <= WIDE_TABLE_AUTO_HIDE_MIN || rows.length < 5) {
    return [];
  }
  const empty: string[] = [];
  for (const column of columns) {
    const allEmpty = rows.every(row => {
      const value = (row as Record<string, unknown>)[column];
      return value === null || value === undefined || (typeof value === "string" && value.trim() === "");
    });
    if (allEmpty) {
      empty.push(column);
    }
  }
  // 全空列占到全部列时，说明这批样本本身没数据，折叠没有意义
  const result = empty.length > 0 && empty.length < columns.length ? empty : [];
  autoHiddenColumnsByTable.set(key, result);
  return result;
}

/** 当前表被自动折叠的全空列（用户保存过列偏好时恒为空） */
const autoHiddenColumns = computed(() => {
  const key = columnPrefKey();
  if (!key || columnPrefs.value[key]) {
    return [];
  }
  return resolveAutoHiddenColumns(key);
});

/** 当前表的隐藏列集合：用户显式隐藏 + 全空列自动折叠 */
const hiddenColumns = computed(() => {
  const key = columnPrefKey();
  const userHidden = key ? columnPrefs.value[key]?.hidden || [] : [];
  return new Set([...userHidden, ...autoHiddenColumns.value]);
});
/** 当前表的固定列集合 */
const pinnedColumns = computed(() => {
  const key = columnPrefKey();
  return new Set(key ? columnPrefs.value[key]?.pinned || [] : []);
});

/** 落盘列偏好 */
function saveColumnPref(key: string, pref: ColumnPref): void {
  if (!key) return;
  columnPrefs.value = { ...columnPrefs.value, [key]: pref };
  try {
    localStorage.setItem(COLUMN_PREF_KEY, JSON.stringify(columnPrefs.value));
  } catch {
    message.warning("列偏好无法持久化（浏览器存储不可用），本次会话内仍有效");
  }
}

// 列显示设置弹窗。
// 命名刻意与「列编辑（DDL）弹窗」的 columnDialogVisible / openColumnDialog 区分开：
// 那是改表结构的，这是改网格显示的，两个都叫「列设置」会让读代码的人以为是一个东西。
const columnViewDialogVisible = ref(false);
/** 弹窗草稿：勾选可见性与固定 */
const columnViewDraft = ref<{ name: string; visible: boolean; pinned: boolean }[]>([]);

/** 打开列显示设置 */
function openColumnViewDialog(): void {
  const tab = activeTabObj.value;
  if (!tab?.tableName) {
    message.info("先打开一张表");
    return;
  }
  const hidden = hiddenColumns.value;
  const pinned = pinnedColumns.value;
  columnViewDraft.value = tableData.columns.map(c => ({
    name: c,
    visible: !hidden.has(c),
    // 主键列默认固定是 Navicat 的行为：定位行全靠它
    pinned: pinned.has(c) || pkColumns.value.has(c),
  }));
  columnViewDialogVisible.value = true;
}

/**
 * 应用列显示设置。
 *
 * <p>隐藏全部列会让网格变成空白且没有出口，所以**至少留一列**：
 * 用户「全不勾」时给提示，而不是让他面对一个空表还找不到恢复入口。</p>
 */
function applyColumnViewSettings(): void {
  const key = columnPrefKey();
  if (!key) return;
  const visible = columnViewDraft.value.filter(c => c.visible);
  if (visible.length === 0) {
    message.warning("至少保留一列，否则表格会变成空白且无法恢复");
    return;
  }
  saveColumnPref(key, {
    hidden: columnViewDraft.value.filter(c => !c.visible).map(c => c.name),
    pinned: columnViewDraft.value.filter(c => c.pinned && c.visible).map(c => c.name),
  });
  columnViewDialogVisible.value = false;
}

/** 全部显示 */
function setAllColumnsVisible(): void {
  columnViewDraft.value = columnViewDraft.value.map(c => ({ ...c, visible: true }));
}
/** 恢复默认（取消隐藏与固定） */
function resetColumnViewSettings(): void {
  const key = columnPrefKey();
  if (key) {
    saveColumnPref(key, {});
  }
  columnViewDialogVisible.value = false;
}


const tableColumns = computed<Column[]>(() => {
  const hidden = hiddenColumns.value;
  const pinned = pinnedColumns.value;
  // 固定列必须排在前面，否则 element-plus 的 fixed 定位会错
  const cols = tableData.columns.filter(c => !hidden.has(c));
  // 超出上限的固定列按普通列渲染：仍然可见、可编辑，只是不再吸附在左侧
  const fixedCols = new Set(cols.filter(c => pinned.has(c)).slice(0, MAX_FIXED_COLUMNS));
  return cols
    .map(col => ({
      prop: col,
      // 表头**恒走插槽**：排序图标、悬浮提示（字段名 + 类型 + 注释）都在插槽里画。
      // `sortable: "custom"` 是**远程**排序，ReTable 手里没有排序态（数据是重载回来的），
      // 所以它不会显示箭头；箭头与 ▲▼ 只能自己画。而纯文本 label 挂不了 title，
      // 字段名短的时候鼠标悬上去什么都没有 —— 这正是不够用的地方。
      label: headerLabel(col),
      headerSlot: `header-${col}`,
      // 表头补充行（注释 / 类型）参与「自适应列宽」测宽：只量字段名的话，
      // 双击拖拽手柄后补充行仍会被省略号截断，看着像没生效。
      headerFitLines: () => headerFitLinesFor(col),
      // 列宽只给下限、不写死 width：无显式宽度时 vxe 按 minWidth 排版（130 = 历史默认观感），
      // 横向余量由这些未定宽列吸收，视口变宽时跟着长；写死 width 的列不参与这一步。
      // 代价是「适应内容」只能在 minWidth 之上收窄（60 的下限会让默认排版也变成 60，
      // 两者只能取一个，这里取与全库一致的写法）。
      // 本页其余列定义（索引 / 外键面板、查询结果列）也都是只写 minWidth 的口径。
      minWidth: 130,
      showOverflowTooltip: true,
      sortable: "custom" as const,
      ...(fixedCols.has(col) ? { fixed: "left" as const } : {}),
    }))
    .sort((a, b) => Number(fixedCols.has(b.prop)) - Number(fixedCols.has(a.prop)));
});

/**
 * 表头悬浮提示：字段名 + 类型 + 注释。
 *
 * <p>以前依赖表格的 overflow tooltip，只有内容被截断才弹 ——
 * 字段名短的时候鼠标悬上去什么都没出现，用户以为没有提示。
 * 这里显式给 title，任何时候悬停都能看到完整信息。</p>
 *
 * @param col 列名
 * @returns 多行提示文本
 */
function headerTip(col: string): string {
  const lines = [col];
  const type = columnTypeLabel(col);
  if (type) lines.push(`类型：${type}`);
  const comment = columnComment(col);
  if (comment) lines.push(`注释：${comment}`);
  if (pkColumns.value.has(col)) lines.push("主键列（可直接编辑，改动会按原主键定位）");
  return lines.join("\n");
}

/**
 * 单元格悬浮提示。
 *
 * @param col 列名
 * @returns 提示文本
 */
function cellTip(col: string): string {
  const type = columnTypeLabel(col);
  return `${col}${type ? ` · ${type}` : ""} — 点击编辑 / 右键更多操作`;
}

/**
 * 单元格悬浮提示的列级缓存。
 *
 * <p>原先是每个单元格调用 {@link cellTip} 现场拼字符串：一轮全表渲染 =
 * 可见列 × 渲染行数 次拼接，拖拽列宽松手后要重建 4~6 轮，属于纯重复劳动。
 * 提示只与列（名字/类型）有关，按列算一次即可。</p>
 */
const cellTitles = computed(() => {
  const map = new Map<string, string>();
  for (const column of tableData.columns) {
    map.set(column, cellTip(column));
  }
  return map;
});

// ==================== 表设计（可编辑网格，Navicat 风格） ====================


const designRows = ref<DesignRow[]>([]);
const designLoading = ref(false);



/** 列结构（供索引弹窗 / 建表语句兜底） */
const designColumns = computed<DbColumnInfo[]>(() =>
  designRows.value.map(r => ({
    name: r.name,
    type: r.type,
    size: r.size ?? undefined,
    nullable: r.nullable,
    // 共享网格编辑的是 primaryKey（唯一可信来源），isPrimaryKey 只是历史别名
    isPrimaryKey: r.primaryKey,
    default: r.defaultValue,
    remark: r.comment,
  }) as DbColumnInfo),
);

/** 拖动中的设计行下标（用于高亮放置目标） */
const designDragIdx = ref<number | null>(null);
/** 当前悬停的设计行下标（用于高亮放置目标） */
const designDragOverIdx = ref<number | null>(null);

/** 列拖拽开始：记录来源行；只允许列结构非空时拖 */
function onDesignDragStart(i: number, event: DragEvent): void {
  if (designRows.value.length < 2) {
    event.preventDefault();
    return;
  }
  designDragIdx.value = i;
  designDragOverIdx.value = null;
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(i));
  }
}

/** 悬停目标：让放置行显示高亮 */
function onDesignDragOver(i: number): void {
  if (designDragIdx.value !== null) {
    designDragOverIdx.value = i;
  }
}

/** 放置：重排 designRows 并保存新的列顺序 */
async function onDesignDrop(i: number): Promise<void> {
  const from = designDragIdx.value;
  designDragIdx.value = null;
  designDragOverIdx.value = null;
  if (from === null || from === i || from < 0 || i < 0 || from >= designRows.value.length || i >= designRows.value.length) {
    return;
  }
  const rows = [...designRows.value];
  const [moved] = rows.splice(from, 1);
  rows.splice(i, 0, moved);
  designRows.value = rows;
  await saveColumnOrder();
}

/** 保存拖拽后的列顺序：逐列 MODIFY ... AFTER 前一列（第一列 FIRST） */
async function saveColumnOrder(): Promise<void> {
  const rows = designRows.value;
  const tab = activeTabObj.value;
  if (!tab?.tableName || rows.length < 2) return;
  designLoading.value = true;
  try {
    // 顺序是相对的：从第二列开始，把该列排到上一列之后；第一列排到最前。
    // 锚点必须用 originalName（数据库里真实存在的列名）：
    // 拖拽时行的 name 可能还是用户刚改的未保存值，拿它当 AFTER 锚会 1054。
    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const afterColumn = idx === 0 ? "" : rows[idx - 1].originalName;
      await modifyDbColumn(tab.tableName, row.originalName, {
        ...designPayload(row),
        afterColumn,
        database: tab.database,
      });
    }
    message.success("列顺序已更新");
    // 列序变了，数据网格的列序也跟着变：作废元数据与数据快照，切回数据页签时按新结构取
    invalidateTableMeta(tab.database, tab.tableName);
    await loadTableDesign(tab);
  } catch (e) {
    message.error(`保存列顺序失败: ${String((e as Error)?.message ?? e)}`);
    await loadTableDesign(tab);
  } finally {
    designLoading.value = false;
    designDragIdx.value = null;
    designDragOverIdx.value = null;
  }
}

/**
 * 行是否有改动
 *
 * <p>参数类型用共享模型 {@link DesignColumnRow}（不是更宽的 DesignRow）：共享列网格按
 * 这个签名回调，TS 的逆变规则下窄签名无法传入。内部再断言回 DesignRow 取 origin 快照。</p>
 *
 * @param row 设计行
 */
function isDesignDirty(row: DesignColumnRow): boolean {
  const full = row as DesignRow;
  const o = full.origin;
  return row.name !== o.name
    || row.type !== o.type
    || (row.size ?? null) !== (o.size ?? null)
    || row.nullable !== o.nullable
    || row.defaultValue !== o.defaultValue
    || row.comment !== o.comment;
}

/** 共享列网格的行 key 自增（行对象要能直接喂给 DesignColumnGrid） */
let designRowSeq = 0;


/**
 * 拖拽排序（共享网格回调）：重排 designRows 后落库列顺序。
 *
 * @param from 来源下标
 * @param to   目标下标
 */
async function onDesignReorder(from: number, to: number): Promise<void> {
  if (from === to || from < 0 || to < 0 || from >= designRows.value.length || to >= designRows.value.length) {
    return;
  }
  const rows = [...designRows.value];
  const [moved] = rows.splice(from, 1);
  rows.splice(to, 0, moved);
  designRows.value = rows;
  await saveColumnOrder();
}

/** 脏行数量（保存按钮角标） */
const designDirtyCount = computed<number>(() => designRows.value.filter(isDesignDirty).length);

/**
 * 组装列修改载荷
 * @param row 设计行
 */
function designPayload(row: DesignRow) {
  return {
    columnName: row.name,
    type: row.type,
    size: row.size ?? undefined,
    nullable: row.nullable,
    defaultValue: row.defaultValue,
    comment: row.comment,
    datasourceId: currentDatasourceId.value,
  };
}

/**
 * 保存单个字段（单元格编辑后行内「保存」）
 * @param row 设计行
 */
/**
 * 保存单行。
 *
 * <p>参数用共享模型 DesignColumnRow（共享网格的 @save-row 按此签名回调），
 * 内部断言回 DesignRow 取 originalName 做修改锚点。</p>
 *
 * @param row 设计行
 */
async function saveDesignRow(row: DesignColumnRow): Promise<void> {
  const full = row as DesignRow;
  const tab = activeTabObj.value;
  if (!tab?.tableName || !isDesignDirty(row)) return;
  try {
    await modifyDbColumn(tab.tableName, full.originalName, { ...designPayload(full), database: tab.database });
    message.success(`字段 ${row.name} 已保存`);
    invalidateTableMeta(tab.database, tab.tableName);
    await loadTableDesign(tab);
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/** 保存全部改动字段 */
async function saveDesignAll(): Promise<void> {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  const dirty = designRows.value.filter(isDesignDirty);
  if (!dirty.length) return;
  designLoading.value = true;
  try {
    for (const row of dirty) {
      await modifyDbColumn(tab.tableName, row.originalName, { ...designPayload(row), database: tab.database });
    }
    message.success(`已保存 ${dirty.length} 个字段变更`);
    invalidateTableMeta(tab.database, tab.tableName);
    await loadTableDesign(tab);
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    designLoading.value = false;
  }
}

// 设计页签内子页签：表结构 / 索引 / 外键 / 版本（DDL 快照）
const designSubTab = ref<"columns" | "indexes" | "foreignKeys" | "versions">("columns");
const indexes = ref<DbIndexInfo[]>([]);
const indexLoading = ref(false);

// 外键页签（可增删）
const foreignKeys = ref<DbForeignKeyInfo[]>([]);
const fkLoading = ref(false);
const foreignKeyColumnDefs = [
  { prop: "fkName", label: "约束名", minWidth: 160 },
  { prop: "columnName", label: "本表列", minWidth: 130 },
  { prop: "refTable", label: "引用表", minWidth: 140 },
  { prop: "refColumn", label: "引用列", minWidth: 130 },
  { prop: "updateRule", label: "更新规则", width: 110, formatter: (r: any) => FOREIGN_KEY_RULE[r.updateRule] ?? r.updateRule ?? "" },
  { prop: "deleteRule", label: "删除规则", width: 110, formatter: (r: any) => FOREIGN_KEY_RULE[r.deleteRule] ?? r.deleteRule ?? "" },
  { prop: "__actions", label: "操作", width: 80, slot: "fk-actions", fixed: "right" as const },
];


/** 新增外键弹窗 */
const fkDialogVisible = ref(false);
const fkSaving = ref(false);
const fkForm = reactive({
  name: "",
  column: "",
  refTable: "",
  refColumn: "",
  onUpdate: "RESTRICT",
  onDelete: "RESTRICT",
});

/**
 * 当前表的列（新增外键时的本表列候选）。
 *
 * <p>先读树节点的展开缓存，取不到就退回设计页的列。
 * 树缓存只在**用户展开过该表节点**时才有值，而从工具栏/搜索进入设计视图时
 * 表节点未必展开过 —— 早先只读树缓存，导致「本表列」下拉是空的，用户没法建外键。</p>
 */
function designTableColumns(): DbColumnInfo[] {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return designColumns.value;
  const cached = columnsOf(tab.database ?? "", tab.tableName);
  return cached.length ? cached : designColumns.value;
}

/**
 * 打开新增外键弹窗，预填一个默认值。
 */
/**
 * 引用表的列（新增外键时的「引用列」候选）。
 *
 * <p><b>必须主动拉</b>：树缓存只在用户展开过该表节点时有值，而引用表往往是
 * 用户没展开过的另一张表；设计页兜底也只覆盖「引用表就是当前表」这一种情况。
 * 因此选了引用表就调一次接口，拿到后再渲染下拉。</p>
 */
const fkRefColumns = ref<DbColumnInfo[]>([]);

/** 拉取引用表的列 */
async function loadForeignKeyRefColumns(table: string): Promise<void> {
  const db = activeTabObj.value?.database ?? "";
  if (!db || !table) {
    fkRefColumns.value = [];
    return;
  }
  const cached = columnsOf(db, table);
  if (cached.length) {
    fkRefColumns.value = cached;
    return;
  }
  try {
    // 引用表往往刚从数据页签看过，元数据缓存里就有，不必再取一次
    fkRefColumns.value = (await loadTableColumnsCached(db, table)) || [];
  } catch (e) {
    fkRefColumns.value = [];
    message.warning(`读取引用表结构失败：${String((e as Error)?.message ?? e)}`);
  }
}

/** 切换引用表 → 重新加载其列，并清掉已选的引用列（不同表的列没有可比性） */
watch(() => fkForm.refTable, table => {
  fkForm.refColumn = "";
  void loadForeignKeyRefColumns(table);
});

/**
 * 打开新增外键弹窗，预填一个默认值。
 */
function openAddForeignKey(): void {
  const tab = activeTabObj.value;
  if (!tab?.tableName || !tab.database) return;
  const cols = designTableColumns();
  const firstCol = cols[0]?.name ?? "";
  const base = tab.tableName.replace(/[^A-Za-z0-9_]/g, "_");
  fkForm.name = `fk_${base}_1`;
  fkForm.column = firstCol;
  fkForm.refTable = tablesOf(tab.database).find(t => t.name !== tab.tableName)?.name ?? "";
  fkForm.refColumn = "";
  fkForm.onUpdate = "RESTRICT";
  fkForm.onDelete = "RESTRICT";
  fkRefColumns.value = [];
  fkDialogVisible.value = true;
}

/**
 * 提交新增外键。
 */
async function submitAddForeignKey(): Promise<void> {
  const tab = activeTabObj.value;
  if (!tab?.tableName || !tab.database) return;
  if (!fkForm.name || !fkForm.column || !fkForm.refTable || !fkForm.refColumn) {
    message.warning("请填写完整的约束名、本表列、引用表与引用列");
    return;
  }
  fkSaving.value = true;
  try {
    await addDbForeignKey(tab.tableName, {
      name: fkForm.name,
      columns: [fkForm.column],
      refTable: fkForm.refTable,
      refColumns: [fkForm.refColumn],
      onUpdate: fkForm.onUpdate,
      onDelete: fkForm.onDelete,
      datasourceId: currentDatasourceId.value,
      database: tab.database,
    });
    message.success("外键已创建");
    fkDialogVisible.value = false;
    await loadForeignKeys();
  } catch (e) {
    message.error(`新增外键失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    fkSaving.value = false;
  }
}

/**
 * 删除一个外键。
 *
 * <p>必须先判 {@code row.fkName} 存在：内核对外键名缺失的行仍会返回一条记录，
 * 拿 undefined 去拼路径会退化成删「表名/foreign-key/undefined」，
 * 报一个与真实原因无关的 404。</p>
 *
 * @param row 外键行
 */
async function removeForeignKey(row: DbForeignKeyInfo): Promise<void> {
  const tab = activeTabObj.value;
  if (!tab?.tableName || !tab.database) return;
  if (!row.fkName) {
    message.warning("该外键没有名称，无法删除");
    return;
  }
  try {
    await message.confirm(`确定删除外键「${row.fkName}」？`, "确认删除");
  } catch {
    return;
  }
  try {
    await dropDbForeignKey(tab.tableName, row.fkName, currentDatasourceId.value, tab.database);
    message.success("已删除");
    await loadForeignKeys();
  } catch (e) {
    message.error(`删除外键失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/** 打开外键页签并加载 */
async function openForeignKeys(): Promise<void> {
  designSubTab.value = "foreignKeys";
  await loadForeignKeys();
}

/** 打开版本（DDL  snapshot）页签 */
function openDbSchemaVersion(): void {
  designSubTab.value = "versions";
}

/** 加载当前表外键 */
async function loadForeignKeys(): Promise<void> {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  fkLoading.value = true;
  try {
    foreignKeys.value = await fetchForeignKeys(tab.tableName, currentDatasourceId.value, tab.database);
  } catch (e) {
    foreignKeys.value = [];
    message.error(`加载外键失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    fkLoading.value = false;
  }
}

// 列编辑弹窗
const columnDialogVisible = ref(false);
const columnDialogMode = ref<"add" | "edit">("add");

/** 分组下拉项保持计算属性，兼容元数据补入的类型。 */
const columnTypeSelectOptions = computed(() =>
  COLUMN_TYPE_GROUPS.flatMap(g => g.types.map(t => ({ label: t, value: t, group: g.label })))
);

/** ON UPDATE 下拉项 */
const onUpdateOptions = ON_UPDATE_OPTIONS.map(v => ({ label: v || "不设置", value: v }));
/** 存储引擎下拉项（内核下发） */
const engineOptions = computed(() =>
  tableOptionValues.value.engines.map(e => ({ label: e, value: e }))
);
/** 设计视图的列候选（索引列 / 主键列共用） */
const designColumnOptions = computed(() =>
  designColumns.value.map(c => ({ label: c.name, value: c.name }))
);

/** 列属性表单（对齐后端 DbColumnDef 的全部维度） */
const columnForm = reactive({
  columnName: "",
  type: "VARCHAR",
  size: 255 as number | undefined,
  scale: undefined as number | undefined,
  unsigned: false,
  zerofill: false,
  charset: "",
  collation: "",
  nullable: true,
  defaultValue: "",
  onUpdate: "",
  autoIncrement: false,
  /** ENUM / SET 取值：用换行分隔录入，避免为每个取值再做一个输入框 */
  enumValues: "",
  comment: "",
});
/** 当前正在编辑的列（弹窗打开期间持有；仅弹窗内部读，不参与脏检测） */
const editingDesignColumn = ref<ColumnAttrSource | null>(null);

/** 当前列类型是否需要长度输入 */
const columnNeedsSize = computed<boolean>(() => SIZE_REQUIRED.has(columnForm.type));
/** 当前列类型是否允许小数位 */
const columnAllowsScale = computed<boolean>(() => SCALE_ALLOWED.has(columnForm.type));
/** 当前列类型是否允许 UNSIGNED */
const columnAllowsUnsigned = computed<boolean>(() => UNSIGNED_ALLOWED.has(columnForm.type));
/** 当前列类型是否是枚举/集合（决定是否要展示取值列表） */
const columnIsEnum = computed<boolean>(() => columnForm.type === "ENUM" || columnForm.type === "SET");
/** 当前列类型是否是字符类（决定是否展示字符集/排序规则） */
const columnIsChar = computed<boolean>(() =>
  /CHAR|TEXT|ENUM|SET|JSON/.test(columnForm.type)
);

/** 表属性 / 可选值（内核下发，不在前端硬编码） */
const tableOptionValues = ref<{ engines: string[]; collations: DbCollationItem[] }>({
  engines: [],
  collations: [],
});
/** 按当前列的字符集过滤后的排序规则 */
const columnCollationOptions = computed<DbCollationItem[]>(() => {
  const all = tableOptionValues.value.collations;
  if (!columnForm.charset) return all;
  return all.filter(c => c.charset === columnForm.charset);
});

// 索引新建弹窗
const indexDialogVisible = ref(false);
const indexForm = reactive({
  indexName: "",
  columns: [] as string[],
  unique: false,
  indexType: "BTREE",
  /** 各列前缀长度，与 columns 同序；0 表示整列 */
  prefixes: [] as number[],
  primary: false,
});

// 表属性弹窗
const optionsDialogVisible = ref(false);
const optionsSaving = ref(false);
const optionsForm = reactive({
  engine: "",
  charset: "",
  collation: "",
  comment: "",
  autoIncrement: undefined as number | undefined,
});
const tableOptionOriginal = reactive({
  engine: "",
  charset: "",
  collation: "",
  comment: "",
  autoIncrement: undefined as number | undefined,
});

/** 主键设置弹窗 */
const pkDialogVisible = ref(false);
const pkSaving = ref(false);
/** 待设为主键的列（顺序即复合主键列序）；名字避开已有的 pkColumns（数据网格用的主键列集合） */
const pkDialogColumns = ref<string[]>([]);

/** 表属性的排序规则候选（按当前所选字符集过滤） */
const optionsCollationList = computed<DbCollationItem[]>(() => {
  const all = tableOptionValues.value.collations;
  if (!optionsForm.charset) return all;
  return all.filter(c => c.charset === optionsForm.charset);
});
/** 表属性的排序规则下拉项 */
const optionsCollationOptions = computed(() =>
  optionsCollationList.value.map(c => ({ label: c.collation, value: c.collation }))
);

/**
 * 按字符集拉取可用的排序规则。
 *
 * <p>内核返回的排序规则有数百条，一次性塞进下拉既慢又难用；
 * 先按字符集筛一遍，选中字符集后再刷新。</p>
 *
 * @param charset 字符集，空表示全部
 */
async function loadTableOptionValues(charset?: string) {
  const tab = activeTabObj.value;
  try {
    const data = await fetchDbTableOptionValues(charset, currentDatasourceId.value, tab?.database);
    if (data?.engines || data?.collations) {
      tableOptionValues.value = { engines: data.engines ?? [], collations: data.collations ?? [] };
    }
  } catch {
    // 拉不到就让下拉保持上一次的结果，不阻塞主流程（内核可能不支持 information_schema.ENGINES）
  }
}

/**
 * 把 ENUM / SET 的文本录入解析成取值数组。
 *
 * <p>按逗号或换行分隔，并逐个 trim；空段直接丢弃（用户在末尾多打一个逗号是常态）。
 * 保留空格的取值（`ENUM('a b')` 是合法的），所以只在**首尾** trim。</p>
 *
 * @returns 取值数组
 */
function parseEnumValues(): string[] {
  return columnForm.enumValues
    .split(/[,\n]/)
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

// 单元格内联编辑：当前正在编辑的单元格（用行对象引用定位）
// original 是进入编辑时的原值快照，用于 blur 时「没改就不提交」的判定；
// dirty 记录「用户是否真的动过输入框」—— 光靠值比较区分不了
// 「NULL 格没动」和「NULL 格里输入后清空」（两者都是 ""）。
const editingCell = ref<{
  row: Record<string, any>;
  column: string;
  value: string;
  original: string;
  dirty: boolean;
} | null>(null);

/**
 * 回写正在编辑的单元格文本。
 *
 * <p>只有值真的变了才算 dirty：日期选择器挂载时会同步一次规范化值（null → ""），
 * 那不是用户输入，不能因此把「没动过」判成「改过」。</p>
 *
 * @param v 输入框回传的新值
 */
function setEditingCellValue(v: string | number | null | undefined): void {
  if (editingCell.value) {
    const next = v == null ? "" : String(v);
    if (next !== editingCell.value.value) {
      editingCell.value.dirty = true;
    }
    editingCell.value.value = next;
  }
}
// 主键列集合 + 列类型映射，用于判断可编辑/自增/数字/日期/长文本
const pkColumns = ref(new Set<string>());
const columnTypes = ref(new Map<string, string>());
/**
 * 表头 / 提示里显示的类型文本（带长度与精度）。
 *
 * <p>必须与 {@link columnTypes} 分开存：后者是**裸类型名**，单元格编辑的
 * 数字/日期判定、{@code isBinaryCol}、{@code isLongTextCol}、列表单的 type 都按
 * 裸名匹配 —— 混进 `(255)` 会让 `/INT/` 这类判断全落空，单元格就从数字输入框
 * 退化成文本框。</p>
 */
const columnTypeLabels = ref(new Map<string, string>());
const longTextColumns = ref(new Set<string>());

/**
 * 数据网格的 ReTable 持久化键：同一个 tableId 的列配置落在同一份存档里。
 *
 * <p>必须按「库.表」分键：DBM 是单 ReTable 实例复用、切表只换 props.columns；
 * 不传 tableId 时组件回落到路由 path（db-manager 路由），所有表的列序共用
 * 同一个存档 —— A 表拖完的顺序会把 B 表的覆盖掉，刷新就串。以前「表头列
 * 一动就丢失」的真因不是没落盘，是存档被别的表反复覆盖了。</p>
 *
 * @returns 数据源.库.表 三段键；切表时自动换键，组件的 tableId/columns
 * watcher 会重载对应存档（仅当季数据，无意义的顺序也被过滤）。
 */
const tableGridId = computed(() => {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return "";
  return `dbm-grid:${currentDatasourceId.value}.${tab.database || activeDatabase.value}.${tab.tableName}`;
});

/**
 * ReTable 多选聚合键。 按 rowKey 字段聚合选中行，默认值是 id；被管理的库表未必有 id 列
 * （例如 MySQL 任意业务表），rowKey 取不到值时选中行会被聚合成空数组，
 * 表现为勾选框可选但「已选 N 行 / 删除选中」不出现。这里优先用真实主键列，
 * 无主键表退回首列，仍无列时回退组件默认值。</p>
 */
const gridRowKey = computed<string>(() => {
  const pk = [...pkColumns.value][0];
  if (pk) {
    return pk;
  }
  return tableData.columns.length > 0 ? tableData.columns[0] : "id";
});

/* ==================== 表列元数据（注释 / 类型 / 长度精度 / 主键） ==================== */

/**
 * 表列元数据缓存：键 = {@code 数据源.库.表}。
 *
 * <p>列清单只在**结构可能变**的时候才有必要重取。翻页、排序、改每页条数、
 * 开关「统计总数」、切回已打开的页签，全都不改变列定义 —— 以前每一条数据请求
 * 后面都跟着两次 {@code /columns}（注释一次、主键类型一次），于是一次翻页变成
 * 三个请求，而 {@code /columns} 在大表上要读 information_schema，比 {@code /data}
 * 还慢。这里按「库.表」做会话内缓存，DDL 之后由 {@link invalidateTableMeta} 清掉。</p>
 */
const tableMetaCache = new Map<string, DbColumnInfo[]>();

/** 正在飞的列清单请求：并发调同一张表时只打一次，避免「两份元数据互相覆盖」 */
const tableMetaInflight = new Map<string, Promise<DbColumnInfo[]>>();

/** 已经把元数据写进表格状态的那张表（键同 {@link tableMetaKey}），翻页时据此跳过重写 */
let tableMetaAppliedKey = "";

/**
 * 列元数据缓存键
 * @param db    库名（SQLite 这类无库概念的内核传空串）
 * @param table 表名
 */
function tableMetaKey(db: string, table: string): string {
  return `${currentDatasourceId.value}.${db || ""}.${table}`;
}

/**
 * 取某张表的列元数据（带缓存 + 并发合并）。
 *
 * @param db    库名
 * @param table 表名
 * @param force 强制重取（显式刷新 / DDL 之后）
 * @returns 列清单
 */
function loadTableColumnsCached(db: string, table: string, force = false): Promise<DbColumnInfo[]> {
  const key = tableMetaKey(db, table);
  if (!force) {
    const cached = tableMetaCache.get(key);
    if (cached) return Promise.resolve(cached);
    const flying = tableMetaInflight.get(key);
    if (flying) return flying;
  }
  const pending = fetchTableColumns(table, currentDatasourceId.value, db)
    .then(cols => {
      const list = cols || [];
      tableMetaCache.set(key, list);
      // 表页签/大纲与左侧树共享同一份响应式字段缓存；否则表页签已取到字段，
      // 大纲仍会因只读 tableColumnsCache 而停在「打开一张表」空态。
      tableColumnsCache[tableNodeKey(db, table)] = list;
      return list;
    })
    .finally(() => {
      // 只清理自己那一条：force 重取可能已经把这个键换成了新的请求
      if (tableMetaInflight.get(key) === pending) tableMetaInflight.delete(key);
    });
  tableMetaInflight.set(key, pending);
  return pending;
}

/**
 * 丢弃列元数据缓存（DDL 之后必须调用）。
 *
 * <p>加列 / 改列 / 删列 / 改主键 / 改备注 / 删表 / 改表名之后若不清，
 * 表头、格内编辑控件、主键定位还会按旧结构算 —— 现象是「列都删了表头还在」，
 * 或者「新增的自增列被当成普通列要求填值」。</p>
 *
 * @param db    库名；省略表示当前数据源的全部库
 * @param table 表名；省略表示整库
 */
function invalidateTableMeta(db?: string, table?: string): void {
  if (db !== undefined && table !== undefined) {
    // 元数据可能没取到（请求失败），但快照照样存在：按库表名直删，不依赖缓存键是否存在
    tabDataCache.delete(`table-${db}.${table}`);
  }
  const prefix = `${currentDatasourceId.value}.`;
  for (const key of [...tableMetaCache.keys()]) {
    if (!key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    const dot = rest.indexOf(".");
    const keyDb = rest.slice(0, dot);
    const keyTable = rest.slice(dot + 1);
    if (db !== undefined && keyDb !== db) continue;
    if (table !== undefined && keyTable !== table) continue;
    tableMetaCache.delete(key);
    // 数据快照里的行是按旧列取的，结构变了它就不再可信
    tabDataCache.delete(`table-${keyDb}.${keyTable}`);
    if (tableMetaAppliedKey === key) tableMetaAppliedKey = "";
  }
}

/**
 * 把列元数据 / 数据快照这几份「按库表缓存」的状态整个清空。
 *
 * <p>换数据源时不能按当前数据源前缀去挑：切换那一刻 {@code currentDatasourceId}
 * 已经变成新值，按前缀清只会清到「还没存过东西的新库」，旧数据源的键反倒留着。</p>
 */
function resetTableCaches(): void {
  tableMetaCache.clear();
  tableMetaInflight.clear();
  tableMetaAppliedKey = "";
  tabDataCache.clear();
  sqlColumnCache.clear();
}

/**
 * 把列元数据写进表格状态（表头注释 / 类型 / 长度精度 / 主键 / 长文本）。
 *
 * <p>注释按列名存，所以换表时必须整体替换而不是累加：
 * 否则两张表有同名列时，上一张表的注释会串到新表头上去。</p>
 *
 * @param cols 列清单
 */
function applyTableMeta(cols: DbColumnInfo[]): void {
  const pk = new Set<string>();
  const types = new Map<string, string>();
  const labels = new Map<string, string>();
  const long = new Set<string>();
  const comments: Record<string, string> = {};
  cols.forEach(c => {
    const t = (c.type || "").toUpperCase();
    types.set(c.name, t);
    // 展示文本带长度 / 精度（VARCHAR(255)、DECIMAL(10,2)），裸类型名不动
    labels.set(c.name, formatColumnTypeLabel(t, c.size, c.scale));
    if (c.isPrimaryKey) pk.add(c.name);
    if (t.includes("TEXT") || t.includes("BLOB") || t.includes("CLOB")) long.add(c.name);
    if (c.remark) comments[c.name] = c.remark;
  });
  pkColumns.value = pk;
  columnTypes.value = types;
  columnTypeLabels.value = labels;
  longTextColumns.value = long;
  Object.keys(columnComments).forEach(k => delete columnComments[k]);
  Object.assign(columnComments, comments);
}

/**
 * 加载并应用当前表的列元数据（注释 / 主键 / 类型，一次请求全部到位）。
 *
 * <p>元数据是「随表走」的，不是「随请求走」的：同一张表已经应用过就直接返回，
 * 于是一次翻页、一次排序不再顺带发两次 {@code /columns}。
 * 显式刷新与 DDL 之后传 {@code force} 重取。</p>
 *
 * @param tab   当前表页签
 * @param force 强制重取
 */
async function loadTableMeta(tab: Tab | undefined, force = false): Promise<void> {
  if (!tab?.tableName) return;
  const key = tableMetaKey(tab.database || activeDatabase.value, tab.tableName);
  if (!force && tableMetaAppliedKey === key) return;
  try {
    const cols = await loadTableColumnsCached(tab.database || activeDatabase.value, tab.tableName, force);
    // 期间可能已切表：过期响应会把主键集合/列类型写成上一张表的，必须丢弃
    if (activeTab.value !== tab.id) {
      return;
    }
    applyTableMeta(cols);
    tableMetaAppliedKey = key;
    // 注释 / 类型补齐后表头会从 1 行变 2~3 行，必须重量一次高度
    void nextTick(refreshHeaderHeight);
  } catch {
    // 元数据加载失败不阻塞数据展示
  }
}




// ---------- 当前页查找（Ctrl+F） ----------
// 只搜「已经取到本地的那一页」：不额外打 /data，也不改变服务端过滤条件。
// 与 WHERE / 高级筛选是两件事 —— 前者是「在当前结果里找」，后者是「让服务端少返回」。
const {
  findOpen, findQuery, findCursor, findMatches, findHit, openFind, closeFind, stepFind, onFindEnter,
} = useDbmPageFind(tableData);

// ---------- BLOB / 二进制 / 长文本查看器（Navicat 的 Blob Viewer） ----------
/** 该列是不是二进制类型（值以 base64 下发，必须解成字节才看得出内容） */
function isBinaryCol(col: string): boolean {
  const t = (columnTypes.value.get(col) || "").toLowerCase();
  return t.includes("blob") || t.includes("binary") || t === "bytea";
}

/** 该列是不是长文本（值直接是文本，但太长不宜塞进格子） */
function isLongTextCol(col: string): boolean {
  return longTextColumns.value.has(col);
}





const blobVisible = ref(false);
const blobEditing = ref(false);
const blobSaving = ref(false);
const blobMode = ref<"text" | "hex" | "image">("hex");
const blobColumn = ref("");
const blobBase64 = ref("");
const blobText = ref("");
const blobHex = ref("");
const blobImageSrc = ref("");
const blobIsBinary = ref(false);
/** 当前查看器对应的行（保存时要靠它定位主键） */
const blobRow = ref<Record<string, unknown> | null>(null);

const blobModes = computed(() => {
  const modes: ("text" | "hex" | "image")[] = [];
  if (!blobIsBinary.value) {
    modes.push("text");
  }
  modes.push("hex");
  if (blobImageSrc.value) {
    modes.push("image");
  }
  // 只有可解码成文本的二进制才提供「文本」视图。
  // bytesToText 对不可解码的字节会给出替换符 U+FFFD，因此「解码后没有替换符」才是可读文本；
  // 此前正则被写成了「至多一个 U+951F」，恒为真，导致纯二进制（图片、压缩包）也被塞进满是替换符的「文本」页签。
  if (blobIsBinary.value && blobText.value && !/\uFFFD/.test(blobText.value)) {
    modes.unshift("text");
  }
  return modes;
});
const blobModeOptions = computed<ReButtonGroupOption[]>(() =>
  blobModes.value.map((mode) => ({ value: mode, label: BLOB_MODE_LABELS[mode] })),
);

function setBlobMode(mode: string): void {
  if (blobModes.value.some((availableMode) => availableMode === mode)) {
    blobMode.value = mode as "text" | "hex" | "image";
  }
}

const blobTitle = computed(() => `内容查看器 · ${blobColumn.value}`);
const blobMeta = computed(() => {
  const bytes = blobBase64.value ? base64ToBytes(blobBase64.value).length : 0;
  return blobIsBinary.value
    ? `二进制 · ${formatBytes(bytes)}`
    : `文本 · ${blobText.value.length} 字符`;
});


/** 格子里的摘要：一行就能看出「多大、什么类型」 */
function blobSummary(col: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "(空)";
  if (!isBinaryCol(col)) {
    const s = String(value);
    return `${s.length} 字符`;
  }
  const bytes = base64ToBytes(String(value)).length;
  const mime = sniffImageMime(base64ToBytes(String(value)));
  return `${formatBytes(bytes)}${mime ? " · 图片" : ""}`;
}

function blobIcon(col: string, value: unknown): string {
  if (!isBinaryCol(col)) return "Document";
  if (value === null || value === undefined || value === "") return "Document";
  const mime = sniffImageMime(base64ToBytes(String(value)));
  return mime ? "Picture" : "Coin";
}

/**
 * 打开内容查看器。
 *
 * @param row   当前行
 * @param col   列名
 * @param value 单元格原始值（二进制列是 base64 文本）
 */
function openBlobViewer(row: Record<string, unknown>, col: string, value: unknown): void {
  blobRow.value = row;
  blobColumn.value = col;
  blobEditing.value = false;
  blobIsBinary.value = isBinaryCol(col);
  if (value === null || value === undefined) {
    blobBase64.value = "";
    blobText.value = "";
    blobHex.value = "";
    blobImageSrc.value = "";
  } else if (blobIsBinary.value) {
    blobBase64.value = String(value);
    const bytes = base64ToBytes(String(value));
    blobHex.value = bytesToHex(bytes);
    blobText.value = bytesToText(bytes);
    const mime = sniffImageMime(bytes);
    blobImageSrc.value = mime
      ? `data:${mime};base64,${String(value).replace(/\s+/g, "")}`
      : "";
  } else {
    blobText.value = String(value);
    blobBase64.value = btoa(String(value).split("").map(c =>
      // 非 ASCII 用 encodeURIComponent 兜底，否则 btoa 会抛
      c.charCodeAt(0) < 128 ? c : "%" + c.charCodeAt(0).toString(16).padStart(2, "0"),
    ).join(""));
    blobHex.value = bytesToHex(base64ToBytes(blobBase64.value));
    blobImageSrc.value = "";
  }
  blobMode.value = blobImageSrc.value ? "image" : (blobIsBinary.value ? "hex" : "text");
  blobVisible.value = true;
}

/** 下载原始内容 */
function downloadBlob(): void {
  const bytes = base64ToBytes(blobBase64.value);
  const mime = sniffImageMime(bytes) || "application/octet-stream";
  // 包成 ArrayBuffer 再给 Blob：TS 的 Uint8Array 泛型与 BlobPart 不兼容
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${blobColumn.value}.${mime.split("/")[1] || "bin"}`;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * 保存查看器里的编辑。
 *
 * <p>二进制列在文本视图里改完要**重新编码成 base64**；
 * 而后端会把 base64 解回字节再绑定（否则存进去的是 base64 的 ASCII 文本）。</p>
 */
async function saveBlob(): Promise<void> {
  const row = blobRow.value;
  const tab = activeTabObj.value;
  if (!row || !tab?.tableName) return;
  const keys = Object.keys(row);
  const primaryKey: Record<string, unknown> = {};
  for (const k of pkColumns.value) {
    if (keys.includes(k)) primaryKey[k] = row[k];
  }
  if (Object.keys(primaryKey).length === 0) {
    message.error("该表没有主键，无法定位要修改的行");
    return;
  }
  const value = blobIsBinary.value
    // 用 TextEncoder 重新编码：手工 charCodeAt 拼接对非 ASCII 会算错字节数
    ? bytesToBase64(new TextEncoder().encode(blobText.value))
    : blobText.value;
  blobSaving.value = true;
  try {
    await updateDbCell({
      tableName: tab.tableName,
      column: blobColumn.value,
      newValue: value,
      primaryKey,
      database: tab.database || activeDatabase.value,
      datasourceId: currentDatasourceId.value,
    });
    row[blobColumn.value] = value;
    blobEditing.value = false;
    blobBase64.value = value;
    if (blobIsBinary.value) {
      const bytes = base64ToBytes(String(value));
      blobHex.value = bytesToHex(bytes);
      const mime = sniffImageMime(bytes);
      blobImageSrc.value = mime ? `data:${mime};base64,${value}` : "";
    }
    message.success("已保存");
    void loadTableData(tab);
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    blobSaving.value = false;
  }
}

/**
 * 把查看器里的这一列写成 NULL。
 *
 * <p>长文本 / 二进制列没有格内编辑器，网格里的 NULL 按钮也只在文本编辑器中出现，
 * 所以这里是它们唯一的 NULL 入口。走与 {@link saveBlob} 同一条单格更新接口。</p>
 */
async function saveBlobNull(): Promise<void> {
  const row = blobRow.value;
  const tab = activeTabObj.value;
  if (!row || !tab?.tableName) return;
  const keys = Object.keys(row);
  const primaryKey: Record<string, unknown> = {};
  for (const k of pkColumns.value) {
    if (keys.includes(k)) primaryKey[k] = row[k];
  }
  if (Object.keys(primaryKey).length === 0) {
    message.error("该表没有主键，无法定位要修改的行");
    return;
  }
  blobSaving.value = true;
  try {
    await updateDbCell({
      tableName: tab.tableName,
      column: blobColumn.value,
      newValue: null,
      primaryKey,
      database: tab.database || activeDatabase.value,
      datasourceId: currentDatasourceId.value,
    });
    row[blobColumn.value] = null;
    blobEditing.value = false;
    blobBase64.value = "";
    blobText.value = "";
    blobHex.value = "";
    blobImageSrc.value = "";
    blobVisible.value = false;
    message.success(`已将 ${blobColumn.value} 置为 NULL`);
    void loadTableData(tab);
  } catch (e) {
    message.error(`置为 NULL 失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    blobSaving.value = false;
  }
}



function isStringCol(col: string) {
  return STRING_LIKE_TYPE.test((columnTypes.value.get(col) || "").toUpperCase());
}

/** 按列类型决定提交值：字符列空串保留，其余类型（含数字）空值一律是 NULL */
function normalizeCellValue(col: string, raw: string) {
  if (raw === "") {
    // 字符列按「编辑器里是什么就写什么」处理 —— 以前一律转 null，用户清空
    // 文本格就等于把值改成 NULL，想写空串（'' 与 NULL 在 MySQL 里是两个值）
    // 没有入口。日期 / JSON / 布尔 / 二进制没有空串语义，仍然落 NULL。
    return isStringCol(col) ? "" : null;
  }
  const t = (columnTypes.value.get(col) || "").toUpperCase();
  if (/INT|DECIMAL|NUMERIC|FLOAT|DOUBLE/.test(t)) {
    const n = Number(raw);
    return Number.isFinite(n) ? n : raw;
  }
  return raw;
}

function isNumericCol(col: string) {
  return /INT|DECIMAL|NUMERIC|FLOAT|DOUBLE/.test(columnTypes.value.get(col) || "");
}
/**
 * 该列 + 该取值是否该用日期 / 时间选择器。
 *
 * <p>口径统一到 {@code utils/dbTemporal.resolveTemporalKind}，格内编辑与
 * 行弹窗都走它 —— 以前格内编辑压根不看类型（时间列只能当文本框手敲），
 * 弹窗则是另一份正则 {@code isDateCol}，两处判定必然漂移。</p>
 *
 * <p>{@code resolveTemporalKind} 还会做一次修正：类型名是 {@code DATE}
 * 但值里带非零时刻（Oracle DATE 是「日期 + 时刻」）时升级成 datetime，
 * 否则用户一选值就把时刻清零了，而界面上完全看不出丢了东西。</p>
 *
 * @param col   列名
 * @param value 当前取值（数据库原样下发）
 * @returns 选择器形态；不是日期时间类返回 null
 */
function temporalKindOf(col: string, value: unknown): DbTemporalKind | null {
  return resolveTemporalKind(columnTypes.value.get(col), value);
}

/**
 * 把一整行的日期 / 时间列收敛成选择器格式串。
 *
 * <p><b>为什么必须在父层做</b>：后端把 {@code DATE / TIME / TIMESTAMP / YEAR}
 * 序列化成 epoch 毫秒数（{@code d_col: 1792944000000}），原样带进行弹窗会出两种错：</p>
 * <ul>
 *   <li>{@code SET d_col = 1792944000000} —— 把毫秒数写进 DATE 列；</li>
 *   <li>{@code WHERE d_col = 1792944000000} —— MySQL 拿 DATE 列按数字比较
 *       （{@code 20261026}），永远匹配不到，UPDATE 静默影响 0 行，
 *       用户还以为保存成功了。</li>
 * </ul>
 *
 * <p>以前把希望寄托在子组件挂载时回写表单值上，但弹窗不销毁时子组件根本不会
 * 重新挂载，回写只发生在「第一次打开」—— 第二次打开就退回毫秒数。
 * 在这里一次性收敛，SET 与 WHERE 拿到的就是同一份可读值。</p>
 *
 * @param row 表格行原值
 * @returns 新对象，日期时间列已换成 {@code YYYY-MM-DD HH:mm:ss} 之类的格式串
 */
function normalizeRowValues(row: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = { ...row };
  for (const col of Object.keys(out)) {
    const kind = resolveTemporalKind(columnTypes.value.get(col), out[col]);
    if (kind) {
      out[col] = toTemporalPickerValue(kind, out[col]);
    }
  }
  return out;
}
/** 自增主键：主键列且为整数类型，新增行时留空由数据库生成 */
function isAutoIncrement(col: string) {
  return pkColumns.value.has(col) && /INT/.test(columnTypes.value.get(col) || "");
}

/**
 * 开始编辑单元格。
 *
 * <p>主键列同样可编辑：定位用的主键在 {@link saveCell} 里、发请求**之前**从当前行取出，
 * 因此改主键的语义天然是「按旧主键定位、把新值写进去」，不会因为主键变了而丢失目标行。
 * 以前在这里拦下主键列，用户只能改用 SQL 控制台改，代价远大于收益。</p>
 *
 * @param row   行对象
 * @param col   列名
 * @param value 当前值
 */
function startEditCell(row: Record<string, any>, col: string, value: unknown) {
  const text = value === null || value === undefined ? "" : String(value);
  editingCell.value = { row, column: col, value: text, original: text, dirty: false };
}

function cancelCell() {
  editingCell.value = null;
}

/**
 * 编辑框失焦处理：值未变只关闭编辑器、不打后端；值有变化才提交。
 *
 * <p><b>为什么要区分</b>：以前 {@code @blur} 一律 {@link saveCell}，用户只是点开
 * 单元格、什么都没改就点回别处，也会触发一次 UPDATE —— 内容没动却对库写一列，
 * 聚焦弹窗抢焦点造成的「暂时失焦」同样会误提交。现在把无变化的 blur 当取消处理，
 * 只关编辑器不发请求；真正要落库就走 Enter / Ctrl+Enter 提交，或改完值后 blur。</p>
 *
 * <p>比较用 {@link normalizeCellValue} 归一化后的值，而不是原始字符串：
 * 数字列从库里读回来是 {@code 123}、编辑框里是 {@code "123"}，字符不同但语义相同，
 * 这种「没改」不应发请求。</p>
 *
 * @param row 行对象
 * @param col 列名
 */
function onEditBlur(row: Record<string, any>, col: string) {
  const cell = editingCell.value;
  if (!cell) return;
  const unchanged = normalizeCellValue(col, cell.value) === normalizeCellValue(col, cell.original);
  if (!unchanged || cell.dirty) {
    // 值变了 → 照常提交；值没变但用户动过（NULL 格里输入后清空）→ 也要提交，
    // 否则「把 NULL 改成空串」永远没有落库路径。
    void saveCell(row, col);
    return;
  }
  // 完全没动过：仅关闭编辑态，等价于取消，绝不打库
  editingCell.value = null;
}

/**
 * 单元格 Enter 提交。
 *
 * <p>输入法（中文拼音、日文假名）在选词时也会派发 Enter，此时事件带
 * {@code isComposing=true}（老浏览器只有 keyCode 229）。不挡这一下，
 * 用户敲回车选字就会把半截拼音当新值写进库，而且编辑器立刻关掉，
 * 看起来像「自己的输入被吞了」。命中输入法时直接放行，交给 IME。</p>
 *
 * <p>Ctrl/Cmd+Enter 也命中 keyup.enter，行为不变。</p>
 *
 * @param event 键盘事件
 * @param row   行对象
 * @param col   列名
 */
function onCellEnter(event: KeyboardEvent, row: Record<string, any>, col: string) {
  if (event.isComposing || event.keyCode === 229) return;
  const cell = editingCell.value;
  if (!cell) return;
  // 没动过就直接回车：只关闭编辑器。以前这里无条件提交，NULL 文本格会被
  // 悄悄写成空串（界面看不出区别，但 IS NULL 查不到了）。
  if (!cell.dirty) {
    editingCell.value = null;
    return;
  }
  void saveCell(row, col);
}

/**
 * 显式把单元格写成 NULL。
 *
 * <p>文本列清空输入框现在保存空串（''），NULL 必须由这个动作显式表达；
 * 否则「清空」到底该落 '' 还是 NULL 永远只能猜一个。</p>
 *
 * @param row 行对象
 * @param col 列名
 */
async function saveCellNull(row: Record<string, any>, col: string) {
  if (!editingCell.value) return;
  await commitCell(row, col, null);
}

/**
 * 提交前的类型校验。
 *
 * <p>数字列输入了非数字时，以前会把原串直接发给后端，靠数据库报错再整表刷新 ——
 * 用户看到的是一条英文 SQL 错误，且刚敲的内容已经丢了。这里先拦一道。</p>
 *
 * @param col 列名
 * @param raw 编辑器原文
 * @returns 错误文案；null 表示通过
 */
function validateCellValue(col: string, raw: string): string | null {
  if (raw === "" || !isNumericCol(col)) return null;
  if (Number.isFinite(Number(raw))) return null;
  return `${col} 是数字列，请输入数字（当前：${raw}）`;
}

async function saveCell(row: Record<string, any>, col: string) {
  const cell = editingCell.value;
  if (!cell) return;
  // 兜底：没动过就不提交（Enter / 选择器 commit 之外的新调用方也走这条规则）
  if (!cell.dirty) {
    editingCell.value = null;
    return;
  }
  const invalid = validateCellValue(col, cell.value);
  if (invalid) {
    // 编辑器保持打开：用户改完还能继续提交，不用重新点格子
    message.warning(invalid);
    return;
  }
  await commitCell(row, col, normalizeCellValue(col, cell.value));
}


const cellUndoStack = ref<CellEditRecord[]>([]);
const cellRedoStack = ref<CellEditRecord[]>([]);

/** 当前页签是否有可撤销 / 可重做的编辑 */
const canUndoCell = computed(() => {
  const id = activeTab.value;
  return !!id && cellUndoStack.value.some(r => r.tabId === id);
});
const canRedoCell = computed(() => {
  const id = activeTab.value;
  return !!id && cellRedoStack.value.some(r => r.tabId === id);
});

// 切页签就丢弃撤销栈：记录里的行对象属于上一张表，跨表撤销会按旧主键打到别的数据上
watch(activeTab, () => {
  cellUndoStack.value = [];
  cellRedoStack.value = [];
  // 查找条也只对当前页签有意义
  findOpen.value = false;
  findQuery.value = "";
  findCursor.value = 0;
});

/**
 * 记一次编辑（新的编辑会使重做栈失效）。
 *
 * @param record 编辑记录
 */
function pushCellHistory(record: CellEditRecord): void {
  cellUndoStack.value.push(record);
  if (cellUndoStack.value.length > MAX_CELL_UNDO) {
    cellUndoStack.value.shift();
  }
  cellRedoStack.value = [];
}

/**
 * 撤销当前页签最近一次单元格编辑。
 *
 * @returns 是否真的撤销了（没有可撤销记录时 false）
 */
async function undoCellEdit(): Promise<boolean> {
  const tabId = activeTab.value;
  if (!tabId) return false;
  const index = cellUndoStack.value.map(r => r.tabId).lastIndexOf(tabId);
  if (index < 0) return false;
  const record = cellUndoStack.value[index];
  cellUndoStack.value.splice(index, 1);
  const ok = await commitCell(record.row, record.column, record.before, { record: false });
  if (!ok) {
    cellUndoStack.value.splice(index, 0, record);
    return false;
  }
  cellRedoStack.value.push(record);
  message.success(`已撤销：${record.column}`);
  return true;
}

/**
 * 重做当前页签最近一次被撤销的编辑。
 *
 * @returns 是否真的重做了
 */
async function redoCellEdit(): Promise<boolean> {
  const tabId = activeTab.value;
  if (!tabId) return false;
  const index = cellRedoStack.value.map(r => r.tabId).lastIndexOf(tabId);
  if (index < 0) return false;
  const record = cellRedoStack.value[index];
  cellRedoStack.value.splice(index, 1);
  const ok = await commitCell(record.row, record.column, record.after, { record: false });
  if (!ok) {
    cellRedoStack.value.splice(index, 0, record);
    return false;
  }
  cellUndoStack.value.push(record);
  message.success(`已重做：${record.column}`);
  return true;
}

/**
 * 提交一个单元格的新值（定位、影响行数校验、失败回滚都在这里）。
 *
 * @param row      行对象
 * @param col      列名
 * @param newValue 归一化后的新值
 * @param options  record=false 时不写撤销栈（撤销/重做自身走这条）
 * @returns 是否提交成功
 */
async function commitCell(
  row: Record<string, any>,
  col: string,
  newValue: unknown,
  options: { record?: boolean } = {},
): Promise<boolean> {
  editingCell.value = null;
  const tab = activeTabObj.value;
  if (!tab?.tableName) return false;
  const pk: Record<string, unknown> = {};
  pkColumns.value.forEach(k => { pk[k] = row[k]; });
  if (Object.keys(pk).length === 0) {
    message.warning("该表无主键，无法定位更新");
    return false;
  }
  // 撤销要写回的原值：NULL 归一成 null，避免 undefined 序列化丢失
  const before = row[col] ?? null;
  try {
    const affected = await updateDbCell({
      tableName: tab.tableName,
      column: col,
      newValue,
      primaryKey: pk,
      database: tab.database || activeDatabase.value,
      datasourceId: currentDatasourceId.value,
    });
    // 必须看影响行数，不能只看有没有抛异常。
    // 后端在「主键定位不到行」时返回 data=0 且 msg 仍是「操作成功」
    // （实测：主键指向已被删掉的行就是这种结果），不判就会对用户谎报成功，
    // 而且下面 row[col] = newValue 会把界面改成库里根本没有的值，
    // 直到下一次刷新才对 —— 现场排查时极具误导性。
    if (typeof affected === "number" && affected === 0) {
      message.warning(`未找到要更新的行（主键 ${JSON.stringify(pk)}），可能已被他人删除，请刷新后重试`);
      refreshTableData();
      return false;
    }
    message.success(`已更新 ${col}`);
    row[col] = newValue;
    if (options.record !== false) {
      pushCellHistory({ tabId: tab.id, row, column: col, before, after: newValue });
    }
    void silentRefreshTableData(tab);
    return true;
  } catch (e) {
    message.error(`保存失败: ${String((e as Error)?.message ?? e)}`);
    refreshTableData();
    return false;
  }
}

/** 清空表：二次确认后 TRUNCATE/DELETE */
async function confirmTruncate(tableName?: string, database?: string) {
  if (!tableName) {
    message.warning("请先选择一个表");
    return;
  }
  const db = database || activeDatabase.value;
  try {
    await message.confirm(
      `确定清空表 ${tableName} 吗？将删除全部数据且不可恢复！`,
      "清空表",
      "清空",
      "取消",
      "warning",
      { confirmButtonClass: "el-button--danger" }
    );
  } catch {
    return;
  }
  try {
    await truncateDbTable(tableName, currentDatasourceId.value, db);
    message.success("表已清空");
    const tab = activeTabObj.value;
    if (tab?.type === "table" && tab.tableName === tableName) {
      refreshTableData();
    }
  } catch (e) {
    message.error(`清空失败: ${String((e as Error)?.message ?? e)}`);
  }
}

// ===== 索引 =====
function openIndexes() {
  designSubTab.value = "indexes";
  loadIndexes();
}

async function loadIndexes() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  indexLoading.value = true;
  try {
    indexes.value = await fetchDbIndexes(tab.tableName, currentDatasourceId.value, tab.database);
  } catch (e) {
    message.error(`加载索引失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    indexLoading.value = false;
  }
}

function reloadDesignArea() {
  if (designSubTab.value === "columns") {
    const tab = activeTabObj.value;
    if (tab) {
      loadTableDesign(tab);
    }
  } else if (designSubTab.value === "indexes") {
    loadIndexes();
  } else {
    void loadForeignKeys();
  }
}

function openIndexDialog() {
  Object.assign(indexForm, {
    indexName: "",
    columns: [] as string[],
    unique: false,
    indexType: "BTREE",
    prefixes: [] as number[],
    primary: false,
  });
  indexDialogVisible.value = true;
}

/**
 * 调整复合索引的列序。
 *
 * <p>索引列的顺序决定前缀能不能命中，改列序是复合索引最常做的调整，
 * 但下拉多选本身不提供排序控件，所以额外给上移/下移。
 * 后端按数组顺序原样建索引（不排序），因此这里的顺序就是最终列序。</p>
 *
 * @param index 当前列下标
 * @param delta 移动方向：-1 上移，1 下移
 */
function moveIndexColumn(index: number, delta: number) {
  const next = index + delta;
  if (next < 0 || next >= indexForm.columns.length) return;
  const cols = [...indexForm.columns];
  [cols[index], cols[next]] = [cols[next], cols[index]];
  indexForm.columns = cols;
  // 前缀长度跟着列一起走，否则改序后前缀会挂到错误的列上（且不会有任何提示）
  const prefixes = normalizePrefixes(cols, indexForm.prefixes);
  indexForm.prefixes = prefixes;
}


/**
 * 调整主键的列序。
 *
 * @param index 当前列下标
 * @param delta 移动方向：-1 上移，1 下移
 */
function movePkColumn(index: number, delta: number) {
  const next = index + delta;
  if (next < 0 || next >= pkDialogColumns.value.length) return;
  const cols = [...pkDialogColumns.value];
  [cols[index], cols[next]] = [cols[next], cols[index]];
  pkDialogColumns.value = cols;
}

/** 当前全部可选字符集（由内核下发） */
const charsetOptions = computed<Array<{ label: string; value: string }>>(() => {
  const seen = new Set<string>();
  const list: Array<{ label: string; value: string }> = [];
  for (const c of tableOptionValues.value.collations) {
    if (!c.charset || seen.has(c.charset)) continue;
    seen.add(c.charset);
    list.push({ label: c.charset, value: c.charset });
  }
  return list;
});

/**
 * 列的字符集变了就刷新排序规则下拉，并清掉不属于新字符集的旧排序规则。
 *
 * <p>不清的话会把 utf8mb4_general_ci 提交到 latin1 列上，内核会报
 * "COLLATION 'utf8mb4_general_ci' is not valid for CHARACTER SET 'latin1'" ——
 * 用户只能从报错里反推哪里错了。</p>
 *
 * @param charset 新选的字符集
 */
function onColumnCharsetChange(charset: string | number | (string | number)[] | null) {
  if (typeof charset !== "string" || !charset) {
    columnForm.collation = "";
    return;
  }
  void loadTableOptionValues(charset);
  const stillValid = tableOptionValues.value.collations.some(
    c => c.collation === columnForm.collation && c.charset === charset
  );
  if (!stillValid) {
    columnForm.collation = "";
  }
}

/**
 * 表属性的字符集变了就清掉不匹配的排序规则（同 {@link onColumnCharsetChange}）。
 *
 * @param charset 新选的字符集
 */
function onOptionsCharsetChange(charset: string | number | (string | number)[] | null) {
  if (typeof charset !== "string" || !charset) return;
  void loadTableOptionValues(charset);
  if (tableOptionValues.value.collations.length > 0) {
    const stillValid = tableOptionValues.value.collations.some(
      c => c.collation === optionsForm.collation && c.charset === charset
    );
    if (!stillValid) {
      optionsForm.collation = "";
    }
  }
}

async function saveIndex() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  if (!indexForm.primary && !indexForm.indexName.trim()) {
    message.warning("请输入索引名");
    return;
  }
  if (indexForm.columns.length === 0) {
    message.warning("请选择至少一列");
    return;
  }
  try {
    await createDbIndex(tab.tableName, {
      indexName: indexForm.indexName.trim(),
      columns: indexForm.columns,
      unique: indexForm.primary ? true : indexForm.unique,
      indexType: indexForm.indexType || undefined,
      prefixes: indexForm.prefixes.length > 0 ? indexForm.prefixes : undefined,
      primary: indexForm.primary,
      database: tab.database,
      datasourceId: currentDatasourceId.value,
    });
    message.success(indexForm.primary ? "已设为主键" : "索引已创建");
    indexDialogVisible.value = false;
    await loadIndexes();
    await loadTableDesign(tab);
    // 主键变了 → 列元数据（主键集合 / 自增列）必须重算，否则单元格编辑还按旧主键定位
    invalidateTableMeta(tab.database, tab.tableName);
    void loadTableMeta(tab, true);
  } catch (e) {
    message.error(`${indexForm.primary ? "设置主键" : "创建索引"}失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/**
 * 打开表属性弹窗。
 *
 * <p>同时拉两样东西：当前表属性（回填表单）与内核可选值（引擎 / 排序规则下拉）。
 * 可选值必须由内核下发 —— 不同内核、不同版本可用的引擎与排序规则不同，
 * 前端硬编码会让用户选到内核不认的值。</p>
 */
async function openTableOptionsDialog() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  await loadTableOptionValues();
  try {
    const data = await fetchDbTableOptions(tab.tableName, currentDatasourceId.value, tab.database);
    Object.assign(optionsForm, {
      engine: data?.engine ?? "",
      charset: data?.charset ?? "",
      collation: data?.collation ?? "",
      comment: data?.comment ?? "",
      autoIncrement: data?.autoIncrement ?? undefined,
    });
    Object.assign(tableOptionOriginal, { ...optionsForm });
    optionsDialogVisible.value = true;
  } catch (e) {
    message.error(`读取表属性失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/**
 * 保存表属性。
 *
 * <p>只提交**真正改动过的字段**：后端把「未传」理解为不改，
 * 若把整个表单原样回传，会把用户没碰过的字段也写一遍，
 * 在大表上是纯粹的锁竞争。</p>
 */
async function saveTableOptions() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  const payload: Record<string, unknown> = {};
  if (optionsForm.engine !== tableOptionOriginal.engine) payload.engine = optionsForm.engine;
  if (optionsForm.charset !== tableOptionOriginal.charset) payload.charset = optionsForm.charset;
  if (optionsForm.collation !== tableOptionOriginal.collation) payload.collation = optionsForm.collation;
  if (optionsForm.comment !== tableOptionOriginal.comment) payload.comment = optionsForm.comment;
  if (optionsForm.autoIncrement !== tableOptionOriginal.autoIncrement) {
    payload.autoIncrement = optionsForm.autoIncrement;
  }
  if (Object.keys(payload).length === 0) {
    message.info("没有改动");
    optionsDialogVisible.value = false;
    return;
  }
  optionsSaving.value = true;
  try {
    await updateDbTableOptions(tab.tableName, {
      ...payload,
      database: tab.database,
      datasourceId: currentDatasourceId.value,
    } as never);
    message.success("表属性已保存");
    optionsDialogVisible.value = false;
    // 表属性变了会连带影响行的存储格式，重新读一次设计视图让用户看到最终态
    await loadTableDesign(tab);
  } catch (e) {
    message.error(`保存表属性失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    optionsSaving.value = false;
  }
}

/**
 * 打开主键设置弹窗，并回填当前主键（按列序，复合主键的顺序不能乱）。
 *
 * <p>回填只用设计视图已经加载好的 {@link designColumns} —— 主键信息本就在列清单里，
 * 以前为了这个再单独请求一次 {@code /columns} 纯属重复。</p>
 */
async function openPkDialog() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  const ordered = designColumns.value.filter(c => c.isPrimaryKey).map(c => c.name);
  pkDialogColumns.value = ordered;
  pkDialogVisible.value = true;
}

/** 保存主键（不选任何列 = 清除主键） */
async function savePrimaryKey() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  const clearing = pkDialogColumns.value.length === 0;
  if (clearing) {
    try {
      await message.confirm("清除主键后，该表将不再有唯一性约束与自增基准，确定吗？", "清除主键");
    } catch {
      return;
    }
  }
  pkSaving.value = true;
  try {
    await setDbTablePrimaryKey(
      tab.tableName,
      pkDialogColumns.value,
      currentDatasourceId.value,
      tab.database
    );
    message.success(clearing ? "主键已清除" : "主键已保存");
    pkDialogVisible.value = false;
    await loadTableDesign(tab);
    // 主键变了 → 数据网格的主键集合 / 可编辑性必须跟着变，否则「主键列不可编辑」或
    // 「按旧主键定位更新」会一直错下去
    invalidateTableMeta(tab.database, tab.tableName);
    void loadTableMeta(tab, true);
  } catch (e) {
    message.error(`设置主键失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    pkSaving.value = false;
  }
}

async function removeIndex(row: DbIndexInfo) {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  try {
    await message.confirm(`确定删除索引 ${row.indexName} 吗？`, "删除索引");
  } catch {
    return;
  }
  try {
    await dropDbIndex(tab.tableName, row.indexName, currentDatasourceId.value, tab.database);
    message.success("索引已删除");
    loadIndexes();
  } catch (e) {
    message.error(`删除索引失败: ${String((e as Error)?.message ?? e)}`);
  }
}

// ===== 列（表结构）编辑 =====
/**
 * 打开列编辑弹窗。
 *
 * <p>回填时优先用后端读出的 `baseType` / `unsigned` / `enumValues` 等属性 ——
 * 此前只从 `type` 文本里正则抠出类型名和长度，`int(10) unsigned` 会被当成 INT/10，
 * 无符号、字符集、自增、枚举取值全部丢失，用户一打开就是错的，再一点保存就把
 * 属性改没了。</p>
 *
 * @param mode add=新增 / edit=修改
 * @param row  被修改的列（add 时可空）
 */
async function openColumnDialog(mode: "add" | "edit", row?: ColumnAttrSource) {
  columnDialogMode.value = mode;
  // 字符集 / 排序规则下拉的数据源来自内核，**新增时也要加载**：
  // 此前只在「修改」分支里加载，导致「新增列」弹窗里这两个下拉是空的，
  // 用户无从设置（验收里表现为「字符集下拉由内核下发」PASS，但候选列表为空 —— 断言本身也写松了）。
  if (tableOptionValues.value.collations.length === 0) {
    await loadTableOptionValues(row?.charset);
  }
  if (mode === "edit" && row) {
    editingDesignColumn.value = row;
    const rawType = (row.type || "").toUpperCase();
    const m = /^([A-Z ]+?)\s*(?:\(\s*(\d+)\s*(?:,\s*(\d+)\s*)?\))?/.exec(rawType);
    const baseType = (row.baseType || m?.[1] || "VARCHAR").toUpperCase().replace(/\s+/g, " ");
    // 后端类型可能不在分组表里（例如从别的内核读来的），补进分组避免下拉显示空白。
    // 注意必须在计算 size 之前判断「是否本来就需要长度」，否则补进分组后
    // includes() 恒为 true，需要长度的类型会拿不到默认长度。
    const known = columnTypeOptions.includes(baseType);
    if (!known) {
      COLUMN_TYPE_GROUPS.push({ label: "其他", types: [baseType] });
    }
    const needsSizeByDefault = !known && (SIZE_REQUIRED.has(baseType) || /DATE|TIME/.test(baseType));
    Object.assign(columnForm, {
      columnName: row.name,
      type: baseType,
      size: m?.[2] ? Number(m[2]) : needsSizeByDefault ? 255 : undefined,
      scale: m?.[3] ? Number(m[3]) : row.scale || undefined,
      unsigned: row.unsigned === true,
      zerofill: row.zerofill === true,
      charset: row.charset ?? "",
      collation: row.collation ?? "",
      nullable: row.nullable !== false,
      defaultValue: row.default ?? "",
      // 内核只在 EXTRA 里给 on update CURRENT_TIMESTAMP，列元数据没这一项，
      // 所以这里不猜：有默认值且是日期时间类型时才提示，由用户决定要不要开
      onUpdate: "",
      autoIncrement: row.autoIncrement === true,
      enumValues: (row.enumValues ?? []).join("\n"),
      comment: row.remark ?? "",
    });
  } else {
    editingDesignColumn.value = null;
    Object.assign(columnForm, {
      columnName: "",
      type: "VARCHAR",
      size: 255,
      scale: undefined,
      unsigned: false,
      zerofill: false,
      charset: "",
      collation: "",
      nullable: true,
      defaultValue: "",
      onUpdate: "",
      autoIncrement: false,
      enumValues: "",
      comment: "",
    });
  }
  columnDialogVisible.value = true;
}

async function saveColumn() {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  if (!columnForm.columnName.trim()) {
    message.warning("请输入列名");
    return;
  }
  // 前端先做一遍与后端同口径的校验：目的是给出**就地**提示，
  // 而不是让用户发一次请求、再从内核报错里读懂自己填错了什么。
  if (columnNeedsSize.value && !columnForm.size) {
    message.warning(`${columnForm.type} 必须指定长度`);
    return;
  }
  if (columnIsEnum.value && parseEnumValues().length === 0) {
    message.warning(`${columnForm.type} 必须至少配置一个取值`);
    return;
  }
  if (columnForm.autoIncrement && columnForm.nullable) {
    message.warning("自动递增的列不能可空");
    return;
  }
  if (columnForm.unsigned && !columnAllowsUnsigned.value) {
    message.warning(`${columnForm.type} 不支持无符号`);
    return;
  }
  const enumValues = columnIsEnum.value ? parseEnumValues() : undefined;
  const payload = {
    columnName: columnForm.columnName.trim(),
    type: columnForm.type,
    size: columnNeedsSize.value ? columnForm.size : undefined,
    scale: columnAllowsScale.value ? columnForm.scale : undefined,
    unsigned: columnAllowsUnsigned.value ? columnForm.unsigned : false,
    zerofill: columnForm.unsigned && columnForm.zerofill,
    charset: columnIsChar.value ? columnForm.charset || undefined : undefined,
    collation: columnIsChar.value ? columnForm.collation || undefined : undefined,
    nullable: columnForm.nullable,
    defaultValue: columnForm.defaultValue || undefined,
    onUpdate: columnForm.onUpdate || undefined,
    autoIncrement: columnForm.autoIncrement,
    enumValues,
    comment: columnForm.comment || undefined,
    database: tab.database,
    datasourceId: currentDatasourceId.value,
  };
  try {
    if (columnDialogMode.value === "add") {
      await addDbColumn(tab.tableName, payload);
      message.success("列已新增");
    } else {
      await modifyDbColumn(tab.tableName, columnForm.columnName.trim(), payload);
      message.success("列已修改");
    }
    columnDialogVisible.value = false;
    await loadTableDesign(tab);
    // 列结构变了：refreshTableData 会作废元数据并按新结构重取（表头 / 编辑控件 / 主键跟着变）
    refreshTableData();
  } catch (e) {
    message.error(`保存列失败: ${String((e as Error)?.message ?? e)}`);
  }
}

async function removeColumn(row: DbColumnInfo) {
  const tab = activeTabObj.value;
  if (!tab?.tableName) return;
  try {
    await message.confirm(`确定删除列 ${row.name} 吗？该列数据将一并删除！`, "删除列");
  } catch {
    return;
  }
  try {
    await dropDbColumn(tab.tableName, row.name, currentDatasourceId.value, tab.database);
    message.success("列已删除");
    await loadTableDesign(tab);
    refreshTableData();
  } catch (e) {
    message.error(`删除列失败: ${String((e as Error)?.message ?? e)}`);
  }
}

// SQL 查询
const queryResult = reactive<DbQueryResult>({});
interface QueryTabExecutionState {
  result: DbQueryResult;
  resultSets: DbStatementResult[];
  activeResultSet: number;
  loading: boolean;
  requestId: number;
}
interface QueryTarget {
  tabId: string;
  sql: string;
  datasourceId: number;
  database?: string;
}
interface QueryExecutionContext extends QueryTarget {
  transactionWanted: boolean;
  timeoutMs: number;
  startedAt: number;
  requestId: number;
  state: QueryTabExecutionState;
}
const queryStates = reactive(new Map<string, QueryTabExecutionState>());
function queryState(tabId: string): QueryTabExecutionState {
  let state = queryStates.get(tabId);
  if (!state) {
    state = {
      result: {},
      resultSets: [],
      activeResultSet: 0,
      loading: false,
      requestId: 0,
    };
    queryStates.set(tabId, state);
  }
  // Map 是 reactive 的：读取刚写入的 raw state 会得到 proxy。始终返回 Map 读出的实例，
  // 使 context 身份检查与后续响应式更新使用同一个对象。
  return queryStates.get(tabId)!;
}
const activeQueryRunning = computed(() => queryStates.get(activeTab.value)?.loading ?? false);

function displayQueryState(tabId: string): void {
  const state = queryStates.get(tabId);
  if (!state) {
    Object.assign(queryResult, {
      columns: undefined, rows: undefined, rowCount: undefined, truncated: undefined,
      affectedRows: undefined, message: undefined,
    });
    resultSets.value = [];
    activeResultSet.value = 0;
    return;
  }
  Object.assign(queryResult, {
    columns: undefined, rows: undefined, rowCount: undefined, truncated: undefined,
    affectedRows: undefined, message: undefined,
  }, state.result);
  resultSets.value = state.resultSets;
  activeResultSet.value = state.activeResultSet;
  fitQueryResultColumns();
}

watch(activeTab, id => {
  const tab = tabs.value.find(item => item.id === id);
  if (tab?.type === "query") displayQueryState(id);
  else displayQueryState("");
}, { flush: "sync" });

function createQueryExecutionContext(sql: string): QueryExecutionContext | undefined {
  if (dbmDisposed) return undefined;
  if (txBusy.value || adoptingTx) {
    message.info("事务正在处理中，请稍后执行 SQL");
    return undefined;
  }
  if (queryInFlight.value > 0 && (txWanted.value || txId.value)) {
    message.info("请等待在途 SQL 完成后再执行事务操作");
    return undefined;
  }
  const tab = activeTabObj.value;
  if (!tab || tab.type !== "query") return undefined;
  const state = queryState(tab.id);
  if (state.loading) return undefined;
  const requestId = ++state.requestId;
  const context: QueryExecutionContext = {
    tabId: tab.id,
    sql,
    datasourceId: currentDatasourceId.value,
    database: tab.database || activeDatabase.value || undefined,
    transactionWanted: txWanted.value,
    timeoutMs: execTimeoutMs(),
    startedAt: Date.now(),
    requestId,
    state,
  };
  state.loading = true;
  queryInFlight.value++;
  state.result = { columns: [], rows: [], rowCount: 0, truncated: false };
  state.resultSets = [];
  state.activeResultSet = 0;
  displayQueryState(context.tabId);
  return context;
}

function queryContextIsCurrent(context: QueryExecutionContext): boolean {
  return queryTargetIsCurrent(context)
    && queryStates.get(context.tabId) === context.state
    && context.state.requestId === context.requestId;
}

function queryTargetIsCurrent(target: QueryTarget): boolean {
  return !dbmDisposed
    && currentDatasourceId.value === target.datasourceId
    && tabs.value.some(tab => tab.id === target.tabId && tab.type === "query"
      && tab.sql === target.sql
      // An implicit database is resolved when the request starts. A later tree selection
      // must not invalidate that tab's in-flight result or redirect its saved context.
      && (!tab.database || tab.database === target.database));
}

function publishQueryState(context: QueryExecutionContext): void {
  if (queryContextIsCurrent(context) && activeTab.value === context.tabId) {
    displayQueryState(context.tabId);
  }
}

function finishQueryExecution(context: QueryExecutionContext): boolean {
  queryInFlight.value--;
  if (context.state.requestId === context.requestId) context.state.loading = false;
  const current = queryContextIsCurrent(context);
  if (current) publishQueryState(context);
  if (dbmDisposed) void releaseTxOnUnmount();
  return current;
}
/** 当前仍在途的 SQL 请求数，事务收尾须等待它们结束。 */
const queryInFlight = ref(0);
/** 卸载后不再发起 SQL；待在途操作完成再兜底回滚。 */
let dbmDisposed = false;
watch(currentDatasourceId, () => {
  queryStates.clear();
  displayQueryState("");
}, { flush: "sync" });
/**
 * 多结果集（仅「执行脚本」会产生多条）。
 *
 * <p>单条执行**仍然只写 {@link queryResult}**，形状保持 `data.columns`/`data.rows` 不变 ——
 * 6 个既有 UI 验收套件按这个形状断言，改形状等于让它们的结论全部失效。</p>
 */
const resultSets = ref<DbStatementResult[]>([]);
/** 当前显示第几个结果集 */
const activeResultSet = ref(0);
/** 当前结果集是不是更新语句（无结果集，要给一句说明而不是空表格） */
const activeResultIsUpdate = computed(() => {
  const r = resultSets.value[activeResultSet.value];
  return !!r && r.columns === undefined && r.affectedRows !== undefined;
});
/** 当前结果集是不是失败的那条（有 message 但没有结果集） */
const activeResultIsFailure = computed(() => {
  const r = resultSets.value[activeResultSet.value];
  return !!r && r.columns === undefined && r.affectedRows === undefined && !!r.message;
});
/** 「打开 SQL 文件」用的隐藏 file input */
const sqlFileInputRef = ref<HTMLInputElement | null>(null);
const queryColumns = computed(() =>
  (queryResult.columns || []).map(col => ({ prop: col, label: col, minWidth: 120, showOverflowTooltip: true }))
);


/**
 * 切换当前显示的结果集。
 *
 * <p>必须经这个函数而不是直接改 {@link activeResultSet}：
 * 结果区只认 {@link queryResult}，只改下标的话表格内容纹丝不动，
 * 表现为「点页签没反应」。</p>
 *
 * @param i 结果集下标
 */
function selectResultSet(i: number): void {
  const state = queryStates.get(activeTab.value);
  if (!state || i < 0 || i >= state.resultSets.length) return;
  state.activeResultSet = i;
  activeResultSet.value = i;
  state.result = resultFromStatement(state.resultSets[i]);
  showResultSet(state.resultSets[i]);
}

function resultFromStatement(r: DbStatementResult | undefined): DbQueryResult {
  return {
    columns: r?.columns,
    rows: r?.rows,
    rowCount: r?.rowCount,
    truncated: r?.truncated,
    affectedRows: r?.affectedRows,
    message: r?.message,
  };
}

/** 把某个结果集写进 {@link queryResult}（结果区只认这一个） */
function showResultSet(r: DbStatementResult | undefined): void {
  const result = resultFromStatement(r);
  Object.assign(queryResult, result);
  fitQueryResultColumns();
}

// ---------- 查询历史与 SQL 模板（共用当前编辑器，落 localStorage） ----------
const {
  queryHistory, historyVisible, toggleHistory, pushQueryHistory, loadFromHistory, clearQueryHistory,
  sqlTemplates, templatesVisible, toggleTemplates, saveSqlTemplate, loadSqlTemplate, removeSqlTemplate,
} = useDbmSqlLibrary(activeTabObj);

// ---------- 执行超时（第九批 8.1：可配「会话时间」，原全局 10s 慢查询被前端掐断） ----------
const { execTimeoutSec, execTimeoutMs } = useDbmExecutionTimeout();

// ---------- AI text2sql（第九批 7.2：后端有整个功能才显示入口） ----------
const dbAi = ref<DbAiStatus>({ available: false });
const aiDialogVisible = ref(false);
const aiPrompt = ref("");
const aiSql = ref("");
const aiBusy = ref(false);
/** 结构上下文提示（展示截断，发送时用全量表清单） */
const aiContextHint = computed(() => {
  const db = activeTabObj.value?.database || activeDatabase.value;
  const names = getTablesForDb(db).map(t => t.name);
  if (!names.length) return "";
  return `${db}：${names.slice(0, 8).join(", ")}${names.length > 8 ? ` 等 ${names.length} 张表` : ""}`;
});
/** 探测 text2sql 可用性（fetchDbAiStatus 内部已兜底，失败即隐藏入口） */
/** 能力探测是否已有结论：这是**全局**能力，整个会话探一次就够 */
let aiStatusLoaded = false;
/** 正在飞的探测：并发调用合并成一次请求（启动与切数据源可能同时触发） */
let aiStatusPending: Promise<void> | null = null;

/**
 * 探测 text2sql 可用性。
 *
 * <p>能力是后端全局的，不随数据源变化；已经有结论时直接返回，
 * 免得每次换数据源都白打一次 {@code /ai/status}。</p>
 *
 * @param force 强制重探（用户显式要求刷新能力状态时）
 */
async function refreshAiStatus(force = false): Promise<void> {
  if (aiStatusLoaded && !force) return;
  if (aiStatusPending) {
    await aiStatusPending;
    if (!force) return;
  }
  aiStatusPending = fetchDbAiStatus().then(status => {
    dbAi.value = status;
    aiStatusLoaded = true;
  });
  try {
    await aiStatusPending;
  } finally {
    aiStatusPending = null;
  }
}
function openAiDialog(): void {
  aiPrompt.value = "";
  aiSql.value = "";
  aiDialogVisible.value = true;
}
/**
 * 生成 SQL（不执行）。
 *
 * <p>结构上下文取当前库已加载的表清单 —— 后端提示词要求「只用真实存在的
 * 表与列」，带上表名能显著减少虚构；没加载过表清单时留空由后端自行兜底。</p>
 */
async function generateAiSql(): Promise<void> {
  const text = aiPrompt.value.trim();
  if (!text) {
    message.warning("请先输入查询需求");
    return;
  }
  aiBusy.value = true;
  try {
    const db = activeTabObj.value?.database || activeDatabase.value;
    const names = getTablesForDb(db).map(t => t.name);
    const context = names.length ? `库 ${db} 的表：${names.join(", ")}` : undefined;
    const res = await requestDbText2Sql(text, context, currentDatasourceId.value);
    aiSql.value = res.sql;
  } catch (e) {
    message.error((e as Error)?.message || "AI 生成失败");
  } finally {
    aiBusy.value = false;
  }
}
/** 把生成结果填入编辑器（不执行；执行仍由用户 Ctrl+Enter / 点执行） */
function applyAiSql(): void {
  const tab = activeTabObj.value;
  if (!tab || !aiSql.value) return;
  tab.sql = aiSql.value;
  aiDialogVisible.value = false;
  message.success("已填入编辑器（未执行，Ctrl+Enter 执行）");
}

// ---------- 查询参数 ----------
const paramDialogVisible = ref(false);
/** 脚本里用到的变量名（来自 /db/scan-params） */
const paramNames = ref<string[]>([]);
/** 变量取值 */
const paramValues = reactive<Record<string, string>>({});
/** 参数只适用于扫描时的编辑器和目标，切换或改写后必须重新扫描。 */
let paramTarget: QueryTarget | undefined;
let paramScanSeq = 0;
watch(() => [currentDatasourceId.value, activeTab.value, activeTabObj.value?.sql, queryTargetDatabase()], () => {
  ++paramScanSeq;
  paramTarget = undefined;
  paramDialogVisible.value = false;
}, { flush: "sync" });
/** 当前查询页签的目标库，批量/参数执行都要用它 */
function queryTargetDatabase(): string | undefined {
  return activeTabObj.value?.database || activeDatabase.value || undefined;
}
/**
 * 打开参数弹窗：先扫描占位符，再带上历史取值。
 *
 * <p>扫描走纯文本端点、不执行 SQL —— 编辑器每次改动都问一次后端的话，
 * 成本会体现在每次按键的延迟上。</p>
 */
async function openParamDialog(): Promise<void> {
  const tab = activeTabObj.value;
  const sql = tab?.sql ?? "";
  if (!sql.trim()) {
    message.info("先写点 SQL 再填参数");
    return;
  }
  if (!tab || tab.type !== "query" || dbmDisposed) return;
  const target: QueryTarget = {
    tabId: tab.id, sql, datasourceId: currentDatasourceId.value, database: queryTargetDatabase(),
  };
  const seq = ++paramScanSeq;
  try {
    const names = await scanSqlParams(sql);
    if (seq !== paramScanSeq || activeTab.value !== target.tabId || !queryTargetIsCurrent(target)) return;
    paramNames.value = Array.isArray(names) ? names : [];
    // 已填过的值默认带回来：调试时反复改一个变量是常态
    for (const k of Object.keys(paramValues)) {
      if (!paramNames.value.includes(k)) delete paramValues[k];
    }
    for (const n of paramNames.value) {
      if (paramValues[n] === undefined) paramValues[n] = "";
    }
    paramTarget = target;
    paramDialogVisible.value = true;
  } catch (e) {
    if (seq === paramScanSeq && queryTargetIsCurrent(target)) message.error(`扫描参数失败: ${String((e as Error)?.message ?? e)}`);
  }
}
/** 填完参数直接执行（关弹窗） */
async function runWithParams(): Promise<void> {
  if (!paramTarget || activeTab.value !== paramTarget.tabId || !queryTargetIsCurrent(paramTarget)) {
    message.info("SQL 或目标已变化，请重新扫描参数");
    return;
  }
  const missing = paramNames.value.filter(n => paramValues[n] === undefined || paramValues[n] === "");
  if (missing.length > 0) {
    message.warning(`请填写参数：${missing.join("、")}`);
    return;
  }
  paramDialogVisible.value = false;
  await executeScriptWithParams();
}

// 右键菜单的「当前上下文」（tableName=表节点 / database=库节点 / tabId=页签 / root=数据源根节点 / 全空=侧栏空白）
// 只存业务上下文，不再存 x / y / visible：位置与显隐由 ReContextMenu 自己管
const contextMenu = reactive({ tableName: "", database: "", tabId: "", isView: false, root: false });

/** 树 / 页签 / 空白区域的右键菜单（ReContextMenu 实例） */
const treeMenuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);
/** 数据网格表头的右键菜单（ReContextMenu 实例） */
const headerMenuRef = ref<InstanceType<typeof ReContextMenu> | null>(null);

// 新建表：表单与 SQL 拼装都在共享组件里，这里只保留「弹窗开关 + 目标库」
const createTableVisible = ref(false);
/** 新建表的目标库，来自左侧树选中节点 */
const newTableDatabase = ref("");

/** 当前可见库筛选使用的运行时 Bean 与临时数据库账号；切换数据源时清空。 */
const dbBeanId = ref("");
const dbCredentials = ref<DbConnectionProperties | null>(null);
const dbSources = ref<DbSourceInfo[]>([]);
const credentialFilterVisible = ref(false);
const credentialFilterLoading = ref(false);
const credentialSourceLoading = ref(false);
const credentialBeanId = ref("");
const credentialDraft = reactive<DbConnectionProperties>({ username: "", password: "" });

async function openCredentialFilter(): Promise<void> {
  credentialDraft.username = dbCredentials.value?.username ?? "";
  credentialDraft.password = dbCredentials.value?.password ?? "";
  credentialBeanId.value = dbBeanId.value;
  credentialFilterVisible.value = true;
  credentialSourceLoading.value = true;
  try {
    dbSources.value = await fetchDbSources();
    if (!credentialBeanId.value) {
      credentialBeanId.value = dbSources.value.find(source => source.defaultSource)?.id
        ?? dbSources.value[0]?.id
        ?? "";
    }
  } catch (error) {
    message.error(`加载运行时数据源失败：${String((error as Error)?.message ?? error)}`);
  } finally {
    credentialSourceLoading.value = false;
  }
}

async function applyCredentialFilter(): Promise<void> {
  const beanId = credentialBeanId.value.trim();
  const username = credentialDraft.username?.trim() ?? "";
  const password = credentialDraft.password ?? "";
  if (!beanId) {
    message.warning("请选择运行时数据源 Bean");
    return;
  }
  if (!username && password) {
    message.warning("填写数据库密码时必须同时填写账号");
    return;
  }
  credentialFilterLoading.value = true;
  try {
    dbBeanId.value = beanId;
    dbCredentials.value = { username, password };
    credentialFilterVisible.value = false;
    await loadTree();
  } finally {
    credentialFilterLoading.value = false;
    credentialDraft.password = "";
  }
}

async function clearCredentialFilter(): Promise<void> {
  dbBeanId.value = "";
  dbCredentials.value = null;
  credentialBeanId.value = "";
  credentialDraft.username = "";
  credentialDraft.password = "";
  credentialFilterVisible.value = false;
  await loadTree();
}

// 初始化
onMounted(async () => {
  await loadDatasources();
  // 数据源中心右键「用户管理」→ 打开全屏控制台并定位到用户管理页签（/db-manager/full?panel=users）
  // 入口对全部 JDBC 数据源开放；非 MySQL/MariaDB 内核由面板 supported=false 降级提示。
  if (String(route.query.panel ?? "").toLowerCase() === "users") {
    openUsersTab();
  }
  // 刷新保留当前打开的表：地址栏带 db/table 时直接把那张表重新打开，
  // 不用再从左侧树一层层点进去（与 datasourceId 同一条 URL 状态链）。
  restoreTableFromUrl();
  // text2sql 入口按后端能力显隐（未集成/未配置 = 隐藏），失败已在 API 内兜底
  void refreshAiStatus();
  // 孤儿事务自检放在数据源解析之后：按数据源过滤，早于解析就查等于查了个 0 号，
  // 真出事的那个库反而漏掉。
  void adoptOrphanTx();
});

/**
 * 把当前打开的表写回地址栏（加密；内嵌模式不写）。
 *
 * <p>刷新/分享后按 {@code db}/{@code table} 直接回到同一张表；切到非表页签时清掉，
 * 避免刷新后莫名其妙弹回旧表。</p>
 */
function syncTableToUrl(tableName: string, database: string): void {
  if (embedded || !tableName) return;
  const currentTable = String(route.query.table ?? "");
  const currentDb = String(route.query.db ?? "");
  if (currentTable === tableName && currentDb === database) return;
  void router.replace({
    path: route.path,
    query: { ...(route.query ?? {}), db: database, table: tableName },
  }).catch(() => {
    // 地址栏回写失败不影响页面继续工作
  });
}

/** 切到非「表」视图时清掉 URL 上的表定位参数 */
function clearTableFromUrl(): void {
  if (embedded) return;
  if (!("table" in route.query) && !("db" in route.query)) return;
  void router.replace({ path: route.path, query: withoutTableQuery(route.query) }).catch(() => {
    // 同上
  });
}

/** 刷新后按地址栏重新打开表（表名/库名都齐才动作） */
function restoreTableFromUrl(): void {
  if (embedded) return;
  const table = String(route.query.table ?? "").trim();
  const database = String(route.query.db ?? "").trim();
  if (!table || !database) return;
  void openTableData(table, database);
}

/**
 * 当前应当生效的数据源 ID。
 *
 * <p>优先级：宿主的 datasourceId 属性 &gt; 路由 query &gt; 默认主数据源（0）。
 * 属性排在前面是因为内嵌模式下 URL 上根本没有这个参数，而且宿主的选中项
 * 才是用户当前真正在看的那一个。</p>
 *
 * @return 数据源 ID；无有效来源时为默认主数据源的 0
 */
function resolveDatasourceId(): number {
  if (Number.isFinite(props.datasourceId) && (props.datasourceId ?? 0) > 0) {
    return props.datasourceId as number;
  }
  const fromQuery = Number(route.query.datasourceId);
  if (Number.isFinite(fromQuery) && fromQuery > 0) {
    return fromQuery;
  }
  return DEFAULT_DATASOURCE.id ?? 0;
}


const { loadingDatasources, bootLoading, bootError, datasourceListError, loadDatasources } = useDbmDatasourceBootstrap({
  datasources,
  currentDatasourceId,
  resolveDatasourceId,
  loadTree,
  embedded,
});

/**
 * 清掉「表已不存在」的每表偏好。
 *
 * <p>表改名或删掉后偏好会一直占着位置，把真正在用的挤出 120 条上限。
 * 这里按「当前库里真实存在的表」对一遍，而不是等上限触发 ——
 * 等上限触发时，被挤掉的往往是用户**最近还在用**的那几张。</p>
 */
async function pruneStaleTablePrefs(
  datasourceId = currentDatasourceId.value,
  generation = datasourceGeneration,
): Promise<void> {
  const db = activeDatabase.value;
  if (!db || !datasourceRequestIsCurrent(datasourceId, generation)) return;
  try {
    // 优先用树上已经加载好的清单：为清理偏好再打一次 /tables 不值当，
    // 而且换数据源时 activeDatabase 还指着**上一个库**，那次请求问的是错的库。
    const loaded = tablesByDb[db];
    const tables = loaded ?? (await fetchDbTables(datasourceId, db));
    if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
    const exist = new Set((tables || []).map(t => `${db}.${t.name}`));
    if (exist.size === 0) return;
    const removed = pruneTablePrefs(exist);
    if (removed > 0) {
      console.info(`[dbm] 清理了 ${removed} 条已失效的表筛选偏好`);
    }
  } catch {
    // 读不到表清单就不清理：宁可多占点地方，也不要因为一次网络失败
    // 把用户精心配的筛选条件全删了。
  }
}

/**
 * 数据源切换后：记录它（树 / 表清单 / 偏好的清理都在 loadDatasources → loadTree 里做）。
 *
 * <p>{@code lastDatasourceId} 现在**只作为偏好记录保留，不再参与入口解析** ——
 * 入口数据源以 URL 为准（裸 {@code /db-manager} = 主数据源），原因见
 * {@code loadDatasources} 里的注释。</p>
 */
watch(currentDatasourceId, id => {
  if (id > 0) {
    saveViewPref({ lastDatasourceId: id });
  }
  // 换数据源意味着「库.表」这套键全部换了含义：列元数据缓存与页签快照一起作废
  resetTableCaches();
  // 顺带重探 AI 能力（后端可能在会话期间重新部署/配置）。探测本身是全局的，
  // 已有结论就不再重复打 —— 换数据源不该额外产生一次 /ai/status。
  void refreshAiStatus();
});

/**
 * 宿主（左栏）切换了数据源时跟随切换。
 *
 * <p>独立路由下这个属性恒为 undefined，watch 不会触发，行为与改造前一致。</p>
 */
watch(
  () => props.datasourceId,
  async (id, old) => {
    if (id === old || !id || !embedded) {
      return;
    }
    // 宿主应先调用 exposed beforeDatasourceChange()；取消时必须保留原 prop。
    // prop 已变化后这里只落实宿主确认过的切换，不在子组件里伪恢复旧数据源。
    advanceDatasourceGeneration();
    clearDatasourceTreeCaches();
    resetTableCaches();
    activeDatabase.value = "";
    activeTable.value = "";
    tabs.value = [];
    activeTab.value = "";
    await loadDatasources();
    // 宿主的切换已经落地，这时才拿得到新的 currentDatasourceId 去做比对
    notifyTxForeignDatasource();
  },
);

/**
 * 切数据源时，若手上还挂着**另一个数据源**的未提交事务，明确说一句。
 *
 * <p>不拦：事务本身不因切数据源而失效（它绑的是旧连接），顶栏那颗 chip 仍然能提交 / 回滚。
 * 但用户切过来之后看到的是新数据源的树，很容易以为「事务已经跟着切了」，
 * 于是继续在新数据源上写，最后提交时才发现改的是旧库。说一句比拦一句更合适。</p>
 */
function notifyTxForeignDatasource(): void {
  if (!txId.value) return;
  const owner = txDatasource.value;
  if (owner === null || owner === currentDatasourceId.value) return;
  message.warning(
    `未提交事务仍在数据源 #${owner}（${txDatabase.value || "默认库"}）上，顶栏可提交或回滚`,
  );
}

async function onDatasourceChange() {
  clearDatasourceTreeCaches();
  resetTableCaches();
  activeDatabase.value = "";
  activeTable.value = "";
  tabs.value = [];
  activeTab.value = "";
  notifyTxForeignDatasource();
  await loadTree();
}

function clearDatasourceTreeCaches(): void {
  // Bean 与数据库账号属于具体服务器，切数据源后不能把上一台的凭据带过去。
  dbBeanId.value = "";
  dbCredentials.value = null;
  Object.keys(tablesByDb).forEach(key => delete tablesByDb[key]);
  Object.keys(objectsByDb).forEach(key => delete objectsByDb[key]);
  Object.keys(objectCounts).forEach(key => delete objectCounts[key]);
  Object.keys(objectErrors).forEach(key => delete objectErrors[key]);
  Object.keys(tableColumnsCache).forEach(key => delete tableColumnsCache[key]);
  Object.keys(tablesLoading).forEach(key => delete tablesLoading[key]);
  Object.keys(objectListLoading).forEach(key => delete objectListLoading[key]);
  objectDefinitionStates.forEach(state => { state.requestId++; });
  objectDefinitionStates.clear();
  expandedNodes.value = new Set(["root"]);
  expandedTables.value = new Set();
  expandedObjects.value = new Set();
  databases.value = [];
}


/**
 * 加载当前数据源的库 / 表树。
 *
 * @returns 成功（或请求已过期被丢弃）返回 null；失败返回错误原因（同时弹 toast，
 *          首屏由 bootstrap 据此进入「加载数据库树失败」错误态并给重试）
 */
async function loadTree(): Promise<string | null> {
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  const requestSequence = ++treeRequestSequence;
  try {
    const loadedDatabases = dbCredentials.value && dbBeanId.value
      ? await fetchVisibleDbDatabases(dbBeanId.value, dbCredentials.value)
      : await fetchDbDatabases(datasourceId);
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || treeRequestSequence !== requestSequence) return null;
    // 文件库（SQLite）没有「库」概念，接口返回 []：兜一个空串占位库，
    // 让树有根、首节点展开后走 fetchDbTables(id, "") 直连默认库拉表
    databases.value = loadedDatabases.length ? loadedDatabases : [""];
    if (databases.value.length > 0) {
      const firstDatabase = databases.value[0];
      expandedNodes.value.add("db:" + firstDatabase);
      activeDatabase.value = firstDatabase;
      const loaded = await loadTables(firstDatabase, datasourceId, generation);
      if (!loaded || !datasourceRequestIsCurrent(datasourceId, generation)
        || treeRequestSequence !== requestSequence) return null;
      // 表清单刚到，顺手按它清理已失效的每表偏好 —— 复用刚才那份清单，
      // 不要再单独打一次 /tables。
      await pruneStaleTablePrefs(datasourceId, generation);
    }
    return null;
  } catch (e) {
    const reason = String((e as Error)?.message ?? e);
    if (datasourceRequestIsCurrent(datasourceId, generation)
      && treeRequestSequence === requestSequence) {
      message.error(`加载数据库树失败: ${reason}`);
    }
    return reason;
  }
}

async function loadTables(db: string, datasourceId = currentDatasourceId.value, generation = datasourceGeneration): Promise<boolean> {
  const requestKey = `${datasourceId}:${db}`;
  const requestSequence = (tableRequestSequences.get(requestKey) ?? 0) + 1;
  tableRequestSequences.set(requestKey, requestSequence);
  tablesLoading[db] = true;
  try {
    const tables = await fetchDbTables(datasourceId, db);
    if (!datasourceRequestIsCurrent(datasourceId, generation)
      || tableRequestSequences.get(requestKey) !== requestSequence) return false;
    tablesByDb[db] = tables;
    return true;
  } catch (e) {
    if (datasourceRequestIsCurrent(datasourceId, generation)
      && tableRequestSequences.get(requestKey) === requestSequence) {
      message.error(`加载 ${db} 表列表失败: ${String((e as Error)?.message ?? e)}`);
    }
    return false;
  } finally {
    if (datasourceRequestIsCurrent(datasourceId, generation)
      && tableRequestSequences.get(requestKey) === requestSequence) {
      tablesLoading[db] = false;
    }
  }
}

/**
 * 获取指定数据库已加载的表列表
 * @param db 数据库名
 */
function getTablesForDb(db: string) {
  return tablesByDb[db] || [];
}

/**
 * 指定库中的表（TABLE，排除视图），供树分组
 * @param db 数据库名
 */
function tablesOf(db: string): DbTableInfo[] {
  return getTablesForDb(db).filter(t => (t.type || "TABLE").toUpperCase() !== "VIEW");
}

/**
 * 指定库中的视图（VIEW），供树分组
 * @param db 数据库名
 */
function viewsOf(db: string): DbTableInfo[] {
  return getTablesForDb(db).filter(t => (t.type || "").toUpperCase() === "VIEW");
}

/**
 * 展开/收起侧栏树节点
 * @param key 节点键
 */
function toggleNode(key: string) {
  if (expandedNodes.value.has(key)) {
    expandedNodes.value.delete(key);
  } else {
    expandedNodes.value.add(key);
    if (key.startsWith("db:")) {
      const db = key.replace("db:", "");
      activeDatabase.value = db;
      activeTable.value = "";
      // 收/展是纯本地交互：清单与对象计数已经在手上就不再问一次后端。
      // 想拿最新清单有树上方的刷新按钮（走 loadTree → 强制重取）。
      if (!tablesByDb[db]) void loadTables(db);
      // 展开库时把四类对象的计数一起拉回来（树上要显示角标）；
      // 各类的**清单**仍然等到展开该分类节点时才拉，避免一次打满 4 个请求。
      if (!objectCounts[db]) void loadDbObjects(db);
    }
  }
}

/**
 * 刷新数据源/数据库/表树
 */
function refreshTree() {
  loadTree();
}

/**
 * 选中表节点（展开结构）
 * @param tableName 表名
 * @param database 所属库
 */
function selectTable(tableName: string, database: string): void {
  void openTableData(tableName, database);
}

/**
 * 打开表数据页签
 * @param tableName 表名
 * @param database 所属库，缺省用当前选中库
 */
async function openTableData(tableName: string, database = activeDatabase.value): Promise<void> {
  if (!tableName) {
    message.warning("请先在左侧选择一个表");
    return;
  }
  const id = "table-" + database + "." + tableName;
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  activeTable.value = tableName;
  activeDatabase.value = database;
  let tab = tabs.value.find(t => t.id === id);
  if (!tab) {
    tab = { id, type: "table", title: tabTitle(tableName, database), tableName, database };
    tabs.value.push(tab);
  }
  activeTab.value = id;
  // 双击树节点会连发两次 click：第一次已把加载顶起来，第二次在拿到快照前
  // 又走一遍 loadTableData，同一张表就会重复打 /data。这里只拦「正在加载同一张表」，
  // 拿到结果后的正常多次点开仍走快照/真实取数逻辑。
  if (tableLoading.value && tableDataReqSeq.value > 0) return;
  // 排序/过滤是上一张表的条件，切表必须清掉，否则新表可能因列不存在而加载失败
  resetTableQueryState();
  // 再把这张表**自己**的条件恢复回来（F5）：清掉是必须的，
  // 但不能只清不恢复 —— 用户为这张表配好的条件会白配。
  restoreTablePref(tab);
  tableData.page = 1;
  // 行数徽标：打开表时顺带刷新一次，数据可能已经被别的会话改过
  void refreshTableRowCount(tab.database ?? activeDatabase.value, tableName);
  // 元数据（注释 / 类型 / 主键）随表走：命中缓存时这里一次请求都不发，
  // 但必须重新应用一次 —— 否则 B 表的表头注释与主键会留在 A 表上。
  void loadTableMeta(tab);
  // 这张表已经取过数据就直接还原（连排序一起），不再问一遍后端：
  // 「打开自己刚看过的表」要的是回到原处，不是重新查一次。
  if (restoreTabDataSnapshot(tab)) return;
  // 后端看 count 参数：关闭统计总数（showTotal=false）时跳过 COUNT(*)；
  // COUNT 是全表扫描，关掉后翻页请求只剩 SELECT+LIMIT/OFFSET（DbConsoleController.getTableData）。
  loadTableData(tab);
}

/**
 * 切换到指定页签：表数据与设计列是共享状态，换页签时必须换成该页签自己的内容。
 *
 * <p>表数据走本地快照还原（{@link restoreTabDataSnapshot}），只有这张表还从没取过
 * 数据时才真正请求 —— 页签之间来回切是纯本地导航，不该每切一次就重查一次库。
 * 要看最新数据有右上角刷新按钮。</p>
 *
 * @param id 页签 ID
 */
async function selectTab(id: string): Promise<void> {
  if (id === activeTab.value) return;
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  activeTab.value = id;
  const tab = activeTabObj.value;
  if (tab?.type === "table") {
    resetTableQueryState();
    // 与 openTableData 对齐：切回某张表的页签时把它自己的筛选条件恢复回来，
    // 否则「带筛选看的表」切走再切回就变成了全表数据，和快照里的行对不上。
    restoreTablePref(tab, false);
    tableData.page = 1;
    void loadTableMeta(tab);
    if (restoreTabDataSnapshot(tab)) return;
    loadTableData(tab);
  } else if (tab?.type === "design") {
    loadTableDesign(tab);
  }
}

/**
 * 打开表结构设计页签
 * @param tableName 表名
 * @param database 所属库，缺省用当前选中库
 */
async function openTableDesign(tableName: string, database = activeDatabase.value): Promise<void> {
  if (isCurrentFileTable.value) {
    message.warning("表格文件数据源仅支持只读浏览，不支持设计表");
    return;
  }
  if (!tableName) {
    message.warning("请先在左侧选择一个表");
    return;
  }
  const id = "design-" + database + "." + tableName;
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  designSubTab.value = "columns";
  let tab = tabs.value.find(t => t.id === id);
  if (!tab) {
    tab = { id, type: "design", title: tabTitle(tableName, database) + " - 设计", tableName, database };
    tabs.value.push(tab);
  }
  activeTab.value = id;
  // 用户显式点「设计表」才算「要看现在的结构」：这里强制重取一次
  loadTableDesign(tab, true);
}


// ---------- F1 ER 图（表关系可视化） ----------

/**
 * 当前布局。
 *
 * <p>刻意放宽成 {@code string} 而不是 {@code ER_LAYOUT_CHOICES} 的取值联合：
 * 布局控件现在由 {@code ErWorkspace} 渲染，它对外只承诺「字符串」，图组件那边
 * 才把它收窄成 {@code LayoutType}。这里保留联合类型只会让 {@code update:layout}
 * 的回传值（string）赋不回去。</p>
 */
const erLayout = ref<string>("dagre");
const erLoading = ref(false);
const erError = ref("");
const erTables = ref<DbErTable[]>([]);
const erRelations = ref<DbErRelation[]>([]);
/** 表名过滤（LIKE 模式） */
const erTableFilter = ref("");
/** 是否在边上显示约束名 */
const erShowLabels = ref(true);
/** 列清单弹窗 */
const erColumnsVisible = ref(false);
const erPickedTable = ref("");
const erPickedColumns = ref<DbColumnInfo[]>([]);
/** 右键「ER 图」改打开的弹框：不占页签，双击后即看即关 */
const erExportDialogVisible = ref(false);
/** 弹框内 ER 图对应的库名（页签与弹框分离后各自携带） */
const erDialogDatabase = ref("");

/** 表卡列缓存：表名 → 列清单。只在需要展示列预览时按需拉取，避免 144 张表 N+1。 */
const erTableCols = reactive(new Map<string, DbColumnInfo[]>());

/** 按需拉取某张表的列并缓存（已有缓存或拉取失败时幂等返回）。 */
async function ensureErCols(name: string): Promise<void> {
  if (erTableCols.has(name)) return;
  try {
    const db = erDialogDatabase.value || activeTabObj.value?.database || activeDatabase.value;
    // 与数据网格共用列元数据缓存：刚看过的表直接命中，不重复打 /columns
    const cols = await loadTableColumnsCached(db, name);
    erTableCols.set(name, cols || []);
  } catch {
    erTableCols.set(name, []);
  }
}

/** 页签标题里的库名 */
const qualifiedEr = computed(() => {
  const db = erDialogDatabase.value || activeTabObj.value?.database || "";
  return db ? `${db} · ER 图` : "ER 图";
});

/**
 * 打开 ER 图页签。
 *
 * @param database 库名；缺省用当前选中库
 */
async function openErDiagram(database = activeDatabase.value): Promise<void> {
  if (!database) {
    message.warning("请先在左侧选择一个库");
    return;
  }
  const id = "er-" + database;
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  erDialogDatabase.value = "";
  let tab = tabs.value.find(t => t.id === id);
  if (!tab) {
    tab = { id, type: "er", title: tabTitle(database, "") + " - ER 图", database };
    tabs.value.push(tab);
  }
  activeTab.value = id;
  void loadErDiagram();
}

/**
 * 右键「ER 图」打开弹框（不再跳页签）。
 *
 * @param database 库名；缺省用当前选中库
 */
function openErExportDialog(database = activeDatabase.value) {
  if (!database) {
    message.warning("请先在左侧选择一个库");
    return;
  }
  erDialogDatabase.value = database;
  erExportDialogVisible.value = true;
  erTableFilter.value = "";
  erPickedTable.value = "";
  erPickedColumns.value = [];
  void loadErDiagram();
}

// ---------- F3 结构同步（比较两个库并生成同步脚本） ----------


const syncVisible = ref(false);
const syncLoading = ref(false);
const syncRan = ref(false);
const syncDiffError = ref("");
/** 当前视图：select 选择源/目标 → compare 比较中 → diff 差异 → deploy 部署执行 */
const syncView = ref<"select" | "compare" | "diff" | "deploy">("select");
/** 比较中的阶段文案与进度（动画推进，非真实服务端进度） */
const syncComparePhase = ref("正在获取表结构…");
const syncComparePct = ref(0);
let syncCompareTimer: ReturnType<typeof setInterval> | null = null;
/** 来源数据源 ID 与数据库 */
const syncSrcDs = ref<number>(0);
const syncSrcDb = ref("");
const syncSrcDbs = ref<string[]>([]);
/** 目标数据源 ID 与数据库 */
const syncDstDs = ref<number>(0);
const syncDstDb = ref("");
const syncDstDbs = ref<string[]>([]);
const syncTableFilter = ref("");
const syncItems = ref<SyncDiffRow[]>([]);
/** 差异分组方式：action 按操作 / type 按对象类型 */
const syncGroupBy = ref<"action" | "type">("action");
/** 部署视图标签：script 部署脚本 / log 消息日志 */
const syncDeployTab = ref<"script" | "log">("script");
/** 中止结构同步执行（点「停止」置位，SSE onMessage 据此忽略后续事件） */
let syncStop = false;
/** 部署脚本（勾选差异自动生成，可编辑） */
const syncDeployScript = ref("");
/** SSE 执行日志 */
const syncLog = ref<StructureSyncLine[]>([]);
const syncRunning = ref(false);
const syncRunDone = ref(false);
const syncRunTotal = ref(0);
const syncRunOk = ref(0);
const syncRunFail = ref(0);
const syncRunElapsed = ref(0);
const syncLogEl = ref<HTMLElement>();
/** 选项 */
const syncOptVisible = ref(false);
const syncOptStopOnError = ref(true);
const syncOptIncludeExtra = ref(true);



/** 可比较的数据源选项（默认主数据源 + JDBC 家族），源/目标两侧共用。
 * 注意：这里刻意不放 file（表格文件只读浏览），备份/合并候选同样不把 file 混入。 */
const syncDsOptions = computed(() =>
  datasources.value.filter(d => isJdbcFamilyType(d.type) || (d.id ?? 0) === 0),
);

/** 数据库管理台可见数据源（JDBC 家族 + file 表格文件） */
const dbManagerDsOptions = computed(() =>
  datasources.value.filter(d => isDbManagerType(d.type) || (d.id ?? 0) === 0),
);


function dsById(id: number): DataSourceInfo | undefined {
  return datasources.value.find(d => d.id === id);
}

/** 来源数据源切换：拉库列表并保留原选择 */
async function onSyncSrcDsChange() {
  syncSrcDb.value = "";
  syncSrcDbs.value = [];
  syncSrcDb.value = await loadSyncDbs(syncSrcDs.value, dbs => (syncSrcDbs.value = dbs));
}

/** 目标数据源切换 */
async function onSyncDstDsChange() {
  syncDstDb.value = "";
  syncDstDbs.value = [];
  syncDstDb.value = await loadSyncDbs(syncDstDs.value, dbs => (syncDstDbs.value = dbs));
}

/** 来源/目标库选择变化：清掉历史差异，防止“旧结果配新选择” */
function onSyncSrcDbChange() {
  resetSyncResult();
}

function onSyncDstDbChange() {
  resetSyncResult();
}

function resetSyncResult() {
  syncItems.value = [];
  syncDeployScript.value = "";
  syncRan.value = false;
}

async function loadSyncDbs(dsId: number, apply: (dbs: string[]) => void): Promise<string> {
  try {
    const dbs = await fetchDbDatabases(dsId);
    apply(dbs.length ? dbs : [""]);
    return dbs[0] ?? "";
  } catch (e) {
    message.error(`加载 ${dsLabel(dsById(dsId))} 的数据库列表失败: ${String((e as Error)?.message ?? e)}`);
    apply([]);
    return "";
  }
}

/** 目标数据源对象（模板展示用） */
const syncDstDsObj = computed(() => dsById(syncDstDs.value));

/** 源/目标两侧连接信息卡 */
const syncSrcInfo = computed(() => dbInfoRows(syncSrcDs.value, syncSrcDb.value));
const syncDstInfo = computed(() => dbInfoRows(syncDstDs.value, syncDstDb.value));

function dbInfoRows(dsId: number, db: string): { k: string; v: string }[] {
  const ds = dsById(dsId);
  if (!ds) {
    return ["云名称", "项目名称", "连接类型", "连接名称", "主机", "端口", "服务器版本"]
      .map(k => ({ k, v: "--" }));
  }
  const type = ds.type || "--";
  return [
    { k: "云名称", v: "--" },
    { k: "项目名称", v: "--" },
    { k: "连接类型", v: type === "master" ? "默认主数据源" : type.toUpperCase() },
    { k: "连接名称", v: ds.name || "--" },
    { k: "主机", v: ds.host || "--" },
    { k: "端口", v: ds.port != null ? String(ds.port) : "--" },
    { k: "服务器版本", v: ds.version || "--" },
  ];
}

/** 是否可以比较：源/目标都选了数据源与库（不同库） */
const canCompare = computed(
  () =>
    syncSrcDb.value.trim() !== "" &&
    syncDstDb.value.trim() !== "" &&
    (syncSrcDs.value !== syncDstDs.value || syncSrcDb.value !== syncDstDb.value),
);

/** 交换源与目标 */
function swapSyncSides() {
  const dsId = syncSrcDs.value;
  const db = syncSrcDb.value;
  const dbs = syncSrcDbs.value;
  syncSrcDs.value = syncDstDs.value;
  syncSrcDb.value = syncDstDb.value;
  syncSrcDbs.value = syncDstDbs.value;
  syncDstDs.value = dsId;
  syncDstDb.value = db;
  syncDstDbs.value = dbs;
  resetSyncResult();
}

/** 需要同步的差异数（排除只提示的那些） */
const syncActionableCount = computed(
  () => syncItems.value.filter(d => !SYNC_EXTRA_KINDS.has(d.kind)).length,
);
/** 目标多出来的差异数 */
const syncExtraCount = computed(
  () => syncItems.value.filter(d => SYNC_EXTRA_KINDS.has(d.kind)).length,
);



/** 当前分组的完整列表（含空组，便于展示 0 计数） */
const syncGroupDefs = computed(() =>
  syncGroupBy.value === "action" ? GROUP_ACTION_ORDER : GROUP_TYPE_ORDER,
);

function kindGroupKey(kind: string, by: "action" | "type"): string {
  const defs = by === "action" ? GROUP_ACTION_ORDER : GROUP_TYPE_ORDER;
  const hit = defs.find(g => g.kinds.includes(kind));
  return hit ? hit.key : "none";
}

/** 分组展开状态（按分组 key 维护，避免模板里嵌套 ref 不解包） */
const syncGroupOpen = reactive<Record<string, boolean>>({
  modify: true,
  create: true,
  delete: true,
  none: false,
});

/** 分组视图：每个组带 open 状态、items（含勾选）、已勾选计数 */
const syncGroups = computed(() =>
  syncGroupDefs.value.map(def => {
    const known = def.kinds;
    const inGroup =
      def.key === "none"
        ? syncItems.value.filter(d => !GROUP_ACTION_ORDER.some(g => g.kinds.includes(d.kind)))
        : syncItems.value.filter(d => known.includes(d.kind));
    return {
      key: def.key,
      name: def.name,
      open: syncGroupOpen[def.key],
      items: inGroup,
      checkedCount: inGroup.filter(d => d.checked).length,
    };
  }),
);

/** 操作标记：创建 + / 修改 ~ / 删除 - / 无操作 = */
function syncOpIcon(d: SyncDiffRow): string {
  if (d.kind === "MISSING_TABLE" || d.kind === "MISSING_COLUMN"
      || d.kind === "MISSING_INDEX" || d.kind === "MISSING_FOREIGN_KEY") return "+";
  if (d.kind === "EXTRA_TABLE" || d.kind === "EXTRA_COLUMN") return "-";
  if (d.kind === "COLUMN_MISMATCH" || d.kind === "INDEX_MISMATCH") return "~";
  return "=";
}

function syncOpClass(d: SyncDiffRow): string {
  if (d.kind === "COLUMN_MISMATCH" || d.kind === "INDEX_MISMATCH") return "op-modify";
  if (d.ddl) return "op-create";
  return "op-delete";
}

/** 差异行「源对象 / 目标对象」列展示：表名或 表.对象（与 Navicat 列表一致） */
function syncGridObj(d: SyncDiffRow): string {
  if (!d.object) return d.table || "";
  return d.object === d.table ? d.table : `${d.table}.${d.object}`;
}

/** 操作列动词：创建 / 修改 / 删除 / 无操作 */
function syncOpVerb(d: SyncDiffRow): string {
  if (d.kind === "MISSING_TABLE" || d.kind === "MISSING_COLUMN"
      || d.kind === "MISSING_INDEX" || d.kind === "MISSING_FOREIGN_KEY") return "创建";
  if (d.kind === "EXTRA_TABLE" || d.kind === "EXTRA_COLUMN") return "删除";
  if (d.kind === "COLUMN_MISMATCH" || d.kind === "INDEX_MISMATCH") return "修改";
  return "无操作";
}




/** 某分组内的全部项（不分有无 DDL：勾选态与行内 checkbox 完全一致） */
function groupItems(key: string): SyncDiffRow[] {
  const g = syncGroups.value.find(g => g.key === key);
  return g ? g.items : [];
}

/** 分组头：全选（作用于组内全部项，与行内勾选框一致；部署脚本仍只取有 DDL 的项） */
function setGroupChecked(key: string, value: boolean) {
  groupItems(key).forEach(d => (d.checked = value));
  syncDeployScript.value = buildDeployScript();
}

/** 分组头：反选 */
function invertGroupChecked(key: string) {
  groupItems(key).forEach(d => (d.checked = !d.checked));
  syncDeployScript.value = buildDeployScript();
}

/** 勾选差异拼接部署脚本 */
function buildDeployScript(): string {
  return syncItems.value
    .filter(d => d.checked && d.ddl)
    .map(d => d.ddl)
    .join("\n");
}

/** 逐项勾选/取消勾选差异时，部署脚本实时重算 */
watch(
  () => syncItems.value.map(d => d.checked).join(","),
  () => {
    if (syncView.value === "diff") {
      syncDeployScript.value = buildDeployScript();
    }
  },
);

/** 顶部概览文案 */
const syncOverviewSrc = computed(() => {
  const ds = dsById(syncSrcDs.value);
  return `${dsLabel(ds)} / ${syncSrcDb.value || "—"}`;
});
const syncOverviewDst = computed(() => {
  const ds = dsById(syncDstDs.value);
  return `${dsLabel(ds)} / ${syncDstDb.value || "—"}`;
});

/**
 * 打开结构同步弹窗。
 *
 * <p>默认把「当前数据源 + 当前库当来源、另一个库当目标」——
 * 用户从某个库的右键点进来时，这个方向最可能是他要的。
 * 方向永远是用户显式选的：结构同步是单向操作，
 * 「以谁为准」不该由实现替用户定。</p>
 *
 * @param database 当前库，作为来源
 */
function openStructureSync(database = activeDatabase.value) {
  if (!database) {
    message.warning("请先在左侧选择一个库");
    return;
  }
  syncView.value = "select";
  syncSrcDs.value = currentDatasourceId.value;
  syncSrcDb.value = database;
  syncTableFilter.value = "";
  syncItems.value = [];
  syncDiffError.value = "";
  syncRan.value = false;
  syncLog.value = [];
  syncRunning.value = false;
  syncRunDone.value = false;
  syncDeployScript.value = "";
  syncVisible.value = true;
  syncSrcDbs.value = databases.value.length ? databases.value : [database];
  // 目标默认选中第一个不是它的库（同一数据源内）
  const other = databases.value.find(db => db && db !== database) || "";
  syncDstDs.value = currentDatasourceId.value;
  syncDstDb.value = other;
  syncDstDbs.value = databases.value.length ? databases.value : [other || ""];
}

/** 比较两个库（选择视图点「比较」；比较通过才进入差异视图） */
async function runStructureDiff(): Promise<void> {
  if (syncComparing()) return;
  if (!canCompare.value) {
    message.warning("请同时选择来源与目标（数据源 + 数据库）");
    return;
  }
  syncView.value = "compare";
  startCompareAnimation();
  syncLoading.value = true;
  syncDiffError.value = "";
  try {
    const raw = await compareDbStructure({
      sourceDatasourceId: syncSrcDs.value,
      sourceDatabase: syncSrcDb.value,
      targetDatasourceId: syncDstDs.value,
      targetDatabase: syncDstDb.value,
      tables: syncTableFilter.value.trim() || undefined,
    });
    syncItems.value = raw.map(it => ({ ...it, checked: !!(it.ddl), originalKind: it.kind }));
    syncRan.value = true;
    syncDeployScript.value = buildDeployScript();
    stopCompareAnimation();
    syncView.value = "diff";
  } catch (e) {
    stopCompareAnimation();
    syncDiffError.value = `比较失败：${String((e as Error)?.message ?? e)}`;
    syncItems.value = [];
    syncRan.value = true;
    syncView.value = "select";
  } finally {
    syncLoading.value = false;
  }
}

function syncComparing(): boolean {
  return syncView.value === "compare";
}

/** 比较中的动画进度：阶段文案轮换，进度条推进到 90% 停住 */
function startCompareAnimation() {
  const phases = [
    "正在获取表结构…",
    "正在获取列…",
    "正在获取索引…",
    "正在获取外键…",
    "正在对比差异…",
  ];
  let i = 0;
  syncComparePct.value = 5;
  syncComparePhase.value = phases[0];
  syncCompareTimer = setInterval(() => {
    syncComparePct.value = Math.min(90, syncComparePct.value + 3 + Math.random() * 6);
    if (syncComparePct.value > 60 && i < phases.length - 1) {
      i++;
      syncComparePhase.value = phases[i];
    }
  }, 260);
}

function stopCompareAnimation() {
  if (syncCompareTimer) {
    clearInterval(syncCompareTimer);
    syncCompareTimer = null;
  }
  syncComparePct.value = 100;
}

function cancelSyncCompare() {
  stopCompareAnimation();
  syncView.value = "select";
  syncLoading.value = false;
}

/** 进入部署视图 */
function goDeploy() {
  syncView.value = "deploy";
  syncDeployTab.value = "script";
  syncLog.value = [];
  syncRunning.value = false;
  syncRunDone.value = false;
  syncRunElapsed.value = 0;
  syncStop = false;
}

/** 部署视图底部 tab 切换（部署脚本 ↔ 消息日志） */
function switchSyncDeployTab(tab: "script" | "log") {
  syncDeployTab.value = tab;
  if (tab === "log") void scrollSyncLog();
}

/** 部署视图「上一步」：回到差异视图 */
function backFromDeploy() {
  if (syncRunning.value) return;
  syncView.value = "diff";
}

/** 部署视图「重新比较」：回到选择视图重跑比较 */
function recompareFromDeploy() {
  if (syncRunning.value) return;
  runStructureDiff();
}

/** 点「停止」：标记中止，忽略后续 SSE 事件 */
function stopSyncRun() {
  syncStop = true;
  syncRunning.value = false;
  syncLog.value.push({
    no: "!",
    sql: "",
    msg: "已停止执行（后续日志忽略）",
  });
  void scrollSyncLog();
}

/**
 * 部署（第四步）：把部署脚本在目标库逐条执行，SSE 实时日志。
 *
 * <p>与后端 {@code /ms/monitor/db/structure-sync-run} 建 SSE 连接并传入
 * 前端勾选/编辑后的部署脚本；每执行一条语句服务端即推一条 {@code log} 事件，
 * 完成推 {@code done}、链路早期失败推 {@code error}。前端只负责追加渲染，
 * 不用轮询、不用等整体返回。</p>
 */
function runStructureSync(): void {
  if (syncRunning.value || syncRunDone.value) return;
  const script = syncDeployScript.value.trim();
  if (!script) {
    message.warning("部署脚本为空，无法执行");
    return;
  }
  syncStop = false;
  syncLog.value = [];
  syncRunning.value = true;
  syncRunDone.value = false;
  syncRunTotal.value = 0;
  syncRunOk.value = 0;
  syncRunFail.value = 0;
  syncRunElapsed.value = 0;
  // 点「开始」后直接切到消息日志 tab，实时展示执行过程（Navicat 行为）
  syncDeployTab.value = "log";
  void scrollSyncLog();
  const startedAt = Date.now();
  http()
    .post("/ms/monitor/db/structure-sync-run")
    .noToast(true)
    .data({
      sourceDatasourceId: syncSrcDs.value,
      sourceDatabase: syncSrcDb.value,
      targetDatasourceId: syncDstDs.value,
      targetDatabase: syncDstDb.value,
      tables: syncTableFilter.value.trim() || undefined,
      stopOnError: syncOptStopOnError.value,
      script,
    })
    .sse<Record<string, unknown>>({
      onMessage: (e) => {
        if (syncStop) return;
        const data = (e.data ?? {}) as Record<string, unknown>;
        if (e.event === "log") {
          syncLog.value.push({
            no: String(data.no ?? ""),
            sql: String(data.sql ?? ""),
            ok: data.ok === true,
            affected: typeof data.affectedRows === "number" ? data.affectedRows : undefined,
            error: data.error ? String(data.error) : undefined,
          });
          if (data.ok === true) syncRunOk.value += 1;
          else syncRunFail.value += 1;
          void scrollSyncLog();
        } else if (e.event === "done") {
          syncRunTotal.value = Number(data.total ?? 0);
          syncRunOk.value = Number(data.ok ?? 0);
          syncRunFail.value = Number(data.fail ?? 0);
          syncRunElapsed.value = Date.now() - startedAt;
          syncRunDone.value = true;
          syncRunning.value = false;
          void scrollSyncLog();
        } else if (e.event === "error") {
          syncLog.value.push({ no: "!", sql: "", error: String(data.message ?? "执行失败"), ok: false });
          syncRunDone.value = true;
          syncRunning.value = false;
          syncRunElapsed.value = Date.now() - startedAt;
          void scrollSyncLog();
        }
      },
      onError: (err) => {
        if (syncStop) return;
        syncLog.value.push({
          no: "!",
          sql: "",
          error: String((err as { message?: string } | null)?.message ?? err ?? "连接中断"),
          ok: false,
        });
        syncRunDone.value = true;
        syncRunning.value = false;
        syncRunElapsed.value = Date.now() - startedAt;
        void scrollSyncLog();
      },
    });
}

/** 日志追加后滚动到底部 */
function scrollSyncLog() {
  void nextTick(() => {
    const el = syncLogEl.value;
    if (el) el.scrollTop = el.scrollHeight;
  });
}

/** SQL 高亮层的 <pre>（部署脚本 tab 内，负责与上层 textarea 同步滚动） */
const syncSqlHlEl = ref<HTMLElement>();

/** textarea 滚动/输入时同步下层高亮 pre 的滚动位置（两者逐字对齐） */
function syncSqlScroll() {
  void nextTick(() => {
    const ta = syncSqlHlEl.value?.parentElement?.querySelector<HTMLTextAreaElement>(".dbm-sync-sql-input");
    const hl = syncSqlHlEl.value;
    if (!ta || !hl) return;
    hl.scrollTop = ta.scrollTop;
    hl.scrollLeft = ta.scrollLeft;
  });
}

/** 保存配置文件：把当前源/目标选择导出为 JSON 下载 */
function saveSyncProfile() {
  const payload = {
    sourceDatasourceId: syncSrcDs.value,
    sourceDatabase: syncSrcDb.value,
    targetDatasourceId: syncDstDs.value,
    targetDatabase: syncDstDb.value,
    tableFilter: syncTableFilter.value,
  };
  const json = JSON.stringify(payload, null, 2);
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "结构同步配置文件.json";
  link.click();
  URL.revokeObjectURL(url);
  message.success("已导出配置文件");
}

/** 加载配置文件：读取 JSON 还原源/目标选择 */
function loadSyncProfile() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text) as {
        sourceDatasourceId?: number;
        sourceDatabase?: string;
        targetDatasourceId?: number;
        targetDatabase?: string;
        tableFilter?: string;
      };
      if (typeof data.sourceDatabase !== "string" || typeof data.targetDatabase !== "string") {
        message.error("配置文件缺少 source/target 数据库");
        return;
      }
      syncSrcDs.value = Number(data.sourceDatasourceId ?? syncSrcDs.value);
      syncSrcDb.value = data.sourceDatabase;
      syncSrcDbs.value = (await loadSyncDbs(syncSrcDs.value, dbs => (syncSrcDbs.value = dbs))) ? syncSrcDbs.value : [data.sourceDatabase];
      syncSrcDb.value = data.sourceDatabase;
      syncDstDs.value = Number(data.targetDatasourceId ?? syncDstDs.value);
      syncDstDb.value = data.targetDatabase;
      syncDstDbs.value = (await loadSyncDbs(syncDstDs.value, dbs => (syncDstDbs.value = dbs))) ? syncDstDbs.value : [data.targetDatabase];
      syncDstDb.value = data.targetDatabase;
      syncTableFilter.value = data.tableFilter ?? "";
      resetSyncResult();
      message.success("已加载配置文件");
    } catch (e) {
      message.error(`加载配置文件失败：${String((e as Error)?.message ?? e)}`);
    }
  };
  input.click();
}

function closeSync() {
  stopCompareAnimation();
  syncVisible.value = false;
}

// ==================== 导出数据库文档（后端复用 utils 层 DocumentProvider SPI） ====================

const docExportVisible = ref(false);
const docExportDatabase = ref("");
const docExportFormat = ref("markdown");
const docExportTemplate = ref("SCREW");
const docExportFormats = ref<DbDocumentFormat[]>([]);
const docExportTemplates = ref<string[]>([]);
const docExportLoading = ref(false);
const docExportFormatsError = ref("");

/**
 * 模板样式是否对当前格式生效。
 *
 * <p>只有 markdown / html 走模板渲染；word / pdf 由后端固定版式渲染，
 * 模板参数会被忽略。下拉不置灰时用户会以为「选了 Screw 导出 Word 就是
 * 装配图」，拿到文件才发现不是。</p>
 */
const docTemplateApplicable = computed(() => docExportFormat.value === "markdown" || docExportFormat.value === "html");

// 在线查看文档（右键「查看文档」→ 后端按所选模板渲染 HTML，弹窗内预览）
const docPreviewVisible = ref(false);
const docPreviewLoading = ref(false);
const docPreviewContent = ref("");
const docPreviewError = ref("");
const docPreviewDatabase = ref("");



/**
 * 打开文档导出对话框。
 *
 * <p>可选格式来自后端 {@code /document/formats} 的实际探测，不是前端写死四项：
 * word/pdf 的渲染器分属独立模块，宿主没引就没有，硬编码会给出点了就报
 * 「未找到文档导出实现」的选择项。</p>
 *
 * @param database 目标库
 */
async function openDocumentExport(database = activeDatabase.value) {
  if (!database) {
    message.warning("请先在左侧选择一个库");
    return;
  }
  docExportDatabase.value = database;
  docExportFormat.value = "markdown";
  docExportTemplate.value = "SCREW";
  docExportFormatsError.value = "";
  docExportVisible.value = true;
  try {
    const caps = await dbDocumentFormats();
    docExportFormats.value = caps?.formats ?? [];
    docExportTemplates.value = caps?.templates ?? [];
    // 默认模板可能不在服务端清单里：前端默认 SCREW，但旧版后端只报
    // DEFAULT/SWAGGER/AURORA/STRIPE。此时 v-model 指向不存在的 option，
    // 下拉显示空白、导出直接报模板非法。按「SCREW → DEFAULT → 首项」回落。
    if (docExportTemplates.value.length > 0 && !docExportTemplates.value.includes(docExportTemplate.value)) {
      docExportTemplate.value = docExportTemplates.value.includes("SCREW")
        ? "SCREW"
        : (docExportTemplates.value.includes("DEFAULT") ? "DEFAULT" : docExportTemplates.value[0]);
    }
    if (docExportFormats.value.length === 0) {
      docExportFormatsError.value = "当前实例未装配任何文档导出渲染器";
    } else if (!docExportFormats.value.some(f => f.format === docExportFormat.value)) {
      docExportFormat.value = docExportFormats.value[0].format;
    }
  } catch (e) {
    docExportFormats.value = [];
    docExportFormatsError.value = `查询导出能力失败：${(e as Error).message}`;
  }
}

/**
 * 执行文档导出并落盘。
 *
 * <p>文件名取后端给的（它按文档标题生成），而不是前端拼一个：中文标题经
 * RFC 5987 编码后由后端给出，前端再拼一次容易出现两套命名。</p>
 */

async function doDocumentExport() {
  if (!docExportDatabase.value || docExportLoading.value) return;
  docExportLoading.value = true;
  try {
    const { blob, filename } = await downloadDbDocument({
      datasourceId: currentDatasourceId.value,
      database: docExportDatabase.value,
      format: docExportFormat.value,
      template: docExportTemplate.value,
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    docExportVisible.value = false;
    message.success(`文档已导出：${filename}`);
  } catch (e) {
    message.error(`文档导出失败：${documentErrorMessage(e)}`);
  } finally {
    docExportLoading.value = false;
  }
}

/**
 * 数据源根节点右键「查看数据库文档」：数据源级（不带库名），复用与
 * 数据中心主页同一条 {@code previewDbDocument} 管线。
 *
 * <p>与库级 {@link openDocumentPreview} 的区别只在粒度：库级带 {@code database}
 * 参数采集单个库，这里采集连接默认 catalog/schema，应用主库使用 datasourceId=0。
 * 展示走同一个 HTML 预览弹窗，状态与文案复用。</p>
 */
async function openDatasourceDocument() {
  docPreviewDatabase.value = "";
  docPreviewLoading.value = true;
  docPreviewError.value = "";
  docPreviewContent.value = "";
  docPreviewVisible.value = true;
  try {
    docPreviewContent.value = await previewDbDocument({
      datasourceId: currentDatasourceId.value,
      template: docExportTemplate.value,
    });
  } catch (e) {
    docPreviewError.value = documentErrorMessage(e);
  } finally {
    docPreviewLoading.value = false;
  }
}

/**
 * 库右键「查看文档」：把数据库设计文档按所选模板渲染成 HTML，在弹窗里在线预览。
 *
 * <p>与导出同一份采集/渲染链路，只是不落盘；word / pdf 是二进制，
 * 后端预览端点会返回 501，这里把错误原文展示给用户而不是假装成功。</p>
 *
 * @param database 目标库名
 */
async function openDocumentPreview(database = activeDatabase.value) {
  if (!database) {
    message.warning("请先在左侧选择一个库");
    return;
  }
  docPreviewDatabase.value = database;
  docPreviewLoading.value = true;
  docPreviewError.value = "";
  docPreviewContent.value = "";
  docPreviewVisible.value = true;
  try {
    docPreviewContent.value = await previewDbDocument({
      datasourceId: currentDatasourceId.value,
      database,
      template: docExportTemplate.value,
    });
  } catch (e) {
    docPreviewError.value = documentErrorMessage(e);
  } finally {
    docPreviewLoading.value = false;
  }
}

/**
 * 读取并绘制 ER 图。
 *
 * <p>页签与右键弹框共用同一份图状态：页签从 activeTabObj 取库名，
 * 弹框从 erDialogDatabase 取库名。ER 图对大库是**一次性整体视图**，
 * 在每次切库/切页签时都重拉会让浏览树的过程明显变慢。</p>
 */
async function loadErDiagram(): Promise<void> {
  const tab = activeTabObj.value;
  const database = erDialogDatabase.value || (tab && tab.type === "er" ? tab.database : "");
  if (!database) return;
  erLoading.value = true;
  erError.value = "";
  try {
    const data = await fetchErDiagram(
      erTableFilter.value.trim() || undefined,
      currentDatasourceId.value,
      database,
    );
    erTables.value = data.tables || [];
    erRelations.value = data.relations || [];
    // 关系指向的表若不在清单里，补一个占位节点：
    // 少一个节点的话，边会指向虚空，用户分不清是「表没画」还是「约束坏了」
    const names = new Set(erTables.value.map(t => t.name));
    for (const r of erRelations.value) {
      for (const n of [r.fromTable, r.toTable]) {
        if (n && !names.has(n)) {
          names.add(n);
          erTables.value.push({ name: n, comment: "（被外键引用，但不在当前库的表清单里）" });
        }
      }
    }
    // 表卡列预览：只对有关系的表预取列（关系表通常远少于全表，避免 N+1 打满库）。
    // 孤立表不预取，保持圆点形态；用户双击表卡时 ensureErCols 幂等补拉。
    const related = new Set<string>();
    for (const r of erRelations.value) {
      if (r.fromTable) related.add(r.fromTable);
      if (r.toTable) related.add(r.toTable);
    }
    for (const name of related) {
      void ensureErCols(name);
    }
  } catch (e) {
    erError.value = `读取失败：${String((e as Error)?.message ?? e)}`;
    erTables.value = [];
    erRelations.value = [];
  } finally {
    erLoading.value = false;
  }
}

/** 打开某张表的列清单 */
async function openErColumns(name: string): Promise<void> {
  if (!name) return;
  erPickedTable.value = name;
  erColumnsVisible.value = true;
  erPickedColumns.value = [];
  try {
    const db = erDialogDatabase.value || activeTabObj.value?.database || activeDatabase.value;
    erPickedColumns.value = (await loadTableColumnsCached(db, name)) || [];
  } catch (e) {
    message.error(`读取列失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/** 从 ER 图打开该表的数据页签 */
async function openErTableData(tableName: string): Promise<void> {
  if (!tableName) return;
  await openTableData(tableName, erDialogDatabase.value || activeTabObj.value?.database || activeDatabase.value);
  if (activeTabObj.value?.tableName === tableName) erColumnsVisible.value = false;
}

/**
 * 导出为 Graphviz DOT。
 *
 * <p>不给 PNG 是因为那是**服务端渲染**，而这里只有浏览器 ——
 * 假装能导出图片、点下去给个空文件，比不给这个按钮更糟。
 * DOT 可以直接喂给本地 Graphviz 出图。</p>
 */
function exportErDot(): void {
  const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  const lines = ["digraph er {", "  rankdir=LR;", '  node [shape=record, fontsize=10];'];
  for (const t of erTables.value) {
    const label = t.comment ? `${t.name}\\n${t.comment}` : t.name;
    lines.push(`  ${q(t.name)} [label="${label}"];`);
  }
  for (const r of erRelations.value) {
    lines.push(`  ${q(r.fromTable)} -> ${q(r.toTable)} `
      + `[label="${r.fromColumn ?? ""}${r.name ? ` (${r.name})` : ""}"];`);
  }
  lines.push("}");
  downloadText(
    `${erDialogDatabase.value || activeTabObj.value?.database || "er"}-${Date.now()}.dot`,
    lines.join("\n"),
    "text/plain",
  );
  message.success(`已导出 ${erRelations.value.length} 条关系`);
}


/**
 * 新建 SQL 查询页签
 */
async function openNewQuery(): Promise<void> {
  const id = "query-" + Date.now();
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  const tab: Tab = { id, type: "query", title: "查询 " + (tabs.value.filter(t => t.type === "query").length + 1), sql: "", database: activeDatabase.value };
  tabs.value.push(tab);
  activeTab.value = id;
  // 查询页签不指向具体表：清掉 URL 上的表定位，刷新后不会莫名弹回旧表
  clearTableFromUrl();
}

/**
 * 打开用户管理页签（内嵌面板）。
 *
 * <p>用户是连接级对象，不挂在某个库下 —— 库右键进到这里时只负责打开面板，
 * 面板内部按当前数据源查询 {@code mysql.user}。重复打开复用已有页签。</p>
 */
async function openUsersTab(): Promise<void> {
  const existing = tabs.value.find(t => t.type === "users");
  if (existing) {
    if (!await guardObjectDefinitionBeforeSwitch(existing.id, "切换页签前，请先处理未保存的定义。")) return;
    activeTab.value = existing.id;
    clearTableFromUrl();
    return;
  }
  const id = "users-" + Date.now();
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  const tab: Tab = { id, type: "users", title: "用户管理" };
  tabs.value.push(tab);
  activeTab.value = id;
  clearTableFromUrl();
}

/**
 * 关闭页签
 * @param id 页签 ID
 */
async function closeTab(id: string, skipObjectGuard = false): Promise<void> {
  const tab = tabs.value.find(t => t.id === id);
  if (!tab) return;
  if (!skipObjectGuard && !await guardObjectDefinition(id, "关闭此页签前，请先处理未保存的定义。")) return;
  const idx = tabs.value.indexOf(tab);
  if (dbmDisposed || idx < 0) return;
  tabs.value.splice(idx, 1);
  queryStates.delete(id);
  const objectStateForTab = objectDefinitionStates.get(id);
  if (objectStateForTab) objectStateForTab.requestId++;
  objectDefinitionStates.delete(id);
  // 页签没了，快照也没有再用的机会，顺手放掉（否则关一堆表后内存一直涨）
  tabDataCache.delete(id);
  if (activeTab.value === id) {
    const next = tabs.value[Math.min(idx, tabs.value.length - 1)];
    if (next) {
      await selectTab(next.id);
    } else {
      activeTab.value = "";
    }
  }
}

/**
 * 当前表的查询偏好键（`库.表`）。
 *
 * <p>刻意按表分键：A 表的 `status = 1` 套到 B 表上会引用 B 表不存在的列，
 * 直接报错。E2 的列偏好已经踩过同一个坑（全局一份会让「在 A 表隐藏的列
 * 到 B 表也消失」）。</p>
 */
function tablePrefKey(tab?: { tableName?: string; database?: string }): string {
  const t = tab ?? activeTabObj.value;
  if (!t?.tableName) return "";
  return `${t.database || activeDatabase.value}.${t.tableName}`;
}

/**
 * 「正在恢复某张表的偏好」标志。
 *
 * <p>{@link restoreTablePref} 会先把旧条件清空再填新条件，这一帧不该被
 * 兜底落盘的 watch 看到 —— 否则会把**上一张表**的条件写进**这张表**的键，
 * 正好制造出「切表后刷新，A 表的条件跑到 B 表上」的故障。</p>
 */
let tabPrefRestoring = false;

/**
 * 切到某张表时恢复它自己的筛选条件。
 *
 * <p>不恢复的话，用户为宽表配了 5 个条件、刷新一次就得重配一遍 ——
 * 而筛选条件往往是「排查了半小时才凑出来」的。</p>
 *
 * @param tab    目标表
 * @param notify 是否提示「已恢复筛选条件」。页签来回切时传 false：
 *               每次切换弹一条 toast 会盖住表格，而用户并没有要求恢复什么。
 */
function restoreTablePref(tab: { tableName?: string; database?: string }, notify = true): void {
  const pref = loadTablePref(tablePrefKey(tab));
  // 恢复成「无筛选」而不是保留上一张表的：把 A 表的条件留在 B 表上
  // 会让 B 表直接报错，而用户完全不知道条件是哪来的。
  tabPrefRestoring = true;
  try {
    filterWhere.value = pref?.filterWhere ?? "";
    tableSearchQuery.value = pref?.searchQuery ?? "";
    activeFilters.value = (pref?.filters ?? []).map(f => ({ ...f }));
  } finally {
    tabPrefRestoring = false;
  }
  if (notify && pref && (pref.filterWhere || pref.searchQuery || pref.filters.length > 0)) {
    message.info(`已恢复该表的筛选条件（${pref.filters.length} 个条件）`);
  }
}

/** 把当前表的筛选条件存进本地（筛选变更时调用） */
function persistTablePref(): void {
  const key = tablePrefKey();
  if (!key) return;
  if (!filterWhere.value && !tableSearchQuery.value && activeFilters.value.length === 0) {
    // 没有筛选就别留空记录，否则容量上限会被一堆空条目占满
    clearTablePref(key);
    return;
  }
  saveTablePref(key, {
    filterWhere: filterWhere.value,
    searchQuery: tableSearchQuery.value,
    filters: activeFilters.value.map(f => ({ ...f })),
  });
}

async function loadTableData(tab: Tab | undefined, page?: number) {
  if (!tab?.tableName) return;
  const seq = ++tableDataReqSeq.value;
  tableLoading.value = true;
  const started = Date.now();
  try {
    const result = await fetchTableData(
      tab.tableName,
      page ?? tableData.page ?? 1,
      tableData.pageSize,
      sortState.prop || undefined,
      sortState.order || undefined,
      currentDatasourceId.value,
      tab.database,
      showTotal.value,
      combinedWhere(),
      activeFilters.value.length > 0 ? activeFilters.value : undefined,
    );
    // 期间可能已切表/切页签：过期响应直接丢弃，否则会把网格写回上一张表
    if (seq !== tableDataReqSeq.value || activeTab.value !== tab.id) {
      return;
    }
    tableLoadElapsedMs.value = Date.now() - started;
    Object.assign(tableData, result);
    if (!showTotal.value) {
      // 后端已经按 count 参数跳过 COUNT(*)（count=false 时 total 回 -1）：
      // COUNT 是全表扫描，大表关掉后翻页请求只剩 SELECT+LIMIT/OFFSET。
      tableData.total = -1;
      // 本页装满 = 很可能还有下一页；没装满 = 到头了。这只决定「下一页」按不按得动，
      // 真正的边界由下面的空页回退兜住（装满的最后一页再点会拿到 0 行并自动退回）。
      tableHasNext.value = (result.rows?.length ?? 0) >= tableData.pageSize;
      // 已经翻到空页：说明上一页就是最后一页。退回上一页并把按钮关掉，
      // 而不是把用户留在「第 N 页 · 0 行」的空网格上。
      if ((result.rows?.length ?? 0) === 0 && (result.page ?? 1) > 1) {
        tableHasNext.value = false;
        void loadTableData(tab, (result.page ?? 1) - 1);
        return;
      }
    } else {
      tableHasNext.value = true;
    }
    rememberTabData(tab, result);
    // 列元数据与数据分开取：同一张表已经应用过就直接返回，翻页 / 排序不再重取列清单。
    // 元数据补齐后表头会从 1 行变 2~3 行，高度由 loadTableMeta 内部重量。
    void loadTableMeta(tab);
  } catch (e) {
    if (seq === tableDataReqSeq.value) {
      message.error(`加载表数据失败: ${String((e as Error)?.message ?? e)}`);
    }
  } finally {
    // 只有最后一次请求才复位 loading，否则新请求的转圈会被旧请求提前关掉
    if (seq === tableDataReqSeq.value) {
      tableLoading.value = false;
    }
  }
}

function onPageChange(page: number) {
  loadTableData(activeTabObj.value, page);
}

/** 换每页条数只能从第一页重新开始 */
function onPageSizeChange(size: number) {
  tableData.pageSize = size;
  tableData.page = 1;
  // 后端看 count 参数：关闭统计总数（showTotal=false）时跳过 COUNT(*) ——
  // COUNT 是全表扫描，关掉后翻页请求只剩 SELECT+LIMIT/OFFSET（DbConsoleController.getTableData）。
  loadTableData(activeTabObj.value, 1);
}

/**
 * 刷新当前表数据（显式刷新按钮 / 右键「刷新」）。
 *
 * <p>显式刷新同时重取列元数据：用户点刷新往往正是因为「刚才在外面改了表结构」，
 * 只刷数据会让表头继续显示已经不存在的列。</p>
 */
function refreshTableData() {
  const tab = activeTabObj.value;
  if (tab?.tableName) {
    invalidateTableMeta(tab.database || activeDatabase.value, tab.tableName);
    void loadTableMeta(tab, true);
    loadTableData(tab);
  }
}


/** 当前筛选条件指纹（WHERE 文本 + 结构化条件） */
function currentFilterSignature(): string {
  return JSON.stringify({ where: filterWhere.value, filters: activeFilters.value });
}

/** 表页签数据快照：键为页签 id */
const tabDataCache = new Map<string, TabDataSnapshot>();


/**
 * 记下某页签刚取到的数据。
 *
 * <p>行 / 列都**复制一份**再存：快照与网格共用同一批行对象时，恢复另一张表
 * 的快照会把那张表的字段写进这张表的行上（同名列被覆盖、多余的键留下），
 * 反过来也会污染这张表的快照。</p>
 *
 * @param tab    页签
 * @param result 接口返回
 */
function rememberTabData(tab: Tab, result: DbTableDataResult): void {
  tabDataCache.set(tab.id, {
    data: {
      rows: result.rows.map(r => ({ ...r })),
      columns: [...result.columns],
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
    },
    sortProp: sortState.prop,
    sortOrder: sortState.order,
    filterSig: currentFilterSignature(),
    at: Date.now(),
  });
}

/**
 * 把页签快照写回表格。
 *
 * <p>走 {@link writeBackSilently} 原地写回：同行数时数组与行对象引用不变，
 * vxe 的 data watch 不触发，切页签不会闪一下内部 loading 遮罩。</p>
 *
 * @param tab 页签
 * @returns 恢复成功返回 true；没有快照返回 false（调用方去正常取数）
 */
function restoreTabDataSnapshot(tab: Tab): boolean {
  const snap = tabDataCache.get(tab.id);
  if (!snap) return false;
  // 快照太旧（超过保鲜时长）：它还指着后台很久以前的样子，直接还原会误导，
  // 视为「没有可用快照」，让调用方走真实取数并亮转圈。
  if (Date.now() - snap.at > TAB_SNAPSHOT_MAX_AGE_MS) return false;
  // 筛选条件变了（用户刚改过筛选）：快照里的行已经不是他要看的结果，去重新取
  if (snap.filterSig !== currentFilterSignature()) return false;
  // 每页条数是全局视图偏好（改了会落盘并重新取数）：和快照不一致就说明
  // 这份快照是旧页大小下的行，直接还原会和分页器显示对不上，去重新取。
  if (snap.data.pageSize !== tableData.pageSize) return false;
  sortState.prop = snap.sortProp;
  sortState.order = snap.sortOrder;
  // 再复制一层：writeBackSilently 在行数不同时会直接采用传入的数组，
  // 那样网格就和快照共用了行对象，之后任何一次格内编辑都会改到快照上。
  writeBackSilently(tableData, {
    ...snap.data,
    rows: snap.data.rows.map(r => ({ ...r })),
  });
  // 快照恢复也要带上「下一页」判定：否则在末页（未统计总数）切走再切回，
  // 按钮会按上一个页签的遗留状态显示，点过去就是一张空表。
  if (!showTotal.value) {
    tableHasNext.value = (snap.data.rows?.length ?? 0) >= tableData.pageSize;
  }
  return true;
}


/**
 * 静默刷新当前表数据（单元格编辑保存后用）：与 {@link refreshTableData} 同一条
 * 数据链路，区别是**不打开 tableLoading 遮罩** —— 整页刷新那下闪烁太明显，
 * 用户会以为页面重载了一次。实现上直接调 fetchTableData 并写回 tableData，
 * 不经过 loadTableData（它第一件事就是把 loading 顶成 true）。
 *
 * <p>写回走 {@link writeBackSilently} 原地写回：不换 rows / columns
 * 数组引用，否则 vxe 检测到 prop 换引用会走内部重载、亮起整表
 * loading 遮罩数帧（isRowLoading / isColLoading），那一下闪烁
 * 正是本函数要避免的。</p>
 *
 * <p>列注释 / 类型 / 主键不随单元格保存变化，这里不再取列元数据 —— 它们会重算
 * tableColumns、换掉 columns prop，同样触发 vxe 列重建遮罩；首次开表时
 * {@link loadTableMeta} 已把它们载好。</p>
 *
 * <p>切表/换页签的竞态照抄 loadTableData 的序号守卫：静默刷新飞在路上时
 * 用户切了表，过期响应直接丢弃。</p>
 *
 * @param tab 当前表页签
 */
async function silentRefreshTableData(tab: Tab | undefined) {
  if (!tab?.tableName) return;
  const seq = ++tableDataReqSeq.value;
  try {
    const result = await fetchTableData(
      tab.tableName,
      tableData.page,
      tableData.pageSize,
      sortState.prop || undefined,
      sortState.order || undefined,
      currentDatasourceId.value,
      tab.database,
      showTotal.value,
      combinedWhere(),
      activeFilters.value.length > 0 ? activeFilters.value : undefined,
    );
    if (seq !== tableDataReqSeq.value || activeTab.value !== tab.id) {
      return;
    }
    writeBackSilently(tableData, result);
    if (!showTotal.value) {
      tableData.total = -1;
      // 静默刷新同样要跟上「下一页」判定：删掉本页最后一行后，按钮该灭就灭
      tableHasNext.value = (result.rows?.length ?? 0) >= tableData.pageSize;
    }
    // 快照跟着对齐：格内编辑保存后立刻切走再切回，看到的不该还是改之前的值
    syncSnapshotSilently(tab, result);
  } catch {
    // 静默刷新的失败不打断主流程：单元格的值已经乐观写进去了，
    // 刷不出来顶多是过期数据，下一次切页/排序/显式刷新会自然对齐。
  }
}

/**
 * 静默刷新成功后同步一份快照。
 *
 * <p>快照里的行是独立副本（见 {@link rememberTabData}），所以必须显式更新，
 * 否则切页签回来会还原成编辑前的行。这里同样传副本进去，
 * 避免行数变化时 writeBackSilently 直接采用数组、让快照与网格共用行对象。</p>
 *
 * @param tab    页签
 * @param result 接口返回
 */
function syncSnapshotSilently(tab: Tab, result: DbTableDataResult): void {
  const snap = tabDataCache.get(tab.id);
  if (!snap) return;
  writeBackSilently(snap.data, {
    ...result,
    rows: result.rows.map(r => ({ ...r })),
  });
  snap.sortProp = sortState.prop;
  snap.sortOrder = sortState.order;
  snap.filterSig = currentFilterSignature();
  snap.at = Date.now();
}

/**
 * 加载表结构（设计页签）。
 *
 * <p>结构页签要的是「库里的真实结构」，但**不是每次切回页签都要重查**：
 * 用户点「设计表」显式打开时传 {@code force} 重取一次；页签之间来回切走缓存，
 * 由 DDL 保存路径的 {@link invalidateTableMeta} 保证缓存不会过期。</p>
 *
 * <p>取到的这一份同时写回 {@link tableMetaCache}，数据网格就不必再为同一张表
 * 打第二次 {@code /columns}。</p>
 *
 * @param tab   表页签
 * @param force 强制重取（用户显式打开设计页签时）
 */
async function loadTableDesign(tab: Tab, force = false) {
  if (!tab.tableName) return;
  designLoading.value = true;
  try {
    const db = tab.database || activeDatabase.value;
    const cols = await loadTableColumnsCached(db, tab.tableName, force);
    // 设计页看到的最新结构，顺手同步给数据网格（主键 / 类型 / 注释 / 长度精度），
    // 免得切回数据页签时还按旧结构渲染单元格编辑控件。
    if (activeTabObj.value?.tableName === tab.tableName) {
      applyTableMeta(cols);
      tableMetaAppliedKey = tableMetaKey(db, tab.tableName);
    }
    designRows.value = cols.map(c => {
      const origin = {
        name: c.name,
        type: normalizeColumnType(c.type),
        size: c.size ?? null,
        nullable: c.nullable !== false,
        defaultValue: c.default ?? "",
        comment: c.remark ?? "",
      };
      return {
        key: ++designRowSeq,
        originalName: c.name,
        ...origin,
        primaryKey: !!c.isPrimaryKey,
        // 把列的完整属性带进行内（类型文本保持内核原样：弹窗要靠它抠长度与小数位）
        type: c.type || origin.type,
        remark: c.remark ?? "",
        default: c.default ?? "",
        baseType: c.baseType,
        unsigned: c.unsigned === true,
        zerofill: c.zerofill === true,
        autoIncrement: c.autoIncrement === true,
        charset: c.charset ?? "",
        collation: c.collation ?? "",
        enumValues: c.enumValues ?? [],
        enumText: (c.enumValues ?? []).join(", "),
        scale: c.scale ?? null,
        origin,
      } as DesignRow;
    });
  } catch (e) {
    message.error(`加载表结构失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    designLoading.value = false;
  }
}

async function executeQuery() {
  const sql = activeTabObj.value?.sql;
  if (!sql?.trim()) return;
  const context = createQueryExecutionContext(sql);
  if (!context) return;
  try {
    const tx = await ensureTx(context);
    if (!queryContextIsCurrent(context)) return;
    const result = await executeDbSql(context.sql, context.datasourceId, context.database, tx || undefined, context.timeoutMs);
    if (!queryContextIsCurrent(context)) return;
    context.state.result = result;
    context.state.resultSets = [{ ...result }];
    pushQueryHistory(context.sql, describeResult(result));
  } catch (e) {
    if (!queryContextIsCurrent(context)) return;
    const msg = "执行失败: " + String((e as Error)?.message ?? e);
    context.state.result.message = msg;
    // 失败也要入历史：调试时最想回看的恰恰是「刚才那条报错的」
    pushQueryHistory(context.sql, "失败");
  } finally {
    if (finishQueryExecution(context) && activeTab.value === context.tabId) message.info(`耗时 ${Date.now() - context.startedAt} ms`);
  }
}


// ---------- E4 显式事务 ----------

/** 用户想要事务（工具条开关） */
const txWanted = ref(false);
/** 当前未提交事务的 ID，空串表示没有 */
const txId = ref("");
/** 事务绑定的库；改目标库后旧的 txId 就不再适用 */
const txDatabase = ref("");
/**
 * 事务绑定的数据源。
 *
 * <p>只比库名不够：两个数据源上都有 {@code test} 库是常态，切了数据源之后
 * 「库名没变」会被判成同一条事务，于是新数据源上的 SQL 被塞进**旧数据源的那条连接**里
 * 执行 —— 改动的落点与用户以为的完全不是一回事。数据源 + 库一起比才算同一个目标。</p>
 */
const txDatasource = ref<number | null>(null);
/** 正在开启 / 提交 / 回滚 */
const txBusy = ref(false);
/** 正在接管孤儿事务（防止并发重复接管） */
let adoptingTx = false;

/**
 * 执行前确保事务已开启（若用户开了开关）。
 *
 * <p>懒开启而不是「开关一打开就开后端事务」：开关是意图，
 * 真正开事务的时机是第一次执行 —— 否则用户只是看一眼工具条
 * 就白白占住一条连接。</p>
 *
 * @returns 事务 ID；没开事务时返回空串
 */
async function ensureTx(context: QueryExecutionContext): Promise<string> {
  if (txBusy.value) throw new Error("事务正在处理中，请稍后重试");
  if (dbmDisposed) throw new Error("页面已离开，已取消 SQL 执行");
  const { datasourceId: ds, database: db, transactionWanted: wanted } = context;
  if (!wanted) {
    if (txId.value) throw new Error("仍有未提交事务，请先提交或回滚，再使用自动提交");
    return "";
  }
  const targetDatabase = db || "";
  if (txId.value && txDatabase.value === targetDatabase && txDatasource.value === ds) return txId.value;
  txBusy.value = true;
  try {
    if (txId.value) {
      // 目标（数据源或库）变了：先成功回滚旧事务，失败就保留状态并阻断新目标执行。
      const oldTxId = txId.value;
      const where = `${txDatabase.value || "默认库"}${txDatasource.value !== null && txDatasource.value !== ds ? `（数据源 #${txDatasource.value}）` : ""}`;
      try {
        await rollbackDbTx(oldTxId);
      } catch (e) {
        message.warning("目标已切换，但原事务回滚失败，请刷新页面确认");
        throw new Error(`原事务回滚失败，已阻止在新目标执行 SQL: ${String((e as Error)?.message ?? e)}`);
      }
      clearTxState();
      message.warning(`目标已切换，原事务已回滚（改动在 ${where}）`);
    }
    if (!queryContextIsCurrent(context)) throw new Error("SQL 执行目标已变化，已取消开启事务");
    const started = await beginDbTx(ds, targetDatabase || undefined);
    if (!started.txId) throw new Error("服务端未返回事务 ID");
    txId.value = started.txId;
    txDatabase.value = started.database || targetDatabase;
    txDatasource.value = ds;
    if (!queryContextIsCurrent(context)) {
      try {
        await rollbackDbTx(started.txId);
        clearTxState();
      } catch (e) {
        if (!dbmDisposed) message.warning(`SQL 执行目标已变化，自动回滚新事务失败，请手动收尾：${String((e as Error)?.message ?? e)}`);
      }
      throw new Error("SQL 执行目标已变化，已取消执行");
    }
    message.success(`已开启事务（库：${txDatabase.value || "默认"}），执行后请提交或回滚`);
  } catch (e) {
    if (queryContextIsCurrent(context) && !String((e as Error)?.message ?? e).startsWith("原事务回滚失败")) {
      message.error(`开启事务失败: ${String((e as Error)?.message ?? e)}`);
    }
    throw e;
  } finally {
    txBusy.value = false;
    if (dbmDisposed) void releaseTxOnUnmount();
  }
  return txId.value;
}

/**
 * 清掉本地事务状态（后端已收尾之后调用）。
 *
 * <p>三处状态必须一起清：只清 txId 而留着 txDatasource，下一次 {@link ensureTx}
 * 会把「上一个数据源」当成当前目标比对，判定错乱。</p>
 */
function clearTxState(): void {
  txId.value = "";
  txDatabase.value = "";
  txDatasource.value = null;
}

/** 提交当前事务 */
async function commitTx(): Promise<void> {
  if (!txId.value || txBusy.value || adoptingTx || dbmDisposed) return;
  if (queryInFlight.value > 0) {
    message.info("SQL 执行完成后才能提交事务");
    return;
  }
  const tx = txId.value;
  txBusy.value = true;
  try {
    await commitDbTx(tx);
    message.success("事务已提交");
    clearTxState();
  } catch (e) {
    message.error(`提交失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    txBusy.value = false;
    if (dbmDisposed) void releaseTxOnUnmount();
  }
}

/**
 * 回滚当前事务。
 *
 * <p>必须二次确认：回滚不可逆，而用户点它多半是「顺手点一下试试」，
 * 一屏改动的代价不该由误点承担。</p>
 */
async function rollbackTx(): Promise<void> {
  if (!txId.value || txBusy.value || adoptingTx || dbmDisposed) return;
  if (queryInFlight.value > 0) {
    message.info("SQL 执行完成后才能回滚事务");
    return;
  }
  const tx = txId.value;
  txBusy.value = true;
  try {
    try {
      await message.confirm(
      "回滚会撤销本事务里的全部未提交改动，且不可恢复。确定回滚？",
      "回滚事务",
      "回滚",
      "取消",
      "warning",
      );
    } catch {
      return;
    }
    if (dbmDisposed || txId.value !== tx) return;
    await rollbackDbTx(tx);
    message.success("事务已回滚");
    clearTxState();
  } catch (e) {
    message.error(`回滚失败: ${String((e as Error)?.message ?? e)}`);
  } finally {
    txBusy.value = false;
    if (dbmDisposed) void releaseTxOnUnmount();
  }
}

/**
 * 有未提交事务时，任何「会让事务失去收尾入口」的动作都要先过这道闸。
 *
 * <p>事务不挂在页签上（它绑的是数据源 + 库），而它的提交 / 回滚入口有两处：
 * 查询视图的工具条，以及顶栏那颗常驻的「未提交事务」chip。所以关页签、切页签
 * 都不会丢入口，真正会丢的是**离开页面**——路由一走，chip 和工具条一起消失，
 * 后端那条连接却还开着，直到空闲超时才被回收。</p>
 *
 * <p>三个出口用两颗按钮 + 关闭表达：提交后继续 / 回滚后继续 / 关掉弹窗 = 取消本次动作。
 * 不用「确定 / 取消」两选一，是因为「有未提交改动」的默认答案不该由我们替用户挑：
 * 提交和回滚都可能是他要的，而误判任何一边都是数据事故。</p>
 *
 * @param action 即将执行的动作，用来把话说明白（「离开页面前」）
 * @returns true 可以继续；false 用户取消，或收尾失败（此时事务仍在，不能继续）
 */
async function guardPendingTx(action: string): Promise<boolean> {
  if (txBusy.value || adoptingTx || dbmDisposed) return false;
  if (queryInFlight.value > 0) {
    message.warning("SQL 仍在执行，暂不能离开页面");
    return false;
  }
  const tx = txId.value;
  if (!tx) return true;
  const dbText = txDatabase.value || "默认库";
  txBusy.value = true;
  try {
  let choice: "commit" | "rollback";
  try {
    await ElMessageBox.confirm(
      `「${dbText}」上还有一个未提交的事务。${action}请先收尾，否则这些改动会丢失。`,
      "未提交的事务",
      {
        confirmButtonText: "提交后继续",
        cancelButtonText: "回滚后继续",
        distinguishCancelAndClose: true,
        closeOnClickModal: false,
        type: "warning",
      },
    );
    choice = "commit";
  } catch (e) {
    // distinguishCancelAndClose：取消按钮 reject 'cancel'，右上角 X reject 'close'
    if (e !== "cancel") return false;
    choice = "rollback";
  }
  if (dbmDisposed || txId.value !== tx) return false;
  try {
    if (choice === "commit") await commitDbTx(tx);
    else await rollbackDbTx(tx);
  } catch (e) {
    // 收尾失败就**不能放行**：放行等于把用户丢进「事务还开着但已经看不到」的处境
    message.error(`${choice === "commit" ? "提交" : "回滚"}失败: ${String((e as Error)?.message ?? e)}`);
    return false;
  }
  clearTxState();
  message.success(choice === "commit" ? "事务已提交" : "事务已回滚");
  return true;
  } finally {
    txBusy.value = false;
    if (dbmDisposed) void releaseTxOnUnmount();
  }
}

/**
 * 关闭页签 / 离开页面时兜底回滚。
 *
 * <p>没有这一步的话，用户开着事务直接关标签页，
 * 后端那条连接会一直挂着直到空闲超时（10 分钟）才被回收 ——
 * 而他根本不知道自己留了东西。</p>
 *
 * <p>这是**最后一道兜底**：正常路径已由 {@link guardPendingTx} 问过用户，
 * 走到这里说明是刷新 / 关浏览器这类拦不住的动作，静默回滚好过留一条孤儿连接。</p>
 */
async function releaseTxOnUnmount(): Promise<void> {
  if (!dbmDisposed || queryInFlight.value > 0 || txBusy.value || adoptingTx) return;
  const tx = txId.value;
  if (!tx) return;
  txBusy.value = true;
  try {
    await rollbackDbTx(tx);
    clearTxState();
  } catch {
    // 页面正在卸载，报不出来也没人看；后端的空闲回收会兜底
  } finally {
    txBusy.value = false;
  }
}

/**
 * 查一次后端有没有孤儿事务并接管。
 *
 * <p>前端状态在刷新后就没了，但后端那条连接还活着 —— 不查就会变成
 * 「用户看不见、也关不掉」的事务，白占一条连接直到空闲超时。</p>
 *
 * <p><b>只按数据源匹配，不按库匹配</b>：页面刷新后当前页签/库都没了，
 * 早先还拿 {@code queryTargetDatabase()} 去比，结果永远是匹配不上 ——
 * 功能看起来存在，实际一次都触发不了。</p>
 *
 * <p>同一数据源有多个未结束事务时只接管一个，并如实告知还剩几个：
 * 一次全接管会让用户面对一个说不清对应哪段操作的事务。
 * 每收掉一个，下次切数据源/刷新会再接管下一个。</p>
 */
async function adoptOrphanTx(): Promise<void> {
  if (adoptingTx || txId.value || txBusy.value || queryInFlight.value > 0 || dbmDisposed) return;
  const dsId = currentDatasourceId.value;
  adoptingTx = true;
  try {
    const list = await fetchDbTxStatus();
    if (!list || list.length === 0) return;
    if (dbmDisposed || dsId !== currentDatasourceId.value || txId.value || txBusy.value || queryInFlight.value > 0) return;
    const mine = list.find(s => s.datasourceId === dsId);
    if (!mine) return;
    txId.value = mine.txId;
    txDatabase.value = mine.database || "";
    txDatasource.value = mine.datasourceId;
    txWanted.value = true;
    const rest = list.filter(s => s.datasourceId === dsId).length - 1;
    message.warning(rest > 0
      ? `发现上次未结束的事务，已接管（另有 ${rest} 个待处理）`
      : "发现上次未结束的事务，已接管；请提交或回滚");
  } catch {
    // 查不到不影响使用：只是失去了一次自检机会
  } finally {
    adoptingTx = false;
    if (dbmDisposed) void releaseTxOnUnmount();
  }
}

/**
 * 执行脚本：多条语句逐条出结果集。
 *
 * <p>默认「执行」按钮走单条端点、保持既有形状；这个入口是给多语句脚本用的，
 * 走 {@code /db/execute-batch}。两者共用同一套切分与参数替换规则
 * （在后端实现），所以同一条 SQL 在两条路径下行为一致。</p>
 */
async function executeScript(): Promise<void> {
  await executeQueryScript();
}

/** 带参数执行脚本（参数弹窗的「执行」） */
async function executeScriptWithParams(): Promise<void> {
  const params: Record<string, string> = {};
  for (const n of paramNames.value) params[n] = paramValues[n];
  await executeQueryScript(params);
}

/** 普通脚本与参数脚本共享目标快照、事务和页签结果状态。 */
async function executeQueryScript(params?: Record<string, string>): Promise<void> {
  const sql = activeTabObj.value?.sql ?? "";
  if (!sql.trim()) return;
  const context = createQueryExecutionContext(sql);
  if (!context) return;
  try {
    const tx = await ensureTx(context);
    if (!queryContextIsCurrent(context)) return;
    const batch = await executeDbSqlBatch(context.sql, context.datasourceId, context.database, params, undefined, tx || undefined, context.timeoutMs);
    if (!queryContextIsCurrent(context)) return;
    applyBatchResult(context, batch);
    pushQueryHistory(context.sql, describeBatch(batch));
  } catch (e) {
    if (!queryContextIsCurrent(context)) return;
    context.state.result.message = "执行失败: " + String((e as Error)?.message ?? e);
    pushQueryHistory(context.sql, "失败");
  } finally {
    if (finishQueryExecution(context) && activeTab.value === context.tabId) message.info(`耗时 ${Date.now() - context.startedAt} ms`);
  }
}

/**
 * 把批量结果铺到结果区。
 *
 * <p>有失败时**停在第一条失败的结果集上**：用户第一眼要看到的是「错在哪」，
 * 而不是脚本第一段的正常输出。</p>
 *
 * @param context 本次执行上下文
 * @param batch 批量结果
 */
function applyBatchResult(context: QueryExecutionContext, batch: DbBatchResult): void {
  const sets = batch.results || [];
  // 失败那条语句**不在** results 里：后端在它出错的位置就把整批短路了，
  // results 只含「已成功执行」的那些。所以要把失败的那条补成一个条目，
  // 否则「第 2 条失败」在界面上根本不存在 —— 用户只看到第 1 条的结果，
  // 完全不知道后面还有两条、更不知道错在哪。
  const failedIndex = batch.failedIndex !== undefined && batch.failedIndex >= 0 ? batch.failedIndex : -1;
  const all: DbStatementResult[] = failedIndex >= 0 && sets.length === failedIndex
    ? [...sets, { message: batch.message || "该语句执行失败" }]
    : sets;
  context.state.resultSets = all;
  const target = failedIndex >= 0 ? Math.min(failedIndex, all.length - 1) : 0;
  context.state.activeResultSet = Math.max(0, target);
  context.state.result = resultFromStatement(all[context.state.activeResultSet]);
  if (all.length === 0) {
    context.state.result.message = batch.message || "脚本里没有可执行的语句";
  }
}


/**
 * 执行计划（EXPLAIN）。
 *
 * <p>只在**单条**语句上有意义：EXPLAIN 后面跟多条语句时内核会报错，
 * 而报的是语法错误，看不出是「你选了多条」。所以这里先判一下并给明确提示。</p>
 */
async function executeExplain(): Promise<void> {
  const editorSql = activeTabObj.value?.sql ?? "";
  const sql = editorSql.trim();
  if (!sql) {
    message.info("先写点 SQL 再看执行计划");
    return;
  }
  const withoutComments = sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/#[^\n]*/g, " ")
    .trim();
  if (withoutComments.includes(";")) {
    message.warning("执行计划只支持单条语句：脚本含多条时，请先只选中要分析的那条");
    return;
  }
  const context = createQueryExecutionContext(editorSql);
  if (!context) return;
  try {
    // 用单条端点而不是批量：EXPLAIN 只需要一条的结果，批量会让页签多出一个壳
    const tx = await ensureTx(context);
    if (!queryContextIsCurrent(context)) return;
    const result = await executeDbSql(`EXPLAIN ${sql}`, context.datasourceId, context.database, tx || undefined, context.timeoutMs);
    if (!queryContextIsCurrent(context)) return;
    context.state.result = result;
    context.state.resultSets = [{ ...result }];
    if (activeTab.value === context.tabId) message.success(`执行计划已生成（${Date.now() - context.startedAt} ms）`);
  } catch (e) {
    if (!queryContextIsCurrent(context)) return;
    const msg = `生成执行计划失败: ${String((e as Error)?.message ?? e)}`;
    context.state.result.message = msg;
    if (activeTab.value === context.tabId) message.error(msg);
  } finally {
    finishQueryExecution(context);
  }
}

/** 下载当前编辑器内容为 .sql（UTF-8 无 BOM：BOM 会让部分客户端报语法错） */
function saveSqlFile(): void {
  const sql = activeTabObj.value?.sql ?? "";
  if (!sql.trim()) {
    message.info("编辑器是空的，没什么可保存");
    return;
  }
  const db = queryTargetDatabase() || "sql";
  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  // 用 Uint8Array 而不是 Blob 字符串：Blob 会带上 BOM
  const bytes = new TextEncoder().encode(sql);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/sql;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${db}_${stamp}.sql`;
  a.click();
  URL.revokeObjectURL(url);
  message.success("已保存为 .sql 文件");
}

/** 触发隐藏的 file input */
function openSqlFile(): void {
  sqlFileInputRef.value?.click();
}

/**
 * 读取用户选中的 .sql 并灌进编辑器。
 *
 * @param e input 的 change 事件
 */
async function onSqlFilePicked(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  // 先清空，否则同一个文件二次选择不会触发 change
  input.value = "";
  if (!file) return;
  const tab = activeTabObj.value;
  if (!tab) return;
  try {
    tab.sql = await file.text();
    message.success(`已打开 ${file.name}`);
  } catch (e) {
    message.error(`读取文件失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/**
 * 格式化当前 SQL
 */
function formatSql() {
  if (activeTabObj.value?.sql) {
    activeTabObj.value.sql = activeTabObj.value.sql
      .replace(/\s+/g, " ")
      .replace(/\b(SELECT|FROM|WHERE|AND|OR|ORDER BY|GROUP BY|LIMIT|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|CREATE TABLE|ALTER TABLE|DROP TABLE)\b/gi, "\n$1");
  }
}

/**
 * 表 / 视图节点右键。
 *
 * <p>视图节点与表节点共用这一个菜单，但两者能做的操作并不相同：视图不能
 * RENAME、不能 TRUNCATE、不能 INSERT 进去，也不能被 DROP TABLE 删掉 ——
 * 这些操作打在视图上只会被内核拒绝（「'x' is a view」之类），用户只会看到一个
 * 必然失败的菜单项。所以这里记下 isView，由菜单决定露出哪几项。</p>
 *
 * @param e 右键事件
 * @param tableName 对象名
 * @param database 库名
 * @param isView 是否为视图节点
 */
function onTableContextMenu(e: MouseEvent, tableName: string, database: string, isView = false) {
  e.stopPropagation();
  contextMenu.tableName = tableName;
  contextMenu.database = database;
  contextMenu.tabId = "";
  contextMenu.isView = isView;
  contextMenu.root = false;
  activeDatabase.value = database;
  // 右键也是「指向这张表」：Ctrl+C 读的是 active 组合，不同步的话复制的是
  // 上一次左键选中的那张表。视图不能按表复制，清空后 Ctrl+C 会提示先选表，
  // 比拿一张视图去当源表、建出一张同名空表安全
  activeTable.value = isView ? "" : tableName;
  treeMenuRef.value?.open(e.clientX, e.clientY);
}

/**
 * 数据库节点右键：只带库名，菜单里给库级动作
 * @param e 右键事件
 * @param database 库名
 */
function onDatabaseContextMenu(e: MouseEvent, database: string) {
  e.stopPropagation();
  contextMenu.tableName = "";
  contextMenu.database = database;
  contextMenu.tabId = "";
  contextMenu.isView = false;
  contextMenu.root = false;
  activeDatabase.value = database;
  // 右键库节点意味着「当前指向这个库，不是任何一张表」：不清 activeTable 的话，
  // 之前左键选过的表名会留着，Ctrl+C 会拼出「这个库 + 上个库的表名」这种
  // 根本不存在的源表，提示还照样报成功
  activeTable.value = "";
  treeMenuRef.value?.open(e.clientX, e.clientY);
}

/**
 * 数据源根节点右键：整条连接的动作（查看数据库文档 / 刷新 / 新建库表等），
 * 不走「侧栏空白」分支 —— 空白分支是新库/新表/新查询这类零上下文动作，
 * 而根节点右键天然带着「当前数据源」这个上下文。
 */
function onRootContextMenu(e: MouseEvent) {
  e.stopPropagation();
  contextMenu.tableName = "";
  contextMenu.database = "";
  contextMenu.tabId = "";
  contextMenu.isView = false;
  contextMenu.root = true;
  treeMenuRef.value?.open(e.clientX, e.clientY);
}

function onSidebarContextMenu(e: MouseEvent) {
  // 加载动画没有右键语义：业务菜单和浏览器菜单（粘贴/全选/onload）都不该弹出来
  if (isDbmLoadingTarget(e.target as EventTarget | null)) return;
  contextMenu.tableName = "";
  contextMenu.database = "";
  contextMenu.tabId = "";
  contextMenu.isView = false;
  contextMenu.root = false;
  treeMenuRef.value?.open(e.clientX, e.clientY);
}

/**
 * 内容区空白处右键。
 *
 * <p>浏览器默认菜单只会在没人接管的区域弹出来，所以这里要在 `.dbm-content`
 * 这一层统一接管、{@code preventDefault()}，空白处弹自己的菜单 —— 但**不能**
 * 抢那些自己就有右键语义的地方，否则一次右键会叠两套菜单：</p>
 *
 * <ul>
 *   <li>网格里的单元格 / 表头：ReTable 的单元格菜单 / 表头菜单走 vxe 事件；</li>
 *   <li>设计器 / 查询结果 / ER 画布 / 用户管理：各自的右键菜单；</li>
 *   <li>页签条：{@code .dbm-tabs} 自己 {@code .prevent}，页签关闭菜单也在那里；</li>
 *   <li>输入框 / 文本域：右键的「粘贴、全选」是浏览器能力，必须留给原生菜单。</li>
 *   <li>加载中（加载动画、占位、遮罩）：没有右键语义，熄掉业务菜单与浏览器菜单。</li>
 * </ul>
 *
 * <p>网格里只排除「真的落在 td / th 上」的右键，而不是整块 {@code .vxe-table}：
 * 末行以下的灰底、空数据占位区都没有单元格，那里再弹原生菜单就是同一个问题。</p>
 *
 * @param e 右键事件
 */
function onContentBlankContextMenu(e: MouseEvent) {
  const target = e.target as HTMLElement | null;
  if (!target) return;
  // 加载动画没有右键语义：分类菜单（粘贴/全选）和业务菜单都不要，直接忽略
  if (isDbmLoadingTarget(target)) {
    e.preventDefault();
    return;
  }
  // 输入类控件：粘贴 / 全选是原生菜单才有的能力，不能拦
  if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
  // 网格里的单元格 / 表头：ReTable 自己接了 vxe 的 cell-menu / header-contextmenu。
  // 只排除「真的落在 td/th 上」的情况 —— 表格内部的留白（末行以下的灰底、
  // 空数据时的占位区）没有单元格，不应该继续弹原生菜单。
  if (target.closest('.vxe-table') && target.closest('td, th')) return;
  if (
    target.closest(
      ".dbm-tabs, .dbm-design-view, .dbm-query-view, .dbm-er-workspace, .dbm-object-view, .dbm-users-view",
    )
  ) {
    return;
  }
  e.preventDefault();
  contextMenu.tableName = "";
  contextMenu.database = "";
  contextMenu.tabId = "";
  contextMenu.isView = false;
  contextMenu.root = false;
  treeMenuRef.value?.open(e.clientX, e.clientY);
}


/**
 * 页签右键（第九批 item 7：顶部页签支持右键关闭）
 * @param e 右键事件
 * @param tabId 目标页签 ID
 */
function onTabContextMenu(e: MouseEvent, tabId: string) {
  e.stopPropagation();
  contextMenu.tableName = "";
  contextMenu.database = "";
  contextMenu.tabId = tabId;
  contextMenu.isView = false;
  contextMenu.root = false;
  treeMenuRef.value?.open(e.clientX, e.clientY);
}

/**
 * 关闭除指定页签外的全部页签，并把激活页签切到留下的那一个。
 * @param tabId 要保留的页签 ID
 */
async function closeOtherTabs(tabId: string): Promise<void> {
  if (!tabs.value.some(tab => tab.id === tabId)) return;
  const closingIds = tabs.value.filter(tab => tab.id !== tabId).map(tab => tab.id);
  const closingIdSet = new Set(closingIds);
  if (!await guardObjectDefinitions(closingIds, "关闭其他页签前，请先处理未保存的定义。")) return;
  if (dbmDisposed || !tabs.value.some(tab => tab.id === tabId)) return;
  tabs.value = tabs.value.filter(tab => !closingIdSet.has(tab.id));
  // 仅清理确认前快照中的页签；等待期间新开的页签保留。
  for (const id of closingIds) {
    tabDataCache.delete(id);
    const query = queryStates.get(id);
    if (query) query.requestId++;
    queryStates.delete(id);
    const definition = objectDefinitionStates.get(id);
    if (definition) definition.requestId++;
    objectDefinitionStates.delete(id);
  }
  if (activeTab.value !== tabId) await selectTab(tabId);
}

/** 关闭全部页签（与逐个点 × 的终态一致：内容区回到空态） */
async function closeAllTabs(): Promise<void> {
  const closingIds = tabs.value.map(tab => tab.id);
  const closingIdSet = new Set(closingIds);
  if (!await guardObjectDefinitions(closingIds, "关闭全部页签前，请先处理未保存的定义。")) return;
  if (dbmDisposed) return;
  tabs.value = tabs.value.filter(tab => !closingIdSet.has(tab.id));
  for (const id of closingIds) {
    tabDataCache.delete(id);
    const query = queryStates.get(id);
    if (query) query.requestId++;
    queryStates.delete(id);
    const definition = objectDefinitionStates.get(id);
    if (definition) definition.requestId++;
    objectDefinitionStates.delete(id);
  }
  if (!tabs.value.some(tab => tab.id === activeTab.value)) {
    const next = tabs.value[0];
    if (next) await selectTab(next.id);
    else activeTab.value = "";
  }
}

/**
 * 表头右键菜单。
 *
 * <p>vxe 的右键只覆盖**单元格**：ReTable 的 contextMenu 走 vxe 的 cell-menu 事件，
 * 表头没有任何人接管，右键表头弹的是浏览器默认菜单 —— 和树菜单那套 koi 皮完全两样。</p>
 *
 * <p>这里补一套同皮的表头菜单，并把「表头显示 / 行显示」两组开关放在这里：
 * 顶栏那排胶囊已经移除，这两个开关只剩右键菜单一个入口（同一个状态源，
 * 不是两份实现）。表头一组是「注释 / 类型」两个独立开关，可同时开。</p>
 */
const headerMenu = reactive({
  /** 右键落在哪一列（列 prop）：设置列宽 / 只调整这一列时要用 */
  columnProp: "",
  /** 该列的显示名（菜单里做提示用，避免用户分不清「适应内容」针对谁） */
  columnLabel: "",
});

/** 关表头菜单 */
function closeHeaderMenu(): void {
  headerMenuRef.value?.close();
}

/**
 * 表头右键：接 ReTable 的 {@code header-contextmenu}。
 *
 * <p>用组件事件而不是原生 contextmenu：载荷里带「右键的是哪一列」，
 * 「设置列宽…」「调整列宽以适应内容」都靠它定位目标列；而且 element / vxe
 * 两套引擎都会走到这里，不像原生监听只认 vxe 的 `.vxe-table--header`。</p>
 *
 * <p>ReTable 刻意不替宿主 preventDefault（它不知道宿主想不想弹菜单），
 * 所以浏览器默认菜单要在这里拦。</p>
 *
 * @param payload ReTable 抛上来的列信息 + 原生事件
 */
function onGridHeaderContextMenu(payload: {
  columnProp?: string;
  columnLabel?: string;
  event?: PointerEvent;
}): void {
  const event = payload?.event;
  if (!event) return;
  event.preventDefault();
  headerMenu.columnProp = payload.columnProp ?? "";
  headerMenu.columnLabel = payload.columnLabel ?? "";
  headerMenuRef.value?.open(event.clientX, event.clientY);
}

/**
 * 表头菜单项。
 *
 * <p>勾选态读同一份 {@link sortState} / 表头显示开关，不另存状态：菜单只是这些
 * 状态的另一个入口，点完立刻在网格上可见。</p>
 */
const headerMenuItems = computed<ReContextMenuItem[]>(() => [
  {
    label: "显示或隐藏列…",
    icon: "Operation",
    command: "header:column-view",
  },
  {
    label: "冻结列…",
    icon: "Paperclip",
    hint: "固定在左侧",
    command: "header:column-view",
  },
  { separator: true },
  { group: `排序 · ${headerMenu.columnLabel || "当前列"}` },
  {
    label: "升序",
    checked: isSortActive("ASC"),
    command: "header:sort-asc",
  },
  {
    label: "降序",
    checked: isSortActive("DESC"),
    command: "header:sort-desc",
  },
  { note: "再点一次当前方向即取消排序" },
  { separator: true },
  {
    label: "设置列宽…",
    icon: "Setting",
    command: "header:column-width",
  },
  {
    label: "调整列宽以适应内容",
    icon: "FullScreen",
    hint: headerMenu.columnLabel || "",
    command: "header:autofit-column",
  },
  {
    label: "调整所有列的适合大小",
    icon: "Rank",
    command: "header:autofit-all",
  },
  { separator: true },
  { group: "表头显示" },
  {
    label: "注释",
    checked: showHeaderComments.value,
    hint: "字段名下方一行",
    command: "header:toggle-comments",
  },
  {
    label: "类型",
    checked: showHeaderTypes.value,
    hint: "可与注释同时开",
    command: "header:toggle-types",
  },
  { separator: true },
  { group: "行显示" },
  {
    label: "注释",
    checked: showRowComments.value,
    hint: "数值下方一行",
    command: "header:toggle-row-comments",
  },
]);

/** 表头菜单命令分发（{@code select} 只带 command，列信息在 {@link headerMenu} 里） */
function onHeaderMenuSelect(command: string): void {
  switch (command) {
    case "header:column-view":
      openColumnViewFromHeaderMenu();
      break;
    case "header:sort-asc":
      sortFromHeaderMenu("ASC");
      break;
    case "header:sort-desc":
      sortFromHeaderMenu("DESC");
      break;
    case "header:column-width":
      openColumnWidthFromHeaderMenu();
      break;
    case "header:autofit-column":
      autoFitFromHeaderMenu("column");
      break;
    case "header:autofit-all":
      autoFitFromHeaderMenu("all");
      break;
    case "header:toggle-comments":
      toggleHeaderComments();
      break;
    case "header:toggle-types":
      toggleHeaderTypes();
      break;
    case "header:toggle-row-comments":
      toggleRowComments();
      break;
    default:
      break;
  }
}

/** 表头菜单里切「表头注释」（与「表头类型」互不影响，可同时开） */
function toggleHeaderComments(): void {
  showHeaderComments.value = !showHeaderComments.value;
  closeHeaderMenu();
}

/** 表头菜单里切「表头类型」（与「表头注释」互不影响，可同时开） */
function toggleHeaderTypes(): void {
  showHeaderTypes.value = !showHeaderTypes.value;
  closeHeaderMenu();
}

/**
 * 菜单里的勾选态：当前右键的这一列是否正按该方向排序。
 *
 * <p>勾选必须读**同一份** {@link sortState}，而不是菜单自己的变量 ——
 * 否则点表头排序后打开菜单看不到勾，用户会以为没排上。</p>
 *
 * @param order 方向
 */
function isSortActive(order: "ASC" | "DESC"): boolean {
  return sortState.prop === headerMenu.columnProp && sortState.order === order;
}

/**
 * 表头菜单排序。
 *
 * <p>与表头点击共用 {@link applySortState}：同方向再点一次 = 取消排序
 * （这是右键菜单才有的语义 —— 表头点击是 vxe 的三态循环，走到第三态才取消）。</p>
 *
 * @param order 方向
 */
function sortFromHeaderMenu(order: "ASC" | "DESC"): void {
  const col = headerMenu.columnProp;
  if (!col) return;
  const same = isSortActive(order);
  closeHeaderMenu();
  if (same) {
    applySortState(col, "");
    message.info("已取消排序");
    return;
  }
  applySortState(col, order);
}

/** 表头菜单里切行注释（数据恒显示，这个开关只管注释补充行） */
function toggleRowComments(): void {
  showRowComments.value = !showRowComments.value;
  closeHeaderMenu();
}

/** 表头菜单里打开「列显示设置」（显示或隐藏列 / 冻结列都落在那个弹窗里） */
function openColumnViewFromHeaderMenu(): void {
  closeHeaderMenu();
  openColumnViewDialog();
}

// ==================== 列宽（设置列宽… / 调整列宽以适应内容） ====================



/** 数据网格实例（只用到列宽那几个方法） */
const dataGridRef = ref<DataGridWidthApi | null>(null);

/**
 * 查询结果网格实例。
 *
 * <p>与 {@link dataGridRef} 独立：两个表格的列宽状态不该互相干扰，
 * 表视图的「重置列宽 / 设置列宽」全部走 dataGridRef，查询结果只在这
 * 里用 autoFit。</p>
 */
const queryGridRef = ref<DataGridWidthApi | null>(null);

/**
 * 查询结果表存储键。
 *
 * <p>查询结果列随 SQL 动态变化，如果让它回落到路由 path 命名空间，
 * 会与设计视图的索引 / 外键表共享同一份列宽缓存 —— 用户在查询结果
 * 里拖的宽度会串到索引表上。这里按数据源独立一份命名空间。</p>
 */
const queryGridId = computed(() =>
  currentDatasourceId.value ? `dbm-query:${currentDatasourceId.value}` : "dbm-query",
);

/**
 * 查询结果落盘后自动适配列宽。
 *
 * <p>查询列是每次 SQL 动态生成的，默认宽度只靠列定义兜底，长文本列
 * 常常放不下。只在列数 ≤ 50 时适配：量字 + 整表重排会抢主线程，
 * 百列大结果集场景不做（与表视图「重置列宽」按钮的 autoFit 走的是
 * 同一个 re-table 能力，这里只是自动触发）。</p>
 *
 * <p>结果要等 v-if 把表格渲染出来 ref 才有实例，故包一层 nextTick。</p>
 */
function fitQueryResultColumns(): void {
  const cols = queryResult.columns ?? [];
  if (cols.length === 0 || cols.length > 50) return;
  void nextTick(() => {
    queryGridRef.value?.autoFitColumns();
  });
}

/**
 * 重量表头高度。
 *
 * <p>vxe 只在数据 / 列变化与容器 resize 时量 thead 高度，**不会**因为表头插槽
 * 多出一行就重量。表头从「字段名」变成「字段名 + 注释 + 类型」时（开关切换、
 * 注释/类型数据异步到达），不重量就会把多出来的行裁掉 —— 看上去就是
 * 注释只露半个字、类型整行消失。</p>
 */
function refreshHeaderHeight(): void {
  dataGridRef.value?.recalculate();
}

/** 「设置列宽」弹窗是否打开 */
const colWidthDialogVisible = ref(false);

/** 弹窗草稿：每列的显示名 + 宽度输入值 */
const colWidthDraft = ref<{ prop: string; label: string; width: number | undefined }[]>([]);

/** 表头菜单里打开「设置列宽」 */
function openColumnWidthFromHeaderMenu(): void {
  closeHeaderMenu();
  openColWidthDialog();
}

/**
 * 打开「设置列宽」弹窗。
 *
 * <p>只列**当前可见**的列：隐藏列看不见，给它设宽度没有任何可见效果，
 * 放进来只会让人以为设错了。宽度回填 ReTable 的当前生效值。</p>
 */
function openColWidthDialog(): void {
  if (!activeTabObj.value?.tableName) {
    message.info("先打开一张表");
    return;
  }
  const current = dataGridRef.value?.getColumnWidths() ?? {};
  const hidden = hiddenColumns.value;
  colWidthDraft.value = tableData.columns
    .filter(col => !hidden.has(col))
    .map(col => ({
      prop: col,
      label: headerLabel(col),
      // 列定义不再写死 width，回填时按 minWidth（vxe 无显式宽度时正是按它排版）
      width: current[col] ?? tableColumns.value.find(c => c.prop === col)?.minWidth ?? COL_WIDTH_MIN,
    }));
  colWidthDialogVisible.value = true;
}

/**
 * 「按内容填一遍」：把自适应结果填进草稿，**不直接应用**。
 *
 * <p>先填后应用是刻意的：自适应是猜的，猜完让人看一眼再决定，
 * 比点一下就直接改掉全部列宽更符合「设置列宽」这个弹窗的语义。</p>
 */
function fillColWidthDraftByContent(): void {
  const fitted = dataGridRef.value?.autoFitColumns() ?? {};
  colWidthDraft.value = colWidthDraft.value.map(c => ({
    ...c,
    width: fitted[c.prop] ?? c.width,
  }));
}

/** 应用列宽 */
function applyColWidthSettings(): void {
  const widths: Record<string, number> = {};
  for (const c of colWidthDraft.value) {
    if (typeof c.width === "number" && Number.isFinite(c.width)) {
      widths[c.prop] = c.width;
    }
  }
  dataGridRef.value?.setColumnWidths(widths);
  colWidthDialogVisible.value = false;
}

/** 恢复默认列宽（清掉落盘的宽度，回到列定义） */
function resetColWidthSettings(): void {
  dataGridRef.value?.resetColumnWidths();
  colWidthDialogVisible.value = false;
}

/**
 * 表头菜单里调整列宽。
 *
 * @param scope {@code column} 只调右键那一列；{@code all} 全部可见列
 */
function autoFitFromHeaderMenu(scope: "column" | "all"): void {
  const targetProp = headerMenu.columnProp;
  const targetLabel = headerMenu.columnLabel;
  closeHeaderMenu();
  const api = dataGridRef.value;
  if (!api) return;
  // 右键落在「表头空白区 / 占位列」时拿不到列 prop：退回全部列，
  // 否则「调整列宽以适应内容」会静默什么都不做，看起来像坏了
  const onlyColumn = scope === "column" && Boolean(targetProp);
  const widths = api.autoFitColumns(onlyColumn ? [targetProp] : undefined);
  const count = Object.keys(widths).length;
  if (count === 0) {
    message.warning("没有可调整的列");
    return;
  }
  message.success(
    onlyColumn
      ? `已按内容调整「${targetLabel || targetProp}」的宽度`
      : `已按内容调整 ${count} 列宽度`,
  );
}

// ==================== 右键菜单项（ReContextMenu） ====================






/**
 * 当前右键上下文对应的菜单项。
 *
 * <p>判定顺序必须是 表 → 库 → 根 → 页签 → 空白：表节点同时带库名，
 * 先判库会把表菜单变成库菜单。</p>
 */
const treeMenuItems = computed<ReContextMenuItem[]>(() => {
  if (contextMenu.tableName) {
    return buildTableMenuItems(contextMenu.tableName, contextMenu.database, contextMenu.isView, isCurrentFileTable.value);
  }
  if (contextMenu.database) return buildDatabaseMenuItems(contextMenu.database, tableClipboard.value, isCurrentFileTable.value);
  if (contextMenu.root) return buildRootMenuItems(isCurrentFileTable.value);
  if (contextMenu.tabId) return buildTabMenuItems();
  return buildBlankMenuItems(isCurrentFileTable.value);
});

/**
 * 树 / 页签 / 空白菜单命令分发。
 *
 * <p>组件只回 command 字符串，表名库名等参数由 host 侧的 {@link contextMenu} 携带 ——
 * 菜单关闭不会清空上下文，所以这里读到的就是「刚才右键的那个对象」。</p>
 *
 * @param command 菜单项命令
 */
function onTreeMenuSelect(command: string): void {
  const tableName = contextMenu.tableName;
  const database = contextMenu.database;
  const tabId = contextMenu.tabId;
  switch (command) {
    // ---- 表 / 视图 ----
    case "table:open":
      if (tableName) void openTableData(tableName, database);
      break;
    case "table:design":
      if (tableName) void openTableDesign(tableName, database);
      break;
    case "table:query":
      if (tableName) {
        openQueryWithSql(`SELECT * FROM \`${tableName}\` LIMIT 100`, database);
      }
      break;
    case "table:ddl":
      if (tableName) void showTableDdl(tableName, database);
      break;
    case "table:rename":
      if (tableName) void renameTable(tableName, database);
      break;
    case "copy:structure":
      if (tableName) copyTableToClipboard(tableName, database, false);
      break;
    case "copy:data":
      if (tableName) copyTableToClipboard(tableName, database, true);
      break;
    case "table:copy-name":
      if (tableName) void copyText(tableName);
      break;
    case "table:import":
      if (tableName) openImportDataFor(tableName, database);
      break;
    case "table:export":
      if (tableName) openExportDialog(tableName, database);
      break;
    case "table:refresh":
      refreshTableInTree(database);
      break;
    case "table:truncate":
      if (tableName) void confirmTruncate(tableName, database);
      break;
    case "table:drop":
      if (tableName) void deleteTable(tableName, database);
      break;
    case "table:drop-view":
      if (tableName) void deleteView(tableName, database);
      break;
    // ---- 库 ----
    case "db:create-table":
      openCreateTable(database);
      break;
    case "db:paste":
      pasteTableInto(database);
      break;
    case "db:import":
      openImportDataForDb(database);
      break;
    case "db:query":
      openQueryWithSql("", database);
      break;
    case "db:doc":
      void openDocumentPreview(database);
      break;
    case "db:er":
      openErExportDialog(database);
      break;
    case "db:sync":
      openStructureSync(database);
      break;
    case "db:doc-export":
      void openDocumentExport(database);
      break;
    case "db:add-user":
      openCreateUser(database);
      break;
    case "db:users":
      openUsersTab();
      break;
    case "db:copy-name":
      if (database) void copyText(database);
      break;
    case "db:refresh":
      if (database) void loadTables(database);
      break;
    case "db:drop":
      if (database) void deleteDatabase(database);
      break;
    // ---- 数据源根节点 ----
    case "root:doc":
      void openDatasourceDocument();
      break;
    case "root:create-db":
      openCreateDatabase();
      break;
    case "root:create-table":
      openCreateTable();
      break;
    case "root:query":
      openNewQuery();
      break;
    case "root:import":
      openImportDataFromToolbar();
      break;
    case "root:export":
      openExportDataFromToolbar();
      break;
    case "root:refresh":
      refreshTree();
      break;
    // ---- 页签 ----
    case "tab:close":
      if (tabId) closeTab(tabId);
      break;
    case "tab:close-others":
      if (tabId) closeOtherTabs(tabId);
      break;
    case "tab:close-all":
      closeAllTabs();
      break;
    // ---- 空白 ----
    case "blank:create-db":
      openCreateDatabase();
      break;
    case "blank:create-table":
      openCreateTable();
      break;
    case "blank:query":
      openNewQuery();
      break;
    case "blank:import":
      openImportDataFromToolbar();
      break;
    case "blank:export":
      openExportDataFromToolbar();
      break;
    case "blank:refresh":
      refreshTree();
      break;
    default:
      break;
  }
}

/** 打开新建表弹窗：只定目标库，表单与建表都在共享组件里 */
function openCreateTable(database?: string) {
  newTableDatabase.value = database || activeDatabase.value;
  if (!newTableDatabase.value) {
    message.warning("请先在左侧选择一个数据库");
    return;
  }
  createTableVisible.value = true;
}

/**
 * 删除视图。
 *
 * <p>与 {@link deleteTable} 分开：视图必须走 `DROP VIEW`，拿 `DROP TABLE` 去删
 * 会被内核拒绝成 `'x' is a view`（这正是原先视图删不掉的根因）。</p>
 *
 * @param viewName 视图名
 * @param database 库名
 */
async function deleteView(viewName: string, database?: string) {
  const db = database || contextMenu.database || activeDatabase.value;
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  try {
    await message.confirm(`确定要删除视图 ${db ? db + "." : ""}${viewName} 吗？此操作不可恢复！`, "删除确认");
  } catch {
    return;
  }
  if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
  try {
    await dropDbView(viewName, datasourceId, db);
    if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
    message.success(`视图 ${viewName} 已删除`);
    // 视图没了：它的列元数据与数据快照都不该再被命中
    invalidateTableMeta(db, viewName);
    if (db) {
      await loadTables(db);
    } else {
      await refreshTree();
    }
    if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
    tabs.value = tabs.value.filter(t => !(t.tableName === viewName && (t.database || "") === (db || "")));
    if (!tabs.value.some(t => t.id === activeTab.value)) {
      activeTab.value = tabs.value[0]?.id || "";
    }
  } catch (e) {
    if (datasourceRequestIsCurrent(datasourceId, generation)) {
      message.error(`删除视图失败: ${String((e as Error)?.message ?? e)}`);
    }
  }
}

async function deleteTable(tableName: string, database?: string) {
  const db = database || contextMenu.database || activeDatabase.value;
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  try {
    await message.confirm(`确定要删除表 ${db ? db + "." : ""}${tableName} 吗？此操作不可恢复！`, "删除确认");
  } catch {
    return;
  }
  if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
  try {
    await dropDbTable(tableName, datasourceId, db);
    if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
    message.success(`表 ${tableName} 已删除`);
    // 表没了：列元数据与数据快照一起作废（同名表被重建时不能拿旧结构顶上）
    invalidateTableMeta(db, tableName);
    if (db) {
      await loadTables(db);
    } else {
      await refreshTree();
    }
    if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
    tabs.value = tabs.value.filter(t => !(t.tableName === tableName && (t.database || "") === (db || "")));
    if (!tabs.value.some(t => t.id === activeTab.value)) {
      activeTab.value = tabs.value[0]?.id || "";
    }
  } catch (e) {
    if (datasourceRequestIsCurrent(datasourceId, generation)) {
      message.error(`删除表失败: ${String((e as Error)?.message ?? e)}`);
    }
  }
}

/**
 * 删除数据库：连带清掉该库的缓存表列表与页签
 * @param database 库名
 */
async function deleteDatabase(database: string) {
  const datasourceId = currentDatasourceId.value;
  const generation = datasourceGeneration;
  const objectTabs = tabs.value
    .filter(tab => tab.type === "object" && tab.database === database)
    .map(tab => tab.id);
  if (!await guardObjectDefinitions(objectTabs, `删除数据库 ${database} 前，请先处理未保存的定义。`)) return;
  if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
  try {
    await message.confirm(`确定要删除数据库 ${database} 吗？该库下的所有表都会被删除，此操作不可恢复！`, "删除确认");
  } catch {
    return;
  }
  if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
  try {
    await dropDbDatabase(database, datasourceId);
    if (!datasourceRequestIsCurrent(datasourceId, generation)) return;
    message.success(`数据库 ${database} 已删除`);
    // 整个库没了：该库下所有表的列元数据与数据快照一并作废
    invalidateTableMeta(database);
    delete tablesByDb[database];
    delete objectsByDb[database];
    delete objectCounts[database];
    delete objectErrors[database];
    for (const key of expandedObjects.value) {
      if (key.startsWith(`obj:${database}:`)) expandedObjects.value.delete(key);
    }
    expandedNodes.value.delete(`db:${database}`);
    for (const key of expandedTables.value) {
      if (key.startsWith(`${database}.`)) expandedTables.value.delete(key);
    }
    const removedTabs = tabs.value.filter(t => (t.database || "") === database);
    tabs.value = tabs.value.filter(t => (t.database || "") !== database);
    for (const tab of removedTabs) {
      const query = queryStates.get(tab.id);
      if (query) query.requestId++;
      queryStates.delete(tab.id);
      const object = objectDefinitionStates.get(tab.id);
      if (object) object.requestId++;
      objectDefinitionStates.delete(tab.id);
      tabDataCache.delete(tab.id);
    }
    if (!tabs.value.some(t => t.id === activeTab.value)) {
      activeTab.value = tabs.value[0]?.id || "";
    }
    if (activeDatabase.value === database) {
      activeDatabase.value = "";
      activeTable.value = "";
    }
    await loadTree();
  } catch (e) {
    if (datasourceRequestIsCurrent(datasourceId, generation)) {
      message.error(`删除数据库失败: ${String((e as Error)?.message ?? e)}`);
    }
  }
}

// ==================== Navicat 风格辅助动作 ====================
/** 总数开关：切换后按新模式重载当前表 */
watch(showTotal, value => {
  // 统一写进 dbViewPref（带版本号与逐字段校验），
  // 不再单独用裸 key —— 裸 key 没有版本，结构一变就是静默读出垃圾。
  saveViewPref({ showTotal: value });
  const tab = activeTabObj.value;
  if (tab?.type === "table") {
    tableData.page = 1;
    void loadTableData(tab, 1);
  }
});

/**
 * 视图偏好落盘（F5）。
 *
 * <p>表头/行显示开关、页大小、ER 图设置都是「刷新后应该还在」的东西。
 * 用一个 watcher 统一落，而不是在每个 setter 里各写一遍 ——
 * 各写一遍的必然结果是漏掉某个（早先 `dbm-show-total` 就是单独写的）。</p>
 *
 * <p>顺手重量一次表头高度：注释 / 类型补充行会让表头从 1 行变 2~3 行，
 * 而 vxe 只在数据 / 列变化与容器 resize 时量 thead 高度，不重量就会把
 * 多出来的那行裁掉（表头看着只有注释、类型被切掉半截）。</p>
 */
watch(
  [showHeaderComments, showHeaderTypes, showRowComments, erLayout, erShowLabels, erTableFilter],
  () => {
    saveViewPref({
      showHeaderComments: showHeaderComments.value,
      showHeaderTypes: showHeaderTypes.value,
      showRowComments: showRowComments.value,
      erLayout: erLayout.value,
      erShowLabels: erShowLabels.value,
      erTableFilter: erTableFilter.value,
    });
    void nextTick(refreshHeaderHeight);
  },
  { deep: true },
);

/**
 * 左侧树显隐：落盘并重量表格。
 *
 * <p>树一收起，表格容器宽度立刻变大，但 vxe 只在「数据 / 列变化 + 容器 resize」
 * 时重量列宽与表头高度；这里的宽度变化来自同一层 flex 重排，不一定会被它观察到。
 * 不主动 {@code recalculate()} 的话，表头补充行（注释 / 类型）会按旧宽度算高度，
 * 收起树后可能被裁掉半截。</p>
 */
watch(showSidebar, value => {
  saveViewPref({ showSidebar: value });
  void nextTick(refreshHeaderHeight);
});

/** 每页行数变化：落盘并回到第一页（否则第 N 页可能超出新页大小的范围） */
watch(() => tableData.pageSize, value => {
  saveViewPref({ pageSize: value });
});

/**
 * 筛选条件变化的**兜底**落盘。
 *
 * <p>不靠「记得在每个改动点调用 persistTablePref()」——
 * F5 第一版就是这么写的，结果漏了高级筛选弹窗那条路径
 * （它不走 {@code applyFilter}），表现为「WHERE 能记住、高级筛选记不住」。
 * 两条路径、两个入口，靠人记必然漏。watch 挂在数据上就没有漏的可能。</p>
 *
 * <p>{@code restoreTablePref} 恢复时会触发它，那正是我们要的
 * （恢复后的条件同样该落盘，保证下次刷新还在）。</p>
 */
watch(
  [filterWhere, activeFilters],
  () => {
    // 切表时 restoreTablePref 会先把旧条件清空再填新条件，
    // 中间这一帧不应该把「上一张表的偏好」写进「这张表的键」。
    // 用 tabPrefRestoring 挡住这一帧。
    if (tabPrefRestoring) return;
    persistTablePref();
  },
  { deep: true },
);

/**
 * 恢复默认设置：视图偏好 + 各表筛选条件 + 列显示偏好全清。
 *
 * <p>必须有这个出口：偏好存在浏览器里，用户能改就一定能清。
 * 只让用户去清浏览器数据的话，一旦偏好写坏了（别的代码写坏、手改、
 * 旧版本结构变更）就**没有任何界面上的恢复路径**。</p>
 */
async function resetViewSettings(): Promise<void> {
  try {
    await message.confirm(
      "将清空本机保存的视图偏好（表头/行模式、左侧树、每页行数、ER 图设置）与所有表的筛选条件。列显示偏好也会一并恢复默认。继续？",
      "恢复默认设置",
      "恢复默认",
      "取消",
      "warning",
    );
  } catch {
    return;
  }
  resetAllPrefs();
  columnPrefs.value = {};
  // 列宽不在 columnPrefs 里 —— 它由 ReTable 自己按「库.表」存档，
  // 所以「恢复默认」必须显式清一次，否则宽度是唯一清不掉的偏好
  dataGridRef.value?.resetColumnWidths();
  showHeaderComments.value = false;
  showHeaderTypes.value = false;
  showRowComments.value = false;
  showSidebar.value = true;
  showTotal.value = true;
  tableData.pageSize = 50;
  erLayout.value = "dagre";
  erShowLabels.value = true;
  erTableFilter.value = "";
  filterWhere.value = "";
  activeFilters.value = [];
  const tab = activeTabObj.value;
  if (tab?.type === "table") {
    tableData.page = 1;
    void loadTableData(tab, 1);
  } else if (tab?.type === "er") {
    void loadErDiagram();
  }
  message.success("已恢复默认设置");
}

/** SQL 编辑器补全字段缓存（库.表 → 字段名） */
const sqlColumnCache = new Map<string, string[]>();

/**
 * SQL 编辑器补全：解析指定表字段（带缓存）
 * @param table 表名
 */
async function resolveColumnsForTable(table: string): Promise<string[]> {
  const key = (activeDatabase.value + "." + table).toLowerCase();
  const cached = sqlColumnCache.get(key);
  if (cached) return cached;
  try {
    // 补全只是「列名」用途：共享同一份列元数据缓存，刚浏览过的表不再打一次 /columns
    const cols = await loadTableColumnsCached(activeDatabase.value, table);
    const names = cols.map(c => c.name);
    sqlColumnCache.set(key, names);
    return names;
  } catch {
    return [];
  }
}

/** 建表语句弹窗 */
const ddlVisible = ref(false);
const ddlText = ref("");


/**
 * 复制文本到剪贴板。
 *
 * <p><b>必须有 execCommand 兜底</b>：{@code navigator.clipboard} 只在**安全上下文**
 * （HTTPS 或 localhost）存在。本控制台在生产里是通过局域网 IP 的**明文 HTTP**
 * 访问的（如 {@code http://172.16.9.194:8848}），此时 {@code navigator.clipboard}
 * 是 {@code undefined}，直接调用会抛 TypeError —— 表现为「复制表名 / 复制库名 /
 * 复制建表语句」永远提示「复制失败」，而浏览器控制台里什么异常都看不到。</p>
 *
 * @param text 文本
 */
async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      message.success("已复制");
      return;
    } catch {
      // 权限被拒或非安全上下文：走下面的兜底
    }
  }
  if (legacyCopy(text)) {
    message.success("已复制");
    return;
  }
  message.warning("复制失败，请手动选中文本复制");
}


/**
 * 以指定 SQL 打开新查询页签
 * @param sql      初始 SQL
 * @param database 目标库
 */
async function openQueryWithSql(sql: string, database?: string): Promise<void> {
  const id = "query-" + Date.now();
  if (!await guardObjectDefinitionBeforeSwitch(id, "切换页签前，请先处理未保存的定义。")) return;
  const tab: Tab = {
    id,
    type: "query",
    title: "查询 " + (tabs.value.filter(t => t.type === "query").length + 1),
    sql,
    database: database || activeDatabase.value,
  };
  tabs.value.push(tab);
  activeTab.value = id;
}

/**
 * 重命名表（ALTER TABLE ... RENAME TO）
 * @param tableName 表名
 * @param database  所属库
 */
async function renameTable(tableName: string, database?: string): Promise<void> {
  const db = database || activeDatabase.value;
  let input = "";
  try {
    input = await ElMessageBox.prompt(`将表 ${tableName} 重命名为：`, "重命名表", {
      inputValue: tableName,
      confirmButtonText: "确定",
      cancelButtonText: "取消",
    });
  } catch {
    return;
  }
  const name = promptValue(input);
  if (!name || name === tableName) return;
  try {
    await renameDbTable(tableName, name, currentDatasourceId.value, db);
    message.success(`表已重命名为 ${name}`);
    // 旧名作废；新名也清一次 —— 万一之前存在同名表（重命名前已删）的陈旧缓存
    invalidateTableMeta(db, tableName);
    invalidateTableMeta(db, name);
    tabs.value = tabs.value.filter(t => !(t.tableName === tableName && (t.database || "") === (db || "")));
    if (!tabs.value.some(t => t.id === activeTab.value)) {
      activeTab.value = tabs.value[0]?.id || "";
    }
    await loadTables(db);
  } catch (e) {
    message.error(`重命名失败: ${String((e as Error)?.message ?? e)}`);
  }
}

// ==================== 跨库复制表（剪贴板 + 进度弹窗 + 全局进度流） ====================


/** 当前剪贴板里的表（空 = 还没复制过） */
const tableClipboard = ref<DbTableClipboard | null>(null);

/** 后端推来的最新快照（字段与 ProgressSnapshot 对齐，前端不再翻译） */
const copySnapshot = ref<ProgressSnapshot | null>(null);
/** 浮层标题 / 副标题（首帧快照到达前先铺出来） */
const copyTitle = ref("复制表");
const copySubtitle = ref("");
/** 取消请求进行中（按钮 loading） */
const copyCancelling = ref(false);
/** 当前跟踪的任务 id：全局流里混着别人的任务，按它过滤 */
const copyTaskId = ref("");
/** 目标上下文：结束时要刷新目标库的表列表，成功后「定位」也用它 */
const copyTarget = ref<{ datasourceId: number; database: string; table: string } | null>(null);
/** 成功后自动收起的定时器（失败与取消不自动关，留给用户重试） */
let copyAutoClose: ReturnType<typeof setTimeout> | null = null;
/** 最近一次提交参数：失败重试直接复用，不用重走「复制 → 找目标库 → 粘贴」 */
const lastCopyRequest = ref<{
  /** 目标数据源 */
  targetDatasourceId: number;
  /** 目标库 */
  database: string;
  /** 剪贴板里的源表 */
  clip: DbTableClipboard;
  /** 目标表名 */
  targetTable: string;
  /** 是否覆盖同名表 */
  overwrite: boolean;
} | null>(null);
/** 本页的复制进度监听（连接由模块级桥持有，页面卸载只摘监听） */
let detachCopyListener: (() => void) | null = null;
/** 进度看护定时器（SSE 断流 / 后端重启时靠它对台账收敛状态） */
let copyWatchdog: ReturnType<typeof setInterval> | null = null;


/** 复制是否已结束（快照未到时不结束） */
const copyFinished = computed(() => {
  const snap = copySnapshot.value;
  return snap?.finished === true || (!!snap?.status && snap.status !== "RUNNING");
});

/** 复制是否成功 */
const copySucceeded = computed(() => copySnapshot.value?.status === "SUCCESS");

/** 是否还能取消：仍在跑 + 后端没声明不可取消 */
const copyCanCancel = computed(() => !copyFinished.value && copySnapshot.value?.cancellable !== false);


/**
 * 喂给 {@code ReProcessTask} 的任务数据（同一时刻只有一个复制任务）。
 *
 * <p>只做一次字段映射：终端区用后端的描述流水（{@code details}），
 * 首帧没有流水时退化成「步骤 + 状态」，避免开面板时是一块空黑框。</p>
 */
const copyProcessTasks = computed(() => {
  const snap = copySnapshot.value;
  if (!snap) {
    return [];
  }
  const steps = snap.steps ?? [];
  const logs = snap.details?.length
    ? [...snap.details]
    : steps.map(step => {
        const label = step.statusLabel || copyStepStateLabel(step.status);
        return `[${step.title}] ${label}${step.detail ? " · " + step.detail : ""}`;
      });
  const raw = snap.percentage;
  const percentage =
    typeof raw === "number" && !Number.isNaN(raw) ? Math.max(0, Math.min(100, Math.round(raw))) : 0;
  return [
    {
      taskId: snap.taskId || copyTaskId.value || "db-copy",
      title: copySubtitle.value || copyTitle.value,
      operation: "copy",
      phase: snap.status || "RUNNING",
      currentStep:
        snap.currentDescription || snap.currentTitle || (copyFinished.value ? "已结束" : "准备中"),
      progress: percentage,
      logs,
      finished: copyFinished.value,
      success: copySucceeded.value,
      message: snap.message || "",
    },
  ];
});

/**
 * 提交前先铺一帧「正在启动」：点击粘贴的那一刻右下角就该出现浮层，
 * 而不是等后端第一帧（几十到几百毫秒）到达才开始有反馈。
 */
function seedCopySnapshot(): void {
  copySnapshot.value = {
    status: "RUNNING",
    percentage: 0,
    finished: false,
    cancellable: false,
    currentTitle: copyTitle.value,
    currentDescription: "正在启动…",
    steps: copyStepDefs,
  };
}

/**
 * 把一张表放进页面剪贴板（右键二级「复制」与 Ctrl+C 都走这里）。
 *
 * @param tableName 源表名
 * @param database 源库名
 * @param withData 是否连同数据一起复制
 */
function copyTableToClipboard(tableName: string, database: string, withData: boolean): void {
  if (!tableName || !database) {
    message.warning("请先选择要复制的表");
    return;
  }
  tableClipboard.value = {
    sourceDatasourceId: currentDatasourceId.value,
    sourceDatasourceName: currentDatasourceName.value,
    database,
    table: tableName,
    withData,
  };
  const what = withData ? "表结构和数据" : "仅表结构";
  message.success(`${database}.${tableName}（${what}）已复制，在目标库按 Ctrl+V 或右键「粘贴表」`);
}

/**
 * 把剪贴板里的表粘贴到目标库。
 *
 * <p>目标表名：同库粘贴默认加 {@code _copy} 后缀（同名表直接拒绝），跨库粘贴沿用源表名。
 * 目标已有同名表时不静默 DROP —— 先确认再带 {@code overwrite=true} 重发，避免一次
 * 手滑把别人的表清掉。</p>
 *
 * @param database 目标库名
 */
async function pasteTableInto(database: string): Promise<void> {
  const clip = tableClipboard.value;
  if (!clip) {
    message.warning("剪贴板里还没有表，先在源表上按 Ctrl+C 或右键「复制」");
    return;
  }
  if (!database) {
    message.warning("请先选择目标库");
    return;
  }
  const targetDatasourceId = currentDatasourceId.value;
  // 同库粘贴沿用源表名会和源表撞名，默认加 _copy；跨库沿用源表名
  const sameDb = targetDatasourceId === clip.sourceDatasourceId && database === clip.database;
  const targetTable = sameDb ? `${clip.table}_copy` : clip.table;
  // 判重名要用目标库**此刻**的真实表清单：缓存可能是别的数据源的、也可能是一小时前的。
  // 拉取失败时退回缓存，但绝不把空数组写回缓存 —— 那会让左栏这个库显示成没有表，
  // 之后每次粘贴都以为「目标不存在」，一直撞后端的「已存在」校验
  let existing = tablesByDb[database] ?? [];
  try {
    existing = await fetchDbTables(targetDatasourceId, database);
    tablesByDb[database] = existing;
  } catch {
    // 拉不到就按缓存走：后端还有一道「目标表已存在」的兜底，下面 catch 里会再问一次
  }
  // 目标库里已经有这个名字：先问，再决定是否覆盖（不静默 DROP 别人的表）
  const exists = existing.some(t => (t.name || "").toLowerCase() === targetTable.toLowerCase());
  const overwrite = exists && (await confirmOverwrite(database, targetTable));
  if (exists && !overwrite) {
    return;
  }

  copyTaskId.value = "";
  copySnapshot.value = null;
  copyTitle.value = "复制表";
  copySubtitle.value = `${clip.database ? clip.database + "." : ""}${clip.table} → ${database}.${targetTable}`;
  copyCancelling.value = false;
  copyTarget.value = { datasourceId: targetDatasourceId, database, table: targetTable };
  lastCopyRequest.value = { targetDatasourceId, database, clip, targetTable, overwrite };
  seedCopySnapshot();
  try {
    await submitCopyTask(targetDatasourceId, database, clip, targetTable, overwrite);
  } catch (e) {
    const reason = String((e as Error)?.message ?? e);
    // 缓存清单过期（表是刚在别处建的）时后端会拒绝：这里补一次「确认覆盖 → 重发」，
    // 否则用户只能看到一句「已存在」，因为浮层里并没有覆盖勾选项
    if (!overwrite && reason.includes("已存在") && (await confirmOverwrite(database, targetTable))) {
      try {
        lastCopyRequest.value = { targetDatasourceId, database, clip, targetTable, overwrite: true };
        await submitCopyTask(targetDatasourceId, database, clip, targetTable, true);
        return;
      } catch (retryError) {
        showCopyStartFailure(String((retryError as Error)?.message ?? retryError));
        return;
      }
    }
    showCopyStartFailure(reason);
  }
}

/**
 * 启动阶段失败：浮层不关，就地铺一条 FAILED 快照。
 *
 * <p>以前这里是 {@code message.error} 之后把弹窗关掉 —— 原因只活 2 秒，用户想重试得
 * 从头再走「右键复制 → 找目标库 → 粘贴」。浮层里留下这条失败后，「重试」直接复用
 * {@link lastCopyRequest}，不用用户重填任何东西。</p>
 *
 * @param reason 后端或网络给出的失败原因
 */
function showCopyStartFailure(reason: string): void {
  copyCancelling.value = false;
  copySnapshot.value = {
    status: "FAILED",
    percentage: 0,
    finished: true,
    cancellable: false,
    currentTitle: "复制表",
    message: `启动复制失败：${reason}`,
  };
  // 失败不自动消失：浮层留在原地，用户点「重试」即可原样重发
}

/**
 * 重试最近一次提交。
 *
 * <p>按 {@code overwrite=true} 重发：失败最常见的原因就是「目标表已存在」，
 * 用户在浮层里点重试就是表态「接受覆盖」；不存在同名表时这个标志无副作用。</p>
 */
async function retryLastCopy(): Promise<void> {
  const req = lastCopyRequest.value;
  if (!req) {
    message.info("没有可重试的复制任务");
    return;
  }
  copyTaskId.value = "";
  copySnapshot.value = null;
  copyCancelling.value = false;
  copyTitle.value = "复制表（重试）";
  seedCopySnapshot();
  try {
    await submitCopyTask(req.targetDatasourceId, req.database, req.clip, req.targetTable, true);
  } catch (e) {
    showCopyStartFailure(String((e as Error)?.message ?? e));
  }
}

/**
 * 定位到目标表：展开目标库、刷新表清单、把该表设为当前选中项。
 *
 * <p>目标在另一个数据源上时不猜：直接说清楚要切数据源，避免在错误的连接上
 * 展开一个同名库。</p>
 */
async function locateCopyTarget(): Promise<void> {
  const target = copyTarget.value;
  if (!target) return;
  if (target.datasourceId !== currentDatasourceId.value) {
    message.info("目标表在另一个数据源上，切换到该数据源后再定位");
    return;
  }
  expandedNodes.value.add("db:" + target.database);
  await loadTables(target.database);
  // 复制完成后立即定位，必须同步准备字段大纲的数据源；树懒加载只会缓存已展开表。
  await loadTableColumnsCached(target.database, target.table);
  expandedTables.value.add(`${target.database}.${target.table}`);
  // 「查看目标表」必须真正打开/切换到目标表页签，不能只改左树的选中值；
  // 否则用户仍停留在源表页签，按钮看似执行但业务结论没有发生。
  await openTableData(target.table, target.database);
}

/**
 * 覆盖同名表的二次确认。
 *
 * @param database    目标库
 * @param targetTable 目标表
 * @returns 用户是否同意覆盖
 */
async function confirmOverwrite(database: string, targetTable: string): Promise<boolean> {
  try {
    await message.confirm(
      `${database}.${targetTable} 已存在。继续会用新表替换它（复制失败时原表保持不动）。`,
      "目标表已存在",
      "覆盖",
      "取消",
      "warning",
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * 提交复制任务并接上进度流（首次提交与「确认覆盖」后的重发共用）。
 *
 * @param targetDatasourceId 目标数据源
 * @param database           目标库
 * @param clip               剪贴板里的源表信息
 * @param targetTable        目标表名
 * @param overwrite          是否覆盖同名表
 */
async function submitCopyTask(
  targetDatasourceId: number,
  database: string,
  clip: DbTableClipboard,
  targetTable: string,
  overwrite: boolean,
): Promise<void> {
  const { taskId } = await copyDbTable({
    sourceDatasourceId: clip.sourceDatasourceId,
    sourceDatabase: clip.database,
    sourceTable: clip.table,
    targetDatasourceId,
    targetDatabase: database,
    targetTable,
    copyData: clip.withData,
    overwrite,
  });
  copyTaskId.value = taskId;
  // 任务已经建好再连流：先立 taskId 才能过滤出「自己这一条」，
  // 否则建连瞬间推来的 ready 帧会因为还没有 taskId 被整帧丢掉。
  startCopyStream();
  // 流只负责「快」：断流或后端重启时由看护对台账收敛结论
  startCopyWatchdog();
  // 建流与建任务之间差的那几帧由这里补拉：拉到的就是当前完整快照，
  // 不会出现「进度停在 0% 等下一次状态变化」。
  try {
    const tasks = await fetchDbCopyTasks();
    const mine = tasks.find(t => t.taskId === taskId);
    if (mine) applyCopySnapshot(mine);
  } catch {
    // 进度流会补齐，不打断主流程
  }
}

/**
 * 应用一帧任务快照（全局流与补拉共用）。
 *
 * @param task 后端推来的完整任务快照
 */
function applyCopySnapshot(task: DbCopyTaskSnapshot): void {
  if (!task || !copyTaskId.value || task.taskId !== copyTaskId.value) return;
  copySnapshot.value = {
    taskId: task.taskId,
    status: task.status,
    percentage: task.percentage,
    currentTitle: task.currentTitle,
    currentDescription: task.currentDescription,
    message: task.message ?? undefined,
    finished: task.finished,
    cancellable: task.cancellable,
    steps: task.steps,
    details: task.details,
  };
  if (task.subtitle) copySubtitle.value = task.subtitle;
  if (!task.finished) return;
  copyCancelling.value = false;
  stopCopyWatchdog();
  if (task.status === "SUCCESS") {
    const target = copyTarget.value;
    if (target && target.datasourceId === currentDatasourceId.value) {
      void loadTables(target.database);
    }
    // 成功是「一次性通知」：两秒多后自动收起，不留一块常驻面板
    scheduleCopyAutoClose();
  }
}

/** 挂上复制进度监听：连接由模块级桥持有，页面切走后全局卡片仍按真实帧更新 */
function startCopyStream(): void {
  ensureDbCopyProcessBridge();
  if (detachCopyListener) return;
  detachCopyListener = attachCopyListener({
    onTask: task => applyCopySnapshot(task),
    onReady: tasks => {
      if (!copyTaskId.value) return;
      const mine = tasks.find(t => t.taskId === copyTaskId.value);
      if (mine) applyCopySnapshot(mine);
    },
    // 断流不改变任务结论：客户端会自动重连，重连后的 ready 帧会补齐状态
    onError: () => {},
  });
}

/** 摘掉本页监听（不动桥的连接）；离开页面时同时停看护 */
function stopCopyStream(): void {
  detachCopyListener?.();
  detachCopyListener = null;
  stopCopyWatchdog();
}

/**
 * 进度看护：SSE 是「锦上添花」，不能是唯一信息源。
 *
 * <p>实测踩过两种断流：集群隧道丢空闲连接、以及**后端进程被重启**（任务在内存里，
 * 随进程一起消失）。前一种 SseEmitter 会重连，后一种永远不会再有帧 —— 坞里就会
 * 停在 25% 一直转。这里每 4 秒对一次台账：任务还在就跟进，任务没了就收敛成
 * 「状态未知」并给出重试，绝不让进度条假装还在跑。</p>
 */
function startCopyWatchdog(): void {
  stopCopyWatchdog();
  copyWatchdog = setInterval(() => {
    void pollCopyTask();
  }, 4000);
}

/** 停掉看护（任务结束、离开页面、或新一轮提交时） */
function stopCopyWatchdog(): void {
  if (copyWatchdog) {
    clearInterval(copyWatchdog);
    copyWatchdog = null;
  }
}

/** 对一次台账：任务还在就跟进快照，不在了就收敛成「状态未知」 */
async function pollCopyTask(): Promise<void> {
  const taskId = copyTaskId.value;
  if (!taskId) return;
  if (copySnapshot.value?.finished) {
    stopCopyWatchdog();
    return;
  }
  try {
    const tasks = await fetchDbCopyTasks();
    const mine = tasks.find(t => t.taskId === taskId);
    if (mine) {
      applyCopySnapshot(mine);
      return;
    }
    // 台账里没有了：后端重启（内存任务已丢）或台账滚动淘汰。结论只能给「未知」
    copySnapshot.value = {
      ...(copySnapshot.value ?? {}),
      status: "UNKNOWN",
      finished: true,
      cancellable: false,
      message: "任务已不在台账里（后端可能重启过），请重试",
    };
    copyCancelling.value = false;
    stopCopyWatchdog();
  } catch {
    // 网络抖动：不改变结论，下一轮再说
  }
}

/** 请求取消当前复制任务（后端在批次边界停下） */
async function requestCancelCopy(): Promise<void> {
  if (copyCancelling.value) return;
  if (!copyTaskId.value) {
    // 提交请求还在路上：此时点取消既没有 taskId 可发，也不能吞掉点击装作已受理
    message.info("任务正在启动，请稍候再取消");
    return;
  }
  copyCancelling.value = true;
  try {
    await cancelDbCopy(copyTaskId.value);
  } catch (e) {
    copyCancelling.value = false;
    message.error(`取消失败: ${String((e as Error)?.message ?? e)}`);
  }
}

/**
 * 关掉浮层（用户点 ✕，或成功后自动收起）。
 *
 * <p>运行中被关掉时不再继续跟这个任务：复制本身在服务端跑完，但下一帧快照
 * 会把这个浮层又弹回来 —— 用户按了关闭就得真的消失。想再看进度只能重新粘贴。</p>
 */
function dismissCopyTask(): void {
  const taskId = copyTaskId.value;
  clearCopyAutoClose();
  stopCopyStream();
  copyTaskId.value = "";
  copySnapshot.value = null;
  // 同步关掉全局浮层里的同一张卡片，后续晚到的快照不会把它顶回来
  if (taskId) {
    dismissProcessTask(taskId);
  }
}

/**
 * 复制任务的动作挂到全局卡片上（发布在模块级桥里做，本页只登记动作）。
 *
 * <p>动作闭包只依赖 taskId 与接口，页面卸载后按钮仍能工作（取消 / 重试都走 API）；
 * 「查看目标表」需要页面上下文，卸载后由它自己提示失败，不静默吞。</p>
 */
const copyHostMounted = computed(() => isProcessHostMounted());
/** 上一次登记动作的任务 id（任务自动收起时从全局层移除） */
let publishedCopyTaskId = "";

watch(
  copyProcessTasks,
  (list) => {
    const task = list[0];
    if (!task) {
      if (publishedCopyTaskId) {
        dismissProcessTask(publishedCopyTaskId);
        publishedCopyTaskId = "";
      }
      return;
    }
    publishedCopyTaskId = task.taskId;
    setProcessTaskActions(task.taskId, [
      {
        key: "cancel",
        label: "取消复制",
        tone: "danger",
        disabled: () => copyCancelling.value || !copyCanCancel.value,
        run: requestCancelCopy,
      },
      {
        key: "locate",
        label: "查看目标表",
        tone: "primary",
        disabled: () => !(copyFinished.value && copySucceeded.value),
        run: locateCopyTarget,
      },
      {
        key: "retry",
        label: "重试",
        tone: "primary",
        disabled: () => !(copyFinished.value && !copySucceeded.value),
        run: retryLastCopy,
      },
    ]);
  },
  { immediate: true, deep: true },
);

/** 成功后延迟自动收起：结论看一眼就够，不留常驻面板 */
function scheduleCopyAutoClose(): void {
  clearCopyAutoClose();
  copyAutoClose = setTimeout(() => {
    copyAutoClose = null;
    // 成功卡片是一次性反馈：彻底移除并记入 dismissed，迟到的 SSE 帧不能复活它。
    dismissCopyTask();
  }, COPY_AUTO_CLOSE_MS);
}

/** 清掉自动收起定时器 */
function clearCopyAutoClose(): void {
  if (copyAutoClose) {
    clearTimeout(copyAutoClose);
    copyAutoClose = null;
  }
}


/**
 * 写剪贴板并提示结果。
 *
 * @param text 要复制的文本
 */
async function copyGridArea(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    message.success(`已复制选中区域（${text.split("\n").length} 行）`);
  } catch {
    message.warning("复制失败：浏览器未授予剪贴板写入权限");
  }
}


/**
 * Ctrl+C / Ctrl+V：树上选中表后复制该表，在目标库粘贴。
 * Ctrl+Z / Ctrl+Y（或 Ctrl+Shift+Z）：撤销 / 重做当前页签最近一次单元格编辑。
 *
 * <p>不检查焦点是否在页面上：快捷键挂在 document 上，但过滤掉输入类控件，
 * 所以整页任何空白处按下都有效，和 Navicat 的手感一致。</p>
 *
 * @param e 键盘事件
 */
function onCopyPasteShortcut(e: KeyboardEvent): void {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key?.toLowerCase();
  if (key === "z" || key === "y") {
    // 输入框 / SQL 编辑器里的 Ctrl+Z 是文本撤销，不能抢
    if (isTextEditingTarget(e.target)) return;
    const wantRedo = key === "y" || e.shiftKey;
    if (wantRedo ? !canRedoCell.value : !canUndoCell.value) return;
    e.preventDefault();
    void (wantRedo ? redoCellEdit() : undoCellEdit());
    return;
  }
  if (key === "f") {
    // 输入框 / SQL 编辑器里的 Ctrl+F 是浏览器查找，不抢
    if (isTextEditingTarget(e.target)) return;
    if (!activeTabObj.value || activeTabObj.value.type !== "table") return;
    e.preventDefault();
    openFind();
    return;
  }
  if (key !== "c" && key !== "v") return;
  if (isTextEditingTarget(e.target)) return;
  // 不再因为进度浮层开着就吞掉快捷键：粘贴下一张表本来就该直接开始，
  // 浮层是被这一下操作驱动的，不是需要先关掉的东西
  // 有框选就先复制框选内容（TSV）；单格点选返回 null，继续走「复制整张表」
  if (key === "c") {
    const areaText = readGridAreaText();
    if (areaText) {
      e.preventDefault();
      void copyGridArea(areaText);
      return;
    }
  }
  // 页面上正选着文字（比如在只读单元格里拖选了一串值）：这是浏览器自己的复制语义，
  // 抢过来会把「复制选中的那几个字」变成「复制整张表」。
  const selection = window.getSelection?.()?.toString() ?? "";
  if (key === "c" && selection.trim()) return;
  if (key === "c") {
    const tableName = activeTable.value;
    const database = activeDatabase.value;
    if (!tableName || !database) {
      // 不做任何事的静默返回等于「按了没反应」，用户会以为是快捷键坏了
      message.warning("请先在左栏选中要复制的表");
      return;
    }
    e.preventDefault();
    // 快捷键是「复制整张表」的语义：结构和数据一起带走。
    // 只想搬结构时走右键二级菜单的「只复制表结构」，那里有明确文案。
    copyTableToClipboard(tableName, database, true);
    return;
  }
  const targetDatabase = activeDatabase.value;
  if (!targetDatabase) {
    message.warning("请先选择目标库");
    return;
  }
  e.preventDefault();
  // 剪贴板为空时的提示由 pasteTableInto 统一给（一条路径一套文案）
  void pasteTableInto(targetDatabase);
}

/**
 * 查看建表语句（SHOW CREATE TABLE，失败时按列结构兜底拼 DDL）
 * @param tableName 表名
 * @param database  所属库
 */
async function showTableDdl(tableName: string, database?: string): Promise<void> {
  const db = database || activeDatabase.value;
  try {
    // 服务端统一处理 SHOW CREATE TABLE 与跨方言兜底
    ddlText.value = await fetchTableDdl(tableName, currentDatasourceId.value, db);
  } catch (e) {
    message.error(`获取建表语句失败: ${String((e as Error)?.message ?? e)}`);
    return;
  }
  ddlVisible.value = true;
}

/**
 * 查询结果的导出格式。
 *
 * <p>初值空串（显示 placeholder），而不是 {@code "csv"}：下拉选中项会直接导出，
 * 若初值就是 {@code "csv"}，用户选「导出 CSV」属于**同值**，
 * el-select 的 {@code change} 不会触发，表现为「点了没反应」。</p>
 */
const queryExportFormat = ref<"" | "csv" | "tsv" | "json" | "xml">("");

/**
 * 选中某个导出格式就立刻导出。
 *
 * <p>同样不能用 {@code @change}：{@code ReSelect} 不发该事件。</p>
 */
watch(queryExportFormat, format => {
  if (format) {
    exportQueryCsv(format);
  }
});

/** 查询结果变化时复位，让下一次选择一定触发 */
watch(() => queryResult.columns, () => {
  queryExportFormat.value = "";
});

/**
 * 导出查询结果（客户端生成，结果集已在内存，无需回后端）。
 *
 * @param format 目标格式；SQL 格式对查询结果无意义，故不提供
 */
function exportQueryCsv(format: "csv" | "tsv" | "json" | "xml" = "csv"): void {
  const cols = queryResult.columns ?? [];
  const rows = queryResult.rows ?? [];
  if (!cols.length) {
    message.warning("没有可导出的查询结果");
    return;
  }
  const cell = (v: unknown): string => {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return v.toISOString();
    if (typeof v === "object") return JSON.stringify(v);
    return String(v);
  };
  let content: string;
  if (format === "json") {
    content = JSON.stringify(
      rows.map(row => Object.fromEntries(cols.map(c => [c, (row as Record<string, unknown>)[c] ?? null]))),
      null,
      2
    );
  } else if (format === "xml") {
    const esc = (s: string): string =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    content = '<?xml version="1.0" encoding="UTF-8"?>\n<rows>\n'
      + rows.map(row => `  <row>\n${cols.map(c => `    <${c}>${esc(cell((row as Record<string, unknown>)[c]))}</${c}>\n`).join("")}  </row>\n`).join("")
      + "</rows>\n";
  } else {
    const sep = format === "tsv" ? "\t" : ",";
    const quote = (v: string): string =>
      (format === "csv" && (v.includes(",") || v.includes('"') || v.includes("\n") || v.trim() !== v))
        ? `"${v.replace(/"/g, '""')}"`
        : v;
    content = [cols.join(sep)]
      .concat(rows.map(row => cols.map(c => quote(cell((row as Record<string, unknown>)[c]))).join(sep)))
      .join("\n");
  }
  downloadText(`query-result-${Date.now()}.${format}`, content, EXPORT_MIME[format] ?? "text/plain");
  message.success(`已导出 ${rows.length} 行`);
  // 复位成空：否则连续导出同一格式第二次是同值，change 不再触发
  queryExportFormat.value = "";
}

onMounted(() => {
  // 菜单关闭：ReContextMenu 自带透明遮罩（左键 / 右键都处理），不再需要全局 click 监听
  document.addEventListener("keydown", onCopyPasteShortcut);
  // 备注 popover 是 manual 触发，点别处得自己收
  document.addEventListener("click", onDocumentClickCloseRemark);
  // 关浏览器 / F5：路由守卫拦不住，只能靠原生 beforeunload
  window.addEventListener("beforeunload", onBeforeUnloadGuard);
});

// 切数据源时也要查：孤儿事务是「用户忘了提交」留下的，
// 而用户很可能正是在切回那个数据源时才想把它收拾掉。
watch(currentDatasourceId, () => {
  // 启动时那次赋值由 loadDatasources 收尾后统一探一次（见其末尾），
  // 这里再探就是同一秒里的第二个 /tx/status。
  if (loadingDatasources.value) return;
  if (!txId.value) {
    void adoptOrphanTx();
  }
});

/**
 * 路由离开前拦一次未提交事务。
 *
 * <p>{@code onBeforeUnmount} 里的兜底回滚是**静默**的：用户点菜单切走，改动就这么没了，
 * 连一句「刚才那些 UPDATE 没生效」都没有。路由离开是唯一能拦下来问一句的时机 ——
 * 在这里把选择权交回用户，只有刷新 / 关浏览器这类拦不住的动作才走静默回滚。</p>
 *
 * <p>内嵌在数据源中心时本组件不是路由组件，这个守卫不会触发，
 * 由宿主的页签切换 + 卸载兜底覆盖。</p>
 */
onBeforeRouteLeave(async () => {
  const objectTabs = tabs.value.filter(tab => tab.type === "object").map(tab => tab.id);
  if (!await guardObjectDefinitions(objectTabs, "离开页面前，请先处理未保存的定义。")) return false;
  return guardPendingTx("离开页面前，");
});

/**
 * 嵌入宿主变更 datasourceId 前必须先 await 此守卫；返回 false 时宿主应保留原 prop。
 * 仓内入口当前仅使用独立路由，未发现直接嵌入调用方。
 */
async function beforeDatasourceChange(): Promise<boolean> {
  const objectTabs = tabs.value.filter(tab => tab.type === "object").map(tab => tab.id);
  return guardObjectDefinitions(objectTabs, "切换数据源前，请先处理未保存的定义。");
}

defineExpose({ beforeDatasourceChange });

/**
 * 关浏览器 / 刷新页面时的最后一层拦截。
 *
 * <p>{@code beforeunload} 只允许「要不要留下」这一种表达（浏览器不给自定义文案），
 * 所以这里只负责把动作拦下来，让用户回去用顶栏那颗 chip 收尾 ——
 * 直接放行的话，改动会随着连接一起被空闲回收，用户永远不知道自己丢了什么。</p>
 *
 * @param e 浏览器事件；设置 {@code returnValue} 才会真的弹原生确认框
 */
function onBeforeUnloadGuard(e: BeforeUnloadEvent): void {
  if (!txId.value && !txBusy.value && queryInFlight.value === 0 && !hasPendingObjectDefinition.value) return;
  e.preventDefault();
  // 部分浏览器（Chrome < 119）仍读 returnValue 才认为是「要拦」
  e.returnValue = "";
}

onBeforeUnmount(() => {
  dbmDisposed = true;
  ++paramScanSeq;
  document.removeEventListener("keydown", onCopyPasteShortcut);
  document.removeEventListener("click", onDocumentClickCloseRemark);
  window.removeEventListener("beforeunload", onBeforeUnloadGuard);
  // 复制任务进度流只活在本页：离开时断开，重连由下次进页面时重建
  stopCopyStream();
  clearCopyAutoClose();
  // 开着事务离开页面就等于把改动留在后端那条连接上，
  // 用户既看不见也关不掉（要等空闲超时才被回收）—— 这里兜底回滚。
  void releaseTxOnUnmount();
});
</script>

<style scoped>
/* ============================================================
   数据库管理（Web Navicat 风格）——与 Redis 控制中心同构：灰底双白卡
   全部使用 koi 变量（--el-* / --metric-* / --radius 等）
   ============================================================ */
/* 圆角阶梯（统一走 packages/ui 的 --el-radius-* 六档，禁止再写死 px）：
     lg 12px  外层卡 / 大面板（.dbm-sidebar / .dbm-content / 编辑器 / 结果错误 /
              查询历史 / 同步双面板）：与 .tel-page 的 12px 卡面对齐，不再用 xl(16)——
              xl 是浮层（dialog）档，用在页内卡片会比外框还圆，层次颠倒。
     md  8px  面板内的小盒（同步信息 / 执行日志 / 脚本 / 分组 / 列设置 / blob 查看器）
     sm  6px  控件与行（树节点 / 页签 / 下拉 / 小标签页 / 历史行 / 图钉按钮）
     xs  4px  微元素（备注笔 / 差异操作符 / ER 标记 / 列序项 / 过滤徽标）
     full     胶囊（数据源 chip / 进度条 / 子页签）：这里刻意写死 9999px，
              koi 把 --el-radius-full 定成 8px（供 EP round 按钮用），套在胶囊上会变方。
   圆形（50%）与数据库图标（1px 3px 3px 1px）是图形本身，不走阶梯。 */
.dbm {
  display: flex;
  flex-direction: column;
  gap: 12px;
  height: calc(100vh - 120px);
  min-height: 560px;
  padding: 4px 4px 8px;
  /* 浅灰画布：工具条 / 侧栏 / 内容区三张白卡浮在上面，层次来自这里 */
  background: var(--bg-fill);
}

/* 全屏模式（standalone 路由，无应用外壳）：吃满视口高度，不再减导航占位 */
.dbm.dbm--fullscreen {
  height: 100vh;
  height: 100dvh;
  min-height: 0;
}

/* 内嵌到数据源中心：宿主已经算好了可用高度（页签面板是 flex:1 + min-height:0），
   这里必须改成吃满父级而不是再算一次 100vh - 120px，否则会出现双层滚动条。
   同时去掉自身内边距，避免和宿主页签面板的内边距叠加出两层空白。 */
.dbm.is-embedded {
  height: 100%;
  min-height: 0;
  padding: 0;
}

/* 内嵌模式：父容器（数据源中心右栏）本身已占掉约 600px，
   侧栏再吃 300px 只剩约 520px 给表格，列被压得放不下几列。
   这里收到 240px，把宽度让给内容。 */
.dbm.is-embedded .dbm-sidebar {
  width: 240px;
}

/* 独立模式的数据源选择已删除；只读 chip 见 .dbm-ds-chip */

/* 内嵌模式的数据源标识：替代独立模式的下拉，只读展示当前浏览对象 */
.dbm-ds-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 10px;
  border-radius: 9999px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-color-primary) 12%, transparent);
  border: 1px solid color-mix(in srgb, var(--el-color-primary) 32%, transparent);
}

/* 可切换数据源下拉（仅独立模式）：定宽，避免长名称把工具栏挤变形 */
.dbm-ds-select {
  width: 200px;
  flex: 0 0 auto;
}

/* 未提交事务的常驻 chip：顶栏可见、任何页签下都能提交/回滚。
   与 .dbm-tx-switch 同一个告警口径（warning 描边 + 浅底），
   让「有未提交改动」这件事在页面上只有一种视觉语言。 */
.dbm-tx-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px 2px 9px;
  border-radius: 9999px;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  color: var(--el-color-warning-dark-2, var(--el-color-warning));
  background: var(--el-color-warning-light-9, var(--el-fill-color-light));
  border: 1px solid var(--el-color-warning);
}

.dbm-tx-chip__icon {
  flex-shrink: 0;
}

.dbm-tx-chip__text {
  font-variant-numeric: tabular-nums;
}

/* 工具条：页面级动作只留数据源切换 + 刷新 + 表页签激活时的一簇视图设置，
   因此压到 6px 内边距、取消圆角与阴影，把纵向空间让给主内容区。 */
/* 顶部工具条：视觉（圆角/边框/投影/底色/内距）由模板上的 re-surface 基类统一提供。
   这里用 --dense 档而不是默认档：DBM 是密集型控制台，工具条与下方
   .dbm-sidebar / .dbm-content 两张 16px 卡同宽并排，默认档 16px 18px 内距会把
   工具条撑高一档、左右卡片高度对不齐。scoped 里只留布局，不再自写一套卡片壳。 */
.dbm-toolbar {
  display: flex;
  /* 左/右簇与分页条、统计总数档、图标按钮统一 32px 高，各簇内部垂直居中，
     避免右侧分页把左侧图标顶得上不对齐。 */
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: nowrap;
}
.dbm-toolbar-left { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; align-content: center; flex: 0 1 auto; min-width: 0; min-height: 32px; }
.dbm-toolbar-hint { font-size: 12px; color: var(--el-text-color-placeholder); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 右侧：数据源下拉与刷新按钮之间不留多余间距；
    表页签激活时这里还要吃下「分页条」，允许整体换行（.dbm-pager-bar），
    换行只发生在右侧簇内部 —— 左侧簇与右侧簇的主行对齐不受影响。 */
.dbm-toolbar-right { display: flex; align-items: center; gap: 8px; flex: none; flex-wrap: wrap; justify-content: flex-end; min-height: 32px; }
/* 工具条分组：刷新/侧栏 | 撤销重做 | 表视图设置，用细竖线分隔 */
.dbm-toolbar-sep {
  flex: none;
  width: 1px;
  height: 16px;
  margin: 0 2px;
  background: var(--el-border-color);
  opacity: 0.7;
}
/* 分页条：表页签激活时跟在右侧簇末尾。高度与相邻 square 按钮 / ReRadio 对齐（32px），
   内部再垂直居中 —— 截图里「共0条/50条页/页码」与旁边图标不同水平线，
   就是因为容器高度 52px 而其它控件 32px，基线错位。 */
.dbm-pager-bar { display: flex; align-items: center; justify-content: flex-end; height: 32px; min-height: 32px; flex: none; }
.dbm-pager-bar .dbm-simple-pager { height: 32px; display: inline-flex; align-items: center; gap: 8px; }
/* 分页器内部控件统一垂直居中，避免数字/箭头/每页条数与相邻按钮水平基线不一致。
   注意 pages.css 全局对 .el-pagination 有 padding:16px 0 0，会把 32px 高内
   content 压成 16px、align-items:center 后内容中心整体下移 8px —— 这里清零。 */
.dbm-pager-bar :deep(.el-pagination) { display: inline-flex; align-items: center; height: 32px; overflow: hidden; padding: 0; }
.dbm-pager-bar :deep(.el-pagination .el-pagination__jump),
.dbm-pager-bar :deep(.el-pagination .btn-prev),
.dbm-pager-bar :deep(.el-pagination .btn-next),
.dbm-pager-bar :deep(.el-pagination .el-pager) {
  display: inline-flex;
  align-items: center;
  height: 32px;
}
/* 每页条数下拉（sizes）实测会把分页条撑高到 36px、把整条内容压偏下——
   强制与其它控件同高 32px 并垂直居中，否则分页数字与相邻按钮差一条基线。 */
.dbm-pager-bar :deep(.el-pagination__sizes) {
  display: inline-flex;
  align-items: center;
  height: 32px;
}
.dbm-pager-bar :deep(.el-pagination__sizes .el-select__wrapper),
.dbm-pager-bar :deep(.el-pagination__sizes .el-select) {
  height: 32px;
  display: inline-flex;
  align-items: center;
}
/* 统计总数开关（ConsoleSwitch 的 radio 胶囊）：ep-radio-group 是换行 flex，
   一旦被压窄就会把「是 / 否」竖着叠成两行，连带把整个工具条顶高 ——
   钉死不缩，胶囊恒定单行，工具条高度才不随页签切换抖动。 */
.dbm-toolbar-right .dbm-switch { flex: none; }

/* 字段节点的「编辑备注」笔图标：默认几乎透明，hover 该行才显形。
   常显会让树里每行都挂一个图标，扫表结构时噪音太大；
   看不见不影响发现 —— 备注已有值时节点 title 里就写着。 */
.dbm-col-remark-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-left: 2px;
  padding: 0;
  border: 0;
  border-radius: var(--el-radius-xs, 4px);
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.dbm-column-node:hover .dbm-col-remark-btn,
.dbm-col-remark-btn:focus-visible {
  opacity: 1;
}
.dbm-col-remark-btn:hover {
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

/* 主体：列间距与画布 gap 同为 12px，三层留白（画布→工具条→双卡、双卡之间）走同一个节奏，
   不再出现「上下 12、左右 16」的错位。 */
.dbm-body { flex: 1; min-height: 0; }

/* 左侧连接树卡 */
.dbm-sidebar {
  width: 100%;
  flex: none;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  /* 收敛版：卡片只用「1px 细边 + 一层贴地浅影」划界，不再用 0 0 12px 的扩散投影。
     两张卡并排时，扩散影会在缝隙里叠成一条灰带，看起来像多了一条分隔线。 */
  box-shadow: 0 1px 2px color-mix(in srgb, var(--el-text-color-primary) 5%, transparent);
  overflow: hidden;
}
/* 树头部：搜索框独占一行，与树内容之间用一条更淡的分隔线断开 */
.dbm-tree-head {
  flex: none;
  padding: 10px 10px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: linear-gradient(180deg, var(--el-bg-color) 0%, var(--el-fill-color-extra-light, var(--el-bg-color)) 100%);
}
.dbm-tree-search {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-light);
  transition: border-color 0.15s ease, background 0.15s ease, box-shadow 0.15s ease;
}
.dbm-tree-search:hover { border-color: var(--el-border-color); }
.dbm-tree-search:focus-within,
.dbm-tree-search.is-active {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-bg-color);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.dbm-tree-search__icon { flex: none; color: var(--el-text-color-placeholder); }
.dbm-tree-search:focus-within .dbm-tree-search__icon,
.dbm-tree-search.is-active .dbm-tree-search__icon { color: var(--el-color-primary); }
.dbm-tree-search__input {
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  padding: 0;
  border: 0;
  outline: none;
  background: transparent;
  font-family: inherit;
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.dbm-tree-search__input::placeholder { color: var(--el-text-color-placeholder); }
.dbm-tree-search__clear {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.dbm-tree-search__clear:hover { background: var(--el-fill-color); color: var(--el-color-primary); }
.dbm-tree-empty-filter {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.dbm-tree-empty-filter button {
  flex: 1 1 0;
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 999px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-family: inherit;
  font-size: 12px;
  cursor: pointer;
}
.dbm-tree-empty-filter button.is-active {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-weight: 600;
}

.dbm-tree {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 8px 12px;
  scrollbar-gutter: stable;
}
.dbm-tree-node {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: 30px;
  padding: 0 8px;
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  transition: background 0.14s ease, box-shadow 0.14s ease, color 0.14s ease;
}
.dbm-tree-node:hover { background: var(--el-fill-color-light); }
/* 选中：淡底 + 左侧 2px 主色条，扫一眼就知道当前在哪张表 */
.dbm-tree-node.active {
  background: color-mix(in srgb, var(--el-color-primary) 10%, var(--el-bg-color));
  box-shadow: inset 2px 0 0 var(--el-color-primary);
}
.dbm-tree-node.active .dbm-tree-label { color: var(--el-color-primary); font-weight: 600; }
.dbm-tree-node.active:hover { background: color-mix(in srgb, var(--el-color-primary) 14%, var(--el-bg-color)); }
/* 树的三层字重：根（当前数据源）700/14px → 库 600/13px → 表·字段·对象 400。
   早先根是 600、库和表共用 .dbm-tree-node 的 400：库名跟表名一样重，三层认不出层级。
   注意系统字体（微软雅黑）只有 400/700 两档，600 实际渲染成 700 —— 所以根与库的差别
   必须靠字号（14 vs 13）落地，光给 500/600 是看不出来的。 */
/* 根节点 = 树的标题：吸顶，滚动长清单时始终知道自己在哪个数据源下 */
.dbm-tree-root {
  position: sticky;
  top: -6px;
  z-index: 3;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color-lighter);
  border-radius: 0;
  margin: 0 -8px 4px;
  padding: 0 16px;
  min-height: 34px;
}
.dbm-tree-root:hover { background: var(--el-fill-color-light); }
.dbm-tree-root .dbm-tree-label { font-weight: 700; font-size: 14px; letter-spacing: -0.01em; }
/* 库 = 容器层，13px 加粗；只命中 label，图标/备注不跟着变粗 */
.dbm-db-node .dbm-tree-label { font-weight: 600; color: var(--el-text-color-primary); }
/* 字段 = 条目层，比表/视图再降一档字号（12px），否则字段名和表名同重同号分不开 */
.dbm-column-node { min-height: 26px; }
.dbm-column-node .dbm-tree-label { font-size: 12px; }
/* 缩进导线：每一层子树一根 1px 竖线，深树里能一眼看出「这一行属于谁」 */
.dbm-tree-children {
  padding-left: 12px;
  margin-left: 6px;
  border-left: 1px solid var(--el-border-color-lighter);
}
.dbm-tree-icon { flex: none; }
.dbm-db-icon { color: var(--el-color-warning); }
.dbm-table-icon { color: var(--el-color-success); }
/* 行内计数：库的表数 / 根的数据源数，等宽数字 + 圆角药丸，不与名称抢宽度 */
.dbm-tree-count {
  flex: none;
  margin-left: auto;
  min-width: 18px;
  height: 18px;
  padding: 0 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  line-height: 1;
  transition: background 0.14s ease, color 0.14s ease;
}
.dbm-tree-node:hover .dbm-tree-count { background: var(--el-fill-color-dark, var(--el-fill-color)); }
/* 表节点行数徽标与库节点计数不同：库节点计数顶在行尾（flex-end），
   表节点徽标紧跟表名、备注排最后（flex 顺序决定备注占尾）。
   这里只撤销 margin-left:auto，其余药丸样式与 .dbm-tree-count 共用。 */
.dbm-table-row-count {
  margin-left: 6px;
}
.dbm-table-row-count.is-empty {
  color: var(--el-text-color-placeholder);
  background: var(--el-fill-color-light);
}
.dbm-tree-node.active .dbm-tree-count {
  background: var(--el-color-primary-light-8);
  color: var(--el-color-primary);
}
/* 表名 / 视图名优先，备注让位：
   两者都用 flex-basis:auto 参与自然分配，但备注最多只能吃掉 40% 宽度并省略号截断。
   早先是标签 flex:1 + min-width:0、备注不设限 —— 备注一长（「提供商接入凭据（AK/SK 等）」）
   就把表名压成一个「device…」，认不出是哪张表。 */
.dbm-tree-label {
  flex: 0 1 auto;
  min-width: 3em;
  font-size: 13px;
  color: var(--el-text-color-regular);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-tree-remark {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 40%;
  margin-left: 4px;
  font-size: 11px;
  color: var(--el-text-color-placeholder);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 懒加载占位：一行转圈 + 文案，高度与普通节点对齐，展开时不会有跳动 */
.dbm-tree-loading {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.dbm-tree-loading--nested { padding-left: 26px; }
.dbm-spinner {
  flex: none;
  width: 11px;
  height: 11px;
  border: 1.5px solid var(--el-border-color);
  border-top-color: var(--el-color-primary);
  border-radius: 50%;
  animation: dbm-spin 0.7s linear infinite;
}
@keyframes dbm-spin {
  to { transform: rotate(360deg); }
}
@media (prefers-reduced-motion: reduce) {
  .dbm-spinner { animation-duration: 2.4s; }
}

/* 对象分类（存储过程 / 函数 / 触发器 / 事件）与表同级；
   首个分类上方一条分隔线，把「表清单」与「对象清单」两段分开 */
.dbm-object-category-node.is-first {
  margin-top: 6px;
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 8px;
  border-radius: 0 0 var(--el-radius-sm, 6px) var(--el-radius-sm, 6px);
}

/* 右侧内容卡 */
.dbm-content {
  flex: 1;
  height: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  /* 与左树同一条贴地浅影，两张卡才是同一层平面上的两块板，不是一高一低 */
  box-shadow: 0 1px 2px color-mix(in srgb, var(--el-text-color-primary) 5%, transparent);
  overflow: hidden;
}

/* 页签 */
.dbm-tabs {
  display: flex;
  gap: 4px;
  padding: 10px 12px 0;
  border-bottom: 1px solid var(--el-border-color-lighter);
  overflow-x: auto;
}
.dbm-tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  flex: none; /* 页签按内容定宽，不参与压缩：长了走截断 + title，而不是把别的页签挤变形 */
  /* 半像素字号（12.5）在 100% 缩放下会被舍入成 12 或 13 不定，页签文字偶尔发虚；
     取 13px 与树里的表名/库名同档（对象名层），也保住比 12px 辅助信息高一档。 */
  font-size: 13px;
  color: var(--el-text-color-secondary);
  border: 1px solid transparent;
  border-bottom: none;
  border-radius: var(--el-radius-sm, 6px) var(--el-radius-sm, 6px) 0 0;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
/* 页签标题上限 168px：库.表 全名经常超过这个宽度，超了就省略号 + 原生 title 提示，
   页签条一行放得下更多个页签，也不会被一个超长名字撑开。 */
.dbm-tab-title {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 168px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-tab:hover { background: var(--el-fill-color-light); color: var(--el-text-color-primary); }
.dbm-tab.active { color: var(--el-color-primary); background: var(--el-color-primary-light-9); font-weight: 600; }
.dbm-tab-close { opacity: 0.5; transition: opacity 0.15s ease; }
.dbm-tab-close:hover { opacity: 1; color: var(--el-color-danger); }

/* 视图容器 */
.dbm-table-view,
.dbm-design-view,
.dbm-query-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  overflow: hidden;
}
.dbm-table-toolbar,
.dbm-design-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
/* 顶层工具条里的表名/模式/动作行（要求 1 上迁）：锚类 .dbm-table-toolbar 只是
    为了让验收套件的选择器继续命中，布局复用左侧簇 —— 不缩不换的钉死规则
    只在网格那一层需要，上迁后由 .dbm-toolbar-left 的 wrap 自然换行。 */
/* 设计视图：动作条跟在同一行，右侧对齐；不再单独占一行 */
.dbm-design-toolbar .dbm-col-actions { margin-left: auto; }
/* 表名过长时用省略号收住，否则会把第一行内容顶到第二行 */
.dbm-table-name {
  flex: 0 1 auto;
  min-width: 60px;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 工具条第一行：模式分段与动作按钮都是固定宽度，不缩不换 */
.dbm-table-toolbar .dbm-subtabs { flex: none; }
.dbm-table-toolbar .re-button__tip-wrap { flex: none; }
/* 分页条已整体上迁到顶层工具条右侧（.dbm-pager-bar）：网格内的独占整行
    .dbm-pager-row 结构作废，分页 52px 等高规则见 .dbm-pager-bar 段。 */
.dbm-table-name { font-weight: 700; font-size: 14px; color: var(--el-text-color-primary); }
/* 动作条下方的说明行：合并工具条后单独一行，占位极小 */
.dbm-col-hint { font-size: 12px; color: var(--el-text-color-placeholder); padding: 2px 0; }

/* SQL 查询 */
.dbm-query-editor { display: flex; flex-direction: column; gap: 8px; }
.dbm-query-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dbm-sql-editor {
  width: 100%;
  height: 180px;
  padding: 12px 14px;
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-extra-light, var(--el-fill-color-light));
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  outline: none;
  resize: vertical;
  box-sizing: border-box;
}
.dbm-sql-editor:focus {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 12%, transparent);
}
.dbm-ddl { height: 300px; resize: vertical; }
.dbm-query-result { flex: 1; display: flex; flex-direction: column; gap: 8px; min-height: 0; overflow: hidden; }
.dbm-result-header { font-size: 12px; color: var(--el-text-color-secondary); display: flex; align-items: center; }
.dbm-result-message { color: var(--el-color-success); }
/* 失败那条：整段错误信息（可滚动），不要只留一句话 */
.dbm-result-error {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid var(--el-color-danger-light-7, var(--el-border-color-lighter));
  border-radius: var(--el-radius-lg, 12px);
  background: var(--el-color-danger-light-9, var(--el-fill-color-lighter));
  box-sizing: border-box;
}
.dbm-result-error-title { font-size: 13px; color: var(--el-color-danger); }
.dbm-result-error-body {
  flex: 1;
  min-height: 0;
  margin: 0;
  overflow: auto;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  white-space: pre-wrap;
  word-break: break-all;
}

/* 列设置弹窗 */
/* 结构同步弹窗 */
/* ============ 结构同步（Navicat 业务链：选择→比较→差异→部署；风格用 Vue/koi 变量） ============ */
.dbm-sync { display: flex; flex-direction: column; gap: 10px; position: relative; flex: 1; min-height: 0; }
/* 中间内容区（方向条与底部操作条之间）：**唯一**的滚动容器。
   矮视口（1440x800 及以下）时 .dbm-sync 的内容比弹窗 body 高，body 是 overflow:hidden，
   以前底部操作条直接被裁到框外看不见。现在改由这一层滚，底部条固定贴底。 */
.dbm-sync-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow-y: auto;
  overflow-x: hidden;
  /* 滚动条出现时不要挤压内容宽度 */
  scrollbar-gutter: stable;
}
/* 顶部源→目标方向示意（图 1/3/4/5 均保留） */
.dbm-sync-direction {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 4px 8px 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-regular);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.dbm-sync-direction-side {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 40%;
}
.dbm-sync-direction-side--src { color: var(--el-color-success); }
.dbm-sync-direction-side--dst { color: var(--el-color-primary); }
.dbm-sync-conn {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
}
.dbm-sync-db-icon {
  display: inline-block;
  width: 7px;
  height: 14px;
  border-radius: 1px 3px 3px 1px;
  border: 1px solid currentColor;
  box-sizing: content-box;
}
.dbm-sync-db-icon--src { background: var(--el-color-success); }
.dbm-sync-db-icon--dst { background: var(--el-color-primary); }
.dbm-sync-direction-arrow { color: var(--el-text-color-placeholder); }

/* 源/目标双面板：可以长（够高就撑满），但不许被压缩到比内容还矮 ——
   压不下去时由外层 .dbm-sync-body 滚，底部操作条才不会掉出弹窗。 */
.dbm-sync-panes {
  flex: 1 0 auto;
  min-height: 0;
  display: flex;
  align-items: stretch;
  gap: 10px;
}
.dbm-sync-pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
}
.dbm-sync-pane--src { border-top: 3px solid var(--el-color-success); }
.dbm-sync-pane--dst { border-top: 3px solid var(--el-color-primary); }
.dbm-sync-pane-title { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }
.dbm-sync-field { display: flex; flex-direction: column; gap: 4px; }
.dbm-sync-field-label { font-size: 12px; color: var(--el-text-color-secondary); }
.dbm-sync-ds-select,
.dbm-sync-db-select { width: 100%; }

/* 连接信息只读卡 */
.dbm-sync-info {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 2px 12px;
  padding: 8px 10px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  font-size: 12px;
}
.dbm-sync-info-row { display: flex; justify-content: space-between; gap: 8px; }
.dbm-sync-info-k { color: var(--el-text-color-secondary); }
.dbm-sync-info-v { color: var(--el-text-color-regular); font-family: var(--el-font-family-mono, monospace); }

/* 交换方向按钮 */
.dbm-sync-swap { align-self: center; }

.dbm-sync-filter { width: 100%; }

/* 比较中（图 2：居中遮罩弹窗，背后面板保留） */
.dbm-sync-compare-mask {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  background: color-mix(in srgb, var(--el-mask-color, #000) 35%, transparent);
  border-radius: var(--el-radius-lg, 12px);
}
.dbm-sync-compare {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  min-width: 360px;
  padding: 26px 22px 20px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  box-shadow: var(--el-box-shadow, 0 2px 12px rgba(0, 0, 0, 0.12));
}
.dbm-sync-compare-spin { color: var(--el-color-primary); animation: dbm-sync-spin 1s linear infinite; }
@keyframes dbm-sync-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
.dbm-sync-compare-title { font-size: 14px; font-weight: 600; color: var(--el-text-color-primary); }
.dbm-sync-compare-sub { font-size: 12px; color: var(--el-text-color-secondary); }
.dbm-sync-compare-track {
  width: 100%;
  max-width: 300px;
  height: 8px;
  overflow: hidden;
  background: var(--el-fill-color);
  border-radius: 9999px;
}
.dbm-sync-compare-bar {
  height: 100%;
  background: var(--el-color-primary);
  border-radius: 9999px;
  transition: width 0.3s ease;
}

/* 差异页分组列表（图 3：源对象 / 操作 / 目标对象 三列，按操作分组折叠）
   —— 这里不要再自带 overflow-y：滚动交给外层 .dbm-sync-body，否则出现嵌套双滚动条。 */
.dbm-sync-groups { display: flex; flex-direction: column; gap: 4px; flex: 1 0 auto; }
.dbm-sync-group { border: 1px solid var(--el-border-color-lighter); border-radius: var(--el-radius-md, 8px); }
.dbm-sync-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--el-radius-md, 8px) var(--el-radius-md, 8px) 0 0;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-light);
}
.dbm-sync-group-caret { color: var(--el-text-color-placeholder); }
.dbm-sync-group-selected {
  margin-left: auto;
  font-size: 12px;
  font-weight: 400;
  color: var(--el-text-color-secondary);
}
/* 分组头「全选 / 全不选 / 反选」（图 3：每个分类一组小按钮，点击不触发折叠） */
.dbm-sync-group-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: none;
}
.dbm-sync-group-actions :deep(.el-button) {
  height: 22px;
  padding: 0 6px;
  font-size: 12px;
  line-height: 20px;
}
.dbm-sync-group.modify .dbm-sync-group-name { color: var(--el-color-warning); }
.dbm-sync-group.create .dbm-sync-group-name { color: var(--el-color-success); }
.dbm-sync-group.delete .dbm-sync-group-name { color: var(--el-color-danger); }
.dbm-sync-group-items { padding: 2px 0; }
.dbm-sync-grid-row {
  display: grid;
  grid-template-columns: 1fr 120px 1fr;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  font-size: 12px;
  border-top: 1px solid var(--el-border-color-extra-light, var(--el-border-color-lighter));
}
.dbm-sync-grid-row--head {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color);
}
.dbm-sync-grid-row--checked { background: var(--el-color-primary-light-9, var(--el-fill-color-light)); }
.dbm-sync-grid-src { display: flex; align-items: center; gap: 6px; min-width: 0; }
.dbm-sync-grid-op { display: flex; align-items: center; justify-content: flex-start; }
.dbm-sync-grid-dst { display: flex; align-items: center; gap: 8px; min-width: 0; }
.dbm-sync-diff-check { flex: none; margin: 0; accent-color: var(--el-color-primary); }
.dbm-sync-diff-op {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 0 6px;
  font-size: 12px;
  font-weight: 700;
  line-height: 18px;
  border-radius: var(--el-radius-xs, 4px);
}
.dbm-sync-diff-op.op-modify { color: var(--el-color-warning); background: var(--el-color-warning-light-9, var(--el-fill-color-light)); }
.dbm-sync-diff-op.op-create { color: var(--el-color-success); background: var(--el-color-success-light-9, var(--el-fill-color-light)); }
.dbm-sync-diff-op.op-delete { color: var(--el-color-danger); background: var(--el-color-danger-light-9, var(--el-fill-color-light)); }
.dbm-sync-diff-obj {
  font-family: var(--el-font-family-mono, monospace);
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-sync-diff-detail {
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 部署视图底部双标签（图 4/5：部署脚本 / 消息日志） */
.dbm-sync-tabs { display: flex; gap: 2px; border-bottom: 1px solid var(--el-border-color-lighter); }
.dbm-sync-tab {
  padding: 7px 16px;
  font-size: 13px;
  cursor: pointer;
  color: var(--el-text-color-secondary);
  border-bottom: 2px solid transparent;
}
.dbm-sync-tab.active { color: var(--el-color-primary); border-bottom-color: var(--el-color-primary); font-weight: 600; }

/* 部署脚本：可编辑（图 4），SQL 语法高亮 overlay：下层 pre 高亮、上层透明 textarea 同步滚动 */
.dbm-sync-script-panel { display: flex; flex-direction: column; gap: 6px; flex: 1 0 auto; min-height: 180px; }
.dbm-sync-script-head { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--el-text-color-secondary); }
.dbm-sync-sql-editor {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-blank);
}
/* 下层高亮层：逐字对齐 textarea（相同字体/字号/行高/内边距），仅作显示 */
.dbm-sync-sql-hl {
  position: absolute;
  inset: 0;
  margin: 0;
  overflow: hidden;
  padding: 10px 12px;
  box-sizing: border-box;
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
  color: var(--el-text-color-primary);
  pointer-events: none;
}
/* 上层 textarea：文字透明只留光标，负责编辑/选择/滚动 */
.dbm-sync-sql-input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  resize: none;
  padding: 10px 12px;
  box-sizing: border-box;
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
  overflow: auto;
  color: transparent;
  caret-color: var(--el-text-color-primary);
  background: transparent;
  border: none;
  outline: none;
}
.dbm-sync-sql-editor:focus-within { border-color: var(--el-color-primary); }
/* 高亮 token 配色（全用 Vue 变量，亮/暗主题都成立） */
.dbm-sync-sql-hl .sql-kw { color: var(--el-color-primary); font-weight: 600; }
.dbm-sync-sql-hl .sql-str { color: var(--el-color-success); }
.dbm-sync-sql-hl .sql-id { color: var(--el-color-warning); }
.dbm-sync-sql-hl .sql-num { color: var(--el-color-danger); }
.dbm-sync-sql-hl .sql-com { color: var(--el-text-color-placeholder); font-style: italic; }

/* 消息日志（图 5）：统计面板 + SSE 逐条日志 */
.dbm-sync-log-panel { display: flex; flex-direction: column; gap: 8px; flex: 1 0 auto; min-height: 180px; }
.dbm-sync-run-stats {
  display: flex;
  gap: 20px;
  align-items: center;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-sm, 6px);
}
.dbm-sync-run-stats span { font-weight: 600; }
.dbm-sync-run-stats span:first-child { color: var(--el-text-color-secondary); font-weight: 400; }
.dbm-sync-run-stats span:nth-child(2) { color: var(--el-color-success); }
.dbm-sync-run-stats span:nth-child(3) { color: var(--el-color-danger); }
.dbm-sync-run-stats span:nth-child(4) { color: var(--el-text-color-placeholder); font-weight: 400; }

/* 执行日志（SSE 实时）：用 Vue 变量配色，不用自定义深色终端 */
.dbm-sync-log {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  font-family: var(--el-font-family-mono, Consolas, monospace);
  font-size: 12px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-all;
}
.dbm-sync-log-line { display: flex; gap: 8px; align-items: baseline; }
.dbm-sync-log-line--ok { color: var(--el-color-success); }
.dbm-sync-log-line--fail { color: var(--el-color-danger); }
.dbm-sync-log-no {
  flex: none;
  width: 26px;
  text-align: right;
  color: var(--el-text-color-placeholder);
}
.dbm-sync-log-flag { flex: none; }
.dbm-sync-log-sql {
  flex: 1;
  color: var(--el-text-color-regular);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-sync-log-msg { flex: none; color: var(--el-text-color-secondary); }
.dbm-sync-log-line--fail .dbm-sync-log-msg { color: var(--el-color-danger); }

/* 底部导航：flex:none —— 无论中间滚到哪，这一条始终占住弹窗底边、不被压缩 */
.dbm-sync-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color-lighter);
}

/* 选项弹窗 */
.dbm-sync-opt { display: flex; flex-direction: column; gap: 10px; }
.dbm-sync-opt-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
}
.dbm-sync-opt-check { margin: 0; accent-color: var(--el-color-primary); }
.dbm-doc-export { display: flex; flex-direction: column; gap: 12px; }
.dbm-doc-row { display: flex; align-items: center; gap: 12px; }
.dbm-doc-label {
  flex: none;
  width: 72px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.dbm-doc-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.dbm-doc-select {
  flex: 1;
  height: 32px;
  padding: 0 8px;
  font-size: 13px;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-radius-sm, 6px);
}
.dbm-doc-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
.dbm-doc-error {
  margin: 0;
  font-size: 12px;
  color: var(--el-color-danger);
}
/* 在线查看数据库文档弹窗：加载 / 错误 / iframe 三种态，iframe 撑满弹窗主体
 *
 * 必须用 :global 而不是 :deep：ReDialog 把弹窗 Teleport 到 body，组件作用域的
 * data-v 属性不在弹窗节点上，:deep(.el-dialog__body) 编译出的
 * `.dbm-doc-preview-dialog[data-v-x] .el-dialog__body` 永远匹配不到，
 * 结果 el-dialog__body 按内容自适应高度、iframe(height:100%) 塌成一条，
 * 弹窗只露出页头。:global 生成不带 data-v 的选择器，才是这里要的。
 */
:global(.dbm-doc-preview-dialog .el-dialog__body) {
  padding: 0;
  overflow: hidden;
  height: 68vh;
}
.dbm-doc-preview-loading,
.dbm-doc-preview-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 12px;
  color: var(--el-text-color-secondary);
}
.dbm-doc-preview-iframe {
  width: 100%;
  height: 100%;
  border: none;
  background: #fff;
}
.dbm-sync-script-head {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dbm-sync-script {
  max-height: 220px;
  margin: 0;
  overflow: auto;
  padding: 10px;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.7;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  white-space: pre-wrap;
  word-break: break-all;
}

/* ER 图工作区：外壳样式全在 ErWorkspace 组件内，
   这里只管「页签里怎么占位」和「弹框里多高」 */
.dbm-er-workspace {
  height: 100%;
  min-height: 0;
}
/* 弹框正文去 padding：图要尽量撑满，四周留白交给对话框自身 */
.dbm-er-dialog :deep(.el-dialog__body) {
  padding: 8px 16px 0;
  overflow: hidden;
}
.dbm-er-dialog .dbm-er-workspace--dialog {
  height: 68vh;
  min-height: 0;
}
.dbm-er-cols {
  max-height: 360px;
  overflow-y: auto;
}
.dbm-er-col-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 8px;
  font-size: 13px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.dbm-er-col-name {
  font-family: var(--el-font-family-mono, monospace);
  min-width: 140px;
}
.dbm-er-col-type {
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.dbm-er-flag {
  padding: 0 6px;
  font-size: 11px;
  line-height: 17px;
  border-radius: var(--el-radius-xs, 4px);
}
.dbm-er-flag.pk {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.dbm-er-flag.null {
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}

/* 事务开关：开着时整条工具条染色。
   必要性：事务开着时所有写操作都**不会立刻落库**，
   而这一点除了这条提示之外没有任何界面证据 —— 用户会以为改动已经存了 */
.dbm-tx-switch.on {
  padding: 2px 8px;
  border-radius: var(--el-radius-sm, 6px);
  background: var(--el-color-warning-light-9, var(--el-fill-color-light));
  box-shadow: inset 0 0 0 1px var(--el-color-warning);
}

.dbm-colset { display: flex; flex-direction: column; gap: 8px; }
.dbm-colset-head { display: flex; align-items: center; gap: 8px; }
.dbm-colset-hint { font-size: 12px; color: var(--el-text-color-secondary); }
.dbm-colset-list {
  max-height: 360px;
  overflow-y: auto;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
}
.dbm-colset-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  cursor: pointer;
}
.dbm-colset-row:hover { background: var(--el-fill-color-light); }
/* 隐藏列留灰：勾的是「显示」，不显示的项要能一眼认出来 */
.dbm-colset-row.hidden .dbm-colset-name {
  color: var(--el-text-color-placeholder);
  text-decoration: line-through;
}
.dbm-colset-check { cursor: pointer; }
/* 「设置列宽」弹窗里的数字输入：宽度输入框固定 120px，
   否则每行的输入框会被 .dbm-spacer 挤到右边不齐。
   120 是算出来的：两边步进按钮各 28px + 边框，剩下的才给数字 ——
   96px 时「130」会被截成「13(」。 */
.dbm-colwidth-input { width: 120px; flex: none; }
.dbm-colset-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13px;
}
.dbm-colset-pin {
  padding: 2px 6px;
  font-size: 13px;
  line-height: 1.4;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  /* 未选中时压暗，避免满屏图钉抢注意力 */
  opacity: 0.3;
  filter: grayscale(1);
}
.dbm-colset-pin:hover:not(:disabled) { opacity: 0.7; }
.dbm-colset-pin.on {
  opacity: 1;
  filter: none;
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
  border-color: var(--el-color-primary);
}
.dbm-colset-pin:disabled { cursor: not-allowed; opacity: 0.15; }

/* 二进制 / 长文本格子：一行摘要，点开进内容查看器 */
.dbm-cell-blob {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 1px 6px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  max-width: 100%;
}
.dbm-cell-blob:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
.dbm-cell-blob-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 内容查看器 */
.dbm-blob { display: flex; flex-direction: column; gap: 10px; }
.dbm-blob-head { display: flex; align-items: center; gap: 8px; }
.dbm-blob-meta { font-size: 12px; color: var(--el-text-color-secondary); }
.dbm-blob-tabs { display: flex; align-items: center; gap: 6px; }
.dbm-blob-mode.re-button-group {
  padding: 0;
  gap: 6px;
  background: transparent;
}
.dbm-blob-mode :deep(.re-button-group__option) {
  min-height: 0;
  padding: 3px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-sm, 6px);
  box-shadow: none;
}
.dbm-blob-mode :deep(.re-button-group__option.is-active) {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
  box-shadow: none;
}
.dbm-blob-text {
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
}
.dbm-blob-hex {
  height: 320px;
  margin: 0;
  overflow: auto;
  padding: 10px;
  font-family: var(--el-font-family-mono, monospace);
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  word-break: break-all;
}
.dbm-blob-image {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 220px;
  max-height: 340px;
  overflow: auto;
  padding: 10px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  /* 图片在深色底上要有对比边界，否则透明 PNG 会「看不见」 */
  background-image:
    linear-gradient(45deg, var(--el-border-color-lighter) 25%, transparent 25%),
    linear-gradient(-45deg, var(--el-border-color-lighter) 25%, transparent 25%),
    linear-gradient(45deg, transparent 75%, var(--el-border-color-lighter) 75%),
    linear-gradient(-45deg, transparent 75%, var(--el-border-color-lighter) 75%);
  background-size: 16px 16px;
  background-position: 0 0, 0 8px, 8px -8px, -8px 0;
}
.dbm-blob-image img { max-width: 100%; max-height: 320px; }

/* 结果集里若有更新语句，它没有结果集；给一句说明而不是摆一张空表 */
.dbm-result-plain {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

/* 多结果集页签：只有脚本执行且有多条时才出现，单条执行不占这一行 */
.dbm-result-set-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}
.dbm-result-set-tab {
  padding: 3px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  white-space: nowrap;
}
.dbm-result-set-tab:hover { border-color: var(--el-color-primary); }
.dbm-result-set-tab.active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
}

/* 「打开 SQL 文件」的隐藏 input：不能用按钮直接选文件，必须走 input[type=file] 的 change */
.dbm-hidden-input { display: none; }

/* 查询历史面板：与结果区同层，点条目回填编辑器 */
.dbm-history {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-lg, 12px);
  padding: 10px;
  box-sizing: border-box;
}
.dbm-history-head { display: flex; align-items: center; gap: 8px; }
.dbm-history-list { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
.dbm-history-item {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 10px;
  align-items: baseline;
  padding: 6px 8px;
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  border: 1px solid transparent;
}
.dbm-history-item:hover {
  background: var(--el-fill-color-light);
  border-color: var(--el-border-color-lighter);
}
.dbm-history-time { font-size: 12px; color: var(--el-text-color-placeholder); font-variant-numeric: tabular-nums; }
.dbm-history-sql {
  font-size: 12px;
  font-family: var(--el-font-family-mono, monospace);
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-history-meta { font-size: 12px; color: var(--el-text-color-secondary); white-space: nowrap; }

/* SQL 模板面板（复用历史面板骨架；四列：时刻 | 名 | SQL 预览 | 删除） */
.dbm-tpl-item { grid-template-columns: auto auto 1fr auto; align-items: center; }
.dbm-tpl-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-color-primary);
  white-space: nowrap;
}
.dbm-tpl-del {
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  transition: color 0.15s;
}
.dbm-tpl-item:hover .dbm-tpl-del { color: var(--el-text-color-secondary); }
.dbm-tpl-del:hover { color: var(--el-color-danger); }

/* AI text2sql 弹窗 */
.dbm-ai-body { display: flex; flex-direction: column; gap: 10px; }
.dbm-ai-hint {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dbm-ai-ctx {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.dbm-ai-sql {
  margin: 0;
  padding: 10px 12px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  font-family: var(--el-font-family-mono, monospace);
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 320px;
  overflow: auto;
}

/* 参数弹窗里的变量行 */
.dbm-params-row code { font-family: var(--el-font-family-mono, monospace); }

/* 空态 */
.dbm-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.dbm-empty-icon { color: var(--el-text-color-placeholder); }
.dbm-empty-text { margin: 0; }

/* 首屏加载占位：放大转圈，让「正在加载」和「没有数据」在视觉上明确区分 */
.dbm-empty.dbm-boot-loading { gap: 16px; }
.dbm-spinner--lg {
  width: 26px;
  height: 26px;
  border-width: 2px;
}

/* 首屏加载失败：与空态同一套布局，只把图标与按钮区分出来 */
.dbm-empty.dbm-boot-error { gap: 12px; }
.dbm-empty.dbm-boot-error .dbm-empty-icon { color: var(--el-color-warning); }
.dbm-empty.dbm-boot-error .dbm-empty-text {
  max-width: 520px;
  text-align: center;
  line-height: 1.6;
  color: var(--el-text-color-regular);
}

/* 用户管理面板（users 页签） */
.dbm-users-view {
  flex: 1 1 auto;
  min-height: 0;
  padding: 10px 12px;
  overflow: auto;
}

/* 右键菜单样式已收口到通用组件 ReContextMenu（.re-ctx-*），本页不再自绘 */

/* 弹窗表单 */
.dbm-create-form { display: flex; flex-direction: column; gap: 14px; padding: 16px 20px 4px; }
.dbm-form-item { display: flex; flex-direction: column; gap: 6px; }
.dbm-form-item label { font-size: 13px; font-weight: 500; color: var(--el-text-color-regular); }

/* 单元格内联编辑 */
.dbm-cell-value {
  display: inline-block;
  padding: 2px 6px;
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  /* 有值的单元格必须是「正常字色 + 正常体」。
     以前整格套了斜体灰字，导致正常数据也看着像占位符 ——
     灰色斜体只留给 null / 空串（见下面两条）。 */
  color: var(--el-text-color-primary);
  font-style: normal;
  transition: background 0.15s ease;
}
.dbm-cell-value:hover { background: var(--el-color-primary-light-9); }
/* 主键列用品牌色区分（可直接编辑，不再是禁用态） */
.dbm-cell-pk { color: var(--el-color-primary); font-weight: 600; }
/* NULL 与「空字符串」共用同一套弱化样式：它们都是「没有可用内容」，
   但又必须能互相区分（文案不同：null / 空字符串）。 */
.dbm-cell-null,
.dbm-cell-empty {
  color: var(--el-text-color-placeholder);
  font-style: italic;
  font-size: 0.85em;
}
.dbm-cell-edit {
  margin: 0;
  padding: 0;
  background: var(--el-color-primary-light-9);
  /* 编辑框吃满整个格：ReInput 根是 display:contents（无盒），
     el-input 会自动铺到父盒宽度；左右 -4/-8 的负 margin 以前是
     想「出血」盖住格边框，实测反而留了一圈缝 —— 归零后贴边。 */
}
/* 编辑控件遵循 vxe 单元格尺寸与滚动补偿，不覆盖引擎的 width / padding。 */
.dbm-cell-edit :deep(.el-input),
.dbm-cell-edit :deep(textarea) { width: 100%; }
.dbm-cell-edit :deep(.el-input__inner),
.dbm-cell-edit :deep(textarea) { background: transparent; }

/* 编辑态一行：输入框吃满，右侧挂一个显式的 NULL 按钮（写 NULL 用） */
.dbm-cell-edit__row {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  min-width: 0;
}
.dbm-cell-edit__row > :first-child { flex: 1 1 auto; min-width: 0; }
/* 注意：类名不能叫 .dbm-cell-null —— 那是「值为 NULL 的单元格」已有的类，
   复用会把每个 NULL 格都渲染成按钮样式（本轮踩过）。 */
.dbm-cell-null-btn {
  flex: none;
  padding: 1px 6px;
  font-size: 10px;
  line-height: 16px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 3px;
  cursor: pointer;
}
.dbm-cell-null-btn:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
/* ✓ 保存 / × 取消：比 NULL 更窄一点，z 序不受 flex 影响，排在最右 */
.dbm-cell-save-btn,
.dbm-cell-cancel-btn {
  flex: none;
  padding: 1px 5px;
  font-size: 11px;
  line-height: 16px;
  font-weight: 600;
}
.dbm-cell-save-btn {
  color: var(--el-color-success);
  border-color: var(--el-color-success-light-5);
}
.dbm-cell-save-btn:hover {
  color: var(--el-color-white);
  background: var(--el-color-success);
  border-color: var(--el-color-success);
}
.dbm-cell-cancel-btn {
  color: var(--el-text-color-secondary);
}
.dbm-cell-cancel-btn:hover {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

/* 设计视图子页签（胶囊分段） */
.dbm-subtabs {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  background: var(--el-fill-color-light);
  /* 胶囊：koi 把 --el-radius-full 定成 8px（给 EP round 按钮用），套在这里会变方，
     所以刻意写死 9999px。 */
  border-radius: 9999px;
}
.dbm-subtab {
  padding: 3px 14px;
  /* 与页签同为导航名一档 13px（半像素 12.5 在两处都清掉） */
  font-size: 13px;
  color: var(--el-text-color-secondary);
  border-radius: 9999px;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.dbm-subtab:hover { color: var(--el-text-color-primary); }
.dbm-subtab.active {
  color: var(--el-color-primary);
  background: var(--el-bg-color);
  font-weight: 600;
  box-shadow: var(--el-box-shadow-light, none);
}
.dbm-col-actions { display: flex; gap: 8px; }

.dbm-auto-hint { font-size: 12px; color: var(--el-text-color-placeholder); }

/* ==================== 树：箭头 / 字段 / 类型 ==================== */
.dbm-arrow { flex: none; color: var(--el-text-color-placeholder); cursor: pointer; }
.dbm-root-icon { color: var(--el-color-primary); }
.dbm-pk-icon { color: var(--el-color-warning); }
.dbm-col-icon { color: var(--el-text-color-placeholder); }
/* 字段节点缩进：表节点 = 箭头(12) + gap(6) 之后才是图标，
   字段没有箭头，必须自己补上这段，否则字段图标会和表名/箭头撞在同一条竖线上 */
.dbm-column-node { padding-left: 26px; cursor: default; }
.dbm-column-node:hover { background: transparent; }
.dbm-tree-type {
  flex: none;
  margin-left: 6px;
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 11px;
  color: var(--el-text-color-placeholder);
}

/* ==================== 数据网格：模式开关 / 注释行 / 无总数分页 ==================== */
.dbm-spacer { flex: 1; }
.dbm-switch {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.dbm-hint { font-size: 12px; color: var(--el-text-color-placeholder); }
/* 表视图持久统计（行数 + 耗时）：紧贴翻页器右侧，弱化字号不抢主操作 */
.dbm-pager-stat {
  margin-left: 10px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  user-select: none;
}

/* 添加用户：权限多选网格 */
.dbm-user-grants { display: flex; flex-wrap: wrap; gap: 4px 16px; }
.dbm-user-grant { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; cursor: pointer; color: var(--el-text-color-regular); }
.dbm-simple-pager { display: inline-flex; align-items: center; gap: 8px; }

/* ============================================================
   索引列序 / 前缀长度（弹窗内）
   ============================================================ */
.dbm-idx-cols { display: flex; flex-direction: column; gap: 8px; width: 100%; }

/* 列序条：把「多选下拉里选出来的顺序」显式摊开，否则用户无法确认也不调整 */
.dbm-idx-order {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-lighter);
}
.dbm-idx-order-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-right: 2px;
}
.dbm-idx-order-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px 2px 2px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-radius-xs, 4px);
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 12px;
  background: var(--el-bg-color);
}
/* 序号圆点：让列序一眼可辨，不靠数组下标的隐式约定 */
.dbm-idx-order-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  font-size: 11px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
/* 列序的上下移按钮：用原生 button 承载，图标只是装饰。
   原生 button 自带边框/背景/内边距，不重置就会在标签里出现一个灰色小块，
   且 disabled 态也需要真正禁用（图标元素做不到）。 */
.dbm-idx-order-move {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--el-radius-xs, 4px);
  background: transparent;
  cursor: pointer;
  color: var(--el-text-color-placeholder);
}
.dbm-idx-order-move:hover:not(:disabled) {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-7);
  background: var(--el-color-primary-light-9);
}
.dbm-idx-order-move:disabled { cursor: not-allowed; opacity: 0.35; }

.dbm-idx-prefix { display: flex; flex-direction: column; gap: 6px; width: 100%; }
.dbm-idx-prefix-row { display: flex; align-items: center; gap: 8px; }
.dbm-idx-prefix-name { flex: 1; font-size: 12px; }

.dbm-pk-hint {
  margin-bottom: 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

/* ============================================================
   导入 / 导出向导
   ============================================================ */
.dbm-import { display: flex; flex-direction: column; gap: 12px; padding: 14px 18px 4px; }

/* 步骤条：编号圆点 + 标题 */
.dbm-import-step { display: flex; align-items: center; gap: 8px; }
.dbm-import-step-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--el-color-primary);
  color: #fff;
  font-size: 12px;
  line-height: 1;
}
.dbm-import-step-title { font-size: 13px; font-weight: 600; color: var(--el-text-color-primary); }

/* 原生 file input 藏起来，由按钮触发（ReUpload 不在组件库里） */
.dbm-file-input { display: none; }
.dbm-import-file { font-size: 13px; color: var(--el-text-color-regular); }
.dbm-import-file em { font-style: normal; color: var(--el-text-color-placeholder); font-size: 12px; }

/* 参数行：横向铺开，窄屏自动换行 */
.dbm-import-params {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px 18px;
}
.dbm-import-params .dbm-form-item { flex-direction: row; align-items: center; gap: 8px; }
.dbm-import-params .dbm-form-item label { white-space: nowrap; }

.dbm-import-preview-hint { padding: 20px 0; text-align: center; color: var(--el-text-color-placeholder); font-size: 13px; }
.dbm-import-preview { display: flex; flex-direction: column; gap: 8px; }
.dbm-import-preview-head {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--el-text-color-regular);
}

/* 映射单元：源列 → 目标列下拉 */
.dbm-mapping-cell { display: flex; align-items: center; gap: 6px; }
.dbm-mapping-src {
  flex: 1;
  min-width: 0;
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-mapping-arrow { color: var(--el-text-color-placeholder); }

.dbm-danger-hint { font-size: 12px; color: var(--el-color-danger); }

/* ============================================================
   数据库对象（存储过程 / 函数 / 触发器 / 事件）
   ============================================================ */
/* 分类节点上的「新建」小按钮：hover 才显形，避免树里全是图标 */
.dbm-tree-add { opacity: 0; cursor: pointer; color: var(--el-text-color-placeholder); }
.dbm-tree-node:hover .dbm-tree-add { opacity: 1; }
.dbm-tree-add:hover { color: var(--el-color-primary); }
/* 某类对象读不到时的提示（权限不足 / 内核无此概念） */
.dbm-tree-hint {
  padding: 4px 8px 4px 28px;
  font-size: 12px;
  color: var(--el-color-warning);
  word-break: break-all;
}

.dbm-object-view { display: flex; flex-direction: column; gap: 10px; padding: 10px 12px; }
.dbm-object-toolbar { display: flex; align-items: center; gap: 10px; }
.dbm-object-editor { font-size: 13px; line-height: 1.6; }

/* 导入结果与错误报告 */
.dbm-import-result {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  background: var(--el-fill-color-lighter);
}
.dbm-import-result-head { font-size: 13px; color: var(--el-text-color-regular); }
.dbm-import-errors {
  max-height: 140px;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dbm-import-errors-title { font-size: 12px; font-weight: 600; color: var(--el-color-danger); }
.dbm-import-error {
  font-family: var(--el-font-family-monospace, monospace);
  font-size: 12px;
  color: var(--el-text-color-secondary);
  word-break: break-all;
}

/* 顶栏「过滤」入口：普通按钮形态，过滤生效时描边点亮 + 条件计数徽标。
   数据被筛过这件事仍摆在明面上，但不自动弹开任何界面打断浏览。 */
.dbm-filter-trigger {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--el-border-color);
  border-radius: var(--radius-sm, 6px);
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  transition:
    color 0.2s var(--ease-out, ease),
    border-color 0.2s var(--ease-out, ease),
    background-color 0.2s var(--ease-out, ease);
}
.dbm-filter-trigger:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5, var(--el-color-primary));
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
}
.dbm-filter-trigger:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.dbm-filter-trigger.is-active {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
}
.dbm-filter-trigger__count {
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/* 当前页查找：复用 ReSearch 的字段/动作插槽，保持为夹在过滤条与网格间的窄栏。 */
.dbm-find-bar {
  height: 32px;
  margin: 0 14px 4px !important;
  padding: 0 8px !important;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-sm, 6px);
  background: var(--el-fill-color-light);
}
.dbm-find-bar :deep(.koi-search__topbar) { display: none; }
.dbm-find-bar :deep(.koi-search__body) { align-items: center; gap: 6px; height: 100%; }
.dbm-find-bar :deep(.koi-search__fields) {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  min-width: 0;
  gap: 6px;
}
.dbm-find-bar :deep(.koi-search__actions) { align-items: center; gap: 6px; }
.dbm-find-icon { flex: none; color: var(--el-text-color-secondary); }
.dbm-find-input-wrap { display: flex; flex: 1 1 auto; align-items: center; min-width: 0; gap: 6px; }
.dbm-find-input-wrap :deep(.el-input) { flex: 1 1 auto; width: 100%; min-width: 0; }
.dbm-find-count {
  flex: none;
  min-width: 42px;
  text-align: right;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-secondary);
}
/* 命中的单元格：暖色底 + 内描边，和「主键/选中」区分开 */
.dbm-cell-hit {
  background: var(--el-color-warning-light-7);
  box-shadow: inset 0 0 0 1px var(--el-color-warning);
  border-radius: 3px;
}
/* 已生效条件数：用户得知道「现在看到的行是被筛过的」 */
.dbm-filter-badge {
  flex: none;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
  border: 1px solid var(--el-color-primary-light-7, var(--el-border-color-lighter));
  border-radius: var(--el-radius-sm, 6px);
  padding: 1px 7px;
  white-space: nowrap;
}
/* 全空列折叠提示：可点开列显示设置恢复，所以要有可点的光标 */
.dbm-autohide-badge { cursor: pointer; }
.dbm-autohide-badge:hover { background: var(--el-color-primary-light-8, var(--el-fill-color)); }

/* 高级筛选行编辑（数据过滤抽屉内） */
.dbm-filter-list { display: flex; flex-direction: column; gap: 10px; max-height: 52vh; overflow: auto; }
.dbm-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.dbm-filter-row .dbm-mono { width: 150px; }
.dbm-filter-novalue {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  width: 150px;
}
.dbm-sel-count { flex: none; font-size: 12px; color: var(--el-text-color-secondary); }

/* 数据过滤抽屉：WHERE / 全表搜索 / 高级筛选三个条件区 + 已生效条件 chips。
   抽屉内容经 teleport 仍带本组件 scoped 属性，以下规则可直接命中。 */
.dbm-filter-drawer {
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.dbm-filter-sec {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dbm-filter-sec__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.dbm-filter-sec__title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.dbm-filter-sec__hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
/* ReInput 根是 display:contents（无盒）：宽度落在外层 wrapper 上才生效 */
.dbm-filter-where,
.dbm-filter-search {
  display: block;
}
.dbm-filter-where :deep(.el-input),
.dbm-filter-search :deep(.el-input) { width: 100%; }
/* 全表搜索：放大镜绝对定位在输入框内左侧，输入框让出左内边距 */
.dbm-filter-search { position: relative; }
.dbm-filter-search__icon {
  position: absolute;
  left: 9px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--el-text-color-placeholder);
  pointer-events: none;
}
.dbm-filter-search :deep(.el-input__wrapper) { padding-left: 30px; }
/* 已生效条件 chips：可单独移除，移除即重查 */
.dbm-filter-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.dbm-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 3px 8px;
  border: 1px solid var(--el-color-primary-light-7, var(--el-border-color-lighter));
  border-radius: 999px;
  background: var(--el-color-primary-light-9, var(--el-fill-color-light));
  color: var(--el-color-primary);
  font-size: 12px;
}
.dbm-filter-chip__text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
}
.dbm-filter-chip__close {
  flex: none;
  cursor: pointer;
  border-radius: 50%;
  transition: background-color 0.2s var(--ease-out, ease);
}
.dbm-filter-chip__close:hover { background: var(--el-color-primary-light-7, var(--el-fill-color)); }
.dbm-filter-footer-spacer { flex: 1 1 auto; }

.dbm-view-icon { color: var(--metric-net, var(--el-color-info)); }
.dbm-cell-box { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
/* 行内附注（列注释）：是「解释」不是「数据」，所以弱化成灰色斜体，
   否则和数据值同色同体，扫一列时会把它读成值的一部分。 */
.dbm-cell-comment {
  font-size: 11px;
  font-style: italic;
  color: var(--el-text-color-placeholder);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ==================== 表头（恒走插槽） ====================
   字段名 + 排序箭头一行放完；悬浮提示由 title 承载（见 headerTip）。 */
.dbm-header-main {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  max-width: 100%;
}
.dbm-header-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-sort-icon {
  flex: none;
  width: 9px;
  font-size: 10px;
  line-height: 1;
  color: var(--el-color-primary);
  opacity: 0.85;
  transition: opacity 0.15s ease;
}
/* 未排序列：箭头占位但透明；表头 hover 时淡显，表示「这列可排」。
   排序中的列永远实显（is-idle 不挂），hover 也不变 —— 状态与能力两种信息不互相覆盖。 */
.dbm-sort-icon.is-idle {
  opacity: 0;
}
.re-table .vxe-header--column:hover .dbm-sort-icon.is-idle,
.dbm-header-main:hover .dbm-sort-icon.is-idle {
  opacity: 0.38;
}
/* 表头补充行（注释 / 类型）：字段名恒在第一行，这两行是附加信息，
   小一号、弱化颜色，且单独截断 —— 不参与字段名的省略号计算。
   两者可同时出现，注释在上、类型在下（类型是元数据，放最后一行不碍扫读）。 */
.dbm-header-sub {
  margin-top: 1px;
  font-size: 11px;
  line-height: 1.25;
  color: var(--el-text-color-placeholder);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-header-type {
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  opacity: 0.85;
}

/* ==================== 表设计网格 ====================
   列网格已收口到 components/console/DesignColumnGrid.vue（与「新建表」弹窗同一份实现），
   原来这里那套 .dbm-dgrid-* 手写 grid 样式随模板块一并删除，避免留下会误导人的死样式。 */
.dbm-mono .el-input__inner {
  font-family: var(--el-font-family-mono, ui-monospace, SFMono-Regular, Consolas, monospace);
  font-size: 12px;
}

/* ==================== SQL 编辑器 ==================== */
.dbm-sql-component { margin-top: 2px; }

/* ==================== 复制任务浮层的动作按钮 ====================
   浮层本体是 packages/ui 的 ReProcessTask（右下角、可最小化、终端流水），
   这里只给插槽里的业务动作补样式：取消 / 重试 / 查看目标表。 */
.dbm-copy-act {
  flex: 1;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: color 0.15s ease-out, border-color 0.15s ease-out, background-color 0.15s ease-out;
}
.dbm-copy-act:hover:not(:disabled) {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.dbm-copy-act:disabled {
  cursor: default;
  opacity: 0.6;
}
.dbm-copy-act.primary {
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
  color: var(--el-color-white);
}
.dbm-copy-act.primary:hover:not(:disabled) {
  background: var(--el-color-primary-light-3);
  border-color: var(--el-color-primary-light-3);
  color: var(--el-color-white);
}

/* ============================================================
   视觉增强层：只改观感，不动结构 / 交互 / 验收套件的选择器契约
   ============================================================ */
/* 表页签的 hero 表名：左侧一根主色短条做锚点，工具条一眼能找到当前表 */
.dbm-table-name {
  position: relative;
  padding-left: 10px;
}
.dbm-table-name::before {
  content: "";
  position: absolute;
  left: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 14px;
  border-radius: 2px;
  background: var(--el-color-primary);
}
/* 页签选中态：补一条底部主色条，与树的选中条同一套语言 */
.dbm-tab.active { box-shadow: inset 0 -2px 0 var(--el-color-primary); }
/* 网格：ReTable 自带 13.5px 是半像素字号，100% 缩放下字重会被舍入成 13 / 14 不定，
   数据行看起来忽粗忽细；这里统一到 13px（与页签、树里的对象名同档）。
   行高不在这里管 —— vxe 走 32px 内联值，CSS 覆盖不动（见 ReTable 内注释）。 */
.dbm-table-view :deep(.vxe-table) { font-size: 13px; }
/* 表头底色不在这里管：ReTable 已用 !important 的 fill-color-lighter → extra-light 渐变，
   应用层覆写只会变成死代码（实测 background-color 仍是 transparent）。 */
/* 分页数字与数据源 chip 用等宽数字，翻页时不左右抖 */
.dbm-pager-bar :deep(.el-pager li) { font-variant-numeric: tabular-nums; }
.dbm-ds-chip { font-variant-numeric: tabular-nums; }
/* 树滚动条收细，长清单不抢视线 */
.dbm-tree::-webkit-scrollbar { width: 8px; height: 8px; }
.dbm-tree::-webkit-scrollbar-track { background: transparent; }
.dbm-tree::-webkit-scrollbar-thumb {
  background: var(--el-border-color);
  border-radius: 4px;
}
.dbm-tree::-webkit-scrollbar-thumb:hover { background: var(--el-text-color-disabled); }

/* ============================================================
   IDE 布局皮肤（koi 令牌）
   结构：顶部活动图标 + 资源管理器 + 页签 + 编辑器区 + 状态栏。
   颜色全部走系统 koi 变量（--bg-* / --border-* / --text-* / --brand-* /
   --status-* / --shadow-* / --scroll-thumb），不新增页面私有色值。
   只作用于本控制台根节点；弹窗/抽屉被 Teleport 到 body，仍走应用主题。
   ============================================================ */
.dbm {
  gap: 0;
  padding: 0;
  /* 与 Winc 画布同底（--ws-card），避免底部/网格区域仍是纯白 --bg-container 的色差 */
  background: var(--el-card-bg-color, var(--ws-card));
  color: var(--text-primary);
  /* vxe 只读 --vxe-ui-* 变量；在 .dbm 上声明后，表格按最近祖先解析到 koi 值 */
  --vxe-ui-layout-background-color: var(--el-card-bg-color, var(--ws-card));
  --vxe-ui-font-color: var(--text-primary);
  --vxe-ui-font-primary-color: var(--text-primary);
  --vxe-ui-font-lighten-color: var(--text-secondary);
  --vxe-ui-font-darken-color: var(--text-primary);
  --vxe-ui-font-disabled-color: var(--text-tertiary);
  --vxe-ui-input-border-color: var(--border-default);
  --vxe-ui-base-popup-border-color: var(--border-default);
  --vxe-ui-table-border-color: var(--border-default);
  --vxe-ui-table-header-background-color: var(--el-card-bg-color, var(--ws-card));
  --vxe-ui-table-header-font-color: var(--text-primary);
  --vxe-ui-table-row-hover-background-color: var(--bg-hover);
  --vxe-ui-table-row-striped-background-color: color-mix(in srgb, var(--text-primary) 3%, var(--bg-elevated));
  --vxe-ui-table-row-hover-striped-background-color: var(--bg-hover);
  --vxe-ui-table-row-current-background-color: color-mix(in srgb, var(--brand-500) 16%, var(--bg-elevated));
  --vxe-ui-table-row-hover-current-background-color: color-mix(in srgb, var(--brand-500) 24%, var(--bg-elevated));
  --vxe-ui-table-column-hover-background-color: var(--bg-hover);
  --vxe-ui-table-column-current-background-color: color-mix(in srgb, var(--brand-500) 16%, var(--bg-elevated));
  --vxe-ui-table-cell-area-background-color: color-mix(in srgb, var(--brand-500) 16%, transparent);
  --vxe-ui-table-cell-area-border-color: var(--brand-500);
  --vxe-ui-table-cell-active-area-background-color: color-mix(in srgb, var(--brand-500) 24%, transparent);
  --vxe-ui-table-cell-active-area-border-color: var(--brand-500);
  --vxe-ui-loading-background-color: color-mix(in srgb, var(--bg-container) 65%, transparent);
  /* ReTable 令牌跟随 IDE 皮肤（表头底色 / 斑马纹 / 边框 / 行悬停） */
  --rt-bg-header: var(--bg-container);
  --rt-bg-strip: color-mix(in srgb, var(--text-primary) 3%, var(--bg-elevated));
  --rt-border: var(--border-default);
  --rt-bg-row-hover: var(--bg-hover);
}

/* ---------- 顶栏：活动图标行（对齐截图左上角） ---------- */
.dbm .dbm-toolbar {
  flex: none;
  flex-wrap: nowrap;
  justify-content: flex-start;
  align-items: center;
  gap: 6px;
  min-height: 35px;
  padding: 0 8px;
  border: 0;
  border-bottom: 1px solid var(--border-default);
  border-radius: 0;
  background: var(--bg-container);
  box-shadow: none;
  transition: none;
  /* IDE 顶栏保持单行：空间不足时横向滚动，不把工具条撑成两行 */
  overflow-x: auto;
  overflow-y: hidden;
}
.dbm .dbm-toolbar-left,
.dbm .dbm-toolbar-right { flex-wrap: nowrap; }
/* 覆盖 .re-surface--dense:hover 的浅色悬停底色 */
.dbm .dbm-toolbar:hover {
  background: var(--bg-container);
  box-shadow: none;
}
.dbm-ide-actions {
  display: flex;
  align-items: center;
  flex: none;
}
.dbm-ide-actions__spacer { width: 10px; }
.dbm-ide-actions :deep(.rs-btn) {
  width: 26px;
  height: 26px;
  min-width: 26px;
  margin: 0 1px;
  border-color: transparent;
  border-radius: 4px;
  background: transparent;
  color: var(--text-primary);
  transition: background var(--duration-fast) var(--ease-out), color var(--duration-fast) var(--ease-out);
}
.dbm-ide-actions :deep(.rs-btn:hover) {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.dbm-toolbar > .dbm-toolbar-right { margin-left: auto; }
/* 左侧簇按内容定宽：空间不足时由顶栏横向滚动，避免被右侧簇挤压/覆盖 */
.dbm .dbm-toolbar-left { flex: none; }
/* 顶栏里的工具按钮压到 26px，和活动图标同一基线 */
.dbm-toolbar :deep(.rs-btn) {
  height: 26px;
  min-height: 26px;
  margin: 0 1px;
  border-color: transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--text-primary);
  font-size: 12px;
}
.dbm-toolbar :deep(.rs-btn:hover) {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.dbm-toolbar :deep(.rs-btn--primary) {
  border-color: transparent;
  background: var(--brand-500);
  color: var(--text-inverse);
}
.dbm-toolbar :deep(.rs-btn--danger) { color: var(--status-error); }
/* 活动图标：当前态用主色图标，不铺主色块（放在工具条规则之后覆盖） */
.dbm-ide-actions :deep(.rs-btn--primary),
.dbm-ide-actions :deep(.rs-btn--primary:hover) {
  border-color: transparent;
  background: transparent;
  color: var(--brand-500);
}
.dbm-toolbar-sep { background: var(--border-default); }

/* 面包屑：数据源 › 库.表 */
.dbm-crumbs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  min-width: 0;
  font-size: 12px;
  color: var(--text-secondary);
}
.dbm-crumb {
  flex: none;
  min-width: 0;
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-crumb--current { color: var(--text-primary); }
.dbm-crumb-sep { color: var(--text-tertiary); }
.dbm-table-name {
  padding-left: 0;
  font-weight: 400;
  font-size: 12px;
  color: var(--text-primary);
}
.dbm-table-name::before { display: none; }
.dbm-ds-chip {
  border: 1px solid var(--border-default);
  border-radius: 3px;
  background: transparent;
  color: var(--text-secondary);
}
.dbm-tx-chip {
  border: 1px solid color-mix(in srgb, var(--status-warning) 55%, transparent);
  border-radius: 3px;
  background: color-mix(in srgb, var(--status-warning) 14%, transparent);
  color: var(--status-warning);
}

/* ---------- 左侧资源管理器 ---------- */
.dbm-body { gap: 0; }
.dbm-sidebar {
  width: 100%;
  height: 100%;
  min-height: 0;
  border: 0;
  border-right: 0;
  border-radius: 0;
  box-shadow: none;
  background: var(--bg-fill);
}
.dbm-explorer-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  height: 30px;
  padding: 0 8px 0 16px;
  color: var(--text-primary);
  font-size: 13px;
}
.dbm-explorer-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-explorer-actions {
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease-out);
}
.dbm-explorer-head:hover .dbm-explorer-actions,
.dbm-explorer-head:focus-within .dbm-explorer-actions { opacity: 1; }
.dbm-explorer-actions :deep(.rs-btn) {
  width: 22px;
  height: 22px;
  min-width: 22px;
  margin: 0;
  border-color: transparent;
  border-radius: 3px;
  background: transparent;
  color: var(--text-secondary);
}
.dbm-explorer-actions :deep(.rs-btn:hover) {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.dbm-tree-head {
  padding: 2px 12px 8px;
  border-bottom: 0;
  background: transparent;
}
/* 数据源清单失败提示条（软降级：默认主数据源照常可用） */
.dbm-ds-warn {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: none;
  margin: 0 12px 6px;
  padding: 6px 8px;
  border: 1px solid var(--sev-p2-border);
  border-radius: var(--el-radius-md, 8px);
  background: var(--sev-p2-bg);
  color: var(--sev-p2-text);
  font-size: 12px;
  line-height: 1.4;
}
.dbm-ds-warn__icon { flex: none; }
.dbm-ds-warn__text {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-ds-warn__retry {
  flex: none;
  padding: 0 6px;
  border: 1px solid currentColor;
  border-radius: var(--el-radius-sm, 6px);
  background: transparent;
  color: inherit;
  font-family: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}
.dbm-ds-warn__retry:hover:not(:disabled) { background: color-mix(in srgb, currentColor 12%, transparent); }
.dbm-ds-warn__retry:disabled { opacity: 0.55; cursor: default; }
.dbm-tree-search {
  height: 26px;
  padding: 0 8px;
  border-color: var(--bg-fill);
  border-radius: 2px;
  background: var(--bg-fill);
}
.dbm-tree-search:hover { border-color: var(--border-default); }
.dbm-tree-search:focus-within,
.dbm-tree-search.is-active {
  border-color: var(--brand-500);
  background: var(--bg-fill);
  box-shadow: none;
}
.dbm-tree-search__icon { color: var(--text-tertiary); }
.dbm-tree-search:focus-within .dbm-tree-search__icon,
.dbm-tree-search.is-active .dbm-tree-search__icon { color: var(--text-primary); }
.dbm-tree-search__input { color: var(--text-primary); }
.dbm-tree-search__input::placeholder { color: var(--text-tertiary); }
.dbm-tree-search__clear:hover { background: var(--bg-hover); color: var(--text-primary); }
.dbm-tree { padding: 2px 0 12px; }
.dbm-tree-node {
  min-height: 22px;
  padding: 0 8px 0 6px;
  gap: 6px;
  border-radius: 0;
  color: var(--text-primary);
}
.dbm-tree-node:hover { background: var(--bg-hover); }
.dbm-tree-node.active {
  background: color-mix(in srgb, var(--brand-500) 16%, var(--bg-container));
  box-shadow: none;
}
.dbm-tree-node.active:hover { background: color-mix(in srgb, var(--brand-500) 24%, var(--bg-container)); }
.dbm-tree-node.active .dbm-tree-label {
  color: var(--text-primary);
  font-weight: 400;
}
.dbm-tree-label { color: var(--text-primary); }
.dbm-tree-count,
.dbm-tree-type,
.dbm-tree-remark { color: var(--text-tertiary); }
.dbm-object-category-node.is-first { border-top-color: var(--border-default); }
.dbm-tree::-webkit-scrollbar-thumb { background: var(--scroll-thumb); }
.dbm-tree::-webkit-scrollbar-thumb:hover { background: var(--scroll-thumb-hover); }

/* ---------- 右侧编辑器区 ---------- */
.dbm-content {
  border: 0;
  border-radius: 0;
  box-shadow: none;
  background: var(--bg-elevated);
}
.dbm-tabs {
  align-items: stretch;
  gap: 0;
  height: 35px;
  padding: 0;
  border-bottom: 1px solid var(--border-default);
  background: var(--bg-fill);
  overflow-x: auto;
  overflow-y: hidden;
}
.dbm-tab {
  height: 35px;
  padding: 0 10px 0 12px;
  gap: 8px;
  border: 0;
  border-right: 1px solid var(--border-default);
  border-radius: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
}
.dbm-tab:hover {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
.dbm-tab.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-weight: 400;
  box-shadow: inset 0 1px 0 var(--brand-500);
}
.dbm-tab .dbm-tab-close { opacity: 0; pointer-events: none; }
.dbm-tab:hover .dbm-tab-close,
.dbm-tab.active .dbm-tab-close { opacity: 0.8; pointer-events: auto; }
.dbm-tab-close:hover { color: var(--text-primary); }
.dbm-tabs :deep(.dbm-tab-add) {
  width: 35px;
  height: 35px;
  min-width: 35px;
  margin: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--text-secondary);
}
.dbm-tabs :deep(.dbm-tab-add:hover) {
  background: var(--bg-elevated);
  color: var(--text-primary);
}
/* 编辑器区：网格贴边；查询视图保留一点阅读留白 */
.dbm-table-view { padding: 0; gap: 0; }
.dbm-query-view { padding: 8px 10px; gap: 8px; }
.dbm-design-view,
.dbm-object-view,
.dbm-users-view { padding: 10px 12px; }
.dbm-empty { background: var(--bg-elevated); }
.dbm-empty-text { color: var(--text-secondary); }
.dbm-empty-icon { color: var(--text-tertiary); }
.dbm-hint { color: var(--text-tertiary); }

/* 表格（表数据 / 设计网格 / 查询结果共用）：表头 / 斑马纹 / 选中行 */
.dbm :deep(.re-table) {
  --rt-padding: 0;
  /* 2026-12-21 九轮：圆角恢复为 koi 卡片圆角（全局圆角口径），不再拍平为 0 */
  --rt-radius: var(--radius-lg);
  --rt-radius-md: var(--radius-md);
  /* 与画布同底：el-card 变量（亮色 #fbfbff / 暗色 #141414），不再写死 --bg-elevated（暗色偏亮） */
  background: var(--el-card-bg-color, var(--ws-card));
}
.dbm :deep(.vxe-table) {
  font-size: 12px;
  border-radius: 0;
  /* ReTable 在 .re-table .vxe-table 上重设了 hover 变量；这里按 IDE 皮肤统一回 --bg-hover */
  --vxe-ui-table-row-hover-background-color: var(--bg-hover);
}
.dbm :deep(.vxe-table--header-wrapper) { background: var(--bg-container); }
.dbm :deep(.vxe-header--column) {
  background-color: var(--bg-container);
  color: var(--text-primary);
}
.dbm :deep(.vxe-body--row.row--hover > .vxe-body--column) {
  background-color: var(--bg-hover);
}
.dbm :deep(.vxe-table--striped tr.vxe-body--row:nth-child(even) > .vxe-body--column) {
  background-color: var(--bg-fill);
}
.dbm :deep(.vxe-table--striped tr.vxe-body--row.row--hover > .vxe-body--column) {
  background-color: var(--bg-hover);
}
.dbm :deep(.vxe-table--render-default .vxe-table--border-line) {
  border-color: var(--border-default);
}

/* ---------- Winc 工作台承载（DsWincWorkbench）后的局部配套 ---------- */
.dbm-main {
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
/* 原 dbm-toolbar 成为编辑器动作工具条：与 Winc 画布同底、1px 分隔线、无圆角无投影 */
.dbm-main > .dbm-toolbar {
  flex: none;
  align-items: center;
  min-height: 40px;
  margin: 0;
  padding: 4px 10px;
  background: var(--el-card-bg-color, var(--ws-card));
  border: 0;
  border-bottom: 1px solid var(--ws-border, var(--border-default));
  border-radius: 0;
  box-shadow: none;
}
.dbm-main > .dbm-content {
  flex: 1 1 0;
  height: auto;
  min-height: 0;
  background: var(--el-card-bg-color, var(--ws-card));
}
/* ReTable / vxe 画布与 Winc 同底：ReTable 默认 --rt-bg = --el-bg-color（纯白），
   在 JDBC 控制台里覆盖为 --ws-card（#fbfbfc），与侧栏 / 工具条 / 状态栏上方的画布一致，
   消除打开表后「网格纯白 vs 其它区域 off-white」的底部色差。 */
.dbm-main :deep(.re-table) {
  --rt-bg: var(--el-card-bg-color, var(--ws-card));
  --vxe-ui-layout-background-color: var(--el-card-bg-color, var(--ws-card));
  --vxe-ui-table-header-background-color: var(--el-card-bg-color, var(--ws-card));
}
.dbm-main :deep(.re-table--separated > .re-table__main),
.dbm-main .dbm-table-view {
  background: var(--el-card-bg-color, var(--ws-card));
}

/* ---------- 底部状态栏 ---------- */
.dbm-statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  height: 22px;
  padding: 0 8px;
  border-top: 1px solid var(--border-default);
  background: var(--bg-container);
  color: var(--text-secondary);
  font-size: 12px;
}
.dbm-statusbar__group {
  display: flex;
  align-items: center;
  min-width: 0;
}
.dbm-statusbar__item {
  display: inline-flex;
  align-items: center;
  height: 22px;
  max-width: 320px;
  padding: 0 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-statusbar__item.is-warning { color: var(--status-warning); }
.dbm-statusbar__item.is-error { color: var(--status-error); }

/* ---------- 大纲面板（ReLayout #panel） ---------- */
.dbm-outline {
  height: 100%;
  overflow: auto;
  padding: 2px 4px 6px;
}

.dbm-outline-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
}

.dbm-outline-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dbm-outline-type {
  flex: none;
  max-width: 55%;
  overflow: hidden;
  color: var(--text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dbm-outline-empty {
  margin: 8px 14px;
  color: var(--ws-text-dim, var(--text-tertiary));
  font-size: 12px;
  line-height: 1.6;
}

@media (prefers-reduced-motion: reduce) {
  .dbm-toolbar :deep(.rs-btn),
  .dbm-ide-actions :deep(.rs-btn),
  .dbm-explorer-actions :deep(.rs-btn),
  .dbm-tab {
    transition: none;
    transition-duration: 0ms !important;
    animation: none;
  }
}
</style>

<!-- 非 scoped：结构同步弹窗被 ReDialog Teleport 到 body，scoped 的 [data-v] 属性
     不会落到 .el-dialog 上（实测 .dbm-sync-dialog[data-v-xxx] 匹配不到），
     所以固定高度等穿透规则必须放这里（仅限本弹窗 class，不影响全局） -->
<style>
/* 弹窗主体固定高度：四步等高、内容区内滚、底部按钮始终可见（步骤切换高度不变） */
.dbm-sync-dialog .el-dialog__body {
  height: 58vh;
  min-height: 460px;
  padding: 12px 18px 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}
/* ReDialog 把 slot 又包了一层 .dialog-content-wrapper，默认是 display:block + overflow:auto
   —— 等于「方向条 + 中间内容 + 底部操作条」整块一起滚：差异项一多（实测 4545px）或视口矮
   （1440x800 及以下）时，底部按钮就被滚出可视区，永远看不到「比较 / 下一步 / 开始」。
   这里把它改成定高 flex 列且不自己滚，高度约束才能传到 .dbm-sync，
   中间的 .dbm-sync-body 才拿得到确定高度、overflow:auto 才真正生效。
   ⚠ 必须限定在本弹窗的 class 下：.dialog-content-wrapper 是全站 ReDialog 共用的。 */
.dbm-sync-dialog .dialog-content-wrapper {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
}

/* ==================== 字段备注 popover / 分页模式面板 ====================
   两者都由 Element Plus 渲染到 body（teleport），scoped 的 [data-v-xxx] 落不到
   弹层节点上，所以样式只能写在这个非 scoped 块里；
   再用 popper-class 限定作用域，不会影响页面其它地方。 */
.dbm-remark-popper.el-popover {
  padding: 10px 12px;
}
.dbm-remark-pop {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dbm-remark-pop__title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbm-remark-pop__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.dbm-pager-popper.el-popover {
  padding: 12px 14px;
}
.dbm-pager-config {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dbm-pager-config__title {
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--el-text-color-primary);
}
.dbm-pager-config__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.dbm-pager-config__label {
  font-size: 12px;
  color: var(--el-text-color-regular);
}
.dbm-pager-config__hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-placeholder);
}
</style>
