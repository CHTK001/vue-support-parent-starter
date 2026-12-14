<script setup lang="ts">
/**
 * 签到操作卡片组件
 */
import ReCard from "@repo/ui/re-card";
import { Calendar, Check, Right } from "@element-plus/icons-vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

defineProps<{
  signed: boolean;
  signing: boolean;
  currentStreak: number;
  totalPoints: number;
}>();

const emit = defineEmits<{
  (e: "sign-in"): void;
}>();
</script>

<template>
  <ReCard :radius="16" :padding="0" class="overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-container)]">
    <div class="border-b border-[var(--border-subtle)] px-6 py-4">
      <span class="font-semibold text-[var(--text-primary)]">{{ t("pageCommands.signin.actionTitle") }}</span>
    </div>
    <div class="flex flex-col items-center gap-4 px-6 py-8">
      <div
        class="flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br transition-all duration-300"
        :class="signed
          ? 'from-[var(--status-success)] to-[var(--brand-500)] shadow-lg'
          : 'from-[var(--brand-500)] to-[var(--brand-600)] shadow-lg'"
      >
        <el-icon :size="40" color="var(--text-inverse)" v-if="!signed"><Calendar /></el-icon>
        <el-icon :size="40" color="var(--text-inverse)" v-else><Check /></el-icon>
      </div>
      <button
        class="w-full rounded-xl px-6 py-3 text-base font-semibold text-[var(--text-inverse)] shadow-lg transition-all duration-300 disabled:cursor-not-allowed disabled:opacity-60"
        :class="signed
          ? 'bg-gradient-to-r from-[var(--status-success)] to-[var(--brand-500)]'
          : 'bg-gradient-to-r from-[var(--brand-500)] to-[var(--brand-600)] hover:shadow-xl'"
        :disabled="signed || signing"
        @click="emit('sign-in')"
      >
        <el-icon v-if="!signed && !signing" class="mr-1"><Right /></el-icon>
        <span v-if="signing">{{ t("pageCommands.signin.signing") }}</span>
        <span v-else-if="signed">{{ t("pageCommands.signin.alreadySigned") }}</span>
        <span v-else>{{ t("pageCommands.signin.signNow") }}</span>
      </button>
      <div class="text-center text-sm text-[var(--text-secondary)]">
        <p><span class="font-semibold text-[var(--status-success)]">{{ t("pageCommands.signin.streakDays", { days: currentStreak }) }}</span></p>
        <p class="mt-1"><span class="font-semibold text-[var(--status-warning)]">{{ t("pageCommands.signin.pointsTotal", { points: totalPoints }) }}</span></p>
      </div>
    </div>
  </ReCard>
</template>