import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId, type ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

export const MAX_WORKSPACE_PANES = 6;
const MIN_PANE_WIDTH_WEIGHT = 0.25;
const WORKSPACE_PANES_STORAGE_KEY = "t3code:workspace-panes:v1";

export interface WorkspacePane {
  readonly paneId: string;
  readonly threadRef: ScopedThreadRef;
  readonly widthWeight: number;
}

export interface SavedWorkspaceLayoutPane {
  readonly threadRef: ScopedThreadRef;
  readonly widthWeight: number;
}

export interface SavedWorkspaceLayout {
  readonly id: string;
  readonly name: string;
  readonly panes: ReadonlyArray<SavedWorkspaceLayoutPane>;
  readonly createdAt: string;
}

interface PersistedWorkspacePanesState {
  panes: WorkspacePane[];
  activePaneId: string | null;
  focusedPaneId: string | null;
  savedLayouts: SavedWorkspaceLayout[];
}

export interface OpenInNewPaneResult {
  readonly opened: boolean;
  readonly reason?: "max-panes" | "already-open";
  readonly threadRef: ScopedThreadRef;
  readonly paneId: string | null;
}

interface WorkspacePanesStoreState extends PersistedWorkspacePanesState {
  openInNewPane: (
    threadRef: ScopedThreadRef,
    currentRouteRef?: ScopedThreadRef | null,
  ) => OpenInNewPaneResult;
  activatePane: (paneId: string) => ScopedThreadRef | null;
  activatePaneByIndex: (index: number) => ScopedThreadRef | null;
  syncRouteThread: (threadRef: ScopedThreadRef) => void;
  closePane: (paneId: string) => {
    readonly nextActiveRef: ScopedThreadRef | null;
    readonly exitedMultiPane: boolean;
  };
  closeOtherPanes: (keepPaneId: string) => ScopedThreadRef | null;
  exitMultiPane: () => ScopedThreadRef | null;
  toggleFocusPane: (paneId?: string) => void;
  resizeAdjacentPanes: (
    leftPaneId: string,
    rightPaneId: string,
    leftWeight: number,
    rightWeight: number,
  ) => void;
  resetPaneWidths: () => void;
  reorderPanes: (sourcePaneId: string, targetPaneId: string) => void;
  movePaneByDelta: (paneId: string, delta: -1 | 1) => void;
  saveCurrentLayout: (
    name: string,
    fallbackRouteRef?: ScopedThreadRef | null,
  ) => SavedWorkspaceLayout | null;
  applySavedLayout: (layoutId: string) => ScopedThreadRef | null;
  deleteSavedLayout: (layoutId: string) => void;
  renameSavedLayout: (layoutId: string, name: string) => void;
}

let nextLocalIdCounter = 0;

function createLocalId(prefix: string): string {
  nextLocalIdCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${nextLocalIdCounter.toString(36)}`;
}

function sameThreadRef(a: ScopedThreadRef, b: ScopedThreadRef): boolean {
  return a.environmentId === b.environmentId && a.threadId === b.threadId;
}

function sanitizeWeight(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 1;
  return Math.max(MIN_PANE_WIDTH_WEIGHT, Math.min(8, value));
}

function sanitizeThreadRef(value: unknown): ScopedThreadRef | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.environmentId !== "string" || typeof candidate.threadId !== "string") {
    return null;
  }
  const envId = candidate.environmentId.trim();
  const threadId = candidate.threadId.trim();
  if (!envId || !threadId) return null;
  return scopeThreadRef(EnvironmentId.make(envId), ThreadId.make(threadId));
}

function sanitizePersistedState(raw: unknown): PersistedWorkspacePanesState {
  if (!raw || typeof raw !== "object") {
    return { panes: [], activePaneId: null, focusedPaneId: null, savedLayouts: [] };
  }
  const record = raw as Record<string, unknown>;
  const seenKeys = new Set<string>();
  const panes: WorkspacePane[] = [];
  if (Array.isArray(record.panes)) {
    for (const item of record.panes) {
      if (panes.length >= MAX_WORKSPACE_PANES) break;
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const threadRef = sanitizeThreadRef(entry.threadRef);
      if (!threadRef) continue;
      const key = scopedThreadKey(threadRef);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const paneId =
        typeof entry.paneId === "string" && entry.paneId.trim().length > 0
          ? entry.paneId.trim()
          : createLocalId("pane");
      panes.push({
        paneId,
        threadRef,
        widthWeight: sanitizeWeight(entry.widthWeight),
      });
    }
  }
  const normalizedPanes = panes.length >= 2 ? panes : [];
  const paneIdSet = new Set(normalizedPanes.map((pane) => pane.paneId));
  const activePaneId =
    typeof record.activePaneId === "string" && paneIdSet.has(record.activePaneId)
      ? record.activePaneId
      : (normalizedPanes[0]?.paneId ?? null);
  const focusedPaneId =
    typeof record.focusedPaneId === "string" && paneIdSet.has(record.focusedPaneId)
      ? record.focusedPaneId
      : null;

  const savedLayouts: SavedWorkspaceLayout[] = [];
  if (Array.isArray(record.savedLayouts)) {
    for (const item of record.savedLayouts) {
      if (!item || typeof item !== "object") continue;
      const entry = item as Record<string, unknown>;
      const name = typeof entry.name === "string" ? entry.name.trim() : "";
      if (!name || !Array.isArray(entry.panes)) continue;
      const layoutPanes: SavedWorkspaceLayoutPane[] = [];
      const layoutSeen = new Set<string>();
      for (const rawPane of entry.panes) {
        if (layoutPanes.length >= MAX_WORKSPACE_PANES) break;
        if (!rawPane || typeof rawPane !== "object") continue;
        const paneObj = rawPane as Record<string, unknown>;
        const threadRef = sanitizeThreadRef(paneObj.threadRef);
        if (!threadRef) continue;
        const key = scopedThreadKey(threadRef);
        if (layoutSeen.has(key)) continue;
        layoutSeen.add(key);
        layoutPanes.push({
          threadRef,
          widthWeight: sanitizeWeight(paneObj.widthWeight),
        });
      }
      if (layoutPanes.length === 0) continue;
      savedLayouts.push({
        id:
          typeof entry.id === "string" && entry.id.trim().length > 0
            ? entry.id.trim()
            : createLocalId("layout"),
        name,
        panes: layoutPanes,
        createdAt: typeof entry.createdAt === "string" ? entry.createdAt : new Date().toISOString(),
      });
    }
  }

  return {
    panes: normalizedPanes,
    activePaneId,
    focusedPaneId,
    savedLayouts,
  };
}

export const useWorkspacePanesStore = create<WorkspacePanesStoreState>()(
  persist(
    (set, get) => ({
      panes: [],
      activePaneId: null,
      focusedPaneId: null,
      savedLayouts: [],

      openInNewPane: (threadRef, currentRouteRef = null) => {
        const state = get();
        const existing = state.panes.find((pane) => sameThreadRef(pane.threadRef, threadRef));
        if (existing) {
          set({
            activePaneId: existing.paneId,
            focusedPaneId: state.focusedPaneId !== null ? existing.paneId : null,
          });
          return {
            opened: false,
            reason: "already-open",
            threadRef: existing.threadRef,
            paneId: existing.paneId,
          };
        }

        const basePanes: WorkspacePane[] =
          state.panes.length >= 2
            ? [...state.panes]
            : currentRouteRef && !sameThreadRef(currentRouteRef, threadRef)
              ? [
                  {
                    paneId: createLocalId("pane"),
                    threadRef: currentRouteRef,
                    widthWeight: 1,
                  },
                ]
              : [];

        if (basePanes.length === 0) {
          return {
            opened: false,
            reason: "already-open",
            threadRef,
            paneId: null,
          };
        }

        if (basePanes.length >= MAX_WORKSPACE_PANES) {
          return {
            opened: false,
            reason: "max-panes",
            threadRef,
            paneId: null,
          };
        }

        const newPane: WorkspacePane = {
          paneId: createLocalId("pane"),
          threadRef,
          widthWeight: 1,
        };
        set({
          panes: [...basePanes, newPane],
          activePaneId: newPane.paneId,
          focusedPaneId: null,
        });
        return {
          opened: true,
          threadRef,
          paneId: newPane.paneId,
        };
      },

      activatePane: (paneId) => {
        const state = get();
        const target = state.panes.find((pane) => pane.paneId === paneId);
        if (!target) return null;
        if (
          state.activePaneId === paneId &&
          (state.focusedPaneId === null || state.focusedPaneId === paneId)
        ) {
          return target.threadRef;
        }
        set({
          activePaneId: paneId,
          focusedPaneId: state.focusedPaneId !== null ? paneId : null,
        });
        return target.threadRef;
      },

      activatePaneByIndex: (index) => {
        const pane = get().panes[index];
        if (!pane) return null;
        return get().activatePane(pane.paneId);
      },

      syncRouteThread: (threadRef) => {
        const state = get();
        if (state.panes.length < 2) return;
        const existing = state.panes.find((pane) => sameThreadRef(pane.threadRef, threadRef));
        if (existing) {
          if (state.activePaneId !== existing.paneId) {
            set({
              activePaneId: existing.paneId,
              focusedPaneId: state.focusedPaneId !== null ? existing.paneId : null,
            });
          }
          return;
        }
        const activeIndex = state.panes.findIndex((pane) => pane.paneId === state.activePaneId);
        const replaceIndex = activeIndex >= 0 ? activeIndex : 0;
        const targetPane = state.panes[replaceIndex];
        if (!targetPane) return;
        const nextPanes = state.panes.map((pane, idx) =>
          idx === replaceIndex ? { ...pane, threadRef } : pane,
        );
        set({
          panes: nextPanes,
          activePaneId: targetPane.paneId,
        });
      },

      closePane: (paneId) => {
        const state = get();
        const index = state.panes.findIndex((pane) => pane.paneId === paneId);
        if (index === -1) {
          return { nextActiveRef: null, exitedMultiPane: false };
        }
        const remaining = state.panes.filter((pane) => pane.paneId !== paneId);
        if (remaining.length <= 1) {
          set({ panes: [], activePaneId: null, focusedPaneId: null });
          return {
            nextActiveRef: remaining[0]?.threadRef ?? null,
            exitedMultiPane: true,
          };
        }
        const wasActive = state.activePaneId === paneId;
        const nextActive = wasActive
          ? (remaining[Math.max(0, index - 1)] ?? remaining[0] ?? null)
          : (remaining.find((pane) => pane.paneId === state.activePaneId) ?? remaining[0] ?? null);
        set({
          panes: remaining,
          activePaneId: nextActive?.paneId ?? null,
          focusedPaneId: state.focusedPaneId === paneId ? null : state.focusedPaneId,
        });
        return {
          nextActiveRef: nextActive?.threadRef ?? null,
          exitedMultiPane: false,
        };
      },

      closeOtherPanes: (keepPaneId) => {
        const kept = get().panes.find((pane) => pane.paneId === keepPaneId) ?? null;
        set({ panes: [], activePaneId: null, focusedPaneId: null });
        return kept?.threadRef ?? null;
      },

      exitMultiPane: () => {
        const state = get();
        const active =
          state.panes.find((pane) => pane.paneId === state.activePaneId) ?? state.panes[0] ?? null;
        set({ panes: [], activePaneId: null, focusedPaneId: null });
        return active?.threadRef ?? null;
      },

      toggleFocusPane: (paneId) => {
        const state = get();
        if (state.panes.length < 2) return;
        const targetId = paneId ?? state.activePaneId ?? state.panes[0]?.paneId ?? null;
        if (!targetId) return;
        if (state.focusedPaneId === targetId) {
          set({ focusedPaneId: null });
          return;
        }
        set({ activePaneId: targetId, focusedPaneId: targetId });
      },

      resizeAdjacentPanes: (leftPaneId, rightPaneId, leftWeight, rightWeight) => {
        const clampedLeft = Math.max(MIN_PANE_WIDTH_WEIGHT, leftWeight);
        const clampedRight = Math.max(MIN_PANE_WIDTH_WEIGHT, rightWeight);
        set((state) => ({
          panes: state.panes.map((pane) => {
            if (pane.paneId === leftPaneId) return { ...pane, widthWeight: clampedLeft };
            if (pane.paneId === rightPaneId) return { ...pane, widthWeight: clampedRight };
            return pane;
          }),
        }));
      },

      resetPaneWidths: () => {
        set((state) => ({
          panes: state.panes.map((pane) => ({ ...pane, widthWeight: 1 })),
        }));
      },

      reorderPanes: (sourcePaneId, targetPaneId) => {
        if (sourcePaneId === targetPaneId) return;
        set((state) => {
          const fromIndex = state.panes.findIndex((pane) => pane.paneId === sourcePaneId);
          const toIndex = state.panes.findIndex((pane) => pane.paneId === targetPaneId);
          if (fromIndex === -1 || toIndex === -1) return state;
          const next = [...state.panes];
          const [moved] = next.splice(fromIndex, 1);
          if (!moved) return state;
          next.splice(toIndex, 0, moved);
          return { panes: next };
        });
      },

      movePaneByDelta: (paneId, delta) => {
        set((state) => {
          const index = state.panes.findIndex((pane) => pane.paneId === paneId);
          const targetIndex = index + delta;
          if (index === -1 || targetIndex < 0 || targetIndex >= state.panes.length) return state;
          const next = [...state.panes];
          const [moved] = next.splice(index, 1);
          if (!moved) return state;
          next.splice(targetIndex, 0, moved);
          return { panes: next };
        });
      },

      saveCurrentLayout: (name, fallbackRouteRef = null) => {
        const trimmed = name.trim();
        if (!trimmed) return null;
        const state = get();
        const layoutPanes: SavedWorkspaceLayoutPane[] =
          state.panes.length >= 2
            ? state.panes.map((pane) => ({
                threadRef: pane.threadRef,
                widthWeight: pane.widthWeight,
              }))
            : fallbackRouteRef
              ? [{ threadRef: fallbackRouteRef, widthWeight: 1 }]
              : [];
        if (layoutPanes.length === 0) return null;
        const layout: SavedWorkspaceLayout = {
          id: createLocalId("layout"),
          name: trimmed,
          panes: layoutPanes,
          createdAt: new Date().toISOString(),
        };
        set({
          savedLayouts: [layout, ...state.savedLayouts],
        });
        return layout;
      },

      applySavedLayout: (layoutId) => {
        const layout = get().savedLayouts.find((item) => item.id === layoutId);
        if (!layout || layout.panes.length === 0) return null;
        if (layout.panes.length === 1) {
          set({ panes: [], activePaneId: null, focusedPaneId: null });
          return layout.panes[0]?.threadRef ?? null;
        }
        const restoredPanes: WorkspacePane[] = layout.panes.map((pane) => ({
          paneId: createLocalId("pane"),
          threadRef: pane.threadRef,
          widthWeight: pane.widthWeight,
        }));
        set({
          panes: restoredPanes,
          activePaneId: restoredPanes[0]?.paneId ?? null,
          focusedPaneId: null,
        });
        return restoredPanes[0]?.threadRef ?? null;
      },

      deleteSavedLayout: (layoutId) => {
        set((state) => ({
          savedLayouts: state.savedLayouts.filter((item) => item.id !== layoutId),
        }));
      },

      renameSavedLayout: (layoutId, name) => {
        const trimmed = name.trim();
        if (!trimmed) return;
        set((state) => ({
          savedLayouts: state.savedLayouts.map((item) =>
            item.id === layoutId ? { ...item, name: trimmed } : item,
          ),
        }));
      },
    }),
    {
      name: WORKSPACE_PANES_STORAGE_KEY,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state): PersistedWorkspacePanesState => ({
        panes: state.panes,
        activePaneId: state.activePaneId,
        focusedPaneId: state.focusedPaneId,
        savedLayouts: state.savedLayouts,
      }),
      merge: (persisted, current) => ({
        ...current,
        ...sanitizePersistedState(persisted),
      }),
    },
  ),
);

export function isMultiPaneActive(state: {
  readonly panes: ReadonlyArray<WorkspacePane>;
}): boolean {
  return state.panes.length >= 2;
}

export function isThreadOpenInWorkspacePanes(threadKey: string): boolean {
  const { panes } = useWorkspacePanesStore.getState();
  if (panes.length < 2) return false;
  return panes.some((pane) => scopedThreadKey(pane.threadRef) === threadKey);
}
