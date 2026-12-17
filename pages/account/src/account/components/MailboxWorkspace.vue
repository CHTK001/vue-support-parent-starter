<template>
  <div class="mailbox" :class="{ 'mb-workspace--dense': dense }">
      <!-- 概览只在首次且无缓存时兜底；已有概览/列表时同步只更新工具栏状态，不整页遮罩 -->
      <div v-if="loadingOverview && !overview" class="mb-state">
        <ReLoading :loading="true" :text="isEmail ? '正在连接收信服务' : '正在读取短信通道'" />
      </div>

      <template v-else>
        <!-- 不可用 / 连接失败：给出明确原因，不留空白抽屉 -->
        <div v-if="overview?.message" class="mb-alert">
          <ReIcon name="Warning" :size="14" />
          <span>{{ overview.message }}</span>
          <a v-if="consoleUrl" class="mb-console" :href="consoleUrl" target="_blank" rel="noopener noreferrer">
            {{ consoleLabel }}
          </a>
          <button type="button" class="mb-retry" @click="reload()">重试</button>
        </div>

        <!-- 推送断线条：SSE 掉线时提示新邮件 / 短信可能延迟，重连成功后自动消失 -->
        <div v-if="pushOffline" class="mb-offline" role="status">
          <ReIcon name="Warning" :size="14" />
          <span>实时推送已断开，新邮件 / 新短信提示可能延迟</span>
          <button type="button" class="mb-retry" @click="reconnectPush">重连推送</button>
        </div>

        <!-- 文件夹由外层侧栏承载（Flectar 版式），工作台内只保留列表 + 阅读区 -->
        <div class="mb-body">
          <!-- 第二栏：列表（写信时整列让给阅读区） -->
          <section
            class="mb-list"
            :class="['is-' + viewDensity, { 'has-preview': previewLines > 0 }]"
            v-show="!dense || mode === 'list'"
          >
            <!-- ==================== 列表 ==================== -->
            <template v-if="mode !== 'compose'">
              <!-- 列表工具条（原版 WorkspaceSearchToolbar）：leading 折叠侧栏 + 搜索 flex + 筛选/排序/刷新；高度 64 -->
              <div class="mb-toolbar">
                <button
                  type="button"
                  class="mb-toolbar__lead"
                  :title="sidebarCollapsed ? '显示文件夹' : '隐藏文件夹'"
                  :aria-label="sidebarCollapsed ? '显示文件夹' : '隐藏文件夹'"
                  :aria-expanded="!sidebarCollapsed"
                  @click="emit('toggle-sidebar')"
                >
                  <ReIcon :name="sidebarCollapsed ? 'Expand' : 'Fold'" :size="16" />
                </button>
                <label class="mb-search">
                  <ReIcon name="Search" :size="16" />
                  <input
                    ref="searchInput"
                    v-model="keyword"
                    :placeholder="isEmail ? '搜索邮件（Ctrl+K）' : '搜索内容 / 号码（Ctrl+K）'"
                    aria-label="搜索当前文件夹"
                    @keyup.enter="reloadMessages()"
                  />
                  <button
                    v-if="keyword"
                    type="button"
                    class="mb-search__clear"
                    aria-label="清空搜索"
                    title="清空搜索"
                    @click.stop="clearKeyword"
                  >
                    <ReIcon name="Close" :size="12" />
                  </button>
                </label>
                <button
                  type="button"
                  class="mb-toolbar__icon"
                  :class="{ 'is-active': filterActive }"
                  :aria-expanded="filterOpen"
                  aria-label="筛选和排序邮件"
                  title="筛选和排序邮件"
                  @click.stop="filterOpen = !filterOpen"
                >
                  <ReIcon :name="filterActive ? 'FilterFilled' : 'Filter'" :size="16" />
                </button>
                <ReButton
                  class="mb-sync-btn"
                  layout="square"
                  size="large"
                  icon="Refresh"
                  tip="同步当前文件夹"
                  aria-label="同步当前文件夹"
                  :loading="syncing"
                  @click="syncAll()"
                />
                <ReButton
                  v-if="!inboxUnavailable && folderUnread"
                  layout="square"
                  size="large"
                  icon="CircleCheck"
                  tip="本文件夹全部标为已读"
                  aria-label="全部已读"
                  :loading="markingAll"
                  @click="markAllRead"
                />
                <ReButton
                  class="mb-view-toggle"
                  layout="square"
                  size="large"
                  icon="Setting"
                  tip="列表视图（密度 / 预览行数）"
                  aria-label="列表视图设置"
                  :aria-expanded="viewPanelOpen"
                  @click="toggleViewPanel"
                />
                <ReButton
                  v-if="!props.unified"
                  class="mb-track-btn"
                  layout="square"
                  size="large"
                  icon="View"
                  tip="阅读回执（发出的信是否被打开）"
                  aria-label="阅读回执"
                  :aria-expanded="trackPanelOpen"
                  @click="toggleTrackPanel"
                />
              </div>

              <!-- 筛选/排序面板（原版 filters + oldest-first）：四项均走服务端参数 -->
              <div v-if="filterOpen" class="mb-filter-panel">
                <div class="mb-filter-panel__row" role="radiogroup" aria-label="筛选">
                  <button
                    v-for="opt in filterOptions"
                    :key="opt.value"
                    type="button"
                    class="mb-filter-chip"
                    :class="{ 'is-on': searchFilter === opt.value }"
                    role="radio"
                    :aria-checked="searchFilter === opt.value"
                    @click="setSearchFilter(opt.value)"
                  >{{ opt.label }}</button>
                </div>
                <button
                  type="button"
                  class="mb-filter-sort"
                  :aria-pressed="oldestFirst"
                  @click="toggleOldestFirst"
                >
                  <ReIcon :name="oldestFirst ? 'SortUp' : 'SortDown'" :size="14" />
                  <span>{{ oldestFirst ? '最旧在前' : '最新在前' }}</span>
                </button>
                <span class="mb-filter-panel__note">筛选与排序均走服务端搜索</span>
              </div>

              <!-- 文件夹分组行（原版 group-row 40）：文件夹名 + 同步水位，不再占工具栏 -->
              <div class="mb-folderbar">
                <span class="mb-folderbar__name ellipsis" :title="activeFolderName">{{ activeFolderName }}</span>
                <button
                  v-if="!props.unified"
                  type="button"
                  class="mb-folderbar__acct"
                  :title="accountHeading + '（点击编辑备注）'"
                  @click="emit('edit-remark')"
                >
                  <MailAccountBadge :account="props.account" />
                  <span v-if="props.accountRemark" class="mb-folderbar__remark ellipsis">{{ props.accountRemark }}</span>
                  <span class="mb-folderbar__addr ellipsis">{{ props.accountAddress || props.account?.username || '' }}</span>
                  <ReIcon name="Edit" :size="11" />
                </button>
                <em v-if="keyword" class="mb-keyword">“{{ keyword }}”</em>
                <span class="mb-folderbar__spacer" />
                <span v-if="syncStatusVisible" class="mb-folderbar__sync ellipsis" :title="syncError || lastSyncText">{{ syncStatusText }}</span>
              </div>

              <!-- 同步进度细条：同步中显示不确定进度条（无百分比不伪造），与消息行同高不跳动 -->
              <div v-if="syncing" class="mb-sync-progress" role="progressbar" aria-label="正在同步" aria-busy="true">
                <span class="mb-sync-progress__bar"></span>
              </div>
              <!-- 同步状态细条：失败/有新推送时常驻在分组行下方；正常水位已并入分组行，不再重复占位 -->
              <div
                v-if="unifiedFailures.length"
                class="mb-sync-state is-error"
                role="status"
                aria-live="polite"
                :title="unifiedFailures.join('；')"
              >
                <ReIcon name="Warning" :size="12" />
                <span class="ellipsis">{{ unifiedFailures.length }} 个账号取信失败：{{ unifiedFailures.join('；') }}</span>
              </div>
              <div
                v-if="syncError || (pendingPush && !syncing)"
                class="mb-sync-state"
                :class="{ 'is-error': !!syncError, 'is-pending': pendingPush && !syncing && !syncError }"
                role="status"
                :aria-live="syncError ? 'assertive' : 'polite'"
                :title="syncError || lastSyncText"
              >
                <ReIcon v-if="syncError" name="Warning" :size="12" />
                <span class="ellipsis">{{ syncStatusText }}</span>
                <button v-if="syncError" type="button" class="mb-sync-state__retry" @click="syncAll()">重试同步</button>
                <button v-else type="button" class="mb-sync-state__retry" @click="syncAll()">立即同步</button>
              </div>

              <!-- 视图设置：密度与预览行数（悬浮面板，不再推挤列表；Esc/外部点击关闭） -->
              <div v-if="viewPanelOpen" ref="viewPanel" class="mb-view-panel" role="dialog" aria-label="列表视图设置">
                <label class="mb-view-panel__field">
                  <span class="mb-view-panel__label">密度</span>
                  <ReSegmented
                    :model-value="viewDensity"
                    :options="densityOptions"
                    size="small"
                    aria-label="列表密度"
                    @update:model-value="setDensity"
                  />
                </label>
                <label class="mb-view-panel__field">
                  <span class="mb-view-panel__label">预览行数</span>
                  <ReSegmented
                    :model-value="previewLines"
                    :options="previewLineOptions"
                    size="small"
                    aria-label="预览行数"
                    @update:model-value="setPreviewLines"
                  />
                </label>
              </div>

              <!-- 阅读回执面板：最近发出的、开启了回执的邮件是否被打开（收件端不加载图片时不会计数） -->
              <div v-if="trackPanelOpen && !props.unified" class="mb-track-panel" role="dialog" aria-label="阅读回执">
                <div class="mb-track-panel__head">
                  <span class="mb-track-panel__title">阅读回执</span>
                  <em class="mb-track-panel__note">HTML 邮件才计数，收件端不加载图片时没有记录</em>
                  <span class="mb-folderbar__spacer" />
                  <button type="button" class="mb-track-panel__icon" aria-label="刷新回执" title="刷新" @click="loadTracking">
                    <ReIcon name="Refresh" :size="13" />
                  </button>
                  <button type="button" class="mb-track-panel__icon" aria-label="关闭回执面板" title="关闭" @click="trackPanelOpen = false">
                    <ReIcon name="Close" :size="12" />
                  </button>
                </div>
                <ReLoading v-if="trackingLoading" :loading="true" text="正在读取阅读回执" />
                <div v-else-if="!trackingRows.length" class="mb-track-panel__empty">还没有开启回执的邮件</div>
                <div v-else class="mb-track-list">
                  <div v-for="row in trackingRows" :key="row.id" class="mb-track-row">
                    <span class="mb-track-row__state" :class="{ 'is-open': row.openCount > 0 }">
                      {{ row.openCount > 0 ? `已打开 ${row.openCount} 次` : '未打开' }}
                    </span>
                    <span class="mb-track-row__subject ellipsis" :title="row.subject || '（无主题）'">{{ row.subject || '（无主题）' }}</span>
                    <span class="mb-track-row__to ellipsis" :title="row.to || ''">{{ row.to || '—' }}</span>
                    <span class="mb-track-row__time">{{ row.lastOpenAt ? formatTime(row.lastOpenAt) : formatTime(row.sentAt) }}</span>
                  </div>
                </div>
              </div>

              <!-- 批量工具条（原版 bulk-toolbar 44）：在滚动区外，全选框对齐 leading，动作在右 -->
              <div v-if="selectedIds.size > 0" class="mb-batchbar" role="toolbar" aria-label="批量操作">
                <label class="mb-batchbar__all">
                  <input
                    type="checkbox"
                    :checked="messages.length > 0 && selectedIds.size >= messages.length"
                    :indeterminate="selectedIds.size > 0 && selectedIds.size < messages.length"
                    aria-label="选择全部邮件"
                    @change="toggleSelectAll($event)"
                  />
                </label>
                <span class="mb-batch-count">已选 {{ selectedIds.size }} 封</span>
                <span class="mb-batchbar__spacer" />
                <ReButton
                  v-if="overview?.flaggable"
                  layout="square"
                  size="large"
                  icon="Star"
                  tip="标星"
                  aria-label="批量标星"
                  :loading="batchBusy"
                  @click="batchFlag"
                />
                <ReButton
                  v-if="overview?.modifiable"
                  layout="square"
                  size="large"
                  icon="Message"
                  tip="标为已读"
                  aria-label="批量标为已读"
                  :loading="batchBusy"
                  @click="batchMarkSeen"
                />
                <ReButton
                  v-if="overview?.deletable"
                  layout="square"
                  size="large"
                  type="danger"
                  icon="Delete"
                  tip="删除"
                  aria-label="批量删除"
                  :loading="batchBusy"
                  @click="batchDelete"
                />
                <button type="button" class="mb-batchbar__clear" aria-label="取消选择" title="取消选择" @click="clearSelection">
                  <ReIcon name="Close" :size="16" />
                </button>
              </div>

              <RailScrollList
                v-if="!inboxUnavailable"
                :loading="loadingMessages"
                :has-more="hasMore"
                :item-count="messages.length"
                :finished-text="isEmail ? '已到最早一封' : '没有更多消息'"
                @load-more="loadMore"
              >
              <div class="mb-rows" role="list" :aria-busy="loadingMessages">
                <!-- Flectar 行：分组行 + 头像 + 发件人/时间一行 + 主题一行 + 预览 -->
                <div
                  v-for="(row, rowIndex) in messages"
                  :key="rowKey(row)"
                  class="mb-row-wrap"
                >
                  <div
                    v-if="rowIndex === 0 || groupTitleOf(row.sentAt) !== groupTitleOf(messages[rowIndex - 1]?.sentAt)"
                    class="mb-group-row"
                    role="presentation"
                  >{{ groupTitleOf(row.sentAt) }}</div>
                  <div
                  class="mb-row"
                  :class="{ 'is-unread': row.unread, 'is-on': activeMessage && rowKey(activeMessage) === rowKey(row), 'is-checked': selectedIds.has(rowKey(row)) }"
                  role="listitem"
                  tabindex="0"
                  @click="openMessage(row)"
                  @keydown.enter.prevent="openMessage(row)"
                >
                  <i v-if="row.unread" class="mb-row__dot" aria-hidden="true"></i>
                  <label class="mb-row__check" @click.stop>
                    <input
                      type="checkbox"
                      :checked="selectedIds.has(rowKey(row))"
                      :aria-label="`选择 ${messageTitle(row)}`"
                      @change="toggleRowSelected(row)"
                    />
                  </label>
                  <span class="mb-row__avatar" aria-hidden="true">{{ initialsOf(row) }}</span>
                  <div class="mb-row__main">
                    <div class="mb-row__head">
                      <span class="mb-row__from ellipsis" :title="row.from">
                        {{ row.from || (isEmail ? '（未知发件人）' : '（未知号码）') }}
                      </span>
                      <span class="mb-row__indicators" aria-hidden="true">
                        <ReIcon v-if="row.flagged" name="StarFilled" :size="14" class="mb-star" />
                      </span>
                      <span v-if="row.hasAttachment" class="mb-attach-count" :title="attachCountText(row)">
                        <ReIcon name="Paperclip" :size="14" class="mb-attach-icon" />
                        <em v-if="attachCountOf(row) > 1">{{ attachCountOf(row) }}</em>
                      </span>
                      <em class="mb-row__read" :class="{ 'is-unread': row.unread }" :title="row.unread ? '未读邮件' : '已读邮件'">{{ row.unread ? '未读' : '已读' }}</em>
                      <em v-if="props.unified" class="mb-row__account" :title="row.accountLabel">
                        <MailAccountBadge :account="accountOf(row)" />
                        <span class="mb-row__account-name ellipsis">{{ row.accountLabel }}</span>
                      </em>
                      <span class="mb-row__time">{{ formatTime(row.sentAt) }}</span>
                    </div>
                    <div class="mb-row__subject">
                      <span class="ellipsis" :title="messageTitle(row)">{{ messageTitle(row) }}</span>
                      <em
                        v-if="threadCountOf(row) > 1"
                        class="mb-thread-badge"
                        :title="`同一会话 ${threadCountOf(row)} 封`"
                      >
                        {{ threadCountOf(row) }}
                      </em>
                    </div>
                    <div
                      v-if="previewLines > 0"
                      class="mb-preview"
                      :class="'is-lines-' + previewLines"
                    >{{ row.preview || '—' }}</div>
                    <!-- 验证码胶囊：列表里一眼看到码，点一下即复制（stop 防止触发行点击进详情） -->
                    <button
                      v-if="codeOf(row)"
                      type="button"
                      class="mb-code-chip"
                      :class="{ 'is-copied': copiedCode === codeOf(row), 'is-uncertain': !codeConfirmedOf(row) }"
                      :title="`点击复制${codeConfirmedOf(row) ? '验证码' : '疑似验证码'} ${codeOf(row)}`"
                      @click.stop="copyCode(codeOf(row))"
                    >
                      <span v-if="!codeConfirmedOf(row)" class="mb-code-flag">疑似</span>
                      <ReIcon :name="copiedCode === codeOf(row) ? 'Check' : 'Key'" :size="11" />
                      <b>{{ codeOf(row) }}</b>
                      <span>{{ copiedCode === codeOf(row) ? '已复制 ✓' : '复制' }}</span>
                    </button>
                    <!-- 行内快速动作：悬停/聚焦时在时间位浮现，点按不触发行点击；能力位按所属账号概览 -->
                    <div class="mb-row__quick" role="toolbar" :aria-label="`邮件快捷操作 ${messageTitle(row)}`">
                      <ReButton
                        v-if="overviewOf(row)?.modifiable"
                        layout="square"
                        size="small"
                        :icon="row.unread ? 'Message' : 'View'"
                        :tip="row.unread ? '标为已读' : '标为未读'"
                        :aria-label="row.unread ? '标为已读' : '标为未读'"
                        :loading="!!rowBusy[rowKey(row)]"
                        @click.stop="rowToggleSeen(row)"
                      />
                      <ReButton
                        v-if="overviewOf(row)?.flaggable"
                        layout="square"
                        size="small"
                        :icon="row.flagged ? 'StarFilled' : 'Star'"
                        :tip="row.flagged ? '取消标星' : '标星'"
                        :aria-label="row.flagged ? '取消标星' : '标星'"
                        :loading="!!rowBusy[rowKey(row)]"
                        @click.stop="rowToggleFlag(row)"
                      />
                      <ReButton
                        v-if="overviewOf(row)?.movable"
                        layout="square"
                        size="small"
                        icon="Box"
                        tip="归档"
                        aria-label="归档"
                        :loading="!!rowBusy[rowKey(row)]"
                        @click.stop="rowArchive(row)"
                      />
                      <ReButton
                        v-if="overviewOf(row)?.deletable"
                        layout="square"
                        size="small"
                        type="danger"
                        icon="Delete"
                        tip="删除"
                        aria-label="删除"
                        :loading="!!rowBusy[rowKey(row)]"
                        @click.stop="rowRemove(row)"
                      />
                    </div>
                  </div>
                  </div>
                </div>

                <div v-if="loadingMessages && !messages.length" class="mb-rows__state" aria-busy="true">
                  <div class="mb-skel" aria-hidden="true">
                    <div v-for="n in 5" :key="n" class="mb-skel__row">
                      <span class="mb-skel__avatar"></span>
                      <span class="mb-skel__lines">
                        <span class="mb-skel__bar mb-skel__bar--from"></span>
                        <span class="mb-skel__bar mb-skel__bar--subject"></span>
                        <span class="mb-skel__bar mb-skel__bar--preview"></span>
                      </span>
                    </div>
                  </div>
                </div>
                <div v-else-if="!messages.length" class="mb-rows__empty">
                  <ReEmpty layout="modern" :description="emptyText" />
                  <div class="mb-rows__empty-actions">
                    <ReButton v-if="emptyAction === 'sync'" size="small" type="primary" icon="Refresh" :loading="syncing" @click="syncAll()">同步拉取</ReButton>
                    <ReButton v-else-if="emptyAction === 'clear-search'" size="small" plain icon="Close" @click="clearKeyword">清空搜索</ReButton>
                    <ReButton v-else-if="emptyAction === 'retry-sync'" size="small" plain icon="Refresh" :loading="syncing" @click="syncAll()">重新同步</ReButton>
                    <ReButton v-else-if="emptyAction === 'clear-unread'" size="small" plain icon="Message" @click="toggleOnlyUnread">显示全部</ReButton>
                  </div>
                </div>
              </div>
              </RailScrollList>

              <div v-else class="mb-state mb-state--block">
                <ReIcon name="Message" :size="18" />
                <span>
                  {{
                    keyword.trim()
                      ? `没有匹配“${keyword.trim()}”的${isEmail ? '邮件' : '消息'}`
                      : syncError
                        ? '同步失败，本地列表未确认是最新结果'
                        : !overview
                          ? '本机还没有这个账号的缓存，点「同步」拉取文件夹与邮件'
                          : isEmail
                            ? '这个账号还没有可用的收件文件夹'
                            : isTempPhoneAccount
                              ? '暂无短信，新短信到达后会实时出现'
                              : '短信账号没有收件箱，可直接写短信发送'
                  }}
                </span>
                <div v-if="keyword.trim() || syncError" class="mb-rows__empty-actions">
                  <ReButton v-if="keyword.trim()" size="small" plain icon="Close" @click="clearKeyword">清空搜索</ReButton>
                  <ReButton v-else-if="syncError" size="small" plain icon="Refresh" :loading="syncing" @click="syncAll()">重新同步</ReButton>
                </div>
              </div>
            </template>
          </section>

          <!-- 第三栏：阅读 / 写信 -->
          <section class="mb-reader" v-show="!dense || mode !== 'list'">
            <!-- 页面模式下未选邮件时的占位 -->
            <div v-if="mode === 'list'" class="mb-state mb-state--block mb-reader-empty">
              <ReIcon name="Message" :size="18" />
              <span>{{ isEmail ? '从左侧选择一封邮件开始阅读' : '从左侧选择一条消息' }}</span>
            </div>
            <!-- ==================== 详情 ==================== -->
            <template v-else-if="mode === 'detail'">
              <!-- 阅读区工具条：Flectar desktop-mail-toolbar-height 64，按钮 36，间距 6，内边距 12 -->
              <div class="mb-reader-bar">
                <ReButton
                  layout="square"
                  size="large"
                  icon="ArrowLeft"
                  tip="返回列表"
                  aria-label="返回列表"
                  @click="backToList"
                />
                <span class="mb-title ellipsis" :title="activeMessage ? messageTitle(activeMessage) : ''">
                  {{ activeMessage ? messageTitle(activeMessage) : '' }}
                </span>
                <template v-if="activeMessage">
                  <ReButton v-if="isEmail" layout="square" size="large" icon="Message" tip="回复" aria-label="回复" @click="replyMessage" />
                  <ReButton v-if="isEmail" layout="square" size="large" icon="ChatLineRound" tip="回复全部" aria-label="回复全部" @click="replyAll" />
                  <ReButton v-if="isEmail" layout="square" size="large" icon="Share" tip="转发" aria-label="转发" @click="forwardMessage" />
                  <ReButton
                    v-if="detailOverview?.flaggable"
                    layout="square"
                    size="large"
                    :icon="activeMessage.flagged ? 'StarFilled' : 'Star'"
                    :tip="activeMessage.flagged ? '取消标星' : '标星'"
                    :aria-label="activeMessage.flagged ? '取消标星' : '标星'"
                    :loading="flagging"
                    @click="toggleFlag"
                  />
                  <ReButton v-if="detailArchiveFolder" layout="square" size="large" icon="Box" tip="归档" aria-label="归档" :loading="moving" @click="archiveMessage" />
                  <label v-if="detailOverview?.movable && detailMoveTargets.length" class="mb-move">
                    <span class="mb-sr">移动到文件夹</span>
                    <select class="mb-select" :value="''" :disabled="moving" @change="onMoveChange">
                      <option value="" disabled>移动到…</option>
                      <option v-for="folder in detailMoveTargets" :key="folder.key" :value="folder.key">
                        {{ folder.name }}
                      </option>
                    </select>
                  </label>
                  <ReButton
                    v-if="detailOverview?.modifiable"
                    layout="square"
                    size="large"
                    :icon="activeMessage.unread ? 'Message' : 'View'"
                    :tip="activeMessage.unread ? '标为已读' : '标为未读'"
                    :aria-label="activeMessage.unread ? '标为已读' : '标为未读'"
                    :loading="markingBusy"
                    @click="toggleSeen"
                  />
                  <ReButton
                    v-if="detailOverview?.deletable"
                    layout="square"
                    size="large"
                    icon="Delete"
                    type="danger"
                    tip="删除"
                    aria-label="删除"
                    :loading="deletingMessage"
                    @click="removeMessage"
                  />
                  <ReButton
                    v-if="detailOverview?.rawable"
                    layout="square"
                    size="large"
                    icon="Download"
                    tip="导出原文"
                    aria-label="导出原文"
                    :loading="exportingRaw"
                    @click="exportRaw"
                  />
                </template>
                <ReButton
                  v-if="overview?.sendable"
                  layout="square"
                  size="large"
                  icon="EditPen"
                  :tip="isEmail ? '写信' : '写短信'"
                  :aria-label="isEmail ? '写信' : '写短信'"
                  @click="startCompose()"
                />
              </div>

              <div v-if="loadingMessage" class="mb-state">
                <ReLoading :loading="true" :text="isEmail ? '正在读取邮件' : '正在读取消息'" />
              </div>

              <div v-else-if="activeMessage" class="mb-detail">
                <!-- 验证码横幅：识别到验证码时置顶展示，附复制与时效提示 -->
                <div v-if="detailCode" class="mb-code" :class="{ 'is-uncertain': !detailCodeConfirmed }">
                  <div class="mb-code-main">
                    <span class="mb-code-label">{{ detailCodeConfirmed ? '验证码' : '疑似验证码' }}</span>
                    <b class="mb-code-value">{{ detailCode }}</b>
                    <button
                      type="button"
                      class="mb-code-copy"
                      :class="{ 'is-copied': copiedCode === detailCode }"
                      @click="copyCode(detailCode)"
                    >
                      <ReIcon :name="copiedCode === detailCode ? 'Check' : 'CopyDocument'" :size="12" />
                      <span>{{ copiedCode === detailCode ? '已复制 ✓' : '复制' }}</span>
                    </button>
                  </div>
                  <span class="mb-code-expire" :class="{ 'is-out': codeRemainMs <= 0 }">{{ codeExpireText }}</span>
                </div>
                <!-- 会话手风琴（原版 ThreadMessageHeader accordion）：每封一个头，展开看正文；仅含已加载兄弟 -->
                <div v-if="threadSiblings.length > 1" class="mb-accordion">
                  <div
                    v-for="sibling in threadSiblings"
                    :key="rowKey(sibling)"
                    class="mb-accordion__item"
                    :class="{ 'is-open': rowKey(sibling) === rowKey(activeMessage) }"
                  >
                    <button
                      type="button"
                      class="mb-thread-head mb-thread-head--row"
                      :aria-expanded="rowKey(sibling) === rowKey(activeMessage)"
                      :aria-label="`${pickAddress(sibling.from)}，${formatFullTime(sibling.sentAt)}`"
                      @click="openThreadMessage(sibling)"
                    >
                      <span class="mb-thread-head__avatar" aria-hidden="true">{{ initialsOf(sibling as unknown as Record<string, unknown>) }}</span>
                      <span class="mb-thread-head__main">
                        <span class="mb-thread-head__sender">
                          <span class="mb-thread-head__from ellipsis" :title="sibling.from">{{ rowKey(sibling) === rowKey(activeMessage) ? (activeMessage.from || '—') : (sibling.from || '—') }}</span>
                          <span class="mb-thread-head__time">{{ formatTime(sibling.sentAt) }}</span>
                        </span>
                        <span class="mb-thread-head__detail ellipsis">{{ rowKey(sibling) === rowKey(activeMessage) ? threadDetailText : siblingPreviewOf(sibling) }}</span>
                      </span>
                      <ReIcon v-if="rowKey(sibling) === rowKey(activeMessage)" name="ArrowUp" :size="14" class="mb-thread-head__chev" />
                    </button>
                  </div>
                </div>
                <!-- 线程头：对齐 Flectar ThreadMessageHeader
                     （头像 38 / x 16、内容 x64、发件人行 23、明细行 24，总高 17+23+24=64；
                      点开发件人行展开明细（原版 details popup），正文紧跟其下） -->
                <div class="mb-thread-head" :class="{ 'is-open': detailOpen }">
                  <button
                    type="button"
                    class="mb-thread-head__hit"
                    :aria-expanded="detailOpen"
                    aria-label="展开邮件明细"
                    @click="detailOpen = !detailOpen"
                  >
                    <span class="mb-thread-head__avatar" aria-hidden="true">{{ initialsOf(activeMessage) }}</span>
                    <span class="mb-thread-head__main">
                      <span class="mb-thread-head__sender">
                        <span class="mb-thread-head__from ellipsis" :title="activeMessage.from">{{ activeMessage.from || '—' }}</span>
                        <span class="mb-thread-head__time">{{ formatTime(activeMessage.sentAt) }}</span>
                        <ReIcon :name="detailOpen ? 'ArrowUp' : 'ArrowDown'" :size="14" class="mb-thread-head__chev" />
                      </span>
                      <span class="mb-thread-head__detail ellipsis" :title="threadDetailText">
                        {{ threadDetailText }}
                      </span>
                    </span>
                  </button>
                </div>
                <dl v-if="detailOpen" class="mb-head">
                  <div><dt>{{ isEmail ? '发件人' : '发送号码' }}</dt><dd>{{ activeMessage.from || '—' }}</dd></div>
                  <div><dt>{{ isEmail ? '收件人' : '接收号码' }}</dt><dd>{{ activeMessage.to || '—' }}</dd></div>
                  <div v-if="activeMessage.cc"><dt>抄送</dt><dd>{{ activeMessage.cc }}</dd></div>
                  <div v-if="activeMessage.replyTo"><dt>回复至</dt><dd>{{ activeMessage.replyTo }}</dd></div>
                  <div>
                    <dt>时间</dt>
                    <dd>
                      {{ formatFullTime(activeMessage.sentAt) }}
                      <em v-if="(activeMessage.messageSize ?? -1) > 0" class="mb-size">· {{ fileSize(activeMessage.messageSize) }}</em>
                    </dd>
                  </div>
                  <div v-if="activeMessage.attachments?.length">
                    <dt>附件</dt>
                    <dd class="mb-attachments">
                      <div
                        v-for="file in activeMessage.attachments"
                        :key="`${file.index}-${file.name}`"
                        class="mb-attach"
                      >
                        <ReIcon :name="attachmentIcon(file)" :size="14" />
                        <span class="mb-attach-name" :title="file.name">{{ file.name }}</span>
                        <em v-if="(file.size ?? -1) >= 0" class="mb-attach-size">{{ fileSize(file.size) }}</em>
                        <ReButton
                          v-if="detailOverview?.attachable && file.index >= 0 && canPreviewAttachment(file)"
                          layout="square"
                          icon="View"
                          :tip="`预览 ${file.name}`"
                          @click="previewAttachment(file)"
                        />
                        <ReButton
                          v-if="detailOverview?.attachable && file.index >= 0"
                          layout="square"
                          icon="Download"
                          :tip="`下载 ${file.name}`"
                          :loading="downloadingIndex === file.index"
                          @click="downloadAttachment(file)"
                        />
                      </div>
                      <span v-if="!detailOverview?.attachable" class="mb-attach-tip">
                        该收信来源只提供附件名，暂不支持下载
                      </span>
                    </dd>
                  </div>
                </dl>

                <!-- HTML 邮件放沙箱 iframe（不执行脚本、不继承宿主样式），纯文本按原样折行 -->
                <iframe
                  v-if="activeMessage.contentType === 'html'"
                  class="mb-html"
                  sandbox=""
                  referrerpolicy="no-referrer"
                  :srcdoc="htmlDocument"
                ></iframe>
                <pre v-else class="mb-text">{{ activeMessage.content || activeMessage.preview || '（无正文）' }}</pre>
              </div>
            </template>

            <!-- ==================== 写信 ==================== -->
            <template v-else-if="mode === 'compose'">
              <div class="mb-toolbar">
                <button v-if="showFolderRail" type="button" class="mb-back" @click="backToList">
                  <ReIcon name="ArrowLeft" :size="14" />
                  <span>返回</span>
                </button>
                <span class="mb-title">写{{ isEmail ? '邮件' : '短信' }}</span>
              </div>

              <div class="mb-compose">
                <label class="mb-field">
                  <span class="mb-label">{{ isEmail ? '收件人' : '手机号' }}</span>
                  <input v-model="form.to" class="mb-input" :placeholder="isEmail ? 'a@example.com，多个用逗号分隔' : '接收短信的手机号'" />
                </label>
                <label v-if="isEmail" class="mb-field">
                  <span class="mb-label">抄送</span>
                  <input v-model="form.cc" class="mb-input" placeholder="可空，多个用逗号分隔" />
                </label>
                <label v-if="isEmail" class="mb-field">
                  <span class="mb-label">密送</span>
                  <input v-model="form.bcc" class="mb-input" placeholder="后端暂未支持密送" disabled />
                  <span class="mb-field__hint" title="后端暂未支持密送">未接入</span>
                </label>
                <label v-if="isEmail" class="mb-field">
                  <span class="mb-label">主题</span>
                  <input v-model="form.subject" class="mb-input" placeholder="邮件主题" />
                </label>
                <label v-if="isEmail" class="mb-field">
                  <span class="mb-label">正文格式</span>
                  <ReSegmented
                    :model-value="form.contentType"
                    :options="contentTypeOptions"
                    size="small"
                    aria-label="正文格式"
                    @update:model-value="setContentType"
                  />
                  <span class="mb-field__hint" title="HTML 正文才能注入阅读回执像素；纯文本按原文发送">HTML 才能计回执</span>
                </label>
                <label v-if="isEmail" class="mb-field">
                  <span class="mb-label">阅读回执</span>
                  <ReSegmented
                    :model-value="form.tracking ? 'on' : 'off'"
                    :options="trackingOptions"
                    size="small"
                    aria-label="阅读回执"
                    @update:model-value="setTracking"
                  />
                  <span
                    class="mb-field__hint"
                    :title="form.contentType === 'html'
                      ? '在正文尾部注入 1×1 像素，收件人打开邮件时回访本站并计数；很多邮箱默认不加载远程图片，未记录不等于未读'
                      : '纯文本正文不注入像素：先切到 HTML 正文'"
                  >{{ form.contentType === 'html' ? '像素 + 打开计数' : '纯文本不注入' }}</span>
                </label>
                <label v-if="!isEmail" class="mb-field">
                  <span class="mb-label">发送方式</span>
                  <ReSegmented v-model="form.smsMode" :options="smsModeOptions" size="small" aria-label="短信发送方式" />
                </label>
                <label v-if="!isEmail && form.smsMode === 'template'" class="mb-field">
                  <span class="mb-label">模板编码</span>
                  <input v-model="form.templateCode" class="mb-input" placeholder="运营商模板ID；留空使用账号默认模板" />
                </label>
                <label class="mb-field mb-field--body">
                  <span class="mb-label">正文</span>
                  <textarea
                    v-model="form.content"
                    class="mb-textarea"
                    rows="10"
                    :placeholder="isEmail ? '正文内容' : (form.smsMode === 'content' ? '短信内容，支持 ${变量} / {{变量}} 占位' : '可空；模板模式按运营商模板下发')"
                  ></textarea>
                </label>
                <label v-if="!isEmail" class="mb-field">
                  <span class="mb-label">参数</span>
                  <input v-model="form.smsParams" class="mb-input" placeholder='JSON，如 {"code":"123456"}；正文/模板参数里的 ${code} 会被替换' />
                </label>
                <label v-if="isEmail" class="mb-field">
                  <span class="mb-label">附件</span>
                  <input class="mb-input" placeholder="后端暂未支持附件发送" disabled />
                  <span class="mb-field__hint" title="后端暂未支持附件发送">未接入</span>
                </label>

                <div class="mb-compose-foot">
                  <span class="mb-sender">
                    发件账号：{{ overview?.address || account?.username || '—' }}
                    <em v-if="!overview?.sendable">（该账号未配置发信能力）</em>
                  </span>
                  <ReButton
                    v-if="overview?.draftable"
                    :loading="savingDraft"
                    @click="saveDraft"
                  >
                    存草稿
                  </ReButton>
                  <ReButton
                    type="primary"
                    :loading="sending"
                    :disabled="!overview?.sendable"
                    @click="submitSend"
                  >
                    发送
                  </ReButton>
                </div>
              </div>
            </template>
          </section>
        </div>
      </template>
  </div>
</template>

<script setup lang="ts">
/**
 * 邮箱收发 / 短信发信工作台。
 *
 * <p><b>为什么不是跳转网页版</b>：账号页「打开邮箱」要打开的是这个账号<b>真实</b>的
 * 收信箱 / 已发送，而不是邮箱服务商的登录页。邮件收信由后端收信 SPI（IMAP）直连；
 * 短信没有收件箱，只按账号凭据走 {@code MessagePush} 发信，因此这里没有 {@code window.open}。</p>
 *
 * <p>三种模式共用右侧主区：邮件列表（分页取信）→ 详情（HTML 放沙箱 iframe）→ 写信；
 * 短信默认直接进入写短信，发完仍留在写短信。</p>
 *
 * <p><b>缓存优先（2026-12-10 用户定版）</b>：进入只读 IndexedDB，点「同步」才建 IMAP
 * 连接；见 {@code composables/mailboxCache}。外层容器（侧栏账号列表、分栏拖拽）由
 * {@code MailboxView} 的 ReLayout 提供，本组件只负责「文件夹页签 + 列表 + 阅读区」。</p>
 */
import { computed, h, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { ElNotification } from 'element-plus';
import { message } from '@repo/core';
import { downloadBlob, getUserInfo } from '@repo/utils';
import ReButton from '@repo/ui/re-button';
import ReEmpty from '@repo/ui/re-empty';
import ReIcon from '@repo/ui/re-icon';
import ReLoading from '@repo/ui/re-loading';
import ReSegmented from '@repo/ui/re-segmented';
import RailScrollList from './RailScrollList.vue';
import ReTag from '@repo/ui/re-tag';

import {
  deleteMailboxMessage,
  downloadMailboxAttachment,
  downloadMailboxMessageRaw,
  flagMailboxMessage,
  getMailboxMessage,
  getMailboxOverview,
  listMailboxMessages,
  listMailboxTracking,
  listUnifiedMailboxMessages,
  markMailboxMessageSeen,
  moveMailboxMessage,
  saveMailboxDraft,
  sendMailboxMessage,
  type MailboxAttachment,
  type MailboxFolder,
  type MailboxMessage,
  type MailboxOverview,
  type MailTrackingRecord,
} from '../api/mailbox';
import type { SysAccount } from '../api/account';
import { confirmThen } from '../../shared/confirmThen';
import { copyText } from '../../shared/clipboard';
import { useAccountEvents } from '../composables/useAccountEvents';
import MailAccountBadge from './MailAccountBadge.vue';
import {
  pruneExpired,
  readCachedMessage,
  readCachedMessages,
  readCachedOverview,
  readSyncStamp,
  removeCachedMessage,
  stampSync,
  writeCachedMessages,
  writeCachedOverview,
} from '../composables/mailboxCache';

const props = defineProps<{
  account?: SysAccount | null;
  /** 统一收件箱模式：列表走聚合接口，详情/写动作按行 accountId 路由 */
  unified?: boolean;
  /** 登录页地址（兜底提示：IMAP/SMTP 连不通时可去网页版） */
  consoleUrl?: string;
  /** 紧凑模式：抽屉里列表与阅读区互斥切换；页面模式下两者并排 */
  dense?: boolean;
  /** 外部选中的文件夹（侧栏点击时传入；为空则用内部默认收件箱） */
  folder?: string;
  /** 侧栏折叠状态（工具栏 leading 图标按原版 sidebar-expand/collapse 切换） */
  sidebarCollapsed?: boolean;
  /** 侧栏主按钮触发写信的序号（变化时进入写信；0=未触发） */
  composeRequest?: number;
  /** 可见账号清单（统一模式按行 accountId 反查服务商徽标与备注） */
  accounts?: SysAccount[];
  /** 当前账号备注（展示在列表头，点击可编辑） */
  accountRemark?: string;
  /** 当前账号地址（subtitle，与备注一起展示） */
  accountAddress?: string;
}>();

const emit = defineEmits<{
  /** 收件箱未读数变化（外层用在索引行 / 页签角标上） */
  (e: 'unread', value: number): void;
  /** 文件夹清单变化（外层侧栏渲染） */
  (e: 'folders', value: MailboxFolder[]): void;
  /** 当前文件夹变化（外层侧栏高亮） */
  (e: 'folder-change', value: string): void;
  /** 工具栏 leading 折叠/展开侧栏（原版 mail_sidebar_collapsed） */
  (e: 'toggle-sidebar'): void;
  /** 请求编辑当前账号备注（外层弹窗与保存） */
  (e: 'edit-remark'): void;
}>();

/** 每页取多少封 */
const PAGE_SIZE = 20;

/** 概览 */
const overview = ref<MailboxOverview | null>(null);
/** 概览加载中 */
const loadingOverview = ref(false);
/** 文件夹 */
const folders = ref<MailboxFolder[]>([]);
/** 当前文件夹（服务端名） */
const activeFolder = ref('');
/** 列表 */
const messages = ref<MailboxMessage[]>([]);
/** 列表加载中 */
const loadingMessages = ref(false);
/** 是否还有更早的信 */
const hasMore = ref(false);
/** 搜索词 */
const keyword = ref('');
/** 主区模式 */
const mode = ref<'list' | 'detail' | 'compose'>('list');
/** 正在读取的邮件 */
const activeMessage = ref<MailboxMessage | null>(null);
/** 详情加载中 */
const loadingMessage = ref(false);
/** 发送中 */
const sending = ref(false);
/** 标记已读 / 未读进行中 */
const markingBusy = ref(false);
/** 批量标记全部已读进行中 */
const markingAll = ref(false);
/** 删除进行中 */
const deletingMessage = ref(false);
/** 列表搜索框（Ctrl+K 聚焦） */
const searchInput = ref<HTMLInputElement | null>(null);
/** 视图设置悬浮面板根元素（外部点击/Esc 关闭） */
const viewPanel = ref<HTMLElement | null>(null);
/** 视图设置面板是否展开 */
const viewPanelOpen = ref(false);

/** 阅读回执面板是否展开（最近 N 条回执 + 打开状态） */
const trackPanelOpen = ref(false);

/** 阅读回执记录 */
const trackingRows = ref<MailTrackingRecord[]>([]);

/** 回执是否在读取 */
const trackingLoading = ref(false);

/**
 * 读取当前账号的阅读回执（按发送时间倒序）。
 */
async function loadTracking(): Promise<void> {
  const accountId = props.account?.accountId || composeAccountId.value || '';
  if (!accountId) {
    trackingRows.value = [];
    return;
  }
  trackingLoading.value = true;
  try {
    trackingRows.value = (await listMailboxTracking(accountId, 20)) ?? [];
  } catch (e: any) {
    trackingRows.value = [];
    message.error(e?.message || '读取阅读回执失败');
  } finally {
    trackingLoading.value = false;
  }
}

/**
 * 展开 / 收起阅读回执面板（展开即拉一次最新数据）。
 */
function toggleTrackPanel(): void {
  trackPanelOpen.value = !trackPanelOpen.value;
  if (trackPanelOpen.value) {
    void loadTracking();
  }
}
/** 列表密度：comfortable 舒适 / compact 紧凑（对齐 Flectar 的列表密度偏好） */
const viewDensity = ref<'comfortable' | 'compact'>('comfortable');
/** 预览行数：0 = 不显示预览，1 / 2 行 */
const previewLines = ref<0 | 1 | 2>(1);
/** 密度选项 */
const densityOptions = [
  { label: '舒适', value: 'comfortable' },
  { label: '紧凑', value: 'compact' },
];
/** 预览行数选项 */
const previewLineOptions = [
  { label: '关', value: 0 },
  { label: '1 行', value: 1 },
  { label: '2 行', value: 2 },
];

/**
 * 视图偏好的本机存储键（按用户隔离，跨会话记忆）。
 *
 * @returns localStorage 键
 */
function viewPrefKey(): string {
  const info = getUserInfo<{ userId?: string | number; sysUserId?: string | number }>();
  const uid = String(info?.userId ?? info?.sysUserId ?? 'anonymous');
  return `koi-account-mailbox-view:${uid}`;
}

/**
 * 读取视图偏好（缺失或损坏时保持默认值，不阻断页面）。
 */
function loadViewPrefs(): void {
  try {
    const raw = localStorage.getItem(viewPrefKey());
    if (!raw) {
      return;
    }
    const saved = JSON.parse(raw) as { density?: string; previewLines?: number };
    if (saved.density === 'compact' || saved.density === 'comfortable') {
      viewDensity.value = saved.density;
    }
    const lines = Number(saved.previewLines);
    if (lines === 0 || lines === 1 || lines === 2) {
      previewLines.value = lines as 0 | 1 | 2;
    }
  } catch {
    // 偏好损坏不影响收发：保留默认值即可
  }
}

/**
 * 保存视图偏好。
 */
function saveViewPrefs(): void {
  try {
    localStorage.setItem(viewPrefKey(), JSON.stringify({
      density: viewDensity.value,
      previewLines: previewLines.value,
    }));
  } catch {
    // 隐私模式/配额满时静默跳过
  }
}

/**
 * 设置列表密度。
 *
 * @param value 密度值
 */
function setDensity(value: string | number | boolean): void {
  viewDensity.value = value === 'compact' ? 'compact' : 'comfortable';
  saveViewPrefs();
}

/**
 * 设置预览行数。
 *
 * @param value 行数
 */
function setPreviewLines(value: string | number | boolean): void {
  const lines = Number(value);
  previewLines.value = (lines === 0 || lines === 1 || lines === 2 ? lines : 1) as 0 | 1 | 2;
  saveViewPrefs();
}
/** 当前勾选的邮件 id（vxe 的 reserve 会跨页保留，因此这里是全量已选集合；统一模式下带账号前缀） */
const selectedIds = ref<Set<string>>(new Set());
/** 逐账号概览缓存（统一模式行动作的能力位与文件夹按所属账号取） */
const accountOverviews = ref<Record<string, MailboxOverview>>({});
/** 统一收件箱取信失败的账号（只提示不中断其余账号） */
const unifiedFailures = ref<string[]>([]);
/** 批量操作进行中 */
const batchBusy = ref(false);
/** 正在同步（唯一会主动建 IMAP 连接的入口） */
const syncing = ref(false);
/** 最近一次同步/取信失败原因（常驻到下一次成功或手动重试；不把旧列表冒充已同步） */
const syncError = ref('');
/** 当前文件夹上次同步时间（毫秒）；null 表示本机还没同步过 */
const lastSyncAt = ref<number | null>(null);
/** 收到新邮件推送但还没同步 */
const pendingPush = ref(false);
/** 只看未读（工具栏开关；进入时若收件箱有未读则默认打开） */
const onlyUnread = ref(false);
/** 搜索筛选（原版 search_filter：All mail/Unread/Starred/Has attachments；Unread 与 onlyUnread 同源，Starred/附件本地过滤已加载行） */
const searchFilter = ref<'all' | 'unread' | 'read' | 'starred' | 'attachments'>('all');
/** 排序：最旧在前（原版 oldest-first，仅本地已加载行重排，不发新请求） */
const oldestFirst = ref(false);
/** 筛选面板是否展开（原版 filter 弹出层） */
const filterOpen = ref(false);
/** 首屏是否已按「未读优先」加载过（翻页与刷新都不再重排） */
const preferUnread = ref(true);

/** 写信表单（bcc 仅占位：后端未支持密送，发送时不提交） */
const form = reactive({
  to: '',
  cc: '',
  bcc: '',
  subject: '',
  content: '',
  templateCode: '',
  /** 正文格式：纯文本 / HTML（阅读回执只在 HTML 正文里注入像素） */
  contentType: 'text' as 'text' | 'html',
  /** 是否请求阅读回执（HTML 邮件才生效） */
  tracking: true,
  /** 短信发送方式：template = 模板 ID，content = 自有内容 */
  smsMode: 'template' as 'template' | 'content',
  /** 短信参数（JSON）：内容里的 ${x}/{{x}} 与模板参数都用它填充 */
  smsParams: '',
});
/** 短信发送方式选项（邮件不适用） */
const smsModeOptions = [
  { label: '模板ID', value: 'template' },
  { label: '自有内容', value: 'content' },
];
/** 写信发件账号（单账号模式用当前账号；统一模式回复默认用原邮件所属账号） */
const composeAccountId = ref('');

/** 是否邮件账号（统一模式下恒为邮件聚合，短信不进统一收件箱） */
const isEmail = computed(() => props.unified ? true : props.account?.kind === 'EMAIL');

/** 是否手机号收信箱账号（临时 / 常规：只收短信的收信箱，无发送能力） */
const isTempPhoneAccount = computed(() => props.unified ? false : (props.account?.kind === 'TEMP_PHONE' || props.account?.kind === 'PHONE'));

/** 正文格式选项（阅读回执只在 HTML 正文里注入像素） */
const contentTypeOptions = [
  { label: '纯文本', value: 'text' },
  { label: 'HTML', value: 'html' },
];

/** 阅读回执选项 */
const trackingOptions = [
  { label: '开启', value: 'on' },
  { label: '关闭', value: 'off' },
];

/**
 * 切换正文格式。
 *
 * @param value 分段值（text / html）
 */
function setContentType(value: string | number | boolean): void {
  form.contentType = value === 'html' ? 'html' : 'text';
}

/**
 * 切换是否请求阅读回执。
 *
 * @param value 分段值（on / off）
 */
function setTracking(value: string | number | boolean): void {
  form.tracking = value === 'on';
}

/**
 * 把纯文本正文转成 HTML（保留换行并转义标签）。
 *
 * <p>用户直接输入的正文往往没有标签；原样当 HTML 发会把换行吃掉。只有内容里
 * 已经出现标签时才按 HTML 原样发送，避免二次转义破坏用户手写的邮件。</p>
 *
 * @param text 正文
 * @returns HTML 正文
 */
function htmlBody(text: string): string {
  if (/<[a-z!/]/i.test(text)) {
    return text;
  }
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<div style="white-space:pre-wrap;font-family:inherit">${escaped}</div>`;
}

/** 行的账号标识：统一行带 accountId，单账号行沿用当前账号 */
function rowAccountId(msg: MailboxMessage | null | undefined): string {
  return String(msg?.accountId || props.account?.accountId || '');
}

/** 行的操作文件夹：统一行用其 folder（聚合默认 INBOX），否则当前文件夹 */
function rowFolder(msg: MailboxMessage | null | undefined): string {
  return String(msg?.folder || activeFolder.value || 'INBOX');
}

/** 复合行键（统一模式下不同账号 id 可能重复，必须带账号前缀） */
function rowKey(msg: MailboxMessage): string {
  const accountId = String(msg?.accountId || '');
  return accountId ? `${accountId}::${msg.id}` : String(msg.id);
}

/** 统一模式按行 accountId 反查账号（服务商徽标 / 备注用；查不到返回 null，不回退伪造数据） */
function accountOf(msg: MailboxMessage | null | undefined): SysAccount | null {
  const accountId = String(msg?.accountId || '');
  if (!accountId) return null;
  return (props.accounts ?? []).find(item => item.accountId === accountId) ?? null;
}

/** 列表头的账号标题：备注 + 名称 + 地址（点击可编辑备注） */
const accountHeading = computed(() => {
  const name = props.account?.name || props.account?.username || '';
  const remark = (props.accountRemark || '').trim();
  const address = (props.accountAddress || props.account?.username || '').trim();
  return [remark, name, address && address !== name ? `<${address}>` : ''].filter(Boolean).join(' · ');
});

/** 详情能用的概览（统一模式按所属账号取缓存，单账号用当前概览） */
function overviewOf(msg: MailboxMessage | null | undefined): MailboxOverview | null {
  const accountId = rowAccountId(msg);
  if (props.unified) return accountOverviews.value[accountId] ?? null;
  return overview.value;
}

/** 统一模式下按需拉取并缓存某账号概览（供归档/删除等能力位判断） */
async function ensureOverview(accountId: string): Promise<MailboxOverview | null> {
  if (!accountId) return null;
  const cached = accountOverviews.value[accountId];
  if (cached) return cached;
  try {
    const data = await getMailboxOverview(accountId);
    if (data) accountOverviews.value = { ...accountOverviews.value, [accountId]: data };
    return data;
  } catch {
    return null;
  }
}

/** 是否显示文件夹轨：短信没有收件箱，只有真的返回收信文件夹才显示 */
const showFolderRail = computed(() => isEmail.value || folders.value.length > 0);

/** 首次概览是否已决定默认模式（静默刷新不把正在写的短信顶回列表） */
const autoComposeDone = ref(false);

/** 列表 / 详情标题：邮件用主题，短信没有主题，用内容摘要 */
function messageTitle(msg: MailboxMessage): string {
  return isEmail.value
    ? (msg.subject || '（无主题）')
    : (msg.subject || msg.preview || '（无内容）');
}

/** 当前文件夹展示名 */
const activeFolderName = computed(() => {
  if (props.unified) return '统一收件箱';
  const found = folders.value.find(folder => folder.key === activeFolder.value)?.name;
  if (found) return found;
  return isEmail.value ? '收件箱' : '短消息';
});

/** 附件个数（列表行只有 hasAttachment 时回落 1） */
function attachCountOf(row: MailboxMessage): number {
  const n = row.attachments?.length ?? 0;
  return n > 0 ? n : (row.hasAttachment ? 1 : 0);
}

/** 附件计数提示（个数 + 名称；取不到字节数不编造大小） */
function attachCountText(row: MailboxMessage): string {
  const n = attachCountOf(row);
  const names = (row.attachments ?? []).map(item => item.name).filter(Boolean);
  return names.length ? `${n} 个附件：${names.join('、')}` : `${n} 个附件`;
}

/** 当前详情的概览（统一模式按所属账号取，单账号用当前概览） */
const detailOverview = computed(() => overviewOf(activeMessage.value));
/** 当前详情可移动的目标文件夹（按所属账号概览过滤当前文件夹） */
const detailMoveTargets = computed(() => {
  const all = detailOverview.value?.folders ?? folders.value;
  const current = rowFolder(activeMessage.value);
  return all.filter(folder => folder.key !== current);
});
/** 当前详情的归档文件夹（按所属账号概览） */
const detailArchiveFolder = computed(() => {
  const all = detailOverview.value?.folders ?? folders.value;
  return all.find(folder => folder.role === 'ARCHIVE');
});

/** 同步状态文案 */
const lastSyncText = computed(() => {
  if (syncing.value) return '同步中…';
  if (!lastSyncAt.value) return '本机尚无缓存';
  return `上次同步 ${formatTime(lastSyncAt.value)}`;
});

/** 工具栏下常驻同步状态：无错误且无新推送时只在同步中/无缓存/有同步水位时占位，避免长期多一行 */
const syncStatusVisible = computed(() => Boolean(syncError.value || syncing.value || pendingPush.value || lastSyncAt.value));
const syncStatusText = computed(() => {
  if (syncError.value) return `同步失败：${syncError.value}`;
  if (syncing.value) return '同步中，正在连接收信服务…';
  if (pendingPush.value) return `有新${isEmail.value ? '邮件' : '消息'}，尚未同步`;
  return lastSyncText.value;
});

/** 列表空态文案：没同步过 ≠ 没有邮件；搜索/未读过滤无结果也要明确说清是过滤态 */
const emptyText = computed(() => {
  if (syncError.value && keyword.value.trim()) return `同步失败且未找到“${keyword.value.trim()}”`;
  if (syncError.value) return '同步失败，本地列表未确认是最新结果';
  if (keyword.value.trim()) return `没有匹配“${keyword.value.trim()}”的${isEmail.value ? '邮件' : '消息'}`;
  if (onlyUnread.value) return isEmail.value ? '这个文件夹没有未读邮件' : '没有未读消息';
  if (!lastSyncAt.value) return '本机还没有这个文件夹的缓存，点「同步」拉取';
  return isEmail.value ? '这个文件夹没有邮件' : '没有短消息';
});

/** 空态唯一主动作：按当前状态只给一个可执行下一步，避免多个按钮互相误导 */
const emptyAction = computed<'sync' | 'clear-search' | 'retry-sync' | 'clear-unread' | ''>(() => {
  if (keyword.value.trim()) return 'clear-search';
  if (syncError.value) return 'retry-sync';
  if (onlyUnread.value) return 'clear-unread';
  if (!lastSyncAt.value) return 'sync';
  return '';
});

/**
 * 是否没有可读的收件文件夹。
 *
 * <p>邮箱没配 IMAP、短信部署没注册收信实现时，后端概览会回 {@code supported=false} 且
 * {@code folders} 为空。此时不该再渲染一张空表格（用户会以为「真的没信」），
 * 而应直说这个账号没有收件箱；发信能力是独立的，写信入口照旧可用。</p>
 */
const inboxUnavailable = computed(() => props.unified ? false : !activeFolder.value);

/** 当前文件夹的未读数（收件箱角色优先，回退到第一个文件夹） */
const folderUnread = computed(() => {
  const inbox = folders.value.find(folder => folder.role === 'INBOX')
    ?? folders.value.find(folder => folder.key === activeFolder.value);
  return Number(inbox?.unread ?? 0) || 0;
});

/** 进入后是否真的按「未读优先」排了序（用于工具栏提示） */
const unreadFirstActive = computed(() => preferUnread.value && !onlyUnread.value && folderUnread.value > 0);

/** 筛选选项（原版 WorkspaceSearchToolbar.filters 四项） */
const filterOptions = [
  { label: '全部邮件', value: 'all' as const },
  { label: '未读', value: 'unread' as const },
  { label: '已读', value: 'read' as const },
  { label: '已标星', value: 'starred' as const },
  { label: '带附件', value: 'attachments' as const },
];

/** 筛选是否激活（工具栏图标点亮口径，原版 filter-active） */
const filterActive = computed(() => searchFilter.value !== 'all' || oldestFirst.value);

/** 当前筛选参数（统一走服务端：未读 / 已标星 / 带附件 / 最旧在前） */
function currentQueryParams() {
  return {
    unreadOnly: onlyUnread.value || undefined,
    readOnly: searchFilter.value === 'read' ? true : undefined,
    flaggedOnly: searchFilter.value === 'starred' ? true : undefined,
    attachmentOnly: searchFilter.value === 'attachments' ? true : undefined,
    oldestFirst: oldestFirst.value || undefined,
  };
}

/** 切换搜索筛选：四项全部走服务端（unreadOnly / flaggedOnly / attachmentOnly）；统一模式无单账号缓存，直接同步取数 */
function setSearchFilter(value: 'all' | 'unread' | 'read' | 'starred' | 'attachments'): void {
  searchFilter.value = value;
  onlyUnread.value = value === 'unread';
  mode.value = 'list';
  activeMessage.value = null;
  syncError.value = '';
  void syncMessages(false);
}

/** 切换排序：走服务端 oldestFirst 从头分页，不再只重排已加载行 */
function toggleOldestFirst(): void {
  oldestFirst.value = !oldestFirst.value;
  mode.value = 'list';
  activeMessage.value = null;
  syncError.value = '';
  void syncMessages(false);
}

/** 日期分组行（原版 group-title：Today/Yesterday/This week/Last week/This month/Last month/Earlier） */
function groupTitleOf(at?: number | null): string {
  if (!at) return '更早';
  const d = new Date(at);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.floor((startOfDay(now) - startOfDay(d)) / 86400000);
  if (diffDays <= 0) return '今天';
  if (diffDays === 1) return '昨天';
  if (diffDays < 7) return '本周';
  if (diffDays < 14) return '上周';
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return '本月';
  if (diffDays < 62) return '上月';
  return '更早';
}

/**
 * 会话归并：把「回复的回复」收进同一会话。
 *
 * <p>后端只给每条消息的直接父级（{@code In-Reply-To}，缺失时回落自身
 * {@code Message-ID}），前端沿父链走到根得到会话根 id。只对**已加载**的邮件生效：
 * IMAP 没有本地索引，跨页拼出完整会话需要对每封做一次 SEARCH，代价太高。</p>
 */
const threadRoots = computed(() => {
  const parent = new Map<string, string>();
  for (const msg of messages.value) {
    if (msg.messageId && msg.threadKey && msg.threadKey !== msg.messageId) {
      parent.set(msg.messageId, msg.threadKey);
    }
  }
  const roots = new Map<string, string>();
  for (const msg of messages.value) {
    let key = msg.threadKey || msg.messageId || msg.id;
    const seen = new Set<string>();
    while (parent.has(key) && !seen.has(key)) {
      seen.add(key);
      key = parent.get(key) as string;
    }
    roots.set(rowKey(msg), key);
  }
  return roots;
});

/** 每个会话根下的邮件数 */
const threadCounts = computed(() => {
  const counts = new Map<string, number>();
  for (const root of threadRoots.value.values()) {
    counts.set(root, (counts.get(root) ?? 0) + 1);
  }
  return counts;
});

/** 当前邮件的同会话成员（按时间升序）；少于 2 封不展示 */
const threadSiblings = computed(() => {
  const current = activeMessage.value;
  if (!current) return [] as MailboxMessage[];
  const root = threadRoots.value.get(rowKey(current));
  if (!root || (threadCounts.value.get(root) ?? 0) < 2) return [] as MailboxMessage[];
  return messages.value
    .filter(msg => threadRoots.value.get(rowKey(msg)) === root)
    .slice()
    .sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0));
});

/**
 * 列表行所属会话的邮件数（≤1 表示单独一封，不显示角标）。
 *
 * @param row 行数据
 */
function threadCountOf(row: Record<string, unknown>): number {
  const root = threadRoots.value.get(rowKey(row as unknown as MailboxMessage));
  return root ? (threadCounts.value.get(root) ?? 0) : 0;
}

/**
 * 打开会话里的另一封邮件（模板里需要把类型收窄成行记录）。
 *
 * @param msg 邮件
 */
function openThreadMessage(msg: MailboxMessage): void {
  void openMessage(msg as unknown as Record<string, unknown>);
}

/** 未读数上报外层（索引行 / 页签角标） */
watch(folderUnread, value => emit('unread', value), { immediate: true });

/** 兜底链接文案：邮箱叫网页版邮箱，短信是服务商控制台 */
const consoleLabel = computed(() => (isEmail.value ? '网页版邮箱' : '服务商控制台'));

/**
 * HTML 邮件的沙箱文档。
 *
 * <p>邮件正文是外部内容：直接 {@code v-html} 会把脚本带进宿主页面，
 * 因此整段塞进 {@code sandbox=""} 的 iframe（禁脚本、禁表单、禁同源），
 * 只保留排版与图片。</p>
 */
const htmlDocument = computed(() => {
  const message = activeMessage.value;
  const body = inlineImagesOf(message?.content || message?.preview || '', message?.inlineImages);
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    '<meta name="referrer" content="no-referrer"><base target="_blank">',
    '<style>html,body{margin:0;padding:0;background:#fff;color:#1f2329;',
    "font:14px/1.7 -apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;}",
    'body{padding:16px 20px;word-break:break-word;}img{max-width:100%;height:auto;}',
    'table{max-width:100%;border-collapse:collapse;}a{color:#1877ff;}</style>',
    '</head><body>',
    body,
    '</body></html>',
  ].join('');
});

/**
 * 把正文里的 {@code cid:} 引用换成内嵌 data URI。
 *
 * <p>邮件内嵌图（logo、签名图）以 Content-ID 引用，脱离邮件环境后
 * {@code cid:} 无法解析，全部显示成裂图。后端取详情时已把可用的内嵌图转成
 * data URI（带体积上限），这里只做替换；超限没带的保留原引用，表现为单张裂图。</p>
 *
 * @param html   正文 HTML
 * @param images Content-ID → data URI
 * @returns 替换后的 HTML
 */
function inlineImagesOf(html: string, images?: Record<string, string> | null): string {
  if (!html || !images) return html;
  const lookup = (raw: string): string | undefined => {
    let cid = raw;
    try {
      cid = decodeURIComponent(raw);
    } catch {
      cid = raw;
    }
    return images[cid.replace(/^<|>$/g, '')] ?? images[raw];
  };
  return html
    .replace(/(src|background)\s*=\s*(["'])cid:([^"']+)\2/gi, (whole, attr: string, quote: string, cid: string) => {
      const data = lookup(cid);
      return data ? `${attr}=${quote}${data}${quote}` : whole;
    })
    .replace(/url\(\s*(["']?)cid:([^)"']+)\1\s*\)/gi, (whole, _quote: string, cid: string) => {
      const data = lookup(cid);
      return data ? `url(${data})` : whole;
    });
}

/** 账号变化（含首次挂载）时重置并加载；统一模式不依赖当前账号 */
watch(
  () => [props.account?.accountId || '', props.unified ? 'unified' : 'single'] as const,
  ([accountId, modeFlag]) => {
    mode.value = 'list';
    autoComposeDone.value = false;
    messages.value = [];
    activeMessage.value = null;
    selectedIds.value = new Set();
    keyword.value = '';
    syncError.value = '';
    unifiedFailures.value = [];
    viewPanelOpen.value = false;
    // 每次进入都从「全量 + 未读优先」开始，避免上次的筛选把新邮件藏起来
    onlyUnread.value = false;
    preferUnread.value = true;
    resetForm();
    if (modeFlag === 'unified') {
      overview.value = null;
      folders.value = [];
      activeFolder.value = 'INBOX';
      return;
    }
    if (!accountId) {
      overview.value = null;
      folders.value = [];
      activeFolder.value = '';
      return;
    }
    // 进工作台只读本地缓存：不自动建 IMAP 连接，用户点「同步」才拉远程
    void loadFromCache();
    void pruneExpired();
  },
  { immediate: true },
);

// 侧栏切换文件夹：只读该文件夹缓存，不自动建连（同步仍由按钮触发）
watch(
  () => props.folder,
  key => {
    const next = String(key ?? '').trim();
    if (!next || next === activeFolder.value) return;
    activeFolder.value = next;
    mode.value = 'list';
    activeMessage.value = null;
    syncError.value = '';
    viewPanelOpen.value = false;
    void loadCachedMessages();
  },
);

// 侧栏主按钮触发写信：外部序号变化时进入写信（仅当后端允许发信）
watch(
  () => props.composeRequest,
  async seq => {
    if (!seq) return;
    if (props.unified) {
      startCompose();
      return;
    }
    if (overview.value?.sendable) startCompose();
  },
);

/**
 * 切回浏览器标签时提示有新内容（不自动请求远程）。
 *
 * <p>策略（2026-12-10 用户定版）：进入工作台只读本地缓存，只有点「同步」
 * 才拉远程；切标签这类隐式动作只点亮提示，不偷偷建 IMAP 连接。</p>
 */
function onVisibilityChange(): void {
  if (document.visibilityState === 'visible' && props.account?.accountId) {
    pendingPush.value = true;
  }
}

/** 抽屉打开期间监听账号页统一 SSE：该账号有新邮件 / 新短信到达时点亮同步提示 */
let unsubMailboxPush: (() => void) | null = null;

/**
 * 处理新邮件 / 新短信推送：只关心当前打开的账号。
 *
 * @param msg SSE 消息（{@code data} 含 accountId）
 */
function onMailboxPush(msg: { data?: unknown }): void {
  const payload = (msg?.data || {}) as { accountId?: string };
  if (payload.accountId && payload.accountId === props.account?.accountId) {
    // 不自动拉远程：只标记「有新邮件」，由用户点「同步」决定何时建连
    pendingPush.value = true;
    // 推送联动：新邮件/短信里若带验证码，直接弹通知提供一键复制（收码场景的最短路径）
    void notifyIncomingCode();
  }
}

/** 最近一次弹过验证码通知的消息 id：同一条消息只提醒一次 */
let lastCodeNotifyId = '';

/**
 * 新邮件 / 新短信到达时拉一次收件箱最新几条，检测验证码并弹通知。
 *
 * <p>独立于「同步」按钮：用户停在详情/写信页时列表不会刷新，
 * 列表不一定被刷新，这里自己拉一次才能保证通知及时。失败静默，
 * 不与列表刷新抢错误提示。</p>
 */
async function notifyIncomingCode(): Promise<void> {
  const account = props.account;
  if (!account?.accountId) return;
  try {
    const rows = await listMailboxMessages(account.accountId, {
      folder: activeFolder.value || 'INBOX',
      limit: 5,
      offset: 0,
    });
    const latest = (rows ?? []).find(row => extractVerificationCode(row));
    if (!latest) return;
    const code = extractVerificationCode(latest);
    if (!code || latest.id === lastCodeNotifyId) return;
    lastCodeNotifyId = latest.id;
    const confirmed = isConfirmedCode(latest);
    ElNotification({
      title: `${isEmail.value ? '新邮件' : '新短信'}含${confirmed ? '验证码' : '疑似验证码'}`,
      message: h('div', { style: 'display:flex;align-items:center;gap:10px;' }, [
        h(
          'b',
          {
            style:
              'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:18px;letter-spacing:0.08em;color:var(--brand-500);user-select:all;',
          },
          code,
        ),
        h(
          'button',
          {
            type: 'button',
            style:
              'border:1px solid var(--brand-300);border-radius:999px;background:transparent;color:var(--brand-500);font-size:12px;line-height:1.4;padding:2px 10px;cursor:pointer;',
            onClick: () => {
              void copyCode(code);
            },
          },
          '复制',
        ),
      ]),
      type: 'success',
      duration: 15000,
    });
  } catch {
    // 静默：验证码提醒失败不打扰用户，列表刷新照常
  }
}

/* ---------- 推送连接状态：SSE 掉线时给出可见提示，不再静默 ---------- */

/** SSE 连接状态（模块级单例共享的响应式 ref，账号页所有组件看到同一个值） */
const sseConnected = useAccountEvents().connected;

/** 是否曾经连上过：区分「还没连上」与「连上后掉线」，避免抽屉刚打开的连接间隙误报 */
const sseEverConnected = ref(sseConnected.value);
watch(sseConnected, value => {
  if (value) sseEverConnected.value = true;
});

/** 推送断线中：曾连上但当前已断（自动重连进行中，或重连次数用尽后放弃） */
const pushOffline = computed(() => sseEverConnected.value && !sseConnected.value);

/**
 * 手动重连推送：SSE 自动重连放弃后（连满次数上限）给用户一个手动口子。
 *
 * <p>重连与刷新消息一起做：不管推送通没通，先把当前文件夹拉到最新。</p>
 */
function reconnectPush(): void {
  if (!sseConnected.value) {
    try {
      useAccountEvents().connect();
    } catch {
      /* 连接失败由 SSE 层自行记录，不打断刷新 */
    }
  }
  void reload();
}

/**
 * 焦点是否在输入类元素里（此时不接管单键快捷键）。
 *
 * @param target 事件目标
 */
function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = (el.tagName || '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
}

/**
 * 清空搜索并回到当前文件夹的本地缓存全量。
 *
 * <p>搜索框清空不能只清输入值：列表仍停在上一轮服务端关键词结果上会误导。
 * 因此清词后立即按缓存重筛，不发远程请求（与进入工作台同一口径）。</p>
 */
function clearKeyword(): void {
  keyword.value = '';
  syncError.value = '';
  if (props.unified) {
    void syncMessages(false);
  } else {
    void loadCachedMessages();
  }
  searchInput.value?.focus();
}

/**
 * 开合视图设置悬浮面板。
 *
 * <p>按钮点击只负责开合；外部点击与 Esc 在文档层关闭，避免面板推挤列表后
 * 用户还要再点一次小齿轮才能收起。</p>
 */
function toggleViewPanel(): void {
  viewPanelOpen.value = !viewPanelOpen.value;
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!viewPanelOpen.value) return;
  const target = event.target as HTMLElement | null;
  if (target?.closest('.mb-view-panel, .mb-view-toggle')) return;
  viewPanelOpen.value = false;
}

/**
 * 列表内上下移动选中（对齐 Flectar 的 ↑/↓）。
 *
 * @param delta 方向：1 下一封、-1 上一封
 */
function moveSelection(delta: number): void {
  if (!messages.value.length) return;
  const currentKey = activeMessage.value ? rowKey(activeMessage.value) : '';
  const index = currentKey ? messages.value.findIndex(item => rowKey(item) === currentKey) : -1;
  const next = Math.min(messages.value.length - 1, Math.max(0, index + delta));
  const row = messages.value[next];
  if (!row || rowKey(row) === currentKey) return;
  void openMessage(row as unknown as Record<string, unknown>);
}

/**
 * 键盘操作（对齐 Flectar Shortcuts）。
 *
 * <p>{@code Ctrl/⌘+K} 聚焦搜索、{@code ↑/↓} 上下选信、{@code A} 归档、
 * {@code Delete/Backspace} 删除；输入类元素内全部让位给原生行为。</p>
 *
 * @param event 键盘事件
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && trackPanelOpen.value) {
    trackPanelOpen.value = false;
    return;
  }
  if (event.key === 'Escape' && viewPanelOpen.value) {
    viewPanelOpen.value = false;
    return;
  }
  if (isTypingTarget(event.target)) return;
  const ctrl = event.ctrlKey || event.metaKey;
  if (ctrl && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    searchInput.value?.focus();
    searchInput.value?.select();
    return;
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveSelection(1);
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveSelection(-1);
    return;
  }
  if (event.key.toLowerCase() === 'a' && !ctrl && !event.altKey) {
    if (!activeMessage.value) return;
    event.preventDefault();
    void archiveMessage();
    return;
  }
  if (!ctrl && (event.key === 'Delete' || event.key === 'Backspace')) {
    if (!activeMessage.value) return;
    event.preventDefault();
    void removeMessage();
  }
}

onMounted(() => {
  loadViewPrefs();
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('keydown', onKeydown);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  const events = useAccountEvents();
  const unsubs = [
    events.subscribe('account', 'new-mail', onMailboxPush),
    events.subscribe('account', 'new-sms', onMailboxPush),
  ];
  unsubMailboxPush = () => unsubs.forEach(fn => fn?.());
  // 验证码时效倒计时：一秒一跳，仅组件存活期内运行
  codeTickTimer = setInterval(() => {
    nowTick.value = Date.now();
  }, 1000);
});
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange);
  document.removeEventListener('keydown', onKeydown);
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
  unsubMailboxPush?.();
  unsubMailboxPush = null;
  if (codeTickTimer) {
    clearInterval(codeTickTimer);
    codeTickTimer = null;
  }
  if (copiedTimer) {
    clearTimeout(copiedTimer);
    copiedTimer = null;
  }
});

/**
 * 切换「只看未读」（与 searchFilter=unread 同源）。
 */
async function toggleOnlyUnread(): Promise<void> {
  onlyUnread.value = !onlyUnread.value;
  searchFilter.value = onlyUnread.value ? 'unread' : 'all';
  mode.value = 'list';
  activeMessage.value = null;
  syncError.value = '';
  await syncMessages(false);
}

/**
 * 手动同步：拉概览与当前文件夹。
 *
 * <p>这是**唯一**会主动建立 IMAP 连接的入口（另有打开单封邮件时按需取详情）。
 * 进工作台、切文件夹、切标签都只读本地缓存。</p>
 *
 * @param quiet 静默刷新（不显示加载态、不弹错误，用于写操作后刷新）
 */
async function syncAll(quiet = false): Promise<void> {
  if (syncing.value) return;
  if (props.unified) {
    syncing.value = true;
    syncError.value = '';
    try {
      await syncMessages(quiet);
      pendingPush.value = false;
    } catch (e: any) {
      const reason = e?.message || '同步统一收件箱失败';
      if (!quiet) {
        syncError.value = reason;
        message.error(reason);
      }
    } finally {
      syncing.value = false;
    }
    return;
  }
  const account = props.account;
  if (!account?.accountId || syncing.value) return;
  syncing.value = true;
  syncError.value = '';
  if (!quiet && !overview.value) loadingOverview.value = true;
  try {
    const data = await getMailboxOverview(account.accountId);
    applyOverview(data);
    // 概览缓存只是离线兜底，不能阻塞取信：后台写，不 await（IndexedDB 挂起时同步照常推进）
    if (data) void writeCachedOverview(account.accountId, data);
    await syncMessages(quiet);
    pendingPush.value = false;
  } catch (e: any) {
    const reason = e?.message || (isEmail.value ? '同步邮箱失败' : '同步短信失败');
    if (!quiet) {
      syncError.value = reason;
      message.error(reason);
    }
  } finally {
    syncing.value = false;
    if (!quiet) loadingOverview.value = false;
  }
}

/** 兼容旧调用名：刷新即同步（保留给写操作后的刷新调用点） */
async function reload(quiet = false): Promise<void> {
  await syncAll(quiet);
}

/**
 * 应用概览（远程或缓存），并确定当前文件夹。
 *
 * @param data 概览
 */
function applyOverview(data: MailboxOverview | null): void {
  overview.value = data;
  folders.value = data?.folders ?? [];
  // 后端概览 folders 为空但 supported=true 时（IMAP 账号常见），默认落到 INBOX，
  // 否则 syncMessages 会因 activeFolder 为空直接返回、永远不发取信请求。
  if (isEmail.value && data?.supported && !folders.value.length) {
    folders.value = [{ key: 'INBOX', name: '收件箱', role: 'INBOX' } as MailboxFolder];
  }
  emit('folders', folders.value);
  if (!folders.value.some(folder => folder.key === activeFolder.value)) {
    const inbox = folders.value.find(folder => folder.role === 'INBOX');
    activeFolder.value = inbox?.key || folders.value[0]?.key || '';
    emit('folder-change', activeFolder.value);
  }
  // 短信没有收件箱：拿到概览后直接进写短信，别停在空列表
  if (!autoComposeDone.value && data) {
    autoComposeDone.value = true;
    if (!isEmail.value && !activeFolder.value) mode.value = 'compose';
  }
}

/**
 * 只读本地缓存（进入工作台 / 切文件夹）：不发任何远程请求。
 */
async function loadFromCache(): Promise<void> {
  if (props.unified) {
    overview.value = null;
    folders.value = [];
    loadingOverview.value = false;
    messages.value = [];
    hasMore.value = false;
    activeFolder.value = 'INBOX';
    return;
  }
  const account = props.account;
  if (!account?.accountId) {
    overview.value = null;
    folders.value = [];
    messages.value = [];
    return;
  }
  loadingOverview.value = true;
  try {
    const cached = await readCachedOverview(account.accountId);
    applyOverview(cached);
  } finally {
    loadingOverview.value = false;
  }
  await loadCachedMessages();
}

/**
 * 本地筛选：缓存没有服务端 SEARCH，只能在已加载集合里按未读 / 关键词过滤。
 *
 * @param rows 缓存行
 * @returns 过滤后的行
 */
function filterLocal(rows: MailboxMessage[]): MailboxMessage[] {
  const kw = keyword.value.trim().toLowerCase();
  return rows.filter(row => {
    if (onlyUnread.value && !row.unread) return false;
    if (searchFilter.value === 'read' && row.unread) return false;
    if (searchFilter.value === 'starred' && !row.flagged) return false;
    if (searchFilter.value === 'attachments' && !row.hasAttachment) return false;
    if (!kw) return true;
    return [row.subject, row.from, row.to, row.preview].some(value => (value || '').toLowerCase().includes(kw));
  }).sort((a, b) => ((a.sentAt ?? 0) - (b.sentAt ?? 0)) * (oldestFirst.value ? 1 : -1));
}

/**
 * 装载当前文件夹的本地缓存（不发远程请求）。
 */
async function loadCachedMessages(): Promise<void> {
  if (props.unified) {
    messages.value = [];
    hasMore.value = false;
    return;
  }
  const account = props.account;
  if (!account?.accountId || !activeFolder.value) {
    messages.value = [];
    hasMore.value = false;
    lastSyncAt.value = null;
    return;
  }
  const cached = await readCachedMessages(account.accountId, activeFolder.value);
  messages.value = filterLocal(cached);
  hasMore.value = false;
  lastSyncAt.value = await readSyncStamp(account.accountId, activeFolder.value);
}

/**
 * 拉取当前文件夹第一页并写回缓存。
 *
 * @param quiet 静默刷新（不显示加载态、不弹错误）
 */
async function syncMessages(quiet = false): Promise<void> {
  const account = props.account;
  if (!props.unified && (!account?.accountId || !activeFolder.value)) {
    messages.value = [];
    hasMore.value = false;
    return;
  }
  if (!quiet) loadingMessages.value = true;
  try {
    const params = {
      folder: props.unified ? 'INBOX' : activeFolder.value,
      limit: PAGE_SIZE,
      offset: 0,
      ...currentQueryParams(),
      // 首屏未读优先：服务端把未读排到前面；筛选/最旧在前时互斥，不再叠加
      preferUnread: !props.unified && searchFilter.value === 'all' && !oldestFirst.value && !onlyUnread.value && preferUnread.value ? true : undefined,
      keyword: keyword.value.trim() || undefined,
    };
    const rows = props.unified
      ? (await listUnifiedMailboxMessages(params)).messages ?? []
      : (await listMailboxMessages(account!.accountId, params)) ?? [];
    messages.value = rows;
    hasMore.value = messages.value.length >= PAGE_SIZE;
    if (!quiet) syncError.value = '';
    // 写回本地：下次进入直接读缓存，不再等 IMAP（统一模式按行归属账号分开落）
    if (props.unified) {
      for (const row of rows) {
        const owner = rowAccountId(row);
        if (owner) void writeCachedMessages(owner, rowFolder(row), [row]);
      }
    } else {
      await writeCachedMessages(account!.accountId, activeFolder.value, messages.value);
      const folder = folders.value.find(item => item.key === activeFolder.value);
      await stampSync(account!.accountId, activeFolder.value, folder?.total, folder?.unread);
    }
    lastSyncAt.value = Date.now();
  } catch (e: any) {
    if (quiet) return;
    const reason = e?.message || (isEmail.value ? '收取邮件失败' : '读取消息失败');
    syncError.value = reason;
    message.error(reason);
  } finally {
    if (!quiet) loadingMessages.value = false;
  }
}

/** 兼容旧调用名：重新拉列表即同步当前文件夹 */
async function reloadMessages(quiet = false): Promise<void> {
  await syncMessages(quiet);
}

/**
 * 加载更早的信（追加到列表末尾）。
 *
 * <p>翻页不再请求「未读优先」：首屏已经重排过，再重排会让 offset 错位，
 * 出现同一封邮件重复出现或整段被跳过。</p>
 */
async function loadMore(): Promise<void> {
  if ((!props.unified && !props.account?.accountId) || loadingMessages.value) return;
  loadingMessages.value = true;
  try {
    const params = {
      folder: props.unified ? 'INBOX' : activeFolder.value,
      limit: PAGE_SIZE,
      offset: messages.value.length,
      ...currentQueryParams(),
      keyword: keyword.value.trim() || undefined,
    };
    const next = props.unified
      ? (await listUnifiedMailboxMessages(params)).messages ?? []
      : (await listMailboxMessages(props.account!.accountId, params)) ?? [];
    const seen = new Set(messages.value.map(m => rowKey(m)));
    const fresh = next.filter(row => !seen.has(rowKey(row)));
    messages.value = [...messages.value, ...fresh];
    hasMore.value = next.length >= PAGE_SIZE;
    // 追加页也写缓存：翻过的位置下次直接读，不再从第一页重拉
    if (props.unified) {
      for (const row of fresh) {
        const owner = rowAccountId(row);
        if (owner) void writeCachedMessages(owner, rowFolder(row), [row]);
      }
    } else if (props.account?.accountId) {
      await writeCachedMessages(props.account.accountId, activeFolder.value, fresh);
    }
  } catch (e: any) {
    message.error(e?.message || '加载更多失败');
  } finally {
    loadingMessages.value = false;
  }
}

/**
 * 切换文件夹。
 *
 * <p>只读该文件夹的本地缓存，不自动同步：同步由用户点「同步」触发。</p>
 *
 * @param key 服务端文件夹名
 */
function selectFolder(key: string): void {
  if (activeFolder.value === key) return;
  activeFolder.value = key;
  mode.value = 'list';
  activeMessage.value = null;
  emit('folder-change', key);
  void loadCachedMessages();
}

/**
 * 打开一封邮件详情。
 *
 * <p>先读本地缓存（读过的邮件离线可看），随后仍拉一次远程：
 * 点击邮件本身就是显式动作，且缓存里的正文与已读状态可能已过期。</p>
 *
 * @param row 行数据
 */
async function openMessage(row: Record<string, unknown>): Promise<void> {
  const id = String(row.id ?? '');
  const msg = row as unknown as MailboxMessage;
  const accountId = rowAccountId(msg);
  const folder = rowFolder(msg);
  if (!id || !accountId) return;
  mode.value = 'detail';
  detailOpen.value = false;
  activeMessage.value = { ...(row as unknown as MailboxMessage) };
  loadingMessage.value = true;
  let hadCache = false;
  try {
    const cached = await readCachedMessage(accountId, folder, id);
    if (cached) {
      activeMessage.value = cached;
      hadCache = true;
      loadingMessage.value = false;
    }
    const detail = await getMailboxMessage(accountId, id, folder);
    activeMessage.value = detail;
    await writeCachedMessages(accountId, folder, [detail]);
    // 打开即视为已读（与主流邮件客户端一致）；只读来源静默失败，不影响阅读
    if (detail?.unread) {
      const ov = await ensureOverview(accountId);
      if (ov?.modifiable) void autoMarkRead(detail);
    }
  } catch (e: any) {
    // 远程失败但本地有缓存：保留缓存内容继续展示，只提示一次
    if (!hadCache) {
      message.error(e?.message || (isEmail.value ? '读取邮件失败' : '读取消息失败'));
    }
  } finally {
    loadingMessage.value = false;
  }
}

/** 返回列表 */
function backToList(): void {
  mode.value = 'list';
  activeMessage.value = null;
  resetForm();
}

/**
 * 打开邮件后自动标记已读（失败静默，不打扰阅读）。
 *
 * @param detail 已加载的邮件详情
 */
async function autoMarkRead(detail: MailboxMessage): Promise<void> {
  const accountId = rowAccountId(detail);
  if (!accountId) return;
  try {
    await markMailboxMessageSeen(accountId, detail.id, rowFolder(detail), true);
    applySeen(true);
  } catch {
    // 只读收信来源无法回写标记，保持未读即可
  }
}

/**
 * 切换已读 / 未读标记。
 *
 * <p>先按目标状态本地更新再刷新文件夹计数：IMAP 往返可能几百毫秒，
 * 期间按钮必须有反馈；失败时回滚并给出原因（只读来源会明确报「不支持」）。</p>
 */
async function toggleSeen(): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current || markingBusy.value) return;
  // 当前未读 → 按钮是「标为已读」（seen=true）；当前已读 → 按钮是「标为未读」（seen=false）。
  // 这里算的是「目标 seen」，因此正好等于当前的 unread，不能取反。
  const target = Boolean(current.unread);
  markingBusy.value = true;
  try {
    await markMailboxMessageSeen(accountId, current.id, rowFolder(current), target);
    applySeen(target);
    message.success(target ? '已标为已读' : '已标为未读');
    void refreshFolderCounters();
  } catch (e: any) {
    message.error(e?.message || '修改已读状态失败');
  } finally {
    markingBusy.value = false;
  }
}

/**
 * 删除当前邮件（二次确认）。
 *
 * <p>删除是远端不可逆操作，必须确认；成功后回列表并重算文件夹计数，
 * 否则左侧「未读」会停在旧值。</p>
 */
async function removeMessage(): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current || deletingMessage.value) return;
  const confirmed = await confirmThen(
    message.confirm,
    `确认删除「${messageTitle(current)}」？删除后无法从本界面恢复。`,
    isEmail.value ? '删除邮件' : '删除消息',
  );
  if (!confirmed) return;
  deletingMessage.value = true;
  try {
    await deleteMailboxMessage(accountId, current.id, rowFolder(current));
    await removeCachedMessage(accountId, rowFolder(current), current.id);
    message.success(isEmail.value ? '邮件已删除' : '消息已删除');
    mode.value = 'list';
    activeMessage.value = null;
    await reloadMessages();
    void refreshFolderCounters();
  } catch (e: any) {
    message.error(e?.message || (isEmail.value ? '删除邮件失败' : '删除消息失败'));
  } finally {
    deletingMessage.value = false;
  }
}

/**
 * 可移动的目标文件夹：排除当前文件夹，其余全部可作目标。
 */
const moveTargets = computed(() => folders.value.filter(folder => folder.key !== activeFolder.value));

/** 归档文件夹（服务端有 ARCHIVE 角色时才显示「归档」按钮） */
const archiveFolder = computed(() => folders.value.find(folder => folder.role === 'ARCHIVE'));

/** 标星进行中 */
const flagging = ref(false);
/** 移动 / 归档进行中 */
const moving = ref(false);

/**
 * 切换标星。
 *
 * <p>先按目标状态本地更新再落服务端：IMAP 往返几百毫秒，按钮必须有即时反馈；
 * 失败回滚并给出原因（只读来源会明确报「不支持」）。</p>
 */
async function toggleFlag(): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current || flagging.value) return;
  const target = !current.flagged;
  flagging.value = true;
  try {
    await flagMailboxMessage(accountId, current.id, rowFolder(current), target);
    current.flagged = target;
    const hit = messages.value.find(item => rowKey(item) === rowKey(current));
    if (hit) hit.flagged = target;
    message.success(target ? '已标星' : '已取消标星');
  } catch (e: any) {
    message.error(e?.message || '修改标星状态失败');
  } finally {
    flagging.value = false;
  }
}

/**
 * 移动到指定文件夹（归档复用同一条链路）。
 *
 * @param targetFolder 目标文件夹的服务端名
 */
async function moveTo(targetFolder: string): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current || !targetFolder || moving.value) return;
  if (targetFolder === rowFolder(current)) return;
  moving.value = true;
  try {
    await moveMailboxMessage(accountId, current.id, rowFolder(current), targetFolder);
    await removeCachedMessage(accountId, rowFolder(current), current.id);
    const label = folders.value.find(folder => folder.key === targetFolder)?.name || targetFolder;
    message.success(`已移动到「${label}」`);
    mode.value = 'list';
    activeMessage.value = null;
    await reloadMessages();
    void refreshFolderCounters();
  } catch (e: any) {
    message.error(e?.message || '移动邮件失败');
  } finally {
    moving.value = false;
  }
}

/**
 * 工具栏下拉选择目标文件夹。
 *
 * <p>原生 select 选中后立刻复原成占位项：它的语义是「执行一次动作」，
 * 不是「表示当前所在文件夹」。</p>
 *
 * @param event change 事件
 */
function onMoveChange(event: Event): void {
  const select = event.target as HTMLSelectElement;
  const target = select.value;
  select.value = '';
  if (target) void moveTo(target);
}

/** 归档：移动到 ARCHIVE 角色的文件夹（统一模式按行所属账号取概览） */
async function archiveMessage(): Promise<void> {
  const target = props.unified
    ? (await ensureOverview(rowAccountId(activeMessage.value)))?.folders?.find(folder => folder.role === 'ARCHIVE')
    : archiveFolder.value;
  if (target) void moveTo(target.key);
}

/**
 * 行内快速动作进行中（按行 key 记，避免同一行连点打出双请求）。
 */
const rowBusy = ref<Record<string, boolean>>({});

/** 行内动作：标为已读/未读（乐观更新，失败回滚并提示） */
async function rowToggleSeen(row: MailboxMessage): Promise<void> {
  const key = rowKey(row);
  if (rowBusy.value[key]) return;
  const target = Boolean(row.unread);
  const prev = Boolean(row.unread);
  row.unread = !target;
  rowBusy.value = { ...rowBusy.value, [key]: true };
  try {
    await markMailboxMessageSeen(rowAccountId(row), row.id, rowFolder(row), target);
    if (activeMessage.value && rowKey(activeMessage.value) === key) applySeen(target);
    void refreshFolderCounters();
  } catch (e: any) {
    row.unread = prev;
    message.error(e?.message || '修改已读状态失败');
  } finally {
    rowBusy.value = { ...rowBusy.value, [key]: false };
  }
}

/** 行内动作：标星/取消（乐观更新，失败回滚） */
async function rowToggleFlag(row: MailboxMessage): Promise<void> {
  const key = rowKey(row);
  if (rowBusy.value[key]) return;
  const target = !row.flagged;
  const prev = Boolean(row.flagged);
  row.flagged = target;
  rowBusy.value = { ...rowBusy.value, [key]: true };
  try {
    await flagMailboxMessage(rowAccountId(row), row.id, rowFolder(row), target);
    if (activeMessage.value && rowKey(activeMessage.value) === key) activeMessage.value.flagged = target;
  } catch (e: any) {
    row.flagged = prev;
    message.error(e?.message || '修改标星状态失败');
  } finally {
    rowBusy.value = { ...rowBusy.value, [key]: false };
  }
}

/** 行内动作：归档（按所属账号概览找 ARCHIVE） */
async function rowArchive(row: MailboxMessage): Promise<void> {
  const key = rowKey(row);
  if (rowBusy.value[key]) return;
  const ov = await ensureOverview(rowAccountId(row));
  const target = ov?.folders?.find(folder => folder.role === 'ARCHIVE');
  if (!target) {
    message.warning('该账号没有归档文件夹');
    return;
  }
  rowBusy.value = { ...rowBusy.value, [key]: true };
  try {
    await moveMailboxMessage(rowAccountId(row), row.id, rowFolder(row), target.key);
    await removeCachedMessage(rowAccountId(row), rowFolder(row), row.id);
    messages.value = messages.value.filter(item => rowKey(item) !== key);
    selectedIds.value = new Set(Array.from(selectedIds.value).filter(id => id !== key));
    if (activeMessage.value && rowKey(activeMessage.value) === key) {
      mode.value = 'list';
      activeMessage.value = null;
    }
    message.success('已归档');
    void refreshFolderCounters();
  } catch (e: any) {
    message.error(e?.message || '归档失败');
  } finally {
    rowBusy.value = { ...rowBusy.value, [key]: false };
  }
}

/** 行内动作：删除（二次确认，取消时零请求） */
async function rowRemove(row: MailboxMessage): Promise<void> {
  const key = rowKey(row);
  if (rowBusy.value[key]) return;
  const confirmed = await confirmThen(
    message.confirm,
    `确认删除「${messageTitle(row)}」？删除后无法从本界面恢复。`,
    isEmail.value ? '删除邮件' : '删除消息',
  );
  if (!confirmed) return;
  rowBusy.value = { ...rowBusy.value, [key]: true };
  try {
    await deleteMailboxMessage(rowAccountId(row), row.id, rowFolder(row));
    await removeCachedMessage(rowAccountId(row), rowFolder(row), row.id);
    messages.value = messages.value.filter(item => rowKey(item) !== key);
    selectedIds.value = new Set(Array.from(selectedIds.value).filter(id => id !== key));
    if (activeMessage.value && rowKey(activeMessage.value) === key) {
      mode.value = 'list';
      activeMessage.value = null;
    }
    message.success(isEmail.value ? '邮件已删除' : '消息已删除');
    void refreshFolderCounters();
  } catch (e: any) {
    message.error(e?.message || '删除失败');
  } finally {
    rowBusy.value = { ...rowBusy.value, [key]: false };
  }
}

/**
 * 单行勾选切换（自绘行没有表格的勾选模型，按复合 key 记，跨追加加载保留）。
 *
 * @param row 行数据
 */
function toggleRowSelected(row: Record<string, unknown>): void {
  const key = rowKey(row as unknown as MailboxMessage);
  if (!key) {
    return;
  }
  const next = new Set(selectedIds.value);
  if (next.has(key)) {
    next.delete(key);
  } else {
    next.add(key);
  }
  selectedIds.value = next;
}

/**
 * 发件人头像首字母（对齐 Flectar 的 initials 头像）。
 *
 * @param row 行数据
 * @returns 单字符
 */
function initialsOf(row: Record<string, unknown>): string {
  const raw = String(row.from ?? '').trim();
  if (!raw) {
    return '?';
  }
  const name = raw.includes('<') ? raw.slice(0, raw.indexOf('<')).trim() : raw.split('@')[0];
  const chars = Array.from(name).filter((ch) => /[\p{L}\p{N}]/u.test(ch));
  const head = chars.length ? chars[0] : name.charAt(0);
  return head ? head.toUpperCase() : '?';
}

/** 清空勾选（批量完成或用户取消） */
function clearSelection(): void {
  selectedIds.value = new Set();
}

/** 全选/取消全选当前已加载行（原版 SelectionCheckBox 三态口径） */
function toggleSelectAll(event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  selectedIds.value = checked ? new Set(messages.value.map(m => rowKey(m))) : new Set();
}

/** 当前勾选的行（批量入口统一用它，不依赖裸 id——统一模式下同 id 跨账号需区分） */
function selectedRows(): MailboxMessage[] {
  const wanted = new Set(selectedIds.value);
  return messages.value.filter(row => wanted.has(rowKey(row)));
}

/**
 * 批量标为已读。
 *
 * <p>IMAP 每个动作都要建一次连接，因此逐封串行、单封失败不中断，
 * 最后按成功数汇报，不假装全部成功。</p>
 */
async function batchMarkSeen(): Promise<void> {
  const rows = selectedRows();
  if (!rows.length || batchBusy.value) return;
  batchBusy.value = true;
  let done = 0;
  try {
    for (const row of rows) {
      try {
        await markMailboxMessageSeen(rowAccountId(row), row.id, rowFolder(row), true);
        done += 1;
      } catch {
        // 只读来源或已删除的单封失败，继续处理其余
      }
    }
    if (done) {
      message.success(`已把 ${done} 封标为已读`);
    } else {
      message.warning('没有可标记的邮件');
    }
    clearSelection();
    await reloadMessages(true);
    void refreshFolderCounters();
  } finally {
    batchBusy.value = false;
  }
}

/** 批量标星 */
async function batchFlag(): Promise<void> {
  const rows = selectedRows();
  if (!rows.length || batchBusy.value) return;
  batchBusy.value = true;
  let done = 0;
  try {
    for (const row of rows) {
      try {
        await flagMailboxMessage(rowAccountId(row), row.id, rowFolder(row), true);
        done += 1;
      } catch {
        // 同上：单封失败不影响其余
      }
    }
    if (done) {
      message.success(`已标星 ${done} 封`);
    } else {
      message.warning('没有可标星的邮件');
    }
    clearSelection();
    await reloadMessages(true);
  } finally {
    batchBusy.value = false;
  }
}

/**
 * 批量删除（二次确认）。
 *
 * <p>删除是远端不可逆操作，必须先确认；成功数逐封累计。</p>
 */
async function batchDelete(): Promise<void> {
  const rows = selectedRows();
  if (!rows.length || batchBusy.value) return;
  const confirmed = await confirmThen(
    message.confirm,
    `确认删除已选的 ${rows.length} 封邮件？删除后无法从本界面恢复。`,
    isEmail.value ? '批量删除邮件' : '批量删除消息',
  );
  if (!confirmed) return;
  batchBusy.value = true;
  let done = 0;
  try {
    for (const row of rows) {
      try {
        await deleteMailboxMessage(rowAccountId(row), row.id, rowFolder(row));
        await removeCachedMessage(rowAccountId(row), rowFolder(row), row.id);
        done += 1;
      } catch {
        // 单封失败继续
      }
    }
    if (done) {
      message.success(`已删除 ${done} 封`);
    } else {
      message.error('删除失败，请稍后重试');
    }
    clearSelection();
    await reloadMessages(true);
    void refreshFolderCounters();
  } finally {
    batchBusy.value = false;
  }
}

/**
 * 本地同步已读状态：详情 + 列表行 + 文件夹未读计数。
 *
 * @param seen 是否已读
 */
function applySeen(seen: boolean): void {
  const current = activeMessage.value;
  if (current) {
    current.unread = !seen;
    const hit = messages.value.find(item => rowKey(item) === rowKey(current));
    if (hit) hit.unread = !seen;
  }
  const folder = folders.value.find(item => item.key === rowFolder(current));
  if (folder && typeof folder.unread === 'number') {
    const next = folder.unread + (seen ? -1 : 1);
    folder.unread = Math.max(0, next);
  }
  // 同步本地缓存：离线时已读状态也要对得上（按行所属账号/文件夹）
  const accountId = rowAccountId(current);
  if (accountId && current) {
    void writeCachedMessages(accountId, rowFolder(current), [current]);
  }
}

/**
 * 只刷新文件夹计数（不重载当前列表，避免打断阅读位置）。
 */
async function refreshFolderCounters(): Promise<void> {
  if (props.unified) return;
  const account = props.account;
  if (!account?.accountId) return;
  try {
    const data = await getMailboxOverview(account.accountId);
    if (data?.folders) {
      folders.value = data.folders;
    }
  } catch {
    // 计数刷新失败不影响已完成的标记 / 删除
  }
}

/**
 * 把当前文件夹里所有未读邮件标为已读。
 *
 * <p>后端只有单封的已读接口，这里先按 {@code unreadOnly} 拉一页未读（上限 200），
 * 再逐封回写；每封完成都即时更新本地状态，中途失败也保留已完成的部分。</p>
 */
async function markAllRead(): Promise<void> {
  if (props.unified || !props.account?.accountId || !activeFolder.value || markingAll.value) return;
  const account = props.account;
  markingAll.value = true;
  let done = 0;
  try {
    const rows = await listMailboxMessages(account.accountId, {
      folder: activeFolder.value,
      limit: 200,
      offset: 0,
      unreadOnly: true,
    });
    for (const row of rows ?? []) {
      try {
        await markMailboxMessageSeen(account.accountId, row.id, activeFolder.value, true);
        row.unread = false;
        const hit = messages.value.find(item => item.id === row.id);
        if (hit) hit.unread = false;
        done += 1;
      } catch {
        // 单封失败（如只读来源）继续处理下一封
      }
    }
    if (done) {
      message.success(isEmail.value ? `已把 ${done} 封邮件标为已读` : `已把 ${done} 条消息标为已读`);
      await reloadMessages(true);
    } else {
      message.info(isEmail.value ? '当前文件夹没有可标记的未读邮件' : '当前没有可标记的未读消息');
    }
    void refreshFolderCounters();
  } catch (e: any) {
    message.error(e?.message || '批量标记已读失败');
  } finally {
    markingAll.value = false;
  }
}

/**
 * 从「姓名 <a@b.c>」里取出纯地址。
 *
 * @param raw 原始发件人
 * @returns 纯地址（取不到时原样返回）
 */
function pickAddress(raw?: string): string {
  const text = (raw || '').trim();
  const matched = text.match(/<([^>]+)>/);
  return (matched ? matched[1] : text).trim();
}

/** 折叠兄弟的明细行：地址 + 预览（原版折叠头第二行放 preview） */
function siblingPreviewOf(msg: MailboxMessage): string {
  const fromText = isEmail.value ? pickAddress(msg.from) : (msg.from || '—');
  const preview = (msg.preview || '').trim();
  return preview ? `${fromText} · ${preview}` : fromText;
}

/** 生成引用正文：只保留文本，HTML 先剥标签 */
function quoteBody(msg: MailboxMessage): string {
  const raw = msg.content || msg.preview || '';
  const text = msg.contentType === 'html'
    ? raw.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')
    : raw;
  const lines = [
    '',
    '',
    `---------- 原始${isEmail.value ? '邮件' : '消息'} ----------`,
    `${isEmail.value ? '发件人' : '发送号码'}：${msg.from || '—'}`,
    `时间：${formatFullTime(msg.sentAt)}`,
  ];
  // 短信没有主题，引用正文不再拼一段「主题：」
  if (isEmail.value) {
    lines.push(`主题：${msg.subject || '（无主题）'}`);
  }
  lines.push('', text.trim());
  return lines.join('\n');
}

/** 回复：填好收件人与引用正文，进入写信模式 */
function replyMessage(): void {
  const current = activeMessage.value;
  if (!current) return;
  startCompose({
    to: pickAddress(current.from),
    subject: /^re:/i.test(current.subject || '') ? (current.subject || '') : `Re: ${current.subject || ''}`,
    content: quoteBody(current),
  });
  message.info('已填入原文，可直接编辑后发送');
}

/**
 * 回复全部：收件人是发件人，抄送是原收件人与原抄送里除自己和发件人之外的地址。
 *
 * <p>地址按逗号/分号拆开再逐个取纯地址：IMAP 返回的是「姓名 &lt;a@b.c&gt;」文本，
 * 直接拼回去会带出重复与自己的地址。</p>
 */
function replyAll(): void {
  const current = activeMessage.value;
  if (!current) return;
  const self = (props.account?.username || '').toLowerCase();
  const to = pickAddress(current.from);
  const others = [current.to, current.cc]
    .filter(Boolean)
    .join(',')
    .split(/[,;，；]/)
    .map(item => pickAddress(item))
    .filter(address => address && address.toLowerCase() !== self && address.toLowerCase() !== to.toLowerCase());
  startCompose({
    to,
    cc: Array.from(new Set(others)).join(','),
    subject: /^re:/i.test(current.subject || '') ? (current.subject || '') : `Re: ${current.subject || ''}`,
    content: quoteBody(current),
  });
  message.info('已填入原文与全部收件人，可直接编辑后发送');
}

/** 转发：清空收件人，主题加 Fwd:，正文带引用 */
function forwardMessage(): void {
  const current = activeMessage.value;
  if (!current) return;
  startCompose({
    to: '',
    subject: /^fwd:/i.test(current.subject || '') ? (current.subject || '') : `Fwd: ${current.subject || ''}`,
    content: quoteBody(current),
  });
  message.info('请填写转发对象');
}

/**
 * 进入写信。
 *
 * @param prefill 预填内容（回复 / 回复全部 / 转发时带入）
 */
function startCompose(prefill?: { to?: string; cc?: string; subject?: string; content?: string }): void {
  resetForm();
  // 统一模式回复默认用原邮件所属账号；新建邮件无预填时保持当前账号
  composeAccountId.value = props.unified && activeMessage.value ? rowAccountId(activeMessage.value) : (props.account?.accountId || '');
  if (prefill) {
    form.to = prefill.to ?? '';
    form.cc = prefill.cc ?? '';
    form.subject = prefill.subject ?? '';
    form.content = prefill.content ?? '';
  }
  mode.value = 'compose';
}

/** 重置写信表单 */
function resetForm(): void {
  form.to = '';
  form.cc = '';
  form.bcc = '';
  form.subject = '';
  form.content = '';
  form.templateCode = '';
  form.contentType = 'text';
  form.tracking = true;
  form.smsMode = 'template';
  form.smsParams = '';
}

/** 存草稿进行中 */
const savingDraft = ref(false);

/**
 * 保存草稿到服务端草稿箱。
 *
 * <p>空表单不提交：没有收件人 / 主题 / 正文的草稿没有意义，
 * 只会在草稿箱里堆垃圾。</p>
 */
async function saveDraft(): Promise<void> {
  const accountId = composeAccountId.value || props.account?.accountId || '';
  if (!accountId || savingDraft.value) return;
  if (!form.to.trim() && !form.subject.trim() && !form.content.trim()) {
    message.warning('草稿还是空的');
    return;
  }
  savingDraft.value = true;
  try {
    await saveMailboxDraft(accountId, {
      to: form.to.trim(),
      cc: splitAddress(form.cc),
      subject: isEmail.value ? form.subject.trim() : undefined,
      content: isEmail.value && form.contentType === 'html' ? htmlBody(form.content) : form.content,
      contentType: isEmail.value && form.contentType === 'html' ? 'html' : 'text',
    });
    message.success('已存入草稿箱');
  } catch (e: any) {
    message.error(e?.message || '保存草稿失败');
  } finally {
    savingDraft.value = false;
  }
}

/** 提交发送 */
async function submitSend(): Promise<void> {
  const accountId = composeAccountId.value || props.account?.accountId || '';
  if (!accountId || sending.value) return;
  if (!form.to.trim()) {
    message.warning(isEmail.value ? '请填写收件人' : '请填写手机号');
    return;
  }
  const smsContentMode = !isEmail.value && form.smsMode === 'content';
  if (smsContentMode && !form.content.trim()) {
    message.warning('自有内容发送需要填写正文');
    return;
  }
  if (isEmail.value && !form.content.trim()) {
    message.warning('请填写正文');
    return;
  }
  let smsParams: Record<string, string> | undefined;
  if (!isEmail.value && form.smsParams.trim()) {
    try {
      const parsed = JSON.parse(form.smsParams) as Record<string, unknown>;
      smsParams = Object.fromEntries(Object.entries(parsed).map(([key, value]) => [key, String(value ?? '')]));
    } catch {
      message.error('参数不是合法的 JSON');
      return;
    }
  }
  sending.value = true;
  try {
    const html = isEmail.value && form.contentType === 'html';
    const result = await sendMailboxMessage(accountId, {
      to: form.to.trim(),
      cc: splitAddress(form.cc),
      subject: isEmail.value ? form.subject.trim() : undefined,
      content: html ? htmlBody(form.content) : form.content,
      contentType: html ? 'html' : 'text',
      tracking: html && form.tracking ? true : undefined,
      mode: isEmail.value ? undefined : form.smsMode,
      templateCode: smsContentMode ? undefined : (form.templateCode.trim() || undefined),
      templateParams: smsParams,
    });
    if (result?.success) {
      message.success(!isEmail.value ? '短信已提交' : (result.tracked ? '邮件已发送（已开启阅读回执）' : '邮件已发送'));
      resetForm();
      // 短信没有收件箱：发完留在写短信，别退回一张空的邮件列表
      if (showFolderRail.value) {
        mode.value = 'list';
        void reloadMessages();
      }
    } else {
      message.error(result?.message || '发送失败');
    }
  } catch (e: any) {
    message.error(e?.message || '发送失败');
  } finally {
    sending.value = false;
  }
}

/**
 * 拆分逗号 / 分号分隔的地址。
 *
 * @param raw 原始文本
 * @returns 地址数组
 */
function splitAddress(raw: string): string[] | undefined {
  const list = raw
    .split(/[,;，；]/)
    .map(item => item.trim())
    .filter(Boolean);
  return list.length ? list : undefined;
}

// ==================== 验证码工作台 ====================

/** 验证码常见标签词：出现这类词才尝试提取，避免把订单号 / 日期误当验证码 */
const CODE_LABEL_RE =
  /(验证码|校验码|动态码|确认码|授权码|识别码|verification\s*code|verify\s*code|security\s*code|passcode|auth\s*code|\botp\b)/i;

/** 预计有效期：常见验证码 5 分钟内有效。服务商真实时限未知，这里只做「尽快使用」的提示 */
const CODE_VALID_MS = 5 * 60 * 1000;

/**
 * 拼接消息里可用于提取验证码的文本（主题 / 摘要 / 正文）。
 *
 * @param msg 消息
 * @returns 拼接文本；无内容返回空串
 */
function codeSearchText(msg: MailboxMessage | null | undefined): string {
  if (!msg) return '';
  return [msg.subject, msg.preview, msg.content]
    .filter((part): part is string => typeof part === 'string' && part.length > 0)
    .join('\n');
}

/**
 * 第一级提取：「验证码 / code / OTP」等标签词紧邻的 4-8 位字母数字组合（高置信）。
 *
 * @param msg 消息
 * @returns 验证码文本；未命中返回空串
 */
function extractLabeledCode(msg: MailboxMessage | null | undefined): string {
  const text = codeSearchText(msg);
  if (!text || !CODE_LABEL_RE.test(text)) return '';
  const labeled = text.match(
    /(?:验证码|校验码|动态码|确认码|授权码|识别码|verification\s*code|verify\s*code|security\s*code|passcode|auth\s*code|otp)[^0-9A-Za-z]{0,12}([0-9A-Za-z]{4,8})(?![0-9A-Za-z])/i,
  );
  return labeled ? labeled[1].toUpperCase() : '';
}

/**
 * 从主题 / 摘要 / 正文里提取验证码。
 *
 * <p>两级策略：先找「验证码 / code / OTP」等标签词紧邻的 4-8 位字母数字组合；
 * 没命中再退一步取文本里第一个独立的 4-8 位纯数字段（排除 1900-2099 的年份形态）。
 * 提取不到返回空串，界面不显示验证码区块。</p>
 *
 * @param msg 消息（列表行只有主题 / 摘要，详情才有正文）
 * @returns 验证码文本；未识别返回空串
 */
function extractVerificationCode(msg: MailboxMessage | null | undefined): string {
  const labeled = extractLabeledCode(msg);
  if (labeled) return labeled;
  const text = codeSearchText(msg);
  if (!text) return '';
  const bare = text.match(/(?:^|[^0-9A-Za-z])(\d{4,8})(?![0-9A-Za-z])/);
  if (bare) {
    const value = bare[1];
    // 4 位数字且落在常见年份区间的大概率是日期，不当验证码
    if (value.length === 4 && Number(value) >= 1900 && Number(value) <= 2099) return '';
    return value;
  }
  return '';
}

/**
 * 是否为高置信验证码（标签词紧邻命中）。
 *
 * <p>裸数字段兜底命中的只算「疑似」：可能是订单号 / 日期，界面要弱化展示，
 * 避免误导用户把无关数字当验证码复制走。</p>
 *
 * @param msg 消息
 * @returns true = 标签词命中；false = 兜底命中或未识别
 */
function isConfirmedCode(msg: MailboxMessage | null | undefined): boolean {
  return Boolean(extractLabeledCode(msg));
}

/** 列表行的验证码（模板里直接调用） */
function codeOf(row: Record<string, unknown>): string {
  return extractVerificationCode(row as unknown as MailboxMessage);
}

/** 列表行验证码是否高置信（模板里直接调用） */
function codeConfirmedOf(row: Record<string, unknown>): boolean {
  return isConfirmedCode(row as unknown as MailboxMessage);
}

/** 当前详情里识别出的验证码 */
const detailCode = computed(() => extractVerificationCode(activeMessage.value));

/** 详情验证码是否高置信：false = 裸数字兜底命中，属「疑似」 */
const detailCodeConfirmed = computed(() => isConfirmedCode(activeMessage.value));

/**
 * 线程头第二行明细（对齐 Flectar 打开态 detail-line）：发件地址 + 收件人。
 * 短信无地址概念，显示发送号码与接收号码。
 */
const detailOpen = ref(false);
const threadDetailText = computed(() => {
  const msg = activeMessage.value;
  if (!msg) return '';
  const fromText = isEmail.value ? pickAddress(msg.from) : (msg.from || '—');
  const toText = (msg.to || '').trim();
  return toText ? `${fromText} · ${isEmail.value ? '收件人' : '接收号码'} ${toText}` : fromText;
});

/** 每秒跳动的当前时间：驱动「预计有效期」倒计时（组件卸载时释放） */
const nowTick = ref(Date.now());
let codeTickTimer: ReturnType<typeof setInterval> | null = null;

/** 验证码剩余有效时间（毫秒）：按收到时间 + 5 分钟估算 */
const codeRemainMs = computed(() => {
  if (!detailCode.value) return 0;
  const sentAt = activeMessage.value?.sentAt;
  const base = typeof sentAt === 'number' && sentAt > 0 ? sentAt : nowTick.value;
  return base + CODE_VALID_MS - nowTick.value;
});

/** 有效期提示文案 */
const codeExpireText = computed(() => {
  const left = codeRemainMs.value;
  if (left <= 0) return '可能已过期，以服务商实际时限为准';
  const minutes = Math.floor(left / 60000);
  const seconds = Math.floor((left % 60000) / 1000);
  return `预计 ${minutes}:${pad(seconds)} 内有效，请尽快使用`;
});

/** 刚复制成功的验证码：驱动 chip / 横幅按钮的「已复制 ✓」即时反馈 */
const copiedCode = ref('');
let copiedTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * 复制验证码到剪贴板。
 *
 * @param code 验证码
 */
async function copyCode(code: string): Promise<void> {
  if (!code) return;
  const ok = await copyText(code);
  if (ok) {
    copiedCode.value = code;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => {
      copiedCode.value = '';
    }, 1600);
    message.success(`验证码 ${code} 已复制`);
  } else {
    message.error('复制失败，请长按手动复制');
  }
}

/**
 * 列表时间：今天显示时分，本年显示月日，跨年显示完整日期。
 *
 * @param at 毫秒时间戳
 * @returns 展示文本
 */
function formatTime(at?: number | null): string {
  if (!at) return '—';
  const date = new Date(at);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

/**
 * 详情时间：完整到分钟。
 *
 * @param at 毫秒时间戳
 * @returns 展示文本
 */
function formatFullTime(at?: number | null): string {
  if (!at) return '—';
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 正在下载的附件序号（同一时刻只处理一个，避免重复点击打出多份请求） */
const downloadingIndex = ref<number | null>(null);

/**
 * 字节数转可读体积。
 *
 * @param size 字节数（{@code -1} 表示未知）
 * @returns 展示文本；未知返回空串
 */
function fileSize(size?: number | null): string {
  if (size == null || size < 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = size;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)}${units[unit]}`;
}

/**
 * 按 MIME 类型取附件图标。
 *
 * @param file 附件
 * @returns 图标名
 */
function attachmentIcon(file: MailboxAttachment): string {
  const type = (file.contentType || '').toLowerCase();
  if (type.startsWith('image/')) return 'Picture';
  if (type.startsWith('video/')) return 'VideoCamera';
  if (type.startsWith('audio/')) return 'Headset';
  if (type.includes('pdf')) return 'Document';
  if (type.includes('zip') || type.includes('compress') || type.includes('archive')) return 'FolderOpened';
  return 'Document';
}

/**
 * 能否在应用内预览：图片 / 文本 / PDF 交给浏览器原生渲染，其余只能下载。
 *
 * @param file 附件
 * @returns 可预览返回 {@code true}
 */
function canPreviewAttachment(file: MailboxAttachment): boolean {
  const type = (file.contentType || '').toLowerCase();
  return type.startsWith('image/') || type.startsWith('text/') || type.includes('pdf');
}

/**
 * 下载附件。
 *
 * <p>走统一 http 客户端取 blob 再触发保存：附件接口需要登录态，
 * 直接用 {@code <a href>} 指向接口不会带 Authorization 头。</p>
 *
 * @param file 附件
 */
async function downloadAttachment(file: MailboxAttachment): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current || downloadingIndex.value !== null) return;
  downloadingIndex.value = file.index;
  try {
    const blob = await downloadMailboxAttachment(accountId, current.id, file.index, rowFolder(current));
    downloadBlob(blob, file.name || `attachment-${file.index}`);
  } catch (e: any) {
    message.error(e?.message || '下载附件失败');
  } finally {
    downloadingIndex.value = null;
  }
}

/** 导出原文进行中 */
const exportingRaw = ref(false);

/**
 * 导出原始邮件（.eml）。
 *
 * <p>文件名用主题清洗后截断：主题里可能含 / \ : 等非法字符，直接用会保存失败。</p>
 */
async function exportRaw(): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current || exportingRaw.value) return;
  exportingRaw.value = true;
  try {
    const blob = await downloadMailboxMessageRaw(accountId, current.id, rowFolder(current));
    const base = (current.subject || 'mail').replace(/[\\/:*?"<>|\r\n]+/g, '_').trim().slice(0, 60) || 'mail';
    downloadBlob(blob, `${base}.eml`);
  } catch (e: any) {
    message.error(e?.message || '导出原文失败');
  } finally {
    exportingRaw.value = false;
  }
}

/**
 * 预览附件：按真实 MIME 重建 blob 后在新标签页打开。
 *
 * @param file 附件
 */
async function previewAttachment(file: MailboxAttachment): Promise<void> {
  const current = activeMessage.value;
  const accountId = rowAccountId(current);
  if (!accountId || !current) return;
  try {
    const blob = await downloadMailboxAttachment(accountId, current.id, file.index, rowFolder(current));
    const typed = new Blob([blob], { type: file.contentType || blob.type || 'application/octet-stream' });
    const url = URL.createObjectURL(typed);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    // 新标签页可能还在加载，延后释放 objectURL
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e: any) {
    message.error(e?.message || '预览附件失败');
  }
}

/**
 * 补零。
 *
 * @param value 数字
 * @returns 两位文本
 */
function pad(value: number): string {
  return String(value).padStart(2, '0');
}
</script>

<style scoped>
.mailbox {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 440px;
  color: var(--text-primary);
}

.mb-state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 28px 4px;
  color: var(--text-secondary);
}

.spin {
  animation: mb-spin 1s linear infinite;
}

.mb-state--block {
  flex: 1;
  justify-content: center;
  flex-direction: column;
  gap: 10px;
  min-height: 220px;
  border: 1px dashed var(--border-subtle, #ebeef5);
  border-radius: var(--radius-md, 8px);
  color: var(--text-tertiary, #909399);
  font-size: 13px;
}

@keyframes mb-spin {
  to {
    transform: rotate(360deg);
  }
}

.mb-alert {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid var(--status-warning, #e6a23c);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-fill, #f7f8fa);
  color: var(--text-secondary);
  font-size: 13px;
}

.mb-retry {
  margin-left: auto;
  border: 0;
  background: transparent;
  color: var(--brand-500);
  cursor: pointer;
}

.mb-console {
  margin-left: auto;
  color: var(--brand-500);
  text-decoration: none;
  white-space: nowrap;
}

/* 推送断线条：黄色警示；与 mb-alert 同构，但语义独立（连接状态而非收信服务状态） */
.mb-offline {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  padding: 8px 12px;
  border: 1px solid var(--status-warning);
  border-radius: var(--radius-md, 8px);
  background: var(--sev-p2-bg);
  color: var(--text-secondary);
  font-size: 13px;
}
.mb-offline .mb-retry {
  margin-left: auto;
  white-space: nowrap;
}

.mb-body {
  display: flex;
  flex: 1;
  min-height: 0;
  gap: 14px;
}

/* 第二栏（列表）：Flectar 的 list-pane-width = 390px，可被外层容器压缩 */
.mb-list {
  position: relative;
  display: flex;
  flex: 0 0 var(--fm-list);
  min-width: 320px;
  flex-direction: column;
  min-height: 0;
}

/* 第三栏（阅读 / 写信） */
/* 阅读区工具条（Flectar mail-reading-pane.slint）：
   height = desktop-mail-toolbar-height 64、按钮 desktop-icon-button-size 36、toolbar-spacing 6、左右内边距 content-inset 12 */
.mb-reader-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  height: var(--fm-toolbar-h);
  padding: 0 var(--fm-content-inset);
  border-bottom: 1px solid var(--border-subtle);
}

.mb-reader-bar .mb-title {
  flex: 1;
  min-width: 0;
  font-size: var(--fm-fs-body);
  font-weight: 600;
}
.mb-reader {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  flex-direction: column;
  min-height: 0;
}

.mb-reader-empty {
  flex: 1;
}

/* 紧凑模式（窄容器）：两栏互斥，各占满可用宽度 */
.mb-workspace--dense .mb-list,
.mb-workspace--dense .mb-reader {
  flex: 1 1 auto;
}

/* 列表工具条（原版 WorkspaceSearchToolbar）：高 64、内边距 12、搜索 flex 占满，尾部图标 36 */
.mb-toolbar {
  display: flex;
  flex: none;
  align-items: center;
  flex-wrap: nowrap;
  gap: 6px;
  height: var(--fm-toolbar-h);
  padding: 0 var(--fm-content-inset);
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}

.mb-toolbar::-webkit-scrollbar {
  display: none;
}

.mb-toolbar__lead {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--fm-ctl-md);
  height: var(--fm-ctl-md);
  padding: 0;
  border: 0;
  border-radius: var(--fm-radius-card);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.mb-toolbar__lead:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mb-toolbar__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--fm-ctl-md);
  height: var(--fm-ctl-md);
  padding: 0;
  border: 0;
  border-radius: var(--fm-radius-card);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.mb-toolbar__icon:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mb-toolbar__icon.is-active {
  background: var(--brand-50);
  color: var(--brand-600);
}

/* 筛选面板（原版 filters + oldest-first）：紧贴工具栏下方，不推挤列表高度口径 */
.mb-filter-panel {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px var(--fm-content-inset) 8px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}

.mb-filter-panel__row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.mb-filter-chip {
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--fm-fs-caption);
  cursor: pointer;
}

.mb-filter-chip.is-on {
  border-color: var(--brand-500);
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.mb-filter-sort {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--border-subtle);
  border-radius: 14px;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--fm-fs-caption);
  cursor: pointer;
}

.mb-filter-panel__note {
  color: var(--text-tertiary);
  font-size: var(--fm-fs-micro);
}

/* 批量条（原版 bulk-toolbar 44 = 36+8）：滚动区外展开 */
.mb-batchbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 4px var(--fm-content-inset);
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
}

.mb-batchbar__all {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--fm-ctl-md);
  height: var(--fm-ctl-md);
}

.mb-batchbar__all input {
  width: 16px;
  height: 16px;
  accent-color: var(--brand-500);
}

.mb-batchbar__spacer {
  flex: 1;
}

.mb-batchbar__clear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--fm-ctl-md);
  height: var(--fm-ctl-md);
  padding: 0;
  border: 0;
  border-radius: var(--fm-radius-card);
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.mb-batchbar__clear:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* 日期分组行（原版 group-row 40） */
.mb-group-row {
  display: flex;
  align-items: center;
  height: 40px;
  padding: 0 var(--fm-content-inset);
  color: var(--text-tertiary);
  font-size: var(--fm-fs-caption);
  font-weight: 600;
  letter-spacing: 0.02em;
}

.mb-row-wrap {
  display: block;
}

/* 文件夹分组行（原版 group-row 40）：文件夹名 + 同步水位 */
.mb-folderbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 var(--fm-content-inset);
  border-top: 1px solid var(--border-subtle);
  border-bottom: 1px solid var(--border-subtle);
  background: var(--bg-container);
  font-size: var(--fm-fs-body);
}

.mb-folderbar__name {
  flex: 0 1 auto;
  min-width: 0;
  font-weight: 600;
  color: var(--text-primary);
}

.mb-folderbar__spacer {
  flex: 1;
}

/* 列表头账号行：备注 + 邮箱地址 + 编辑入口（点击编辑备注） */
.mb-folderbar__acct {
  display: inline-flex;
  flex: 0 1 auto;
  align-items: center;
  gap: 5px;
  min-width: 0;
  max-width: 46%;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--border-subtle);
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: var(--fm-fs-caption);
  cursor: pointer;
  transition: border-color 0.16s var(--ease-out, ease), color 0.16s var(--ease-out, ease);
}

.mb-folderbar__acct:hover {
  border-color: var(--border-default);
  color: var(--text-primary);
}

.mb-folderbar__remark {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 130px;
  font-weight: 600;
  color: var(--text-primary);
}

.mb-folderbar__addr {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--text-tertiary);
}

.mb-folderbar__sync {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-caption);
  white-space: nowrap;
}

/* 同步状态细条：仅失败/有新推送时出现（正常水位已并入分组行），不整页遮罩 */
.mb-sync-state {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  min-height: 24px;
  margin: 8px var(--fm-content-inset) 0;
  padding: 3px 8px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 16px;
}

.mb-sync-state.is-error {
  border-color: var(--status-error);
  background: var(--sev-p2-bg);
  color: var(--text-secondary);
}

.mb-sync-state.is-pending {
  border-color: var(--brand-300);
  background: var(--brand-50);
  color: var(--brand-600);
}

.mb-sync-state .ellipsis {
  flex: 1;
  min-width: 0;
}

.mb-sync-state__retry {
  flex: none;
  margin-left: auto;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--brand-500);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.mb-search__clear {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
}

.mb-search__clear:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

/* 已合并为单行 64，保留占位注释避免误解 */
.mb-toolbar--sub {
  display: none;
}

.mb-title {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 96px;
  font-size: var(--fm-fs-body);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mb-keyword {
  margin-left: 6px;
  color: var(--text-tertiary, #909399);
  font-style: normal;
  font-weight: 400;
}

.mb-order {
  flex: none;
  padding: 1px 6px;
  border-radius: 9px;
  background: var(--brand-50);
  color: var(--brand-500);
  font-size: 11px;
  font-style: normal;
  line-height: 16px;
}

.mb-unread {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  padding: 3px 8px;
  border: 1px solid var(--border-default, #dcdfe6);
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.mb-unread:hover {
  border-color: var(--brand-300);
  color: var(--brand-500);
}

.mb-unread.is-on {
  border-color: var(--brand-500);
  background: var(--brand-50);
  color: var(--brand-500);
}

.mb-unread b {
  min-width: 15px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--status-error, #f56c6c);
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  line-height: 14px;
  text-align: center;
}

.mb-search {
  display: flex;
  flex: 1 1 96px;
  align-items: center;
  gap: 5px;
  min-width: 84px;
  padding: 0 8px;
  height: var(--fm-ctl-sm);
  border: 1px solid var(--border-default, #dcdfe6);
  border-radius: var(--radius-sm, 6px);
  color: var(--text-tertiary, #909399);
  background: var(--bg-container, #fff);
}

.mb-search input {
  flex: 1;
  min-width: 0;
  width: 168px;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 12px;
}

.mb-back {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: 1px solid var(--border-default, #dcdfe6);
  border-radius: var(--radius-sm, 6px);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

/* ---------- Flectar 行列表（自绘两行堆叠，替代 3 列表格） ---------- */
.mb-rows {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

/* Flectar 行解剖（源码 mail-list-pane.slint）：
   row-top 8 / sender-line ≥22 / line-gap 5 / subject-line ≥22 / line-gap 5 / detail-line ≥20 / row-bottom 14 = 96
   avatar x=20 size=38，正文 x=32+38=70；行圆角 small-radius 6，选中 accent-soft、悬停 muted */
.mb-row {
  position: relative;
  box-sizing: border-box;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-height: 96px;
  margin: 0 6px;
  padding: 8px 12px 14px 20px;
  border-radius: var(--fm-radius-sm, 6px);
  cursor: pointer;
}

.mb-row:hover {
  background: var(--bg-hover);
}

.mb-row.is-on {
  background: var(--brand-50);
}

.mb-row.is-checked {
  background: var(--brand-50);
}

/* 未读圆点：原版 x=6、8px accent 圆（见 sender 线起首） */
.mb-row__dot {
  position: absolute;
  left: 6px;
  top: 19px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--brand-500);
}

/* 多选勾选：Flectar 无常驻勾选列，这里绝对定位进左侧留白，悬停/选中才显示，不占布局 */
.mb-row__check {
  position: absolute;
  left: 2px;
  top: 12px;
  display: flex;
  align-items: center;
  opacity: 0;
  transition: opacity 0.12s ease;
}

.mb-row:hover .mb-row__check,
.mb-row.is-checked .mb-row__check {
  opacity: 1;
}

.mb-row__check input {
  width: 14px;
  height: 14px;
  accent-color: var(--brand-500);
}

/* avatar-size 38（dense 28）；avatar-top = row-top + 4 = 12 → padding-top 8 + margin 4 */
.mb-row__avatar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  margin-top: 4px;
  border-radius: 50%;
  background: var(--brand-100);
  color: var(--brand-600);
  font-size: var(--fm-fs-caption);
  font-weight: 600;
  text-transform: uppercase;
}

.mb-row__main {
  flex: 1;
  min-width: 0;
}

/* sender-line ≥22：发件人 body-large(15)，未读 700 / 已读 400（原版 sender-title） */
.mb-row__head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 22px;
  height: 22px;
}

.mb-row__from {
  flex: 1;
  min-width: 0;
  color: var(--text-primary);
  font-size: var(--fm-fs-body-lg);
  font-weight: 400;
  line-height: 22px;
}

.mb-row.is-unread .mb-row__from {
  font-weight: 700;
}

.mb-row__indicators {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  color: var(--text-tertiary);
}

.mb-row__time {
  flex: none;
  width: 70px;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-caption);
  text-align: right;
  white-space: nowrap;
}

.mb-row__account {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 4px;
  max-width: 140px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: 10px;
  font-style: normal;
  line-height: 16px;
  overflow: hidden;
}

.mb-row__account-name {
  min-width: 0;
  font-style: normal;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 已读 / 未读：列表行常驻标识（未读高亮，已读弱化），与左侧未读点同源 */
.mb-row__read {
  flex: none;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 10px;
  font-style: normal;
  line-height: 16px;
  white-space: nowrap;
}

.mb-row__read.is-unread {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.mb-attach-count {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 2px;
  color: var(--text-tertiary);
}

.mb-attach-count em {
  font-size: 10px;
  font-style: normal;
  line-height: 1;
}

/* 行内快速动作：悬停/聚焦时浮现在行尾时间位上方，不占布局、不改行高 */
.mb-row__quick {
  position: absolute;
  top: 6px;
  right: 12px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-container);
  box-shadow: var(--shadow-sm);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.mb-row:hover .mb-row__quick,
.mb-row:focus-within .mb-row__quick {
  opacity: 1;
  pointer-events: auto;
}

.mb-row__quick .rs-btn {
  width: 28px;
  height: 28px;
}

/* 同步不确定进度条：4px 高、品牌色滑动，不伪造百分比 */
.mb-sync-progress {
  position: relative;
  flex: none;
  height: 4px;
  margin: 0 var(--fm-content-inset);
  overflow: hidden;
  border-radius: 2px;
  background: var(--bg-fill);
}

.mb-sync-progress__bar {
  position: absolute;
  inset: 0 auto 0 0;
  width: 40%;
  border-radius: 2px;
  background: var(--brand-500);
  animation: mb-sync-indeterminate 1.1s ease-in-out infinite;
}

@keyframes mb-sync-indeterminate {
  0% { left: -40%; }
  100% { left: 100%; }
}

@media (prefers-reduced-motion: reduce) {
  .mb-sync-progress__bar {
    animation: none;
    left: 0;
    width: 100%;
  }
  .mb-row__quick {
    transition: none;
  }
}

/* 首载骨架：与真实行同盒形（头像 38 + 三行条） */
.mb-skel {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.mb-skel__row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-height: 96px;
  padding: 8px 12px 14px 20px;
  box-sizing: border-box;
}

.mb-skel__avatar {
  flex: none;
  width: 38px;
  height: 38px;
  margin-top: 4px;
  border-radius: 50%;
  background: var(--bg-fill);
}

.mb-skel__lines {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 3px;
}

.mb-skel__bar {
  display: block;
  height: 14px;
  border-radius: 7px;
  background: var(--bg-fill);
}

.mb-skel__bar--from { width: 45%; }
.mb-skel__bar--subject { width: 78%; }
.mb-skel__bar--preview { width: 62%; height: 12px; }

@media (prefers-reduced-motion: no-preference) {
  .mb-skel__avatar,
  .mb-skel__bar {
    animation: mb-skel-pulse 1.4s ease-in-out infinite;
  }
}

@keyframes mb-skel-pulse {
  0%, 100% { opacity: 0.55; }
  50% { opacity: 1; }
}

.mb-field__hint {
  flex: none;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  font-size: 10px;
  line-height: 16px;
  white-space: nowrap;
}

/* subject-line ≥22：主题 body(14)，未读 700 / 已读 400（原版 subject-label） */
.mb-row__subject {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 5px;
  min-height: 22px;
  height: 22px;
  color: var(--text-secondary);
  font-size: var(--fm-fs-body);
  font-weight: 400;
  line-height: 22px;
  min-width: 0;
}

.mb-row.is-unread .mb-row__subject {
  color: var(--text-primary);
  font-weight: 700;
}

/* 紧凑 = Flectar dense：行高 44、头像 28、单行、预览隐藏 */
.mb-list.is-compact .mb-row {
  min-height: 44px;
  padding: 8px 16px 8px 20px;
  align-items: center;
}

.mb-list.is-compact .mb-row__avatar {
  width: 28px;
  height: 28px;
  margin-top: 0;
  font-size: var(--fm-fs-micro);
}

.mb-list.is-compact .mb-row__main {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.mb-list.is-compact .mb-row__head {
  min-height: 0;
  flex: 1;
}

.mb-list.is-compact .mb-row__subject {
  margin-top: 0;
  min-height: 0;
  flex: 1;
}

.mb-list.is-compact .mb-preview {
  display: none;
}

.mb-rows__state,
.mb-rows__empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px 12px;
}

.mb-rows__empty {
  flex-direction: column;
  gap: 10px;
  text-align: center;
}

.mb-rows__empty-actions {
  display: flex;
  justify-content: center;
}

.mb-from {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-secondary);
  font-size: var(--fm-fs-secondary);
}

.mb-from.is-unread {
  color: var(--text-primary);
  font-weight: 600;
}

.mb-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
  background: transparent;
}

.mb-from.is-unread .mb-dot {
  background: var(--brand-500);
}

.mb-subject {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.mb-subject.is-unread {
  font-weight: 600;
}

/* 列表里的标星标记 */
.mb-star {
  flex: none;
  color: var(--status-warning);
}

/* 移动到文件夹：原生 select，选中即执行动作并复原占位 */
.mb-move {
  display: inline-flex;
  align-items: center;
}

.mb-select {
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--bg-fill);
  color: var(--text-secondary);
  font-size: 12px;
  cursor: pointer;
}

.mb-select:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

/* 批量条：勾选后出现在表格上方 */
.mb-batch {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.mb-batch-count {
  color: var(--text-secondary);
  font-size: 12px;
}

/* 同步状态：上次同步时间 + 新内容提示 */
.mb-sync {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-tertiary);
  font-size: 12px;
  white-space: nowrap;
}

.mb-sync-hint {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--brand-50);
  color: var(--brand-500);
  font-style: normal;
}

/* 会话：列表角标（原版 thread-count 36/42/48×22，accent-soft）+ 阅读区线程条 */
.mb-thread-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 36px;
  height: 22px;
  padding: 0 7px;
  border-radius: 11px;
  background: var(--brand-50);
  color: var(--brand-600);
  font-size: var(--fm-fs-caption);
  font-weight: 700;
  font-style: normal;
  line-height: 22px;
}

/* 会话手风琴（原版 accordion）：每封一个线程头，展开项透明融入正文卡 */
.mb-accordion {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 12px;
}

.mb-accordion__item {
  display: block;
}

.mb-thread-head--row {
  width: 100%;
  margin-bottom: 0;
  border: 1px solid var(--border-subtle, #ebeef5);
  background: var(--bg-container, #fff);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.mb-accordion__item.is-open .mb-thread-head--row {
  border-color: transparent;
  background: transparent;
}

/* 仅读屏可见：给原生 select 一个可访问名称 */
.mb-sr {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.mb-preview {
  /* Flectar detail-line 20，与主题行间距 5 */
  margin-top: 5px;
  min-height: 20px;
  color: var(--text-tertiary, #909399);
  font-size: var(--fm-fs-caption);
  /* 预览行数由行内 -webkit-line-clamp 控制：1 行截断、2 行折行 */
  display: -webkit-box;
  -webkit-box-orient: vertical;
  overflow: hidden;
  line-height: 20px;
}

.mb-preview.is-lines-1 {
  -webkit-line-clamp: 1;
}

.mb-preview.is-lines-2 {
  -webkit-line-clamp: 2;
}

/* 视图设置悬浮面板（密度 / 预览行数）：覆盖在工具栏下方，不再把列表往下推；同步细条出现时同步下移 */
.mb-view-panel {
  position: absolute;
  top: calc(var(--fm-toolbar-h) + 8px);
  right: var(--fm-content-inset);
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  max-width: calc(100% - var(--fm-content-inset) * 2);
  padding: 8px 10px;
  border: 1px solid var(--border-subtle, #ebeef5);
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-container, #fff);
  box-shadow: var(--shadow-lg);
}

/* 阅读回执面板：与视图设置同款浮层，展示最近发出的回执与被打开情况 */
.mb-track-panel {
  position: absolute;
  top: calc(var(--fm-toolbar-h) + 8px);
  left: var(--fm-content-inset);
  right: var(--fm-content-inset);
  z-index: 22;
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 320px;
  padding: 8px 10px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm, 6px);
  background: var(--bg-container);
  box-shadow: var(--shadow-lg);
}

.mb-track-panel__head {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mb-track-panel__title {
  flex: none;
  color: var(--text-primary);
  font-size: var(--fm-fs-body);
  font-weight: 600;
}

.mb-track-panel__note {
  flex: 0 1 auto;
  min-width: 0;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-overline);
  font-style: normal;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mb-track-panel__icon {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
}

.mb-track-panel__icon:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}

.mb-track-panel__empty {
  padding: 8px 2px;
  color: var(--text-tertiary);
  font-size: var(--fm-fs-caption);
}

.mb-track-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
}

.mb-track-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 5px 2px;
  border-top: 1px solid var(--border-subtle);
  font-size: var(--fm-fs-caption);
}

.mb-track-row:first-child {
  border-top: 0;
}

.mb-track-row__state {
  flex: none;
  width: 82px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--bg-fill);
  color: var(--text-tertiary);
  line-height: 18px;
  text-align: center;
}

.mb-track-row__state.is-open {
  background: var(--brand-50);
  color: var(--brand-600);
  font-weight: 600;
}

.mb-track-row__subject {
  flex: 1 1 auto;
  min-width: 0;
  color: var(--text-primary);
}

.mb-track-row__to {
  flex: 0 1 150px;
  min-width: 0;
  color: var(--text-tertiary);
}

.mb-track-row__time {
  flex: none;
  width: 84px;
  color: var(--text-tertiary);
  text-align: right;
  white-space: nowrap;
}

.mb-list:has(.mb-sync-state) .mb-view-panel {  top: calc(var(--fm-toolbar-h) + 41px);
}

.mb-view-panel__field {
  display: flex;
  align-items: center;
  gap: 8px;
}

.mb-view-panel__label {
  color: var(--text-secondary, #606266);
  font-size: 12px;
  white-space: nowrap;
}

/* 紧凑密度：行内上下留白收紧，预览让位给行数上限 */
.mb-list.is-compact .mb-table .vxe-body--row td {
  padding-top: 3px !important;
  padding-bottom: 3px !important;
}

.mb-list.is-compact .mb-preview {
  margin-top: 0;
  font-size: 11.5px;
}

.mb-time {
  color: var(--text-tertiary, #909399);
  font-size: var(--fm-fs-overline);
  white-space: nowrap;
}

.mb-detail {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
}

/* 线程头（Flectar ThreadMessageHeader）：高 17+23+24=64；头像 38、x 16 → 内容 x 64 */
.mb-thread-head {
  position: relative;
  flex: none;
  height: 64px;
  margin-bottom: 12px;
  border: 1px solid var(--border-subtle, #ebeef5);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-container, #fff);
  overflow: hidden;
}

.mb-thread-head.is-open {
  background: transparent;
  border-color: transparent;
}

.mb-thread-head__hit {
  display: flex;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 16px;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.mb-thread-head__chev {
  flex: none;
  color: var(--text-tertiary);
}

.mb-thread-head__avatar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  margin-right: 10px;
  border-radius: 50%;
  background: var(--brand-100);
  color: var(--brand-600);
  font-size: var(--fm-fs-caption);
  font-weight: 600;
  text-transform: uppercase;
}

.mb-thread-head__main {
  flex: 1;
  min-width: 0;
  padding: 7px 0 0;
}

.mb-thread-head__sender {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 23px;
}

.mb-thread-head__from {
  flex: 1;
  min-width: 0;
  color: var(--text-primary);
  font-size: var(--fm-fs-body);
  font-weight: 700;
  line-height: 23px;
}

.mb-thread-head__time {
  flex: none;
  color: var(--text-tertiary, #909399);
  font-size: var(--fm-fs-caption);
  line-height: 23px;
}

.mb-thread-head__detail {
  height: 24px;
  color: var(--text-secondary, #606266);
  font-size: var(--fm-fs-secondary);
  line-height: 24px;
}

.mb-head {
  margin: 0 0 12px;
  padding: 10px 12px;
  border: 1px solid var(--border-subtle, #ebeef5);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-fill, #f7f8fa);
  font-size: 12px;
}

.mb-head div {
  display: flex;
  gap: 10px;
  padding: 2px 0;
}

.mb-head dt {
  flex: none;
  width: 52px;
  color: var(--text-tertiary, #909399);
}

.mb-head dd {
  margin: 0;
  min-width: 0;
  color: var(--text-secondary);
  word-break: break-all;
}

/* 附件行：文件名 + 体积 + 预览/下载；名字超长省略，按钮不被挤走 */
.mb-attachments {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.mb-attach {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text-secondary);
}

.mb-attach-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mb-attach-size {
  flex: none;
  color: var(--text-tertiary);
  font-size: 11px;
  font-style: normal;
}

.mb-attach-tip {
  flex: 1 0 100%;
  font-size: 11px;
  color: var(--text-tertiary);
}

.mb-size {
  margin-left: 4px;
  color: var(--text-tertiary);
  font-style: normal;
}

/* ---------- 验证码工作台：详情横幅 + 列表胶囊 ---------- */
.mb-code {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 12px;
  padding: 10px 14px;
  border: 1px solid var(--brand-100);
  border-radius: var(--radius-md, 8px);
  background: var(--brand-50);
}
.mb-code-main {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mb-code-label {
  font-size: 12px;
  color: var(--text-secondary);
}
.mb-code-value {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: 20px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 0.08em;
  color: var(--brand-500);
  user-select: all;
}
.mb-code-copy {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border: 1px solid var(--brand-300);
  border-radius: 999px;
  background: var(--bg-container, #fff);
  color: var(--brand-500);
  font: inherit;
  font-size: 12px;
  line-height: 1.2;
  cursor: pointer;
  transition: border-color 0.15s var(--ease-out, ease), background 0.15s var(--ease-out, ease);
}
.mb-code-copy:hover {
  border-color: var(--brand-500);
  background: var(--brand-50);
}
.mb-code-expire {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-tertiary, #909399);
}
.mb-code-expire.is-out {
  color: var(--status-error);
}

.mb-code-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 4px;
  padding: 1px 8px;
  border: 1px dashed var(--brand-300);
  border-radius: 999px;
  background: var(--brand-50);
  color: var(--brand-500);
  font: inherit;
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
  transition: border-color 0.15s var(--ease-out, ease);
}
.mb-code-chip b {
  font-family: var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-weight: 700;
  letter-spacing: 0.06em;
}
.mb-code-chip:hover {
  border-style: solid;
}
/* 复制成功后的即时反馈：chip 与横幅按钮同用一套成功态 */
.mb-code-chip.is-copied,
.mb-code-copy.is-copied {
  border-color: var(--status-success);
  border-style: solid;
  color: var(--status-success);
  background: var(--bg-fill);
}

/* 疑似验证码：裸数字兜底命中，弱化为警示色，避免与确定码混淆 */
.mb-code-chip.is-uncertain {
  border-color: var(--sev-p2-border);
  background: var(--sev-p2-bg);
  color: var(--status-warning);
}
.mb-code-chip.is-uncertain.is-copied {
  border-color: var(--status-success);
  background: var(--bg-fill);
  color: var(--status-success);
}
.mb-code-flag {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--status-warning);
  color: #fff;
  font-size: 10px;
  line-height: 1.2;
}
.mb-code.is-uncertain {
  border-color: var(--sev-p2-border);
  background: var(--sev-p2-bg);
}

.mb-html {
  flex: 1;
  width: 100%;
  min-height: 360px;
  border: 1px solid var(--border-subtle, #ebeef5);
  border-radius: var(--radius-md, 8px);
  background: #fff;
}

.mb-text {
  flex: 1;
  margin: 0;
  padding: 14px 16px;
  overflow: auto;
  border: 1px solid var(--border-subtle, #ebeef5);
  border-radius: var(--radius-md, 8px);
  background: var(--bg-container, #fff);
  color: var(--text-primary);
  font: 13px/1.75 var(--font-sans, inherit);
  white-space: pre-wrap;
  word-break: break-word;
}

.mb-compose {
  display: flex;
  flex-direction: column;
  gap: 10px;
  overflow: auto;
}

.mb-field {
  display: flex;
  align-items: center;
  gap: 10px;
}

.mb-field--body {
  align-items: flex-start;
}

.mb-label {
  flex: none;
  width: 62px;
  color: var(--text-secondary);
  font-size: 12px;
}

.mb-input,
.mb-textarea {
  flex: 1;
  width: 100%;
  padding: 7px 10px;
  border: 1px solid var(--border-default, #dcdfe6);
  border-radius: var(--radius-sm, 6px);
  outline: none;
  background: var(--bg-container, #fff);
  color: var(--text-primary);
  font-size: 13px;
  font-family: inherit;
}

.mb-input:focus,
.mb-textarea:focus {
  border-color: var(--brand-500);
}

.mb-textarea {
  resize: vertical;
  min-height: 220px;
  line-height: 1.7;
}

.mb-compose-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-top: 4px;
}

.mb-sender {
  color: var(--text-tertiary, #909399);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.mb-sender em {
  font-style: normal;
  color: var(--status-warning, #e6a23c);
}

/* 窄宽工具栏：只收标题与搜索，不缩放 36px 方形按钮；同步状态细条继续单行省略 */
@media (max-width: 460px) {
  .mb-toolbar {
    gap: 4px;
    padding: 0 8px;
  }

  .mb-title {
    max-width: 56px;
  }

  .mb-search {
    min-width: 72px;
    padding: 0 6px;
  }

  .mb-sync-state {
    margin-inline: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .mb-row__check {
    transition: none;
  }
}
</style>
