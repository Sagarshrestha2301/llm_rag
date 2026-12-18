# RAGar Design System

The interface is built as a working instrument for reading documents. Every screen answers
one question: where is the evidence, and can I check it?

## Direction

- **Product:** RAGar, a private document workspace that answers questions from your PDFs with
  verified page citations.
- **Character:** calm and exact.
- **World:** an editorial chart table at night. Ink-dark water, cool chart paper, one sea-glass
  accent and brass reserved for verified evidence. Two photographs of that world (a chart desk
  and a printed report) show the real subject instead of abstract illustrations.
- **Moments:** the landing hero, where a sample answer sits on the chart-desk photograph; and
  the citation card that opens the source page.
- **Signature:** the page tick. A brass rule and a page number mark every piece of evidence:
  the hero page rail, the cited passage card, citation chips and the PDF viewer quote.

## Anti-slop rules

These patterns are removed and must not come back:

- no blurred glow blobs, aurora or colored halos behind content;
- no glassmorphism or `backdrop-blur` on panels, cards, nav, composer or header;
- no gradient text, gradient buttons, gradient card washes or decorative gradient overlays;
- no serif-italic or colored accent word inside a headline;
- no tiny label, dot or eyebrow above a heading;
- no stat strip or big-number hero tiles with invented figures;
- no bento grids or repeated equal icon cards; put content in open lists or rows;
- no shimmer, scan sweeps, marquee, looping decoration or reveal-on-scroll for every section;
- no pointless status dots; brass and colored markers only mark verified evidence or real state;
- no filler copy or numbers without a real source.

Motion answers an action only: overlays open, the sidebar active item moves, buttons press,
pages transition. The landing page is static apart from the mobile menu. Everything collapses
under `prefers-reduced-motion`.

## Identity

- **Names:** `RAGar` (always this casing).
- **Mark:** two sounding waves with a brass dot (`RagarMark` in `src/components/brand/Brand.tsx`).
  Drawn in `currentColor`; the dot is always `--color-brass-400`.
- **Lockup:** mark and name in one unit (`BrandLockup`), used in the landing header and footer,
  auth aside, workspace sidebar and 404 page.
- **Voice:** plain, specific and tied to what the product does. Short sentences. No
  exclamation marks, no emoji, no em dashes, no "supercharge", "unleash", "revolutionary".

## Color

All tokens live in `@theme` in `src/styles/index.css` (Tailwind v4 generates `bg-ink-50`,
`text-mist-100`, `border-abyss-600` and so on from them).

| Role | Tokens | Values | Use |
| --- | --- | --- | --- |
| Ink | `ink-50` → `ink-950` | `#f2f6f5` … `#06191e` | Text and hairlines on light surfaces; tinted toward the brand hue so white panels feel like chart paper |
| Paper | `paper` | `#fbfdfc` | The sample-answer and specimen cards sitting on abyss fields |
| Tide | `tide-50` → `tide-900` | `#ecf8f8` … `#053a41` | The single interactive accent: primary buttons, links, focus rings, active states |
| Abyss | `abyss-500` → `abyss-1000` | `#2a6b77` … `#020e12` | Dark fields: landing hero, process section, refusal section, auth aside, footer, user message bubbles, 404. `abyss-1000` is the code ground |
| Mist | `mist-50` → `mist-300` | `#e8f3f1` … `#88a5a7` | Text on abyss surfaces |
| Brass | `brass-50` → `brass-600` | `#fbf6e9` … `#9a7427` | Evidence only: page ticks, cited-passage panels, citation numbers, the mark's dot |
| Status | `success-*`, `warn-*`, `danger-*` | see `index.css` | Matched quotation / preparing / failure states, always paired with a label or icon |

Rules:

- One accent. Tide is the only hue used for interaction; brass never styles a button or a link.
- Status colors are never the only signal. Every badge carries text and an icon.
- Semantic surfaces use `data-surface="dark"` so focus rings switch to `tide-300` and text
  selection stays legible on abyss.
- Surfaces are flat. Photographs are shown as plain images with a hairline border.
- Contrast targets: body and small text at least 4.5:1, controls and borders at least 3:1.
  Selected checks against white: `ink-600` 7.4:1, `ink-500` 5.3:1, `ink-400` (control borders)
  3.3:1, `tide-700` 6.4:1, `danger-700` 6.9:1, `mist-100` on `abyss-900` 11.5:1, `mist-200` on
  `abyss-900` 8.4:1, `brass-500` on `abyss-900` 6.3:1.

## Typography

- **Display and editorial:** Newsreader Variable, bundled locally through
  `@fontsource-variable/newsreader`. Hero steps from `clamp(3.1rem, 7vw, 5.8rem)` at 0.94 line
  height and -0.04em tracking. Section headings use `clamp(2rem, 4vw, 3.2rem)`. Page titles
  use `clamp(1.9rem, 3.6vw, 2.4rem)`. Both hero lines use the same weight, colour and style.
- **UI and body:** Bricolage Grotesque Variable, bundled locally through
  `@fontsource-variable/bricolage-grotesque`. Body `15–17px` at 1.5–1.6; metadata `13px`;
  small print `11–12px`.
- **Data and page numbers:** system monospace (`--font-mono`) for page markers, citation
  indices, the PDF page indicator, evaluation labels and code.
- Headings use `text-wrap: balance`, paragraphs `text-wrap: pretty`.
- Numerals in counts, sizes and usage figures use `tabular-nums`.

## Spacing and shape

- 4px base grid; page padding `16px` mobile, `24px` tablet, `32–36px` desktop; landing sections
  `96–112px` vertical.
- Radii stay modest and follow hierarchy: landing photos and quote figure `rounded-xl`, cards
  `rounded-xl`/`rounded-lg`, controls and inputs `rounded-lg`, badges and number chips
  `rounded-md`/`5px`, specimen cards `rounded-xl`. Pills are not used for buttons.
- Resting elevation is one hairline edge. Shadows exist only for floating layers
  (`shadow-float` on the hero specimen card) and overlays (`shadow-sheet`).

## Motion

- Interaction feedback `120ms`; overlay enter `220–260ms` (`sheet-scrim`, `sheet-panel`,
  `sheet-panel-right`); page transitions `240ms`.
- The workspace sidebar active item slides with a spring (`layoutId`). Citation cards and
  buttons change colour and border on hover/focus; buttons press to `scale(0.98)` on `:active`.
- Nothing on the landing page animates except the mobile menu.
- Only named properties animate (`transition-[background-color,border-color,color,scale]`,
  `transition-colors`, `transition-[width]`). `transition-all` is not used anywhere.
- `@media (prefers-reduced-motion: reduce)` collapses animations and transitions to near zero
  and disables the sidebar slide, so overlays land in their final state immediately.

## Components

- **Button** (`src/components/ui/button.tsx`): `default` (tide-700), `secondary`, `outline`,
  `ghost`, `destructive`, `link`, plus `inverse` and `outlineDark` for abyss fields. Heights
  40/44/48px; `icon` is a 40px square.
- **Card** (`src/components/ui/card.tsx`): white surface, hairline border, 12px radius.
  `Badge` tones: `neutral`, `success`, `warning`, `danger`, `accent`, `evidence`. `Alert`
  tones: `danger` (default), `warning`, `success`, `accent`. `Skeleton` is a flat block, no
  shimmer. `EmptyState` invites the next action.
- **Field** (`src/components/ui/field.tsx`): 44px tall on mobile (16px text so iOS does not
  zoom), 40px on desktop; `ink-400` border (3:1), `tide-600` focus ring, `danger-700` errors.
- **Sheet** (`src/components/ui/sheet.tsx`): modal dialog with scrim, focus trapped inside
  the panel, page scroll locked, Escape to close, focus returned to the trigger on close,
  `ink-950/50` scrim. Mobile navigation drawers use the same `useDialogFocus` hook.
- **Icons:** Lucide at 14–20px, stroke inherited, always `aria-hidden` next to a text label or
  paired with an explicit `aria-label` when used alone.

## Surface structure

- **Landing**: dark abyss hero with the two-line serif headline, plain action buttons and a
  photograph of a chart desk; the sample-answer card overlaps the photo on chart paper. A dark
  process section lists four numbered steps (a real sequence) with an open text note and code
  line beside it. A chart-paper evidence section pairs the three evidence notes with a large
  serif quote figure and the report photograph with a plain caption. A dark refusal section
  shows the "not found" answer, and an abyss footer carries a flat oversized wordmark.
- **Auth**: split frame with the product claim and brass-ticked points on abyss, form on chart
  paper. Mobile drops the aside and shows the lockup above the form.
- **Workspace shell**: solid sidebar with the lockup, spring-animated active nav item, avatar
  with the user identity, theme toggle and sign out. Mobile uses a slide-in drawer.
- **Dashboard**: page title and actions, a five-cell ledger strip of counts, then recent
  documents and conversations in a 7/5 grid.
- **Documents**: a row per file with a plain-language status badge (`Ready`, `Preparing`,
  `Queued`, `Failed`), size, pages/chunks and actions; upload panel with a dashed drop zone
  and per-file progress. Internal queue states are not shown to users.
- **Chat**: conversation sidebar, answer bubbles on white with the RAGar mark, user bubbles on
  abyss, quotation badge under each answer (`Quotations matched to page` or `Quotation not
  confirmed`), citation cards with the brass page tick, composer with a clear focus border.
  Streaming text is a dashed draft bubble replaced by the saved answer when verification
  finishes. Refusals render as a normal answer with a warning badge.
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
- Decorative marks are `aria-hidden`; photographs have descriptive `alt` text or empty `alt`
  when decorative, with explicit dimensions and lazy loading below the fold.

## Deliberately rejected

Purple or indigo gradients, gradient text, glassmorphism, blurred glow blobs, accent-italic
headline words, eyebrow labels above headings, stat-strip heroes, bento grids, three equal icon
cards, repeated reveal-on-scroll animations, marquee or shimmer loops, pill badges above
headlines, Lucide as the brand mark, Inter/Space Grotesk/Fraunces defaults, emoji, em dashes,
numbered uppercase tracked eyebrows, `transition-all`, hover opacity fades, cream-and-terracotta
palettes, and decorative grain.
