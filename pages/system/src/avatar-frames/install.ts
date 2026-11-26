/** System-owned artwork, contributed through the same install channel as home widgets. */
import { defineAvatarFrameContribution } from "@repo/theme/koi/components/avatarFrameRegistry";
import { systemAvatarFrames } from "./catalog";

export const installSystemAvatarFrames = defineAvatarFrameContribution(systemAvatarFrames);
export default installSystemAvatarFrames;
