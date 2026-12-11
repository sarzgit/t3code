// @effect-diagnostics nodeBuiltinImport:off -- osascript runs macOS Spotify AppleScript commands directly.
import * as NodeChildProcess from "node:child_process";
import * as NodeUtil from "node:util";
import {
  type MusicArtistStat,
  type MusicControlInput,
  MusicError,
  type MusicPlaybackState,
  type MusicProjectStat,
  type MusicRecordListeningInput,
  type MusicStatsQueryInput,
  type MusicStatsSummary,
  type MusicTrackStat,
} from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

const execFileAsync = NodeUtil.promisify(NodeChildProcess.execFile);

const UNSUPPORTED_STATE: MusicPlaybackState = {
  supported: false,
  appRunning: false,
  playing: false,
  trackId: null,
  trackName: null,
  artist: null,
  album: null,
  artworkUrl: null,
  durationSec: 0,
  positionSec: 0,
  volume: 0,
};

const NOT_RUNNING_STATE: MusicPlaybackState = {
  supported: true,
  appRunning: false,
  playing: false,
  trackId: null,
  trackName: null,
  artist: null,
  album: null,
  artworkUrl: null,
  durationSec: 0,
  positionSec: 0,
  volume: 0,
};

const FIELD_SEP = "\u001f";
const SPOTIFY_URI_PATTERN =
  /^(spotify:[a-zA-Z0-9:_-]+|https:\/\/open\.spotify\.com\/[a-zA-Z0-9/_?=&%-]+)$/;

export function normalizeSpotifyUri(raw: string): string | null {
  const trimmed = raw.trim();
  if (!SPOTIFY_URI_PATTERN.test(trimmed)) return null;
  if (trimmed.startsWith("spotify:")) return trimmed;
  const match = trimmed.match(
    /open\.spotify\.com\/(track|album|playlist|artist|episode)\/([a-zA-Z0-9]+)/,
  );
  if (!match) return null;
  return `spotify:${match[1]}:${match[2]}`;
}

export function parseSpotifyOsascriptOutput(stdout: string): MusicPlaybackState {
  const trimmed = stdout.trim();
  if (!trimmed || trimmed === "NOT_RUNNING") return NOT_RUNNING_STATE;
  const parts = trimmed.split(FIELD_SEP);
  if (parts.length < 9) return NOT_RUNNING_STATE;
  const [
    playerState = "",
    trackId = "",
    trackName = "",
    artist = "",
    album = "",
    artworkUrl = "",
    durationMsRaw = "0",
    positionSecRaw = "0",
    volumeRaw = "50",
  ] = parts;
  const durationMs = Number(durationMsRaw);
  const positionSec = Number(positionSecRaw);
  const volume = Number(volumeRaw);
  return {
    supported: true,
    appRunning: true,
    playing: playerState === "playing",
    trackId: trackId || null,
    trackName: trackName || null,
    artist: artist || null,
    album: album || null,
    artworkUrl: artworkUrl || null,
    durationSec: Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs / 1000) : 0,
    positionSec: Number.isFinite(positionSec) && positionSec >= 0 ? Math.round(positionSec) : 0,
    volume: Number.isFinite(volume) ? Math.max(0, Math.min(100, Math.round(volume))) : 50,
  };
}

const READ_STATE_SCRIPT = [
  'if application "Spotify" is not running then return "NOT_RUNNING"',
  'tell application "Spotify"',
  "  set sep to character id 31",
  "  set st to player state as string",
  '  if st is "stopped" then return "NOT_RUNNING"',
  "  set t to current track",
  "  set tid to id of t as string",
  "  set tname to name of t as string",
  "  set tartist to artist of t as string",
  "  set talbum to album of t as string",
  '  set tart to ""',
  "  try",
  "    set tart to artwork url of t as string",
  "  end try",
  "  set tdur to duration of t as string",
  "  set tpos to player position as string",
  "  set tvol to sound volume as string",
  "  return st & sep & tid & sep & tname & sep & tartist & sep & talbum & sep & tart & sep & tdur & sep & tpos & sep & tvol",
  "end tell",
].join("\n");

async function runOsascript(script: string, args: ReadonlyArray<string> = []): Promise<string> {
  const { stdout } = await execFileAsync("osascript", ["-e", script, ...args], {
    timeout: 4000,
    windowsHide: true,
  });
  return stdout;
}

export interface MusicServiceShape {
  readonly getState: () => Effect.Effect<MusicPlaybackState, MusicError>;
  readonly control: (input: MusicControlInput) => Effect.Effect<MusicPlaybackState, MusicError>;
  readonly recordListening: (input: MusicRecordListeningInput) => Effect.Effect<void, MusicError>;
  readonly getStats: (input: MusicStatsQueryInput) => Effect.Effect<MusicStatsSummary, MusicError>;
  readonly clearStats: () => Effect.Effect<void, MusicError>;
}

export class MusicService extends Context.Service<MusicService, MusicServiceShape>()(
  "t3/music/MusicService",
) {}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const platform = yield* HostProcess.Platform;
  let activeDuckRestore: { fiber: Fiber.Fiber<void, never>; originalVolume: number } | null = null;

  const readState = Effect.fn("MusicService.readState")(function* () {
    if (platform !== "darwin") {
      return UNSUPPORTED_STATE;
    }
    const stdout = yield* Effect.tryPromise({
      try: () => runOsascript(READ_STATE_SCRIPT),
      catch: (cause) =>
        new MusicError({
          message: "Failed to read Spotify playback state.",
          cause,
        }),
    });
    return parseSpotifyOsascriptOutput(stdout);
  });

  const getState = Effect.fn("MusicService.getState")(function* () {
    return yield* readState().pipe(
      Effect.catchTags({ MusicError: () => Effect.succeed(NOT_RUNNING_STATE) }),
    );
  });

  const control = Effect.fn("MusicService.control")(function* (input: MusicControlInput) {
    if (platform !== "darwin") {
      return UNSUPPORTED_STATE;
    }
    const runControl = (script: string, args: ReadonlyArray<string> = []) =>
      Effect.tryPromise({
        try: () => runOsascript(script, args),
        catch: (cause) =>
          new MusicError({
            message: `Failed to run Spotify command (${input.action}).`,
            cause,
          }),
      });

    switch (input.action) {
      case "play":
        yield* runControl('tell application "Spotify" to play');
        break;
      case "pause":
        yield* runControl('tell application "Spotify" to pause');
        break;
      case "toggle":
        yield* runControl('tell application "Spotify" to playpause');
        break;
      case "next":
        yield* runControl('tell application "Spotify" to next track');
        break;
      case "previous":
        yield* runControl('tell application "Spotify" to previous track');
        break;
      case "setVolume": {
        const nextVol = Math.max(0, Math.min(100, Math.round(input.value ?? 50)));
        if (activeDuckRestore) {
          yield* Fiber.interrupt(activeDuckRestore.fiber);
          activeDuckRestore = null;
        }
        yield* runControl(`tell application "Spotify" to set sound volume to ${nextVol}`);
        break;
      }
      case "seek": {
        const nextPos = Math.max(0, Math.round(input.value ?? 0));
        yield* runControl(`tell application "Spotify" to set player position to ${nextPos}`);
        break;
      }
      case "playUri": {
        const normalized = input.uri ? normalizeSpotifyUri(input.uri) : null;
        if (!normalized) {
          return yield* new MusicError({
            message: "Invalid Spotify URI or link.",
          });
        }
        yield* runControl(
          'on run argv\ntell application "Spotify" to play track (item 1 of argv)\nend run',
          [normalized],
        );
        break;
      }
      case "duck": {
        const current = yield* getState();
        if (!current.appRunning || !current.playing) {
          return current;
        }
        const restoreVolume = activeDuckRestore?.originalVolume ?? current.volume;
        const duckedVolume = Math.max(8, Math.round(restoreVolume * 0.28));
        if (activeDuckRestore) {
          yield* Fiber.interrupt(activeDuckRestore.fiber);
          activeDuckRestore = null;
        }
        yield* runControl(`tell application "Spotify" to set sound volume to ${duckedVolume}`);
        const holdMs = Math.max(600, Math.min(8000, input.durationMs ?? 2400));
        const fiber = yield* Effect.forkDetach(
          Effect.sleep(Duration.millis(holdMs)).pipe(
            Effect.andThen(
              Effect.tryPromise({
                try: () =>
                  runOsascript(
                    `if application "Spotify" is running then tell application "Spotify" to set sound volume to ${restoreVolume}`,
                  ),
                catch: () => undefined,
              }),
            ),
            Effect.ignore,
            Effect.ensuring(
              Effect.sync(() => {
                if (activeDuckRestore?.fiber === fiber) {
                  activeDuckRestore = null;
                }
              }),
            ),
          ),
        );
        activeDuckRestore = { fiber, originalVolume: restoreVolume };
        return { ...current, volume: duckedVolume };
      }
    }

    return yield* getState();
  });

  const recordListening = Effect.fn("MusicService.recordListening")(function* (
    input: MusicRecordListeningInput,
  ) {
    const clampedSeconds = Math.min(120, Math.max(1, input.deltaSeconds));
    const recordedAt = DateTime.formatIso(yield* DateTime.now);
    yield* sql`
      INSERT INTO music_listening_sessions (
        project_id,
        project_name,
        track_id,
        track_name,
        artist,
        album,
        listened_seconds,
        recorded_at
      )
      VALUES (
        ${input.projectId},
        ${input.projectName},
        ${input.trackId},
        ${input.trackName},
        ${input.artist},
        ${input.album},
        ${clampedSeconds},
        ${recordedAt}
      )
    `.pipe(
      Effect.mapError(
        (cause) => new MusicError({ message: "Failed to record listening session.", cause }),
      ),
    );
  });

  const getStats = Effect.fn("MusicService.getStats")(function* (input: MusicStatsQueryInput) {
    const now = yield* DateTime.now;
    const range = input.range ?? "30d";
    const cutoffIso =
      range === "7d"
        ? DateTime.formatIso(DateTime.subtract(now, { days: 7 }))
        : range === "30d"
          ? DateTime.formatIso(DateTime.subtract(now, { days: 30 }))
          : null;

    const rows = yield* (
      cutoffIso
        ? sql<{
            readonly project_id: string;
            readonly project_name: string;
            readonly track_id: string;
            readonly track_name: string;
            readonly artist: string;
            readonly album: string;
            readonly listened_seconds: number;
          }>`
          SELECT project_id, project_name, track_id, track_name, artist, album, listened_seconds
          FROM music_listening_sessions
          WHERE recorded_at >= ${cutoffIso}
        `
        : sql<{
            readonly project_id: string;
            readonly project_name: string;
            readonly track_id: string;
            readonly track_name: string;
            readonly artist: string;
            readonly album: string;
            readonly listened_seconds: number;
          }>`
          SELECT project_id, project_name, track_id, track_name, artist, album, listened_seconds
          FROM music_listening_sessions
        `
    ).pipe(
      Effect.mapError(
        (cause) => new MusicError({ message: "Failed to query music stats.", cause }),
      ),
    );

    const hiddenSet = new Set(input.hiddenProjectIds ?? []);
    const projectMap = new Map<
      string,
      {
        projectId: string;
        projectName: string;
        totalSeconds: number;
        trackSeconds: Map<string, number>;
        artistSeconds: Map<string, number>;
      }
    >();
    const visibleTrackMap = new Map<
      string,
      {
        trackId: string;
        trackName: string;
        artist: string;
        album: string;
        totalSeconds: number;
        playCount: number;
      }
    >();
    const visibleArtistMap = new Map<
      string,
      { artist: string; totalSeconds: number; trackIds: Set<string> }
    >();
    let totalSeconds = 0;

    for (const row of rows) {
      const seconds = Math.max(0, Math.round(row.listened_seconds));
      let proj = projectMap.get(row.project_id);
      if (!proj) {
        proj = {
          projectId: row.project_id,
          projectName: row.project_name,
          totalSeconds: 0,
          trackSeconds: new Map(),
          artistSeconds: new Map(),
        };
        projectMap.set(row.project_id, proj);
      }
      proj.projectName = row.project_name;
      proj.totalSeconds += seconds;
      proj.trackSeconds.set(row.track_name, (proj.trackSeconds.get(row.track_name) ?? 0) + seconds);
      proj.artistSeconds.set(row.artist, (proj.artistSeconds.get(row.artist) ?? 0) + seconds);

      if (hiddenSet.has(row.project_id)) continue;

      totalSeconds += seconds;
      const existingTrack = visibleTrackMap.get(row.track_id);
      if (existingTrack) {
        existingTrack.totalSeconds += seconds;
        existingTrack.playCount += 1;
      } else {
        visibleTrackMap.set(row.track_id, {
          trackId: row.track_id,
          trackName: row.track_name,
          artist: row.artist,
          album: row.album,
          totalSeconds: seconds,
          playCount: 1,
        });
      }

      const existingArtist = visibleArtistMap.get(row.artist);
      if (existingArtist) {
        existingArtist.totalSeconds += seconds;
        existingArtist.trackIds.add(row.track_id);
      } else {
        visibleArtistMap.set(row.artist, {
          artist: row.artist,
          totalSeconds: seconds,
          trackIds: new Set([row.track_id]),
        });
      }
    }

    const pickTop = (map: Map<string, number>): string | null => {
      let bestKey: string | null = null;
      let bestValue = -1;
      for (const [key, value] of map) {
        if (value > bestValue) {
          bestKey = key;
          bestValue = value;
        }
      }
      return bestKey;
    };

    const allProjects: MusicProjectStat[] = [...projectMap.values()]
      .map((entry) => ({
        projectId: entry.projectId,
        projectName: entry.projectName,
        totalSeconds: entry.totalSeconds,
        trackCount: entry.trackSeconds.size,
        topTrack: pickTop(entry.trackSeconds),
        topArtist: pickTop(entry.artistSeconds),
      }))
      .sort((a, b) => b.totalSeconds - a.totalSeconds);

    const byProject = allProjects.filter((project) => !hiddenSet.has(project.projectId));

    const topTracks: MusicTrackStat[] = [...visibleTrackMap.values()]
      .sort((a, b) => b.totalSeconds - a.totalSeconds)
      .slice(0, 12);

    const topArtists: MusicArtistStat[] = [...visibleArtistMap.values()]
      .map((entry) => ({
        artist: entry.artist,
        totalSeconds: entry.totalSeconds,
        trackCount: entry.trackIds.size,
      }))
      .sort((a, b) => b.totalSeconds - a.totalSeconds)
      .slice(0, 10);

    return {
      totalSeconds,
      totalTracks: visibleTrackMap.size,
      byProject,
      allProjects,
      topTracks,
      topArtists,
    };
  });

  const clearStats = Effect.fn("MusicService.clearStats")(function* () {
    yield* sql`DELETE FROM music_listening_sessions`.pipe(
      Effect.mapError(
        (cause) => new MusicError({ message: "Failed to clear music stats.", cause }),
      ),
    );
  });

  return {
    getState,
    control,
    recordListening,
    getStats,
    clearStats,
  } satisfies MusicServiceShape;
});

export const layer = Layer.effect(MusicService, make);
