// What the dashboard reads from the box, and how. Everything runs through Herdr's own connection to
// the machine (`exec(..., { on })`), as the work user: no tailnet name, no open port. The box's
// collectors (the `dashboard` role of the box's Ansible repository) already gather the state; the dashboard's web server
// answers it on 127.0.0.1. The scripts below add what that page doesn't have (processes, listening
// ports, the Herdr core's units, Docker disk use, the Tailscale path to this Mac). They only read.
//
// The parsing helpers are pure and run under `node` (model.test.mjs).

import { exec, machines, shared, setShared } from "herdr";
import { parseLaunchctl } from "./model.js";

export { parseLocal } from "./model.js";

export const DEFAULT_PORT = 8765;

// Every 10 s: the dashboard state, the user's processes (each with its systemd unit and whether a
// container holds it), the listening ports (with each owner's folder), the Herdr core's units, and
// the peers of the SSH connections (this Mac among them).
export const FAST_PY = String.raw`
import json, os, re, subprocess, sys, time, urllib.request
port = int(sys.argv[1])
out = {"t": time.monotonic(), "tck": os.sysconf("SC_CLK_TCK"), "page": os.sysconf("SC_PAGE_SIZE")}
def run(args):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=5).stdout
    except Exception:
        return ""
try:
    with urllib.request.urlopen("http://127.0.0.1:%d/api/state" % port, timeout=6) as r:
        out["state"] = json.load(r)
except Exception as e:
    out["state_error"] = str(e)
uid = os.getuid()
procs = []
for d in os.listdir("/proc"):
    if not d.isdigit():
        continue
    try:
        if os.stat("/proc/" + d).st_uid != uid:
            continue
        with open("/proc/%s/stat" % d) as f:
            st = f.read()
        r = st.rfind(")")
        comm = st[st.find("(") + 1:r]
        f2 = st[r + 2:].split()
        with open("/proc/%s/cmdline" % d, "rb") as f:
            cmd = f.read(300).replace(b"\0", b" ").decode("utf-8", "replace").strip()
        try:
            cwd = os.readlink("/proc/%s/cwd" % d)
        except Exception:
            cwd = None
        # Its systemd unit (a service of the user's manager) and whether a container holds it.
        unit, ct = "", 0
        try:
            with open("/proc/%s/cgroup" % d) as f:
                cg = f.read(600).strip().split("\n")[-1].partition("::")[2]
            ct = 1 if re.search(r"(docker|libpod|containerd|kubepods)[-/]", cg) else 0
            unit = next((x for x in reversed(cg.split("/")) if x.endswith(".service") and not x.startswith("user@")), "")
        except Exception:
            pass
        procs.append([int(d), int(f2[1]), int(f2[11]) + int(f2[12]), int(f2[21]), comm, cmd, cwd, unit, ct])
    except Exception:
        pass
out["procs"] = procs
ports = []
for line in run(["ss", "-ltnpH"]).splitlines():
    p = line.split()
    if len(p) < 4:
        continue
    host, _, num = p[3].rpartition(":")
    pids = sorted({int(x) for x in re.findall(r"pid=(\d+)", line)})
    names = sorted(set(re.findall(r'\(\("([^"]+)"', line)))
    cwd = None
    for pid in pids:
        try:
            cwd = os.readlink("/proc/%d/cwd" % pid)
            break
        except Exception:
            pass
    ports.append({"host": host, "port": int(num) if num.isdigit() else num, "pids": pids, "names": names, "cwd": cwd})
out["ports"] = ports
units, cur = [], {}
for line in run(["systemctl", "--user", "show", "hc-*", "-p", "Id,ActiveState,MemoryCurrent,CPUUsageNSec,TasksCurrent"]).splitlines():
    if not line.strip():
        if cur:
            units.append(cur)
        cur = {}
        continue
    k, _, v = line.partition("=")
    cur[k] = v
if cur:
    units.append(cur)
out["hc"] = units
peers = set()
for line in run(["ss", "-tnH", "state", "established", "( sport = :22 )"]).splitlines():
    p = line.split()
    if p:
        peers.add(p[-1].rpartition(":")[0].strip("[]"))
out["ssh_peers"] = sorted(peers)
print(json.dumps(out))
`;

// Every 60 s: Docker disk use, and how Tailscale reaches the peers of the SSH connections
// (direct or through a relay, and one ping).
export const SLOW_PY = String.raw`
import json, re, subprocess
def run(args, timeout=8):
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=timeout).stdout
    except Exception:
        return ""
out = {"docker": []}
for line in run(["docker", "system", "df", "--format", "{{json .}}"]).splitlines():
    try:
        out["docker"].append(json.loads(line))
    except Exception:
        pass
peers = set()
for line in run(["ss", "-tnH", "state", "established", "( sport = :22 )"]).splitlines():
    p = line.split()
    if p:
        peers.add(p[-1].rpartition(":")[0].strip("[]"))
try:
    ts = json.loads(run(["tailscale", "status", "--json"]) or "{}")
except Exception:
    ts = {}
me = ts.get("Self") or {}
out["self"] = {"name": me.get("HostName"), "relay": me.get("Relay")}
out["peers"] = []
for p in (ts.get("Peer") or {}).values():
    ips = p.get("TailscaleIPs") or []
    if not set(ips) & peers:
        continue
    row = {"name": p.get("HostName"), "os": p.get("OS"), "online": p.get("Online"), "addr": p.get("CurAddr") or "",
           "relay": p.get("Relay") or "", "rx": p.get("RxBytes"), "tx": p.get("TxBytes")}
    m = re.search(r"via (\S+) in ([\d.]+)\s*ms", run(["tailscale", "ping", "-c", "1", "--timeout", "3s", ips[0]], 6))
    if m:
        row["via"], row["ms"] = m.group(1), float(m.group(2))
    out["peers"].append(row)
print(json.dumps(out))
`;

/** Runs a Python script on the machine and parses its one JSON line. Measures the round trip. */
async function py(machine, code, args, timeout) {
  const started = Date.now();
  const r = await exec("python3", ["-c", code, ...args], { on: machine, timeout });
  const ms = Date.now() - started;
  if (r.code !== 0) throw new Error((r.stderr || `python3 ended with ${r.code}`).trim().split("\n").pop());
  return { data: JSON.parse(r.stdout), ms };
}

export const fast = (machine, port) => py(machine, FAST_PY, [String(port)], 15000);
export const slow = (machine) => py(machine, SLOW_PY, [], 30000);

export async function history(machine, port, hours) {
  const r = await exec("curl", ["-fsS", "-m", "8", `http://127.0.0.1:${port}/api/history?hours=${hours}`], { on: machine, timeout: 12000 });
  if (r.code !== 0) throw new Error((r.stderr || "no answer").trim());
  return JSON.parse(r.stdout);
}

/** The box dashboard's state (`/api/state`), or an error. */
export async function state(machine, port) {
  const r = await exec("curl", ["-fsS", "-m", "8", `http://127.0.0.1:${port}/api/state`], { on: machine, timeout: 12000 });
  if (r.code !== 0) throw new Error((r.stderr || "no answer").trim());
  return JSON.parse(r.stdout);
}

/**
 * True when the machine runs the box dashboard: its 127.0.0.1:<port> answers with the state's shape
 * (another program on the same port must not count).
 */
export async function answers(machine, port) {
  try {
    const s = await state(machine, port);
    return Boolean(s && typeof s === "object" && "system" in s && "agents" in s && "now" in s);
  } catch { return false; }
}

export const READ_KEY = "box-dashboard.read"; // shared: { alerts: [keys], logs: ts, machine, notified: [keys] }

/**
 * The machine to read: the local file's `machine`, else the first Herdr machine that runs the box
 * dashboard (the last one that did is tried first). `{ machine }` or `{ error }`.
 */
export async function findMachine(cfg, port) {
  if (cfg?.machine) return { machine: cfg.machine };
  const names = machines().map((m) => m.name).filter(Boolean);
  const last = shared(READ_KEY)?.machine;
  const order = last && names.includes(last) ? [last, ...names.filter((n) => n !== last)] : names;
  for (const name of order) {
    if (await answers(name, port)) {
      if (name !== last) setShared(READ_KEY, { ...(shared(READ_KEY) || {}), machine: name });
      return { machine: name };
    }
  }
  return { error: names.length
    ? `No connected machine answers on 127.0.0.1:${port}. Set "machine" in box-dashboard.local.json, or connect it in Settings → Machines.`
    : "No other machine is added to Herdr." };
}

// ---- this Mac ----------------------------------------------------------------------------------

/** The Mac's nightly pull of the box: when it last succeeded, and how its last run ended. */
export async function backupPull(cfg) {
  const out = { configured: false };
  const bp = cfg?.backup_pull;
  if (!bp || (!bp.status_file && !bp.launchd_label)) return out;
  out.configured = true;
  if (bp.status_file) {
    try {
      const r = await exec("stat", ["-f", "%m", bp.status_file], { timeout: 5000 });
      out.last_ok = r.code === 0 ? Number(r.stdout.trim()) || null : null;
    } catch { out.last_ok = null; }
  }
  if (bp.launchd_label) {
    try {
      const r = await exec("launchctl", ["list", bp.launchd_label], { timeout: 5000 });
      out.loaded = r.code === 0;
      out.exit = r.code === 0 ? parseLaunchctl(r.stdout) : null;
    } catch { out.loaded = false; }
  }
  return out;
}
