<script setup lang="ts">
/**
 * 详情复制按钮：复制目标文本到剪贴板，成功轻提示。
 * navigator.clipboard 不可用（http 部署 / 旧浏览器）时回退 execCommand；
 * click.stop：嵌在可展开行内时不触发行展开。
 */
import { ref } from "vue";
import { ElMessage } from "element-plus";
import { ReLink } from "@repo/ui/re-kit";

const props = defineProps<{ text: string; label?: string }>();
const copying = ref(false);

async function copy(): Promise<void> {
  const value = props.text ?? "";
  if (!value) return;
  copying.value = true;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
    } else {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    ElMessage.success(props.label ? `${props.label}已复制` : "已复制");
  } catch {
    ElMessage.error("复制失败，请手动选择复制");
  } finally {
    copying.value = false;
  }
}
</script>

<template>
  <ReLink type="primary" :underline="false" class="copy-btn" @click.stop="copy">
    {{ copying ? "复制中…" : "复制" }}
  </ReLink>
</template>

<style scoped>
.copy-btn {
  font-size: 12px;
  margin-left: 8px;
  flex: none;
  vertical-align: middle;
}
</style>
