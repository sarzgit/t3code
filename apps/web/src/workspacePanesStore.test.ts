import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  isMultiPaneActive,
  MAX_WORKSPACE_PANES,
  useWorkspacePanesStore,
} from "./workspacePanesStore";

const ENV_ID = EnvironmentId.make("env-1");
const ref = (id: string) => scopeThreadRef(ENV_ID, ThreadId.make(id));

describe("workspacePanesStore", () => {
  beforeEach(() => {
    useWorkspacePanesStore.setState({
      panes: [],
      activePaneId: null,
      focusedPaneId: null,
      savedLayouts: [],
    });
  });

  it("opens threads side by side, prevents duplicates, and enforces max panes", () => {
    const store = useWorkspacePanesStore.getState();
    const first = store.openInNewPane(ref("t2"), ref("t1"));
    expect(first.opened).toBe(true);
    expect(useWorkspacePanesStore.getState().panes.map((p) => p.threadRef.threadId)).toEqual([
      "t1",
      "t2",
    ]);
    expect(isMultiPaneActive(useWorkspacePanesStore.getState())).toBe(true);

    const dup = useWorkspacePanesStore.getState().openInNewPane(ref("t1"), ref("t2"));
    expect(dup.opened).toBe(false);
    expect(dup.reason).toBe("already-open");

    for (let i = 3; i <= MAX_WORKSPACE_PANES; i += 1) {
      expect(useWorkspacePanesStore.getState().openInNewPane(ref(`t${i}`)).opened).toBe(true);
    }
    const overflow = useWorkspacePanesStore.getState().openInNewPane(ref("t-overflow"));
    expect(overflow.opened).toBe(false);
    expect(overflow.reason).toBe("max-panes");
  });

  it("replaces active pane on route sync for new threads and activates existing panes", () => {
    useWorkspacePanesStore.getState().openInNewPane(ref("t2"), ref("t1"));
    useWorkspacePanesStore.getState().syncRouteThread(ref("t3"));
    expect(useWorkspacePanesStore.getState().panes.map((p) => p.threadRef.threadId)).toEqual([
      "t1",
      "t3",
    ]);

    const firstPaneId = useWorkspacePanesStore.getState().panes[0]?.paneId;
    useWorkspacePanesStore.getState().syncRouteThread(ref("t1"));
    expect(useWorkspacePanesStore.getState().activePaneId).toBe(firstPaneId);
  });

  it("toggles focus mode, reorders, resizes, and exits multi-pane cleanly when 1 remains", () => {
    useWorkspacePanesStore.getState().openInNewPane(ref("t2"), ref("t1"));
    useWorkspacePanesStore.getState().openInNewPane(ref("t3"));
    const [p1, p2, p3] = useWorkspacePanesStore.getState().panes;
    expect(p1 && p2 && p3).toBeTruthy();

    useWorkspacePanesStore.getState().toggleFocusPane(p2!.paneId);
    expect(useWorkspacePanesStore.getState().focusedPaneId).toBe(p2!.paneId);
    useWorkspacePanesStore.getState().toggleFocusPane(p2!.paneId);
    expect(useWorkspacePanesStore.getState().focusedPaneId).toBeNull();

    useWorkspacePanesStore.getState().reorderPanes(p3!.paneId, p1!.paneId);
    expect(useWorkspacePanesStore.getState().panes.map((p) => p.threadRef.threadId)).toEqual([
      "t3",
      "t1",
      "t2",
    ]);

    useWorkspacePanesStore.getState().resizeAdjacentPanes(p3!.paneId, p1!.paneId, 1.6, 0.4);
    expect(useWorkspacePanesStore.getState().panes[0]?.widthWeight).toBe(1.6);
    useWorkspacePanesStore.getState().resetPaneWidths();
    expect(useWorkspacePanesStore.getState().panes.every((p) => p.widthWeight === 1)).toBe(true);

    const c1 = useWorkspacePanesStore.getState().closePane(p3!.paneId);
    expect(c1.exitedMultiPane).toBe(false);
    const c2 = useWorkspacePanesStore.getState().closePane(p1!.paneId);
    expect(c2.exitedMultiPane).toBe(true);
    expect(c2.nextActiveRef?.threadId).toBe("t2");
    expect(useWorkspacePanesStore.getState().panes).toEqual([]);
  });

  it("saves, restores, and deletes named layouts", () => {
    useWorkspacePanesStore.getState().openInNewPane(ref("t2"), ref("t1"));
    useWorkspacePanesStore.getState().openInNewPane(ref("t3"));
    const saved = useWorkspacePanesStore.getState().saveCurrentLayout("World Domination");
    expect(saved?.name).toBe("World Domination");
    expect(saved?.panes.length).toBe(3);

    useWorkspacePanesStore.getState().exitMultiPane();
    expect(useWorkspacePanesStore.getState().panes).toEqual([]);

    const firstRef = useWorkspacePanesStore.getState().applySavedLayout(saved!.id);
    expect(firstRef?.threadId).toBe("t1");
    expect(useWorkspacePanesStore.getState().panes.map((p) => p.threadRef.threadId)).toEqual([
      "t1",
      "t2",
      "t3",
    ]);

    useWorkspacePanesStore.getState().deleteSavedLayout(saved!.id);
    expect(useWorkspacePanesStore.getState().savedLayouts).toEqual([]);
  });
});
