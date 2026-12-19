<script setup lang="ts">
/**
 * 底部通用栏 · 自定义面板（对齐参考图「样式 / 显示的读数 / 调整位置 / 关闭任务栏监控」）。
 *
 * <p>所有设置改动即时生效并持久化（由父组件写 localStorage）；面板本身不自持状态。
 * 样式预览用纯 CSS/SVG 小样，不依赖真实数据。</p>
 *
 * @author CH
 * @since 4.0.0.59
 */
import type { DockSettings, DockStyle, SettingsGroupDef } from "./types";

interface Props {
  settings: DockSettings;
  groups: SettingsGroupDef[];
  left: number;
  bottom: number;
  hostName?: string;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  (e: "set-style", style: DockStyle): void;
  (e: "toggle-reading", key: string): void;
  (e: "adjust"): void;
  (e: "disable"): void;
  (e: "close"): void;
}>();

const STYLES: Array<{ key: DockStyle; label: string }> = [
  { key: "label", label: "标签" },
  { key: "curve", label: "曲线" },
  { key: "capsule", label: "胶囊" },
  { key: "big", label: "大数字" },
];
</script>

<template>
  <div
    class="md-st"
    role="dialog"
    aria-label="任务栏监控设置"
    :style="{ left: left + 'px', bottom: bottom + 'px' }"
    @click.stop
  >
    <section class="md-st__sec">
      <h4 class="md-st__h">样式</h4>
      <div class="md-st__styles" role="radiogroup" aria-label="样式">
        <button
          v-for="s in STYLES"
          :key="s.key"
          type="button"
          role="radio"
          :aria-checked="settings.style === s.key"
          class="md-st__style"
          :class="{ on: settings.style === s.key }"
          @click="emit('set-style', s.key)"
        >
          <span class="md-st__pv" :class="'is-' + s.key" aria-hidden="true">
            <template v-if="s.key === 'label'">
              <span class="pv-text"><b class="c-cpu">CPU</b> <em>100%</em></span>
              <span class="pv-text"><b class="c-mem">内存</b> <em>66%</em></span>
            </template>
            <template v-else-if="s.key === 'curve'">
              <span class="pv-card">
                <span class="pv-card__txt"><b class="c-cpu">CPU</b><em>100%</em></span>
                <svg viewBox="0 0 40 14" preserveAspectRatio="none"><polyline points="0,10 6,6 12,9 18,3 24,8 30,5 36,9 40,7" fill="none" stroke="var(--argus-cpu)" stroke-width="1.4" /></svg>
              </span>
              <span class="pv-card">
                <span class="pv-card__txt"><b class="c-mem">内存</b><em>66%</em></span>
                <svg viewBox="0 0 40 14" preserveAspectRatio="none"><polygon points="0,12 6,11 12,10 18,9 24,10 30,8 36,9 40,8 40,14 0,14" fill="var(--argus-mem)" opacity=".35" /><polyline points="0,12 6,11 12,10 18,9 24,10 30,8 36,9 40,8" fill="none" stroke="var(--argus-mem)" stroke-width="1.4" /></svg>
              </span>
            </template>
            <template v-else-if="s.key === 'capsule'">
              <span class="pv-pill"><i class="dot-cpu" />CPU 100%</span>
              <span class="pv-pill"><i class="dot-mem" />内存 66%</span>
            </template>
            <template v-else>
              <span class="pv-big"><small class="c-cpu">CPU</small><b>100%</b></span>
              <span class="pv-big"><small class="c-mem">内存</small><b>66%</b></span>
            </template>
          </span>
          <span class="md-st__radio"><i aria-hidden="true" />{{ s.label }}</span>
        </button>
      </div>
    </section>

    <section class="md-st__sec">
      <h4 class="md-st__h">显示的读数</h4>
      <div class="md-st__groups">
        <div v-for="g in groups" :key="g.key" class="md-st__group">
          <div class="md-st__gname" :style="{ color: g.color }"><i :style="{ background: g.color }" />{{ g.label }}</div>
          <div class="md-st__chips">
            <label v-for="it in g.items" :key="it.key" class="md-chip" :class="{ on: it.checked }">
              <input type="checkbox" :checked="it.checked" @change="emit('toggle-reading', it.key)" />
              <span class="md-chip__box" aria-hidden="true" />
              <span class="md-chip__label">{{ it.label }}</span>
            </label>
          </div>
        </div>
      </div>
    </section>

    <footer class="md-st__foot">
      <button type="button" class="md-st__fbtn is-on" title="组件设置（当前面板）">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="1.3" /><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.7 3.7l1.1 1.1M11.2 11.2l1.1 1.1M12.3 3.7l-1.1 1.1M4.8 11.2l-1.1 1.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" fill="none" /></svg>
        组件设置...
      </button>
      <button type="button" class="md-st__fbtn" @click="emit('adjust')">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2 8h12M4.5 5.5 2 8l2.5 2.5M11.5 5.5 14 8l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
        调整位置
      </button>
      <button type="button" class="md-st__fbtn" @click="emit('disable')">
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M8 2.2v5.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" fill="none" /><path d="M4.7 4.4a4.7 4.7 0 1 0 6.6 0" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
        关闭任务栏监控
      </button>
    </footer>
  </div>
</template>

<style scoped lang="scss">
.md-st {
  position: fixed;
  z-index: 3200;
  width: 372px;
  max-width: calc(100vw - 16px);
  max-height: calc(100vh - 24px);
  overflow-y: auto;
  padding: 12px 14px 0;
  border: 1px solid var(--el-border-color-lighter, var(--border-default));
  border-radius: 10px;
  background: var(--el-bg-color-overlay, var(--bg-container));
  box-shadow: var(--shadow-lg, 0 8px 24px rgb(0 0 0 / 0.18));
  color: var(--el-text-color-primary, var(--text-primary));
  font-size: 12px;
}

.md-st__sec + .md-st__sec { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--el-border-color-lighter, var(--border-subtle)); }
.md-st__h { margin: 0 0 8px; font-size: 12px; font-weight: 600; color: var(--el-text-color-primary, var(--text-primary)); }

.md-st__styles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.md-st__style {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.md-st__pv {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 46px;
  padding: 0 8px;
  border: 1px solid var(--border-default);
  border-radius: 6px;
  background: var(--bg-fill);
  color: var(--text-primary);
  overflow: hidden;
}
.md-st__style.on .md-st__pv { border-color: var(--brand-500, var(--el-color-primary)); box-shadow: 0 0 0 1px var(--brand-500, var(--el-color-primary)); }
.md-st__radio { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; color: var(--el-text-color-regular, var(--text-secondary)); }
.md-st__radio i { width: 12px; height: 12px; border-radius: 50%; border: 1px solid var(--el-border-color, var(--border-default)); display: inline-block; box-sizing: border-box; }
.md-st__style.on .md-st__radio { color: var(--el-text-color-primary, var(--text-primary)); }
.md-st__style.on .md-st__radio i { border: 3.5px solid var(--brand-500, var(--el-color-primary)); }

/* 预览小样（只做形态示意，配色取 koi/Argus 令牌跟随明暗主题） */
.pv-text { font-size: 10px; color: var(--text-primary); white-space: nowrap; }
.pv-text em { font-style: normal; font-weight: 600; }
.pv-card { display: flex; flex-direction: column; align-items: center; gap: 2px; width: 46%; }
.pv-card__txt { display: flex; align-items: baseline; gap: 3px; font-size: 9px; white-space: nowrap; }
.pv-card__txt em { font-style: normal; font-weight: 700; }
.pv-card svg { width: 100%; height: 12px; }
.pv-pill { display: inline-flex; align-items: center; gap: 3px; padding: 2px 6px; border-radius: 999px; background: var(--bg-container); border: 1px solid var(--border-subtle); font-size: 9.5px; white-space: nowrap; }
.pv-pill i { width: 5px; height: 5px; border-radius: 50%; display: inline-block; }
.dot-cpu { background: var(--argus-cpu); }
.dot-mem { background: var(--argus-mem); }
.pv-big { display: flex; flex-direction: column; align-items: center; gap: 0; line-height: 1.05; }
.pv-big small { font-size: 8.5px; }
.pv-big b { font-size: 15px; font-weight: 700; color: var(--text-primary); }
.c-cpu { color: var(--argus-cpu); }
.c-mem { color: var(--argus-mem); }

.md-st__groups { display: flex; flex-direction: column; gap: 8px; }
.md-st__group { display: flex; align-items: flex-start; gap: 8px; }
.md-st__gname { flex: 0 0 42px; display: inline-flex; align-items: center; gap: 5px; padding-top: 5px; font-size: 11.5px; font-weight: 600; white-space: nowrap; }
.md-st__gname i { width: 6px; height: 6px; border-radius: 50%; display: inline-block; flex: none; }
.md-st__chips { flex: 1 1 auto; display: flex; flex-wrap: wrap; gap: 6px; min-width: 0; }
.md-chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px 0 6px;
  border: 1px solid var(--el-border-color-lighter, var(--border-default));
  border-radius: 5px;
  background: transparent;
  color: var(--el-text-color-regular, var(--text-secondary));
  font-size: 11.5px;
  cursor: pointer;
  user-select: none;
  white-space: nowrap;
}
.md-chip input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.md-chip__box { width: 12px; height: 12px; border-radius: 3px; border: 1px solid var(--el-border-color, var(--border-default)); display: inline-flex; align-items: center; justify-content: center; flex: none; }
.md-chip.on { border-color: color-mix(in srgb, var(--brand-500, var(--el-color-primary)) 55%, var(--el-border-color-lighter, var(--border-default))); color: var(--el-text-color-primary, var(--text-primary)); }
.md-chip.on .md-chip__box { background: var(--brand-500, var(--el-color-primary)); border-color: var(--brand-500, var(--el-color-primary)); }
.md-chip.on .md-chip__box::after { content: ""; width: 7px; height: 4px; border-left: 1.7px solid var(--text-inverse, #fff); border-bottom: 1.7px solid var(--text-inverse, #fff); transform: rotate(-45deg) translate(0.5px, -1px); }
.md-chip:has(input:focus-visible) { outline: var(--focus-ring); outline-offset: 1px; }

.md-st__foot {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 10px -14px 0;
  padding: 8px 10px;
  border-top: 1px solid var(--el-border-color-lighter, var(--border-subtle));
  background: var(--el-fill-color-light, var(--bg-fill));
  border-radius: 0 0 10px 10px;
}
.md-st__fbtn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--el-text-color-secondary, var(--text-secondary));
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  white-space: nowrap;
}
.md-st__fbtn:hover { background: var(--el-fill-color, var(--bg-hover)); color: var(--el-text-color-primary, var(--text-primary)); }
.md-st__fbtn.is-on { color: var(--el-text-color-primary, var(--text-primary)); font-weight: 600; }
.md-st__fbtn:last-child { margin-left: auto; }
.md-st__fbtn:focus-visible { outline: var(--focus-ring); outline-offset: -2px; }
</style>
