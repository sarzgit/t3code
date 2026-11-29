# Music

When your T3 Code server runs on a Mac, T3 Code can control the Music app. Audio always plays on
that Mac, even when you control it from another device.

## Player

The bottom of the sidebar shows what Music is playing, with a seek bar, shuffle, previous,
play/pause, next, repeat, and Music's volume. Click the song to open your library playlists; click
a playlist to search its songs and start one, or use **Play** and **Shuffle** for the whole
playlist. The heart beside the song favorites it in Music.

Pin a playlist to keep it at the top of the list, or remove one you never play from T3 Code's list.
These choices are saved on the Mac, so every device connected to it sees the same list. Apple
Music's own playlists never change. Only playlists in your library appear; add an Apple Music
playlist to your library to play it here.

The command palette has **Music: Play/Pause**, **Next track**, and **Previous track**, bound by
default to ⌘⌥/, ⌘⌥. and ⌘⌥, (Ctrl+Alt elsewhere). Change them under **Settings → Keybindings**.

## Settings → Music

- **Music player** shows or hides the sidebar player on this device.
- **When an agent needs you** lowers Music's volume (the default) or pauses it while an agent waits
  for your approval or answer, and brings it back once you reply. Nothing happens if Music isn't
  playing.
- **Hidden playlists** brings back playlists you removed from the list.
- **Listening stats** shows how long you listened today, over 7 or 30 days, the past year or all
  time, your top artists and songs, and how much of it was while an agent worked in each project.
  T3 Code counts listening only while it is running.

## Import your Apple Music history

To see listening from before you used T3 Code, request your data at
[privacy.apple.com](https://privacy.apple.com), unzip the **Apple Media Services information**
export, and enter its folder under **Settings → Music → Import Apple Music history** (on desktop,
**Choose…** opens a folder picker). The folder must be on the Mac running the server.

T3 Code reads only the two Apple Music play history files in the export, and the history stays on
that Mac. Importing again replaces the earlier import, so nothing is counted twice. On a day T3 Code
already recorded, it keeps its own record of the Mac and adds only the imported plays from your
iPhone, iPad or other devices.
**Remove** deletes the imported history and leaves what T3 Code recorded.

The first time, macOS asks whether T3 Code may control Music. If you declined, allow it under
**System Settings → Privacy & Security → Automation**.
