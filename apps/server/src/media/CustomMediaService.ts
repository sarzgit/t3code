// @effect-diagnostics nodeBuiltinImport:off -- lstatSync is needed for synchronous non-following canonical file lookup.
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import {
  CUSTOM_MEDIA_AUDIO_MIME_TYPES,
  CUSTOM_MEDIA_IMAGE_MIME_TYPES,
  CUSTOM_MEDIA_MAX_AUDIO_BYTES,
  CUSTOM_MEDIA_MAX_IMAGE_BYTES,
  CustomMediaError,
  CustomMediaId,
  CustomMediaItem,
  type CustomMediaDeleteInput,
  type CustomMediaKind,
  type CustomMediaListInput,
  type CustomMediaListResult,
  type CustomMediaUploadInput,
} from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import * as ServerConfig from "../config.ts";

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
};

const ALL_MEDIA_EXTENSIONS = Object.values(MIME_TO_EXT);
const IMAGE_MIME_SET: ReadonlySet<string> = new Set(CUSTOM_MEDIA_IMAGE_MIME_TYPES);
const AUDIO_MIME_SET: ReadonlySet<string> = new Set(CUSTOM_MEDIA_AUDIO_MIME_TYPES);
const MAX_STORED_CUSTOM_MEDIA_BYTES = Math.max(
  CUSTOM_MEDIA_MAX_IMAGE_BYTES,
  CUSTOM_MEDIA_MAX_AUDIO_BYTES,
);

const decodeCustomMediaItemJson = Schema.decodeUnknownOption(
  Schema.fromJsonString(CustomMediaItem),
);
const encodeCustomMediaItemJson = Schema.encodeSync(Schema.fromJsonString(CustomMediaItem));

export function findCustomMediaFile(
  customMediaDir: string,
  mediaId: string,
): { readonly path: string; readonly extension: string } | null {
  for (const extension of ALL_MEDIA_EXTENSIONS) {
    const filePath = NodePath.join(customMediaDir, `${mediaId}.${extension}`);
    let info: NodeFS.BigIntStats;
    try {
      info = NodeFS.lstatSync(filePath, { bigint: true });
    } catch {
      continue;
    }
    if (!info.isFile() || info.size > MAX_STORED_CUSTOM_MEDIA_BYTES) continue;
    return { path: filePath, extension };
  }
  return null;
}

function extensionForMime(kind: CustomMediaKind, mimeType: string): string | null {
  const normalized = mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  if (kind === "image" && !IMAGE_MIME_SET.has(normalized)) return null;
  if (kind === "audio" && !AUDIO_MIME_SET.has(normalized)) return null;
  return MIME_TO_EXT[normalized] ?? null;
}

function maxBytesForKind(kind: CustomMediaKind): number {
  return kind === "image" ? CUSTOM_MEDIA_MAX_IMAGE_BYTES : CUSTOM_MEDIA_MAX_AUDIO_BYTES;
}

export class CustomMediaService extends Context.Service<
  CustomMediaService,
  {
    readonly list: (
      input?: CustomMediaListInput,
    ) => Effect.Effect<CustomMediaListResult, CustomMediaError>;
    readonly upload: (
      input: CustomMediaUploadInput,
    ) => Effect.Effect<CustomMediaItem, CustomMediaError>;
    readonly remove: (input: CustomMediaDeleteInput) => Effect.Effect<void, CustomMediaError>;
  }
>()("t3/media/CustomMediaService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const ensureDir = fs.makeDirectory(config.customMediaDir, { recursive: true }).pipe(
    Effect.mapError(
      (cause) =>
        new CustomMediaError({
          message: "Failed to prepare custom media directory.",
          cause,
        }),
    ),
  );

  const list = Effect.fn("CustomMediaService.list")(function* (input?: CustomMediaListInput) {
    const exists = yield* fs.exists(config.customMediaDir).pipe(Effect.orElseSucceed(() => false));
    if (!exists) return { items: [] };

    const entries = yield* fs.readDirectory(config.customMediaDir).pipe(
      Effect.mapError(
        (cause) =>
          new CustomMediaError({
            message: "Failed to read custom media directory.",
            cause,
          }),
      ),
    );

    const items: CustomMediaItem[] = [];
    for (const entry of entries) {
      if (!entry.endsWith(".json")) continue;
      const metaPath = path.join(config.customMediaDir, entry);
      const raw = yield* fs.readFileString(metaPath).pipe(Effect.orElseSucceed(() => null));
      if (raw === null) continue;
      const decoded = decodeCustomMediaItemJson(raw);
      if (Option.isNone(decoded)) continue;
      const item = decoded.value;
      if (input?.kind !== undefined && item.kind !== input.kind) continue;
      items.push(item);
    }

    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { items };
  });

  const upload = Effect.fn("CustomMediaService.upload")(function* (input: CustomMediaUploadInput) {
    const normalizedMime = input.mimeType.split(";", 1)[0]?.trim().toLowerCase() ?? "";
    const extension = extensionForMime(input.kind, normalizedMime);
    if (extension === null) {
      return yield* new CustomMediaError({
        message: `Unsupported ${input.kind} MIME type: ${input.mimeType}`,
      });
    }

    const stripped = input.dataBase64.replace(/^data:[^;]+;base64,/i, "").trim();
    const bytes = Buffer.from(stripped, "base64");
    const maxBytes = maxBytesForKind(input.kind);
    if (bytes.byteLength === 0 || bytes.byteLength > maxBytes) {
      return yield* new CustomMediaError({
        message: `Custom ${input.kind} must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.`,
      });
    }

    yield* ensureDir;

    const nowMs = yield* Clock.currentTimeMillis;
    const createdAt = DateTime.formatIso(yield* DateTime.now);
    const rawId = `${input.kind}-${nowMs.toString(36)}-${NodeCrypto.randomBytes(6).toString("hex")}`;
    const id = CustomMediaId.make(rawId);
    const dataPath = path.join(config.customMediaDir, `${id}.${extension}`);
    const metaPath = path.join(config.customMediaDir, `${id}.json`);
    const item: CustomMediaItem = {
      id,
      kind: input.kind,
      name: input.name,
      mimeType: normalizedMime,
      sizeBytes: bytes.byteLength,
      createdAt,
    };

    yield* fs.writeFile(dataPath, bytes).pipe(
      Effect.mapError(
        (cause) =>
          new CustomMediaError({
            message: "Failed to write custom media file.",
            cause,
          }),
      ),
    );
    yield* fs.writeFileString(metaPath, encodeCustomMediaItemJson(item)).pipe(
      Effect.mapError(
        (cause) =>
          new CustomMediaError({
            message: "Failed to write custom media metadata.",
            cause,
          }),
      ),
    );

    return item;
  });

  const remove = Effect.fn("CustomMediaService.remove")(function* (input: CustomMediaDeleteInput) {
    const metaPath = path.join(config.customMediaDir, `${input.id}.json`);
    yield* fs.remove(metaPath, { force: true }).pipe(Effect.ignore);
    for (const extension of ALL_MEDIA_EXTENSIONS) {
      const dataPath = path.join(config.customMediaDir, `${input.id}.${extension}`);
      yield* fs.remove(dataPath, { force: true }).pipe(Effect.ignore);
    }
  });

  return {
    list,
    upload,
    remove,
  } satisfies CustomMediaService["Service"];
});

export const layer = Layer.effect(CustomMediaService, make);
