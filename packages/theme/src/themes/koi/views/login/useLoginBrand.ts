import { computed, toRef } from "vue";
import { getConfig } from "@repo/config";
import { resolveAssetUrl } from "@repo/assets";
import fallbackLogo from "@repo/assets/images/logo/guada-logo.png";
import { translateConfigText } from "@repo/languages";

/** 登录展示信息统一从系统配置读取，各种外观不自行拼装认证配置。 */
export function useLoginBrand() {
  const config = toRef(getConfig(), "login");
  const logo = computed(() => {
    const value = config.value.logoUrl;
    return typeof value === "string" && value.trim() && !value.includes("null") ? resolveAssetUrl(value) : fallbackLogo;
  });
  const title = computed(() => translateConfigText(config.value.title));
  const welcome = computed(() => translateConfigText(config.value.welcome));
  const description = computed(() => translateConfigText(config.value.description));
  const image = computed(() => config.value.imageUrl ? resolveAssetUrl(config.value.imageUrl) : "");
  const features = computed(() => {
    let raw: unknown = config.value.featureTags;
    if (typeof raw === "string") {
      try { raw = JSON.parse(raw); } catch { return []; }
    }
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((tag: unknown) => {
      if (typeof tag === "string") return [{ icon: "DataAnalysis", text: translateConfigText(tag) }];
      if (!tag || typeof tag !== "object" || !("text" in tag) || typeof tag.text !== "string") return [];
      return [{ icon: "icon" in tag && typeof tag.icon === "string" ? tag.icon : "DataAnalysis", text: translateConfigText(tag.text) }];
    });
  });
  return { config, logo, title, welcome, description, image, features };
}
