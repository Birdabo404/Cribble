# Brand marks — provenance & licensing

Colour marks for the tools and browsers named on `/welcome`, rendered by
`src/components/brand/BrandIcon.tsx` (registry: `brandMarks.ts` beside it).
Self-hosted and pinned; nothing is fetched at runtime.

- Every `.svg` here must pass `src/lib/svgAssetValidator.ts`, enforced by
  `src/lib/svgAssetValidator.test.ts`. Update an asset ⇒ update its hash here.
- The licences below cover the drawings. The marks remain trademarks of their
  owners and are used only to name the product they belong to.

## From gilbarbara/logos (CC0 1.0)

Repository: https://github.com/gilbarbara/logos, commit
`d6960edc1b7309d392c76e40d3a320df7f9ff85c`, folder `logos/`.

| File | Upstream file | SHA-256 |
|---|---|---|
| `arc.svg` | `arc.svg` | `867d228edcf1e2d63076e9c2efb8b25ef04d3de64dcb68878e99277562755057` |
| `brave.svg` | `brave.svg` | `a2169bfffd1f5fadcfb0ec708cf21d08227f9cb5890c3bcd5d3832d417802efc` |
| `chrome.svg` | `chrome.svg` | `8796690095bdf6bc3e7ceb19197710b2012ea3dce1032343758d18e6ca03a540` |
| `claude.svg` | `claude-icon.svg` | `9821277268934ad3e1565cc651adb849ffc51b6cd88b3dbdac7097652bef5677` |
| `deepseek.svg` | `deepseek-icon.svg` | `92e9f6f67a934b7b872b147fd9a0de098a4c2eef71aee1684c17626002033373` |
| `edge.svg` | `microsoft-edge.svg` | `6b582b9889234f5691c45fc48ba70811eb92401cada80edd778bc42975d8e3f7` |
| `firefox.svg` | `firefox.svg` | `43cb695820054741530cac4d227fdb2bf73dae0787b111a2ce8837ebb2537226` |
| `lovable.svg` | `lovable-icon.svg` | `0ecf5084938a8672608428656399e962fee311f4928e825046b15143f6ed1496` |
| `opera.svg` | `opera.svg` | `54bac620999261b8bf3185aca9cb06d016f8d2cd2614e0c7a56b1055465a12b1` |
| `perplexity.svg` | `perplexity-icon.svg` | `e7961a712065bc1c7a38b1e2063ce03e70cb64e4aa6678e640d145ecd24bb273` |
| `replit.svg` | `replit-icon.svg` | `d7dd4a74a9cd88bcaa13482eed46f695acc4f5da209d97a483f9553decc07cd5` |
| `vivaldi.svg` | `vivaldi-icon.svg` | `5bbf7f89e0e0a78b3de1060354dc1655f9fdf56efd1879b5d6e5bedd0cb86882` |

Modifications: none, except `edge.svg`, which drops the obsolete
`enable-background` attributes (no visual effect; the validator rejects them).

## From @lobehub/icons-static-svg (MIT)

- `gemini.svg` — `icons/gemini-color.svg` from version `1.107.0`, unmodified.
  SHA-256 `8ab0a9bafec11f7e69bcb9fc4ffd8f1bc927d1ddcbbb6ff36dee5ae8b5a9d602`.
  The set above only carries Google's earlier Gemini drawings.
- The coding agents below, from the same version, unmodified:

| File | Upstream file | SHA-256 |
|---|---|---|
| `amp.svg` | `icons/amp-color.svg` | `6df4cced9e35703d6263d65968985e8afdff68b61358daf9cc09fa16dd9b2aad` |
| `claude-code.svg` | `icons/claudecode-color.svg` | `670b3d8d749d0815ad8f7e62a59d51cb5e2053cb19403f3541a8aed7036a877f` |
| `codex.svg` | `icons/codex-color.svg` | `4a2f43ce46b5b6e3722c95088f88d26ef91e6a8c2e598e70642a1c54367386e4` |
| `devin.svg` | `icons/devin-color.svg` | `beb58575f94fda57a6c1f9ed5624e6407bff405f55b6258b53032b674aadd8c8` |
| `gemini-cli.svg` | `icons/geminicli-color.svg` | `c2f54ebaa4c3b9191c6a07f7b0c66bc78e4abe486003dc564469cf650672663e` |
| `kiro.svg` | `icons/kiro-color.svg` | `4eae4d6e818da7342c32c7d443ab7c97b93c544db9af379d5b5bf7f0a3127d66` |

## From Google

- `google.png` — the mark on the "Continue with Google" button, rendered by
  `src/app/login/icons.tsx`. Used under Google's sign-in branding guidelines
  (https://developers.google.com/identity/branding-guidelines), which allow it
  only in its own colours.
  - Source: https://developers.google.com/static/identity/images/g-logo.png
  - SHA-256 (upstream file): `d1ce9c2af0b10a7333abc99bc706f9a6a199e5b65bf3e3009624f076b8638e6a`
  - Modifications: resized from 200x204 onto a transparent 96x96 canvas.

## Marks without files here

ChatGPT, Cursor, GitHub Copilot, Windsurf and v0 are published in black or
white, so they render in the text colour from Simple Icons path data (CC0 1.0).
Grok, Bolt and Midjourney do the same from the gilbarbara commit above
(`grok-icon.svg`, `bolt-icon.svg`, `midjourney.svg`), with coordinates rounded
to two decimals.

Hermes, OpenCode and Pi use the files already in `public/agents` (see
`LICENSES.md` there).

The other coding agents are black or white marks held as path data in
`src/components/brand/agentPaths.ts`:

- **Cline, Goose, Kilo Code, Roo Code** — `cline.svg`, `goose.svg`,
  `kilocode.svg` and `roocode.svg` from `@lobehub/icons-static-svg` `1.107.0`
  (MIT), unmodified.
- **Zed** — `zedindustries` from Simple Icons `16.41.0` (CC0 1.0), unmodified.
- **T3 Code** — the project's own mark.
  - Source: https://github.com/pingdotgg/t3code (MIT), commit
    `93fb77472b7a392fbbe99ddf18434cb0637e9028`, `T3Mark.svg` in
    `apps/mobile-nitro/ios/ReactNitroWidgets/Assets.xcassets/T3Mark.imageset/`
  - SHA-256 (upstream file): `ae716f54013c25034e5d1bcac38e70e948e9653d3bfe493d4fbfc1080b3c7351`
  - Modifications: coordinates rounded to two decimals, cropped to the letters.
- **Droid** — the icon Factory lists in the Agent Client Protocol registry.
  - Source: https://github.com/agentclientprotocol/registry (Apache-2.0),
    commit `804a89fb12cb392c7cdc81b77d32098891f531b8`, `factory-droid/icon.svg`
  - SHA-256 (upstream file): `931960821fbafd095221a922ca017676d41fbc67f61b708d325413ad6e0bbec7`
  - Modifications: scaled from 900 to 24 units, rounded to two decimals.
- **Aider** — the project's own site icon.
  - Source: https://github.com/Aider-AI/aider (Apache-2.0), commit
    `5dc9490bb35f9729ef2c95d00a19ccd30c26339c`,
    `aider/website/assets/icons/safari-pinned-tab.svg`
  - SHA-256 (upstream file): `145269573c298162e3e032de7563d39e6db234d29fbb7a7312f251e28cc374a6`
  - Modifications: upstream is an auto-trace of a pixel letter. Its wobbly
    edges are squared back onto the pixel grid, at 24 units.
