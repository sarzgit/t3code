# sarzgit/t3code fork

This is Sahil's personal fork of pingdotgg/t3code: his own features on top of Nightly.

## Rules

- Never quit, kill or restart the running T3 Code (Nightly) app in /Applications, and never touch ~/.t3. This clone is not the running app.
- Keep `main` level with `upstream/main` (pingdotgg/t3code). Build features on branches, not on `main`.
- `sarz` is the build branch: upstream plus my features. Merge feature PRs into `sarz`, never `main`.
- Worktrees go in ~/Code/.worktrees/t3code/<branch>.
- No secrets or tokens in the repo.

## Shipped features

- **Music (Spotify)**: a Music page and sidebar mini player that control Spotify, from s19. This replaced the planned Apple Music rebuild.
- **Multi-thread pane**: view sub-agent and other threads side by side, from s19.

## Planned features

1. **Hide agent work from stats**: from the old `t3/hide-agent-work-from-stats` branch.
