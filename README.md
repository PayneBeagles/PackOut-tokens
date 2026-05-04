# ⚠️ This repo is archived

PackOut development has moved to the monorepo at **[PayneBeagles/PackOut-app](https://github.com/PayneBeagles/PackOut-app)**. The token sources that lived here continue at the `tokens/` subtree of that repo — file paths and git history were preserved via `git subtree add`, so existing commit hashes still resolve and `git log --follow` traces back through this repo's history. Edit `tokens/tokens/*.json` in the monorepo, run `pnpm tokens:build`, and the regenerated `dist/{ios,web,android}/` artifacts get re-vendored into the consumer subtrees (`PackOut/` and `web/`) — the `tokens.yml` workflow at the monorepo root gates parity.

The canonical pre-monorepo final state on this repo is tag **`pre-monorepo-v1`** at SHA `8041ffdd97106cf706702191cd1f91e8b9660d8d`.

See [PACK-116](https://packout.atlassian.net/browse/PACK-116) for the migration context and [PACK-126](https://packout.atlassian.net/browse/PACK-126) for the cutover record.

This repo remains readable for historical reference. Issues, PRs, and commits still resolve at their original URLs.

---

# @packout/tokens

Single source of truth for PackOut design tokens. Style Dictionary v5 reads
W3C-ish JSON in `tokens/`, emits platform-native artifacts to `dist/`:

- `dist/ios/Tokens.swift` — extends `PackOutTheme` + `PackOutMotion`
- `dist/web/generated-tokens.css` — Tailwind v4 `@theme {}` block
- `dist/android/values/colors.xml` — placeholder for [PACK-24](https://packout.atlassian.net/browse/PACK-24)

## Status

**Phase 1 — scaffold-only.** Generated artifacts live in `dist/` and are
committed (per the parity check used in CI). Consumer repos (`PackOut/`,
`web/`) still hand-edit their token surfaces today.

- Phase 2 ([PACK-42](https://packout.atlassian.net/browse/PACK-42)) — wire
  `dist/ios/Tokens.swift` into `PackOut/PackOut/Core/Theme/Generated/Tokens.swift`,
  remove duplicated colors/spacing/radii from `PackOutTheme.swift`.
- Phase 3 ([PACK-42](https://packout.atlassian.net/browse/PACK-42)) — wire
  `dist/web/generated-tokens.css` into `web/src/app/globals.css`,
  remove the duplicated tokens from the hand-written `@theme {}` block.

Phase 1 verifies zero regression by emitting outputs that match the existing
hand-written surfaces value-for-value. Diff:

- Web `@theme {}` block — empty diff against `web/src/app/globals.css`.
- iOS — every existing token in `PackOutTheme.swift` produces the same value
  in `dist/ios/Tokens.swift`. The generated file is *additive*: it also
  exposes raw palette tokens (bone, paper, stone, slate, etc.) that today
  live web-only — Phase 2 will let `PackOutTheme.swift` reference them.

## Workflow

```sh
# install
pnpm install

# regenerate dist/ from tokens/*.json
pnpm tokens:build
```

After editing any `tokens/*.json` file, run `pnpm tokens:build` and commit
the regenerated `dist/` files alongside the source change. CI in
`PackOut/` and `web/` will eventually run the build and fail if the
committed `dist/` is out of sync (added in Phases 2/3).

## Editing tokens

Token files live in `tokens/` and follow the W3C design-tokens convention:

```json
{
  "color": {
    "moss": {
      "700": { "$value": "#395B36", "$type": "color" }
    }
  }
}
```

PackOut-specific extensions (under `$extensions.packout`):

| Field | Purpose |
|---|---|
| `platforms` | Restrict emission to `["ios"]` or `["web"]`. Default = both. |
| `ios-name` | Override the camelCase name on iOS (e.g. spacing → `paddingXSmall`). |
| `ios-seconds` | Duration tokens — value to pass to `Animation.easeInOut(duration:)`. |

Custom `$type` values:

- `color-pair` — `{ "$value": { "light": "#hex", "dark": "#hex" } }`. iOS
  emits `dyn(0x..., 0x...)` ; web does not emit (semantic light/dark colors
  are iOS-specific today).
- `spring` — `{ "$value": { "response": 0.35, "damping": 0.70 } }`. iOS only.

## Repo layout

This is its own git repo — `pack-out/` is not a workspace today. Once
[PACK-116](https://packout.atlassian.net/browse/PACK-116) consolidates the
three repos into a monorepo, `tokens/` slots into the same path
(`<monorepo>/tokens/`); the git history can be subtree-merged in.
