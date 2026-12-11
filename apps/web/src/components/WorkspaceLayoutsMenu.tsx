import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { part as gtPart, plural, T, useGT, Var } from "gt-react";
import {
  BookmarkIcon,
  Columns2Icon,
  Columns3Icon,
  LayoutGridIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useState, type FormEvent } from "react";

import { buildThreadRouteParams } from "../threadRoutes";
import { isMultiPaneActive, useWorkspacePanesStore } from "../workspacePanesStore";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

export function WorkspaceLayoutsMenu(props: {
  readonly currentRouteRef?: ScopedThreadRef | null | undefined;
  readonly compactTrigger?: boolean | undefined;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const panes = useWorkspacePanesStore((state) => state.panes);
  const savedLayouts = useWorkspacePanesStore((state) => state.savedLayouts);
  const saveCurrentLayout = useWorkspacePanesStore((state) => state.saveCurrentLayout);
  const applySavedLayout = useWorkspacePanesStore((state) => state.applySavedLayout);
  const deleteSavedLayout = useWorkspacePanesStore((state) => state.deleteSavedLayout);
  const resetPaneWidths = useWorkspacePanesStore((state) => state.resetPaneWidths);
  const exitMultiPane = useWorkspacePanesStore((state) => state.exitMultiPane);

  const [open, setOpen] = useState(false);
  const [layoutName, setLayoutName] = useState("");
  const multiPane = isMultiPaneActive({ panes });

  const handleSave = (event: FormEvent) => {
    event.preventDefault();
    const saved = saveCurrentLayout(layoutName, props.currentRouteRef ?? null);
    if (!saved) {
      toastManager.add({
        type: "warning",
        title: gt`Enter a layout name first`,
      });
      return;
    }
    const count = saved.panes.length;
    setLayoutName("");
    toastManager.add({
      type: "success",
      title: gt`Saved layout "${{ name: saved.name }}"`,
      description: gt`${plural({ count }, { one: gtPart`${{ count }} column`, other: gtPart`${{ count }} columns` })}`,
    });
  };

  const handleApply = (layoutId: string) => {
    const firstRef = applySavedLayout(layoutId);
    setOpen(false);
    if (firstRef) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(firstRef),
      });
    }
  };

  const handleExitSplit = () => {
    const activeRef = exitMultiPane();
    setOpen(false);
    if (activeRef) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams(activeRef),
      });
    }
  };

  const layoutsLabel = gt`Workspace layouts`;
  const triggerButton = props.compactTrigger ? (
    <Button variant="ghost-muted" size="icon-xs" aria-label={layoutsLabel}>
      <Columns2Icon />
    </Button>
  ) : (
    <Button variant="ghost-muted" size="xs" aria-label={layoutsLabel}>
      <LayoutGridIcon />
      <span>
        <T>Layouts</T>
      </span>
      {savedLayouts.length > 0 ? (
        <span className="font-mono text-2xs text-muted-foreground">{savedLayouts.length}</span>
      ) : null}
    </Button>
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        render={
          <span className="inline-flex shrink-0 [-webkit-app-region:no-drag]">
            <PopoverTrigger render={triggerButton} />
          </span>
        }
        label={layoutsLabel}
        side="bottom"
      />
      <PopoverPopup width="sm" padding="compact" align="end">
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-foreground">
              <T>Workspace Layouts</T>
            </span>
            {multiPane ? (
              <span className="font-mono text-2xs text-muted-foreground">
                <T>
                  <Var>{panes.length}</Var> columns
                </T>
              </span>
            ) : null}
          </div>

          <form onSubmit={handleSave} className="flex items-center gap-1.5">
            <div className="min-w-0 flex-1">
              <Input
                size="compact"
                placeholder={gt`Name current layout...`}
                value={layoutName}
                onChange={(event) => setLayoutName(event.target.value)}
              />
            </div>
            <Button
              type="submit"
              size="compact"
              variant="secondary"
              disabled={layoutName.trim().length === 0 || (!multiPane && !props.currentRouteRef)}
            >
              <PlusIcon />
              <span>
                <T>Save</T>
              </span>
            </Button>
          </form>

          {savedLayouts.length > 0 ? (
            <div className="flex flex-col gap-1 border-t border-border/60 pt-2">
              <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
                <T>Saved</T>
              </span>
              <div className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                {savedLayouts.map((layout) => (
                  <div
                    key={layout.id}
                    className="group flex items-center justify-between gap-1 rounded-md px-1.5 py-1 hover:bg-accent/60"
                  >
                    <button
                      type="button"
                      onClick={() => handleApply(layout.id)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-xs text-foreground"
                    >
                      <BookmarkIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate font-medium">{layout.name}</span>
                      <span className="shrink-0 font-mono text-2xs text-muted-foreground">
                        {layout.panes.length}
                      </span>
                    </button>
                    <Button
                      variant="ghost-destructive"
                      size="icon-micro"
                      aria-label={gt`Delete layout ${{ name: layout.name }}`}
                      onClick={() => deleteSavedLayout(layout.id)}
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="border-t border-border/60 pt-2 text-xs text-muted-foreground">
              <T>
                Alt+Click any thread in the sidebar to open it in a new column, then save the setup
                here.
              </T>
            </p>
          )}

          {multiPane ? (
            <div className="flex items-center justify-between gap-1.5 border-t border-border/60 pt-2">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  resetPaneWidths();
                  setOpen(false);
                }}
              >
                <Columns3Icon />
                <span>
                  <T>Equal widths</T>
                </span>
              </Button>
              <Button variant="ghost-muted" size="xs" onClick={handleExitSplit}>
                <XIcon />
                <span>
                  <T>Single pane</T>
                </span>
              </Button>
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
