// What the window shows, worked out from what the box answered. Pure: no Herdr import, so it runs
// under `node` (model.test.mjs). The lamps follow the box's own web page (its
// `static/app.js`), so both say the same: "ok", "warn", "bad", or "off" (no data).

export const RANK = { off: 0, ok: 1, warn: 2, bad: 3 };
export const worst = (...lvls) => lvls.filter(Boolean).reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "ok");

export const val = (part, key) => part?.[key]?.value ?? null;
export const tsOf = (part, key) => part?.[key]?.ts ?? null;
export const has = (v) => v !== null && v !== undefined;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** null under `warn`, "warn" from it, "bad" from `bad`. */
export function level(v, warn, bad) {
  if (!has(v)) return null;
  return v >= bad ? "bad" : v >= warn ? "warn" : null;
}

export function ago(seconds) {
  if (!has(seconds) || !Number.isFinite(seconds)) return "never";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  const d = Math.floor(s / 86400);
  return `${d} ${d === 1 ? "day" : "days"}`;
}

/** A duration for a column of figures: "47m", "16h 48m", "3d 4h". */
export function span(seconds) {
  if (!has(seconds) || !Number.isFinite(seconds)) return "–";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

export function bytes(n) {
  if (!has(n) || !Number.isFinite(Number(n))) return "–";
  let v = Number(n);
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1000; i++; }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export const GiB = 2 ** 30;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayMonth = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

/** "14:05" today, "tomorrow 06:00", else "3 Dec 14:05". Herdr's engine has no locales: by hand. */
export function clock(epoch, now = Date.now() / 1000) {
  if (!epoch) return "–";
  const d = new Date(epoch * 1000), n = new Date(now * 1000);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === n.toDateString()) return hm;
  const t = new Date(n); t.setDate(n.getDate() + 1);
  if (d.toDateString() === t.toDateString()) return `tomorrow ${hm}`;
  return `${dayMonth(d)} ${hm}`;
}

export const date = (epoch) => {
  if (!epoch) return "–";
  const d = new Date(epoch * 1000);
  return `${dayMonth(d)} ${d.getFullYear()}`;
};

/** A log line's time: "14:05" today, else "3 Dec 14:05". */
export function logTime(ts, now = Date.now() / 1000) {
  const d = new Date(ts * 1000);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === new Date(now * 1000).toDateString() ? hm : `${dayMonth(d)} ${hm}`;
}

// ---- lamps -------------------------------------------------------------------------------------

/** Is the data live? The collectors write each second (agents) and each 10 s (system). */
export function dataLamp(s, now, error) {
  if (error && !s) return { lvl: "bad", text: error };
  if (!s) return { lvl: "off", text: "Reading…" };
  const sys = tsOf(s.system, "now"), agt = tsOf(s.agents, "heartbeat");
  const late = [];
  if (!sys || now - sys > 45) late.push(sys ? `System data ${ago(now - sys)} old` : "No system data");
  if (!agt || now - agt > 45) late.push(agt ? `Agent data ${ago(now - agt)} old` : "No agent data");
  if (error) return { lvl: "warn", text: `Last read failed: ${error}` };
  return late.length ? { lvl: "warn", text: late.join(", ") } : { lvl: "ok", text: "Live" };
}

/** Every unit of this setup: the system ones, then the user ones (`scope: "user"`). */
export function allUnits(s) {
  const rows = [];
  for (const [part, scope] of [[s?.system, "system"], [s?.agents, "user"]]) {
    const units = [...(val(part, "units") || [])];
    const names = new Set(units.map((u) => u.unit));
    for (const f of val(part, "failed") || []) if (!names.has(f.unit)) units.push({ unit: f.unit, active: "failed", sub: "failed" });
    for (const u of units) rows.push({ ...u, scope, ts: tsOf(part, "units") });
  }
  return rows;
}

export function unitLvl(u) {
  if (u.active === "failed") return "bad";
  if (u.active === "active") return "ok";
  if (["activating", "reloading", "deactivating"].includes(u.active)) return "warn";
  return "off";
}

export function unitState(u) {
  if (u.active === "failed") return `failed${u.result && u.result !== "success" ? ` (${u.result})` : ""}`;
  if (u.unit.endsWith(".timer")) return u.active === "active" ? "waits" : u.active;
  return u.active === "active" ? u.sub : u.active;
}

export const unitName = (u) => u.unit.replace(/\.service$/, "");

/** The snapshot check of the web page: only "home" has an age limit. */
export function snapshots(s, now) {
  const snaps = val(s?.system, "snapshots") || {};
  const home = snaps.home;
  const lim = (s?.limits?.snapshot_hours || 0) * 3600;
  const old = Boolean(home) && lim > 0 && (has(home.newest) ? now - home.newest > lim : home.folder_age > lim);
  return { snaps, old, limitHours: lim / 3600 };
}

export function healthLamp(s, now) {
  if (!s?.system) return { lvl: "bad", text: "No system data" };
  const n = val(s.system, "now") || {};
  const lim = s.limits?.disk_percent || 90;
  const tempLim = s.limits?.temp_celsius || 90;
  const disks = val(s.system, "disks") || [];
  const b = val(s.system, "battery");
  const fullest = disks.reduce((m, d) => (!m || d.percent > m.percent ? d : m), null);
  const memPct = n.mem_total ? (100 * n.mem_used) / n.mem_total : 0;
  const failed = allUnits(s).filter((u) => u.active === "failed");
  const smartBad = (val(s.system, "smart") || []).some((d) => d.passed === false || d.media_errors > 0);
  const snap = snapshots(s, now);
  const alerts = val(s.system, "alerts") || [];
  let lamp = { lvl: "ok", text: "Healthy" };
  if (memPct >= 80) lamp = { lvl: "warn", text: `Memory ${Math.round(memPct)}% used` };
  if (fullest && fullest.percent >= lim - 10) lamp = { lvl: "warn", text: `Disk ${fullest.path} ${Math.round(fullest.percent)}% full` };
  if (has(n.temp_cpu) && n.temp_cpu >= tempLim - 15) lamp = { lvl: "warn", text: `CPU at ${Math.round(n.temp_cpu)} °C` };
  if (b && b.ac === false && b.percent < 30) lamp = { lvl: "warn", text: `Battery at ${b.percent}%` };
  if (snap.old) lamp = { lvl: "warn", text: "Home snapshot is old" };
  if (failed.length) lamp = { lvl: "bad", text: `${plural(failed.length, "service", "services")} failed` };
  if (smartBad) lamp = { lvl: "bad", text: "SSD reports a problem" };
  if (alerts.length) lamp = { lvl: "bad", text: alerts[0].title };
  return lamp;
}

// ---- upkeep ------------------------------------------------------------------------------------

/**
 * The upkeep list of the web page: each item `{ lvl, what, step, yours }`, the pinned tools and the
 * lamp (the highest-ranked item wins, as there).
 */
export function upkeep(s, now) {
  const u = val(s?.system, "updates");
  const l = val(s?.system, "last_update");
  const minAge = s?.limits?.pin_min_age_days || 7;
  const timer = allUnits(s).find((x) => x.unit === "dnf5-automatic.timer");
  const next = timer?.next ? clock(timer.next, now) : null;
  const items = [];
  let lamp = { lvl: "ok", text: "Nothing to do" }, rank = 0;
  const raise = (lvl, text, r) => { if (r > rank) { lamp = { lvl, text }; rank = r; } };
  const checked = tsOf(s?.system, "updates");
  const checkedText = checked ? ` Checked ${ago(now - checked)} ago.` : "";

  if (!u) items.push({ lvl: "off", what: "Updates not checked yet", step: "The first check runs shortly after the collector starts." });
  else {
    if (!u.updates_ok) {
      items.push({ lvl: "warn", what: "The update check failed", step: "The collector tries again at the next check." });
      raise("warn", "Update check failed", 1);
    } else if (u.updates) {
      items.push({ lvl: "ok", what: `${plural(u.updates, "update waits", "updates wait")}`, step: `dnf5-automatic installs them${next ? ` ${next}` : " at the next run"}.${checkedText}`, packages: u.packages });
    } else {
      items.push({ lvl: "ok", what: "No updates wait", step: `${next ? `Next automatic update ${next}.` : ""}${checkedText}`.trim() });
    }
    if (u.restart_needed === true) {
      items.push({ lvl: "warn", what: "Restart needed", step: "Restart the box when no agent session runs.", yours: true });
      raise("warn", "Restart needed", 3);
    } else if (u.restart_needed === false) items.push({ lvl: "ok", what: "No restart needed", step: "" });
  }
  if (l) {
    if (l.running) {
      items.push({ lvl: "warn", what: "Automatic update runs now", step: "Do not restart the box until it ends.", yours: true });
      raise("warn", "Update runs now", 2);
    } else if (!l.finished) items.push({ lvl: "off", what: "No automatic update since boot", step: next ? `The next one runs ${next}.` : "" });
    else if (l.ok) items.push({ lvl: "ok", what: "Last automatic update: OK", step: `It ran ${clock(l.finished, now)}.${l.state ? ` ${l.state}` : ""}` });
    else {
      items.push({ lvl: "bad", what: "Last automatic update failed", step: `It ran ${clock(l.finished, now)} and ended with ${l.exit ? `exit code ${l.exit}` : `"${l.result}"`}. See Logs.`, yours: true });
      raise("bad", "Update failed", 5);
    }
  }
  if (u) {
    if (u.secure_boot) items.push({ lvl: "ok", what: "Secure Boot is on", step: "" });
    else {
      items.push({ lvl: "bad", what: "Secure Boot is off", step: "Turn it on in the firmware setup.", yours: true });
      raise("bad", "Secure Boot off", 4);
    }
  }

  const pinned = val(s?.system, "pinned");
  const pins = { checked: Boolean(pinned), minAge, ready: [], waiting: [], current: [], noData: [], failed: [] };
  if (pinned) {
    for (const p of pinned) {
      if (p.error) pins.failed.push(p);
      if (p.error && !p.latest) pins.noData.push(p);
      else if (p.old && p.candidate) pins.ready.push(p);
      else if (p.old) pins.waiting.push(p);
      else pins.current.push(p);
    }
    if (pins.ready.length) {
      raise("warn", `${plural(pins.ready.length, "pinned tool", "pinned tools")} to update`, 1);
      items.push({ lvl: "warn", what: `${plural(pins.ready.length, "pinned tool has", "pinned tools have")} a version that is safe to pin`, step: "Change the pin in the Ansible variables on the Mac, then run the playbook.", yours: true, pins: true });
    }
  }
  return { items, lamp, pins };
}

/** When a pinned tool's newest version becomes safe to pin, or null. */
export function safeFrom(p, minAge) {
  return p.latest_date ? p.latest_date + minAge * 86400 : null;
}

/** git and gist versions are commit hashes: the short form. */
export const shortVersion = (p, v) => (v == null ? "–" : p.kind === "git" || p.kind === "gist" ? String(v).slice(0, 7) : String(v));

// ---- alerts and logs ---------------------------------------------------------------------------

export function alerts(s) {
  const active = [...(val(s?.system, "alerts") || []), ...(val(s?.agents, "alerts") || [])]
    // A session that waits on you is the agents list's to show.
    .filter((a) => !String(a.key || "").startsWith("agt:wait:"))
    .sort((a, b) => b.first_ts - a.first_ts);
  const cleared = [...(val(s?.system, "alerts_cleared") || []), ...(val(s?.agents, "alerts_cleared") || [])]
    .filter((a) => !String(a.key || "").startsWith("agt:wait:"))
    .sort((a, b) => b.cleared_ts - a.cleared_ts);
  return { active, cleared };
}

/** Warnings and errors of the last 7 days, newest first. */
export function problems(s) {
  return [...(val(s?.system, "problems") || []), ...(val(s?.agents, "problems") || [])].sort((a, b) => b.ts - a.ts);
}

/** Every collected log line (system and user units), newest first; of one unit when given. */
export function logLines(s, unit = null) {
  const all = [...(val(s?.system, "logs") || []), ...(val(s?.agents, "logs") || [])];
  return (unit ? all.filter((l) => l.unit === unit) : all).sort((a, b) => b.ts - a.ts);
}

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
export const cleanMsg = (m) => String(m ?? "").replace(ANSI, "");

// ---- graphs ------------------------------------------------------------------------------------

/**
 * One column of `/api/history` as at most `n` values, each the highest of its group (a peak must
 * not vanish). `fn` maps a raw value.
 */
export function series(history, col, n = 80, fn = (v) => v) {
  const i = history?.columns?.indexOf(col) ?? -1;
  if (i < 0 || !history.points?.length) return [];
  const pts = history.points.map((r) => r[i]).filter(has).map(fn);
  if (pts.length <= n) return pts;
  const out = [];
  for (let k = 0; k < n; k++) {
    const a = Math.floor((k * pts.length) / n), b = Math.max(a + 1, Math.floor(((k + 1) * pts.length) / n));
    out.push(Math.max(...pts.slice(a, b)));
  }
  return out;
}

/** A round top for a graph's scale: 5, 10, 20, 25, 50, 100, … */
export function niceTop(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

// ---- processes ---------------------------------------------------------------------------------

/**
 * CPU % of each process from two readings of its CPU ticks. `prev` is the last reading
 * (`{ t, ticks: Map }`); returns the new reading and the rows.
 */
export function processes(fast, prev) {
  const rows = [];
  const ticks = new Map();
  const tck = fast?.tck || 100, page = fast?.page || 4096;
  const dt = prev && fast ? fast.t - prev.t : 0;
  for (const [pid, ppid, tk, rss, comm, cmd, cwd, unit, container] of fast?.procs || []) {
    ticks.set(pid, tk);
    const before = prev?.ticks.get(pid);
    const cpu = dt > 0 && has(before) ? Math.max(0, ((tk - before) / tck / dt) * 100) : null;
    rows.push({ pid, ppid, cpu, rss: rss * page, comm, cmd, cwd: cwd ?? null, unit: unit || null, container: Boolean(container) });
  }
  rows.sort((a, b) => (b.cpu ?? -1) - (a.cpu ?? -1) || b.rss - a.rss);
  return { reading: fast ? { t: fast.t, ticks } : prev, rows };
}

// By name: Herdr's core, the box dashboard, systemd, the desktop session, its keyring and its helpers
// (stopping one logs the desktop out or locks its secrets), the tmux server (it holds every tmux
// session), SSH.
const ESSENTIAL = /herdr-core|(^|\/)hc( |$)|\/lib\/[\w-]*dash\/|systemd|gnome-shell|gnome-session|gnome-keyring|oo7-daemon|gdm-|Xwayland|mutter|xdg-desktop-portal|xdg-document-portal|dbus|pipewire|wireplumber|ssh-agent|sshd|tmux: server/;
// By systemd unit: the dashboard's services, the core, and Remote Control (systemd starts it again:
// `rc off` is its stop).
const ESSENTIAL_UNIT = /^([\w-]*dash-|hc-serve-|hc-shutdown-|claude-rc@)/;

/**
 * Why a process gets no "stop", or null when it may get one: "container" (a container's process
 * runs under the user's ID with DDEV: Docker or DDEV stops it), "unit" (systemd keeps it), or
 * "essential".
 */
export function noStop(p) {
  if (p.container) return "container";
  if (p.unit && ESSENTIAL_UNIT.test(p.unit)) return "unit";
  return ESSENTIAL.test(`${p.comm} ${p.cmd}`) ? "essential" : null;
}

/** May the page offer "stop" for this process? */
export const essential = (p) => noStop(p) !== null;

/** May the page offer "restart" for this unit? Only the user's own, never the core's (that cuts
 * Herdr's connection) and never Remote Control's (that ends the phone's sessions: `rc off`). */
export const restartable = (u) => u.scope === "user" && !/^(hc-|claude-rc@)/.test(u.unit);

/** The listening TCP ports of the user's own programs (the rest belong to the system). */
export function listeners(fast) {
  const rows = [];
  const seen = new Set();
  for (const p of fast?.ports || []) {
    if (!p.pids?.length) continue;
    const host = String(p.host).replace(/%.*$/, "");
    const key = `${p.port}:${p.pids.join(",")}`;
    const row = seen.has(key) ? null : { port: p.port, hosts: [host], pids: p.pids, names: p.names, cwd: p.cwd };
    if (row) { seen.add(key); rows.push(row); } else rows.find((r) => `${r.port}:${r.pids.join(",")}` === key)?.hosts.push(host);
  }
  return rows.sort((a, b) => a.port - b.port);
}

/** Only this machine can reach a port bound to loopback. */
export const loopbackOnly = (r) => r.hosts.every((h) => /^(127\.|::1$|\[::1\]$|localhost$)/.test(h));

/** The project folder a path is in: `{ name, rest }` against the projects' `dir`. */
export function projectOf(path, items, dir) {
  if (!path || !dir) return null;
  for (const p of items || []) {
    const root = `${dir}/${p.path || p.name}`;
    if (path === root || path.startsWith(root + "/")) return { name: p.name, rest: path.slice(root.length) };
  }
  return null;
}

// ---- Herdr core and Docker ---------------------------------------------------------------------

const num = (v) => (/^\d+$/.test(String(v ?? "")) ? Number(v) : null);

/** The core's units: serve and hold (shutdown is only a stop order). */
export function coreUnits(fast) {
  return (fast?.hc || [])
    .filter((u) => /^hc-(serve|hold)-/.test(u.Id || ""))
    .map((u) => ({ id: u.Id, kind: u.Id.startsWith("hc-serve-") ? "Core" : "Terminal holder", active: u.ActiveState,
      memory: num(u.MemoryCurrent), cpu_ns: num(u.CPUUsageNSec), tasks: num(u.TasksCurrent) }));
}

/** "1.322GB (24%)" → 1322000000. Docker's units are decimal. */
export function dockerBytes(text) {
  const m = /^([\d.]+)\s*([kMGT]?B)/i.exec(String(text ?? "").trim());
  if (!m) return null;
  const mult = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, TB: 1e12 }[m[2].toUpperCase()] ?? 1;
  return Math.round(Number(m[1]) * mult);
}

export function docker(slow) {
  return (slow?.docker || []).map((r) => ({ type: r.Type, total: Number(r.TotalCount) || 0, active: Number(r.Active) || 0,
    size: dockerBytes(r.Size), reclaimable: dockerBytes(r.Reclaimable), reclaimText: r.Reclaimable }));
}

// ---- connection --------------------------------------------------------------------------------

/**
 * How the box reaches this Mac: the Tailscale peer behind Herdr's SSH connection (several when
 * other devices are connected too: the one with the most traffic first).
 */
export function connection(slow, rtt) {
  const peers = [...(slow?.peers || [])].sort((a, b) => (b.rx || 0) + (b.tx || 0) - (a.rx || 0) - (a.tx || 0));
  const p = peers[0];
  if (!slow) return { lvl: "off", text: "Reading…", peers };
  if (!p) return { lvl: "off", text: "No Tailscale peer behind the SSH connection", peers, rtt };
  const relayed = !p.addr || /^DERP/i.test(p.via || "");
  const ms = has(p.ms) ? Math.round(p.ms) : null;
  const text = relayed
    ? `Relayed through ${p.relay || "DERP"}${ms !== null ? `, ${ms} ms` : ""}`
    : `Direct${ms !== null ? `, ${ms} ms` : ""}`;
  return { lvl: relayed ? "warn" : "ok", text, relayed, ms, peer: p, peers, rtt };
}

// ---- projects ----------------------------------------------------------------------------------

/**
 * The projects of the box with their Herdr space on that machine (if one is in the folder). A
 * space is in a project when its folder is the project's folder or inside it.
 */
export function projects(s, spaceList, machine) {
  const data = val(s?.agents, "projects");
  const sizes = val(s?.agents, "project_sizes") || {};
  const dir = data?.dir;
  return (data?.items || []).map((p) => {
    const root = dir ? `${dir}/${p.path || p.name}` : null;
    const space = root ? spaceList.find((sp) => sp.machine === machine && sp.folder && (sp.folder === root || sp.folder.startsWith(root + "/"))) : null;
    return { ...p, root, size: sizes[p.name] ?? null, space: space ? { id: space.id, name: space.name } : null,
      safe: /^[A-Za-z0-9._-]+$/.test(p.name) && !p.duplicate };
  });
}

// ---- backups -----------------------------------------------------------------------------------

/** The backup timers of the box (their names say it), and the snapshot ages. */
export function backupUnits(s) {
  return allUnits(s).filter((u) => /backup|snapshot/.test(u.unit) && !/prune/.test(u.unit));
}

/** The Mac's nightly pull: a lamp. `pull` comes from collect.backupPull. */
export function pullLamp(pull, now) {
  if (!pull?.configured) return { lvl: "off", text: "Not set up in box-dashboard.local.json" };
  if (pull.loaded === false) return { lvl: "warn", text: "The launchd job is not loaded" };
  const days = pull.last_ok ? (now - pull.last_ok) / 86400 : null;
  if (pull.exit && pull.exit !== 0) return { lvl: days !== null && days < 2 ? "warn" : "bad", text: `Last run ended with ${pull.exit}${pull.last_ok ? `; last good pull ${ago(now - pull.last_ok)} ago` : ""}` };
  if (days === null) return { lvl: "warn", text: "No good pull yet" };
  if (days >= 2) return { lvl: "bad", text: `Last good pull ${ago(now - pull.last_ok)} ago` };
  return { lvl: "ok", text: `Last good pull ${ago(now - pull.last_ok)} ago` };
}

// ---- the overview: is anything wrong -----------------------------------------------------------

/** The backups as one lamp: the box's timers, the home snapshot's age, the Mac's nightly pull. */
export function backupLamp(state, pull, now) {
  if (!state) return { lvl: "off", text: "Reading…" };
  const failed = backupUnits(state).filter((u) => u.active === "failed" || (u.result && u.result !== "success"));
  const snap = snapshots(state, now);
  const pl = pullLamp(pull, now);
  if (failed.length) return { lvl: "bad", text: `${unitName(failed[0])} failed` };
  if (pl.lvl === "bad" || pl.lvl === "warn") return { lvl: pl.lvl, text: `Mac pull: ${pl.text.charAt(0).toLowerCase()}${pl.text.slice(1)}` };
  if (snap.old) return { lvl: "warn", text: "Home snapshot is old" };
  const home = snap.snaps.home;
  return { lvl: "ok", text: [home?.newest ? `Snapshot ${ago(now - home.newest)} ago` : null, pull?.configured && pull.last_ok ? `pull ${ago(now - pull.last_ok)} ago` : null].filter(Boolean).join(", ") || "OK" };
}

// Tailscale's relay regions, by their code (`tailscale netcheck` names them).
const DERP = { fra: "Frankfurt", nue: "Nuremberg", ams: "Amsterdam", lhr: "London", par: "Paris", mad: "Madrid", waw: "Warsaw", hel: "Helsinki",
  nyc: "New York", iad: "Ashburn", tor: "Toronto", ord: "Chicago", mia: "Miami", dfw: "Dallas", den: "Denver", sea: "Seattle", lax: "Los Angeles",
  sfo: "San Francisco", sin: "Singapore", tok: "Tokyo", hkg: "Hong Kong", syd: "Sydney", blr: "Bengaluru", sao: "São Paulo", jnb: "Johannesburg", nai: "Nairobi" };
export const derpName = (code) => DERP[String(code ?? "").toLowerCase()] ?? (code || "a relay");

/**
 * The three sentences at the top, each `{ id, level, one, two }`: the box (data, health and
 * backups: the worst speaks), the upkeep, and the connection to this Mac. `name` is the machine's
 * name as shown.
 */
export function verdicts({ state, now, error, slow, rtt, pull, name }) {
  const out = [];
  const data = dataLamp(state, now, error);
  if (!state) {
    out.push({ id: "box", level: data.lvl, one: data.lvl === "bad" ? `No answer from ${name}.` : `Reading ${name}…`, two: data.lvl === "bad" ? data.text : "" });
    return out;
  }
  const health = healthLamp(state, now);
  const backups = backupLamp(state, pull, now);
  const n = val(state.system, "now") || {};
  const host = val(state.system, "host") || {};
  const facts = [has(n.cpu) ? `CPU ${Math.round(n.cpu)}%` : null,
    n.mem_total ? `memory ${(n.mem_used / GiB).toFixed(1)} of ${Math.round(n.mem_total / GiB)} GiB` : null,
    has(n.temp_cpu) ? `${Math.round(n.temp_cpu)} °C` : null].filter(Boolean).join(", ");
  const up = host.boot ? `Up ${ago(now - host.boot)}.` : "";
  const cap = (x) => `${x.charAt(0).toUpperCase()}${x.slice(1)}`;
  const worstOf = [health, data, backups].reduce((a, b) => (RANK[b.lvl] > RANK[a.lvl] ? b : a));
  if (worstOf.lvl === "ok" || worstOf.lvl === "off") out.push({ id: "box", level: "ok", one: `${name} is healthy.`, two: `${cap(facts)}. ${up}`.trim() });
  else out.push({ id: "box", level: worstOf.lvl, one: `${cap(worstOf.text)}.`, two: `${cap(facts)}. ${up}`.trim() });

  const u = upkeep(state, now);
  const ok = u.items.filter((i) => i.lvl === "ok" && !i.yours).map((i) => i.what);
  const yours = u.items.find((i) => i.yours && (u.lamp.lvl === "bad" ? i.lvl === "bad" : true));
  if (u.lamp.lvl === "ok") {
    const first = u.items.find((i) => i.step && i.lvl === "ok");
    out.push({ id: "upkeep", level: "ok", one: "Nothing to do.", two: [ok[0] ? `${ok[0]}.` : null, first?.step].filter(Boolean).join(" ") });
  } else {
    const ready = u.pins.ready.map((p) => p.name);
    const two = u.lamp.text.includes("pinned") ? `${ready.slice(0, 3).join(", ")}${ready.length > 3 ? ", …" : ""}: change the pin, then run the playbook.` : yours?.step ?? "";
    out.push({ id: "upkeep", level: u.lamp.lvl, one: `${u.lamp.text}.`, two });
  }

  const c = connection(slow, rtt);
  const trip = has(rtt) ? `Herdr round trip ${rtt} ms.` : "";
  if (!slow) out.push({ id: "connection", level: "none", one: "Checking the connection…", two: trip });
  else if (!c.peer) out.push({ id: "connection", level: "none", one: "No Tailscale path seen.", two: `${c.text}. ${trip}`.trim() });
  else if (c.relayed) out.push({ id: "connection", level: "warn", one: `Relayed through ${derpName(c.peer.relay)}${c.ms !== null ? `, ${c.ms} ms` : ""}.`, two: `No direct path to this Mac. ${trip}`.trim() });
  else out.push({ id: "connection", level: "ok", one: `Direct to this Mac${c.ms !== null ? `, ${c.ms} ms` : ""}.`, two: trip });
  return out;
}

// ---- what needs the person ---------------------------------------------------------------------

/** The page's tabs, in their order: the digit keys choose them. */
export const TABS = ["overview", "projects", "processes", "services", "upkeep", "logs"];

/**
 * The rows of "Needs you" on the overview, worst first: each `{ key, lvl, what, step, tab }`, where
 * `tab` is the tab that shows its cause (null: nothing more to show). An alert of the box speaks
 * for its cause, so the same failed unit or old snapshot is not listed twice. `read`: the shared
 * read marks (`{ alerts: [keys], logs: ts }`).
 */
export function needs({ state, now, error = null, pull = null, slow = null, rtt = null, read = {} }) {
  if (!state) return [];
  const rows = [];
  const seen = new Set(read.alerts || []);
  const active = alerts(state).active;
  const alerted = (part) => active.some((a) => String(a.key || "").includes(part));
  for (const a of active) {
    const k = String(a.key || "");
    rows.push({ key: `alert:${k}`, lvl: "bad", what: a.title, step: `for ${span(now - a.first_ts)}`, unread: !seen.has(a.key),
      tab: k.includes(":unit:") ? "services" : /:(snapshot|disk)/.test(k) ? "upkeep" : null });
  }
  const data = dataLamp(state, now, error);
  if (data.lvl === "warn" || data.lvl === "bad") rows.push({ key: "data", lvl: data.lvl, what: data.text, step: "", tab: null });

  const backups = new Set(backupUnits(state).map((u) => u.unit));
  for (const u of allUnits(state)) {
    const failedRun = backups.has(u.unit) && u.result && u.result !== "success";
    if (u.active !== "failed" && !failedRun) continue;
    if (alerted(`:unit:${u.unit}`)) continue;
    rows.push({ key: `unit:${u.scope}:${u.unit}`, lvl: "bad", what: `${unitName(u)} failed`, step: u.result && u.result !== "success" ? u.result : "", tab: backups.has(u.unit) ? "upkeep" : "services" });
  }

  const n = val(state.system, "now") || {};
  const lim = state.limits?.disk_percent || 90, tempLim = state.limits?.temp_celsius || 90;
  const memPct = n.mem_total ? (100 * n.mem_used) / n.mem_total : null;
  const memLvl = level(memPct, 80, 92);
  if (memLvl) rows.push({ key: "mem", lvl: memLvl, what: `Memory ${Math.round(memPct)}% used`, step: "See what holds it.", tab: "processes" });
  const tempLvl = level(n.temp_cpu, tempLim - 15, tempLim - 5);
  if (tempLvl && !alerted(":temp")) rows.push({ key: "temp", lvl: tempLvl, what: `CPU at ${Math.round(n.temp_cpu)} °C`, step: `The limit is ${tempLim} °C.`, tab: "processes" });
  for (const d of val(state.system, "disks") || []) {
    const l = level(d.percent, lim - 10, lim);
    if (l && !alerted(":disk")) rows.push({ key: `disk:${d.path}`, lvl: l, what: `Disk ${d.path} ${Math.round(d.percent)}% full`, step: `${bytes(d.free)} free.`, tab: "upkeep" });
  }
  if ((val(state.system, "smart") || []).some((d) => d.passed === false || d.media_errors > 0)) rows.push({ key: "smart", lvl: "bad", what: "The SSD reports a problem", step: "", tab: "upkeep" });
  const b = val(state.system, "battery");
  if (b && b.ac === false && b.percent < 30) rows.push({ key: "battery", lvl: b.percent < 15 ? "bad" : "warn", what: `Battery at ${b.percent}%`, step: "The box runs on battery.", tab: "upkeep" });

  const u = upkeep(state, now);
  for (const [i, it] of u.items.entries()) {
    if (it.pins || (it.lvl !== "warn" && it.lvl !== "bad")) continue;
    rows.push({ key: `upkeep:${i}:${it.what}`, lvl: it.lvl, what: it.what, step: it.step, tab: "upkeep" });
  }
  for (const p of u.pins.ready) {
    rows.push({ key: `pin:${p.name}`, lvl: "warn", what: p.name, step: `${shortVersion(p, p.version)} → ${shortVersion(p, p.candidate)} is safe to pin`, tab: "upkeep" });
  }

  if (snapshots(state, now).old && !alerted(":snapshot")) rows.push({ key: "snapshot", lvl: "warn", what: "The home snapshot is old", step: "", tab: "upkeep" });
  const pl = pullLamp(pull, now);
  if (pl.lvl === "warn" || pl.lvl === "bad") rows.push({ key: "pull", lvl: pl.lvl, what: "Backup pull to this Mac", step: pl.text, tab: "upkeep" });

  const c = connection(slow, rtt);
  if (c.relayed) rows.push({ key: "relay", lvl: "warn", what: `Relayed through ${derpName(c.peer?.relay)}`, step: "Tailscale found no direct path to this Mac.", tab: "services" });

  const fresh = problems(state).filter((l) => l.ts > (read.logs ?? 0));
  if (fresh.length) {
    const errors = fresh.filter((l) => l.prio <= 3).length;
    const units = [...new Set(fresh.map((l) => String(l.unit || "").replace(/\.service$/, "")))];
    const what = errors === fresh.length ? plural(errors, "new error", "new errors") : errors ? `${plural(fresh.length, "new line", "new lines")}, ${plural(errors, "error", "errors")}` : plural(fresh.length, "new warning", "new warnings");
    rows.push({ key: "logs", lvl: "warn", what: `${what} in the logs`, step: `${units.slice(0, 3).join(", ")}${units.length > 3 ? ", …" : ""}`, tab: "logs", count: fresh.length });
  }
  return rows.map((r, i) => [r, i]).sort((a, b) => RANK[b[0].lvl] - RANK[a[0].lvl] || a[1] - b[1]).map(([r]) => r);
}

/** What each tab's name carries: `{ <tab>: { lvl, count } }`, from the rows of needs(). */
export function tabMarks(rows) {
  const out = {};
  for (const r of rows) {
    if (!r.tab) continue;
    const m = (out[r.tab] ??= { lvl: "ok", count: 0 });
    m.lvl = worst(m.lvl, r.lvl);
    m.count += r.count ?? 1;
  }
  return out;
}

// ---- the charts --------------------------------------------------------------------------------

/**
 * One column of `/api/history` as runs of `[ts, value]`: a new run starts where the box left a gap
 * (off, asleep), so the line is not drawn across it. Also the window `{ start, end }` in seconds.
 */
export function timeline(history, col, fn = (v) => v) {
  const i = history?.columns?.indexOf(col) ?? -1;
  const pts = i < 0 ? [] : (history.points || []).filter((r) => has(r[i])).map((r) => [r[0], fn(r[i])]);
  const step = (history?.bucket || 10) * 2.5;
  const runs = [];
  for (const p of pts) {
    const run = runs[runs.length - 1];
    if (run && p[0] - run[run.length - 1][0] <= step) run.push(p);
    else runs.push([p]);
  }
  const end = pts.length ? pts[pts.length - 1][0] : null;
  const hours = history?.hours || 24;
  return { runs, end, start: end === null ? null : end - hours * 3600, last: pts.length ? pts[pts.length - 1] : null,
    peak: pts.length ? Math.max(...pts.map((p) => p[1])) : null };
}

/** The value of the run point nearest to `ts`, or null. */
export function valueAt(tl, ts) {
  let best = null, d = Infinity;
  for (const run of tl.runs) for (const p of run) { const k = Math.abs(p[0] - ts); if (k < d) { d = k; best = p; } }
  return best;
}

const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/**
 * The time marks under a chart, `{ at, label }` in seconds: every 15 minutes of an hour, every 6
 * hours of a day (midnight named by its weekday), every midnight of a week.
 */
export function timeTicks(start, end) {
  const span = end - start;
  const out = [];
  if (span <= 2 * 3600) {
    const d = new Date(start * 1000); d.setSeconds(0, 0); d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15);
    for (let t = d.getTime() / 1000; t <= end; t += 900) if (t >= start) out.push({ at: t, label: hhmm(new Date(t * 1000)) });
  } else if (span <= 36 * 3600) {
    const x = new Date(start * 1000); x.setMinutes(0, 0, 0);
    while (x.getTime() / 1000 < start || x.getHours() % 6 !== 0) x.setHours(x.getHours() + 1);
    for (; x.getTime() / 1000 <= end; x.setHours(x.getHours() + 6)) out.push({ at: x.getTime() / 1000, label: x.getHours() === 0 ? WEEKDAY[x.getDay()] : hhmm(x) });
  } else {
    const d = new Date(start * 1000); d.setHours(24, 0, 0, 0);
    for (let x = new Date(d); x.getTime() / 1000 <= end; x.setDate(x.getDate() + 1)) out.push({ at: x.getTime() / 1000, label: WEEKDAY[x.getDay()] });
  }
  return out;
}

/** "22:15" on a chart of an hour or a day, "Sat 22:00" on a week's. */
export function tickTime(ts, hours) {
  const d = new Date(ts * 1000);
  return hours > 36 ? `${WEEKDAY[d.getDay()]} ${hhmm(d)}` : hhmm(d);
}

/** The services and the timers of a unit list, failed first. */
export function splitUnits(units) {
  const bad = (u) => (u.active === "failed" ? 0 : 1);
  const services = units.filter((u) => !u.unit.endsWith(".timer")).sort((a, b) => bad(a) - bad(b));
  const timers = units.filter((u) => u.unit.endsWith(".timer")).sort((a, b) => bad(a) - bad(b) || (a.next ?? Infinity) - (b.next ?? Infinity));
  return { services, timers };
}

// ---- hide names --------------------------------------------------------------------------------

/**
 * A function that replaces each real name in free text (log lines, alert titles, command lines)
 * with its alias: the projects, the host, the user and the home folder. Longest first.
 */
export function scrubber(pairs) {
  const list = pairs.filter(([real]) => real && String(real).length > 1).sort((a, b) => String(b[0]).length - String(a[0]).length);
  if (!list.length) return (t) => String(t ?? "");
  const esc = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(list.map(([r]) => esc(r)).join("|"), "g");
  const map = new Map(list.map(([r, a]) => [String(r), a]));
  return (t) => String(t ?? "").replace(re, (m) => map.get(m) ?? m);
}

// ---- this Mac ----------------------------------------------------------------------------------

/** The local file's settings: `{ machine?, port?, backup_pull?: { status_file?, launchd_label? }, admin_repo? }`. */
export function parseLocal(text) {
  if (!text) return {};
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch (e) {
    return { error: `box-dashboard.local.json: ${e.message}` };
  }
}

/** `launchctl list <label>`: its last exit status, or null. */
export function parseLaunchctl(text) {
  const m = /"LastExitStatus"\s*=\s*(-?\d+)/.exec(String(text ?? ""));
  return m ? Number(m[1]) : null;
}
