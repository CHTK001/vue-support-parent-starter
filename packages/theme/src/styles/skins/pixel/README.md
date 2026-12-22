# Pixel skin (`pixel`)

Independent Minecraft-inspired block skin, mutually exclusive with `spring-festival`.

## Assets

- `index.scss`: Pixel-only font, geometry, hard-edge shadows and block terrain rules.
- `assets/fusion-pixel.ttf`: locally bundled Fusion Pixel Font from `@fontpkg/fusion-pixel@20220405.0.0`.
- `assets/OFL-fusion-pixel.txt`: complete upstream SIL Open Font License 1.1 text and attribution.

The font and visual rules are scoped to `html.skin-pixel`. Pixel does not mount `SeasonDeco`, show Spring Festival couplets/lanterns/fireworks, or use the seasonal decoration-density setting. Colors are represented by `--pixel-*` semantic tokens in `packages/theme/src/styles/tokens.css` with light and dark values.

Theme registration lives in `packages/theme/src/useTheme.ts`; the koi stylesheet only forwards `pixel/index.scss`. Keep the default skin and the independent Spring Festival style unchanged when evolving Pixel.
