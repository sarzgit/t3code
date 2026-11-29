import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

import { ProjectId } from "./baseSchemas.ts";

const MUSIC_PERSISTENT_ID_PATTERN = /^[0-9A-F]{16}$/;

/** Music app persistent ids are 16 hex digits. */
export const MusicPersistentId = Schema.String.check(Schema.isPattern(MUSIC_PERSISTENT_ID_PATTERN));
export type MusicPersistentId = typeof MusicPersistentId.Type;

/** Bad entries drop alone, so a hand edit cannot reset the settings file. */
const MusicPlaylistIdList = Schema.Array(Schema.Unknown).pipe(
  Schema.decodeTo(
    Schema.Array(MusicPersistentId),
    SchemaTransformation.transform<ReadonlyArray<string>, ReadonlyArray<unknown>>({
      decode: (values) =>
        values.filter(
          (value): value is string =>
            typeof value === "string" && MUSIC_PERSISTENT_ID_PATTERN.test(value),
        ),
      encode: (values) => values,
    }),
  ),
  Schema.withDecodingDefault(Effect.succeed([])),
);

/** Which library playlists T3 pins or hides. Apple Music itself is never changed. */
export const MusicPlaylistPreferences = Schema.Struct({
  pinned: MusicPlaylistIdList,
  hidden: MusicPlaylistIdList,
});
export type MusicPlaylistPreferences = typeof MusicPlaylistPreferences.Type;

export const MusicPlaylistPlacement = Schema.Literals(["pinned", "listed", "hidden"]);
export type MusicPlaylistPlacement = typeof MusicPlaylistPlacement.Type;

export const MusicPlaylistChange = Schema.Struct({
  id: MusicPersistentId,
  placement: MusicPlaylistPlacement,
});
export type MusicPlaylistChange = typeof MusicPlaylistChange.Type;

/** Pinning keeps an already pinned playlist in place; hiding also unpins. */
export function applyMusicPlaylistChanges(
  current: MusicPlaylistPreferences,
  changes: ReadonlyArray<MusicPlaylistChange>,
): MusicPlaylistPreferences {
  let pinned = [...current.pinned];
  let hidden = [...current.hidden];
  for (const { id, placement } of changes) {
    if (placement === "pinned") {
      hidden = hidden.filter((entry) => entry !== id);
      if (!pinned.includes(id)) pinned.push(id);
    } else if (placement === "hidden") {
      pinned = pinned.filter((entry) => entry !== id);
      if (!hidden.includes(id)) hidden.push(id);
    } else {
      pinned = pinned.filter((entry) => entry !== id);
      hidden = hidden.filter((entry) => entry !== id);
    }
  }
  return { pinned, hidden };
}

const MusicText = Schema.String.check(Schema.isMaxLength(500));

export const MusicTrack = Schema.Struct({
  id: MusicPersistentId,
  name: MusicText,
  artist: MusicText,
  album: MusicText,
  durationSec: Schema.Number,
  // Absent from a server before favorites, or when Music can't report it.
  favorited: Schema.optionalKey(Schema.Boolean),
});
export type MusicTrack = typeof MusicTrack.Type;

export const MusicPlayback = Schema.Literals(["playing", "paused", "stopped"]);
export type MusicPlayback = typeof MusicPlayback.Type;

export const MusicRepeatMode = Schema.Literals(["off", "one", "all"]);
export type MusicRepeatMode = typeof MusicRepeatMode.Type;

export const MusicVolume = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 }));

export const MusicPlayerState = Schema.Union([
  /** The server's host is not macOS. */
  Schema.TaggedStruct("unsupported", {}),
  Schema.TaggedStruct("not-running", {}),
  /** macOS denied T3 Code permission to control Music (Automation). */
  Schema.TaggedStruct("permission-denied", {}),
  Schema.TaggedStruct("unavailable", {}),
  Schema.TaggedStruct("ready", {
    playback: MusicPlayback,
    track: Schema.NullOr(MusicTrack),
    positionSec: Schema.Number,
    shuffle: Schema.Boolean,
    playlistId: Schema.NullOr(MusicPersistentId),
    // Optional so a client still reads a server from before these controls.
    volume: Schema.optionalKey(MusicVolume),
    repeat: Schema.optionalKey(MusicRepeatMode),
  }),
]);
export type MusicPlayerState = typeof MusicPlayerState.Type;

export const MusicPlaylist = Schema.Struct({
  id: MusicPersistentId,
  name: MusicText,
  durationSec: Schema.Number,
});
export type MusicPlaylist = typeof MusicPlaylist.Type;

export const MusicPlaylists = Schema.Struct({ playlists: Schema.Array(MusicPlaylist) });
export type MusicPlaylists = typeof MusicPlaylists.Type;

export const MusicPlayPlaylistInput = Schema.Struct({
  playlistId: MusicPersistentId,
  /** Sets shuffle before playing; omitted keeps Music's current setting. */
  shuffle: Schema.optionalKey(Schema.Boolean),
});
export type MusicPlayPlaylistInput = typeof MusicPlayPlaylistInput.Type;

export const MusicPlaylistTrack = Schema.Struct({
  id: MusicPersistentId,
  /** Position in the playlist; a song can appear more than once. */
  index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  name: MusicText,
  artist: MusicText,
  durationSec: Schema.Number,
});
export type MusicPlaylistTrack = typeof MusicPlaylistTrack.Type;

export const MusicListTracksInput = Schema.Struct({ playlistId: MusicPersistentId });
export type MusicListTracksInput = typeof MusicListTracksInput.Type;

export const MusicPlaylistTracks = Schema.Struct({
  tracks: Schema.Array(MusicPlaylistTrack),
  /** Songs in the playlist; more than `tracks.length` when the list was capped. */
  total: Schema.Int,
});
export type MusicPlaylistTracks = typeof MusicPlaylistTracks.Type;

export const MusicPlayTrackInput = Schema.Struct({
  playlistId: MusicPersistentId,
  trackId: MusicPersistentId,
  index: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type MusicPlayTrackInput = typeof MusicPlayTrackInput.Type;

export const MusicControlInput = Schema.Union([
  Schema.TaggedStruct("play-pause", {}),
  Schema.TaggedStruct("next", {}),
  Schema.TaggedStruct("previous", {}),
  Schema.TaggedStruct("set-shuffle", { enabled: Schema.Boolean }),
  Schema.TaggedStruct("seek", {
    positionSec: Schema.Number.check(Schema.isBetween({ minimum: 0, maximum: 86_400 })),
  }),
  Schema.TaggedStruct("set-volume", { volume: MusicVolume }),
  Schema.TaggedStruct("set-repeat", { mode: MusicRepeatMode }),
  /** Names the track so a click never favorites the song that replaced it. */
  Schema.TaggedStruct("set-favorited", { trackId: MusicPersistentId, favorited: Schema.Boolean }),
]);
export type MusicControlInput = typeof MusicControlInput.Type;

export const MusicArtworkInput = Schema.Struct({ trackId: MusicPersistentId });
export type MusicArtworkInput = typeof MusicArtworkInput.Type;

export const MusicArtwork = Schema.Struct({
  /** A small JPEG data URL, or null when the track has no artwork or is no longer playing. */
  dataUrl: Schema.NullOr(Schema.String),
});
export type MusicArtwork = typeof MusicArtwork.Type;

export const MusicStatsInput = Schema.Struct({ days: Schema.Literals([1, 7, 30, 365, "all"]) });
export type MusicStatsInput = typeof MusicStatsInput.Type;

/** Plays imported from Apple's privacy export, kept apart from what the watcher recorded. */
export const MusicImportedHistory = Schema.Struct({
  plays: Schema.Int,
  /** Server-local `YYYY-MM-DD` of the first and last imported play. */
  firstDay: Schema.String,
  lastDay: Schema.String,
  /** Play rows left out: no duration, no song name, video, a bad timestamp, or a repeat. */
  skipped: Schema.Int,
  importedAt: Schema.String,
});
export type MusicImportedHistory = typeof MusicImportedHistory.Type;

export const MusicImportHistoryInput = Schema.Struct({
  /** The export folder, or any folder inside it down to "Apple Music Activity". `~` is allowed. */
  path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(4096)),
});
export type MusicImportHistoryInput = typeof MusicImportHistoryInput.Type;

export const MusicStats = Schema.Struct({
  totalSec: Schema.Number,
  /**
   * Oldest first, in the server's local time: one entry per day, or per month (dated the
   * first) when `bucket` is "month".
   */
  days: Schema.Array(Schema.Struct({ date: Schema.String, seconds: Schema.Number })),
  bucket: Schema.optionalKey(Schema.Literals(["day", "month"])),
  imported: Schema.optionalKey(Schema.NullOr(MusicImportedHistory)),
  artists: Schema.Array(Schema.Struct({ name: MusicText, seconds: Schema.Number })),
  tracks: Schema.Array(
    Schema.Struct({ name: MusicText, artist: MusicText, seconds: Schema.Number }),
  ),
  /** Time listened while an agent was working in each project. */
  projects: Schema.Array(Schema.Struct({ projectId: ProjectId, seconds: Schema.Number })),
});
export type MusicStats = typeof MusicStats.Type;

export const MusicAgentCue = Schema.Literals(["off", "lower-volume", "pause"]);
export type MusicAgentCue = typeof MusicAgentCue.Type;

export class MusicError extends Schema.TaggedError<MusicError>()("MusicError", {
  operation: Schema.Literals([
    "list-playlists",
    "play-playlist",
    "list-tracks",
    "play-track",
    "control",
    "artwork",
    "stats",
    "import-history",
  ]),
  reason: Schema.Literals([
    "unsupported",
    "permission-denied",
    "not-found",
    "unavailable",
    "invalid-export",
  ]),
  cause: Schema.optional(Schema.Defect()),
}) {
  override get message(): string {
    switch (this.reason) {
      case "unsupported":
        return "Music control needs a T3 Code server running on macOS.";
      case "permission-denied":
        return "Allow T3 Code to control Music in System Settings › Privacy & Security › Automation.";
      case "invalid-export":
        return "No Apple Music Play Activity.csv with the expected columns was found in that folder.";
      case "not-found":
        if (this.operation === "import-history") return "That folder does not exist.";
        return this.operation === "play-track"
          ? "That song is no longer in this playlist."
          : "That playlist is no longer in your Music library.";
      case "unavailable":
        return this.operation === "import-history"
          ? "The history could not be read or saved. Try again."
          : "The Music app did not respond. Try again.";
    }
  }
}
