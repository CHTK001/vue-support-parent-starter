import { createKoiWindowShellStack } from "../../../shared/koiWindowShell";

export * from "../../../shared/koiWindowShell";

/**
 * 弹窗（ReDialog）的窗口壳：收起至左下角浮标、全屏切换。
 *
 * <p>实现只有一份，见 {@code shared/koiWindowShell}；这里只绑定一条独立的
 * 浮标堆叠栈，保证弹窗与抽屉的浮标互不改变对方的排列顺序。</p>
 */
export const useKoiWindowShell = createKoiWindowShellStack();
