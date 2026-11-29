import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { formatMusicDuration } from "@t3tools/client-runtime/state/music";
import type {
  EnvironmentId,
  MusicImportedHistory,
  MusicStats,
  MusicStatsInput,
  ProjectId,
} from "@t3tools/contracts";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { readLocalApi } from "~/localApi";
import { useAtomCommand } from "~/state/use-atom-command";

import { useProject } from "~/state/entities";
import { musicEnvironment } from "~/state/music";
import { useEnvironmentQuery } from "~/state/query";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";

const STATS_RANGES: ReadonlyArray<{ days: MusicStatsInput["days"]; label: string }> = [
  { days: 1, label: msg("Today") },
  { days: 7, label: msg("7 days") },
  { days: 30, label: msg("30 days") },
  { days: 365, label: msg("Year", { $context: "past 12 months of listening" }) },
  { days: "all", label: msg("All time") },
];

export function ListeningStats({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const m = useMessages();
  const [days, setDays] = useState<MusicStatsInput["days"]>(7);
  const query = useEnvironmentQuery(musicEnvironment.stats({ environmentId, input: { days } }));
  const stats = query.data;
  return (
    <div className="flex flex-col gap-4">
      <ToggleGroup
        aria-label={gt("Stats range")}
        className="w-full *:flex-1 sm:w-md"
        variant="segmented"
        value={[String(days)]}
        onValueChange={(next) => {
          const range = STATS_RANGES.find((option) => String(option.days) === next[0]);
          if (range) setDays(range.days);
        }}
      >
        {STATS_RANGES.map((range) => (
          <Toggle key={range.days} value={String(range.days)}>
            {m(range.label)}
          </Toggle>
        ))}
      </ToggleGroup>
      {stats === null ? (
        query.error ? (
          <div className="flex items-center justify-between gap-2 py-1 text-xs text-muted-foreground">
            <span>{query.error}</span>
            <Button variant="outline" size="xs" onClick={query.refresh}>
              {gt("Retry")}
            </Button>
          </div>
        ) : (
          <div className="flex justify-center py-3">
            <Spinner />
          </div>
        )
      ) : stats.totalSec < 60 ? (
        <p className="py-2 text-sm text-muted-foreground">{gt("No listening yet")}</p>
      ) : (
        <StatsBody environmentId={environmentId} stats={stats} />
      )}
      {stats === null ? null : (
        <ImportHistory
          environmentId={environmentId}
          imported={stats.imported ?? null}
          onChanged={query.refresh}
        />
      )}
    </div>
  );
}

/** Imports Apple's privacy export; the server reads the folder, so it is a path on that Mac. */
function ImportHistory({
  environmentId,
  imported,
  onChanged,
}: {
  environmentId: EnvironmentId;
  imported: MusicImportedHistory | null;
  onChanged: () => void;
}) {
  const gt = useGT();
  const runImport = useAtomCommand(musicEnvironment.importHistory);
  const runRemove = useAtomCommand(musicEnvironment.removeImportedHistory);
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MusicImportedHistory | null>(null);
  const canPick = typeof window !== "undefined" && window.desktopBridge !== undefined;

  const importFrom = async (folder: string) => {
    if (folder.trim() === "" || busy) return;
    setBusy(true);
    setResult(null);
    const outcome = await runImport({ environmentId, input: { path: folder.trim() } });
    setBusy(false);
    if (outcome._tag !== "Success") return;
    setResult(outcome.value);
    onChanged();
  };

  const remove = async () => {
    const api = readLocalApi();
    const confirmed = api
      ? await settlePromise(() =>
          api.dialogs.confirm(gt("Remove imported Apple Music history from Listening stats?"), {
            variant: "destructive",
          }),
        )
      : null;
    if (confirmed !== null && (confirmed._tag === "Failure" || !confirmed.value)) return;
    const outcome = await runRemove({ environmentId, input: {} });
    if (outcome._tag !== "Success") return;
    setResult(null);
    onChanged();
  };

  return (
    <section className="flex flex-col gap-2 border-t border-border pt-4">
      <h3 className="text-xs font-medium text-muted-foreground">
        {gt("Import Apple Music history")}
      </h3>
      {imported ? (
        <div className="flex items-center gap-2 text-sm">
          <span className="min-w-0 flex-1">
            {gt("{plays, plural, =1 {1 play} other {{plays} plays}} imported, {first} to {last}", {
              plays: imported.plays,
              first: imported.firstDay,
              last: imported.lastDay,
            })}
          </span>
          <Button variant="ghost" size="xs" onClick={() => void remove()}>
            {gt("Remove", { $context: "remove imported history" })}
          </Button>
        </div>
      ) : null}
      <form
        className="flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void importFrom(path);
        }}
      >
        <Input
          size="sm"
          className="min-w-0 flex-1"
          value={path}
          placeholder={gt("Path to the Apple Media Services folder on this Mac")}
          aria-label={gt("Apple Music export folder")}
          onChange={(event) => setPath(event.currentTarget.value)}
        />
        <div className="flex gap-2">
          {canPick ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={async () => {
                const picked = await readLocalApi()?.dialogs.pickFolder();
                if (!picked) return;
                setPath(picked);
                void importFrom(picked);
              }}
            >
              {gt("Choose…")}
            </Button>
          ) : null}
          <Button type="submit" variant="outline" size="sm" disabled={busy || path.trim() === ""}>
            {busy ? <Spinner /> : null}
            {imported ? gt("Import again") : gt("Import", { $context: "import history" })}
          </Button>
        </div>
      </form>
      {result ? (
        <p className="text-xs text-muted-foreground" role="status">
          {gt(
            "Imported {plays, plural, =1 {1 play} other {{plays} plays}} from {first} to {last}. Skipped {skipped, plural, =1 {1 row} other {{skipped} rows}}.",
            {
              plays: result.plays,
              first: result.firstDay,
              last: result.lastDay,
              skipped: result.skipped,
            },
          )}
        </p>
      ) : null}
      <p className="text-xs text-muted-foreground">
        {gt(
          "Use the Apple Media Services export from privacy.apple.com. Importing again replaces the earlier import, and days T3 Code already recorded keep their own numbers.",
        )}
      </p>
    </section>
  );
}

function StatsBody({ environmentId, stats }: { environmentId: EnvironmentId; stats: MusicStats }) {
  const gt = useGT();
  const busiest = Math.max(...stats.days.map((day) => day.seconds), 1);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-2xl font-semibold tabular-nums">{formatMusicDuration(stats.totalSec)}</p>
      {stats.days.length > 1 ? (
        <div className="flex h-16 items-end gap-px" aria-hidden>
          {stats.days.map((day) => (
            <div
              key={day.date}
              className="min-h-px flex-1 rounded-t-sm bg-primary/70"
              style={{ height: `${(day.seconds / busiest) * 100}%` }}
            />
          ))}
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <StatsList
          title={gt("Artists")}
          rows={stats.artists.map((artist) => ({
            key: artist.name,
            label: artist.name,
            seconds: artist.seconds,
          }))}
        />
        <StatsList
          title={gt("Songs")}
          rows={stats.tracks.map((track) => ({
            key: `${track.name}\u0000${track.artist}`,
            label: track.artist ? `${track.name} · ${track.artist}` : track.name,
            seconds: track.seconds,
          }))}
        />
      </div>
      {stats.projects.length > 0 ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-medium text-muted-foreground">{gt("While agents worked")}</h3>
          <ul className="flex flex-col">
            {stats.projects.map((project) => (
              <ProjectStatRow
                key={project.projectId}
                environmentId={environmentId}
                projectId={project.projectId}
                seconds={project.seconds}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function StatsList(props: {
  title: string;
  rows: ReadonlyArray<{ key: string; label: string; seconds: number }>;
}) {
  if (props.rows.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col gap-1">
      <h3 className="text-xs font-medium text-muted-foreground">{props.title}</h3>
      <ul className="flex flex-col">
        {props.rows.map((row) => (
          <StatRow key={row.key} label={row.label} seconds={row.seconds} />
        ))}
      </ul>
    </section>
  );
}

function StatRow(props: { label: string; seconds: number }) {
  return (
    <li className="flex items-center gap-2 py-0.5 text-sm">
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {formatMusicDuration(props.seconds)}
      </span>
    </li>
  );
}

function ProjectStatRow(props: {
  environmentId: EnvironmentId;
  projectId: ProjectId;
  seconds: number;
}) {
  const gt = useGT();
  const project = useProject(scopeProjectRef(props.environmentId, props.projectId));
  return <StatRow label={project?.title ?? gt("Removed project")} seconds={props.seconds} />;
}
