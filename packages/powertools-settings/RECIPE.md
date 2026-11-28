# Power Tools Settings

Configure the apps offered in project menus and the defaults used by Quick Actions from a dialog in the command palette.

![Power Tools Settings](preview.png)

## What you see

A native dialog with a section list on the left and a scrolling page on the right. Match Herdr Settings at 880 by 620. Keep the title on a single line. External Apps lists enabled launchers in menu order with switches and reorder arrows. Quick Actions shows the script directory and timeout in minutes.

## How it behaves

Enable, disable and reorder apps, edit a custom launcher, or restore the presets after confirmation. Choose the local script folder with the system picker. Apply the timeout to future background jobs. Escape closes the dialog.

## Built from

Use the host’s theme, native input controls, folder picker and expected-text file writes. The three project menus read the enabled list in `external-apps.json`. The runner reads the script directory and timeout from its existing shared keys.

## Done when

Opening preferences preserves the current configuration. Disabling and re-enabling a custom app keeps its launcher arguments and definitions for other platforms. A stale write preserves the disk version. Both sections open from the palette, and the gear in Quick Actions opens its own section directly.
