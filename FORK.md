# sarzgit/t3code fork

This is Sahil's personal fork of pingdotgg/t3code: his own features on top of Nightly.

## Rules

- Never quit, kill or restart the running T3 Code (Nightly) app in /Applications, and never touch ~/.t3. This clone is not the running app.
- Keep `main` level with `upstream/main` (pingdotgg/t3code). Build features on branches, not on `main`.
- `sarz` is the build branch: upstream plus my features. Merge feature PRs into `sarz`, never `main`.
- Worktrees go in ~/Code/.worktrees/t3code/<branch>.
- No secrets or tokens in the repo.

## Planned features

1. **Music**: a standalone feature with its own tab in Settings. Rebuild from the old `t3/apple-music-player` branch (backup tag `archive/pre-reset-20261127/t3/apple-music-player`).
2. **Multi-thread pane**: view sub-agent and other threads side by side.
3. **Hide agent work from stats**: from the old `t3/hide-agent-work-from-stats` branch.
