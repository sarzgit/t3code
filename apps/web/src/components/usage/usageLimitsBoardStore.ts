import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../../lib/storage";

export type LimitsViewMode = "board" | "all";

export interface LimitsBoardSlot {
  readonly id: string;
  readonly itemKey: string;
}

interface PersistedUsageLimitsBoardState {
  readonly viewMode: LimitsViewMode;
  readonly slots: ReadonlyArray<LimitsBoardSlot>;
  readonly hasCustomized: boolean;
  readonly pinnedItemKeys: ReadonlyArray<string>;
  readonly hasCustomizedPins: boolean;
}

interface UsageLimitsBoardStore extends PersistedUsageLimitsBoardState {
  setViewMode: (mode: LimitsViewMode) => void;
  swapSlot: (slotId: string, nextItemKey: string, fallbackItemKeys: ReadonlyArray<string>) => void;
  addSlot: (itemKey: string, fallbackItemKeys: ReadonlyArray<string>) => void;
  removeSlot: (slotId: string, fallbackItemKeys: ReadonlyArray<string>) => void;
  moveSlot: (fromSlotId: string, toSlotId: string, fallbackItemKeys: ReadonlyArray<string>) => void;
  togglePin: (itemKey: string, fallbackPinnedItemKeys?: ReadonlyArray<string>) => void;
  resetBoard: () => void;
}

const STORAGE_KEY = "t3code:usage-limits-board:v1";

let nextSlotCounter = 0;

function allocSlotId(): string {
  nextSlotCounter += 1;
  return `slot-${Date.now().toString(36)}-${nextSlotCounter}`;
}

export function resolveEffectiveBoardSlots(
  slots: ReadonlyArray<LimitsBoardSlot>,
  hasCustomized: boolean,
  fallbackItemKeys: ReadonlyArray<string>,
): ReadonlyArray<LimitsBoardSlot> {
  if (hasCustomized) return slots;
  return fallbackItemKeys.map((itemKey, index) => ({
    id: `default-${index}`,
    itemKey,
  }));
}

export function resolveEffectivePinnedKeys(
  pinnedItemKeys: ReadonlyArray<string>,
  hasCustomizedPins: boolean,
  fallbackPinnedItemKeys: ReadonlyArray<string>,
): ReadonlyArray<string> {
  return hasCustomizedPins ? pinnedItemKeys : fallbackPinnedItemKeys;
}

function materializeSlots(
  state: PersistedUsageLimitsBoardState,
  fallbackItemKeys: ReadonlyArray<string>,
): LimitsBoardSlot[] {
  return [...resolveEffectiveBoardSlots(state.slots, state.hasCustomized, fallbackItemKeys)];
}

export const useUsageLimitsBoardStore = create<UsageLimitsBoardStore>()(
  persist(
    (set) => ({
      viewMode: "board",
      slots: [],
      hasCustomized: false,
      pinnedItemKeys: [],
      hasCustomizedPins: false,

      setViewMode: (viewMode) => set({ viewMode }),

      swapSlot: (slotId, nextItemKey, fallbackItemKeys) =>
        set((state) => {
          const current = materializeSlots(state, fallbackItemKeys);
          const next = current.map((slot) =>
            slot.id === slotId ? { ...slot, itemKey: nextItemKey } : slot,
          );
          return { slots: next, hasCustomized: true };
        }),

      addSlot: (itemKey, fallbackItemKeys) =>
        set((state) => {
          const current = materializeSlots(state, fallbackItemKeys);
          return {
            slots: [...current, { id: allocSlotId(), itemKey }],
            hasCustomized: true,
          };
        }),

      removeSlot: (slotId, fallbackItemKeys) =>
        set((state) => {
          const current = materializeSlots(state, fallbackItemKeys);
          return {
            slots: current.filter((slot) => slot.id !== slotId),
            hasCustomized: true,
          };
        }),

      moveSlot: (fromSlotId, toSlotId, fallbackItemKeys) =>
        set((state) => {
          if (fromSlotId === toSlotId) return state;
          const current = materializeSlots(state, fallbackItemKeys);
          const fromIndex = current.findIndex((slot) => slot.id === fromSlotId);
          const toIndex = current.findIndex((slot) => slot.id === toSlotId);
          if (fromIndex < 0 || toIndex < 0) return state;
          const [moved] = current.splice(fromIndex, 1);
          if (!moved) return state;
          current.splice(toIndex, 0, moved);
          return { slots: current, hasCustomized: true };
        }),

      togglePin: (itemKey, fallbackPinnedItemKeys = []) =>
        set((state) => {
          const current = resolveEffectivePinnedKeys(
            state.pinnedItemKeys,
            state.hasCustomizedPins,
            fallbackPinnedItemKeys,
          );
          const exists = current.includes(itemKey);
          return {
            pinnedItemKeys: exists
              ? current.filter((key) => key !== itemKey)
              : [...current, itemKey],
            hasCustomizedPins: true,
          };
        }),

      resetBoard: () =>
        set({
          slots: [],
          hasCustomized: false,
          pinnedItemKeys: [],
          hasCustomizedPins: false,
        }),
    }),
    {
      name: STORAGE_KEY,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state): PersistedUsageLimitsBoardState => ({
        viewMode: state.viewMode,
        slots: state.slots,
        hasCustomized: state.hasCustomized,
        pinnedItemKeys: state.pinnedItemKeys,
        hasCustomizedPins: state.hasCustomizedPins,
      }),
    },
  ),
);
