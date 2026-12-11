import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  resolveProjectDisplayTitle,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { isMacPlatform } from "@t3tools/shared/keybindings";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  GripVerticalIcon,
  Maximize2Icon,
  Minimize2Icon,
  XIcon,
} from "lucide-react";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { isCommandPaletteOpen } from "../commandPaletteBus";
import { ComposerHandleContext, useComposerHandleContext } from "../composerHandleContext";
import { useClientSettings } from "../hooks/useSettings";
import { useStableCallback } from "../hooks/useStableCallback";
import type { SideChatParentPanel } from "../lib/sideChatPane";
import { cn } from "../lib/utils";
import { useProjects, useQuietThreadShell } from "../state/entities";
import { environmentUnreachableAtom } from "../state/presentation";
import { useEnvironmentShellStatus } from "../state/shell";
import { useEnvironmentThread } from "../state/threads";
import { useThreadPopout } from "../threadPopoutStore";
import {
  buildThreadRouteParams,
  isThreadRouteSnapshotAuthoritative,
  resolveThreadRouteRenderState,
} from "../threadRoutes";
import { useWorkspacePanesStore, type WorkspacePane } from "../workspacePanesStore";
import ChatView from "./ChatView";
import { ProjectFavicon } from "./ProjectFavicon";
import { PoppedOutThreadState } from "./ThreadPopoutHost";
import { useOpenThreadFamily, useThreadLoadFailure } from "./ThreadRouteView";
import { WorkspaceLayoutsMenu } from "./WorkspaceLayoutsMenu";
import { ThreadBackgroundPopover } from "./chat/ThreadBackgroundEditor";
import { useResolvedThreadAesthetics } from "./chat/ThreadBackgroundBackdrop";
import { BackgroundThreadContext, HiddenThreadContext } from "./chat/backgroundThread";
import { closeThreadFindIn } from "./chat/threadFindStore";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarInset } from "./ui/sidebar";

const MIN_COLUMN_WIDTH_PX = 340;
const NOOP_OPEN_TOOL_DIFF = () => {};
const NOOP_RUN_SHELL_COMMAND = () => {};

function WorkspacePaneDivider(props: {
  readonly leftPane: WorkspacePane;
  readonly rightPane: WorkspacePane;
  readonly containerRef: React.RefObject<HTMLDivElement | null>;
  readonly onResize: (leftWeight: number, rightWeight: number) => void;
  readonly onReset: () => void;
}) {
  const gt = useGT();
  const [dragging, setDragging] = useState(false);
  const dragOriginRef = useRef<{
    startX: number;
    leftWeight: number;
    rightWeight: number;
    pairPixelWidth: number;
  } | null>(null);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const container = props.containerRef.current;
    const totalWidth = container?.clientWidth ?? 1200;
    const allPanes = useWorkspacePanesStore.getState().panes;
    const totalWeight = allPanes.reduce((sum, pane) => sum + pane.widthWeight, 0) || 1;
    const pairWeight = props.leftPane.widthWeight + props.rightPane.widthWeight;
    const pairPixelWidth = Math.max(200, (pairWeight / totalWeight) * totalWidth);
    dragOriginRef.current = {
      startX: event.clientX,
      leftWeight: props.leftPane.widthWeight,
      rightWeight: props.rightPane.widthWeight,
      pairPixelWidth,
    };
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const pairWeight = origin.leftWeight + origin.rightWeight;
    const deltaRatio = (event.clientX - origin.startX) / origin.pairPixelWidth;
    const deltaWeight = deltaRatio * pairWeight;
    const minWeight = Math.min(0.25, pairWeight * 0.25);
    const nextLeft = Math.max(
      minWeight,
      Math.min(pairWeight - minWeight, origin.leftWeight + deltaWeight),
    );
    const nextRight = pairWeight - nextLeft;
    props.onResize(nextLeft, nextRight);
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragOriginRef.current) return;
    dragOriginRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <SharedTooltipTrigger
      render={
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={gt`Resize thread columns`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={props.onReset}
          className={cn(
            "group relative z-10 flex w-1.5 shrink-0 cursor-col-resize select-none items-center justify-center bg-transparent transition-colors",
            dragging ? "bg-primary/40" : "hover:bg-primary/25",
          )}
        />
      }
      label={gt`Drag to resize, double-click to equalize`}
      side="bottom"
    >
      <div
        className={cn(
          "h-full w-px transition-colors",
          dragging ? "bg-primary" : "bg-border/70 group-hover:bg-primary/60",
        )}
      />
    </SharedTooltipTrigger>
  );
}

function WorkspacePaneColumn(props: {
  readonly pane: WorkspacePane;
  readonly index: number;
  readonly totalPanes: number;
  readonly isActive: boolean;
  readonly isFocused: boolean;
  readonly activeHostRef: ScopedThreadRef;
  readonly background: boolean;
  readonly isDragOver: boolean;
  readonly onActivate: (paneId: string) => void;
  readonly onClose: (paneId: string) => void;
  readonly onToggleFocus: (paneId: string) => void;
  readonly onMoveDelta: (paneId: string, delta: -1 | 1) => void;
  readonly onDragStartPane: (paneId: string) => void;
  readonly onDragOverPane: (paneId: string) => void;
  readonly onDropOnPane: (targetPaneId: string) => void;
  readonly onDragEndPane: () => void;
}) {
  const gt = useGT();
  const { pane, index, totalPanes, isActive, isFocused, background } = props;
  const threadRef = pane.threadRef;
  const inheritedComposerHandle = useComposerHandleContext();
  const projects = useProjects();
  const projectGroupingSettings = useClientSettings(selectProjectGroupingSettings);
  const serverThreadShell = useQuietThreadShell(threadRef);
  const poppedOut = useThreadPopout(threadRef) !== undefined;
  const shellStatus = useEnvironmentShellStatus(threadRef.environmentId);
  const environmentUnreachable = useAtomValue(environmentUnreachableAtom(threadRef.environmentId));
  const bootstrapComplete = isThreadRouteSnapshotAuthoritative(shellStatus);

  const unlistedThreadRef = serverThreadShell === null ? threadRef : null;
  const unlistedThreadDetail = useEnvironmentThread(
    unlistedThreadRef?.environmentId ?? null,
    unlistedThreadRef?.threadId ?? null,
  );
  useOpenThreadFamily(threadRef, bootstrapComplete && unlistedThreadRef !== null);
  const renderState = resolveThreadRouteRenderState({
    bootstrapComplete,
    serverThreadExists: serverThreadShell !== null,
    serverThreadDeleted: serverThreadShell?.deletedAt != null,
    unlistedThreadDetail,
    draftThreadExists: false,
    environmentUnreachable,
  });
  const loadFailure = useThreadLoadFailure(
    unlistedThreadRef,
    renderState,
    unlistedThreadDetail.error,
  );

  const project =
    serverThreadShell !== null
      ? (projects.find(
          (candidate) =>
            candidate.environmentId === serverThreadShell.environmentId &&
            candidate.id === serverThreadShell.projectId,
        ) ?? null)
      : null;
  const projectName = project
    ? project.isScratch
      ? gt`No project`
      : resolveProjectDisplayTitle(project, projects, projectGroupingSettings)
    : null;
  const threadTitle = serverThreadShell?.title ?? gt`Thread`;
  const { accentColor: projectAccentColor } = useResolvedThreadAesthetics({
    environmentId: threadRef.environmentId,
    threadKey: scopedThreadKey(threadRef),
    projectId: serverThreadShell?.projectId ?? null,
  });
  const isMac = isMacPlatform(navigator.platform);
  const shortcutHint = index < 9 ? `${isMac ? "⌘" : "Ctrl+"}${index + 1}` : null;
  const focusShortcut = isMac ? "⌘⇧↵" : "Ctrl+Shift+Enter";
  const closeShortcut = isMac ? "⌘⇧W" : "Ctrl+Shift+W";

  // Inactive panes reuse ChatView's embedded mode to avoid conflicting window-level shortcut capture.
  const inactiveParentPanel: SideChatParentPanel = {
    hostRef: props.activeHostRef,
    openToolDiff: NOOP_OPEN_TOOL_DIFF,
    runShellCommand: NOOP_RUN_SHELL_COMMAND,
  };

  const handleDragStart = (event: ReactDragEvent<HTMLDivElement>) => {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", pane.paneId);
    props.onDragStartPane(pane.paneId);
  };

  const handleDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    props.onDragOverPane(pane.paneId);
  };

  const handleDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault();
    props.onDropOnPane(pane.paneId);
  };

  return (
    <section
      data-workspace-pane={pane.paneId}
      data-workspace-pane-active={isActive ? "true" : "false"}
      onPointerDownCapture={() => {
        if (!isActive) props.onActivate(pane.paneId);
      }}
      onFocusCapture={() => {
        if (!isActive) props.onActivate(pane.paneId);
      }}
      style={
        isFocused
          ? { flexGrow: 1, flexShrink: 1, flexBasis: "100%", minWidth: 0 }
          : {
              flexGrow: pane.widthWeight,
              flexShrink: 1,
              flexBasis: 0,
              minWidth: MIN_COLUMN_WIDTH_PX,
            }
      }
      className={cn(
        "relative flex h-full min-h-0 flex-col overflow-hidden bg-background transition-[box-shadow]",
        props.isDragOver && "ring-2 ring-inset ring-primary/60",
      )}
    >
      <div
        className={cn(
          "h-[2px] w-full shrink-0 transition-colors",
          isActive ? "bg-primary" : "bg-transparent",
        )}
        style={isActive && projectAccentColor ? { backgroundColor: projectAccentColor } : undefined}
      />
      <div
        draggable={!isFocused}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onDragEnd={props.onDragEndPane}
        className={cn(
          "flex h-9 shrink-0 items-center gap-1.5 border-b border-border/60 px-2 select-none",
          isActive ? "bg-card/70" : "bg-background",
        )}
      >
        {!isFocused ? (
          <GripVerticalIcon
            aria-hidden
            className="size-3.5 shrink-0 cursor-grab text-muted-foreground/60 active:cursor-grabbing"
          />
        ) : null}
        {shortcutHint ? (
          <span
            className={cn(
              "shrink-0 rounded px-1 py-0.5 font-mono text-3xs leading-none",
              isActive
                ? "bg-primary/15 font-semibold text-primary"
                : "bg-secondary text-muted-foreground",
            )}
          >
            {shortcutHint}
          </span>
        ) : null}
        {project ? <ProjectFavicon project={project} className="size-3.5 shrink-0" /> : null}
        {projectAccentColor ? (
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: projectAccentColor }}
          />
        ) : null}
        <div className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
          {projectName ? (
            <span className="max-w-28 shrink-0 truncate text-xs text-muted-foreground">
              {projectName}
            </span>
          ) : null}
          {projectName ? (
            <span aria-hidden className="shrink-0 text-xs text-muted-foreground/50">
              /
            </span>
          ) : null}
          <SharedTooltipTrigger
            render={
              <span
                className={cn(
                  "min-w-0 flex-1 truncate text-xs",
                  isActive ? "font-semibold text-foreground" : "font-medium text-foreground/85",
                )}
              />
            }
            label={threadTitle}
            side="bottom"
          >
            {threadTitle}
          </SharedTooltipTrigger>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <ThreadBackgroundPopover
            environmentId={threadRef.environmentId}
            threadKey={scopedThreadKey(threadRef)}
            compact
          />
          {!isFocused && index > 0 ? (
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-micro"
                  aria-label={gt`Move column left`}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onMoveDelta(pane.paneId, -1);
                  }}
                >
                  <ChevronLeftIcon />
                </Button>
              }
              label={gt`Move left`}
              side="bottom"
            />
          ) : null}
          {!isFocused && index < totalPanes - 1 ? (
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost-muted"
                  size="icon-micro"
                  aria-label={gt`Move column right`}
                  onClick={(event) => {
                    event.stopPropagation();
                    props.onMoveDelta(pane.paneId, 1);
                  }}
                >
                  <ChevronRightIcon />
                </Button>
              }
              label={gt`Move right`}
              side="bottom"
            />
          ) : null}
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon-micro"
                aria-label={isFocused ? gt`Restore multi-column grid` : gt`Focus this column`}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onToggleFocus(pane.paneId);
                }}
              >
                {isFocused ? <Minimize2Icon /> : <Maximize2Icon />}
              </Button>
            }
            label={
              isFocused
                ? gt`Restore grid (${{ shortcut: focusShortcut }})`
                : gt`Focus column (${{ shortcut: focusShortcut }})`
            }
            side="bottom"
          />
          <SharedTooltipTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon-micro"
                aria-label={gt`Close column`}
                onClick={(event) => {
                  event.stopPropagation();
                  props.onClose(pane.paneId);
                }}
              >
                <XIcon />
              </Button>
            }
            label={gt`Close column (${{ shortcut: closeShortcut }})`}
            side="bottom"
          />
        </div>
      </div>

      <div
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        data-side-chat-pane={isActive ? undefined : "true"}
      >
        {renderState === "missing" || renderState === "unreachable" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-xs text-muted-foreground">
              {renderState === "unreachable" ? (
                <T>This thread&apos;s environment is not connected.</T>
              ) : (
                <T>This thread is no longer available.</T>
              )}
            </p>
            <Button size="xs" variant="secondary" onClick={() => props.onClose(pane.paneId)}>
              <T>Close column</T>
            </Button>
          </div>
        ) : loadFailure !== null && serverThreadShell === null ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-xs text-muted-foreground">
              <T>Could not load this thread.</T>
            </p>
            <Button size="xs" variant="secondary" onClick={() => props.onClose(pane.paneId)}>
              <T>Close column</T>
            </Button>
          </div>
        ) : poppedOut ? (
          <PoppedOutThreadState threadRef={threadRef} />
        ) : renderState === "ready" || (renderState === "loading" && serverThreadShell !== null) ? (
          <BackgroundThreadContext value={background || !isActive}>
            <HiddenThreadContext value={background}>
              <ComposerHandleContext value={isActive ? inheritedComposerHandle : null}>
                <ChatView
                  environmentId={threadRef.environmentId}
                  threadId={threadRef.threadId}
                  routeKind="server"
                  hideHeader
                  {...(isActive ? {} : { embedded: inactiveParentPanel })}
                />
              </ComposerHandleContext>
            </HiddenThreadContext>
          </BackgroundThreadContext>
        ) : null}
      </div>
    </section>
  );
}

function PaneQuickTabChip(props: {
  readonly pane: WorkspacePane;
  readonly index: number;
  readonly isActive: boolean;
  readonly onSelect: () => void;
}) {
  const gt = useGT();
  const shell = useQuietThreadShell(props.pane.threadRef);
  const title = shell?.title ?? gt`Thread`;
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          onClick={props.onSelect}
          className={cn(
            "inline-flex max-w-40 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition-colors",
            props.isActive
              ? "border-primary/50 bg-primary/10 font-medium text-foreground"
              : "border-transparent bg-transparent text-muted-foreground hover:bg-accent/60 hover:text-foreground",
          )}
        />
      }
      label={title}
      side="bottom"
    >
      <span className="font-mono text-3xs text-muted-foreground">{props.index + 1}</span>
      <span className="truncate">{title}</span>
    </SharedTooltipTrigger>
  );
}

export function WorkspacePaneGrid(props: { readonly background?: boolean | undefined }) {
  const background = props.background === true;
  const navigate = useNavigate();
  const panes = useWorkspacePanesStore((state) => state.panes);
  const activePaneId = useWorkspacePanesStore((state) => state.activePaneId);
  const focusedPaneId = useWorkspacePanesStore((state) => state.focusedPaneId);
  const activatePane = useWorkspacePanesStore((state) => state.activatePane);
  const closePane = useWorkspacePanesStore((state) => state.closePane);
  const toggleFocusPane = useWorkspacePanesStore((state) => state.toggleFocusPane);
  const resizeAdjacentPanes = useWorkspacePanesStore((state) => state.resizeAdjacentPanes);
  const resetPaneWidths = useWorkspacePanesStore((state) => state.resetPaneWidths);
  const reorderPanes = useWorkspacePanesStore((state) => state.reorderPanes);
  const movePaneByDelta = useWorkspacePanesStore((state) => state.movePaneByDelta);

  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const [draggingPaneId, setDraggingPaneId] = useState<string | null>(null);
  const [dragOverPaneId, setDragOverPaneId] = useState<string | null>(null);

  const resolvedActivePane = panes.find((pane) => pane.paneId === activePaneId) ?? panes[0] ?? null;
  const resolvedFocusedPane =
    focusedPaneId !== null ? (panes.find((pane) => pane.paneId === focusedPaneId) ?? null) : null;

  const handleActivate = useStableCallback((paneId: string) => {
    const nextRef = activatePane(paneId);
    if (!nextRef) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(nextRef),
    });
  });

  const handleClose = useStableCallback((paneId: string) => {
    const closingPane = panes.find((pane) => pane.paneId === paneId);
    if (closingPane) {
      closeThreadFindIn(scopedThreadKey(closingPane.threadRef));
    }
    const { nextActiveRef } = closePane(paneId);
    if (nextActiveRef) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(nextActiveRef),
      });
    }
  });

  const handleToggleFocus = useStableCallback((paneId?: string) => {
    toggleFocusPane(paneId);
    if (paneId) {
      const target = panes.find((pane) => pane.paneId === paneId);
      if (target && paneId !== activePaneId) {
        void navigate({
          to: "/$environmentId/$threadId",
          params: buildThreadRouteParams(target.threadRef),
        });
      }
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for multi-pane focus and close shortcuts while the grid is visible
  useEffect(() => {
    if (background) return;
    const isMac = isMacPlatform(navigator.platform);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCommandPaletteOpen()) return;
      const mod = isMac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
      if (!mod || !event.shiftKey || event.altKey) return;
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        handleToggleFocus();
        return;
      }
      if (event.key.toLowerCase() === "w") {
        const currentActive = useWorkspacePanesStore.getState().activePaneId;
        if (!currentActive) return;
        event.preventDefault();
        event.stopPropagation();
        handleClose(currentActive);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [background, handleClose, handleToggleFocus]);

  if (!resolvedActivePane) return null;

  const visiblePanes = resolvedFocusedPane ? [resolvedFocusedPane] : panes;

  return (
    <SidebarInset
      className="flex h-svh min-h-0 flex-col overflow-hidden overscroll-y-none md:h-dvh"
      inert={background}
    >
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background px-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {panes.map((pane, idx) => (
            <PaneQuickTabChip
              key={pane.paneId}
              pane={pane}
              index={idx}
              isActive={pane.paneId === resolvedActivePane.paneId}
              onSelect={() => handleActivate(pane.paneId)}
            />
          ))}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {resolvedFocusedPane ? (
            <Button
              variant="secondary"
              size="xs"
              onClick={() => handleToggleFocus(resolvedFocusedPane.paneId)}
            >
              <Minimize2Icon />
              <span>
                <T>
                  Restore <Var>{panes.length}</Var> columns
                </T>
              </span>
            </Button>
          ) : null}
          <WorkspaceLayoutsMenu currentRouteRef={resolvedActivePane.threadRef} />
        </div>
      </div>

      <div
        ref={gridContainerRef}
        className="flex min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
      >
        {visiblePanes.map((pane, visibleIndex) => {
          const globalIndex = panes.findIndex((candidate) => candidate.paneId === pane.paneId);
          const nextVisiblePane = visiblePanes[visibleIndex + 1] ?? null;
          return (
            <Fragment key={pane.paneId}>
              <WorkspacePaneColumn
                pane={pane}
                index={globalIndex}
                totalPanes={panes.length}
                isActive={pane.paneId === resolvedActivePane.paneId}
                isFocused={resolvedFocusedPane !== null}
                activeHostRef={resolvedActivePane.threadRef}
                background={background}
                isDragOver={dragOverPaneId === pane.paneId && draggingPaneId !== pane.paneId}
                onActivate={handleActivate}
                onClose={handleClose}
                onToggleFocus={handleToggleFocus}
                onMoveDelta={movePaneByDelta}
                onDragStartPane={(id) => setDraggingPaneId(id)}
                onDragOverPane={(id) => {
                  if (draggingPaneId !== null && id !== dragOverPaneId) setDragOverPaneId(id);
                }}
                onDropOnPane={(targetId) => {
                  if (draggingPaneId && draggingPaneId !== targetId) {
                    reorderPanes(draggingPaneId, targetId);
                  }
                  setDraggingPaneId(null);
                  setDragOverPaneId(null);
                }}
                onDragEndPane={() => {
                  setDraggingPaneId(null);
                  setDragOverPaneId(null);
                }}
              />
              {nextVisiblePane !== null && resolvedFocusedPane === null ? (
                <WorkspacePaneDivider
                  leftPane={pane}
                  rightPane={nextVisiblePane}
                  containerRef={gridContainerRef}
                  onResize={(leftWeight, rightWeight) =>
                    resizeAdjacentPanes(
                      pane.paneId,
                      nextVisiblePane.paneId,
                      leftWeight,
                      rightWeight,
                    )
                  }
                  onReset={resetPaneWidths}
                />
              ) : null}
            </Fragment>
          );
        })}
      </div>
    </SidebarInset>
  );
}
