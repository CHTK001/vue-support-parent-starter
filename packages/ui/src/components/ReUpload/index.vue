<template>
  <div class="re-upload" :class="[`re-upload--${type}`, { 'is-disabled': disabled, 'is-drag': drag }]">
    <el-upload
      ref="uploadRef"
      :action="action"
      :headers="headers"
      :data="data"
      :name="name"
      :multiple="multiple"
      :accept="accept"
      :drag="drag"
      :auto-upload="autoUpload"
      :on-change="autoUpload ? undefined : handleChange"
      :on-progress="handleProgress"
      :list-type="listType"
      :show-file-list="drag ? false : showFileList"
      :limit="limit"
      :before-upload="handleBeforeUpload"
      :on-success="handleSuccess"
      :on-error="handleError"
      :on-exceed="handleExceed"
      :on-remove="handleRemove"
      :on-preview="handlePreview"
      :disabled="disabled"
      :file-list="uploadUserFileList"
      v-bind="$attrs"
    >
      <template v-if="type === 'image' && !drag" #default>
        <div class="re-upload__image-trigger">
          <el-icon class="re-upload__image-icon">
            <Plus />
          </el-icon>
          <span class="re-upload__image-text">{{ triggerText }}</span>
        </div>
      </template>
      <template v-else-if="drag" #default>
        <div class="re-upload__drag-content">
          <svg class="re-upload__drag-dash" aria-hidden="true"><rect width="100%" height="100%" rx="25" /></svg>
          <span class="re-upload__drag-badge" aria-hidden="true">
            <svg viewBox="0 0 28 28"><path d="M8.5 20.5H7a5 5 0 0 1-.6-10 7 7 0 0 1 13.4-1.6A5.5 5.5 0 0 1 21 20.5h-1.5M14 13v10M10.5 16.5L14 13l3.5 3.5" /></svg>
          </span>
          <div class="re-upload__drag-text">{{ dragText }}</div>
          <small class="re-upload__drag-hint">{{ dragHint }}</small>
          <small v-if="paste && !disabled" class="re-upload__paste-hint">
            支持 <span class="re-upload__kbd">Ctrl</span> + <span class="re-upload__kbd">V</span> 粘贴剪贴板文件
          </small>
        </div>
      </template>
      <template v-else #default>
        <el-button :disabled="disabled">
          <el-icon style="margin-right: 4px;"><Upload /></el-icon>
          {{ triggerText }}
        </el-button>
      </template>

      <template v-if="type === 'image' && !drag" #tip>
        <div class="re-upload__tip">
          {{ tipText }}
          <span v-if="paste && !disabled" class="re-upload__paste-hint">
            支持 <span class="re-upload__kbd">Ctrl</span> + <span class="re-upload__kbd">V</span> 粘贴
          </span>
        </div>
      </template>
    </el-upload>

    <section v-if="drag && progressFiles.length" class="re-upload__progress" :class="{ 'is-fold': progressFolded, 'is-done': progressDone }" aria-label="上传进度">
      <button class="re-upload__progress-head" type="button" :aria-expanded="!progressFolded" @click="progressFolded = !progressFolded">
        <span class="re-upload__progress-ring" aria-hidden="true" :style="{ '--progress': progressOverall }">
          <svg viewBox="0 0 38 38"><circle class="track" cx="19" cy="19" r="16" /><circle class="value" cx="19" cy="19" r="16" pathLength="100" /></svg>
          <i><svg viewBox="0 0 18 18"><path d="M4 9.4l3.2 3.2L14 5.6" /></svg></i>
        </span>
        <span class="re-upload__progress-title" aria-live="polite"><b>{{ progressTitle }}</b><small>{{ progressSubtitle }}</small></span>
        <svg class="re-upload__progress-chevron" viewBox="0 0 18 18" aria-hidden="true"><path d="M5 7l4 4 4-4" /></svg>
      </button>
      <div class="re-upload__progress-body"><ul>
        <li v-for="file in fileList" :key="String(file.uid ?? file.name)" class="re-upload__progress-file" :class="`is-${fileStatus(file)}`">
          <span class="re-upload__file-icon" :class="fileIconClass(file)" aria-hidden="true">{{ fileExtension(file) }}</span>
          <span class="re-upload__file-main">
            <b><span>{{ file.name }}</span><small>{{ fileStatusText(file) }}</small></b>
            <span class="re-upload__file-bar" role="progressbar" :aria-label="`${file.name} progress`" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="filePercent(file)"><i :style="{ '--file-progress': `${filePercent(file)}%` }" /></span>
          </span>
          <button v-if="fileStatus(file) === 'fail'" class="re-upload__retry" type="button" :aria-label="`重试 ${file.name}`" @click.stop="retryUpload"><svg viewBox="0 0 16 16"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.5v2.5h-2.5" /></svg></button>
          <span v-else class="re-upload__file-status" aria-hidden="true"><svg viewBox="0 0 18 18"><path d="M4 9.4l3.2 3.2L14 5.6" /></svg></span>
        </li>
      </ul></div>
    </section>

    <ReDialog
      v-model="previewVisible"
      :title="previewTitle"
      width="600px"
      append-to-body
    >
      <img v-if="previewUrl" :src="previewUrl" class="re-upload__preview-img" />
    </ReDialog>
  </div>
</template>

<script setup lang="ts">
/**
 * ReUpload —— 通用上传组件
 *
 * 基于 Element Plus Upload，三种录入通道：点击上传、拖拽上传、复制粘贴上传
 * （paste 开关，默认开启）——粘贴剪贴板中的文件自动入列；auto-upload=false
 * 时纯文本粘贴会包装为 .txt 文件收集（本地取文件、由业务自行处理的模式）。
 * 注意：粘贴依赖 document 级监听，同一页面挂多个上传组件时只给一个开启。
 *   <ReUpload v-model="files" :action="'/api/upload'" :type="'image'" />
 */
import { message } from "@repo/core";
import { ref, computed, watch, onMounted, onBeforeUnmount } from "vue";
import type { UploadFile, UploadFiles, UploadUserFile } from "element-plus";

import { Plus, Upload, UploadFilled } from "@element-plus/icons-vue";
import ReDialog from "../ReDialog";
import { isEditablePasteTarget, matchAccept } from "../shared/upload-paste";

interface UploadFileItem {
  name: string;
  url: string;
  uid?: string | number;
  status?: "ready" | "uploading" | "success" | "fail";
  response?: unknown;
  raw?: File;
}
export type { UploadFileItem };

interface Props {
  /** 双向绑定的文件列表 */
  modelValue?: UploadFileItem[];
  /** 上传地址 */
  action: string;
  /** 上传请求头 */
  headers?: Record<string, string>;
  /** 上传额外参数 */
  data?: Record<string, unknown>;
  /** 上传字段名 */
  name?: string;
  /** 文件类型 */
  accept?: string;
  /** 类型：image/普通 */
  type?: "image" | "default";
  /** 拖拽上传 */
  drag?: boolean;
  /** 是否多选 */
  multiple?: boolean;
  /** 文件列表类型 */
  listType?: "text" | "picture" | "picture-card";
  /** 是否显示文件列表 */
  showFileList?: boolean;
  /** 文件数量限制 */
  limit?: number;
  /** 文件大小限制 (MB) */
  maxSize?: number;
  /** 触发按钮文案 */
  triggerText?: string;
  /** 拖拽区域文案 */
  dragText?: string;
  /** 拖拽提示 */
  dragHint?: string;
  /** 提示文字 */
  tipText?: string;
  /** 禁用 */
  disabled?: boolean;
  /** 响应中 URL 字段路径 */
  responseUrlPath?: string;
  /** 文件名 */
  fileName?: string;
  /** 是否自动上传；false 时仅收集文件（停在 ready，由业务处理 raw File） */
  autoUpload?: boolean;
  /** 复制粘贴上传开关（默认开启）：粘贴剪贴板文件自动加入列表；同页多实例时只给一个开启 */
  paste?: boolean;
  /** 粘贴文本包装成的文件名前缀（仅 auto-upload=false 收集模式生效） */
  pasteName?: string;
}

const props = withDefaults(defineProps<Props>(), {
  modelValue: () => [],
  type: "default",
  drag: false,
  multiple: false,
  accept: "",
  listType: "text",
  showFileList: true,
  limit: undefined,
  maxSize: 10,
  triggerText: "点击上传",
  dragText: "将文件拖到此处，或点击上传",
  dragHint: "支持单个或批量上传",
  tipText: "",
  name: "file",
  responseUrlPath: "data.url",
  fileName: "",
  autoUpload: true,
  paste: true,
  pasteName: "粘贴内容",
});

const emit = defineEmits<{
  (e: "update:modelValue", value: UploadFileItem[]): void;
  (e: "change", value: UploadFileItem[]): void;
  (e: "success", response: unknown, file: UploadFileItem, list: UploadFileItem[]): void;
  (e: "error", err: unknown, file: UploadFileItem): void;
  (e: "exceed", files: File[], list: UploadFileItem[]): void;
  (e: "remove", file: UploadFileItem, list: UploadFileItem[]): void;
  (e: "paste-file", file: File): void;
}>();

const previewVisible = ref(false);
const previewUrl = ref("");
const previewTitle = ref("");
const progressFolded = ref(false);

const fileList = computed<UploadFileItem[]>({
  get: () => props.modelValue,
  set: (val) => {
    emit("update:modelValue", val);
    emit("change", val);
  },
});

/**
 * 传给 el-upload 的列表视图。
 *
 * 对外的 UploadFileItem 是精简契约（url 必填、raw 为 File），
 * 与 element-plus 的 UploadUserFile 只在可选字段上略有差异；
 * 这里只做类型收窄，不复制对象，保证 el-upload 回传的仍是同一份引用。
 */
const uploadUserFileList = computed<UploadUserFile[]>(
  () => fileList.value as unknown as UploadUserFile[],
);

type UploadProgressFile = UploadFileItem & { percentage?: number };

const progressFiles = computed<UploadProgressFile[]>(
  () => fileList.value as UploadProgressFile[],
);

const filePercent = (file: UploadProgressFile): number => {
  if (file.status === "success") return 100;
  const percentage = Number(file.percentage);
  if (Number.isFinite(percentage)) return Math.max(0, Math.min(100, percentage));
  return file.status === "uploading" ? 0 : 0;
};

const fileStatus = (file: UploadProgressFile): "ready" | "uploading" | "success" | "fail" => {
  if (file.status === "success") return "success";
  if (file.status === "fail") return "fail";
  if (file.status === "uploading") return "uploading";
  return "ready";
};

const fileSizeText = (file: UploadProgressFile): string => {
  const bytes = file.raw?.size ?? 0;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes > 0) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return "待上传";
};

const fileExtension = (file: UploadProgressFile): string => {
  const extension = file.name.split(".").pop()?.toUpperCase() || "FILE";
  return extension.slice(0, 3);
};

const fileIconClass = (file: UploadProgressFile): string => {
  const extension = file.name.split(".").pop()?.toLowerCase() || "file";
  return `re-upload__file-icon--${/^(pdf|png|jpe?g|gif|webp|fig|zip|txt)$/.test(extension) ? extension : "file"}`;
};

const fileStatusText = (file: UploadProgressFile): string => {
  const status = fileStatus(file);
  if (status === "success") return fileSizeText(file);
  if (status === "fail") return "上传失败";
  if (status === "uploading") return `${filePercent(file)}%`;
  return "待上传";
};

const progressDoneCount = computed(() =>
  progressFiles.value.filter((file) => fileStatus(file) === "success").length,
);

const progressUploadingCount = computed(() =>
  progressFiles.value.filter((file) => fileStatus(file) === "uploading").length,
);

const progressFailedCount = computed(() =>
  progressFiles.value.filter((file) => fileStatus(file) === "fail").length,
);

const progressOverall = computed(() => {
  if (!progressFiles.value.length) return 0;
  return progressFiles.value.reduce((sum, file) => sum + filePercent(file), 0) / progressFiles.value.length / 100;
});

const progressTotalSize = computed(() => {
  const bytes = progressFiles.value.reduce((sum, file) => sum + (file.raw?.size ?? 0), 0);
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes > 0) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return "";
});

const progressTitle = computed(() => {
  if (progressFailedCount.value) return `${progressFailedCount.value} 个文件上传失败`;
  if (progressDoneCount.value === progressFiles.value.length) return `已上传 ${progressDoneCount.value} 个文件`;
  if (progressUploadingCount.value) return `正在上传 ${progressUploadingCount.value} 个文件`;
  return `${progressFiles.value.length} 个文件待上传`;
});

const progressSubtitle = computed(() => {
  if (progressFailedCount.value) return "请点击失败文件右侧按钮重试";
  if (progressDoneCount.value === progressFiles.value.length) return progressTotalSize.value ? `合计 ${progressTotalSize.value}` : "上传完成";
  return `${Math.round(progressOverall.value * 100)}%${progressTotalSize.value ? ` · ${progressTotalSize.value}` : ""}`;
});

const progressDone = computed(() =>
  progressFiles.value.length > 0 && progressDoneCount.value === progressFiles.value.length,
);

function retryUpload(): void {
  uploadRef.value?.submit();
}

const extractUrl = (obj: unknown): string => {
  if (typeof obj === "string") return obj;
  if (!obj || typeof obj !== "object") return "";
  const path = props.responseUrlPath.split(".");
  let current: any = obj;
  for (const key of path) {
    if (current && typeof current === "object" && key in current) {
      current = current[key];
    } else {
      return "";
    }
  }
  return typeof current === "string" ? current : "";
};

const handleBeforeUpload = (file: File): boolean => {
  if (file.size > props.maxSize * 1024 * 1024) {
    message.error(`文件大小不能超过 ${props.maxSize}MB`);
    return false;
  }
  return true;
};

const asItem = (file: UploadFile): UploadFileItem => file as unknown as UploadFileItem;
const asItems = (files: UploadFiles): UploadFileItem[] => files as unknown as UploadFileItem[];

const handleSuccess = (response: unknown, file: UploadFile, list?: UploadFiles) => {
  const item = asItem(file);
  const url = extractUrl(response);
  if (url) {
    item.url = url;
  }
  // 同步 el-upload 内部列表（含本次上传成功的文件）到 v-model
  const items = list ? asItems(list) : fileList.value;
  emit("success", response, item, items);
  emit("update:modelValue", items);
  emit("change", items);
};

const handleError = (err: unknown, file: UploadFile, list?: UploadFiles) => {
  const item = asItem(file);
  emit("error", err, item);
  message.error(`${item.name} 上传失败`);
  // 上传失败的文件会被 el-upload 移出内部列表，这里同步回 v-model
  if (list) {
    const items = asItems(list);
    emit("update:modelValue", items);
    emit("change", items);
  }
};

const handleExceed = (files: File[]) => {
  emit("exceed", files, fileList.value);
  message.warning(`文件数量超出限制`);
};

const handleRemove = (file: UploadFile, list: UploadFiles) => {
  const items = asItems(list);
  emit("remove", asItem(file), items);
  emit("update:modelValue", items);
  emit("change", items);
};

const handlePreview = (file: UploadFile) => {
  const item = asItem(file);
  if (props.type === "image" || /\.(jpe?g|png|gif|webp|svg|bmp)$/i.test(item.name)) {
    previewUrl.value = item.url;
    previewTitle.value = item.name;
    previewVisible.value = true;
  } else {
    window.open(item.url);
  }
};

// ==================== 本地收集模式（auto-upload=false）与复制粘贴 ====================

const uploadRef = ref<{ handleStart: (file: File) => void; submit: () => void } | null>(null);
const pasteSeq = ref(0);

/** auto-upload=false 时同步 el-upload 内部列表到 v-model（文件停在 ready） */
const handleChange = (file: UploadFile, list: UploadFiles) => {
  const items = asItems(list);
  emit("update:modelValue", items);
  emit("change", items);
};

/** 真实上传进度由 Element Plus 回写到 UploadFile.percentage，进度面板直接消费同一份列表。 */
const handleProgress = (_event: unknown, file: UploadFile, list: UploadFiles) => {
  const items = asItems(list);
  emit("update:modelValue", items);
  emit("change", items);
};

/**
 * 把文件加入 el-upload 列表。
 * el-upload 暴露的 handleStart 只入列、不触发上传（上传入口在 upload-content
 * 的 input/drag 事件里），auto-upload 模式需补一次 submit()；
 * limit/accept/multiple 校验在原生路径由 upload-content/原生 input 承担，
 * 粘贴路径绕过了它们，这里手动补齐。
 */
const addPasteFiles = (files: File[]): boolean => {
  let list = props.accept ? files.filter((file) => matchAccept(file, props.accept)) : files;
  if (!list.length) return false;
  if (!props.multiple) list = list.slice(0, 1);
  if (props.limit && fileList.value.length + list.length > props.limit) {
    handleExceed(list);
    return false;
  }
  const comp = uploadRef.value;
  if (comp?.handleStart) {
    list.forEach((file) => comp.handleStart(file));
    if (props.autoUpload) comp.submit();
  } else {
    list.forEach((file) => emit("paste-file", file));
  }
  return true;
};

/** 复制粘贴入列：剪贴板文件优先；auto-upload=false 时纯文本包装为 .txt 收集 */
const onDocPaste = (ev: ClipboardEvent) => {
  if (!props.paste || props.disabled) return;
  // 输入框/文本域/富文本里的粘贴不拦截，避免破坏页面正常输入
  if (isEditablePasteTarget(ev)) return;
  const files = Array.from(ev.clipboardData?.files ?? []);
  if (files.length) {
    if (addPasteFiles(files)) ev.preventDefault();
    return;
  }
  if (props.autoUpload) return;
  const text = ev.clipboardData?.getData("text/plain") || "";
  if (!text.trim()) return;
  pasteSeq.value += 1;
  const file = new File([text], `${props.pasteName}-${pasteSeq.value}.txt`, { type: "text/plain" });
  if (addPasteFiles([file])) ev.preventDefault();
};

onMounted(() => document.addEventListener("paste", onDocPaste));
onBeforeUnmount(() => document.removeEventListener("paste", onDocPaste));

watch(
  () => props.modelValue,
  (val) => {
    if (val !== fileList.value) {
      fileList.value = val;
    }
  },
  { deep: true },
);
</script>

<style scoped>
.re-upload {
  width: 100%;
}

/* ---------- 拖拽区：虚线框 + 主色 hover/dragover 反馈 ---------- */
.re-upload :deep(.el-upload-dragger) {
  border-radius: 10px;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}

.re-upload :deep(.el-upload-dragger:hover),
.re-upload :deep(.el-upload-dragger.is-dragover) {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.re-upload--default.is-drag :deep(.el-upload-dragger),
.re-upload--image.is-drag :deep(.el-upload-dragger) {
  position: relative;
  width: 100%;
  height: 196px;
  border: 0;
  border-radius: 26px;
  background: var(--el-bg-color-overlay, var(--el-bg-color));
}

.re-upload--default.is-drag :deep(.el-upload-dragger:hover),
.re-upload--default.is-drag :deep(.el-upload-dragger.is-dragover),
.re-upload--image.is-drag :deep(.el-upload-dragger:hover),
.re-upload--image.is-drag :deep(.el-upload-dragger.is-dragover) {
  border-color: transparent;
  background: color-mix(in srgb, var(--el-color-primary) 7%, var(--el-bg-color-overlay, var(--el-bg-color)));
}

.re-upload--default.is-drag :deep(.el-upload-dragger)::before,
.re-upload--image.is-drag :deep(.el-upload-dragger)::before {
  position: absolute;
  inset: 1px;
  border: 2px dashed var(--el-border-color);
  border-radius: 25px;
  content: "";
  pointer-events: none;
  transition: border-color .3s ease;
}

.re-upload--default.is-drag :deep(.el-upload-dragger:hover)::before,
.re-upload--default.is-drag :deep(.el-upload-dragger.is-dragover)::before,
.re-upload--image.is-drag :deep(.el-upload-dragger:hover)::before,
.re-upload--image.is-drag :deep(.el-upload-dragger.is-dragover)::before {
  border-color: var(--el-color-primary);
}

.re-upload__drag-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 12px 16px;
}

.re-upload__drag-badge {
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 16px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  margin-bottom: 12px;
  transition: transform 0.2s ease;
}

.re-upload--default.is-drag .re-upload__drag-badge,
.re-upload--image.is-drag .re-upload__drag-badge {
  position: relative;
  width: 60px;
  height: 60px;
  border-radius: 20px;
  margin-bottom: 14px;
  color: #fff;
  background: linear-gradient(140deg, #5b8cff, #8b6cff);
  box-shadow: 0 16px 28px -14px rgba(91, 108, 255, .8);
}

.re-upload--default.is-drag .re-upload__drag-icon,
.re-upload--image.is-drag .re-upload__drag-icon {
  color: #fff;
  font-size: 28px;
}

.re-upload :deep(.el-upload-dragger:hover) .re-upload__drag-badge,
.re-upload :deep(.el-upload-dragger.is-dragover) .re-upload__drag-badge {
  transform: translateY(-2px) scale(1.06);
}

.re-upload__drag-icon {
  font-size: 28px;
}

.re-upload__drag-text {
  font-size: 14px;
  font-weight: 500;
  color: var(--el-text-color-primary);
  margin-bottom: 4px;
}

.re-upload--default.is-drag .re-upload__drag-text,
.re-upload--image.is-drag .re-upload__drag-text {
  position: relative;
  margin-bottom: 4px;
  font-size: 15.5px;
  font-weight: 720;
}

.re-upload__drag-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.re-upload--default.is-drag .re-upload__drag-hint,
.re-upload--image.is-drag .re-upload__drag-hint {
  position: relative;
  font-size: 12.5px;
}

/* ---------- 粘贴提示 ---------- */
.re-upload__paste-hint {
  margin-top: 10px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.re-upload__kbd {
  display: inline-block;
  padding: 0 5px;
  border: 1px solid var(--el-border-color);
  border-bottom-width: 2px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-size: 11px;
  line-height: 16px;
  color: var(--el-text-color-regular);
}

/* ---------- 图片卡片触发器 ---------- */
.re-upload--image :deep(.el-upload) {
  border-radius: 10px;
}

.re-upload__image-trigger {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: var(--el-fill-color-blank);
  border-radius: var(--el-border-radius-base);
  transition: background-color 0.2s ease;
}

.re-upload :deep(.el-upload:hover) .re-upload__image-trigger {
  background: var(--el-color-primary-light-9);
}

.re-upload__image-icon {
  font-size: 22px;
  color: var(--el-text-color-secondary);
  transition: color 0.2s ease, transform 0.2s ease;
}

.re-upload :deep(.el-upload:hover) .re-upload__image-icon {
  color: var(--el-color-primary);
  transform: translateY(-2px);
}

.re-upload__image-text {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.re-upload__tip {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
}

.re-upload__preview-img {
  width: 100%;
  display: block;
}

/* ---------- #075 文件进度面板：消费 el-upload 的真实 fileList ---------- */
.re-upload__progress {
  margin-top: 12px;
  overflow: hidden;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 22px;
  background: var(--el-bg-color-overlay, var(--el-bg-color));
  box-shadow: var(--shadow-sm);
  color: var(--el-text-color-primary);
}

.re-upload__progress-head {
  display: flex;
  width: 100%;
  height: 66px;
  align-items: center;
  gap: 12px;
  padding: 0 14px;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
}

.re-upload__progress-head:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: -3px;
  border-radius: 22px;
}

.re-upload__progress-ring {
  position: relative;
  width: 38px;
  height: 38px;
  flex: none;
}

.re-upload__progress-ring svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}

.re-upload__progress-ring circle {
  fill: none;
  stroke-width: 3.5;
}

.re-upload__progress-ring .track {
  stroke: var(--el-fill-color-darker);
}

.re-upload__progress-ring .value {
  stroke: var(--el-color-primary);
  stroke-linecap: round;
  stroke-dasharray: 100;
  stroke-dashoffset: calc(100 - var(--progress, 0) * 100);
  transition: stroke .3s ease;
}

.re-upload__progress.is-done .re-upload__progress-ring .value {
  stroke: var(--el-color-success);
}

.re-upload__progress-ring i {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  color: var(--el-color-success);
  opacity: 0;
  transform: scale(.5);
  transition: opacity .3s, transform .45s var(--ease-out, cubic-bezier(.2, .8, .2, 1));
}

.re-upload__progress.is-done .re-upload__progress-ring i {
  opacity: 1;
  transform: none;
}

.re-upload__progress-ring i svg {
  width: 18px;
  height: 18px;
  transform: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 3;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.re-upload__progress-title {
  min-width: 0;
  flex: 1;
}

.re-upload__progress-title b,
.re-upload__progress-title small {
  display: block;
}

.re-upload__progress-title b {
  font-size: 14.5px;
  font-weight: 800;
  letter-spacing: -.02em;
}

.re-upload__progress-title small {
  margin-top: 2px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}

.re-upload__progress-chevron {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: var(--el-text-color-placeholder);
  stroke-width: 2.2;
  stroke-linecap: round;
  stroke-linejoin: round;
  transition: transform .4s var(--ease-out, cubic-bezier(.2, .8, .2, 1));
}

.re-upload__progress.is-fold .re-upload__progress-chevron {
  transform: rotate(180deg);
}

.re-upload__progress-body {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows .45s ease;
}

.re-upload__progress.is-fold .re-upload__progress-body {
  grid-template-rows: 0fr;
}

.re-upload__progress-body > ul {
  min-height: 0;
  overflow: hidden;
  margin: 0;
  padding: 0 8px;
  list-style: none;
}

.re-upload__progress-file {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 6px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.re-upload__progress-file:last-child {
  padding-bottom: 14px;
}

.re-upload__file-icon {
  display: grid;
  width: 36px;
  height: 36px;
  flex: none;
  place-items: center;
  border-radius: 10px;
  background: var(--el-color-primary);
  color: var(--el-color-white);
  font-size: 10px;
  font-weight: 850;
  letter-spacing: .02em;
}

.re-upload__file-icon--pdf { background: var(--el-color-danger); }
.re-upload__file-icon--txt { background: var(--el-color-primary); }

.re-upload__file-main {
  min-width: 0;
  flex: 1;
}

.re-upload__file-main > b {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
  font-weight: 720;
}

.re-upload__file-main > b > span {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.re-upload__file-main > b > small {
  flex: none;
  color: var(--el-text-color-secondary);
  font-size: 11.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.re-upload__progress-file.is-fail .re-upload__file-main > b > small {
  color: var(--el-color-danger);
}

.re-upload__file-bar {
  display: block;
  height: 5px;
  margin-top: 7px;
  overflow: hidden;
  border-radius: 3px;
  background: var(--el-fill-color-darker);
}

.re-upload__file-bar > i {
  display: block;
  width: var(--file-progress, 0%);
  height: 100%;
  border-radius: inherit;
  background: var(--el-color-primary);
  transition: width .2s linear, background-color .3s;
}

.re-upload__progress-file.is-success .re-upload__file-bar > i { background: var(--el-color-success); }
.re-upload__progress-file.is-fail .re-upload__file-bar > i { background: var(--el-color-danger); }

.re-upload__file-status,
.re-upload__retry {
  display: grid;
  width: 30px;
  height: 30px;
  flex: none;
  place-items: center;
}

.re-upload__file-status svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: var(--el-color-success);
  stroke-width: 2.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.re-upload__retry {
  padding: 0;
  border: 0;
  border-radius: 9px;
  background: color-mix(in srgb, var(--el-color-danger) 12%, transparent);
  color: var(--el-color-danger);
}

.re-upload__retry svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.re-upload__retry:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 2px;
}

.re-upload.is-disabled :deep(.el-upload) {
  cursor: not-allowed;
}
</style>
