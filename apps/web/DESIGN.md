# RAGar Design System

The interface is built as a working instrument for reading documents. Every screen answers
one question: where is the evidence, and can I check it?

## Direction

- **Product:** RAGar, a private document workspace that answers questions from your PDFs with
  verified page citations.
- **Character:** calm and exact.
- **World:** a hydrographer's chart table at night. Ink-dark water, cool chart paper, soundings
  and page rails instead of neon gradients.
- **Moments:** the landing hero specimen with its page rail, and the citation card that opens the
  source page.
- **Signature:** the page tick. A brass rule and a monospaced page number mark every piece of
  evidence: the hero page rail, the cited passage card, citation chips and the PDF viewer quote.

## Identity

- **Names:** `RAGar` (always this casing).
- **Mark:** two sounding waves with a brass dot (`RagarMark` in `src/components/brand/Brand.tsx`).
  Drawn in `currentColor`; the dot is always `--color-brass-400`.
- **Lockup:** mark, name and tagline in one unit (`BrandLockup`), used in the landing header and
  footer, auth aside, workspace sidebar and 404 page.
- **Voice:** plain, specific and tied to what the product does. Short sentences. No
  exclamation marks, no emoji, no em dashes, no "supercharge", "unleash", "revolutionary".

## Color

All tokens live in `@theme` in `src/styles/index.css` (Tailwind v4 generates `bg-ink-50`,
`text-mist-100`, `border-abyss-600` and so on from them).

| Role | Tokens | Values | Use |
| --- | --- | --- | --- |
| Ink | `ink-50` → `ink-950` | `#f2f6f5` … `#06191e` | Text and hairlines on light surfaces; tinted toward the brand hue so white panels feel like chart paper |
| Paper | `paper` | `#fbfdfc` | The sample-answer card sitting on abyss fields |
| Tide | `tide-50` → `tide-900` | `#ecf8f8` … `#053a41` | The single interactive accent: primary buttons, links, focus rings, active states |
| Abyss | `abyss-500` → `abyss-950` | `#2a6b77` … `#041a20` | Dark fields: landing hero, Zero Nonsense section, auth aside, footer, user message bubbles, 404 |
| Mist | `mist-50` → `mist-300` | `#e8f3f1` … `#88a5a7` | Text on abyss surfaces |
| Brass | `brass-50` → `brass-600` | `#fbf6e9` … `#9a7427` | Evidence only: page ticks, cited-passage panels, citation numbers, the mark's dot, active nav dot |
| Status | `success-*`, `warn-*`, `danger-*` | see `index.css` | Matched quotation / preparing / failure states, always paired with a label or icon |

Rules:

- One accent. Tide is the only hue used for interaction; brass never styles a button or a link.
- Status colors are never the only signal. Every badge carries text and an icon.
- Semantic surfaces use `data-surface="dark"` so focus rings switch to `tide-300` and text
  selection stays legible on abyss.
- Contrast targets: body and small text at least 4.5:1, controls and borders at least 3:1.
  Selected checks against white: `ink-600` 7.4:1, `ink-500` 5.3:1, `ink-400` (control borders)
  3.3:1, `tide-700` 6.4:1, `danger-700` 6.9:1, `mist-100` on `abyss-900` 11.5:1, `mist-200` on
  `abyss-900` 8.4:1, `brass-500` on `abyss-900` 6.3:1.

## Typography

- **Display and UI:** Bricolage Grotesque Variable, bundled locally through
  `@fontsource-variable/bricolage-grotesque` (no external font CDN, works offline).
- **Data and page numbers:** system monospace (`--font-mono`): page markers, citation indices,
  the PDF page indicator, evaluation labels.
- **Scale:** hero steps `42px → 60px → 76px` at 0.98 line height and -0.03em
  tracking; section headings `30px → 40px`; page titles `26px`; card titles `16px`; body
  `15–17px` at 1.5–1.6; metadata `13px`; small print `11–12px`.
- Headings use `text-wrap: balance`, paragraphs `text-wrap: pretty`.
- Numerals in counts, sizes and usage figures use `tabular-nums`.

## Spacing and shape

- 4px base grid; page padding `20px` mobile, `24px` tablet, `32px` desktop; section rhythm
  `48px` between blocks, `80–112px` vertical on the landing page.
- Radii are concentric: cards `rounded-xl` (12px), controls and inputs `rounded-lg` (8px),
  badges and number chips `rounded-md`/`5px`, landing specimens `rounded-2xl` (16px).
- Resting elevation is one edge: a `1px` `ink-200` hairline, no drop shadow. Shadows exist only
  for overlays (`shadow-sheet`) and floating layers (`shadow-float`).

## Motion

- Interaction feedback `100–150ms`; overlay enter `220–260ms` (`sheet-scrim`, `sheet-panel`,
  `sheet-panel-right`); progress bars animate `width` over `200ms`.
- Only named properties transition (`transition-[background-color,border-color,color,scale]`,
  `transition-colors`, `transition-[width]`). `transition-all` is not used anywhere.
- Buttons press to `scale(0.98)` on `:active`; nothing bounces, floats or fades in on scroll.
- `@media (prefers-reduced-motion: reduce)` collapses animations and transitions to near zero,
  so entrances and overlays land in their final state immediately.

## Components

- **Button** (`src/components/ui/button.tsx`): `default` (tide-700), `secondary`, `outline`,
  `ghost`, `destructive`, `link`, plus `inverse` and `outlineDark` for abyss fields. Heights
  40/44/48px; `icon` is a 40px square.
- **Card** (`src/components/ui/card.tsx`): white surface, `ink-200` hairline, 12px radius.
  `Badge` tones: `neutral`, `success`, `warning`, `danger`, `accent`, `evidence`.
  `Alert` tones: `danger` (default), `warning`, `success`, `accent`. `Skeleton` is a flat
  `ink-100` block, no shimmer. `EmptyState` invites the next action.
- **Field** (`src/components/ui/field.tsx`): 44px tall on mobile (16px text so iOS does not
  zoom), 40px on desktop; `ink-400` border (3:1), `tide-600` focus ring, `danger-700` errors.
- **Sheet** (`src/components/ui/sheet.tsx`): modal dialog with scrim, focus trapped inside
  the panel, page scroll locked, Escape to close, focus returned to the trigger on close,
  `ink-950/50` scrim. Mobile navigation drawers use the same `useDialogFocus` hook.
- **Icons:** Lucide at 14–20px, stroke inherited, always `aria-hidden` next to a text label or
  paired with an explicit `aria-label` when used alone.

## Surface structure

- **Landing**: dark abyss hero with contour lines and a real evaluation specimen (question,
  answer, page rail, verified quote); chart-paper evidence section with the quote as the focal
  figure; white four-step process; abyss refusal section with the "not found" state; abyss
  footer with the full-width wordmark.
- **Auth**: split frame with the product claim and brass-ticked points on abyss, form on chart
  paper. Mobile drops the aside and shows the lockup above the form.
- **Workspace shell**: chart-paper ground on both sidebar and content, a 248px sidebar with the
  lockup, hairline dividers, active nav item lifted to white with a brass dot. Mobile uses a
  slide-in drawer.
- **Dashboard**: a single ledger strip for counts instead of five equal icon cards, recent
  documents and conversations in an asymmetric 7/5 grid, usage in a quiet footer strip.
- **Documents**: a row per file with a plain-language status badge (`Ready`, `Preparing`,
  `Queued`, `Failed`), size, pages/chunks and actions; upload panel with a dashed drop zone
  and per-file progress. Internal queue states are not shown to users.
- **Chat**: conversation sidebar, answer bubbles on white with the RAGar mark, user bubbles on
  abyss, quotation badge under each answer (`Quotations matched to page` or `Quotation not
  confirmed`), citation cards with the brass page tick, composer anchored at the bottom.
  Streaming text is a dashed draft bubble with a "Checking each quotation against the page"
  note and is replaced by the saved answer when verification finishes; a retry from the engine
  resets the draft. Refusals render as a normal answer with a warning badge.
- **PDF viewer**: slide-over sheet with toolbar, monospaced page indicator, brass "Cited
  passage" panel on the cited page (navigating away replaces it with a "Go to cited page"
  control) and the rendered page on a hairline border.
- **Settings / Admin**: the same hairline-ledger panels as the dashboard for usage and totals.

## Accessibility

- Logical focus order, visible 2px focus rings on every interactive element (`tide-600` on
  light, `tide-300` on dark).
- Overlays are `role="dialog"`, `aria-modal`, labelled, close on Escape, and return focus to the
  panel; mobile menus lock body scroll.
- Touch targets are at least 40px; inputs are 44px on small screens.
- State is always announced in text (badges, `role="status"` for loading, `role="alert"` for
  errors, `aria-live` on the PDF page indicator).

## Deliberately rejected

Purple or indigo gradients, gradient text, glassmorphism, three-icon feature rows, eyebrow
pills above headlines, Lucide as the brand mark, Inter/Space Grotesk/Fraunces defaults, emoji,
em dashes, numbered uppercase tracked eyebrows, reveal-on-scroll animations, `transition-all`,
hover opacity fades, cream-and-terracotta palettes, and decorative grain.
