import * as Schema from "effect/Schema";

import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";

export const CUSTOM_MEDIA_MAX_IMAGE_BYTES = 12 * 1024 * 1024;
export const CUSTOM_MEDIA_MAX_AUDIO_BYTES = 5 * 1024 * 1024;

export const CUSTOM_MEDIA_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export const CUSTOM_MEDIA_AUDIO_MIME_TYPES = [
  "audio/mpeg",
  "audio/wav",
  "audio/ogg",
  "audio/mp4",
  "audio/webm",
] as const;

export const CustomMediaId = TrimmedNonEmptyString.check(
  Schema.isMaxLength(80),
  Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,79}$/),
);
export type CustomMediaId = typeof CustomMediaId.Type;

export const CustomMediaKind = Schema.Literals(["image", "audio"]);
export type CustomMediaKind = typeof CustomMediaKind.Type;

export const CustomMediaItem = Schema.Struct({
  id: CustomMediaId,
  kind: CustomMediaKind,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  sizeBytes: NonNegativeInt,
  createdAt: TrimmedNonEmptyString,
});
export type CustomMediaItem = typeof CustomMediaItem.Type;

export const CustomMediaListInput = Schema.Struct({
  kind: Schema.optionalKey(CustomMediaKind),
});
export type CustomMediaListInput = typeof CustomMediaListInput.Type;

export const CustomMediaListResult = Schema.Struct({
  items: Schema.Array(CustomMediaItem),
});
export type CustomMediaListResult = typeof CustomMediaListResult.Type;

export const CustomMediaUploadInput = Schema.Struct({
  kind: CustomMediaKind,
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(200)),
  mimeType: TrimmedNonEmptyString.check(Schema.isMaxLength(100)),
  dataBase64: TrimmedNonEmptyString,
});
export type CustomMediaUploadInput = typeof CustomMediaUploadInput.Type;

export const CustomMediaDeleteInput = Schema.Struct({
  id: CustomMediaId,
});
export type CustomMediaDeleteInput = typeof CustomMediaDeleteInput.Type;

export class CustomMediaError extends Schema.TaggedError<
  CustomMediaError,
  { readonly brand: unique symbol }
>()("CustomMediaError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}
