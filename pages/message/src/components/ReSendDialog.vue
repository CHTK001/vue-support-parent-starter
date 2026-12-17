<script setup lang="ts">
/**
 * 按模板发送消息弹窗组件
 *
 * 通过 v-model:visible 控制显隐，v-model:model 绑定当前模板。
 * 支持发送前预览渲染结果，未填充的占位符会高亮提示。
 * 发送完成后通过 success 事件通知父组件。
 */
import { message } from "@repo/core";
import { computed, reactive, ref, watch } from "vue";

import { previewTemplate, sendContentMessage, sendMessage } from "../api/messageApi";
import type { MessageTemplate, TemplatePreviewResponse } from "../api/types";
import ReDialog from "@repo/ui/re-dialog";
import { ReFormItem, ReAlert } from "@repo/ui/re-kit";
import ReButton from "@repo/ui/re-button";
import ReSegmented from "@repo/ui/re-segmented";

const visible = defineModel<boolean>("visible", { required: true });

const model = defineModel<MessageTemplate | null>("model", { required: true });

const props = defineProps<{
  /** 是否允许「自有内容」发送（短信模板才有；邮件只能走模板） */
  contentModeEnabled?: boolean;
}>();

const emit = defineEmits<{
  (e: "success"): void;
}>();

const sending = ref(false);
const previewing = ref(false);

/** 发送方式：template = 运营商模板 ID，content = 自有内容 */
const mode = ref<"template" | "content">("template");
const modeOptions = [
  { label: "模板ID", value: "template" },
  { label: "自有内容", value: "content" },
];

const contentMode = computed(() => props.contentModeEnabled === true && mode.value === "content");

const sendForm = reactive<{ target: string; subject: string; params: string; content: string }>({
  target: "",
  subject: "",
  params: "{}",
  content: "",
});

// 预览结果
const previewVisible = ref(false);
const previewResult = ref<TemplatePreviewResponse | null>(null);

// 打开弹窗时重置表单
watch(
  () => visible.value,
  (open) => {
    if (open) {
      mode.value = "template";
      sendForm.target = "";
      sendForm.subject = "";
      sendForm.params = "{}";
      sendForm.content = model.value?.sysMessageTemplateContent ?? "";
      previewResult.value = null;
    }
  },
);

/** 解析参数 JSON，非法时返回 null 并提示 */
function parseParams(): Record<string, unknown> | null {
  try {
    return JSON.parse(sendForm.params || "{}");
  } catch {
    message.error("参数不是合法的 JSON");
    return null;
  }
}

/** 预览渲染结果 */
async function handlePreview() {
  if (!model.value) return;
  const params = parseParams();
  if (!params) return;
  previewing.value = true;
  try {
    const res = await previewTemplate({
      sysMessageTemplateId: model.value.sysMessageTemplateId,
      params,
    });
    previewResult.value = res?.data ?? null;
    previewVisible.value = true;
  } finally {
    previewing.value = false;
  }
}

/** 发送 */
async function handleSend() {
  if (!model.value) return;
  const params = parseParams();
  if (!params) return;
  if (contentMode.value) {
    if (!model.value.sysMessageProviderId) {
      message.warning("自有内容发送需要模板先绑定提供商");
      return;
    }
    if (!sendForm.content.trim()) {
      message.warning("请填写短信内容");
      return;
    }
  }
  sending.value = true;
  try {
    const target = sendForm.target
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = contentMode.value
      ? await sendContentMessage({
          sysMessageProviderId: model.value.sysMessageProviderId,
          subject: sendForm.subject || undefined,
          target,
          content: sendForm.content,
          params,
        })
      : await sendMessage({
          sysMessageTemplateId: model.value.sysMessageTemplateId,
          subject: sendForm.subject || undefined,
          target,
          params,
        });
    const failed = (res?.data ?? []).filter((r) => !r.success);
    if (failed.length === 0) {
      message.success("发送成功");
    } else {
      message.warning(`部分发送失败：${failed.map((r) => r.errorMessage).join("; ")}`);
    }
    visible.value = false;
    emit("success");
  } finally {
    sending.value = false;
  }
}
</script>

<template>
  <ReDialog
    v-model="visible"
    :title="`发送：${model?.sysMessageTemplateName ?? ''}`"
    width="560px"
  >
    <el-form label-width="90px">
      <ReFormItem v-if="contentModeEnabled" label="发送方式">
        <ReSegmented v-model="mode" :options="modeOptions" size="small" aria-label="短信发送方式" />
      </ReFormItem>
      <ReFormItem label="接收人">
        <el-input v-model="sendForm.target" placeholder="多个接收人用英文逗号分隔" />
      </ReFormItem>
      <ReFormItem v-if="!contentMode" label="主题">
        <el-input v-model="sendForm.subject" placeholder="邮件标题等（可选）" />
      </ReFormItem>
      <ReFormItem v-if="contentMode" label="内容">
        <el-input
          v-model="sendForm.content"
          type="textarea"
          :rows="5"
          placeholder="短信内容，支持 ${变量} / {{变量}} 占位"
        />
      </ReFormItem>
      <ReFormItem label="参数">
        <el-input
          v-model="sendForm.params"
          type="textarea"
          :rows="4"
          placeholder='JSON，如 {"code":"123456"}；内容/模板参数里的 ${code} 会被替换'
        />
      </ReFormItem>
    </el-form>
    <template #footer>
      <ReButton v-if="!contentMode" :loading="previewing" @click="handlePreview">预览</ReButton>
      <ReButton @click="visible = false">取消</ReButton>
      <ReButton type="primary" :loading="sending" @click="handleSend">发送</ReButton>
    </template>

    <!-- 预览结果弹窗 -->
    <ReDialog
      v-model="previewVisible"
      title="渲染预览"
      width="560px"
      append-to-body
      destroy-on-close
    >
      <ReAlert
        v-if="previewResult && !previewResult.complete"
        :title="`存在未填充占位符：${(previewResult.unresolvedParams ?? []).join(', ')}`"
        type="warning"
        :closable="false"
        class="mb-4"
      />
      <ReAlert
        v-if="previewResult && previewResult.complete"
        title="模板参数填充完整"
        type="success"
        :closable="false"
        class="mb-4"
      />
      <div class="rounded-xl bg-[--el-fill-color-light] p-4">
        <pre class="whitespace-pre-wrap text-sm text-[--el-text-color-primary] leading-relaxed">{{
          previewResult?.content ?? ""
        }}</pre>
      </div>
    </ReDialog>
  </ReDialog>
</template>
