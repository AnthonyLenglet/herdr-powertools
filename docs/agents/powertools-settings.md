# Power Tools Settings

Herdr 0.1.18 builds its Settings navigation from a fixed list in `frame/settings/main.js`. The `section` argument to `app.settings` selects a built-in section. Mods have no supported way to add their own sections or controls, so `powertools-settings` hosts External Apps and Quick Actions in a separate dialog.

The command palette opens the dialog through the manifest. Files, Search and Spaces use the same entry point for local external-app menus. The gear in Quick Actions opens the dialog with section `quick`. These links check for the optional settings mod. The full layout uses Herdr’s original sidebar footer.

- `main.js` draws both sections and owns the fields, file reads and saves. Herdr’s Settings dialog requests a width of 880 and its content sets the height to 620. Use those dimensions for every entry point. Leave height out of the overlay spec. The slightly wider navigation column keeps the title on one line. At narrow widths the navigation uses icons.
- `ui.js` styles the controls with the window’s theme. `up.svg` and `down.svg` mark the reorder controls.
- `apps.js` edits the raw document. `app-config.js` contains the shared presets and validation for the three external-app menus and the dialog. All four copies must match.
- The app list lives in `external-apps.json` beside `keys.json`. Missing means built-in presets. An empty apps list is deliberate. The active entries live in `apps`, disabled ones in optional `disabledApps`. Preserve other top-level keys and other platforms’ launcher definitions. Validate both lists together and write with the original text as the expected value. A read error or stale write offers Reload.
- Quick Actions reads its existing shared keys, `quick-actions.scriptDir` and `quick-actions.timeoutMin`. A canceled folder picker leaves the current choice in place. Applying a timeout affects new jobs. The dialog never starts a script or launcher.

Run the package’s Node tests for round trips, hand-edited files, disabled entries, conflicts and timeouts. The screenshot sandbox’s `settings` step renders both sections. In an isolated macOS window, both sections had the same outer bounds as stock Settings at 1.5× zoom and the title fit on one line. A scratch copy exercised the native launcher form, saved and disabled a custom command, reloaded the file, and applied a background timeout. The native folder chooser and physical typing have not been exercised by hand.
