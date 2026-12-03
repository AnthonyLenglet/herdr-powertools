# Power Tools Settings

Open **Power Tools Settings…** from the command palette. Choose a section on the left. Escape or the close button dismisses the dialog.

![Power Tools Settings showing the External Apps section](images/powertools-settings.webp)

**External Apps** controls the local **Open in** menus in File Explorer, Project Search, and Spaces Sidebar. Enable a launcher with its switch. The up and down arrows change the order of enabled apps. Use the pencil to edit a custom launcher. The changes appear the next time you open a menu.

**Add launcher…** accepts a menu name, a unique ID, and the file or folder targets. For a command, enter each argument on its own line. You can also configure file extensions, search-match arguments, or a macOS bundle identifier. Editing a launcher here keeps its definitions for other operating systems. **Restore defaults…** asks before replacing the list with the built-in presets. [External app file format](external-apps.md)

**Quick Actions** lets you choose where agents save new scripts and how long a new background job can run. **Reset** restores the default script directory. Enter the timeout in minutes and click **Apply** or press Enter. The initial timeout is 30 minutes. The gear in the Quick Actions picker opens this section directly. [Quick Actions](quick-actions.md)

**Agent Usage** lets you turn off Docker discovery with **Collect devcontainer usage**. It is on by default and applies to this computer and all connected machines on the next Agent Usage refresh. Docker warnings in Agent Usage link directly to this section. [Agent Usage](usage.md#where-the-figures-come-from)
