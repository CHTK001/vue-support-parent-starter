<template>
  <div class="re-upload" :class="[`re-upload--${type}`, { 'is-disabled': disabled }]">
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
      :list-type="listType"
      :show-file-list="showFileList"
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
          <div class="re-upload__drag-badge">
            <el-icon class="re-upload__drag-icon">
              <UploadFilled />
            </el-icon>
          </div>
          <div class="re-upload__drag-text">{{ dragText }}</div>
          <div class="re-upload__drag-hint">{{ dragHint }}</div>
          <div v-if="paste && !disabled" class="re-upload__paste-hint">
            支持 <span class="re-upload__kbd">Ctrl</span> + <span class="re-upload__kbd">V</span> 粘贴剪贴板文件
          </div>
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

.re-upload__drag-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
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

.re-upload.is-disabled :deep(.el-upload) {
  cursor: not-allowed;
}
</style>
