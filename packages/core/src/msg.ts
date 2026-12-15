/**
 * 消息提示（core）
 *
 * 提供两套 API：
 *  1) 对象风格（推荐）：import { message } from "@repo/core"; message.success("...")
 *  2) 函数风格（兼容）：import { msgSuccess, msgError } from "@repo/core"; msgSuccess("...")
 *
 * 依赖 element-plus 的 ElMessage / ElNotification / ElMessageBox。
 * 构建期由 unplugin-element-plus 转换为按需子路径导入。
 */
import { ElNotification, ElMessageBox, ElMessage } from "element-plus";
import { openLucianBox, closeLucianBox } from "./messageBoxLucian";
import "./lucian-box.css";

type MessageType = "primary" | "info" | "success" | "error" | "warning";

/** 通用提示类型通知，默认 info */
export function notice(message: any, title = "提示", duration = 2000, type: MessageType = "info", parseHtml = false) {
  ElNotification.closeAll();
  ElNotification({ message, title, type, duration, showClose: true, dangerouslyUseHTMLString: parseHtml });
}

/** 成功通知 */
export function noticeSuccess(message: any, title = "提示", duration = 2000) {
  notice(message, title, duration, "success");
}

/** 错误通知 */
export function noticeError(message: any, title = "提示", duration = 2000) {
  notice(message, title, duration, "error");
}

/** 警告通知 */
export function noticeWarning(message: any, title = "提示", duration = 2000) {
  notice(message, title, duration, "warning");
}

/** 信息通知 */
export function noticeInfo(message: any, title = "提示", duration = 2000) {
  notice(message, title, duration, "info");
}

/** 全局守卫：拦截器显示 5xx/network toast 后，抑制紧随的下一次 msg 调用，避免重复弹窗 */
let _suppressNextMsg = false;
/** 设置/清除全局守卫 */
export function setSuppressNextMsg(v: boolean) {
  _suppressNextMsg = v;
}

/** 提示信息，默认 info */
export function msg(message: any, plain = true, duration = 2000, type: MessageType = "info", parseHtml = false) {
  if (_suppressNextMsg) {
    _suppressNextMsg = false;
    return;
  }
  ElMessage.closeAll();
  ElMessage({ message, plain, duration, type, showClose: true, dangerouslyUseHTMLString: parseHtml });
}

/** 主色提示 */
export function msgPrimary(message: any, plain = true, duration = 2000) {
  msg(message, plain, duration, "primary");
}

/** 成功提示 */
export function msgSuccess(message: any, plain = true, duration = 2000) {
  msg(message, plain, duration, "success");
}

/** 错误提示 */
export function msgError(message: any, plain = true, duration = 2000) {
  msg(message, plain, duration, "error");
}

/** 警告提示 */
export function msgWarning(message: any, plain = true, duration = 2000) {
  msg(message, plain, duration, "warning");
}

/** 信息提示 */
export function msgInfo(message: any, plain = true, duration = 2000) {
  msg(message, plain, duration, "info");
}

/** MessageBox 布局：el（默认，ElMessageBox）/ lucian（#436 适配） */
export type MessageBoxLayout = "el" | "lucian";

let _messageBoxLayout: MessageBoxLayout = "el";

/** 全局设置 MessageBox 布局（后续所有 confirm/prompt/alert 生效）；默认 el 不破存量 */
export function setMessageBoxLayout(layout: MessageBoxLayout): void {
  _messageBoxLayout = layout === "lucian" ? "lucian" : "el";
}

/** 读取当前 MessageBox 布局 */
export function getMessageBoxLayout(): MessageBoxLayout {
  return _messageBoxLayout;
}

/** 解析本次调用的布局：options.layout 优先，缺省用全局配置 */
function resolveBoxLayout(options?: Record<string, unknown>): MessageBoxLayout {
  const raw = options?.layout;
  if (raw === "lucian" || raw === "el") return raw;
  return _messageBoxLayout;
}

/** 文案转纯文本：插值用户数据时防注入（与 ElMessageBox 原生一致） */
function toPlainText(value: unknown): string {
  return value == null ? "" : String(value);
}

/**
 * 确认框，默认 warning。
 * 文案默认按纯文本渲染（与 ElMessageBox 原生一致），需要 HTML 时经 options 显式开启，
 * 避免把插值了用户数据（文件名、账号名等）的确认文案变成注入面。
 * 第 6 参 options 透传 ElMessageBox 配置（confirmButtonClass、closeOnClickModal、customClass 等），
 * 并支持 layout:"lucian" 单次覆盖全局布局（见 setMessageBoxLayout）。
 */
export function msgBox(
  message: any = "您确定进行关闭么？",
  title: string = "温馨提示：",
  confirmButtonText: string = "确定",
  cancelButtonText: string = "取消",
  type: string = "warning",
  options?: Record<string, unknown>
): Promise<boolean> {
  const layout = resolveBoxLayout(options);
  if (layout === "lucian") {
    return openLucianBox({
      title: toPlainText(title),
      message: toPlainText(message),
      confirmButtonText,
      cancelButtonText,
      type,
      closeOnClickModal: options?.closeOnClickModal as boolean | undefined,
      customClass: options?.customClass as string | undefined,
    })
      .then((r) => r.action === "confirm")
      .catch(() => false)
      .then((ok) => {
        // 保持既有 Promise 口径：确认 resolve(true)、取消 reject(false)
        if (ok) return true;
        throw false;
      });
  }
  return new Promise((resolve, reject) => {
    const { layout: _layout, ...rest } = options ?? {};
    ElMessageBox.confirm(message as any, title as any, {
      confirmButtonText,
      cancelButtonText,
      type,
      draggable: true,
      dangerouslyUseHTMLString: false,
      ...rest,
    } as any)
      .then(() => resolve(true))
      .catch(() => reject(false));
  });
}

/** Prompt 类型的消息框 */
export function msgBoxPrompt(
  message: any = "请输入需要修改的数据？",
  title: string = "温馨提示：",
  confirmButtonText: string = "确定",
  cancelButtonText: string = "取消",
  type: string = "info",
  options?: Record<string, unknown>
): Promise<any> {
  const layout = resolveBoxLayout(options);
  if (layout === "lucian") {
    return openLucianBox({
      title: toPlainText(title),
      message: toPlainText(message),
      confirmButtonText,
      cancelButtonText,
      type,
      showInput: true,
      inputPlaceholder: (options?.inputPlaceholder as string) ?? undefined,
      inputValue: (options?.inputValue as string) ?? undefined,
      inputValidator: options?.inputValidator as ((value: string) => boolean | string) | undefined,
      showClose: options?.showClose as boolean | undefined,
      closeOnClickModal: options?.closeOnClickModal as boolean | undefined,
      customClass: options?.customClass as string | undefined,
    })
      .then((r) => ({ action: "confirm", value: r.value ?? "" }))
      .catch(() => {
        throw false;
      });
  }
  return new Promise((resolve, reject) => {
    const { layout: _layout, ...rest } = options ?? {};
    ElMessageBox.prompt(message as any, title as any, {
      confirmButtonText,
      cancelButtonText,
      type,
      draggable: true,
      ...rest,
    } as any)
      .then((res) => resolve(res as any))
      .catch(() => reject(false));
  });
}

/** Alert 类型的消息框（第 5 参 options 支持 layout 单次覆盖） */
export function msgBoxAlert(
  message: any = "请输入需要修改的数据？",
  title: string = "温馨提示：",
  confirmButtonText: string = "确定",
  type: string = "info",
  options?: Record<string, unknown>
): Promise<boolean> {
  const layout = resolveBoxLayout(options);
  if (layout === "lucian") {
    return openLucianBox({
      title: toPlainText(title),
      message: toPlainText(message),
      confirmButtonText,
      cancelButtonText: "",
      type,
      closeOnClickModal: options?.closeOnClickModal as boolean | undefined,
      customClass: options?.customClass as string | undefined,
    })
      .then((r) => r.action === "confirm")
      .catch(() => false)
      .then((ok) => {
        if (ok) return true;
        throw false;
      });
  }
  return new Promise((resolve, reject) => {
    const { layout: _layout, ...rest } = options ?? {};
    ElMessageBox.alert(message as any, title as any, {
      confirmButtonText,
      type,
      draggable: true,
      ...rest,
    } as any)
      .then(() => resolve(true))
      .catch(() => reject(false));
  });
}

/* ============================================================
 * 确认弹窗布尔语义（B1 收口的统一入口，见 规则.md / 验收报告 B1）
 * ============================================================ */

/**
 * 等待一次确认，拿到布尔结果。
 *
 * <p><b>为什么需要它</b>：{@link msgBox}（即 {@code message.confirm}）在用户点
 * 「取消」时走的是 {@code .catch(() => reject(false))} —— 也就是<b>抛异常</b>而不是
 * 返回 {@code false}。这带来两个真实后果：</p>
 *
 * <ol>
 *   <li>写成 {@code await message.confirm(...)} 且外面没有 try/catch 时，「取消」
 *       会产生一个<b>未捕获的 Promise rejection</b>。删除类操作里它是每次取消都往
 *       控制台刷一条红字；一旦全局挂了 {@code unhandledrejection} 上报，用户刚点
 *       「取消」就收到一个「系统繁忙」提示 —— 明明是他自己取消的。</li>
 *   <li>更隐蔽的写法 {@code if (await message.confirm(...))}：取消时直接抛穿，
 *       后面的语句不执行，看起来「恰好是对的」，于是没人发现这个函数其实靠抛异常
 *       来表达「不」，下一个改它的人很容易把 catch 补成「吞掉所有异常」，把真正的
 *       删除失败也一起吞掉。</li>
 * </ol>
 *
 * <p>本函数把语义摆正：<b>确认返回 true，取消返回 false，永不抛出</b>。
 * 确认框本身的失败（弹不出来等）也算 false —— 拿不到用户的明确同意就不该继续
 * 执行破坏性操作。</p>
 *
 * @param confirmFn 确认框函数，签名需与 `message.confirm` / `ElMessageBox.confirm` 兼容
 * @param args      透传给确认框的参数
 * @returns 用户确认返回 true；取消、关闭、或确认框自身抛错一律返回 false
 */
export async function confirmThen<T extends unknown[]>(
  confirmFn: (...args: T) => Promise<unknown>,
  ...args: T
): Promise<boolean> {
  try {
    await confirmFn(...args);
    return true;
  } catch {
    return false;
  }
}

/* ============================================================
 * 对象风格 API（推荐）
 * import { message } from "@repo/core";
 * message.success("xxx");
 * ============================================================ */

/** ElMessage 对象风格 */
const messageEl = {
  primary: (m: any, opts?: { plain?: boolean; duration?: number; parseHtml?: boolean }) =>
    msg(m, opts?.plain ?? true, opts?.duration ?? 2000, "primary", opts?.parseHtml ?? false),
  success: (m: any, opts?: { plain?: boolean; duration?: number; parseHtml?: boolean }) =>
    msg(m, opts?.plain ?? true, opts?.duration ?? 2000, "success", opts?.parseHtml ?? false),
  error: (m: any, opts?: { plain?: boolean; duration?: number; parseHtml?: boolean }) =>
    msg(m, opts?.plain ?? true, opts?.duration ?? 2000, "error", opts?.parseHtml ?? false),
  warning: (m: any, opts?: { plain?: boolean; duration?: number; parseHtml?: boolean }) =>
    msg(m, opts?.plain ?? true, opts?.duration ?? 2000, "warning", opts?.parseHtml ?? false),
  info: (m: any, opts?: { plain?: boolean; duration?: number; parseHtml?: boolean }) =>
    msg(m, opts?.plain ?? true, opts?.duration ?? 2000, "info", opts?.parseHtml ?? false),
  /** 关闭所有 */
  closeAll: () => ElMessage.closeAll(),
};

/** ElNotification 对象风格 */
const notification = {
  primary: (m: any, opts?: { title?: string; duration?: number; parseHtml?: boolean }) =>
    notice(m, opts?.title ?? "提示", opts?.duration ?? 2000, "primary", opts?.parseHtml ?? false),
  success: (m: any, opts?: { title?: string; duration?: number; parseHtml?: boolean }) =>
    notice(m, opts?.title ?? "提示", opts?.duration ?? 2000, "success", opts?.parseHtml ?? false),
  error: (m: any, opts?: { title?: string; duration?: number; parseHtml?: boolean }) =>
    notice(m, opts?.title ?? "提示", opts?.duration ?? 2000, "error", opts?.parseHtml ?? false),
  warning: (m: any, opts?: { title?: string; duration?: number; parseHtml?: boolean }) =>
    notice(m, opts?.title ?? "提示", opts?.duration ?? 2000, "warning", opts?.parseHtml ?? false),
  info: (m: any, opts?: { title?: string; duration?: number; parseHtml?: boolean }) =>
    notice(m, opts?.title ?? "提示", opts?.duration ?? 2000, "info", opts?.parseHtml ?? false),
  /** 关闭所有 */
  closeAll: () => ElNotification.closeAll(),
};

/** ElMessageBox 对象风格 */
export const messageBox = {
  confirm: msgBox,
  prompt: msgBoxPrompt,
  alert: msgBoxAlert,
  close: () => {
    ElMessageBox.close();
    closeLucianBox();
  },
};

/** 对象风格 message（ElMessage + ElMessageBox + ElNotification） */
export const message = {
  ...messageEl,
  confirm: messageBox.confirm,
  prompt: messageBox.prompt,
  alert: messageBox.alert,
  notify: notification,
  notifySuccess: notification.success,
  notifyError: notification.error,
  notifyWarning: notification.warning,
  notifyInfo: notification.info,
};