<template>
  <div class="global-sidebar flex flex-col h-full sidebar-transparent-bg overflow-hidden ">
    <!-- 导航菜单 -->
    <div class="sidebar-navigation px-2 py-2 space-y-0.5">
      <div class="sidebar-section-label">工作台</div>
      <!--
        常用菜单（无分组）与模型管理平铺；
        有分组的菜单收进「更多」的 hover 弹层：侧栏总高度有限，13 个分组项平铺
        会把下方的会话/任务列表挤出可视区（实测任务列表被顶掉）。弹层里仍按分组
        显示，清单仍来自 config/sidebarMenu.ts，与「配置中心 → 菜单管理」同源。
      -->
      <template v-for="item in primaryNavItems" :key="item.key">
        <!-- 有 children 的父级菜单：可折叠 -->
        <template v-if="item.children?.length">
          <div @click="handleNavClick(item.key)" role="button" :aria-label="item.label"
            :aria-expanded="expandedImageMgmt"
            class="nav-item flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-all duration-200 ease-in-out"
            :class="currentActiveTab === item.key
              ? 'nav-item-active bg-(--color-sidebar-bg-active) text-(--color-sidebar-text-active)'
              : 'text-(--color-text) hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover)'">
            <component :is="item.icon" class="w-4.5 h-4.5 shrink-0" />
            <span class="text-sm font-medium flex-1 truncate">{{ item.label }}</span>
            <!-- 子项任一未配置 → 父项打「!」徽标（子项内仍有具体说明） -->
            <span v-if="item.children.some((c: any) => c.badge)" class="nav-item-badge" title="部分子功能未配置">!</span>
            <ChevronDown12Regular class="w-3 h-3 shrink-0 transition-transform duration-200"
              :class="expandedImageMgmt ? '' : '-rotate-90'" />
          </div>

          <div v-show="expandedImageMgmt" class="space-y-0.5">
            <div v-for="child in item.children" :key="child.key"
              @click="handleNavClick(child.key)" role="button" :aria-label="child.label"
              :aria-current="currentActiveTab === child.key ? 'page' : undefined"
              class="nav-item flex items-center gap-2 pl-6 pr-2 py-1.5 rounded-lg cursor-pointer transition-all duration-200 ease-in-out"
              :class="currentActiveTab === child.key
                ? 'nav-item-active bg-(--color-sidebar-bg-active) text-(--color-sidebar-text-active)'
                : 'text-(--color-text) hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover)'">
              <component :is="child.icon" class="w-4 h-4 shrink-0 opacity-80" />
              <span class="text-sm font-medium flex-1 truncate">{{ child.label }}</span>
              <span v-if="child.badge" class="nav-item-badge" :title="child.badgeTip">{{ child.badge }}</span>
            </div>
          </div>
        </template>

        <!-- 无 children 的普通菜单项 -->
        <div v-else @click="handleNavClick(item.key)" role="button" :aria-label="item.label" :aria-current="currentActiveTab === item.key ? 'page' : undefined"
          class="nav-item flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-all duration-200 ease-in-out"
          :class="currentActiveTab === item.key
            ? 'nav-item-active bg-(--color-sidebar-bg-active) text-(--color-sidebar-text-active)'
            : 'text-(--color-text) hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover)'">
          <component :is="item.icon" class="w-4.5 h-4.5 shrink-0" />
          <span class="text-sm font-medium flex-1 truncate">{{ item.label }}</span>
          <!-- 仅管理员菜单：数据上 adminOnly 已在 navItems 里过滤，这里再用 v-admin 兜一层角色判断 -->
          <span v-if="item.adminOnly" v-admin class="nav-admin-tag">管理员</span>
          <!-- 模型未配齐徽标：进菜单前就告知「暂时不可用」，以及为什么（hover 看 tip）。
               仍允许点击进入 —— 页面里会写清差哪几项、去哪儿配，比一个点不动的菜单更有用。 -->
          <span v-if="item.badge" class="nav-item-badge" :title="item.badgeTip">{{ item.badge }}</span>
          <span v-if="item.shortcut"
            class="text-[10px] leading-none font-mono text-gray-400 dark:text-gray-500 select-none">
            {{ item.shortcut }}
          </span>
        </div>
      </template>

      <!-- 更多：有分组的菜单（图像 / 音频 / AI 配置 / 用量统计 / 集成）收进 hover 弹层 -->
      <el-popover
        v-if="groupedNav.length"
        :visible="moreOpen"
        placement="right-start"
        trigger="hover"
        :width="248"
        popper-class="nav-more-popper"
      >
        <template #reference>
          <div class="nav-item flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-all duration-200 ease-in-out"
            role="button" aria-label="更多" :aria-expanded="moreOpen"
            @mouseenter="openMore"
            @mouseleave="scheduleMoreClose"
            @click="moreOpen = !moreOpen"
            :class="moreHasActive
              ? 'nav-item-active bg-(--color-sidebar-bg-active) text-(--color-sidebar-text-active)'
              : 'text-(--color-text) hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover)'">
            <MoreHorizontal20Filled class="w-4.5 h-4.5 shrink-0" />
            <span class="text-sm font-medium flex-1 truncate">更多</span>
            <span class="nav-more-gt" aria-hidden="true">&gt;</span>
          </div>
        </template>
        <div class="nav-more" @mouseenter="cancelMoreClose" @mouseleave="scheduleMoreClose">
          <div v-for="group in groupedNav" :key="group.name" class="nav-more-group">
            <div class="nav-more-title">{{ group.name }}</div>
            <div v-for="item in group.items" :key="item.key" class="nav-more-item"
              role="button" :aria-label="item.label"
              :title="item.badge ? item.badgeTip : undefined"
              :class="{ 'is-active': currentActiveTab === item.key, 'is-blocked': !!item.badge }"
              @click="onMoreNavClick(item.key)">
              <component :is="item.icon" class="w-4 h-4 shrink-0 opacity-80" />
              <span class="nav-more-label">{{ item.label }}</span>
              <span v-if="item.adminOnly" v-admin class="nav-admin-tag">管理员</span>
              <span v-if="item.badge" class="nav-item-badge" :title="item.badgeTip">{{ item.badge }}</span>
            </div>
          </div>
        </div>
      </el-popover>
    </div>


    <!-- 会话列表区域 -->
    <div class="flex-1 overflow-hidden py-1">
      <ScrollContainer ref="scrollContainer" class="h-full max-h-full">
        <!-- 按分组展示会话 -->
        <div v-for="group in displayGroups" :key="group.id" class="mb-1"
            @dragover.prevent="dragOverGroupId = group.id"
            @dragleave="dragOverGroupId = null"
            @drop.prevent.stop="onDropSessionToGroup(null, group.id)">
          <!-- 分组标题栏
               「任务列表」（未分组虚拟分组）不参与折叠/右键：没有展开态也没有删除，
               所以这里只对真实分组挂事件，图标也不显示折叠箭头（2026-11-14 口径）。 -->
          <div
            class="group-header flex items-center justify-between pl-1 pr-1 py-1 ml-1 mr-0.5 rounded-md transition-colors duration-200 select-none group text-neutral-600 dark:text-neutral-200"
            :class="{ 'group-drag-over': dragOverGroupId === group.id, 'cursor-pointer': group.id !== UNGROUPED_ID, 'cursor-default': group.id === UNGROUPED_ID }"
            @click="group.id === UNGROUPED_ID ? undefined : toggleGroupExpand(group.id)"
            @contextmenu.prevent="group.id === UNGROUPED_ID ? undefined : openGroupContextMenu($event, group)">
            <div class="flex items-center gap-1.5">
              <span class="relative w-4 h-4 shrink-0 flex items-center justify-center">
                <FolderOpen16Regular class="absolute inset-0 w-4 h-4 text-yellow-600"
                  :class="group.id === UNGROUPED_ID ? '' : 'transition-opacity duration-200 group-hover:opacity-0'" />
                <!-- <svg class="w-3.5 h-3.5 absolute inset-0 transition-opacity duration-200 group-hover:opacity-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M22 19a2 2 0 01-2 2H4a2 2 0 01-2-2V5a2 2 0 012-2h5l2 3h9a2 2 0 012 2z"/>
                </svg> -->
                <ChevronDown12Regular v-if="group.id !== UNGROUPED_ID"
                  class="absolute inset-0 w-4 h-4 transition-all duration-200 opacity-0 group-hover:opacity-100"
                  :class="isGroupExpanded(group.id) ? '' : '-rotate-90'" />
              </span>
              <span class="text-sm font-medium">{{ group.name }}</span>
            </div>
            <div class="flex items-center gap-1">
              <!-- 新建会话 / 新建分组 / 多选 -->
              <DropdownMenu @command="(cmd: string) => handleGroupPlusCommand(cmd, group)">
                <div
                  class="session-action-trigger p-0.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-700">
                  <Add12Regular class="w-2.5 h-2.5 text-gray-500 dark:text-gray-300" />
                </div>
                <template #dropdown>
                  <DropdownMenuItem command="new">
                    <Add12Regular class="w-3.5 h-3.5 mr-2 inline-block" />
                    新建会话
                  </DropdownMenuItem>
                  <DropdownMenuItem command="new-group">
                    <Folder20Regular class="w-3.5 h-3.5 mr-2 inline-block" />
                    新建分组
                  </DropdownMenuItem>
                </template>
              </DropdownMenu>
              <!-- 批量：与「+」并排的独立按钮，一键进入多选（原先藏在 + 的下拉里，多一层点击） -->
              <button type="button" class="session-action-trigger p-0.5 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-700"
                :class="{ 'is-multi-active': multiSelectMode }" title="批量" aria-label="批量"
                @click.stop="toggleMultiSelect">
                <CheckBoxOutlined class="w-2.5 h-2.5 text-gray-500 dark:text-gray-300" />
              </button>
            </div>
          </div>

          <!-- 分组内的会话列表：任务列表（未分组）没有折叠态，始终展开 -->
          <div v-show="group.id === UNGROUPED_ID || isGroupExpanded(group.id)" class="mt-0.5 space-y-0.5">
            <!-- 分组内无会话时显示空状态 -->
            <template v-if="getGroupSessions(group.id).length === 0 && !isLoadingGroup(group.id)">
              <div class="text-center text-gray-500 py-6 text-xs">
                {{ t('ui.sidebar.noTasks') }}
              </div>
            </template>
            <template v-else>
              <div v-for="session in getGroupSessions(group.id)" :key="session.id" class="session-wrap">
              <div
                class="session-item flex items-center gap-1.5 py-1.5 pr-1 pl-2 ml-1 mr-0.5 rounded-md cursor-pointer transition-all duration-200 ease-in-out group"
                :class="{
                  'session-item-active': !multiSelectMode && session.id === currentSessionId,
                  'session-item-inactive': !multiSelectMode && session.id !== currentSessionId,
                  'session-in-check': multiSelectMode,
                  'session-checked': multiSelectMode && isSelected(session),
                  'session-pinned': isPinned(session.id),
                  'session-drag-over': dragOverGroupId === group.id
                }"
                :draggable="!multiSelectMode"
                tabindex="0"
                @click="onSessionClick(session)"
                @keydown.enter.prevent="onSessionClick(session)"
                @mouseenter="openSessionHover(session, $event)"
                @mouseleave="closeSessionHover"
                @contextmenu.prevent="openSessionContextMenu($event, session)"
                @dragstart="onSessionDragStart(session, $event)"
                @dragend="onSessionDragEnd"
                @dragover.prevent
                @drop.prevent.stop="onDropSessionToGroup(session, group.id)">
                <!-- 多选框 -->
                <el-checkbox v-if="multiSelectMode" class="ms-row-check shrink-0"
                  :model-value="isSelected(session)" tabindex="-1">
                  <span></span>
                </el-checkbox>
                <!-- 目标/置顶/状态指示区 -->
                <div v-else class="status-indicator shrink-0 flex items-center gap-0.5">
                  <!-- 如果有会话目标，最前面显示目标图标 -->
                  <el-icon v-if="getSessionGoal(session)" class="goal-icon" size="13">
                    <Target20Regular />
                  </el-icon>
                  <!-- 置顶标记 -->
                  <el-icon v-if="isPinned(session.id)" class="pin-icon" size="12">
                    <Pin20Regular />
                  </el-icon>
                  <el-icon v-if="getSessionWorking(session.id)" class="working-spin" size="12">
                    <Loading />
                  </el-icon>
                  <template v-else>
                    <div v-if="getSessionUnread(session.id) && (session.id !== currentSessionId || windowHidden)"
                      class="w-1 h-1 rounded-full bg-red-500" />
                    <div v-else class="w-1 h-1 rounded-full bg-gray-400 opacity-50" />
                  </template>
                </div>

                <!-- 展开/收起：露出子会话、最近消息、元信息与操作 -->
                <button v-if="!multiSelectMode" type="button" class="session-expand-btn shrink-0"
                  :class="{ 'is-open': isSessionExpanded(session.id) }"
                  :title="isSessionExpanded(session.id) ? '收起' : '展开'"
                  :aria-expanded="isSessionExpanded(session.id)"
                  @click.stop="toggleSessionExpand(session)">
                  <el-icon size="12"><ChevronDown12Regular /></el-icon>
                </button>

                <div class="session-info flex-1 min-w-0 flex items-center">
                  <!-- 草稿圆点：这个会话的输入框里还有没发出去的内容（utils/inputDraft） -->
                  <span v-if="draftSessionIds.has(String(session.id))" class="session-draft-dot"
                    :title="t('chat.sidebar.hasDraft')" aria-hidden="true" />
                  <div class="session-title text-sm font-medium w-full">
                    {{ session.title }}
                  </div>
                </div>
                <!-- ml-auto：把这一栏顶到最右边缘。缺了它时该块紧跟在标题后面，
                     时间既不在最右、hover 出来的工具也无处可站。
                     h-4 而不是 h-full：h-full 是「父容器多高我就多高」，而父容器的高度
                     又由这一栏里最高的子元素决定 —— 形成回环，于是 hover 时换成更高的
                     工具块（24px）会把整行从 32px 撑到 36px，鼠标每划过一行整列都往下跳。
                     把高度钉成与静止态时间行盒等高的 16px，行高就与显示哪个配件无关。 -->
                <div v-if="!multiSelectMode" class="session-actions ml-auto shrink-0 h-4 flex items-center gap-1">
                  <!-- 运行中：右侧显示前端计算的实时耗时（每秒刷新） -->
                  <span v-if="getSessionWorking(session.id)"
                    class="text-xs font-medium text-blue-500 whitespace-nowrap">
                    {{ formatWorkingElapsed(session.id) }}
                  </span>
                  <!-- 最近一次执行耗时（非运行时灰显，当前会话也显示——完成即记录）。
                       hover 时让位给右侧工具：这里必须用 hidden 而不是 opacity-0 ——
                       opacity-0 元素仍占宽度，时间把位置霸着，工具按钮就会被挤出可视区
                       （用户反馈「鼠标经过不显示工具，移出去才显示时间」就是这个原因）。 -->
                  <span v-else-if="formatLastRun(session.id)"
                    class="text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap group-hover:hidden">
                    {{ formatLastRun(session.id) }}
                  </span>
                  <!-- 最后活跃时间（无执行记录时回退），同样 hover 让位 -->
                  <span v-else-if="session.id !== currentSessionId"
                    class="text-xs text-gray-400 dark:text-gray-500 whitespace-nowrap group-hover:hidden">
                    {{ formatLastActive(session.lastActiveAt || session.updatedAt) }}
                  </span>
                  <!-- hover 快捷操作：置顶/取消置顶、归档。
                       用 hidden/group-hover:flex 而不是 opacity-0：opacity-0 仍占宽度，
                       不 hover 时这段空隙会把左侧的时间顶离最右边缘
                       （用户要求「时间固定在最右」，占位式隐藏做不到）。 -->
                  <div class="session-hover-actions hidden group-hover:flex items-center gap-0.5">
                    <el-icon class="session-action-trigger" size="14"
                      :title="isPinned(session.id) ? t('ui.sidebar.unpin') : t('ui.sidebar.pin')"
                      @click.stop="togglePin(session)">
                      <PinOff20Regular v-if="isPinned(session.id)" />
                      <Pin20Regular v-else />
                    </el-icon>
                    <el-icon class="session-action-trigger" size="14"
                      :title="t('ui.sidebar.archive')" @click.stop="handleArchiveSession(session)">
                      <Archive20Regular />
                    </el-icon>
                  </div>
                  <!-- 操作菜单：对所有会话（含当前激活的）都只在 hover 时出现。
                       原先「当前会话常显」是特例，但激活态本身已由高亮背景表达，
                       再常驻一个 … 图标只会白占右侧宽度、把时间顶离最右。
                       用 hidden/group-hover:flex 保证不 hover 时不占位。 -->
                  <div class="hidden group-hover:flex items-center">
                    <DropdownMenu @command="(cmd: string) => handleDropdownSelect(cmd, session)">
                      <div class="session-action-trigger">
                        <el-icon class="w-4 h-4">
                          <MoreHorizontal20Filled />
                        </el-icon>
                      </div>
                      <template #dropdown>
                        <DropdownMenuItem command="ai-rename">
                          <Sparkle16Regular class="w-4 h-4 mr-2 inline-block" />
                          {{ t('ui.sidebar.aiRename') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem command="rename">
                          <Edit16Regular class="w-4 h-4 mr-2 inline-block" />
                          {{ t('ui.sidebar.rename') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem :command="isPinned(session.id) ? 'unpin' : 'pin'">
                          <PinOff20Regular v-if="isPinned(session.id)" class="w-4 h-4 mr-2 inline-block" />
                          <Pin20Regular v-else class="w-4 h-4 mr-2 inline-block" />
                          {{ isPinned(session.id) ? t('ui.sidebar.unpin') : t('ui.sidebar.pin') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem command="move">
                          <Folder20Regular class="w-4 h-4 mr-2 inline-block" />
                          {{ t('ui.sidebar.moveToGroup') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem command="archive">
                          <Archive20Regular class="w-4 h-4 mr-2 inline-block" />
                          {{ t('ui.sidebar.archive') }}
                        </DropdownMenuItem>
                        <DropdownMenuItem command="delete">
                          <Delete20Regular class="w-4 h-4 mr-2 inline-block" />
                          {{ t('ui.sidebar.delete') }}
                        </DropdownMenuItem>
                      </template>
                    </DropdownMenu>
                  </div>
                </div>
              </div>

              <!-- 会话展开详情：子会话 / 智能体、最近消息、元信息、操作 -->
              <div v-if="isSessionExpanded(session.id)" class="session-detail" @click.stop>
                <div v-if="sessionDetailLoading(session.id)" class="session-detail-loading">
                  <el-icon class="animate-spin" size="12"><Loading /></el-icon>
                  <span>加载中…</span>
                </div>
                <template v-else>
                  <!-- 子会话 / 智能体 -->
                  <div class="session-detail-section"
                    v-if="(sessionDetail(session.id)?.agents?.length || 0) + (sessionDetail(session.id)?.subSessions?.length || 0) > 0">
                    <div class="session-detail-label">子会话 / 智能体</div>
                    <div v-for="ag in (sessionDetail(session.id)?.agents || [])" :key="'ag-' + ag.agent_id"
                      class="session-detail-agent">
                      <span class="agent-role" :class="ag.role === 'master' ? 'is-master' : 'is-sub'">
                        {{ ag.role === 'master' ? '主' : '子' }}
                      </span>
                      <span class="agent-name">{{ ag.name || ag.agent_id }}</span>
                      <span class="agent-status" :class="'is-' + (ag.status || 'idle')">{{ ag.status || 'idle' }}</span>
                    </div>
                    <div v-for="sub in (sessionDetail(session.id)?.subSessions || [])" :key="'sub-' + sub.id"
                      class="session-detail-sub" @click="onSessionClick({ id: sub.id, title: sub.title })">
                      <span class="sub-title">{{ sub.title || sub.id }}</span>
                      <span class="sub-time">{{ formatLastActive(sub.updatedAt) }}</span>
                    </div>
                  </div>

                  <!-- 最近消息预览 -->
                  <div class="session-detail-section" v-if="sessionPreview(session)">
                    <div class="session-detail-label">最近消息</div>
                    <div class="session-detail-msg">{{ sessionPreview(session) }}</div>
                  </div>

                  <!-- 元信息 -->
                  <div class="session-detail-section">
                    <div class="session-detail-label">会话信息</div>
                    <div class="session-detail-meta">
                      <span>模型：{{ session.model || session.modelId || '默认' }}</span>
                      <span v-if="session.messageCount != null">消息：{{ session.messageCount }}</span>
                      <span v-if="session.lastActiveAt || session.updatedAt">
                        活跃：{{ formatLastActive(session.lastActiveAt || session.updatedAt) }}
                      </span>
                    </div>
                  </div>

                  <!-- 操作 -->
                  <div class="session-detail-actions">
                    <button type="button" class="detail-action" @click="handleDropdownSelect('rename', session)">重命名</button>
                    <button type="button" class="detail-action" @click="handleDropdownSelect('move', session)">移动</button>
                    <button type="button" class="detail-action" @click="handleDropdownSelect('archive', session)">归档</button>
                    <button type="button" class="detail-action is-danger" @click="handleDropdownSelect('delete', session)">删除</button>
                  </div>
                </template>
              </div>
              </div>

              <!-- 分组内加载更多 -->
              <div v-if="groupHasMoreSessions(group.id) || sessionGroupStore.loadingMoreGroupId === group.id"
                class="py-1 px-9 text-left">
                <div v-if="sessionGroupStore.loadingMoreGroupId === group.id"
                  class="flex items-center justify-center gap-2 text-xs text-gray-500">
                  <el-icon class="animate-spin" size="14">
                    <Loading />
                  </el-icon>
                  <span>{{ t('ui.sidebar.loadingMore') }}</span>
                </div>
                <div v-else class="text-xs text-gray-400 cursor-pointer hover:text-blue-500 transition-colors"
                  @click="loadMoreForGroup(group.id)">
                  {{ t('ui.sidebar.loadMore') }}
                </div>
              </div>
            </template>
          </div>
        </div>
      </ScrollContainer>
    </div>

    <!-- 多选操作栏 -->
    <div v-if="multiSelectMode" class="ms-bar">
      <el-checkbox :model-value="allSelected" :indeterminate="someSelected" @change="toggleAll">
        全选
      </el-checkbox>
      <span class="ms-count">已选 {{ selectedSessionIds.length }} 项</span>
      <div class="ms-spacer"></div>
      <ReButton size="small" round @click="exitMultiSelect">取消</ReButton>
      <ReButton size="small" type="danger" round :disabled="selectedSessionIds.length === 0"
        @click="handleBatchDelete">
        删除<template v-if="selectedSessionIds.length"> ({{ selectedSessionIds.length }})</template>
      </ReButton>
    </div>

    <!-- 底部：头像 + 设置 -->
    <div class="px-3 py-1.5 flex items-center justify-between gap-2">
      <!-- 用户头像+名字 下拉 -->
      <ReDropdown trigger="hover" placement="top-start" @command="handleUserMenuCommand"
        popper-class="user-menu-dropdown" style="flex: 1 1 0%; min-width: 0;">
        <div
          class="flex items-center gap-2 p-1.5 rounded-lg cursor-pointer min-w-0 w-full hover:bg-(--color-sidebar-bg-hover) transition-all duration-200">
          <Avatar class="w-7 h-7 shrink-0" type="user" :round="true" :src="authStore.user?.avatarUrl"
            :name="authStore.user?.nickname || authStore.user?.username" />
          <span class="text-sm font-medium text-(--color-text) truncate min-w-0">
            {{ authStore.user?.nickname || authStore.user?.username || t('ui.sidebar.defaultUserName') }}
          </span>
        </div>
        <template #dropdown>
          <ReDropdownMenu>
            <ReDropdownItem command="profile">
              <PersonOutlined class="w-4 h-4 mr-2" />
              {{ t('ui.sidebar.profile') }}
            </ReDropdownItem>
            <!-- 颜色主题：内联三态切换 -->
            <div class="px-5 py-2 flex items-center gap-2">
              <span class="text-sm text-gray-500 dark:text-gray-400 mr-1">{{ t('ui.sidebar.colorTheme') }}</span>
              <div class="flex items-center gap-0.5 p-0.5 rounded-md bg-gray-100 dark:bg-gray-900">
                <button v-for="option in themeOptions" :key="option.value" @click="setTheme(option.value)"
                  class="px-2 py-1 rounded text-xs font-medium transition-all duration-200 flex items-center gap-1"
                  :class="themeMode === option.value
                    ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-[#c0c1c5]'">
                  <component :is="option.icon" class="w-3.5 h-3.5" />
                  {{ option.label }}
                </button>
              </div>
            </div>
            <ReDropdownItem command="settings">
              <Settings16Filled class="w-4 h-4 mr-2" />
              {{ t('ui.sidebar.settingsCenter') }}
            </ReDropdownItem>
            <ReDropdownItem command="logout" divided>
              <LogOutOutlined class="w-4 h-4 mr-2" />
              {{ t('ui.sidebar.logout') }}
            </ReDropdownItem>
          </ReDropdownMenu>
        </template>
      </ReDropdown>

      <!-- 设置 -->
      <LTooltip :content="t('ui.sidebar.settings')" placement="bottom">
        <!-- 只留图标：底部这一条与头像并排，加文字会把头像那一栏挤窄；
             入口语义由 tooltip + aria-label 表达（悬停即可见，不比常驻文字差）。
             内边距由 px-2.5 收到 p-2，保持与头像行等高、视觉居中。 -->
        <div role="button" :aria-label="t('ui.sidebar.settings')" @click="handleNavClick('setting')"
          class="flex items-center justify-center p-2 rounded-lg cursor-pointer transition-all duration-200 shrink-0"
          :class="currentActiveTab === 'setting'
            ? 'bg-(--color-sidebar-bg-active) text-(--color-sidebar-text-active)'
            : 'text-(--color-text-gray) hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover)'">
          <component :is="Settings16Filled" class="w-4 h-4 shrink-0" />
        </div>
      </LTooltip>
    </div>
  </div>

  <!-- 删除会话确认对话框 -->
  <ReDialog v-model="deleteDialogVisible" :title="t('ui.sidebar.deleteSessionTitle')" width="500px" :close-on-click-modal="false">
    <div class="space-y-4">
      <p class="text-gray-700 dark:text-gray-300">
        {{ t('ui.sidebar.deleteSessionConfirm', { title: deleteSessionData?.title }) }}
      </p>
      <div class="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg p-3">
        <p class="text-sm text-red-600 dark:text-red-400">
          {{ t('ui.sidebar.deleteWarning') }}
        </p>
      </div>
      <el-checkbox v-model="deleteWorkspaceChecked" class="w-full">
        <div class="flex flex-col gap-1" style="white-space: normal; word-wrap: break-word; overflow-wrap: break-word;">
          <span class="font-medium">{{ t('ui.sidebar.deleteWorkspace') }}</span>
          <span class="text-xs text-gray-500 dark:text-gray-400" style="line-height: 1.5;">
            {{ t('ui.sidebar.deleteWorkspaceDesc') }}
          </span>
        </div>
      </el-checkbox>
    </div>
    <template #footer>
      <div class="flex justify-end gap-2">
        <ReButton @click="deleteDialogVisible = false">{{ t('common.cancel') }}</ReButton>
        <ReButton type="danger" @click="confirmDeleteSession">{{ t('ui.sidebar.confirmDelete') }}</ReButton>
      </div>
    </template>
  </ReDialog>

  <!-- 移动会话到分组弹窗 -->
  <ReDialog v-model="moveGroupDialogVisible" :title="t('ui.sidebar.selectGroup')" width="360px" :close-on-click-modal="false">
    <div class="space-y-1 py-2">
      <div v-for="(g) in moveGroupOptions" :key="g.value"
        class="flex items-center gap-2 px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-200 text-sm"
        :class="moveSelectedGroupId === g.value ? 'bg-(--color-sidebar-bg-active) text-(--color-sidebar-text-active)' : 'text-(--color-text-gray) hover:bg-(--color-sidebar-bg-hover) hover:text-(--color-sidebar-text-hover)'"
        @click="moveSelectedGroupId = g.value">
        <el-icon class="w-4 h-4">
          <Folder20Regular />
        </el-icon>
        <span>{{ g.label }}</span>
      </div>
    </div>
    <template #footer>
      <div class="flex justify-end gap-2">
        <ReButton @click="moveGroupDialogVisible = false">{{ t('common.cancel') }}</ReButton>
        <ReButton type="primary" @click="confirmMoveSession">{{ t('common.ok') }}</ReButton>
      </div>
    </template>
  </ReDialog>

  <!-- 分组右键菜单 -->
  <ContextMenu :visible="groupContextMenu.visible" :x="groupContextMenu.x" :y="groupContextMenu.y"
    :items="groupContextMenuItems" @close="closeGroupContextMenu" />

  <!-- 会话右键菜单（与更多菜单保持一致） -->
  <ContextMenu :visible="sessionContextMenu.visible" :x="sessionContextMenu.x" :y="sessionContextMenu.y"
    :items="sessionContextMenuItems" @close="closeSessionContextMenu" />

  <!-- 会话悬停卡：上下文构成 treemap + 用量信息（用户口径 2026-11-14） -->
  <SessionHoverCard :visible="hoverVisible" :anchor-el="hoverAnchor" :session="hoverSession"
    @card-enter="keepSessionHover" @card-leave="closeSessionHover" />
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, markRaw } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { useSessionStore } from '../stores/session'
import { useSessionGroupStore } from '../stores/sessionGroup'
import { useModelConfigStore } from '../stores/modelConfig'
import { UNGROUPED_ID } from '../stores/session'
import { listDraftSessionIds, DRAFT_CHANGED_EVENT } from '../utils/inputDraft'
import { useTheme, type ThemeMode } from '../composables/useTheme'
import { usePopup } from '../composables/usePopup'
import { createSidebarMenuItems, readMenuSettings, menuDisplayVersion } from '../config/sidebarMenu'
import type { SidebarMenuItem } from '../config/sidebarMenu'
import { Avatar, ScrollContainer } from './ui'
import DropdownMenu from './ui/DropdownMenu.vue'
import DropdownMenuItem from './ui/DropdownMenuItem.vue'
import ContextMenu, { type ContextMenuItem } from './ui/ContextMenu.vue'
import SessionHoverCard from './chat/SessionHoverCard.vue'
import LTooltip from './ui/LTooltip.vue'
import ReDialog from '@repo/ui/re-dialog';
// 登出时收掉残留的加载遮罩（closeAll）
import { closeAll } from '@repo/ui/re-loader';
import { apiService } from '@/services/ApiService'
import { sessionAgentApi } from '@/services/javaApi'
import { isAdmin } from '@repo/core'
import type { SessionGroup } from '@/types/session'
import { ElMessageBox } from 'element-plus'

import {
  PersonOutlined,
  LogOutOutlined,
  CheckBoxOutlined,
} from '@vicons/material'

import {
  BookSearch20Regular,
  BrainCircuit20Regular,
  ContactCard20Regular,
  AddSquare20Regular,
  Add12Regular,
  ClockAlarm20Regular,
  Apps20Regular,
  Cloud20Regular,
  Edit16Regular,
  Delete20Regular,
  Folder20Regular,
  FolderOpen16Regular,
  Archive20Regular,
  ChevronDown12Regular,
  WeatherSunny20Regular,
  WeatherMoon20Filled,
  Desktop16Regular,
  Settings16Filled,
  DataBarVertical20Regular,
  PlugConnected20Regular,
  Image20Regular,
  Person20Regular,
  ImageSearch20Regular,
  DocumentText20Regular,
  ChatMultiple24Regular,
  DesktopSpeaker24Regular,
  Headphones24Regular,
  Sparkle16Regular,
  Pin20Regular,
  PinOff20Regular,
  Target20Regular,
  ArrowUp16Regular,
  ArrowDown16Regular,
} from '@vicons/fluent'
import { MoreHorizontal20Filled, Settings20Regular, Grid16Regular } from '@vicons/fluent'
import { Loading } from '@element-plus/icons-vue'
import { ReDropdown, ReDropdownMenu, ReDropdownItem } from '@repo/ui/re-kit'
import ReButton from '@repo/ui/re-button'


const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined

const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()
const sessionStore = useSessionStore()
const sessionGroupStore = useSessionGroupStore()

// 有未发送草稿的会话集合：行首画一个小圆点，提示「这里还有没发完的话」。
// 数据来自输入草稿库（IndexedDB，见 utils/inputDraft）；草稿保存/清除/过期时
// 通过 window 事件通知这里刷新；会话列表变化（分页加载/新建/删除）也重算，
// 否则新加载进来的会话行不知道自己有没有草稿。
const draftSessionIds = ref<Set<string>>(new Set())
const refreshDraftDots = async (): Promise<void> => {
  try {
    draftSessionIds.value = await listDraftSessionIds(authStore.user?.username)
  } catch {
    /* 存储不可用（隐私模式等）时静默：圆点只是提示，不影响列表本身 */
  }
}
const onDraftChanged = (): void => {
  void refreshDraftDots()
}
onMounted(() => {
  void refreshDraftDots()
  window.addEventListener(DRAFT_CHANGED_EVENT, onDraftChanged)
})
onUnmounted(() => {
  window.removeEventListener(DRAFT_CHANGED_EVENT, onDraftChanged)
})
watch(() => [...sessionStore.sessionsMap.keys()].map(String).join('|'), () => {
  void refreshDraftDots()
})
const { themeMode, setTheme } = useTheme()

const { t } = useI18n()

const themeOptions = computed(() => [
  { label: t('ui.sidebar.themeLight'), value: 'light' as ThemeMode, icon: markRaw(WeatherSunny20Regular) },
  { label: t('ui.sidebar.themeDark'), value: 'dark' as ThemeMode, icon: markRaw(WeatherMoon20Filled) },
  { label: t('ui.sidebar.themeSystem'), value: 'system' as ThemeMode, icon: markRaw(Desktop16Regular) },
])
const { toast, prompt, confirm } = usePopup()

// 删除会话确认对话框状态
const deleteDialogVisible = ref(false)
const deleteSessionData = ref<any>(null)
const deleteWorkspaceChecked = ref(false)

// 移动会话到分组弹窗状态
const moveGroupDialogVisible = ref(false)
const moveGroupOptions = ref<{ label: string; value: string }[]>([])
const moveSelectedGroupId = ref('')
const moveTargetSession = ref<any>(null)

// ===== 多选（批量删除）模式 =====
const multiSelectMode = ref(false)
const selectedSessionIds = ref<string[]>([])

const isSelected = (session: any) => selectedSessionIds.value.includes(session.id)

const onSessionClick = (session: any) => {
  if (multiSelectMode.value) {
    toggleSelect(session)
    return
  }
  selectSession(session)
}

// ===== 会话悬停卡（上下文 treemap + 用量） =====
// 悬停 350ms 才出，移开 240ms 后收；鼠标进入卡片本身要取消收起，
// 否则用户想看清 token 数字时卡片先消失了。
// 卡片弹在行的右侧（placement="right"）：上下弹会盖住相邻会话行，看不到列表。
const hoverSession = ref<any>(null)
const hoverAnchor = ref<HTMLElement | null>(null)
const hoverVisible = ref(false)
let hoverShowTimer: ReturnType<typeof setTimeout> | null = null
let hoverHideTimer: ReturnType<typeof setTimeout> | null = null

function openSessionHover(session: any, event: MouseEvent): void {
  // 多选态与拖动中不弹：会挡住勾选/拖放落点
  if (multiSelectMode.value) return
  if (hoverShowTimer) clearTimeout(hoverShowTimer)
  if (hoverHideTimer) clearTimeout(hoverHideTimer)
  const anchor = event.currentTarget as HTMLElement
  hoverShowTimer = setTimeout(() => {
    hoverSession.value = session
    hoverAnchor.value = anchor
    hoverVisible.value = true
  }, 350)
}

function keepSessionHover(): void {
  if (hoverHideTimer) clearTimeout(hoverHideTimer)
}

function closeSessionHover(): void {
  if (hoverShowTimer) clearTimeout(hoverShowTimer)
  hoverHideTimer = setTimeout(() => {
    hoverVisible.value = false
  }, 240)
}
const toggleSelect = (session: any) => {
  const cur = selectedSessionIds.value
  selectedSessionIds.value = cur.includes(session.id)
    ? cur.filter((id) => id !== session.id)
    : [...cur, session.id]
}
const enterMultiSelect = () => {
  selectedSessionIds.value = []
  multiSelectMode.value = true
}
const exitMultiSelect = () => {
  multiSelectMode.value = false
  selectedSessionIds.value = []
}
const handleGroupPlusCommand = (cmd: string, group: any) => {
  if (cmd === 'new') openNewSession(group.id)
  if (cmd === 'new-group') createNewGroup()
}
// 批量按钮：多选态下再次点击即退出，避免只能靠底部「取消」退出
const toggleMultiSelect = () => {
  if (multiSelectMode.value) exitMultiSelect()
  else enterMultiSelect()
}

// 当前已加载（可见）的全部会话，用于全选
const allVisibleSessions = computed(() => {
  const out: any[] = []
  for (const g of displayGroups.value) {
    for (const s of getGroupSessions(g.id)) out.push(s)
  }
  return out
})
const allSelected = computed(
  () =>
    allVisibleSessions.value.length > 0 &&
    allVisibleSessions.value.every((s) => selectedSessionIds.value.includes(s.id)),
)
const someSelected = computed(
  () => selectedSessionIds.value.length > 0 && !allSelected.value,
)
const toggleAll = () => {
  selectedSessionIds.value = allSelected.value
    ? []
    : allVisibleSessions.value.map((s) => s.id)
}

// 批量删除选中会话
const handleBatchDelete = async () => {
  const ids = [...selectedSessionIds.value]
  if (ids.length === 0) return
  const ok = await confirm(
    '批量删除会话',
    `确定删除选中的 ${ids.length} 个会话吗？会话内所有消息将一并删除，且不可恢复。`,
    { type: 'error', confirmText: '删除' },
  )
  if (!ok) return
  try {
    const res = await apiService.batchDeleteSessions(ids)
    const deleted = new Set(ids)
    if (currentSessionId.value && deleted.has(currentSessionId.value)) {
      router.replace({ name: 'Chat', params: { sessionId: 'new-session' } })
    }
    ids.forEach((id) => {
      sessionStore.removeSession(id)
      sessionStore.clearSidebarState(id)
    })
    toast.success(`已删除 ${res?.deletedCount ?? ids.length} 个会话`)
    selectedSessionIds.value = []
  } catch (error) {
    console.error('批量删除失败:', error)
    toast.error('批量删除失败，请稍后重试')
  }
}

// 是否正在初始化加载
const isInitializing = ref(false)

// 分组右键菜单状态
const groupContextMenu = ref({
  visible: false,
  x: 0,
  y: 0,
  group: null as SessionGroup | null,
})

// 分组右键菜单项
const groupContextMenuItems = computed<ContextMenuItem[]>(() => {
  const group = groupContextMenu.value.group
  const groups = sessionGroupStore.sortedGroups
  const index = groups.findIndex((g) => g.id === group?.id)
  if (!group) return []
  return [
    ...(index > 0 ? [{
      label: t('ui.sidebar.moveGroupUp'),
      icon: markRaw(ArrowUp16Regular),
      onClick: () => handleMoveGroup(group, -1),
    }] : []),
    ...(index >= 0 && index < groups.length - 1 ? [{
      label: t('ui.sidebar.moveGroupDown'),
      icon: markRaw(ArrowDown16Regular),
      onClick: () => handleMoveGroup(group, 1),
    }] : []),
    {
      divider: true,
      label: t('ui.sidebar.rename'),
      icon: markRaw(Edit16Regular),
      onClick: () => handleRenameGroup(group),
    },
    {
      label: t('ui.sidebar.delete'),
      icon: markRaw(Delete20Regular),
      onClick: () => handleDeleteGroup(group),
    },
  ]
})

// 打开分组右键菜单（「任务列表」不挂这个事件，见模板）
const openGroupContextMenu = (event: MouseEvent, group: SessionGroup) => {
  groupContextMenu.value = {
    visible: true,
    x: event.clientX,
    y: event.clientY,
    group,
  }
}

// 关闭分组右键菜单
const closeGroupContextMenu = () => {
  groupContextMenu.value.visible = false
  groupContextMenu.value.group = null
}

// ==================== 会话右键菜单（与更多菜单保持一致） ====================
const sessionContextMenu = ref({
  visible: false,
  x: 0,
  y: 0,
  session: null as any,
})

const sessionContextMenuItems = computed<ContextMenuItem[]>(() => {
  const session = sessionContextMenu.value.session
  if (!session) return []
  const pinned = isPinned(session.id)
  return [
    {
      label: t('ui.sidebar.aiRename'),
      icon: markRaw(Sparkle16Regular),
      onClick: () => handleAIRenameSession(session),
    },
    {
      label: t('ui.sidebar.rename'),
      icon: markRaw(Edit16Regular),
      onClick: () => handleRenameSession(session),
    },
    {
      label: pinned ? t('ui.sidebar.unpin') : t('ui.sidebar.pin'),
      icon: markRaw(pinned ? PinOff20Regular : Pin20Regular),
      onClick: () => togglePin(session),
    },
    {
      label: t('ui.sidebar.moveToGroup'),
      icon: markRaw(Folder20Regular),
      onClick: () => handleMoveSession(session),
    },
    {
      divider: true,
      label: t('ui.sidebar.archive'),
      icon: markRaw(Archive20Regular),
      onClick: () => handleArchiveSession(session),
    },
    {
      label: t('ui.sidebar.delete'),
      icon: markRaw(Delete20Regular),
      onClick: () => handleDeleteSession(session),
    },
  ]
})

const openSessionContextMenu = (event: MouseEvent, session: any) => {
  sessionContextMenu.value = {
    visible: true,
    x: event.clientX,
    y: event.clientY,
    session,
  }
}

const closeSessionContextMenu = () => {
  sessionContextMenu.value.visible = false
  sessionContextMenu.value.session = null
}

// ==================== 置顶（localStorage 持久化） ====================
const PIN_KEY = 'ai-sidebar.pinned-session-ids'
const pinnedSessionIds = ref<Set<string>>(new Set())

const loadPinnedSessions = (): void => {
  try {
    const raw = localStorage.getItem(PIN_KEY)
    if (!raw) return
    pinnedSessionIds.value = new Set(JSON.parse(raw) as string[])
  } catch { /* ignore */ }
}

const savePinnedSessions = (): void => {
  try {
    localStorage.setItem(PIN_KEY, JSON.stringify([...pinnedSessionIds.value]))
  } catch { /* ignore */ }
}

const isPinned = (sessionId: string): boolean => pinnedSessionIds.value.has(String(sessionId))

const togglePin = async (session: any) => {
  const id = String(session.id)
  const next = new Set(pinnedSessionIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  pinnedSessionIds.value = next
  savePinnedSessions()
}

const getSessionGoal = (session: any): string => {
  return session?.goal
    || session?.target
    || session?.objective
    || session?.settings?.goal
    || session?.settings?.objective
    || session?.settings?.target
    || ''
}

// ==================== 会话拖拽到分组 ====================
const dragSessionId = ref<string | null>(null)
const dragOverGroupId = ref<string | null>(null)

const onSessionDragStart = (session: any, event: DragEvent) => {
  if (multiSelectMode.value) return
  dragSessionId.value = String(session.id)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(session.id))
  }
}

const onSessionDragEnd = () => {
  dragSessionId.value = null
  dragOverGroupId.value = null
}

const onDropSessionToGroup = (draggedSession: any, targetGroupId: string) => {
  const session = draggedSession
    || (dragSessionId.value ? sessionStore.getSession(dragSessionId.value) : null)
  if (!session) return
  const normalizedTarget = targetGroupId === UNGROUPED_ID ? null : targetGroupId
  if ((session.groupId || null) === normalizedTarget) {
    dragSessionId.value = null
    dragOverGroupId.value = null
    return
  }
  applyMoveSession(session, normalizedTarget)
  dragSessionId.value = null
  dragOverGroupId.value = null
}

const applyMoveSession = async (session: any, groupId: string | null) => {
  try {
    await apiService.updateSession(session.id, { groupId })
    sessionStore.moveSession(session.id, groupId)
    toast.success(t('ui.sidebar.moved'))
  } catch (error) {
    console.error('移动会话失败:', error)
    toast.error(t('ui.sidebar.moveFailed'))
  }
}

// ==================== 分组移动 ====================
const handleMoveGroup = async (group: any, direction: -1 | 1) => {
  const groups = sessionGroupStore.sortedGroups
  const index = groups.findIndex((g) => g.id === group.id)
  const targetIndex = index + direction
  if (index < 0 || targetIndex < 0 || targetIndex >= groups.length) return
  const ordered = groups.map((g) => g.id)
  ;[ordered[index], ordered[targetIndex]] = [ordered[targetIndex], ordered[index]]
  const ok = await sessionGroupStore.reorderGroups(ordered)
  if (ok) toast.success(t('ui.sidebar.moved'))
}

// 打开新建会话面板，指定分组
const openNewSession = (groupId: string) => {
  // 已在新会话页面时只更新 query 参数，不重新导航
  if (currentActiveTab.value === 'chat') {
    if (groupId === UNGROUPED_ID) {
      router.replace({ name: 'Chat', params: { sessionId: 'new-session' } })
    } else {
      router.replace({ name: 'Chat', params: { sessionId: 'new-session' }, query: { groupId } })
    }
    return
  }
  if (groupId === UNGROUPED_ID) {
    router.replace({ name: 'Chat', params: { sessionId: 'new-session' } })
  } else {
    router.replace({ name: 'Chat', params: { sessionId: 'new-session' }, query: { groupId } })
  }
}

// 导航项配置（根据用户设置过滤）
//
// 菜单清单统一来自 config/sidebarMenu.ts —— 「配置中心 → 菜单管理」用同一份数据
// 渲染开关，避免侧栏加了新菜单、开关页却漏掉它（或反之）。
const navItems = computed<SidebarMenuItem[]>(() => {
  // 依赖版本号：菜单管理里改完开关，侧栏立即刷新，不用整页重载
  const version = menuDisplayVersion.value
  const menuSettings = readMenuSettings()
  const allItems = createSidebarMenuItems({ t, isElectron, modelConfig })
  void version
  // 手写循环而不是 filter().map().filter(Boolean)：后者把返回类型带成
  // `(SidebarMenuItem | null)[]`，模板里每个 `item.xxx` 都要额外判空。
  // 这里一次性收成「确定没有 null」的数组，模板与类型两头都干净。
  const visible: SidebarMenuItem[] = []
  for (const item of allItems) {
    if (!item.alwaysShow) {
      if (item.adminOnly && !isAdmin()) continue
      if (item.showKey && menuSettings[item.showKey] === false) continue
    }
    // 子项也要过同一道管理员闸。顶层只看得到 item.adminOnly，管不到 children：
    // 子项背后的接口可能本身就是 @Permission("admin")（如 OCR 的 recognize /
    // annotate / models 三个都是），不拦下来就会变成「菜单点得进去、进去每个请求
    // 都 403」，比一开始就不显示更难排查。
    if (!item.children?.length) {
      visible.push(item)
      continue
    }
    // 子项同样受「菜单管理」的显示开关控制（各有自己的 showKey）
    const children = item.children.filter((c: any) => {
      if (c.adminOnly && !isAdmin()) return false
      if (!c.showKey) return true
      return menuSettings[c.showKey] !== false
    })
    if (children.length) visible.push({ ...item, children })
  }
  return visible
})

// 当前激活的 tab（根据路由）
const currentActiveTab = computed(() => {
  const routeName = route.name as string
  if (routeName === 'Chat') {
    // 仅在新建会话时高亮"新建任务"，查看已有会话时不高亮
    const sessionId = route.params.sessionId
    const sessionIdStr = Array.isArray(sessionId) ? sessionId[0] : sessionId
    return sessionIdStr === 'new-session' ? 'chat' : ''
  }
  if (routeName === 'Characters') return 'characters'
  if (routeName === 'Tavern') return 'tavern'
  if (routeName === 'WorldSim') return 'world-sim'
  if (routeName === 'SystemSettings') {
    // 提供商 / 默认模型已从侧栏移除（仍可从「设置」页进入），
    // 因此这里统一回落到 'setting'，不再为已删除的菜单项保留高亮分支。
    return 'setting'
  }
  if (routeName === 'KnowledgeBase') return 'knowledge-base'
  if (routeName === 'Plugins') return 'plugins'
  // 图像类已扁平化（不再有 image-management 二级父项），高亮直接落在各自菜单项上
  if (routeName === 'ImageGenerate') return 'image-generate'
  if (routeName === 'FaceSearch') return 'face-search'
  if (routeName === 'FaceReid') return 'face-reid'
  if (routeName === 'ImageSearch') return 'image-search'
  // 图像库：底库管理页（台账/画布/特征空间），与「以图搜图」是两个入口
  if (routeName === 'ImageLibrary') return 'image-library'
  // 底库分组（2026-11-16）：人脸库 / 人脸重识别库 从设置中心提到主页侧栏
  if (routeName === 'FaceLibrary') return 'face-library'
  if (routeName === 'ReidLibrary') return 'reid-library'
  if (routeName === 'ImageColorize') return 'image-colorize'
  if (routeName === 'Ocr') return 'ocr'
  if (routeName === 'AudioRecognition') return 'audio-recognition'
  if (routeName === 'TextToSpeech') return 'text-to-speech'
  if (routeName === 'Models') return 'models'
  if (routeName === 'ModelPricing') return 'model-pricing'
  if (routeName === 'RouterTopology') return 'route'
  if (routeName === 'Services') return 'services'
  if (routeName === 'Usage' || routeName === 'UsageSyncLogs') return 'usage'
  if (routeName === 'Connectors') return 'connectors'
  return ''
})

// 常用入口直接平铺；模型管理虽然属于 AI 配置分组，但作为高频工作台入口单独置顶。
const primaryNavItems = computed(() => {
  const items = navItems.value.filter((item) => !item.section || item.key === 'models')
  const modelIndex = items.findIndex((item) => item.key === 'models')
  if (modelIndex > 1) items.splice(1, 0, items.splice(modelIndex, 1)[0])
  return items
})

// 有分组的菜单按 section 聚合到「更多」；模型管理同时保留侧栏快捷入口。
const groupedNav = computed(() => {
  const order: string[] = []
  const bucket = new Map<string, SidebarMenuItem[]>()
  for (const item of navItems.value) {
    if (!item.section) continue
    let list = bucket.get(item.section)
    if (!list) {
      list = []
      bucket.set(item.section, list)
      order.push(item.section)
    }
    list.push(item)
  }
  return order.map((name) => ({ name, items: bucket.get(name)! }))
})

// 当前页面是否落在「更多」弹层里：是则给「更多」本身一个选中态，用户知道自己在哪
const moreHasActive = computed(() =>
  groupedNav.value.some((group) => group.items.some((item) => item.key === currentActiveTab.value)),
)

// 「更多」弹层开关：点条目后主动收起，避免鼠标还停在弹层上时它不消失
const moreOpen = ref(false)

/** 关闭宽限定时器：参考元素与弹层之间有一小段空隙，立刻关会闪 */
let moreCloseTimer: ReturnType<typeof setTimeout> | null = null

/** 取消待执行的关闭 */
function cancelMoreClose() {
  if (moreCloseTimer) {
    clearTimeout(moreCloseTimer)
    moreCloseTimer = null
  }
}

/** 打开「更多」弹层 */
function openMore() {
  cancelMoreClose()
  moreOpen.value = true
}

/** 延时关闭「更多」弹层（给鼠标穿过空隙的时间） */
function scheduleMoreClose() {
  cancelMoreClose()
  moreCloseTimer = setTimeout(() => { moreOpen.value = false }, 180)
}

// 切页/卸载时清掉定时器，避免组件销毁后再改 ref
onUnmounted(cancelMoreClose)

/**
 * 点击「更多」里的菜单：先收起弹层，再走统一导航（含模型门禁与跳转）。
 *
 * @param key 菜单 key
 */
function onMoreNavClick(key: string) {
  cancelMoreClose()
  moreOpen.value = false
  handleNavClick(key)
}

// 当前会话 ID：以 store 的 activeSessionId（真实 ID）为准。
// 路由参数现在是 md5 哈希（用户口径 2026-11-13，不暴露明文 ID），不能直接当会话 ID 用。
const currentSessionId = computed(() => sessionStore.activeSessionId)

// 图像分组（含子项时的父级）折叠状态。
//
// 默认必须是 true（展开）：此前默认 false，一旦「图像生成 / 人脸识别 / 以图搜图 /
// 图像上色」被收进可折叠父项后整组不可见，侧栏只剩一个父项，用户直接反馈
// 「图像菜单没了」。默认展开可保证任何子项都不会一进来就藏起来。
const expandedImageMgmt = ref(true)

// 窗口隐藏状态（用于侧边栏未读徽标显示逻辑，SSE 事件由 useSessionEvents composable 统一管理）
const windowHidden = ref(false)

/**
 * 模型配置门禁（人脸识别 / 以图搜图「模型是否真的配过」）。
 *
 * <p>侧栏是这两个菜单的常驻入口，在这里统一加载一次合并视图，
 * 菜单上按门禁结果打「未配置」徽标 —— 用户点进去之前就知道不可用，
 * 而不是上传一张图之后才在后端报「模型未注册」。设置中心保存后调
 * {@link useModelConfigStore.refresh} 会让徽标即时消失。</p>
 */
const modelConfig = useModelConfigStore()
void modelConfig.load()

onMounted(() => {
  document.addEventListener('visibilitychange', () => {
    windowHidden.value = document.hidden
  })
})


/**
 * 判断指定分组是否正在加载
 */
const isLoadingGroup = (groupId: string) => {
  return sessionGroupStore.loadingMoreGroupId === groupId || isInitializing.value
}

// 展示的分组列表（包含虚拟的未分组）
const displayGroups = computed(() => {
  const groups = [...sessionGroupStore.sortedGroups]
  // 始终在最后添加未分组
  groups.push({
    id: UNGROUPED_ID,
    name: t('ui.sidebar.taskList'),
    userId: '',
    sortOrder: groups.length,
    createdAt: '',
    updatedAt: ''
  })
  return groups
})

// 获取分组内的会话（从 sessionStore 统一数据源获取；置顶会话优先）
const getGroupSessions = (groupId: string): any[] => {
  const groupIdParam = groupId === UNGROUPED_ID ? null : groupId
  return sessionStore.getSessionsByGroup(groupIdParam).sort((a, b) => {
    const aPinned = isPinned(a.id) ? 1 : 0
    const bPinned = isPinned(b.id) ? 1 : 0
    if (aPinned !== bPinned) return bPinned - aPinned
    const timeA = new Date(a.lastActiveAt || a.updatedAt || 0).getTime()
    const timeB = new Date(b.lastActiveAt || b.updatedAt || 0).getTime()
    return timeB - timeA
  })
}

// 获取分组会话数量（从 sessionStore 统一数据源获取）
const getGroupSessionCount = (groupId: string): number => {
  const groupIdParam = groupId === UNGROUPED_ID ? null : groupId
  return sessionStore.getGroupTotal(groupIdParam)
}

// 分组是否展开（「任务列表」没有折叠态，模板里直接恒展开，不走这里）
const isGroupExpanded = (groupId: string): boolean => {
  return sessionGroupStore.isExpanded(groupId)
}

// 切换分组展开/折叠
const toggleGroupExpand = (groupId: string): void => {
  sessionGroupStore.toggleExpand(groupId)
}

// ==================== 会话条目展开（子会话 / 智能体 / 预览 / 元信息 / 操作） ====================
// 展开态与详情缓存都放在组件内：详情按需懒加载，避免列表渲染时对每个会话都发请求。
const expandedSessionIds = ref<Set<string>>(new Set())
const sessionDetails = ref<Record<string, { agents: any[]; subSessions: any[] }>>({})
const sessionDetailLoadingIds = ref<Set<string>>(new Set())

/** 会话是否已展开 */
const isSessionExpanded = (sessionId: string | number): boolean =>
  expandedSessionIds.value.has(String(sessionId))

/** 会话展开详情（未加载时为空） */
const sessionDetail = (sessionId: string | number) =>
  sessionDetails.value[String(sessionId)]

/** 会话详情是否加载中 */
const sessionDetailLoading = (sessionId: string | number): boolean =>
  sessionDetailLoadingIds.value.has(String(sessionId))

/** 最近消息预览：会话对象自带字段，取不到则不展示该段 */
const sessionPreview = (session: any): string => {
  const raw = session?.lastMessage ?? session?.lastContent ?? session?.last_message
  if (raw == null) {
    return ''
  }
  const text = typeof raw === 'string' ? raw : (raw.content ?? '')
  return String(text).slice(0, 60)
}

/** 展开/收起某会话；首次展开时懒加载详情 */
const toggleSessionExpand = async (session: any): Promise<void> => {
  const id = String(session.id)
  const next = new Set(expandedSessionIds.value)
  if (next.has(id)) {
    next.delete(id)
    expandedSessionIds.value = next
    return
  }
  next.add(id)
  expandedSessionIds.value = next
  if (!sessionDetails.value[id]) {
    await loadSessionDetail(session)
  }
}

/**
 * 懒加载会话详情：已绑定智能体 + 子会话。
 *
 * 后端已补齐 G4 契约（{@code /api/sessions/{id}/agents} 与
 * {@code /api/sessions/{id}/sub-sessions}，见 ApiSessionSubAgentController）：
 * agents 取会话运行记录里的主/子智能体（去重），subSessions 取子代理运行记录。
 * 两个请求用 Promise.allSettled 并行；任一失败（旧后端 / 网络抖动）该侧回落为空，
 * 展开区仍显示元信息与操作，不阻塞侧边栏。
 */
const loadSessionDetail = async (session: any): Promise<void> => {
  const id = String(session.id)
  sessionDetailLoadingIds.value = new Set(sessionDetailLoadingIds.value).add(id)
  sessionDetails.value = { ...sessionDetails.value, [id]: { agents: [], subSessions: [] } }
  try {
    const [agentsRes, subsRes] = await Promise.allSettled([
      sessionAgentApi.list(id),
      sessionAgentApi.listSubSessions(id),
    ])
    const agents = agentsRes.status === 'fulfilled' ? agentsRes.value?.data : null
    const subItems = subsRes.status === 'fulfilled' ? subsRes.value?.data?.items : null
    sessionDetails.value = {
      ...sessionDetails.value,
      [id]: {
        agents: Array.isArray(agents) ? agents : [],
        subSessions: Array.isArray(subItems) ? subItems : [],
      },
    }
  } finally {
    const done = new Set(sessionDetailLoadingIds.value)
    done.delete(id)
    sessionDetailLoadingIds.value = done
  }
}

// 分组是否还有更多会话：
// 1) 后端明确说还有（hasMore）；2) 已加载数达到过一页的数量（指定数量）。
// 只有两个条件同时满足才显示「加载更多」——没数据、有多少全在眼前时都不显示。
const groupHasMoreSessions = (groupId: string): boolean => {
  if (!sessionStore.groupHasMore(groupId)) {
    return false
  }
  return getGroupSessionCount(groupId) >= SIDEBAR_PAGE_SIZE
}

// 初始化加载所有分组的前N个会话（单次请求获取分组+各分组会话）
const loadSessions = async () => {
  isInitializing.value = true
  try {
    const pageSize = SIDEBAR_PAGE_SIZE
    const data = await apiService.fetchSidebarSessions(pageSize)

    // 设置分组列表
    sessionGroupStore.setGroups(data.groups || [])

    // 后端 groupId 为 null/缺省即未分组（Jackson 会直接丢掉 null 字段，只能用 == null 判）
    for (const gs of data.groupSessions || []) {
      const storeGroupId = gs.groupId == null ? UNGROUPED_ID : gs.groupId
      for (const session of gs.items || []) {
        sessionStore.setSession(session)
      }
      sessionStore.setLoadedCount(storeGroupId, gs.items?.length || 0)
      sessionStore.setHasMore(storeGroupId, gs.hasMore ?? ((gs.items?.length || 0) >= pageSize))

      // 同步流式状态
      for (const session of gs.items || []) {
        if (session.isStreaming) {
          sessionStore.syncStreamingState(session.id, true)
        }
      }
    }
  } catch (error) {
    console.error('获取对话列表失败:', error)
  } finally {
    isInitializing.value = false
  }
}

// 为指定分组加载更多会话
const loadMoreForGroup = async (groupId: string) => {
  if (sessionGroupStore.loadingMoreGroupId) return

  const currentSessions = getGroupSessions(groupId)
  const groupIdParam = groupId === UNGROUPED_ID ? null : groupId

  sessionGroupStore.setLoadingMore(groupId)
  try {
    // 用已加载数做 skip：后端按 skip/limit/分组过滤返回下一页，逐页追加。
    const data = await apiService.fetchSessions(currentSessions.length, SIDEBAR_PAGE_SIZE, groupIdParam)

    // 这一页可能一条都没有（会话刚被删光 / skip 越界）。必须照样把 hasMore 落成 false，
    // 否则「加载更多」会永远停在那里 —— 原实现把 setHasMore 放在
    // `data.items.length > 0` 分支里，空页直接跳过了状态更新（实测缺陷）。
    const received = data.items?.length ?? 0
    if (received > 0) {
      // 写入统一数据源
      for (const session of data.items) {
        sessionStore.setSession(session)
      }
      // 同步流式状态
      for (const session of data.items) {
        if (session.isStreaming) {
          sessionStore.syncStreamingState(session.id, true)
        }
      }
    }
    const loaded = currentSessions.length + received
    sessionStore.setLoadedCount(groupId, loaded)
    // 点击后必须真有数据才保留按钮：后端明确说没有（hasMore=false）
    // 或本页没拿满一页，都说明到底了，直接收起按钮。
    const serverHasMore = data.hasMore ?? (loaded < (data.total || 0))
    sessionStore.setHasMore(groupId, serverHasMore && received >= SIDEBAR_PAGE_SIZE)
  } catch (error) {
    console.error(`加载分组 ${groupId} 更多会话失败:`, error)
  } finally {
    sessionGroupStore.setLoadingMore(null)
  }
}

// 友好格式化最后活跃时间
const updateTick = ref(0)
let tickTimer: ReturnType<typeof setInterval> | null = null

/**
 * 运行中会话的实时耗时（前端计算：现在 - 运行开始时间，每秒刷新）。
 *
 * 起点是 session store 里记录的运行开始时间（working 置 true 的那一刻），
 * 刷新页面后同步到后端流式态时会按同步时刻重建起点（近似值）。
 */
/** 耗时格式化：不足 1 小时为 M:SS，超过为 H:MM:SS */
const formatElapsedSeconds = (seconds: number): string => {
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m)
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

const formatWorkingElapsed = (sessionId: string): string => {
  // 读取 tick 让 Vue 将其视为响应式依赖，实现每秒刷新
  void updateTick.value
  const start = sessionStore.getWorkingStartAt(sessionId)
  const seconds = start == null ? 0 : Math.max(0, Math.floor((Date.now() - start) / 1000))
  return formatElapsedSeconds(seconds)
}

/** 最近一次完成的执行耗时（无记录返回空串） */
const formatLastRun = (sessionId: string): string => {
  const ms = sessionStore.getLastRunMs(sessionId)
  return ms == null ? '' : formatElapsedSeconds(Math.floor(ms / 1000))
}

const formatLastActive = (dateStr: string | null | undefined): string => {
  if (!dateStr) return ''
  // 读取 tick 让 Vue 将其视为响应式依赖，实现定时刷新
  void updateTick.value
  const now = Date.now()
  const diff = now - new Date(dateStr).getTime()
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return 'now'
  if (minutes < 60) return `${minutes}min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d`
  const months = Math.floor(days / 30)
  if (months < 12) return `${months}m`
  return t('ui.sidebar.earlier')
}

// 侧边栏每页条数（指定数量）：加载更多只在「超过该数量」时才显示。
const getSidebarPageSize = (): number => (window.innerHeight > 1080 ? 15 : 10)
const SIDEBAR_PAGE_SIZE = getSidebarPageSize()

// 侧边栏状态辅助方法
const getSessionUnread = (sessionId: string): boolean => {
  return sessionStore.getSidebarFlag(sessionId, 'unread')
}

const getSessionWorking = (sessionId: string): boolean => {
  return sessionStore.getSidebarFlag(sessionId, 'working')
}

// 选择会话
const selectSession = (session: any) => {
  // 进入会话时标记为已读
  sessionStore.setSidebarFlag(session.id, 'unread', false)
  router.replace({ name: 'Chat', params: { sessionId: session.id } })
}

// 处理导航点击：所有菜单先跳转（不拦截），模型门禁菜单的配置检查交给后台跑完再发提示
const ROUTE_NAME_BY_TAB: Record<string, string> = {
  chat: 'Chat',
  characters: 'Characters',
  tavern: 'Tavern',
  'world-sim': 'WorldSim',
  bots: 'Bots',
  setting: 'SystemSettings',
  'knowledge-base': 'KnowledgeBase',
  plugins: 'Plugins',
  scheduler: 'Scheduler',
  'image-generate': 'ImageGenerate',
  'face-search': 'FaceSearch',
  'face-reid': 'FaceReid',
  'image-search': 'ImageSearch',
  'image-library': 'ImageLibrary',
  'face-library': 'FaceLibrary',
  'reid-library': 'ReidLibrary',
  'image-colorize': 'ImageColorize',
  ocr: 'Ocr',
  'audio-recognition': 'AudioRecognition',
  'text-to-speech': 'TextToSpeech',
  models: 'Models',
  'model-pricing': 'ModelPricing',
  route: 'RouterTopology',
  'app-keys': 'AppKeys',
  'manufacturer-keys': 'ManufacturerKeys',
  roles: 'Roles',
  mcp: 'Mcp',
  agents: 'Agents',
  services: 'Services',
  usage: 'Usage',
  connectors: 'Connectors',
  skills: 'Skills',
  capabilities: 'Capabilities',
  'ai-detect': 'AiDetect',
};

/** 需要后读模型配置的菜单（先跳转，门禁检查放后台跑）
 *
 *  图像库（image-library）**故意不在此列**：它自己就有模型门禁态 —— 没配特征模型时
 *  页面会渲染一张说明卡和「去配置模型」按钮。在这里再拦一次，用户就永远看不到那张
 *  卡片、也找不到该配哪个模型，只剩一句 toast 提示。
 */
const GATED_TABS = new Set([
  'face-search',
  'face-reid',
  'image-search',
  'image-colorize',
  'ocr',
  'audio-recognition',
  'text-to-speech',
]);

/** 旁路展开的「图像管理」分组（只展开分组，不拦截路由） */
const IMAGE_GATED_TABS = ['image-search', 'image-colorize', 'ocr'];

/** 模型门：各菜单对应的模型就绪字段（load 之后才判定） */
const MODEL_GATE_TABS: Record<string, { field: string; missing: string }> = {
  'face-search': {
    field: 'faceReady',
    missing: '人脸识别未启用：请先到「系统设置 → 默认模型 → 人脸识别」配置检测模型与特征模型',
  },
  'face-reid': {
    field: 'faceReady',
    missing: '人脸重识别未启用：请先到「系统设置 → 默认模型 → 人脸重识别」配置检测模型与特征模型',
  },
  'image-search': {
    field: 'imageReady',
    missing: '以图搜图未启用：请先到「系统设置 → 默认模型 → 以图搜图」配置图像特征模型',
  },
  'image-colorize': {
    field: 'colorizeReady',
    missing: '图像上色未启用：请先到「系统设置 → 默认模型 → 图片识别」配置上色模型',
  },
  ocr: {
    field: 'ocrReady',
    missing: 'OCR 识别未启用：请先到「系统设置 → 默认模型 → OCR」配置文字检测模型或文字识别模型',
  },
  'audio-recognition': {
    field: 'asrReady',
    missing: '音频识别未启用：请先到「系统设置 → 音频配置」选择 ASR 默认模型',
  },
  'text-to-speech': {
    field: 'ttsReady',
    missing: '语音合成未启用：请先到「系统设置 → 音频配置」选择 TTS 默认模型',
  },
};

/** 模型已配但后端未注册的提示（仅人脸类菜单有可用模型清单） */
const UNREGISTERED_MESSAGE: Record<string, string> = {
  'face-search': '人脸识别模型当前不可用：已配置的检测/特征模型未在后端注册。请到「系统设置 → 默认模型 → 人脸识别」重新选择当前可用的模型',
  'face-reid': '人脸重识别模型当前不可用：已配置的检测/特征模型未在后端注册。请到「系统设置 → 默认模型 → 人脸重识别」重新选择当前可用的模型',
};

/**
 * 「已配置但未在后端注册」只适用于人脸类门禁。
 *
 * <p>为什么必须限定：{@code unregisteredConfigured} 的来源是
 * {@code /v2/face/config/models}（人脸检测/特征模型清单），它只描述人脸能力。
 * 早先这里对所有门禁菜单一律判定，结果人脸模型未注册时，点击「以图搜图」
 * 会弹出「以图搜图未启用：请先配置图像特征模型」—— 用户明明配好了（origin=USER），
 * 菜单徽标也不显示「未配置」，却被拦在门外，只能怀疑是配置没生效。
 * 以图搜图 / 图像上色 / OCR / 音频同理，全部被这一条误伤。</p>
 */
const UNREGISTERED_TABS = new Set(['face-search', 'face-reid']);

/** 模型门禁文案：未配置或已配置但未注册时返回提示；可用时返回 null */
const modelGateMessage = (tab: string): string | null => {
  const gate = MODEL_GATE_TABS[tab]
  if (!gate) return null
  if (!(modelConfig as any)[gate.field]) return gate.missing
  if (UNREGISTERED_TABS.has(tab) && modelConfig.unregisteredConfigured.length) {
    return UNREGISTERED_MESSAGE[tab] ?? gate.missing
  }
  return null
}

/** 视觉管线默认回到（点击「视觉管线」时 /capabilities/:pipeline 加载的管线标识） */
const CAPABILITIES_DEFAULT_PIPELINE = 'text-to-image';

const handleNavClick = async (tab: string) => {
  const routeName = ROUTE_NAME_BY_TAB[tab];
  if (!routeName) return;
  if (tab === 'chat') {
    router.replace({ name: routeName, params: { sessionId: 'new-session' } });
    return;
  }
  if (tab === 'capabilities') {
    // 视觉管线是单管线配置页（/capabilities/:pipeline），必须携带 pipeline 参数；
    // 否则 vue-router 导航失败、页面停在原地，这里给出默认管线
    router.replace({ name: routeName, params: { pipeline: CAPABILITIES_DEFAULT_PIPELINE } });
    return;
  }
  if (GATED_TABS.has(tab)) {
    // 未配置 / 已配置但未注册：不跳转，只提示（目标页离开模型也用不了）
    try {
      await modelConfig.load()
    } catch {
      // 配置接口失败时不拦路，交给目标页自己报错
    }
    const blocked = modelGateMessage(tab)
    if (blocked) {
      toast.warning(blocked)
      return
    }
    router.replace({ name: routeName })
    expandedImageMgmt.value = IMAGE_GATED_TABS.includes(tab)
    return
  }
  router.replace({ name: routeName });
};

// 处理会话下拉菜单选择
const handleDropdownSelect = (command: string, session: any) => {
  if (command === 'ai-rename') {
    handleAIRenameSession(session)
  } else if (command === 'rename') {
    handleRenameSession(session)
  } else if (command === 'pin' || command === 'unpin') {
    togglePin(session)
  } else if (command === 'move') {
    handleMoveSession(session)
  } else if (command === 'archive') {
    handleArchiveSession(session)
  } else if (command === 'delete') {
    handleDeleteSession(session)
  }
}

/**
 * AI 重命名：使用默认模型/当前会话模型，结合部分上下文生成标题。
 * 后端已有 /sessions/{id}/generate-title 接口，由服务端挑选模型并提取上下文生成标题。
 */
const handleAIRenameSession = async (session: any) => {
  if (!session?.id) return
  try {
    const result = await apiService.generateSessionTitle(session.id)
    if (result?.title && result.title !== session.title) {
      // 生成接口只返回标题、不落库（与「手动重命名」的 updateSession 口径不同），
      // 这里必须显式持久化，否则刷新后标题回退到生成前的旧值。
      await apiService.updateSession(session.id, { title: result.title })
      sessionStore.updateSessionTitle(session.id, result.title)
      toast.success(t('ui.sidebar.aiRenamed'))
    } else if (result?.skipped) {
      toast.info(t('ui.sidebar.aiRenameSkipped'))
    } else {
      toast.info(t('ui.sidebar.aiRenameNoChange'))
    }
  } catch (error) {
    console.error('AI 重命名失败:', error)
    toast.error(t('ui.sidebar.aiRenameFailed'))
  }
}

/**
 * 归档会话
 */
const handleArchiveSession = async (session: any) => {
  const confirmed = await confirm(t('ui.sidebar.archiveTitle'), t('ui.sidebar.archiveConfirm', { title: session.title }), {
    type: 'info',
    confirmText: t('ui.sidebar.archive'),
    cancelText: t('common.cancel')
  })
  if (!confirmed) return

  try {
    const result = await apiService.archiveSession(session.id, true)
    if (result.success) {
      // 从 sessionStore 中删除（不再展示在侧边栏）
      sessionStore.removeSession(session.id)
      sessionStore.clearSidebarState(session.id)
      // 如果归档的是当前会话，跳转到新建会话页面
      if (currentSessionId.value === session.id) {
        router.replace({ name: 'Chat', params: { sessionId: 'new-session' } })
      }
      toast.success(t('ui.sidebar.archived'))
    }
  } catch (error: any) {
    console.error('归档失败:', error)
    toast.error(error?.response?.data?.message || t('ui.sidebar.archiveFailed'))
  }
}

/**
 * 移动会话到分组
 */
const handleMoveSession = (session: any) => {
  // 构建分组选项，顺序与侧边栏一致
  const groupOptions = sessionGroupStore.groups.map(g => ({
    label: g.name,
    value: g.id
  }))
  groupOptions.push({ label: t('ui.sidebar.ungrouped'), value: UNGROUPED_ID })

  moveGroupOptions.value = groupOptions
  moveTargetSession.value = session
  moveSelectedGroupId.value = session.groupId || UNGROUPED_ID
  moveGroupDialogVisible.value = true
}

/**
 * 确认移动会话到分组
 */
const confirmMoveSession = async () => {
  try {
    const session = moveTargetSession.value
    if (!session) return

    const targetGroupId = moveSelectedGroupId.value
    const groupIdToSet = targetGroupId === UNGROUPED_ID ? null : targetGroupId

    // 调用API更新
    await apiService.updateSession(session.id, { groupId: groupIdToSet })

    // 更新统一数据源中的分组ID
    sessionStore.moveSession(session.id, groupIdToSet)

    toast.success(t('ui.sidebar.moved'))
    moveGroupDialogVisible.value = false
    moveTargetSession.value = null
  } catch (error) {
    console.error('移动会话失败:', error)
    toast.error(t('ui.sidebar.moveFailed'))
  }
}

/**
 * 新建分组
 */
const createNewGroup = async () => {
  try {
    const name = await prompt(t('ui.sidebar.createGroupTitle'), {
      placeholder: t('ui.sidebar.inputGroupName'),
    })
    if (!name) return
    const group = await sessionGroupStore.createGroup(name)
    if (group) {
      toast.success(t('ui.sidebar.groupCreated'))
    } else {
      toast.error(t('ui.sidebar.createGroupFailed'))
    }
  } catch (error) {
    console.error('新建分组失败:', error)
    toast.error(t('ui.sidebar.createGroupFailed'))
  }
}

/**
 * 重命名分组
 */
const handleRenameGroup = async (group: any) => {
  try {
    const result = await prompt(t('ui.sidebar.renameGroupTitle'), {
      placeholder: t('ui.sidebar.inputGroupName'),
      defaultValue: group.name
    })

    if (result && result !== group.name) {
      const success = await sessionGroupStore.updateGroup(group.id, result)
      if (success) {
        toast.success(t('ui.sidebar.groupRenamed'))
      }
    }
  } catch (error) {
    console.error('重命名分组失败:', error)
    toast.error(t('ui.sidebar.renameGroupFailed'))
  }
}

/**
 * 删除分组
 */
const handleDeleteGroup = async (group: any) => {
  try {
    const confirmed = await confirm(t('ui.sidebar.deleteGroupTitle'), t('ui.sidebar.deleteGroupConfirm', { name: group.name }), {
      type: 'warning',
      confirmText: t('common.delete'),
      cancelText: t('common.cancel')
    })

    if (confirmed) {
      // 将该分组下的所有会话移到未分组（统一数据源中批量更新）
      const sessionsToMove = sessionStore.getSessionsByGroup(group.id)
      for (const s of sessionsToMove) {
        s.groupId = null
      }

      // 删除分组
      const success = await sessionGroupStore.deleteGroup(group.id)
      if (success) {
        toast.success(t('ui.sidebar.groupDeleted'))
      }
    }
  } catch (error) {
    console.error('删除分组失败:', error)
    toast.error(t('ui.sidebar.deleteGroupFailed'))
  }
}

/**
 * 重命名会话
 * 显示输入新名称的提示框，更新会话标题
 */
const handleRenameSession = async (session: any) => {
  try {
    const result = await prompt(t('ui.sidebar.renameSessionTitle'), {
      placeholder: t('ui.sidebar.inputSessionName'),
      defaultValue: session.title
    })

    if (result) {
      const newTitle = result

      // 更新对话数据
      const updatedSession = {
        title: newTitle
      }

      // 调用 API 更新对话
      await apiService.updateSession(session.id, updatedSession)

      // 更新统一数据源中的标题
      sessionStore.updateSessionTitle(session.id, newTitle)

      toast.success(t('ui.sidebar.sessionRenamed'))
    }
  } catch (error) {
    console.error('重命名对话失败:', error)
    toast.error(t('ui.sidebar.renameSessionFailed'))
  }
}

/**
 * 删除会话
 * 显示确认删除的提示框，删除会话后从列表中移除
 */
const handleDeleteSession = async (session: any) => {
  // 显示自定义删除确认对话框
  deleteSessionData.value = session
  deleteWorkspaceChecked.value = false
  deleteDialogVisible.value = true
}

/**
 * 确认删除会话
 */
const confirmDeleteSession = async () => {
  try {
    const session = deleteSessionData.value
    if (!session) return

    // 如果勾选了删除工作目录，进行二次确认
    if (deleteWorkspaceChecked.value) {
      const secondConfirm = await ElMessageBox({
        title: t('ui.sidebar.importantWarning'),
        message: t('ui.sidebar.workspaceDeleteWarning'),
        type: 'error',
        showCancelButton: true,
        confirmButtonText: t('ui.sidebar.confirmDelete'),
        cancelButtonText: t('common.cancel'),
        distinguishCancelAndClose: true,
        customClass: 'workspace-delete-warning'
      }).then(() => true).catch(() => false)

      if (!secondConfirm) {
        // 用户取消了二次确认，不执行删除
        return
      }
    }

    // 传递 deleteWorkspace 参数
    await apiService.deleteSession(session.id, deleteWorkspaceChecked.value)

    // 如果删除的是当前会话，自动切换到相邻会话
    if (currentSessionId.value === session.id) {
      router.replace({ name: 'Chat', params: { sessionId: 'new-session' } })
    }
    sessionStore.removeSession(session.id)
    sessionStore.clearSidebarState(session.id)
    toast.success(t('ui.sidebar.sessionDeleted'))

    // 关闭对话框
    deleteDialogVisible.value = false
    deleteSessionData.value = null
  } catch (error) {
    console.error('删除对话失败:', error)
    toast.error(t('ui.sidebar.deleteSessionFailed'))
  }
}

// 处理用户菜单命令
const handleUserMenuCommand = (command: string) => {
  if (command === 'profile') {
    router.replace({ name: 'SystemSettings', params: { tab: 'profile' } })
  } else if (command === 'settings') {
    router.replace({ name: 'SystemSettings' })
  } else if (command === 'logout') {
    confirm(t('ui.sidebar.logoutTitle'), t('ui.sidebar.logoutConfirm'), {
      type: 'warning',
      confirmText: t('common.ok'),
      cancelText: t('common.cancel')
    }).then((confirmed) => {
      if (confirmed) {
        /*
          登出时收掉所有残留加载态。
          否则：退出后跳到登录页，而登录页上方可能还盖着上一页（设置中心/导出等）
          发起的全屏遮罩 —— 用户以为登录页卡死。
        */
        closeAll('manual')
        authStore.logout()
        router.replace({ name: 'Login' })
      }
    })
  }
}

// 初始化加载会话
watch(() => authStore.isAuthenticated, (isAuth) => {
  if (isAuth) {
    loadSessions()
  }
}, { immediate: true })

onMounted(() => {
  loadPinnedSessions()
  // 最后活跃时间每分钟刷新；运行中耗时每秒刷新（两者共用 updateTick）
  tickTimer = setInterval(() => {
    updateTick.value++
  }, 1_000)
})


// 组件卸载时清理
onUnmounted(() => {
  if (tickTimer !== null) {
    clearInterval(tickTimer)
    tickTimer = null
  }
  if (hoverShowTimer) clearTimeout(hoverShowTimer)
  if (hoverHideTimer) clearTimeout(hoverHideTimer)
})
</script>

<style scoped>
/* 令牌口径：本文件的 --color-* 多半是 refactor.css 里真实存在的令牌（明暗各一份），
   可以继续用；需要收敛的是手写半透明蒙版、魔法圆角与写死时长。
   遮罩渐变里的 rgba(0,0,0,.65) 是 mask 的「不透明度阶梯」，不是颜色，必须保留。 */

.sidebar-section-label {
  padding: 0.125rem 0.625rem 0.375rem;
  color: var(--text-tertiary);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

/* 会话项样式 */
/* 草稿圆点：会话里还有没发送的草稿（amber 警示色，亮但不抢 active 态的高亮） */
.session-draft-dot {
  flex: none;
  width: 6px;
  height: 6px;
  margin-right: 7px;
  border-radius: 9999px;
  background: var(--el-color-warning, #e6a23c);
  box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--el-color-warning, #e6a23c) 18%, transparent);
}

.session-title {
  overflow: hidden;
  white-space: nowrap;
  /* 渐变遮罩自然淡出：fade 宽约半字符，紧贴右侧时间文本/按钮；mask 作用于自身 alpha，不依赖背景色，兼容壁纸/毛玻璃背景 */
  -webkit-mask-image: linear-gradient(to right,
    black 0%,
    black calc(100% - 6px),
    color-mix(in srgb, var(--media-black) 65%, transparent) calc(100% - 3px),
    transparent 100%);
  mask-image: linear-gradient(to right,
    black 0%,
    black calc(100% - 6px),
    color-mix(in srgb, var(--media-black) 65%, transparent) calc(100% - 3px),
    transparent 100%);
}

/* 置顶会话标记：固定在标题前，与状态/展开图标区分 */
.session-pinned .pin-icon {
  color: var(--el-color-primary, #4f7cff);
}

/* 目标图标 */
.goal-icon {
  color: var(--el-color-warning, #e6a23c);
}

/* 会话悬停快捷操作 */
.session-hover-actions .session-action-trigger {
  padding: 2px;
  border-radius: var(--el-radius-xs, 4px);
}

/* 拖拽高亮：分组标题或会话列表容器处于 drop 目标时 */
.group-drag-over,
.session-drag-over {
  outline: 2px solid var(--el-color-primary, #4f7cff);
  outline-offset: -2px;
  border-radius: 6px;
  background: var(--el-color-primary-light-9, rgba(79, 124, 255, 0.08));
}

.session-item-inactive {
  color: var(--color-text);
}

.session-item-inactive:hover {
  background-color: var(--color-sidebar-bg-hover);
  color: var(--color-sidebar-text-hover);
}

.session-item-active {
  background-color: var(--color-sidebar-bg-active);
  color: var(--color-sidebar-text-active);
}


.session-actions {
  margin-left: auto;
}

/* 运行中会话：左侧旋转动画（与加载更多共用 Loading 图标） */
.working-spin {
  color: var(--el-color-primary);
  animation: working-rotate 1s linear infinite;
}

@keyframes working-rotate {
  from {
    transform: rotate(0deg);
  }

  to {
    transform: rotate(360deg);
  }
}

.session-action-trigger {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.25rem;
  /* 原值 0.25rem（= 4px）→ xs 档 */
  border-radius: var(--el-radius-xs, 4px);
  cursor: pointer;
  transition: background-color var(--el-transition-duration-fast, 0.2s) ease;
}

/* 原值 rgba(0,0,0,.05) / 暗色下 #383a40 → 悬停底色令牌，两侧都由 refactor.css 给值 */
.session-action-trigger:hover {
  background-color: var(--el-fill-color-light);
}

/* 批量按钮的多选激活态：与 nav-item-active 同一套令牌，多选进行中一眼可见 */
.session-action-trigger.is-multi-active {
  background-color: var(--el-color-primary-light-9, var(--el-fill-color-light));
  color: var(--el-color-primary);
}

/* 菜单「未配置」徽标：人脸识别 / 以图搜图的模型没配齐时打在标签右侧。
   取告警语义色（而非主色）——它是「此功能暂不可用」的提示，不是选中态；
   尺寸压到 10px、与标签之间留 4px，不与 shortcut 的等宽字体混在一起。 */
@keyframes nav-badge-breathe {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.45; }
}
.nav-item-badge {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  color: var(--el-color-warning-dark-2, #b88230);
  background: var(--el-color-warning-light-8, #faecd8);
  animation: nav-badge-breathe 1.8s ease-in-out infinite;
}
/* 动效降级：系统开启「减少动态效果」时关掉呼吸灯 */
@media (prefers-reduced-motion: reduce) {
  .nav-item-badge { animation: none; }
}

/* 仅管理员菜单的标签：与「未配置」徽标同尺寸，用主色表示权限而不是可用性 */
.nav-admin-tag {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-5);
}

/* 空状态 */
.empty-state-icon {
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 滚动条样式 */
:deep(.el-scrollbar__bar) {
  opacity: 0.6;
  transition: opacity var(--el-transition-duration-fast, 0.2s);
}

:deep(.el-scrollbar__bar:hover) {
  opacity: 1;
}

/* 状态指示器样式 */
.status-indicator {
  display: flex;
  align-items: center;
  justify-content: center;
}

/* ===== 多选（批量删除）模式 ===== */
.ms-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  /* 不换行：flex-wrap 会先折行、根本不触发收缩，实测会从 50px 涨到 88px 两行。
     这里改成「计数可压缩 + 按钮恒定」，保证始终单行且不越界：
     空间不够时由「已选 N 项」省略号收尾，而不是把删除按钮顶出边框。 */
  margin: 0 8px 6px;
  padding: 8px 10px;
  /* 原值 12px → lg 档 */
  border-radius: var(--el-radius-lg, 12px);
  border: 1px solid color-mix(in srgb, var(--el-color-danger) 25%, var(--color-surface-border, transparent));
  background: var(--color-surface, transparent);
}
.ms-count {
  font-size: 12px;
  color: var(--color-text-gray);
  white-space: nowrap;
  /* 唯一允许被压缩的元素：空间不足时省略号收尾，而不是把按钮顶出边框 */
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 两个操作按钮不参与压缩，「删除 (N)」再长也不变形 */
.ms-bar :deep(.el-button) { flex-shrink: 0; }
.ms-spacer { flex: 1 1 0; min-width: 0; }
.ms-row-check { pointer-events: none; }
.ms-row-check :deep(.el-checkbox__label) { display: none; }
.session-in-check { padding-left: 8px; }
.session-checked {
  background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
}

/* 「更多」右侧的展开提示：用大于号，不再用旋转的 chevron 图标 */
.nav-more-gt {
  flex-shrink: 0;
  font-size: 12px;
  line-height: 1;
  font-weight: 600;
  color: var(--el-text-color-placeholder);
}

/* ============================================================================
   无障碍增强：给「可点但不可 Tab 聚焦」的非按钮元素补焦点环。
   会话行（.session-item）已补 tabindex="0" + Enter 触发；导航项、分组头、
   主题切换、设置入口等仍是 div/span + @click，待后续统一补键盘可达。
   优先用 outline 而不是 box-shadow：侧边栏各项 hover 时会换底色，
   box-shadow 焦点环与 hover 态互斥会闪烁。
   ============================================================================ */
.nav-item:focus-visible,
.group-header:focus-visible,
.session-item:focus-visible,
.session-action-trigger:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -2px;
}

/* 尊重系统「减少动态效果」偏好。
   注：nav-item / session-item / group-header 的过渡写在模板的 Tailwind 类上
   （transition-all / transition-colors + duration-200），与本文件的 scoped
   选择器同权重，媒体查询里再写一遍才能覆盖。 */
@media (prefers-reduced-motion: reduce) {
  .session-action-trigger,
  :deep(.el-scrollbar__bar) {
    transition: none;
  }

  .nav-item,
  .group-header,
  .session-item,
  .session-action-trigger {
    transition: none;
  }
}

/* ==================== 会话条目展开 ==================== */
.session-expand-btn {
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-disabled, #b8bcc5);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 4px;
  transition: transform 0.18s ease, color 0.18s ease;
}
.session-expand-btn:hover {
  color: var(--color-text, #303133);
}
.session-expand-btn.is-open {
  transform: rotate(180deg);
}

.session-detail {
  margin: 2px 0 6px 26px;
  padding: 8px 10px;
  border-left: 2px solid var(--el-border-color-lighter, #ebeef5);
  border-radius: 0 6px 6px 0;
  background: var(--el-fill-color-light, #f5f7fa);
  font-size: 12px;
}
.session-detail-loading {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-gray, #909399);
}
.session-detail-section + .session-detail-section {
  margin-top: 8px;
}
.session-detail-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-text-gray, #909399);
  margin-bottom: 4px;
}
.session-detail-agent {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
}
.agent-role {
  flex-shrink: 0;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
}
.agent-role.is-master {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}
.agent-role.is-sub {
  color: var(--el-color-info);
  background: var(--el-color-info-light-9);
}
.agent-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text);
}
.agent-status {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--color-text-disabled, #b8bcc5);
}
.agent-status.is-running {
  color: var(--el-color-primary);
}
.agent-status.is-done {
  color: var(--el-color-success);
}
.agent-status.is-error {
  color: var(--el-color-danger);
}

.session-detail-sub {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 0 3px 4px;
  cursor: pointer;
  border-radius: 4px;
}
.session-detail-sub:hover {
  background: var(--el-fill-color, #f0f2f5);
}
.sub-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text);
}
.sub-time {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--color-text-disabled, #b8bcc5);
}

.session-detail-msg {
  color: var(--color-text-gray, #909399);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  color: var(--color-text-gray, #909399);
}

.session-detail-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}
.detail-action {
  padding: 2px 8px;
  border: 1px solid var(--el-border-color, #dcdfe6);
  border-radius: 4px;
  background: transparent;
  color: var(--color-text-gray, #606266);
  font-size: 11px;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.detail-action:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
.detail-action.is-danger:hover {
  border-color: var(--el-color-danger);
  color: var(--el-color-danger);
}
</style>

<style>
/*
 * 「更多」弹层：el-popover 默认 teleport 到 body，scoped 样式够不到内部节点，
 * 所以这一块必须写成非 scoped（与 ReDialog 同一类坑）。class 前缀统一 nav-more，
 * 不会污染其它弹层。
 */
.nav-more-popper.el-popover.el-popper {
  padding: 6px;
  border-radius: 12px;
  min-width: 200px;
}

.nav-more {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: min(78vh, 620px);
  overflow-y: auto;
}

.nav-more-group + .nav-more-group {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.nav-more-title {
  padding: 2px 8px 4px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--el-text-color-secondary);
}

.nav-more-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  font-size: 13px;
  color: var(--el-text-color-primary);
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.nav-more-item:hover {
  background: var(--el-fill-color-light);
}

.nav-more-item.is-active {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

/* 未配置 / 未注册：点击只给提示，不跳转；视觉上弱化，并提示不可用 */
.nav-more-item.is-blocked {
  opacity: 0.55;
  cursor: not-allowed;
}

.nav-more-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 弹层里的未配置徽标：scoped 里的 .nav-item-badge 不生效，这里补一份 */
.nav-more-item .nav-item-badge {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  color: var(--el-color-warning-dark-2, #b88230);
  background: var(--el-color-warning-light-8, #faecd8);
}

/* 弹层里的「管理员」标签（同样因为 teleport 够不到 scoped 样式） */
.nav-more-item .nav-admin-tag {
  flex-shrink: 0;
  padding: 1px 5px;
  border-radius: 999px;
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  border: 1px solid var(--el-color-primary-light-5);
}
</style>
