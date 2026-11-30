// The three charts of "now": one line with its area, on a grid, like Agent Usage's weekly charts.
// A chart's shapes are made once for its data, its range and its size, in a task (the view's
// shape() and build()): making them on every draw fills the memory all mods share. No import of
// `window` from "herdr" here: `window.paint_path` is the engine's own global.

import { div, PathBuilder, Background } from "gpui-kit";
import * as M from "./model.js";
import { MONO, LABEL, fade } from "./ui.js";

export const AXIS_W = 40, AXIS_B = 20, CHART_T = 6, CHART_R = 8;
const textW = (s, size) => s.length * size * 0.56;

/** The plot's box and its scales for a timeline `tl`, a size and the values `lo` to `hi`. */
export function scales(tl, size, lo, hi) {
  const x0 = AXIS_W, x1 = Math.max(x0 + 10, size.width - CHART_R);
  const y0 = CHART_T, y1 = Math.max(y0 + 10, size.height - AXIS_B);
  const span = Math.max(1, (tl.end ?? 1) - (tl.start ?? 0));
  const x = (ts) => x0 + ((ts - tl.start) / span) * (x1 - x0);
  const y = (v) => y1 - (Math.max(lo, Math.min(hi, v)) - lo) / Math.max(1e-9, hi - lo) * (y1 - y0);
  return { x0, x1, y0, y1, x, y };
}

/** The shapes: the area under each run, the runs' line, the grid at the quarters, the limit. */
export function shapes(tl, size, { lo, hi, limit = null }) {
  const { x0, x1, y0, y1, x, y } = scales(tl, size, lo, hi);
  const line = PathBuilder.stroke(1.5);
  const areas = [];
  for (const run of tl.runs) {
    const pts = run.map(([ts, v]) => [Math.max(x0, x(ts)), y(v)]);
    if (pts.length === 1) pts.push([Math.min(x1, pts[0][0] + 1.5), pts[0][1]]);
    line.move_to(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) line.line_to(pts[i][0], pts[i][1]);
    areas.push(PathBuilder.fill().add_polygon([...pts, [pts[pts.length - 1][0], y1], [pts[0][0], y1]], true).build());
  }
  const grid = PathBuilder.stroke(1);
  for (const f of [0.25, 0.5, 0.75]) { const gy = Math.round(y1 - f * (y1 - y0)) + 0.5; grid.move_to(x0, gy).line_to(x1, gy); }
  const top = PathBuilder.stroke(1).move_to(x0, y0 + 0.5).line_to(x1, y0 + 0.5).dash_array([2, 3]).build();
  const lim = limit !== null && limit > lo && limit < hi
    ? PathBuilder.stroke(1).move_to(x0, Math.round(y(limit)) + 0.5).line_to(x1, Math.round(y(limit)) + 0.5).dash_array([3, 3]).build() : null;
  return { line: tl.runs.length ? line.build() : null, areas, grid: grid.build(), top, limit: lim };
}

/**
 * Draws one chart. `spec`: { id, tl, size, lo, hi, limit, color, axis: (v) => text, value: (v) => text,
 * hours }. `p`: its shapes (null until made). `hover`: the pointer's moment (seconds) or null,
 * shared by the three charts; `onHover(ts | null, cx)` moves it.
 */
export function chart(t, spec, p, hover, onHover, zoom) {
  const { id, tl, size, lo, hi, limit, color, axis, value, hours } = spec;
  const box = div().id(id).w(size.width).h(size.height).flex_none().relative();
  const { x0, x1, y0, y1, x, y } = scales(tl, size, lo, hi);
  const full = (path, paint) => window.paint_path(path, paint).absolute().top(0).left(0).size_full();
  const label = (v, text) => box.child(div().absolute().left(0).top(y(v) - 8).w(AXIS_W - 8).whitespace_nowrap().text_right().text_size(LABEL).text_color(t.dim).font_family(MONO).child(text));
  box.child(div().absolute().left(x0).top(y1).w(x1 - x0).h(1).bg(t.border));
  label(hi, axis(hi));
  label((lo + hi) / 2, axis((lo + hi) / 2));
  if (tl.end === null || !p) {
    if (tl.end === null) box.child(div().absolute().left(x0).top(y0).w(x1 - x0).h(y1 - y0).flex().items_center().justify_center().text_size(LABEL).text_color(t.dim).child("No data yet"));
    return box;
  }
  box.child(full(p.grid, fade(t.border, 0.6)));
  box.child(full(p.top, t.border));
  // The time marks: a tick, and its name to the right of it where there is room.
  let lastLabel = -Infinity;
  for (const k of M.timeTicks(tl.start, tl.end)) {
    const kx = x(k.at);
    box.child(div().absolute().left(kx).top(y1).w(1).h(5).bg(t.border));
    if (kx - lastLabel < textW(k.label, LABEL) + 14 || x1 - kx < textW(k.label, LABEL) + 6) continue;
    lastLabel = kx;
    box.child(div().absolute().left(kx + 4).top(y1 + 4).text_size(LABEL).text_color(t.dim).whitespace_nowrap().child(k.label));
  }
  for (const a of p.areas) box.child(full(a, Background.solid(color).opacity(0.3)));
  if (p.limit) {
    box.child(full(p.limit, fade(t.ansi1, 0.8)));
    box.child(div().absolute().right(size.width - x1).top(y(limit) - 16).text_size(LABEL).text_color(fade(t.ansi1, 0.9)).whitespace_nowrap().child(`limit ${axis(limit)}`));
  }
  if (p.line) box.child(full(p.line, color));
  // Now: the dot at the last reading.
  if (tl.last) box.child(div().absolute().left(x(tl.last[0]) - 3.5).top(y(tl.last[1]) - 3.5).size(7).rounded(3.5).bg(t.foreground));
  // The pointer's moment: a hairline on every chart, and this chart's reading there.
  if (hover !== null && hover >= tl.start && hover <= tl.end) {
    const at = M.valueAt(tl, hover);
    const hx = x(hover);
    box.child(div().absolute().left(hx).top(y0).w(1).h(y1 - y0).bg(t.muted));
    if (at && Math.abs(at[0] - hover) <= (tl.end - tl.start) / 40) {
      box.child(div().absolute().left(x(at[0]) - 3).top(y(at[1]) - 3).size(6).rounded(3).bg(color));
      const text = `${M.tickTime(at[0], hours)}  ${value(at[1])}`;
      const left = hx > (x0 + x1) / 2;
      const tag = div().absolute().top(y0 + 2).px(6).py(2).rounded(4).bg(t.popover).border(1).border_color(t.border).text_size(LABEL).font_family(MONO).whitespace_nowrap().child(text);
      box.child(left ? tag.right(size.width - hx + 6) : tag.left(hx + 6));
    }
  }
  const bucket = Math.max(1, (tl.end - tl.start) / 120);
  return box.on_mouse_move((e, cx) => {
    const lx = (e.local_position?.x ?? 0) / zoom;
    const ts = tl.start + ((lx - x0) / (x1 - x0)) * (tl.end - tl.start);
    // Snapped, so the dialog is drawn again only when the moment changes.
    onHover(ts < tl.start || ts > tl.end ? null : tl.start + Math.round((ts - tl.start) / bucket) * bucket, cx);
  }).on_hover((on, cx) => { if (!on) onHover(null, cx); });
}
