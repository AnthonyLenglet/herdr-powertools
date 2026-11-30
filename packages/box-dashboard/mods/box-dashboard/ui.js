// The parts of the dialog, in the vocabulary of Agent Usage (its main.js): the same type sizes, row
// height and padding, words in the app's UI font and every figure in MONO, right-aligned in a
// column of a fixed width, so the figures of a list line up. Colors come from theme() and from the
// levels: green, amber, red (levelColor in agent-usage's limits.js).

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";

export const MONO = "Geist Mono";
export const LABEL = 11.5, BODY = 13, SECTION = 15, FIGURE = 20, HEADLINE = 28;
export const ROW_H = 20, PAD = 24, HEAD_H = 44, GAP = 36;
export const SPINNER = "mods/box-dashboard/spinner.svg";
// The charts' colors: Agent Usage's palette (told apart by color-blind eyes on the dialog's surface).
export const BLUE = "#5b8def", VIOLET = "#8b7cf6", ORANGE = "#e3814f";

export const icon = (name) => `mods/box-dashboard/${name}.svg`;

/** A color with its alpha multiplied: "#rrggbb" or "#rrggbbaa". */
export function fade(c, a) {
  if (typeof c !== "string" || !c.startsWith("#") || (c.length !== 7 && c.length !== 9)) return c;
  const base = c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1;
  const v = Math.round(Math.max(0, Math.min(1, base * a)) * 255).toString(16);
  return c.slice(0, 7) + (v.length < 2 ? "0" + v : v);
}

/** A level's color: "ok" green, "warn" amber, "bad" red, anything else dim. */
export function lvlColor(t, lvl) {
  return lvl === "ok" ? t.ansi2 : lvl === "warn" ? t.ansi3 : lvl === "bad" ? t.ansi1 : t.dim;
}

/** A round mark: a level's, or a given color's. A bad one pulses. */
export function dot(t, lvl, { size = 8, color = null, pulse = false } = {}) {
  const el = div().size(size).rounded(size / 2).flex_none().bg(color ?? lvlColor(t, lvl));
  return pulse ? el.loop("opacity", { from: 0.35, to: 1, period: 1600 }) : el;
}

/**
 * A list's title on a tab: 15 px semibold, a note right after it (a string, or `{ text, lvl }` in
 * that level's color), and at the row's end the names of the figure columns or a control.
 */
export function head(t, text, note = null, right = null) {
  const el = h_flex().flex_none().h(24).mb(6).gap(9).items_center()
    .child(div().flex_none().text_size(SECTION).font_semibold().child(text));
  const n = note && typeof note === "object" ? note : { text: note, lvl: null };
  if (n.text) el.child(div().min_w(0).pt(2).truncate().text_size(LABEL).text_color(n.lvl === "warn" || n.lvl === "bad" ? lvlColor(t, n.lvl) : t.dim).child(n.text));
  el.child(div().flex_1());
  if (typeof right === "string") el.child(div().flex_none().pt(2).text_size(LABEL).text_color(t.dim).child(right));
  else if (right) el.child(right);
  return el;
}

/** A list's name inside a column: 13 px semibold, a dim note after it, something at the right. */
export function sub(t, text, note = null, right = null) {
  const el = h_flex().flex_none().h(ROW_H).mb(2).gap(8).items_center().text_size(BODY)
    .child(div().flex_none().font_semibold().child(text));
  if (note) el.child(div().flex_none().text_size(LABEL).text_color(t.dim).child(note));
  el.child(div().flex_1());
  if (typeof right === "string") el.child(div().flex_none().text_size(LABEL).text_color(t.dim).child(right));
  else if (right) el.child(right);
  return el;
}

/** A figure at a row's end: MONO, right-aligned, `w` wide. */
export function fig(t, text, w, color = null) {
  return div().w(w).flex_none().text_right().whitespace_nowrap().font_family(MONO).text_color(color ?? t.foreground).child(text ?? "");
}

/** A word at a row's end: the UI font, right-aligned, `w` wide (figures use fig()). */
export function word(t, text, w, color = null) {
  return div().w(w).flex_none().text_right().truncate().text_size(LABEL).text_color(color ?? t.muted).child(text ?? "");
}

/**
 * One 20 px row: a mark, the name, dim words after it, then the cells at its end (figures, tracks,
 * links: all of fixed widths, so rows line up). `tip`: the whole text when it is cut.
 */
export function row(t, id, { mark = null, name, words = null, cells = [], tip = null, nameColor = null, onClick = null, mono = false, nameW = null }) {
  const lead = h_flex().flex_1().min_w(0).gap(8).items_center();
  if (mark) lead.child(mark);
  // The name keeps its room and is cut last: the dim words after it give way first.
  // `nameW`: a name column of that width, for a table whose words should start in one line.
  lead.child(div().min_w(0).truncate().text_color(nameColor ?? t.foreground).when(mono, (d) => d.font_family(MONO))
    .when(Boolean(nameW), (d) => d.w(nameW).flex_none())
    .when(!nameW && !words, (d) => d.flex_1()).when(!nameW && Boolean(words), (d) => d.flex_shrink_0().max_w("100%")).child(name));
  if (words) lead.child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(words));
  let el = h_flex().id(id).flex_none().h(ROW_H).gap(8).px(6).mx(-6).items_center().rounded(4).text_size(BODY)
    .hover((st) => st.bg(t.hover))
    .child(lead);
  if (tip) el = el.tooltip(tip);
  if (onClick) el = el.cursor_pointer().on_click(onClick);
  for (const c of cells) if (c) el.child(c);
  return el;
}

/**
 * A quiet text button at a row's end or in a title (Agent Usage's "Hide names"). `w`: a fixed
 * width, so a column of them lines up. `armed`: asks once more, in red, with a "?".
 */
export function link(t, id, label, onClick, { w = null, armed = false, busy = false, tip = null, color = null, on = false } = {}) {
  let el = h_flex().id(id).flex_none().h(18).px(6).items_center().justify_center().rounded(4).text_size(LABEL).whitespace_nowrap()
    .text_color(armed ? t.ansi1 : color ?? (on ? t.foreground : t.muted));
  if (w) el = el.w(w);
  if (on) el = el.bg(t.selected);
  if (tip) el = el.tooltip(tip);
  if (busy) return el.child(svg(SPINNER).size(11).text_color(t.working).spin(900));
  return el.cursor_pointer()
    .hover((st) => st.bg(t.hover).text_color(armed ? t.ansi1 : t.foreground))
    .on_click((e, cx) => { cx.stop_propagation(); onClick(e, cx); })
    .child(armed ? `${label}?` : label);
}

/** An empty cell of a link's width, so a row without the link keeps its columns. */
export const gap = (w) => div().w(w).flex_none();

/** A 3 px track, `frac` of it filled (Agent Usage's barRow). */
export function track(t, frac, color = null, w = 44) {
  const f = Math.max(0, Math.min(1, Number(frac) || 0));
  return div().w(w).h(3).flex_none().rounded(1.5).bg(fade(t.border, 0.9))
    .child(div().h_full().rounded(1.5).w(Math.max(f > 0 ? 1 : 0, f * w)).bg(color ?? t.muted));
}

/** Agent Usage's range tabs: the chosen one on `selected`, each with its key after it. */
export function tabs(t, id, options, value, pick, keys = true) {
  return h_flex().flex_none().gap(2).items_center().children(options.map(([v, label], i) => {
    const on = v === value;
    return h_flex().id(`${id}-${v}`).gap(5).px(9).py(3).rounded(5).text_size(BODY).cursor_pointer()
      .text_color(on ? t.foreground : t.muted)
      .when(on, (d) => d.bg(t.selected))
      .when(!on, (d) => d.hover((st) => st.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => pick(v, cx))
      .child(div().child(label))
      .when(keys, (d) => d.child(div().text_size(LABEL).text_color(t.dim).child(String(i + 1))));
  }));
}

/**
 * The dialog's tabs: Agent Usage's range tabs, each with its digit key, and before the key what
 * waits there (`marks[v]`: `{ lvl, text? }`): a dot in the level's color, or a count.
 */
export function sections(t, id, options, value, pick, marks = {}) {
  return h_flex().flex_none().gap(2).items_center().children(options.map(([v, label], i) => {
    const on = v === value;
    const m = marks[v] && marks[v].lvl !== "ok" ? marks[v] : null;
    return h_flex().id(`${id}-${v}`).gap(6).px(10).py(4).rounded(5).items_center().text_size(BODY).cursor_pointer()
      .text_color(on ? t.foreground : t.muted)
      .when(on, (d) => d.bg(t.selected))
      .when(!on, (d) => d.hover((st) => st.bg(t.hover).text_color(t.foreground)))
      .on_click((_e, cx) => pick(v, cx))
      .child(div().child(label))
      .when(Boolean(m) && !m?.text, (d) => d.child(dot(t, m.lvl, { size: 6 })))
      .when(Boolean(m?.text), (d) => d.child(div().text_size(LABEL).font_family(MONO).text_color(lvlColor(t, m.lvl)).child(String(m.text))))
      .child(div().text_size(LABEL).text_color(t.dim).child(String(i + 1)));
  }));
}

/** The line that unfolds a list ("8 more"). */
export function more(t, id, text, onClick) {
  return div().id(id).flex_none().h(ROW_H).px(6).mx(-6).rounded(4).flex().items_center().cursor_pointer().text_size(LABEL).text_color(t.muted)
    .hover((st) => st.bg(t.hover).text_color(t.foreground))
    .on_click(onClick)
    .child(text);
}

/** A dim line where a list has nothing. */
export function none(t, text) {
  return div().flex_none().h(ROW_H).flex().items_center().text_size(BODY).text_color(t.dim).child(text);
}
