import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

export interface SavedSpotifyPlaylist {
  readonly id: string;
  readonly name: string;
  readonly uri: string;
}

interface PersistedMusicPreferences {
  readonly hiddenProjectIds: ReadonlyArray<string>;
  readonly savedPlaylists: ReadonlyArray<SavedSpotifyPlaylist>;
  readonly autoDuckSpotifyOnNotification: boolean;
  readonly showSidebarMiniPlayer: boolean;
}

interface MusicPreferencesStore extends PersistedMusicPreferences {
  toggleHideProjectStat: (projectId: string) => void;
  addSavedPlaylist: (name: string, uri: string) => void;
  removeSavedPlaylist: (id: string) => void;
  setAutoDuckSpotifyOnNotification: (enabled: boolean) => void;
  setShowSidebarMiniPlayer: (visible: boolean) => void;
}

const STORAGE_KEY = "t3code:music-preferences:v1";

let nextPlaylistCounter = 0;

function allocPlaylistId(): string {
  nextPlaylistCounter += 1;
  return `playlist-${Date.now().toString(36)}-${nextPlaylistCounter}`;
}

export const useMusicPreferencesStore = create<MusicPreferencesStore>()(
  persist(
    (set) => ({
      hiddenProjectIds: [],
      savedPlaylists: [],
      autoDuckSpotifyOnNotification: true,
      showSidebarMiniPlayer: true,

      toggleHideProjectStat: (projectId) =>
        set((state) => ({
          hiddenProjectIds: state.hiddenProjectIds.includes(projectId)
            ? state.hiddenProjectIds.filter((id) => id !== projectId)
            : [...state.hiddenProjectIds, projectId],
        })),

      addSavedPlaylist: (name, uri) =>
        set((state) => {
          const cleanName = name.trim();
          const cleanUri = uri.trim();
          if (!cleanName || !cleanUri) return state;
          return {
            savedPlaylists: [
              ...state.savedPlaylists,
              { id: allocPlaylistId(), name: cleanName, uri: cleanUri },
            ],
          };
        }),

      removeSavedPlaylist: (id) =>
        set((state) => ({
          savedPlaylists: state.savedPlaylists.filter((playlist) => playlist.id !== id),
        })),

      setAutoDuckSpotifyOnNotification: (autoDuckSpotifyOnNotification) =>
        set({ autoDuckSpotifyOnNotification }),

      setShowSidebarMiniPlayer: (showSidebarMiniPlayer) => set({ showSidebarMiniPlayer }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state): PersistedMusicPreferences => ({
        hiddenProjectIds: state.hiddenProjectIds,
        savedPlaylists: state.savedPlaylists,
        autoDuckSpotifyOnNotification: state.autoDuckSpotifyOnNotification,
        showSidebarMiniPlayer: state.showSidebarMiniPlayer,
      }),
    },
  ),
);
