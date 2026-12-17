export interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

export interface PageViewportLike {
  convertToViewportPoint(x: number, y: number): number[];
}

export interface HighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

function normalizeChar(ch: string): string {
  if (ch === "\u2018" || ch === "\u2019") return "'";
  if (ch === "\u201c" || ch === "\u201d") return '"';
  if (ch === "\u2013" || ch === "\u2014") return "-";
  return ch.toLowerCase();
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim().split("").map(normalizeChar).join("");
}

/**
 * Finds the cited quote in a page's text items and returns rectangles in viewport
 * (CSS pixel) coordinates. Returns an empty list when the quote is not on the page.
 */
export function findQuoteHighlights(
  rawItems: PdfTextItem[],
  viewport: PageViewportLike,
  quote: string,
): HighlightRect[] {
  const target = normalizeText(quote);
  if (!target) {
    return [];
  }
  const items = rawItems.filter((item) => item.str && item.str.trim().length > 0);
  if (items.length === 0) {
    return [];
  }

  let text = "";
  const map: { item: number; start: number; end: number }[] = [];
  items.forEach((item, index) => {
    if (text.length > 0 && !text.endsWith(" ")) {
      text += " ";
      map.push({ item: index, start: 0, end: 0 });
    }
    for (let i = 0; i < item.str.length; i++) {
      const ch = item.str[i];
      if (/\s/.test(ch)) {
        if (!text.endsWith(" ")) {
          text += " ";
          map.push({ item: index, start: i, end: i });
        }
      } else {
        text += normalizeChar(ch);
        map.push({ item: index, start: i, end: i + 1 });
      }
    }
  });

  let at = text.indexOf(target);
  let length = target.length;
  if (at === -1) {
    // Quotes can differ at the end (ellipsis, OCR). Try shorter word prefixes.
    const words = target.split(" ");
    for (let count = words.length - 1; count >= Math.min(4, words.length); count -= 1) {
      const prefix = words.slice(0, count).join(" ");
      const found = text.indexOf(prefix);
      if (found !== -1) {
        at = found;
        length = prefix.length;
        break;
      }
    }
  }
  if (at === -1 || length === 0) {
    return [];
  }

  const groups = new Map<number, { start: number; end: number }>();
  for (let k = at; k < at + length; k += 1) {
    const entry = map[k];
    if (!entry) continue;
    const group = groups.get(entry.item);
    if (group) {
      group.start = Math.min(group.start, entry.start);
      group.end = Math.max(group.end, entry.end);
    } else {
      groups.set(entry.item, { start: entry.start, end: entry.end });
    }
  }

  const rects: HighlightRect[] = [];
  for (const [index, range] of groups) {
    if (range.end <= range.start) continue;
    const item = items[index];
    const itemLength = item.str.length || 1;
    const x0 = item.transform[4] + (range.start / itemLength) * item.width;
    const x1 = item.transform[4] + (range.end / itemLength) * item.width;
    const fontSize =
      item.height || Math.hypot(item.transform[2], item.transform[3]) || 10;
    const baseline = item.transform[5];
    const [vx0, vy0] = viewport.convertToViewportPoint(
      x0,
      baseline - fontSize * 0.22,
    );
    const [vx1, vy1] = viewport.convertToViewportPoint(
      x1,
      baseline + fontSize * 0.82,
    );
    const left = Math.min(vx0, vx1);
    const top = Math.min(vy0, vy1);
    const width = Math.abs(vx1 - vx0);
    const height = Math.abs(vy1 - vy0);
    if (width > 0.5 && height > 0.5) {
      rects.push({ left, top, width, height });
    }
  }
  return rects;
}
