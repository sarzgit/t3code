import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ProjectId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";

import * as ServerConfig from "../config.ts";
import * as Stats from "./MusicListeningStats.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
// Midday keeps the local day stable in every time zone the suite runs in.
const NOW = Date.UTC(2026, 10, 13, 12);

const credit = (dayOffset: number, trackId: string, artist: string, seconds: number) => ({
  day: Stats.localDayKey(NOW - dayOffset * DAY_MS),
  trackId,
  name: `Song ${trackId}`,
  artist,
  seconds,
  projectIds: dayOffset === 0 ? ["project-a"] : [],
});

describe("summarizeListening", () => {
  it("totals the range, ranks the top entries and leaves out older days", () => {
    const file = Stats.emptyListeningStats();
    Stats.creditListening(file, credit(0, "A", "Artist 1", 100));
    Stats.creditListening(file, credit(0, "B", "Artist 2", 300));
    Stats.creditListening(file, credit(3, "A", "Artist 1", 250));
    Stats.creditListening(file, credit(10, "C", "Artist 3", 999));

    const today = Stats.summarizeListening(file, 1, NOW);
    assert.strictEqual(today.totalSec, 400);
    assert.deepStrictEqual(today.days, [{ date: Stats.localDayKey(NOW), seconds: 400 }]);
    assert.deepStrictEqual(today.projects, [
      { projectId: ProjectId.make("project-a"), seconds: 400 },
    ]);

    const week = Stats.summarizeListening(file, 7, NOW);
    assert.strictEqual(week.totalSec, 650);
    assert.strictEqual(week.days.length, 7);
    assert.strictEqual(week.days[3]!.seconds, 250);
    assert.deepStrictEqual(
      week.artists.map((artist) => [artist.name, artist.seconds]),
      [
        ["Artist 1", 350],
        ["Artist 2", 300],
      ],
    );
    assert.deepStrictEqual(week.tracks[0], { name: "Song A", artist: "Artist 1", seconds: 350 });
  });

  it("drops days past the retention window", () => {
    const file = Stats.emptyListeningStats();
    Stats.creditListening(file, credit(Stats.RETAINED_DAYS + 5, "A", "Artist", 10));
    Stats.creditListening(file, credit(1, "A", "Artist", 10));
    Stats.pruneListening(file, NOW);
    assert.deepStrictEqual(Object.keys(file.days), [Stats.localDayKey(NOW - DAY_MS)]);
  });
});

describe("imported history", () => {
  const importedPlay = (
    eventId: string,
    dayOffset: number,
    seconds: number,
    name = "Old Song",
    onMac = true,
  ) => ({
    eventId,
    startMs: NOW - dayOffset * DAY_MS,
    seconds,
    name,
    artist: "Old Artist",
    onMac,
  });

  it("fills days the watcher never saw and never adds to a day it did", () => {
    const file = Stats.emptyListeningStats();
    Stats.creditListening(file, credit(0, "A", "Old Artist", 100));
    file.imported = Stats.buildImportedListening(
      [importedPlay("p1", 0, 500), importedPlay("p2", 2, 60), importedPlay("p3", 2, 40)],
      1,
      "2026-11-13T12:00:00.000Z",
    )!;
    const week = Stats.summarizeListening(file, 7, NOW);
    // Today keeps the watcher's 100 s, not 100 + 500; two days ago comes from the import.
    assert.strictEqual(week.days[6]!.seconds, 100);
    assert.strictEqual(week.days[4]!.seconds, 100);
    assert.strictEqual(week.totalSec, 200);
    assert.deepStrictEqual(week.tracks[0], {
      name: "Old Song",
      artist: "Old Artist",
      seconds: 100,
    });
    assert.deepStrictEqual(week.imported, {
      plays: 3,
      firstDay: Stats.localDayKey(NOW - 2 * DAY_MS),
      lastDay: Stats.localDayKey(NOW),
      skipped: 1,
      importedAt: "2026-11-13T12:00:00.000Z",
    });
  });

  it("adds other devices' plays to a day the watcher saw, but not the Mac's", () => {
    const file = Stats.emptyListeningStats();
    Stats.creditListening(file, credit(0, "A", "Old Artist", 100));
    file.imported = Stats.buildImportedListening(
      [
        importedPlay("mac", 0, 90),
        importedPlay("phone", 0, 40, "Phone Song", false),
        importedPlay("old-mac", 1, 30),
        importedPlay("old-phone", 1, 20, "Phone Song", false),
      ],
      0,
      "x",
    )!;
    const week = Stats.summarizeListening(file, 7, NOW);
    assert.strictEqual(week.days[6]!.seconds, 140);
    // A day the watcher missed takes every imported play.
    assert.strictEqual(week.days[5]!.seconds, 50);
    assert.strictEqual(week.totalSec, 190);
  });

  it("merges the same song from the watcher and the import by name and artist", () => {
    const file = Stats.emptyListeningStats();
    Stats.creditListening(file, { ...credit(0, "A", "Old Artist", 30), name: "Old Song" });
    file.imported = Stats.buildImportedListening([importedPlay("p1", 3, 45)], 0, "x")!;
    assert.deepStrictEqual(Stats.summarizeListening(file, 7, NOW).tracks, [
      { name: "Old Song", artist: "Old Artist", seconds: 75 },
    ]);
  });

  it("groups long ranges by month and reaches back to the first imported play", () => {
    const file = Stats.emptyListeningStats();
    file.imported = Stats.buildImportedListening(
      [importedPlay("p1", 800, 600), importedPlay("p2", 1, 60)],
      0,
      "x",
    )!;
    const all = Stats.summarizeListening(file, "all", NOW);
    assert.strictEqual(all.bucket, "month");
    assert.strictEqual(all.totalSec, 660);
    assert.strictEqual(
      all.days[0]!.date,
      `${Stats.localDayKey(NOW - 800 * DAY_MS).slice(0, 7)}-01`,
    );
    assert.strictEqual(all.days.at(-1)!.date, `${Stats.localDayKey(NOW).slice(0, 7)}-01`);
    const year = Stats.summarizeListening(file, 365, NOW);
    assert.strictEqual(year.bucket, "month");
    assert.strictEqual(year.totalSec, 60);
    assert.strictEqual(Stats.summarizeListening(file, 30, NOW).bucket, "day");
  });
});

describe("MusicListeningStats store", () => {
  const withStore = <A, E, R>(baseDir: string, effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provide(
        Stats.layer.pipe(
          Layer.provideMerge(ServerConfig.layerTest(process.cwd(), baseDir)),
          Layer.provide(NodeServices.layer),
        ),
      ),
    );
  const statsPath = Effect.gen(function* () {
    const config = yield* ServerConfig.ServerConfig;
    return (yield* Path.Path).join(config.stateDir, "music-stats.json");
  });
  const listen = (artist: string, seconds: number) =>
    Effect.gen(function* () {
      const store = yield* Stats.MusicListeningStats;
      // it.effect's clock starts at zero, so that is "today" for the summary.
      yield* store.credit({ ...credit(0, artist, artist, seconds), day: Stats.localDayKey(0) });
      yield* store.flush;
    });

  it.effect("saves artists named like object built-ins and reads them back", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-music-stats-" });
      yield* withStore(baseDir, Effect.all([listen("constructor", 30), listen("__proto__", 20)]));
      const stats = yield* withStore(
        baseDir,
        Effect.flatMap(Stats.MusicListeningStats, (store) => store.summary({ days: 1 })),
      );
      assert.deepStrictEqual(
        stats.artists.map((artist) => [artist.name, artist.seconds]),
        [
          ["constructor", 30],
          ["__proto__", 20],
        ],
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("never overwrites a stats file it could not read", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const unreadable = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-music-stats-" });
      // A directory where the file belongs fails every read.
      const blockedPath = yield* withStore(
        unreadable,
        Effect.gen(function* () {
          const path = yield* statsPath;
          yield* fileSystem.makeDirectory(path, { recursive: true });
          yield* listen("Artist", 10);
          return path;
        }),
      );
      assert.strictEqual((yield* fileSystem.stat(blockedPath)).type, "Directory");

      const corrupt = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-music-stats-" });
      const { path, entries } = yield* withStore(
        corrupt,
        Effect.gen(function* () {
          const path = yield* statsPath;
          yield* fileSystem.makeDirectory((yield* Path.Path).dirname(path), { recursive: true });
          yield* fileSystem.writeFileString(path, "{ not json");
          yield* listen("Artist", 10);
          return {
            path,
            entries: yield* fileSystem.readDirectory((yield* Path.Path).dirname(path)),
          };
        }),
      );
      const kept = entries.find((name) => name.startsWith("music-stats.json.unreadable-"));
      assert.isDefined(kept);
      assert.strictEqual(
        yield* fileSystem.readFileString(
          (yield* Path.Path).join((yield* Path.Path).dirname(path), kept!),
        ),
        "{ not json",
      );
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("imports an export folder, re-imports without double counting, and removes it", () =>
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* TestClock.setTime(NOW);
      const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-music-stats-" });
      const exportRoot = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-music-export-" });
      const activity = path.join(exportRoot, "Apple_Media_Services", "Apple Music Activity");
      yield* fileSystem.makeDirectory(activity, { recursive: true });
      const start = DateTime.formatIso(DateTime.makeUnsafe(NOW - 2 * DAY_MS));
      yield* fileSystem.writeFileString(
        path.join(activity, "Apple Music Play Activity.csv"),
        [
          '"Event ID","Event Type","Event Start Timestamp","Play Duration Milliseconds","Media Duration In Milliseconds","Media Type","Song Name"',
          `"e1","PLAY_END","${start}","90000","200000","AUDIO","Old Song"`,
          `"e2","PLAY_END","${start}","","200000","AUDIO","Old Song"`,
        ].join("\n"),
      );
      const imported = yield* withStore(
        baseDir,
        Effect.gen(function* () {
          const store = yield* Stats.MusicListeningStats;
          yield* store.importHistory({ path: exportRoot });
          return yield* store.importHistory({ path: activity });
        }),
      );
      assert.strictEqual(imported.plays, 1);
      assert.strictEqual(imported.skipped, 1);

      const afterReload = yield* withStore(
        baseDir,
        Effect.flatMap(Stats.MusicListeningStats, (store) => store.summary({ days: 7 })),
      );
      assert.strictEqual(afterReload.totalSec, 90);

      const removed = yield* withStore(
        baseDir,
        Effect.gen(function* () {
          const store = yield* Stats.MusicListeningStats;
          yield* store.removeImportedHistory;
          return yield* store.summary({ days: 7 });
        }),
      );
      assert.strictEqual(removed.totalSec, 0);
      assert.isNull(removed.imported ?? null);

      const missing = yield* withStore(
        baseDir,
        Effect.flatMap(Stats.MusicListeningStats, (store) =>
          store.importHistory({ path: path.join(exportRoot, "nope") }).pipe(Effect.flip),
        ),
      );
      assert.strictEqual(missing.reason, "not-found");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
