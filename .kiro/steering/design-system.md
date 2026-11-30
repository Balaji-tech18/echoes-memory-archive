---
inclusion: fileMatch
fileMatchPattern: ["src/client/**/*.tsx", "src/client/**/*.ts", "src/client/**/*.css", "index.html"]
---

# Design system: "Warm archive"

A modern digital museum combined with a private journal: calm, warm, elegant, and easy for older adults. Avoid generic SaaS dashboard layouts, heavy glassmorphism, neon, and Halloween imagery.

## Tokens

Tokens are defined once in `src/client/styles/theme.css` under Tailwind v4 `@theme`. Use them by name, never as raw hex values in components.

| Token | Hex | Use |
|---|---|---|
| `ivory-50` | #FCF9F3 | Page background (light) |
| `parchment-100` | #F5EEE1 | Cards, panels |
| `parchment-200` | #EADFCB | Subtle fills, selected rows |
| `parchment-300` | #D8C8AE | Decorative borders and dividers only (1.56:1, not enough for UI boundaries) |
| `ink-900` | #1F1A16 | Primary text, headings |
| `ink-700` | #4A4038 | Secondary text |
| `ink-500` | #6B5F55 | Muted text, form field borders |
| `amber-700` | #8A5A14 | Links, accent text, primary button background, focus ring (light) |
| `amber-400` | #D9A441 | Accent on dark, dark-theme primary button |
| `gold-300` | #E8C77A | Highlights and focus ring on dark |
| `midnight-950` | #12100E | Immersive sections (landing hero, Studio recording, Conversations) |
| `midnight-900` | #1B1714 | Dark surfaces |
| `midnight-800` | #27211C | Dark cards |
| `mist-300` | #C9BBA8 | Secondary text on dark |
| `ivory-100` | #F5EEE1 | Primary text on dark |
| `danger-700` | #9B2C2C | Errors, destructive actions |
| `success-700` | #3F6B3A | Success |
| `info-700` | #2F5D73 | Informational notices, "AI" labels |
| Chapter tints | amber-100 #F6E7C8, sage-100 #E1EADB, rose-100 #F3DEDA, slate-100 #DDE3E8, plum-100 #E8DDEA, teal-100 #D7E8E6 | Life-chapter bands, always with `ink-900` text |

Contrast was checked with the WCAG formula on 30 Nov 2026. The test `src/client/styles/contrast.test.ts` must keep these pairs passing:

| Pair | Ratio |
|---|---|
| ink-900 on ivory-50 | 16.41:1 |
| ink-700 on ivory-50 | 9.60:1 |
| ink-500 on ivory-50 | 5.89:1 |
| ink-500 on parchment-100 | 5.36:1 |
| amber-700 on ivory-50 | 5.62:1 |
| amber-700 on parchment-100 | 5.12:1 |
| ivory-50 on amber-700 | 5.62:1 |
| mist-300 on midnight-950 | 10.09:1 |
| amber-400 on midnight-950 | 8.44:1 |
| gold-300 on midnight-800 | 9.75:1 |
| danger-700 on ivory-50 | 7.16:1 |
| success-700 on ivory-50 | 5.92:1 |
| info-700 on ivory-50 | 6.81:1 |
| Chapter tints under ink-900 | ≥ 13.1:1 |

Any new color pair needs a row in that test (Req 47.5).

## Typography

Fonts are self-hosted with Fontsource. Never load them from a CDN (privacy).
- **Display:** Fraunces Variable. Use it for headings, memory titles and storybook text, with optical size on and a soft, warm setting.
- **Text and UI:** Atkinson Hyperlegible Next Variable, designed for low-vision readers.
- **Labels:** IBM Plex Mono, only for cassette-style labels, timestamps and durations. Never for paragraphs.

Sizes:
- Body text is 1.125rem (18px) with a line height of 1.6. Keep lines to at most 70 characters.
- Scale: 0.875 / 1 / 1.125 / 1.375 / 1.75 / 2.25 / 3rem.
- Sizes are in `rem`, so the text-size preference (100%, 112.5%, 125% via `html[data-text-scale]`) scales everything.

## Space, shape and depth

- Spacing uses a 4px base. Card padding is 20–32px; sections are separated by 48–96px.
- Radii: 6px for inputs, 10px for cards, 9999px for chips. Photos use a 2px radius with photo-corner mounts.
- Shadows are soft and warm, for example `0 1px 2px rgb(31 26 22 / .06), 0 8px 24px rgb(31 26 22 / .08)`. No hard black shadows.
- Paper texture is optional: a very subtle SVG noise at 3% opacity or less on parchment surfaces. It must never sit behind text in a way that lowers contrast.

## Motifs (the quiet Resurrection story)

| Motif | Description |
|---|---|
| Restoration | Memory photos rest slightly desaturated and warm to full color on hover or focus (`filter` transition, 400ms). They stay static when motion is reduced |
| Cassette card | Voice memories have a label strip in Plex Mono: `SIDE A · 1994 · 4:32`. Two reel icons turn only while audio plays |
| Photo mount | Photos sit in an ivory mat with corner mounts. Thumbnails sit in a gentle grid, not a rigid dashboard grid |
| Letters | Letters use a parchment card with a deckled top edge, and the body in Fraunces italic |
| Golden thread | The timeline spine is a 2px amber-to-gold line. Filtering by a person draws a thread through that person's memories |
| Echo rings | The brand mark is concentric arcs, like a sound wave. On the landing hero they pulse slowly, and stay static when motion is reduced |

## Provenance styling (Req 5.5, 31.4)

Provenance must be readable through **text plus an icon**, never through color alone.

| Provenance | Icon | Treatment |
|---|---|---|
| Original recording | `Mic` | Midnight card with a waveform |
| Written by you | `PenLine` | Parchment card, Fraunces |
| Transcript (machine, edited or typed) | `FileText` | Ivory card with the label "Machine transcript — may contain errors", "Edited by you" or "Typed by you" |
| AI draft | `Sparkles` | `info-700` outline badge "AI draft — review before saving", with a dashed left border on the text block |
| AI-assisted (approved) | `BadgeCheck` | Solid badge "AI-assisted · approved by you on <date>" |
| Sample content | `FlaskConical` | Badge "Sample content" |
| Inference sentence in answers | `Lightbulb` | Small "Inference" tag |

## Layout and navigation

| Width | Navigation |
|---|---|
| ≥ 1024px | Left sidebar, 264px wide, with grouped links |
| 768–1023px | Collapsible rail |
| < 768px | Bottom bar (Home, Vault, **Record** as a central raised button, Search, More) |

- Content width is at most 1200px, and reading columns at most 720px.
- Immersive dark sections are the landing hero, the Studio while recording, and Conversations. Everything else is light.

## Components

Wrap React Aria Components in `src/client/components/ui`. Style states through data attributes (`data-[hovered]`, `data-[pressed]`, `data-[focus-visible]`, `data-[selected]`, `data-[disabled]`, `data-[invalid]`).

- **Buttons:** primary (amber-700 background, ivory text), secondary (parchment with an ink border), quiet (text only), destructive (danger-700). Minimum height 44px.
- **Inputs:** labels always visible above the field, never placeholder-only. Help text sits below, errors in danger-700 with an icon. Fields are at least 44px tall.
- **Dialogs** state the consequence in plain words ("This deletes the recording and its transcript forever."). Destructive confirmations name the item.
- **Toasts** are polite live regions that also stay visible on screen until dismissed when they hold an action.
- Every list needs an **empty state** with a small inline SVG illustration, one warm sentence, and one primary action.
- **Loading** uses skeletons shaped like the content. Avoid spinners for anything that takes longer than 300ms.

## Motion

- Durations are 150–400ms with `cubic-bezier(.2,.7,.2,1)`. Animate transform, opacity and filter only.
- Under `prefers-reduced-motion` or `html[data-motion=reduce]`, remove non-essential motion (reels, rings, restoration fades) and keep instant state changes.

## Accessibility checklist for every component

- Keyboard operable in a logical focus order.
- Visible focus ring: 2px or more, 3:1 contrast, offset 2px. Use amber-700 on light and gold-300 on dark.
- Targets at least 44×44px.
- Accessible name and role present; state announced.
- Async updates go to the live region.
- Images have alt text: user-provided for memories, `alt=""` for decorative images.
- Audio has a transcript beside it; video has captions when timestamps exist.
- No horizontal scroll at 320px wide. Text can scale to 125%.
