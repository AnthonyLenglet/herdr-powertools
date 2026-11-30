# Box Dashboard

A dialog on a remote dev box, in the style of Agent Usage: an overview (is anything wrong, what needs you, the load) and five tabs with one subject each. It reads the box's own web dashboard (the `dashboard` role of the box's Ansible repository) through Herdr's connection to the machine and adds what only Herdr can see. It is private: no `RECIPE.md`, no `preview.png`, no gallery card and no README section, and the README's install loop skips a package without a recipe.

It leaves out what other panels show: agents and their sessions (the agents list), Claude and Codex limits and tokens (`agent-usage`), git (`git-panel`, the sidebar) and DDEV or Compose containers (`spaces-sidebar`).

## The dialog

A dialog, 1280 px wide and 0.66 of the window's height (`mod.json`), opened from the palette (**Box Dashboard**) or the status-row lamp. Under the header are six tabs, chosen with a click or the keys 1 to 6. A tab's name carries what waits there: a dot in the level's color, or the count of new log lines. Each tab scrolls by itself.

The two earlier designs put everything on one screen (seven sections in a Settings-like window, then one long page of nine lists) and the owner called the second "too chaotic, not usable": too much at once, no order to read it in, noisy details. So the rules now are: one subject for each tab, only the overview answers "is anything wrong", and a list that would only say "nothing" is not drawn.

1. **Overview**: the three sentences with a colored bar (`model.verdicts`): the box (the worst of health, data and backups speaks), the upkeep, the connection to this Mac. A click on the second or third shows its tab. **Needs you** (`model.needs`): one row for each thing that is wrong, worst first, with the tab that shows its cause at its end (a click goes there); "Nothing." on a quiet box. An alert of the box speaks for its cause, so a failed unit or an old snapshot is not listed twice. Then the range tabs (1 hour, 24 hours, 7 days) and three columns: CPU, Memory, Temperature, each with its figure, a line chart with its area, and three rows under it (Busiest now, Largest, Disks). The overview only reads and leads: it has no link that changes the box.
2. **Projects**: the projects (Remote Control on and off, open or show the space), the listening ports of the user's programs (copy a tunnel command), and the Herdr terminals without a pane, only when there are some.
3. **Processes**: the user's processes at full width, with the command line, ordered by CPU or by memory, each with stop where it is allowed; btop in a tab.
4. **Services**: the services (logs, restart), the timers, Herdr's core units, and the connection to this Mac.
5. **Upkeep**: the updates, the pinned tools, the backups, the disks with the SSD and the battery, and Docker's disk use (prune).
6. **Logs**: warnings and errors or all lines, a unit's own lines (a click on a unit's name, or "logs" on the Services tab), "follow in a tab" for a user unit.

Under 1000 px wide the columns stack (`fit()`).

## Files and state

- `mod.json`: `place: none`, the dialog's size and the palette entry.
- `main.js`: the data, the polling, the actions, the header and the frame. One reading every 10 s while Herdr's window is visible (`window().visible`), a second one 2.5 s after opening (CPU % needs two), and every 60 s the slow reading, the charts' history and the Mac's backup pull. Keys: Esc closes, R reads again, H flips hide names, 1 to 6 choose the tab. `props.focus: false` shows it without taking the keyboard and `props.tab` opens it on that tab (a window opened for a screenshot).
- `views.js`: the tabs. `ui.js`: the rows and controls. `charts.js`: the charts.
- `collect.js`: what runs where. Both box scripts run through `exec("python3", ["-c", …], { on: machine })` as the work user and only read:
  - `FAST_PY`: `GET 127.0.0.1:<port>/api/state` of the box dashboard, the user's processes from `/proc` (CPU ticks, RSS, command line cut at 300 bytes, folder, and from its cgroup the systemd service that holds it and whether a container does), `ss -ltnpH` with each owner's folder, `systemctl --user show 'hc-*'` (the core's units), and the peers of the SSH connections on port 22.
  - `SLOW_PY`: `docker system df`, `tailscale status --json` reduced to the peers behind the SSH connections, and one `tailscale ping`.
  - On the Mac: `stat` of the backup pull's status file and `launchctl list <label>`.
- `model.js`: everything the page concludes, pure (no Herdr import). The lamps follow the box's own page (the role's `static/app.js`: `renderData`, `renderHealth`, `renderUpkeep`), so both say the same. `model.test.mjs` covers it under `node --test`.
- `lamp.js`: the status-row copy (`props: { part: "lamp", statusBlock: "box-status" }`, block `box-status` in `layouts/herdr-powertools.json`). The layout is public, so the block is 0 px wide in the file: the lamp widens it to 30 px with `layout.resize` (a click Herdr keeps in `layouts/.state`) only once a machine runs the box dashboard, and stays visible, grey, while a machine that answered before is away. Everyone else never sees it; without the mod's folder Herdr only lists "no mod folder" in `herdr-app status` (tried with a made-up mod name). It reads `/api/state` every 30 s (looking for a machine every 5 min while none answered) and the Mac's backup pull every 5 min. Its dot is the worst of the data, health, upkeep and backup lamps, and it pulses for a bad lamp or an unread alert. A click runs `mod.open` (again: closes the dialog). It posts one notification for each new alert, with the dialog as its action; the keys it announced are kept in shared state.
- `alias.js`: the shared hide names helper (keep it the same as the other copies; `docs/check-shared.py` lists it). The SVG icons are drawn for this mod in the Lucide style.
- State:
  - `~/.config/herdr-app/box-dashboard.local.json`, ignored by git (the root `.gitignore` allowlist), holds the values that must not be public. Its shape, with placeholders:

    ```json
    {
      "machine": "<herdr machine name>",
      "port": 8765,
      "backup_pull": { "status_file": "<mirror>/last-pull-ok", "launchd_label": "<launchd label of the pull>" },
      "admin_repo": "<path of the box's Ansible repository on this Mac>"
    }
    ```

    Every key is optional. Without `machine`, the dialog and the lamp take the first Herdr machine whose `127.0.0.1:<port>` answers with the state's shape (`system`, `agents`, `now`; `collect.findMachine`), trying the last one that answered first. Without `backup_pull`, the pull row says it is not set up. Without `admin_repo`, Pinned tools has no "open terminal".
  - Shared `box-dashboard.read`: `{ alerts: [keys], logs: ts, machine, notified: [keys] }`: the read marks, the last machine that answered, and the alerts the lamp announced. Nothing else is written.

## Behavior to preserve

- **Agent Usage's vocabulary** (`ui.js`, copied from its `main.js`): type 11.5 / 13 / 15 / 20 / 28 px, rows 20 px, padding 24, column gap 36, words in the UI font and every figure in Geist Mono, levels green (`ansi2`), amber (`ansi3`), red (`ansi1`). A change of look there is a change here.
- **Alignment**: a row is `ui.row()`: the name, dim words, then cells of fixed widths (`fig`, `word`, `track`, `link`, and `gap` where a row has no link), so the cells of a list form columns. The figures end the row, under the names the title's note gives them; a link that does something sits to their left and is dim until the pointer is on it (`act()` in `views.js`). The name is cut last: the dim words give way first. A list's figures are named by its title's note ("last session · size", "size · reclaimable"), never by a header row. Durations in a figure column are compact (`model.span`: "16h 53m").
- **The charts' shapes are made once** for a data version, a column and a width, in a task (`shape()`, `build()`), as in Agent Usage: making them on every draw fills the memory all mods share. A new history reading drops them all. `charts.js` must not import `window` from `herdr`: `window.paint_path` is the engine's global.
- The charts have fixed scales that answer "how near the limit": CPU 0 to 100%, memory 0 to the total, temperature 20 °C to a round top above the limit, with the limit dashed. A gap in the data (the box off) breaks the line (`model.timeline`). The pointer's moment is one for the three charts (`hoverAt`, snapped to 1/120 of the range).
- Read only on the box unless the person presses a link. The dialog never calls the box's action service or its reboot service: actions go through Herdr's SSH connection as the work user, with the same rights as a terminal there, which the agents already have. Reboot, package updates and pin changes are not actions here: the reboot was left out on purpose, and Pinned tools only copies `mac/herdr-pin.sh` (a click on the herdr-core row) and opens a local tab in `admin_repo`.
- The actions: Remote Control on and off (`rc on|off <project>`, only for names of `[A-Za-z0-9._-]`), open or show a project's space, stop a process (`kill -TERM`), prune the Docker build cache (`docker builder prune -f`) and dangling images (`docker image prune -f`), restart a user unit, follow a user unit's journal and btop (both in a new tab in a space on that machine), peek, keep or end a terminal without a pane, copy a tunnel command for a loopback port. Every step that stops or removes something asks once more: the link turns red with a "?" for 4 s. Errors show in a toast. A link that leaves the page for a space, a tab or a peek closes the dialog first.
- **Stop** (`model.noStop`, tested) is not offered for: Herdr's core, the box dashboard, systemd, the desktop session with its keyring and portals (stopping one logs the desktop out), D-Bus, PipeWire, SSH and the tmux server (it holds every tmux session); a process of the dashboard's, the core's or a Remote Control service (systemd would start it again); and a process in a container (DDEV runs its containers under the user's ID, so they show among the user's processes: DDEV or Docker stops them). The row's tooltip says which.
- **Restart** (`model.restartable`, tested) is only for the user's own units, never the `hc-*` units (that would cut Herdr's own connection) and never `claude-rc@*` (that ends the phone's open sessions without a word: `rc off` on the Projects tab is its stop).
- The actions were checked against the box's own rules (its Ansible repository: the dashboard's action service, the Herdr and Remote Control pages, the agents' permission rules): each runs as the work user through Herdr's connection, with `exec` and no shell, and none is one the box makes its own agents ask for (`docker system prune`, `docker volume prune`).
- Never `docker container prune` or `docker system prune`: DDEV keeps its paused projects in stopped containers.
- The work user cannot read the system journal (it is not in `systemd-journal`, `adm` or `wheel`; tested). System units show the lines the box's root collector keeps; "follow in a tab" is only for user units.
- Hide names (shared `names.hidden`) covers the whole page: the machine and host (`alias.machine`), projects (`alias.project`), group folders (`alias.folder`), the home folder and the user name in any free text, path, log line, alert, verdict or command line (`v.scrub`, built by `model.scrubber`). A Tailscale peer's address and the SSD's model are not shown while names are hidden.
- A process's folder under `/proc/` (a sandboxed program) is not a place: it is left out (`where()` in `views.js`).
- The lamp must stay invisible (0 px) when no machine runs the box dashboard, and must never write the layout file: the width is a click.
- Dates are formatted by hand (`model.date`, `model.clock`, `model.logTime`, `model.timeTicks`): Herdr's engine ignores locale options and would show US dates.

## Trying it

Run `node --test packages/box-dashboard/mods/box-dashboard/model.test.mjs`, sync, `herdr-app check mods/box-dashboard`, then **Box Dashboard** from the palette (or `herdr-app do mod.open --name box-dashboard`) and `herdr-app shot`. A dialog takes the owner's keyboard, and R, H and the digits are its keys: while the owner works in Herdr, shoot it as a window instead, with a throwaway mod that opens `openOverlay({ mod: "box-dashboard", kind: "window", key: "bd-shot", width: 1280, height: 758, at: { x, y }, props: { focus: false } })`, and close it by opening the same key again and closing the id that returns.

Each tab can be shot the same way with `props: { focus: false, tab: "services" }` (the names are `model.TABS`).

Tried in Herdr 0.1.22 against the real box: the six tabs with real data at 1280 px, shot as a keyless window, and the lamp in the status row with the amber dot of a pinned tool to update. Both box scripts were also run alone (`FAST_PY` about 1 s, `SLOW_PY` about 1.8 s), and `FAST_PY` again with the unit and container fields (126 processes, 12 of them in a container). Not tried: the stacked layout under 1000 px, hide names on the new tabs (the scrubbing is the same code as before), the lamp staying hidden in a setup with no box, and its notification of a new alert. Not tried by hand: every click (the tabs, the rows of Needs you, the action links, the range, order and log tabs, the unfolding lists, "logs" going to the Logs tab, the lamp), the charts' hover reading, and the keys. No action has ever been run from the dialog: that "stop", "restart", "prune" and "RC" do what their commands say is read from the code, not seen.
