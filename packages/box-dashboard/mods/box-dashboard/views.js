// The tabs of the dialog, one subject each: the overview (is anything wrong, what needs the person,
// the load), the projects (with the ports and the terminals of their work), the processes, the
// services, the upkeep and the logs. Each takes the view (`v`: its data and its actions), the theme
// and the layout from v.fit(). Every name on the screen goes through v.project(), v.machineName(),
// v.path(), where() or v.scrub(), so hide names covers the whole dialog.
//
// The overview only reads and leads: its rows go to the tab that shows their cause. The links that
// change something on the box are on the tabs, dim until the pointer is on them, and to the left of
// a row's figures: the figures end the row, under the names their list's title gives them.

import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { run, spaces } from "herdr";
import * as M from "./model.js";
import * as U from "./ui.js";
import * as A from "./alias.js";
import * as Ch from "./charts.js";

const { LABEL, BODY, FIGURE, HEADLINE, ROW_H, PAD, GAP, MONO } = U;
// In the order of M.TABS: the digit keys follow it.
export const TABS = [["overview", "Overview"], ["projects", "Projects"], ["processes", "Processes"], ["services", "Services"], ["upkeep", "Upkeep"], ["logs", "Logs"]];
const TAB_NAME = Object.fromEntries(TABS);
export const RANGES = [[1, "1 hour"], [24, "24 hours"], [168, "7 days"]];
export const SORTS = [["cpu", "Busiest"], ["mem", "Largest"]];
export const LOG_MODES = [["problems", "Warnings and errors"], ["all", "All lines"]];
const AGENT = { claude: "Claude Code", codex: "Codex" };
const VERDICT_TAB = { upkeep: "upkeep", connection: "services" };
const CHART_H = 180;
const TOP = 3; // the rows of a list under a chart
const PROCS_FIRST = 16, PROCS_MOST = 60;
const LOGS_FIRST = 30, LOGS_MOST = 200;
const pct = (x) => (x == null ? "…" : x < 10 ? `${x.toFixed(1)}%` : `${Math.round(x)}%`);
const between = () => div().flex_none().h(24);
const col3 = (lay) => v_flex().w(lay.colW).flex_none().min_w(0);
const col2 = (lay) => v_flex().w(lay.colW2).flex_none().min_w(0);
const across = (lay) => (lay.wide ? h_flex().items_start().gap(GAP) : v_flex().gap(24));
const page = () => v_flex().flex_none().px(PAD).pt(18).pb(22);
/** A link at a row's end that does something: dim until the pointer is on it. */
const act = (t, id, label, fn, o = {}) => U.link(t, id, label, fn, { color: t.dim, ...o });

/** Where a process or a listener runs: its project (and the folder in it), else its folder; "" at home. */
function where(v, cwd) {
  // A sandboxed program's folder is a /proc path, and a removed one says "(deleted)": no place to name.
  if (!cwd || cwd.startsWith("/proc/")) return "";
  cwd = cwd.replace(/ \(deleted\)$/, "");
  const data = M.val(v.state?.agents, "projects") || {};
  const proj = M.projectOf(cwd, data.items, data.dir);
  if (proj) return `${v.project(proj.name)}${v.hidden() ? "" : proj.rest}`;
  const p = v.path(cwd);
  return p === "~" ? "" : p;
}

// ---- overview: is anything wrong ---------------------------------------------------------------

function verdicts(v, t, lay, list) {
  const size = lay.wide ? (lay.W >= 1100 ? HEADLINE : 22) : 19;
  const el = (lay.wide ? h_flex() : v_flex()).flex_none().px(PAD).pt(16).pb(16).gap(lay.wide ? GAP : 10);
  const color = (lvl) => (lvl === "none" ? t.dim : U.lvlColor(t, lvl));
  for (const x of list) {
    const tab = VERDICT_TAB[x.id] ?? null;
    let note = h_flex().id(`bd-v-${x.id}`).min_w(0).gap(10).px(8).mx(-8).py(5).my(-5).rounded(6)
      .child(div().w(3).flex_none().self_stretch().rounded(1.5).bg(color(x.level)))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(size).line_height(1.15).font_semibold().text_color(x.level === "none" ? t.dim : t.foreground).child(v.scrub(x.one)))
        .when(Boolean(x.two), (d) => d.child(div().text_size(BODY).text_color(t.muted).truncate().child(v.scrub(x.two)))));
    if (tab) note = note.cursor_pointer().hover((st) => st.bg(t.hover)).tooltip(`Show ${TAB_NAME[tab]}`).on_click((_e, cx) => v.go(tab, cx));
    el.child(lay.wide ? note.flex_1() : note);
  }
  return el;
}

/** What needs the person, worst first: each row leads to the tab that shows its cause. */
function needsYou(v, t, rows) {
  const now = v.now();
  const unread = rows.some((r) => r.unread);
  const el = v_flex().flex_none().px(PAD).pb(18);
  el.child(U.head(t, "Needs you", rows.length ? String(rows.length) : null,
    unread ? U.link(t, "bd-alerts-read", "Mark alerts as read", () => v.markAlertsRead()) : null));
  if (!rows.length) {
    el.child(h_flex().flex_none().h(ROW_H).gap(8).items_center().child(U.dot(t, "ok", { size: 6 })).child(div().text_color(t.muted).child("Nothing. The box looks after itself.")));
  }
  rows.forEach((r, i) => el.child(U.row(t, `bd-need-${i}`, {
    mark: U.dot(t, r.lvl, { size: 6, pulse: Boolean(r.unread) }), name: v.scrub(r.what), words: v.scrub(r.step),
    onClick: r.tab ? (_e, cx) => v.go(r.tab, cx) : null,
    cells: [r.tab ? div().w(90).flex_none().text_right().text_size(LABEL).text_color(t.muted).child(`${TAB_NAME[r.tab]} ›`) : U.gap(90)] })));
  // What the box cleared by itself in the last day: the answer to "what was that notice?".
  for (const [i, a] of M.alerts(v.state).cleared.filter((c) => now - c.cleared_ts < 86400).slice(0, 2).entries()) {
    el.child(U.row(t, `bd-cl-${i}`, { mark: U.dot(t, "off", { size: 6 }), name: v.scrub(a.title), nameColor: t.muted, words: `cleared ${M.span(now - a.cleared_ts)} ago`, cells: [U.gap(90)] }));
  }
  return el;
}

// ---- overview: the load ------------------------------------------------------------------------

function chartColumn(v, t, lay, spec, list) {
  const size = { width: lay.colW, height: CHART_H };
  const p = v.shape(`chart|${v.historyVersion}|${spec.col}|${Math.round(size.width)}`, () => Ch.shapes(spec.tl, size, spec));
  const col = col3(lay);
  col.child(h_flex().flex_none().h(26).gap(8).items_end()
    .child(div().flex_none().pb(3).font_semibold().child(spec.name))
    .child(div().flex_1().min_w(0).pb(3).truncate().text_size(LABEL).text_color(t.dim).child(spec.note ?? ""))
    .child(h_flex().flex_none().gap(4).items_end()
      .child(div().text_size(FIGURE).line_height(1.1).font_family(MONO).text_color(spec.lvl ? U.lvlColor(t, spec.lvl) : t.foreground).child(spec.figure ?? "–"))
      .child(div().pb(3).text_size(LABEL).text_color(t.muted).child(spec.unit ?? ""))));
  col.child(div().pt(6).child(Ch.chart(t, { ...spec, id: `bd-chart-${spec.col}`, size, hours: v.hours }, p, v.hoverAt, (ts, cx) => v.hover(ts, cx), v.zoom())));
  return col.child(div().flex_none().h(10)).child(list);
}

/** The disks, the SSD and the battery as rows; `onClick` on each when given. */
function powerRows(v, t, { disksOnly = false, onClick = null } = {}) {
  const s = v.state, rows = [];
  const dLim = s.limits?.disk_percent || 90;
  for (const d of M.val(s.system, "disks") || []) {
    const l = M.level(d.percent, dLim - 10, dLim);
    rows.push(U.row(t, `bd-disk-${d.path}`, { name: d.path, mono: true, words: `${M.bytes(d.free)} free of ${M.bytes(d.total)}`, onClick,
      cells: [U.track(t, d.percent / 100, l ? U.lvlColor(t, l) : U.ORANGE), U.fig(t, `${Math.round(d.percent)}%`, 40, l ? U.lvlColor(t, l) : null)] }));
  }
  if (disksOnly) return rows;
  for (const [i, d] of (M.val(s.system, "smart") || []).entries()) {
    const bad = d.passed === false || d.media_errors > 0;
    const l = bad ? "bad" : M.level(d.percent_used, 70, 90);
    rows.push(U.row(t, `bd-ssd-${i}`, { name: "SSD wear",
      words: [d.passed === true ? "SMART passed" : d.passed === false ? "SMART failed" : "SMART unknown", M.has(d.bytes_written) ? `${(d.bytes_written / 1e12).toFixed(1)} TB written` : null,
        d.media_errors ? `${d.media_errors} media errors` : null].filter(Boolean).join(" · "),
      tip: v.hidden() ? null : `${d.model ?? ""}${d.power_on_hours ? ` · ${d.power_on_hours} hours on` : ""}`,
      cells: [U.track(t, (d.percent_used ?? 0) / 100, l ? U.lvlColor(t, l) : U.ORANGE), U.fig(t, M.has(d.percent_used) ? `${d.percent_used}%` : "–", 40, l ? U.lvlColor(t, l) : null)] }));
  }
  const b = M.val(s.system, "battery");
  if (b) {
    const l = b.ac === false ? (b.percent < 15 ? "bad" : b.percent < 30 ? "warn" : null) : null;
    rows.push(U.row(t, "bd-batt", { name: "Battery",
      words: [b.ac ? "on AC" : "on battery", b.limit_end ? `limit ${b.limit_start ? `${b.limit_start}–` : ""}${b.limit_end}%` : null, b.health ? `health ${Math.round(b.health)}%` : null, b.cycles ? `${b.cycles} cycles` : null].filter(Boolean).join(" · "),
      cells: [U.track(t, b.percent / 100, l ? U.lvlColor(t, l) : U.ORANGE), U.fig(t, `${b.percent}%`, 40, l ? U.lvlColor(t, l) : null)] }));
  }
  return rows;
}

function load(v, t, lay) {
  const s = v.state, h = v.history;
  const n = M.val(s.system, "now") || {};
  const host = M.val(s.system, "host") || {};
  const tLim = s.limits?.temp_celsius || 90;
  const tHi = Math.ceil((tLim + 5) / 20) * 20; // a round top, so the middle mark is round too
  const memTotal = n.mem_total ? n.mem_total / M.GiB : 32;
  const memPct = n.mem_total ? (100 * n.mem_used) / n.mem_total : null;
  const cpu = M.timeline(h, "cpu"), mem = M.timeline(h, "mem_used", (x) => x / M.GiB), temp = M.timeline(h, "temp_cpu");
  const peak = (tl, f) => (tl.peak === null ? "" : `peak ${f(tl.peak)}`);
  // The lists under the charts say what holds the load. They only lead to their tab.
  const top = (p, kind) => U.row(t, `bd-top-${kind}-${p.pid}`, { name: p.comm, words: where(v, p.cwd),
    onClick: (_e, cx) => v.go("processes", cx, { sort: kind }),
    cells: [kind === "cpu" ? U.fig(t, pct(p.cpu), 52, p.cpu >= 50 ? t.ansi3 : null) : U.fig(t, M.bytes(p.rss), 64)] });

  const busiest = v.procRows.filter((p) => p.cpu !== null).slice(0, TOP);
  const cpuList = v_flex().child(U.sub(t, "Busiest now", "last 10 s"));
  if (!busiest.length) cpuList.child(U.none(t, v.procRows.length ? "Measuring…" : "No reading yet."));
  for (const p of busiest) cpuList.child(top(p, "cpu"));

  const largest = [...v.procRows].sort((a, b) => b.rss - a.rss).slice(0, TOP);
  const memList = v_flex().child(U.sub(t, "Largest", "your processes"));
  if (!largest.length) memList.child(U.none(t, "No reading yet."));
  for (const p of largest) memList.child(top(p, "mem"));

  const disks = v_flex().child(U.sub(t, "Disks"));
  const diskRows = powerRows(v, t, { disksOnly: true, onClick: (_e, cx) => v.go("upkeep", cx) }).slice(0, TOP);
  if (!diskRows.length) disks.child(U.none(t, "No reading yet."));
  for (const r of diskRows) disks.child(r);

  const el = v_flex().flex_none().px(PAD).pt(10).pb(20).border_t(1).border_color(t.border);
  el.child(h_flex().flex_none().h(36).gap(14).items_center()
    .child(U.tabs(t, "bd-range", RANGES, v.hours, (hrs, cx) => v.setHours(hrs, cx), false))
    .child(div().flex_1())
    .child(div().flex_none().text_size(LABEL).text_color(t.dim).truncate()
      .child(host.kernel ? `kernel ${host.kernel} · booted ${M.clock(host.boot, v.now())}` : "")));
  return el.child(across(lay)
    .child(chartColumn(v, t, lay, { col: "cpu", name: "CPU", tl: cpu, lo: 0, hi: 100, color: U.BLUE,
      note: `load ${host.load ? host.load.map((l) => l.toFixed(2)).join(" ") : "–"} · ${host.cpus || "?"} threads · ${peak(cpu, (x) => `${Math.round(x)}%`)}`,
      figure: M.has(n.cpu) ? String(Math.round(n.cpu)) : null, unit: "%", lvl: M.level(n.cpu, 80, 95),
      axis: (x) => `${Math.round(x)}%`, value: (x) => `${Math.round(x)}%` }, cpuList))
    .child(chartColumn(v, t, lay, { col: "mem_used", name: "Memory", tl: mem, lo: 0, hi: memTotal, color: U.VIOLET,
      note: `${n.swap_used ? `swap ${M.bytes(n.swap_used)}` : "no swap in use"} · ${peak(mem, (x) => `${x.toFixed(1)} GiB`)}`,
      figure: n.mem_used ? (n.mem_used / M.GiB).toFixed(1) : null, unit: `of ${Math.round(memTotal)} GiB`, lvl: M.level(memPct, 80, 92),
      axis: (x) => `${Math.round(x)}G`, value: (x) => `${x.toFixed(1)} GiB` }, memList))
    .child(chartColumn(v, t, lay, { col: "temp_cpu", name: "Temperature", tl: temp, lo: 20, hi: tHi, limit: tLim, color: U.ORANGE,
      note: [M.has(n.temp_nvme) ? `SSD ${Math.round(n.temp_nvme)} °C` : null, M.has(n.fan_rpm) ? (n.fan_rpm ? `fan ${n.fan_rpm} rpm` : "fan off") : null, peak(temp, (x) => `${Math.round(x)} °C`)].filter(Boolean).join(" · "),
      figure: M.has(n.temp_cpu) ? String(Math.round(n.temp_cpu)) : null, unit: "°C", lvl: M.level(n.temp_cpu, tLim - 15, tLim - 5),
      axis: (x) => `${Math.round(x)}°`, value: (x) => `${Math.round(x)} °C` }, disks)));
}

/** `list`: M.verdicts(); `rows`: M.needs(). */
export function overview(v, t, lay, list, rows) {
  const el = v_flex().flex_none().child(verdicts(v, t, lay, list));
  if (v.state) el.child(needsYou(v, t, rows)).child(load(v, t, lay));
  return el;
}

// ---- projects ----------------------------------------------------------------------------------

export function projects(v, t, lay) {
  const s = v.state, now = v.now();
  const data = M.val(s.agents, "projects");
  const left = col2(lay), right = col2(lay);

  const list = M.projects(s, spaces(), v.machine);
  left.child(U.head(t, "Projects", list.length > 1 ? String(list.length) : null, "last session · size"));
  if (!list.length) left.child(U.none(t, data ? "No project folders." : "No project data yet."));
  for (const p of list) {
    const ls = p.last_session;
    const key = `rc:${p.name}`;
    const cells = [];
    if (!p.safe) cells.push(U.word(t, p.duplicate ? "duplicate name" : "name not safe", 102, t.ansi3));
    else {
      cells.push(p.rc == null ? U.gap(50) : p.rc
        ? U.link(t, `bd-rc-${p.name}`, "RC on", (_e, cx) => v.act(key, cx, () => v.onBox(["rc", "off", p.name]), { confirm: true }),
          { w: 50, color: t.ansi2, busy: v.busy[key], armed: v.isArmed(key), tip: "Remote Control is on. A click turns it off (rc off): the phone's open sessions stop" })
        : act(t, `bd-rc-${p.name}`, "RC off", (_e, cx) => v.act(key, cx, () => v.onBox(["rc", "on", p.name], { timeout: 90000 })),
          { w: 50, busy: v.busy[key], tip: "Remote Control is off. A click turns it on (rc on: for a project Claude Code trusts)" }));
      cells.push(p.space
        ? act(t, `bd-sp-${p.name}`, "show", () => { v.close(); run("space.select", { id: p.space.id }); }, { w: 44, tip: "Show its Herdr space" })
        : act(t, `bd-sp-${p.name}`, "open", () => { v.close(); run("space.new", { machine: v.machine, folder: p.root }); }, { w: 44, tip: "Open a Herdr space in this folder" }));
    }
    cells.push(U.fig(t, ls ? M.span(now - ls.ts) : "–", 72, ls ? null : t.dim), U.fig(t, p.size != null ? M.bytes(p.size) : "", 64, t.muted));
    left.child(U.row(t, `bd-p-${p.name}`, { name: v.project(p.name), words: p.group ? v.scrub(p.group) : null, cells,
      tip: `${data?.dir ? `${v.path(`${data.dir}/${p.path || p.name}`)}\n` : ""}${ls ? `Last agent session: ${AGENT[ls.agent] || ls.agent}, ${M.ago(now - ls.ts)} ago` : "No agent session in the last 30 days"}` }));
  }

  const ports = M.listeners(v.fast);
  right.child(U.head(t, "Listening ports", "your programs"));
  if (!ports.length) right.child(U.none(t, "None of your programs listens."));
  for (const r of ports) {
    const loop = M.loopbackOnly(r);
    const fwd = `ssh -N -L ${r.port}:127.0.0.1:${r.port} ${v.machine}`;
    right.child(U.row(t, `bd-port-${r.port}-${r.pids[0]}`, { name: String(r.port), mono: true, words: [r.names.join(", "), where(v, r.cwd)].filter(Boolean).join(" · "),
      cells: [U.word(t, loop ? "this box only" : r.hosts.some((x) => x === "*" || x === "0.0.0.0" || x === "[::]") ? "every address" : "tailnet", 84),
        loop ? act(t, `bd-fw-${r.port}`, "copy tunnel", (_e, cx) => v.copy(fwd, cx), { w: 80, tip: v.scrub(fwd) }) : U.gap(80)] }));
  }

  // The terminals no pane shows (sub-agents, leftovers): listed only when there are some.
  const all = v.boxTerminals(), loose = v.loose();
  if (loose.length) right.child(between()).child(U.head(t, "Terminals without a pane", `${loose.length} of ${all.length}`));
  for (const term of loose) {
    const addr = String(term.address);
    const what = term.name || (Array.isArray(term.argv) ? term.argv.join(" ") : "") || term.program?.name || addr;
    const key = `term:${addr}`;
    right.child(U.row(t, `bd-t-${addr}`, { mark: U.dot(t, term.status === "blocked" ? "bad" : term.status === "working" ? "ok" : "off", { size: 6 }), name: v.scrub(what),
      words: [term.parent ? `by ${term.parent}` : "no parent", term.status || term.state].filter(Boolean).join(" · "), tip: addr,
      cells: [act(t, `bd-tp-${addr}`, "peek", () => { v.close(); run("terminal.peek", { terminal: addr }); }, { w: 36 }),
        act(t, `bd-tk-${addr}`, "keep", () => run("terminal.keep", { terminal: addr }), { w: 36, tip: "Give it a pane" }),
        act(t, `bd-tx-${addr}`, "end", (_e, cx) => v.act(key, cx, async () => { run("terminal.kill", { terminal: addr }); }, { confirm: true, refresh: false }),
          { w: 34, busy: v.busy[key], armed: v.isArmed(key), tip: "Ends it and the terminals it started" })] }));
  }
  return page().child(across(lay).child(left).child(right));
}

// ---- processes ---------------------------------------------------------------------------------

const NO_STOP = {
  container: "A container's process: stop it with DDEV or Docker.",
  unit: "A service keeps it running: systemd would start it again.",
  essential: "The box, the desktop or Herdr needs it.",
};

function processRow(v, t, p) {
  const key = `kill:${p.pid}`;
  const why = M.noStop(p);
  return U.row(t, `bd-pr-${p.pid}`, {
    name: p.comm, nameW: 190, words: [where(v, p.cwd), v.scrub(p.cmd || "")].filter(Boolean).join("   "),
    tip: [v.scrub(p.cmd || p.comm), `PID ${p.pid}${p.unit ? ` · ${v.scrub(p.unit)}` : ""}`, why ? `No stop here. ${NO_STOP[why]}` : null].filter(Boolean).join("\n"),
    cells: [
      U.fig(t, pct(p.cpu), 56, p.cpu >= 50 ? t.ansi3 : v.procSort === "cpu" ? null : t.muted),
      U.fig(t, M.bytes(p.rss), 76, v.procSort === "mem" ? null : t.muted),
      why === null ? act(t, `bd-k-${p.pid}`, "stop", (_e, cx) => v.act(key, cx, () => v.onBox(["kill", "-TERM", String(p.pid)]), { confirm: true }),
        { w: 70, busy: v.busy[key], armed: v.isArmed(key), tip: "Sends SIGTERM to this process" })
        : U.word(t, why === "container" ? "container" : "", 70, t.dim),
    ] });
}

export function processes(v, t) {
  const all = v.procSort === "mem" ? [...v.procRows].sort((a, b) => b.rss - a.rss) : v.procRows;
  const shown = all.slice(0, v.open.procs ? PROCS_MOST : PROCS_FIRST);
  const el = page();
  el.child(U.head(t, "Processes", all.length ? `${all.length} of yours · CPU over the last 10 s` : null,
    h_flex().flex_none().gap(10).items_center()
      .child(act(t, "bd-btop", "btop in a tab", () => { v.close(); v.openOnBox(["btop"], "btop"); }, { tip: "Every process of the box: btop in a new tab there" }))
      .child(U.tabs(t, "bd-sort", SORTS, v.procSort, (k, cx) => { v.procSort = k; cx.notify(); }, false))));
  if (!shown.length) el.child(U.none(t, "No reading yet."));
  for (const p of shown) el.child(processRow(v, t, p));
  if (all.length > PROCS_FIRST) {
    el.child(U.more(t, "bd-procs-more", v.open.procs ? "fewer" : `${Math.min(all.length, PROCS_MOST) - PROCS_FIRST} more`, (_e, cx) => { v.open.procs = !v.open.procs; cx.notify(); }));
  }
  return el;
}

// ---- services ----------------------------------------------------------------------------------

function unitCells(v, t, u, state = null) {
  const key = `${u.scope}:${u.unit}`;
  const cpu = v.unitCpu.get(key)?.pct;
  const rk = `restart:${key}`;
  return [
    M.logLines(v.state, u.unit).length ? act(t, `bd-ul-${key}`, "logs", (_e, cx) => v.showLogs(u.unit, cx), { w: 36, tip: "Its lines, on the Logs tab" }) : U.gap(36),
    M.restartable(u) ? act(t, `bd-ur-${key}`, "restart", (_e, cx) => v.act(rk, cx, () => v.onBox(["systemctl", "--user", "restart", u.unit]), { confirm: true }),
      { w: 56, busy: v.busy[rk], armed: v.isArmed(rk), tip: "systemctl --user restart" }) : U.gap(56),
    // Not running: its state takes the place of the two figures.
    ...(state ? [U.word(t, state, 114, u.active === "failed" ? t.ansi1 : t.dim)]
      : [U.fig(t, u.memory != null ? M.bytes(u.memory) : "", 62, t.muted), U.fig(t, cpu != null ? pct(cpu) : "", 44, t.muted)]),
  ];
}

export function services(v, t, lay) {
  const s = v.state, now = v.now();
  const backups = M.backupUnits(s);
  const units = M.allUnits(s).filter((u) => !backups.some((b) => b.unit === u.unit));
  const { services: list, timers } = M.splitUnits(units);
  const failed = (xs) => xs.filter((u) => u.active === "failed").length;
  const left = col2(lay), right = col2(lay);

  left.child(U.head(t, "Services", !list.length ? null : failed(list) ? { text: `${failed(list)} failed`, lvl: "bad" } : `all ${list.length} OK`, "memory · CPU"));
  if (!list.length) left.child(U.none(t, "No unit data yet."));
  for (const u of list) {
    const st = M.unitState(u);
    left.child(U.row(t, `bd-u-${u.scope}-${u.unit}`, { mark: U.dot(t, M.unitLvl(u), { size: 6 }), name: v.scrub(M.unitName(u)),
      tip: v.scrub(`${u.description || u.unit} · ${st}${u.scope === "user" ? " · your unit" : ""}`), cells: unitCells(v, t, u, st === "running" ? null : st) }));
  }

  right.child(U.head(t, "Timers", !timers.length ? null : failed(timers) ? { text: `${failed(timers)} failed`, lvl: "bad" } : `all ${timers.length} OK`, "last run · next"));
  if (!timers.length) right.child(U.none(t, "No timers."));
  for (const u of timers) {
    right.child(U.row(t, `bd-u-${u.scope}-${u.unit}`, { mark: U.dot(t, M.unitLvl(u), { size: 6 }), name: v.scrub(M.unitName(u).replace(/\.timer$/, "")), tip: v.scrub(u.description || u.unit),
      cells: [M.logLines(v.state, u.unit).length ? act(t, `bd-ul-${u.unit}`, "logs", (_e, cx) => v.showLogs(u.unit, cx), { w: 36, tip: "Its lines, on the Logs tab" }) : U.gap(36),
        U.fig(t, u.last ? `${M.span(now - u.last)} ago` : "–", 96, t.muted), U.fig(t, u.next ? M.clock(u.next, now) : "–", 118)] }));
  }

  // Herdr on the box: the core's units. Then the path to this Mac.
  const core = (M.val(s.system, "pinned") || []).find((p) => p.name === "herdr-core");
  const conn = M.connection(v.slow, v.rtt);
  right.child(between()).child(U.head(t, "Herdr", core ? `core ${core.version}` : null, "memory · CPU"));
  for (const x of M.coreUnits(v.fast)) {
    const cpu = v.coreCpu.get(x.id)?.pct;
    right.child(U.row(t, `bd-core-${x.id}`, { mark: U.dot(t, x.active === "active" ? "ok" : "bad", { size: 6 }), name: x.kind, words: x.tasks != null ? `${x.tasks} tasks` : "", tip: x.id,
      cells: [U.fig(t, x.memory != null ? M.bytes(x.memory) : "", 62, t.muted), U.fig(t, cpu != null ? pct(cpu) : "", 44, t.muted)] }));
  }
  if (conn.peer || v.rtt != null) right.child(between()).child(U.head(t, "Connection to this Mac"));
  if (conn.peer) {
    const p = conn.peer;
    right.child(U.row(t, "bd-conn", { mark: U.dot(t, conn.lvl, { size: 6 }), name: "Tailscale path",
      words: [v.hidden() ? A.machine(p.name) : p.name, conn.relayed ? `relay ${M.derpName(p.relay)}` : v.hidden() ? "direct" : `direct ${p.addr}`].filter(Boolean).join(" · "),
      tip: conn.relayed ? "Relayed: Tailscale found no direct path between the two devices, so every packet goes through a relay (DERP)." : null,
      cells: [U.fig(t, conn.ms !== null ? `${conn.ms} ms` : "", 72, conn.relayed ? t.ansi3 : null)] }));
  }
  if (v.rtt != null) right.child(U.row(t, "bd-rtt", { mark: U.dot(t, "off", { size: 6 }), name: "Round trip", words: "one reading of this dialog", cells: [U.fig(t, `${v.rtt} ms`, 72, t.muted)] }));
  return page().child(across(lay).child(left).child(right));
}

// ---- upkeep ------------------------------------------------------------------------------------

export function upkeep(v, t, lay) {
  const s = v.state, now = v.now();
  const u = M.upkeep(s, now);
  const left = col2(lay), right = col2(lay);

  left.child(U.head(t, "Updates", u.lamp.lvl === "ok" ? "nothing to do" : null));
  for (const [i, it] of u.items.filter((x) => !x.pins).entries()) {
    left.child(U.row(t, `bd-up-${i}`, { mark: U.dot(t, it.lvl, { size: 6 }), name: it.what, words: it.step, tip: [it.step, it.packages?.join(", ")].filter(Boolean).join("\n") || null,
      cells: [it.yours ? div().flex_none().text_size(LABEL).text_color(U.lvlColor(t, it.lvl)).child("your step") : null] }));
  }

  const P = u.pins;
  left.child(between()).child(U.head(t, "Pinned tools", P.ready.length ? { text: `${P.ready.length} to update`, lvl: "warn" } : P.checked ? `safe after ${P.minAge} days` : null,
    v.cfg.admin_repo ? act(t, "bd-admin", "open its repository", (_e, cx) => { v.openAdmin(null, cx); v.close(); }, { tip: "A tab in the box's Ansible repository on this Mac: the pins are changed there" }) : null));
  if (!P.checked) left.child(U.none(t, "Not checked yet: the check runs one time each day."));
  const arrow = () => div().w(12).flex_none().text_center().text_color(t.dim).child("→");
  // A click on a pin with a script of its own copies that step.
  const pin = (p, lvl, to, toColor, words, step = null) => U.row(t, `bd-pin-${p.name}`, { mark: U.dot(t, lvl, { size: 6 }), name: p.name, words,
    tip: `Installed ${M.shortVersion(p, p.version)} (${M.date(p.current_date)})${p.latest ? ` · newest ${M.shortVersion(p, p.latest)} (${M.date(p.latest_date)})` : ""}${step ? `\nClick to copy: ${step}` : ""}`,
    onClick: step ? (_e, cx) => v.copy(step, cx) : null,
    cells: [U.fig(t, M.shortVersion(p, p.version), 88, t.muted), to ? arrow() : U.gap(12), U.fig(t, to ?? "", 88, toColor)] });
  for (const p of P.ready) left.child(pin(p, "warn", M.shortVersion(p, p.candidate), null, "safe to pin", p.name === "herdr-core" ? "mac/herdr-pin.sh" : null));
  for (const p of P.waiting) {
    const from = M.safeFrom(p, P.minAge);
    left.child(pin(p, "off", M.shortVersion(p, p.latest), t.dim, from && from > now ? `safe from ${M.date(from).replace(/ \d{4}$/, "")}` : "not safe yet"));
  }
  for (const p of P.noData) left.child(pin(p, "off", null, null, p.retry_ts ? `rate limit, next check ${M.clock(p.retry_ts, now)}` : "no data yet"));
  if (P.current.length) {
    left.child(U.more(t, "bd-pins", v.open.pins ? "fewer" : `${P.current.length} more, on the newest version`, (_e, cx) => { v.open.pins = !v.open.pins; cx.notify(); }));
    if (v.open.pins) for (const p of P.current) left.child(pin(p, "ok", null, null, null));
  }

  // The backups: the box's timers, the snapshots, the Mac's nightly pull.
  const backups = M.backupUnits(s);
  const lamp = M.backupLamp(s, v.pull, now);
  right.child(U.head(t, "Backups", lamp.lvl === "ok" ? "all good" : { text: v.scrub(lamp.text), lvl: lamp.lvl }, "last"));
  for (const b of backups) {
    const bad = b.active === "failed" || (b.result && b.result !== "success");
    right.child(U.row(t, `bd-b-${b.unit}`, { mark: U.dot(t, bad ? "bad" : M.unitLvl(b), { size: 6 }), name: v.scrub(M.unitName(b).replace(/\.timer$/, "")),
      words: b.next ? `next ${M.clock(b.next, now)}` : M.unitState(b), tip: v.scrub(b.description || b.unit),
      cells: [U.fig(t, b.last ? `${M.span(now - b.last)} ago` : "never", 100, bad ? t.ansi1 : null)] }));
  }
  const snap = M.snapshots(s, now);
  for (const [name, x] of Object.entries(snap.snaps)) {
    const old = name === "home" && snap.old;
    right.child(U.row(t, `bd-snap-${name}`, { mark: U.dot(t, old ? "warn" : M.has(x.newest) ? "ok" : "off", { size: 6 }), name: `${name[0].toUpperCase()}${name.slice(1)} snapshots`,
      words: [x.count ? `${x.count} kept` : null, old ? `older than ${snap.limitHours} h` : null].filter(Boolean).join(" · "),
      cells: [U.fig(t, M.has(x.newest) ? `${M.span(now - x.newest)} ago` : "none", 100, old ? t.ansi3 : null)] }));
  }
  const pull = M.pullLamp(v.pull, Date.now() / 1000);
  right.child(U.row(t, "bd-pull", { mark: U.dot(t, pull.lvl, { size: 6 }), name: "Pull to this Mac", words: v.pull?.configured ? "nightly" : "not set up in box-dashboard.local.json",
    tip: pull.text, cells: [U.fig(t, v.pull?.last_ok ? `${M.span(Date.now() / 1000 - v.pull.last_ok)} ago` : "", 100, pull.lvl === "ok" ? null : U.lvlColor(t, pull.lvl))] }));

  right.child(between()).child(U.head(t, "Disks and power", null, "used"));
  for (const r of powerRows(v, t)) right.child(r);

  const dk = M.docker(v.slow);
  right.child(between()).child(U.head(t, "Docker disk", null, "size · reclaimable"));
  if (!dk.length) right.child(U.none(t, v.slow ? "Docker gave no answer." : "Reading…"));
  for (const d of dk) {
    const prune = d.type === "Build Cache" ? ["prune:build", ["docker", "builder", "prune", "-f"], "Build cache pruned", "docker builder prune -f: the build cache no image uses"]
      : d.type === "Images" ? ["prune:img", ["docker", "image", "prune", "-f"], "Dangling images removed", "docker image prune -f: images with no tag and no container"] : null;
    right.child(U.row(t, `bd-dk-${d.type}`, { name: d.type, words: `${d.active} of ${d.total} in use`,
      cells: [prune && d.reclaimable > 0 ? act(t, `bd-${prune[0]}`, "prune", (_e, cx) => v.act(prune[0], cx, () => v.onBox(prune[1], { timeout: 300000 }), { confirm: true, done: prune[2] }),
        { w: 52, busy: v.busy[prune[0]], armed: v.isArmed(prune[0]), tip: prune[3] }) : U.gap(52),
        U.fig(t, M.bytes(d.size), 68), U.fig(t, d.reclaimable ? M.bytes(d.reclaimable) : "–", 68, t.muted)] }));
  }
  return page().child(across(lay).child(left).child(right));
}

// ---- logs --------------------------------------------------------------------------------------

export function logs(v, t) {
  const s = v.state;
  const seen = v.read().logs ?? 0;
  const bad = M.problems(s);
  const fresh = bad.filter((l) => l.ts > seen);
  const list = (v.logMode === "all" ? M.logLines(s) : bad).filter((l) => !v.logUnit || l.unit === v.logUnit);
  const shown = list.slice(0, v.open.logs ? LOGS_MOST : LOGS_FIRST);
  const mine = v.logUnit && M.allUnits(s).some((u) => u.unit === v.logUnit && u.scope === "user");
  const el = page();
  const right = h_flex().flex_none().gap(10).items_center();
  if (v.logUnit) {
    right.child(U.link(t, "bd-log-unit", `${v.scrub(v.logUnit.replace(/\.service$/, ""))} ×`, (_e, cx) => { v.logUnit = null; cx.notify(); }, { on: true, tip: "Show every unit" }));
    if (mine) right.child(act(t, "bd-log-follow", "follow in a tab", () => { const unit = v.logUnit; v.close(); v.openOnBox(["journalctl", "--user", "-u", unit, "-f", "-n", "100"], `Logs ${unit.replace(/\.service$/, "")}`); },
      { tip: "journalctl -f in a new tab on the box (your units only: the system journal needs root)" }));
  }
  if (fresh.length) right.child(U.link(t, "bd-log-read", "Mark all as read", () => v.markLogsRead()));
  right.child(U.tabs(t, "bd-log-mode", LOG_MODES, v.logMode, (m, cx) => { v.logMode = m; v.open.logs = false; cx.notify(); }, false));
  el.child(U.head(t, "Logs", fresh.length ? { text: `${fresh.length} new`, lvl: fresh.some((l) => l.prio <= 3) ? "bad" : "warn" } : bad.length ? "nothing new" : "no errors or warnings in 7 days", right));
  if (!shown.length) el.child(U.none(t, v.logMode === "all" ? "No log lines." : v.logUnit ? "No errors or warnings of this unit." : "No errors or warnings in the last 7 days."));
  shown.forEach((l, i) => {
    const isNew = l.prio <= 4 && l.ts > seen;
    const msg = v.scrub(M.cleanMsg(l.msg));
    el.child(h_flex().id(`bd-log-${i}`).flex_none().h(ROW_H).gap(10).px(6).mx(-6).items_center().rounded(4).hover((st) => st.bg(t.hover)).tooltip(msg)
      .child(div().w(92).flex_none().font_family(MONO).text_size(LABEL).text_color(t.dim).child(M.logTime(l.ts)))
      .child(div().id(`bd-lu-${i}`).w(150).flex_none().truncate().text_color(t.muted).cursor_pointer().hover((st) => st.text_color(t.foreground))
        .on_click((_e, cx) => { v.logUnit = l.unit; cx.notify(); })
        .child(v.scrub(String(l.unit || "").replace(/\.service$/, ""))))
      .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(12)
        .text_color(l.prio <= 3 ? t.ansi1 : l.prio === 4 ? t.ansi3 : t.foreground)
        .when(!isNew && l.prio <= 4, (d) => d.opacity(0.6))
        .child(msg)));
  });
  if (list.length > LOGS_FIRST) {
    el.child(U.more(t, "bd-logs-more", v.open.logs ? "fewer" : `${Math.min(list.length, LOGS_MOST) - LOGS_FIRST} more`, (_e, cx) => { v.open.logs = !v.open.logs; cx.notify(); }));
  }
  return el;
}
