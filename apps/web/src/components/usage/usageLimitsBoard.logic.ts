import type { ServerProvider, ServerProviderUsageWindow } from "@t3tools/contracts";
import {
  type collectHttpQuotaSources,
  displayLimitWindows,
  type LimitPool,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";

type HttpQuotaSource = ReturnType<typeof collectHttpQuotaSources>[number];
import { cursorUsageWindowDetails } from "@t3tools/shared/usageLimitsCopy";

import type { MessageResolver } from "../../i18n/messages";
import { providerClients } from "../settings/providerDriverMeta";
import { barColor } from "./UsageLimits";

export type CustomLimitItem =
  | {
      readonly kind: "pool";
      readonly key: string;
      readonly driver: ServerProvider["driver"];
      readonly providerLabel: string;
      readonly title: string;
      readonly description?: string | undefined;
      readonly color: string;
      readonly poolWindow: LimitPoolWindow;
    }
  | {
      readonly kind: "http";
      readonly key: string;
      readonly driver: null;
      readonly providerLabel: string;
      readonly title: string;
      readonly accountLabel: string;
      readonly color: string;
      readonly httpWindow: ServerProviderUsageWindow;
    };

export function poolLimitItemKey(
  driver: ServerProvider["driver"],
  window: Pick<LimitPoolWindow, "kind" | "id">,
): string {
  return `pool:${driver}:${window.kind}:${window.id}`;
}

export function httpLimitItemKey(sourceKey: string, accountId: string, windowId: string): string {
  return `http:${sourceKey}:${accountId}:${windowId}`;
}

export function collectCustomLimitCatalog(
  pools: ReadonlyArray<LimitPool>,
  quotaSources: ReadonlyArray<HttpQuotaSource>,
  resolve: MessageResolver,
): ReadonlyArray<CustomLimitItem> {
  const items: CustomLimitItem[] = [];

  for (const pool of pools) {
    const providerLabel = providerClients.get(pool.driver)?.label ?? String(pool.driver);
    const color = barColor(pool.driver);
    const windows = displayLimitWindows(pool);
    for (const window of windows) {
      const details =
        pool.driver === "cursor" ? cursorUsageWindowDetails(window.id, pool, resolve) : undefined;
      items.push({
        kind: "pool",
        key: poolLimitItemKey(pool.driver, window),
        driver: pool.driver,
        providerLabel,
        title: details?.label ?? window.label,
        description: details?.description,
        color,
        poolWindow: window,
      });
    }
  }

  for (const source of quotaSources) {
    for (const account of source.quotaAccounts ?? []) {
      for (const window of account.windows) {
        items.push({
          kind: "http",
          key: httpLimitItemKey(source.key, account.id, window.id),
          driver: null,
          providerLabel: source.label,
          title: window.label,
          accountLabel: account.label,
          color: "var(--foreground)",
          httpWindow: window,
        });
      }
    }
  }

  return items;
}

export const PRIORITY_LIMIT_DRIVERS = ["claudeAgent", "codex"] as const;

/**
 * Picks default slots prioritizing Claude and OpenAI (Codex) windows first,
 * then filling remaining slots across other connected providers.
 */
export function selectDefaultBoardItemKeys(
  catalog: ReadonlyArray<CustomLimitItem>,
  limit = 6,
): ReadonlyArray<string> {
  if (catalog.length === 0 || limit <= 0) return [];
  const chosen: string[] = [];
  const seenKeys = new Set<string>();

  const take = (item: CustomLimitItem) => {
    if (chosen.length >= limit || seenKeys.has(item.key)) return;
    seenKeys.add(item.key);
    chosen.push(item.key);
  };

  for (const driver of PRIORITY_LIMIT_DRIVERS) {
    for (const item of catalog) {
      if (item.driver === driver) take(item);
    }
  }

  const seenProviders = new Set<string>(
    catalog.filter((item) => seenKeys.has(item.key)).map((item) => item.providerLabel),
  );
  for (const item of catalog) {
    if (chosen.length >= limit) break;
    if (seenProviders.has(item.providerLabel)) continue;
    seenProviders.add(item.providerLabel);
    take(item);
  }

  for (const item of catalog) {
    if (chosen.length >= limit) break;
    take(item);
  }

  return chosen;
}

/**
 * Picks default sidebar-pinned keys for Claude and OpenAI (Codex),
 * preferring session and weekly windows (up to 2 per provider).
 */
export function selectDefaultPinnedItemKeys(
  catalog: ReadonlyArray<CustomLimitItem>,
): ReadonlyArray<string> {
  const chosen: string[] = [];
  for (const driver of PRIORITY_LIMIT_DRIVERS) {
    const driverItems = catalog.filter(
      (item): item is Extract<CustomLimitItem, { readonly kind: "pool" }> =>
        item.kind === "pool" && item.driver === driver,
    );
    const preferred = [
      ...driverItems.filter(
        (item) => item.poolWindow.kind === "session" || item.poolWindow.kind === "weekly",
      ),
      ...driverItems.filter(
        (item) => item.poolWindow.kind !== "session" && item.poolWindow.kind !== "weekly",
      ),
    ];
    for (const item of preferred.slice(0, 2)) {
      chosen.push(item.key);
    }
  }
  return chosen;
}
