<template>
  <div
    class="we"
    @dragover.prevent
    @dragenter.prevent="onDragEnter"
    @dragleave="onDragLeave"
    @drop.prevent="onDrop"
  >
    <!-- ============ 顶部命令栏 ============ -->
    <div class="we-bar">
      <div class="we-nav">
        <button class="we-btn" title="后退" :disabled="!canBack" @click="goBack">
          <el-icon><ArrowLeft /></el-icon>
        </button>
        <button class="we-btn" title="前进" :disabled="!canForward" @click="goForward">
          <el-icon><ArrowRight /></el-icon>
        </button>
        <button class="we-btn" title="向上" :disabled="!canGoUp" @click="goUp">
          <el-icon><Top /></el-icon>
        </button>
      </div>

      <div class="we-address">
        <el-icon class="we-address-ico"><Monitor /></el-icon>
        <input
          v-model="pathInput"
          class="we-address-input"
          spellcheck="false"
          @keyup.enter="navigate(pathInput)"
        />
      </div>

      <div class="we-search">
        <el-icon class="we-search-ico"><Search /></el-icon>
        <input
          ref="searchInput"
          v-model="filterText"
          class="we-search-input"
          :placeholder="'搜索 ' + currentName"
          spellcheck="false"
        />
      </div>
    </div>

    <!-- 面包屑层级条：地址栏始终保留，面包屑只做层级导航补充 -->
    <div class="we-crumbs">
      <template v-for="(c, i) in crumbs" :key="c.path + '-' + i">
        <span v-if="i" class="we-crumb-sep">›</span>
        <span
          class="we-crumb"
          :class="{ cur: i === crumbs.length - 1 }"
          :title="c.path"
          @click="navigate(c.path)"
        >{{ c.label }}</span>
      </template>
    </div>

    <!-- 操作行（「上传文件夹」必须位于「上传」之前：浏览器探针按 .we-action:has-text("上传") 取最后一个） -->
    <div class="we-actions">
      <button class="we-action" @click="openMkdir">
        <el-icon><FolderAdd /></el-icon><span>新建文件夹</span>
      </button>
      <button class="we-action" @click="pickFolder">
        <el-icon><FolderOpened /></el-icon><span>上传文件夹</span>
      </button>
      <button class="we-action" @click="pickFiles">
        <el-icon><Upload /></el-icon><span>上传</span>
      </button>
      <button class="we-action" @click="load">
        <el-icon><Refresh /></el-icon><span>刷新</span>
      </button>
      <button class="we-action" @click="openUsage">
        <el-icon><PieChart /></el-icon><span>占用分析</span>
      </button>
      <template v-if="selectedSet.size">
        <button class="we-action" @click="batchDelete">
          <el-icon><Delete /></el-icon><span>批量删除</span>
        </button>
        <button class="we-action" @click="batchDownload">
          <el-icon><Download /></el-icon><span>批量下载</span>
        </button>
        <button v-if="selectedSet.size > 1" class="we-action" @click="batchMove">
          <el-icon><Position /></el-icon><span>批量移动</span>
        </button>
      </template>
      <input
        ref="fileInput"
        type="file"
        multiple
        class="we-file-input"
        @change="onFilePicked"
      />
      <input
        ref="dirInput"
        type="file"
        multiple
        webkitdirectory
        directory
        class="we-file-input"
        @change="onDirPicked"
      />
    </div>

    <!-- ============ 主体：左导航 + 右内容 ============ -->
    <div class="we-body">
      <!-- 左侧导航窗格 -->
      <aside class="we-pane">
        <div class="we-pane-sec">快速访问</div>
        <div class="we-pane-item" @click="navigate(homePath)">
          <el-icon class="we-pane-ico we-pane-ico--home"><HomeFilled /></el-icon>
          <span>主页</span>
        </div>

        <div class="we-pane-sec we-pane-sec--tree" @click="navExpanded = !navExpanded">
          <el-icon class="we-caret"><CaretBottom v-if="navExpanded" /><CaretRight v-else /></el-icon>
          <el-icon class="we-pane-ico we-pane-ico--pc"><Monitor /></el-icon>
          <span>此电脑</span>
        </div>

        <div v-if="navExpanded" class="we-pane-children">
          <div
            v-for="(d, i) in drives"
            :key="i"
            class="we-pane-item we-pane-item--drive"
            :class="{ active: isSamePath(currentPath, driveRoot(d)) }"
            @click="navigate(driveRoot(d))"
          >
            <span class="we-drive-ico" v-html="driveSvg(17)"></span>
            <span class="we-drive-label">{{ driveLabel(d) }}</span>
          </div>
        </div>
      </aside>

      <!-- 右侧内容窗格 -->
      <section
        class="we-content"
        @click="clearSelection(); closeMenu()"
        @contextmenu.prevent="onEmptyContextMenu($event)"
      >
        <!-- 列状视图（macOS Finder） -->
        <div v-if="viewMode === 'columns'" class="we-columns" @click.stop>
          <div v-for="(col, ci) in colStack" :key="ci" class="we-col">
            <!-- 目录列 -->
            <div v-if="!col.file" v-loading="col.loading" class="we-col-list">
              <button
                v-for="f in colSorted(col)"
                :key="f.name"
                class="we-col-row"
                :class="{ selected: col.selected === f.name, 'move-over': moveOver === f.name }"
                draggable="true"
                @click.stop="onColPick(ci, f)"
                @contextmenu.prevent.stop="onFileContextMenu($event, f)"
                @dragstart="onRowDragStart($event, f)"
                @dragend="onRowDragEnd"
                @dragover="onFolderDragOver($event, f)"
                @dragleave="onFolderDragLeave(f)"
                @drop="onColDrop($event, ci, f)"
              >
                <span class="we-col-glyph" v-html="iconSvg(f, 17)"></span>
                <span class="we-col-name">{{ f.name }}</span>
                <span v-if="f.isDir" class="we-col-caret">›</span>
              </button>
              <div v-if="!col.loading && col.error" class="we-col-empty we-col-error">{{ col.error }}</div>
              <div v-else-if="!col.loading && !col.files.length" class="we-col-empty">空文件夹</div>
            </div>
            <!-- 预览列（文件） -->
            <div v-else v-loading="col.previewLoading" class="we-col-preview">
              <img v-if="col.previewUrl" :src="col.previewUrl" class="we-col-preview-img" />
              <span v-else class="we-col-preview-icon" v-html="iconSvg(col.file, 72)"></span>
              <b class="we-col-preview-name">{{ col.file.name }}</b>
              <div class="we-col-preview-meta">
                <div><span>类型</span>{{ typeLabel(col.file) }}</div>
                <div><span>大小</span>{{ col.file.isDir ? '—' : formatSize(col.file.size) }}</div>
                <div><span>修改日期</span>{{ formatDateShort(col.file.modified) }}</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 大图标视图 -->
        <div v-else-if="viewMode === 'icons'" v-loading="loading" class="we-icons">
          <button
            v-for="file in displayFiles"
            :key="file.name"
            class="we-icon-cell"
            :class="{ selected: isSelected(file.name), 'move-over': moveOver === file.name }"
            draggable="true"
            @click.stop="onCellClick(file, $event)"
            @dblclick.stop="onOpen(file)"
            @contextmenu.prevent.stop="onFileContextMenu($event, file)"
            @dragstart="onRowDragStart($event, file)"
            @dragend="onRowDragEnd"
            @dragover="onFolderDragOver($event, file)"
            @dragleave="onFolderDragLeave(file)"
            @drop="onFolderDrop($event, file)"
          >
            <span class="we-icon-glyph" v-html="iconSvg(file, 46)"></span>
            <span class="we-icon-label">{{ file.name }}</span>
          </button>
          <div v-if="!loading && displayFiles.length === 0" class="we-empty" :class="{ 'we-empty--error': !!loadError }">
            <span v-html="folderSvg(44)"></span>
            <p>{{ emptyHint }}</p>
          </div>
        </div>

        <!-- 列表视图 -->
        <div v-else-if="viewMode === 'list'" v-loading="loading" class="we-list">
          <button
            v-for="file in displayFiles"
            :key="file.name"
            class="we-list-cell"
            :class="{ selected: isSelected(file.name), 'move-over': moveOver === file.name }"
            draggable="true"
            @click.stop="onCellClick(file, $event)"
            @dblclick.stop="onOpen(file)"
            @contextmenu.prevent.stop="onFileContextMenu($event, file)"
            @dragstart="onRowDragStart($event, file)"
            @dragend="onRowDragEnd"
            @dragover="onFolderDragOver($event, file)"
            @dragleave="onFolderDragLeave(file)"
            @drop="onFolderDrop($event, file)"
          >
            <span class="we-list-glyph" v-html="iconSvg(file, 16)"></span>
            <span class="we-list-label">{{ file.name }}</span>
          </button>
          <div v-if="!loading && displayFiles.length === 0" class="we-empty we-empty--small" :class="{ 'we-empty--error': !!loadError }">
            {{ emptyHint }}
          </div>
        </div>

        <!-- 详细信息视图 -->
        <div v-else v-loading="loading" class="we-details">
          <table class="we-table">
            <thead>
              <tr>
                <th class="col-name" @click="setSort('name')">名称<span v-if="sortKey === 'name'" class="we-sort-arrow">{{ sortAsc ? '▲' : '▼' }}</span></th>
                <th class="col-date" @click="setSort('modified')">修改日期<span v-if="sortKey === 'modified'" class="we-sort-arrow">{{ sortAsc ? '▲' : '▼' }}</span></th>
                <th class="col-type" @click="setSort('type')">类型<span v-if="sortKey === 'type'" class="we-sort-arrow">{{ sortAsc ? '▲' : '▼' }}</span></th>
                <th class="col-size" @click="setSort('size')">大小<span v-if="sortKey === 'size'" class="we-sort-arrow">{{ sortAsc ? '▲' : '▼' }}</span></th>
                <th class="col-owner">所有者</th>
                <th class="col-perm">权限</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="file in displayFiles"
                :key="file.name"
                :class="{ selected: isSelected(file.name), 'move-over': moveOver === file.name }"
                draggable="true"
                @click.stop="onCellClick(file, $event)"
                @dblclick.stop="onOpen(file)"
                @contextmenu.prevent.stop="onFileContextMenu($event, file)"
                @dragstart="onRowDragStart($event, file)"
                @dragend="onRowDragEnd"
                @dragover="onFolderDragOver($event, file)"
                @dragleave="onFolderDragLeave(file)"
                @drop="onFolderDrop($event, file)"
              >
                <td class="col-name">
                  <div class="we-name-inner">
                    <span class="we-list-glyph" v-html="iconSvg(file, 17)"></span>
                    <span class="we-table-name">{{ file.name }}</span>
                  </div>
                </td>
                <td class="col-date">{{ formatDateShort(file.modified) }}</td>
                <td class="col-type"><span class="we-type-tag">{{ typeLabel(file) }}</span></td>
                <td class="col-size">{{ file.isDir ? '—' : formatSize(file.size) }}</td>
                <td class="col-owner">{{ file.owner || '—' }}</td>
                <td class="col-perm">{{ file.perms || '—' }}</td>
              </tr>
            </tbody>
          </table>
          <div v-if="!loading && displayFiles.length === 0" class="we-empty we-empty--small" :class="{ 'we-empty--error': !!loadError }">
            {{ emptyHint }}
          </div>
        </div>
      </section>
    </div>

    <!-- 传输状态 -->
    <div v-if="transfers.length" class="we-transfers">
      <div v-for="(t, i) in transfers" :key="i" class="we-tr">
        <el-icon class="we-tr-ico">
          <CircleCheck v-if="t.state === 'done'" />
          <CircleClose v-else-if="t.state === 'error'" />
          <Loading v-else />
        </el-icon>
        <span class="we-tr-name">{{ t.name }}</span>
        <span class="we-tr-state">{{ stateText(t.state) }}</span>
      </div>
    </div>

    <!-- 拖拽遮罩 -->
    <div v-if="dragging" class="we-drop">
      <el-icon :size="46"><Upload /></el-icon>
      <p>松开以上传到当前文件夹</p>
    </div>

    <!-- 右键菜单 -->
    <Teleport to="body">
      <div
        v-if="menu.visible"
        ref="menuEl"
        class="we-menu"
        :style="{ left: menu.x + 'px', top: menu.y + 'px' }"
        @click.stop
      >
        <template v-for="(item, i) in menu.items" :key="i">
          <div v-if="item.divider" class="we-menu-divider" />
          <div
            v-else
            class="we-menu-item"
            :class="{ danger: item.danger }"
            @click="item.action"
          >
            <el-icon><component :is="item.icon" /></el-icon>
            <span>{{ item.label }}</span>
          </div>
        </template>
      </div>
    </Teleport>

    <!-- 新建文件夹 -->
    <ReDialog
      v-model="mkdirVisible"
      title="新建文件夹"
      width="340px"
      append-to-body
      class="we-mini-dialog"
    >
      <el-input
        v-model="newName"
        placeholder="文件夹名称"
        autofocus
        @keyup.enter="confirmMkdir"
      />
      <template #footer>
        <ReButton @click="mkdirVisible = false">取消</ReButton>
        <ReButton type="primary" :disabled="!newName.trim()" @click="confirmMkdir">
          创建
        </ReButton>
      </template>
    </ReDialog>

    <!-- 文本编辑 -->
    <ReDialog
      v-model="editorVisible"
      :title="'编辑 - ' + (editorName || '')"
      width="70%"
      append-to-body
      class="we-editor-dialog"
      :before-close="guardCloseEditor"
    >
      <el-input
        v-model="editorContent"
        type="textarea"
        :rows="20"
        class="we-editor-area"
      />
      <template #footer>
        <span v-if="editorDirty" class="we-editor-dirty">有未保存的修改</span>
        <ReButton type="primary" :loading="saving" @click="saveEditor">
          保存
        </ReButton>
      </template>
    </ReDialog>

    <!-- 图片预览 -->
    <ReDialog
      v-model="previewVisible"
      :title="'预览 - ' + previewName"
      width="78%"
      top="6vh"
      append-to-body
      destroy-on-close
      class="we-preview-dialog"
      @close="closePreview"
    >
      <div v-loading="previewLoading" class="we-preview">
        <img v-if="previewUrl" :src="previewUrl" :alt="previewName" class="we-preview-img" />
      </div>
      <template #footer>
        <div class="we-preview-foot">
          <ReButton size="small" :disabled="!canPrevImage" @click="stepPreview(-1)">上一张</ReButton>
          <span class="we-preview-meta dim">
            {{ previewName }} · {{ formatSize(previewSize) }}<template v-if="previewList.length > 1"> · {{ previewIndex + 1 }}/{{ previewList.length }}</template>
          </span>
          <ReButton size="small" :disabled="!canNextImage" @click="stepPreview(1)">下一张</ReButton>
        </div>
      </template>
    </ReDialog>

    <!-- 权限编辑（类 Unix） -->
    <ReDialog
      v-model="permVisible"
      title="权限"
      width="430px"
      append-to-body
      destroy-on-close
      class="we-perm-dialog"
    >
      <div v-loading="permLoading">
        <div class="we-perm-owner">
          <span>所有者：<b>{{ permOwner }}</b></span>
          <span>组：<b>{{ permGroup }}</b></span>
        </div>
        <table class="we-perm-table">
          <thead>
            <tr>
              <th></th>
              <th v-for="b in PERM_BITS" :key="b">{{ b }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(g, gi) in permBits" :key="gi">
              <th>{{ PERM_GROUPS[gi] }}</th>
              <td v-for="(v, bi) in g" :key="bi">
                <el-checkbox v-model="permBits[gi][bi]" />
              </td>
            </tr>
          </tbody>
        </table>
        <div class="we-perm-mode">
          数字模式：<b class="mono">{{ permMode }}</b>
        </div>
      </div>
      <template #footer>
        <ReButton @click="permVisible = false">取消</ReButton>
        <ReButton type="primary" :loading="permSaving" @click="savePerms">应用</ReButton>
      </template>
    </ReDialog>

    <!-- 磁盘占用分析 -->
    <ReDialog
      v-model="usageVisible"
      title="磁盘占用分析"
      width="560px"
      top="8vh"
      append-to-body
      destroy-on-close
      class="we-usage-dialog"
    >
      <div v-loading="usageLoading" class="we-usage">
        <div v-if="usageError" class="we-usage-error">读取占用信息失败：{{ usageError }}</div>
        <template v-else-if="usageRoot">
          <div class="we-usage-summary">
            <span class="we-usage-path" :title="usageRoot.path">{{ usageRoot.path }}</span>
            <span v-if="usageRoot.totalSpace">总容量 {{ formatSize(usageRoot.totalSpace) }}</span>
            <span v-if="usageRoot.freeSpace">可用 {{ formatSize(usageRoot.freeSpace) }}</span>
            <span>占用 {{ formatSize(usageRoot.size) }}</span>
          </div>
          <el-tree
            :data="usageTree"
            node-key="path"
            :props="{ label: 'name', children: 'children' }"
            default-expand-all
            :expand-on-click-node="false"
            class="we-usage-tree"
          >
            <template #default="{ data }">
              <span class="we-usage-node">
                <span class="we-usage-name" :title="data.path">{{ data.isDir ? '📁' : '📄' }} {{ data.name }}</span>
                <span class="we-usage-size">{{ formatSize(data.size) }}</span>
                <span v-if="data.isDir && data.fileCount != null" class="we-usage-count">
                  {{ data.dirCount || 0 }} 目录 / {{ data.fileCount || 0 }} 文件
                </span>
              </span>
            </template>
          </el-tree>
        </template>
      </div>
    </ReDialog>

    <!-- 状态栏 -->
    <div class="we-status">
      <span class="we-status-count">
        {{ displayFiles.length }} 个项目<template v-if="selectedSet.size === 1">　已选择 1 项</template><template v-else-if="selectedSet.size > 1">　已选择 {{ selectedSet.size }} 项</template>
      </span>
      <ReButtonGroup
        class="we-status-views"
        :model-value="viewMode"
        :options="viewModeOptions"
        ariaLabel="查看方式"
        iconOnly
        density="compact"
        @change="viewMode = $event as HostFileViewMode"
      />
    </div>

    <!-- 选择器模式底部操作条：把当前目录 / 选中文件回填到调用方的输入框 -->
    <div v-if="pickMode" class="we-pick">
      <span class="we-pick-path" :title="pickPath">{{ pickPath }}</span>
      <div class="we-pick-actions">
        <ReButton size="small" @click="pickCurrentDir">选择此目录</ReButton>
        <ReButton size="small" type="primary" :disabled="!pickableFile" @click="pickSelectedFile">
          选择该文件
        </ReButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { message } from "@repo/core";
import ReButtonGroup from "@repo/ui/re-button-group";
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { ElMessageBox } from "element-plus";
import {
  FolderAdd, Upload, Refresh, Top, Search,
  ArrowLeft, ArrowRight,
  CircleCheck, CircleClose, Loading,
  View, Edit, Download, EditPen, Delete,
  Monitor, HomeFilled, CaretBottom, CaretRight,
  Key, FolderOpened, PieChart, Position,
} from "@element-plus/icons-vue";
import {
  fetchHostFiles,
  fetchHostProfileSection,
  readHostFileContent,
  writeHostFileContent,
  mkdirHostFile,
  deleteHostFile,
  renameHostFile,
  uploadHostFile,
  downloadHostFile,
  fetchHostPerms,
  saveHostPerms,
  fetchDiskUsage,
  type HostFileItem,
  type DiskUsageNode,
} from "../api";
import ReDialog from "@repo/ui/re-dialog";
import ReButton from "@repo/ui/re-button";

interface Props {
  hostId: number;
  initialPath?: string;
  platform?: string;
  /**
   * 选择器模式：底部出现「选择当前目录 / 选择该文件」，用于给项目地址、日志地址等
   * 输入框挑一个主机路径。默认关闭，不影响资产管理里正常浏览文件的行为。
   */
  pickMode?: boolean;
}
const props = withDefaults(defineProps<Props>(), {
  initialPath: "",
  platform: "LINUX",
  pickMode: false,
});

const emit = defineEmits<{
  /** pickMode 下用户确认路径：绝对路径字符串 */
  pick: [path: string];
}>();

const isWindows = computed(() => "WINDOWS" === (props.platform || "").toUpperCase());
const sep = computed(() => (isWindows.value ? "\\" : "/"));
const defaultRoot = computed(() => (isWindows.value ? "C:\\" : "/"));
const homePath = computed(() => defaultRoot.value);

const currentPath = ref(props.initialPath || defaultRoot.value);
const pathInput = ref(currentPath.value);
const files = ref<HostFileItem[]>([]);
const loading = ref(false);
/** 当前目录的加载失败原因：非空表示「读不到」，不能显示成「此文件夹为空」 */
const loadError = ref("");
const selected = ref("");
/** 多选集合：普通点击=单选替换，Ctrl+点击=切换，Shift+点击=范围连选，点空白=清空 */
const selectedSet = ref<Set<string>>(new Set());
const filterText = ref("");
type HostFileViewMode = "icons" | "list" | "details" | "columns";
const viewMode = ref<HostFileViewMode>("icons");
const viewModeOptions = [
  { value: "icons", label: "大图标", title: "大图标", icon: "Grid" },
  { value: "list", label: "列表", title: "列表", icon: "Menu" },
  { value: "details", label: "详细信息", title: "详细信息", icon: "Tickets" },
  { value: "columns", label: "列状（macOS）", title: "列状（macOS）", icon: "Operation" },
];
const navExpanded = ref(true);
const drives = ref<any[]>([]);

/* ---------- 列状视图（macOS Finder） ---------- */
interface Col {
  path: string;
  files: HostFileItem[];
  loading: boolean;
  selected: string;
  /** 预览列承载的文件（存在时该列为预览列） */
  file?: HostFileItem;
  previewUrl?: string;
  previewLoading?: boolean;
  /** 加载失败原因：空目录与读不到是两回事，不能都显示成「空文件夹」 */
  error?: string;
}
const colStack = ref<Col[]>([]);
async function loadColFiles(col: Col): Promise<void> {
  col.loading = true;
  col.error = "";
  try {
    col.files = await fetchHostFiles(props.hostId, col.path);
  } catch (e: any) {
    col.files = [];
    col.error = e?.message || String(e);
  } finally {
    col.loading = false;
  }
}
/** 释放列持有的图片 blob URL，防止列被截断/重建后泄漏 */
function disposeCol(col: Col): void {
  if (col.previewUrl) { URL.revokeObjectURL(col.previewUrl); col.previewUrl = undefined; }
}
function disposeCols(cols: Col[]): void { cols.forEach(disposeCol); }
/** 从指定路径开始重建列栈（单列） */
function startColumns(path: string): void {
  disposeCols(colStack.value);
  const col: Col = { path, files: [], loading: false, selected: "" };
  colStack.value = [col];
  // 必须取回代理对象：ref 数组会包装元素，直接改原对象不触发重绘（加载态会永远转圈）
  void loadColFiles(colStack.value[0]);
}
/**
 * 列状视图下发生删除/重命名/移动/上传等改动后，按各列已有路径重新拉取，
 * 保持已展开的层级不塌陷（navigate 重建走 startColumns，不走这里，避免双重请求）。
 */
async function refreshColumns(): Promise<void> {
  if (viewMode.value !== "columns" || !colStack.value.length) return;
  for (const col of colStack.value) {
    if (col.file) continue; // 预览列不刷新
    await loadColFiles(col);
  }
}
/** 列内文件：与详细信息视图共用排序规则（文件夹优先 + 当前排序键） */
function colSorted(col: Col): HostFileItem[] {
  return [...col.files].sort(cmpFiles);
}
/** 在某列点选：文件夹→截断并追加下一列；文件→追加预览列 */
async function onColPick(colIndex: number, file: HostFileItem): Promise<void> {
  disposeCols(colStack.value.slice(colIndex + 1));
  colStack.value = colStack.value.slice(0, colIndex + 1);
  const col = colStack.value[colIndex];
  col.selected = file.name;
  const full = join(col.path, file.name);
  if (file.isDir) {
    const next: Col = { path: full, files: [], loading: false, selected: "" };
    colStack.value.push(next);
    await loadColFiles(colStack.value[colStack.value.length - 1]);
    return;
  }
  const image = isImageLike(file.name);
  const preview: Col = {
    path: full, files: [], loading: false, selected: "",
    file, previewLoading: image,
  };
  colStack.value.push(preview);
  if (image) {
    const colRef = colStack.value[colStack.value.length - 1];
    try {
      const blob = await downloadHostFile(props.hostId, full);
      colRef.previewUrl = URL.createObjectURL(blob);
    } catch {
      colRef.previewUrl = "";
    } finally {
      colRef.previewLoading = false;
    }
  }
}

const transfers = ref<Array<{ name: string; state: "doing" | "done" | "error" }>>([]);
let dragCounter = 0;
const dragging = ref(false);
const fileInput = ref<HTMLInputElement>();
/** 文件夹上传输入（webkitdirectory） */
const dirInput = ref<HTMLInputElement>();
/** 搜索框引用：Ctrl+F 聚焦 */
const searchInput = ref<HTMLInputElement>();
/** 内部拖拽移动：被拖动的文件（外部拖入上传时该值为空） */
const moveFile = ref<HostFileItem | null>(null);
/** 拖拽悬停的目标文件夹名，用于高亮 */
const moveOver = ref("");

interface MenuItem {
  label?: string; icon?: any; action?: () => void; divider?: boolean; danger?: boolean;
}
const menu = ref<{ visible: boolean; x: number; y: number; items: MenuItem[] }>({
  visible: false, x: 0, y: 0, items: [],
});
const menuEl = ref<HTMLElement>();
/** 打开菜单：先按鼠标位置渲染，再按视口钳位，防止菜单溢出屏幕（右侧/底部翻转） */
function showMenuAt(e: MouseEvent, items: MenuItem[]) {
  const x = e.clientX;
  const y = e.clientY;
  menu.value = { visible: true, x, y, items };
  void nextTick(() => {
    const el = menuEl.value;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - r.width - 8);
    const maxY = Math.max(8, window.innerHeight - r.height - 8);
    menu.value.x = Math.min(x, maxX);
    menu.value.y = Math.min(y, maxY);
  });
}
/** 右键菜单已 teleport 到 body，组件外（左栏/命令栏/弹窗外）的左键点击也要能关闭 */
function onDocPointerDown(e: MouseEvent) {
  if (!menu.value.visible) return;
  const t = e.target as HTMLElement | null;
  if (t && t.closest && t.closest(".we-menu")) return; // 点在菜单内：交给菜单项
  menu.value.visible = false;
}
/**
 * 全局键盘快捷键：
 * Escape 关菜单/编辑器；Ctrl+S 保存编辑器（先于输入框豁免）；
 * Del 删除、F2 重命名、Enter 打开、Ctrl+A 全选、Alt+←/→ 后退/前进、F5 刷新、Ctrl+F 搜索。
 * 输入框聚焦时豁免列表级快捷键，避免干扰正常输入。
 */
function onDocKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (menu.value.visible) { menu.value.visible = false; return; }
    if (editorVisible.value) guardCloseEditor(() => { editorVisible.value = false; });
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "s") {
    if (editorVisible.value) { e.preventDefault(); void saveEditor(); }
    return;
  }
  // 任一弹窗打开时不做列表级快捷键，避免误触发
  if (editorVisible.value || previewVisible.value || permVisible.value || mkdirVisible.value || usageVisible.value) return;
  const t = e.target as HTMLElement | null;
  if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
  if (e.ctrlKey || e.metaKey) {
    if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      selected.value = displayFiles.value[0]?.name || "";
      selectedSet.value = new Set(displayFiles.value.map((f) => f.name));
    } else if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      searchInput.value?.focus();
    }
    return;
  }
  if (e.altKey && e.key === "ArrowLeft" && canBack.value) { e.preventDefault(); goBack(); return; }
  if (e.altKey && e.key === "ArrowRight" && canForward.value) { e.preventDefault(); goForward(); return; }
  if (e.key === "F5") { e.preventDefault(); load(); void refreshColumns(); return; }
  if (e.key === "Delete") {
    const items = selectedItems.value;
    if (items.length === 1) void confirmDelete(items[0]);
    else if (items.length > 1) void batchDelete();
    return;
  }
  if (e.key === "F2") {
    const f = selectedItem.value;
    if (f) { e.preventDefault(); void confirmRename(f); }
    return;
  }
  if (e.key === "Enter") {
    const f = selectedItem.value;
    if (f) { e.preventDefault(); onOpen(f); }
  }
}
function onDocScroll() { if (menu.value.visible) menu.value.visible = false; }
onMounted(() => {
  document.addEventListener("mousedown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeydown);
  window.addEventListener("resize", closeMenu);
  document.addEventListener("scroll", onDocScroll, true);
});
onBeforeUnmount(() => {
  document.removeEventListener("mousedown", onDocPointerDown, true);
  document.removeEventListener("keydown", onDocKeydown);
  window.removeEventListener("resize", closeMenu);
  document.removeEventListener("scroll", onDocScroll, true);
});

const mkdirVisible = ref(false);
const newName = ref("");
const editorVisible = ref(false);
const editorName = ref("");
const editorContent = ref("");
const saving = ref(false);

/* ---------- 图片预览（当前目录图片可在弹窗内前后切换） ---------- */
const previewVisible = ref(false);
const previewName = ref("");
const previewSize = ref(0);
const previewUrl = ref("");
const previewLoading = ref(false);
/** 当前目录下的图片清单与游标：支持「上一张 / 下一张」 */
const previewList = ref<HostFileItem[]>([]);
const previewIndex = ref(0);
const canPrevImage = computed(() => previewIndex.value > 0);
const canNextImage = computed(() => previewIndex.value < previewList.value.length - 1);
async function loadPreviewBlob(file: HostFileItem) {
  previewLoading.value = true;
  if (previewUrl.value) { URL.revokeObjectURL(previewUrl.value); previewUrl.value = ""; }
  try {
    const blob = await downloadHostFile(props.hostId, join(currentPath.value, file.name));
    previewUrl.value = URL.createObjectURL(blob);
  } catch (e: any) {
    message.error("加载图片失败: " + (e?.message || e));
  } finally {
    previewLoading.value = false;
  }
}
async function openImagePreview(file: HostFileItem) {
  previewList.value = files.value.filter((f) => !f.isDir && isImageLike(f.name));
  previewIndex.value = Math.max(0, previewList.value.findIndex((f) => f.name === file.name));
  previewName.value = file.name;
  previewSize.value = file.size;
  previewVisible.value = true;
  await loadPreviewBlob(file);
}
/** 在预览弹窗内切换到当前目录图片列表的上/下一张 */
function stepPreview(delta: number) {
  const next = previewIndex.value + delta;
  if (next < 0 || next >= previewList.value.length) return;
  previewIndex.value = next;
  const f = previewList.value[next];
  previewName.value = f.name;
  previewSize.value = f.size;
  void loadPreviewBlob(f);
}
function closePreview() {
  previewVisible.value = false;
  if (previewUrl.value) { URL.revokeObjectURL(previewUrl.value); previewUrl.value = ""; }
}

/* ---------- 权限编辑（类 Unix） ---------- */
const permVisible = ref(false);
const permPath = ref("");
const permOwner = ref("");
const permGroup = ref("");
const permLoading = ref(false);
const permSaving = ref(false);
/** 三组（所有者/组/其他）× 三位（r/w/x） */
const permBits = ref<boolean[][]>([[false, false, false], [false, false, false], [false, false, false]]);
const PERM_GROUPS = ["所有者", "组", "其他"];
const PERM_BITS = ["读取", "写入", "执行"];
const permMode = computed(() =>
  permBits.value.map(g => (g[0] ? 4 : 0) + (g[1] ? 2 : 0) + (g[2] ? 1 : 0)).join(""));
async function openPerms(file: HostFileItem) {
  const full = join(currentPath.value, file.name);
  permPath.value = full;
  permVisible.value = true;
  permLoading.value = true;
  try {
    const p = await fetchHostPerms(props.hostId, full);
    const digits = String(p.mode).padStart(3, "0").slice(-3).split("").map(Number);
    permBits.value = digits.map(d => [!!(d & 4), !!(d & 2), !!(d & 1)]);
    permOwner.value = p.owner;
    permGroup.value = p.group;
  } catch (e: any) {
    message.error("读取权限失败: " + (e?.message || e));
  } finally {
    permLoading.value = false;
  }
}
async function savePerms() {
  permSaving.value = true;
  try {
    await saveHostPerms(props.hostId, permPath.value, permMode.value);
    message.success("权限已更新");
    permVisible.value = false;
    load();
  } catch (e: any) {
    message.error("更新权限失败: " + (e?.message || e));
  } finally {
    permSaving.value = false;
  }
}

/* ---------- 磁盘占用分析 ---------- */
const usageVisible = ref(false);
const usageLoading = ref(false);
const usageError = ref("");
const usageRoot = ref<DiskUsageNode | null>(null);
async function openUsage() {
  usageVisible.value = true;
  usageLoading.value = true;
  usageError.value = "";
  usageRoot.value = null;
  try {
    usageRoot.value = await fetchDiskUsage(props.hostId, currentPath.value);
  } catch (e: any) {
    usageError.value = e?.message || String(e);
  } finally {
    usageLoading.value = false;
  }
}
interface UsageTreeNode {
  name: string;
  path: string;
  size: number;
  isDir: boolean;
  fileCount?: number;
  dirCount?: number;
  children?: UsageTreeNode[];
}
function toUsageNode(n: DiskUsageNode): UsageTreeNode {
  return {
    name: n.name || n.path,
    path: n.path,
    size: Number(n.size) || 0,
    isDir: !!n.directory,
    fileCount: n.fileCount,
    dirCount: n.dirCount,
    children: Array.isArray(n.children) ? n.children.map(toUsageNode) : [],
  };
}
const usageTree = computed<UsageTreeNode[]>(() =>
  usageRoot.value ? [toUsageNode(usageRoot.value)] : []);

/* ---------- 历史（后退/前进） ---------- */
const hist = ref<string[]>([currentPath.value]);
const hIdx = ref(0);
const canBack = computed(() => hIdx.value > 0);
const canForward = computed(() => hIdx.value < hist.value.length - 1);
const canGoUp = computed(() => {
  const p = currentPath.value;
  if (!p) return false;
  if (isWindows.value) return !/^[a-zA-Z]:\\?$/.test(p);
  return p !== "/";
});

const currentName = computed(() => {
  const p = currentPath.value;
  if (isWindows.value && /^[a-zA-Z]:\\?$/.test(p)) return "此电脑";
  if (!isWindows.value && p === "/") return "根目录";
  const parts = p.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || "";
});

/* ---------- 面包屑（地址栏始终保留，面包屑只做层级导航补充） ---------- */
const crumbs = computed<Array<{ label: string; path: string }>>(() => {
  const p = currentPath.value;
  const out: Array<{ label: string; path: string }> = [];
  if (isWindows.value) {
    const m = p.match(/^([a-zA-Z]:)(\\.*)?$/);
    if (m) {
      const root = m[1].toUpperCase() + "\\";
      out.push({ label: root, path: root });
      let acc = root;
      for (const seg of (m[2] || "").split("\\").filter(Boolean)) {
        acc = acc + seg + "\\";
        out.push({ label: seg, path: acc });
      }
    } else {
      out.push({ label: p, path: p });
    }
  } else {
    out.push({ label: "/", path: "/" });
    let acc = "";
    for (const seg of p.split("/").filter(Boolean)) {
      acc += "/" + seg;
      out.push({ label: seg, path: acc });
    }
  }
  return out;
});

/* ---------- 路径工具 ---------- */
function join(base: string, name: string): string {
  if (!base) return name;
  // 先规范化再拼接：避免 "D:/dir" + "\" 产出 D:/dir\name 这类混合分隔符路径。
  // normalize 可能把 "/" 收敛成空串（Windows 下无盘符根），此时保留原值兜底
  const b = normalize(base) || base;
  return b.endsWith(sep.value) ? b + name : b + sep.value + name;
}
function parentOf(p: string): string {
  if (isWindows.value) {
    // 统一分隔符后再取父：用户手输 "D:/a/b" 时 lastIndexOf("\\") 找不到，
    // 旧逻辑会一路跳回盘根
    const s = normalize(p);
    const trimmed = /^[a-zA-Z]:\\$/.test(s) ? s : s.replace(/\\+$/, "");
    const idx = trimmed.lastIndexOf("\\");
    if (idx < 0) return trimmed;
    if (idx <= 2) return trimmed.substring(0, 3);
    return trimmed.substring(0, idx);
  }
  const idx = p.lastIndexOf("/");
  if (idx <= 0) return "/";
  return p.substring(0, idx);
}
function normalize(p: string): string {
  let s = (p || "").trim().replace(/[\\/]+$/, "");
  if (isWindows.value) {
    s = s.replace(/\//g, "\\");
    if (/^[a-zA-Z]:$/.test(s)) s += "\\";
  } else {
    s = s.replace(/\\/g, "/");
    if (!s.startsWith("/")) s = "/" + s;
  }
  return s;
}
function isSamePath(a: string, b: string): boolean {
  return normalize(a).toLowerCase() === normalize(b).toLowerCase();
}

/* ---------- 驱动器 ---------- */
function driveLetter(d: any): string {
  const n = String(d.name || d.mount || "");
  const m = n.match(/([A-Za-z]):/);
  if (m) return m[1].toUpperCase() + ":";
  return String(d.mount || d.name || "");
}
function driveLabel(d: any): string {
  const letter = driveLetter(d);
  if (/^[A-Za-z]:$/.test(letter)) {
    const tag = String(d.name || "");
    const mm = tag.match(/^(.+?)\s*\([A-Za-z]:\)/);
    const prefix = mm ? mm[1].trim() : "本地磁盘";
    return `${prefix} (${letter})`;
  }
  return String(d.name || d.mount || "");
}
function driveRoot(d: any): string {
  const letter = driveLetter(d);
  if (/^[A-Za-z]:$/.test(letter)) return letter + "\\";
  return String(d.mount || d.name || "/");
}
async function loadDrives() {
  try {
    drives.value = await fetchHostProfileSection(props.hostId, "disks");
  } catch {
    drives.value = [];
  }
}

/* ---------- 选择器模式（pickMode） ---------- */
/** 选中项（仅图标/列表/详细视图有 selected；列状视图不参与文件选择） */
const selectedItem = computed<HostFileItem | undefined>(() => {
  if (!selected.value) return undefined;
  return displayFiles.value.find((f) => f.name === selected.value);
});

/** 当前可回填的路径：选中文件优先，否则当前目录 */
const pickPath = computed(() => {
  const f = selectedItem.value;
  return f && !f.isDir ? join(currentPath.value, f.name) : currentPath.value;
});

/** 只有选中「文件」时才允许「选择该文件」 */
const pickableFile = computed(() => {
  const f = selectedItem.value;
  return !!f && !f.isDir;
});

function pickCurrentDir() {
  clearSelection();
  emit("pick", currentPath.value);
}

function pickSelectedFile() {
  const f = selectedItem.value;
  if (!f || f.isDir) return;
  emit("pick", join(currentPath.value, f.name));
}

/* ---------- 展示列表（过滤 + 文件夹优先排序，详情视图支持表头排序） ---------- */
const emptyHint = computed(() => {
  if (loadError.value) return "无法打开此文件夹：" + loadError.value;
  return filterText.value ? "没有匹配的项目" : "此文件夹为空";
});
const sortKey = ref<"name" | "modified" | "type" | "size">("name");
const sortAsc = ref(true);
function setSort(k: "name" | "modified" | "type" | "size") {
  if (sortKey.value === k) sortAsc.value = !sortAsc.value;
  else { sortKey.value = k; sortAsc.value = true; }
}
function cmpFiles(a: HostFileItem, b: HostFileItem): number {
  if (a.isDir !== b.isDir) return a.isDir ? -1 : 1; // 文件夹恒优先，不随方向翻转
  let r = 0;
  if (sortKey.value === "modified") r = (Date.parse(a.modified || "") || 0) - (Date.parse(b.modified || "") || 0);
  else if (sortKey.value === "size") r = (Number(a.size) || 0) - (Number(b.size) || 0);
  else if (sortKey.value === "type") r = typeLabel(a).localeCompare(typeLabel(b), "zh-Hans-CN");
  if (r === 0) r = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  return sortAsc.value ? r : -r;
}
const displayFiles = computed<HostFileItem[]>(() => {
  const kw = filterText.value.trim().toLowerCase();
  // 兜底：后端异常返回 null/非数组时不要把空态当成崩溃（filter 会直接抛）
  let list = Array.isArray(files.value) ? files.value : [];
  if (kw) list = list.filter(f => f.name.toLowerCase().includes(kw));
  return [...list].sort(cmpFiles);
});

/* ---------- 多选与批量操作 ---------- */
function isSelected(name: string): boolean {
  return selectedSet.value.has(name);
}
/** 单元格点击：普通=单选替换；Ctrl=切换；Shift=从锚点连选 */
function onCellClick(file: HostFileItem, e: MouseEvent) {
  if (e.ctrlKey || e.metaKey) {
    const next = new Set(selectedSet.value);
    if (next.has(file.name)) next.delete(file.name);
    else next.add(file.name);
    selectedSet.value = next;
    selected.value = file.name; // 锚点跟随最后操作项
    return;
  }
  if (e.shiftKey && selected.value) {
    const names = displayFiles.value.map((f) => f.name);
    const a = names.indexOf(selected.value);
    const b = names.indexOf(file.name);
    if (a >= 0 && b >= 0) {
      const [lo, hi] = a <= b ? [a, b] : [b, a];
      selectedSet.value = new Set(names.slice(lo, hi + 1));
    }
    return;
  }
  selected.value = file.name;
  selectedSet.value = new Set([file.name]);
}
/** 清空选择（点空白 / 刷新目录时） */
function clearSelection() {
  selected.value = "";
  selectedSet.value = new Set();
}
/** 当前选中的文件项（按展示顺序） */
const selectedItems = computed<HostFileItem[]>(() =>
  displayFiles.value.filter((f) => selectedSet.value.has(f.name)));

async function batchDelete() {
  const items = selectedItems.value;
  if (!items.length) return;
  try {
    await message.confirm(`确定删除选中的 ${items.length} 项？`, "删除确认", "删除", "取消", "warning");
  } catch { return; }
  let ok = 0;
  const failed: string[] = [];
  for (const it of items) {
    try {
      await deleteHostFile(props.hostId, join(currentPath.value, it.name));
      ok++;
    } catch { failed.push(it.name); }
  }
  if (ok) message.success(`已删除 ${ok} 项`);
  if (failed.length) message.error(`删除失败: ${failed.slice(0, 5).join("、")}${failed.length > 5 ? " 等" : ""}`);
  clearSelection();
  load();
  void refreshColumns();
}

function batchDownload() {
  const items = selectedItems.value;
  if (!items.length) return;
  // 复用单文件下载契约：目录打包 zip、文件直下，多选时逐项触发
  for (const f of items) doDownload(f.name, join(currentPath.value, f.name), f.isDir);
  if (items.length > 1) message.info(`已开始下载 ${items.length} 项`);
}

async function batchMove() {
  const items = selectedItems.value;
  if (items.length < 2) return;
  let dir = "";
  try {
    const { value } = await ElMessageBox.prompt(
      `将 ${items.length} 项移动到目标目录（绝对路径）`,
      "批量移动",
      { confirmButtonText: "移动", cancelButtonText: "取消", inputValue: currentPath.value }
    );
    dir = value || "";
  } catch { return; }
  const target = normalize(dir.trim());
  if (!target || isSamePath(target, currentPath.value)) return;
  let ok = 0;
  const failed: string[] = [];
  for (const it of items) {
    try {
      await renameHostFile(props.hostId, join(currentPath.value, it.name), join(target, it.name));
      ok++;
    } catch { failed.push(it.name); }
  }
  if (ok) message.success(`已移动 ${ok} 项到 ${target}`);
  if (failed.length) message.error(`移动失败: ${failed.slice(0, 5).join("、")}`);
  clearSelection();
  load();
  void refreshColumns();
}

/* ---------- 加载 / 导航 ---------- */
/**
 * 把后端抛的加载错误收敛成可执行的短提示。
 *
 * <p>后端在 Agent 通道不可用时返回形如
 * {@code 列目录失败：无可用 Provider for host: MsServerHost(id=3, name=..., cpu=2核, ...)}
 * 的整段主机详情 JSON。直接渲染会把机器配置（IP / 内存 / 磁盘）抖到界面上，而且
 * 没有告诉用户下一步做什么。这里只保留「通道不可用」这一句，补一句处置指引，
 * 完整原始错误留在 console 供排查。</p>
 *
 * @param raw 后端原始错误（message 或异常对象）
 * @returns 收敛后的可读提示
 */
function convergeLoadError(raw: unknown): string {
  const msg = String((raw as any)?.message ?? raw ?? "");
  // 常见链路：无可用 Provider / Agent 未就绪 / 采集通道不可用
  if (/无可用 Provider|无 available provider|provider unavailable/i.test(msg)) {
    return "该主机的文件通道尚未就绪（Agent 未安装 / 未上线）。请先在「主机资产」检查 Agent 状态，或在主机编辑里启用 SFTP / 采集通道后重试。";
  }
  // 主机未绑定登录身份/凭据：陈述事实 + 给处置路径（不预设必须配置密码——
  // 主机可本就没设密码，改用密钥 / 免密登入等对应身份即可）
  if (/未绑定登录身份|未绑定.*凭据|未绑定.*身份|未配置.*凭据|无法解析主机登录凭据/i.test(msg)) {
    return "该主机未绑定登录身份，远程文件通道无法取得登录凭据。请右键该主机 →「编辑主机 → 身份」，为该主机绑定一个登录账号（密码、SSH 密钥或免密登入对应的身份均可，取决于该主机实际支持的登录方式），保存后重试。";
  }
  if (/agent|未就绪|offline|不可达/i.test(msg)) {
    return "该主机 Agent 未就绪，暂时无法读取文件。确认 Agent 在线后重试。";
  }
  // 其它错误：截掉接在 while|failed|caused by 之后的整段对象 dump，最多保留前 120 字
  const cut = msg.split(/\n?(\s*(while|failed|caused by|at |: MsServerHost|\{)).*/i)[0] ?? msg;
  return cut.length > 120 ? cut.slice(0, 120) + "…" : cut;
}

/** 加载序号：只有最新一次目录请求允许写入 files，快速导航时旧响应不得覆盖新目录 */
let loadSeq = 0;
async function load() {
  const seq = ++loadSeq;
  loading.value = true;
  clearSelection();
  try {
    const list = await fetchHostFiles(props.hostId, currentPath.value);
    if (seq !== loadSeq) return; // 期间又发起了新的目录加载，本次响应已过期
    files.value = list;
    loadError.value = "";
  } catch (e: any) {
    if (seq !== loadSeq) return;
    const friendly = convergeLoadError(e);
    console.error("[HostFileManager] 列目录失败:", e?.message ?? e);
    message.error("加载目录失败: " + friendly);
    files.value = [];
    loadError.value = friendly;
  } finally {
    if (seq === loadSeq) loading.value = false;
  }
}
function navigate(path: string, push = true) {
  // 统一规范化：地址栏/历史/当前路径始终保持平台原生分隔符
  const target = normalize((path || "").trim());
  if (!target) return;
  const same = isSamePath(target, currentPath.value);
  currentPath.value = target;
  pathInput.value = target;
  filterText.value = "";
  if (push && !same) {
    hist.value = hist.value.slice(0, hIdx.value + 1);
    hist.value.push(target);
    // 历史上限：超长会话不至于无限增长，丢最旧的一条
    if (hist.value.length > 200) hist.value.shift();
    hIdx.value = hist.value.length - 1;
  }
  load();
}
function goBack() {
  if (!canBack.value) return;
  hIdx.value--;
  const p = hist.value[hIdx.value];
  currentPath.value = p; pathInput.value = p; load();
}
function goForward() {
  if (!canForward.value) return;
  hIdx.value++;
  const p = hist.value[hIdx.value];
  currentPath.value = p; pathInput.value = p; load();
}
function goUp() {
  if (!canGoUp.value) return;
  navigate(parentOf(currentPath.value));
}
function onOpen(file: HostFileItem) {
  const full = join(currentPath.value, file.name);
  if (file.isDir) { navigate(full); return; }
  if (isImageLike(file.name)) { openImagePreview(file); return; }
  if (isTextLike(file.name)) openEditor(file.name, full);
  else doDownload(file.name, full);
}
function isImageLike(name: string): boolean {
  return /\.(png|jpe?g|gif|svg|webp|bmp|ico|avif)$/i.test(name);
}

/* ---------- 文件分类 ---------- */
function isTextLike(name: string): boolean {
  const n = name.toLowerCase();
  return /\.(txt|md|log|yml|yaml|json|js|ts|vue|java|py|sh|bash|conf|cfg|ini|properties|xml|html|css|sql|env|service)$/.test(n)
    || n.endsWith("rc");
}
function fileCategory(name: string): { ext: string; color: string } {
  const n = name.toLowerCase();
  const rawExt = (n.split(".").pop() || "").replace(/[^a-z0-9]/g, "").slice(0, 4);
  const ext = (rawExt || "file").toUpperCase();
  let color = "#8a93a6";
  if (/\.(png|jpe?g|gif|svg|webp|bmp|ico)$/.test(n)) color = "#a855f7";
  else if (/\.(zip|tar|gz|rar|7z|bz2|xz)$/.test(n)) color = "#d97706";
  else if (/\.(exe|bat|cmd|msi|sh|bin)$/.test(n)) color = "#2563eb";
  else if (/\.(txt|log|md|csv)$/.test(n)) color = "#64748b";
  else if (/\.(js|ts|vue|java|py|go|c|cpp|html|css|json|xml|yml|yaml|sql|sh)$/.test(n)) color = "#0ea5e9";
  return { ext, color };
}
const TYPE_MAP: Record<string, string> = {
  TXT: "文本文档", LOG: "文本文档", MD: "Markdown 文件",
  ZIP: "压缩(zipped)文件夹", RAR: "WinRAR 压缩文件", GZ: "压缩文件", TAR: "压缩文件", "7Z": "压缩文件",
  EXE: "应用程序", BAT: "Windows 批处理文件", MSI: "安装程序包", SH: "Shell 脚本",
  JPG: "JPG 图像文件", PNG: "PNG 图像文件", GIF: "GIF 图像文件", SVG: "SVG 文件",
  PDF: "PDF 文档", DOC: "Word 文档", XLS: "Excel 工作表",
  JSON: "JSON 文件", JS: "JavaScript 文件", TS: "TypeScript 文件", JAVA: "Java 源文件", PY: "Python 文件",
  YML: "YAML 文件", YAML: "YAML 文件", XML: "XML 文档", HTML: "HTML 文档", CSS: "CSS 文件", SQL: "SQL 文件",
};
function typeLabel(file: HostFileItem): string {
  if (file.isDir) return "文件夹";
  const rawExt = (file.name.toLowerCase().split(".").pop() || "").toUpperCase();
  return TYPE_MAP[rawExt] || (rawExt ? `${rawExt} 文件` : "文件");
}
function formatSize(bytes: number): string {
  const b = Number(bytes) || 0;
  if (b < 1024) return b + " B";
  if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
  if (b < 1024 * 1024 * 1024) return (b / 1024 / 1024).toFixed(2) + " MB";
  return (b / 1024 / 1024 / 1024).toFixed(2) + " GB";
}
/** 紧凑日期：YYYY-MM-DD HH:mm，无法解析则原样返回 */
function formatDateShort(s?: string): string {
  if (!s) return "";
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ---------- Windows 风格 SVG 图标 ---------- */
function esc(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function folderSvg(px: number): string {
  return `<svg width="${px}" height="${px}" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="wef" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#ffd873"/><stop offset="1" stop-color="#f0b90b"/>
  </linearGradient></defs>
  <path d="M5 13c0-1.7 1.3-3 3-3h11l4 4h17c1.7 0 3 1.3 3 3v1c0 .6-.4 1-1 1H4v-2c0-.6.4-1 1-1z" fill="#e0a800"/>
  <path d="M4 16h40c.6 0 1 .4 1 1v17c0 2.2-1.8 4-4 4H7c-2.2 0-4-1.8-4-4V17c0-.6.4-1 1-1z" fill="url(#wef)"/>
</svg>`;
}
function driveSvg(px: number): string {
  return `<svg width="${px}" height="${px}" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="wedb" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fcfdff"/><stop offset=".55" stop-color="#edf0f5"/><stop offset="1" stop-color="#d6dbe4"/>
    </linearGradient>
  </defs>
  <rect x="4" y="15" width="40" height="20" rx="4.5" fill="url(#wedb)" stroke="#b4bac7" stroke-width="1"/>
  <rect x="4" y="15" width="40" height="7.6" fill="#eef1f7"/>
  <line x1="4.5" y1="22.6" x2="43.5" y2="22.6" stroke="#c4cad4" stroke-width=".9"/>
  <circle cx="39.4" cy="18.8" r="2.7" fill="#7ed957" opacity=".28"/>
  <circle cx="39.4" cy="18.8" r="1.5" fill="#57b834"/>
  <line x1="9" y1="30.4" x2="25" y2="30.4" stroke="#c0c6d1" stroke-width=".9" stroke-linecap="round"/>
</svg>`;
}
function fileSvg(px: number, name: string): string {
  const cat = fileCategory(name);
  const fs = px * 0.62;
  const label = cat.ext.slice(0, 4);
  return `<svg width="${px}" height="${px}" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
  <path d="M12 4h18l10 10v26c0 2.2-1.8 4-4 4H12c-2.2 0-4-1.8-4-4V8c0-2.2 1.8-4 4-4z" fill="#ffffff" stroke="#c4cad4" stroke-width="1"/>
  <path d="M30 4l10 10h-10z" fill="#e6eaf1"/>
  <rect x="8" y="33" width="32" height="9" rx="1.5" fill="${cat.color}"/>
  <text x="24" y="39.6" font-size="${fs > 20 ? 7.5 : 6}" text-anchor="middle" fill="#ffffff" font-weight="700" font-family="Segoe UI, Arial" font-size-adjust="0.5">${esc(label)}</text>
</svg>`;
}
/** SVG 字符串缓存：大目录下同一 (类型, 扩展名, 尺寸) 只构造一次 */
const svgCache = new Map<string, string>();
function iconSvg(file: HostFileItem, px: number): string {
  const key = (file.isDir ? "d" : "f") + px + "|" + (file.isDir ? "" : file.name);
  const hit = svgCache.get(key);
  if (hit) return hit;
  const s = file.isDir ? folderSvg(px) : fileSvg(px, file.name);
  if (svgCache.size > 4000) svgCache.clear();
  svgCache.set(key, s);
  return s;
}

/* ---------- 编辑器（带脏检测：未保存关闭需确认，Ctrl+S 保存） ---------- */
const editorSnapshot = ref("");
/** 编辑器内容是否被修改（与打开时的快照比较） */
const editorDirty = computed(() => editorContent.value !== editorSnapshot.value);
async function openEditor(name: string, full: string) {
  editorName.value = name;
  editorContent.value = "";
  editorSnapshot.value = "";
  editorVisible.value = true;
  try {
    editorContent.value = await readHostFileContent(props.hostId, full);
  } catch (e: any) {
    message.error("读取文件失败: " + (e?.message || e));
  } finally {
    // 读取完成（含失败）后快照：失败时内容为空串，未编辑关闭不触发确认
    editorSnapshot.value = editorContent.value;
  }
}
/** 关闭前守卫：有未保存修改时弹确认框，用户取消则保持打开 */
function guardCloseEditor(done: () => void) {
  if (!editorDirty.value) { done(); return; }
  ElMessageBox.confirm("编辑器中有未保存的修改，确定关闭吗？", "未保存的修改", {
    confirmButtonText: "放弃修改", cancelButtonText: "继续编辑", type: "warning",
  })
    .then(() => done())
    .catch(() => { /* 继续编辑：保持弹窗打开 */ });
}
async function saveEditor() {
  const full = join(currentPath.value, editorName.value);
  saving.value = true;
  try {
    await writeHostFileContent(props.hostId, full, editorContent.value);
    message.success("已保存");
    editorSnapshot.value = editorContent.value; // 保存后同步快照，直接关闭不触发确认
    editorVisible.value = false;
    load(); // 刷新修改时间等元数据
  } catch (e: any) {
    message.error("保存失败: " + (e?.message || e));
  } finally {
    saving.value = false;
  }
}
async function doDownload(name: string, full: string, isDir = false) {
  try {
    const blob = await downloadHostFile(props.hostId, full);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = isDir ? name + ".zip" : name;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  } catch (e: any) {
    message.error("下载失败: " + (e?.message || e));
  }
}

/* ---------- 新建文件夹 ---------- */
function openMkdir() { newName.value = ""; mkdirVisible.value = true; }
async function confirmMkdir() {
  const name = newName.value.trim();
  if (!name) return;
  try {
    await mkdirHostFile(props.hostId, join(currentPath.value, name));
    message.success("已创建");
    mkdirVisible.value = false;
    load();
  } catch (e: any) {
    message.error("创建失败: " + (e?.message || e));
  }
}

/* ---------- 删除 / 重命名 ---------- */
async function confirmDelete(file: HostFileItem) {
  try {
    await message.confirm(`确定删除 “${file.name}” ？`, "删除确认", "删除", "取消", "warning");
  } catch { return; }
  try {
    await deleteHostFile(props.hostId, join(currentPath.value, file.name));
    message.success("已删除");
    load(); void refreshColumns();
  } catch (e: any) {
    message.error("删除失败: " + (e?.message || e));
  }
}
async function confirmRename(file: HostFileItem) {
  let value: string;
  try {
    const { value: v } = await ElMessageBox.prompt("新名称", `重命名 - ${file.name}`, {
      confirmButtonText: "确定", cancelButtonText: "取消", inputValue: file.name,
    });
    value = v;
  } catch { return; }
  const target = (value || "").trim();
  if (!target || target === file.name) return;
  try {
    await renameHostFile(
      props.hostId,
      join(currentPath.value, file.name),
      join(currentPath.value, target)
    );
    message.success("已重命名");
    load(); void refreshColumns();
  } catch (e: any) {
    message.error("重命名失败: " + (e?.message || e));
  }
}

/* ---------- 上传 ---------- */
async function uploadFiles(fileList: File[]) {
  for (const file of fileList) {
    transfers.value.push({ name: file.name, state: "doing" });
    let idx = transfers.value.length - 1;
    // 失败可重试：用户取消（覆盖确认）不重试，网络/服务失败弹确认框询问
    for (;;) {
      try {
        await uploadOne(file);
        transfers.value[idx].state = "done";
        break;
      } catch (err: any) {
        transfers.value[idx].state = "error";
        if (err?.__cancelled) break; // 用户主动放弃覆盖
        let retry = false;
        try {
          await message.confirm(`${file.name} 上传失败：${err?.message || err}，是否重试？`, "上传失败", "重试", "放弃", "warning");
          retry = true;
        } catch { retry = false; }
        if (!retry) break;
        transfers.value[idx].state = "doing";
      }
    }
  }
  load(); void refreshColumns();
  setTimeout(() => {
    transfers.value = transfers.value.filter(t => t.state === "doing");
  }, 8000);
}

/**
 * 单文件上传，带覆盖判定交互：目标内容一致提示跳过；目标较新时询问是否强制覆盖。
 */
async function uploadOne(file: File, force = false) {
  const res = await uploadHostFile(props.hostId, currentPath.value, file, { force });
  if (res.status === "SKIPPED_SAME") {
    message.info(`${file.name}：${res.message}`);
    return;
  }
  if (res.status === "TARGET_NEWER") {
    // force 重传仍被拒（后端判定异常）时直接终止，避免无限递归弹窗
    if (force) throw new Error(res.message || "强制覆盖被拒绝");
    try {
      await message.confirm(`${file.name}：${res.message}，是否强制覆盖？`, "覆盖确认", "强制覆盖", "取消", "warning");
    } catch {
      // 用户取消覆盖：标记为主动放弃，外层不再询问重试
      throw Object.assign(new Error("已取消覆盖"), { __cancelled: true });
    }
    await uploadOne(file, true);
  }
}
function pickFiles() { fileInput.value?.click(); }
/** 文件夹上传入口（webkitdirectory 隐式选择目录） */
function pickFolder() { dirInput.value?.click(); }
function onFilePicked(e: Event) {
  const input = e.target as HTMLInputElement;
  if (input.files && input.files.length) uploadFiles(Array.from(input.files));
  input.value = "";
}
/**
 * 文件夹上传：webkitdirectory 选中的每个 File 带 webkitRelativePath（"根目录/子目录/文件"）。
 * 先按层级逐段建目录（已存在则忽略），再按相对目录逐个上传文件。
 */
async function onDirPicked(e: Event) {
  const input = e.target as HTMLInputElement;
  const list = input.files ? Array.from(input.files) : [];
  input.value = "";
  if (!list.length) return;
  const dirs = new Set<string>();
  const items: Array<{ file: File; relDir: string }> = [];
  for (const f of list) {
    const rel = (f as any).webkitRelativePath as string || f.name;
    const segs = rel.split("/");
    const relDir = segs.slice(0, -1).join("/");
    dirs.add(relDir);
    items.push({ file: f, relDir });
  }
  const rootName = items[0].relDir.split("/")[0] || "文件夹";
  transfers.value.push({ name: `${rootName}（目录，${items.length} 个文件）`, state: "doing" });
  const tIdx = transfers.value.length - 1;
  const made = new Set<string>();
  const ensureDir = async (relDir: string) => {
    let acc = currentPath.value;
    for (const seg of relDir.split("/")) {
      if (!seg) continue;
      acc = join(acc, seg);
      const key = normalize(acc).toLowerCase();
      if (made.has(key)) continue;
      made.add(key);
      try { await mkdirHostFile(props.hostId, acc); } catch { /* 已存在等，忽略 */ }
    }
  };
  try {
    const ordered = [...dirs].sort((a, b) =>
      a.split("/").length - b.split("/").length || a.localeCompare(b));
    for (const rel of ordered) { if (rel) await ensureDir(rel); }
    let ok = 0;
    let fail = 0;
    for (const it of items) {
      let acc = currentPath.value;
      for (const seg of it.relDir.split("/")) { if (seg) acc = join(acc, seg); }
      try {
        await uploadHostFile(props.hostId, acc, it.file, {});
        ok++;
      } catch { fail++; }
    }
    transfers.value[tIdx].state = ok ? "done" : "error";
    if (ok) message.success(`文件夹上传完成：成功 ${ok} 个文件${fail ? `，失败 ${fail} 个` : ""}`);
    else message.error(`文件夹上传失败：${fail} 个文件均未成功`);
    load(); void refreshColumns();
  } catch (err: any) {
    transfers.value[tIdx].state = "error";
    message.error("文件夹上传失败: " + (err?.message || err));
  } finally {
    setTimeout(() => {
      transfers.value = transfers.value.filter(t => t.state === "doing");
    }, 8000);
  }
}
function onDragEnter() { dragCounter++; dragging.value = true; }
function onDragLeave() {
  dragCounter--;
  if (dragCounter <= 0) { dragging.value = false; dragCounter = 0; }
}
function onDrop(e: DragEvent) {
  dragging.value = false; dragCounter = 0;
  if (e.dataTransfer?.files?.length) uploadFiles(Array.from(e.dataTransfer.files));
}
function onRowDragStart(e: DragEvent, file: HostFileItem) {
  moveFile.value = file;
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/x-we-move", file.name); } catch { /* ignore */ }
  }
}
function onRowDragEnd() { moveFile.value = null; moveOver.value = ""; }
function onFolderDragOver(e: DragEvent, folder: HostFileItem) {
  if (!moveFile.value || !folder.isDir) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  moveOver.value = folder.name;
}
function onFolderDragLeave(folder: HostFileItem) { if (moveOver.value === folder.name) moveOver.value = ""; }
async function onFolderDrop(e: DragEvent, folder: HostFileItem) {
  e.stopPropagation();
  const dragged = moveFile.value;
  moveOver.value = ""; moveFile.value = null;
  if (!dragged || !folder.isDir || dragged.name === folder.name) return;
  // 拖动已选中的多项时整体移动；否则只移动被拖的这一项（保持单拖行为与提示文案）
  const names = selectedSet.value.has(dragged.name) && selectedSet.value.size > 1
    ? [...selectedSet.value].filter((n) => n !== folder.name)
    : [dragged.name];
  const targetDir = join(currentPath.value, folder.name);
  let ok = 0;
  const failed: string[] = [];
  for (const name of names) {
    try {
      await renameHostFile(props.hostId, join(currentPath.value, name), join(targetDir, name));
      ok++;
    } catch { failed.push(name); }
  }
  if (ok) message.success(names.length > 1 ? `已移动 ${ok} 项到 ${folder.name}` : `已移动到 ${folder.name}`);
  if (failed.length) message.error(`移动失败: ${failed.slice(0, 5).join("、")}`);
  clearSelection();
  load(); void refreshColumns();
}
/** 列状视图：把拖动的文件放入目标文件夹列（folder 为被拖放到的目录行） */
async function onColDrop(e: DragEvent, colIndex: number, folder: HostFileItem) {
  e.stopPropagation();
  const file = moveFile.value;
  moveOver.value = ""; moveFile.value = null;
  if (!file || !folder.isDir || file.name === folder.name) return;
  const fromCol = colStack.value[colIndex];
  if (!fromCol) return;
  const from = join(fromCol.path, file.name);
  const to = join(join(fromCol.path, folder.name), file.name);
  try {
    await renameHostFile(props.hostId, from, to);
    message.success(`已移动到 ${folder.name}`);
    await refreshColumns();
  } catch (err: any) {
    message.error("移动失败: " + (err?.message || err));
  }
}
function stateText(state: string) {
  if (state === "done") return "完成";
  if (state === "error") return "失败";
  return "上传中…";
}

/* ---------- 右键菜单 ---------- */
function closeMenu() { menu.value.visible = false; }
function onFileContextMenu(e: MouseEvent, file: HostFileItem) {
  const full = () => join(currentPath.value, file.name);
  const items: MenuItem[] = [
    { label: "打开", icon: View, action: () => { closeMenu(); onOpen(file); } },
  ];
  if (!file.isDir) {
    if (isTextLike(file.name)) {
      items.push({ label: "编辑", icon: Edit, action: () => { closeMenu(); openEditor(file.name, full()); } });
    }
  }
  /* 下载：文件直下，目录打包 — 合并为一条，避免菜单里重复出现下载 */
  items.push({ label: "下载", icon: Download, action: () => { closeMenu(); doDownload(file.name, full(), file.isDir); } });
  if (!isWindows.value) {
    items.push({ label: "权限", icon: Key, action: () => { closeMenu(); openPerms(file); } });
  }
  items.push({ divider: true });
  items.push({ label: "重命名", icon: EditPen, action: () => { closeMenu(); confirmRename(file); } });
  items.push({ label: "删除", icon: Delete, danger: true, action: () => { closeMenu(); confirmDelete(file); } });
  showMenuAt(e, items);
}
function onEmptyContextMenu(e: MouseEvent) {
  menu.value = {
    visible: true, x: e.clientX, y: e.clientY,
    items: [
      { label: "刷新", icon: Refresh, action: () => { closeMenu(); load(); } },
      { label: "新建文件夹", icon: FolderAdd, action: () => { closeMenu(); openMkdir(); } },
      { divider: true },
      { label: "上传文件", icon: Upload, action: () => { closeMenu(); pickFiles(); } },
    ],
  };
  showMenuAt(e, menu.value.items);
}

watch(
  () => [props.hostId, props.initialPath],
  () => {
    const p = props.initialPath || defaultRoot.value;
    currentPath.value = p; pathInput.value = p;
    hist.value = [p]; hIdx.value = 0;
    load(); loadDrives();
  }
);

/* ---------- 偏好持久化：视图模式与排序写 localStorage，挂载即恢复 ---------- */
const PREF_VIEW_KEY = "hostFileManager.viewMode";
const PREF_SORT_KEY = "hostFileManager.sort";
function writeViewPref() {
  try { localStorage.setItem(PREF_VIEW_KEY, viewMode.value); } catch { /* 隐私模式等，忽略 */ }
}
function writeSortPref() {
  try { localStorage.setItem(PREF_SORT_KEY, JSON.stringify({ key: sortKey.value, asc: sortAsc.value })); } catch { /* 忽略 */ }
}
function readPrefs() {
  try {
    const v = localStorage.getItem(PREF_VIEW_KEY);
    if (v === "icons" || v === "list" || v === "details" || v === "columns") viewMode.value = v;
  } catch { /* 忽略 */ }
  try {
    const raw = localStorage.getItem(PREF_SORT_KEY);
    if (raw) {
      const o = JSON.parse(raw) as { key?: string; asc?: boolean };
      if (o && (o.key === "name" || o.key === "modified" || o.key === "type" || o.key === "size")) {
        sortKey.value = o.key;
        sortAsc.value = o.asc !== false;
      }
    }
  } catch { /* 忽略 */ }
}
/* 切到列状视图时按当前路径初始化；列状视图下用导航按钮则按新路径重建；视图变更即落盘。
   先注册监听再 readPrefs()，恢复为 columns 时能立即建列栈 */
watch(viewMode, (m) => {
  writeViewPref();
  if (m === "columns" && !colStack.value.length) startColumns(currentPath.value);
});
watch([sortKey, sortAsc], () => writeSortPref());
readPrefs();
watch(currentPath, (p) => {
  if (viewMode.value === "columns") startColumns(p);
});

load();
loadDrives();
</script>

<style scoped>
.we {
  display: flex; flex-direction: column; height: 100%;
  position: relative; background: var(--el-bg-color);
  font-size: 13px; overflow: hidden;
}

/* 命令栏 */
.we-bar {
  display: flex; align-items: center; gap: 8px;
  padding: 8px 10px 4px; flex-shrink: 0;
}
.we-nav { display: flex; gap: 2px; }
.we-btn {
  width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
  border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--el-text-color-regular); cursor: pointer;
}
.we-btn:hover:not(:disabled) { background: var(--el-fill-color); }
.we-btn:disabled { opacity: .35; cursor: default; }

.we-address {
  flex: 1; display: flex; align-items: center; gap: 7px;
  height: 32px; padding: 0 10px;
  border: 1px solid var(--el-border-color); border-radius: 6px;
  background: var(--el-bg-color);
}
.we-address:focus-within { border-color: var(--el-color-primary); }
.we-address-ico { color: var(--el-text-color-secondary); }
.we-address-input {
  flex: 1; border: none; outline: none; background: transparent;
  font-size: 13px; color: var(--el-text-color-primary);
}
.we-search {
  display: flex; align-items: center; gap: 7px;
  width: 190px; height: 32px; padding: 0 10px;
  border: 1px solid var(--el-border-color); border-radius: 6px;
  background: var(--el-fill-color-blank);
}
.we-search:focus-within { border-color: var(--el-color-primary); }
.we-search-ico { color: var(--el-text-color-secondary); }
.we-search-input {
  flex: 1; border: none; outline: none; background: transparent;
  font-size: 13px; color: var(--el-text-color-primary); min-width: 0;
}

/* 操作行 */
.we-actions {
  display: flex; gap: 2px; padding: 2px 10px 6px; flex-shrink: 0;
}
.we-action {
  display: inline-flex; align-items: center; gap: 6px;
  height: 30px; padding: 0 10px;
  border: 1px solid transparent; border-radius: 6px;
  background: transparent; color: var(--el-text-color-regular);
  font-size: 13px; cursor: pointer;
}
.we-action:hover { background: var(--el-fill-color); }
.we-file-input { display: none; }

/* 主体 */
.we-body { flex: 1; min-height: 0; display: flex; }

/* 左导航 */
.we-pane {
  width: 210px; flex-shrink: 0; overflow-y: auto;
  border-right: 1px solid var(--el-border-color-lighter);
  padding: 6px 6px 10px;
}
.we-pane-sec {
  display: flex; align-items: center; gap: 6px;
  padding: 7px 8px; font-size: 12px; font-weight: 600;
  color: var(--el-text-color-secondary); user-select: none;
}
.we-pane-sec--tree { cursor: pointer; font-size: 13px; font-weight: 500; color: var(--el-text-color-primary); }
.we-caret { font-size: 11px; color: var(--el-text-color-secondary); }
.we-pane-ico { font-size: 16px; }
.we-pane-ico--pc { color: var(--el-color-primary); }
.we-pane-ico--home { color: var(--el-color-warning); }
.we-pane-item {
  display: flex; align-items: center; gap: 8px;
  padding: 6px 8px; border-radius: 6px; cursor: pointer;
  color: var(--el-text-color-primary);
}
.we-pane-item:hover { background: var(--el-fill-color); }
.we-pane-item.active { background: var(--el-color-primary-light-9); }
.we-pane-children { padding-left: 14px; }
.we-pane-item--drive { padding: 5px 8px; }
.we-drive-label { font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-drive-ico { display: inline-flex; flex-shrink: 0; }

/* 内容区 */
.we-content { flex: 1; min-width: 0; position: relative; overflow: hidden; }

/* 列状视图（macOS Finder） */
.we-columns { display: flex; height: 100%; overflow-x: auto; overflow-y: hidden; }
.we-col {
  width: 232px; flex-shrink: 0; min-height: 0;
  display: flex; flex-direction: column;
  border-right: 1px solid var(--el-border-color);
}
.we-col-list { flex: 1; min-height: 0; overflow-y: auto; padding: 5px; }
.we-col-row {
  display: flex; align-items: center; gap: 7px; width: 100%;
  padding: 4px 7px; border: 1px solid transparent; border-radius: 5px;
  background: transparent; text-align: left; cursor: default;
}
.we-col-row:hover { background: var(--el-fill-color); }
.we-col-row.selected { background: var(--el-color-primary); color: #fff; }
.we-col-row.selected .we-col-caret { color: #fff; }
.we-col-glyph { display: inline-flex; flex-shrink: 0; }
.we-col-name {
  flex: 1; min-width: 0; font-size: 12.5px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.we-col-caret { color: var(--el-text-color-secondary); font-weight: 700; font-size: 14px; }
.we-col-empty { padding: 16px; text-align: center; font-size: 12px; color: var(--el-text-color-placeholder); }
.we-col-error { color: var(--el-color-danger); text-align: left; word-break: break-all; line-height: 1.5; }
.we-col-preview {
  flex: 1; min-height: 0; overflow-y: auto;
  padding: 20px 14px; display: flex; flex-direction: column; align-items: center; gap: 10px;
}
.we-col-preview-img { max-width: 100%; border-radius: 8px; box-shadow: 0 4px 16px rgba(0, 0, 0, .12); }
.we-col-preview-icon { display: inline-flex; }
.we-col-preview-name { font-size: 13px; font-weight: 600; text-align: center; word-break: break-all; }
.we-col-preview-meta { width: 100%; font-size: 12px; margin-top: 6px; }
.we-col-preview-meta div {
  display: flex; justify-content: space-between; gap: 10px;
  padding: 5px 2px; border-bottom: 1px solid var(--el-border-color-lighter);
}
.we-col-preview-meta span { color: var(--el-text-color-secondary); flex-shrink: 0; }

.we-icons {
  height: 100%; overflow-y: auto; padding: 12px;
  display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  align-content: start; gap: 4px;
}
.we-icon-cell {
  display: flex; flex-direction: column; align-items: center; gap: 5px;
  padding: 10px 4px 8px; border: 1px solid transparent; border-radius: 8px;
  background: transparent; cursor: default;
}
.we-icon-cell:hover { background: var(--el-fill-color-light); }
.we-icon-cell.selected { background: var(--el-color-primary-light-9); border-color: var(--el-color-primary-light-5); }
.we-icon-label {
  width: 100%; text-align: center; font-size: 12px; line-height: 1.3;
  color: var(--el-text-color-primary); word-break: break-all;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}

.we-list {
  height: 100%; overflow: auto; padding: 8px 10px;
  display: flex; flex-direction: column; flex-wrap: wrap; align-content: flex-start;
}
.we-list-cell {
  display: flex; align-items: center; gap: 7px;
  width: 210px; padding: 4px 8px; border: 1px solid transparent; border-radius: 5px;
  background: transparent; text-align: left; cursor: default;
}
.we-list-cell:hover { background: var(--el-fill-color-light); }
.we-list-cell.selected { background: var(--el-color-primary-light-9); }.we-icon-cell.move-over, .we-list-cell.move-over {
  background: var(--el-color-primary-light-8); border-color: var(--el-color-primary);
}
.we-table tbody tr.move-over td { background: var(--el-color-primary-light-8); box-shadow: inset 2px 0 0 var(--el-color-primary); }
.we-list-label {
  font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  color: var(--el-text-color-primary);
}
.we-list-glyph { display: inline-flex; flex-shrink: 0; }

/* 详细信息 */
.we-details { height: 100%; overflow: auto; padding: 4px 10px 10px; }
.we-table {
  width: 100%; border-collapse: separate; border-spacing: 0;
  font-size: 12.5px; table-layout: fixed;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px; overflow: hidden;
}
.we-table thead th {
  position: sticky; top: 0; z-index: 2;
  text-align: left; font-weight: 600;
  font-size: 11px; letter-spacing: .5px; text-transform: uppercase;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
  border-bottom: 1px solid var(--el-border-color-lighter);
  padding: 9px 12px;
}
.we-table thead th { cursor: pointer; user-select: none; }
.we-table thead th:hover { color: var(--el-color-primary); }
.we-sort-arrow { margin-left: 4px; font-size: 9px; opacity: .85; }
.we-table tbody td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  vertical-align: middle;
}
.we-table tbody tr:last-child td { border-bottom: none; }
.we-table tbody tr { cursor: default; }
.we-table tbody tr:nth-child(even) td { background: var(--el-fill-color-lighter); }
.we-table tbody tr:hover td { background: var(--el-fill-color); }
.we-table tbody tr.selected td { background: var(--el-color-primary-light-9); }
.col-name { width: 30%; }
.col-date { width: 18%; white-space: nowrap; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
.col-type { width: 15%; white-space: nowrap; }
.col-size { width: 12%; text-align: right; }
.col-owner { width: 14%; white-space: nowrap; color: var(--el-text-color-secondary); }
.col-perm { width: 11%; white-space: nowrap; color: var(--el-text-color-secondary); }
.we-table .col-size { text-align: right; color: var(--el-text-color-regular); font-variant-numeric: tabular-nums; }
.we-table-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.we-name-inner { display: flex; align-items: center; gap: 8px; min-width: 0; }
.we-type-tag {
  display: inline-flex; align-items: center;
  font-size: 11px; line-height: 1;
  padding: 4px 8px; border-radius: 6px;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color);
  border: 1px solid var(--el-border-color-lighter);
  white-space: nowrap;
}

.we-empty {
  grid-column: 1 / -1; display: flex; flex-direction: column; align-items: center; gap: 10px;
  color: var(--el-text-color-placeholder); padding: 60px 0;
}
.we-empty--small { padding: 40px 0; font-size: 13px; }
.we-empty--error { color: var(--el-color-danger); text-align: left; white-space: normal; line-height: 1.6; }

/* 传输 */
.we-transfers {
  flex-shrink: 0; border-top: 1px solid var(--el-border-color-lighter);
  padding: 5px 12px; max-height: 110px; overflow-y: auto;
}
.we-tr { display: flex; align-items: center; gap: 8px; padding: 2px 0; font-size: 12px; }
.we-tr-ico { color: var(--el-color-primary); }
.we-tr-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.we-tr-state { color: var(--el-text-color-secondary); }

/* 拖拽遮罩 */
.we-drop {
  position: absolute; inset: 6px; border: 2px dashed var(--el-color-primary);
  border-radius: 10px; background: var(--el-color-primary-light-9);
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 12px; color: var(--el-color-primary); z-index: 20;
}

/* 右键菜单 */
.we-menu {
  position: fixed; z-index: 9999; min-width: 172px;
  background: var(--el-bg-color-overlay); border: 1px solid var(--el-border-color-light);
  border-radius: 8px; padding: 5px; box-shadow: var(--el-box-shadow);
}
.we-menu-item {
  display: flex; align-items: center; gap: 9px; padding: 7px 10px;
  border-radius: 6px; font-size: 13px; cursor: pointer;
}
.we-menu-item:hover { background: var(--el-fill-color); }
.we-menu-item.danger { color: var(--el-color-danger); }
.we-menu-divider { height: 1px; margin: 4px 6px; background: var(--el-border-color-lighter); }

.we-editor-area :deep(textarea) {
  font-family: "JetBrains Mono", "Fira Code", Consolas, monospace;
  font-size: 13px; line-height: 1.6;
}

/* 图片预览 */
.we-preview {
  min-height: 320px; max-height: 72vh;
  display: flex; align-items: center; justify-content: center;
  background: var(--el-fill-color-lighter);
  border-radius: 10px; padding: 12px; overflow: auto;
}
.we-preview-img {
  max-width: 100%; max-height: 68vh;
  object-fit: contain; border-radius: 6px;
  box-shadow: 0 6px 24px rgba(20, 20, 40, .12);
}
.we-preview-meta { margin-right: auto; font-size: 12px; }

/* 权限编辑 */
.we-perm-owner {
  display: flex; gap: 18px; font-size: 12.5px;
  color: var(--el-text-color-secondary); margin-bottom: 12px;
}
.we-perm-owner b { color: var(--el-text-color-primary); font-weight: 600; }
.we-perm-table { width: 100%; border-collapse: collapse; }
.we-perm-table th, .we-perm-table td {
  text-align: center; padding: 8px 6px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}
.we-perm-table thead th {
  font-size: 11px; font-weight: 500;
  color: var(--el-text-color-secondary);
}
.we-perm-table tbody th {
  text-align: left; font-size: 12.5px; font-weight: 500;
  color: var(--el-text-color-primary);
}
.we-perm-table :deep(.el-checkbox) { height: auto; margin-right: 0; }
.we-perm-mode {
  margin-top: 12px; font-size: 12.5px; color: var(--el-text-color-secondary);
}
.we-perm-mode b { color: var(--el-color-primary); font-size: 14px; }

/* 状态栏 */
.we-status {
  display: flex; align-items: center; justify-content: space-between;
  flex-shrink: 0; height: 30px; padding: 0 10px;
  border-top: 1px solid var(--el-border-color-lighter);
  font-size: 12px; color: var(--el-text-color-secondary);
}

/* 选择器模式底部操作条 */
.we-pick {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
  padding: 8px 10px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
}
.we-pick-path {
  flex: 1;
  min-width: 0;
  font-family: "Cascadia Code", Consolas, monospace;
  font-size: 12px;
  color: var(--el-text-color-regular);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.we-pick-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.we-status-views { gap: 2px; padding: 0; background: transparent; }
.we-status-views :deep(.re-button-group__option) {
  width: 26px; height: 24px; min-width: 26px; min-height: 24px; padding: 0;
  border: 1px solid transparent; border-radius: 5px; color: var(--el-text-color-regular);
}
.we-status-views :deep(.re-button-group__option:hover:not(:disabled):not(.is-active)) {
  background: var(--el-fill-color);
}
.we-status-views :deep(.re-button-group__option.is-active) {
  border-color: transparent; background: var(--el-color-primary-light-9);
  color: var(--el-color-primary); box-shadow: none;
}
.we-status-views :deep(.re-button-group__option:focus-visible) {
  outline: none; box-shadow: var(--focus-ring);
}

/* 面包屑层级条 */
.we-crumbs {
  display: flex; align-items: center; flex-wrap: wrap; gap: 2px;
  padding: 0 12px 4px; flex-shrink: 0;
  font-size: 12px; color: var(--el-text-color-secondary);
  min-height: 20px; line-height: 20px;
}
.we-crumb {
  max-width: 220px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  cursor: pointer; border-radius: 4px; padding: 0 4px; color: var(--el-text-color-secondary);
}
.we-crumb:hover { background: var(--el-fill-color); color: var(--el-color-primary); }
.we-crumb.cur { color: var(--el-text-color-primary); font-weight: 600; cursor: default; }
.we-crumb-sep { color: var(--el-text-color-placeholder); margin: 0 2px; }

/* 磁盘占用分析 */
.we-usage { min-height: 220px; max-height: 60vh; overflow: auto; }
.we-usage-summary {
  display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center;
  font-size: 12.5px; color: var(--el-text-color-secondary);
  padding: 2px 4px 10px; border-bottom: 1px solid var(--el-border-color-lighter);
  margin-bottom: 6px;
}
.we-usage-path {
  font-family: "Cascadia Code", Consolas, monospace;
  max-width: 260px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  color: var(--el-text-color-primary);
}
.we-usage-tree :deep(.el-tree-node__content) { height: 30px; }
.we-usage-node {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px;
  font-size: 12.5px; padding-right: 8px;
}
.we-usage-name {
  flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  color: var(--el-text-color-primary);
}
.we-usage-size { flex-shrink: 0; color: var(--el-text-color-regular); font-variant-numeric: tabular-nums; }
.we-usage-count { flex-shrink: 0; font-size: 11.5px; color: var(--el-text-color-placeholder); }
.we-usage-error { color: var(--el-color-danger); font-size: 13px; line-height: 1.6; padding: 12px 4px; }

/* 预览页脚（上一张/下一张） */
.we-preview-foot { display: flex; align-items: center; gap: 12px; width: 100%; }
.we-preview-foot .we-preview-meta { flex: 1; text-align: center; }

/* 编辑器脏标记 */
.we-editor-dirty { margin-right: auto; font-size: 12px; color: var(--el-color-warning); }

.we-pane::-webkit-scrollbar,
.we-icons::-webkit-scrollbar,
.we-list::-webkit-scrollbar,
.we-details::-webkit-scrollbar,
.we-columns::-webkit-scrollbar,
.we-col-list::-webkit-scrollbar { width: 9px; height: 9px; }
.we-pane::-webkit-scrollbar-thumb,
.we-icons::-webkit-scrollbar-thumb,
.we-list::-webkit-scrollbar-thumb,
.we-details::-webkit-scrollbar-thumb,
.we-columns::-webkit-scrollbar-thumb,
.we-col-list::-webkit-scrollbar-thumb { background: var(--el-border-color); border-radius: 5px; }
.we-pane::-webkit-scrollbar-thumb:hover,
.we-icons::-webkit-scrollbar-thumb:hover,
.we-list::-webkit-scrollbar-thumb:hover,
.we-details::-webkit-scrollbar-thumb:hover,
.we-columns::-webkit-scrollbar-thumb:hover,
.we-col-list::-webkit-scrollbar-thumb:hover { background: var(--el-border-color-dark); }
</style>
