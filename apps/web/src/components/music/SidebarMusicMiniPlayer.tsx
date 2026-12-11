import { useAtomValue } from "@effect/atom-react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { Music2Icon, PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from "lucide-react";
import { memo, useEffect, useRef } from "react";

import { useMusicPlaybackStore } from "../../musicPlaybackStore";
import { useMusicPreferencesStore } from "../../musicPreferencesStore";
import { environmentProjects } from "../../state/projects";
import { environmentThreadShells } from "../../state/threads";
import { recordMusicListening } from "../../state/music";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const POLL_INTERVAL_MS = 5000;

function resolveActiveProject(router: ReturnType<typeof useRouter>): {
  readonly projectId: string;
  readonly projectName: string;
} {
  const params = router.state.matches.at(-1)?.params ?? {};
  const target = resolveThreadRouteTarget(params);
  if (target?.kind === "server") {
    const shell = appAtomRegistry
      .get(environmentThreadShells.environmentThreadsAtom(target.threadRef.environmentId))
      .find((candidate) => candidate.id === target.threadRef.threadId);
    if (shell) {
      const projects = appAtomRegistry.get(environmentProjects.projectsAtom);
      const project = projects.find(
        (candidate) =>
          candidate.environmentId === target.threadRef.environmentId &&
          candidate.id === shell.projectId,
      );
      if (project) {
        return { projectId: project.id, projectName: project.title };
      }
    }
  }
  return { projectId: "general", projectName: "General" };
}

export const SidebarMusicMiniPlayer = memo(function SidebarMusicMiniPlayer() {
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  const playback = useMusicPlaybackStore((state) => state.playback);
  const busy = useMusicPlaybackStore((state) => state.busy);
  const refresh = useMusicPlaybackStore((state) => state.refresh);
  const control = useMusicPlaybackStore((state) => state.control);
  const showSidebarMiniPlayer = useMusicPreferencesStore((state) => state.showSidebarMiniPlayer);
  const navigate = useNavigate();
  const router = useRouter();
  const onMusicPage = useLocation({ select: (location) => location.pathname === "/music" });
  const gt = useGT();
  const lastPollAtRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls native Spotify playback state on a visibility-aware interval and records active listening ticks to SQLite
  useEffect(() => {
    if (!environmentId) return;
    let cancelled = false;
    lastPollAtRef.current = null;

    const tick = async () => {
      if (cancelled || document.visibilityState !== "visible") return;
      const now = Date.now();
      const state = await refresh(environmentId);
      if (cancelled || !state) return;
      const previous = lastPollAtRef.current;
      lastPollAtRef.current = now;
      if (
        previous !== null &&
        state.appRunning &&
        state.playing &&
        state.trackId &&
        state.trackName &&
        state.artist
      ) {
        const deltaSeconds = Math.round((now - previous) / 1000);
        if (deltaSeconds >= 1 && deltaSeconds <= 60) {
          const activeProject = resolveActiveProject(router);
          void recordMusicListening(environmentId, {
            projectId: activeProject.projectId,
            projectName: activeProject.projectName,
            trackId: state.trackId,
            trackName: state.trackName,
            artist: state.artist,
            album: state.album ?? "",
            deltaSeconds,
          });
        }
      }
    };

    void tick();
    const timer = window.setInterval(() => {
      void tick();
    }, POLL_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        lastPollAtRef.current = null;
        void tick();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [environmentId, refresh, router]);

  if (
    !environmentId ||
    !showSidebarMiniPlayer ||
    onMusicPage ||
    !playback?.supported ||
    !playback.appRunning ||
    !playback.trackName
  ) {
    return null;
  }

  return (
    <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-card/50 px-2 py-1.5">
      <button
        type="button"
        onClick={() => void navigate({ to: "/music" })}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset rounded-sm"
      >
        {playback.artworkUrl ? (
          <img
            src={playback.artworkUrl}
            alt={playback.album ?? playback.trackName}
            className="size-8 shrink-0 rounded-md object-cover"
          />
        ) : (
          <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
            <Music2Icon className="size-4" aria-hidden="true" />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-xs font-medium text-foreground">{playback.trackName}</span>
          <span className="truncate text-2xs text-muted-foreground">{playback.artist ?? ""}</span>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-0.5">
        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
              disabled={busy}
              aria-label={gt`Previous track`}
              onClick={() => void control(environmentId, { action: "previous" })}
            />
          }
          label={gt`Previous track`}
        >
          <SkipBackIcon className="size-3" />
        </SharedTooltipTrigger>

        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
              disabled={busy}
              aria-label={playback.playing ? gt`Pause Spotify` : gt`Play Spotify`}
              onClick={() => void control(environmentId, { action: "toggle" })}
            />
          }
          label={playback.playing ? gt`Pause` : gt`Play`}
        >
          {playback.playing ? <PauseIcon className="size-3" /> : <PlayIcon className="size-3" />}
        </SharedTooltipTrigger>

        <SharedTooltipTrigger
          render={
            <Button
              size="icon-micro"
              variant="ghost-muted"
              disabled={busy}
              aria-label={gt`Next track`}
              onClick={() => void control(environmentId, { action: "next" })}
            />
          }
          label={gt`Next track`}
        >
          <SkipForwardIcon className="size-3" />
        </SharedTooltipTrigger>
      </div>
    </div>
  );
});
