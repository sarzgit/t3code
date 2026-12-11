import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import { CustomMediaService, findCustomMediaFile, layer } from "./CustomMediaService.ts";

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";

describe("CustomMediaService", () => {
  it.effect("uploads, lists, locates, and removes custom media files", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-custom-media-" });
        const configLayer = ServerConfig.layerTest(tempDir, tempDir);
        const testLayer = layer.pipe(Layer.provide(configLayer), Layer.provide(NodeServices.layer));

        yield* Effect.gen(function* () {
          const media = yield* CustomMediaService;
          const config = yield* ServerConfig.ServerConfig;

          const empty = yield* media.list();
          expect(empty.items).toEqual([]);

          const uploaded = yield* media.upload({
            kind: "image",
            name: "wallpaper.png",
            mimeType: "image/png",
            dataBase64: ONE_PIXEL_PNG_BASE64,
          });
          expect(uploaded.kind).toBe("image");
          expect(uploaded.name).toBe("wallpaper.png");
          expect(uploaded.sizeBytes).toBeGreaterThan(0);

          const found = findCustomMediaFile(config.customMediaDir, uploaded.id);
          expect(found?.extension).toBe("png");

          const images = yield* media.list({ kind: "image" });
          expect(images.items.map((item) => item.id)).toEqual([uploaded.id]);
          const audios = yield* media.list({ kind: "audio" });
          expect(audios.items).toEqual([]);

          yield* media.remove({ id: uploaded.id });
          expect(findCustomMediaFile(config.customMediaDir, uploaded.id)).toBeNull();
          expect((yield* media.list()).items).toEqual([]);
        }).pipe(Effect.provide(Layer.merge(testLayer, configLayer)));
      }).pipe(Effect.provide(NodeServices.layer)),
    ),
  );
});
