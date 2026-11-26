<template>
  <div class="login-experience" :data-variant="variant">
    <LoginBackdrop :variant="variant" />
    <main class="login-experience__layout" :class="{ 'has-showcase': showcase }">
      <aside v-if="showcase" class="login-experience__showcase"><LoginBrandPanel /></aside>
      <section class="login-experience__surface" :aria-label="t('menu.login.account')">
        <div v-if="terminal" class="login-experience__windowbar"><span class="login-experience__windowdots" aria-hidden="true"><i></i><i></i><i></i></span><LoginIdentity compact /></div>
        <div class="login-experience__form-body">
          <LoginIdentity v-if="!terminal" class="login-experience__identity" :class="{ 'only-mobile': showcase }" />
          <header class="login-experience__heading"><p v-if="!terminal">{{ welcome }}</p><h1><span v-if="terminal" class="login-experience__prompt" aria-hidden="true">&gt;</span>{{ t('menu.login.account') }}</h1><p>{{ t('menu.login.form.loginName') }} / {{ t('menu.login.form.password') }}</p></header>
          <ReLoginForm :show-mobile-brand="false" :show-header="false" />
          <footer class="login-experience__legal"><span v-if="!showcase">© {{ new Date().getFullYear() }} {{ title }}</span><span v-if="config.beiAnHao">{{ t('menu.login.beiAnHao') }}：{{ config.beiAnHao }}</span></footer>
        </div>
      </section>
    </main>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useLoginBrand } from "../useLoginBrand";
import LoginBackdrop from "./LoginBackdrop.vue";
import LoginBrandPanel from "./LoginBrandPanel.vue";
import LoginIdentity from "./LoginIdentity.vue";
import ReLoginForm from "./ReLoginForm.vue";
const props = defineProps<{ variant: "card" | "bubble" | "glass" | "slide" | "split" | "splitReverse" | "voxel" | "mono" | "simple" }>();
const { t } = useI18n();
const { config, title, welcome } = useLoginBrand();
const showcase = computed(() => ["card", "split", "splitReverse"].includes(props.variant));
const terminal = computed(() => ["mono", "simple"].includes(props.variant));
</script>
<style scoped>
.login-experience { position: relative; isolation: isolate; display: flex; width: 100%; height: 100dvh; padding: 88px 32px 40px; box-sizing: border-box; overflow: auto; background: var(--el-bg-color-page); color: var(--el-text-color-primary); }
.login-experience__layout { position: relative; z-index: 1; width: min(100%, 440px); margin: auto; flex: none; }
.login-experience__surface { overflow: hidden; min-width: 0; border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-xl); background: var(--el-bg-color); box-shadow: var(--shadow-lg); }
.login-experience__form-body { padding: 36px; }
.login-experience__identity { margin-bottom: 32px; }
.login-experience__heading { margin-bottom: 26px; }
.login-experience__heading h1 { display: flex; align-items: center; gap: 10px; margin: 7px 0 10px; font-size: 25px; font-weight: 600; letter-spacing: -.5px; line-height: 1.4; }
.login-experience__heading p { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.7; }
.login-experience__heading p:first-child:not(:last-child) { color: var(--el-color-primary); }
.login-experience__legal { display: flex; flex-wrap: wrap; gap: 8px 16px; margin-top: 28px; font-size: 11px; line-height: 1.6; color: var(--el-text-color-secondary); }
.only-mobile { display: none; }
.has-showcase { display: grid; grid-template-columns: 1fr 1fr; width: min(100%, 960px); border: 1px solid var(--el-border-color-lighter); border-radius: var(--radius-xl); box-shadow: var(--shadow-lg); overflow: hidden; background: var(--el-bg-color); }
.has-showcase .login-experience__surface { display: flex; flex-direction: column; justify-content: center; border: 0; border-radius: 0; box-shadow: none; }
.has-showcase .login-experience__form-body { padding: 48px; }
.login-experience__showcase { min-width: 0; }
[data-variant="bubble"] .login-experience__surface { border-color: var(--el-color-primary-light-7); box-shadow: var(--shadow-md); }
[data-variant="bubble"] .login-experience__identity { flex-direction: column; text-align: center; }
[data-variant="bubble"] .login-experience__heading { text-align: center; }
[data-variant="bubble"] .login-experience__heading h1 { justify-content: center; }
[data-variant="glass"] .login-experience__surface { background: color-mix(in srgb, var(--el-bg-color) 82%, transparent); backdrop-filter: blur(16px); -webkit-backdrop-filter: blur(16px); }
[data-variant="slide"] .login-experience__surface { border-top: 4px solid var(--el-color-primary); }
[data-variant="slide"] .login-experience__layout { width: min(100%, 480px); }
[data-variant="voxel"] .login-experience__surface { border-color: var(--el-color-primary-light-7); box-shadow: var(--shadow-lg); transform: perspective(1600px) rotateY(-2deg); }
[data-variant="voxel"] .login-experience__identity { padding-bottom: 24px; border-bottom: 1px solid var(--el-border-color-lighter); }
[data-variant="split"], [data-variant="splitReverse"] { padding: 0; }
[data-variant="split"] .has-showcase, [data-variant="splitReverse"] .has-showcase { width: 100%; min-height: 100%; margin: 0; border: 0; border-radius: 0; box-shadow: none; grid-template-columns: 48% 52%; }
[data-variant="split"] .login-experience__form-body, [data-variant="splitReverse"] .login-experience__form-body { width: min(100%, 440px); margin: auto; box-sizing: border-box; padding: 88px 32px 40px; }
[data-variant="splitReverse"] .login-experience__showcase { order: 2; }
[data-variant="splitReverse"] .has-showcase { grid-template-columns: 52% 48%; }
[data-variant="splitReverse"] :deep(.login-brand-panel) { background: var(--el-color-primary); color: var(--el-color-white); }
[data-variant="splitReverse"] :deep(.login-brand-panel .login-identity p), [data-variant="splitReverse"] :deep(.login-brand-panel__features > span), [data-variant="splitReverse"] :deep(.login-brand-panel footer) { color: var(--el-color-white); opacity: .85; }
[data-variant="splitReverse"] :deep(.login-brand-panel__features .el-icon) { color: inherit; }
.login-experience__windowbar { display: flex; align-items: center; gap: 18px; padding: 14px 20px; border-bottom: 1px solid var(--el-border-color-lighter); background: var(--el-fill-color-light); }
.login-experience__windowdots { display: flex; gap: 5px; }
.login-experience__windowdots i { width: 7px; height: 7px; border-radius: 50%; background: var(--el-text-color-placeholder); }
.login-experience__windowdots i:nth-child(2) { opacity: .7; }.login-experience__windowdots i:nth-child(3) { opacity: .4; }
.login-experience__prompt { color: var(--el-color-primary); font-family: var(--font-family-mono); font-size: 22px; }
[data-variant="simple"] .login-experience__layout { width: min(100%, 480px); }
[data-variant="simple"] .login-experience__surface { box-shadow: var(--shadow-md); }
[data-variant="mono"] { --el-bg-color: var(--terminal-bg); --el-fill-color-blank: var(--terminal-bg); --el-fill-color-light: color-mix(in srgb, var(--terminal-fg) 6%, var(--terminal-bg)); --el-text-color-primary: var(--terminal-fg); --el-text-color-regular: var(--terminal-fg); --el-text-color-secondary: color-mix(in srgb, var(--terminal-fg) 72%, var(--terminal-bg)); --el-text-color-placeholder: color-mix(in srgb, var(--terminal-fg) 55%, var(--terminal-bg)); --el-border-color-lighter: color-mix(in srgb, var(--terminal-fg) 20%, var(--terminal-bg)); --el-border-color-light: var(--el-border-color-lighter); }
[data-variant="mono"] .login-experience__layout { width: min(100%, 500px); }
[data-variant="mono"] .login-experience__heading h1, [data-variant="mono"] .login-experience__windowbar { font-family: var(--font-family-mono); }
/* 只有重构后的九种样式采用此表单外观，默认左右页保留原组件视觉。 */
.login-experience :deep(.login-input .el-input__wrapper) { min-height: 44px; box-sizing: border-box; border-radius: var(--radius-lg); transition: border-color .2s var(--ease-out); }
.login-experience :deep(.login-btn) { height: 44px; border-radius: var(--radius-lg); font-size: 15px; letter-spacing: 0; background: var(--el-color-primary) !important; box-shadow: var(--shadow-sm); transition: background-color .2s var(--ease-out); }
.login-experience :deep(.login-btn:hover) { transform: none; background: var(--el-color-primary-dark-2) !important; box-shadow: var(--shadow-sm); }
.login-experience :deep(.third-login__btn) { width: 38px; height: 38px; border-radius: var(--radius-lg); background: var(--el-fill-color-light); border-color: var(--el-border-color-lighter); color: var(--el-text-color-primary); }
.login-experience :deep(.slider-verify-entry) { border-radius: var(--radius-lg); }
.login-experience :deep(button:focus-visible) { outline: 2px solid var(--el-color-primary); outline-offset: 3px; }
@media (max-width: 800px) {
  .login-experience { padding: 80px 20px 24px; }
  .has-showcase { display: block; width: min(100%, 440px); }
  .login-experience__showcase { display: none; }
  .only-mobile { display: flex; }
  .has-showcase .login-experience__form-body { padding: 32px; }
  [data-variant="split"] .has-showcase, [data-variant="splitReverse"] .has-showcase { min-height: 100%; display: flex; justify-content: center; }
  [data-variant="split"] .login-experience__surface, [data-variant="splitReverse"] .login-experience__surface { width: 100%; }
  [data-variant="split"] .login-experience__form-body, [data-variant="splitReverse"] .login-experience__form-body { padding-top: 88px; }
}
@media (max-width: 480px) { .login-experience { padding-inline: 16px; } .login-experience__form-body, .has-showcase .login-experience__form-body { padding: 26px 22px; } .login-experience__identity { margin-bottom: 26px; } .login-experience__heading h1 { font-size: 23px; } [data-variant="voxel"] .login-experience__surface { transform: none; } }
@media (prefers-reduced-motion: reduce) { .login-experience :deep(*) { transition: none !important; } }
</style>
<style>
body:has(.login-experience) .login-style-popover { max-width: calc(100vw - 24px); box-sizing: border-box; }
</style>
