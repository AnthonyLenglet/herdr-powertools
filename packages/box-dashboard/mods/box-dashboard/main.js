// Box Dashboard: the state of a remote dev box in the style of Agent Usage (a dialog, mod.open from
// the palette or the status-row lamp): an overview and five tabs, one subject each. It reads the box's own dashboard (the
// `dashboard` role of the box's Ansible repository) through Herdr's connection to the machine and
// adds what only Herdr can see. Agents, their limits, git and the containers are left out: the
// agents list, agent-usage, git-panel and spaces-sidebar show them.
//
// main.js: the data, the polling, the actions and the frame. views.js: the tabs. charts.js: the
// charts. ui.js: the rows and controls. model.js: what the data means (pure). collect.js: what runs
// on the box. lamp.js: the status-row copy. See docs/agents/box-dashboard.md.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme, props, closeOverlay, run, notify, exec, spaces, panes, terminals, focused, shared, setShared, settings, appHome, readTextFile, checking, window as app } from "herdr";
import * as C from "./collect.js";
import * as M from "./model.js";
import * as A from "./alias.js";
import * as U from "./ui.js";
import * as V from "./views.js";
import { Lamp } from "./lamp.js";

const POLL_MS = 10000; // the state, the processes, the ports
const SLOW_MS = 60000; // Docker, Tailscale, the graphs, the Mac's backup pull
const ARM_MS = 4000; // a step that stops something asks once more within this time
const LOCAL_FILE = "box-dashboard.local.json";
const READ_KEY = C.READ_KEY;
const WIDE = 1000; // px: under it the columns stack

export default class BoxDashboard extends View {
  init(given, cx) {
    const p = (given && Object.keys(given).length ? given : props()) || {};
    // The status-row copy is only the lamp (lamp.js).
    if (p.part === "lamp") { this.lampPart = new Lamp(p, cx); return; }
    this.overlay = p.overlay ?? null;
    // `tab`: the tab to open on (a window opened for a screenshot).
    this.tab = M.TABS.includes(p.tab) ? p.tab : "overview";
    this.procSort = "cpu"; // the Processes tab's order: "cpu" or "mem"
    this.hours = 24;
    this.cfg = {};
    this.machine = null;
    this.state = null; // /api/state
    this.fast = null; // the 10 s reading (collect.FAST_PY)
    this.slow = null; // the 60 s reading (collect.SLOW_PY)
    this.history = null;
    this.historyVersion = 0;
    this.pull = null; // the Mac's backup pull
    this.error = null;
    this.readAt = 0;
    this.slowAt = 0;
    this.historyAt = 0;
    this.rtt = null;
    this.procReading = null;
    this.procRows = [];
    this.unitCpu = new Map(); // "scope:unit" -> { ns, ts, pct }
    this.coreCpu = new Map(); // unit id -> { ns, t, pct }
    this.busy = {};
    this.armed = null; // { key, until }
    this.open = { pins: false, logs: false, procs: false }; // the unfolded lists
    this.logMode = "problems";
    this.logUnit = null;
    this.hoverAt = null; // the pointer's moment on the charts, seconds
    this.shapes = new Map(); // the charts' shapes, made once (shape(), build())
    this.wanted = new Map();
    this.dims = null;
    this.handle = cx.focus_handle();
    // `focus: false`: shown without taking the keyboard (a window opened for a screenshot).
    if (p.focus !== false) this.handle.focus();
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.cfg = C.parseLocal(await readTextFile(`${appHome()}/${LOCAL_FILE}`));
      if (this.cfg.error) this.error = this.cfg.error;
      await this.refresh(cx, true);
      // CPU % needs two readings: a second one soon, so the processes don't wait 10 s.
      cx.timer.after(2500, (cx) => cx.spawn(async (cx) => { await this.refresh(cx); }));
    });
    cx.timer.every(POLL_MS, (cx) => {
      if (app()?.visible === false) { this.paused = true; return; }
      cx.spawn(async (cx) => { await this.refresh(cx); });
    });
  }

  get port() { return Number(this.cfg.port) || C.DEFAULT_PORT; }
  now() { return this.state?.now ?? Date.now() / 1000; }
  zoom() { return Number(settings()?.zoom) || 1; }

  // ---- reading -----------------------------------------------------------------------------

  async pickMachine() {
    const found = await C.findMachine(this.cfg, this.port);
    this.machine = found.machine ?? null;
    if (found.error) this.error = found.error;
  }

  async refresh(cx, everything = false) {
    if (this.reading) return;
    this.reading = true;
    cx.notify();
    try {
      if (!this.machine) await this.pickMachine();
      if (!this.machine) return;
      const now = Date.now();
      const jobs = [this.readFast()];
      if (everything || now - this.slowAt >= SLOW_MS) { this.slowAt = now; jobs.push(this.readSlow(), this.readPull()); }
      if (everything || now - this.historyAt >= SLOW_MS) { this.historyAt = now; jobs.push(this.readHistory()); }
      await Promise.allSettled(jobs);
    } finally {
      this.reading = false;
      cx.notify();
    }
  }

  async readFast() {
    try {
      const { data, ms } = await C.fast(this.machine, this.port);
      this.fast = data;
      this.rtt = ms;
      this.readAt = Date.now();
      if (data.state) { this.state = data.state; this.error = this.cfg.error ?? null; }
      else this.error = `The dashboard on ${this.machine} does not answer: ${data.state_error ?? "no data"}`;
      const p = M.processes(data, this.procReading);
      this.procReading = p.reading;
      this.procRows = p.rows;
      this.trackCpu(data);
    } catch (e) {
      this.error = `${this.machine}: ${String(e?.message ?? e)}`;
    }
  }

  async readSlow() {
    try { this.slow = (await C.slow(this.machine)).data; } catch { /* keeps the last reading */ }
  }

  async readHistory() {
    try {
      this.history = await C.history(this.machine, this.port, this.hours);
      // New data: the charts' shapes are made again, the old ones dropped.
      this.historyVersion++;
      this.shapes.clear();
    } catch { /* the charts keep theirs */ }
  }

  async readPull() {
    try { this.pull = await C.backupPull(this.cfg); } catch { this.pull = null; }
  }

  /** CPU % of each unit (the box's ts) and of the core's units (the reading's clock). */
  trackCpu(fast) {
    for (const u of M.allUnits(this.state)) {
      if (!M.has(u.cpu_ns) || !u.ts) continue;
      const key = `${u.scope}:${u.unit}`;
      const prev = this.unitCpu.get(key);
      if (prev && u.ts > prev.ts) this.unitCpu.set(key, { ns: u.cpu_ns, ts: u.ts, pct: Math.max(0, (u.cpu_ns - prev.ns) / 1e7 / (u.ts - prev.ts)) });
      else if (!prev) this.unitCpu.set(key, { ns: u.cpu_ns, ts: u.ts, pct: null });
    }
    for (const u of M.coreUnits(fast)) {
      if (!M.has(u.cpu_ns)) continue;
      const prev = this.coreCpu.get(u.id);
      const pct = prev && fast.t > prev.t ? Math.max(0, (u.cpu_ns - prev.ns) / 1e7 / (fast.t - prev.t)) : prev?.pct ?? null;
      this.coreCpu.set(u.id, { ns: u.cpu_ns, t: fast.t, pct });
    }
  }

  setHours(h, cx) {
    if (h === this.hours) return;
    this.hours = h;
    this.hoverAt = null;
    cx.spawn(async (cx) => { await this.readHistory(); this.historyAt = Date.now(); cx.notify(); });
    cx.notify();
  }

  // ---- the charts' shapes ------------------------------------------------------------------

  /** A shape made once for its key, in a task: null until it is there. */
  shape(key, build) {
    const s = this.shapes.get(key);
    if (s !== undefined) return s;
    this.wanted.set(key, build);
    return null;
  }

  /**
   * Makes the shapes the last draw asked for, then draws again. Begun in the draw, so its task
   * waits `cx.sleep(0)`, never `await null`: that continuation waits in the job queue every mod
   * shares and can run under another mod, whose shapes these would then be, released when it
   * reloads. A sleep resumes as this view, out of the draw (render()'s refresh waits the same).
   */
  build(cx) {
    if (!this.wanted.size || this.building) return;
    const jobs = [...this.wanted];
    this.wanted.clear();
    this.building = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      try {
        for (const [k, f] of jobs) {
          if (!this.shapes.has(k)) this.shapes.set(k, f());
          await cx.sleep(0);
        }
      } finally {
        this.building = false;
        cx.notify();
      }
    });
  }

  hover(ts, cx) {
    if (ts === this.hoverAt) return;
    this.hoverAt = ts;
    cx.notify();
  }

  // ---- what was read -----------------------------------------------------------------------

  read() { return shared(READ_KEY) || {}; }
  saveRead(patch) { setShared(READ_KEY, { ...this.read(), ...patch }); }

  markAlertsRead() {
    this.saveRead({ alerts: M.alerts(this.state).active.map((a) => a.key) });
  }
  markLogsRead() {
    const first = M.problems(this.state)[0];
    if (first) this.saveRead({ logs: first.ts });
  }

  /** Shows a tab. `sort`: the order of the Processes tab. */
  go(tab, cx, { sort = null } = {}) {
    if (!M.TABS.includes(tab)) return;
    this.tab = tab;
    if (sort) this.procSort = sort;
    this.armed = null;
    cx.notify();
  }

  /** A unit's lines, on the Logs tab. */
  showLogs(unit, cx) {
    this.logUnit = unit;
    this.logMode = "all";
    this.open.logs = false;
    this.go("logs", cx);
  }

  // ---- names -------------------------------------------------------------------------------

  hidden() { return shared("names.hidden") === true; }
  flipNames() { setShared("names.hidden", !this.hidden()); }
  machineName() { return this.hidden() ? A.machine(this.machine) : this.machine; }
  project(name) { return this.hidden() ? A.project(name) : name; }
  /** Free text with the real names swapped for their aliases (while names are hidden). */
  scrub(text) {
    if (!this.hidden()) return String(text ?? "");
    const key = `${this.state?.agents?.projects?.ts}:${this.machine}`;
    if (this.scrubKey !== key) {
      const data = M.val(this.state?.agents, "projects") || {};
      const items = data.items || [];
      const dir = data.dir || "";
      const groups = [...new Set([...(Array.isArray(data.groups) ? data.groups.map((g) => (typeof g === "string" ? g : g?.name)) : []), ...items.map((p) => p.group)].filter(Boolean))];
      const homeDir = dir.replace(/\/[^/]+$/, "");
      const user = homeDir.split("/").pop();
      const host = M.val(this.state?.system, "host")?.hostname;
      this.scrubFn = M.scrubber([
        ...items.map((p) => [p.name, A.project(p.name)]),
        ...groups.map((g) => [g, A.folder(g)]),
        [homeDir, "~"], [host, A.machine(host)], [this.machine, A.machine(this.machine)], [user, "user"],
      ]);
      this.scrubKey = key;
    }
    return this.scrubFn(text);
  }
  path(p) {
    if (!p) return "";
    const dir = M.val(this.state?.agents, "projects")?.dir || "";
    const homeDir = dir.replace(/\/[^/]+$/, "");
    const short = homeDir && (p === homeDir || p.startsWith(homeDir + "/")) ? `~${p.slice(homeDir.length)}` : p;
    return this.scrub(short);
  }

  // ---- actions -----------------------------------------------------------------------------

  isArmed(key) { return this.armed?.key === key && Date.now() < this.armed.until; }

  /**
   * Runs a step. With `confirm`, the first click only arms the link ("stop?", in red) for a few
   * seconds. Errors show in a toast; the row shows the result at the next reading.
   */
  act(key, cx, fn, { confirm = false, refresh = true, done = null } = {}) {
    if (this.busy[key]) return;
    if (confirm && !this.isArmed(key)) {
      this.armed = { key, until: Date.now() + ARM_MS };
      cx.timer.after(ARM_MS + 50, (cx) => cx.notify());
      cx.notify();
      return;
    }
    this.armed = null;
    this.busy[key] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        await fn();
        if (done) notify({ title: "Box Dashboard", body: done, level: "info", timeout: 3000 });
      } catch (e) {
        notify({ title: "Box Dashboard", body: this.scrub(String(e?.message ?? e)), level: "error", timeout: 8000 });
      } finally {
        delete this.busy[key];
        cx.notify();
      }
      if (refresh) await this.refresh(cx);
    });
  }

  /** A program on the box, as the work user. Fails with its last lines of error. */
  async onBox(argv, { cwd = undefined, timeout = 120000 } = {}) {
    const r = await exec(argv[0], argv.slice(1), { on: this.machine, cwd, timeout });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || `${argv[0]} ended with ${r.code}`).trim().split("\n").slice(-2).join(" "));
    return r.stdout;
  }

  /** A new tab on the box that runs `argv`: in the shown space if it is there, else its first. */
  openOnBox(argv, name) {
    const list = spaces();
    const f = focused();
    const space = list.find((s) => s.id === f?.space && s.machine === this.machine) ?? list.find((s) => s.machine === this.machine);
    if (space) run("tab.new", { space: space.id, argv, name });
    else run("space.new", { machine: this.machine, argv, name });
  }

  /** A local tab in the checkout of the box's Ansible repository (box-dashboard.local.json `admin_repo`). */
  openAdmin(text, cx) {
    const repo = this.cfg.admin_repo;
    if (!repo) return;
    if (text) cx.write_to_clipboard(text);
    const space = spaces().find((s) => !s.machine && s.folder === repo);
    if (space) run("tab.new", { space: space.id, folder: repo });
    else run("space.new", { machine: "", folder: repo });
    if (text) notify({ title: "Box Dashboard", body: `Copied: ${text}`, level: "info", timeout: 3000 });
  }

  copy(text, cx) {
    cx.write_to_clipboard(text);
    notify({ title: "Box Dashboard", body: `Copied: ${this.scrub(text)}`, level: "info", timeout: 2500 });
  }

  /** The core terminals of the box that no pane shows: sub-agents and leftovers. */
  loose() {
    const prefix = `${this.machine}/`;
    const shown = new Set(panes().map((p) => p.terminal).filter(Boolean));
    return terminals().filter((t) => String(t.address ?? "").startsWith(prefix) && !shown.has(t.address));
  }
  boxTerminals() {
    const prefix = `${this.machine}/`;
    return terminals().filter((t) => String(t.address ?? "").startsWith(prefix));
  }

  close() { if (this.overlay) closeOverlay(this.overlay); }

  // ---- the frame ---------------------------------------------------------------------------

  key(e, cx) {
    if (e.key === "escape") { cx.stop_propagation(); this.close(); return; }
    if (e.modifiers?.control || e.modifiers?.alt || e.modifiers?.platform || e.modifiers?.shift) return;
    const i = ["1", "2", "3", "4", "5", "6"].indexOf(e.key);
    if (i >= 0) { cx.stop_propagation(); this.go(M.TABS[i], cx); return; }
    if (e.key === "r") { cx.stop_propagation(); cx.spawn(async (cx) => { await this.refresh(cx, true); }); }
    if (e.key === "h") { cx.stop_propagation(); this.flipNames(); }
  }

  /** The layout for the dialog's width: columns side by side from WIDE px (three of `colW` on the
   * overview, two of `colW2` on a tab), else stacked. */
  fit() {
    const W = this.dims?.width ?? 1280;
    const wide = W >= WIDE;
    const inner = W - 2 * U.PAD;
    return { W, wide, colW: wide ? Math.floor((inner - 2 * U.GAP) / 3) : inner, colW2: wide ? Math.floor((inner - U.GAP) / 2) : inner };
  }

  /** The tabs under the header, each with what waits there. */
  sections(t, rows) {
    const marks = M.tabMarks(rows);
    if (marks.logs) marks.logs.text = marks.logs.count;
    return h_flex().flex_none().h(42).px(U.PAD - 10).items_center().border_b(1).border_color(t.border)
      .child(U.sections(t, "bd-tab", V.TABS, this.tab, (tab, cx) => this.go(tab, cx), marks));
  }

  header(t) {
    const host = M.val(this.state?.system, "host");
    const data = M.dataLamp(this.state, this.now(), this.error);
    const el = h_flex().flex_none().h(U.HEAD_H).px(U.PAD).gap(14).items_center()
      .child(div().text_size(U.SECTION).font_semibold().child("Box Dashboard"));
    if (this.machine) {
      el.child(h_flex().min_w(0).gap(7).items_center().text_size(U.BODY).text_color(t.muted)
        .child(U.dot(t, data.lvl, { size: 6 }))
        .child(div().truncate().child([this.machineName(), host ? String(host.os || "").replace(/ \(.*\)$/, "") : null, host ? `up ${M.ago(this.now() - host.boot)}` : null].filter(Boolean).join(" · "))));
    }
    el.child(div().flex_1());
    const hidden = this.hidden();
    el.child(U.link(t, "bd-names", hidden ? "Show names" : "Hide names", () => this.flipNames(), { on: hidden }));
    el.child(div().flex_none().text_size(U.LABEL).text_color(t.muted)
      .child(this.readAt ? `updated ${Date.now() - this.readAt < 15000 ? "just now" : `${M.ago((Date.now() - this.readAt) / 1000)} ago`}` : this.reading ? "reading…" : ""))
      .child(h_flex().id("bd-refresh").gap(5).items_center().px(5).py(3).ml(-8).rounded(4).cursor_pointer().text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => cx.spawn(async (cx) => { await this.refresh(cx, true); }))
        .child(this.reading ? svg(U.SPINNER).size(13).spin(900) : svg(U.icon("refresh")).size(13))
        .child(div().text_size(U.LABEL).text_color(t.dim).child("R")));
    if (this.overlay) {
      el.child(div().id("bd-close").p(4).ml(-6).rounded(4).cursor_pointer().text_color(t.muted)
        .hover((st) => st.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); this.close(); })
        .child(svg(U.icon("x")).size(14)));
    }
    return el;
  }

  render(cx) {
    const t = theme();
    if (this.lampPart) return this.lampPart.render(t);
    if (this.paused && app()?.visible !== false) {
      this.paused = false;
      cx.spawn(async (cx) => { await cx.sleep(0); await this.refresh(cx); });
    }
    const lay = this.fit();
    const root = v_flex().id("box-dashboard").size_full().min_h(0).bg(t.popover).text_color(t.foreground).text_size(U.BODY)
      .track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_size_change((size, cx) => {
        const z = this.zoom();
        const d = { width: size.width / z, height: size.height / z };
        if (!this.dims || Math.abs(d.width - this.dims.width) > 1 || Math.abs(d.height - this.dims.height) > 1) { this.dims = d; cx.notify(); }
      })
      .child(this.header(t));
    const rows = M.needs({ state: this.state, now: this.now(), error: this.error, pull: this.pull, slow: this.slow, rtt: this.rtt, read: this.read() });
    // Without the box's state there is one thing to show: the overview's sentence.
    const tab = this.state ? this.tab : "overview";
    if (this.state) root.child(this.sections(t, rows));
    // Each tab keeps its own scroll position.
    const body = v_flex().id(`bd-body-${tab}`).flex_1().min_h(0).overflow_y_scroll();
    if (this.error && this.state) {
      body.child(h_flex().flex_none().px(U.PAD).py(8).gap(12).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_color(t.ansi1).child(this.scrub(this.error)))
        .child(U.link(t, "bd-retry", "Try again", (_e, cx) => cx.spawn(async (cx) => { await this.refresh(cx, true); }))));
    }
    if (tab === "overview") {
      body.child(V.overview(this, t, lay, M.verdicts({ state: this.state, now: this.now(), error: this.error, slow: this.slow, rtt: this.rtt, pull: this.pull, name: this.machine ?? "the box" }), rows));
    } else if (tab === "projects") body.child(V.projects(this, t, lay));
    else if (tab === "processes") body.child(V.processes(this, t));
    else if (tab === "services") body.child(V.services(this, t, lay));
    else if (tab === "upkeep") body.child(V.upkeep(this, t, lay));
    else body.child(V.logs(this, t));
    this.build(cx);
    return root.child(body);
  }
}
