<script setup lang="ts">
/**
 * 终端配色设置面板。
 *
 * <p>字符终端在 iframe 里跑（{@code /ssh-direct.html}、{@code /telnet-direct.html}），
 * 配色写死在页面里就只能改代码。这个面板做五件事：</p>
 *
 * <ul>
 *   <li>从后台读当前配色（{@code GET /ms/server/terminal/theme}），保存写回后台；</li>
 *   <li>21 个键逐个可调（取色器 + 十六进制手输），另有整套预设；</li>
 *   <li>把当前配色存成命名预设（{@code /terminal/theme/presets}），之后一键套用或删除；</li>
 *   <li>导入 / 导出 JSON，兼容 Windows Terminal 的 scheme 与 iTerm2 配色；</li>
 *   <li>边调边把配色 postMessage 给正在跑的终端 —— 预览区只是示意，
 *       预览区展示字体、选区、光标与 ANSI 色板。</li>
 * </ul>
 *
 * <p>配色是平台级配置（server 模块没有「当前登录人」上下文），
 * 换机器、换浏览器都一样生效。</p>
 *
 * @author CH
 * @since 4.0.0.57
 */
import { computed, ref, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { message } from "@repo/core";
import ReButton from "@repo/ui/re-button";
import ReButtonGroup from "@repo/ui/re-button-group";
import {
  ANSI_BRIGHT_KEYS,
  ANSI_KEYS,
  DEFAULT_TERMINAL_THEME,
  TERMINAL_THEME_KEYS,
  TERMINAL_THEME_PRESETS,
  deleteTerminalPreset,
  getTerminalTheme,
  isValidHexColor,
  listTerminalPresets,
  normalizeTerminalTheme,
  parseThemeJson,
  saveTerminalPreset,
  saveTerminalTheme,
  updateTerminalPreset,
  type TerminalTheme,
  type TerminalThemeKey,
  type TerminalThemePreset,
} from "../api/terminalTheme";

const props = defineProps<{
  /** 是否显示 */
  modelValue: boolean;
}>();

const emit = defineEmits<{
  (e: "update:modelValue", v: boolean): void;
  /** 边调边预览：外层把它转发给正在运行的终端 */
  (e: "preview", theme: TerminalTheme): void;
  /** 已保存（或已恢复默认）：外层记录下来，下次打开终端直接用 */
  (e: "saved", theme: TerminalTheme): void;
}>();

const visible = computed({
  get: () => props.modelValue,
  set: (v: boolean) => emit("update:modelValue", v),
});

/** 当前编辑中的配色 */
const draft = ref<TerminalTheme>({ ...DEFAULT_TERMINAL_THEME });
/** 首次读取中 */
const loading = ref(false);
/** 保存中 */
const saving = ref(false);

/** 后台保存的自定义预设 */
const customPresets = ref<TerminalThemePreset[]>([]);
/** 预设读写中（存/删），避免连点 */
const presetBusy = ref(false);
/** 导入面板是否展开 */
const importOpen = ref(false);
/** 导入面板里的 JSON 文本 */
const importText = ref("");
/** 每次聚焦一组颜色，完整色板始终保留在预览区。 */
const activeGroup = ref("界面");

/**
 * 分组定义：界面色 / ANSI 标准色 / ANSI 明亮色。
 *
 * <p>顺序与后端校验白名单一致；key 原样显示在标签下方，方便对脚本、
 * 对 xterm 的 {@code ITheme} 字段。</p>
 */
const GROUPS: { title: string; hint: string; rows: { key: TerminalThemeKey; label: string }[] }[] = [
  {
    title: "界面",
    hint: "底色、文字、光标与选中区域",
    rows: [
      { key: "background", label: "终端底色" },
      { key: "foreground", label: "终端文字" },
      { key: "cursor", label: "光标" },
      { key: "cursorAccent", label: "光标下文字" },
      { key: "selectionBackground", label: "选中底色" },
    ],
  },
  {
    title: "标准色",
    hint: "ANSI 0-7",
    rows: [
      { key: "black", label: "黑" },
      { key: "red", label: "红" },
      { key: "green", label: "绿" },
      { key: "yellow", label: "黄" },
      { key: "blue", label: "蓝" },
      { key: "magenta", label: "品红" },
      { key: "cyan", label: "青" },
      { key: "white", label: "白" },
    ],
  },
  {
    title: "明亮色",
    hint: "ANSI 8-15",
    rows: [
      { key: "brightBlack", label: "亮黑" },
      { key: "brightRed", label: "亮红" },
      { key: "brightGreen", label: "亮绿" },
      { key: "brightYellow", label: "亮黄" },
      { key: "brightBlue", label: "亮蓝" },
      { key: "brightMagenta", label: "亮品红" },
      { key: "brightCyan", label: "亮青" },
      { key: "brightWhite", label: "亮白" },
    ],
  },
];

/** 预览里那行 16 色小样 */
const PREVIEW_ANSI: TerminalThemeKey[] = [...ANSI_KEYS, ...ANSI_BRIGHT_KEYS];
const groupOptions = GROUPS.map(group => ({ label: group.title, value: group.title }));
const editingGroup = computed(() => GROUPS.find(group => group.title === activeGroup.value) ?? GROUPS[0]);
const draftName = computed(() => customPresets.value.find(p => sameTheme(p.theme, draft.value))?.name ?? currentName());

/** 当前配色命中的预设（都命中不了就是「自定义」） */
const activePresetId = computed(() => {
  const hit = TERMINAL_THEME_PRESETS.find(p =>
    PREVIEW_ANSI.every(k => p.theme[k] === draft.value[k])
    && p.theme.background === draft.value.background
    && p.theme.foreground === draft.value.foreground
    && p.theme.cursor === draft.value.cursor
    && p.theme.cursorAccent === draft.value.cursorAccent
    && p.theme.selectionBackground === draft.value.selectionBackground);
  return hit?.id ?? "";
});

/**
 * 打开面板时重新读一次后台配色（可能刚被另一台机器改过）。
 */
async function reload(): Promise<void> {
  loading.value = true;
  try {
    draft.value = await getTerminalTheme();
  } catch (e) {
    // 接口挂了也要能用：退回默认配色，用户改完保存时会再报一次真实错误
    draft.value = { ...DEFAULT_TERMINAL_THEME };
    ElMessage.warning(`读取终端配色失败，已用默认配色：${(e as Error).message}`);
  } finally {
    loading.value = false;
  }
  void loadPresets();
}

/**
 * 读自定义预设。失败时留空：预设读不到不影响改色与保存。
 */
async function loadPresets(): Promise<void> {
  try {
    customPresets.value = await listTerminalPresets();
  } catch {
    customPresets.value = [];
  }
}

watch(
  () => props.modelValue,
  v => {
    if (v) void reload();
  },
  { immediate: true },
);

/**
 * 边改边把配色推给正在跑的终端（父组件转发 postMessage）。
 */
watch(
  draft,
  v => {
    if (!props.modelValue) return;
    emit("preview", { ...v });
  },
  { deep: true },
);

/**
 * 套用整套预设。
 *
 * @param theme 预设配色
 */
function applyPreset(theme: TerminalTheme): void {
  draft.value = { ...theme };
}

/**
 * 两套配色是否逐键相同（用于标识「当前命中哪个预设」）。
 *
 * @param a 配色一
 * @param b 配色二
 * @returns 完全相同返回 true
 */
function sameTheme(a: TerminalTheme, b: TerminalTheme): boolean {
  return TERMINAL_THEME_KEYS.every(k => a[k] === b[k]);
}

/** 当前配色的可读名字（命中内置预设就取它的名字，否则叫自定义配色），用作存预设时的默认名 */
function currentName(): string {
  const hit = TERMINAL_THEME_PRESETS.find(p => p.id === activePresetId.value);
  return hit ? hit.name : "自定义配色";
}

/**
 * 存为预设：把当前草稿写进后台，之后换机器、换浏览器都能一键套用。
 */
async function onSavePreset(): Promise<void> {
  let name = "";
  try {
    const res = await ElMessageBox.prompt("给这套配色起个名字，之后可在预设里一键套用", "存为预设", {
      inputValue: currentName(),
      inputPlaceholder: "例如：我的深色 / 生产环境",
      inputValidator: (v: string) => (v && v.trim() ? true : "名称不能为空"),
      confirmButtonText: "保存",
      cancelButtonText: "取消",
    });
    name = String(res.value ?? "").trim();
  } catch {
    return;
  }
  if (!name) return;
  presetBusy.value = true;
  try {
    const created = await saveTerminalPreset(name, draft.value);
    customPresets.value = [...customPresets.value, created];
    ElMessage.success(`已存为预设「${created.name}」`);
  } catch (e) {
    ElMessage.error(`存预设失败：${(e as Error).message}`);
  } finally {
    presetBusy.value = false;
  }
}

/**
 * 更新一套预设：改名 + 用当前草稿覆盖它的颜色。
 *
 * <p>改名与覆盖合成一个动作：用户想改的通常就是「这套预设现在应该是这样」，
 * 分开做只会多一次点击；确认文案里会写清两件事都会发生。</p>
 *
 * @param preset 要更新的预设
 */
async function onUpdatePreset(preset: TerminalThemePreset): Promise<void> {
  let name = "";
  try {
    const res = await ElMessageBox.prompt(
      `「${preset.name}」将改名为下面的名字，并用当前配色覆盖它的颜色`,
      "更新预设",
      {
        inputValue: preset.name,
        inputPlaceholder: "预设名称",
        inputValidator: (v: string) => (v && v.trim() ? true : "名称不能为空"),
        confirmButtonText: "更新",
        cancelButtonText: "取消",
      },
    );
    name = String(res.value ?? "").trim();
  } catch {
    return;
  }
  if (!name) return;
  presetBusy.value = true;
  try {
    const updated = await updateTerminalPreset(preset.id, name, draft.value);
    customPresets.value = customPresets.value.map(p => (p.id === updated.id ? updated : p));
    ElMessage.success(`预设已更新为「${updated.name}」`);
  } catch (e) {
    ElMessage.error(`更新预设失败：${(e as Error).message}`);
  } finally {
    presetBusy.value = false;
  }
}

/**
 * 删除一套自定义预设（只删预设，当前生效配色不受影响）。
 *
 * @param preset 要删的预设
 */
async function onDeletePreset(preset: TerminalThemePreset): Promise<void> {
  try {
    await message.confirm(
      `删除预设「${preset.name}」？当前保存的配色不受影响。`,
      "删除预设",
      "删除", "取消", "warning",
    );
  } catch {
    return;
  }
  try {
    await deleteTerminalPreset(preset.id);
    customPresets.value = customPresets.value.filter(p => p.id !== preset.id);
    ElMessage.success("预设已删除");
  } catch (e) {
    ElMessage.error(`删除失败：${(e as Error).message}`);
  }
}

/**
 * 导出：把当前配色复制成 JSON，方便贴到别的机器或存进文档。
 */
async function onExport(): Promise<void> {
  const json = JSON.stringify(normalizeTerminalTheme(draft.value), null, 2);
  try {
    await navigator.clipboard.writeText(json);
    ElMessage.success("配色 JSON 已复制到剪贴板");
  } catch {
    // 非安全上下文（http 域名）时 clipboard 不可用：弹出来让人手动复制
    await ElMessageBox.alert(json, "配色 JSON（手动复制）", { confirmButtonText: "关闭" })
      .catch(() => undefined);
  }
}

/**
 * 应用导入的 JSON：只覆盖能识别的颜色键，其余保持当前草稿。
 */
function onApplyImport(): void {
  try {
    const picked = parseThemeJson(importText.value);
    draft.value = { ...draft.value, ...picked };
    importOpen.value = false;
    importText.value = "";
    ElMessage.success(`已导入 ${Object.keys(picked).length} 个颜色，点「保存」后生效`);
  } catch (e) {
    ElMessage.error(`导入失败：${(e as Error).message}`);
  }
}

/**
 * 取色器回写。
 *
 * <p>不用 {@code v-model}：ElColorPicker 的 {@code update:modelValue} 类型是
 * {@code string | null}（点「清空」时给 null），直接 v-model 到一个
 * {@code Record<..., string>} 的字段上会被 vue-tsc 判成 string|null 不可赋值。
 * 清空（null）保持原色不变，宁可不清也不留一个空色值给后端。</p>
 *
 * @param key 颜色键
 * @param value 取色器给的颜色（可能为 null）
 */
function onPick(key: TerminalThemeKey, value: string | null): void {
  if (!value || !isValidHexColor(value)) return;
  draft.value = { ...draft.value, [key]: value.toLowerCase() };
}

/**
 * 手输十六进制颜色：合法才写回，否则提示并保持原值。
 *
 * @param key 颜色键
 * @param event 输入事件
 */
function onHexInput(key: TerminalThemeKey, event: Event): void {
  const input = event.target as HTMLInputElement;
  const value = input.value.trim();
  if (!isValidHexColor(value)) {
    ElMessage.warning(`颜色格式不对：${value || "(空)"}（只接受 #rgb / #rrggbb / #rrggbbaa）`);
    input.value = draft.value[key];
    return;
  }
  draft.value = { ...draft.value, [key]: value.toLowerCase() };
}

/**
 * 恢复默认配色：只把草稿重置成默认值，点「保存」才写回后台。
 *
 * <p>以前这里直接调 {@code POST /reset} 落库并立即生效：一次误点就把手工调好的
 * 21 个颜色全部覆盖，而且「取消」也救不回来（库里已经是默认值了）。改成草稿语义后
 * 它和其它改动一致：取消 = 放弃，保存 = 生效。</p>
 */
function onReset(): void {
  draft.value = { ...DEFAULT_TERMINAL_THEME };
  ElMessage.info("已重置为默认配色，点「保存」后生效");
}

/**
 * 保存配色。
 */
async function onSave(): Promise<void> {
  saving.value = true;
  try {
    const theme = await saveTerminalTheme(draft.value);
    draft.value = { ...theme };
    emit("saved", { ...normalizeTerminalTheme(theme) });
    visible.value = false;
    ElMessage.success("终端配色已保存");
  } catch (e) {
    ElMessage.error(`保存失败：${(e as Error).message}`);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <ReDialog v-model="visible" title="终端配色" width="940px" top="6vh" append-to-body>
    <div class="tt-body" :class="{ 'has-import': importOpen }" :aria-busy="loading">
      <!-- 预设与搬家：存一套自己的配色、导进来、导出去 -->
      <div class="tt-tools">
        <div class="tt-current"><strong>{{ loading ? '正在读取配色…' : draftName }}</strong><span>实时预览 · 保存后应用至平台终端</span></div>
        <ReButton layout="square" icon="Upload" :type="importOpen ? 'primary' : 'default'" :disabled="loading" tip="导入配色 JSON" aria-label="导入配色 JSON" @click="importOpen = !importOpen" />
        <ReButton layout="square" icon="Download" :disabled="loading" tip="导出当前配色 JSON" aria-label="导出当前配色 JSON" @click="onExport" />
      </div>

      <!-- 导入：本页导出的 JSON、Windows Terminal 的 scheme 都能贴；iTerm2 的 plist 会被明确拒绝 -->
      <div v-if="importOpen" class="tt-import">
        <label for="terminal-theme-json">导入配色 JSON</label>
        <textarea
          id="terminal-theme-json"
          v-model="importText"
          class="tt-import-box"
          spellcheck="false"
          placeholder="粘贴配色 JSON，支持 Windows Terminal scheme。iTerm2 XML 需先转为 JSON。"
        />
        <div class="tt-import-foot">
          <span class="tt-tools-hint">只覆盖能识别的颜色键，其余保持当前值</span>
          <span class="tt-foot-spacer" />
          <ReButton size="small" @click="importOpen = false; importText = ''">取消</ReButton>
          <ReButton size="small" type="primary" :disabled="!importText.trim()" @click="onApplyImport">应用导入</ReButton>
        </div>
      </div>

      <!-- 预设：先给一个体面的起点，再逐色微调 -->
      <aside class="tt-library" aria-label="配色方案库">
        <div class="tt-section-head"><strong>方案库</strong><span>{{ TERMINAL_THEME_PRESETS.length + customPresets.length }} 套</span></div>
        <div class="tt-library-scroll">
        <div class="tt-section-label">内置方案</div>
        <button
          v-for="p in TERMINAL_THEME_PRESETS"
          :key="p.id"
          type="button"
          class="tt-preset"
          :class="{ 'is-active': activePresetId === p.id }"
          :aria-pressed="activePresetId === p.id"
          :disabled="loading"
          :title="`套用预设：${p.name}`"
          @click="applyPreset(p.theme)"
        >
          <span class="tt-preset-sample" :style="{ background: p.theme.background, color: p.theme.foreground }"><b>Aa</b><span class="tt-preset-dots">
            <i :style="{ background: p.theme.red }" />
            <i :style="{ background: p.theme.green }" />
            <i :style="{ background: p.theme.yellow }" />
            <i :style="{ background: p.theme.blue }" />
          </span></span>
          <span class="tt-preset-name">{{ p.name }}</span><span class="tt-preset-check" aria-hidden="true">{{ activePresetId === p.id ? '✓' : '' }}</span>
        </button>
        <!-- 自定义方案的套用、更新与删除使用独立控件。 -->
        <div class="tt-section-label tt-custom-label">自定义方案 <span>{{ customPresets.length }}</span></div>
        <div v-for="p in customPresets" :key="p.id" class="tt-custom-preset" :class="{ 'is-active': sameTheme(p.theme, draft) }">
        <button
          type="button"
          class="tt-preset is-custom"
          :class="{ 'is-active': sameTheme(p.theme, draft) }"
          :aria-pressed="sameTheme(p.theme, draft)"
          :disabled="loading || presetBusy"
          :title="`套用预设：${p.name}`"
          @click="applyPreset(p.theme)"
        >
          <span class="tt-preset-sample" :style="{ background: p.theme.background, color: p.theme.foreground }"><b>Aa</b></span>
          <span class="tt-preset-name">{{ p.name }}</span>
        </button>
        <div class="tt-preset-actions">
          <ReButton layout="square" icon="EditPen" :icon-size="24" :disabled="presetBusy" tip="改名并用当前配色覆盖" aria-label="更新预设" @click="onUpdatePreset(p)" />
          <ReButton layout="square" icon="Delete" :icon-size="24" type="danger" :disabled="presetBusy" :tip="`删除预设：${p.name}`" aria-label="删除预设" @click="onDeletePreset(p)" />
        </div>
        </div>
        <p v-if="!customPresets.length" class="tt-library-empty">调好一套配色后，可存为自己的方案。</p>
        </div>
        <ReButton icon="CollectionTag" :disabled="loading || presetBusy" :loading="presetBusy" @click="onSavePreset">存为预设</ReButton>
      </aside>

      <!-- 颜色样张演示字体、选区、光标与 ANSI 色，不模拟主机输出。 -->
      <div
        class="tt-preview"
        :style="{ background: draft.background, color: draft.foreground, opacity: loading ? 0.5 : 1 }"
        aria-label="配色预览"
      >
        <div class="tt-preview-caption"><span>TERMINAL / 配色预览</span><span>16 ANSI</span></div>
        <div class="tt-preview-type"><span :style="{ color: draft.green }">Aa</span> <span :style="{ color: draft.blue }">终端文字</span><span class="tt-cursor" :style="{ background: draft.cursor, color: draft.cursorAccent }">_</span></div>
        <div class="tt-preview-selection"><span :style="{ background: draft.selectionBackground, color: draft.foreground }">选中区域 · Selection</span><span>0123456789</span></div>
        <div class="tt-swatches"><span v-for="k in PREVIEW_ANSI" :key="k" :style="{ background: draft[k] }" :title="k" /></div>
      </div>

      <!-- 逐色编辑：界面色 / 标准色 / 明亮色 -->
      <section class="tt-group" aria-label="配色编辑器">
        <div class="tt-editor-head"><ReButtonGroup v-model="activeGroup" :options="groupOptions" density="compact" aria-label="颜色分组" /><span>{{ editingGroup.rows.length }} 项</span></div>
        <p class="tt-group-hint">{{ editingGroup.hint }}</p>
        <div class="tt-rows">
          <div v-for="row in editingGroup.rows" :key="row.key" class="tt-row">
            <span class="tt-row-label">
              <span class="tt-row-name">{{ row.label }}</span>
              <code class="tt-row-key">{{ row.key }}</code>
            </span>
            <el-color-picker
              :model-value="draft[row.key]"
              size="small"
              :disabled="loading"
              :aria-label="`${row.label}取色器`"
              @update:model-value="(v: string | null) => onPick(row.key, v)"
            />
            <input
              class="tt-hex"
              type="text"
              spellcheck="false"
              maxlength="9"
              :value="draft[row.key]"
              :disabled="loading"
              :aria-label="`${row.label} 十六进制值`"
              @change="onHexInput(row.key, $event)"
            />
          </div>
        </div>
      </section>
    </div>

    <template #footer>
      <div class="tt-foot">
        <ReButton icon="RefreshLeft" :disabled="saving || loading" @click="onReset">恢复默认</ReButton>
        <span class="tt-foot-note">取消可撤销本次配色调整</span>
        <span class="tt-foot-spacer" />
        <ReButton :disabled="saving" @click="visible = false">取消</ReButton>
        <ReButton type="primary" icon="Check" :loading="saving" :disabled="loading" @click="onSave">保存配色</ReButton>
      </div>
    </template>
  </ReDialog>
</template>

<style scoped>
.tt-body { display: grid; grid-template-columns: 226px minmax(0, 1fr); gap: var(--space-3) var(--space-6); color: var(--text-primary); }
.tt-library { grid-column: 1; grid-row: 1 / span 3; display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; border-right: 1px solid var(--border-subtle); padding-right: var(--space-5); }
.has-import .tt-library { grid-row: 1 / span 4; }
.tt-section-head, .tt-tools, .tt-editor-head, .tt-foot, .tt-import-foot { display: flex; align-items: center; gap: var(--space-2); }
.tt-section-head { justify-content: space-between; font-size: var(--font-size-body); }
.tt-section-head > span, .tt-editor-head > span, .tt-section-label, .tt-group-hint, .tt-foot-note { color: var(--text-tertiary); font-size: var(--font-size-small); }
.tt-library-scroll { flex: 1; min-height: 0; max-height: 470px; overflow-y: auto; }
.tt-section-label { display: flex; justify-content: space-between; margin-bottom: var(--space-2); font-size: var(--font-size-caption); }
.tt-custom-label { margin-top: var(--space-5); }
.tt-preset { display: flex; align-items: center; gap: var(--space-2); width: 100%; min-width: 0; padding: var(--space-2); margin-bottom: var(--space-1); border: 1px solid transparent; border-radius: var(--radius-md); background: transparent; color: var(--text-secondary); text-align: left; cursor: pointer; transition: background-color var(--duration-fast) var(--ease-out), border-color var(--duration-fast) var(--ease-out); }
.tt-preset:hover { background: var(--bg-hover); }
.tt-preset.is-active, .tt-custom-preset.is-active { background: var(--brand-50); border-color: var(--brand-300); color: var(--brand-600); }
.tt-preset:focus-visible, .tt-hex:focus-visible, .tt-import-box:focus-visible { outline: none; box-shadow: var(--focus-ring); border-color: var(--brand-500); }
.tt-preset:disabled { cursor: wait; opacity: .6; }
.tt-preset-sample { display: flex; align-items: center; justify-content: center; flex-shrink: 0; flex-direction: column; gap: var(--space-1); width: 46px; height: 44px; border-radius: var(--radius-sm); font: 600 18px/1 var(--font-family-mono); }
.tt-preset-dots { display: flex; gap: 2px; }
.tt-preset-dots i { width: 6px; height: 3px; }
.tt-preset-name { flex: 1; overflow: hidden; text-overflow: ellipsis; font-size: var(--font-size-small); font-weight: 600; }
.tt-preset-check { width: 12px; font-weight: 700; }
.tt-custom-preset { border: 1px solid transparent; border-radius: var(--radius-md); margin-bottom: var(--space-1); }
.tt-custom-preset .tt-preset { margin-bottom: 0; }
.tt-preset-actions { display: flex; justify-content: flex-end; gap: var(--space-1); padding: 0 var(--space-2) var(--space-2); }
.tt-library-empty { margin: 0; color: var(--text-tertiary); font-size: var(--font-size-small); line-height: 1.7; }
.tt-tools, .tt-import, .tt-preview, .tt-group { grid-column: 2; min-width: 0; }
.tt-current { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--space-1); }
.tt-current > strong { font-size: var(--font-size-title); overflow-wrap: anywhere; }
.tt-current > span { font-size: var(--font-size-caption); color: var(--text-tertiary); }
.tt-preview { display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-5); border: 1px solid var(--border-default); border-radius: var(--radius-lg); overflow: hidden; font-family: var(--font-family-mono); }
.tt-preview-caption { display: flex; justify-content: space-between; font-size: var(--font-size-caption); opacity: .72; }
.tt-preview-type { font-size: 25px; line-height: 1.35; white-space: nowrap; }
.tt-cursor { margin-left: var(--space-2); }
.tt-preview-selection { display: flex; flex-wrap: wrap; gap: var(--space-3); font-size: var(--font-size-small); }
.tt-preview-selection > span:first-child { padding: 0 var(--space-1); }
.tt-swatches { display: grid; grid-template-columns: repeat(16, minmax(0, 1fr)); gap: 3px; }
.tt-swatches > span { height: 18px; border-radius: var(--radius-sm); }
.tt-group { display: flex; flex-direction: column; gap: var(--space-3); }
.tt-editor-head { justify-content: space-between; }
.tt-group-hint { margin: 0; font-size: var(--font-size-caption); }
.tt-rows { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
.tt-row { display: flex; align-items: center; gap: var(--space-2); min-width: 0; padding: var(--space-2); background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); }
.tt-row-label { display: flex; flex: 1; flex-direction: column; gap: 2px; min-width: 0; }
.tt-row-name { font-size: var(--font-size-small); font-weight: 500; }
.tt-row-key { overflow: hidden; text-overflow: ellipsis; font: 10px/1.4 var(--font-family-mono); color: var(--text-tertiary); }
.tt-hex { box-sizing: border-box; width: 77px; min-width: 0; height: var(--control-height-sm); padding: 0 var(--space-1); color: var(--text-secondary); background: var(--bg-container); border: 1px solid var(--border-default); border-radius: var(--radius-sm); font: var(--font-size-caption)/1 var(--font-family-mono); }
.tt-import { display: flex; flex-direction: column; gap: var(--space-2); }
.tt-import > label { font-size: var(--font-size-small); font-weight: 600; }
.tt-tools-hint { color: var(--text-tertiary); font-size: var(--font-size-caption); }
.tt-import-box { box-sizing: border-box; width: 100%; min-height: 110px; padding: var(--space-2); resize: vertical; color: var(--text-primary); background: var(--bg-elevated); border: 1px solid var(--border-default); border-radius: var(--radius-md); font: var(--font-size-small)/1.6 var(--font-family-mono); }
.tt-foot-spacer { flex: 1; }
@media (max-width: 780px) {
  .tt-body { grid-template-columns: 1fr; gap: var(--space-4); }
  .tt-library, .has-import .tt-library { grid-column: 1; grid-row: auto; border-right: 0; padding-right: 0; border-bottom: 1px solid var(--border-subtle); padding-bottom: var(--space-3); }
  .tt-library-scroll { max-height: 180px; }
  .tt-tools, .tt-import, .tt-preview, .tt-group { grid-column: 1; }
  .tt-foot-note { display: none; }
}
@media (max-width: 480px) { .tt-rows { grid-template-columns: 1fr; } .tt-preview-type { font-size: 21px; } }
@media (prefers-reduced-motion: reduce) { .tt-preset { transition: none; } }
</style>
