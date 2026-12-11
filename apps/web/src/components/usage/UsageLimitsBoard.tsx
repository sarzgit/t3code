import {
  paceOf,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { T, Var, useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  GripVerticalIcon,
  PinIcon,
  PlusIcon,
  RotateCcwIcon,
  Settings2Icon,
  XIcon,
} from "lucide-react";
import { Fragment, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { Button } from "../ui/button";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { PaceIcon } from "./UsageLimits";
import { PoolBar } from "./UsageLimitsPooled";
import {
  selectDefaultBoardItemKeys,
  selectDefaultPinnedItemKeys,
  type CustomLimitItem,
} from "./usageLimitsBoard.logic";
import {
  resolveEffectiveBoardSlots,
  resolveEffectivePinnedKeys,
  useUsageLimitsBoardStore,
  type LimitsBoardSlot,
} from "./usageLimitsBoardStore";

function itemRemainingPercent(item: CustomLimitItem): number {
  return item.kind === "pool"
    ? item.poolWindow.remainingPercent
    : remainingPercent(item.httpWindow);
}

function groupCatalogByProvider(catalog: ReadonlyArray<CustomLimitItem>): ReadonlyArray<{
  readonly providerLabel: string;
  readonly items: ReadonlyArray<CustomLimitItem>;
}> {
  const groups = new Map<string, CustomLimitItem[]>();
  for (const item of catalog) {
    const existing = groups.get(item.providerLabel);
    if (existing) existing.push(item);
    else groups.set(item.providerLabel, [item]);
  }
  return [...groups.entries()].map(([providerLabel, items]) => ({ providerLabel, items }));
}

function LimitCatalogMenuItems({
  catalog,
  selectedKey,
  showUsed,
  onSelect,
}: {
  readonly catalog: ReadonlyArray<CustomLimitItem>;
  readonly selectedKey?: string;
  readonly showUsed: boolean;
  readonly onSelect: (itemKey: string) => void;
}) {
  const groups = groupCatalogByProvider(catalog);
  return (
    <>
      {groups.map((group, groupIndex) => (
        <Fragment key={group.providerLabel}>
          {groupIndex > 0 ? <MenuSeparator /> : null}
          <MenuGroup>
            <MenuGroupLabel>{group.providerLabel}</MenuGroupLabel>
            {group.items.map((item) => {
              const displayed = usageLimitDisplayPercent(itemRemainingPercent(item), showUsed);
              const isSelected = selectedKey === item.key;
              return (
                <MenuItem key={item.key} onClick={() => onSelect(item.key)}>
                  <div className="flex w-full min-w-44 items-center gap-2">
                    {item.driver ? (
                      <ProviderInstanceIcon
                        driverKind={item.driver}
                        displayName={item.providerLabel}
                        indicatorBackground="var(--popover)"
                        className="size-4 shrink-0"
                        iconClassName="size-3.5 text-foreground/80"
                      />
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                    <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                      {displayed}%
                    </span>
                    {isSelected ? (
                      <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-foreground" />
                    ) : null}
                  </div>
                </MenuItem>
              );
            })}
          </MenuGroup>
        </Fragment>
      ))}
    </>
  );
}

function HttpQuotaBar({
  item,
  now,
  showUsed,
}: {
  readonly item: Extract<CustomLimitItem, { readonly kind: "http" }>;
  readonly now: number;
  readonly showUsed: boolean;
}) {
  const m = useMessages();
  const remaining = remainingPercent(item.httpWindow);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const pace = paceOf(item.httpWindow, now);
  const timeLeft = paceRemainingPercent(item.httpWindow, now);
  const resetsIn = formatResetsIn(item.httpWindow, now, m);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-semibold text-foreground tabular-nums">{displayed}%</span>
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <span>
            {showUsed ? (
              <T context="consumed usage percentage">used</T>
            ) : (
              <T context="remaining usage percentage">left</T>
            )}
          </span>
          {pace ? <PaceIcon pace={pace} /> : null}
        </span>
        {resetsIn ? (
          <span className="ms-auto text-xs text-muted-foreground tabular-nums">{resetsIn}</span>
        ) : null}
      </div>
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full bg-foreground/75 transition-[width]"
          style={{ width: `${Math.max(0, Math.min(100, displayed))}%` }}
        />
        {timeLeft !== null ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-background/90"
            style={{ left: `${usageLimitDisplayPercent(timeLeft, showUsed)}%` }}
          />
        ) : null}
      </div>
      <span className="text-xs text-muted-foreground">{item.accountLabel}</span>
    </div>
  );
}

function LimitBoardCard({
  slot,
  item,
  catalog,
  fallbackItemKeys,
  fallbackPinnedItemKeys,
  now,
  isPinned,
  isDragging,
  isDropTarget,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  readonly slot: LimitsBoardSlot;
  readonly item: CustomLimitItem | undefined;
  readonly catalog: ReadonlyArray<CustomLimitItem>;
  readonly fallbackItemKeys: ReadonlyArray<string>;
  readonly fallbackPinnedItemKeys: ReadonlyArray<string>;
  readonly now: number;
  readonly isPinned: boolean;
  readonly isDragging: boolean;
  readonly isDropTarget: boolean;
  readonly onDragStart: () => void;
  readonly onDragOver: (event: React.DragEvent<HTMLDivElement>) => void;
  readonly onDrop: () => void;
  readonly onDragEnd: () => void;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const swapSlot = useUsageLimitsBoardStore((state) => state.swapSlot);
  const removeSlot = useUsageLimitsBoardStore((state) => state.removeSlot);
  const togglePin = useUsageLimitsBoardStore((state) => state.togglePin);
  const gt = useGT();
  const m = useMessages();

  const nextRefill =
    item?.kind === "pool"
      ? item.poolWindow.resets.find((reset) => reset.at > now && reset.restoresPercent > 0)
      : undefined;

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-border/60 bg-card/30 p-4 transition-colors",
        isDragging && "opacity-55",
        isDropTarget && "border-primary/70 ring-1 ring-primary/40",
      )}
    >
      <div className="flex items-center gap-1.5">
        <span
          aria-hidden="true"
          className="inline-flex shrink-0 cursor-grab items-center text-muted-foreground/60 active:cursor-grabbing"
        >
          <GripVerticalIcon className="size-3.5" />
        </span>

        <Menu>
          <MenuTrigger
            render={
              <button
                type="button"
                aria-label={
                  item
                    ? gt`Swap limit card: ${{ provider: item.providerLabel }} ${{ label: item.title }}`
                    : gt`Swap limit card`
                }
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              />
            }
          >
            {item?.driver ? (
              <ProviderInstanceIcon
                driverKind={item.driver}
                displayName={item.providerLabel}
                indicatorBackground="var(--card)"
                className="size-4.5 shrink-0"
                iconClassName="size-3.5 text-foreground/80"
              />
            ) : null}
            <span className="truncate">
              {item ? (
                <>
                  <span className="text-muted-foreground">{item.providerLabel}</span>
                  <span className="mx-1 text-muted-foreground/60">·</span>
                  <span>{item.title}</span>
                </>
              ) : (
                <T>Unavailable limit</T>
              )}
            </span>
            <ChevronDownIcon
              aria-hidden="true"
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </MenuTrigger>
          <MenuPopup align="start" side="bottom">
            <LimitCatalogMenuItems
              catalog={catalog}
              selectedKey={slot.itemKey}
              showUsed={showUsed}
              onSelect={(nextKey) => swapSlot(slot.id, nextKey, fallbackItemKeys)}
            />
          </MenuPopup>
        </Menu>

        {item ? (
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-micro"
                variant={isPinned ? "secondary" : "ghost-muted"}
                aria-label={isPinned ? gt`Unpin from chat sidebar` : gt`Pin to chat sidebar`}
                aria-pressed={isPinned}
                onClick={() => togglePin(item.key, fallbackPinnedItemKeys)}
              />
            }
            label={isPinned ? gt`Unpin from chat sidebar` : gt`Pin to chat sidebar`}
          >
            <PinIcon className={cn("size-3.5", isPinned && "fill-current text-primary")} />
          </SharedTooltipTrigger>
        ) : null}

        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
              aria-label={gt`Remove card`}
              onClick={() => removeSlot(slot.id, fallbackItemKeys)}
            />
          }
          label={gt`Remove card`}
        >
          <XIcon className="size-3.5" />
        </SharedTooltipTrigger>
      </div>

      {item?.kind === "pool" ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-3xl font-semibold text-foreground tabular-nums">
              {usageLimitDisplayPercent(item.poolWindow.remainingPercent, showUsed)}%
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <span>
                {showUsed ? (
                  <T context="consumed usage percentage">used</T>
                ) : (
                  <T context="remaining usage percentage">left</T>
                )}
              </span>
              {item.poolWindow.pace ? <PaceIcon pace={item.poolWindow.pace} /> : null}
            </span>
            {nextRefill && item.poolWindow.columns.length > 1 ? (
              <span className="ms-auto text-xs text-muted-foreground tabular-nums">
                <T context="usage limit refill">
                  <span className="font-medium text-foreground">
                    ↻ +<Var>{nextRefill.restoresPercent}</Var>%
                  </span>{" "}
                  in <Var>{formatDuration(nextRefill.at - now, m)}</Var>
                </T>
              </span>
            ) : null}
          </div>
          <PoolBar pool={item.poolWindow} color={item.color} now={now} />
          {item.description ? (
            <p className="text-xs text-muted-foreground">{item.description}</p>
          ) : null}
        </div>
      ) : item?.kind === "http" ? (
        <HttpQuotaBar item={item} now={now} showUsed={showUsed} />
      ) : (
        <p className="py-4 text-xs text-muted-foreground">
          <T>
            This limit is currently unavailable or hidden. Pick another bucket above or remove the
            card.
          </T>
        </p>
      )}
    </div>
  );
}

export function UsageLimitsBoard({
  catalog,
  now,
}: {
  readonly catalog: ReadonlyArray<CustomLimitItem>;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const storedSlots = useUsageLimitsBoardStore((state) => state.slots);
  const hasCustomized = useUsageLimitsBoardStore((state) => state.hasCustomized);
  const pinnedItemKeys = useUsageLimitsBoardStore((state) => state.pinnedItemKeys);
  const hasCustomizedPins = useUsageLimitsBoardStore((state) => state.hasCustomizedPins);
  const addSlot = useUsageLimitsBoardStore((state) => state.addSlot);
  const moveSlot = useUsageLimitsBoardStore((state) => state.moveSlot);
  const resetBoard = useUsageLimitsBoardStore((state) => state.resetBoard);
  const [draggingSlotId, setDraggingSlotId] = useState<string | null>(null);
  const [dropTargetSlotId, setDropTargetSlotId] = useState<string | null>(null);
  const gt = useGT();

  const fallbackItemKeys = selectDefaultBoardItemKeys(catalog, 6);
  const fallbackPinnedItemKeys = selectDefaultPinnedItemKeys(catalog);
  const effectiveSlots = resolveEffectiveBoardSlots(storedSlots, hasCustomized, fallbackItemKeys);
  const effectivePinnedKeys = resolveEffectivePinnedKeys(
    pinnedItemKeys,
    hasCustomizedPins,
    fallbackPinnedItemKeys,
  );
  const itemByKey = new Map(catalog.map((item) => [item.key, item]));
  const pinnedSet = new Set(effectivePinnedKeys);
  const hasClaude = catalog.some((item) => item.driver === "claudeAgent");
  const hasCodex = catalog.some((item) => item.driver === "codex");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          <T>
            Click any card title to swap models or providers, drag to reorder, or pin favorites to
            the chat sidebar.
          </T>
        </p>
        <div className="flex items-center gap-2">
          {hasCustomized || hasCustomizedPins ? (
            <Button size="xs" variant="ghost-muted" onClick={resetBoard}>
              <RotateCcwIcon aria-hidden="true" className="size-3.5" />
              {gt`Reset`}
            </Button>
          ) : null}
          <Menu>
            <MenuTrigger
              render={<Button size="xs" variant="outline" disabled={catalog.length === 0} />}
            >
              <PlusIcon aria-hidden="true" className="size-3.5" />
              {gt`Add card`}
            </MenuTrigger>
            <MenuPopup align="end" side="bottom">
              <LimitCatalogMenuItems
                catalog={catalog}
                showUsed={showUsed}
                onSelect={(itemKey) => addSlot(itemKey, fallbackItemKeys)}
              />
            </MenuPopup>
          </Menu>
        </div>
      </div>

      {effectiveSlots.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/70 px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            <T>Your custom limits board is empty.</T>
          </p>
          <div className="flex items-center gap-2">
            <Button size="xs" variant="outline" onClick={resetBoard}>
              <RotateCcwIcon aria-hidden="true" className="size-3.5" />
              {gt`Restore defaults`}
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {effectiveSlots.map((slot) => (
            <LimitBoardCard
              key={slot.id}
              slot={slot}
              item={itemByKey.get(slot.itemKey)}
              catalog={catalog}
              fallbackItemKeys={fallbackItemKeys}
              fallbackPinnedItemKeys={fallbackPinnedItemKeys}
              now={now}
              isPinned={pinnedSet.has(slot.itemKey)}
              isDragging={draggingSlotId === slot.id}
              isDropTarget={dropTargetSlotId === slot.id && draggingSlotId !== slot.id}
              onDragStart={() => setDraggingSlotId(slot.id)}
              onDragOver={(event) => {
                event.preventDefault();
                if (draggingSlotId && draggingSlotId !== slot.id) {
                  setDropTargetSlotId(slot.id);
                }
              }}
              onDrop={() => {
                if (draggingSlotId && draggingSlotId !== slot.id) {
                  moveSlot(draggingSlotId, slot.id, fallbackItemKeys);
                }
                setDraggingSlotId(null);
                setDropTargetSlotId(null);
              }}
              onDragEnd={() => {
                setDraggingSlotId(null);
                setDropTargetSlotId(null);
              }}
            />
          ))}
        </div>
      )}

      {!hasClaude || !hasCodex ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border/70 bg-card/20 px-4 py-3 text-xs text-muted-foreground">
          <span>
            {!hasClaude && !hasCodex ? (
              <T>
                Claude and OpenAI (Codex) limits are not reporting yet. Check provider usage access
                or add your local CLI Proxy hub in Provider settings.
              </T>
            ) : !hasClaude ? (
              <T>
                Claude limits are not reporting yet. Check Claude usage access or connect your CLI
                Proxy hub in Provider settings.
              </T>
            ) : (
              <T>
                OpenAI (Codex) limits are not reporting yet. If Codex uses a proxy, connect your CLI
                Proxy hub in Provider settings.
              </T>
            )}
          </span>
          <Button size="xs" variant="outline" render={<Link to="/settings/providers" />}>
            <Settings2Icon aria-hidden="true" className="size-3.5" />
            {gt`Provider settings`}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
