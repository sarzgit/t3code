import { resolveAssetUrl } from "@t3tools/client-runtime/state/assets";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  executeAtomQuery,
} from "@t3tools/client-runtime/state/runtime";
import { type CustomMediaId, type EnvironmentId, WS_METHODS } from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { assetEnvironment } from "./assets";
import { environmentSession } from "./session";

export const customMediaListQuery = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:custom-media:list",
  tag: WS_METHODS.customMediaList,
  staleTimeMs: 30_000,
  idleTtlMs: 5 * 60_000,
});

export const customMediaUploadCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:custom-media:upload",
  tag: WS_METHODS.customMediaUpload,
});

export const customMediaDeleteCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "environment-data:custom-media:delete",
  tag: WS_METHODS.customMediaDelete,
});

export function refreshCustomMediaList(environmentId: EnvironmentId) {
  appAtomRegistry.refresh(customMediaListQuery({ environmentId, input: {} }));
  appAtomRegistry.refresh(customMediaListQuery({ environmentId, input: { kind: "image" } }));
  appAtomRegistry.refresh(customMediaListQuery({ environmentId, input: { kind: "audio" } }));
}

const resolvedBlobUrlCache = new Map<string, string>();
const inFlightBlobLoads = new Map<string, Promise<string | null>>();

export function getCachedCustomMediaBlobUrl(
  environmentId: EnvironmentId,
  mediaId: CustomMediaId,
): string | null {
  return resolvedBlobUrlCache.get(`${environmentId}:${mediaId}`) ?? null;
}

export async function loadCustomMediaBlobUrl(
  environmentId: EnvironmentId,
  mediaId: CustomMediaId,
): Promise<string | null> {
  const key = `${environmentId}:${mediaId}`;
  const cached = resolvedBlobUrlCache.get(key);
  if (cached) return cached;
  const pending = inFlightBlobLoads.get(key);
  if (pending) return pending;

  const task = (async () => {
    const minted = await executeAtomQuery(
      appAtomRegistry,
      assetEnvironment.createUrl({
        environmentId,
        input: { resource: { _tag: "custom-media", mediaId } },
      }),
      { label: "custom media asset", reportFailure: false, refresh: true },
    );
    const connection = appAtomRegistry.get(
      environmentSession.preparedConnectionValueAtom(environmentId),
    );
    if (minted._tag !== "Success" || connection._tag === "None") return null;
    const url = resolveAssetUrl(connection.value.httpBaseUrl, minted.value.relativeUrl);
    if (url === null) return null;
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    resolvedBlobUrlCache.set(key, objectUrl);
    return objectUrl;
  })().finally(() => {
    inFlightBlobLoads.delete(key);
  });

  inFlightBlobLoads.set(key, task);
  return task;
}

export function evictCustomMediaBlobUrl(environmentId: EnvironmentId, mediaId: CustomMediaId) {
  const key = `${environmentId}:${mediaId}`;
  const existing = resolvedBlobUrlCache.get(key);
  if (existing) {
    URL.revokeObjectURL(existing);
    resolvedBlobUrlCache.delete(key);
  }
}

export function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}
