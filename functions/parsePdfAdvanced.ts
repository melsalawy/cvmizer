// deno-lint-ignore-file no-explicit-any
/**
 * Deno + TypeScript PDF resume parser.
 * - Text blocks (bbox + fontSize)
 * - Column detection
 * - Background panels with fill colors (RGB / Gray) via operator list
 * - Rule-based section parsing
 *
 * Requires: pdfjs-dist (npm)
 */

import {
  getDocument,
  OPS,
  Util,
} from "npm:pdfjs-dist@4.4.168/legacy/build/pdf.mjs";

// ---------- Types ----------

export type BBox = [number, number, number, number];

export interface TextBlock {
  page: number;
  text: string;
  bbox: BBox;
  fontSize?: number;
}

export interface Panel {
  page: number;
  bbox: BBox;
  fillColor?: string;
}

export interface ColumnBand {
  page: number;
  x_min: number;
  x_max: number;
  width: number;
  text_blocks: number;
  coverage_ratio: number;
}

export interface ParsedResult {
  metadata: {
    pages: number;
    page_sizes: Record<number, { width: number; height: number }>;
  };
  layout: Array<{
    page: number;
    size: { width: number; height: number };
    columns: ColumnBand[];
    background_panels: Panel[];
  }>;
  content: {
    raw_text: string;
    blocks: TextBlock[];
    sections: {
      contact: Record<string, string | null>;
      summary: string | null;
      skills: string[];
      experience: Array<Record<string, any>>;
      education: Array<Record<string, any>>;
    };
  };
}

// ---------- Helpers ----------

const EMAIL_RE =
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/;
const PHONE_RE =
  /(\+?\d[\d\s\-\.\(\)]{7,}\d)/;
const DATE_RANGE_RE =
  /([A-Za-z]{3,9}|\d{1,2})\s?\d{4}\s?[–\-—]\s?(Present|\d{4})/i;

function normText(s: string) {
  return s.replace(/[ \t]+/g, " ").trim();
}

function hexFromRgb(r: number, g: number, b: number) {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)));
  return `#${c(r).toString(16).padStart(2, "0")}${c(g).toString(16).padStart(2, "0")}${c(b).toString(16).padStart(2, "0")}`.toUpperCase();
}

function hexFromGray(g: number) {
  const c = Math.max(0, Math.min(255, Math.round(g * 255)));
  const h = c.toString(16).padStart(2, "0").toUpperCase();
  return `#${h}${h}${h}`;
}

function bboxArea(b: BBox) {
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

// ---------- Text extraction ----------

async function extractTextBlocks(
  pdfData: Uint8Array,
): Promise<{
  blocks: TextBlock[];
  pageSizes: Record<number, { width: number; height: number }>;
}> {
  const loadingTask = getDocument({
    data: pdfData,
    useWorkerFetch: false,
    isEvalSupported: false,
  });

  const pdf = await loadingTask.promise;
  const blocks: TextBlock[] = [];
  const pageSizes: Record<number, { width: number; height: number }> = {};

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    pageSizes[p] = { width: viewport.width, height: viewport.height };

    const textContent = await page.getTextContent({ includeMarkedContent: true });
    type GItem = any;
    const items = textContent.items as GItem[];

    const atoms = items.map((it) => {
      const m = Util.transform(viewport.transform, it.transform);
      const x = m[4];
      const y = m[5];
      const fontSize = Math.hypot(m[2], m[3]) || it.height || 0;
      const width = (it.width || 0) * viewport.scale;
      const height = fontSize || 0;
      const bbox: BBox = [x, y, x + width, y + height];

      return {
        str: it.str as string,
        x,
        y,
        width,
        height,
        fontSize,
        bbox,
      };
    });

    const Y_EPS = 2.0;
    atoms.sort((a, b) => (b.y - a.y) || (a.x - b.x));

    const lines: { items: typeof atoms; y: number }[] = [];
    for (const at of atoms) {
      const line = lines.find((ln) => Math.abs(ln.y - at.y) <= Y_EPS);
      if (!line) {
        lines.push({ items: [at], y: at.y });
      } else {
        line.items.push(at);
      }
    }

    for (const line of lines) {
      line.items.sort((a, b) => a.x - b.x);
      const text = normText(
        line.items.map((it) => it.str).join(" "),
      );
      if (!text) continue;

      const x0 = Math.min(...line.items.map((i) => i.bbox[0]));
      const y0 = Math.min(...line.items.map((i) => i.bbox[1]));
      const x1 = Math.max(...line.items.map((i) => i.bbox[2]));
      const y1 = Math.max(...line.items.map((i) => i.bbox[3]));
      const fontSizeAvg =
        line.items.reduce((s, i) => s + (i.fontSize || 0), 0) /
        (line.items.length || 1);

      blocks.push({
        page: p,
        text,
        bbox: [x0, y0, x1, y1],
        fontSize: fontSizeAvg || undefined,
      });
    }
  }

  return { blocks, pageSizes };
}

// ---------- Operator list -> background panels ----------

async function extractPanels(
  pdfData: Uint8Array,
): Promise<Panel[]> {
  const loadingTask = getDocument({
    data: pdfData,
    useWorkerFetch: false,
    isEvalSupported: false,
  });

  const pdf = await loadingTask.promise;
  const panels: Panel[] = [];

  type Matrix = [number, number, number, number, number, number];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    const opList = await (page as any).getOperatorList();

    let ctm: Matrix = [1, 0, 0, 1, 0, 0];
    const stack: Array<{ ctm: Matrix; fill: { rgb?: [number, number, number]; gray?: number } }> = [];
    let fill: { rgb?: [number, number, number]; gray?: number } = { gray: 0 };
    let pendingRect: { x: number; y: number; w: number; h: number } | null = null;

    const fnArray: number[] = opList.fnArray;
    const argsArray: any[][] = opList.argsArray;

    for (let i = 0; i < fnArray.length; i++) {
      const fn = fnArray[i];
      const args = argsArray[i];

      switch (fn) {
        case OPS.save:
          stack.push({
            ctm: [...ctm] as Matrix,
            fill: { rgb: fill.rgb, gray: fill.gray },
          });
          break;

        case OPS.restore: {
          const s = stack.pop();
          if (s) {
            ctm = s.ctm;
            fill = { rgb: s.fill.rgb, gray: s.fill.gray };
          }
          break;
        }

        case OPS.transform: {
          const m = args as Matrix;
          ctm = Util.transform(ctm, m) as Matrix;
          break;
        }

        case OPS.setFillRGBColor: {
          const [r, g, b] = args as [number, number, number];
          fill = { rgb: [r, g, b] };
          break;
        }

        case OPS.setFillGray: {
          const [g] = args as [number];
          fill = { gray: g };
          break;
        }

        case OPS.rectangle: {
          const [x, y, w, h] = args as [number, number, number, number];
          pendingRect = { x, y, w, h };
          break;
        }

        case OPS.fill:
        case OPS.eoFill:
        case OPS.fillStroke:
        case OPS.eoFillStroke: {
          if (pendingRect) {
            const toViewport = (pt: [number, number]) => {
              const u = Util.applyTransform(pt, ctm) as [number, number];
              const v = Util.applyTransform(u, viewport.transform) as [number, number];
              return v;
            };

            const p0 = toViewport([pendingRect.x, pendingRect.y]);
            const p1 = toViewport([pendingRect.x + pendingRect.w, pendingRect.y + pendingRect.h]);

            const x0 = Math.min(p0[0], p1[0]);
            const y0 = Math.min(p0[1], p1[1]);
            const x1 = Math.max(p0[0], p1[0]);
            const y1 = Math.max(p0[1], p1[1]);

            let color: string | undefined;
            if (fill.rgb) color = hexFromRgb(fill.rgb[0], fill.rgb[1], fill.rgb[2]);
            else if (typeof fill.gray === "number") color = hexFromGray(fill.gray);

            const pageRect = viewport.viewBox;
            const pw = pageRect[2] - pageRect[0];
            const ph = pageRect[3] - pageRect[1];
            const wv = x1 - x0;
            const hv = y1 - y0;

            if (wv >= 0.12 * pw && hv >= 0.12 * ph) {
              panels.push({
                page: p,
                bbox: [x0, y0, x1, y1],
                fillColor: color,
              });
            }

            pendingRect = null;
          }
          break;
        }

        default:
          break;
      }
    }
  }

  return panels;
}

// ---------- Column detection ----------

function detectColumns(
  blocks: TextBlock[],
  pageWidth: number,
  page: number,
): ColumnBand[] {
  const pageBlocks = blocks.filter((b) => b.page === page);
  if (pageBlocks.length === 0) return [];

  const centers = pageBlocks
    .map((b) => [0.5 * (b.bbox[0] + b.bbox[2]), b] as const)
    .sort((a, b) => a[0] - b[0]);

  const xs = centers.map((c) => c[0]);
  const gaps = [];

  for (let i = 0; i < xs.length - 1; i++) {
    gaps.push({ gap: xs[i + 1] - xs[i], idx: i });
  }

  gaps.sort((a, b) => b.gap - a.gap);
  const largest = gaps[0];

  if (largest && largest.gap > 0.08 * pageWidth) {
    const leftBlocks = centers.slice(0, largest.idx + 1).map((c) => c[1]);
    const rightBlocks = centers.slice(largest.idx + 1).map((c) => c[1]);

    const mk = (blk: TextBlock[]) => {
      const xMin = Math.min(...blk.map((b) => b.bbox[0]));
      const xMax = Math.max(...blk.map((b) => b.bbox[2]));
      const w = xMax - xMin;
      return {
        page,
        x_min: xMin,
        x_max: xMax,
        width: w,
        text_blocks: blk.length,
        coverage_ratio: pageWidth ? w / pageWidth : 0,
      } as ColumnBand;
    };

    const a = mk(leftBlocks);
    const b = mk(rightBlocks);
    return a.x_min <= b.x_min ? [a, b] : [b, a];
  }

  const xMin = Math.min(...pageBlocks.map((b) => b.bbox[0]));
  const xMax = Math.max(...pageBlocks.map((b) => b.bbox[2]));
  const w = xMax - xMin;

  return [{
    page,
    x_min: xMin,
    x_max: xMax,
    width: w,
    text_blocks: pageBlocks.length,
    coverage_ratio: pageWidth ? w / pageWidth : 0,
  }];
}

// ---------- Section parsing ----------

function splitSections(blocks: TextBlock[]) {
  const headings = [
    "profile",
    "summary",
    "skills",
    "experience",
    "work experience",
    "education",
    "certifications",
    "projects",
  ];

  const buckets = new Map<string, TextBlock[]>();
  headings.forEach((h) => buckets.set(h, []));
  const other: TextBlock[] = [];

  const isHeading = (tb: TextBlock): string | null => {
    const txt = normText(tb.text).replace(/:$/, "").toLowerCase();
    const tSimple = txt.replace(/[^a-z ]/g, "");

    for (const h of headings) {
      if (tSimple === h) return h;
      if (tSimple.startsWith(h) || tSimple.endsWith(h)) return h;
    }
    return null;
  };

  let current: string | null = null;

  for (const tb of [...blocks].sort((a, b) =>
    a.page === b.page
      ? b.bbox[1] - a.bbox[1] || a.bbox[0] - b.bbox[0]
      : a.page - b.page,
  )) {
    const h = isHeading(tb);
    if (h) {
      current = h;
      continue;
    }
    if (current) {
      buckets.get(current)!.push(tb);
    } else {
      other.push(tb);
    }
  }

  (buckets as any).set("other", other);
  return buckets;
}

function extractContact(raw: string) {
  const email = EMAIL_RE.exec(raw)?.[0] ?? null;
  const phone = normText(PHONE_RE.exec(raw)?.[0] ?? "") || null;
  let location: string | null = null;

  for (const line of raw.split(/\r?\n/).slice(0, 10)) {
    if (/\b[A-Z][a-zA-Z]+,\s?[A-Z]{2}\b/.test(line)) {
      location = normText(line);
      break;
    }
  }

  return { email, phone, location };
}

function parseBullets(text: string): string[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  let acc: string[] = [];

  for (const l of lines) {
    if (/^[•\-\–\—\u2022]/.test(l)) {
      if (acc.length) out.push(acc.join(" "));
      out.push(l.replace(/^[•\-\–\—\u2022]\s*/, ""));
      acc = [];
    } else {
      acc.push(l);
    }
  }

  if (acc.length) out.push(acc.join(" "));
  return out;
}

function parseSkills(blocks: TextBlock[]): string[] {
  const blob = blocks.map((b) => b.text).join(" ");
  const raw = blob.split(/[•\u2022\|\-,/;]\s*|\s{2,}/);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const s of raw
    .map((x) => x.trim())
    .filter((x) => x && x.length <= 60)) {
    const key = s.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(s);
    }
  }

  return out;
}

function parseEducation(blocks: TextBlock[]) {
  const edus: any[] = [];

  for (const b of blocks) {
    const lines = b.text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;

    const entry: any = { school: lines[0], details: [], dates: null };

    for (const l of lines.slice(1)) {
      if (/\b(20\d{2}|19\d{2})\b/.test(l)) entry.dates = l;
      else entry.details.push(l);
    }

    edus.push(entry);
  }

  return edus;
}

function parseExperience(blocks: TextBlock[]) {
  const combined = blocks.map((b) => b.text).join("\n");
  const parts = combined.split(/\n{2,}/);
  const jobs: any[] = [];

  for (const p of parts) {
    const lines = p.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;

    const header = lines[0];
    const dates = DATE_RANGE_RE.exec(p)?.[0] ?? null;

    const job: any = {
      company: null,
      title: null,
      location: null,
      dates,
      highlights: lines.length > 1
        ? parseBullets(lines.slice(1).join("\n"))
        : [],
    };

    const headerSep = header.includes("—")
      ? "—"
      : header.includes(" - ")
      ? " - "
      : null;

    if (headerSep) {
      const [left, right] = header.split(headerSep).map((s) => s.trim());
      if (
        /(consultant|manager|specialist|associate|engineer|director|lead|analyst|rep|advisor)/i.test(
          left,
        )
      ) {
        job.title = left;
        job.company = right;
      } else {
        job.company = left;
        job.title = right;
      }
    } else {
      if (
        /(consultant|manager|specialist|associate|engineer|director|lead|analyst|rep|advisor)/i.test(
          header,
        )
      ) {
        job.title = header;
      } else {
        job.company = header;
      }
    }

    const loc = lines
      .slice(0, 2)
      .find((l) => /\b[A-Z][a-zA-Z]+,\s?[A-Z]{2}\b/.test(l));
    if (loc) job.location = loc;

    jobs.push(job);
  }

  return jobs;
}

// ---------- Public API ----------

export async function parseResumePdf(
  pdfData: Uint8Array,
  opts: { detectColors?: boolean } = {},
): Promise<ParsedResult> {
  const detectColors = !!opts.detectColors;

  const { blocks, pageSizes } = await extractTextBlocks(pdfData);
  const panels = detectColors ? await extractPanels(pdfData) : [];

  const pages = Object.keys(pageSizes)
    .map((n) => Number(n))
    .sort((a, b) => a - b);

  const layout = pages.map((page) => {
    const { width, height } = pageSizes[page];
    const pagePanels = panels.filter((p) => p.page === page);
    const columns = detectColumns(blocks, width, page);

    return {
      page,
      size: { width, height },
      columns,
      background_panels: pagePanels,
    };
  });

  const raw_text = blocks
    .slice()
    .sort((a, b) =>
      a.page === b.page
        ? b.bbox[1] - a.bbox[1] || a.bbox[0] - b.bbox[0]
        : a.page - b.page,
    )
    .map((b) => b.text)
    .join("\n");

  const buckets = splitSections(blocks);

  const summaryBlocks = (buckets.get("summary")?.length
    ? buckets.get("summary")
    : buckets.get("profile")) ?? [];

  const summary = summaryBlocks && summaryBlocks.length
    ? normText(summaryBlocks.map((b) => b.text).join(" "))
    : null;

  const skills = parseSkills(buckets.get("skills") ?? []);
  const education = parseEducation(buckets.get("education") ?? []);
  const experience = parseExperience(
    (buckets.get("experience")?.length
      ? buckets.get("experience")
      : buckets.get("work experience")) ?? [],
  );
  const contact = extractContact(raw_text);

  return {
    metadata: {
      pages: pages.length,
      page_sizes: Object.fromEntries(
        pages.map((p) => [p, pageSizes[p]]),
      ),
    },
    layout,
    content: {
      raw_text,
      blocks,
      sections: {
        contact,
        summary,
        skills,
        experience,
        education,
      },
    },
  };
}