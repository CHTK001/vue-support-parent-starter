<script setup lang="ts">
/**
 * 推送日志详情弹窗组件
 *
 * 通过 v-model:visible 控制显隐，v-model:model 绑定当前日志行数据。
 */
import type { MessageLog } from "../api/types";
import ReTime from "@repo/ui/re-time";
import { costMs } from "@repo/utils";
import ReDialog from "@repo/ui/re-dialog";
import { ReDescriptions, ReDescriptionsItem } from "@repo/ui/re-kit";
import ReTag from "@repo/ui/re-tag";

const visible = defineModel<boolean>("visible", { required: true });

const model = defineModel<MessageLog | null>("model", { required: true });
</script>

<template>
  <ReDialog v-model="visible" title="推送日志详情" width="560px">
    <ReDescriptions v-if="model" :column="1" border>
      <ReDescriptionsItem label="接收人">{{ model.sysMessageLogTarget }}</ReDescriptionsItem>
      <ReDescriptionsItem label="渠道">{{ model.sysMessageLogChannel }}</ReDescriptionsItem>
      <ReDescriptionsItem label="主题">{{ model.sysMessageLogSubject ?? "-" }}</ReDescriptionsItem>
      <ReDescriptionsItem label="批次号">{{ model.sysMessageBatchId ?? "-" }}</ReDescriptionsItem>
      <ReDescriptionsItem label="消息ID">{{ model.sysMessageLogMessageId ?? "-" }}</ReDescriptionsItem>
      <ReDescriptionsItem label="返回码">
        <ReTag
          
          :type="model.sysMessageCode === 'SUCCESS' ? 'success' : 'danger'"
          effect="plain"
        >
          {{ model.sysMessageCode }}
        </ReTag>
      </ReDescriptionsItem>
      <ReDescriptionsItem label="耗时"><ReTime :value="costMs(model.sysMessageCost)" format="duration" placeholder="—" /></ReDescriptionsItem>
      <ReDescriptionsItem label="返回消息">{{ model.sysMessageMessage ?? "-" }}</ReDescriptionsItem>
      <ReDescriptionsItem label="阅读状态">
        <template v-if="model.sysMessageTrackToken">
          <ReTag
            
            :type="model.sysMessageReadStatus === 1 ? 'success' : 'info'"
            effect="plain"
          >
            {{ model.sysMessageReadStatus === 1 ? "已读" : "未读" }}
          </ReTag>
          <span v-if="model.sysMessageReadTime" class="ml-2 text-xs text-[--el-text-color-secondary]">
            {{ model.sysMessageReadTime }}
          </span>
        </template>
        <span v-else>-</span>
      </ReDescriptionsItem>
      <ReDescriptionsItem label="参数">{{ model.sysMessageLogParam ?? "-" }}</ReDescriptionsItem>
      <ReDescriptionsItem label="发送内容">{{ model.sysMessageLogContent ?? "-" }}</ReDescriptionsItem>
      <ReDescriptionsItem label="发送时间">{{ model.createTime }}</ReDescriptionsItem>
    </ReDescriptions>
  </ReDialog>
</template>
