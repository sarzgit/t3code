import {
  MusicError,
  type MusicImportedHistory,
  type MusicImportHistoryInput,
  type MusicStats,
  type MusicStatsInput,
  ProjectId,
} from "@t3tools/contracts";
import { writeFileStringAtomically } from "@t3tools/shared/atomicWrite";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import * as ServerConfig from "../config.ts";
import { expandHomePath } from "../os-jank.ts";
import {
  ACTIVITY_FOLDER,
  DAILY_TRACKS_FILE,
  type ImportedPlay,
  parseAppleMusicHistory,
  PLAY_ACTIVITY_FILE,
} from "./AppleMusicHistory.ts";

export interface ListeningCredit {
  /** Server-local `YYYY-MM-DD`. */
  readonly day: string;
  readonly trackId: string;
  readonly name: string;
  readonly artist: string;
  readonly seconds: number;
  readonly projectIds: ReadonlyArray<string>;
}

const StatsTrack = Schema.Struct({
  name: Schema.String,
  artist: Schema.String,
  seconds: Schema.Number,
});
const StatsDay = Schema.Struct({
  seconds: Schema.Number,
  artists: Schema.Record(Schema.String, Schema.Number),
  tracks: Schema.Record(Schema.String, StatsTrack),
  projects: Schema.Record(Schema.String, Schema.Number),
});
const StatsImported = Schema.Struct({
  plays: Schema.Number,
  firstDay: Schema.String,
  lastDay: Schema.String,
  skipped: Schema.Number,
  importedAt: Schema.String,
  days: Schema.Record(Schema.String, StatsDay),
  /** The same plays minus the Mac's; absent in imports made before devices were told apart. */
  otherDeviceDays: Schema.optionalKey(Schema.Record(Schema.String, StatsDay)),
});
const StatsFile = Schema.Struct({
  version: Schema.Literal(1),
  days: Schema.Record(Schema.String, StatsDay),
  /** Replaced whole on every import, so importing again never counts a play twice. */
  imported: Schema.optionalKey(StatsImported),
});
interface ListeningDay {
  seconds: number;
  artists: Record<string, number>;
  tracks: Record<string, { name: string; artist: string; seconds: number }>;
  projects: Record<string, number>;
}
export interface ImportedListening extends MusicImportedHistory {
  readonly days: Record<string, ListeningDay>;
  readonly otherDeviceDays?: Record<string, ListeningDay>;
}
export interface ListeningStatsFile {
  readonly version: 1;
  readonly days: Record<string, ListeningDay>;
  imported?: ImportedListening;
}

const decodeStatsFile = Schema.decodeUnknownOption(Schema.fromJsonString(StatsFile));
const encodeStatsFile = Schema.encodeEffect(Schema.fromJsonString(StatsFile));

export const RETAINED_DAYS = 400;
const TOP_COUNT = 5;

/** Keys are song, artist and project names, so "constructor" or "__proto__" must stay plain keys. */
const dictionary = <A>(): Record<string, A> => Object.create(null);

export const emptyListeningStats = (): ListeningStatsFile => ({ version: 1, days: dictionary() });

function reviveDays(days: (typeof StatsFile.Type)["days"]): ListeningStatsFile["days"] {
  const revived = dictionary<ListeningDay>();
  for (const [date, day] of Object.entries(days)) {
    revived[date] = {
      seconds: day.seconds,
      artists: Object.assign(dictionary<number>(), day.artists),
      tracks: Object.assign(dictionary<ListeningDay["tracks"][string]>(), day.tracks),
      projects: Object.assign(dictionary<number>(), day.projects),
    };
  }
  return revived;
}

const localZone = DateTime.zoneMakeLocal();
const localDateTime = (ms: number) => DateTime.makeZonedUnsafe(ms, { timeZone: localZone });

export function localDayKey(ms: number): string {
  return DateTime.formatIsoDate(localDateTime(ms));
}

/** The `count` local day keys ending at `todayMs`, oldest first. */
function dayKeysEnding(todayMs: number, count: number): ReadonlyArray<string> {
  const today = localDateTime(todayMs);
  return Array.from({ length: count }, (_, index) =>
    DateTime.formatIsoDate(DateTime.subtract(today, { days: count - 1 - index })),
  );
}

/** Mutates `file`: it is the in-memory copy that the store flushes. */
export function creditListening(file: ListeningStatsFile, credit: ListeningCredit): void {
  if (!(credit.seconds > 0)) return;
  const day = (file.days[credit.day] ??= {
    seconds: 0,
    artists: dictionary(),
    tracks: dictionary(),
    projects: dictionary(),
  });
  day.seconds += credit.seconds;
  if (credit.artist !== "") {
    day.artists[credit.artist] = (day.artists[credit.artist] ?? 0) + credit.seconds;
  }
  const track = day.tracks[credit.trackId];
  day.tracks[credit.trackId] = {
    name: credit.name,
    artist: credit.artist,
    seconds: (track?.seconds ?? 0) + credit.seconds,
  };
  for (const projectId of credit.projectIds) {
    day.projects[projectId] = (day.projects[projectId] ?? 0) + credit.seconds;
  }
}

/** Mutates `file`, dropping days older than the retention window. */
export function pruneListening(file: ListeningStatsFile, todayMs: number): void {
  const oldest = dayKeysEnding(todayMs, RETAINED_DAYS)[0]!;
  for (const day of Object.keys(file.days)) {
    if (day < oldest) delete file.days[day];
  }
}

const top = <A>(entries: Map<string, A & { seconds: number }>) =>
  [...entries.values()].toSorted((left, right) => right.seconds - left.seconds).slice(0, TOP_COUNT);

/**
 * A day the watcher saw keeps its own record of this Mac and adds only imported plays from other
 * devices, so no play is counted twice.
 */
function listeningDays(file: ListeningStatsFile, date: string): ReadonlyArray<ListeningDay> {
  const live = file.days[date];
  if (live === undefined) {
    const imported = file.imported?.days[date];
    return imported === undefined ? [] : [imported];
  }
  const otherDevices = file.imported?.otherDeviceDays?.[date];
  return otherDevices === undefined ? [live] : [live, otherDevices];
}

function earliestDay(file: ListeningStatsFile): string | null {
  const days = [...Object.keys(file.days), ...Object.keys(file.imported?.days ?? {})];
  return days.length === 0 ? null : days.reduce((left, right) => (right < left ? right : left));
}

function rangeDayKeys(file: ListeningStatsFile, days: MusicStatsInput["days"], todayMs: number) {
  if (days !== "all") return dayKeysEnding(todayMs, days);
  const today = localDayKey(todayMs);
  const first = earliestDay(file);
  if (first === null || first >= today) return [today];
  const keys: Array<string> = [];
  let cursor = localDateTime(todayMs);
  for (let key = today; key >= first; key = DateTime.formatIsoDate(cursor)) {
    keys.push(key);
    cursor = DateTime.subtract(cursor, { days: 1 });
  }
  return keys.toReversed();
}

/** Months, dated the first, once a range is too long for a bar per day. */
function bucketByMonth(days: ReadonlyArray<{ date: string; seconds: number }>) {
  const months = new Map<string, number>();
  for (const day of days) {
    const month = `${day.date.slice(0, 7)}-01`;
    months.set(month, (months.get(month) ?? 0) + day.seconds);
  }
  return [...months].map(([date, seconds]) => ({ date, seconds }));
}

const importedHistory = (file: ListeningStatsFile): MusicImportedHistory | null => {
  if (file.imported === undefined) return null;
  const { plays, firstDay, lastDay, skipped, importedAt } = file.imported;
  return { plays, firstDay, lastDay, skipped, importedAt };
};

export function summarizeListening(
  file: ListeningStatsFile,
  days: MusicStatsInput["days"],
  todayMs: number,
): MusicStats {
  const artists = new Map<string, { name: string; seconds: number }>();
  const tracks = new Map<string, { name: string; artist: string; seconds: number }>();
  const projects = new Map<string, { projectId: ProjectId; seconds: number }>();
  const dayTotals = rangeDayKeys(file, days, todayMs).map((date) => {
    let daySeconds = 0;
    for (const day of listeningDays(file, date)) {
      daySeconds += day.seconds;
      for (const [name, seconds] of Object.entries(day.artists)) {
        const entry = artists.get(name) ?? { name, seconds: 0 };
        entry.seconds += seconds;
        artists.set(name, entry);
      }
      // By name and artist: imported plays have no Music persistent id to match live ones.
      for (const track of Object.values(day.tracks)) {
        const key = `${track.name}\u0000${track.artist}`;
        const entry = tracks.get(key) ?? { name: track.name, artist: track.artist, seconds: 0 };
        entry.seconds += track.seconds;
        tracks.set(key, entry);
      }
      for (const [projectId, seconds] of Object.entries(day.projects)) {
        const entry = projects.get(projectId) ?? {
          projectId: ProjectId.make(projectId),
          seconds: 0,
        };
        entry.seconds += seconds;
        projects.set(projectId, entry);
      }
    }
    return { date, seconds: daySeconds };
  });
  const byMonth = dayTotals.length > 31;
  return {
    totalSec: dayTotals.reduce((sum, day) => sum + day.seconds, 0),
    days: byMonth ? bucketByMonth(dayTotals) : dayTotals,
    bucket: byMonth ? "month" : "day",
    artists: top(artists),
    tracks: top(tracks),
    projects: top(projects),
    imported: importedHistory(file),
  };
}

/** Days are the server's local days, matching what the watcher records. */
export function buildImportedListening(
  plays: ReadonlyArray<ImportedPlay>,
  skipped: number,
  importedAt: string,
): ImportedListening | null {
  if (plays.length === 0) return null;
  const file = emptyListeningStats();
  const otherDevices = emptyListeningStats();
  let firstDay: string | null = null;
  let lastDay: string | null = null;
  for (const play of plays) {
    const day = localDayKey(play.startMs);
    if (firstDay === null || day < firstDay) firstDay = day;
    if (lastDay === null || day > lastDay) lastDay = day;
    const credit = {
      day,
      trackId: `${play.name}\u0000${play.artist}`,
      name: play.name,
      artist: play.artist,
      seconds: play.seconds,
      projectIds: [],
    };
    creditListening(file, credit);
    if (!play.onMac) creditListening(otherDevices, credit);
  }
  return {
    plays: plays.length,
    firstDay: firstDay!,
    lastDay: lastDay!,
    skipped,
    importedAt,
    days: file.days,
    otherDeviceDays: otherDevices.days,
  };
}

export class MusicListeningStats extends Context.Service<
  MusicListeningStats,
  {
    /** Buffers in memory; `flush` writes. */
    readonly credit: (credit: ListeningCredit) => Effect.Effect<void>;
    readonly flush: Effect.Effect<void>;
    readonly summary: (input: MusicStatsInput) => Effect.Effect<MusicStats, MusicError>;
    readonly importHistory: (
      input: MusicImportHistoryInput,
    ) => Effect.Effect<MusicImportedHistory, MusicError>;
    readonly removeImportedHistory: Effect.Effect<void, MusicError>;
  }
>()("t3/music/MusicListeningStats") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const filePath = path.join(config.stateDir, "music-stats.json");
  const lock = yield* Semaphore.make(1);
  let loaded: ListeningStatsFile | null = null;
  let dirty = false;
  // Set when the existing file could not be read or moved aside, so it is never overwritten.
  let readOnly = false;

  // Only a missing file starts empty. One that can't be read stays untouched and this run keeps
  // stats in memory; one that can't be decoded is moved aside before a fresh file replaces it.
  const load = Effect.gen(function* () {
    if (loaded !== null) return loaded;
    const exists = yield* fileSystem.exists(filePath).pipe(Effect.option);
    if (Option.isSome(exists) && !exists.value) {
      loaded = emptyListeningStats();
      return loaded;
    }
    const contents = yield* fileSystem.readFileString(filePath).pipe(Effect.option);
    if (Option.isNone(contents)) {
      readOnly = true;
      yield* Effect.logWarning("music stats file could not be read; not saving this run", {
        filePath,
      });
      loaded = emptyListeningStats();
      return loaded;
    }
    const decoded = decodeStatsFile(contents.value);
    if (Option.isNone(decoded)) {
      const aside = `${filePath}.unreadable-${yield* Clock.currentTimeMillis}`;
      yield* fileSystem.rename(filePath, aside).pipe(
        Effect.tap(() =>
          Effect.logWarning("music stats file was unreadable; kept it aside", { aside }),
        ),
        Effect.catchCause((cause) =>
          Effect.sync(() => {
            readOnly = true;
          }).pipe(
            Effect.andThen(
              Effect.logWarning("music stats file could not be moved aside; not saving", { cause }),
            ),
          ),
        ),
      );
    }
    loaded = Option.isSome(decoded)
      ? {
          version: 1,
          days: reviveDays(decoded.value.days),
          ...(decoded.value.imported === undefined
            ? {}
            : {
                imported: {
                  ...decoded.value.imported,
                  days: reviveDays(decoded.value.imported.days),
                  ...(decoded.value.imported.otherDeviceDays === undefined
                    ? {}
                    : { otherDeviceDays: reviveDays(decoded.value.imported.otherDeviceDays) }),
                },
              }),
        }
      : emptyListeningStats();
    return loaded;
  });

  // Runs about once a second while music plays; the watcher run owns the span.
  const credit = Effect.fnUntraced(function* (entry: ListeningCredit) {
    yield* lock.withPermits(1)(
      load.pipe(
        Effect.map((file) => {
          creditListening(file, entry);
          dirty = true;
        }),
      ),
    );
  });

  // Callers hold the lock.
  const write = Effect.gen(function* () {
    if (loaded === null) return;
    pruneListening(loaded, yield* Clock.currentTimeMillis);
    const contents = yield* encodeStatsFile(loaded);
    yield* writeFileStringAtomically({ filePath, contents }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
    dirty = false;
  });

  const flush = lock.withPermits(1)(
    Effect.gen(function* () {
      if (!dirty || loaded === null || readOnly) return;
      yield* write;
    }).pipe(
      Effect.catchCause((cause) => Effect.logWarning("music stats flush failed", { cause })),
      Effect.withSpan("MusicListeningStats.flush"),
    ),
  );

  const summary = Effect.fn("MusicListeningStats.summary")(function* (input: MusicStatsInput) {
    const file = yield* lock.withPermits(1)(load);
    return summarizeListening(file, input.days, yield* Clock.currentTimeMillis);
  });

  const importFailure = (reason: MusicError["reason"], cause?: unknown) =>
    new MusicError({
      operation: "import-history",
      reason,
      ...(cause === undefined ? {} : { cause }),
    });

  /** Only the two Apple Music files are read; the rest of the export is never opened. */
  const findActivityFolder = Effect.fnUntraced(function* (input: string) {
    const root = path.resolve(
      yield* expandHomePath(input.trim()).pipe(Effect.provideService(Path.Path, path)),
    );
    if (!(yield* fileSystem.exists(root).pipe(Effect.orElseSucceed(() => false)))) {
      return yield* importFailure("not-found");
    }
    for (const folder of [
      root,
      path.join(root, ACTIVITY_FOLDER),
      path.join(root, "Apple_Media_Services", ACTIVITY_FOLDER),
    ]) {
      const exists = yield* fileSystem
        .exists(path.join(folder, PLAY_ACTIVITY_FILE))
        .pipe(Effect.orElseSucceed(() => false));
      if (exists) return folder;
    }
    return yield* importFailure("invalid-export");
  });

  const readOptional = (filePath: string) =>
    fileSystem.readFileString(filePath).pipe(Effect.option, Effect.map(Option.getOrNull));

  const importHistory = Effect.fn("MusicListeningStats.importHistory")(function* (
    input: MusicImportHistoryInput,
  ) {
    const folder = yield* findActivityFolder(input.path);
    const playActivity = yield* fileSystem
      .readFileString(path.join(folder, PLAY_ACTIVITY_FILE))
      .pipe(Effect.mapError((cause) => importFailure("unavailable", cause)));
    const dailyTracks = yield* readOptional(path.join(folder, DAILY_TRACKS_FILE));
    const parsed = parseAppleMusicHistory(playActivity, dailyTracks);
    if (parsed === null) return yield* importFailure("invalid-export");
    const importedAt = DateTime.formatIso(DateTime.makeUnsafe(yield* Clock.currentTimeMillis));
    const imported = buildImportedListening(parsed.plays, parsed.skipped, importedAt);
    if (imported === null) return yield* importFailure("invalid-export");
    yield* lock.withPermits(1)(
      Effect.gen(function* () {
        const file = yield* load;
        if (readOnly) return yield* importFailure("unavailable");
        file.imported = imported;
        yield* write.pipe(Effect.mapError((cause) => importFailure("unavailable", cause)));
      }),
    );
    const { days: _days, otherDeviceDays: _otherDeviceDays, ...summary } = imported;
    return summary;
  });

  const removeImportedHistory = Effect.fn("MusicListeningStats.removeImportedHistory")(
    function* () {
      yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const file = yield* load;
          if (file.imported === undefined) return;
          if (readOnly) return yield* importFailure("unavailable");
          delete file.imported;
          yield* write.pipe(Effect.mapError((cause) => importFailure("unavailable", cause)));
        }),
      );
    },
  );

  yield* Effect.addFinalizer(() => flush);

  return MusicListeningStats.of({
    credit,
    flush,
    summary,
    importHistory,
    removeImportedHistory: removeImportedHistory(),
  });
});

export const layer = Layer.effect(MusicListeningStats, make);

/** In-memory store for tests and hosts that never persist. */
export const layerMemory = Layer.sync(MusicListeningStats, () => {
  const file = emptyListeningStats();
  return MusicListeningStats.of({
    credit: Effect.fnUntraced(function* (entry: ListeningCredit) {
      yield* Effect.sync(() => creditListening(file, entry));
    }),
    flush: Effect.void,
    summary: Effect.fnUntraced(function* (input: MusicStatsInput) {
      return summarizeListening(file, input.days, yield* Clock.currentTimeMillis);
    }),
    importHistory: Effect.fn("MusicListeningStats.importHistory")(function* () {
      return yield* new MusicError({ operation: "import-history", reason: "unsupported" });
    }),
    removeImportedHistory: Effect.sync(() => {
      delete file.imported;
    }),
  });
});
