import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type { ThemeAppearance, ThemeColors } from "@t3tools/shared/themePalettes";
import { useEffect, useState, type CSSProperties } from "react";
import { create } from "zustand";

import { cn } from "~/lib/utils";
import { useTheme } from "../../hooks/useTheme";
import {
  buildMatchedThemeColors,
  buildMatchedThemeCssVariables,
  extractImageThemeSeed,
  getCachedImageThemeSeed,
  type ImageThemeSeed,
} from "../../lib/imageThemePalette";
import { getCachedCustomMediaBlobUrl, loadCustomMediaBlobUrl } from "../../state/customMedia";
import {
  resolveEffectiveThreadAesthetics,
  scopedProjectAestheticKey,
  useThreadAestheticsStore,
  type ThreadBackgroundConfig,
} from "../../threadAestheticsStore";

export interface ActiveMatchedShellTheme {
  readonly colors: ThemeColors;
  readonly appearance: ThemeAppearance;
}

interface ActiveShellBackgroundThemeStore {
  readonly ownerId: string | null;
  readonly matched: ActiveMatchedShellTheme | null;
  setShellTheme: (ownerId: string, matched: ActiveMatchedShellTheme | null) => void;
  clearShellTheme: (ownerId: string) => void;
}

export const useActiveShellBackgroundThemeStore = create<ActiveShellBackgroundThemeStore>()(
  (set) => ({
    ownerId: null,
    matched: null,
    setShellTheme: (ownerId, matched) => set({ ownerId, matched }),
    clearShellTheme: (ownerId) =>
      set((state) => (state.ownerId === ownerId ? { ownerId: null, matched: null } : state)),
  }),
);

export function useResolvedThreadAesthetics(input: {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string | null;
  readonly projectId: ProjectId | null;
}) {
  const projectKey =
    input.projectId !== null
      ? scopedProjectAestheticKey(input.environmentId, input.projectId)
      : null;
  const globalBackground = useThreadAestheticsStore((state) => state.globalBackground);
  const projectPreset = useThreadAestheticsStore((state) =>
    projectKey !== null ? (state.projectAesthetics[projectKey] ?? null) : null,
  );
  const threadBg = useThreadAestheticsStore((state) =>
    input.threadKey !== null ? (state.threadBackgrounds[input.threadKey] ?? null) : null,
  );

  return resolveEffectiveThreadAesthetics({
    state: {
      globalBackground,
      projectAesthetics: projectKey && projectPreset ? { [projectKey]: projectPreset } : {},
      threadBackgrounds: input.threadKey && threadBg ? { [input.threadKey]: threadBg } : {},
    },
    threadKey: input.threadKey,
    projectKey,
  });
}

function useResolvedBackgroundImageUrl(
  environmentId: EnvironmentId | null,
  background: ThreadBackgroundConfig | null,
): string | null {
  const mediaId = background?.mediaId ?? null;
  const directUrl = background?.imageUrl ?? null;

  const cachedBlobUrl =
    environmentId !== null && mediaId !== null
      ? getCachedCustomMediaBlobUrl(environmentId, mediaId)
      : null;
  const [loadedBlob, setLoadedBlob] = useState<{
    readonly key: string;
    readonly url: string;
  } | null>(null);
  const mediaCacheKey =
    environmentId !== null && mediaId !== null ? `${environmentId}:${mediaId}` : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches the signed server media asset into a local blob URL when mediaId changes
  useEffect(() => {
    if (
      environmentId === null ||
      mediaId === null ||
      mediaCacheKey === null ||
      cachedBlobUrl !== null
    )
      return;
    let cancelled = false;
    void loadCustomMediaBlobUrl(environmentId, mediaId).then((url) => {
      if (!cancelled && url !== null) {
        setLoadedBlob({ key: mediaCacheKey, url });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cachedBlobUrl, environmentId, mediaCacheKey, mediaId]);

  if (!background) return null;
  return mediaId !== null
    ? (cachedBlobUrl ?? (loadedBlob?.key === mediaCacheKey ? loadedBlob.url : null))
    : directUrl;
}

export function useMatchedBackgroundTheme(
  environmentId: EnvironmentId | null,
  background: ThreadBackgroundConfig | null,
): {
  readonly seed: ImageThemeSeed | null;
  readonly matched: ActiveMatchedShellTheme | null;
  readonly themeVariables: Readonly<Record<string, string>> | null;
} {
  const { resolvedTheme } = useTheme();
  const matchEnabled = background !== null && background.matchTheme !== false;
  const resolvedUrl = useResolvedBackgroundImageUrl(
    matchEnabled ? environmentId : null,
    matchEnabled ? background : null,
  );
  const cachedSeed =
    matchEnabled && resolvedUrl ? getCachedImageThemeSeed(resolvedUrl, resolvedTheme) : undefined;
  const [extracted, setExtracted] = useState<{
    readonly key: string;
    readonly seed: ImageThemeSeed | null;
  } | null>(null);
  const extractionKey = matchEnabled && resolvedUrl ? `${resolvedTheme}:${resolvedUrl}` : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- extracts dominant canvas and accent colors from the active background image via offscreen canvas
  useEffect(() => {
    if (!matchEnabled || !resolvedUrl || !extractionKey || cachedSeed !== undefined) return;
    let cancelled = false;
    void extractImageThemeSeed(resolvedUrl, resolvedTheme).then((seed) => {
      if (!cancelled) {
        setExtracted({ key: extractionKey, seed });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [cachedSeed, extractionKey, matchEnabled, resolvedTheme, resolvedUrl]);

  if (!matchEnabled || !resolvedUrl || !extractionKey) {
    return { seed: null, matched: null, themeVariables: null };
  }
  const seed =
    cachedSeed !== undefined
      ? cachedSeed
      : extracted?.key === extractionKey
        ? extracted.seed
        : null;
  if (!seed) {
    return { seed: null, matched: null, themeVariables: null };
  }
  return {
    seed,
    matched: {
      colors: buildMatchedThemeColors(seed, resolvedTheme),
      appearance: resolvedTheme,
    },
    themeVariables: buildMatchedThemeCssVariables(seed, resolvedTheme),
  };
}

export function ThreadBackgroundBackdrop(props: {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string | null;
  readonly projectId: ProjectId | null;
}) {
  const { background } = useResolvedThreadAesthetics(props);
  const resolvedUrl = useResolvedBackgroundImageUrl(props.environmentId, background);

  if (!background || !resolvedUrl) return null;

  const imageStyle: CSSProperties = {
    backgroundImage: `url("${resolvedUrl}")`,
    backgroundSize: background.fit,
    backgroundPosition: background.position,
    backgroundRepeat: "no-repeat",
    opacity: background.opacity,
    ...(background.blurPx > 0 ? { filter: `blur(${background.blurPx}px)` } : {}),
  };

  const scrimStyle: CSSProperties = {
    opacity: background.dimOpacity,
  };

  return (
    <div
      aria-hidden
      data-thread-background-backdrop
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div
        className={cn(
          "absolute inset-0 transition-opacity duration-200",
          background.blurPx > 0 && "scale-105",
        )}
        style={imageStyle}
      />
      {background.dimOpacity > 0 ? (
        <div className="absolute inset-0 bg-background" style={scrimStyle} />
      ) : null}
    </div>
  );
}
