<script setup lang="ts">
/**
 * 签到日历网格组件
 */
import { computed } from "vue";
import ReButton from "@repo/ui/re-button";
import ReCard from "@repo/ui/re-card";
import type { SignInDay } from "../api/types";
import ReTag from "@repo/ui/re-tag";

const props = defineProps<{
  days: (SignInDay | null)[];
  currentMonth: string;
  signed: boolean;
}>();

const emit = defineEmits<{
  (e: "prev-month"): void;
  (e: "next-month"): void;
}>();

const daysLabels = ["一", "二", "三", "四", "五", "六", "日"];
/** 本地日期（UTC 切片在凌晨会差一天，与签到页 localDateStr 同口径） */
function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
const today = localDateStr();
const isCurrentMonth = computed(() => props.currentMonth === today.slice(0, 7));

function cellLabel(cell: SignInDay) {
  const state = cell.signed ? `已签到，+${cell.points ?? 0} 积分` : "未签到";
  return `${cell.date}${cell.date === today ? "，今天" : ""}，${state}`;
}

/** 按日期定位格子：不能按 days 下标取 DOM（days 含空占位，DOM 只有真实格，会整体错位） */
function focusCellByDate(date: string) {
  const el = document.querySelector(`.calendar-cell[data-date="${date}"]`) as HTMLElement | null;
  el?.focus();
}

function onCellKeydown(ev: KeyboardEvent, cell: SignInDay) {
  // Home 回到今天（当前月内按日期定位；跨月由「上/下个月」按钮负责）
  if (ev.key === "Home") {
    if (!props.days.some((c) => c?.date === today)) return;
    ev.preventDefault();
    focusCellByDate(today);
    return;
  }
  if (ev.key !== "ArrowRight" && ev.key !== "ArrowLeft" && ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
  ev.preventDefault();
  const delta = ev.key === "ArrowRight" ? 1 : ev.key === "ArrowLeft" ? -1 : ev.key === "ArrowDown" ? 7 : -7;
  // 按日期加减后回查真实格子：不能直接对 days 下标做 DOM 索引（days 含空占位会错位）
  const d = new Date(`${cell.date}T00:00:00`);
  if (Number.isNaN(d.getTime())) return;
  d.setDate(d.getDate() + delta);
  const target = localDateStr(d);
  if (props.days.some((c) => c?.date === target)) focusCellByDate(target);
}
</script>

<template>
  <ReCard :radius="16" :padding="0" class="overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-container)] lg:col-span-2">
    <div class="flex items-center justify-between border-b border-[var(--border-subtle)] px-6 py-4">
      <div class="calendar-nav">
        <ReButton layout="square" icon="ArrowLeft" tip="上个月" aria-label="上个月" @click="emit('prev-month')" />
        <span class="font-semibold text-[var(--text-primary)]">{{ currentMonth }}</span>
        <ReButton layout="square" icon="ArrowRight" tip="下个月" aria-label="下个月" @click="emit('next-month')" />
      </div>
      <ReTag v-if="isCurrentMonth && signed" type="success" effect="dark" class="!rounded-full">Signed Today</ReTag>
      <ReTag v-else-if="isCurrentMonth" type="warning" effect="plain" class="!rounded-full">Not Signed</ReTag>
    </div>
    <div class="p-6">
      <div class="mb-2 grid grid-cols-7 gap-1 text-center text-xs text-[var(--text-tertiary)]">
        <div v-for="d in daysLabels" :key="d" class="py-1 font-medium">{{ d }}</div>
      </div>
      <div class="grid grid-cols-7 gap-1">
        <template v-for="(cell, idx) in days" :key="idx">
          <div
            v-if="cell"
            class="calendar-cell flex h-14 items-center justify-center rounded-lg border border-solid transition-all duration-200"
            tabindex="0"
            role="button"
            :data-date="cell.date"
            :class="[
              cell.signed
                ? 'border-[var(--status-success)] bg-[var(--bg-fill)]'
                : 'border-[var(--border-subtle)]',
              { 'is-today': cell.date === today, 'is-future': cell.date > today },
            ]"
            :aria-label="cellLabel(cell)"
            :title="cellLabel(cell)"
            @keydown="onCellKeydown($event, cell)"
          >
            <div class="text-center">
              <div class="flex items-center gap-1">
                <span
                  class="text-sm"
                  :class="cell.signed
                    ? 'font-semibold text-[var(--status-success)]'
                    : 'text-[var(--text-secondary)]'"
                >
                  {{ cell.date.slice(8) }}
                </span>
                <span v-if="cell.signed" class="text-[var(--status-success)]">✓</span>
              </div>
              <div v-if="cell.signed && cell.points" class="calendar-points">+{{ cell.points }}</div>
            </div>
          </div>
          <div v-else class="h-14" />
        </template>
      </div>
    </div>
  </ReCard>
</template>

<style scoped>
.calendar-nav {
  display: flex;
  align-items: center;
  gap: 8px;
}

.calendar-points {
  margin-top: 2px;
  color: var(--status-success);
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.calendar-cell.is-today {
  box-shadow: inset 0 0 0 2px var(--brand-600);
}

.calendar-cell.is-future {
  opacity: 0.55;
}
</style>