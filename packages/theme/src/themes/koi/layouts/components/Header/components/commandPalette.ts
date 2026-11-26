import { ref } from "vue";

/** 布局常驻面板与各入口共享开关，隐藏 Header 不影响快捷键。 */
export const commandPaletteOpen = ref(false);
