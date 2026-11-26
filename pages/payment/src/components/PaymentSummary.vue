<script setup lang="ts">
defineProps<{
  items: ReadonlyArray<{ label: string; value: string | number | null; unit?: string; tone?: string }>;
  scope: string;
  loading?: boolean;
}>();
</script>

<template>
  <section class="pay-summary" :aria-label="scope" :aria-busy="loading">
    <div class="pay-summary__scope">{{ scope }}</div>
    <dl class="pay-summary__items">
      <div v-for="item in items" :key="item.label" class="pay-summary__item">
        <dt>{{ item.label }}</dt>
        <dd :class="item.tone ? `pay-stat__value--${item.tone}` : ''">
          {{ loading ? '—' : (item.value ?? '—') }}<small v-if="item.unit">{{ item.unit }}</small>
        </dd>
      </div>
    </dl>
  </section>
</template>
