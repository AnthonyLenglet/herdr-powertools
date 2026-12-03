# Power Tools Settings

Configure project menu apps, Quick Actions defaults and Agent Usage collection from a dialog in the command palette.

![Power Tools Settings](preview.png)

## What you see

A native dialog with a section list on the left and a scrolling page on the right. Match Herdr Settings at 880 by 620. Keep the title on a single line. External Apps lists enabled launchers in menu order with switches and reorder arrows. Quick Actions shows the script directory and timeout in minutes. Agent Usage shows a **Collect devcontainer usage** switch, on by default.

## How it behaves

Enable, disable and reorder apps, edit a custom launcher, or restore the presets after confirmation. Choose the local script folder with the system picker. Apply the timeout to future background jobs. Turning off devcontainer usage makes the next Agent Usage refresh collect only host sessions on every machine. Escape closes the dialog.

## Built from

Use the host’s theme, native input controls, folder picker and expected-text file writes. The three project menus read the enabled list in `external-apps.json`. The runner reads the script directory and timeout from its existing shared keys. Store the devcontainer switch in shared `agent-usage.collectDevcontainers`; only `false` disables it.

## Done when

Opening preferences preserves the current configuration. Disabling and re-enabling a custom app keeps its launcher arguments and definitions for other platforms. A stale write preserves the disk version. All sections are accessible from the palette entry. The gear in Quick Actions and the warning in Agent Usage each open their section directly.
