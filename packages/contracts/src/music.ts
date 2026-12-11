import * as Schema from "effect/Schema";

import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const MusicControlAction = Schema.Literals([
  "play",
  "pause",
  "toggle",
  "next",
  "previous",
  "setVolume",
  "seek",
  "playUri",
  "duck",
]);
export type MusicControlAction = typeof MusicControlAction.Type;

export const MusicPlaybackState = Schema.Struct({
  supported: Schema.Boolean,
  appRunning: Schema.Boolean,
  playing: Schema.Boolean,
  trackId: Schema.NullOr(Schema.String),
  trackName: Schema.NullOr(Schema.String),
  artist: Schema.NullOr(Schema.String),
  album: Schema.NullOr(Schema.String),
  artworkUrl: Schema.NullOr(Schema.String),
  durationSec: Schema.Number,
  positionSec: Schema.Number,
  volume: Schema.Number,
});
export type MusicPlaybackState = typeof MusicPlaybackState.Type;

export const MusicControlInput = Schema.Struct({
  action: MusicControlAction,
  value: Schema.optionalKey(Schema.Number),
  uri: Schema.optionalKey(TrimmedNonEmptyString.check(Schema.isMaxLength(300))),
  durationMs: Schema.optionalKey(NonNegativeInt),
});
export type MusicControlInput = typeof MusicControlInput.Type;

export const MusicRecordListeningInput = Schema.Struct({
  projectId: TrimmedNonEmptyString.check(Schema.isMaxLength(160)),
  projectName: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  trackId: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  trackName: TrimmedNonEmptyString.check(Schema.isMaxLength(300)),
  artist: TrimmedNonEmptyString.check(Schema.isMaxLength(300)),
  album: Schema.String.check(Schema.isMaxLength(300)),
  deltaSeconds: NonNegativeInt,
});
export type MusicRecordListeningInput = typeof MusicRecordListeningInput.Type;

export const MusicStatsRange = Schema.Literals(["7d", "30d", "all"]);
export type MusicStatsRange = typeof MusicStatsRange.Type;

export const MusicStatsQueryInput = Schema.Struct({
  range: Schema.optionalKey(MusicStatsRange),
  hiddenProjectIds: Schema.optionalKey(Schema.Array(TrimmedNonEmptyString)),
});
export type MusicStatsQueryInput = typeof MusicStatsQueryInput.Type;

export const MusicProjectStat = Schema.Struct({
  projectId: Schema.String,
  projectName: Schema.String,
  totalSeconds: NonNegativeInt,
  trackCount: NonNegativeInt,
  topTrack: Schema.NullOr(Schema.String),
  topArtist: Schema.NullOr(Schema.String),
});
export type MusicProjectStat = typeof MusicProjectStat.Type;

export const MusicTrackStat = Schema.Struct({
  trackId: Schema.String,
  trackName: Schema.String,
  artist: Schema.String,
  album: Schema.String,
  totalSeconds: NonNegativeInt,
  playCount: NonNegativeInt,
});
export type MusicTrackStat = typeof MusicTrackStat.Type;

export const MusicArtistStat = Schema.Struct({
  artist: Schema.String,
  totalSeconds: NonNegativeInt,
  trackCount: NonNegativeInt,
});
export type MusicArtistStat = typeof MusicArtistStat.Type;

export const MusicStatsSummary = Schema.Struct({
  totalSeconds: NonNegativeInt,
  totalTracks: NonNegativeInt,
  byProject: Schema.Array(MusicProjectStat),
  allProjects: Schema.Array(MusicProjectStat),
  topTracks: Schema.Array(MusicTrackStat),
  topArtists: Schema.Array(MusicArtistStat),
});
export type MusicStatsSummary = typeof MusicStatsSummary.Type;

export class MusicError extends Schema.TaggedError<MusicError, { readonly brand: unique symbol }>()(
  "MusicError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}
