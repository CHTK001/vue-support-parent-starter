<!--
 * 常见问题手风琴（@pages/generator）。
 *
 * 移植自上游 `FAQSection.tsx`：图标 + 标题 + 副标题，12 条问答单开手风琴，
 * 无障碍口径（aria-expanded / aria-controls / region）与上游一致。
-->
<script setup lang="ts">
import { computed, ref } from 'vue'
import ReIcon from '@repo/ui/re-icon'
import { zh } from '../i18n/locales/zh'

interface FAQItem {
  id: string
  question: string
  answer: string
}

const openIndex = ref<number | null>(null)

const faqs = computed<FAQItem[]>(() => {
  const f = zh.faq
  return [
    { id: 'safe', question: f.safe.question, answer: f.safe.answer },
    { id: 'ed25519-vs-rsa', question: f.ed25519VsRsa.question, answer: f.ed25519VsRsa.answer },
    { id: 'github', question: f.github.question, answer: f.github.answer },
    { id: 'rsa-key-size', question: f.rsaKeySize.question, answer: f.rsaKeySize.answer },
    { id: 'offline', question: f.offline.question, answer: f.offline.answer },
    { id: 'passphrase', question: f.passphrase.question, answer: f.passphrase.answer },
    { id: 'multiple-servers', question: f.multipleServers.question, answer: f.multipleServers.answer },
    { id: 'fingerprint', question: f.fingerprint.question, answer: f.fingerprint.answer },
    { id: 'best-algorithm', question: f.bestAlgorithm.question, answer: f.bestAlgorithm.answer },
    { id: 'best-online-generator', question: f.bestOnlineGenerator.question, answer: f.bestOnlineGenerator.answer },
    { id: 'authorized-keys', question: f.authorizedKeys.question, answer: f.authorizedKeys.answer },
    { id: 'permissions', question: f.permissions.question, answer: f.permissions.answer },
  ]
})

function handleToggle(index: number) {
  openIndex.value = openIndex.value === index ? null : index
}
</script>

<template>
  <section id="sg-faq" class="sg-faq">
    <div class="sg-faq__head">
      <ReIcon name="InfoFilled" :size="20" class="sg-text-brand" />
      <h2 class="sg-section-title">{{ zh.faq.title }}</h2>
    </div>
    <p class="sg-body sg-faq__subtitle">{{ zh.faq.subtitle }}</p>
    <div class="sg-faq-list">
      <div v-for="(item, index) in faqs" :key="item.id" class="sg-faq-item">
        <button
          :id="`sg-faq-question-${item.id}`"
          type="button"
          class="sg-faq-question"
          :aria-expanded="openIndex === index"
          :aria-controls="`sg-faq-answer-${item.id}`"
          @click="handleToggle(index)"
        >
          <span class="sg-faq-qtext">{{ item.question }}</span>
          <ReIcon
            name="ArrowDown"
            :size="16"
            class="sg-faq-chevron"
            :class="{ 'is-rotated': openIndex === index }"
          />
        </button>
        <div
          :id="`sg-faq-answer-${item.id}`"
          role="region"
          :aria-labelledby="`sg-faq-question-${item.id}`"
          class="sg-faq-answer"
          :class="{ 'is-open': openIndex === index }"
        >
          <div class="sg-faq-answer__inner">
            <p class="sg-body">{{ item.answer }}</p>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.sg-faq {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.sg-faq__head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.sg-section-title {
  font-size: var(--font-size-heading);
  line-height: 1.3;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}
.sg-text-brand {
  color: var(--brand-500);
}
.sg-body {
  font-size: var(--font-size-body);
  line-height: 1.6;
  color: var(--text-primary);
  margin: 0;
}
.sg-faq__subtitle {
  max-width: 68ch;
}
.sg-faq-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}
.sg-faq-item {
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  overflow: hidden;
  background: var(--bg-container);
}
.sg-faq-question {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4);
  text-align: start;
  background: transparent;
  border: 0;
  cursor: pointer;
  font: inherit;
  color: inherit;
  transition: background-color var(--duration-fast) var(--ease-out);
}
.sg-faq-question:hover {
  background: color-mix(in srgb, var(--bg-hover) 50%, transparent);
}
.sg-faq-question:focus-visible {
  outline: none;
  box-shadow: var(--focus-ring);
}
.sg-faq-qtext {
  font-size: var(--font-size-body);
  line-height: 1.6;
  font-weight: 600;
  color: var(--text-primary);
}
.sg-faq-chevron {
  flex-shrink: 0;
  color: var(--text-secondary);
  transition: transform var(--duration-fast) var(--ease-out);
}
.sg-faq-chevron.is-rotated {
  transform: rotate(180deg);
}
.sg-faq-answer {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows var(--duration-normal) var(--ease-out),
    opacity var(--duration-normal) var(--ease-out);
}
.sg-faq-answer.is-open {
  grid-template-rows: 1fr;
  opacity: 1;
}
.sg-faq-answer__inner {
  overflow: hidden;
}
.sg-faq-answer__inner p {
  max-width: 68ch;
  padding: 0 var(--space-4) var(--space-4);
}
@media (prefers-reduced-motion: reduce) {
  .sg-faq-chevron,
  .sg-faq-answer,
  .sg-faq-question {
    transition-duration: 0.01ms;
  }
}
</style>
