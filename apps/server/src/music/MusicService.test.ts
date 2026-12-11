import { it } from "@effect/vitest";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { expect } from "vite-plus/test";

import { runMigrations } from "../persistence/Migrations.ts";
import * as MusicService from "./MusicService.ts";

const testLayer = MusicService.layer.pipe(
  Layer.provideMerge(NodeSqliteClient.layer({ filename: ":memory:" })),
);

it.layer(testLayer)("MusicService", (it) => {
  it.effect("records per-project listening stats, filters hidden projects, and clears stats", () =>
    Effect.gen(function* () {
      yield* runMigrations();
      const music = yield* MusicService.MusicService;

      yield* music.recordListening({
        projectId: "proj-muffle",
        projectName: "project muffle",
        trackId: "spotify:track:1",
        trackName: "Nightcall",
        artist: "Kavinsky",
        album: "OutRun",
        deltaSeconds: 45,
      });
      yield* music.recordListening({
        projectId: "proj-muffle",
        projectName: "project muffle",
        trackId: "spotify:track:1",
        trackName: "Nightcall",
        artist: "Kavinsky",
        album: "OutRun",
        deltaSeconds: 30,
      });
      yield* music.recordListening({
        projectId: "proj-secret",
        projectName: "secret project",
        trackId: "spotify:track:2",
        trackName: "Midnight City",
        artist: "M83",
        album: "Hurry Up",
        deltaSeconds: 60,
      });

      const allStats = yield* music.getStats({ range: "all" });
      expect(allStats.totalSeconds).toBe(135);
      expect(allStats.byProject.map((p) => p.projectId)).toEqual(["proj-muffle", "proj-secret"]);
      expect(allStats.byProject[0]?.topTrack).toBe("Nightcall");
      expect(allStats.topTracks[0]?.totalSeconds).toBe(75);

      const filtered = yield* music.getStats({
        range: "all",
        hiddenProjectIds: ["proj-secret"],
      });
      expect(filtered.totalSeconds).toBe(75);
      expect(filtered.byProject.map((p) => p.projectId)).toEqual(["proj-muffle"]);
      expect(filtered.allProjects.map((p) => p.projectId)).toEqual(["proj-muffle", "proj-secret"]);
      expect(filtered.topArtists.map((a) => a.artist)).toEqual(["Kavinsky"]);

      yield* music.clearStats();
      const empty = yield* music.getStats({ range: "all" });
      expect(empty.totalSeconds).toBe(0);
      expect(empty.allProjects).toEqual([]);
    }),
  );

  it.effect("normalizes Spotify URIs and parses osascript output cleanly", () =>
    Effect.sync(() => {
      expect(
        MusicService.normalizeSpotifyUri(
          "https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc",
        ),
      ).toBe("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M");
      expect(MusicService.normalizeSpotifyUri("spotify:album:12345")).toBe("spotify:album:12345");
      expect(MusicService.normalizeSpotifyUri("javascript:alert(1)")).toBeNull();

      const sep = "\u001f";
      const parsed = MusicService.parseSpotifyOsascriptOutput(
        [
          "playing",
          "spotify:track:9",
          "Resonance",
          "HOME",
          "Odyssey",
          "https://i.scdn.co/img",
          "212000",
          "42.7",
          "68",
        ].join(sep),
      );
      expect(parsed.playing).toBe(true);
      expect(parsed.trackName).toBe("Resonance");
      expect(parsed.artist).toBe("HOME");
      expect(parsed.durationSec).toBe(212);
      expect(parsed.positionSec).toBe(43);
      expect(parsed.volume).toBe(68);
    }),
  );
});
