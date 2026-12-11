import type { EnvironmentId, MusicPlaybackState } from "@t3tools/contracts";
import { create } from "zustand";

import { fetchMusicPlaybackState, runMusicControl } from "./state/music";
import type { MusicControlInput } from "@t3tools/contracts";

interface MusicPlaybackStore {
  readonly playback: MusicPlaybackState | null;
  readonly busy: boolean;
  refresh: (environmentId: EnvironmentId) => Promise<MusicPlaybackState | null>;
  control: (
    environmentId: EnvironmentId,
    input: MusicControlInput,
  ) => Promise<MusicPlaybackState | null>;
}

export const useMusicPlaybackStore = create<MusicPlaybackStore>()((set) => ({
  playback: null,
  busy: false,

  refresh: async (environmentId) => {
    const next = await fetchMusicPlaybackState(environmentId);
    if (next) set({ playback: next });
    return next;
  },

  control: async (environmentId, input) => {
    set({ busy: true });
    try {
      const next = await runMusicControl(environmentId, input);
      if (next) set({ playback: next });
      return next;
    } finally {
      set({ busy: false });
    }
  },
}));
