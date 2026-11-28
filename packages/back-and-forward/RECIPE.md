# Back and Forward

Return to the tab and pane you left when you switched workspaces or jumped to an agent. Right-click either status bar arrow to jump directly to a recent workspace.

![Recent workspaces menu and the Back and Forward arrows](preview.png)

## What you see

Place two 28 px buttons side by side in the status bar, Back on the left and Forward on the right. Center an 18 px chevron in each. Highlight the button background on hover when a visit is available, and dim the arrow when it reaches the end of history. The 260 px wide **Recent workspaces** popup lists one row per open workspace you’ve visited, most recent first. Check the current workspace and show the machine name beside remote workspaces. After ten rows the list scrolls.

## How it behaves

Switching tabs or spaces adds a visit. Switching panes updates the pane to restore for that visit. Back and Forward retrace those visits, skipping closed tabs. Choosing a different tab after going back discards the forward visits. The recent-workspace list still remembers those spaces. Right-click works even on a dim arrow. Choosing a workspace opens its currently selected tab.

## Built from

Mount one visible block in a 28 px status row in your layout.

```json
{ "id": "back-forward", "type": "block", "size": { "px": 76 }, "content": { "mod": "back-and-forward" } }
```

Track full space, tab and pane IDs from `focused()`. On navigation, select the space and tab, then focus the saved pane if it still belongs to that tab. Use Herdr’s shipped `workspace-chrome` chevrons and check mark. Open a popup copy with the recent IDs in its props. Resolve its rows against `spaces()` and use the bundled aliases when Hide Names is on. The status copy handles the unbound palette commands `back-and-forward.back` and `back-and-forward.forward`.

Adapted from PostHog’s MIT-licensed mod. [Upstream source](https://github.com/PostHog/herdr/tree/8b0be111696030a626c47f90dceb77a579d33768/back-forward) · [License](mods/back-and-forward/LICENSE)

## Watch out

Keep up to 100 tab visits and 100 distinct recent workspaces in window memory. Switching layouts or reloading the mod starts fresh. Save the destination pane before selecting the space because Herdr can redraw before the tab and pane commands finish.

Plain mouse side buttons over terminals require the Power Tools `pane-names` header with `{"terminalHistory":true}`. Other panels keep their own plain side-button actions. The status mod also accepts Alt (Option) plus a side button across the window when the mouse driver reports the modifier.

## Done when

Focus the second pane of a split tab, then switch spaces. Click Back and confirm that the same pane regains focus. Click Forward and confirm that the other space returns. Right-click the dim Forward arrow, choose the first workspace, then use **Go Back** from the palette to return to the space you just left.
