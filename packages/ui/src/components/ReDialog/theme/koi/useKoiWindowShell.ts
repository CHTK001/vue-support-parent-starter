import { sharedKoiWindowShellStack } from "../../../shared/koiWindowShell";

export * from "../../../shared/koiWindowShell";

/**
 * 弹窗（ReDialog）的窗口壳：收起至左下角浮标、最大化、全屏切换。
 *
 * <p>实现只有一份，见 {@code shared/koiWindowShell}。浮标栈与抽屉共用同一条
 * （{@code sharedKoiWindowShellStack}）：两者各建一条时都从 bottom:16px 起算，
 * 同时最小化会完全重叠，被压住的窗口无法从浮标恢复。</p>
 */
export const useKoiWindowShell = sharedKoiWindowShellStack();