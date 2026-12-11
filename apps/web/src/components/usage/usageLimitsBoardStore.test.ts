import { ProviderDriverKind } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  selectDefaultBoardItemKeys,
  selectDefaultPinnedItemKeys,
  type CustomLimitItem,
} from "./usageLimitsBoard.logic";
import {
  resolveEffectiveBoardSlots,
  resolveEffectivePinnedKeys,
  useUsageLimitsBoardStore,
} from "./usageLimitsBoardStore";

function mockItem(key: string, providerLabel: string): CustomLimitItem {
  return {
    kind: "http",
    key,
    driver: null,
    providerLabel,
    title: key,
    accountLabel: "main",
    color: "var(--foreground)",
    httpWindow: {
      id: key,
      kind: "session",
      label: key,
      usedPercent: 25,
    },
  };
}

function mockPoolItem(
  key: string,
  driver: "claudeAgent" | "codex",
  providerLabel: string,
  kind: "session" | "weekly",
): CustomLimitItem {
  return {
    kind: "pool",
    key,
    driver: ProviderDriverKind.make(driver),
    providerLabel,
    title: kind === "session" ? "Session" : "Weekly",
    color: "var(--foreground)",
    poolWindow: {
      id: key,
      kind,
      label: kind === "session" ? "Session" : "Weekly",
      remainingPercent: 80,
      usedPercent: 20,
      pace: null,
      paceRemainingPercent: null,
      members: [],
      columns: [],
      resets: [],
    },
  };
}

describe("usageLimitsBoard", () => {
  beforeEach(() => {
    useUsageLimitsBoardStore.setState({
      viewMode: "board",
      slots: [],
      hasCustomized: false,
      pinnedItemKeys: [],
      hasCustomizedPins: false,
    });
  });

  it("prioritizes Claude and OpenAI (Codex) slots and default sidebar pins", () => {
    const catalog: ReadonlyArray<CustomLimitItem> = [
      mockItem("antigravity:gemini-5h", "Antigravity"),
      mockItem("antigravity:gemini-7d", "Antigravity"),
      mockPoolItem("claude:5h", "claudeAgent", "Claude", "session"),
      mockPoolItem("claude:7d", "claudeAgent", "Claude", "weekly"),
      mockPoolItem("codex:5h", "codex", "Codex", "session"),
      mockPoolItem("codex:7d", "codex", "Codex", "weekly"),
    ];
    expect(selectDefaultBoardItemKeys(catalog, 6)).toEqual([
      "claude:5h",
      "claude:7d",
      "codex:5h",
      "codex:7d",
      "antigravity:gemini-5h",
      "antigravity:gemini-7d",
    ]);
    const defaultPins = selectDefaultPinnedItemKeys(catalog);
    expect(defaultPins).toEqual(["claude:5h", "claude:7d", "codex:5h", "codex:7d"]);
    expect(resolveEffectivePinnedKeys([], false, defaultPins)).toEqual(defaultPins);
  });

  it("swaps, reorders, adds, removes, pins, and resets slots", () => {
    const defaults = ["claude:5h", "codex:5h", "antigravity:gemini"];
    const store = useUsageLimitsBoardStore.getState();

    expect(
      resolveEffectiveBoardSlots(store.slots, store.hasCustomized, defaults).map((s) => s.itemKey),
    ).toEqual(defaults);

    store.swapSlot("default-1", "claude:7d", defaults);
    expect(useUsageLimitsBoardStore.getState().slots.map((s) => s.itemKey)).toEqual([
      "claude:5h",
      "claude:7d",
      "antigravity:gemini",
    ]);

    useUsageLimitsBoardStore.getState().moveSlot("default-2", "default-0", defaults);
    expect(useUsageLimitsBoardStore.getState().slots.map((s) => s.itemKey)).toEqual([
      "antigravity:gemini",
      "claude:5h",
      "claude:7d",
    ]);

    useUsageLimitsBoardStore.getState().addSlot("codex:7d", defaults);
    expect(useUsageLimitsBoardStore.getState().slots.map((s) => s.itemKey)).toEqual([
      "antigravity:gemini",
      "claude:5h",
      "claude:7d",
      "codex:7d",
    ]);

    useUsageLimitsBoardStore.getState().removeSlot("default-1", defaults);
    expect(useUsageLimitsBoardStore.getState().slots.map((s) => s.itemKey)).toEqual([
      "antigravity:gemini",
      "claude:5h",
      "codex:7d",
    ]);

    useUsageLimitsBoardStore.getState().togglePin("antigravity:gemini");
    expect(useUsageLimitsBoardStore.getState().pinnedItemKeys).toEqual(["antigravity:gemini"]);
    useUsageLimitsBoardStore.getState().togglePin("antigravity:gemini");
    expect(useUsageLimitsBoardStore.getState().pinnedItemKeys).toEqual([]);

    useUsageLimitsBoardStore.getState().resetBoard();
    expect(useUsageLimitsBoardStore.getState().hasCustomized).toBe(false);
    expect(useUsageLimitsBoardStore.getState().slots).toEqual([]);
  });
});
