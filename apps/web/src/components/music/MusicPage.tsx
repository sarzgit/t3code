import { useAtomValue } from "@effect/atom-react";
import type { MusicStatsRange, MusicStatsSummary } from "@t3tools/contracts";
import { T, Var, useGT } from "gt-react";
import {
  AwardIcon,
  Disc3Icon,
  EyeIcon,
  EyeOffIcon,
  ListMusicIcon,
  Music2Icon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshCwIcon,
  SkipBackIcon,
  SkipForwardIcon,
  Trash2Icon,
  Volume2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import { useMusicPlaybackStore } from "../../musicPlaybackStore";
import { useMusicPreferencesStore } from "../../musicPreferencesStore";
import { useProjects, useThreadShells } from "../../state/entities";
import { clearMusicStats, fetchMusicStats } from "../../state/music";
import { primaryEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { scopedProjectAestheticKey, useThreadAestheticsStore } from "../../threadAestheticsStore";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";

type MusicTab = "player" | "playlists" | "stats" | "wrapped";

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function formatListeningDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m`;
  return `${safe}s`;
}

export function MusicPage() {
  const environmentId = useAtomValue(primaryEnvironmentIdAtom);
  const playback = useMusicPlaybackStore((state) => state.playback);
  const busy = useMusicPlaybackStore((state) => state.busy);
  const refreshPlayback = useMusicPlaybackStore((state) => state.refresh);
  const control = useMusicPlaybackStore((state) => state.control);

  const hiddenProjectIds = useMusicPreferencesStore((state) => state.hiddenProjectIds);
  const savedPlaylists = useMusicPreferencesStore((state) => state.savedPlaylists);
  const autoDuck = useMusicPreferencesStore((state) => state.autoDuckSpotifyOnNotification);
  const showMiniPlayer = useMusicPreferencesStore((state) => state.showSidebarMiniPlayer);
  const toggleHideProjectStat = useMusicPreferencesStore((state) => state.toggleHideProjectStat);
  const addSavedPlaylist = useMusicPreferencesStore((state) => state.addSavedPlaylist);
  const removeSavedPlaylist = useMusicPreferencesStore((state) => state.removeSavedPlaylist);
  const setAutoDuck = useMusicPreferencesStore((state) => state.setAutoDuckSpotifyOnNotification);
  const setShowMiniPlayer = useMusicPreferencesStore((state) => state.setShowSidebarMiniPlayer);

  const projects = useProjects();
  const threadShells = useThreadShells();
  const projectAesthetics = useThreadAestheticsStore((state) => state.projectAesthetics);

  const [activeTab, setActiveTab] = useState<MusicTab>("player");
  const [range, setRange] = useState<MusicStatsRange>("30d");
  const [showHiddenProjects, setShowHiddenProjects] = useState(false);
  const [stats, setStats] = useState<MusicStatsSummary | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [playlistName, setPlaylistName] = useState("");
  const [playlistUri, setPlaylistUri] = useState("");
  const gt = useGT();

  const loadStats = () => {
    if (!environmentId) return;
    setStatsLoading(true);
    void fetchMusicStats(environmentId, {
      range,
      hiddenProjectIds: [...hiddenProjectIds],
    })
      .then((next) => {
        setStats(next);
      })
      .finally(() => {
        setStatsLoading(false);
      });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetches SQLite listening stats when the range, hidden-project filter, or environment changes
  useEffect(() => {
    if (!environmentId) return;
    let cancelled = false;
    void fetchMusicStats(environmentId, {
      range,
      hiddenProjectIds: [...hiddenProjectIds],
    }).then((next) => {
      if (cancelled) return;
      setStats(next);
    });
    return () => {
      cancelled = true;
    };
  }, [environmentId, range, hiddenProjectIds]);

  const projectPlaylists = projects.flatMap((project) => {
    const uri =
      projectAesthetics[
        scopedProjectAestheticKey(project.environmentId, project.id)
      ]?.spotifyPlaylistUri?.trim();
    return uri ? [{ projectId: project.id, projectName: project.title, uri }] : [];
  });

  const hiddenSet = new Set(hiddenProjectIds);
  const visibleProjectStats = stats
    ? showHiddenProjects
      ? stats.allProjects
      : stats.byProject
    : [];

  const progressPercent =
    playback && playback.durationSec > 0
      ? Math.max(0, Math.min(100, (playback.positionSec / playback.durationSec) * 100))
      : 0;

  const topProject = stats?.byProject[0] ?? null;
  const topTrack = stats?.topTracks[0] ?? null;
  const topArtist = stats?.topArtists[0] ?? null;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto scrollbar-gutter-both bg-background">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-6 py-8">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <h1 className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <Music2Icon className="size-5 text-primary" aria-hidden="true" />
              <T>Music</T>
            </h1>
            <p className="text-xs text-muted-foreground">
              <T>
                Native macOS Spotify controller, project soundtracks, listening stats, and s19
                Wrapped.
              </T>
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="xs"
              variant="outline"
              disabled={!environmentId || busy || statsLoading}
              onClick={() => {
                if (!environmentId) return;
                void refreshPlayback(environmentId);
                void loadStats();
              }}
            >
              <RefreshCwIcon className="size-3.5" aria-hidden="true" />
              {gt`Refresh`}
            </Button>
          </div>
        </header>

        <div
          role="tablist"
          aria-label={gt`Music sections`}
          className="inline-flex w-fit rounded-lg border border-border/60 bg-muted/40 p-0.5"
        >
          {(
            [
              { id: "player", label: gt`Now playing`, icon: Disc3Icon },
              { id: "playlists", label: gt`Playlists`, icon: ListMusicIcon },
              { id: "stats", label: gt`Project stats`, icon: Music2Icon },
              { id: "wrapped", label: gt`s19 Wrapped`, icon: AwardIcon },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === "player" ? (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-5 rounded-xl border border-border/60 bg-card/40 p-5">
              {!playback?.supported ? (
                <p className="text-sm text-muted-foreground">
                  <T>Native Spotify playback control requires a macOS host environment.</T>
                </p>
              ) : !playback.appRunning || !playback.trackName ? (
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-sm font-medium text-foreground">
                      <T>Spotify is not playing right now</T>
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      <T>Open Spotify on your Mac or launch a playlist from the Playlists tab.</T>
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!environmentId || busy}
                    onClick={() => {
                      if (environmentId) void control(environmentId, { action: "play" });
                    }}
                  >
                    <PlayIcon className="size-3.5" aria-hidden="true" />
                    {gt`Resume Spotify`}
                  </Button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-5">
                    {playback.artworkUrl ? (
                      <img
                        src={playback.artworkUrl}
                        alt={playback.album ?? playback.trackName}
                        className="size-24 shrink-0 rounded-xl border border-border/60 object-cover shadow-sm"
                      />
                    ) : (
                      <div className="flex size-24 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-muted text-muted-foreground">
                        <Music2Icon className="size-8" aria-hidden="true" />
                      </div>
                    )}

                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <span className="text-base font-semibold text-foreground">
                        {playback.trackName}
                      </span>
                      <span className="text-sm text-muted-foreground">{playback.artist}</span>
                      {playback.album ? (
                        <span className="text-xs text-muted-foreground/80">{playback.album}</span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button
                        size="icon-sm"
                        variant="outline"
                        disabled={!environmentId || busy}
                        aria-label={gt`Previous track`}
                        onClick={() => {
                          if (environmentId) void control(environmentId, { action: "previous" });
                        }}
                      >
                        <SkipBackIcon className="size-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="default"
                        disabled={!environmentId || busy}
                        aria-label={playback.playing ? gt`Pause Spotify` : gt`Play Spotify`}
                        onClick={() => {
                          if (environmentId) void control(environmentId, { action: "toggle" });
                        }}
                      >
                        {playback.playing ? (
                          <PauseIcon className="size-4" />
                        ) : (
                          <PlayIcon className="size-4" />
                        )}
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="outline"
                        disabled={!environmentId || busy}
                        aria-label={gt`Next track`}
                        onClick={() => {
                          if (environmentId) void control(environmentId, { action: "next" });
                        }}
                      >
                        <SkipForwardIcon className="size-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(1, playback.durationSec)}
                      value={playback.positionSec}
                      aria-label={gt`Track position`}
                      onChange={(event) => {
                        if (environmentId) {
                          void control(environmentId, {
                            action: "seek",
                            value: Number(event.target.value),
                          });
                        }
                      }}
                      className="h-1.5 w-full cursor-pointer accent-primary"
                    />
                    <div className="flex items-center justify-between font-mono text-2xs text-muted-foreground tabular-nums">
                      <span>{formatClock(playback.positionSec)}</span>
                      <span>{Math.round(progressPercent)}%</span>
                      <span>{formatClock(playback.durationSec)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 border-t border-border/60 pt-4">
                    <Volume2Icon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={playback.volume}
                      aria-label={gt`Spotify volume`}
                      onChange={(event) => {
                        if (environmentId) {
                          void control(environmentId, {
                            action: "setVolume",
                            value: Number(event.target.value),
                          });
                        }
                      }}
                      className="h-1.5 w-44 cursor-pointer accent-primary"
                    />
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {playback.volume}%
                    </span>
                  </div>
                </>
              )}
            </section>

            <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground">
                    <T>Auto-duck Spotify on turn completion</T>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <T>
                      Briefly lowers Spotify volume when a thread finishes and plays its completion
                      chime.
                    </T>
                  </span>
                </div>
                <Switch
                  checked={autoDuck}
                  onCheckedChange={setAutoDuck}
                  aria-label={gt`Auto-duck Spotify on turn completion`}
                />
              </div>

              <div className="flex items-center justify-between gap-4 border-t border-border/60 pt-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium text-foreground">
                    <T>Sidebar mini-player</T>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    <T>
                      Show compact Spotify controls in the left sidebar while Spotify is running.
                    </T>
                  </span>
                </div>
                <Switch
                  checked={showMiniPlayer}
                  onCheckedChange={setShowMiniPlayer}
                  aria-label={gt`Sidebar mini-player`}
                />
              </div>
            </section>
          </div>
        ) : null}

        {activeTab === "playlists" ? (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5">
              <h2 className="text-sm font-medium text-foreground">
                <T>Project soundtracks</T>
              </h2>
              {projectPlaylists.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  <T>
                    Link a Spotify playlist URI inside any project's Aesthetics settings to launch
                    it here in one click.
                  </T>
                </p>
              ) : (
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {projectPlaylists.map((entry) => (
                    <div
                      key={entry.projectId}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/60 px-3 py-2.5"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium text-foreground">
                          {entry.projectName}
                        </span>
                        <span className="truncate font-mono text-2xs text-muted-foreground">
                          {entry.uri}
                        </span>
                      </div>
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={!environmentId || busy}
                        onClick={() => {
                          if (environmentId) {
                            void control(environmentId, { action: "playUri", uri: entry.uri });
                          }
                        }}
                      >
                        <PlayIcon className="size-3" aria-hidden="true" />
                        {gt`Play`}
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5">
              <h2 className="text-sm font-medium text-foreground">
                <T>Saved Spotify playlists</T>
              </h2>
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  addSavedPlaylist(playlistName, playlistUri);
                  setPlaylistName("");
                  setPlaylistUri("");
                }}
              >
                <div className="min-w-40 flex-1">
                  <Input
                    size="sm"
                    value={playlistName}
                    onChange={(event) => setPlaylistName(event.target.value)}
                    placeholder={gt`Playlist name (e.g. Deep Focus)`}
                  />
                </div>
                <div className="min-w-56 flex-2">
                  <Input
                    size="sm"
                    value={playlistUri}
                    onChange={(event) => setPlaylistUri(event.target.value)}
                    placeholder={gt`spotify:playlist:... or https://open.spotify.com/...`}
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  variant="outline"
                  disabled={!playlistName.trim() || !playlistUri.trim()}
                >
                  <PlusIcon className="size-3.5" aria-hidden="true" />
                  {gt`Save`}
                </Button>
              </form>

              {savedPlaylists.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  <T>
                    No saved playlists yet. Paste any Spotify playlist, album, or track link above.
                  </T>
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {savedPlaylists.map((playlist) => (
                    <div
                      key={playlist.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/60 bg-background/60 px-3 py-2"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-sm font-medium text-foreground">
                          {playlist.name}
                        </span>
                        <span className="truncate font-mono text-2xs text-muted-foreground">
                          {playlist.uri}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={!environmentId || busy}
                          onClick={() => {
                            if (environmentId) {
                              void control(environmentId, {
                                action: "playUri",
                                uri: playlist.uri,
                              });
                            }
                          }}
                        >
                          <PlayIcon className="size-3" aria-hidden="true" />
                          {gt`Play`}
                        </Button>
                        <SharedTooltipTrigger
                          render={
                            <Button
                              size="icon-micro"
                              variant="ghost-muted"
                              aria-label={gt`Remove playlist`}
                              onClick={() => removeSavedPlaylist(playlist.id)}
                            />
                          }
                          label={gt`Remove playlist`}
                        >
                          <Trash2Icon className="size-3.5" />
                        </SharedTooltipTrigger>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : null}

        {activeTab === "stats" ? (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="radiogroup"
                aria-label={gt`Stats time range`}
                className="inline-flex rounded-lg border border-border/60 bg-muted/40 p-0.5"
              >
                {(
                  [
                    { id: "7d", label: gt`7 days` },
                    { id: "30d", label: gt`30 days` },
                    { id: "all", label: gt`All time` },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={range === option.id}
                    onClick={() => setRange(option.id)}
                    className={cn(
                      "cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                      range === option.id
                        ? "bg-background text-foreground shadow-xs"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {hiddenProjectIds.length > 0 ? (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    onClick={() => setShowHiddenProjects((current) => !current)}
                  >
                    {showHiddenProjects ? (
                      <EyeOffIcon className="size-3.5" aria-hidden="true" />
                    ) : (
                      <EyeIcon className="size-3.5" aria-hidden="true" />
                    )}
                    {showHiddenProjects
                      ? gt`Hide hidden projects`
                      : gt`Show hidden (${{ count: hiddenProjectIds.length }})`}
                  </Button>
                ) : null}

                {stats && stats.allProjects.length > 0 ? (
                  <Button
                    size="xs"
                    variant="ghost-muted"
                    onClick={() => {
                      if (!environmentId) return;
                      void clearMusicStats(environmentId).then(() => loadStats());
                    }}
                  >
                    <Trash2Icon className="size-3.5" aria-hidden="true" />
                    {gt`Clear history`}
                  </Button>
                ) : null}
              </div>
            </div>

            <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-medium text-foreground">
                  <T>Listening time by project</T>
                </h2>
                {stats ? (
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {formatListeningDuration(stats.totalSeconds)}
                  </span>
                ) : null}
              </div>

              {visibleProjectStats.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  <T>
                    Play music on Spotify while working in threads and your per-project listening
                    stats will appear here.
                  </T>
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {visibleProjectStats.map((project) => {
                    const isHidden = hiddenSet.has(project.projectId);
                    const share =
                      stats && stats.totalSeconds > 0 && !isHidden
                        ? Math.max(4, Math.round((project.totalSeconds / stats.totalSeconds) * 100))
                        : 0;
                    return (
                      <div
                        key={project.projectId}
                        className={cn(
                          "flex flex-col gap-1.5 rounded-lg border border-border/60 bg-background/60 px-3 py-2.5",
                          isHidden && "opacity-60",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate text-sm font-medium text-foreground">
                              {project.projectName}
                            </span>
                            <span className="truncate text-xs text-muted-foreground">
                              {project.topTrack
                                ? gt`Top track: ${{ track: project.topTrack }}`
                                : gt`${{ count: project.trackCount }} tracks`}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="font-mono text-xs font-medium text-foreground tabular-nums">
                              {formatListeningDuration(project.totalSeconds)}
                            </span>
                            <SharedTooltipTrigger
                              render={
                                <Button
                                  size="icon-micro"
                                  variant="ghost-muted"
                                  aria-label={
                                    isHidden
                                      ? gt`Show project in stats`
                                      : gt`Hide project from stats`
                                  }
                                  onClick={() => toggleHideProjectStat(project.projectId)}
                                />
                              }
                              label={
                                isHidden ? gt`Show project in stats` : gt`Hide project from stats`
                              }
                            >
                              {isHidden ? (
                                <EyeIcon className="size-3.5" />
                              ) : (
                                <EyeOffIcon className="size-3.5" />
                              )}
                            </SharedTooltipTrigger>
                          </div>
                        </div>
                        {!isHidden ? (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className="h-full rounded-full bg-primary/80"
                              style={{ width: `${Math.min(100, share)}%` }}
                            />
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {stats && stats.topTracks.length > 0 ? (
              <section className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card/40 p-5">
                <h2 className="text-sm font-medium text-foreground">
                  <T>Top coding tracks</T>
                </h2>
                <div className="flex flex-col gap-1.5">
                  {stats.topTracks.slice(0, 8).map((track, index) => (
                    <div
                      key={track.trackId}
                      className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 text-xs hover:bg-accent/50"
                    >
                      <span className="w-5 shrink-0 font-mono text-muted-foreground tabular-nums">
                        {index + 1}.
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-foreground">
                          {track.trackName}
                        </span>
                        <span className="truncate text-muted-foreground">{track.artist}</span>
                      </div>
                      <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
                        {formatListeningDuration(track.totalSeconds)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}

        {activeTab === "wrapped" ? (
          <section className="flex flex-col gap-5 rounded-xl border border-border/70 bg-card/50 p-6">
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium uppercase tracking-wider text-primary">
                <T>s19 Wrapped</T>
              </span>
              <h2 className="text-xl font-semibold text-foreground">
                <T>Your coding soundtrack and sessions</T>
              </h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/70 p-4">
                <span className="text-xs text-muted-foreground">
                  <T>Music listened</T>
                </span>
                <span className="text-2xl font-semibold text-foreground tabular-nums">
                  {formatListeningDuration(stats?.totalSeconds ?? 0)}
                </span>
              </div>

              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/70 p-4">
                <span className="text-xs text-muted-foreground">
                  <T>Active projects</T>
                </span>
                <span className="text-2xl font-semibold text-foreground tabular-nums">
                  {projects.length}
                </span>
              </div>

              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/70 p-4">
                <span className="text-xs text-muted-foreground">
                  <T>Threads tracked</T>
                </span>
                <span className="text-2xl font-semibold text-foreground tabular-nums">
                  {threadShells.length}
                </span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/70 p-4">
                <span className="text-xs text-muted-foreground">
                  <T>#1 Project soundtrack</T>
                </span>
                <span className="truncate text-sm font-semibold text-foreground">
                  {topProject ? topProject.projectName : gt`No sessions yet`}
                </span>
                {topProject ? (
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {formatListeningDuration(topProject.totalSeconds)}
                  </span>
                ) : null}
              </div>

              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/70 p-4">
                <span className="text-xs text-muted-foreground">
                  <T>#1 Track</T>
                </span>
                <span className="truncate text-sm font-semibold text-foreground">
                  {topTrack ? topTrack.trackName : gt`No tracks yet`}
                </span>
                {topTrack ? (
                  <span className="truncate text-xs text-muted-foreground">{topTrack.artist}</span>
                ) : null}
              </div>

              <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/70 p-4">
                <span className="text-xs text-muted-foreground">
                  <T>#1 Artist</T>
                </span>
                <span className="truncate text-sm font-semibold text-foreground">
                  {topArtist ? topArtist.artist : gt`No artists yet`}
                </span>
                {topArtist ? (
                  <span className="text-xs text-muted-foreground">
                    <T>
                      <Var>{formatListeningDuration(topArtist.totalSeconds)}</Var> played
                    </T>
                  </span>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
