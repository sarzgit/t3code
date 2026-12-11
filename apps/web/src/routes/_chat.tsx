import { Outlet, createFileRoute, redirect } from "@tanstack/react-router";
import { useEffect } from "react";

import { ThreadRouteView } from "../components/ThreadRouteView";
import { WorkspacePaneGrid } from "../components/WorkspacePaneGrid";
import { GlobalVoiceInputIndicator } from "../components/chat/GlobalVoiceInputIndicator";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { SidebarInset } from "../components/ui/sidebar";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { retainThreadFindForRoute } from "../components/chat/threadFindStore";
import { ThreadLinkPrompt } from "../components/promptLinks/ThreadLinkPrompt";
import { useShownThreadRouteTarget } from "../hooks/useShownThreadRouteTarget";
import { isMultiPaneActive, useWorkspacePanesStore } from "../workspacePanesStore";

function ChatRouteLayout() {
  // Render both routes here so draft promotion keeps the same ChatView mounted.
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  const panes = useWorkspacePanesStore((state) => state.panes);
  const multiPane = isMultiPaneActive({ panes }) && shownTarget?.kind === "server";
  const shownServerEnvId =
    shownTarget?.kind === "server" ? shownTarget.threadRef.environmentId : null;
  const shownServerThreadId =
    shownTarget?.kind === "server" ? shownTarget.threadRef.threadId : null;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronizes browser URL thread changes into the active workspace pane
  useEffect(() => {
    if (!multiPane || shownServerEnvId === null || shownServerThreadId === null) return;
    useWorkspacePanesStore.getState().syncRouteThread({
      environmentId: shownServerEnvId,
      threadId: shownServerThreadId,
    });
  }, [multiPane, shownServerEnvId, shownServerThreadId]);

  return (
    <>
      {shownTarget?.kind === "server" && !modalOpen ? (
        <ThreadLinkPrompt threadRef={shownTarget.threadRef} />
      ) : null}
      {multiPane ? (
        <WorkspacePaneGrid background={modalOpen} />
      ) : shownTarget ? (
        <ThreadRouteView target={shownTarget} background={modalOpen} />
      ) : modalOpen ? (
        <SidebarInset className="h-dvh" />
      ) : (
        <Outlet />
      )}
      {modalOpen ? <Outlet /> : null}
      <GlobalVoiceInputIndicator hidden={modalOpen} />
    </>
  );
}

export const Route = createFileRoute("/_chat")({
  beforeLoad: async ({ context, location }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/pair", replace: true });
    }
    return { appModalPage: isAppModalPage(location.pathname) };
  },
  component: ChatRouteLayout,
  // Every match carries the whole location's params, so this layout sees the thread route's too.
  onEnter: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onStay: ({ context, params }) => retainThreadFindForRouteMatch(context.appModalPage, params),
  onLeave: () => retainThreadFindForRoute({ modalPage: false, threadRef: null }),
});

function retainThreadFindForRouteMatch(
  modalPage: boolean,
  params: Partial<Record<"environmentId" | "threadId", string>>,
) {
  const target = resolveThreadRouteTarget(params);
  retainThreadFindForRoute({
    modalPage,
    threadRef: target?.kind === "server" ? target.threadRef : null,
  });
}
