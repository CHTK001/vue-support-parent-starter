<template>
  <div class="pj">
    <div class="pj-body">
      <!-- 左侧：项目列表（rail 分组列表，双击行开日志；行内按钮选主机上的产物升级） -->
      <aside class="pj-rail" :class="{ 'is-collapsed': railCollapsed }" :style="{ '--pj-rail-width': railWidth + 'px' }">
            <!-- 折叠态：只留一条竖条，展开按钮压在底部 -->
            <div v-if="railCollapsed" class="rail-strip">
              <button type="button" class="rail-strip__count" title="展开项目列表" @click="toggleRail">
                <b>{{ visibleCount }}</b>
                <span>/{{ list.length }}</span>
              </button>
              <span class="rail-strip__dots">
                <i class="is-on" :title="`运行中 ${statusCounts.running}`" />
                <i class="is-off" :title="`已停止 ${statusCounts.stopped}`" />
              </span>
              <span class="rail-strip__gap"></span>
              <button type="button" class="rail-strip__toggle" title="展开项目列表" @click="toggleRail">
                <ReIcon name="ArrowRight" :size="13" />
              </button>
            </div>

            <!-- 头部：标题 + 计数 + 刷新/新增 -->
            <div v-show="!railCollapsed" class="rail-head">
              <div class="rail-head__row">
                <button type="button" class="rail-tool" title="返回发布管理" @click="goBack">
                  <ReIcon name="Back" :size="12" />
                </button>
                <span class="rail-head__title">项目列表</span>
                <span class="rail-head__count">{{ visibleCount }}<i>/{{ list.length }}</i></span>
                <span class="rail-head__gap"></span>
                <button type="button" class="rail-tool" title="刷新列表" :disabled="loading" @click="loadList">
                  <ReIcon name="Refresh" :size="12" />
                </button>
                <button type="button" class="rail-tool" title="绑定本机（该发布动作在本机执行，不经 SSH）" :disabled="bindingLocal" @click="bindLocalHost">
                  <ReIcon name="Monitor" :size="12" />
                </button>
                <button type="button" class="rail-tool is-primary" title="新增项目" @click="openCreateDialog">
                  <ReIcon name="Plus" :size="12" />
                </button>
              </div>
              <ReInput
                v-model="keyword"
                placeholder="搜索项目名称 / 路径 / 日志"
                clearable
                class="rail-head__search"
                prefix-icon="Search"
              />
              <div class="rail-filters">
                <button
                  v-for="f in statusFilters"
                  :key="f.key"
                  type="button"
                  class="rail-chip"
                  :class="{ 'is-active': statusFilter === f.key }"
                  @click="statusFilter = f.key"
                >
                  <span>{{ f.label }}</span>
                  <b>{{ f.count }}</b>
                </button>
              </div>
              <!-- 状态分布条：一眼看出「运行 / 停止 / 已发布 / 禁用」各占多少，不用逐个数字去比 -->
              <div v-if="list.length" class="rail-dist">
                <i
                  v-for="d in statusDistribution"
                  :key="d.key"
                  :class="`is-${d.key}`"
                  :style="{ flexGrow: d.count }"
                  :title="`${d.label} ${d.count} 个`"
                ></i>
              </div>
            </div>

            <!-- 分组列表：按状态分桶，空组保留占位 -->
            <ReScrollbar v-show="!railCollapsed" class="rail-list">
              <div v-for="g in groupedProjects" :key="g.key" class="rail-group">
                <button type="button" class="rail-group__head" @click="toggleGroup(g.key)">
                  <ReIcon :name="collapsedGroups.has(g.key) ? 'ArrowRight' : 'ArrowDown'" :size="11" />
                  <span class="rail-group__dot" :class="`is-${g.key}`"></span>
                  <span class="rail-group__name">{{ g.label }}</span>
                  <span class="rail-group__stat"><b>{{ g.items.length }}</b></span>
                </button>
                <template v-if="!collapsedGroups.has(g.key)">
                  <div
                    v-for="item in g.items"
                    :key="item.id"
                    class="rail-host"
                    :class="{
                      'is-active': selectedProject?.id === item.id,
                      'is-disabled': item.enabled === false,
                    }"
                    @click="onRowClick(item)"
                    @dblclick="handleViewLog(item)"
                    @contextmenu.prevent.stop="openContextMenu(item, $event)"
                  >
                    <span class="rail-host__os" :class="statusKey(item)">
                      <ProjectTypeIcon :name="displayIcon(item)" :size="18" />
                    </span>
                    <span class="rail-host__meta">
                      <b class="rail-host__name">{{ item.projectName }}</b>
                      <!-- 第二行给「类型 · 端口」：运行时长已提到第一行右侧，PID 收进悬停 -->
                      <span class="rail-host__sub">{{ railSubline(item) }}</span>
                    </span>
                    <span class="rail-host__right">
                      <span
                        v-if="statusKey(item) === 'running'"
                        class="rail-host__uptime"
                        :title="`PID ${item.pid || '—'} · 已运行 ${runtimeLabel(item)}`"
                      >{{ runtimeLabel(item) }}</span>
                      <span v-else-if="railState(item)" class="rail-host__state" :class="`is-${statusKey(item)}`">
                        {{ railState(item) }}
                      </span>
                    </span>
                    <!-- 行内操作：悬停浮出，不占常态宽度 -->
                    <span class="rail-host__ops">
                      <template v-if="item.enabled !== false && item.runtimeProcess !== false">
                        <button v-if="item.status !== 'running'" type="button" title="启动" @click.stop="handleStart(item)">
                          <ReIcon name="VideoPlay" :size="13" />
                        </button>
                        <template v-else>
                          <button type="button" title="停止" @click.stop="handleStop(item)">
                            <ReIcon name="VideoPause" :size="13" />
                          </button>
                          <button type="button" title="重启" @click.stop="handleRestart(item)">
                            <ReIcon name="RefreshRight" :size="13" />
                          </button>
                        </template>
                      </template>
                      <button v-if="item.enabled !== false" type="button" title="升级（选择主机上的产物）" @click.stop="openUpgradeDialog(item)">
                        <ReIcon name="Top" :size="13" />
                      </button>
                      <!-- 更多：与右键同一套菜单（含二级分组），不再维护第二份命令清单 -->
                      <button type="button" title="更多操作" @click.stop="openMenuForButton(item, $event)">
                        <ReIcon name="MoreFilled" :size="13" />
                      </button>
                    </span>
                  </div>
                </template>
              </div>

              <div v-if="!list.length" class="rail-empty">
                <ReIcon name="Files" :size="22" />
                <span>暂无项目，点击右上角「新增项目」创建</span>
                <ReButton type="primary" icon="Plus" :show-text="true" @click="openCreateDialog">新增项目</ReButton>
              </div>
              <div v-else-if="!visibleCount" class="rail-empty">
                <ReIcon name="Search" :size="22" />
                <span>没有符合筛选条件的项目，换个关键词或状态</span>
                <ReButton icon="Refresh" :show-text="true" @click="resetFilters">重置筛选</ReButton>
              </div>
            </ReScrollbar>

            <!-- 底部：状态统计 + 收起按钮 -->
            <div v-show="!railCollapsed" class="rail-foot">
              <div class="rail-foot__row">
                <span class="rail-foot__sum"><i class="is-on"></i>{{ statusCounts.running }}</span>
                <span class="rail-foot__sum"><i class="is-off"></i>{{ list.length - statusCounts.running }}</span>
              </div>
              <button type="button" class="rail-foot__fold" title="收起项目列表" @click="toggleRail">
                <ReIcon name="ArrowLeft" :size="12" />
              </button>
            </div>
          </aside>

          <!-- 分栏手柄：拖拽改左栏宽度，双击复位，偏好存本地 -->
          <ReRailSplit
            v-model:width="railWidth"
            class="pj-split"
            storage-key="projects.rail.width.v1"
            :default-width="268"
            label="拖拽调整项目列表宽度"
          />

          <!-- 右侧：多标签实时日志工作区 -->
          <section class="pj-workspace">
            <ReTabs
              v-model="activeWorkspaceTab"
              :tabs="workspaceTabs"
              closable
              show-close-all
              empty-text="点击左侧项目行查看系统信息；双击打开系统日志"
              :context-menu="workspaceTabMenu"
              @context-command="onWorkspaceTabCommand"
              @close="closeWorkspaceTab"
              @close-all="closeAllWorkspaceTabs"
            >
              <template #default="{ tab }">
                <ProjectLogColumn
                  v-if="logSessionByTab.get(tab.name)"
                  :key="tab.name"
                  v-model:auto-scroll="logSessionByTab.get(tab.name)!.autoScroll"
                  :project-id="logSessionByTab.get(tab.name)!.projectId"
                  :title="logSessionByTab.get(tab.name)!.projectName"
                  :source="logSessionByTab.get(tab.name)!.source"
                  :lines="logSessionByTab.get(tab.name)!.lines"
                  :notice="logSessionByTab.get(tab.name)!.notice"
                  :push-offline="logSessionByTab.get(tab.name)!.pushOffline"
                  @popup="openLogPopup(logSessionByTab.get(tab.name)!)"
                  @close="closeLogSession(logSessionByTab.get(tab.name)!)"
                />
                <ProjectInfoPanel
                  v-else-if="infoProjectOf(tab.name)"
                  :key="tab.name"
                  :project="infoProjectOf(tab.name)!"
                  :host-label="releaseHostLabel"
                  :endpoint="endpointCache[infoProjectOf(tab.name)!.id] || null"
                  :probing="!!probingIds[infoProjectOf(tab.name)!.id]"
                  :lib-count="libCountMap[infoProjectOf(tab.name)!.id] || 0"
                  :apm-label="apmLabelOf(infoProjectOf(tab.name)!)"
                  :apm-observable="hasObservableApm(infoProjectOf(tab.name)!)"
                  :can-log="!!infoProjectOf(tab.name)!.logPath"
                  :topology="topologyProjects"
                  @action="(c: string) => onInfoAction(infoProjectOf(tab.name)!, c)"
                  @topology-open="openProjectInfo"
                />
                <ApmWorkbench
                  v-else-if="apmProjectOf(tab.name)"
                  :key="`${tab.name}:${apmReloadSeq[Number(tab.name.slice(4))] ?? 0}`"
                  embedded
                  :initial-tab="apmInitialTabs[Number(tab.name.slice(4))] || 'services'"
                  :service="apmServiceOf(apmProjectOf(tab.name)!)"
                />
                <ProjectObservePanel
                  v-else-if="obsProjectOf(tab.name)"
                  :key="`${tab.name}:${obsReloadSeq[Number(tab.name.slice(4))] ?? 0}:${obsInitialOf(tab.name)}`"
                  :project-id="obsProjectOf(tab.name)!.id"
                  :project-name="obsProjectOf(tab.name)!.projectName"
                  :apm-service="apmServiceOf(obsProjectOf(tab.name)!)"
                  :initial-tab="obsInitialOf(tab.name)"
                />
                <HostFileManager
                  v-else-if="filesTabOf(tab.name)"
                  :key="`${tab.name}:${filesReloadSeq[Number(tab.name.slice(6))] ?? 0}`"
                  :host-id="releaseHostId"
                  :platform="hostPlatform"
                  :initial-path="filesTabOf(tab.name)!.initPath"
                />
                <!-- 部署拓扑：一台主机 + 挂在上面的全部项目，点节点可直接跳进它的系统信息 -->
                <ProjectTopology
                  v-else-if="tab.name === 'topo'"
                  :projects="topologyProjects"
                  :host-label="releaseHostLabel"
                  :active-id="selectedProject?.id ?? null"
                  @open="openProjectInfo"
                  @observe="openProjectObserve"
                />
              </template>
              <template #empty>
                <div class="pj-workspace-empty">
                  <div class="pj-workspace-empty-ic"><ReIcon name="InfoFilled" :size="26" /></div>
                  <div class="pj-workspace-empty-title">选中左侧项目查看系统信息</div>
                  <div class="pj-workspace-empty-sub">左键单击看系统信息；右键（或行尾「更多」）按「打开 / 观测与诊断 / 发布与运维 / 复制与导出」分组取入口；双击项目行直接打开系统日志</div>
                </div>
              </template>
            </ReTabs>

            <!-- 底部：激活日志页签项目的指标条（无激活页签时回退到左侧选中项目） -->
            <div v-if="metricsProject" class="pj-metrics-bar">
              <span class="pj-metrics-name" :title="metricsProject.projectName">{{ metricsProject.projectName }}</span>
              <span class="pj-metrics-chip" :class="`is-${statusKey(metricsProject)}`">
                <i class="pj-metrics-dot"></i>{{ statusLabel(metricsProject) }}
              </span>
              <!-- 状态灯并进条内：原来浮在右下角，和条上的端点信息隔着两层，看一处还得扫两处 -->
              <ReleaseStatusLights v-if="statusLights.length" inline :items="statusLights" />
              <span class="pj-metrics-sep"></span>
              <template v-if="statusKey(metricsProject) === 'running'">
                <span class="pj-metrics-seg">
                  <span class="pj-metrics-k">PID</span>
                  <span class="pj-metrics-v">{{ metricsProject.pid || '—' }}</span>
                </span>
                <span class="pj-metrics-sep"></span>
                <span class="pj-metrics-seg">
                  <span class="pj-metrics-k">运行</span>
                  <span class="pj-metrics-v">{{ runtimeLabel(metricsProject) }}</span>
                </span>
                <!-- 堆内存：探到才有，没探到不摆一个空位 -->
                <template v-if="metricsEndpoint?.heapUsedBytes">
                  <span class="pj-metrics-sep"></span>
                  <span class="pj-metrics-seg">
                    <span class="pj-metrics-k">堆</span>
                    <span class="pj-metrics-v">{{ formatSize(metricsEndpoint.heapUsedBytes) }}</span>
                  </span>
                </template>
              </template>
              <span v-else class="pj-metrics-note">{{ statusSub(metricsProject) }}</span>
              <!-- Swagger / Actuator 状态：由全局 SSE 的端点推送写入 endpointCache，无需重新打开面板 -->
              <template v-if="metricsEndpoint">
                <span class="pj-metrics-sep"></span>
                <span
                  v-for="ep in endpointChips"
                  :key="ep.key"
                  class="pj-metrics-ep"
                  :class="ep.tone"
                  :title="ep.title"
                >
                  <i class="pj-metrics-ep-dot"></i>{{ ep.label }}
                </span>
              </template>
              <!-- Actuator 可用时补一行运行态：健康状态 + 指标数（悬停看指标名） -->
              <template v-if="metricsEndpoint?.actuator && statusKey(metricsProject) === 'running'">
                <span class="pj-metrics-seg">
                  <span class="pj-metrics-k">健康</span>
                  <span class="pj-metrics-v">{{ metricsEndpoint.health || 'UP' }}</span>
                </span>
                <span class="pj-metrics-sep"></span>
                <el-popover placement="top" trigger="hover" :width="360" :show-after="120">
                  <template #reference>
                    <span class="pj-metrics-seg is-hover">
                      <span class="pj-metrics-k">指标</span>
                      <span class="pj-metrics-v">{{ metricsEndpoint.metricCount ?? 0 }} 项</span>
                    </span>
                  </template>
                  <div class="pj-metrics-pop">
                    <div class="pj-metrics-pop-title">
                      Actuator 指标（{{ metricsEndpoint.metricCount ?? 0 }}）
                    </div>
                    <div class="pj-metrics-pop-list">
                      <span v-for="m in (metricsEndpoint.metrics || []).slice(0, 24)" :key="m">{{ m }}</span>
                      <span v-if="!(metricsEndpoint.metrics || []).length" class="is-muted">后端未返回指标名</span>
                    </div>
                  </div>
                </el-popover>
                <span class="pj-metrics-sep"></span>
              </template>
              <!-- 变量摘要：有配置才出现，悬停看具体值（与「指标」同一套 popover 形态） -->
              <template v-for="v in metricsVarChips" :key="v.key">
                <span class="pj-metrics-sep"></span>
                <el-popover placement="top" trigger="hover" :width="420" :show-after="120">
                  <template #reference>
                    <span class="pj-metrics-seg is-hover">
                      <span class="pj-metrics-k">{{ v.label }}</span>
                      <span class="pj-metrics-v">{{ v.items.length }} 项</span>
                    </span>
                  </template>
                  <div class="pj-metrics-pop">
                    <div class="pj-metrics-pop-title">{{ v.label }}（{{ v.items.length }}）</div>
                    <div class="pj-metrics-pop-list">
                      <span v-for="(item, i) in v.items" :key="`${v.key}:${i}`" :title="item">{{ item }}</span>
                    </div>
                  </div>
                </el-popover>
              </template>
              <span class="pj-metrics-type" :title="typeLabel(metricsProject.projectType)">{{ typeLabel(metricsProject.projectType) }}</span>
            </div>
          </section>
        </div>

    <!-- 新增/编辑对话框 -->
    <ReDialog v-model="dialogVisible" :title="editingId != null ? '编辑项目' : '新增项目'" width="960px" :close-on-click-modal="false">
      <ReTab v-model="activeTab" :tabs="editTabs" class="edit-tab">
        <!-- 基础信息 -->
        <template #basic>
          <div class="tab-grid">
            <ReForm :model="form" label-position="top" class="tab-form">
              <ReFormItem label="项目名称" required>
                <ReInput v-model="form.projectName" placeholder="如：用户服务" style="width:100%" />
              </ReFormItem>
              <ReFormItem label="项目类型" required>
                <ReSelect v-model="form.projectType" placeholder="选择项目类型" style="width:100%">
                  <ReOption label="SpringBoot 单体" value="springboot" />
                  <ReOption label="FatJar" value="fatjar" />
                  <ReOption label="Git 源码部署" value="git" />
                  <ReOption label="分离式部署" value="separated" />
                  <ReOption label="模型" value="model" />
                  <ReOption label="静态页面" value="static" />
                  <ReOption label="Nginx" value="nginx" />
                  <ReOption label="Docker（Dockerfile 构建）" value="docker" />
                </ReSelect>
              </ReFormItem>
              <ReFormItem v-if="needsEntry" :label="form.projectType === 'docker' ? '容器名' : '主入口名称'" :required="mainEntryRequired">
                <ReInput v-model="form.mainEntry" :placeholder="entryPlaceholder" style="width:100%" />
              </ReFormItem>
              <!-- 多 JDK 并存：启动与 Git 构建都按项目指定的 JDK -->
              <ReFormItem v-if="showJavaSection" label="JDK 安装路径（可选，留空用 PATH 上的 java）">
                <ReInput v-model="form.jdkHome" placeholder="如 C:/jdk-17 或 /usr/lib/jvm/jdk-21" style="width:100%" />
                <div class="git-skip-hint">填 JDK 根目录或 bin 目录均可；启动脚本与 Maven 构建都会用这套 JDK</div>
              </ReFormItem>
              <!-- Git 源码部署：仓库与构建参数属于「项目类型」本身，随类型就地展开 -->
              <template v-if="showGitSection">
                <div class="git-tip">
                  <ReIcon name="GitBranch" class="git-tip-ic" />
                  <div>
                    <div class="git-tip-title">Git 源码构建</div>
                    <div class="git-tip-sub">
                      配置仓库后可在项目卡片上一键「从 Git 更新」：拉取最新代码 → Maven 构建 → 定位构建产物 → 备份并重启。
                      管理端无需预装 Maven，系统会自动检测并在缺失时下载。
                    </div>
                  </div>
                </div>
                <ReFormItem label="Git 仓库地址" :required="form.projectType === 'git'">
                  <ReInput
                    v-model="form.gitUrl"
                    placeholder="如 https://github.com/org/repo.git"
                    style="width:100%"
                  />
                </ReFormItem>
                <ReFormItem label="Git 分支">
                  <ReInput v-model="form.gitBranch" placeholder="默认 main" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="认证方式">
                  <ReSelect v-model="form.gitAuthType" style="width:100%">
                    <ReOption label="无认证（公开仓库）" value="none" />
                    <ReOption label="Token 认证（Personal Access Token）" value="token" />
                  </ReSelect>
                </ReFormItem>
                <ReFormItem v-if="form.gitAuthType === 'token'" label="访问令牌" required>
                  <ReInput
                    v-model="form.gitToken"
                    type="password"
                    show-password
                    placeholder="粘贴 Personal Access Token"
                    style="width:100%"
                  />
                </ReFormItem>
                <ReFormItem label="Maven 构建目标">
                  <ReInput
                    v-model="form.gitBuildGoals"
                    placeholder="逗号分隔，默认 clean,package"
                    style="width:100%"
                  />
                </ReFormItem>
                <ReFormItem label="跳过测试">
                  <el-switch v-model="form.gitSkipTests" />
                  <span class="git-skip-hint">构建时跳过单元测试，加快发布速度</span>
                </ReFormItem>
                <ReFormItem label="Maven 安装路径（可选，留空则自动检测 / 自动下载）">
                  <ReInput
                    v-model="form.mavenHome"
                    placeholder="如 /opt/maven 或 C:/apache-maven-3.9.9"
                    style="width:100%"
                  />
                </ReFormItem>
                <ReFormItem label="Maven 版本（自动下载时使用）">
                  <ReInput v-model="form.mavenVersion" placeholder="默认 3.9.9" style="width:100%" />
                </ReFormItem>
              </template>
              <ReFormItem label="项目地址" required>
                <ReInput v-model="form.projectPath" placeholder="如：/opt/app/user-service" style="width:100%">
                  <template #suffix>
                    <button
                      type="button"
                      class="pj-path-browse"
                      title="从主机文件管理选择目录"
                      @click="openPathPicker('projectPath')"
                    >
                      <ReIcon name="FolderOpened" :size="14" />
                    </button>
                  </template>
                </ReInput>
              </ReFormItem>
              <ReFormItem label="日志地址" required>
                <ReInput v-model="form.logPath" placeholder="如：/opt/app/user-service/logs/app.log" style="width:100%">
                  <template #suffix>
                    <button
                      type="button"
                      class="pj-path-browse"
                      title="从主机文件管理选择日志文件"
                      @click="openPathPicker('logPath')"
                    >
                      <ReIcon name="Document" :size="14" />
                    </button>
                  </template>
                </ReInput>
              </ReFormItem>
              <ReFormItem label="重启时日志">
                <ReSelect v-model="form.logMode" style="width:100%">
                  <ReOption label="追加（保留历史日志）" value="append" />
                  <ReOption label="清空（重新写入）" value="truncate" />
                </ReSelect>
              </ReFormItem>
              <ReFormItem v-if="form.projectType === 'separated'" label="配置目录（可选，相对项目地址，如 config）">
                <ReInput v-model="form.configDir" placeholder="如：config" style="width:100%" />
              </ReFormItem>
              <ReFormItem v-if="form.projectType === 'separated'" label="依赖库目录（可选，相对项目地址，如 lib）">
                <ReInput v-model="form.libDir" placeholder="如：lib" style="width:100%" />
              </ReFormItem>
              <ReFormItem v-if="form.projectType === 'nginx'" label="Nginx 目录（nginx 安装 / 配置目录）">
                <ReInput v-model="form.nginxDir" placeholder="如：/usr/local/nginx 或 ./nginx" style="width:100%">
                  <template #suffix>
                    <button
                      type="button"
                      class="pj-path-browse"
                      title="从主机文件管理选择目录"
                      @click="openPathPicker('nginxDir')"
                    >
                      <ReIcon name="FolderOpened" :size="14" />
                    </button>
                  </template>
                </ReInput>
              </ReFormItem>
              <ReFormItem v-if="form.projectType === 'model'" label="产物投放目录（相对项目地址，如 models/onnx）" required>
                <ReInput v-model="form.uploadTargetDir" placeholder="如：models/onnx" style="width:100%" />
              </ReFormItem>
              <ReFormItem v-if="form.projectType === 'model'" label="投放时是否解压">
                <ReSelect v-model="form.uploadExtract" style="width:100%">
                  <ReOption label="解压（jar/zip/tar 自动解压）" :value="true" />
                  <ReOption label="不解压（保留原文件结构）" :value="false" />
                </ReSelect>
              </ReFormItem>
              <ReFormItem v-if="form.projectType === 'separated'" label="默认部署类型">
                <ReSelect v-model="form.deployType" style="width:100%">
                  <ReOption label="仅主包" value="main" />
                  <ReOption label="仅依赖" value="lib" />
                  <ReOption label="全部" value="both" />
                </ReSelect>
              </ReFormItem>
              <template v-if="form.projectType === 'docker'">
                <div class="dk-tip">
                  <ReIcon name="InfoFilled" class="dk-tip-ic" />
                  <span>
                    项目地址即构建上下文：升级包解压到项目地址后执行 docker build，成功后才重建容器。
                    「容器名」同时用于启动 / 停止 / 状态判定。
                  </span>
                </div>
                <ReFormItem label="Dockerfile（相对项目地址）">
                  <ReInput v-model="form.docker.dockerfile" placeholder="Dockerfile" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="镜像名（留空自动用 容器名:latest）">
                  <ReInput v-model="form.docker.image" placeholder="如：my-app:latest" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="端口映射（空格分隔）">
                  <ReInput v-model="form.docker.ports" placeholder="如：8080:8080 443:443" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="环境变量（空格分隔 K=V）">
                  <ReInput v-model="form.docker.env" placeholder="如：TZ=Asia/Shanghai PROFILE=prod" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="数据卷（空格分隔 宿主:容器）">
                  <ReInput v-model="form.docker.volumes" placeholder="如：/data/app:/app/data" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="网络 / 重启策略">
                  <div class="dk-inline">
                    <ReInput v-model="form.docker.network" placeholder="网络名（可空）" />
                    <ReInput v-model="form.docker.restart" placeholder="unless-stopped" />
                  </div>
                </ReFormItem>
                <ReFormItem label="构建参数（空格分隔 K=V）/ 启动命令">
                  <div class="dk-inline">
                    <ReInput v-model="form.docker.buildArgs" placeholder="构建参数（可空）" />
                    <ReInput v-model="form.docker.command" placeholder="覆盖启动命令（可空）" />
                  </div>
                </ReFormItem>
              </template>
              <ReFormItem label="项目图标">
                <ReIconSelect v-model="form.icon" placeholder="留空则按类型使用默认图标" style="width:100%" />
              </ReFormItem>
              <ReFormItem label="描述">
                <ReInput v-model="form.description" type="textarea" :rows="3" placeholder="项目描述" style="width:100%" />
              </ReFormItem>
            </ReForm>
          </div>
        </template>

        <!-- 脚本配置 -->
        <template #scripts>
          <!-- 脚本模式：默认「自动」，用户不用写一行脚本也能直接运行 -->
          <div class="script-mode">
            <div class="sm-tabs" role="tablist">
              <button
                type="button"
                class="sm-tab"
                :class="{ 'is-active': scriptMode === 'auto' }"
                @click="switchScriptMode('auto')"
              >
                <ReIcon name="MagicStick" :size="13" />
                <span>自动生成（推荐）</span>
              </button>
              <button
                type="button"
                class="sm-tab"
                :class="{ 'is-active': scriptMode === 'custom' }"
                @click="switchScriptMode('custom')"
              >
                <ReIcon name="EditPen" :size="13" />
                <span>自定义脚本</span>
              </button>
            </div>
            <div class="sm-hint">
              {{ scriptMode === 'auto'
                ? '按「项目类型 + 项目地址 + 日志地址 + 主入口」自动生成 启动/停止/重启/状态，保存时生效，无需手写'
                : '四个脚本可自由编辑，下方模板仍可一键生成后微调' }}
            </div>
          </div>

          <div v-if="scriptMode === 'auto'" class="script-auto">
            <div v-if="!scriptAutoReady" class="sa-blocked">
              <ReIcon name="WarningFilled" />
              <span>先在「基础信息」选择项目类型并填写项目地址，脚本会自动生成</span>
            </div>
            <div v-else class="sa-preview">
              <!-- AI 生成：按当前参数一次出四段，生成后仍可编辑；无模型时保留现有脚本，不自动覆盖 -->
              <div class="sa-ai">
                <div class="sa-ai-text">
                  <ReIcon name="MagicStick" />
                  <span v-if="aiGenerating">{{ aiStage || 'AI 正在按当前参数生成脚本…' }}</span>
                  <span v-else-if="aiModels.length">
                    按当前参数用 AI 生成启动 / 停止 / 重启 / 状态，生成后仍可直接修改
                  </span>
                  <span v-else>未检测到可用模型；可先用内置模板生成，或到 AI 设置启用模型</span>
                </div>
                <ReSelect
                  v-if="aiModels.length > 1"
                  v-model="aiModel"
                  class="sa-ai-model"
                  placeholder="选择模型"
                >
                  <ReOption
                    v-for="m in aiModels"
                    :key="m.code || m.name"
                    :label="m.name"
                    :value="m.code || m.name"
                  />
                </ReSelect>
                <ReButton
                  icon="MagicStick"
                  type="primary"
                  :loading="aiGenerating"
                  @click="aiGenerateScripts"
                >
                  AI 生成四个脚本
                </ReButton>
              </div>
              <!-- 手改过就不再实时覆盖：用户一旦动过输入框，基础信息变化只提示不重算 -->
              <div v-if="scriptAutoDirty" class="sa-dirty">
                <ReIcon name="EditPen" />
                <span>已手动修改脚本：基础信息再变化不会覆盖这里的命令</span>
                <ReButton icon="Refresh" :show-text="true" @click="regenerateScripts(true)">恢复自动生成</ReButton>
              </div>
              <div v-for="s in scriptPreviewRows" :key="s.key" class="sa-row">
                <div class="sa-row-head">
                  <span class="sa-row-title">{{ s.label }}</span>
                  <span class="sa-row-tag" :class="`is-${hostOs}`">{{ hostOs === 'windows' ? 'PowerShell' : 'Shell' }}</span>
                </div>
                <textarea
                  class="sa-row-code sa-row-edit"
                  spellcheck="false"
                  :value="form[s.key]"
                  placeholder="（待生成）"
                  @input="onAutoScriptEdit(s.key, $event)"
                ></textarea>
              </div>
              <div class="sa-foot">
                <span>内置模板会注入环境变量 / JVM 参数 / 程序参数；AI 生成时已按当前参数写入脚本</span>
                <ReButton icon="Refresh" :show-text="false" title="重新生成" @click="regenerateScripts(true)" />
              </div>
            </div>
          </div>

          <template v-else>
            <div class="script-autogen">
              <div class="sa-text">
                <ReIcon name="MagicStick" class="sa-ic" />
                <div>
                  <div class="sa-title">一键生成脚本</div>
                  <div class="sa-sub">
                    {{ anyScriptEmpty ? '脚本未填写完整，点右侧按 项目地址/日志/主入口 生成' : '可用内置模板一键覆盖为 启动·停止·重启·状态 四个命令' }}
                  </div>
                </div>
              </div>
              <ReButton icon="MagicStick" type="primary" :loading="autogenLoading" @click="autoGenerateScripts">一键生成四个脚本</ReButton>
            </div>
            <div class="script-list">
              <ReCommand v-model="form.startScript" :context="scriptContext" :os="hostOs" :project-type="form.projectType" label="启动命令" :rows="4" script-kind="start" />
              <ReCommand v-model="form.stopScript" :context="scriptContext" :os="hostOs" :project-type="form.projectType" label="停止命令" :rows="4" script-kind="stop" />
              <ReCommand v-model="form.restartScript" :context="scriptContext" :os="hostOs" :project-type="form.projectType" label="重启命令" :rows="4" script-kind="restart" />
              <ReCommand v-model="form.statusScript" :context="scriptContext" :os="hostOs" :project-type="form.projectType" label="状态命令" :rows="3" script-kind="status" />
            </div>
          </template>
        </template>

        <!-- 变量设置 -->
        <template #vars>
          <div class="vars-summary">
            <div v-if="supportsAppConfig" class="vars-block">
              <div class="vars-card" @click="openAppConfigDialog">
                <ReIcon name="Files" class="vars-card-ic" />
                <div class="vars-card-meta">
                  <div class="vars-card-title">项目配置（Spring Boot 外部配置）</div>
                  <div class="vars-card-count">{{ form.appConfig.length }} 项 · 生成 config/application.properties 覆盖 jar 内配置</div>
                </div>
                <ReButton icon="ArrowRight" layout="square" title="编辑" @click.stop="openAppConfigDialog" />
              </div>
            </div>
            <div v-for="v in varCards" :key="v.cat" class="vars-block">
              <div class="vars-card" @click="openVarsDialog(v.cat)">
                <ReIcon :name="v.icon" class="vars-card-ic" />
                <div class="vars-card-meta">
                  <div class="vars-card-title">{{ v.title }}</div>
                  <div class="vars-card-count">{{ v.count }}</div>
                </div>
                <ReButton
                  :icon="varsExpanded === v.cat ? 'ArrowDown' : 'ArrowRight'"
                  layout="square"

                  :title="varsExpanded === v.cat ? '折叠' : '展开'"
                  @click.stop="toggleVarsExpand(v.cat)"
                />
              </div>
              <div v-show="varsExpanded === v.cat" class="vars-inline">
                <div v-if="!v.items.length" class="vars-inline-empty">暂无配置，点击卡片添加</div>
                <span v-for="(s, i) in v.items" :key="i" class="vars-chip">{{ s }}</span>
              </div>
            </div>
          </div>
        </template>

        <!-- 系统管理 -->
        <template #system>
          <div class="sys-pane">
            <div class="sys-card">
              <div class="sys-card-head">
                <ReIcon name="Connection" class="sys-head-ic" />
                <div class="sys-head-text">
                  <div class="sys-card-title">系统服务</div>
                  <div class="sys-card-sub">将项目挂载为系统服务，统一管理生命周期</div>
                </div>
                <ReTag v-if="form.serviceName" type="success" effect="light" round >已挂载</ReTag>
                <ReTag v-else type="info" effect="plain" round >未挂载</ReTag>
              </div>

              <ReForm label-position="top" class="sys-form">
                <ReFormItem label="服务名称（留空自动生成；挂载后如需变更请先卸载）">
                  <ReInput
                    v-model="form.serviceName"
                    :disabled="!!form.serviceName"
                    :placeholder="`自动生成，如 ${serviceNamePreview}`"
                  />
                </ReFormItem>
              </ReForm>

              <div class="sys-switches">
                <div class="sys-switch">
                  <div class="ssw-text">
                    <div class="ssw-title">开机自启动</div>
                    <div class="ssw-desc">主机开机 / 登录后自动拉起项目</div>
                  </div>
                  <el-switch v-model="form.autostart" />
                </div>
                <div class="sys-switch">
                  <div class="ssw-text">
                    <div class="ssw-title">守护进程</div>
                    <div class="ssw-desc">定时检测状态，进程异常退出自动重启（需状态命令）</div>
                  </div>
                  <el-switch v-model="form.guardian" />
                </div>
              </div>

              <div class="sys-actions">
                <ReButton v-if="!form.serviceName" icon="Connection" type="primary" @click="handleInstallService">挂载系统服务</ReButton>
                <ReButton v-else icon="Delete" type="danger" @click="handleUninstallService">卸载系统服务</ReButton>
              </div>
            </div>
          </div>
        </template>

        <template #backups>
          <div class="bk-pane">
            <div class="bk-toolbar">
              <ReIcon name="Files" class="bk-toolbar-ic" />
              <div class="bk-toolbar-text">
                <div class="bk-title">备份记录</div>
                <div class="bk-sub">备份保存在项目目录 backups/ 下，可用于升级前备份与回滚</div>
              </div>
              <ReButton icon="FolderChecked" type="primary" :loading="backupActionLoading" @click="handleBackupNow">立即备份</ReButton>
            </div>
            <div v-if="backupLoading" class="bk-state-tip">加载备份记录…</div>
            <div v-else-if="backupError" class="bk-state-tip bk-state-tip--error">
              <ReIcon name="WarningFilled" />
              <div>
                <div>{{ backupError }}</div>
                <div class="bk-state-hint">备份记录依赖目标主机的远程执行能力：请先在「主机管理」为该主机打开 SSH 并确认 OpenSSH 已启动，再回来重试。</div>
              </div>
            </div>
            <div v-else-if="!backupRows.length" class="bk-empty">
              <ReIcon name="FolderOpened" :size="30" />
              <div>暂无备份记录，点击右上角「立即备份」创建</div>
            </div>
            <div v-else class="bk-list">
              <div v-for="b in backupRows" :key="b.name" class="bk-row">
                <ReIcon :name="b.kind === 'dir' ? 'Folder' : 'Document'" class="bk-row-ic" />
                <div class="bk-row-main">
                  <div class="bk-row-name">{{ b.name }}</div>
                  <div class="bk-row-meta">{{ formatBackupTime(b.time) }} · {{ b.kind === 'dir' ? '目录镜像' : '压缩包' }}<template v-if="b.size != null"> · {{ formatSize(b.size) }}</template></div>
                </div>
                <ReButton icon="RefreshLeft" @click="handleRollbackTo(b)">回滚</ReButton>
              </div>
            </div>
          </div>
        </template>

        <!-- APM 注入（高级选项，仅 Java 类项目显示） -->
        <template #apm>
          <div class="apm-pane">
            <div class="apm-tip">
              APM JavaAgent 高级选项：选择后在项目启动脚本（java -jar）中挂载 agent，重启项目即开始上报
              调用链与监控信息。jar 路径为<b>目标主机上</b>的绝对路径；若主机上还没有 agent 包，
              点路径右侧的「获取」由平台下载/选取后自动投放。
            </div>
            <ReForm label-position="top" class="apm-form">
              <ReFormItem label="APM 类型">
                <ReSelect v-model="form.apmType" style="width:100%">
                  <ReOption label="不启用" value="none" />
                  <ReOption label="平台自有 APM（runtime-agent）" value="platform" />
                  <ReOption label="SkyWalking" value="skywalking" />
                  <!-- Arthas 改为运行期 attach（更多操作 → Arthas 诊断），不再作为启动期 javaagent；
                       这里只保留历史配置的回显，避免老项目选不出值 -->
                  <ReOption v-if="form.apmType === 'arthas'" label="Arthas 诊断（历史配置）" value="arthas" />
                </ReSelect>
              </ReFormItem>

              <template v-if="form.apmType === 'platform'">
                <ReFormItem label="Agent jar 路径（目标主机绝对路径）">
                  <div class="jar-pick">
                    <ReInput v-model="form.apmJarPath" placeholder="如 /opt/agent/apm-agent.jar" style="width:100%" />
                    <ReButton size="small" :disabled="editingId == null" @click="openAgentDialog('platform')">获取</ReButton>
                  </div>
                </ReFormItem>
                <ReFormItem label="agent 参数（逗号分隔，不含前缀）">
                  <ReInput v-model="form.apmOptions" placeholder="如 port=4567" style="width:100%" />
                </ReFormItem>
              </template>

              <template v-if="form.apmType === 'skywalking'">
                <ReFormItem label="SkyWalking agent jar 路径（目标主机绝对路径）">
                  <div class="jar-pick">
                    <ReInput v-model="form.swJarPath" placeholder="如 /opt/skywalking/skywalking-agent.jar" style="width:100%" />
                    <ReButton size="small" :disabled="editingId == null" @click="openAgentDialog('skywalking')">获取</ReButton>
                  </div>
                </ReFormItem>
                <div class="apm-tip apm-tip-sub">
                  「获取」由平台下载或选取 agent 包，经 SFTP 投放到目标主机后自动回填路径；
                  SkyWalking 建议给整个 agent 目录（config/plugins 一并投放）。项目需先保存。
                </div>
                <ReFormItem label="service_name（服务名，上报到 OAP 后按此聚合）">
                  <ReInput v-model="form.swServiceName" :placeholder="`默认 ${form.projectName || '项目名'}`" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="collector.backend_service（OAP 地址，如 oap:11800）">
                  <ReInput v-model="form.swBackendService" placeholder="如 172.16.9.194:11800" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="其它 -Dskywalking 参数（空格分隔，可选）">
                  <ReInput v-model="form.swExtraArgs" placeholder="如 -Dskywalking.logging.dir=/opt/skywalking/logs" style="width:100%" />
                </ReFormItem>
              </template>

              <template v-if="form.apmType === 'arthas'">
                <ReFormItem label="Arthas agent jar 路径（目标主机绝对路径）">
                  <div class="jar-pick">
                    <ReInput v-model="form.arthasJarPath" placeholder="如 /opt/arthas/arthas-agent.jar" style="width:100%" />
                    <ReButton size="small" :disabled="editingId == null" @click="openAgentDialog('arthas')">获取</ReButton>
                  </div>
                </ReFormItem>
                <ReFormItem label="Telnet 端口（Arthas 交互端口）">
                  <ReInput v-model.number="form.arthasTelnetPort" type="number" style="width:100%" />
                </ReFormItem>
                <ReFormItem label="HTTP 端口（Arthas Web 控制台端口）">
                  <ReInput v-model.number="form.arthasHttpPort" type="number" style="width:100%" />
                </ReFormItem>
                <div class="apm-tip apm-tip-warn" style="margin-top:8px">
                  <ReIcon name="WarningFilled" />
                  <span>
                    这是历史配置：启动时把 arthas-boot.jar 当 javaagent 挂载，需要重启项目，且与「Arthas 诊断」弹框的运行期 attach 是两套方式。
                    建议移除，改用行菜单的「Arthas 诊断」运行期 attach（不用重启）。
                  </span>
                </div>
                <ReButton size="small" class="legacy-drop" @click="dropLegacyArthasAgent">移除该项注入</ReButton>
              </template>

              <ReFormItem v-if="form.apmType !== 'none'" label="启动命令预览">
                <pre class="apm-preview">java {{ apmPreviewArgs }} -jar {{ form.mainEntry || '&lt;主入口&gt;' }} ...</pre>
              </ReFormItem>

              <div class="apm-tip apm-tip-sub">
                Arthas 诊断不在这里注入：用项目行的「更多操作 → Arthas 诊断」运行期 attach，不需要重启项目。
              </div>
            </ReForm>
          </div>
        </template>

        <!-- 定时发布（仅编辑已存在项目） -->
        <template #schedule>
          <div class="sched-pane">
            <div class="sched-card">
              <div class="sched-head">
                <ReIcon name="Timer" class="sched-ic" />
                <div class="sched-head-text">
                  <div class="sched-title">一次性定时发布</div>
                  <div class="sched-sub">到点自动执行一次「升级发布」，完成后任务自动注销</div>
                </div>
                <el-switch v-model="form.scheduleEnabled" />
              </div>
              <div v-if="form.scheduleEnabled" class="sched-body">
                <ReFormItem label="发布时间" required>
                  <ReDatePicker
                    v-model="form.scheduleTime"
                    type="datetime"
                    value-format="YYYY-MM-DDTHH:mm:ss"
                    placeholder="选择发布时间"
                    style="width:100%"
                  />
                </ReFormItem>
                <div class="sched-tip">
                  <ReIcon name="InfoFilled" />
                  <span>时间需晚于当前时间；使用「升级」的默认配置（备份 / 解压 / 重启 / 回滚）。</span>
                </div>
              </div>
              <div v-if="editingId != null" class="sched-runtime">
                <span class="sched-runtime-k">运行态</span>
                <span class="sched-runtime-v">{{ publishStatusText(scheduleStatusMap[editingId]) }}</span>
                <span v-if="form.scheduleStatus" class="sched-runtime-status">{{ form.scheduleStatus }}</span>
              </div>
            </div>

            <div v-if="form.gitUrl" class="sched-card">
              <div class="sched-head">
                <ReIcon name="GitBranch" class="sched-ic" />
                <div class="sched-head-text">
                  <div class="sched-title">Git 定时拉取</div>
                  <div class="sched-sub">按 cron 检查远端分支，有更新才拉取构建并自动发布</div>
                </div>
                <el-switch v-model="form.gitPollEnabled" />
              </div>
              <div v-if="form.gitPollEnabled" class="sched-body">
                <ReFormItem label="检查频率（cron）" required>
                  <ReCron v-model="form.gitPollCron" />
                </ReFormItem>
                <div class="sched-tip">
                  <ReIcon name="InfoFilled" />
                  <span>默认每 5 分钟检查一次（0 */5 * * * ?）；无更新时不会触发构建。</span>
                </div>
              </div>
              <div v-if="editingId != null" class="sched-runtime">
                <span class="sched-runtime-k">运行态</span>
                <span class="sched-runtime-v">{{ gitPollStatusText(scheduleStatusMap[editingId]) }}</span>
                <span v-if="form.gitLastCommit" class="sched-runtime-commit" :title="form.gitLastCommit">
                  {{ form.gitLastCommit.slice(0, 8) }}
                </span>
              </div>
            </div>

            <div v-else class="sched-tip sched-tip-alone">
              <ReIcon name="InfoFilled" />
              <span>先在上方填写「Git 仓库地址」并保存，才能开启 Git 定时拉取。</span>
            </div>
          </div>
        </template>
      </ReTab>
      <template #footer>
        <ReButton @click="dialogVisible = false">取消</ReButton>
        <ReButton type="primary" @click="handleSave">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 变量设置弹窗 -->
    <ReDialog v-model="varsVisible" title="变量设置" width="720px" :close-on-click-modal="false">
      <div class="vd-cats">
        <span class="vd-cat" :class="{ active: varsCategory === 'env' }" @click="varsCategory = 'env'">环境变量</span>
        <span class="vd-cat" :class="{ active: varsCategory === 'jvm' }" @click="varsCategory = 'jvm'">JVM 参数</span>
        <span class="vd-cat" :class="{ active: varsCategory === 'app' }" @click="varsCategory = 'app'">命令参数</span>
      </div>

      <div class="vd-ph">
        <span class="vd-ph-hint">值支持占位符，执行时解析：</span>
        <span class="vd-ph-chip" @click="insertPlaceholder('${KEY:默认值}')">${KEY:默认值}</span>
        <span class="vd-ph-chip" @click="insertPlaceholder('${now(yyyy-MM-dd)}')">${now(yyyy-MM-dd)}</span>
        <span class="vd-ph-chip" @click="insertPlaceholder('${now(yyyyMMddHHmmss)}')">${now(时间戳)}</span>
        <span class="vd-ph-chip" @click="insertPlaceholder('${uuid}')">${uuid}</span>
        <span class="vd-ph-chip" @click="insertPlaceholder('${random(100)}')">${random(n)}</span>
      </div>

      <div class="vd-rows">
        <div v-for="(row, idx) in varsRows" :key="idx" class="vd-row">
          <el-select
            v-model="row.key"
            filterable
            allow-create
            default-first-option
            :reserve-keyword="false"
            class="vd-key"
            :placeholder="keyPlaceholder"
          >
            <ReOption v-for="o in currentCatalog" :key="o.flag" :label="o.flag" :value="o.flag">
              <span class="vd-opt-flag">{{ o.flag }}</span>
              <span class="vd-opt-desc">{{ o.desc }}</span>
            </ReOption>
          </el-select>
          <el-input
            v-if="!isBooleanRow(row)"
            v-model="row.value"
            class="vd-val"
            :placeholder="valuePlaceholder"
            @focus="onValFocus"
          />
          <span v-else class="vd-boolean">开关项（无需值）</span>
          <ReButton icon="Close" layout="square" title="移除" @click="varsRows.splice(idx, 1)" />
        </div>
        <ReButton icon="Plus" :show-text="true" class="vd-add" @click="varsRows.push({ key: '', value: '' })">添加一行</ReButton>
      </div>
      <template #footer>
        <ReButton @click="varsVisible = false">取消</ReButton>
        <ReButton type="primary" @click="confirmVars">确定</ReButton>
      </template>
    </ReDialog>

    <!-- SpringBoot 项目配置弹窗 -->
    <ReDialog v-model="appCfgVisible" title="项目配置 · Spring Boot 外部配置" width="720px" :close-on-click-modal="false">
      <div class="acfg-tip">
        保存后在项目目录生成 <code>config/application.properties</code>，Spring Boot 会自动加载且优先级高于 jar 内配置。
      </div>
      <div class="vd-rows">
        <div v-for="(row, idx) in appCfgRows" :key="idx" class="vd-row">
          <el-input v-model="row.key" class="vd-key-acfg" placeholder="配置键，如 server.port" />
          <el-input v-model="row.value" class="vd-val" placeholder="配置值，如 8081" />
          <ReButton icon="Close" layout="square" title="移除" @click="appCfgRows.splice(idx, 1)" />
        </div>
        <ReButton icon="Plus" :show-text="true" class="vd-add" @click="appCfgRows.push({ key: '', value: '' })">添加一项</ReButton>
      </div>
      <template #footer>
        <ReButton @click="appCfgVisible = false">取消</ReButton>
        <ReButton type="primary" @click="confirmAppConfig">确定</ReButton>
      </template>
    </ReDialog>

    <!-- 手动升级对话框：按项目默认配置预填 -->
    <ReDialog
      v-model="upgVisible"
      :title="`升级项目 · ${upgProject?.projectName || ''}`"
      width="620px"
      :close-on-click-modal="false"
    >
      <div class="upg-pane" v-loading="upgLoading">
        <!-- 项目级基线：这些值来自项目自身配置，不是全局残留 -->
        <div class="upg-baseline">
          <div class="upg-base-row">
            <span class="upg-base-k">项目类型</span>
            <span class="upg-base-v">{{ typeLabel(upgProject?.projectType || '') }}</span>
            <span class="upg-base-k">部署类型</span>
            <span class="upg-base-v">{{ deployTypeLabel(upgProject?.deployType) }}</span>
          </div>
          <div class="upg-base-row">
            <span class="upg-base-k">主入口</span>
            <span class="upg-base-v mono">{{ upgProject?.mainEntry || '—' }}</span>
          </div>
          <div class="upg-base-row">
            <span class="upg-base-k">投放目录</span>
            <span class="upg-base-v mono">{{ upgProject?.uploadTargetDir || '—' }}</span>
          </div>
          <div class="upg-base-note">
            <ReIcon name="InfoFilled" class="upg-base-note-ic" />
            <span>
              {{ upgHasProjectCfg
                ? '已载入该项目保存过的默认配置，可再次调整并保存。'
                : '当前显示该项目自身配置的默认值（部署类型 / 解压 / 投放目录均取自项目）。' }}
            </span>
          </div>
        </div>

        <ReForm label-position="top">
          <ReFormItem label="升级产物（从主机文件选，或直接上传；不选则仅执行重启）">
            <div v-if="upgForm.packagePath" class="upg-pkg">
              <ReIcon name="Document" :size="14" class="upg-pkg-ic" />
              <div class="upg-pkg-main">
                <span class="upg-pkg-name" :title="upgForm.packagePath">
                  {{ upgForm.hostFileName || baseNameOf(upgForm.packagePath) }}
                </span>
                <span class="upg-pkg-path mono" :title="upgForm.packagePath">{{ upgForm.packagePath }}</span>
              </div>
              <button type="button" class="upg-pkg-clear" @click="clearUpgPackage">清除</button>
            </div>
            <div v-else class="upg-pkg-actions">
              <ReButton icon="FolderOpened" @click="hostPickerVisible = true">从主机文件选</ReButton>
              <ReButton icon="Upload" :loading="upgUploading" @click="pickUpgPackage">
                {{ upgUploading ? `上传中 ${upgUploadPercent}%` : '直接上传' }}
              </ReButton>
              <input
                ref="upgFileInput"
                type="file"
                class="upg-pkg-input"
                @change="onUpgPackagePicked"
              />
            </div>
            <div class="upg-pkg-tip">
              「主机文件」是运行本服务的这台机器上的文件：选中或上传后，后端先推到目标主机的
              uploads/ 再投放，不用每个项目重复传。
            </div>
          </ReFormItem>
          <ReFormItem v-if="upgProject?.projectType === 'separated'" label="部署类型">
            <ReSelect v-model="upgForm.deployType" style="width:100%">
              <ReOption label="仅主包" value="main" />
              <ReOption label="仅依赖" value="lib" />
              <ReOption label="全部" value="both" />
            </ReSelect>
          </ReFormItem>
          <ReFormItem
            v-if="upgProject?.projectType === 'model' || upgProject?.projectType === 'separated'"
            label="是否解压"
          >
            <ReSelect v-model="upgForm.uploadExtract" style="width:100%">
              <ReOption label="解压（jar/zip/tar 自动解压）" :value="true" />
              <ReOption label="不解压（保留原文件结构）" :value="false" />
            </ReSelect>
          </ReFormItem>
          <ReFormItem
            v-if="upgProject?.projectType === 'model'"
            label="产物投放目录（相对项目地址）"
          >
            <ReInput v-model="upgForm.uploadTargetDir" placeholder="如：models/onnx" />
          </ReFormItem>
        </ReForm>

        <div class="upg-switches">
          <label class="upg-switch"><el-checkbox v-model="upgForm.autoBackup" />自动备份</label>
          <label class="upg-switch"><el-checkbox v-model="upgForm.autoExtract" />自动解压（压缩包）</label>
          <label class="upg-switch"><el-checkbox v-model="upgForm.autoRestart" />自动重启</label>
          <label class="upg-switch"><el-checkbox v-model="upgForm.autoRollback" />失败自动回滚（需状态命令）</label>
        </div>
      </div>
      <template #footer>
        <ReButton @click="saveGlobalConfig">保存为全局默认</ReButton>
        <ReButton icon="CollectionTag" @click="saveProjectConfig">保存为项目默认</ReButton>
        <ReButton @click="upgVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="upgRunning" @click="executeUpgrade">执行升级</ReButton>
      </template>
    </ReDialog>

    <!-- 系统配置（右键）：升级默认选项 + 健康检测 / 日志，统一放在这里而不是编辑页 -->
    <ReDialog
      v-model="sysCfgVisible"
      :title="sysCfgProject ? `系统配置 - ${sysCfgProject.projectName}` : '系统配置'"
      width="560px"
      :close-on-click-modal="false"
    >
      <div v-loading="sysCfgLoading" class="syscfg">
        <section class="syscfg-section">
          <div class="syscfg-title"><ReIcon name="Top" :size="13" />升级默认配置</div>
          <div class="upg-switches">
            <label class="upg-switch"><el-checkbox v-model="sysCfg.autoBackup" />自动备份</label>
            <label class="upg-switch"><el-checkbox v-model="sysCfg.autoExtract" />自动解压（压缩包）</label>
            <label class="upg-switch"><el-checkbox v-model="sysCfg.autoRestart" />自动重启</label>
            <label class="upg-switch"><el-checkbox v-model="sysCfg.autoRollback" />失败自动回滚（需状态命令）</label>
          </div>
        </section>

        <section class="syscfg-section">
          <div class="syscfg-title"><ReIcon name="CircleCheck" :size="13" />健康检测</div>
          <div class="syscfg-row">
            <div class="syscfg-label">
              <b>启动预热期也做健康检测</b>
              <span>
                开启后严格只认 HTTP 200，服务刚启动未就绪（readiness 503）会显示不健康；
                关闭后该状态视为「预热中」，不判失败。立即检测与手动检测都按这个开关判定
              </span>
            </div>
            <el-switch v-model="sysCfg.healthWarmupCheck" />
          </div>
        </section>

        <section class="syscfg-section">
          <div class="syscfg-title"><ReIcon name="Document" :size="13" />日志</div>
          <div class="syscfg-row">
            <div class="syscfg-label">
              <b>读取多少行日志</b>
              <span>打开日志列与实时跟随的历史回放行数，10 ~ 5000 行，默认 100</span>
            </div>
            <el-input-number
              v-model="sysCfg.logLines"
              :min="10"
              :max="5000"
              :step="50"
              size="small"
              controls-position="right"
              style="width: 130px"
            />
          </div>
        </section>

        <section v-if="sysCfgActuatorAvailable" class="syscfg-section">
          <div class="syscfg-title"><ReIcon name="DataAnalysis" :size="13" />Actuator 定时采集</div>
          <div class="syscfg-row">
            <div class="syscfg-label">
              <b>定时采集运行指标</b>
              <span>由全局时间轮统一采集，结果经发布管理 SSE 推送到页面；关闭后只保留手动探测</span>
            </div>
            <el-switch v-model="sysCfg.actuatorMonitorEnabled" />
          </div>
          <div v-if="sysCfg.actuatorMonitorEnabled" class="syscfg-row">
            <div class="syscfg-label">
              <b>采集间隔</b>
              <span>5 ~ 3600 秒，所有项目共用同一个时间轮与一条长连接</span>
            </div>
            <el-input-number
              v-model="sysCfg.actuatorIntervalSeconds"
              :min="5"
              :max="3600"
              :step="5"
              size="small"
              controls-position="right"
              style="width: 130px"
            />
          </div>
        </section>

        <div class="syscfg-note">
          <ReIcon name="InfoFilled" />
          <span>保存后作为该项目的升级默认值；每次升级弹框里仍可临时调整，不影响这里的默认。</span>
        </div>
      </div>
      <template #footer>
        <ReButton @click="sysCfgVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="sysCfgSaving" @click="saveSystemConfig">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 主机路径选择器：项目地址 / 日志地址 / Nginx 目录 -->
    <ReDialog
      v-model="pathPickerVisible"
      :title="pathPickerTitle"
      width="900px"
      :close-on-click-modal="false"
    >
      <div class="path-picker-body">
        <div v-if="!releaseHostId" class="path-picker-empty">该发布未绑定主机，无法浏览主机文件</div>
        <HostFileManager
          v-else-if="pathPickerVisible"
          :host-id="releaseHostId"
          :platform="hostPlatform"
          :initial-path="pathPickerInit"
          pick-mode
          @pick="onPathPicked"
        />
      </div>
    </ReDialog>

    <!-- 主机文件选择器：上传一次，推到任意目标主机 -->
    <HostFilePicker v-model="hostPickerVisible" @select="onHostFilePicked" />

    <!-- 项目 Git 仓库：分支 / 提交 / 工作区改动 + 拉取（不可关闭的进度弹窗） -->
    <GitRepositoryDialog ref="gitDialogRef" :project="gitRepoProject" @edit="onGitRepoEdit" />

    <!-- 单项目操作日志：启动/升级/回滚等审计记录，按项目过滤 -->
    <ReDialog
      v-model="projOpLogVisible"
      :title="projOpLogProject ? `操作日志 - ${projOpLogProject.projectName}` : '操作日志'"
      width="1000px"
      :close-on-click-modal="false"
    >
      <ProjectOpLogPanel v-if="projOpLogVisible" :project-id="projOpLogProject?.id" />
      <template #footer>
        <ReButton @click="projOpLogVisible = false">关闭</ReButton>
      </template>
    </ReDialog>

    <!-- 系统日志弹窗：每个会话一个，关闭弹窗不影响内嵌列 -->
    <ReDialog
      v-for="session in logSessions"
      :key="`log-popup-${session.projectId}`"
      v-model="session.popupVisible"
      :title="`系统日志 - ${session.projectName}`"
      width="900px"
      :close-on-click-modal="false"
    >
      <ProjectLogColumn
        popup
        v-model:auto-scroll="session.popupAutoScroll"
        :project-id="session.projectId"
        :title="session.projectName"
        :source="session.source"
        :lines="session.lines"
        :notice="session.notice"
        :push-offline="session.pushOffline"
        @close="closeLogSession(session)"
      />
    </ReDialog>

    <!-- 复制项目到其他服务器 -->
    <ReDialog v-model="copyDialogVisible" :title="`复制项目 - ${copySource?.projectName || ''}`" width="560px" :close-on-click-modal="false">
      <div v-loading="copyLoading" class="copy-wrap">
        <div class="copy-tip">
          <ReIcon name="InfoFilled" />
          <span>复制会带上项目的全部配置（脚本 / 变量 / 路径 / Git 配置等），只把「发布」换成目标服务器；目标机上的进程需自行启动。</span>
        </div>
        <ReFormItem label="目标服务器（可多选）" required>
          <el-select v-model="copyTargets" multiple filterable placeholder="选择目标服务器" style="width:100%">
            <ReOption
              v-for="r in copyReleases"
              :key="r.id"
              :label="`${r.releaseName}${r.hostIp ? ' · ' + r.hostIp : ''}`"
              :value="r.id"
            />
          </el-select>
        </ReFormItem>
        <div v-if="!copyLoading && !copyReleases.length" class="copy-empty">暂无其他服务器可复制（先在发布管理里创建发布）</div>
      </div>
      <template #footer>
        <ReButton @click="copyDialogVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="copySubmitting" @click="submitCopy">开始复制</ReButton>
      </template>
    </ReDialog>

    <!-- Swagger / Actuator 入口 -->
    <ReDialog v-model="endpointDialogVisible" :title="`服务入口 - ${endpointProject?.projectName || ''}`" width="700px">
      <div v-loading="endpointLoading" class="ep-wrap">
        <div class="ep-card" :class="{ 'is-ok': endpointData?.swagger }">
          <div class="ep-head">
            <ReIcon name="Link" class="ep-ic" />
            <span class="ep-name">Swagger 接口文档</span>
            <ReTag size="small" :type="endpointData?.swagger ? 'success' : 'info'" effect="light">
              {{ endpointData?.swagger ? '可用' : '未探测到' }}
            </ReTag>
            <span v-if="endpointData?.port" class="ep-port">端口 {{ endpointData.port }}</span>
          </div>
          <div class="ep-body">
            <template v-if="endpointData?.swagger">
              <a class="ep-link" :href="endpointData.swaggerUrl" target="_blank" rel="noreferrer">{{ endpointData.swaggerUrl }}</a>
              <a class="ep-link ep-link-sub" :href="endpointData.swaggerApiUrl" target="_blank" rel="noreferrer">
                OpenAPI JSON：{{ endpointData.swaggerApiUrl }}
              </a>
            </template>
            <div v-else class="ep-empty">
              {{ endpointData?.message || '未探测到 Swagger（项目需引入 springdoc-openapi / knife4j）' }}
            </div>
          </div>
          <div class="ep-actions">
            <ReButton icon="Refresh" size="small" @click="endpointProject && openEndpointDialog(endpointProject, 'swagger', true)">重新探测</ReButton>
            <ReButton v-if="endpointData?.swagger" icon="TopRight" size="small" type="primary" @click="openInNewTab(endpointData?.swaggerUrl)">打开</ReButton>
          </div>
        </div>

        <div class="ep-card" :class="{ 'is-ok': endpointData?.actuator }">
          <div class="ep-head">
            <ReIcon name="DataAnalysis" class="ep-ic" />
            <span class="ep-name">Actuator 运行指标</span>
            <ReTag size="small" :type="endpointData?.actuator ? 'success' : 'info'" effect="light">
              {{ endpointData?.actuator ? '可用' : '未探测到' }}
            </ReTag>
          </div>
          <div class="ep-body">
            <template v-if="endpointData?.actuator">
              <div class="ep-health">
                <span class="ep-health-k">健康状态</span>
                <ReTag size="small" :type="endpointData.health === 'UP' ? 'success' : 'warning'" effect="dark">
                  {{ endpointData.health || 'UNKNOWN' }}
                </ReTag>
                <span v-if="endpointData.metricCount != null" class="ep-health-k">指标 {{ endpointData.metricCount }} 项</span>
              </div>
              <a class="ep-link" :href="endpointData.actuatorUrl" target="_blank" rel="noreferrer">{{ endpointData.actuatorUrl }}</a>
              <div v-if="endpointData.metrics?.length" class="ep-metrics">
                <span v-for="m in endpointData.metrics" :key="m" class="ep-metric">{{ m }}</span>
              </div>
            </template>
            <div v-else class="ep-empty">
              {{ endpointData?.message || '未探测到 Actuator（需暴露 management.endpoints.web.exposure.include）' }}
            </div>
          </div>
          <div class="ep-actions">
            <ReButton icon="Refresh" size="small" @click="endpointProject && openEndpointDialog(endpointProject, 'actuator', true)">重新探测</ReButton>
            <ReButton v-if="endpointData?.actuator" icon="TopRight" size="small" type="primary" @click="openInNewTab(endpointData?.actuatorUrl)">打开</ReButton>
          </div>
        </div>
      </div>
    </ReDialog>

    <!-- 健康检测对话框 -->
    <ReDialog v-model="healthVisible" :title="`健康检测 - ${healthProject?.projectName || ''}`" width="640px">
      <div class="hc-wrap">
        <div class="hc-tip">在项目所在主机上发起 HTTP 请求，仅状态码 200 判定为健康。启动预热期（readiness 未就绪的 503）是否算健康，由「系统配置 → 健康检测」里的开关决定。</div>
        <div class="hc-field">
          <span class="hc-label">检测地址</span>
          <ReInput
            v-model="healthUrl"
            placeholder="http://127.0.0.1:8080/actuator/health"
            style="width:100%"
          />
        </div>
        <div class="hc-actions">
          <ReButton icon="DocumentChecked" :loading="healthSaving" @click="saveHealthUrl">保存地址</ReButton>
          <ReButton icon="Refresh" type="primary" :loading="healthChecking" @click="runHealthCheck">立即检测</ReButton>
        </div>
        <div v-if="healthResult" class="hc-result" :class="healthResult.ok ? 'is-ok' : 'is-bad'">
          <div class="hc-result-head">
            <ReTag size="small" :type="healthResult.ok ? (healthResult.warmup ? 'warning' : 'success') : 'danger'" effect="dark">
              {{ healthResult.ok ? (healthResult.warmup ? '预热中' : '健康') : '异常' }}
            </ReTag>
            <span class="hc-code">HTTP {{ healthResult.statusCode || '—' }}</span>
            <span class="hc-cost">{{ healthResult.elapsedMs }} ms</span>
          </div>
          <div class="hc-result-msg">{{ healthResult.message }}</div>
          <div class="hc-result-url">{{ healthResult.url }}</div>
          <div class="hc-result-time">检测时间 {{ healthResult.checkedAt }}</div>
        </div>
      </div>
    </ReDialog>

    <!-- Arthas 诊断对话框 -->
    <ReDialog v-model="arthasDialogVisible" :title="`Arthas 诊断 - ${arthasProject?.projectName || ''}`" width="860px" :close-on-click-modal="false" :footer-hidden="true">
      <div class="arthas-wrap">
        <!-- arthas-boot.jar：目标主机上可能还没包，先由平台下载/选取并投放 -->
        <div class="arthas-jar">
          <span class="arthas-jar-label">arthas-boot.jar</span>
          <ReInput v-model="arthasJarPath" placeholder="目标主机上的绝对路径" style="width:100%" />
          <ReButton size="small" @click="openAgentDialog('arthas', arthasProject?.id)">获取构件</ReButton>
        </div>
        <!-- 状态栏 -->
        <div class="arthas-status-bar">
          <span class="arthas-badge" :class="{ 'arthas-badge-on': arthasRunning }">
            {{ arthasRunning ? '运行中' : '已停止' }}
          </span>
          <span v-if="arthasPid" class="arthas-pid">PID: {{ arthasPid }}</span>
          <div class="arthas-status-actions">
            <ReButton v-if="!arthasRunning" size="small" type="primary" :loading="arthasAttaching" @click="doArthasAttach">Attach</ReButton>
            <ReButton v-else size="small" type="danger" :loading="arthasDetaching" @click="doArthasDetach">Detach</ReButton>
            <ReButton size="small" @click="loadArthasConsole">刷新输出</ReButton>
          </div>
        </div>

        <!-- 终端输出 -->
        <div class="arthas-terminal" ref="arthasTerminalEl">
          <pre>{{ arthasConsoleOutput || '（无输出，请先 Attach Arthas）' }}</pre>
        </div>

        <!-- 命令输入 -->
        <div class="arthas-input-row">
          <ReInput
            v-model="arthasCommand"
            placeholder="输入 Arthas 命令，如 dashboard / thread / jvm"
            @keyup.enter="doArthasExec"
          />
          <ReButton type="primary" :loading="arthasExecLoading" @click="doArthasExec">执行</ReButton>
        </div>

        <!-- 快捷命令 -->
        <div class="arthas-quick">
          <button v-for="cmd in arthasQuickCommands" :key="cmd" class="arthas-quick-cmd" @click="execArthasQuick(cmd)">{{ cmd }}</button>
        </div>
      </div>
    </ReDialog>

    <!-- Agent 构件获取：远程下载 / 平台本机路径 → SFTP 投放到目标主机 -->
    <AgentArtifactDialog
      v-model="agentDlgVisible"
      :project-id="agentDlgProjectId"
      :kind="agentDlgKind"
      @done="onAgentDone"
    />

    <!-- 项目右键菜单：与「更多」下拉同一套命令 -->
    <Teleport to="body">
      <template v-if="ctxMenu.visible">
        <div class="pj-ctx-mask" @click="closeContextMenu" @contextmenu.prevent="closeContextMenu"></div>
        <div class="pj-ctx" :class="{ 'is-flip': ctxMenu.flip }" :style="{ left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` }" @contextmenu.prevent>
          <div class="pj-ctx__head">
            <ReIcon name="Files" :size="13" />
            <span :title="ctxMenu.item?.projectName">{{ ctxMenu.item?.projectName }}</span>
          </div>
          <div
            v-for="c in ctxCommands"
            :key="c.command"
            class="pj-ctx__item"
            :class="{ 'is-danger': c.danger, 'is-divided': c.divided, 'has-sub': !!c.children?.length }"
            @click="c.children?.length ? undefined : onCtxCommand(c.command)"
          >
            <ReIcon :name="c.icon" :size="14" />
            <span>{{ c.label }}</span>
            <ReIcon v-if="c.children?.length" name="ArrowRight" :size="12" class="pj-ctx__arrow" />
            <!-- 二级菜单：打开 / 观测与诊断 / 发布与运维 等分组收在这里，右键不再一长条；
                 观测与诊断下再分 Actuator / APM / Arthas 三档（三级菜单） -->
            <div v-if="c.children?.length" class="pj-ctx__sub">
              <div
                v-for="k in c.children"
                :key="k.command"
                class="pj-ctx__item"
                :class="{ 'is-danger': k.danger, 'has-sub': !!k.children?.length }"
                @click.stop="k.children?.length ? undefined : onCtxCommand(k.command)"
              >
                <ReIcon :name="k.icon" :size="14" />
                <span>{{ k.label }}</span>
                <ReIcon v-if="k.children?.length" name="ArrowRight" :size="12" class="pj-ctx__arrow" />
                <div v-if="k.children?.length" class="pj-ctx__sub is-third">
                  <div
                    v-for="g in k.children"
                    :key="g.command"
                    class="pj-ctx__item"
                    :class="{ 'is-danger': g.danger }"
                    @click.stop="onCtxCommand(g.command)"
                  >
                    <ReIcon :name="g.icon" :size="14" />
                    <span>{{ g.label }}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </Teleport>

    <!-- 操作失败详情：给出后端原因 + 最近日志，而不是一句「操作触发失败」 -->
    <ReDialog v-model="failureVisible" title="操作失败详情" width="640px">
      <div class="fail-pane">
        <div class="fail-head">
          <span class="fail-op">{{ failureDetail.operation }}</span>
          <span class="fail-project">{{ failureDetail.project }}</span>
        </div>
        <div class="fail-msg">{{ failureDetail.message || '后端未返回具体原因' }}</div>
        <div v-if="failureDetail.logs.length" class="fail-logs">
          <div class="fail-logs-title">最近日志</div>
          <pre>{{ failureDetail.logs.join('\n') }}</pre>
        </div>
        <div v-else class="fail-logs-empty">没有可展示的任务日志，可点下方「查看实时日志」看远端输出。</div>
      </div>
      <template #footer>
        <ReButton @click="failureVisible = false">关闭</ReButton>
        <ReButton type="primary" @click="openFailureLog">查看实时日志</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { ElMessageBox } from 'element-plus';
import { message } from '@repo/core';
import { http, unwrapResult } from '@repo/utils';
import { fillTemplate, bestTemplate, expandDockerTemplate } from '@repo/ui/components/ReCommand/templates';
import { listCommandModels, type CommandModel } from '../../api/commandGenerate';
import { generateDeploymentScripts } from './scriptAi';
import ReCron from '@repo/ui/re-cron';
import ReTabs from '@repo/ui/re-tabs';
import type { ReTabsItem, ReTabsContextItem } from '@repo/ui/re-tabs';
import ReRailSplit, { readRailWidth } from '@repo/ui/re-rail-split';
import { trackTask, type ProcessTask } from '../../utils/processTasks';
import { errorText, toastError } from '../../utils/errors';
import { downloadHostFile, fetchLocalAddress, saveHost } from '../../api';
import { releaseSse } from '../../services/releaseRealtime';
import HostFileManager from '../../components/HostFileManager.vue';
import HostFilePicker from '../../components/HostFilePicker.vue';
import ReleaseStatusLights from './ReleaseStatusLights.vue';
import { upgradeFromHostFile, uploadReleaseHostFile, type ReleaseHostFileItem } from '../../api/releaseHostFile';
import { getSkywalkingHealth, type SkywalkingHealth } from '../../api/releaseApm';
import ProjectTypeIcon from '../../components/ProjectTypeIcon.vue';
import ProjectInfoPanel from '../../components/ProjectInfoPanel.vue';
import ProjectTopology from '../../components/ProjectTopology.vue';
import ApmWorkbench from '@pages/apm/src/views/Workbench.vue';
import ProjectLogColumn from '../../components/ProjectLogColumn.vue';
import ProjectObservePanel from '../../components/ProjectObservePanel.vue';
import ProjectOpLogPanel from '../../components/ProjectOpLogPanel.vue';
import GitRepositoryDialog from '../../components/GitRepositoryDialog.vue';
import AgentArtifactDialog from '../../components/AgentArtifactDialog.vue';
import { ReFormItem, ReOption } from '@repo/ui/re-kit';
import ReButton from '@repo/ui/re-button';
import ReTag from '@repo/ui/re-tag';
import ReScrollbar from '@repo/ui/re-scrollbar';
import ReDatePicker from '@repo/ui/re-date-picker';

const BASE = '/ms/server/release';

const router = useRouter();
const route = useRoute();

interface Project {
  id: number;
  releaseId: number;
  projectName: string;
  projectType: string;
  mainEntry: string;
  startScript: string;
  stopScript: string;
  restartScript: string;
  statusScript: string;
  status: string;
  projectPath: string;
  logPath: string;
  logMode: string;
  description: string;
  icon: string;
  envVars: string;
  cmdArgs: string;
  jvmArgs: string;
  serviceName: string;
  autostart: boolean;
  guardian: boolean;
  enabled: boolean;
  pid: string;
  appConfig: string;
  configDir: string;
  libDir: string;
  nginxDir: string;
  runningSince?: string;
  gitUrl?: string;
  gitBranch?: string;
  gitAuthType?: string;
  gitToken?: string;
  gitBuildGoals?: string;
  gitSkipTests?: boolean;
  mavenHome?: string;
  mavenVersion?: string;
  jdkHome?: string;
  uploadExtract?: boolean;
  uploadTargetDir?: string;
  deployType?: string;
  /** 该类型是否有常驻进程（后端按类型 SPI 回填）：模型仓库等只发布文件的项目为 false */
  runtimeProcess?: boolean;
  /** 该类型是否为 JVM 进程（后端回填） */
  javaProcess?: boolean;
  /** 是否开启一次性定时发布 */
  scheduleEnabled?: boolean;
  /** 定时发布时间（后端 LocalDateTime，序列化为 ISO 字符串） */
  scheduleTime?: string;
  /** 定时发布状态：NONE / PENDING / RUNNING / DONE / FAILED */
  scheduleStatus?: string;
  /** 是否开启 Git 定时拉取（有更新才自动发布） */
  gitPollEnabled?: boolean;
  /** Git 轮询 cron（6 段：秒 分 时 日 月 周） */
  gitPollCron?: string;
  /** 最近一次轮询到的远端 commit */
  gitLastCommit?: string;
  /** 创建时间（后端 LocalDateTime → ISO 字符串） */
  createTime?: string;
  /** 最近更新时间（后端 LocalDateTime → ISO 字符串；系统信息页「最近更新」用它） */
  updateTime?: string;
}

const list = ref<Project[]>([]);
const libCountMap = ref<Record<number, number>>({});
const loading = ref(false);
const dialogVisible = ref(false);
const editingId = ref<number | null>(null);
const releaseId = ref(Number(route.query.releaseId) || 0);
const activeTab = ref('basic');

const hostOs = ref<'linux' | 'windows'>('linux');
/** 发布绑定的主机 ID（路径选择器需要用它连主机）；0 表示未识别到 */
const releaseHostId = ref(0);
/** 发布绑定的主机展示名（系统信息面板用） */
const releaseHostLabel = ref('');
/** 发布绑定的主机平台（LINUX / WINDOWS），传给文件管理器决定分隔符 */
const hostPlatform = ref('LINUX');

/** 主机列表（本机入口用；识别 LOCAL 采集方式的主机） */
const hosts = ref<any[]>([]);
/** 「绑定本机」进行中标记，防止连点 */
const bindingLocal = ref(false);

// ---- 状态分组 / 筛选 / 搜索（纯前端，不额外发请求） ----
type StatusKey = 'running' | 'stopped' | 'disabled' | 'ready';
const statusFilter = ref<'all' | StatusKey>('all');
const keyword = ref('');

/** 一个项目归到哪一组：禁用优先，其次看是否有常驻进程，最后看进程状态 */
function statusKey(item: Project): StatusKey {
  if (item.enabled === false) return 'disabled';
  // 无常驻进程的类型（模型仓库）：不展示「运行中/已停止」，统一为「已发布」
  if (item.runtimeProcess === false) return 'ready';
  return item.status === 'running' ? 'running' : 'stopped';
}

function statusLabel(item: Project): string {
  const k = statusKey(item);
  if (k === 'running') return '运行中';
  if (k === 'ready') return '已发布';
  return k === 'stopped' ? '已停止' : '已禁用';
}

/**
 * 非运行项目的状态补充说明（运行中项目的 PID / 运行时长已挪到行尾指标条）
 */
function statusSub(item: Project): string {
  const k = statusKey(item);
  if (k === 'disabled') return '激活后可操作';
  if (k === 'ready') return '文件已发布，无常驻进程';
  return '进程未运行';
}

/**
 * 左栏项目行第二行：`类型 · 端口`。
 *
 * <p>端口只认端点探测结果——没探过就不画，不按 8080 这类惯例猜一个；
 * 行宽有限，类型用短标签，完整的「SpringBoot 单体」留给系统信息页。</p>
 *
 * @param item 项目
 * @returns 第二行文案
 */
function railSubline(item: Project): string {
  const type = typeLabel(item.projectType);
  const port = endpointCache[item.id]?.port;
  return port ? `${type} · :${port}` : type;
}

/**
 * 左栏行右侧的状态补充：运行中让位给运行时长，
 * 只有分组标题说不清的「已发布 / 已禁用」才补一句。
 *
 * @param item 项目
 * @returns 文案；空串表示这一行右侧不放东西
 */
function railState(item: Project): string {
  const k = statusKey(item);
  if (k === 'ready') return '已发布';
  if (k === 'disabled') return '已禁用';
  return '';
}

const STATUS_GROUPS: { key: StatusKey; label: string; short: string }[] = [
  { key: 'running', label: '运行中', short: '运行' },
  { key: 'stopped', label: '已停止', short: '停止' },
  { key: 'ready', label: '已发布', short: '发布' },
  { key: 'disabled', label: '已禁用', short: '禁用' },
];

/**
 * 筛选胶囊的计数与文案。
 *
 * <p>胶囊在 268px 左栏里要和计数挤一行，用两字短标签（运行 / 停止 / 发布 / 禁用），
 * 完整说法留给分组标题；写作「运行中」会把标签压成省略号。</p>
 */
const statusFilters = computed(() => {
  const counts: Record<StatusKey, number> = { running: 0, stopped: 0, ready: 0, disabled: 0 };
  list.value.forEach((i) => { counts[statusKey(i)] += 1; });
  return [
    { key: 'all' as const, label: '全部', count: list.value.length },
    ...STATUS_GROUPS.map((g) => ({ key: g.key, label: g.short, count: counts[g.key] })),
  ];
});

/** 各状态项目数（竖条折叠态 / 底部小结用） */
const statusCounts = computed<Record<StatusKey, number>>(() => {
  const counts: Record<StatusKey, number> = { running: 0, stopped: 0, ready: 0, disabled: 0 };
  list.value.forEach((i) => { counts[statusKey(i)] += 1; });
  return counts;
});

/**
 * 状态分布条的分段：只出有项目的状态，条按数量分配宽度。
 *
 * <p>和筛选胶囊不同，它不跟当前筛选走——这里要回答的是「这批项目整体什么状态」。</p>
 */
const statusDistribution = computed(() =>
  STATUS_GROUPS.map((g) => ({ key: g.key, label: g.label, count: statusCounts.value[g.key] }))
    .filter((d) => d.count > 0),
);

/** 重置筛选 / 搜索，并展开全部分组 */
function resetFilters() {
  statusFilter.value = 'all';
  keyword.value = '';
  collapsedGroups.value = new Set();
}

/** 扁平化过滤列表：按状态筛选 + 关键字搜索（纯前端，不额外发请求） */
const visibleList = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return list.value.filter((i) => {
    if (statusFilter.value !== 'all' && statusKey(i) !== statusFilter.value) return false;
    if (!kw) return true;
    return i.projectName.toLowerCase().includes(kw)
      || (i.projectPath || '').toLowerCase().includes(kw)
      || (i.logPath || '').toLowerCase().includes(kw);
  });
});

const visibleCount = computed(() => visibleList.value.length);

// 运行时长：前端每秒 tick 实时计算（不轮询后端），基准为项目 runningSince
const nowTs = ref(Date.now());
let runtimeTimer: ReturnType<typeof setInterval> | null = null;

function pad2(n: number) {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * 运行时长文案：前端每秒 tick 实时计算（不轮询后端），基准为项目 runningSince，
 * 输出 HH:mm:ss，超过 1 天加「N天」。
 *
 * <p>runningSince 缺失或非法时一律退化为「运行中」而不是「-」：状态灯和 PID 都是准的，
 * 缺的只是基准时间（例如 PID 由人工登记进库，没走启动链路）。左栏行尾、指标条、
 * 拓扑节点共用这一个口径，不允许多处各说各话（验收缺陷 D1）。</p>
 *
 * @param item 项目
 * @returns 运行时长或「运行中」
 */
function runtimeLabel(item: Project): string {
  const start = item.runningSince ? new Date(item.runningSince).getTime() : Number.NaN;
  if (Number.isNaN(start)) return '运行中';
  let sec = Math.max(0, Math.floor((nowTs.value - start) / 1000));
  const days = Math.floor(sec / 86400);
  sec -= days * 86400;
  const h = Math.floor(sec / 3600);
  sec -= h * 3600;
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  const clock = `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  return days > 0 ? `${days}天 ${clock}` : clock;
}

interface EnvVar { key: string; value: string; }
interface KVRow { key: string; value: string; }
/**
 * Docker 项目参数（存在项目 appConfig 的 JSON 对象里，与 Java 项目的环境变量数组互不冲突）。
 */
interface DockerCfg {
  dockerfile: string;
  context: string;
  image: string;
  ports: string;
  env: string;
  volumes: string;
  network: string;
  restart: string;
  buildArgs: string;
  command: string;
}

/** Docker 参数默认值（后端 DockerProjectSettings 有同一套默认值） */
function defaultDockerCfg(): DockerCfg {
  return {
    dockerfile: 'Dockerfile',
    context: '.',
    image: '',
    ports: '',
    env: '',
    volumes: '',
    network: '',
    restart: 'unless-stopped',
    buildArgs: '',
    command: '',
  };
}

/**
 * 从 appConfig 解析 Docker 参数。
 *
 * <p>旧数据/其它类型可能是环境变量数组（`[{key,value}]`），解析结果不是对象时
 * 一律按默认值处理，避免把 Java 项目的配置带进 Docker 表单。</p>
 *
 * @param raw appConfig 原始 JSON
 * @returns Docker 参数
 */
function parseDockerCfg(raw?: string): DockerCfg {
  const out = defaultDockerCfg();
  if (!raw) return out;
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
    (Object.keys(out) as (keyof DockerCfg)[]).forEach((k) => {
      const v = (obj as Record<string, unknown>)[k];
      if (typeof v === 'string') out[k] = v;
      else if (Array.isArray(v)) out[k] = v.join(' ');
    });
  } catch {
    // 非 JSON：按默认值处理
  }
  return out;
}

const form = ref({
  projectName: '',
  projectType: '',
  mainEntry: '',
  startScript: '',
  stopScript: '',
  restartScript: '',
  statusScript: '',
  projectPath: '',
  logPath: '',
  logMode: 'append',
  description: '',
  icon: '',
  envVars: [] as EnvVar[],
  jvmArgs: [] as string[],
  cmdArgs: [] as string[],
  serviceName: '',
  autostart: false,
  guardian: false,
  enabled: true,
  pid: '',
  appConfig: [] as EnvVar[],
  // Docker 项目参数（保存时序列化进 appConfig）
  docker: defaultDockerCfg(),
  configDir: '',
  libDir: '',
  nginxDir: '',
  // Git 自动发布配置
  gitUrl: '',
  gitBranch: 'main',
  gitAuthType: 'none',
  gitToken: '',
  gitBuildGoals: 'clean,package',
  gitSkipTests: true,
  // Maven 配置
  mavenHome: '',
  mavenVersion: '3.9.9',
  // 项目级 JDK：留空用 PATH 上的 java
  jdkHome: '',
  // 投放配置
  uploadExtract: true,
  uploadTargetDir: '',
  deployType: 'main',
  // 一次性定时发布
  scheduleEnabled: false,
  scheduleTime: '',
  // 定时发布状态（后端维护，只读展示）
  scheduleStatus: '',
  // Git 定时拉取（有更新才自动发布）
  gitPollEnabled: false,
  gitPollCron: '0 */5 * * * ?',
  // 最近一次轮询到的 commit（只读展示，不提交）
  gitLastCommit: '',
  // APM 高级选项：none=不注入，platform=平台自有 APM，skywalking=SkyWalking，arthas=Arthas 诊断
  apmType: 'none' as 'none' | 'platform' | 'skywalking' | 'arthas',
  apmJarPath: '',
  apmOptions: 'port=4567',
  swJarPath: '',
  swServiceName: '',
  swBackendService: '',
  swExtraArgs: '',
  arthasJarPath: '',
  arthasTelnetPort: 3658,
  arthasHttpPort: 8563,
});

/** Java 类项目类型（启动脚本走 java -jar，支持 -javaagent 挂载） */
const JAVA_APM_TYPES = ['springboot', 'fatjar', 'git'];

const editTabs = computed(() => {
  const tabs = [
    { name: 'basic', label: '基础信息', icon: 'InfoFilled' },
    { name: 'scripts', label: '脚本配置', icon: 'EditPen' },
    { name: 'vars', label: '变量设置', icon: 'Operation' },
    { name: 'system', label: '系统管理', icon: 'Setting' },
  ];
  // APM 注入属高级选项，仅 Java 类项目（启动脚本走 java -jar）提供
  if (JAVA_APM_TYPES.includes(form.value.projectType)) {
    tabs.push({ name: 'apm', label: 'APM 注入', icon: 'Cpu' });
  }
  // 备份记录仅在编辑已存在项目时可用（新建项目尚无 backups/）
  if (editingId.value != null) {
    tabs.push({ name: 'schedule', label: '定时发布', icon: 'Timer' });
    tabs.push({ name: 'backups', label: '备份记录', icon: 'Files' });
  }
  return tabs;
});

const entryPlaceholder = computed(() => {
  switch (form.value.projectType) {
    case 'springboot':
    case 'fatjar':
    case 'git':
      return '如：user-service.jar';
    case 'separated':
      return '如：app（可执行文件名）或 app.js';
    case 'docker':
      return '如：my-app（容器名，停止/状态按它判定）';
    case 'static':
    case 'nginx':
    case 'model':
      return '此类型无需主入口';
    default:
      return '请先选择项目类型';
  }
});

const MAIN_ENTRY_REQUIRED_TYPES = ['springboot', 'separated', 'git', 'docker'];
const mainEntryRequired = computed(() => MAIN_ENTRY_REQUIRED_TYPES.includes(form.value.projectType));
// 静态页面 / Nginx / 模型无主入口；其余类型显示主入口
const needsEntry = computed(() => !['static', 'nginx', 'model'].includes(form.value.projectType));
// Git 源码构建参数：类型为 git 时展开；老项目（非 git 类型但配过 gitUrl）保留可编辑，避免升级入口失配
const showGitSection = computed(() => form.value.projectType === 'git' || !!form.value.gitUrl);
// JDK 安装路径：只有走 java 的项目才有意义（springboot / fatjar / git / separated）
const showJavaSection = computed(() => ['springboot', 'fatjar', 'git', 'separated'].includes(form.value.projectType));

const scriptContext = computed(() => ({
  entry: form.value.mainEntry,
  log: form.value.logPath,
  path: form.value.projectPath,
  appName: form.value.projectName,
}));

/** APM tab 启动命令预览：展示保存后将会合入 jvmArgs 的 javaagent 参数 */
const apmPreviewArgs = computed(() => {
  const apm: ApmForm = {
    apmType: form.value.apmType,
    apmJarPath: form.value.apmJarPath,
    apmOptions: form.value.apmOptions,
    swJarPath: form.value.swJarPath,
    swServiceName: form.value.swServiceName,
    swBackendService: form.value.swBackendService,
    swExtraArgs: form.value.swExtraArgs,
    arthasJarPath: form.value.arthasJarPath,
    arthasTelnetPort: form.value.arthasTelnetPort,
    arthasHttpPort: form.value.arthasHttpPort,
  };
  return materializeApmArgs(apm, []).join(' ');
});

function typeLabel(t: string) {
  return ({
    springboot: 'SpringBoot',
    fatjar: 'FatJar',
    git: 'Git 源码部署',
    separated: '分离式',
    model: '模型',
    static: '静态页面',
    nginx: 'Nginx',
    docker: 'Docker',
  } as Record<string, string>)[t] || t || '未知';
}

/**
 * 部署类型的中文标签（升级弹框的项目基线信息用）
 *
 * @param t 部署类型
 * @returns 中文标签；空值显示「未设置」
 */
function deployTypeLabel(t?: string): string {
  return ({
    main: '仅主包',
    lib: '仅依赖',
    both: '主包 + 依赖',
  } as Record<string, string>)[t || ''] || '未设置';
}

/**
 * 项目类型对应的默认图标。
 *
 * <p>图标按部署语义区分，避免所有 Java 项目都显示 CPU：SpringBoot 用咖啡杯
 * 表示 Java 运行时，FatJar 用包裹表示独立产物，分离式用多文件表示主包+依赖，
 * 模型用魔法棒表示 AI 模型，Docker 用集装箱船表示容器。用户显式选择的
 * `project.icon` 仍优先于这里的默认值。</p>
 *
 * @param t 项目类型
 * @returns Element Plus 图标名；SpringBoot 返回内置 Java 标识
 */
function defaultIconByType(t: string) {
  switch (t) {
    case 'springboot':
      return 'BrandSpring';
    case 'fatjar':
      return 'BrandJava';
    case 'git':
      return 'BrandGit';
    case 'separated':
      return 'Files';
    case 'model':
      return 'MagicStick';
    case 'static':
      return 'Picture';
    case 'nginx':
      return 'BrandNginx';
    case 'docker':
      return 'BrandDocker';
    default:
      return 'Folder';
  }
}
function displayIcon(item: Project) {
  return item.icon || defaultIconByType(item.projectType);
}

async function loadList() {
  loading.value = true;
  try {
    const res = await http().get(`${BASE}/${releaseId.value}/projects`);
    list.value = unwrapResult<Project[]>(res) || [];
    fetchLibCounts();
  } catch (e) {
    message.error('加载项目列表失败');
  } finally {
    loading.value = false;
  }
}

async function fetchLibCounts() {
  const separated = list.value.filter((p) => p.projectType === 'separated' && p.libDir);
  if (separated.length === 0) return;
  for (const p of separated) {
    try {
      const res = await http().get(`${BASE}/project/${p.id}/lib/count`);
      const count = unwrapResult<number>(res);
      if (typeof count === 'number') {
        libCountMap.value[p.id] = count;
      }
    } catch {
      // 忽略单个项目计数失败
    }
  }
}

async function loadHostOs() {
  try {
    const relRes = await http().get(`${BASE}/list`);
    const releases = unwrapResult<any[]>(relRes) || [];
    const rel = releases.find((r) => r.id === releaseId.value);
    if (!rel?.hostId) {
      return;
    }
    // 路径选择器要用它打开该主机的文件管理，先记住
    releaseHostId.value = rel.hostId;
    const hostRes = await http().get('/ms/server/host');
    const hostsAll = unwrapResult<any[]>(hostRes) || [];
    hosts.value = hostsAll;
    const host = hostsAll.find((h) => h.id === rel.hostId);
    if (host) {
      releaseHostLabel.value = String(host.serverName || host.serverHostName || host.name || '');
      const os = String(host.serverHostOsType || '').toUpperCase();
      hostPlatform.value = os === 'WINDOWS' ? 'WINDOWS' : 'LINUX';
      if (os === 'WINDOWS') {
        hostOs.value = 'windows';
      }
    }
  } catch (e) {
    // 识别失败保持默认 linux
  }
}

/** 主机是否本机（采集方式 LOCAL：平台所在机器，不经 SSH 执行） */
function isLocalHost(h: any): boolean {
  return String(h?.serverHostCollectMode || '').toUpperCase() === 'LOCAL';
}

/**
 * 「绑定本机」：把当前发布的主机绑到平台所在机器。
 *
 * <p>已存在本机主机就直接回填；否则按后端 {@code /local-address} 首选用网卡地址
 * （拿不到退回 127.0.0.1）新建一条 LOCAL 主机，再用发布更新接口把 hostId/hostIp
 * 绑到该主机。采集方式决定执行通道，平台类型由后端按运行机器 {@code os.name} 覆盖。
 * 成功后重拉主机信息并刷新项目列表（项目详情里的发布主机显示随之更新）。</p>
 */
async function bindLocalHost() {
  if (bindingLocal.value) return;
  bindingLocal.value = true;
  try {
    let host = hosts.value.find(isLocalHost) || null;
    if (!host) {
      let address = '';
      try {
        address = (await fetchLocalAddress()) || '';
      } catch {
        address = '';
      }
      host = await saveHost(null, {
        serverHostName: '本机（服务端）',
        serverHostAddress: address || '127.0.0.1',
        serverHostPort: 22,
        serverHostOsType: 'LINUX', // 占位，后端按本机 OS 覆盖
        serverHostCollectMode: 'LOCAL',
        serverHostSshEnabled: 1,
        serverHostRemoteEnabled: 1,
        serverHostStatus: 1,
        serverHostDescription: '平台所在机器：发布动作本地执行，不经 SSH',
      } as any);
      hosts.value = [...hosts.value, host];
    }
    if (!host) {
      toastError(new Error('未创建成功'), '绑定本机失败');
      return;
    }
    const relRes = await http().get(`${BASE}/list`);
    const releases = unwrapResult<any[]>(relRes) || [];
    const rel = releases.find((r) => r.id === releaseId.value);
    await http()
      .put(`${BASE}/${releaseId.value}`)
      .data({
        hostId: host.id,
        hostIp: host.serverHostAddress,
        releaseName: rel?.releaseName ?? null,
      } as any);
    releaseHostId.value = host.id;
    releaseHostLabel.value = String(host.serverHostName || host.serverHostAddress || '');
    hostPlatform.value = String(host.serverHostOsType || 'LINUX').toUpperCase() === 'WINDOWS' ? 'WINDOWS' : 'LINUX';
    message.success(`已绑定本机（${host.serverHostAddress}），发布动作本地执行`);
    loadList();
  } catch (e: any) {
    toastError(e, '绑定本机失败');
  } finally {
    bindingLocal.value = false;
  }
}

function resetForm() {
  form.value = {
    projectName: '',
    projectType: '',
    mainEntry: '',
    startScript: '',
    stopScript: '',
    restartScript: '',
    statusScript: '',
    projectPath: '',
    logPath: '',
    logMode: 'append',
    description: '',
    icon: '',
    envVars: [],
    jvmArgs: [],
    cmdArgs: [],
    serviceName: '',
    autostart: false,
    guardian: false,
    enabled: true,
    pid: '',
    appConfig: [],
    docker: defaultDockerCfg(),
    configDir: '',
    libDir: '',
    nginxDir: '',
    gitUrl: '',
    gitBranch: 'main',
    gitAuthType: 'none',
    gitToken: '',
    gitBuildGoals: 'clean,package',
    gitSkipTests: true,
    mavenHome: '',
    mavenVersion: '3.9.9',
    jdkHome: '',
    uploadExtract: true,
    uploadTargetDir: '',
    deployType: 'main',
    scheduleEnabled: false,
    scheduleTime: '',
    scheduleStatus: '',
    gitPollEnabled: false,
    gitPollCron: '0 */5 * * * ?',
    gitLastCommit: '',
    apmType: 'none' as 'none' | 'platform' | 'skywalking' | 'arthas',
    apmJarPath: '',
    apmOptions: 'port=4567',
    swJarPath: '',
    swServiceName: '',
    swBackendService: '',
    swExtraArgs: '',
    arthasJarPath: '',
    arthasTelnetPort: 3658,
    arthasHttpPort: 8563,
  };
}

function openCreateDialog() {
  editingId.value = null;
  resetForm();
  // 新建默认自动生成脚本：选完类型/地址就能直接跑
  scriptMode.value = 'auto';
  scriptAutoDirty.value = false;
  activeTab.value = 'basic';
  dialogVisible.value = true;
  // 模型可能在页面加载后才启用：每次打开弹框都补一次（已有可用模型时内部直接返回）
  void ensureAiModels();
}

function openEditDialog(item: Project) {
  editingId.value = item.id;
  form.value = {
    projectName: item.projectName ?? '',
    projectType: item.projectType ?? '',
    // 后端对空值字段可能整体省略（非空序列化），一律兜空，避免 handleSave 里 .trim() 抛错
    mainEntry: item.mainEntry ?? '',
    startScript: item.startScript ?? '',
    stopScript: item.stopScript ?? '',
    restartScript: item.restartScript ?? '',
    statusScript: item.statusScript ?? '',
    projectPath: item.projectPath ?? '',
    logPath: item.logPath ?? '',
    logMode: item.logMode || 'append',
    description: item.description ?? '',
    icon: item.icon ?? '',
    envVars: parseJson<EnvVar>(item.envVars, [])
      .filter((r) => r && typeof r.key === 'string')
      .map((r) => ({ key: r.key, value: r.value ?? '' })),
    jvmArgs: parseJson<string>(item.jvmArgs, []).filter((a) => typeof a === 'string'),
    cmdArgs: parseJson<string>(item.cmdArgs, []).filter((a) => typeof a === 'string'),
    serviceName: item.serviceName || '',
    autostart: !!item.autostart,
    guardian: !!item.guardian,
    enabled: item.enabled === undefined ? true : !!item.enabled,
    pid: item.pid || '',
    appConfig: parseJson<EnvVar>(item.appConfig, [])
      .filter((r) => r && typeof r.key === 'string')
      .map((r) => ({ key: r.key, value: r.value ?? '' })),
    docker: parseDockerCfg(item.appConfig),
    configDir: item.configDir || '',
    libDir: item.libDir || '',
    nginxDir: item.nginxDir || '',
    gitUrl: item.gitUrl || '',
    gitBranch: item.gitBranch || 'main',
    gitAuthType: item.gitAuthType || 'none',
    gitToken: item.gitToken || '',
    gitBuildGoals: item.gitBuildGoals || 'clean,package',
    gitSkipTests: item.gitSkipTests === undefined ? true : !!item.gitSkipTests,
    mavenHome: item.mavenHome || '',
    mavenVersion: item.mavenVersion || '3.9.9',
    jdkHome: item.jdkHome || '',
    uploadExtract: item.uploadExtract === undefined ? true : !!item.uploadExtract,
    uploadTargetDir: item.uploadTargetDir || '',
    deployType: item.deployType || 'main',
    scheduleEnabled: !!item.scheduleEnabled,
    // el-date-picker 的 value-format 与后端 LocalDateTime 对齐，秒级即可
    scheduleTime: item.scheduleTime ? String(item.scheduleTime).replace(' ', 'T').slice(0, 19) : '',
    scheduleStatus: item.scheduleStatus || '',
    gitPollEnabled: !!item.gitPollEnabled,
    gitPollCron: item.gitPollCron || '0 */5 * * * ?',
    gitLastCommit: item.gitLastCommit || '',
    ...parseApmConfig(parseJson<string>(item.jvmArgs, [])),
  };
  // 已有项目默认自定义：保留线上正在用的脚本，用户想重算可手动切「自动生成」
  scriptMode.value = 'custom';
  scriptAutoDirty.value = false;
  activeTab.value = 'basic';
  dialogVisible.value = true;
  void ensureAiModels();
}

/** APM 类型描述（仅现有 jvmArgs 中的 javaagent 项会出现在这里） */
type ApmType = 'none' | 'platform' | 'skywalking' | 'arthas';

interface ApmForm {
  apmType: ApmType;
  apmJarPath: string;
  apmOptions: string;
  swJarPath: string;
  swServiceName: string;
  swBackendService: string;
  swExtraArgs: string;
  arthasJarPath: string;
  arthasTelnetPort: number;
  arthasHttpPort: number;
}

/**
 * 项目卡片显示的 APM 配置徽标；无 APM 注入时返回空串。
 * SkyWalking 依据 agent 文件名/SkyWalking 参数识别，其余 javaagent 视为平台自有 APM。
 */
function apmLabel(item: Project): string {
  if (!JAVA_APM_TYPES.includes(item.projectType)) return '';
  const cfg = parseApmConfig(parseJson<string>(item.jvmArgs, []));
  if (cfg.apmType === 'skywalking') return 'SkyWalking';
  if (cfg.apmType === 'arthas') return 'Arthas';
  if (cfg.apmType === 'platform') return 'APM';
  return '';
}

/**
 * 该项目是否注入了会向 APM 观测台上报数据的 agent。
 *
 * <p>Arthas 只是运行时诊断工具，不产生观测数据，因此不算；平台自有 APM 与
 * SkyWalking 才在服务列表里有对应的服务名。</p>
 *
 * @param item 项目
 * @returns 是否可跳转 APM 观测台
 */
function hasObservableApm(item: Project): boolean {
  if (!JAVA_APM_TYPES.includes(item.projectType)) return false;
  const cfg = parseApmConfig(parseJson<string>(item.jvmArgs, []));
  return cfg.apmType === 'platform' || cfg.apmType === 'skywalking';
}

/**
 * 从项目持久化后的 jvmArgs 反解 APM 高级配置。
 * SkyWalking 依据 agent 文件/参数标记识别；Arthas 依据 agent 文件名识别；其余 javaagent 视为平台自有 APM。
 */
function parseApmConfig(jvm: string[]): ApmForm {
  const agent = jvm.find((a) => a.startsWith('-javaagent:'));
  // Java 语法：-javaagent:jarpath[=options]，options 由首个 = 分隔
  const raw = agent ? agent.slice('-javaagent:'.length) : '';
  const eq = raw.indexOf('=');
  const path = eq >= 0 ? raw.slice(0, eq) : raw;
  const options = eq >= 0 ? raw.slice(eq + 1) : '';
  const swName = jvm.find((a) => a.startsWith('-Dskywalking.agent.service_name='));
  const swBackend = jvm.find((a) => a.startsWith('-Dskywalking.collector.backend_service='));
  const swExtra = jvm
    .filter((a) => a.startsWith('-Dskywalking.') && a !== swName && a !== swBackend)
    .join(' ');
  const isSkyWalking = /skywalking|sky-agent/i.test(path) || !!swName || !!swBackend;
  const isArthas = /arthas/i.test(path);
  if (isSkyWalking) {
    return {
      apmType: 'skywalking',
      apmJarPath: '',
      apmOptions: 'port=4567',
      swJarPath: path,
      swServiceName: swName ? swName.split('=').slice(1).join('=') : '',
      swBackendService: swBackend ? swBackend.split('=').slice(1).join('=') || '' : '',
      swExtraArgs: swExtra,
      arthasJarPath: '',
      arthasTelnetPort: 3658,
      arthasHttpPort: 8563,
    };
  }
  if (isArthas) {
    return {
      apmType: 'arthas',
      apmJarPath: '',
      apmOptions: '',
      swJarPath: '',
      swServiceName: '',
      swBackendService: '',
      swExtraArgs: '',
      arthasJarPath: path,
      arthasTelnetPort: 3658,
      arthasHttpPort: 8563,
    };
  }
  if (agent) {
    return {
      apmType: 'platform',
      apmJarPath: path,
      apmOptions: options || 'port=4567',
      swJarPath: '',
      swServiceName: '',
      swBackendService: '',
      swExtraArgs: '',
      arthasJarPath: '',
      arthasTelnetPort: 3658,
      arthasHttpPort: 8563,
    };
  }
  return {
    apmType: 'none',
    apmJarPath: '',
    apmOptions: 'port=4567',
    swJarPath: '',
    swServiceName: '',
    swBackendService: '',
    swExtraArgs: '',
    arthasJarPath: '',
    arthasTelnetPort: 3658,
    arthasHttpPort: 8563,
  };
}

/** 平台管理的 APM 注入参数前缀：切类型/停用时只清这些，用户自己的其它 JVM 参数原样保留 */
const APM_ARG_PREFIXES = ['-javaagent:', '-Dskywalking.', '-Darthas.'];

function stripApmArgs(jvm: string[]): string[] {
  return jvm.filter((a) => !APM_ARG_PREFIXES.some((p) => a.startsWith(p)));
}

/** 保存前把 APM 高级选项合入 jvmArgs（选择启用时替换旧的 APM javaagent / skywalking 项） */
function materializeApmArgs(apm: ApmForm, jvm: string[]): string[] {
  const rest = stripApmArgs(jvm);
  if (apm.apmType === 'none') {
    // 「不启用」要真的把上一轮的注入摘掉，否则界面上关了、启动命令里还在挂 agent
    return rest;
  }
  if (apm.apmType === 'platform' && apm.apmJarPath.trim()) {
    const base = `-javaagent:${apm.apmJarPath.trim()}`;
    const opts = apm.apmOptions?.trim();
    return [opts ? `${base}=${opts}` : base, ...rest];
  }
  if (apm.apmType === 'skywalking' && apm.swJarPath.trim()) {
    const out = [`-javaagent:${apm.swJarPath.trim()}`, ...rest];
    if (apm.swServiceName?.trim()) out.push(`-Dskywalking.agent.service_name=${apm.swServiceName.trim()}`);
    if (apm.swBackendService?.trim()) out.push(`-Dskywalking.collector.backend_service=${apm.swBackendService.trim()}`);
    out.push(...(apm.swExtraArgs || '').split(/\s+/).map((x) => x.trim()).filter(Boolean));
    return out;
  }
  if (apm.apmType === 'arthas' && apm.arthasJarPath.trim()) {
    const out = [`-javaagent:${apm.arthasJarPath.trim()}`, ...rest];
    if (apm.arthasTelnetPort) out.push(`-Darthas.telnet.port=${apm.arthasTelnetPort}`);
    if (apm.arthasHttpPort) out.push(`-Darthas.http.port=${apm.arthasHttpPort}`);
    return out;
  }
  return rest;
}

function parseJson<T>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw || !raw.trim()) return fallback;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : fallback;
  } catch {
    return fallback;
  }
}

// ---- 变量写入脚本（托管块，幂等） ----
const VARS_BEGIN = '# >>> VARS (auto-managed) >>>';
const VARS_END = '# <<< VARS (auto-managed) <<<';
const VARS_BLOCK_RE = /# >>> VARS \(auto-managed\) >>>[\s\S]*?# <<< VARS \(auto-managed\) <<<\n?/;

function buildVarsBlock(): string {
  const envs = form.value.envVars.filter((r) => r.key.trim());
  const jvms = form.value.jvmArgs.map((a) => a.trim()).filter(Boolean);
  const args = form.value.cmdArgs.map((a) => a.trim()).filter(Boolean);
  if (!envs.length && !jvms.length && !args.length) return '';
  const ps = hostOs.value === 'windows';
  const lines: string[] = [VARS_BEGIN];
  if (ps) {
    envs.forEach((r) => lines.push(`$env:${r.key.trim()} = '${r.value.replace(/'/g, "''")}'`));
    lines.push(`$JvmArgs = @(${jvms.map((a) => `'${a.replace(/'/g, "''")}'`).join(',')})`);
    lines.push(`$AppArgs = @(${args.map((a) => `'${a.replace(/'/g, "''")}'`).join(',')})`);
  } else {
    envs.forEach((r) => lines.push(`export ${r.key.trim()}='${r.value.replace(/'/g, "'\\''")}'`));
    lines.push(`JVM_ARGS='${jvms.map((a) => a.replace(/'/g, "'\\''")).join(' ')}'`);
    lines.push(`APP_ARGS='${args.map((a) => a.replace(/'/g, "'\\''")).join(' ')}'`);
  }
  lines.push(VARS_END);
  return lines.join('\n');
}

function injectVarsBlock(script: string, block: string): string {
  if (VARS_BLOCK_RE.test(script)) {
    return script.replace(VARS_BLOCK_RE, block ? block + '\n' : '');
  }
  return block ? block + '\n' + script : script;
}

function applyArgsToken(script: string): string {
  return script
    .replace(/__JVMARGS__/g, hostOs.value === 'windows' ? '$JvmArgs' : '$JVM_ARGS')
    .replace(/__ARGS__/g, hostOs.value === 'windows' ? '$AppArgs' : '$APP_ARGS');
}

/**
 * 按项目配置的 JDK 安装路径改写 java 调用点（与后端 ProjectPlatformProvider.applyJava 同口径）。
 *
 * <p>这里只是让「预览/保存的脚本」与真正下发的脚本一致；执行期后端仍会再改写一次，
 * 且两种写法都只在未改写时命中，不会重复加前缀。</p>
 *
 * @param script 启动/重启脚本
 * @returns 改写后的脚本
 */
function applyProjectJava(script: string): string {
  const raw = (form.value.jdkHome || '').trim().replace(/[/\\]+$/, '');
  if (!script || !raw) {
    return script;
  }
  if (hostOs.value === 'windows') {
    const home = raw.replace(/\//g, '\\');
    // Win32_Process.Create 起的进程继承 WMI 自己的环境，脚本里的 $env: 传不到子进程，
    // 必须在被创建的 cmd 命令行里就地 set；路径含空格时绝对 exe 会被 cmd 的引号规则拆坏，
    // 所以前置 PATH、命令名保持 java。
    const prefix = `set "JAVA_HOME=${home}" && set "PATH=${home}\\bin;%PATH%" && `;
    return script
      .replace(/\$inner = 'java '/g, `$inner = '${prefix.replace(/'/g, "''")}java '`)
      .replace(/start "" \/b "java"/g, `${prefix}start "" /b "java"`);
  }
  const home = raw.replace(/\\/g, '/');
  const exe = home.endsWith('/java')
    ? home
    : home.endsWith('/bin') ? `${home}/java` : `${home}/bin/java`;
  const base = exe.replace(/\/bin\/java$/, '');
  const q = (v: string) => v.replace(/'/g, `'\\''`);
  return script.replace(/nohup java /g, `JAVA_HOME='${q(base)}' nohup '${q(exe)}' `);
}

function materializeVars() {
  const block = buildVarsBlock();
  form.value.startScript = applyProjectJava(applyArgsToken(injectVarsBlock(form.value.startScript || '', block)));
  form.value.restartScript = applyProjectJava(applyArgsToken(injectVarsBlock(form.value.restartScript || '', block)));
}

// ---- 一键生成全部脚本 ----
const anyScriptEmpty = computed(() =>
  [!form.value.startScript, !form.value.stopScript, !form.value.restartScript, !form.value.statusScript].some(Boolean),
);
const autogenLoading = ref(false);

/**
 * 用当前基础信息填充模板：Docker 项目额外把 `__DK_*` 展开成实际参数
 * （与后端 DockerProjectSettings 同口径），使预览与保存的脚本即可直接执行。
 *
 * @param tpl 模板
 * @returns 四段脚本
 */
function fillFromTemplate(tpl: Parameters<typeof fillTemplate>[0]) {
  const filled = fillTemplate(tpl, {
    entry: form.value.mainEntry,
    log: form.value.logPath,
    path: form.value.projectPath,
    appName: form.value.projectName,
    logOp: form.value.logMode === 'truncate' ? '>' : '>>',
  });
  if (form.value.projectType !== 'docker') {
    return filled;
  }
  const expand = (s: string) =>
    expandDockerTemplate(s, form.value.docker, form.value.mainEntry, form.value.projectName);
  return {
    start: expand(filled.start),
    stop: expand(filled.stop),
    restart: expand(filled.restart),
    status: expand(filled.status),
  };
}

/**
 * 用内置模板补齐为空的脚本（已手写的不覆盖）
 *
 * @param silent 静默模式：保存前自动补全时不弹校验/成功提示
 * @returns 是否成功套用模板
 */
function fillScriptsFromTemplate(silent = false): boolean {
  if (!form.value.projectType) {
    if (!silent) {
      message.error('请先在「基础信息」选择项目类型');
      activeTab.value = 'basic';
    }
    return false;
  }
  if (!form.value.projectPath) {
    if (!silent) {
      message.error('请先在「基础信息」填写项目地址');
      activeTab.value = 'basic';
    }
    return false;
  }
  // 模板按「OS + 类型」精确挑选，不再依赖数组顺序（模型等类型以前会错拿通用模板）
  const tpl = bestTemplate(hostOs.value, form.value.projectType);
  if (!tpl) {
    if (!silent) message.error('当前类型暂无内置模板');
    return false;
  }
  try {
    const filled = fillFromTemplate(tpl);
    // 仅填充为空的脚本，已手写的不覆盖
    if (!form.value.startScript) form.value.startScript = filled.start;
    if (!form.value.stopScript) form.value.stopScript = filled.stop;
    if (!form.value.restartScript) form.value.restartScript = filled.restart;
    if (!form.value.statusScript && filled.status) form.value.statusScript = filled.status;
    if (!silent) message.success('已根据基础配置生成脚本');
    return true;
  } catch (e: any) {
    if (!silent) message.error(e?.message || '脚本生成失败');
    return false;
  }
}

/**
 * 一键生成四个脚本：按「OS + 项目类型」内置模板 + 项目字段展开，
 * 覆盖 启动/停止/重启/状态，并立即展开 __JVMARGS__/__ARGS__ 为可直接执行的命令。
 */
async function autoGenerateScripts() {
  if (!form.value.projectType) {
    message.error('请先在「基础信息」选择项目类型');
    activeTab.value = 'basic';
    return;
  }
  if (!form.value.projectPath) {
    message.error('请先在「基础信息」填写项目地址');
    activeTab.value = 'basic';
    return;
  }
  const tpl = bestTemplate(hostOs.value, form.value.projectType);
  if (!tpl) {
    message.error('当前类型暂无内置模板');
    return;
  }
  const hasAny = [form.value.startScript, form.value.stopScript, form.value.restartScript, form.value.statusScript]
    .some((s) => (s || '').trim());
  if (hasAny) {
    try {
      await message.confirm('将用内置模板覆盖当前四个脚本，是否继续？', '一键生成脚本');
    } catch {
      return;
    }
  }
  autogenLoading.value = true;
  try {
    const filled = fillFromTemplate(tpl);
    form.value.startScript = filled.start;
    form.value.stopScript = filled.stop;
    form.value.restartScript = filled.restart;
    form.value.statusScript = filled.status || '';
    // 展开 __JVMARGS__/__ARGS__ 为 $JVM_ARGS/$APP_ARGS（或 PS 变量）并注入变量块，保证生成即可用
    materializeVars();
    message.success('已生成 启动·停止·重启·状态 四个脚本');
  } catch (e: any) {
    message.error(e?.message || '脚本生成失败');
  } finally {
    autogenLoading.value = false;
  }
}

// ---- 脚本模式：自动生成（默认） / 自定义 ----
/** 自动=按类型+地址生成；custom=用户自己编辑四个脚本 */
const scriptMode = ref<'auto' | 'custom'>('auto');

/** 自动模式是否有足够信息生成脚本 */
const scriptAutoReady = computed(() => !!form.value.projectType && !!form.value.projectPath.trim());

/** 用户在自动模式里手改过任一脚本：之后基础信息变化不再实时覆盖 */
const scriptAutoDirty = ref(false);

type ScriptField = 'startScript' | 'stopScript' | 'restartScript' | 'statusScript';

/** 自动模式预览（直接读当前四个脚本字段，保存时用的就是它们） */
const scriptPreviewRows: { key: ScriptField; label: string }[] = [
  { key: 'startScript', label: '启动命令' },
  { key: 'stopScript', label: '停止命令' },
  { key: 'restartScript', label: '重启命令' },
  { key: 'statusScript', label: '状态命令' },
];

/**
 * 自动模式里直接编辑某条脚本：写入表单并标记「已手改」。
 *
 * @param key 脚本字段
 * @param e   输入事件
 */
function onAutoScriptEdit(key: ScriptField, e: Event) {
  form.value[key] = (e.target as HTMLTextAreaElement).value;
  scriptAutoDirty.value = true;
}

/**
 * 按当前基础配置重新生成四个脚本（自动模式）。
 *
 * @param notify 是否弹成功提示（自动刷新调用时不弹）
 * @returns 是否生成成功
 */
function regenerateScripts(notify = false): boolean {
  if (!form.value.projectType || !form.value.projectPath.trim()) {
    return false;
  }
  const tpl = bestTemplate(hostOs.value, form.value.projectType);
  if (!tpl) {
    return false;
  }
  try {
    const filled = fillFromTemplate(tpl);
    form.value.startScript = filled.start;
    form.value.stopScript = filled.stop;
    form.value.restartScript = filled.restart;
    form.value.statusScript = filled.status || '';
    // 展开 __JVMARGS__/__ARGS__ 并注入变量块，保证「生成即可用」
    materializeVars();
    // 程序化重算意味着放弃手改，重新回到实时跟随
    scriptAutoDirty.value = false;
    if (notify) message.success('已按当前配置重新生成脚本');
    return true;
  } catch (e: any) {
    if (notify) message.error(e?.message || '脚本生成失败');
    return false;
  }
}

/**
 * 切换脚本模式；切回自动时立即重算，避免展示过期脚本。
 *
 * @param mode 目标模式
 */
function switchScriptMode(mode: 'auto' | 'custom') {
  const from = scriptMode.value;
  scriptMode.value = mode;
  if (mode !== 'auto' || from === 'auto') {
    return;
  }
  // 从自定义切到自动时，已有脚本先原样保留：旧逻辑会立刻用模板覆盖，
  // 用户还没点 AI 生成，手写内容就已经没了。
  const hasScript = [
    form.value.startScript,
    form.value.stopScript,
    form.value.restartScript,
    form.value.statusScript,
  ].some((s) => (s || '').trim());
  if (hasScript) {
    scriptAutoDirty.value = true;
    if (scriptAutoReady.value) {
      message.info('已保留当前脚本；如需按基础信息重算，点「恢复自动生成」');
    }
    return;
  }
  if (scriptAutoReady.value) {
    regenerateScripts(false);
  }
}

// ---- AI 生成脚本：与内置模板并存，无模型 / 失败时仍可回退模板 ----
/** 可用对话模型（拿不到就为空：AI 入口不可用，用户仍可用内置模板） */
const aiModels = ref<CommandModel[]>([]);
/** 当前选择的模型标识 */
const aiModel = ref('');
/** 生成中 */
const aiGenerating = ref(false);
/** 当前阶段文案（生成两段：三件套 + 状态脚本） */
const aiStage = ref('');
/** 模型列表是否已成功拿到；空列表不锁定，下次打开弹框会重试 */
let aiModelsLoaded = false;
/** 生成序号：关闭弹框后，迟到的 AI 结果不能写进下一个项目 */
let aiRunSeq = 0;

// 关窗即作废本轮生成（请求无法真正取消，但结果不再回写）
watch(dialogVisible, (v) => {
  if (!v) {
    aiRunSeq += 1;
    aiGenerating.value = false;
    aiStage.value = '';
  }
});

/**
 * 懒加载模型列表。
 *
 * <p>拿不到模型不报错：发布页的主流程不能因为一个可选能力挂掉，按钮会提示先启用模型，
 * 用户仍可继续用内置模板。</p>
 */
async function ensureAiModels() {
  if (aiModelsLoaded) {
    return;
  }
  // 优先只要对话模型：/v2/command/models 不带过滤时还会返回向量 / 绘图等模型，
  // 误选后生成必然失败。若服务端没有打 capabilities 标签，再退回全量列表。
  let models = await listCommandModels('chat');
  if (!models.length) {
    models = await listCommandModels();
  }
  aiModels.value = models;
  if (!models.length) {
    // 空列表可能是模型还没启用，也可能是瞬时失败：不锁死，下次打开弹框再拉
    return;
  }
  aiModelsLoaded = true;
  const stillValid = models.some((m) => (m.code || m.name) === aiModel.value);
  if (!stillValid) {
    aiModel.value = models[0].code || models[0].name;
  }
}

/**
 * 用 AI 生成四段部署脚本。
 *
 * <p>参数全部取自当前表单；JDK、环境变量、JVM / 程序参数没有独立的后端字段，
 * 由 scriptAi 折进 requirement。生成结果写回四个字段并标记「已手改」，
 * 这样基础信息再变不会把用户（或 AI）刚生成的脚本冲掉。</p>
 */
async function aiGenerateScripts() {
  if (!scriptAutoReady.value) {
    message.error('请先在「基础信息」选择项目类型并填写项目地址');
    activeTab.value = 'basic';
    return;
  }
  if (!aiModels.value.length) {
    // 不用模板兜底覆盖：用户可能已经手改过脚本，静默重算会直接丢掉这些修改。
    message.warning('暂无可用 AI 模型，请先在 AI 设置中启用对话模型；当前脚本不会被覆盖');
    return;
  }
  aiGenerating.value = true;
  aiStage.value = '准备参数';
  const runId = ++aiRunSeq;
  try {
    const env = form.value.envVars
      .filter((r) => r.key.trim())
      .map((r) => `${r.key.trim()}=${r.value}`)
      .join('\n');
    const scripts = await generateDeploymentScripts(
      {
        os: hostOs.value,
        projectType: form.value.projectType,
        mainEntry: form.value.mainEntry,
        projectPath: form.value.projectPath,
        logPath: form.value.logPath,
        appName: form.value.projectName,
        jdkHome: form.value.jdkHome,
        env,
        jvmArgs: form.value.jvmArgs.map((a) => a.trim()).filter(Boolean).join(' '),
        appArgs: form.value.cmdArgs.map((a) => a.trim()).filter(Boolean).join(' '),
        docker: form.value.projectType === 'docker',
      },
      {
        model: aiModel.value,
        onProgress: (s) => {
          // 弹框已关闭 / 已换项目：不再把旧阶段的文案写回当前弹框
          if (runId === aiRunSeq) {
            aiStage.value = s;
          }
        },
      },
    );
    // 弹框已关闭 / 已给另一个项目重新生成：丢弃本次结果
    if (runId !== aiRunSeq || !dialogVisible.value) {
      return;
    }
    form.value.startScript = scripts.start;
    form.value.stopScript = scripts.stop;
    form.value.restartScript = scripts.restart;
    form.value.statusScript = scripts.status;
    // AI 产出的是一次性结果：后续基础信息变化不再自动覆盖，用户可继续手改
    scriptAutoDirty.value = true;
    message.success('AI 已生成四个脚本，确认后可继续修改');
  } catch (e: any) {
    // 用户已关闭弹框或换了项目：这是被放弃的请求，不能再弹一条红色错误
    if (runId === aiRunSeq) {
      message.error(e?.message || 'AI 生成脚本失败');
    }
  } finally {
    if (runId === aiRunSeq) {
      aiGenerating.value = false;
      aiStage.value = '';
    }
  }
}

// 自动模式：基础信息一改就重算，用户始终看到「保存后真正会执行」的脚本
watch(
  [
    () => form.value.projectType,
    () => form.value.projectPath,
    () => form.value.logPath,
    () => form.value.mainEntry,
    () => form.value.projectName,
    () => form.value.logMode,
    // Docker 参数会展开进脚本（端口/环境变量/镜像名…），改动后预览必须同步
    () => JSON.stringify(form.value.docker),
    hostOs,
  ],
  () => {
    if (!dialogVisible.value || scriptMode.value !== 'auto') return;
    // 用户手改过脚本后不再实时覆盖，避免刚敲的命令被基础字段一变就冲掉
    if (scriptAutoDirty.value) return;
    regenerateScripts(false);
  },
);

async function handleSave() {
  if (!form.value.projectName.trim()) {
    message.error('请填写「项目名称」');
    return;
  }
  if (!form.value.projectType) {
    message.error('请选择「项目类型」');
    return;
  }
  if (!form.value.projectPath.trim()) {
    message.error('请填写「项目地址」');
    return;
  }
  if (!form.value.logPath.trim()) {
    message.error('请填写「日志地址」');
    return;
  }
  if (mainEntryRequired.value && !(form.value.mainEntry ?? '').trim()) {
    message.error('当前项目类型必须填写「主入口名称」');
    return;
  }
  if (form.value.scheduleEnabled && !form.value.scheduleTime) {
    message.error('请选择「定时发布时间」');
    return;
  }
  if (form.value.gitPollEnabled && !form.value.gitPollCron.trim()) {
    message.error('请填写「Git 轮询 cron」');
    return;
  }
  // 规范化自定义服务名（仅小写字母数字、-、_）
  form.value.serviceName = form.value.serviceName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/(^-|-$)/g, '');
  try {
    // 先算 APM，再生成/刷新脚本。脚本里的 VARS 块由 materializeVars() 从当前 jvmArgs 重建；
    // 若顺序反过来，关闭 APM 时只会清掉 jvmArgs，自定义脚本仍保留旧的 -javaagent，
    // 表现为「界面显示不启用、启动命令还在挂 agent」。
    form.value.jvmArgs = materializeApmArgs(
      {
        apmType: form.value.apmType,
        apmJarPath: form.value.apmJarPath,
        apmOptions: form.value.apmOptions,
        swJarPath: form.value.swJarPath,
        swServiceName: form.value.swServiceName,
        swBackendService: form.value.swBackendService,
        swExtraArgs: form.value.swExtraArgs,
        arthasJarPath: form.value.arthasJarPath,
        arthasTelnetPort: form.value.arthasTelnetPort,
        arthasHttpPort: form.value.arthasHttpPort,
      },
      form.value.jvmArgs,
    );
    // 脚本：自动模式下未手改则按当前配置重算；手改过就保留用户命令（仅补空项）
    if (scriptMode.value === 'auto') {
      if (scriptAutoDirty.value) {
        fillScriptsFromTemplate(true);
        materializeVars();
      } else if (!regenerateScripts(false)) {
        message.error('自动生成脚本失败：当前项目类型暂无内置模板');
        return;
      }
    } else {
      // 自定义脚本保留命令正文，但必须同步受管的 VARS 块，否则 APM/变量变更不生效
      fillScriptsFromTemplate(true);
      materializeVars();
    }
    const { apmType, apmJarPath, apmOptions, swJarPath, swServiceName, swBackendService, swExtraArgs, arthasJarPath, arthasTelnetPort, arthasHttpPort, gitLastCommit, scheduleStatus, docker, ...projectForm } = form.value;
    const payload = {
      ...projectForm,
      // 空串要转 null：后端 null 表示「不修改」，空串会让 LocalDateTime 反序列化失败
      scheduleTime: form.value.scheduleTime ? form.value.scheduleTime.replace(' ', 'T').slice(0, 19) : null,
      envVars: JSON.stringify(form.value.envVars),
      jvmArgs: JSON.stringify(form.value.jvmArgs),
      cmdArgs: JSON.stringify(form.value.cmdArgs),
      // Docker 项目把参数存成 JSON 对象；其它类型仍然存环境变量数组
      appConfig:
        form.value.projectType === 'docker'
          ? JSON.stringify(form.value.docker)
          : JSON.stringify(form.value.appConfig),
    };
    if (editingId.value != null) {
      await http().put(`${BASE}/project/${editingId.value}`).data(payload);
      message.success('更新成功');
    } else {
      await http().post(`${BASE}/project`).data({ ...payload, releaseId: releaseId.value });
      message.success('创建成功');
    }
    dialogVisible.value = false;
    loadList();
  } catch (e: any) {
    toastError(e, '保存失败');
  }
}

// ---- 禁用 / 激活 ----
async function toggleEnabled(item: Project) {
  const next = item.enabled === false;
  try {
    // 走专用开关接口：后端记 toggle 操作日志，前端「启用/禁用」筛选才查得到
    await http().put(`${BASE}/project/${item.id}/enabled`).query({ enabled: next });
    message.success(next ? '已激活' : '已禁用');
    loadList();
  } catch (e: any) {
    toastError(e, '操作失败');
  }
}

function onMoreCommand(item: Project, command: string) {
  switch (command) {
    case 'info':
      openInfoTab(item);
      break;
    case 'edit':
      openEditDialog(item);
      break;
    case 'log':
      openLogTab(item);
      break;
    case 'apm':
      openApmWorkbench(item);
      break;
    case 'traces':
      openObserveTab(item, 'traces');
      break;
    case 'files':
      openFilesTab(item);
      break;
    case 'topology':
      // 拓扑是整台主机一张图：先定位到该项目，再打开全局拓扑页签
      selectedProject.value = item;
      openTopoTab();
      break;
    case 'health':
      openHealthCheck(item);
      break;
    case 'upgrade':
      openUpgradeDialog(item);
      break;
    case 'download-source':
      downloadProjectSource(item);
      break;
    case 'system-config':
      openSystemConfig(item);
      break;
    case 'git-repo':
      openGitRepository(item);
      break;
    case 'copy-path':
      copyText(item.projectPath, '项目地址');
      break;
    case 'copy-log':
      copyText(item.logPath, '日志地址');
      break;
    case 'op-log':
      openProjectOpLog(item);
      break;
    case 'arthas':
      openArthasDialog(item);
      break;
    case 'swagger':
      openEndpointDialog(item, 'swagger');
      break;
    case 'actuator':
      openObserveTab(item, 'metrics');
      break;
    case 'actuator-loggers':
      openObserveTab(item, 'loggers');
      break;
    case 'actuator-endpoints':
      openObserveTab(item, 'other');
      break;
    case 'update-lib':
      handleUpdateLib(item);
      break;
    case 'backup':
      handleBackup(item);
      break;
    case 'rollback':
      handleRollback(item);
      break;
    case 'git-deploy':
      handleGitDeploy(item);
      break;
    case 'copy':
      openCopyDialog(item);
      break;
    case 'toggle':
      toggleEnabled(item);
      break;
    case 'delete':
      handleDelete(item);
      break;
  }
}

// ---- 操作中文名（失败提示 / 任务浮层共用口径） ----
const OP_LABELS: Record<string, string> = {
  start: '启动',
  stop: '停止',
  restart: '重启',
  upgrade: '升级',
  backup: '备份',
  rollback: '回滚',
  deploy: 'Git发布',
  install: '安装',
  uninstall: '卸载',
  'install-service': '挂载系统服务',
  'uninstall-service': '卸载系统服务',
  'update-lib': '更新依赖包',
  'git-deploy': 'Git发布',
};

/**
 * 取操作中文名。
 *
 * @param operation 操作类型
 * @returns 中文名；未登记时原样返回
 */
function opLabel(operation: string) {
  return OP_LABELS[operation] || operation || '操作';
}

// ---- 右键菜单（与「更多」下拉同一套命令） ----
interface CtxCommandItem {
  command: string;
  label: string;
  icon: string;
  danger?: boolean;
  divided?: boolean;
  /** 二级菜单项：有子项时该行只做分组，不直接执行 */
  children?: CtxCommandItem[];
}

/** 右键菜单状态（Teleport 到 body，避免被 rail 的 overflow 裁切） */
const ctxMenu = reactive<{ visible: boolean; x: number; y: number; item: Project | null; flip: boolean }>({
  visible: false,
  x: 0,
  y: 0,
  item: null,
  flip: false,
});

/** 菜单宽度 / 行高（用于贴边翻转，元素未渲染前先按此估算） */
const CTX_MENU_WIDTH = 196;
const CTX_ROW_HEIGHT = 32;
const CTX_HEAD_HEIGHT = 38;
/**
 * 某个项目在右键菜单里的命令列表（条件与「更多」下拉一致）。
 *
 * @param item 项目
 * @returns 命令列表
 */
function ctxCommandsFor(item: Project): CtxCommandItem[] {
  const enabled = item.enabled !== false;
  const out: CtxCommandItem[] = [
    { command: 'info', label: '系统信息', icon: 'InfoFilled' },
    { command: 'edit', label: '编辑', icon: 'EditPen' },
  ];

  // 打开类：看文件 / 翻日志 / 查仓库，都是「打开一个东西看」的动作，收进一个二级菜单
  const open: CtxCommandItem[] = [
    // 文件管理直接开成右侧页签，不再弹模态框盖住整个项目列表
    { command: 'files', label: '文件管理', icon: 'FolderOpened' },
    // 部署拓扑：从「这个项目」出发看整台主机上还挂了谁，端口冲突时最先用得上
    { command: 'topology', label: '部署拓扑', icon: 'Share' },
  ];
  // 系统日志：内容来自项目配置的 logPath（目录时服务端取最新文件），配了才有入口；
  // 项目被禁用也不挡查看 —— 停止的服务往往正是最需要翻日志的时候
  if (item.logPath) open.push({ command: 'log', label: '系统日志', icon: 'Tickets' });
  open.push({ command: 'op-log', label: '操作日志', icon: 'Document' });
  // Git 仓库：配了地址才给入口，点了看分支/提交/改动并能拉取
  if (item.gitUrl) open.push({ command: 'git-repo', label: 'Git 仓库', icon: 'GitBranch' });
  out.push({ command: 'open', label: '打开', icon: 'FolderOpened', children: open });

  // 观测与诊断收进二级菜单：按「由浅入深」三档分组，每档只列该档能用的入口
  // （Actuator 进程内只读 → APM 调用链 → Arthas 运行时诊断），避免一长条平铺
  const observe: CtxCommandItem[] = [];
  if (enabled) {
    if (item.javaProcess) {
      observe.push({ command: 'swagger', label: 'Swagger 接口文档', icon: 'Link' });
    }
    // 第一档 Actuator：探测过且明确没有 Actuator 时为不可用；没探过先给（点开时探测）
    let actuatorMaybe = false;
    const actuatorItems: CtxCommandItem[] = [];
    if (item.javaProcess) {
      const probe = endpointCache[item.id];
      actuatorMaybe = !probe || probe.actuator === true;
      if (actuatorMaybe) {
        actuatorItems.push({ command: 'actuator', label: '指标', icon: 'DataAnalysis' });
        actuatorItems.push({ command: 'actuator-loggers', label: '日志管理', icon: 'Document' });
        actuatorItems.push({ command: 'actuator-endpoints', label: '其它端点', icon: 'Grid' });
      }
    }
    if (actuatorItems.length) {
      observe.push({ command: 'group-actuator', label: 'Actuator 观测', icon: 'DataAnalysis', children: actuatorItems });
    }
    // 第二档 APM：调用链来自 agent 上报。链路追踪在没有 APM 时回退读 Actuator 的
    // httptrace / httpexchanges 请求记录（后端已放行白名单），所以 Actuator 可用也给入口；
    // APM 项目即使不暴露 Actuator 也保留入口（走 span 树）。
    const apmItems: CtxCommandItem[] = [];
    if (hasObservableApm(item)) {
      apmItems.push({ command: 'apm', label: 'APM 观测台', icon: 'DataLine' });
    }
    if (item.javaProcess && (actuatorMaybe || hasObservableApm(item))) {
      apmItems.push({ command: 'traces', label: '链路追踪', icon: 'Share' });
    }
    if (apmItems.length) {
      observe.push({ command: 'group-apm', label: 'APM 观测', icon: 'DataLine', children: apmItems });
    }
    // 第三档 Arthas：attach 到运行中的 JVM 做类/方法级诊断
    if (isJavaProject(item)) {
      observe.push({
        command: 'group-arthas',
        label: 'Arthas 诊断',
        icon: 'Monitor',
        children: [{ command: 'arthas', label: '诊断终端', icon: 'Monitor' }],
      });
    }
    observe.push({ command: 'health', label: '健康检测', icon: 'FirstAidKit' });
  }
  if (observe.length) {
    out.push({ command: 'observe', label: '观测与诊断', icon: 'Compass', children: observe });
  }

  // 发布与运维：改产物、回滚、拉代码、配置，都是「动这个项目」的动作
  const maintain: CtxCommandItem[] = [];
  if (enabled) {
    maintain.push({ command: 'upgrade', label: '升级（选择主机文件）', icon: 'Top' });
    if (item.projectType === 'separated') {
      maintain.push({ command: 'update-lib', label: '更新依赖包', icon: 'Box' });
    }
    maintain.push({ command: 'backup', label: '备份', icon: 'FolderChecked' });
    maintain.push({ command: 'rollback', label: '回滚', icon: 'RefreshLeft' });
    if (item.gitUrl) maintain.push({ command: 'git-deploy', label: '从 Git 更新', icon: 'GitBranch' });
  }
  maintain.push({ command: 'system-config', label: '系统配置', icon: 'Setting' });
  out.push({ command: 'maintain', label: '发布与运维', icon: 'Top', children: maintain });

  // 复制与导出：地址要贴工单、源码要存档，都是「拿走一份」的动作
  const exportItems: CtxCommandItem[] = [];
  if (item.projectPath) {
    exportItems.push({ command: 'copy-path', label: '复制项目地址', icon: 'DocumentCopy' });
  }
  if (item.logPath) {
    exportItems.push({ command: 'copy-log', label: '复制日志地址', icon: 'DocumentCopy' });
  }
  exportItems.push({ command: 'copy', label: '复制到其他服务器', icon: 'CopyDocument' });
  // 下载源码：把项目目录整体打包下载，排障 / 存档不必再开文件管理器逐层翻
  if (item.projectPath) {
    exportItems.push({ command: 'download-source', label: '下载源码', icon: 'Download' });
  }
  out.push({ command: 'export', label: '复制与导出', icon: 'CopyDocument', children: exportItems });

  out.push({
    command: 'toggle',
    label: item.enabled === false ? '激活' : '禁用',
    icon: item.enabled === false ? 'Unlock' : 'Lock',
    divided: true,
  });
  out.push({ command: 'delete', label: '删除', icon: 'Delete', danger: true });
  return out;
}

/** 当前菜单项对应的命令列表 */
const ctxCommands = computed<CtxCommandItem[]>(() => (ctxMenu.item ? ctxCommandsFor(ctxMenu.item) : []));

/**
 * 打开项目右键菜单（贴边时自动翻转，保证菜单完整可见）。
 *
 * @param item  项目
 * @param event 鼠标事件
 */
function openContextMenu(item: Project, event: MouseEvent) {
  selectedProject.value = item;
  // Actuator 一类的入口以「探测到端点」为准：还没探过就先静默探一次，
  // 菜单下一次打开（或本轮探完的推送）就能拿到准确状态，不做假设。
  if (item.javaProcess && item.enabled !== false && !endpointCache[item.id] && !probingIds[item.id]) {
    void ensureEndpoint(item);
  }
  const commands = ctxCommandsFor(item);
  const menuHeight = CTX_HEAD_HEIGHT + commands.length * CTX_ROW_HEIGHT + 8;
  const maxX = Math.max(8, window.innerWidth - CTX_MENU_WIDTH - 8);
  const maxY = Math.max(8, window.innerHeight - menuHeight - 8);
  ctxMenu.item = item;
  ctxMenu.x = Math.min(Math.max(8, event.clientX), maxX);
  ctxMenu.y = Math.min(Math.max(8, event.clientY), maxY);
  // 二级菜单默认向右展开；贴着右边缘时整组向左翻
  ctxMenu.flip = ctxMenu.x + CTX_MENU_WIDTH + 200 > window.innerWidth;
  ctxMenu.visible = true;
}

/** 关闭右键菜单 */
function closeContextMenu() {
  ctxMenu.visible = false;
}

/**
 * 从行内「更多」按钮打开同一套菜单。
 *
 * <p>以前行内下拉和右键各维护一份命令清单，改一处忘一处就会出现
 * 「右键有、更多里没有」的漂移。现在两处共用 {@link ctxCommandsFor}，
 * 位置按按钮矩形算，贴边翻转逻辑与右键完全一致。</p>
 *
 * @param item  项目
 * @param event 鼠标事件
 */
function openMenuForButton(item: Project, event: MouseEvent) {
  const el = event.currentTarget as HTMLElement | null;
  const rect = el?.getBoundingClientRect();
  const anchor = {
    clientX: rect ? rect.left : event.clientX,
    clientY: rect ? rect.bottom + 2 : event.clientY,
  } as MouseEvent;
  openContextMenu(item, anchor);
}

/**
 * 执行右键菜单命令（复用「更多」下拉的分发逻辑）。
 *
 * @param command 命令
 */
function onCtxCommand(command: string) {
  const item = ctxMenu.item;
  closeContextMenu();
  if (item) onMoreCommand(item, command);
}

/** 菜单打开时按 Esc 关闭 */
function onCtxKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && ctxMenu.visible) closeContextMenu();
}

// ---- 操作失败详情 ----
/** 失败详情对话框是否可见 */
const failureVisible = ref(false);
/** 失败详情内容 */
const failureDetail = reactive<{
  operation: string;
  project: string;
  projectId: number | null;
  message: string;
  logs: string[];
}>({ operation: '', project: '', projectId: null, message: '', logs: [] });

/**
 * 展示任务失败详情：后端原因 + 最近任务日志。
 *
 * @param task 任务（已结束且失败）
 * @param item 项目（可空：升级弹框等场景只有名称）
 */
function openFailureDetail(task: ProcessTask, item?: Project | null) {
  failureDetail.operation = opLabel(task.operation);
  failureDetail.project = item?.projectName || task.title;
  failureDetail.projectId = item?.id ?? null;
  failureDetail.message = task.message || '操作失败，后端未返回具体原因';
  failureDetail.logs = task.logs.slice(-40);
  failureVisible.value = true;
}

/** 从失败详情直接跳到该项目的实时日志 */
function openFailureLog() {
  failureVisible.value = false;
  const id = failureDetail.projectId;
  if (id == null) {
    message.info('该操作没有关联项目，请在项目行右键查看实时日志');
    return;
  }
  const item = list.value.find((p) => p.id === id);
  if (item) void openLogTab(item);
}

// ---- 项目操作 ----
async function runOperation(item: Project, operation: string, path: string) {
  try {
    const res = await http().post(BASE + path);
    const taskId = unwrapResult<string>(res);
    if (!taskId) {
      message.warning('项目有操作正在进行，请稍后再试');
      return;
    }
    const task = trackTask(taskId, item.projectName, operation);
    // 任务结束：刷新列表；失败时弹「操作失败详情」，把后端原因和最近日志直接摆出来
    const stopWatch = watch(() => task.finished, (fin) => {
      if (!fin) return;
      stopWatch();
      loadList();
      if (!task.success) openFailureDetail(task, item);
    });
  } catch (e) {
    // 同步失败（后端还没建任务就返回原因，例如主机未开 SSH）也要弹同一套详情：
    // toast 一闪而过、无法复制，用户仍然只知道「失败」却不知道该改什么。
    failureDetail.operation = opLabel(operation);
    failureDetail.project = item.projectName;
    failureDetail.projectId = item.id;
    failureDetail.message = errorText(e, `「${opLabel(operation)}」触发失败`);
    failureDetail.logs = [];
    failureVisible.value = true;
  }
}

function handleStart(row: Project) {
  return runOperation(row, 'start', `/project/${row.id}/start`);
}
async function handleStop(row: Project) {
  try {
    await message.confirm(`确定停止项目「${row.projectName}」吗？停止后该项目将不可访问。`, '停止确认');
  } catch {
    return;
  }
  await runOperation(row, 'stop', `/project/${row.id}/stop`);
}
async function handleRestart(row: Project) {
  try {
    await message.confirm(`确定重启项目「${row.projectName}」吗？重启期间服务会短暂中断。`, '重启确认');
  } catch {
    return;
  }
  await runOperation(row, 'restart', `/project/${row.id}/restart`);
}
function handleGitDeploy(row: Project) {
  return runOperation(row, 'deploy', `/project/${row.id}/git/deploy`);
}
function handleBackup(row: Project) {
  return runOperation(row, 'backup', `/project/${row.id}/backup`);
}
async function handleRollback(row: Project) {
  try {
    await message.confirm(`确定回滚项目「${row.projectName}」到上一个版本吗？`, '回滚确认');
  } catch {
    return;
  }
  await runOperation(row, 'rollback', `/project/${row.id}/rollback`);
}

// ---- 变量设置弹窗 ----
const varsVisible = ref(false);
const varsCategory = ref<'env' | 'jvm' | 'app'>('env');

interface CatalogItem { flag: string; desc: string; boolean?: boolean; sep?: ':' | '=' | 'concat' | ' '; }

const ENV_CATALOG: CatalogItem[] = [
  { flag: 'JAVA_HOME', desc: 'JDK 安装路径，如 /usr/lib/jvm/jdk-17' },
  { flag: 'JRE_HOME', desc: 'JRE 安装路径' },
  { flag: 'JAVA_OPTS', desc: 'JVM 额外参数（启动时追加），如 -Xmx512m' },
  { flag: 'JAVA_TOOL_OPTIONS', desc: 'JVM 启动时自动注入的参数，如 -Dfile.encoding=UTF-8' },
  { flag: 'SPRING_PROFILES_ACTIVE', desc: 'Spring 激活的 Profile，如 prod' },
  { flag: 'SPRING_APPLICATION_JSON', desc: 'Spring 内联 JSON 配置' },
  { flag: 'SPRING_CONFIG_LOCATION', desc: 'Spring 外部配置文件位置' },
  { flag: 'CLASSPATH', desc: '类搜索路径，如 ./lib/*' },
  { flag: 'PATH', desc: '可执行文件搜索路径' },
  { flag: 'TZ', desc: '时区，如 Asia/Shanghai' },
  { flag: 'LANG', desc: '语言与编码，如 en_US.UTF-8' },
  { flag: 'LC_ALL', desc: '强制区域设置，如 en_US.UTF-8' },
  { flag: 'HOME', desc: '用户主目录' },
  { flag: 'APP_HOME', desc: '应用安装目录' },
  { flag: 'LOG_PATH', desc: '日志输出目录' },
  { flag: 'HTTP_PROXY', desc: 'HTTP 代理地址，如 http://proxy:8080' },
  { flag: 'HTTPS_PROXY', desc: 'HTTPS 代理地址' },
  { flag: 'NO_PROXY', desc: '代理排除地址，如 localhost,127.0.0.1' },
  { flag: 'NODE_ENV', desc: 'Node 运行环境，如 production' },
];

const JVM_CATALOG: CatalogItem[] = [
  // —— 内存 ——
  { flag: '-Xmx', desc: '最大堆内存，如 512m / 2g', sep: 'concat' },
  { flag: '-Xms', desc: '初始堆内存，如 256m', sep: 'concat' },
  { flag: '-Xmn', desc: '年轻代大小，如 256m', sep: 'concat' },
  { flag: '-Xss', desc: '每个线程栈大小，如 512k', sep: 'concat' },
  { flag: '-XX:MaxMetaspaceSize', desc: '元空间最大值，如 256m' },
  { flag: '-XX:MetaspaceSize', desc: '元空间初始阈值，如 128m' },
  { flag: '-XX:MaxDirectMemorySize', desc: '最大直接内存，如 512m' },
  { flag: '-XX:SurvivorRatio', desc: 'Eden / Survivor 比例，如 8' },
  { flag: '-XX:NewRatio', desc: '老年代 / 年轻代比例，如 2' },
  { flag: '-XX:MaxRAMPercentage', desc: '堆占容器内存百分比，如 75.0' },
  { flag: '-XX:InitialRAMPercentage', desc: '初始堆占内存百分比，如 50.0' },
  // —— 垃圾回收 ——
  { flag: '-XX:+UseG1GC', desc: '启用 G1 垃圾收集器（推荐）', boolean: true },
  { flag: '-XX:+UseParallelGC', desc: '启用 ParallelGC（吞吐优先）', boolean: true },
  { flag: '-XX:+UseZGC', desc: '启用 ZGC（超低延迟，JDK15+）', boolean: true },
  { flag: '-XX:+UseShenandoahGC', desc: '启用 ShenandoahGC（低延迟）', boolean: true },
  { flag: '-XX:+UseSerialGC', desc: '启用 SerialGC（单线程，小应用）', boolean: true },
  { flag: '-XX:MaxGCPauseMillis', desc: 'GC 最大停顿目标毫秒，如 200' },
  { flag: '-XX:GCTimeRatio', desc: 'GC 时间占比（0-100，越大越少），如 99' },
  { flag: '-XX:+UseStringDeduplication', desc: 'G1 字符串去重，节省内存', boolean: true },
  { flag: '-Xlog:gc*', desc: 'GC 日志输出（JDK11+），如 gc.log:time', sep: ':' },
  // —— OOM 与诊断 ——
  { flag: '-XX:+HeapDumpOnOutOfMemoryError', desc: 'OOM 时自动 dump 堆快照', boolean: true },
  { flag: '-XX:HeapDumpPath', desc: '堆 dump 输出路径，如 ./heap.hprof' },
  { flag: '-XX:+ExitOnOutOfMemoryError', desc: 'OOM 时直接退出进程（便于守护重启）', boolean: true },
  { flag: '-XX:OnOutOfMemoryError', desc: 'OOM 时执行的命令，如 ./restart.sh' },
  // —— 编码 / 时区 / 语言 ——
  { flag: '-Dfile.encoding', desc: '文件编码，如 UTF-8' },
  { flag: '-Dsun.jnu.encoding', desc: 'JNU 文件名编码，如 UTF-8' },
  { flag: '-Duser.timezone', desc: '时区，如 Asia/Shanghai' },
  { flag: '-Duser.language', desc: '语言，如 zh' },
  { flag: '-Duser.country', desc: '国家/地区，如 CN' },
  // —— Classpath / Loader ——
  { flag: '-cp', desc: '类路径，如 ./lib/*', sep: ' ' },
  { flag: '-Djava.ext.dirs', desc: '扩展类目录（JDK8），如 ./ext' },
  { flag: '-Dloader.path', desc: 'Spring Boot PropertiesLauncher 加载路径，如 lib' },
  { flag: '-Djava.class.path', desc: '类路径，如 ./classes;./lib/*' },
  // —— Agent / 远程调试 ——
  { flag: '-javaagent', desc: '挂载 Java Agent，如 /opt/agent/skywalking-agent.jar', sep: ':' },
  { flag: '-agentlib:jdwp', desc: '远程调试，如 transport=dt_socket,server=y,suspend=n,address=*:5005', sep: ':' },
  { flag: '-agentlib', desc: '挂载本地代理库，如 hprof', sep: ':' },
  { flag: '-agentpath', desc: '本地代理库绝对路径', sep: ':' },
  { flag: '-verbose:class', desc: '打印类加载信息', boolean: true },
  // —— 三方 APM / 诊断 ——
  { flag: '-Dskywalking.agent.service_name', desc: 'SkyWalking 服务名，如 user-service' },
  { flag: '-Dskywalking.collector.backend_service', desc: 'SkyWalking OAP 地址，如 oap:11800' },
  { flag: '-Dskywalking.logging.dir', desc: 'SkyWalking Agent 日志目录' },
  { flag: '-Darthas.appName', desc: 'Arthas 应用名（配合 arthas agent）' },
  { flag: '-Darthas.tunnelServer', desc: 'Arthas Tunnel 地址，如 tunnel:7777' },
  // —— 网络代理 ——
  { flag: '-Dhttp.proxyHost', desc: 'HTTP 代理主机' },
  { flag: '-Dhttp.proxyPort', desc: 'HTTP 代理端口，如 8080' },
  { flag: '-Dhttps.proxyHost', desc: 'HTTPS 代理主机' },
  { flag: '-Dhttps.proxyPort', desc: 'HTTPS 代理端口' },
  // —— 日志 ——
  { flag: '-Dlogging.level.root', desc: '根日志级别，如 INFO / DEBUG' },
  { flag: '-Dlogging.config', desc: '日志配置文件，如 classpath:logback-spring.xml' },
  { flag: '-Dlogback.configurationFile', desc: 'Logback 配置文件路径' },
  { flag: '-Dlog4j.configurationFile', desc: 'Log4j2 配置文件路径' },
  // —— 模块系统 / 预览特性（JDK9+，必须用 = 形式：空格形式会被当成一个参数）——
  { flag: '--enable-preview', desc: '启用预览特性（编译与运行必须同一 JDK，如 JDK21）', boolean: true },
  { flag: '--enable-native-access', desc: '放行受限本机方法调用（JDK22+），如 ALL-UNNAMED' },
  { flag: '--add-opens', desc: '深反射开放包，如 java.base/java.lang=ALL-UNNAMED', sep: '=' },
  { flag: '--add-exports', desc: '导出内部包，如 java.base/sun.net=ALL-UNNAMED', sep: '=' },
  { flag: '--add-reads', desc: '补模块读依赖，如 java.base=ALL-UNNAMED', sep: '=' },
  { flag: '--add-modules', desc: '并入额外模块，如 jdk.crypto.ec / ALL', sep: '=' },
  { flag: '--limit-modules', desc: '限制可见模块集合', sep: '=' },
  { flag: '--illegal-access', desc: '反射访问内部 API 策略（JDK16 前），permit / deny / warn', sep: '=' },
  { flag: '-Djdk.module.main', desc: '指定主类所在模块，如 app', sep: '=' },
  { flag: '-Djava.security.manager', desc: '安全管理器策略（JDK17+ 需 allow 才能自定义），如 allow', sep: '=' },
  // —— 代理 / 诊断挂载（Arthas、JMX 远程）——
  { flag: '-Djdk.attach.allowAttachSelf', desc: '允许进程自附加（Arthas / ByteBuddy 自挂载需 true）', sep: '=' },
  { flag: '-XX:+EnableDynamicAgentLoading', desc: '允许动态挂载 Agent，压掉 JDK21+ 的告警', boolean: true },
  { flag: '-Dcom.sun.management.jmxremote', desc: '开启 JMX 远程管理（配合下面的端口参数）', boolean: true },
  { flag: '-Dcom.sun.management.jmxremote.port', desc: 'JMX 端口，如 9010', sep: '=' },
  { flag: '-Dcom.sun.management.jmxremote.ssl', desc: 'JMX 是否要求 SSL，如 false', sep: '=' },
  { flag: '-Dcom.sun.management.jmxremote.authenticate', desc: 'JMX 是否认证，如 false', sep: '=' },
  { flag: '-XX:NativeMemoryTracking', desc: 'NMT 内存追踪（配合 jcmd），如 summary / detail', sep: '=' },
  { flag: '-XX:StartFlightRecording', desc: '启动即开 JFR，如 duration=60s,filename=./rec.jfr', sep: '=' },
  { flag: '-XX:ErrorFile', desc: 'JVM 崩溃日志路径，如 ./hs_err_pid%p.log', sep: '=' },
  { flag: '-XX:+UnlockDiagnosticVMOptions', desc: '解锁诊断级参数（先加这条才能用 -XX 诊断项）', boolean: true },
  // —— 容器 / 内存页 / GC 行为 ——
  { flag: '-XX:+UseContainerSupport', desc: '按 cgroup 限额识别内存与 CPU（容器内必开）', boolean: true },
  { flag: '-XX:-UseContainerSupport', desc: '关闭容器识别，退回物理机规格', boolean: true },
  { flag: '-XX:+AlwaysPreTouch', desc: '启动即触碰全部堆页，避免运行期缺页抖动', boolean: true },
  { flag: '-XX:+DisableExplicitGC', desc: '忽略 System.gc()（防 NIO 直接内存频繁触发 Full GC）', boolean: true },
  { flag: '-XX:+ExplicitGCInvokesConcurrent', desc: 'System.gc() 转为并发 GC（保留回收直接内存能力）', boolean: true },
  { flag: '-XX:+UseStringDeduplication', desc: 'G1/ZGC 字符串去重，节省内存', boolean: true },
  { flag: '-XX:TieredStopAtLevel', desc: '限制 JIT 分层（1 启动快、适合短任务），如 1', sep: '=' },
  { flag: '-XX:-OmitStackTraceInFastThrow', desc: '保留热点异常完整堆栈（否则 NPE 栈会被省略）', boolean: true },
  { flag: '-XX:+UsePerfData', desc: '生成 perf 数据文件（jps / jstat 可见）', boolean: true },
  { flag: '-XX:ActiveProcessorCount', desc: '强制指定可见核数，如 4（容器限核时用）', sep: '=' },
  // —— AWT / 图形 ——
  { flag: '-Djava.awt.headless', desc: '无显示器环境跑 AWT（服务端设 true）', sep: '=' },
  { flag: '-Djava.library.path', desc: '本地库搜索路径，如 ./native', sep: '=' },
  { flag: '-Dspring.main.lazy-initialization', desc: '懒加载 Bean，缩短启动时间（仅开发建议）', sep: '=' },
  { flag: '--stdout', desc: '标准输出目标，如 System.out / Log 到文件', sep: '=' },
  { flag: '--stderr', desc: '标准错误目标，如 System.err / Log', sep: '=' },
];

const APP_CATALOG: CatalogItem[] = [
  { flag: '--spring.profiles.active', desc: 'Spring 激活的 Profile，如 prod' },
  { flag: '--spring.application.name', desc: '应用名，如 user-service' },
  { flag: '--server.port', desc: '服务监听端口，如 8080' },
  { flag: '--server.servlet.context-path', desc: '上下文路径，如 /api' },
  { flag: '--spring.config.location', desc: '外部配置文件位置' },
  { flag: '--spring.config.additional-location', desc: '额外配置文件位置' },
  { flag: '--spring.config.name', desc: '配置文件名（无扩展名），如 application' },
  { flag: '--spring.main.web-application-type', desc: 'Web 类型，servlet / reactive / none' },
  { flag: '--logging.level.root', desc: '根日志级别，如 DEBUG' },
  { flag: '--logging.file.name', desc: '日志文件名，如 app.log' },
  { flag: '--logging.file.path', desc: '日志输出目录' },
  { flag: '--management.endpoints.web.exposure.include', desc: 'Actuator 暴露端点，如 health,info,*' },
  { flag: '--management.endpoint.health.show-details', desc: '健康检查显示详情，如 always' },
  { flag: '--spring.datasource.url', desc: '数据源 JDBC URL' },
  { flag: '--spring.datasource.username', desc: '数据源用户名' },
  { flag: '--spring.datasource.password', desc: '数据源密码' },
  { flag: '--spring.redis.host', desc: 'Redis 主机' },
  { flag: '--spring.redis.port', desc: 'Redis 端口，如 6379' },
  { flag: '--spring.jpa.show-sql', desc: '打印 SQL 语句', boolean: true },
  { flag: '--spring.cloud.nacos.discovery.server-addr', desc: 'Nacos 注册中心地址' },
  { flag: '--spring.cloud.nacos.config.server-addr', desc: 'Nacos 配置中心地址' },
  { flag: '--spring.profiles.include', desc: '附加 Profile，如 dev,common' },
  { flag: '--debug', desc: '开启调试日志', boolean: true },
];

const currentCatalog = computed<CatalogItem[]>(() => ({
  env: ENV_CATALOG,
  jvm: JVM_CATALOG,
  app: APP_CATALOG,
}[varsCategory.value]));

const varsBuffer = ref<{ env: KVRow[]; jvm: KVRow[]; app: KVRow[] }>({ env: [], jvm: [], app: [] });
const varsRows = computed<KVRow[]>(() => varsBuffer.value[varsCategory.value]);

// 变量 tab：卡片摘要 + 箭头内联展开（手风琴）
const varsExpanded = ref<'env' | 'jvm' | 'app' | null>(null);
function toggleVarsExpand(cat: 'env' | 'jvm' | 'app') {
  varsExpanded.value = varsExpanded.value === cat ? null : cat;
}
const varCards = computed(() => [
  {
    cat: 'env' as const,
    title: '环境变量',
    icon: 'Operation',
    count: `${form.value.envVars.length} 项`,
    items: form.value.envVars.filter((r) => r.key).map((r) => `${r.key}=${r.value}`),
  },
  {
    cat: 'jvm' as const,
    title: 'JVM 参数',
    icon: 'Cpu',
    count: `${form.value.jvmArgs.length} 项（-jar 之前）`,
    items: form.value.jvmArgs,
  },
  {
    cat: 'app' as const,
    title: '命令参数',
    icon: 'Tickets',
    count: `${form.value.cmdArgs.length} 项（应用参数）`,
    items: form.value.cmdArgs,
  },
]);

const serviceNamePreview = computed(() => {
  const base = (form.value.projectName || 'project')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || 'project';
  return `ms-${base}`;
});

const keyPlaceholder = computed(() => ({
  env: '选择或输入变量名，如 JAVA_HOME',
  jvm: '选择或输入 JVM 参数，如 -Xmx',
  app: '选择或输入命令参数，如 --server.port',
}[varsCategory.value]));
/** 无分隔符拼接的目录项（-Xmx512m / -cp）与布尔开关不需要值 */
const valuePlaceholder = computed(() => ({
  env: '变量值',
  jvm: '参数值，如 512m',
  app: '参数值，如 8080',
}[varsCategory.value]));

function isBooleanRow(row: KVRow) {
  if (varsCategory.value === 'jvm') {
    if (/^-XX:[+-]/.test(row.key)) return true;
  }
  return currentCatalog.value.some((o) => o.flag === row.key && o.boolean);
}

// ---- 占位符快捷插入（插入到当前聚焦的值输入框光标处） ----
let focusedValEl: HTMLInputElement | null = null;
function onValFocus(e: FocusEvent) {
  focusedValEl = e.target as HTMLInputElement;
}
function insertPlaceholder(snippet: string) {
  const el = focusedValEl;
  if (!el) {
    // 未聚焦任何值框：追加到当前分类最后一行
    const rows = varsRows.value;
    if (!rows.length) return;
    rows[rows.length - 1].value += snippet;
    return;
  }
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const next = el.value.slice(0, start) + snippet + el.value.slice(end);
  // 通过原生 setter 赋值并派发 input，确保 Vue v-model 同步
  const desc = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
  if (desc && desc.set) {
    desc.set.call(el, next);
  } else {
    el.value = next;
  }
  el.dispatchEvent(new Event('input', { bubbles: true }));
  const pos = start + snippet.length;
  el.setSelectionRange(pos, pos);
  el.focus();
}

function openVarsDialog(cat: 'env' | 'jvm' | 'app') {
  varsBuffer.value = {
    env: form.value.envVars.map((r) => ({ key: r.key, value: r.value })),
    jvm: form.value.jvmArgs.map(splitJvm),
    app: form.value.cmdArgs.map(splitApp),
  };
  varsCategory.value = cat;
  varsVisible.value = true;
}

function splitJvm(s: string): KVRow {
  const t = s.trim();
  if (t.startsWith('-D')) {
    const i = t.indexOf('=');
    return i >= 0 ? { key: t.slice(0, i), value: t.slice(i + 1) } : { key: t, value: '' };
  }
  const cm = t.match(/^(-javaagent|-agentlib|-agentpath|-Xlog|-Xbootclasspath(?:\/a)?):(.+)$/);
  if (cm) return { key: cm[1], value: cm[2] };
  if (t.startsWith('-XX:')) {
    const body = t.slice(4);
    if (body.startsWith('+') || body.startsWith('-')) return { key: t, value: '' };
    const i = body.indexOf('=');
    return i >= 0 ? { key: '-XX:' + body.slice(0, i), value: body.slice(i + 1) } : { key: t, value: '' };
  }
  for (const p of ['-Xmx', '-Xms', '-Xss', '-Xmn']) {
    if (t.startsWith(p)) return { key: p, value: t.slice(p.length) };
  }
  const cp = t.match(/^(-cp|-classpath)\s+(.+)$/);
  if (cp) return { key: cp[1], value: cp[2] };
    // JDK9+ 长参数：--add-opens=... 带 = 值，--enable-preview 无值；
    // 统一按第一个 = 拆，无值的自然落成 key=整串、value=空
  if (t.startsWith('--')) {
    const i = t.indexOf('=');
    return i >= 0 ? { key: t.slice(0, i), value: t.slice(i + 1) } : { key: t, value: '' };
  }
  return { key: t, value: '' };
}

function joinJvm(r: KVRow): string {
  const k = r.key.trim();
  if (!k) return '';
  const v = r.value.trim();
  const cat = JVM_CATALOG.find((c) => c.flag === k);
  if (cat?.boolean || /^-XX:[+-]/.test(k)) return k;
  let sep = cat?.sep;
  if (!sep) {
    if (k.startsWith('-D') || k.startsWith('-XX:')) sep = '=';
    else if (['-Xmx', '-Xms', '-Xss', '-Xmn'].includes(k)) sep = 'concat';
    else if (/^-(javaagent|agentlib|agentpath|Xlog|Xbootclasspath)/.test(k)) sep = ':';
    else if (k === '-cp' || k === '-classpath') sep = ' ';
    else sep = '=';
  }
  if (!v) return k;
  return sep === 'concat' ? k + v : k + sep + v;
}

function splitApp(s: string): KVRow {
  const i = s.indexOf('=');
  return i >= 0 ? { key: s.slice(0, i), value: s.slice(i + 1) } : { key: s, value: '' };
}
function joinApp(r: KVRow): string {
  const k = r.key.trim();
  if (!k) return '';
  return r.value.trim() ? `${k}=${r.value.trim()}` : k;
}

function confirmVars() {
  form.value.envVars = varsBuffer.value.env
    .filter((r) => r.key.trim())
    .map((r) => ({ key: r.key.trim(), value: r.value }));
  form.value.jvmArgs = varsBuffer.value.jvm.map(joinJvm).filter(Boolean);
  form.value.cmdArgs = varsBuffer.value.app.map(joinApp).filter(Boolean);
  varsVisible.value = false;
}

// ---- SpringBoot 项目配置 ----
const supportsAppConfig = computed(() => ['springboot', 'fatjar', 'git'].includes(form.value.projectType));
const appCfgVisible = ref(false);
const appCfgRows = ref<KVRow[]>([]);
function openAppConfigDialog() {
  appCfgRows.value = form.value.appConfig.map((r) => ({ key: r.key, value: r.value }));
  appCfgVisible.value = true;
}
function confirmAppConfig() {
  form.value.appConfig = appCfgRows.value
    .filter((r) => r.key.trim())
    .map((r) => ({ key: r.key.trim(), value: r.value }));
  appCfgVisible.value = false;
}

// ---- 系统服务 ----
async function handleInstallService() {
  if (form.value.guardian && !form.value.statusScript) {
    message.error('开启守护进程需先在「脚本配置」中配置状态命令');
    return;
  }
  await handleSave();
  if (!dialogVisible.value) {
    try {
      const res = await http().post(`${BASE}/project/${editingId.value}/service/install`);
      const taskId = unwrapResult<string>(res);
      if (taskId) trackTask(taskId, form.value.projectName, 'install-service');
    } catch (e: any) {
      toastError(e, '挂载服务失败');
    }
  }
}
async function handleUninstallService() {
  try {
    const res = await http().post(`${BASE}/project/${editingId.value}/service/uninstall`);
    const taskId = unwrapResult<string>(res);
    form.value.serviceName = '';
    if (taskId) trackTask(taskId, form.value.projectName, 'uninstall-service');
  } catch (e: any) {
    toastError(e, '卸载服务失败');
  }
}

// ---- 项目文件管理（右键「文件管理」在右侧开页签） ----
/** 已打开的文件管理页签（按项目去重） */
const filesTabs = ref<{ projectId: number; projectName: string; initPath: string }[]>([]);
/** 已打开的系统信息页签（项目 id） */
const infoTabs = ref<number[]>([]);
/** 已打开的 APM 观测页签（项目 id） */
const apmTabs = ref<number[]>([]);
/** 已打开的指标观测页签（Actuator 指标 / 日志级别 / 链路追踪），按项目 + 初始页签去重 */
const obsTabs = ref<{ projectId: number; projectName: string; initial: string }[]>([]);

/**
 * 打开项目观测页签。
 *
 * <p>同一项目打开不同观测页签时复用同一个页签、只切初始页，避免右上角堆出一排
 * 名字完全一样的「xxx · 指标 / xxx · 日志」。已存在时通过 reload 代次强制重挂。</p>
 *
 * @param item    项目
 * @param initial 初始页签：metrics / loggers / traces / other
 */
function openObserveTab(item: Project, initial = 'metrics') {
  selectedProject.value = item;
  const existing = obsTabs.value.find((t) => t.projectId === item.id);
  if (existing) {
    existing.initial = initial;
    obsReloadSeq[item.id] = (obsReloadSeq[item.id] ?? 0) + 1;
  } else {
    obsTabs.value.push({ projectId: item.id, projectName: item.projectName, initial });
  }
  activeWorkspaceTab.value = `obs:${item.id}`;
}

/** 观测页签重新挂载代次：切子页或刷新时换 key 重挂 */
const obsReloadSeq = reactive<Record<number, number>>({});

/** 观测页签的子页标题：页签 hint 用它，右键进来直接落到对应页 */
const OBS_TAB_HINT: Record<string, string> = {
  metrics: 'Actuator 指标',
  loggers: '日志管理',
  traces: '链路追踪',
  other: '其它端点',
};

/** 单项目操作日志弹框 */
const projOpLogVisible = ref(false);
/** 操作日志当前项目（标题用） */
const projOpLogProject = ref<Project | null>(null);

/** Git 仓库面板（右键「打开 Git 仓库」） */
const gitDialogRef = ref<{ open: (p: { id: number; projectName: string }) => void } | null>(null);
/** Git 面板当前项目（标题与拉取进度文案用） */
const gitRepoProject = ref<{ id: number; projectName: string } | null>(null);

/**
 * 复制文本到剪贴板。
 *
 * <p>非安全上下文（http 且非 localhost）下 {@code navigator.clipboard} 不存在，
 * 必须退回 {@code execCommand}，否则右键「复制地址」点了没反应、也没有任何提示。</p>
 *
 * @param text  待复制文本
 * @param label 内容名（提示用）
 */
async function copyText(text: string, label: string) {
  const value = String(text || '').trim();
  if (!value) {
    message.warning(`该项目的${label}为空`);
    return;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const el = document.createElement('textarea');
      el.value = value;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
    }
    message.success(`已复制${label}：${value}`);
  } catch (e: any) {
    message.error(`复制${label}失败：${errorText(e)}`);
  }
}

/**
 * 打开单项目操作日志（只看这个项目的启动/升级/回滚记录）。
 *
 * @param item 项目
 */
function openProjectOpLog(item: Project) {
  projOpLogProject.value = item;
  projOpLogVisible.value = true;
}

/**
 * 打开项目的文件管理（右侧页签）。
 *
 * <p>为什么落到项目地址而不是主机根目录：右键是从某个项目上发起的，用户要看的是
 * 「这个项目的文件」；从根目录开始翻等于把路径再手抄一遍。项目地址为空时才退回
 * 日志目录，再没有就交给组件用默认根目录。</p>
 *
 * @param item 项目
 */
function openFilesTab(item: Project) {
  if (!releaseHostId.value) {
    message.warning('未识别到该发布绑定的主机，无法浏览主机文件');
    return;
  }
  const dir = String(item.projectPath || '').trim();
  const initPath = dir || dirOf(String(item.logPath || '')) || '';
  const existing = filesTabs.value.find((f) => f.projectId === item.id);
  if (existing) {
    existing.initPath = initPath;
  } else {
    filesTabs.value.push({ projectId: item.id, projectName: item.projectName, initPath });
  }
  selectedProject.value = item;
  activeWorkspaceTab.value = `files:${item.id}`;
}

/**
 * 左键点击项目行：在右侧打开该项目的「系统信息」页签（复用已开的）。
 *
 * @param item 项目
 */
function openInfoTab(item: Project) {
  selectedProject.value = item;
  if (!infoTabs.value.includes(item.id)) infoTabs.value.push(item.id);
  activeWorkspaceTab.value = `info:${item.id}`;
  // 只有 Java 服务且运行中才值得走 SSH 探测，其余类型不打扰主机
  if (item.enabled !== false && item.javaProcess) ensureEndpoint(item);
}

/** 项目行左键：右侧显示系统信息（双击另开日志） */
function onRowClick(item: Project) {
  openInfoTab(item);
}

/**
 * 拓扑节点 → 系统信息页签。
 *
 * <p>拓扑图只拿得到 id（它不需要整份项目对象），入口这一层再回表查一次，
 * 查不到说明项目刚被删掉，静默忽略即可。</p>
 *
 * @param id 项目 id
 */
function openProjectInfo(id: number) {
  const item = list.value.find((p) => p.id === id);
  if (item) openInfoTab(item);
}

/**
 * 拓扑节点 → 观测页签（只有 JVM 项目才给这个入口，组件里已按 java 判断）。
 *
 * @param id 项目 id
 */
function openProjectObserve(id: number) {
  const item = list.value.find((p) => p.id === id);
  if (item) openObserveTab(item, 'metrics');
}

/**
 * 下载项目源码：把目标主机上的项目目录整体打包下载。
 *
 * @param item 项目
 */
async function downloadProjectSource(item: Project) {
  if (!releaseHostId.value) {
    message.warning('未识别到该发布绑定的主机，无法下载源码');
    return;
  }
  const dir = String(item.projectPath || '').trim();
  if (!dir) {
    message.warning('该项目未配置项目地址，无法下载源码');
    return;
  }
  try {
    message.info('正在打包项目目录，较大的项目需要等待…');
    const blob = await downloadHostFile(releaseHostId.value, dir);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const base = dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || item.projectName;
    a.href = url;
    a.download = `${base}-source.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e: any) {
    toastError(e, '下载源码失败');
  }
}

/**
 * 项目注入的 APM 类型标签（空串 = 未接入）。
 *
 * @param item 项目
 */
function apmLabelOf(item: Project): string {
  const cfg = parseApmConfig(parseJson<string>(item.jvmArgs, []));
  if (cfg.apmType === 'platform') return '平台自有 APM';
  if (cfg.apmType === 'skywalking') return 'SkyWalking';
  if (cfg.apmType === 'arthas') return 'Arthas';
  return '';
}

/**
 * 系统信息面板里的操作统一回到页面既有命令，避免两套确认/任务浮层走岔。
 *
 * @param item    项目
 * @param command 面板动作
 */
function onInfoAction(item: Project, command: string) {
  switch (command) {
    case 'start':
      handleStart(item);
      break;
    case 'stop':
      handleStop(item);
      break;
    case 'restart':
      handleRestart(item);
      break;
    case 'vars':
      openEditDialog(item);
      activeTab.value = 'vars';
      break;
    default:
      onMoreCommand(item, command);
  }
}

/**
 * 打开项目的 Git 仓库面板（分支 / 提交 / 工作区改动，可拉取）。
 *
 * @param item 项目
 */
function openGitRepository(item: Project) {
  gitRepoProject.value = { id: item.id, projectName: item.projectName };
  gitDialogRef.value?.open({ id: item.id, projectName: item.projectName });
}

/**
 * Git 面板里「去配置」：关掉面板并打开项目的编辑弹框。
 *
 * @param p 项目引用
 */
function onGitRepoEdit(p: { id: number; projectName: string }) {
  const item = list.value.find((row) => row.id === p.id);
  if (item) {
    openEditDialog(item);
  }
}

/**
 * 在项目工作区打开 APM 观测页签，并定位到该项目的服务。
 *
 * <p>APM 是项目观测的一部分，不应把用户从项目管理页带到独立路由；
 * 这里复用工作区的多页签机制，服务名通过属性传给嵌入的 APM 工作台。</p>
 *
 * @param item 项目
 */
function openApmWorkbench(item: Project, initialTab = 'services') {
  selectedProject.value = item;
  const existing = apmTabs.value.includes(item.id);
  if (!existing) {
    apmTabs.value.push(item.id);
  }
  const changed = apmInitialTabs[item.id] !== initialTab;
  apmInitialTabs[item.id] = initialTab;
  // 首次打开，或从「服务」切到「链路」等不同入口时重新初始化；
  // 重复点同一个入口不重挂工作台，保留用户已经切到的内部页签。
  if (!existing || changed) {
    apmReloadSeq[item.id] = (apmReloadSeq[item.id] ?? 0) + 1;
  }
  activeWorkspaceTab.value = `apm:${item.id}`;
}

// ---- 主机路径选择器（项目地址 / 日志地址 / Nginx 目录） ----
/** 路径选择器弹框 */
const pathPickerVisible = ref(false);
/** 主机文件选择器（升级产物） */
const hostPickerVisible = ref(false);
/** 正在挑选的字段名 */
const pathPickerField = ref<'projectPath' | 'logPath' | 'nginxDir' | ''>('');
/** 选择器初始目录 */
const pathPickerInit = ref('');

const PATH_FIELD_LABELS: Record<string, string> = {
  projectPath: '项目地址',
  logPath: '日志地址',
  nginxDir: 'Nginx 目录',
};

const pathPickerTitle = computed(
  () => `选择${PATH_FIELD_LABELS[pathPickerField.value] || '路径'} · 主机文件管理`,
);

/**
 * 取路径的父目录。
 *
 * <p>日志地址指向的是文件，选择器应当从该文件所在目录开始，
 * 否则用户一进弹框就停在一个「文件」上，看不到同级文件。</p>
 *
 * @param p 路径
 * @returns 父目录；无分隔符时原样返回
 */
function dirOf(p: string): string {
  const s = (p || '').trim();
  if (!s) return '';
  const idx = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  if (idx <= 0) return s;
  return s.slice(0, idx);
}

/**
 * 打开主机文件管理选择路径。
 *
 * @param field 要回填的表单字段
 */
function openPathPicker(field: 'projectPath' | 'logPath' | 'nginxDir') {
  if (!releaseHostId.value) {
    message.warning('未识别到该发布绑定的主机，无法浏览主机文件');
    return;
  }
  pathPickerField.value = field;
  const cur = String(form.value[field] || '');
  pathPickerInit.value = field === 'projectPath' ? cur : dirOf(cur);
  pathPickerVisible.value = true;
}

/**
 * 选择器回调：把主机路径写回表单字段。
 *
 * @param p 主机上的绝对路径
 */
function onPathPicked(p: string) {
  const field = pathPickerField.value;
  pathPickerVisible.value = false;
  if (!field || !p) return;
  form.value[field] = p;
  // 选了项目地址后，日志地址若不是以它开头，顺手补一个默认位置，减少手填
  if (field === 'projectPath' && !form.value.logPath.trim()) {
    const sep = hostPlatform.value === 'WINDOWS' ? '\\' : '/';
    form.value.logPath = `${p.replace(/[\\/]+$/, '')}${sep}logs${sep}app.log`;
  }
  message.success(`已选择：${p}`);
}

/**
 * 主机文件选中：记下 key，真正投放交给后端。
 *
 * <p>路径框同步显示主机绝对路径只用于核对；手动改路径会清掉 key，
 * 避免「看着改了路径、实际还按旧 key 部署」。</p>
 *
 * @param item 选中的文件
 */
function onHostFilePicked(item: ReleaseHostFileItem) {
  upgForm.value.hostFileKey = item.key;
  upgForm.value.hostFileName = item.name;
  upgForm.value.packagePath = item.hostPath || item.key;
  message.success(`已选择主机文件：${item.name}`);
}

/** 升级产物：直接上传的隐藏 input */
const upgFileInput = ref<HTMLInputElement | null>(null);
/** 升级产物上传中 */
const upgUploading = ref(false);
/** 升级产物上传进度（0-100） */
const upgUploadPercent = ref(0);

/** 打开浏览器文件选择（直接上传产物） */
function pickUpgPackage() {
  upgFileInput.value?.click();
}

/**
 * 直接上传升级产物：上传进主机文件存储，再按落盘路径回填。
 *
 * <p>与「从主机文件选」是同一个来源（都落在主机文件存储里），只是少一次翻目录：
 * 用户手上就是那个包，直接传上去用。上传完成后不保留手填路径的入口。</p>
 *
 * @param e input change
 */
async function onUpgPackagePicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) return;
  upgUploading.value = true;
  upgUploadPercent.value = 0;
  try {
    const item = await uploadReleaseHostFile(file, '', (p) => {
      upgUploadPercent.value = p;
    });
    if (!item) {
      message.warning('上传完成但没有在主机文件里找到该文件，请到「主机文件」页确认');
      return;
    }
    upgForm.value.hostFileKey = item.key;
    upgForm.value.hostFileName = item.name;
    upgForm.value.packagePath = item.hostPath || item.key;
    message.success(`已上传：${file.name}`);
  } catch (err: any) {
    toastError(err, '上传产物失败');
  } finally {
    upgUploading.value = false;
  }
}

/** 清空升级产物（回到「仅重启」） */
function clearUpgPackage() {
  upgForm.value.hostFileKey = '';
  upgForm.value.hostFileName = '';
  upgForm.value.packagePath = '';
}

/**
 * 取路径最后一段作为展示名。
 *
 * @param p 路径
 * @returns 文件名
 */
function baseNameOf(p: string) {
  const trimmed = String(p || '').replace(/[\\/]+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

/**
 * 更新依赖包：打开升级弹框并预置「仅依赖」。
 *
 * <p>分离式项目的依赖包与主包是两套文件，必须显式选「仅依赖」；
 * 默认按主包升级会直接替换主包，重启后服务起不来。产物在弹框里从主机文件
 * 选择或直接上传。</p>
 *
 * @param item 项目
 */
async function handleUpdateLib(item: Project) {
  await openUpgradeDialog(item);
  if (item.projectType === 'separated') {
    upgForm.value.deployType = 'lib';
  }
}

// ---- 系统配置（右键）：升级默认选项 / 健康检测 / 日志 ----
const sysCfgVisible = ref(false);
const sysCfgProject = ref<Project | null>(null);
const sysCfgLoading = ref(false);
const sysCfgSaving = ref(false);
const sysCfg = ref({
  autoBackup: true,
  autoExtract: true,
  autoRestart: true,
  autoRollback: false,
  actuatorMonitorEnabled: false,
  actuatorIntervalSeconds: 30,
  logLines: 100,
  healthWarmupCheck: true,
});

/** 该项目是否探测到 Actuator：只有可用时才显示定时采集配置 */
const sysCfgActuatorAvailable = ref(false);

/**
 * 打开项目系统配置：升级默认选项 / 健康检测 / 日志一次改完。
 *
 * @param item 项目
 */
async function openSystemConfig(item: Project) {
  sysCfgProject.value = item;
  sysCfg.value = {
    autoBackup: true,
    autoExtract: item.uploadExtract ?? true,
    autoRestart: true,
    autoRollback: false,
    actuatorMonitorEnabled: false,
    actuatorIntervalSeconds: 30,
    logLines: 100,
    healthWarmupCheck: true,
  };
  sysCfgActuatorAvailable.value = !!endpointCache[item.id]?.actuator;
  // Actuator 是否可用决定「定时采集」区块是否出现：缓存没有就静默探一次
  void ensureEndpoint(item).then(() => {
    if (sysCfgProject.value?.id === item.id) {
      sysCfgActuatorAvailable.value = !!endpointCache[item.id]?.actuator;
    }
  });
  sysCfgVisible.value = true;
  sysCfgLoading.value = true;
  try {
    const res = await http().get(`${BASE}/upgrade/config?projectId=${item.id}`);
    const cfg = unwrapResult<any>(res) || {};
    const base = { ...(cfg.global || {}), ...(cfg.project || {}) };
    sysCfg.value = {
      autoBackup: base.autoBackup ?? true,
      autoExtract: base.autoExtract ?? item.uploadExtract ?? true,
      autoRestart: base.autoRestart ?? true,
      autoRollback: base.autoRollback ?? false,
      actuatorMonitorEnabled: false,
      actuatorIntervalSeconds: 30,
      logLines: 100,
      healthWarmupCheck: true,
    };
    // 健康检测配置独立存放（地址 + 预热期开关），与升级默认值互不覆盖
    const hc = unwrapResult<any>(await http().get(`${BASE}/project/${item.id}/health`)) || {};
    sysCfg.value.healthWarmupCheck = hc.warmupCheck !== false;
    // 定时采集配置独立存放（项目级开关 + 间隔），与升级默认值互不覆盖
    const mon = unwrapResult<any>(
      await http().get(`${BASE}/project/${item.id}/endpoints/monitor`),
    ) || {};
    sysCfg.value.actuatorMonitorEnabled = !!mon.enabled;
    const interval = Number(mon.intervalSeconds);
    sysCfg.value.actuatorIntervalSeconds = Number.isFinite(interval) && interval >= 5 ? interval : 30;
    // 日志回放行数同样是项目级配置，默认 100
    const lines = unwrapResult<number>(
      await http().get(`${BASE}/project/${item.id}/log/lines`),
    );
    const lineNum = Number(lines);
    sysCfg.value.logLines = Number.isFinite(lineNum) && lineNum >= 10 ? lineNum : 100;
  } catch {
    // 接口失败时用项目字段兜底，仍可保存
  } finally {
    sysCfgLoading.value = false;
  }
}

/** 保存系统配置：项目级升级默认 + 健康检测 / 日志 */
async function saveSystemConfig() {
  const item = sysCfgProject.value;
  if (!item) return;
  sysCfgSaving.value = true;
  try {
    // 升级默认值里不混入采集 / 日志 / 健康检测配置，各存各的
    const { actuatorMonitorEnabled, actuatorIntervalSeconds, logLines, healthWarmupCheck, ...upgradeCfg } = sysCfg.value;
    await http()
      .put(`${BASE}/upgrade/config?scope=project&projectId=${item.id}`)
      .data(upgradeCfg);
    await http().put(`${BASE}/project/${item.id}/endpoints/monitor`).data({
      enabled: actuatorMonitorEnabled,
      intervalSeconds: actuatorIntervalSeconds,
    });
    await http().post(`${BASE}/project/${item.id}/log/lines?lines=${logLines ?? 100}`);
    // 预热期健康检测开关与地址共用一条配置：这里只改开关，不动已保存的地址
    await http().post(
      `${BASE}/project/${item.id}/health?warmupCheck=${healthWarmupCheck ? 'true' : 'false'}`,
    );
    message.success(`已保存「${item.projectName}」的系统配置`);
    sysCfgVisible.value = false;
    loadList();
  } catch (e: any) {
    toastError(e, '保存系统配置失败');
  } finally {
    sysCfgSaving.value = false;
  }
}

// ---- 手动升级弹窗 ----
const upgVisible = ref(false);
const upgProject = ref<Project | null>(null);
const upgLoading = ref(false);
/** 升级任务下发中：防止连点生成两个任务 */
const upgRunning = ref(false);
/** 升级配置请求序号：快速切项目时，迟到的响应不能写到当前项目上 */
let upgSeq = 0;
/** 该项目是否已有显式保存过的项目级默认配置 */
const upgHasProjectCfg = ref(false);
const upgForm = ref({
  autoBackup: true,
  autoExtract: true,
  autoRestart: true,
  autoRollback: false,
  packagePath: '',
  deployType: '',
  uploadExtract: true,
  uploadTargetDir: '',
  /** 选中的本机主机文件：非空时走「先推到目标机再升级」，优先于手填路径 */
  hostFileKey: '',
  hostFileName: '',
});
/**
 * 打开升级弹框：按「该项目自己的默认配置」预填。
 *
 * <p>以前这里读 last/global，导致给 A 项目调好的选项会带到 B 项目上
 * （例如分离式项目残留 deployType=lib，Java 项目会只投依赖而不更新主包）。
 * 现在请求 {@code /upgrade/config?projectId=}，后端以项目自身字段为基线
 * （deployType / uploadExtract / uploadTargetDir / mainEntry），再叠加用户
 * 显式保存过的项目级覆盖值。</p>
 *
 * @param item 项目
 */
async function openUpgradeDialog(item: Project) {
  const seq = ++upgSeq;
  upgProject.value = item;
  upgLoading.value = true;
  // 先开弹框再拉配置：接口慢时用户能看到 loading，而不是右键后长时间没反应
  upgVisible.value = true;
  // 先用项目自身的字段兜底，接口失败也能用
  upgForm.value = {
    autoBackup: true,
    autoExtract: item.uploadExtract ?? true,
    autoRestart: true,
    autoRollback: false,
    packagePath: '',
    deployType: item.deployType || '',
    uploadExtract: item.uploadExtract ?? true,
    uploadTargetDir: item.uploadTargetDir || '',
    hostFileKey: '',
    hostFileName: '',
  };
  upgHasProjectCfg.value = false;
  try {
    const res = await http().get(`${BASE}/upgrade/config?projectId=${item.id}`);
    // 已经切到别的项目：丢弃这次响应，避免 A 的配置显示在 B 的弹框里
    if (seq !== upgSeq) {
      return;
    }
    const cfg = unwrapResult<any>(res) || {};
    const saved = cfg.project || {};
    upgHasProjectCfg.value = !!saved.__saved;
    const base = { ...(cfg.global || {}), ...saved };
    upgForm.value = {
      autoBackup: base.autoBackup ?? true,
      autoExtract: base.autoExtract ?? true,
      autoRestart: base.autoRestart ?? true,
      autoRollback: base.autoRollback ?? false,
      packagePath: '',
      deployType: base.deployType || item.deployType || '',
      uploadExtract: base.uploadExtract ?? item.uploadExtract ?? true,
      uploadTargetDir: base.uploadTargetDir || item.uploadTargetDir || '',
      hostFileKey: '',
      hostFileName: '',
    };
    // 从配置里带出来的产物路径是上一次的，不作为本次默认（避免误升同一个旧包）
    upgForm.value.packagePath = '';
  } catch {
    // 使用项目字段兜底
  } finally {
    if (seq === upgSeq) {
      upgLoading.value = false;
    }
  }
}

/** 保存为全局默认（对没有项目级配置的项目生效） */
async function saveGlobalConfig() {
  try {
    await http().put(`${BASE}/upgrade/config?scope=global`).data(upgradeDefaults());
    message.success('已保存为全局默认');
  } catch (e: any) {
    toastError(e, '保存失败');
  }
}

/** 保存为当前项目的默认配置：下次打开这个项目的升级弹框就是这套值 */
async function saveProjectConfig() {
  const item = upgProject.value;
  if (!item) return;
  try {
    await http()
      .put(`${BASE}/upgrade/config?scope=project&projectId=${item.id}`)
      .data(upgradeDefaults());
    upgHasProjectCfg.value = true;
    message.success(`已保存为「${item.projectName}」的项目默认配置`);
  } catch (e: any) {
    toastError(e, '保存项目默认配置失败');
  }
}

/**
 * 取「可保存为默认」的那部分配置。
 *
 * <p>产物是每次升级挑的具体包：它带 hostFileKey（主机文件存储里的临时 key）和当次
 * 绝对路径。存成默认值只会在下次指向一个过期的包 —— 所以保存默认值时去掉这两个字段，
 * 只留开关与部署参数。</p>
 *
 * @returns 默认配置
 */
function upgradeDefaults() {
  const { hostFileKey, hostFileName, packagePath, ...rest } = upgForm.value;
  return rest;
}

async function executeUpgrade() {
  const item = upgProject.value;
  if (!item || upgRunning.value) return;
  upgRunning.value = true;
  try {
    const { hostFileKey, hostFileName, ...upgradeCfg } = upgForm.value;
    await http().put(`${BASE}/upgrade/config?scope=last`).data(upgradeCfg);
    // 选了本机主机文件：后端先推到目标机 uploads/ 再升级；手填路径走原来的入口
    const taskId = hostFileKey
      ? await upgradeFromHostFile(item.id, hostFileKey, upgradeCfg)
      : unwrapResult<string>(await http().post(`${BASE}/project/${item.id}/upgrade/run`).data(upgradeCfg));
    upgVisible.value = false;
    if (taskId) trackTask(taskId, item.projectName, 'upgrade');
  } catch (e: any) {
    toastError(e, '升级触发失败');
  } finally {
    upgRunning.value = false;
  }
}

// ---- 实时日志（多项目并排 / 弹窗） ----
/**
 * 单个项目的日志会话：连接与缓冲都挂在这里，内嵌列与弹窗共用同一份数据。
 *
 * <p>多项目并排看日志时，每个项目各自持有自己的 SSE 订阅与缓冲，
 * 关掉一个不会影响别的项目。日志行由发布管理全局 SSE 定向推送，
 * 页面内不再轮询后端。</p>
 */
interface LogSession {
  projectId: number;
  projectName: string;
  /** 日志来源（项目配置的 logPath；目录时由服务端取最新文件） */
  source: string;
  lines: string[];
  notice: string;
  pushOffline: boolean;
  /** 内嵌列自动滚动（由 ProjectLogColumn 的 v-model:auto-scroll 维护） */
  autoScroll: boolean;
  /** 弹窗形态自动滚动 */
  popupAutoScroll: boolean;
  /** 是否在弹窗中放大展示 */
  popupVisible: boolean;
  /** 日志来源：sse=实时推送；snapshot=打开时的一次性尾部快照 */
  mode: 'snapshot' | 'sse';
  sessionId: string | null;
  unsub: (() => void) | null;
  stopped: boolean;
}

/** 单个会话最多保留的日志行数，避免长时间挂机把内存撑爆 */
const LOG_MAX_LINES = 2000;

/** 实时通道断开时的提示文案（重连成功后按它判断是否需要清除） */
const LOG_DISCONNECT_NOTICE = '实时推送已断开，正在重连…（断线期间的行可能缺失，可重新打开该页签补齐）';

/** 已打开的日志会话：默认在项目管理下方多列展示，可单独弹窗放大 */
const logSessions = ref<LogSession[]>([]);

function logPushLine(session: LogSession, line: string) {
  session.lines.push(line);
  if (session.lines.length > LOG_MAX_LINES) {
    session.lines.splice(0, session.lines.length - LOG_MAX_LINES);
  }
}

function findLogSession(projectId: number): LogSession | undefined {
  return logSessions.value.find((s) => s.projectId === projectId);
}

/**
 * 拉一次某个会话的日志尾部快照（只在打开日志时调用，不参与轮询）。
 *
 * @param session 日志会话
 */
async function loadLogTail(session: LogSession) {
  if (session.stopped) return;
  try {
    const res = await http().get(`${BASE}/project/${session.projectId}/log`);
    const text = unwrapResult<string>(res);
    if (typeof text !== 'string') return;
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    session.lines = lines.length > LOG_MAX_LINES ? lines.slice(-LOG_MAX_LINES) : lines;
  } catch {
    // 静默失败：尾部快照只是打开瞬间的内容，报错会掩盖真正的问题
  }
}

/**
 * 启动（或重连后补启动）某个会话的服务端日志跟随。
 *
 * <p>服务端按 clientId 定向推送，因此必须在 SSE 已连接时才能启动，
 * 否则推出来的行没人接收。</p>
 *
 * @param session 日志会话
 */
async function ensureLogStream(session: LogSession) {
  if (session.stopped || session.sessionId) return;
  if (!releaseSse.online) {
    session.notice = '等待实时通道连接…';
    return;
  }
  try {
    const res = await http().post(
      `${BASE}/project/${session.projectId}/log/start?clientId=${encodeURIComponent(releaseSse.getClientId())}`,
    );
    if (!session.stopped) {
      session.sessionId = unwrapResult<string>(res);
      session.notice = '';
    }
  } catch (e) {
    session.notice = errorText(e, '无法启动实时日志采集');
  }
}

/**
 * 打开一个项目的实时日志（已打开则复用，不重复订阅）。
 *
 * <p>先拉一次尾部快照、再启动服务端跟随：打开瞬间就能看到内容，
 * 之后的行由全局 SSE 实时推送。</p>
 *
 * @param item 项目
 * @returns 日志会话
 */
async function startLogSession(item: Project): Promise<LogSession> {
  const existing = findLogSession(item.id);
  if (existing) return existing;
  const session: LogSession = {
    projectId: item.id,
    projectName: item.projectName,
    source: String(item.logPath || ''),
    lines: [],
    notice: '',
    pushOffline: !releaseSse.online,
    autoScroll: true,
    popupAutoScroll: true,
    popupVisible: false,
    mode: 'snapshot',
    sessionId: null,
    unsub: null,
    stopped: false,
  };
  logSessions.value.push(session);
  // push 之后必须用数组里的响应式代理：继续改原始对象不会触发模板更新（内嵌列不刷新）
  const tracked = logSessions.value[logSessions.value.length - 1] ?? session;

  tracked.unsub = releaseSse.onProjectLog((frame) => {
    if (tracked.stopped) return;
    // sessionId 要等 start 接口返回，返回前先按 projectId 收帧，避免丢掉开头几行
    const matched = tracked.sessionId
      ? frame.sessionId === tracked.sessionId
      : String(frame.projectId) === String(tracked.projectId);
    if (!matched) return;
    if (frame.status === 'LINE' && typeof frame.line === 'string') {
      if (tracked.mode !== 'sse') {
        // tail -n N -F 连接时会先重放最近 N 行，清掉快照内容避免重复
        tracked.mode = 'sse';
        tracked.lines = [];
        tracked.notice = '';
      }
      logPushLine(tracked, frame.line);
    } else if (frame.status === 'ERROR') {
      tracked.notice = frame.message || '日志采集失败';
    } else if (frame.status === 'STARTED') {
      tracked.notice = '';
    }
  });

  // 打开瞬间先给一份尾部快照，推送连上后第一行到达时会清空重放
  void loadLogTail(tracked);
  void ensureLogStream(tracked);
  return tracked;
}

/** 「实时日志」入口（More 菜单）：在右侧工作区打开页签 */
function handleViewLog(item: Project) {
  void openLogTab(item);
}

/** 在弹窗中放大某个会话（内嵌列保留） */
function openLogPopup(session: LogSession) {
  session.popupVisible = true;
}

/** 停掉一个会话的连接（不动列表，关闭前回收资源） */
function stopLogSession(session: LogSession) {
  session.stopped = true;
  const sessionId = session.sessionId;
  if (sessionId) {
    http().post(`${BASE}/project/log/${sessionId}/stop`).catch(() => {});
    session.sessionId = null;
  }
  session.unsub?.();
  session.unsub = null;
  session.mode = 'snapshot';
}

/** 关闭一列：停连接并从列表移除（对应弹窗一并关闭） */
function closeLogSession(session: LogSession) {
  stopLogSession(session);
  session.popupVisible = false;
  const index = logSessions.value.indexOf(session);
  if (index >= 0) logSessions.value.splice(index, 1);
}

/** 页面卸载时统一清理所有会话 */
function cleanupAllLogSessions() {
  logSessions.value.slice().forEach((session) => stopLogSession(session));
  logSessions.value = [];
}

// ---- 右侧多标签工作区 ----
/** 当前激活的日志页签 name（ReTabs v-model，空串表示没有激活页签） */
const activeWorkspaceTab = ref('');

/** 部署拓扑页签是否打开（全局单实例） */
const topoTabOpen = ref(false);

/** 打开（或聚焦）部署拓扑页签 */
function openTopoTab() {
  topoTabOpen.value = true;
  activeWorkspaceTab.value = 'topo';
}

/**
 * 拓扑图的数据：当前发布下的全部项目。
 *
 * <p>端口只取端点探测结果，没探测过的项目画出来也不带端口——宁可空着，
 * 也不按「惯例端口」猜一个，那会在排查端口冲突时给出错误线索。</p>
 */
const topologyProjects = computed(() =>
  list.value.map((p) => ({
    id: p.id,
    name: p.projectName,
    status: statusKey(p),
    pid: p.pid || undefined,
    port: endpointCache[p.id]?.port || undefined,
    uptime: statusKey(p) === 'running' ? runtimeLabel(p) : undefined,
    typeLabel: typeLabel(p.projectType),
    java: !!p.javaProcess,
  })),
);

/** 页签列表：系统信息 / 文件管理 / 系统日志三类，name = `kind:${projectId}` */
const workspaceTabs = computed<ReTabsItem[]>(() => {
  const tabs: ReTabsItem[] = [];
  // 系统信息（左键单击）
  for (const id of infoTabs.value) {
    const item = list.value.find((p) => p.id === id);
    if (!item) continue;
    tabs.push({
      name: `info:${id}`,
      label: item.projectName,
      hint: '系统信息',
      icon: 'InfoFilled',
      closable: true,
      status: statusKeyOfLog({ projectId: id }),
    });
  }
  // APM 观测（右键 / 系统信息面板）：作为项目工作区页签，不再跳转 /apm
  for (const id of apmTabs.value) {
    const item = list.value.find((p) => p.id === id);
    if (!item) continue;
    tabs.push({
      name: `apm:${id}`,
      label: item.projectName,
      hint: 'APM 观测',
      icon: 'DataLine',
      closable: true,
      status: statusKeyOfLog({ projectId: id }),
    });
  }
  // 观测面板（Actuator 指标 / 日志管理 / 链路追踪）
  for (const o of obsTabs.value) {
    const item = list.value.find((p) => p.id === o.projectId);
    if (!item) continue;
    tabs.push({
      name: `obs:${o.projectId}`,
      label: item.projectName,
      hint: OBS_TAB_HINT[o.initial] || 'Actuator 指标',
      icon: 'DataAnalysis',
      closable: true,
      status: statusKeyOfLog({ projectId: o.projectId }),
    });
  }
  // 文件管理（右键）
  for (const f of filesTabs.value) {    tabs.push({
      name: `files:${f.projectId}`,
      label: f.projectName,
      hint: '文件管理',
      icon: 'FolderOpened',
      closable: true,
      status: statusKeyOfLog({ projectId: f.projectId }),
    });
  }
  // 系统日志（双击 / 右键）
  for (const s of logSessions.value) {
    tabs.push({
      name: `log:${s.projectId}`,
      label: s.projectName,
      hint: '系统日志',
      icon: 'Tickets',
      closable: true,
      status: statusKeyOfLog(s),
    });
  }
  // 部署拓扑：整台主机一张图，与具体项目无关，所以全页只有一个实例
  if (topoTabOpen.value) {
    tabs.push({
      name: 'topo',
      label: '部署拓扑',
      hint: '拓扑',
      icon: 'Share',
      closable: true,
    });
  }
  return tabs;
});

/** `info:` 页签对应的项目 */
function infoProjectOf(name: string): Project | null {
  if (!name.startsWith('info:')) return null;
  const id = Number(name.slice(5));
  return list.value.find((p) => p.id === id) ?? null;
}

/** `apm:` 页签对应的项目 */
function apmProjectOf(name: string): Project | null {
  if (!name.startsWith('apm:')) return null;
  const id = Number(name.slice(4));
  return list.value.find((p) => p.id === id) ?? null;
}

/** `obs:` 页签对应的项目 */
function obsProjectOf(name: string): Project | null {
  if (!name.startsWith('obs:')) return null;
  const id = Number(name.slice(4));
  return list.value.find((p) => p.id === id) ?? null;
}

/** `obs:` 页签的初始子页签（metrics / loggers / traces / other） */
function obsInitialOf(name: string): string {
  const id = Number(name.slice(4));
  return obsTabs.value.find((t) => t.projectId === id)?.initial || 'metrics';
}

/** APM 页签预选的服务名：SkyWalking 用显式服务名，平台 APM 按项目名注册 */
function apmServiceOf(item: Project): string {
  const cfg = parseApmConfig(parseJson<string>(item.jvmArgs, []));
  return String(cfg.swServiceName || item.projectName || '').trim();
}

/** APM 页签首次展示的子页签（服务 / 链路）：从不同入口打开时定位到不同视图 */
const apmInitialTabs = reactive<Record<number, string>>({});
/** APM 页签刷新代次：右键刷新时换 key 重新挂载工作台 */
const apmReloadSeq = reactive<Record<number, number>>({});

/** `files:` 页签对应的项目与初始目录 */
function filesTabOf(name: string): { initPath: string } | null {
  if (!name.startsWith('files:')) return null;
  const id = Number(name.slice(6));
  const f = filesTabs.value.find((x) => x.projectId === id);
  return f ? { initPath: f.initPath } : null;
}

/** 日志页签状态点：运行中=绿 / 已停止=灰 / 推送离线=红 */
function statusKeyOfLog(s: { projectId: number }): 'online' | 'offline' | 'alarm' {
  const item = list.value.find((p) => p.id === s.projectId);
  if (!item) return 'offline';
  if (statusKey(item) !== 'running') return 'offline';
  const session = findLogSession(item.id);
  return session?.pushOffline ? 'alarm' : 'online';
}

/** 打开（或复用）某个项目的实时日志页签 */
async function openLogTab(item: Project) {
  const session = await startLogSession(item);
  activeWorkspaceTab.value = `log:${session.projectId}`;
}

/** 关闭一个页签：按类型清资源（日志停连接、信息/文件移除记录），active 兜底切到相邻 */
function closeWorkspaceTab(name: string) {
  if (name.startsWith('log:')) {
    const session = logSessions.value.find((s) => `log:${s.projectId}` === name);
    if (session) closeLogSession(session);
  } else if (name.startsWith('info:')) {
    const id = Number(name.slice(5));
    infoTabs.value = infoTabs.value.filter((x) => x !== id);
  } else if (name.startsWith('files:')) {
    const id = Number(name.slice(6));
    filesTabs.value = filesTabs.value.filter((x) => x.projectId !== id);
  } else if (name.startsWith('apm:')) {
    const id = Number(name.slice(4));
    apmTabs.value = apmTabs.value.filter((x) => x !== id);
    delete apmReloadSeq[id];
    delete apmInitialTabs[id];
  } else if (name.startsWith('obs:')) {
    const id = Number(name.slice(4));
    obsTabs.value = obsTabs.value.filter((x) => x.projectId !== id);
    delete obsReloadSeq[id];
  } else if (name === 'topo') {
    topoTabOpen.value = false;
  }
  const rest = workspaceTabs.value.filter((t) => t.name !== name);
  if (activeWorkspaceTab.value === name) {
    activeWorkspaceTab.value = rest[rest.length - 1]?.name ?? '';
  }
}

/** 关闭全部页签 */
function closeAllWorkspaceTabs() {
  logSessions.value.slice().forEach((session) => closeLogSession(session));
  infoTabs.value = [];
  filesTabs.value = [];
  apmTabs.value = [];
  obsTabs.value = [];
  topoTabOpen.value = false;
  Object.keys(apmReloadSeq).forEach((key) => delete apmReloadSeq[Number(key)]);
  Object.keys(obsReloadSeq).forEach((key) => delete obsReloadSeq[Number(key)]);
  Object.keys(apmInitialTabs).forEach((key) => delete apmInitialTabs[Number(key)]);
  activeWorkspaceTab.value = '';
}

/** 文件管理页签的重新挂载代次：刷新即换 key，按初始目录重新加载 */
const filesReloadSeq = reactive<Record<number, number>>({});

/** 页签右键菜单：刷新与关闭类命令 */
const workspaceTabMenu = computed<ReTabsContextItem[]>(() => {
  const tabs = workspaceTabs.value;
  const idx = tabs.findIndex((t) => t.name === activeWorkspaceTab.value);
  const hasRight = idx >= 0 && idx < tabs.length - 1;
  return [
    { key: 'refresh', label: '刷新当前页签', icon: 'RefreshRight' },
    { key: 'close', label: '关闭当前页签', icon: 'Close', divided: true },
    { key: 'close-others', label: '关闭其它页签', icon: 'CircleClose', disabled: tabs.length <= 1 },
    { key: 'close-right', label: '关闭右侧页签', icon: 'DArrowRight', disabled: !hasRight },
    { key: 'close-all', label: '关闭全部页签', icon: 'Delete', danger: true, divided: true },
  ];
});

/**
 * 刷新一个页签：日志重连、系统信息重新探测、文件管理重新挂载。
 *
 * @param name 页签 name（`kind:projectId`）
 */
function refreshWorkspaceTab(name: string) {
  const id = Number(name.slice(name.indexOf(':') + 1));
  const item = list.value.find((p) => p.id === id);
  if (name.startsWith('log:')) {
    const session = logSessions.value.find((s) => `log:${s.projectId}` === name);
    if (!item || !session) return;
    // 重开一次会话：停掉旧跟随，再按打开时的口径拉尾部快照并重新订阅
    closeLogSession(session);
    void startLogSession(item);
    return;
  }
  if (name.startsWith('info:')) {
    if (!item) return;
    // 页签右键「刷新」是显式动作：内存与浏览器缓存一起作废，重新探一次
    delete endpointCache[item.id];
    delete endpointAt[item.id];
    removeEndpointFromStore(item.id);
    void ensureEndpoint(item);
    return;
  }
  if (name.startsWith('files:')) {
    filesReloadSeq[id] = (filesReloadSeq[id] ?? 0) + 1;
    return;
  }
  if (name.startsWith('apm:')) {
    apmReloadSeq[id] = (apmReloadSeq[id] ?? 0) + 1;
  }
  if (name.startsWith('obs:')) {
    obsReloadSeq[id] = (obsReloadSeq[id] ?? 0) + 1;
  }
}

/**
 * 页签右键命令分发。
 *
 * @param payload.key 命令标识
 * @param payload.tab 触发菜单的页签
 */
function onWorkspaceTabCommand(payload: { key: string; tab: ReTabsItem }) {
  const name = payload.tab.name;
  const tabs = workspaceTabs.value;
  const idx = tabs.findIndex((t) => t.name === name);
  switch (payload.key) {
    case 'refresh':
      refreshWorkspaceTab(name);
      break;
    case 'close':
      closeWorkspaceTab(name);
      break;
    case 'close-others':
      tabs.filter((t) => t.name !== name).forEach((t) => closeWorkspaceTab(t.name));
      activeWorkspaceTab.value = name;
      break;
    case 'close-right':
      if (idx >= 0) tabs.slice(idx + 1).forEach((t) => closeWorkspaceTab(t.name));
      activeWorkspaceTab.value = name;
      break;
    case 'close-all':
      closeAllWorkspaceTabs();
      break;
  }
}

/** 关闭页签后 ReTabs 只回传 update:modelValue（active），父级必须自己兜底修正 */
watch(workspaceTabs, (tabs) => {
  if (tabs.length && !tabs.some((t) => t.name === activeWorkspaceTab.value)) {
    activeWorkspaceTab.value = tabs[tabs.length - 1]!.name;
  } else if (!tabs.length && activeWorkspaceTab.value) {
    activeWorkspaceTab.value = '';
  }
});

/** 右面板要展示的项目：优先激活页签对应项目，其次左侧选中的项目 */
const metricsProject = computed<Project | null>(() => {
  const active = workspaceTabs.value.find((t) => t.name === activeWorkspaceTab.value);
  if (active) {
    // 部署拓扑页签不属于任何单个项目：回落到左栏当前选中项，底部条不至于突然空掉
    const pid = Number(active.name.replace(/^(info|files|log|apm|obs):/, ''));
    return list.value.find((p) => p.id === pid) ?? selectedProject.value;
  }
  return selectedProject.value;
});

/** 底部指标条要展示的 Actuator 探测结果（未探测到时为空） */
const metricsEndpoint = computed<EndpointProbe | null>(() => {
  const item = metricsProject.value;
  if (!item) return null;
  return endpointCache[item.id] ?? null;
});

/**
 * 底部指标条的「变量摘要」：环境变量 / JVM 参数 / 程序参数。
 *
 * <p>只输出有内容的分类——没有配置的分类在底部条上没有任何信息量，摆一个「0 项」
 * 只会挤掉真正要看的运行态；值本身藏在悬停 popover 里，常态只占一个「N 项」。</p>
 */
const metricsVarChips = computed(() => {
  const p = metricsProject.value;
  if (!p) return [];
  const envs = parseJson<EnvVar>(p.envVars, [])
    .filter((r) => r && String(r.key ?? '').trim())
    .map((r) => `${String(r.key).trim()}=${String(r.value ?? '')}`);
  const jvms = parseJson<string>(p.jvmArgs, []).map((s) => String(s ?? '').trim()).filter(Boolean);
  const args = parseJson<string>(p.cmdArgs, []).map((s) => String(s ?? '').trim()).filter(Boolean);
  return [
    { key: 'env', label: '环境变量', items: envs },
    { key: 'jvm', label: 'JVM 参数', items: jvms },
    { key: 'args', label: '程序参数', items: args },
  ].filter((c) => c.items.length > 0);
});

/** 底部指标条的 Swagger / Actuator 状态灯：数据来自端点探测与全局 SSE 推送 */
const endpointChips = computed(() => {
  const ep = metricsEndpoint.value;
  if (!ep) return [];
  return [
    {
      key: 'swagger',
      label: 'Swagger',
      tone: ep.swagger ? 'is-ok' : 'is-off',
      title: ep.swagger ? 'Swagger 可用（由全局 SSE 自动更新）' : 'Swagger 未探测到',
    },
    {
      key: 'actuator',
      label: 'Actuator',
      tone: ep.actuator ? 'is-ok' : 'is-off',
      title: ep.actuator ? 'Actuator 可用（由全局 SSE 自动更新）' : 'Actuator 未探测到',
    },
  ];
});

// 激活项目变化时做一次静默探测（watch 定义在 selectedProject 之后，避免 setup 阶段 TDZ）

const logSessionByTab = computed(() => {
  const map = new Map<string, LogSession>();
  logSessions.value.forEach((s) => map.set(`log:${s.projectId}`, s));
  return map;
});

// ---- 左侧 rail：折叠 / 分组 ----
/** 左栏是否折叠成竖条（本地持久化） */
const railCollapsed = ref(localStorage.getItem('projects-rail-collapsed') === '1');
/** 左栏宽度偏好（拖拽手柄改的就是它，折叠时仍保留，展开后恢复） */
const RAIL_WIDTH_KEY = 'projects.rail.width.v1';
const railWidth = ref(readRailWidth(RAIL_WIDTH_KEY, 268));
function toggleRail() {
  railCollapsed.value = !railCollapsed.value;
  localStorage.setItem('projects-rail-collapsed', railCollapsed.value ? '1' : '0');
}

/** 当前折叠的状态分组（默认全展开） */
const collapsedGroups = ref<Set<StatusKey>>(new Set());
function toggleGroup(key: StatusKey) {
  const next = new Set(collapsedGroups.value);
  if (next.has(key)) next.delete(key); else next.add(key);
  collapsedGroups.value = next;
}

/** 左侧当前选中的项目（右键菜单 / 底部指标条兜底） */
const selectedProject = ref<Project | null>(null);

// 激活项目变化时静默探测一次；放在 selectedProject 之后，避免 setup 阶段 computed 踩 TDZ
watch(metricsProject, (item) => {
  if (item && item.enabled !== false && item.javaProcess && statusKey(item) === 'running') {
    ensureEndpoint(item);
  }
});

/** 按 STATUS_GROUPS 顺序分桶：全部组都展示（含空组，方便看到底下还有哪些状态） */
const groupedProjects = computed(() =>
  STATUS_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    items: visibleList.value.filter((i) => statusKey(i) === g.key),
  })),
);

// ---- 右下角状态灯：推送 / Actuator / Arthas ----
/** 15s 心跳：让「超周期没更新」的黄灯在没有任何推送时也能翻色 */
const lightsClock = ref(Date.now());
const lightsTimer = window.setInterval(() => {
  lightsClock.value = Date.now();
}, 15000);
onBeforeUnmount(() => window.clearInterval(lightsTimer));

/** 每项目 Arthas 状态缓存（60s 内不重复探测，避免每次点项目都跑一次远端命令） */
const arthasLight = reactive<Record<number, { running: boolean; injected: boolean; at: number }>>({});

/** SkyWalking OAP 探测结果（发布级，跟当前发布绑定） */
const swHealth = ref<SkywalkingHealth>({ enabled: false });

/** 探测一次 OAP；失败保持原值，避免一次网络抖动把灯闪掉 */
async function loadSkywalkingHealth() {
  if (!releaseId.value) {
    return;
  }
  swHealth.value = await getSkywalkingHealth(releaseId.value);
}

/** 60s 刷新一次 OAP 与 Arthas：探测本身有网络成本，别跟着 15s 心跳跑 */
const oapTimer = window.setInterval(loadSkywalkingHealth, 60000);
onBeforeUnmount(() => window.clearInterval(oapTimer));
onMounted(loadSkywalkingHealth);

// 选中项目变化：仅 Java 项目探测 Arthas；取不到（未注入/主机不可达）就不显示这盏灯
watch(
  () => metricsProject.value?.id,
  async (pid) => {
    if (!pid) return;
    const item = list.value.find((p) => p.id === pid);
    if (!item || !isJavaProject(item)) return;
    const cached = arthasLight[pid];
    if (cached && Date.now() - cached.at < 60000) return;
    try {
      const res = await http().get(`/ms/server/arthas/project/${pid}/status`);
      const d = unwrapResult<any>(res) || {};
      arthasLight[pid] = {
        running: !!d.arthasRunning,
        injected: !!d.arthasInjected,
        at: Date.now(),
      };
    } catch {
      // 未注入或主机不可达：保持「无数据」，灯不渲染
    }
  },
  { immediate: true },
);

/**
 * 底部指标条里的状态灯项。
 *
 * <p>口径：绿=最近一次探测正常；黄=超过两个采集周期没更新，或已知 DOWN。
 * 没有能力数据（没装/没探到）的项直接不返回，避免一排灰灯。</p>
 */
const statusLights = computed(() => {
  // 读一次时钟，让黄灯随超时翻转
  const now = lightsClock.value;
  const out: Array<{ key: string; label: string; state: 'ok' | 'warn'; title?: string }> = [];
  out.push({
    key: 'push',
    label: '推送',
    state: releaseSse.online ? 'ok' : 'warn',
    title: releaseSse.online ? '实时推送已连接' : '实时推送断开，正在重连',
  });
  const item = metricsProject.value;
  if (item) {
    const probe = endpointCache[item.id];
    const at = endpointAt[item.id] || 0;
    // 口径：没数据 / 超 90s 没更新 / health=DOWN 一律不显示；只有「刚拿到且健康」才亮绿
    if (probe?.actuator && at && now - at <= 90000
      && (probe.health || '').toUpperCase() !== 'DOWN') {
      out.push({
        key: 'actuator',
        label: 'Actuator',
        state: 'ok',
        title: `健康 ${probe.health || 'UP'} · ${Math.round((now - at) / 1000)}s 前`,
      });
    }
    const arthas = arthasLight[item.id];
    if (arthas?.injected && arthas.running) {
      out.push({ key: 'arthas', label: 'Arthas', state: 'ok', title: 'Arthas 已连接' });
    }
  }
  // SkyWalking：没接、连不上都不显示；连上后按耗时给绿/黄
  const sw = swHealth.value;
  if (sw.enabled && sw.reachable) {
    const slow = (sw.elapsedMs || 0) > 800;
    out.push({
      key: 'skywalking',
      label: 'SkyWalking',
      state: slow ? 'warn' : 'ok',
      title: `${sw.url || 'OAP'} · ${sw.elapsedMs || 0}ms${slow ? '（偏慢）' : ''}`,
    });
  }
  return out;
});

// ---- 复制项目到其他服务器 ----
interface ReleaseOption {
  id: number;
  releaseName: string;
  hostIp?: string;
  hostName?: string;
}

const copyDialogVisible = ref(false);
const copySource = ref<Project | null>(null);
const copyTargets = ref<number[]>([]);
const copyReleases = ref<ReleaseOption[]>([]);
const copyLoading = ref(false);
const copySubmitting = ref(false);

/** 打开复制对话框：列出除当前发布外的所有服务器 */
async function openCopyDialog(item: Project) {
  copySource.value = item;
  copyTargets.value = [];
  copyReleases.value = [];
  copyDialogVisible.value = true;
  copyLoading.value = true;
  try {
    const res = await http().get(`${BASE}/list`);
    const rows = unwrapResult<ReleaseOption[]>(res) || [];
    copyReleases.value = rows.filter((r) => r.id !== releaseId.value);
  } catch (e: any) {
    toastError(e, '加载服务器列表失败');
  } finally {
    copyLoading.value = false;
  }
}

async function submitCopy() {
  if (!copySource.value) return;
  if (!copyTargets.value.length) {
    message.error('请选择目标服务器');
    return;
  }
  copySubmitting.value = true;
  try {
    const res = await http().post(`${BASE}/project/copy`).data({
      projectIds: [copySource.value.id],
      releaseIds: copyTargets.value,
    });
    const data = unwrapResult<{ count?: number; failed?: any[] }>(res);
    const count = data?.count ?? 0;
    const failed = data?.failed?.length ?? 0;
    if (count > 0) message.success(`已复制到 ${count} 个服务器`);
    if (failed > 0) message.error(`${failed} 个目标复制失败`);
    if (count > 0) copyDialogVisible.value = false;
  } catch (e: any) {
    toastError(e, '复制失败');
  } finally {
    copySubmitting.value = false;
  }
}

// ---- Swagger / Actuator 端点探测 ----
interface EndpointProbe {
  swagger?: boolean;
  actuator?: boolean;
  port?: number;
  swaggerUrl?: string;
  swaggerApiUrl?: string;
  actuatorUrl?: string;
  health?: string;
  metricCount?: number;
  metrics?: string[];
  /** 堆内存已用量（字节）：后端探测 metrics/jvm.memory.used?tag=area:heap 得来 */
  heapUsedBytes?: number;
  message?: string;
}

const endpointDialogVisible = ref(false);
const endpointProject = ref<Project | null>(null);
const endpointKind = ref<'swagger' | 'actuator'>('swagger');
const endpointLoading = ref(false);
const endpointData = ref<EndpointProbe | null>(null);
/** 每项目探测结果缓存：同一次停留内反复打开不用重复 SSH */
const endpointCache = reactive<Record<number, EndpointProbe>>({});
/** 每项目最近一次拿到端点数据的时间（判断「超周期没更新」的黄灯） */
const endpointAt = reactive<Record<number, number>>({});
/** 正在探测的项目（面板显示「探测中」，也防重复请求） */
const probingIds = reactive<Record<number, boolean>>({});

/**
 * 端点探测结果的浏览器缓存键。
 *
 * <p>为什么落在 localStorage 而不是只放内存：探测要在目标主机里跑 curl，
 * 一次几秒，刷新一次页面就全没了、又得重跑。用户看到的就是「每点一个项目都在转圈」。</p>
 */
const ENDPOINT_CACHE_KEY = 'release:endpoints:v1';

/** 缓存条目：pid 是失效判据 —— 服务重启过（PID 变了），旧的探测结论就不算数 */
interface EndpointCacheEntry {
  pid: string;
  at: number;
  data: EndpointProbe;
}

/**
 * 读取浏览器里保存的端点探测结果。
 *
 * <p>localStorage 可能被禁用（隐私模式）或写坏，任何异常都按「没有缓存」处理：
 * 这里是加速项，不能让它把页面拖挂。</p>
 *
 * @returns 项目 id → 缓存条目
 */
function readEndpointStore(): Record<string, EndpointCacheEntry> {
  try {
    const raw = localStorage.getItem(ENDPOINT_CACHE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, EndpointCacheEntry>) : {};
  } catch {
    return {};
  }
}

/**
 * 写入一个项目的探测结果。
 *
 * @param projectId 项目 id
 * @param pid       探测时该项目的进程号（空串表示当时没在跑）
 * @param data      探测结果
 */
function persistEndpoint(projectId: number, pid: string, data: EndpointProbe) {
  try {
    const store = readEndpointStore();
    store[String(projectId)] = { pid: pid || '', at: Date.now(), data };
    localStorage.setItem(ENDPOINT_CACHE_KEY, JSON.stringify(store));
  } catch {
    // 写不进去就退回「每次重新探测」，功能不受影响
  }
}

/**
 * 从浏览器缓存里删掉一个项目的探测结果。
 *
 * @param projectId 项目 id
 */
function removeEndpointFromStore(projectId: number) {
  try {
    const store = readEndpointStore();
    delete store[String(projectId)];
    localStorage.setItem(ENDPOINT_CACHE_KEY, JSON.stringify(store));
  } catch {
    // 清不掉也不影响：内存那份已经删了，本次停留内会重新探
  }
}

/**
 * 把浏览器缓存里的结果装回内存。
 *
 * <p>只认 PID 一致的条目：服务重启后端口/端点可能变（比如这次终于暴露了 actuator），
 * 拿旧结论会骗人，所以 PID 变了就丢掉、下次打开重新探一次。</p>
 *
 * @param item 项目
 * @returns 命中缓存返回 true
 */
function restoreEndpoint(item: Project): boolean {
  if (endpointCache[item.id]) return true;
  const entry = readEndpointStore()[String(item.id)];
  if (!entry || !entry.data) return false;
  if ((entry.pid || '') !== String(item.pid || '')) {
    // PID 变了说明服务重启过，旧结论作废并顺手清掉，免得一直留在浏览器里
    removeEndpointFromStore(item.id);
    return false;
  }
  endpointCache[item.id] = entry.data;
  endpointAt[item.id] = entry.at;
  return true;
}

/**
 * 静默探测一次：内存有、浏览器缓存有、或正在探测，都不重复发请求。
 *
 * @param item 项目
 */
async function ensureEndpoint(item: Project) {
  if (endpointCache[item.id] || probingIds[item.id]) return;
  if (restoreEndpoint(item)) return;
  probingIds[item.id] = true;
  try {
    await probeProject(item, true);
  } finally {
    probingIds[item.id] = false;
  }
}

async function probeProject(item: Project, silent = false): Promise<EndpointProbe | null> {
  try {
    const res = await http().get(`${BASE}/project/${item.id}/endpoints`);
    const data = unwrapResult<EndpointProbe>(res);
    if (data) {
      endpointCache[item.id] = data;
      endpointAt[item.id] = Date.now();
      persistEndpoint(item.id, String(item.pid || ''), data);
    }
    return data ?? null;
  } catch (e: any) {
    if (!silent) toastError(e, '端点探测失败');
    return null;
  }
}

/**
 * 打开 Swagger / Actuator 入口。
 *
 * <p>有这个项目的缓存就直接用，不再跑一次远端探测 —— 用户不点「重新探测」，
 * 就不该看到转圈。缓存按 PID 失效，服务重启后会自然重新探一次。</p>
 *
 * @param item  项目
 * @param kind  swagger=接口文档；actuator=运行指标
 * @param force true 表示用户显式点了「重新探测」
 */
async function openEndpointDialog(item: Project, kind: 'swagger' | 'actuator', force = false) {
  endpointProject.value = item;
  endpointKind.value = kind;
  endpointDialogVisible.value = true;
  if (!force && restoreEndpoint(item)) {
    endpointData.value = endpointCache[item.id];
    endpointLoading.value = false;
    return;
  }
  endpointData.value = endpointCache[item.id] ?? null;
  endpointLoading.value = true;
  const data = await probeProject(item);
  endpointData.value = data;
  endpointLoading.value = false;
  if (data && kind === 'swagger' && !data.swagger) {
    message.warning(data.message || '该项目未探测到 Swagger，可确认是否引入 springdoc / knife4j');
  }
  if (data && kind === 'actuator' && !data.actuator) {
    message.warning(data.message || '该项目未探测到 Actuator，可确认是否暴露 /actuator 端点');
  }
}

// ---- 定时发布运行态 ----
interface ScheduleStatus {
  publishJobKey?: string;
  publishRegistered?: boolean;
  publishNextFireMs?: number;
  publishLastFireMs?: number;
  publishEnabled?: boolean;
  gitPollJobKey?: string;
  gitPollRegistered?: boolean;
  gitPollNextFireMs?: number;
  gitPollLastFireMs?: number;
  gitPollEnabled?: boolean;
}

const scheduleStatusMap = reactive<Record<number, ScheduleStatus>>({});

async function loadScheduleStatus(item: Project) {
  try {
    const res = await http().get(`${BASE}/project/${item.id}/schedule`);
    scheduleStatusMap[item.id] = unwrapResult<ScheduleStatus>(res) || {};
  } catch {
    // 运行态只做展示，失败静默，不影响编辑
  }
}

/** 时间戳格式化为「年-月-日 时:分:秒」，空值显示 — */
function fmtFireMs(ms?: number): string {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/** 新标签页打开外部地址（Swagger / Actuator） */
function openInNewTab(url?: string) {
  if (url) window.open(url, '_blank', 'noopener');
}

// ---- 健康检测（配置检测地址 + 在目标主机上按 HTTP 200 判定） ----
interface HealthCheckResult {
  url: string;
  ok: boolean;
  statusCode: number;
  /** 是否处于启动预热期（readiness 未就绪的 503） */
  warmup?: boolean;
  elapsedMs: number;
  checkedAt: string;
  message: string;
}

const healthVisible = ref(false);
const healthProject = ref<Project | null>(null);
const healthUrl = ref('');
const healthSaving = ref(false);
const healthChecking = ref(false);
const healthResult = ref<HealthCheckResult | null>(null);

/**
 * 打开健康检测对话框：读已保存地址，没有则预填按端口推导的建议地址。
 *
 * @param item 项目
 */
async function openHealthCheck(item: Project) {
  healthProject.value = item;
  healthResult.value = null;
  healthUrl.value = '';
  try {
    const res = await http().get(`${BASE}/project/${item.id}/health`);
    const data = unwrapResult<{ url?: string; defaultUrl?: string }>(res);
    healthUrl.value = (data?.url || data?.defaultUrl || '').trim();
  } catch (e) {
    toastError(e, '读取健康检测配置失败');
  } finally {
    // 先拿到地址再显示弹框：否则弹框先出现、地址稍后异步回填，用户会看到一瞬空白
    healthVisible.value = true;
  }
}

/** 保存检测地址（不改动检测结果） */
async function saveHealthUrl() {
  const item = healthProject.value;
  if (!item) return;
  healthSaving.value = true;
  try {
    await http().post(`${BASE}/project/${item.id}/health?url=${encodeURIComponent(healthUrl.value.trim())}`);
    message.success('检测地址已保存');
  } catch (e) {
    toastError(e, '保存检测地址失败');
  } finally {
    healthSaving.value = false;
  }
}

/** 立即检测：后端会在项目所在主机上取 HTTP 状态码 */
async function runHealthCheck() {
  const item = healthProject.value;
  if (!item) return;
  healthChecking.value = true;
  healthResult.value = null;
  try {
    const res = await http().post(
      `${BASE}/project/${item.id}/health/check?url=${encodeURIComponent(healthUrl.value.trim())}`,
    );
    healthResult.value = unwrapResult<HealthCheckResult>(res);
  } catch (e) {
    toastError(e, '健康检测失败');
  } finally {
    healthChecking.value = false;
  }
}

function publishStatusText(st?: ScheduleStatus): string {
  if (!st) return '未加载';
  if (!st.publishRegistered) return '未登记';
  if (st.publishEnabled === false) return '已停用';
  return `下次 ${fmtFireMs(st.publishNextFireMs)}`;
}

function gitPollStatusText(st?: ScheduleStatus): string {
  if (!st) return '未加载';
  if (!st.gitPollRegistered) return '未登记';
  if (st.gitPollEnabled === false) return '已停用';
  return `下次 ${fmtFireMs(st.gitPollNextFireMs)}`;
}

// ---- Arthas 诊断 ----
const arthasDialogVisible = ref(false);
const arthasProject = ref<Project | null>(null);
const arthasRunning = ref(false);
const arthasPid = ref('');
const arthasConsoleOutput = ref('');
const arthasAttaching = ref(false);
const arthasDetaching = ref(false);
const arthasExecLoading = ref(false);
const arthasCommand = ref('');
const arthasJarPath = ref('');
const arthasTerminalEl = ref<HTMLElement>();
const arthasQuickCommands = ['dashboard', 'thread', 'jvm', 'sysprop', 'sc *Service*', 'jad --source-only', 'trace', 'watch'];
let arthasPollTimer: number | null = null;

watch(arthasDialogVisible, (visible) => {
  if (!visible) stopArthasPoll();
});

function isJavaProject(item: Project): boolean {
  return JAVA_APM_TYPES.includes(item.projectType);
}

// ---- Agent 构件获取（远程下载 / 平台本机路径 → SFTP 投放） ----
const agentDlgVisible = ref(false);
const agentDlgKind = ref<'arthas' | 'skywalking' | 'platform'>('arthas');
const agentDlgProjectId = ref<number | null>(null);

function openAgentDialog(kind: 'arthas' | 'skywalking' | 'platform', projectId?: number) {
  const pid = projectId ?? editingId.value;
  if (pid == null) {
    message.warning('请先保存项目，再获取 Agent 构件');
    return;
  }
  agentDlgKind.value = kind;
  agentDlgProjectId.value = pid;
  agentDlgVisible.value = true;
}

function onAgentDone(remotePath: string, kind: string) {
  // 只有「当前编辑的项目」才回填表单；从项目行打开 Arthas 诊断时只影响本次 attach
  const editing = editingId.value != null && agentDlgProjectId.value === editingId.value;
  if (kind === 'arthas') {
    if (editing) form.value.arthasJarPath = remotePath;
    arthasJarPath.value = remotePath;
  } else if (kind === 'skywalking') {
    if (editing) form.value.swJarPath = remotePath;
  } else if (editing) {
    form.value.apmJarPath = remotePath;
  }
  message.success(`已回填路径：${remotePath}`);
}

/** 历史配置迁移：去掉启动期 Arthas javaagent，诊断改用运行期 attach */
function dropLegacyArthasAgent() {
  form.value.apmType = 'none';
  form.value.arthasJarPath = '';
  message.success('已移除启动期 Arthas javaagent，保存项目后启动命令里不再挂载；诊断请用「更多操作 → Arthas 诊断」');
}

async function openArthasDialog(item: Project) {
  arthasProject.value = item;
  arthasConsoleOutput.value = '';
  arthasCommand.value = '';
  arthasDialogVisible.value = true;
  await loadArthasStatus();
  await loadArthasConsole();
  startArthasPoll();
}

function closeArthasDialog() {
  arthasDialogVisible.value = false;
  stopArthasPoll();
}

async function loadArthasStatus() {
  if (!arthasProject.value) return;
  try {
    const res = await http().get(`/ms/server/arthas/project/${arthasProject.value.id}/status`);
    const data = unwrapResult<any>(res);
    if (data) {
      arthasRunning.value = !!data.arthasRunning;
      arthasPid.value = data.jvmPid || '';
      if (data.arthasJarPath) arthasJarPath.value = data.arthasJarPath;
    }
  } catch (e) {
    // 静默失败
  }
}

async function doArthasAttach() {
  if (!arthasProject.value) return;
  arthasAttaching.value = true;
  try {
    const res = await http().post(`/ms/server/arthas/project/${arthasProject.value.id}/attach`).query({
      telnetPort: 3658,
      arthasJarPath: arthasJarPath.value || undefined,
    });
    message.success(unwrapResult<string>(res));
    await loadArthasStatus();
    await loadArthasConsole();
  } catch (e: any) {
    // 后端会给出可操作的原因（如「arthas-boot.jar 不存在，请先上传」），
    // 只弹「Attach 失败」会让用户无从下手
    message.error(e?.message || 'Attach 失败');
  } finally {
    arthasAttaching.value = false;
  }
}

async function doArthasDetach() {
  if (!arthasProject.value) return;
  arthasDetaching.value = true;
  try {
    await http().post(`/ms/server/arthas/project/${arthasProject.value.id}/detach`);
    message.success('Arthas 已卸载');
    await loadArthasStatus();
  } catch (e) {
    message.error('卸载失败');
  } finally {
    arthasDetaching.value = false;
  }
}

async function loadArthasConsole() {
  if (!arthasProject.value) return;
  try {
    const res = await http().get(`/ms/server/arthas/project/${arthasProject.value.id}/console`).query({ lines: 100 });
    const data = unwrapResult<string>(res);
    arthasConsoleOutput.value = data || '';
    await nextTick();
    scrollArthasTerminal();
  } catch (e) {
    arthasConsoleOutput.value += '\n[获取输出失败]\n';
  }
}

async function doArthasExec() {
  if (!arthasProject.value || !arthasCommand.value.trim()) return;
  arthasExecLoading.value = true;
  const cmd = arthasCommand.value.trim();
  arthasConsoleOutput.value += `\n$ ${cmd}\n`;
  try {
    const res = await http().post(`/ms/server/arthas/project/${arthasProject.value.id}/exec`).query({ command: cmd });
    const data = unwrapResult<string>(res);
    arthasConsoleOutput.value += data + '\n';
  } catch (e) {
    arthasConsoleOutput.value += `[错误: 执行失败]\n`;
  } finally {
    arthasExecLoading.value = false;
    arthasCommand.value = '';
    await nextTick();
    scrollArthasTerminal();
  }
}

async function execArthasQuick(cmd: string) {
  arthasCommand.value = cmd;
  await doArthasExec();
}

function clearArthasConsole() {
  arthasConsoleOutput.value = '';
}

function scrollArthasTerminal() {
  if (arthasTerminalEl.value) {
    arthasTerminalEl.value.scrollTop = arthasTerminalEl.value.scrollHeight;
  }
}

function startArthasPoll() {
  stopArthasPoll();
  arthasPollTimer = window.setInterval(() => {
    if (arthasRunning.value) {
      loadArthasConsole();
    }
  }, 5000);
}

function stopArthasPoll() {
  if (arthasPollTimer) {
    clearInterval(arthasPollTimer);
    arthasPollTimer = null;
  }
}

async function handleDelete(row: Project) {
  try {
    await ElMessageBox.confirm(`确定删除项目「${row.projectName}」吗？`, '提示', { type: 'warning' });
    await http().delete(`${BASE}/project/${row.id}`);
    message.success('删除成功');
    // 项目没了，观测页签也不能留：留着会一直挂着一个查不到项目的面板
    obsTabs.value = obsTabs.value.filter((t) => t.projectId !== row.id);
    delete obsReloadSeq[row.id];
    removeEndpointFromStore(row.id);
    loadList();
  } catch (e) {
    // ElMessageBox 取消抛的是 'cancel'；其余是 unwrapResult 抛的 Error（带后端 msg，
    // 例如「项目不存在或已被删除」）。只写死「删除失败」会把原因吞掉。
    if (e !== 'cancel') message.error(e instanceof Error && e.message ? e.message : '删除失败');
  }
}

// ---- 备份记录（编辑页 backups tab） ----
interface BackupRow { name: string; time: number | null; size: number | null; kind: string; }
const backupRows = ref<BackupRow[]>([]);
const backupLoading = ref(false);
const backupActionLoading = ref(false);
/** 备份列表加载失败的原因（页内常驻显示，不随 toast 消失） */
const backupError = ref('');

function formatBackupTime(ms: number | null) {
  if (ms == null) return '时间未知';
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '时间未知';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function loadBackups() {
  if (editingId.value == null) { backupRows.value = []; return; }
  backupLoading.value = true;
  backupError.value = '';
  try {
    const res = await http().get(`${BASE}/project/${editingId.value}/backups`);
    backupRows.value = unwrapResult<BackupRow[]>(res) || [];
  } catch (e: any) {
    // 失败原因同时进 toast 与页内常驻提示：toast 会自己消失，
    // 「主机未开 SSH」这种要用户去改配置的原因必须留在页面上。
    backupError.value = errorText(e, '加载备份记录失败');
    toastError(e, '加载备份记录失败');
  } finally {
    backupLoading.value = false;
  }
}

async function handleBackupNow() {
  if (editingId.value == null) return;
  backupActionLoading.value = true;
  try {
    const res = await http().post(`${BASE}/project/${editingId.value}/backup`);
    const taskId = unwrapResult<string>(res);
    if (taskId) {
      const task = trackTask(taskId, form.value.projectName, 'backup');
      const stopWatch = watch(() => task.finished, (fin) => {
        if (!fin) return;
        stopWatch();
        loadBackups();
        if (!task.success) openFailureDetail(task, list.value.find((p) => p.id === editingId.value) ?? null);
      });
    } else {
      message.error('备份触发失败：项目有操作正在进行，请稍后再试');
    }
  } catch (e: any) {
    backupError.value = errorText(e, '备份失败');
    toastError(e, '备份失败');
  } finally {
    backupActionLoading.value = false;
  }
}

async function handleRollbackTo(b: BackupRow) {
  if (editingId.value == null) return;
  try {
    await message.confirm(`确定用备份「${b.name}」回滚项目吗？当前未保存的状态将被覆盖。`, '回滚确认');
  } catch { return; }
  try {
    const res = await http().post(`${BASE}/project/${editingId.value}/rollback?backup=${encodeURIComponent(b.name)}`);
    const taskId = unwrapResult<string>(res);
    if (taskId) {
      const task = trackTask(taskId, form.value.projectName, 'rollback');
      const stopWatch = watch(() => task.finished, (fin) => {
        if (!fin) return;
        stopWatch();
        loadBackups();
        loadList();
        if (!task.success) openFailureDetail(task, list.value.find((p) => p.id === editingId.value) ?? null);
      });
    } else {
      message.error('回滚触发失败：项目有操作正在进行，请稍后再试');
    }
  } catch (e: any) {
    backupError.value = errorText(e, '回滚失败');
    toastError(e, '回滚失败');
  }
}

// 切到备份 / 定时发布 tab 时加载（事件驱动，非轮询）
watch(activeTab, (tab) => {
  if (tab === 'backups' && editingId.value != null) loadBackups();
  if (tab === 'schedule' && editingId.value != null) {
    const item = list.value.find((p) => p.id === editingId.value);
    if (item) loadScheduleStatus(item);
  }
});

// 任务结束经全局 SSE 驱动列表刷新（不再轮询）
const unsubTaskRefresh = releaseSse.onProjectTask((frame) => {
  if (frame.phase === 'COMPLETE' || frame.phase === 'ERROR') {
    loadList();
  }
});

// 全局时间轮采集的 Actuator 结果：直接写入缓存，底部指标条随当前项目刷新
const unsubProjectEndpoints = releaseSse.onProjectEndpoints((push) => {
  const pid = Number(push.projectId);
  if (!Number.isFinite(pid)) return;
  endpointAt[pid] = Date.now();
  const data: EndpointProbe = {
    swagger: push.swagger,
    actuator: push.actuator,
    port: push.port,
    swaggerUrl: push.swaggerUrl,
    swaggerApiUrl: push.swaggerApiUrl,
    actuatorUrl: push.actuatorUrl,
    health: push.health,
    metricCount: push.metricCount,
    metrics: push.metrics,
    message: push.message,
  };
  endpointCache[pid] = data;
  // 定时采集是最新结论，顺手刷新浏览器缓存：刷新页面后不必再探一次
  const project = list.value.find((p) => p.id === pid);
  persistEndpoint(pid, String(project?.pid || ''), data);
});

// 全局 SSE 连接状态：实时日志面板据此显示「推送离线」提示，重连后补启动未生效的日志会话
const unsubReleaseStatus = releaseSse.onStatus((status) => {
  const online = status === 'connected';
  for (const session of logSessions.value) {
    if (session.stopped) continue;
    session.pushOffline = !online;
    if (online) {
      if (session.notice === LOG_DISCONNECT_NOTICE) session.notice = '';
      // 断线前没启动成功的日志跟随，重连后补上
      void ensureLogStream(session);
    } else {
      session.notice = LOG_DISCONNECT_NOTICE;
    }
  }
});

function goBack() {
  router.push('/release');
}

onMounted(() => {
  // 发布管理全局 SSE：任务进度 / 实时日志 / 操作日志都走这一条连接
  releaseSse.open();
  // 预拉模型列表；空列表不锁定，打开项目弹框时会再试，模板生成始终可用
  void ensureAiModels();
  loadList();
  loadHostOs();
  nowTs.value = Date.now();
  runtimeTimer = setInterval(() => { nowTs.value = Date.now(); }, 1000);
  window.addEventListener('keydown', onCtxKeydown);
});

onBeforeUnmount(() => {
  cleanupAllLogSessions();
  unsubTaskRefresh?.();
  unsubProjectEndpoints?.();
  unsubReleaseStatus?.();
  releaseSse.close();
  closeContextMenu();
  window.removeEventListener('keydown', onCtxKeydown);
  stopArthasPoll();
  if (runtimeTimer) { clearInterval(runtimeTimer); runtimeTimer = null; }
});
</script>

<style scoped>
/* ===== 页面骨架 ===== */
.pj {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
}

/* 左右两栏：左侧可拖拽定宽，右侧吃掉剩余，与主机资产页同构 */
.pj-body {
  display: flex;
  flex: 1 1 auto;
  /* 间距交给分栏手柄本身，避免 gap + 手柄叠出一段空档 */
  gap: 0;
  min-height: 0;
}
/* ===== 左侧：项目列表（rail 分组列表） ===== */
.pj-rail {
  display: flex;
  flex: none;
  flex-direction: column;
  /* 宽度由分栏手柄写入 --pj-rail-width（可拖拽，存本地偏好） */
  width: var(--pj-rail-width, 268px);
  min-height: 0;
  overflow: hidden;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

/* 折叠态：268px → 44px，中间工作区净增 224px。只留计数、运行/停止点
   和底部展开按钮，不保留任何需要横向空间的内容。 */
.pj-rail.is-collapsed {
  width: 44px;
}

.rail-strip {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 12px 0 10px;
}

.rail-strip__count {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding: 2px 0;
  font-size: 10px;
  line-height: 1.1;
  color: var(--el-text-color-placeholder);
  font-variant-numeric: tabular-nums;
  background: transparent;
  border: none;
  cursor: pointer;
}

.rail-strip__count b {
  font-size: 13px;
  color: var(--el-color-primary);
}

.rail-strip__dots {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.rail-strip__dots i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.rail-strip__dots i.is-on {
  background: var(--el-color-success);
}

.rail-strip__dots i.is-off {
  background: var(--el-text-color-placeholder);
}

.rail-strip__gap {
  flex: 1;
}

.rail-strip__toggle {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-md, 8px);
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}

.rail-strip__toggle:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5);
}

/* ===== 右侧：多标签日志工作区 ===== */
.pj-workspace {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-xl, 16px);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

/* ===== 头部：标题 + 计数 + 刷新/新增 + 搜索 + 状态筛选 ===== */
.rail-head {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: 10px;
  padding: 12px 12px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.rail-head__row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.rail-head__title {
  flex: none;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
  color: var(--el-text-color-primary);
}

.rail-head__count {
  flex: none;
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--el-color-primary);
}

.rail-head__count i {
  font-style: normal;
  font-weight: 400;
  color: var(--el-text-color-placeholder);
}

.rail-head__gap {
  flex: 1;
}

.rail-head__search {
  width: 100%;
}

/* 状态筛选：胶囊分段，计数跟在文案后面 */
.rail-filters {
  display: flex;
  gap: 3px;
  padding: 3px;
  background: var(--el-fill-color-light);
  border-radius: var(--el-radius-full, 9999px);
}

/* 刷新/新增小工具按钮：和标题同高，方形 */
.rail-tool {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: var(--el-fill-color-light);
  border: none;
  border-radius: var(--el-radius-sm, 6px);
  transition: background 0.15s ease, color 0.15s ease;
}

.rail-tool:hover:not(:disabled) {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.rail-tool:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.rail-tool.is-primary {
  color: #fff;
  background: var(--el-color-primary);
}

.rail-tool.is-primary:hover {
  color: #fff;
  background: var(--el-color-primary-light-3);
}

.rail-chip {
  display: inline-flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  height: 24px;
  padding: 0 3px;
  font-size: 11.5px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: var(--el-radius-full, 9999px);
  transition: background 0.15s ease, color 0.15s ease;
}

.rail-chip span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.rail-chip b {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-placeholder);
}

.rail-chip:hover {
  color: var(--el-text-color-primary);
}

.rail-chip.is-active {
  color: var(--el-color-primary);
  background: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light, var(--shadow-sm));
}

.rail-chip.is-active b {
  color: var(--el-color-primary);
}

/* 状态分布条：按数量分配宽度，颜色沿用分组圆点 */
.rail-dist {
  display: flex;
  gap: 2px;
  height: 3px;
  margin-top: 8px;
  overflow: hidden;
  border-radius: 2px;
}

.rail-dist i {
  /* 宽度由模板里的 flex-grow（各状态数量）决定；基数为 0 才能按数量分比例，
     这里的 1 只是兜底：万一数量没传进来，段也不会塌成 0 宽 */
  flex: 1 1 0;
  min-width: 3px;
  height: 100%;
  overflow: hidden;
  border-radius: 2px;
  background: var(--el-text-color-placeholder);
}

.rail-dist i.is-running { background: var(--el-color-success); }
.rail-dist i.is-stopped { background: var(--el-text-color-placeholder); }
.rail-dist i.is-ready { background: var(--el-color-info, #3b82f6); }
.rail-dist i.is-disabled { background: var(--el-color-warning); }

/* ===== 分组列表：唯一可滚动区 ===== */
.rail-list {
  flex: 1 1 auto;
  min-height: 0;
  padding: 6px;
}

.rail-group {
  margin-bottom: 2px;
}

.rail-group__head {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: var(--el-radius-sm, 4px);
}

.rail-group__head:hover {
  background: var(--el-fill-color-light);
}

.rail-group__dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: var(--el-text-color-placeholder);
}

.rail-group__dot.is-running { background: var(--el-color-success); }
.rail-group__dot.is-stopped { background: var(--el-text-color-placeholder); }
.rail-group__dot.is-ready { background: var(--el-color-info, #3b82f6); }
.rail-group__dot.is-disabled { background: var(--el-color-warning); }

.rail-group__name {
  flex: 1;
  overflow: hidden;
  font-weight: 600;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail-group__stat {
  flex: none;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  color: var(--el-text-color-placeholder);
}

.rail-group__stat b {
  color: var(--el-color-success);
}

/* ===== 项目行：类型图标 + 名称 + 状态 + 运行指标 ===== */
.rail-host {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  cursor: pointer;
  border-radius: var(--el-radius-md, 8px);
  border: 1px solid transparent;
  transition: background 0.12s ease, border-color 0.12s ease;
}

.rail-host:hover {
  background: var(--el-fill-color-light);
}

.rail-host.is-active {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
}

.rail-host.is-disabled .rail-host__name {
  color: var(--el-text-color-secondary);
}

/* 类型图标：只画图标本身，不垫底色块（彩色底会压掉品牌色，反而看不出是什么软件） */
.rail-host__os {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  font-size: 15px;
  color: var(--el-text-color-secondary);
  line-height: 1;
  background: transparent;
  flex-shrink: 0;
}

/* 停止/禁用只压暗，不转灰：转灰后品牌色丢失，与「看不出是什么软件」的初衷相反 */
.rail-host__os:is(.stopped, .ready) {
  opacity: 0.72;
}
.rail-host__os.disabled {
  opacity: 0.45;
}
.rail-host__os :deep(svg) {
  display: block;
}

.rail-host__meta {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.rail-host__name {
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 第二行：类型 · 端口。比项目名低一级，不抢第一行的辨识度 */
.rail-host__sub {
  overflow: hidden;
  font-size: 10.5px;
  color: var(--el-text-color-placeholder);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rail-host__right {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  transition: opacity 0.12s ease;
}

/* 悬停时行内操作浮出，右侧读数让位：两层叠在一起谁也看不清 */
.rail-host:hover .rail-host__right,
.rail-host:focus-within .rail-host__right {
  opacity: 0;
}

/* 运行时长独占行尾：一是它一直在变、值得一个稳定位置，二是比 PID 更常被扫 */
.rail-host__uptime {
  font-size: 11px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  color: var(--el-color-success);
}

.rail-host__state {
  font-size: 10.5px;
  color: var(--el-text-color-placeholder);
}

.rail-host__state.is-disabled {
  color: var(--el-color-warning);
}

/* 行内操作：悬停浮出，不占常态宽度 */
.rail-host__ops {
  position: absolute;
  top: 50%;
  right: 6px;
  display: flex;
  gap: 2px;
  padding: 2px;
  opacity: 0;
  pointer-events: none;
  background: color-mix(in srgb, var(--el-bg-color) 92%, transparent);
  border-radius: var(--el-radius-sm, 4px);
  transform: translateY(-50%);
  transition: opacity 0.12s ease;
  z-index: 2;
}

.rail-host:hover .rail-host__ops,
.rail-host:focus-within .rail-host__ops {
  opacity: 1;
  pointer-events: auto;
}

.rail-host__ops button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  color: var(--el-text-color-secondary);
  cursor: pointer;
  background: transparent;
  border: none;
  border-radius: var(--el-radius-sm, 4px);
}

.rail-host__ops button:hover {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

/* 空态 */
.rail-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 40px 16px;
  font-size: 12.5px;
  text-align: center;
  color: var(--el-text-color-placeholder);
}

/* 底部：状态小结 + 收起按钮 */
.rail-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 8px 8px 12px;
  font-size: 11px;
  color: var(--el-text-color-placeholder);
  border-top: 1px solid var(--el-border-color-lighter);
}

.rail-foot__row {
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.rail-foot__sum {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-variant-numeric: tabular-nums;
}

.rail-foot__sum i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.rail-foot__sum i.is-on {
  background: var(--el-color-success);
}

.rail-foot__sum i.is-off {
  background: var(--el-text-color-placeholder);
}

/* 收起按钮：贴左栏右下角。收起后这一整列变成 44px 竖条，
   展开按钮落在竖条底部（即「右侧下方」），位置保持一致不会跳。 */
.rail-foot__fold {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin-left: auto;
  color: var(--el-text-color-placeholder);
  background: transparent;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--el-radius-sm, 6px);
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s;
}

.rail-foot__fold:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5);
}

/* ===== 右侧工作区：空白态 ===== */
.pj-workspace-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 32px 16px;
  color: var(--el-text-color-placeholder);
  font-size: 12.5px;
  text-align: center;
}

.pj-workspace-empty-ic {
  font-size: 24px;
  line-height: 1;
  margin-bottom: 4px;
  opacity: 0.6;
  display: flex;
}

.pj-workspace-empty-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.pj-workspace-empty-sub {
  max-width: 400px;
  line-height: 1.6;
}

/* ===== 底部选中项目指标条 ===== */
.pj-metrics-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 6px 12px;
  font-size: 11.5px;
  color: var(--text-secondary);
  background: var(--el-bg-color);
  border-top: 1px solid var(--el-border-color-lighter);
  /* 一行放不下就横向滚：状态灯 + 端点 + 变量摘要加起来会超宽，
     裁掉的话最后几个摘要 chip 会静默消失，用户以为没配 */
  overflow-x: auto;
  overflow-y: hidden;
  white-space: nowrap;
  scrollbar-width: none;
}

.pj-metrics-bar::-webkit-scrollbar {
  height: 0;
}

.pj-metrics-name {
  flex: none;
  max-width: 180px;
  font-weight: 600;
  font-size: 12.5px;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
}

.pj-metrics-type {
  flex: none;
  margin-left: auto;
  padding: 1px 8px;
  font-size: 11px;
  color: var(--text-tertiary);
  background: var(--bg-fill-secondary);
  border-radius: 999px;
}

.pj-metrics-chip {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  padding: 1px 8px;
  border-radius: 999px;
  border: 1px solid transparent;
  font-size: 11px;
}

.pj-metrics-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.pj-metrics-chip.is-running {
  color: var(--el-color-success);
  background: color-mix(in srgb, var(--el-color-success) 12%, var(--el-bg-color));
  border-color: color-mix(in srgb, var(--el-color-success) 30%, transparent);
}

.pj-metrics-chip.is-stopped {
  color: var(--text-tertiary);
  background: var(--bg-fill-secondary);
}

.pj-metrics-chip.is-ready {
  color: var(--el-color-info, #3b82f6);
  background: color-mix(in srgb, var(--el-color-info) 12%, var(--el-bg-color));
  border-color: color-mix(in srgb, var(--el-color-info) 30%, transparent);
}

.pj-metrics-chip.is-disabled {
  color: var(--el-color-warning);
  background: color-mix(in srgb, var(--el-color-warning) 12%, var(--el-bg-color));
  border-color: color-mix(in srgb, var(--el-color-warning) 30%, transparent);
}

.pj-metrics-seg {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.pj-metrics-k {
  color: var(--text-tertiary);
  font-size: 10.5px;
}

.pj-metrics-v {
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}

.pj-metrics-sep {
  width: 1px;
  height: 10px;
  background: var(--border-secondary);
}

.pj-metrics-ep {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  white-space: nowrap;
}

.pj-metrics-ep-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.pj-metrics-ep.is-ok {
  color: var(--el-color-success);
}

.pj-metrics-ep.is-off {
  color: var(--el-color-warning);
}

.pj-metrics-note {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 底部 Actuator 指标：悬停弹出指标名清单 */
.pj-metrics-seg.is-hover {
  padding: 1px 6px;
  margin: -1px -2px;
  border-radius: 6px;
  cursor: help;
}
.pj-metrics-seg.is-hover:hover {
  background: var(--bg-fill);
}
.pj-metrics-pop {
  /* 弹层全局内边距已收到 2px（见 packages/theme/.../styles/popover.scss），
     内容自带 6px 呼吸位，标题与标签不会贴到边框上 */
  padding: 6px;
}
.pj-metrics-pop-title {
  margin-bottom: 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-primary);
}
.pj-metrics-pop-list {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  max-height: 220px;
  overflow: auto;
}
.pj-metrics-pop-list span {
  padding: 2px 7px;
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 11px;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border-radius: 5px;
  /* 环境变量常是 `--spring.datasource.url=jdbc:mysql://…` 这种超长单 token，不折行会撑出弹层 */
  max-width: 100%;
  word-break: break-all;
}
.pj-metrics-pop-list span.is-muted {
  font-family: inherit;
  color: var(--text-tertiary);
}

/* ===== 系统配置弹框 ===== */
.syscfg {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 2px;
}
.syscfg-section {
  padding: 12px 14px;
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}
.syscfg-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-secondary);
}
.syscfg-row {
  display: flex;
  align-items: center;
  gap: 16px;
}
.syscfg-label {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.syscfg-label b {
  font-size: 13px;
  color: var(--text-primary);
}
.syscfg-label span {
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-tertiary);
}
.syscfg-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-tertiary);
}

/* 窄屏：左栏占满一行，不强制并排 */
@media (max-width: 720px) {
  .pj-body { flex-direction: column; }
  /* 上下堆叠时没有左右分栏，手柄一并收起 */
  .pj-split { display: none; }
}

/* 编辑 tab */
.edit-tab {
  margin-top: 4px;
}
.tab-grid {
  padding-top: 8px;
}
.tab-form {
  max-width: 640px;
  margin: 0 auto;
}
.script-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 12px;
}
.script-autogen {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding: 12px 16px;
  background: var(--brand-50, #f6f4ff);
  border: 1px solid var(--brand-100, #ece9ff);
  border-radius: 10px;
}
.sa-text {
  display: flex;
  align-items: center;
  gap: 11px;
}
.sa-ic {
  font-size: 24px;
  color: var(--brand-500, #6d5dfc);
}
.sa-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
}
.sa-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 2px;
}

/* ===== 脚本模式切换 / 自动生成预览 ===== */
.script-mode {
  margin-top: 12px;
  padding: 12px 14px;
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}
.sm-tabs {
  display: inline-flex;
  gap: 4px;
  padding: 3px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 9px;
}
.sm-tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  background: transparent;
  border: none;
  border-radius: 7px;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.sm-tab:hover {
  color: var(--el-color-primary);
}
.sm-tab.is-active {
  color: var(--brand-600, #5a4bd9);
  background: var(--brand-50, #f6f4ff);
  font-weight: 600;
}
.sm-hint {
  margin-top: 9px;
  font-size: 12px;
  line-height: 1.7;
  color: var(--el-text-color-secondary);
}
.script-auto {
  padding-top: 12px;
}
.sa-blocked {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 16px;
  font-size: 12.5px;
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9, #fdf6ec);
  border: 1px dashed var(--el-color-warning-light-5);
  border-radius: 10px;
}
.sa-preview {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sa-row {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  overflow: hidden;
}
.sa-row-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  background: var(--bg-fill, #f7f8fa);
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.sa-row-title {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
}
.sa-row-tag {
  margin-left: auto;
  padding: 1px 7px;
  font-size: 11px;
  border-radius: 999px;
}
.sa-row-tag.is-linux {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}
.sa-row-tag.is-windows {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.sa-row-code {
  margin: 0;
  padding: 10px 12px;
  max-height: 180px;
  overflow: auto;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-primary, #1f2430);
  background: var(--el-bg-color);
  white-space: pre-wrap;
  word-break: break-all;
}
/* 自动模式的四条命令就地可编辑：用户改过即停止实时覆盖 */
.sa-row-edit {
  display: block;
  width: 100%;
  min-height: 62px;
  border: none;
  outline: none;
  resize: vertical;
  box-sizing: border-box;
}
.sa-row-edit:focus {
  background: var(--bg-fill, #f7f8fa);
  box-shadow: inset 0 0 0 1px var(--brand-500, #6d5dfc);
}
.sa-dirty {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-7);
  border-radius: 8px;
}
.sa-dirty span {
  flex: 1;
  min-width: 0;
}
.sa-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.sa-ai {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.sa-ai-text {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-secondary);
}
.sa-ai-model {
  width: 156px;
  flex: none;
}

/* ===== 项目右键菜单 ===== */
.pj-ctx-mask {
  position: fixed;
  inset: 0;
  z-index: 3000;
}
.pj-ctx {
  position: fixed;
  z-index: 3001;
  width: 196px;
  padding: 5px;
  background: var(--el-bg-color-overlay, var(--el-bg-color));
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  box-shadow: 0 10px 28px rgba(15, 20, 40, 0.16);
}
.pj-ctx__head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px 8px;
  margin-bottom: 3px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  border-bottom: 1px solid var(--el-border-color-lighter);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.pj-ctx__head span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.pj-ctx__item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 9px;
  font-size: 12.5px;
  color: var(--el-text-color-regular);
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 7px;
  cursor: pointer;
}
.pj-ctx__item:hover {
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
}
.pj-ctx__item.is-danger {
  color: var(--el-color-danger);
}
.pj-ctx__item.is-danger:hover {
  background: var(--el-color-danger-light-9);
}
.pj-ctx__item.is-divided {
  margin-top: 5px;
  border-top: 1px solid var(--el-border-color-lighter);
  border-radius: 0 0 7px 7px;
  padding-top: 4px;
  height: 34px;
}
/* 二级菜单：悬停展开到右侧，链路追踪 / APM 等观测入口不再堆在一级。
   注意不能给 overflow：父级一裁切，三级菜单（观测与诊断 → 三档 → 入口）就飞不出去
   —— overflow-y:auto 会把 overflow-x 也算成 auto，右侧整块被剪掉。 */
.pj-ctx__item.has-sub {
  position: relative;
}
.pj-ctx__arrow {
  margin-left: auto;
  opacity: 0.6;
}
.pj-ctx__sub {
  position: absolute;
  left: calc(100% + 6px);
  top: -5px;
  z-index: 3002;
  width: 208px;
  padding: 5px;
  background: var(--el-bg-color-overlay, var(--el-bg-color));
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  box-shadow: 0 10px 28px rgba(15, 20, 40, 0.16);
  /* 不能用 display:none 切换：它一掉 hover 就立刻从命中树里消失，
     鼠标根本来不及移进子菜单。改成「透明 + 不可见」，离场还有一小段宽容期 */
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.12s ease, visibility 0.12s ease;
}
/* 透明桥：父项右边缘与子菜单之间那 6px 是真实空洞，鼠标横穿时先掉 hover、
   子菜单随即收起 —— 表现就是「一往右移就没了」。用伪元素把这段接上，
   只接鼠标，视觉上完全不可见 */
.pj-ctx__sub::before {
  content: '';
  position: absolute;
  top: -6px;
  bottom: -6px;
  left: -10px;
  width: 10px;
}
.pj-ctx__item.has-sub:hover > .pj-ctx__sub {
  opacity: 1;
  visibility: visible;
}
/* 三级菜单（观测与诊断 → Actuator/APM/Arthas → 具体入口）：比二级窄一点，
   贴着二级行顶对齐，避免右键菜单右侧越铺越宽 */
.pj-ctx__sub .pj-ctx__sub.is-third {
  width: 168px;
  top: -6px;
}
/* 菜单贴近右边缘时二级菜单向左翻，避免出屏；桥同理接到另一侧 */
.pj-ctx.is-flip .pj-ctx__sub {
  left: auto;
  right: calc(100% + 6px);
}
.pj-ctx.is-flip .pj-ctx__sub::before {
  left: auto;
  right: -10px;
}

/* ===== 操作失败详情 ===== */
.fail-pane {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.fail-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.fail-op {
  padding: 2px 9px;
  font-size: 12px;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
  border-radius: 999px;
}
.fail-project {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
}
.fail-msg {
  padding: 12px 14px;
  font-size: 12.5px;
  line-height: 1.75;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9, #fef0f0);
  border: 1px solid var(--el-color-danger-light-7, #fbc4c4);
  border-radius: 9px;
  white-space: pre-wrap;
  word-break: break-word;
}
.fail-logs-title {
  margin-bottom: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}
.fail-logs pre {
  margin: 0;
  padding: 10px 12px;
  max-height: 260px;
  overflow: auto;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.65;
  color: var(--text-primary, #1f2430);
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 9px;
  white-space: pre-wrap;
  word-break: break-all;
}
.fail-logs-empty {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.acfg-tip {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  line-height: 1.7;
  padding: 10px 13px;
  margin-bottom: 14px;
  background: var(--bg-fill, #f7f8fa);
  border-radius: 9px;
}
.acfg-tip code {
  font-family: "Cascadia Code", Consolas, monospace;
  color: var(--brand-600, #5a4bd9);
}
.vd-key-acfg {
  width: 260px;
  flex-shrink: 0;
}

/* 变量设置 tab 摘要 */
.vars-summary {
  padding-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-width: 640px;
  margin: 0 auto;
}
.vars-block {
  display: flex;
  flex-direction: column;
}
.vars-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: 10px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.vars-card:hover {
  border-color: var(--brand-500, #6d5dfc);
  background: var(--brand-50, #f6f4ff);
}
.vars-card-ic {
  font-size: 22px;
  color: var(--brand-500, #6d5dfc);
}
.vars-card-meta {
  flex: 1;
}
.vars-card-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
}
.vars-card-count {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  margin-top: 2px;
}
.vars-inline {
  display: flex;
  flex-wrap: wrap;
  gap: 7px;
  padding: 11px 14px;
  margin: 6px 4px 0;
  background: var(--bg-fill, #f7f8fa);
  border: 1px dashed var(--border-default, #e3e6ef);
  border-radius: 9px;
}
.vars-inline-empty {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.vars-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 12px;
  color: var(--brand-600, #5a4bd9);
  background: var(--brand-50, #f6f4ff);
  border: 1px solid var(--brand-100, #ece9ff);
  border-radius: 999px;
  max-width: 100%;
  word-break: break-all;
}

/* 变量弹窗 */
.vd-cats {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  background: var(--bg-fill, #f7f8fa);
  border-radius: 10px;
  margin: 4px 0 16px;
}
.vd-cat {
  padding: 6px 16px;
  font-size: 13px;
  border-radius: 7px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  transition: all 0.15s;
}
.vd-cat.active {
  background: var(--bg-container, #fff);
  color: var(--brand-600, #5a4bd9);
  font-weight: 600;
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(16, 24, 40, 0.06));
}
.vd-ph {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0 0 14px;
  padding: 9px 12px;
  background: var(--brand-50, #f6f4ff);
  border: 1px solid var(--brand-100, #ece9ff);
  border-radius: 9px;
}
.vd-ph-hint {
  font-size: 12px;
  color: var(--brand-600, #5a4bd9);
  margin-right: 2px;
}
.vd-ph-chip {
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 11.5px;
  color: var(--brand-600, #5a4bd9);
  background: var(--bg-container, #fff);
  border: 1px solid var(--brand-100, #ece9ff);
  border-radius: 999px;
  padding: 2px 9px;
  cursor: pointer;
  transition: all 0.15s;
}
.vd-ph-chip:hover {
  background: var(--brand-100, #ece9ff);
  border-color: var(--brand-500, #6d5dfc);
}
.vd-rows {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 380px;
  overflow-y: auto;
  padding-right: 4px;
}
.vd-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.vd-key {
  width: 260px;
  flex-shrink: 0;
}
.vd-val {
  flex: 1;
  min-width: 0;
}
.vd-boolean {
  flex: 1;
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
}
.vd-add {
  align-self: flex-start;
}
.vd-opt-flag {
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 12px;
}
.vd-opt-desc {
  float: right;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-left: 16px;
}

/* 系统管理 tab */
.sys-pane {
  padding-top: 14px;
  max-width: 660px;
  margin: 0 auto;
}
.sys-card {
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: 12px;
  padding: 18px;
  background: var(--bg-container, #fff);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(16, 24, 40, 0.04));
}
.sys-card-head {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
.sys-head-ic {
  font-size: 24px;
  color: var(--brand-500, #6d5dfc);
}
.sys-head-text {
  flex: 1;
}
.sys-card-title {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
}
.sys-card-sub {
  font-size: 12.5px;
  color: var(--el-text-color-secondary);
  margin-top: 2px;
}
.sys-form {
  margin-bottom: 6px;
}
.sys-switches {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 0 14px;
}
.sys-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 11px 13px;
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: 10px;
}
.ssw-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary, #1f2430);
}
.ssw-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top:2px;
}
.sys-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 4px;
}

/* 升级弹窗 */
.upg-pane {
  padding-top: 4px;
}
/* 项目级基线信息：告诉用户这些默认值来自项目本身，不是上一次的全局残留 */
.upg-baseline {
  margin-bottom: 14px;
  padding: 12px 14px;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  background: var(--bg-fill);
}
.upg-base-row {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12.5px;
  line-height: 1.9;
  min-width: 0;
}
.upg-base-k {
  flex-shrink: 0;
  color: var(--text-tertiary);
}
.upg-base-v {
  color: var(--text-primary);
  font-weight: 500;
}
.upg-base-v.mono {
  font-family: ui-monospace, "Cascadia Code", Consolas, monospace;
  font-size: 12px;
  font-weight: 400;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.upg-base-note {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--border-subtle);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
}
.upg-base-note-ic {
  flex-shrink: 0;
  margin-top: 2px;
  color: var(--brand-500);
}
.upg-switches {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin-top: 4px;
}
/* 升级产物来源：已选时的摘要行 / 未选时的两个入口（从主机文件选 / 直接上传） */
.upg-pkg {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.upg-pkg-ic {
  flex: none;
  color: var(--el-color-primary);
}
.upg-pkg-main {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}
.upg-pkg-name {
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upg-pkg-path {
  overflow: hidden;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.upg-pkg-clear {
  flex: none;
  border: none;
  background: transparent;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
}
.upg-pkg-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.upg-pkg-input {
  display: none;
}
.upg-pkg-tip {
  margin-top: 6px;
  color: var(--el-text-color-placeholder);
  font-size: 11.5px;
  line-height: 1.6;
}
.upg-switch {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
}
/* 表单路径输入框内的「浏览主机文件」图标：贴着输入框右侧，避免独立方按钮的撕裂感 */
.pj-path-browse {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  transition: color 0.15s, background 0.15s;
}
.pj-path-browse:hover {
  color: var(--brand-500, #6d5dfc);
  background: var(--bg-fill);
}

/* 主机路径选择器弹框：给文件管理器一个稳定高度 */
.path-picker-body {
  height: 460px;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  overflow: hidden;
}
.path-picker-body > * {
  flex: 1;
  min-height: 0;
}
.path-picker-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--text-tertiary);
}

/* 日志 */
/* 备份记录 tab */
.bk-pane { display: flex; flex-direction: column; gap: 14px; }
.bk-toolbar {
  display: flex; align-items: center; gap: 12px;
  padding: 14px 16px;
  background: var(--bg-elevated, #fff);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-lg, 12px);
}
.bk-toolbar-ic { font-size: 24px; color: var(--brand-500, #6d5dfc); }
.bk-toolbar-text { flex: 1; min-width: 0; }
.bk-title { font-size: 14px; font-weight: 600; color: var(--text-primary, #1f2430); }
.bk-sub { font-size: 12px; color: var(--text-secondary, #6b7280); margin-top: 2px; }
.bk-state-tip { padding: 30px; text-align: center; color: var(--text-secondary, #6b7280); font-size: 13px; }
/* 失败态用常驻块而不是只弹 toast：原因（如主机未开 SSH）要能一直看到 */
.bk-state-tip--error {
  display: flex; align-items: flex-start; gap: 10px; text-align: left;
  padding: 16px 18px; color: var(--el-color-danger, #f56c6c); font-size: 13px;
  background: var(--el-color-danger-light-9, #fef0f0);
  border: 1px solid var(--el-color-danger-light-7, #fab6b6);
  border-radius: var(--radius-lg, 12px);
}
.bk-state-tip--error .bk-state-hint { margin-top: 4px; color: var(--text-secondary, #6b7280); font-size: 12px; }
.bk-empty {
  display: flex; flex-direction: column; align-items: center; gap: 10px;
  padding: 44px 20px; color: var(--text-secondary, #6b7280); font-size: 13px;
  border: 1px dashed var(--border-default, #e3e6ef); border-radius: var(--radius-lg, 12px);
}
.bk-list { display: flex; flex-direction: column; gap: 8px; }
.bk-row {
  display: flex; align-items: center; gap: 12px;
  padding: 11px 14px;
  background: var(--bg-elevated, #fff);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-md, 8px);
  transition: border-color 0.15s, box-shadow 0.15s;
}
.bk-row:hover { border-color: var(--brand-500, #6d5dfc); box-shadow: var(--shadow-sm, 0 1px 4px rgba(0,0,0,0.06)); }
.bk-row-ic { font-size: 20px; color: var(--brand-500, #6d5dfc); }
.bk-row-main { flex: 1; min-width: 0; }
.bk-row-name { font-size: 13px; font-weight: 600; color: var(--text-primary, #1f2430); word-break: break-all; }
.bk-row-meta { font-size: 12px; color: var(--text-secondary, #6b7280); margin-top: 2px; }

/* APM 注入（高级选项）tab */
.apm-pane { display: flex; flex-direction: column; gap: 14px; max-width: 640px; }
.apm-tip {
  font-size: 12.5px; line-height: 1.6; color: var(--text-secondary, #6b7280);
  padding: 12px 14px;
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-md, 8px);
}
.apm-tip b { color: var(--text-primary, #1f2430); }
.apm-tip-sub { font-size: 12px; padding: 8px 12px; }
.apm-tip-warn { font-size: 12px; padding: 8px 12px; color: var(--warning, #b45309); }
.apm-tip-warn b { color: inherit; }
.legacy-drop { align-self: flex-start; width: auto; }
.jar-pick { display: flex; align-items: center; gap: 8px; width: 100%; }
.apm-form { display: flex; flex-direction: column; gap: 4px; }
.apm-preview {
  margin: 0; padding: 10px 12px; width: 100%; box-sizing: border-box;
  font-family: "Cascadia Code", Consolas, monospace; font-size: 12px;
  color: var(--terminal-fg, #e6edf3);
  background: var(--terminal-bg, #0d1117);
  border-radius: var(--radius-md, 8px);
  white-space: pre-wrap; word-break: break-all;
  line-height: 1.6;
}

/* ---- Docker 项目参数（基础信息里随类型展开） ---- */
.dk-tip {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 10px 12px;
  margin-bottom: 10px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text-secondary, #6b7280);
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-md, 8px);
}
.dk-tip-ic {
  flex-shrink: 0;
  margin-top: 1px;
  color: #2563eb;
}
.dk-inline {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  width: 100%;
}

/* ---- Git 源码构建（已并入「基础信息」，随项目类型展开） ---- */
.git-tip {
  display: flex; gap: 12px; align-items: flex-start;
  font-size: 12.5px; line-height: 1.6; color: var(--text-secondary, #6b7280);
  padding: 12px 14px;
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-md, 8px);
}
.git-tip-ic { color: #2563eb; flex-shrink: 0; margin-top: 1px; }
.git-tip-title { font-weight: 600; color: var(--text-primary, #1f2430); margin-bottom: 2px; }
.git-tip-sub code {
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 11.5px;
  background: var(--bg-fill-secondary, #eef0f6);
  padding: 1px 5px;
  border-radius: 4px;
}
.git-skip-hint {
  margin-left: 10px; font-size: 12px; color: var(--text-tertiary, #9ca3af);
}

/* Arthas 诊断 */
.arthas-wrap { display: flex; flex-direction: column; gap: 12px; }
.arthas-jar {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px;
  background: var(--bg-fill, #f7f8fa);
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: var(--radius-md, 8px);
}
.arthas-jar-label {
  flex-shrink: 0;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 12px;
  color: var(--text-secondary, #6b7280);
}
.arthas-status-bar { display: flex; align-items: center; gap: 12px; }
.arthas-badge {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--muted);
  color: var(--muted-foreground);
}
.arthas-badge-on {
  background: var(--success);
  color: white;
}
.arthas-pid {
  font-size: 12px;
  color: var(--muted-foreground);
  font-family: 'Courier New', monospace;
}
.arthas-status-actions { margin-left: auto; display: flex; gap: 8px; }
.arthas-terminal {
  background: #1a1a2e;
  color: #00ff88;
  font-family: 'Courier New', monospace;
  font-size: 13px;
  padding: 16px;
  height: 380px;
  overflow-y: auto;
  border-radius: 8px;
}
.arthas-terminal pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-all;
}
.arthas-input-row { display: flex; gap: 8px; }
.arthas-input-row :deep(.el-input) { flex: 1; }
.arthas-quick { display: flex; flex-wrap: wrap; gap: 6px; }
.arthas-quick-cmd {
  padding: 4px 10px;
  font-size: 12px;
  font-family: 'Courier New', monospace;
  background: var(--muted);
  color: var(--muted-foreground);
  border: 1px solid var(--border);
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s;
}
.arthas-quick-cmd:hover {
  background: var(--primary);
  color: white;
  border-color: var(--primary);
}

/* ===== 复制项目到其他服务器 ===== */
.copy-wrap {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 120px;
}
.copy-tip {
  display: flex;
  gap: 8px;
  padding: 9px 12px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: 8px;
}
.copy-tip .re-icon {
  flex: none;
  margin-top: 2px;
  color: var(--brand-500);
}
.copy-empty {
  font-size: 12px;
  color: var(--text-tertiary);
}

/* ===== Swagger / Actuator 入口 ===== */
.ep-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ep-card {
  border: 1px solid var(--border-subtle);
  border-radius: 10px;
  padding: 14px 16px;
  background: var(--bg-container);
  transition: border-color 0.15s, box-shadow 0.15s;
}
.ep-card.is-ok {
  border-color: rgba(47, 191, 113, 0.45);
  box-shadow: 0 0 0 1px rgba(47, 191, 113, 0.12);
}
.ep-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ep-ic {
  color: var(--brand-500);
}
.ep-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}
.ep-port {
  margin-left: auto;
  font-size: 11.5px;
  color: var(--text-tertiary);
  font-variant-numeric: tabular-nums;
}
.ep-body {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ep-link {
  font-size: 12.5px;
  color: var(--brand-600, #4f46e5);
  text-decoration: none;
  word-break: break-all;
}
.ep-link:hover {
  text-decoration: underline;
}
.ep-link-sub {
  font-size: 11.5px;
  color: var(--text-tertiary);
}
.ep-empty {
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-tertiary);
}
.ep-health {
  display: flex;
  align-items: center;
  gap: 10px;
}
.ep-health-k {
  font-size: 12px;
  color: var(--text-secondary);
}
.ep-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 2px;
}
.ep-metric {
  padding: 2px 8px;
  font-size: 11px;
  font-family: "Cascadia Code", Consolas, monospace;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
}
.ep-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

/* ===== 健康检测 ===== */
.hc-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.hc-tip {
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary, #667085);
}
.hc-field {
  display: flex;
  align-items: center;
  gap: 10px;
}
.hc-label {
  flex: none;
  width: 64px;
  font-size: 13px;
  color: var(--text-secondary, #667085);
}
.hc-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.hc-result {
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: 10px;
  padding: 12px 14px;
  background: var(--bg-container, #fff);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hc-result.is-ok {
  border-color: var(--success-300, #6ce9a6);
  background: var(--success-50, #ecfdf3);
}
.hc-result.is-bad {
  border-color: var(--danger-300, #fda29b);
  background: var(--danger-50, #fef3f2);
}
.hc-result-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.hc-code {
  font-size: 13px;
  font-weight: 600;
}
.hc-cost {
  font-size: 12px;
  color: var(--text-secondary, #667085);
}
.hc-result-msg {
  font-size: 13px;
  line-height: 1.6;
}
.hc-result-url,
.hc-result-time {
  font-size: 12px;
  color: var(--text-secondary, #667085);
  word-break: break-all;
}

/* ===== 定时发布 tab ===== */
.sched-pane {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-top: 14px;
  max-width: 720px;
  margin: 0 auto;
}
.sched-card {
  border: 1px solid var(--border-subtle, #eef0f6);
  border-radius: 12px;
  padding: 16px 18px;
  background: var(--bg-container, #fff);
  box-shadow: var(--shadow-sm, 0 1px 2px rgba(16, 24, 40, 0.04));
}
.sched-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.sched-ic {
  flex: none;
  color: var(--brand-500, #6d5dfc);
}
.sched-head-text {
  flex: 1;
  min-width: 0;
}
.sched-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}
.sched-sub {
  margin-top: 2px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-tertiary);
}
.sched-body {
  margin-top: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sched-tip {
  display: flex;
  gap: 6px;
  align-items: flex-start;
  padding: 8px 11px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border-radius: 8px;
}
.sched-tip .re-icon {
  flex: none;
  margin-top: 2px;
  color: var(--text-tertiary);
}
.sched-tip-alone {
  margin-top: 2px;
}
.sched-runtime {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px dashed var(--border-subtle);
  font-size: 12px;
}
.sched-runtime-k {
  color: var(--text-tertiary);
}
.sched-runtime-v {
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
.sched-runtime-status,
.sched-runtime-commit {
  margin-left: auto;
  padding: 1px 8px;
  font-size: 11px;
  font-family: "Cascadia Code", Consolas, monospace;
  color: var(--text-secondary);
  background: var(--bg-fill);
  border-radius: 999px;
}
</style>
