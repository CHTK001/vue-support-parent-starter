<script setup lang="ts">
/**
 * 我的相册（@pages/album）。
 *
 * <p>真实对接 monitor 宿主后端 {@code /album/**}（owner 隔离）+ {@code /v2/file/upload}
 * （文件本体落宿主存储），不内置任何 mock / 演示数据。照片、相册、标签与 AI 标注全部来自
 * 真实接口；AI 标注经后端 {@code AlbumAiTagCapability}（utils ChatClient 契约）触发，
 * 宿主未装配 AI 客户端时后端回 503「AI 标注未启用」，页面如实 toast、不伪造结果。</p>
 *
 * <p>交互：按日期分组网格（今天 / 昨天 / 更早）；标签 chips + 搜索（客户端即时过滤，数据同源）；
 * 新建相册 / 上传照片 / AI 智能标注（整相册与单张） / 编辑标签 / 删除照片 / 删除相册。
 * 写入验后走真实请求，删除类走确认框。</p>
 */
import { computed, onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import ReButton from "@repo/ui/re-button";
import ReDialog from "@repo/ui/re-dialog";
import ReEmpty from "@repo/ui/re-empty";
import ReErrorState from "@repo/ui/re-error-state";
import ReIcon from "@repo/ui/re-icon";
import ReInput from "@repo/ui/re-input";
import ReLoading from "@repo/ui/re-loading";
import ReSegmented from "@repo/ui/re-segmented";
import ReSelect from "@repo/ui/re-select";
import ReTag from "@repo/ui/re-tag";
import { useUserStore } from "@repo/pinia";
import {
  addPhotos,
  aiTagPhoto,
  createAlbum,
  deleteAlbum,
  deletePhoto,
  groupByDate,
  listAlbums,
  setManualTags,
  uploadPhoto,
  type AlbumDTO,
  type AlbumDateGroupDTO,
  type AlbumPhotoDTO,
} from "../api/albumApi";

const userStore = useUserStore();
/** 当前登录用户（本人或管理员均可浏览；端点按此 userId 鉴权） */
const userId = computed<string | number>(
  () =>
    userStore.userInfo?.userId ??
    userStore.userInfo?.sysUserId ??
    userStore.userId ??
    "2",
);

/** ==================== 数据 ==================== */
const albums = ref<AlbumDTO[]>([]);
const albumId = ref<number | undefined>(undefined);
const groups = ref<AlbumDateGroupDTO[]>([]);
const filterTag = ref<string>("");
const keyword = ref<string>("");
const bootstrapped = ref(false);
const loading = ref(false);
const loadError = ref("");

/** 当前相册的全部照片（扁平） */
const allPhotos = computed<AlbumPhotoDTO[]>(() => groups.value.flatMap((g) => g.photos));

/** 相册下拉选项 */
const albumOptions = computed(() =>
  albums.value.map((a) => ({ label: a.albumName, value: a.id as number })),
);

/** 标签 chips：全部 + 出现次数最多的标签（含手动与 AI 标签） */
const chipOptions = computed(() => {
  const counts = new Map<string, number>();
  for (const p of allPhotos.value) {
    for (const t of [...(p.tags ?? []), ...(p.aiTags ?? [])]) {
      const k = String(t ?? "").trim();
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  const tags = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([label, n]) => ({ label: `${label} ${n}`, value: label }));
  return [{ label: `全部 ${allPhotos.value.length}`, value: "" }, ...tags];
});

const WEEKS = ["日", "一", "二", "三", "四", "五", "六"];

/** 文件名（从回显 URL 取末段） */
function fileName(p: AlbumPhotoDTO): string {
  const seg = (p.fileUrl ?? "").split("/").filter(Boolean).pop() ?? "";
  if (!seg) return "未命名照片";
  try {
    return decodeURIComponent(seg);
  } catch {
    return seg;
  }
}

/** 拍摄/上传时间 → HH:mm */
function fmtTime(p: AlbumPhotoDTO): string {
  const raw = p.shootTime ?? p.uploadTime;
  if (!raw) return "";
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 分组标题：今天 / 昨天 / 更早 + 日期与星期 */
function groupTitle(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000);
  const rel = diff === 0 ? "今天" : diff === 1 ? "昨天" : "更早";
  return `${rel} — ${d.getMonth() + 1}月${d.getDate()}日 周${WEEKS[d.getDay()]}`;
}

/** 是否命中当前筛选（标签 chip + 关键词） */
function matchesFilter(p: AlbumPhotoDTO): boolean {
  const tags = [...(p.tags ?? []), ...(p.aiTags ?? [])].map((t) => String(t ?? "").trim());
  const tagHit = !filterTag.value || tags.includes(filterTag.value);
  const kw = keyword.value.trim().toLowerCase();
  const kwHit =
    !kw ||
    fileName(p).toLowerCase().includes(kw) ||
    tags.some((t) => t.toLowerCase().includes(kw));
  return tagHit && kwHit;
}

/** 过滤后的日期分组（保留日期头） */
const filteredGroups = computed(() =>
  groups.value
    .map((g) => ({ date: g.date, photos: g.photos.filter(matchesFilter) }))
    .filter((g) => g.photos.length > 0),
);

const totalPhotos = computed(() => allPhotos.value.length);

/** ==================== 加载 ==================== */
const errMsg = (e: unknown): string =>
  (e as Error)?.message || "网络异常或服务暂不可用";

async function loadGroups(): Promise<void> {
  if (!albumId.value) {
    groups.value = [];
    return;
  }
  groups.value = await groupByDate(userId.value, albumId.value);
}

async function bootstrap(): Promise<void> {
  loading.value = true;
  loadError.value = "";
  try {
    const list = await listAlbums(userId.value);
    albums.value = list;
    const keep = albumId.value && list.some((a) => a.id === albumId.value) ? albumId.value : list[0]?.id;
    albumId.value = keep;
    await loadGroups();
  } catch (e) {
    loadError.value = errMsg(e);
  } finally {
    bootstrapped.value = true;
    loading.value = false;
  }
}

function onAlbumChange(): void {
  groups.value = [];
  void loadGroups().catch((e) => ElMessage.error(errMsg(e)));
}

/** ==================== 新建 / 删除相册 ==================== */
const createOpen = ref(false);
const createName = ref("");
const createRemark = ref("");

function openCreate(): void {
  createName.value = "";
  createRemark.value = "";
  createOpen.value = true;
}

async function saveCreate(): Promise<void> {
  const name = createName.value.trim();
  if (!name) {
    ElMessage.warning("请输入相册名称");
    return;
  }
  try {
    const id = await createAlbum(userId.value, {
      albumName: name,
      remark: createRemark.value.trim() || null,
      coverKey: null,
      coverUrl: null,
    });
    createOpen.value = false;
    ElMessage.success("相册已创建");
    await refreshAlbums(id);
  } catch (e) {
    ElMessage.error(errMsg(e));
  }
}

async function refreshAlbums(selectId?: number): Promise<void> {
  const list = await listAlbums(userId.value);
  albums.value = list;
  if (selectId !== undefined) albumId.value = selectId;
  await loadGroups();
}

const albumDeleteOpen = ref(false);

function openDeleteAlbum(): void {
  albumDeleteOpen.value = true;
}

async function confirmDeleteAlbum(): Promise<void> {
  if (!albumId.value) return;
  const id = albumId.value;
  const name = albums.value.find((a) => a.id === id)?.albumName ?? "当前相册";
  try {
    await deleteAlbum(userId.value, id);
    albumDeleteOpen.value = false;
    ElMessage.success(`相册「${name}」已删除（文件本体保留在存储）`);
    const rest = albums.value.filter((a) => a.id !== id);
    albums.value = rest;
    albumId.value = rest[0]?.id;
    await loadGroups();
  } catch (e) {
    ElMessage.error(errMsg(e));
  }
}

/** ==================== 上传 ==================== */
const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const IMAGE_FILE_NAME_RE = /\.(jpe?g|png|gif|bmp|webp)$/i;

function openUpload(): void {
  fileInput.value?.click();
}

async function onFilesPicked(e: Event): Promise<void> {
  const input = e.target as HTMLInputElement;
  const files = Array.from(input.files ?? []).filter(
    (f) => f.type.startsWith("image/") || IMAGE_FILE_NAME_RE.test(f.name),
  );
  input.value = "";
  if (!files.length || !albumId.value) return;
  uploading.value = true;
  const items: { fileKey: string; fileUrl: string; shootTime: string }[] = [];
  try {
    let uploaded = 0;
    for (const f of files) {
      const { url, key } = await uploadPhoto(f);
      items.push({ fileKey: key, fileUrl: url, shootTime: new Date().toISOString() });
      uploaded += 1;
    }
    await addPhotos(userId.value, { albumId: albumId.value, photos: items });
    ElMessage.success(`已上传 ${uploaded} 张照片`);
    await refreshAlbums(albumId.value);
  } catch (e) {
    ElMessage.error(errMsg(e));
  } finally {
    uploading.value = false;
  }
}

const uploadLabel = computed(() => (uploading.value ? "上传中…" : "上传照片"));

/** ==================== AI 标注 ==================== */
const aiRunning = ref(false);
const aiBusyId = ref<number | undefined>(undefined);

/** 未标注/失败的候选照片（PENDING 在途的不重复触发） */
const aiCandidates = computed(() =>
  allPhotos.value.filter((p) => {
    const s = p.aiStatus ?? "NONE";
    return s !== "DONE" && s !== "PENDING";
  }),
);

/** 把标注结果就近写回本地照片对象 */
function applyAiResult(photo: AlbumPhotoDTO, next: AlbumPhotoDTO): void {
  const g = groups.value.find((x) => x.photos.some((p) => p.id === photo.id));
  if (!g) return;
  const i = g.photos.findIndex((p) => p.id === photo.id);
  if (i >= 0) g.photos[i] = next;
}

/** 整相册 AI 标注：逐个触发未标注照片（同步端点，串行执行） */
async function runAiAll(): Promise<void> {
  const photos = aiCandidates.value;
  if (!photos.length) {
    ElMessage.info("当前相册没有待 AI 标注的照片");
    return;
  }
  aiRunning.value = true;
  let ok = 0;
  let fail = 0;
  let stopped = false;
  try {
    for (const p of photos) {
      aiBusyId.value = p.id;
      try {
        applyAiResult(p, await aiTagPhoto(userId.value, p.id));
        ok += 1;
      } catch (e) {
        const message = errMsg(e);
        // 503 = 宿主未装配 AI 客户端（明确降级），后续逐个也会同样失败，直接停
        if ((e as { status?: number })?.status === 503) {
          ElMessage.error(message);
          stopped = true;
          break;
        }
        fail += 1;
      }
    }
    if (!stopped) {
      ElMessage.success(`AI 标注完成：成功 ${ok}，失败 ${fail}`);
    }
  } finally {
    aiRunning.value = false;
    aiBusyId.value = undefined;
  }
}

/** 单张 AI 标注 */
async function runAiPhoto(p: AlbumPhotoDTO): Promise<void> {
  aiBusyId.value = p.id;
  try {
    applyAiResult(p, await aiTagPhoto(userId.value, p.id));
    ElMessage.success("AI 标注完成");
  } catch (e) {
    ElMessage.error(errMsg(e));
  } finally {
    aiBusyId.value = undefined;
  }
}

/** ==================== 编辑标签 ==================== */
const tagEditOpen = ref(false);
const tagEditPhoto = ref<AlbumPhotoDTO | null>(null);
const tagDraft = ref<string[]>([]);
const tagInput = ref("");

function openTagEdit(p: AlbumPhotoDTO): void {
  tagEditPhoto.value = p;
  tagDraft.value = [...((p.tags ?? []) as string[])];
  tagInput.value = "";
  tagEditOpen.value = true;
}

function addDraftTag(): void {
  const t = tagInput.value.trim();
  if (!t) return;
  if (!tagDraft.value.includes(t)) tagDraft.value.push(t);
  tagInput.value = "";
}

function removeDraftTag(t: string): void {
  tagDraft.value = tagDraft.value.filter((x) => x !== t);
}

async function saveTagEdit(): Promise<void> {
  const p = tagEditPhoto.value;
  if (!p) return;
  try {
    await setManualTags(userId.value, p.id, tagDraft.value);
    p.tags = [...tagDraft.value];
    tagEditOpen.value = false;
    ElMessage.success("标签已保存");
  } catch (e) {
    ElMessage.error(errMsg(e));
  }
}

/** ==================== 删除照片 ==================== */
const deleteOpen = ref(false);
const deleteTarget = ref<AlbumPhotoDTO | null>(null);

function openDeletePhoto(p: AlbumPhotoDTO): void {
  deleteTarget.value = p;
  deleteOpen.value = true;
}

async function confirmDeletePhoto(): Promise<void> {
  const p = deleteTarget.value;
  if (!p) return;
  try {
    await deletePhoto(userId.value, p.id);
    deleteOpen.value = false;
    ElMessage.success("照片已删除（文件本体保留在存储）");
    await loadGroups();
  } catch (e) {
    ElMessage.error(errMsg(e));
  }
}

/** ==================== 徽标 / 图片 ==================== */
function badgeText(p: AlbumPhotoDTO): string {
  switch (p.aiStatus ?? "NONE") {
    case "DONE":
      return "AI 已标注";
    case "PENDING":
      return "标注中…";
    case "FAILED":
      return "标注失败";
    default:
      return "未标注";
  }
}

function badgeClass(p: AlbumPhotoDTO): string {
  switch (p.aiStatus ?? "NONE") {
    case "DONE":
      return "is-done";
    case "PENDING":
      return "is-pending";
    case "FAILED":
      return "is-failed";
    default:
      return "is-none";
  }
}

/** 图片加载失败时隐藏 img，露出卡片底色占位 */
function hideBrokenImg(e: Event): void {
  (e.target as HTMLImageElement | null)?.remove();
}

onMounted(() => {
  void bootstrap();
});
</script>

<template>
  <div class="album-console data-workspace data-console">
    <!-- 页头：标题 + 右侧操作（按钮右对齐） -->
    <div class="album-hero">
      <div class="album-hero__title">
        <ReIcon name="Camera" class="album-hero__logo" :size="26" />
        <div>
          <div class="album-hero__name">我的相册</div>
        </div>
      </div>
      <div class="album-hero__actions">
        <ReButton
          round
          type="primary"
          icon="MagicStick"
          :loading="aiRunning"
          :disabled="!totalPhotos || !albums.length"
          @click="runAiAll"
        >AI 智能标注</ReButton>
        <ReButton
          round
          type="primary"
          icon="Upload"
          :disabled="!albums.length"
          :loading="uploading"
          @click="openUpload"
        >{{ uploadLabel }}</ReButton>
        <ReButton round icon="Plus" @click="openCreate">新建相册</ReButton>
      </div>
    </div>

    <!-- 过滤工具栏：标签 chips（左）+ 相册 / 搜索（右） -->
    <div class="album-toolbar">
      <ReSegmented
        v-if="albums.length"
        v-model="filterTag"
        :options="chipOptions"
        class="album-toolbar__chips"
      />
      <div class="album-toolbar__side">
        <ReSelect
          v-model="albumId"
          :options="albumOptions"
          placeholder="选择相册"
          clearable
          class="album-toolbar__album"
        />
        <ReButton
          v-if="albumId"
          layout="square"
          icon="Delete"
          type="danger"
          tip="删除当前相册"
          aria-label="删除当前相册"
          @click="openDeleteAlbum"
        />
        <ReInput
          v-model="keyword"
          clearable
          placeholder="搜索标签 / 文件名..."
          class="album-toolbar__search"
        />
      </div>
    </div>

    <input
      ref="fileInput"
      type="file"
      accept="image/*"
      multiple
      class="album-upload-input"
      @change="onFilesPicked"
    />

    <!-- 内容区 -->
    <div class="album-body">
      <div v-if="!bootstrapped" class="album-loading">
        <ReLoading :loading="true" text="加载相册…" />
      </div>

      <ReErrorState
        v-else-if="bootstrapped && loadError"
        type="error"
        :title="loadError"
        description="请稍后重试"
        retryText="重试"
        @retry="bootstrap"
      />

      <div v-else-if="!albums.length" class="album-empty">
        <ReEmpty description="还没有相册，点「新建相册」开始整理照片" />
        <div class="album-empty__actions">
          <ReButton type="primary" icon="Plus" @click="openCreate">新建相册</ReButton>
        </div>
      </div>

      <template v-else>
        <div v-if="!totalPhotos" class="album-empty">
          <ReEmpty description="相册还没有照片，点「上传照片」添加" />
          <div class="album-empty__actions">
            <ReButton type="primary" icon="Upload" @click="openUpload">上传照片</ReButton>
          </div>
        </div>

        <div v-else-if="!filteredGroups.length" class="album-empty">
          <ReEmpty description="没有符合当前筛选的照片" />
        </div>

        <div v-else class="album-groups">
          <section v-for="group in filteredGroups" :key="group.date" class="album-group">
            <h3 class="album-group__head">{{ groupTitle(group.date) }} — {{ group.photos.length }} 张</h3>
            <div class="album-group__grid">
              <div v-for="p in group.photos" :key="p.id" class="album-card">
                <div class="album-card__thumb">
                  <img
                    v-if="p.fileUrl"
                    :src="p.fileUrl"
                    :alt="fileName(p)"
                    loading="lazy"
                    @error="hideBrokenImg"
                  />
                  <ReIcon v-else name="Picture" class="album-card__ph" />
                </div>
                <span class="album-badge" :class="badgeClass(p)">{{ badgeText(p) }}</span>
                <div class="album-card__foot">
                  <span class="album-card__name" :title="fileName(p)">{{ fileName(p) }}</span>
                  <span class="album-card__time">{{ fmtTime(p) }}</span>
                </div>
                <div class="album-card__overlay">
                  <div class="album-card__tags">
                    <ReTag
                      v-for="t in [...(p.aiTags ?? []), ...(p.tags ?? [])].slice(0, 4)"
                      :key="t"
                      size="small"
                    >{{ t }}</ReTag>
                    <span v-if="(p.aiTags?.length ?? 0) + (p.tags?.length ?? 0) > 4" class="album-card__more">
                      +{{ (p.aiTags?.length ?? 0) + (p.tags?.length ?? 0) - 4 }}
                    </span>
                    <span v-if="!(p.aiTags?.length || p.tags?.length)" class="album-card__no-tag">暂无标签</span>
                  </div>
                  <div class="album-card__ops">
                    <ReButton
                      layout="square"
                      icon="EditPen"
                      tip="编辑标签"
                      aria-label="编辑标签"
                      @click="openTagEdit(p)"
                    />
                    <ReButton
                      layout="square"
                      icon="MagicStick"
                      :loading="aiBusyId === p.id"
                      tip="AI 标注"
                      aria-label="AI 标注"
                      @click="runAiPhoto(p)"
                    />
                    <ReButton
                      layout="square"
                      icon="Delete"
                      type="danger"
                      tip="删除照片"
                      aria-label="删除照片"
                      @click="openDeletePhoto(p)"
                    />
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </template>
    </div>

    <!-- 新建相册 -->
    <ReDialog v-model="createOpen" title="新建相册" width="440px">
      <div class="album-form">
        <ReInput v-model="createName" placeholder="相册名称（必填）" clearable />
        <ReInput v-model="createRemark" placeholder="备注（可选）" clearable />
      </div>
      <template #footer>
        <ReButton @click="createOpen = false">取消</ReButton>
        <ReButton type="primary" @click="saveCreate">创建</ReButton>
      </template>
    </ReDialog>

    <!-- 编辑标签 -->
    <ReDialog v-model="tagEditOpen" title="编辑标签" width="440px">
      <div class="album-form">
        <ReInput
          v-model="tagInput"
          placeholder="输入标签后回车添加"
          @keydown.enter.prevent="addDraftTag"
        />
        <div class="album-tag-editor">
          <ReTag
            v-for="t in tagDraft"
            :key="t"
            closable
            size="small"
            @close="removeDraftTag(t)"
          >{{ t }}</ReTag>
          <span v-if="!tagDraft.length" class="album-card__no-tag">还没有手动标签</span>
        </div>
      </div>
      <template #footer>
        <ReButton @click="tagEditOpen = false">取消</ReButton>
        <ReButton type="primary" @click="saveTagEdit">保存</ReButton>
      </template>
    </ReDialog>

    <!-- 删除照片确认 -->
    <ReDialog v-model="deleteOpen" title="删除照片" width="420px">
      <p class="album-confirm">
        确定删除这张照片（名称：<b>{{ deleteTarget ? fileName(deleteTarget) : "" }}</b>）吗？
        仅移除相册元数据，文件本体保留在文件存储。
      </p>
      <template #footer>
        <ReButton @click="deleteOpen = false">取消</ReButton>
        <ReButton type="danger" @click="confirmDeletePhoto">删除</ReButton>
      </template>
    </ReDialog>

    <!-- 删除相册确认 -->
    <ReDialog v-model="albumDeleteOpen" title="删除相册" width="420px">
      <p class="album-confirm">
        确定删除相册「<b>{{ albums.find((a) => a.id === albumId)?.albumName ?? "" }}</b>」吗？
        相册内照片元数据会一并移除，文件本体保留在文件存储。
      </p>
      <template #footer>
        <ReButton @click="albumDeleteOpen = false">取消</ReButton>
        <ReButton type="danger" @click="confirmDeleteAlbum">删除</ReButton>
      </template>
    </ReDialog>
  </div>
</template>

<style scoped>
/* 页面最外层容器与 hero 不再自加外边距：koi .main-content 自带 8px */
.album-console {
  box-sizing: border-box;
  flex: 1 1 auto;
  height: 100%;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--text-primary);
  background: var(--bg-container);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-xl);
  box-shadow: none;
}

/* 背景卡内的分区留白，外层继续沿用宿主间距。 */
.album-console > :is(.album-hero, .album-toolbar, .album-body) {
  margin: var(--space-1);
}

/* ============ 页头 ============ */
.album-hero {
  flex: 0 0 auto;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--border-subtle);
}

.album-hero__title {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
  padding: var(--space-3) 0 var(--space-3) var(--space-4);
}

.album-hero__logo {
  color: var(--brand-500);
  margin-top: 3px;
}

.album-hero__name {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.3;
  color: var(--text-primary);
}

.album-hero__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
  margin-left: auto;
  padding: var(--space-3) var(--space-4) var(--space-3) 0;
}

/* ============ 过滤工具栏 ============ */
.album-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  min-height: 58px;
  padding: var(--space-3) var(--space-4);
  border: 0;
  border-bottom: 1px solid var(--border-subtle);
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.album-toolbar__chips {
  flex: 0 0 auto;
  max-width: 100%;
}

.album-toolbar__side {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 auto;
  justify-content: flex-end;
  min-width: 0;
}

.album-toolbar__album {
  width: 180px;
  flex: 0 0 auto;
}

.album-toolbar__search {
  width: 240px;
  flex: 0 0 auto;
}

/* ============ 内容区 ============ */
.album-body {
  flex: 1 1 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  padding: var(--space-4);
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

.album-loading {
  flex: 1 0 auto;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 0;
}

.album-empty {
  flex: 1 0 auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 0;
  padding: 48px 24px;
  border: 1px dashed var(--border-default);
  border-radius: var(--radius-lg);
  background: var(--bg-fill);
}

.album-empty__actions {
  display: flex;
  justify-content: center;
  gap: 8px;
}

.album-groups {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.album-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.album-group__head {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-secondary);
}

.album-group__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(148px, 1fr));
  gap: 12px;
}

/* ============ 照片卡 ============ */
.album-card {
  position: relative;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: var(--bg-container);
  box-shadow: none;
  transition: box-shadow 0.2s var(--ease-out, ease-out);
}

.album-card:hover {
  box-shadow: var(--shadow-md);
}

.album-card__thumb {
  position: relative;
  aspect-ratio: 4 / 3;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--bg-fill);
}

.album-card__thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.album-card__ph {
  color: var(--border-strong);
  font-size: 40px;
}

.album-card__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
}

.album-card__name {
  font-size: 12px;
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.album-card__time {
  font-size: 12px;
  color: var(--text-tertiary);
  flex: 0 0 auto;
  font-variant-numeric: tabular-nums;
}

/* ============ AI 状态徽标 ============ */
.album-badge {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  border: 1px solid transparent;
  pointer-events: none;
}

.album-badge.is-done {
  color: var(--status-success);
  background: color-mix(in srgb, var(--status-success) 12%, var(--bg-container));
  border-color: color-mix(in srgb, var(--status-success) 35%, transparent);
}

.album-badge.is-pending {
  color: var(--pulse-unknown);
  background: color-mix(in srgb, var(--pulse-unknown) 12%, var(--bg-container));
  border-color: color-mix(in srgb, var(--pulse-unknown) 35%, transparent);
}

.album-badge.is-failed {
  color: var(--pulse-alarm);
  background: color-mix(in srgb, var(--pulse-alarm) 10%, var(--bg-container));
  border-color: color-mix(in srgb, var(--pulse-alarm) 35%, transparent);
}

.album-badge.is-none {
  color: var(--pulse-offline);
  background: color-mix(in srgb, var(--pulse-offline) 12%, var(--bg-container));
  border-color: color-mix(in srgb, var(--pulse-offline) 35%, transparent);
}

/* ============ 悬浮层 ============ */
.album-card__overlay {
  position: absolute;
  inset: 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 10px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, var(--text-primary) 10%, transparent),
    color-mix(in srgb, var(--text-primary) 38%, transparent)
  );
  opacity: 0;
  transition: opacity 0.2s;
}

.album-card:hover .album-card__overlay,
.album-card:focus-within .album-card__overlay {
  opacity: 1;
}

.album-card__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

:deep(.album-card__tags .el-tag) {
  margin-right: 0;
}

.album-card__more,
.album-card__no-tag {
  color: var(--text-inverse);
  font-size: 11px;
}

.album-card__ops {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
}

/* ============ 表单 / 确认 ============ */
.album-form {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.album-tag-editor {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  min-height: 30px;
}

.album-confirm {
  margin: 0;
  line-height: 1.7;
  color: var(--text-secondary);
}

.album-confirm b {
  color: var(--text-primary);
}

.album-upload-input {
  display: none;
}
</style>
