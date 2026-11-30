// The status-row lamp: a server icon with a dot in the color of the box's worst lamp. A click opens
// the window (mod.open again closes it). Its block is 0 px wide in the layout, so the lamp is
// invisible for everyone with no box dashboard; it widens its own block (layout.resize, a click
// Herdr keeps in layouts/.state) once a machine answers, and stays visible (grey) while that machine
// is away. It also posts a notification for each new alert of the box.

import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run, notify, shared, setShared, appHome, readTextFile, checking, window } from "herdr";
import * as C from "./collect.js";
import * as M from "./model.js";
import * as A from "./alias.js";
import * as U from "./ui.js";

const POLL_MS = 30000; // the state; the window reads more often while it is open
const FIND_MS = 5 * 60000; // looking again for a machine when none answered
const PULL_MS = 5 * 60000; // the Mac's backup pull
const WIDTH = 30;

export class Lamp {
  constructor(p, cx) {
    this.block = p.statusBlock ?? null;
    this.cfg = {};
    this.machine = null;
    this.state = null;
    this.pull = null;
    this.error = null;
    this.width = null;
    this.findAt = 0;
    this.pullAt = 0;
    if (checking()) return;
    cx.spawn(async (cx) => {
      this.cfg = C.parseLocal(await readTextFile(`${appHome()}/box-dashboard.local.json`));
      await this.poll(cx);
    });
    cx.timer.every(POLL_MS, (cx) => {
      if (window()?.visible === false) return;
      cx.spawn(async (cx) => { await this.poll(cx); });
    });
  }

  get port() { return Number(this.cfg.port) || C.DEFAULT_PORT; }

  async poll(cx) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!this.machine) {
        // Seen before: show it grey while it is away, and keep asking that machine.
        const known = this.cfg.machine || shared(C.READ_KEY)?.machine;
        if (Date.now() - this.findAt >= FIND_MS || known) {
          this.findAt = Date.now();
          const found = await C.findMachine(this.cfg, this.port);
          this.machine = found.machine ?? null;
          if (!this.machine && known) this.away = known;
        }
      }
      if (this.machine) {
        try {
          this.state = await C.state(this.machine, this.port);
          this.error = null;
          this.away = null;
        } catch (e) {
          this.error = String(e?.message ?? e);
        }
        if (Date.now() - this.pullAt >= PULL_MS) {
          this.pullAt = Date.now();
          try { this.pull = await C.backupPull(this.cfg); } catch { this.pull = null; }
        }
        this.announce();
      }
    } finally {
      this.busy = false;
      this.resize();
      cx.notify();
    }
  }

  /** One notification for each new alert; the keys are kept in shared state across restarts. */
  announce() {
    const { active } = M.alerts(this.state);
    const read = shared(C.READ_KEY) || {};
    const done = new Set([...(read.notified || []), ...(read.alerts || [])]);
    const fresh = active.filter((a) => !done.has(a.key));
    const keep = (read.notified || []).filter((k) => active.some((a) => a.key === k));
    if (!fresh.length && keep.length === (read.notified || []).length) return;
    setShared(C.READ_KEY, { ...read, notified: [...keep, ...fresh.map((a) => a.key)] });
    for (const a of fresh) {
      notify({ title: this.name(), body: this.scrubTitle(a.title), level: "warning", icon: "mods/box-dashboard/server.svg",
        action: { name: "mod.open", args: { name: "box-dashboard" } } });
    }
  }

  name() {
    const m = this.machine ?? this.away ?? "Box";
    return shared("names.hidden") ? A.machine(m) : m;
  }

  scrubTitle(text) {
    if (!shared("names.hidden")) return text;
    const items = M.val(this.state?.agents, "projects")?.items || [];
    return M.scrubber([...items.map((p) => [p.name, A.project(p.name)]), [this.machine, A.machine(this.machine)]])(text);
  }

  visible() { return Boolean(this.machine || this.away); }

  resize() {
    if (!this.block) return;
    const width = this.visible() ? WIDTH : 0;
    if (width === this.width) return;
    this.width = width;
    run("layout.resize", { id: this.block, px: width });
  }

  /** The worst of data, health, upkeep and backups; the connection only when it is bad. */
  lamp() {
    if (!this.machine) return { lvl: "off", text: `${this.name()} is not connected` };
    const now = this.state?.now ?? Date.now() / 1000;
    const parts = [
      M.dataLamp(this.state, now, this.error),
      M.healthLamp(this.state, now),
      this.state ? M.upkeep(this.state, now).lamp : null,
      M.backupLamp(this.state, this.pull, now),
    ].filter(Boolean);
    const worst = parts.reduce((a, b) => (M.RANK[b.lvl] > M.RANK[a.lvl] ? b : a), { lvl: "ok", text: "All good" });
    const unread = M.alerts(this.state).active.filter((a) => !(shared(C.READ_KEY)?.alerts || []).includes(a.key)).length;
    return { ...worst, unread };
  }

  render(t) {
    if (!this.visible()) return div();
    const l = this.lamp();
    const tip = `${this.name()}: ${this.scrubTitle(l.text)}${l.unread ? ` · ${l.unread} unread ${l.unread === 1 ? "alert" : "alerts"}` : ""}. Click for the dashboard.`;
    return h_flex().id("bd-lamp").size_full().items_center().justify_center().bg(t.chrome).border_t(1).border_color(t.border)
      .child(div().id("bd-lamp-open").relative().size(22).flex().items_center().justify_center().rounded(5).cursor_pointer()
        .hover((s) => s.bg(t.hover))
        .tooltip(tip)
        .on_click(() => run("mod.open", { name: "box-dashboard" }))
        .child(svg(U.icon("server")).size(13).text_color(l.lvl === "off" ? t.dim : t.muted).when(l.lvl === "off", (e) => e.opacity(0.6)))
        .when(l.lvl === "warn" || l.lvl === "bad" || l.unread > 0, (e) => e.child(
          div().absolute().top(2).right(2).size(6).rounded(3).bg(U.lvlColor(t, l.unread && l.lvl === "ok" ? "bad" : l.lvl))
            .when(l.lvl === "bad" || l.unread > 0, (d) => d.loop("opacity", { from: 0.35, to: 1, period: 1400 })))));
  }
}
