import {
  EnvironmentId,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import {
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  collectProviderUsageLimits,
  displayLimitWindows,
  hubRoutes,
  instanceHubs,
  sortUsageWindows,
  type LimitPoolWindow,
} from "@t3tools/shared/usageLimits";
import { limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { providerClients } from "../settings/providerDriverMeta";
import {
  httpLimitItemKey,
  poolLimitItemKey,
  PRIORITY_LIMIT_DRIVERS,
} from "../usage/usageLimitsBoard.logic";

export type ThreadDetailsLimits =
  | { readonly kind: "instance"; readonly limits: ServerProviderUsageLimits }
  | { readonly kind: "pool"; readonly windows: readonly LimitPoolWindow[] };

// collectLimitAccounts keys its input by environment; the card reads one, so any id serves.
const CARD_ENVIRONMENT = EnvironmentId.make("thread-details");

export function resolveThreadDetailsLimits(
  providerInstanceId: ProviderInstanceId | null,
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
): ThreadDetailsLimits | null {
  const provider = providers.find((entry) => entry.instanceId === providerInstanceId);
  if (!provider) return null;
  const report = collectProviderUsageLimits(provider.instanceId, providers, sources, now, model);
  // Only this instance's data: the report keeps one instance per login, and any other entry may be
  // a different login or workspace, so fall back to the instance's own snapshot.
  const fallbackOwn = provider.usageLimits;
  const fallbackWindows = fallbackOwn
    ? sortUsageWindows(provider.driver, fallbackOwn.windows)
    : undefined;
  const own =
    report?.accounts.find((entry) => entry.instanceId === provider.instanceId)?.limits ??
    (fallbackOwn && fallbackWindows !== fallbackOwn.windows
      ? { ...fallbackOwn, windows: fallbackWindows! }
      : fallbackOwn);
  if (!own) return null;
  const hubs = instanceHubs(provider, sources);
  if (limitsNotice(own) === null || hubs.length === 0) return { kind: "instance", limits: own };
  // An instance sent to a hub reads no limits of its own; its hub pools the accounts it spends.
  return hubPool(provider.driver, model, providers, hubs, now) ?? { kind: "instance", limits: own };
}

export function resolveThreadHttpQuotas(
  providerInstanceId: ProviderInstanceId | null,
  sources: UsageLimitSourceSnapshots,
) {
  if (providerInstanceId === null) return [];
  return sources.flatMap((source) =>
    source.kind === "http"
      ? (source.quotaAccounts ?? []).flatMap((account) =>
          account.providerInstanceId === providerInstanceId
            ? account.windows.map((window) => ({
                key: JSON.stringify([source.id, account.id, window.id]),
                accountLabel: account.label,
                window,
              }))
            : [],
        )
      : [],
  );
}

export type PinnedThreadLimit =
  | {
      readonly kind: "pool";
      readonly key: string;
      readonly driver: ServerProvider["driver"];
      readonly providerLabel: string;
      readonly window: LimitPoolWindow;
    }
  | {
      readonly kind: "http";
      readonly key: string;
      readonly providerLabel: string;
      readonly accountLabel: string;
      readonly window: ServerProviderUsageLimits["windows"][number];
    };

export function resolvePinnedThreadLimits(
  pinnedItemKeys: ReadonlyArray<string>,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
  options?: { readonly includeDefaultPriority?: boolean },
): ReadonlyArray<PinnedThreadLimit> {
  const useDefaultPriority = options?.includeDefaultPriority === true;
  if (!useDefaultPriority && pinnedItemKeys.length === 0) return [];
  const presentations = new Map([
    [
      CARD_ENVIRONMENT,
      {
        entry: { target: { label: "" } },
        serverConfig: { providers: [...providers], usageLimitSources: sources },
      },
    ],
  ]);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const httpSources = collectHttpQuotaSources(presentations);
  const byKey = new Map<string, PinnedThreadLimit>();

  for (const pool of pools) {
    const providerLabel = providerClients.get(pool.driver)?.label ?? String(pool.driver);
    for (const window of displayLimitWindows(pool)) {
      const key = poolLimitItemKey(pool.driver, window);
      byKey.set(key, { kind: "pool", key, driver: pool.driver, providerLabel, window });
    }
  }
  for (const source of httpSources) {
    for (const account of source.quotaAccounts ?? []) {
      for (const window of account.windows) {
        const key = httpLimitItemKey(source.key, account.id, window.id);
        byKey.set(key, {
          kind: "http",
          key,
          providerLabel: source.label,
          accountLabel: account.label,
          window,
        });
      }
    }
  }

  const effectiveKeys = useDefaultPriority
    ? PRIORITY_LIMIT_DRIVERS.flatMap((driver) => {
        const pool = pools.find((entry) => entry.driver === driver);
        if (!pool) return [];
        const windows = displayLimitWindows(pool);
        const preferred = [
          ...windows.filter((window) => window.kind === "session" || window.kind === "weekly"),
          ...windows.filter((window) => window.kind !== "session" && window.kind !== "weekly"),
        ];
        return preferred.slice(0, 2).map((window) => poolLimitItemKey(pool.driver, window));
      })
    : pinnedItemKeys;

  return effectiveKeys.flatMap((key) => {
    const match = byKey.get(key);
    return match ? [match] : [];
  });
}

export function nextPoolReset(window: LimitPoolWindow, now: number) {
  const pooled = window.members.length > 1;
  return (
    window.resets.find((reset) => reset.at > now && (!pooled || reset.restoresPercent > 0)) ?? null
  );
}

function hubPool(
  driver: ServerProvider["driver"],
  model: string | null,
  providers: readonly ServerProvider[],
  sources: UsageLimitSourceSnapshots,
  now: number,
): ThreadDetailsLimits | null {
  const routes = hubRoutes(sources, driver, model);
  const routed = sources.map((source) => ({
    ...source,
    accounts: source.accounts.filter(routes),
  }));
  const readable = routed
    .flatMap((source) => source.accounts)
    .filter((account) => limitsNotice(account.usageLimits) === null);
  if (readable.length === 0) return null;
  // A signed-in login joins the pool only as a fresher reading of an account the hub routes to.
  const signedIn = providers.filter((provider) =>
    readable.some(
      (account) =>
        account.driver === provider.driver &&
        account.workspaceId === provider.auth.workspaceId &&
        account.email !== undefined &&
        account.email.toLowerCase() === provider.auth.email?.toLowerCase(),
    ),
  );
  const presentations = new Map([
    [
      CARD_ENVIRONMENT,
      {
        entry: { target: { label: "" } },
        serverConfig: { providers: signedIn, usageLimitSources: routed },
      },
    ],
  ]);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  return pools.length > 0 ? { kind: "pool", windows: pools.flatMap(displayLimitWindows) } : null;
}

export function poolSources(window: LimitPoolWindow) {
  const hubs = window.members.flatMap(({ account }) =>
    account.environments.length === 0 && account.sourceLabel ? [account.sourceLabel] : [],
  );
  const signedIn = window.members.some(({ account }) => account.environments.length > 0);
  return { hubs: [...new Set(hubs)], signedIn };
}
