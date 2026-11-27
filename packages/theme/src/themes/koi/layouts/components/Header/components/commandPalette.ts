import { ref } from "vue";

/** 布局常驻面板与各入口共享开关，隐藏 Header 不影响快捷键。 */
export const commandPaletteOpen = ref(false);
/** 顶部输入框与搜索面板共用查询词，输入后立即在面板内检索。 */
export const commandPaletteKeyword = ref("");
