import { assert, describe, it } from "@effect/vitest";

import { isPlayActivityHeader, parseAppleMusicHistory, parseCsv } from "./AppleMusicHistory.ts";

// Real export column names, a subset in a different order; every value is synthetic.
const PLAY_HEADER =
  '"Album Name","Device Type","Event End Timestamp","Event ID","Event Start Timestamp","Event Type","Media Duration In Milliseconds","Media Type","Play Duration Milliseconds","Song Name","UTC Offset In Seconds"';
const play = (fields: {
  id: string;
  type?: string;
  start?: string;
  playMs?: string;
  mediaMs?: string;
  media?: string;
  song?: string;
  device?: string;
}) =>
  [
    "Album",
    fields.device ?? "MACINTOSH",
    "",
    fields.id,
    fields.start ?? "2026-03-04T10:00:00.000Z",
    fields.type ?? "PLAY_END",
    fields.mediaMs ?? "200000",
    fields.media ?? "AUDIO",
    fields.playMs ?? "120000",
    fields.song ?? "Song One",
    "0",
  ]
    .map((value) => `"${value}"`)
    .join(",");
const DAILY_HEADER =
  'Country,"Track Identifier","Media type","Date Played",Hours,"Play Duration Milliseconds","End Reason Type","Source Type","Play Count","Skip Count","Ignore For Recommendations","Track Reference","Track Description"';
const daily = (date: string, description: string) =>
  `Nowhere,"1","AUDIO","${date}","10","1000","NATURAL_END_OF_TRACK","MACINTOSH","1","0","false","1","${description}"`;

describe("parseCsv", () => {
  it("keeps commas, doubled quotes and newlines inside quoted fields", () => {
    assert.deepStrictEqual(parseCsv('﻿a,"b, c","say ""hi""\nthere"\r\nx,,z'), [
      ["a", "b, c", 'say "hi"\nthere'],
      ["x", "", "z"],
    ]);
  });
});

describe("parseAppleMusicHistory", () => {
  it("counts each finished audio play once and skips the rows it cannot use", () => {
    const csv = [
      PLAY_HEADER,
      play({ id: "e1" }),
      play({ id: "e1" }),
      play({ id: "e2", type: "PLAY_START", playMs: "" }),
      play({ id: "e3", type: "LYRIC_DISPLAY" }),
      play({ id: "e4", playMs: "" }),
      play({ id: "e5", media: "VIDEO" }),
      play({ id: "e6", start: "not a time" }),
      play({ id: "e7", song: "" }),
      play({ id: "e8", playMs: "900000", mediaMs: "180000", song: "Long, Song" }),
    ].join("\n");
    const parsed = parseAppleMusicHistory(csv, null)!;
    assert.deepStrictEqual(
      parsed.plays.map((entry) => [entry.eventId, entry.seconds, entry.name]),
      [
        ["e1", 120, "Song One"],
        ["e8", 180, "Long, Song"],
      ],
    );
    assert.strictEqual(parsed.skipped, 5);
    assert.strictEqual(parsed.plays[0]!.startMs, Date.UTC(2026, 2, 4, 10));
  });

  it("names the artist from Daily Tracks, preferring the same UTC day", () => {
    const csv = [
      PLAY_HEADER,
      play({ id: "a", song: "Shared Title", start: "2026-03-04T10:00:00.000Z" }),
      play({ id: "b", song: "Shared Title", start: "2026-03-05T10:00:00.000Z" }),
      play({ id: "c", song: "Shared Title", start: "2026-03-09T10:00:00.000Z" }),
      play({ id: "d", song: "Solo - Title" }),
      play({ id: "e", song: "Unknown" }),
    ].join("\n");
    const dailyCsv = [
      DAILY_HEADER,
      daily("20260304", "First Artist - Shared Title"),
      daily("20260305", "Second Artist - Shared Title"),
      daily("20260304", "Only Artist - Solo - Title"),
    ].join("\n");
    const parsed = parseAppleMusicHistory(csv, dailyCsv)!;
    assert.deepStrictEqual(
      parsed.plays.map((entry) => entry.artist),
      // A song two artists share is left blank on a day neither played it.
      ["First Artist", "Second Artist", "", "Only Artist", ""],
    );
  });

  it("marks plays from an iPhone or console, and treats an unknown device as the Mac", () => {
    const csv = [
      PLAY_HEADER,
      play({ id: "mac" }),
      play({ id: "phone", device: "IPHONE" }),
      play({ id: "console", device: "GAME_CONSOLE" }),
      play({ id: "unknown", device: "" }),
    ].join("\n");
    assert.deepStrictEqual(
      parseAppleMusicHistory(csv, null)!.plays.map((entry) => [entry.eventId, entry.onMac]),
      [
        ["mac", true],
        ["phone", false],
        ["console", false],
        ["unknown", true],
      ],
    );
  });

  it("refuses a file without the Play Activity columns", () => {
    assert.isNull(parseAppleMusicHistory("Track Name,Last Played Date\nx,y", null));
    assert.isFalse(isPlayActivityHeader(["Track Name"]));
    assert.isTrue(isPlayActivityHeader(parseCsv(PLAY_HEADER)[0]!));
  });
});
