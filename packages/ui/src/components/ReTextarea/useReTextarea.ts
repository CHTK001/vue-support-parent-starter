import { computed, onBeforeUnmount, ref, watch, type Ref } from "vue";
import { userLocalStorage } from "../shared/userScopedStorage";

/** 变量（@ 提及）条目：name 即插入到正文里的变量名 */
export interface ReTextareaVariable {
  /** 变量名（插入 `{{name}}`），也是列表里显示的主文本 */
  name: string;
  /** 说明（列表右侧灰色小字，可空） */
  description?: string;
  /** 自定义插入文本；给了就原样插入，不再套 insertFormat */
  insert?: string;
}

/** 提及弹层状态 */
export interface MentionState {
  open: boolean;
  /** 触发位置在正文里的下标（`@` 的位置） */
  anchor: number;
  /** 过滤后的候选（原始下标） */
  items: number[];
  active: number;
  /** 弹层左上角（相对根容器） */
  left: number;
  top: number;
}

const POPUP_GAP = 6;

/**
 * 提及（@变量）逻辑：检测光标前的 `@查询串`，过滤变量、键盘上下选择、回车插入。
 *
 * <p>插入口径与模板编辑器一致：默认插 `{{变量名}}`（`insertFormat` 可改）。</p>
 */
export function useMentions(options: {
  value: Ref<string>;
  variables: () => ReTextareaVariable[];
  insertFormat: () => string;
  onPick?: (variable: ReTextareaVariable) => void;
}) {
  const state = ref<MentionState>({ open: false, anchor: -1, items: [], active: 0, left: 0, top: 0 });
  const dismissedAt = ref(-1);
  let textarea: HTMLTextAreaElement | null = null;
  let mirror: HTMLElement | null = null;

  /** 绑定输入元素与用于测量光标位置的镜像层 */
  function bind(el: HTMLTextAreaElement | null, mirrorEl: HTMLElement | null): void {
    textarea = el;
    mirror = mirrorEl;
  }

  const candidates = computed(() => options.variables());

  function match(textBeforeCaret: string): { anchor: number; query: string } | null {
    const matched = /(^|\s)@([^\s@]{0,24})$/.exec(textBeforeCaret);
    if (!matched) {
      return null;
    }
    const query = matched[2] ?? "";
    return { anchor: textBeforeCaret.length - query.length - 1, query };
  }

  /** 光标位置（相对根容器的像素），用于弹层定位 */
  function caretPosition(anchor: number): { left: number; top: number } {
    if (!textarea) {
      return { left: 0, top: 0 };
    }
    const root = textarea.closest(".re-textarea") as HTMLElement | null;
    if (!root) {
      return { left: 0, top: 0 };
    }
    const rootRect = root.getBoundingClientRect();
    const taRect = textarea.getBoundingClientRect();
    let offsetLeft = 0;
    let offsetTop = 0;
    if (mirror) {
      mirror.textContent = textarea.value.slice(0, anchor) + "@";
      const marker = mirror.lastChild as HTMLElement | null;
      if (marker) {
        offsetLeft = marker.offsetLeft;
        offsetTop = marker.offsetTop;
      }
    }
    const left = Math.max(0, taRect.left - rootRect.left + offsetLeft - (mirror ? mirror.offsetLeft : 0));
    const top = taRect.top - rootRect.top + offsetTop - textarea.scrollTop + 22 + POPUP_GAP;
    return { left, top: Math.max(0, top) };
  }

  /** 输入 / 光标移动后重新检测，返回是否打开 */
  function detect(): boolean {
    if (!textarea || options.variables().length === 0) {
      close();
      return false;
    }
    const caret = textarea.selectionStart ?? textarea.value.length;
    const hit = match(textarea.value.slice(0, caret));
    if (!hit) {
      dismissedAt.value = -1;
      close();
      return false;
    }
    if (hit.anchor === dismissedAt.value) {
      close();
      return false;
    }
    const query = hit.query.toLowerCase();
    const items = candidates.value
      .map((item, index) => ({ item, index }))
      .filter((entry) => !query || entry.item.name.toLowerCase().includes(query))
      .map((entry) => entry.index);
    if (items.length === 0) {
      close();
      return false;
    }
    const position = caretPosition(hit.anchor);
    state.value = {
      open: true,
      anchor: hit.anchor,
      items,
      active: Math.min(state.value.anchor === hit.anchor ? state.value.active : 0, items.length - 1),
      left: position.left,
      top: position.top
    };
    return true;
  }

  function close(): void {
    if (state.value.open) {
      state.value = { ...state.value, open: false };
    }
  }

  function dismiss(): void {
    dismissedAt.value = state.value.anchor;
    close();
  }

  function move(step: number): void {
    const total = state.value.items.length;
    if (total === 0) {
      return;
    }
    state.value = { ...state.value, active: (state.value.active + step + total) % total };
  }

  /** 选中第 index 个候选并插入 */
  function pick(index: number): void {
    const variable = candidates.value[index];
    if (!variable || !textarea) {
      return;
    }
    const format = options.insertFormat() || "{{%s}}";
    const token = variable.insert ?? format.replace("%s", variable.name);
    const anchor = state.value.anchor < 0 ? textarea.selectionStart ?? 0 : state.value.anchor;
    const caret = textarea.selectionStart ?? anchor;
    const before = textarea.value.slice(0, anchor);
    const after = textarea.value.slice(caret);
    const next = `${before}${token} ${after}`;
    const position = (before + token + " ").length;
    options.value.value = next;
    close();
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(position, position);
    });
    options.onPick?.(variable);
  }

  /** 在光标处插入 `@` 并打开弹层（按钮 / 快捷键） */
  function openAtCaret(): void {
    if (!textarea) {
      return;
    }
    const start = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? start;
    const before = textarea.value.slice(0, start);
    const needSpace = before.length > 0 && !/\s$/.test(before);
    const insert = `${needSpace ? " " : ""}@`;
    options.value.value = `${before}${insert}${textarea.value.slice(end)}`;
    dismissedAt.value = -1;
    requestAnimationFrame(() => {
      textarea?.focus();
      const caret = start + insert.length;
      textarea?.setSelectionRange(caret, caret);
      detect();
    });
  }

  /** 键盘：弹层打开时拦截上下 / 回车 / Esc；Ctrl+Enter 交给调用方 */
  function onKeydown(event: KeyboardEvent): { submit: boolean } {
    if (state.value.open) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        move(event.key === "ArrowDown" ? 1 : -1);
        return { submit: false };
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(state.value.items[state.value.active]);
        return { submit: false };
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        dismiss();
        return { submit: false };
      }
    }
    return { submit: (event.ctrlKey || event.metaKey) && event.key === "Enter" };
  }

  const highlightHtml = computed(() => {
    const names = candidates.value.map((item) => item.name).filter(Boolean);
    if (names.length === 0) {
      return escapeHtml(options.value.value);
    }
    const escaped = names.map(escapeRegExp).join("|");
    // 命中两种写法：模板变量 `{{name}}`（插入令牌）与手写提及 `@name`
    const pattern = new RegExp(`\\{\\{\\s*(?:${escaped})\\s*\\}\\}|@(?:${escaped})`, "g");
    const text = options.value.value;
    let html = "";
    let last = 0;
    let matched: RegExpExecArray | null;
    while ((matched = pattern.exec(text)) !== null) {
      html += escapeHtml(text.slice(last, matched.index));
      html += `<span class="re-textarea__mention">${escapeHtml(matched[0])}</span>`;
      last = matched.index + matched[0].length;
    }
    return html + escapeHtml(text.slice(last)) + "\u200b";
  });

  onBeforeUnmount(() => {
    textarea = null;
    mirror = null;
  });

  return { state, detect, close, dismiss, move, pick, openAtCaret, onKeydown, highlightHtml, bind };
}

/**
 * 草稿实时落盘：按 `draftId` 写 localStorage，防止刷新/跳走丢失。
 *
 * <p>业务保存成功后调用返回的 `clearDraft()` 主动清除；不要在组件里自动清，
 * 否则「校验失败/保存失败」时用户输入会丢。</p>
 */
export function useDraft(options: {
  id: () => string | undefined | null;
  value: Ref<string>;
  delay: () => number;
  restore: () => boolean;
}) {
  const restored = ref(false);
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** 业务主动清过草稿：卸载时不要再把当前内容写回去 */
  let cleared = false;

  function key(): string | null {
    const id = options.id();
    return id ? `re-textarea:draft:${id}` : null;
  }

  function save(): void {
    const storageKey = key();
    if (!storageKey) {
      return;
    }
    try {
      if (options.value.value) {
        userLocalStorage.setItem(storageKey, options.value.value);
      } else {
        userLocalStorage.removeItem(storageKey);
      }
    } catch {
      // 隐私模式 / 配额满：静默跳过，不影响输入
    }
  }

  function scheduleSave(): void {
    if (!key() || cleared) {
      return;
    }
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(save, Math.max(0, options.delay()));
  }

  function restoreDraft(): void {
    const storageKey = key();
    if (!storageKey || !options.restore()) {
      return;
    }
    try {
      const saved = userLocalStorage.getItem(storageKey);
      // 有草稿即回填（包括正在编辑已有模板的场景：本地未保存的修改比库里内容新）
      if (saved) {
        options.value.value = saved;
        restored.value = true;
      }
    } catch {
      // 读取失败按无草稿处理
    }
  }

  function clearDraft(): void {
    const storageKey = key();
    cleared = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!storageKey) {
      return;
    }
    try {
      userLocalStorage.removeItem(storageKey);
    } catch {
      // 忽略
    }
  }

  function hasDraft(): boolean {
    const storageKey = key();
    if (!storageKey) {
      return false;
    }
    try {
      return !!userLocalStorage.getItem(storageKey);
    } catch {
      return false;
    }
  }

  watch(options.value, scheduleSave);
  watch(
    () => options.id(),
    () => {
      restored.value = false;
      cleared = false;
      restoreDraft();
    }
  );

  onBeforeUnmount(() => {
    if (timer) {
      clearTimeout(timer);
      if (!cleared) {
        save();
      }
    }
  });

  return { restoreDraft, clearDraft, hasDraft, restored };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch] ?? ch));
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
