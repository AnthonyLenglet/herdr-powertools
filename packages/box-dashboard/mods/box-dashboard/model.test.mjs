// node --test packages/box-dashboard/mods/box-dashboard/model.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as M from "./model.js";

const NOW = 1_800_000_000;
const part = (obj, ts = NOW) => Object.fromEntries(Object.entries(obj).map(([k, value]) => [k, { ts, value }]));

function state(over = {}) {
  return {
    now: NOW,
    limits: { disk_percent: 90, temp_celsius: 90, snapshot_hours: 3, pin_min_age_days: 7 },
    system: part({
      now: { cpu: 5, mem_used: 4e9, mem_total: 32e9, temp_cpu: 40 },
      disks: [{ path: "/", percent: 10, total: 5e11, free: 4.5e11 }],
      units: [{ unit: "sshd.service", active: "active", sub: "running" }, { unit: "box-snapshot.timer", active: "active", result: "success" }],
      failed: [],
      alerts: [],
      updates: { updates_ok: true, updates: 0, restart_needed: false, secure_boot: true },
      last_update: { finished: NOW - 3600, ok: true },
      pinned: [],
      snapshots: { home: { newest: NOW - 600, count: 3 } },
      ...over.system,
    }),
    agents: part({ heartbeat: { pid: 1 }, units: [], failed: [], alerts: [], ...over.agents }),
  };
}

test("data lamp: live, late, failed read", () => {
  assert.equal(M.dataLamp(state(), NOW).lvl, "ok");
  const late = state();
  late.agents.heartbeat.ts = NOW - 120;
  assert.match(M.dataLamp(late, NOW).text, /Agent data 2 min old/);
  assert.equal(M.dataLamp(null, NOW, "unreachable").lvl, "bad");
  assert.equal(M.dataLamp(state(), NOW, "timeout").lvl, "warn");
});

test("health lamp ranks as the web page: alert > SMART > failed unit > warnings", () => {
  assert.deepEqual(M.healthLamp(state(), NOW), { lvl: "ok", text: "Healthy" });
  assert.equal(M.healthLamp(state({ system: { disks: [{ path: "/", percent: 85 }] } }), NOW).lvl, "warn");
  const failed = state({ system: { failed: [{ unit: "x.service" }] } });
  assert.deepEqual(M.healthLamp(failed, NOW), { lvl: "bad", text: "1 service failed" });
  const alert = state({ system: { failed: [{ unit: "x.service" }], alerts: [{ key: "k", title: "Disk full", first_ts: NOW }] } });
  assert.equal(M.healthLamp(alert, NOW).text, "Disk full");
  assert.equal(M.healthLamp(state({ system: { snapshots: { home: { newest: NOW - 5 * 3600 } } } }), NOW).lvl, "warn");
});

test("upkeep: the highest-ranked step sets the lamp", () => {
  assert.equal(M.upkeep(state(), NOW).lamp.lvl, "ok");
  const pins = [
    { name: "a", version: "1", old: true, candidate: "2", latest: "3" },
    { name: "b", version: "1", old: true, candidate: null, latest: "2", latest_date: NOW - 86400 },
    { name: "c", version: "1", old: false, latest: "1" },
    { name: "d", error: "rate", latest: null },
  ];
  const u = M.upkeep(state({ system: { pinned: pins, updates: { updates_ok: true, updates: 0, restart_needed: true, secure_boot: true } } }), NOW);
  assert.equal(u.lamp.text, "Restart needed");
  assert.deepEqual([u.pins.ready, u.pins.waiting, u.pins.current, u.pins.noData].map((l) => l.map((p) => p.name)), [["a"], ["b"], ["c"], ["d"]]);
  assert.equal(M.safeFrom(pins[1], 7), NOW + 6 * 86400);
  assert.equal(M.upkeep(state({ system: { updates: { updates_ok: true, secure_boot: false } } }), NOW).lamp.text, "Secure Boot off");
});

test("alerts leave out the sessions that wait (the agents list shows them)", () => {
  const s = state({ system: { alerts: [{ key: "sys:disk", title: "Disk", first_ts: 1 }] }, agents: { alerts: [{ key: "agt:wait:x", title: "Waits", first_ts: 2 }] } });
  assert.deepEqual(M.alerts(s).active.map((a) => a.key), ["sys:disk"]);
});

test("processes: CPU % from two readings of the ticks", () => {
  const first = M.processes({ t: 100, tck: 100, page: 4096, procs: [[10, 1, 500, 100, "node", "node x"], [11, 1, 0, 10, "sh", "sh"]] }, null);
  assert.equal(first.rows[0].cpu, null);
  const second = M.processes({ t: 110, tck: 100, page: 4096, procs: [[10, 1, 1500, 100, "node", "node x"], [11, 1, 0, 10, "sh", "sh"]] }, first.reading);
  assert.equal(second.rows[0].pid, 10);
  assert.equal(second.rows[0].cpu, 100);
  assert.equal(second.rows[0].rss, 409600);
  assert.ok(M.essential({ comm: "herdr-core", cmd: "/usr/local/bin/herdr-core serve" }));
  assert.ok(M.essential({ comm: "python3", cmd: "/usr/bin/python3 /usr/local/lib/box-dash/web.py" }));
  assert.ok(!M.essential({ comm: "node", cmd: "node vite" }));
});

test("listeners: only the user's own, one row per port and program", () => {
  const rows = M.listeners({ ports: [
    { host: "127.0.0.1", port: 5173, pids: [7], names: ["node"], cwd: "/home/u/Projects/site" },
    { host: "[::1]", port: 5173, pids: [7], names: ["node"], cwd: "/home/u/Projects/site" },
    { host: "0.0.0.0", port: 22, pids: [], names: [] },
  ] });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].hosts, ["127.0.0.1", "[::1]"]);
  assert.ok(M.loopbackOnly(rows[0]));
  assert.deepEqual(M.projectOf("/home/u/Projects/site/web", [{ name: "site" }], "/home/u/Projects"), { name: "site", rest: "/web" });
  assert.equal(M.projectOf("/home/u/Projects/sitex", [{ name: "site" }], "/home/u/Projects"), null);
});

test("connection: direct or relayed, the busiest peer first", () => {
  const relayed = M.connection({ peers: [{ name: "mac", addr: "", relay: "fra", via: "DERP(fra)", ms: 40, rx: 9 }] }, 300);
  assert.equal(relayed.lvl, "warn");
  assert.equal(relayed.text, "Relayed through fra, 40 ms");
  const direct = M.connection({ peers: [{ name: "phone", addr: "1.2.3.4:41641", rx: 1 }, { name: "mac", addr: "192.168.1.5:41641", via: "192.168.1.5:41641", ms: 3, rx: 100 }] });
  assert.equal(direct.peer.name, "mac");
  assert.equal(direct.text, "Direct, 3 ms");
  assert.equal(M.connection({ peers: [] }).lvl, "off");
});

test("docker sizes are decimal", () => {
  assert.equal(M.dockerBytes("1.322GB (24%)"), 1322000000);
  assert.equal(M.dockerBytes("4.176kB (0%)"), 4176);
  assert.equal(M.dockerBytes("0B"), 0);
});

test("projects find their space on the same machine only", () => {
  const s = state({ agents: { projects: { dir: "/home/u/Projects", items: [{ name: "site", path: "site" }, { name: "bad name" }] }, project_sizes: { site: 5 } } });
  const list = M.projects(s, [{ id: "a", machine: null, folder: "/home/u/Projects/site" }, { id: "b", machine: "box", folder: "/home/u/Projects/site/web" }], "box");
  assert.equal(list[0].space.id, "b");
  assert.equal(list[0].size, 5);
  assert.equal(list[1].safe, false);
});

test("the Mac's pull", () => {
  assert.equal(M.pullLamp({ configured: false }, NOW).lvl, "off");
  assert.equal(M.pullLamp({ configured: true, loaded: true, exit: 0, last_ok: NOW - 3600 }, NOW).lvl, "ok");
  assert.equal(M.pullLamp({ configured: true, loaded: true, exit: 0, last_ok: NOW - 3 * 86400 }, NOW).lvl, "bad");
  assert.equal(M.pullLamp({ configured: true, loaded: true, exit: 1, last_ok: NOW - 3600 }, NOW).lvl, "warn");
  assert.equal(M.parseLaunchctl('{\n\t"LastExitStatus" = 256;\n};'), 256);
  assert.deepEqual(M.parseLocal(""), {});
  assert.match(M.parseLocal("{").error, /box-dashboard.local.json/);
});

test("scrubber swaps whole names, longest first", () => {
  const f = M.scrubber([["site", "oak"], ["site-api", "fern"], ["/home/u", "~"]]);
  assert.equal(f("/home/u/Projects/site-api and site"), "~/Projects/fern and oak");
  assert.equal(M.scrubber([])("x"), "x");
});

test("series keeps peaks when it thins the points", () => {
  const h = { columns: ["ts", "cpu"], points: Array.from({ length: 200 }, (_, i) => [i, i === 101 ? 99 : 1]) };
  const s = M.series(h, "cpu", 50);
  assert.equal(s.length, 50);
  assert.equal(Math.max(...s), 99);
  assert.deepEqual(M.series(h, "nope"), []);
});

test("dates without locales", () => {
  const ts = new Date(2026, 10, 19, 14, 5).getTime() / 1000;
  assert.equal(M.date(ts), "19 Nov 2026");
  assert.equal(M.logTime(ts, ts + 60), "14:05");
  assert.equal(M.logTime(ts, ts + 3 * 86400), "19 Nov 14:05");
});

test("durations for a column of figures", () => {
  assert.equal(M.span(45), "45s");
  assert.equal(M.span(47 * 60), "47m");
  assert.equal(M.span(16 * 3600 + 8 * 60), "16h 08m");
  assert.equal(M.span(3 * 86400 + 4 * 3600), "3d 4h");
  assert.equal(M.span(null), "–");
});

test("verdicts: the box, the upkeep, the connection", () => {
  const ok = M.verdicts({ state: state(), now: NOW, error: null, slow: { peers: [{ name: "mac", addr: "192.168.1.5:41641", via: "192.168.1.5:41641", ms: 5 }] }, rtt: 200, pull: { configured: false }, name: "box" });
  assert.deepEqual(ok.map((v) => [v.id, v.level]), [["box", "ok"], ["upkeep", "ok"], ["connection", "ok"]]);
  assert.equal(ok[0].one, "box is healthy.");
  assert.match(ok[0].two, /^CPU 5%, memory 3\.7 of 30 GiB, 40 °C\./);
  assert.equal(ok[1].one, "Nothing to do.");
  assert.equal(ok[2].one, "Direct to this Mac, 5 ms.");
  assert.equal(ok[2].two, "Herdr round trip 200 ms.");

  const pins = [{ name: "tool", version: "1", old: true, candidate: "2", latest: "2" }];
  const bad = M.verdicts({ state: state({ system: { failed: [{ unit: "x.service" }], pinned: pins } }), now: NOW, error: null,
    slow: { peers: [{ name: "mac", addr: "", relay: "fra", via: "DERP(fra)", ms: 60 }] }, rtt: null, pull: null, name: "box" });
  assert.deepEqual(bad.map((v) => v.level), ["bad", "warn", "warn"]);
  assert.equal(bad[0].one, "1 service failed.");
  assert.equal(bad[1].one, "1 pinned tool to update.");
  assert.match(bad[1].two, /^tool: change the pin/);
  assert.equal(bad[2].one, "Relayed through Frankfurt, 60 ms.");

  const none = M.verdicts({ state: null, now: NOW, error: "no route", slow: null, rtt: null, pull: null, name: "box" });
  assert.deepEqual(none, [{ id: "box", level: "bad", one: "No answer from box.", two: "no route" }]);
  // The Mac's pull two days late speaks for the box when its health is fine.
  const late = M.verdicts({ state: state(), now: NOW, error: null, slow: null, rtt: null, pull: { configured: true, loaded: true, exit: 0, last_ok: NOW - 3 * 86400 }, name: "box" });
  assert.equal(late[0].level, "bad");
  assert.equal(late[0].one, "Mac pull: last good pull 3 days ago.");
});

test("the backup lamp", () => {
  assert.equal(M.backupLamp(state(), null, NOW).lvl, "ok");
  const failed = state({ system: { units: [{ unit: "box-db-backup.timer", active: "active", result: "exit-code" }] } });
  assert.deepEqual(M.backupLamp(failed, null, NOW), { lvl: "bad", text: "box-db-backup.timer failed" });
  assert.equal(M.backupLamp(null, null, NOW).lvl, "off");
});

test("a chart's timeline breaks where the box left a gap", () => {
  const h = { hours: 1, bucket: 10, columns: ["ts", "cpu"], points: [[100, 1], [110, 2], [120, null], [130, 9], [400, 3], [410, 4]] };
  const tl = M.timeline(h, "cpu");
  assert.deepEqual(tl.runs.map((r) => r.map((p) => p[0])), [[100, 110, 130], [400, 410]]);
  assert.equal(tl.end, 410);
  assert.equal(tl.start, 410 - 3600);
  assert.equal(tl.peak, 9);
  assert.deepEqual(M.valueAt(tl, 395), [400, 3]);
  assert.equal(M.timeline(null, "cpu").end, null);
});

test("time marks: quarters of an hour, every six hours, every midnight", () => {
  const at = (h, m = 0) => new Date(2026, 10, 29, h, m).getTime() / 1000;
  assert.deepEqual(M.timeTicks(at(10, 5), at(11, 5)).map((k) => k.label), ["10:15", "10:30", "10:45", "11:00"]);
  const day = M.timeTicks(at(13), at(13) + 86400).map((k) => k.label);
  assert.deepEqual(day, ["18:00", "Mon", "06:00", "12:00"]);
  const week = M.timeTicks(at(13), at(13) + 7 * 86400).map((k) => k.label);
  assert.deepEqual(week, ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.equal(M.tickTime(at(22, 15), 24), "22:15");
  assert.equal(M.tickTime(at(22, 15), 168), "Sun 22:15");
});

test("units split into services and timers, failed first", () => {
  const { services, timers } = M.splitUnits([
    { unit: "a.service", active: "active" }, { unit: "b.timer", active: "active", next: 50 }, { unit: "c.service", active: "failed" }, { unit: "d.timer", active: "active", next: 10 }]);
  assert.deepEqual(services.map((u) => u.unit), ["c.service", "a.service"]);
  assert.deepEqual(timers.map((u) => u.unit), ["d.timer", "b.timer"]);
});

test("a process keeps its folder", () => {
  const { rows } = M.processes({ t: 1, tck: 100, page: 4096, procs: [[10, 1, 5, 1, "node", "node x", "/home/u/Projects/site"]] }, null);
  assert.equal(rows[0].cwd, "/home/u/Projects/site");
});

test("no stop for what the box needs, for a service's process and for a container's", () => {
  const stop = (comm, cmd = comm, unit = "", container = 0) => M.noStop(M.processes({ t: 1, procs: [[1, 1, 0, 1, comm, cmd, null, unit, container]] }, null).rows[0]);
  assert.equal(stop("node", "node vite"), null);
  assert.equal(stop("codex", "codex", "hc-hold-ab12.service"), null); // an agent in a Herdr terminal
  assert.equal(stop("gnome-session-b", "/usr/libexec/gnome-session-binary"), "essential");
  assert.equal(stop("tmux: server", "tmux new-session -d"), "essential");
  assert.equal(stop("tmux: client", "tmux attach"), null);
  assert.equal(stop("claude", "claude remote-control", "claude-rc@site.service"), "unit");
  assert.equal(stop("python3", "python3 web.py", "box-dash-web.service"), "unit");
  assert.equal(stop("herdr-core", "herdr-core serve", "hc-serve-ab12.service"), "unit");
  assert.equal(stop("nginx", "nginx: worker process", "", 1), "container");
  assert.ok(M.essential({ comm: "nginx", cmd: "nginx", container: true }));
});

test("restart only for the user's own units, never the core's or Remote Control's", () => {
  assert.ok(M.restartable({ scope: "user", unit: "box-dash-web.service" }));
  assert.ok(!M.restartable({ scope: "system", unit: "sshd.service" }));
  assert.ok(!M.restartable({ scope: "user", unit: "hc-serve-ab12.service" }));
  assert.ok(!M.restartable({ scope: "user", unit: "claude-rc@site.service" }));
});

test("needs you: nothing on a quiet box", () => {
  assert.deepEqual(M.needs({ state: state(), now: NOW }), []);
  assert.deepEqual(M.needs({ state: null, now: NOW }), []);
  assert.deepEqual(M.tabMarks([]), {});
});

test("needs you: each cause once, worst first, with the tab that shows it", () => {
  const s = state({
    system: {
      failed: [{ unit: "x.service" }, { unit: "y.service" }],
      alerts: [{ key: "sys:unit:x.service", title: "x.service failed", first_ts: NOW - 120 }],
      disks: [{ path: "/", percent: 85, total: 5e11, free: 7.5e10 }],
      pinned: [{ name: "tool", kind: "git", version: "aaaaaaaaaa", old: true, candidate: "bbbbbbbbbb", latest: "bbbbbbbbbb" }],
      updates: { updates_ok: true, updates: 0, restart_needed: true, secure_boot: true },
      problems: [{ ts: NOW - 50, unit: "dns.service", prio: 4, msg: "w" }, { ts: NOW - 500, unit: "dns.service", prio: 4, msg: "old" }],
    },
  });
  const rows = M.needs({ state: s, now: NOW, read: { alerts: [], logs: NOW - 100 }, pull: { configured: true, loaded: true, last_ok: NOW - 3 * 86400 } });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  // The alert speaks for x.service; y.service has no alert and gets its own row.
  assert.deepEqual(rows.filter((r) => /x\.service/.test(r.what)).map((r) => r.key), ["alert:sys:unit:x.service"]);
  assert.equal(by["alert:sys:unit:x.service"].tab, "services");
  assert.ok(by["alert:sys:unit:x.service"].unread);
  assert.equal(by["unit:system:y.service"].tab, "services");
  assert.equal(by["disk:/"].lvl, "warn");
  assert.equal(by["pin:tool"].step, "aaaaaaa → bbbbbbb is safe to pin");
  assert.equal(by.pull.lvl, "bad");
  assert.equal(by.logs.what, "1 new warning in the logs");
  assert.ok(rows.some((r) => r.what === "Restart needed" && r.tab === "upkeep"));
  // Worst first.
  const ranks = rows.map((r) => M.RANK[r.lvl]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => b - a));
  const marks = M.tabMarks(rows);
  assert.equal(marks.services.lvl, "bad");
  assert.equal(marks.upkeep.lvl, "bad");
  assert.deepEqual(marks.logs, { lvl: "warn", count: 1 });
  // Read: the alert stops pulsing, the log row goes.
  const read = M.needs({ state: s, now: NOW, read: { alerts: ["sys:unit:x.service"], logs: NOW } });
  assert.ok(!read.find((r) => r.key === "alert:sys:unit:x.service").unread);
  assert.ok(!read.some((r) => r.key === "logs"));
});

test("needs you: a relayed connection and a failed backup run", () => {
  const s = state({ system: { units: [{ unit: "box-db-backup.timer", active: "active", result: "exit-code" }] } });
  const rows = M.needs({ state: s, now: NOW, slow: { peers: [{ name: "mac", via: "DERP", relay: "fra", ms: 40 }] }, rtt: 300 });
  assert.deepEqual(rows.map((r) => [r.key, r.lvl, r.tab]), [["unit:system:box-db-backup.timer", "bad", "upkeep"], ["relay", "warn", "services"]]);
  assert.match(rows[1].what, /Frankfurt/);
});
