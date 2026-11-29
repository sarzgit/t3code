import * as DateTime from "effect/DateTime";

/**
 * Parses Apple's privacy export ("Apple Media Services information") into plays.
 *
 * "Apple Music Play Activity.csv" has one PLAY_END row per play with exact UTC times and a unique
 * Event ID, but its artist column is always empty. "Apple Music - Play History Daily Tracks.csv"
 * names each song as "Artist - Song" per UTC day, so it supplies the artist.
 */

export const PLAY_ACTIVITY_FILE = "Apple Music Play Activity.csv";
export const DAILY_TRACKS_FILE = "Apple Music - Play History Daily Tracks.csv";
export const ACTIVITY_FOLDER = "Apple Music Activity";

export interface ImportedPlay {
  readonly eventId: string;
  readonly startMs: number;
  readonly seconds: number;
  readonly name: string;
  readonly artist: string;
  /** Played on a Mac, which the watcher may also have seen. Unknown devices count as a Mac. */
  readonly onMac: boolean;
}

export interface ParsedAppleMusicHistory {
  readonly plays: ReadonlyArray<ImportedPlay>;
  /** PLAY_END rows left out. Start and lyric events are not plays and are not counted. */
  readonly skipped: number;
}

const MAX_TEXT = 500;
/** A single play longer than this is a stuck session, not listening. */
const MAX_PLAY_SECONDS = 4 * 60 * 60;

/**
 * RFC 4180 rows: quoted fields may hold commas, quotes ("") and newlines. Rows go to `onRow` one
 * at a time, so a large export is never held as one table.
 */
function forEachCsvRow(text: string, onRow: (row: Array<string>) => void): void {
  let row: Array<string> = [];
  let field = "";
  let quoted = false;
  let index = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') field += char;
      else if (text[index + 1] === '"') {
        field += '"';
        index++;
      } else quoted = false;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      row.push(field);
      onRow(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    onRow(row);
  }
}

export function parseCsv(text: string): Array<Array<string>> {
  const rows: Array<Array<string>> = [];
  forEachCsvRow(text, (row) => rows.push(row));
  return rows;
}

/** The header row goes to `onHeader`; it returns the row handler, or null to stop reading. */
function readCsv(
  text: string,
  onHeader: (header: Array<string>) => ((row: Array<string>) => void) | null,
): boolean {
  let handle: ((row: Array<string>) => void) | null | undefined;
  forEachCsvRow(text, (row) => {
    if (handle === undefined) handle = onHeader(row);
    else handle?.(row);
  });
  return handle != null;
}

function columns(header: ReadonlyArray<string>, names: ReadonlyArray<string>) {
  const found = new Map<string, number>();
  for (const name of names) {
    const index = header.indexOf(name);
    if (index === -1) return null;
    found.set(name, index);
  }
  return (row: ReadonlyArray<string>, name: string) => row[found.get(name)!] ?? "";
}

const PLAY_COLUMNS = [
  "Event ID",
  "Event Type",
  "Event Start Timestamp",
  "Play Duration Milliseconds",
  "Media Duration In Milliseconds",
  "Media Type",
  "Song Name",
] as const;
/** Export "Device Type" values for devices the Mac's Music watcher cannot see. */
const OTHER_DEVICE_TYPES = new Set(["IPHONE", "IPAD", "IPOD", "GAME_CONSOLE", "APPLE_TV", "WATCH"]);
const DAILY_COLUMNS = ["Date Played", "Track Description"] as const;

/** Whether the header row is a Play Activity export; checked before anything else is read. */
export function isPlayActivityHeader(header: ReadonlyArray<string>): boolean {
  return columns(header, PLAY_COLUMNS) !== null;
}

/** Artist lookup from Daily Tracks: the same song on the same UTC day first, then the song alone. */
function artistIndex(dailyTracksCsv: string | null) {
  const byDay = new Map<string, string>();
  const byName = new Map<string, Set<string>>();
  if (dailyTracksCsv !== null) {
    readCsv(dailyTracksCsv, (header) => {
      const get = columns(header, DAILY_COLUMNS);
      return get === null
        ? null
        : (row) => {
            const description = get(row, "Track Description");
            const split = description.indexOf(" - ");
            if (split <= 0) return;
            const artist = description.slice(0, split);
            const name = description.slice(split + 3);
            byDay.set(`${name}\u0000${get(row, "Date Played")}`, artist);
            const artists = byName.get(name) ?? new Set();
            artists.add(artist);
            byName.set(name, artists);
          };
    });
  }
  return (name: string, startMs: number) => {
    const utcDay = DateTime.formatIsoDate(DateTime.makeUnsafe(startMs)).replaceAll("-", "");
    const sameDay = byDay.get(`${name}\u0000${utcDay}`);
    if (sameDay !== undefined) return sameDay;
    const artists = byName.get(name);
    return artists?.size === 1 ? [...artists][0]! : "";
  };
}

/** Null when the Play Activity header lacks the columns this needs. */
export function parseAppleMusicHistory(
  playActivityCsv: string,
  dailyTracksCsv: string | null,
): ParsedAppleMusicHistory | null {
  const artistFor = artistIndex(dailyTracksCsv);
  const seen = new Set<string>();
  const plays: Array<ImportedPlay> = [];
  let skipped = 0;
  const valid = readCsv(playActivityCsv, (header) => {
    const get = columns(header, PLAY_COLUMNS);
    const deviceType = header.indexOf("Device Type");
    return get === null
      ? null
      : (row) => {
          if (get(row, "Event Type") !== "PLAY_END") return;
          const eventId = get(row, "Event ID");
          const startMs = Date.parse(get(row, "Event Start Timestamp"));
          const playedMs = Number(get(row, "Play Duration Milliseconds"));
          const mediaMs = Number(get(row, "Media Duration In Milliseconds"));
          const mediaType = get(row, "Media Type");
          const name = get(row, "Song Name").slice(0, MAX_TEXT);
          if (
            eventId === "" ||
            seen.has(eventId) ||
            !Number.isFinite(startMs) ||
            !(playedMs > 0) ||
            (mediaType !== "" && mediaType !== "AUDIO") ||
            name === ""
          ) {
            skipped++;
            return;
          }
          seen.add(eventId);
          const cappedMs = mediaMs > 0 ? Math.min(playedMs, mediaMs) : playedMs;
          plays.push({
            eventId,
            startMs,
            seconds: Math.min(cappedMs / 1000, MAX_PLAY_SECONDS),
            name,
            artist: artistFor(name, startMs).slice(0, MAX_TEXT),
            onMac: !OTHER_DEVICE_TYPES.has(row[deviceType] ?? ""),
          });
        };
  });
  return valid ? { plays, skipped } : null;
}
