import { CustomMediaId, type EnvironmentId, type ProjectId } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

const THREAD_AESTHETICS_STORAGE_KEY = "t3code:thread-aesthetics:v1";

export type ThreadBackgroundFit = "cover" | "contain";
export type ThreadBackgroundPosition = "center" | "top" | "bottom";

export interface ThreadBackgroundConfig {
  readonly mediaId?: CustomMediaId | undefined;
  readonly imageUrl?: string | undefined;
  readonly opacity: number;
  readonly blurPx: number;
  readonly dimOpacity: number;
  readonly fit: ThreadBackgroundFit;
  readonly position: ThreadBackgroundPosition;
  readonly matchTheme?: boolean | undefined;
}

export interface ProjectAestheticPreset {
  readonly accentColor?: string | undefined;
  readonly background?: ThreadBackgroundConfig | undefined;
  readonly notificationSoundMediaId?: CustomMediaId | undefined;
  readonly spotifyPlaylistUri?: string | undefined;
}

export const DEFAULT_THREAD_BACKGROUND: ThreadBackgroundConfig = {
  opacity: 0.4,
  blurPx: 4,
  dimOpacity: 0.45,
  fit: "cover",
  position: "center",
  matchTheme: true,
};

export const PROJECT_ACCENT_SWATCHES = [
  { id: "crimson", hex: "#ef4444" },
  { id: "amber", hex: "#f59e0b" },
  { id: "lime", hex: "#84cc16" },
  { id: "emerald", hex: "#10b981" },
  { id: "cyan", hex: "#06b6d4" },
  { id: "blue", hex: "#3b82f6" },
  { id: "violet", hex: "#8b5cf6" },
  { id: "rose", hex: "#ec4899" },
] as const;

export interface EffectiveThreadAesthetics {
  readonly background: ThreadBackgroundConfig | null;
  readonly backgroundSource: "thread" | "project" | "global" | null;
  readonly accentColor: string | null;
  readonly projectPreset: ProjectAestheticPreset | null;
}

interface PersistedThreadAestheticsState {
  globalBackground: ThreadBackgroundConfig | null;
  projectAesthetics: Record<string, ProjectAestheticPreset>;
  threadBackgrounds: Record<string, ThreadBackgroundConfig>;
}

interface ThreadAestheticsStoreState extends PersistedThreadAestheticsState {
  setGlobalBackground: (background: ThreadBackgroundConfig | null) => void;
  setProjectAesthetic: (projectKey: string, preset: ProjectAestheticPreset | null) => void;
  patchProjectAesthetic: (projectKey: string, patch: Partial<ProjectAestheticPreset>) => void;
  setThreadBackground: (threadKey: string, background: ThreadBackgroundConfig | null) => void;
  clearMediaReferences: (mediaId: CustomMediaId) => void;
}

export function scopedProjectAestheticKey(
  environmentId: EnvironmentId,
  projectId: ProjectId,
): string {
  return `${environmentId}:${projectId}`;
}

function hasBackgroundImage(config: ThreadBackgroundConfig | null | undefined): boolean {
  if (!config) return false;
  return Boolean(config.mediaId || (config.imageUrl && config.imageUrl.trim().length > 0));
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function normalizeThreadBackground(
  raw: Partial<ThreadBackgroundConfig> | null | undefined,
): ThreadBackgroundConfig | null {
  if (!raw) return null;
  const mediaId =
    typeof raw.mediaId === "string" && raw.mediaId.trim().length > 0
      ? CustomMediaId.make(raw.mediaId.trim())
      : undefined;
  const imageUrl =
    typeof raw.imageUrl === "string" && raw.imageUrl.trim().length > 0
      ? raw.imageUrl.trim()
      : undefined;
  if (!mediaId && !imageUrl) return null;
  const fit: ThreadBackgroundFit = raw.fit === "contain" ? "contain" : "cover";
  const position: ThreadBackgroundPosition =
    raw.position === "top" || raw.position === "bottom" ? raw.position : "center";
  return {
    ...(mediaId ? { mediaId } : {}),
    ...(imageUrl ? { imageUrl } : {}),
    opacity: clamp(raw.opacity ?? DEFAULT_THREAD_BACKGROUND.opacity, 0.05, 1),
    blurPx: clamp(raw.blurPx ?? DEFAULT_THREAD_BACKGROUND.blurPx, 0, 24),
    dimOpacity: clamp(raw.dimOpacity ?? DEFAULT_THREAD_BACKGROUND.dimOpacity, 0, 0.9),
    fit,
    position,
    matchTheme: raw.matchTheme !== false,
  };
}

function normalizeAccentColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : undefined;
}

function normalizeProjectPreset(
  raw: ProjectAestheticPreset | null | undefined,
): ProjectAestheticPreset | null {
  if (!raw) return null;
  const accentColor = normalizeAccentColor(raw.accentColor);
  const background = normalizeThreadBackground(raw.background) ?? undefined;
  const notificationSoundMediaId =
    typeof raw.notificationSoundMediaId === "string" &&
    raw.notificationSoundMediaId.trim().length > 0
      ? CustomMediaId.make(raw.notificationSoundMediaId.trim())
      : undefined;
  const spotifyPlaylistUri =
    typeof raw.spotifyPlaylistUri === "string" && raw.spotifyPlaylistUri.trim().length > 0
      ? raw.spotifyPlaylistUri.trim()
      : undefined;
  if (!accentColor && !background && !notificationSoundMediaId && !spotifyPlaylistUri) {
    return null;
  }
  return {
    ...(accentColor ? { accentColor } : {}),
    ...(background ? { background } : {}),
    ...(notificationSoundMediaId ? { notificationSoundMediaId } : {}),
    ...(spotifyPlaylistUri ? { spotifyPlaylistUri } : {}),
  };
}

export function resolveEffectiveThreadAesthetics(input: {
  readonly state: PersistedThreadAestheticsState;
  readonly threadKey: string | null;
  readonly projectKey: string | null;
}): EffectiveThreadAesthetics {
  const { state, threadKey, projectKey } = input;
  const threadBg = threadKey ? (state.threadBackgrounds[threadKey] ?? null) : null;
  const projectPreset = projectKey ? (state.projectAesthetics[projectKey] ?? null) : null;
  const projectBg = projectPreset?.background ?? null;
  const globalBg = state.globalBackground;

  if (hasBackgroundImage(threadBg)) {
    return {
      background: threadBg,
      backgroundSource: "thread",
      accentColor: projectPreset?.accentColor ?? null,
      projectPreset,
    };
  }
  if (hasBackgroundImage(projectBg)) {
    return {
      background: projectBg,
      backgroundSource: "project",
      accentColor: projectPreset?.accentColor ?? null,
      projectPreset,
    };
  }
  if (hasBackgroundImage(globalBg)) {
    return {
      background: globalBg,
      backgroundSource: "global",
      accentColor: projectPreset?.accentColor ?? null,
      projectPreset,
    };
  }
  return {
    background: null,
    backgroundSource: null,
    accentColor: projectPreset?.accentColor ?? null,
    projectPreset,
  };
}

export const useThreadAestheticsStore = create<ThreadAestheticsStoreState>()(
  persist(
    (set) => ({
      globalBackground: null,
      projectAesthetics: {},
      threadBackgrounds: {},

      setGlobalBackground: (background) => {
        set({ globalBackground: normalizeThreadBackground(background) });
      },

      setProjectAesthetic: (projectKey, preset) => {
        set((state) => {
          const normalized = normalizeProjectPreset(preset);
          const next = { ...state.projectAesthetics };
          if (normalized === null) {
            delete next[projectKey];
          } else {
            next[projectKey] = normalized;
          }
          return { projectAesthetics: next };
        });
      },

      patchProjectAesthetic: (projectKey, patch) => {
        set((state) => {
          const current = state.projectAesthetics[projectKey] ?? {};
          const merged: ProjectAestheticPreset = { ...current, ...patch };
          const normalized = normalizeProjectPreset(merged);
          const next = { ...state.projectAesthetics };
          if (normalized === null) {
            delete next[projectKey];
          } else {
            next[projectKey] = normalized;
          }
          return { projectAesthetics: next };
        });
      },

      setThreadBackground: (threadKey, background) => {
        set((state) => {
          const normalized = normalizeThreadBackground(background);
          const next = { ...state.threadBackgrounds };
          if (normalized === null) {
            delete next[threadKey];
          } else {
            next[threadKey] = normalized;
          }
          return { threadBackgrounds: next };
        });
      },

      clearMediaReferences: (mediaId) => {
        set((state) => {
          const globalBackground =
            state.globalBackground?.mediaId === mediaId ? null : state.globalBackground;
          const nextThreads: Record<string, ThreadBackgroundConfig> = {};
          for (const [key, bg] of Object.entries(state.threadBackgrounds)) {
            if (bg.mediaId !== mediaId) nextThreads[key] = bg;
          }
          const nextProjects: Record<string, ProjectAestheticPreset> = {};
          for (const [key, preset] of Object.entries(state.projectAesthetics)) {
            const updated = normalizeProjectPreset({
              ...preset,
              ...(preset.background?.mediaId === mediaId ? { background: undefined } : {}),
              ...(preset.notificationSoundMediaId === mediaId
                ? { notificationSoundMediaId: undefined }
                : {}),
            });
            if (updated !== null) nextProjects[key] = updated;
          }
          return {
            globalBackground,
            threadBackgrounds: nextThreads,
            projectAesthetics: nextProjects,
          };
        });
      },
    }),
    {
      name: THREAD_AESTHETICS_STORAGE_KEY,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state): PersistedThreadAestheticsState => ({
        globalBackground: state.globalBackground,
        projectAesthetics: state.projectAesthetics,
        threadBackgrounds: state.threadBackgrounds,
      }),
    },
  ),
);
