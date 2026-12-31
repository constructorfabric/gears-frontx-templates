import { expect, test, type Page } from '@playwright/test';

type Point = [number, number];
type Box = { left: number; top: number; right: number; bottom: number };
type ChartCase = { id: string; kind: 'cartesian' | 'radar'; width: number; height: number; payload: Record<string, unknown> };
type SpecCase = ChartCase & { expected: number; legendCount: number };
type Label = { text: string; corners: Point[]; rotation: number };
type Measured = { id: string; error?: string; surface?: Box; labels?: Label[]; legend?: { text: string; corners: Point[] }[] };
// A line box is taller than its letters, and two labels one over the other may share the 1 px gap of the line.
const TOLERANCE = 1;
// At least this share of a test's cases must draw every label. It stays well under what the page draws with
// the kit font, so another font passes, while labels that vanish below the largest size still fail.
const FULL_LABEL_SHARE = 0.25;
const GROUP_SIZE = 30;
const SETTLE_FRAMES = 120;
const STABLE_FRAMES = 3;
const CAPITAL = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'GOLF', 'HOTEL', 'INDIA', 'JULIET', 'KILO', 'LIMA'];
const CJK = ['木雲', '石風', '山月光', '川花雪', '白森海鳥', '青谷春水', '朝霧星川光', '夕空森雨音', '山桜花谷雪風', '海鳥月夜春水', '白石青葉山風月', '森雨島花海鳥谷雪'];
/** Every width with every height, in steps small enough that a label a few pixels too long meets a chart that shows it. */
const sizes = (widths: [from: number, to: number, step: number], heights: number[]): [number, number][] =>
  Array.from({ length: Math.floor((widths[1] - widths[0]) / widths[2]) + 1 }, (_, index) => widths[0] + index * widths[2]).flatMap((width) => heights.map((height): [number, number] => [width, height]));
const RADAR_SIZES = sizes([320, 700, 20], [180, 240, 300, 360, 400]);
const LEGEND_RADAR_SIZES = sizes([360, 760, 100], [200, 220, 240, 260, 280, 300, 320, 340, 360, 400, 440]);
const CJK_RADAR_SIZES = sizes([320, 760, 20], [200, 300, 440]);
const COLUMN_SIZES = sizes([360, 840, 40], [200, 440]);
const TURNED_SIZES = sizes([520, 760, 20], [280, 320, 360]);
const quote = (text: string) => JSON.stringify(text);
const px = (value: number) => `${value.toFixed(1)} px`;
const caseProblems = (item: SpecCase, problems: string[]) => `case ${item.id} at ${item.width}x${item.height}: ${problems.join('; ')}`;

/** The smallest overlap of two convex polygons along their edge normals, in pixels; 0 when they do not overlap. */
function overlapDepth(a: Point[], b: Point[]): number {
  let depth = Infinity;
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i += 1) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (!length) continue;
    const axis: Point = [-(y2 - y1) / length, (x2 - x1) / length];
    const project = (points: Point[]) => points.map(([x, y]) => x * axis[0] + y * axis[1]);
    const pa = project(a), pb = project(b);
    const overlap = Math.min(Math.max(...pa), Math.max(...pb)) - Math.max(Math.min(...pa), Math.min(...pb));
    if (overlap <= 0) return 0;
    depth = Math.min(depth, overlap);
  }
  return depth === Infinity ? 0 : depth;
}
function edgeOverflows(label: Label, surface: Box): [string, number][] {
  const xs = label.corners.map(([x]) => x), ys = label.corners.map(([, y]) => y);
  return ([
    ['left', surface.left - Math.min(...xs)],
    ['right', Math.max(...xs) - surface.right],
    ['top', surface.top - Math.min(...ys)],
    ['bottom', Math.max(...ys) - surface.bottom],
  ] as [string, number][]).filter(([, amount]) => amount > TOLERANCE);
}
const radarCase = (id: string, axes: string[], width: number, height: number, series: (string | null)[] = [null], legend?: 'bottom' | 'right'): SpecCase => ({
  id, kind: 'radar', width, height, expected: axes.length, legendCount: legend && series.length > 1 ? series.length : 0,
  payload: { render: legend ? { legend_position: legend } : {}, data: { points: axes.flatMap((axis, index) => series.map((name, seriesIndex) => ({ axis, series: name, value: 1 + ((index + seriesIndex) % 9) }))) } },
});
const columnCase = (id: string, categories: string[], width: number, height: number, options: { legend?: 'none' | 'right'; secondary?: boolean; angle?: 'auto' } = {}): SpecCase => {
  const legend = options.legend ?? 'none', names = legend === 'right' ? ['WEB', 'API'] : ['VALUE'];
  const render: Record<string, unknown> = {
    legend_position: legend,
    x_axis: { tick_labels: 'every', ...(options.angle ? { tick_angle: options.angle } : {}) },
    series: names.map((name, index) => ({ name, type: options.secondary && index === 1 ? 'line' : 'bar', ...(options.secondary && index === 1 ? { y_axis: 'secondary' } : {}) })),
  };
  if (options.secondary) render.y_axis_secondary = { unit: '%' };
  return { id, kind: 'cartesian', width, height, expected: categories.length, legendCount: legend === 'right' ? names.length : 0, payload: { render, data: { series: names.map((name, index) => ({ name, points: categories.map((x, at) => ({ x, y: 1 + ((at + index * 2) % 7) })) })) } } };
};
/** Draws the cases in groups, waits for fonts and stable label boxes, and reads every label and box in one evaluate per group. */
async function measureCases(page: Page, cases: SpecCase[]): Promise<Measured[]> {
  const out: Measured[] = [];
  for (let start = 0; start < cases.length; start += GROUP_SIZE) {
    const group = cases.slice(start, start + GROUP_SIZE);
    const charts = group.map(({ id, kind, width, height, payload }) => ({ id, kind, width, height, payload }));
    const ids = group.map((item) => item.id);
    const measured = await page.evaluate(async ({ charts, ids, stableFrames, settleFrames }) => {
      const selector = '.recharts-polar-angle-axis-tick-value, .recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value';
      const textOf = (node: Node): string =>
        [...node.childNodes].map((child) => (child.nodeType === Node.TEXT_NODE ? child.textContent ?? '' : child instanceof Element && child.tagName.toLowerCase() !== 'title' ? textOf(child) : '')).join('');
      const cornersOf = (element: SVGGraphicsElement): [number, number][] => {
        const box = element.getBBox(), ctm = element.getScreenCTM();
        if (!ctm) return [];
        return [[box.x, box.y], [box.x + box.width, box.y], [box.x + box.width, box.y + box.height], [box.x, box.y + box.height]].map(([x, y]) => {
          const point = new DOMPoint(x, y).matrixTransform(ctm);
          return [point.x, point.y];
        });
      };
      const rootOf = (id: string) => document.querySelector(`[data-case="${id}"]`);
      const read = (root: Element) => {
        const rect = root.querySelector('svg.recharts-surface')!.getBoundingClientRect();
        const labels = [...root.querySelectorAll(selector)].flatMap((label) => {
          const text = textOf(label);
          if (!text.trim()) return [];
          const ctm = (label as SVGGraphicsElement).getScreenCTM();
          return [{ text, corners: cornersOf(label as SVGGraphicsElement), rotation: ctm ? (Math.atan2(ctm.b, ctm.a) * 180) / Math.PI : 0 }];
        });
        const legend: { text: string; corners: [number, number][] }[] = [];
        const list = root.querySelector('.recharts-legend-wrapper')?.firstElementChild;
        if (list) for (const item of Array.from(list.children)) {
          const style = getComputedStyle(item);
          const box = item.getBoundingClientRect();
          if (style.display === 'none' || style.visibility === 'hidden' || box.width <= 0 || box.height <= 0) continue;
          legend.push({ text: (item.textContent ?? '').trim(), corners: [[box.left, box.top], [box.right, box.top], [box.right, box.bottom], [box.left, box.bottom]] });
        }
        return { surface: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }, labels, legend };
      };
      const signature = () => {
        if (document.querySelectorAll('[data-case]').length !== ids.length) return null;
        const parts: string[] = [];
        for (const id of ids) {
          const root = rootOf(id);
          if (!root?.querySelector('svg.recharts-surface')) return null;
          parts.push(JSON.stringify(read(root)));
        }
        return parts.join('|');
      };
      (window as unknown as { showCharts: (next: unknown[]) => void }).showCharts(charts);
      await document.fonts.ready;
      let previous: string | null = null;
      let stable = 0;
      for (let frame = 0; frame < settleFrames; frame += 1) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const next = signature();
        if (next !== null && next === previous) stable += 1; else { stable = 0; previous = next; }
        if (stable >= stableFrames) break;
      }
      if (stable < stableFrames) throw new Error(`charts did not settle: label texts and positions did not stay equal for ${stableFrames} animation frames within ${settleFrames} frames for ${ids.length} cases`);
      return ids.map((id) => (rootOf(id) ? { id, ...read(rootOf(id)!) } : { id, error: 'the case is not drawn' }));
    }, { charts, ids, stableFrames: STABLE_FRAMES, settleFrames: SETTLE_FRAMES });
    out.push(...measured);
  }
  return out;
}
/** Checks every case, collects all failures, and asserts once so every wrong case is listed. */
async function checkCases(page: Page, cases: SpecCase[], requireTurned45 = false) {
  const measured = await measureCases(page, cases);
  const byId = new Map(measured.map((item) => [item.id, item]));
  const maxWidth = Math.max(...cases.map((item) => item.width)), maxHeight = Math.max(...cases.map((item) => item.height));
  const wrong: string[] = [];
  const fullSizes = new Map<number, { atLargest: number; below: Set<string> }>();
  let drawn = 0, turned45 = false, fullCases = 0;
  for (const item of cases) {
    const result = byId.get(item.id);
    const problems: string[] = [];
    if (!result || result.error || !result.surface || !result.labels || !result.legend) {
      problems.push(result?.error ?? 'the case did not report its labels and boxes');
    } else {
      const { labels, surface, legend } = result;
      drawn += labels.length;
      const full = labels.length === item.expected;
      if (full) fullCases += 1;
      const atLargest = item.width === maxWidth && item.height === maxHeight;
      const sizes = fullSizes.get(item.expected) ?? { atLargest: 0, below: new Set<string>() };
      if (full) {
        if (atLargest) sizes.atLargest += 1;
        else if (item.width <= maxWidth && item.height <= maxHeight) sizes.below.add(`${item.width}x${item.height}`);
      }
      fullSizes.set(item.expected, sizes);
      for (const label of labels) if (Math.abs(Math.abs(label.rotation) - 45) < 0.5) turned45 = true;
      for (let first = 0; first < labels.length; first += 1) for (let second = first + 1; second < labels.length; second += 1) {
        const depth = overlapDepth(labels[first].corners, labels[second].corners);
        if (depth > TOLERANCE) problems.push(`label ${quote(labels[first].text)} overlaps label ${quote(labels[second].text)} by ${px(depth)}`);
      }
      for (const label of labels) {
        for (const [edge, amount] of edgeOverflows(label, surface)) problems.push(`label ${quote(label.text)} passes the ${edge} edge of svg.recharts-surface by ${px(amount)}`);
        for (const entry of legend) {
          const depth = overlapDepth(label.corners, entry.corners);
          if (depth > TOLERANCE) problems.push(`label ${quote(label.text)} covers legend item ${quote(entry.text)} by ${px(depth)}`);
        }
      }
      if (item.legendCount > 0) {
        if (legend.length !== item.legendCount) problems.push(`expected ${item.legendCount} legend items with non-empty boxes, found ${legend.length}`);
        for (const entry of legend) {
          const xs = entry.corners.map(([x]) => x), ys = entry.corners.map(([, y]) => y);
          if (Math.max(...xs) - Math.min(...xs) <= TOLERANCE || Math.max(...ys) - Math.min(...ys) <= TOLERANCE) problems.push(`legend item ${quote(entry.text)} has an empty box`);
        }
      }
      if (atLargest && !full) problems.push(`expected all ${item.expected} labels at the largest size, found ${labels.length}`);
    }
    if (problems.length) {
      const count = result?.labels ? ` (${result.labels.length} of ${item.expected} labels)` : '';
      wrong.push(`${caseProblems(item, problems)}${count}`);
    }
  }
  const labelsPerCase = cases.map((item) => `${item.id}=${byId.get(item.id)?.labels?.length ?? '?'}/${item.expected}`).join(', ');
  const share = cases.length ? fullCases / cases.length : 0;
  test.info().annotations.push({ type: 'full labels', description: `${fullCases} of ${cases.length} (${(share * 100).toFixed(1)}%)` });
  if (share < FULL_LABEL_SHARE) wrong.push(`only ${fullCases} of ${cases.length} cases (${(share * 100).toFixed(1)}%) drew every label, expected at least ${Math.round(FULL_LABEL_SHARE * 100)}%; labels per case: ${labelsPerCase}`);
  for (const [count, sizes] of fullSizes) {
    if (sizes.atLargest > 0 && sizes.below.size < 2) {
      const ofCount = cases.filter((item) => item.expected === count).map((item) => `${item.id}=${byId.get(item.id)?.labels?.length ?? '?'}/${item.expected}`).join(', ');
      wrong.push(`count ${count} drew every label at the largest size but at only ${sizes.below.size} smaller sizes, expected at least two; labels per case: ${ofCount}`);
    }
  }
  if (drawn === 0) wrong.push('no chart drew a label over the range');
  if (requireTurned45 && !turned45) wrong.push('no chart drew a label turned by 45 degrees over the range');
  expect(wrong).toEqual([]);
}
/** Every count with every size, the names sliced to the count. */
const gridCases = (prefix: string, counts: number[], range: [number, number][], names: string[], build: (id: string, slice: string[], width: number, height: number) => SpecCase) =>
  counts.flatMap((count) => range.map(([width, height]) => build(`${prefix}-${count}-${width}x${height}`, names.slice(0, count), width, height)));
test.beforeEach(async ({ page }) => {
  await page.goto('/'); await page.waitForFunction(() => Boolean((window as unknown as { chartsReady?: boolean }).chartsReady));
});

test('a radar with capital names and no legend keeps labels apart and inside the chart', async ({ page }) => {
  await checkCases(page, gridCases('a', [3, 5, 6, 8, 12], RADAR_SIZES, CAPITAL, (id, axes, w, h) => radarCase(id, axes, w, h)));
});
test('a radar with a legend at the bottom keeps labels clear of the legend', async ({ page }) => {
  await checkCases(page, gridCases('b-bottom', [5, 8, 12], LEGEND_RADAR_SIZES, CAPITAL, (id, axes, w, h) => radarCase(id, axes, w, h, ['WEB', 'API'], 'bottom')));
});
test('a radar with a legend at the right keeps labels clear of the legend', async ({ page }) => {
  await checkCases(page, gridCases('b-right', [5, 8, 12], LEGEND_RADAR_SIZES, CAPITAL, (id, axes, w, h) => radarCase(id, axes, w, h, ['WEB', 'API'], 'right')));
});
test('a radar with CJK names keeps labels apart and inside the chart', async ({ page }) => {
  await checkCases(page, gridCases('c', [3, 5, 6, 8, 12], CJK_RADAR_SIZES, CJK, (id, axes, w, h) => radarCase(id, axes, w, h)));
});
test('columns with capital category names keep labels apart and inside the chart', async ({ page }) => {
  await checkCases(page, gridCases('d', [3, 5, 8, 12], COLUMN_SIZES, CAPITAL, (id, names, w, h) => columnCase(id, names, w, h)));
});
test('columns with CJK category names keep labels apart and inside the chart', async ({ page }) => {
  await checkCases(page, gridCases('e', [3, 5, 6, 8], COLUMN_SIZES, CJK, (id, names, w, h) => columnCase(id, names, w, h)));
});
test('columns with a legend at the right keep labels clear', async ({ page }) => {
  await checkCases(page, gridCases('f-plain', [3, 5, 8], COLUMN_SIZES, CAPITAL, (id, names, w, h) => columnCase(id, names, w, h, { legend: 'right' })));
});
test('columns with a legend at the right and a secondary axis keep labels clear', async ({ page }) => {
  await checkCases(page, gridCases('f-secondary', [3, 5, 8], COLUMN_SIZES, CAPITAL, (id, names, w, h) => columnCase(id, names, w, h, { legend: 'right', secondary: true })));
});
test('columns whose labels stand at 45 degrees keep labels apart and inside the chart', async ({ page }) => {
  // 22 names of 40 characters turn to -45 around 640 px wide: level cuts them short while a turned label keeps its room.
  const names = Array.from({ length: 22 }, (_, index) => `segment-${String(index + 1).padStart(2, '0')}-long-name-`.padEnd(40, 'x'));
  const cases = TURNED_SIZES.map(([width, height]) => columnCase(`g-${width}x${height}`, names, width, height, { angle: 'auto' }));
  await checkCases(page, cases, true);
});
