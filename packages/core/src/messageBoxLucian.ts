/**
 * Lucian MessageBox（#436 适配）
 *
 * <!-- Lucian UX/UI Prompt #436 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#436 -->
 *
 * <p>按 #436 结构重构的确认弹窗：60px 图标磁贴 + 标题 + 正文 + 双按钮等宽行，
 * danger 型用垃圾桶动画（盖掀起→文稿落入→桶身回弹），其余型换描边图标走同一
 * 入场/退场动画。颜色全部映射到 koi 令牌（--bg-container/--text 系/--border 系/
 * --status 系/--brand 系），明暗随 html.dark 自动切换，不写死 hex。</p>
 *
 * <p>语义与 ElMessageBox 对齐：confirm 解析 true / 拒绝 false（由 msg.ts 层
 * 统一收口）；prompt 解析 { value }；alert 只渲染确认按钮。焦点陷阱（Tab 在
 * 按钮间循环）、Esc 取消、遮罩点击（closeOnClickModal）均在此实现。</p>
 */
import { createApp, defineComponent, h, nextTick, ref, type App } from "vue";

export type LucianBoxType = "success" | "warning" | "info" | "error" | "danger" | "primary";

export interface LucianBoxOptions {
  title?: string;
  message: string;
  confirmButtonText?: string;
  cancelButtonText?: string;
  type?: string;
  inputPlaceholder?: string;
  inputValue?: string;
  showInput?: boolean;
  closeOnClickModal?: boolean;
  customClass?: string;
  /** 输入校验（与 ElMessageBox.prompt 的 inputValidator 同口径）：返回 true 通过、string 为错误文案、false 用默认文案 */
  inputValidator?: (value: string) => boolean | string;
  /** 是否显示右上角关闭钮（缺省 true；alert 单按钮时同样显示，动作与取消钮一致） */
  showClose?: boolean;
}

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function iconVNode(type: LucianBoxType) {
  if (type === "error" || type === "danger") {
    return h(
      "svg",
      { viewBox: "0 0 32 32", class: "lucian-box__trash", "aria-hidden": "true" },
      [
        h("g", { class: "lucian-box__trash-doc" }, [
          h("path", { d: "M12.5 -1.5h5l3 3v8h-8z" }),
          h("path", { d: "M14.5 3.5h3.5M14.5 6h3.5", "stroke-width": 1.2 }),
        ]),
        h("g", { class: "lucian-box__trash-lid" }, [
          h("path", { d: "M5.5 9.5h21" }),
          h("path", { d: "M12.5 9V7a1.5 1.5 0 0 1 1.5-1.5h4A1.5 1.5 0 0 1 19.5 7v2" }),
        ]),
        h("g", { class: "lucian-box__trash-bd" }, [
          h("path", { d: "M8 10.5l1.3 14.6a2.4 2.4 0 0 0 2.4 2.2h8.6a2.4 2.4 0 0 0 2.4-2.2L24 10.5" }),
          h("path", { d: "M13.5 15v7.5M18.5 15v7.5" }),
        ]),
      ],
    );
  }
  if (type === "warning") {
    return h(
      "svg",
      { viewBox: "0 0 24 24", class: "lucian-box__icon-svg", "aria-hidden": "true" },
      [
        h("path", { d: "M12 3.5L21 20H3z" }),
        h("path", { d: "M12 10v4.5" }),
        h("circle", { cx: 12, cy: 17.2, r: 0.6, fill: "currentColor", stroke: "none" }),
      ],
    );
  }
  if (type === "success") {
    return h(
      "svg",
      { viewBox: "0 0 24 24", class: "lucian-box__icon-svg", "aria-hidden": "true" },
      [
        h("circle", { cx: 12, cy: 12, r: 9 }),
        h("path", { d: "m8.2 12.3 2.6 2.6 5-5.4" }),
      ],
    );
  }
  return h(
    "svg",
    { viewBox: "0 0 24 24", class: "lucian-box__icon-svg", "aria-hidden": "true" },
    [
      h("circle", { cx: 12, cy: 12, r: 9 }),
      h("path", { d: "M12 11v5" }),
      h("circle", { cx: 12, cy: 7.8, r: 0.6, fill: "currentColor", stroke: "none" }),
    ],
  );
}

function normalizeType(raw?: string): LucianBoxType {
  switch ((raw ?? "").toLowerCase()) {
    case "error": return "error";
    case "danger": return "danger";
    case "warning": return "warning";
    case "success": return "success";
    case "primary": return "primary";
    default: return "info";
  }
}

/**
 * 打开 Lucian 弹窗，返回 Promise：确认 resolve({action:"confirm", value?})、
 * 取消/关闭 reject({action:"cancel"})。由 msg.ts 统一映射为既有布尔语义。
 */
export function openLucianBox(opts: LucianBoxOptions): Promise<{ action: "confirm" | "cancel"; value?: string }> {
  return new Promise((resolve, reject) => {
    const type = normalizeType(opts.type);
    const showInput = Boolean(opts.showInput);
    const hasCancel = (opts.cancelButtonText ?? "取消") !== "";
    const inputVal = ref(opts.inputValue ?? "");
    const busy = ref(false);
    const gone = ref(false);
    const isDel = ref(false);
    const pre = ref(true);
    const liveText = ref("");

    const host = document.createElement("div");
    host.className = `lucian-box-host ${opts.customClass ?? ""}`.trim();
    document.body.appendChild(host);

    let app: App | null = null;
    let timers: ReturnType<typeof setTimeout>[] = [];
    let disposed = false;

    const later = (fn: () => void, ms: number) => {
      // 注意：finish 里先置 disposed=true 再排退场定时器，回调不能再判 disposed，
      // 否则退场清理永远不执行、弹窗 DOM 残留拦截后续点击（2026-12-15 验收实证）。
      timers.push(setTimeout(fn, ms));
    };

    const cleanup = () => {
      timers.forEach(clearTimeout);
      timers = [];
      document.removeEventListener("keydown", onKeydown, true);
      if (app) {
        try { app.unmount(); } catch { /* ignore */ }
        app = null;
      }
      host.remove();
    };

    const finish = (action: "confirm" | "cancel") => {
      if (disposed) return;
      disposed = true;
      const value = showInput ? inputVal.value : undefined;
      gone.value = true;
      later(
        () => {
          cleanup();
          if (action === "confirm") resolve({ action, value });
          else reject({ action });
        },
        reducedMotion() ? 60 : 320,
      );
    };

    const inputInvalid = ref(false);
    const inputErrorText = ref("");

    const validateInput = (): boolean => {
      if (!showInput || !opts.inputValidator) return true;
      const result = opts.inputValidator(inputVal.value);
      if (result === true) {
        inputInvalid.value = false;
        inputErrorText.value = "";
        return true;
      }
      inputInvalid.value = true;
      inputErrorText.value = typeof result === "string" && result ? result : "输入内容不符合要求";
      liveText.value = inputErrorText.value;
      return false;
    };

    const onConfirm = () => {
      if (busy.value) return;
      // prompt 校验：不过则抖动拦截，不关弹窗（与 ElMessageBox.prompt 行为对齐）
      if (showInput && !validateInput()) {
        const inp = host.querySelector<HTMLInputElement>(".lucian-box__input");
        inp?.classList.remove("is-bad");
        void inp?.offsetWidth;
        inp?.classList.add("is-bad");
        inp?.focus();
        return;
      }
      busy.value = true;
      if (type === "error" || type === "danger") {
        isDel.value = true;
        liveText.value = "已删除";
        later(() => finish("confirm"), reducedMotion() ? 200 : 1350);
      } else {
        finish("confirm");
      }
    };

    const onCancel = () => {
      if (busy.value) return;
      busy.value = true;
      finish("cancel");
    };

    const onKeydown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy.value) {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
        return;
      }
      if (e.key === "Tab") {
        const rootEl = host.querySelector(".lucian-box__dialog");
        if (!rootEl) return;
        const focusable = Array.from(
          rootEl.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])"),
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
      if (e.key === "Enter" && showInput) {
        e.preventDefault();
        onConfirm();
      }
    };

    const Dialog = defineComponent({
      name: "LucianMessageBox",
      setup() {
        const dialogRef = ref<HTMLElement | null>(null);
        const inputRef = ref<HTMLInputElement | null>(null);

        nextTick(() => {
          requestAnimationFrame(() => {
            pre.value = false;
          });
          document.addEventListener("keydown", onKeydown, true);
          // 初始焦点：prompt 进输入框，其余进取消钮（#436 的安全默认）
          setTimeout(() => {
            if (showInput) inputRef.value?.focus();
            else {
              const cancelBtn = host.querySelector<HTMLElement>(".lucian-box__btn--cancel");
              (cancelBtn ?? host.querySelector<HTMLElement>(".lucian-box__btn--confirm"))?.focus();
            }
          }, 50);
        });

        return () => {
          const cls = [
            "lucian-box__dialog",
            pre.value ? "is-pre" : "",
            gone.value ? "is-gone" : "",
            isDel.value ? "is-del" : "",
          ]
            .filter(Boolean)
            .join(" ");
          const iconCls = `lucian-box__ic lucian-box__ic--${type}`;

          const buttons = [];
          if (hasCancel) {
            buttons.push(
              h(
                "button",
                {
                  type: "button",
                  class: "lucian-box__btn lucian-box__btn--cancel",
                  disabled: busy.value,
                  onClick: onCancel,
                },
                opts.cancelButtonText ?? "取消",
              ),
            );
          }
          buttons.push(
            h(
              "button",
              {
                type: "button",
                class: "lucian-box__btn lucian-box__btn--confirm",
                disabled: busy.value,
                onClick: onConfirm,
              },
              opts.confirmButtonText ?? "确定",
            ),
          );

          return h("div", { class: "lucian-box-mask", onClick: (e: MouseEvent) => { if (e.target === e.currentTarget && opts.closeOnClickModal !== false) onCancel(); } }, [
            h(
              "div",
              {
                ref: dialogRef,
                class: cls,
                role: "alertdialog",
                "aria-modal": "true",
                "aria-labelledby": "lucian-box-title",
                "aria-describedby": "lucian-box-msg",
                tabindex: -1,
              },
              [
                opts.showClose !== false
                  ? h(
                      "button",
                      {
                        type: "button",
                        class: "lucian-box__close",
                        "aria-label": "关闭",
                        title: "关闭",
                        disabled: busy.value,
                        onClick: onCancel,
                      },
                      "×",
                    )
                  : null,
                h("div", { class: iconCls, "aria-hidden": "true" }, [iconVNode(type)]),
                h("h3", { id: "lucian-box-title", class: "lucian-box__title" }, opts.title ?? "温馨提示"),
                h("p", { id: "lucian-box-msg", class: "lucian-box__msg" }, opts.message),
                showInput
                  ? h("div", { class: "lucian-box__input-wrap" }, [
                      h("input", {
                        ref: inputRef,
                        class: ["lucian-box__input", inputInvalid.value ? "is-invalid" : ""].filter(Boolean).join(" "),
                        type: "text",
                        value: inputVal.value,
                        placeholder: opts.inputPlaceholder ?? "请输入",
                        "aria-invalid": inputInvalid.value || undefined,
                        onInput: (e: Event) => {
                          inputVal.value = (e.target as HTMLInputElement).value;
                          if (inputInvalid.value) {
                            inputInvalid.value = false;
                            inputErrorText.value = "";
                          }
                        },
                      }),
                      inputInvalid.value
                        ? h("p", { class: "lucian-box__input-error", role: "alert" }, inputErrorText.value)
                        : null,
                    ])
                  : null,
                h("div", { class: "lucian-box__btns" }, buttons as never),
                h("span", { class: "lucian-box__live", role: "status", "aria-live": "polite" }, liveText.value),
              ],
            ),
          ]);
        };
      },
    });

    app = createApp(Dialog);
    app.mount(host);
  });
}

/** 关闭当前 Lucian 弹窗（无实例时无操作；与 ElMessageBox.close 同口径） */
export function closeLucianBox(): void {
  document.querySelectorAll(".lucian-box-host .lucian-box-mask").forEach((el) => {
    (el as HTMLElement).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
}
