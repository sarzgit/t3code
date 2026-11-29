import { useAtomValue } from "@effect/atom-react";
import {
  AuthSettingsWriteScope,
  DEFAULT_UNIFIED_SETTINGS,
  type EnvironmentId,
  type MusicAgentCue,
  type MusicPlaylistChange,
  type MusicPlaylistPreferences,
  type ServerSettings,
} from "@t3tools/contracts";
import { msg, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { updateClientSettings, useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { musicEnvironment, useMusicHostEnvironmentId, useMusicPlayerEnabled } from "~/state/music";

import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
  SettingsUnavailableGroup,
} from "../settings/settingsLayout";
import { useSearchableSetting } from "../settings/settingsSearch";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Switch } from "../ui/switch";
import { ListeningStats } from "./MusicListeningStats";

const MUSIC_AGENT_CUE_LABELS: Record<MusicAgentCue, string> = {
  "lower-volume": msg("Lower volume"),
  pause: msg("Pause", { $context: "pause music playback" }),
  off: msg("Do nothing"),
};
const MUSIC_AGENT_CUES: ReadonlyArray<MusicAgentCue> = ["lower-volume", "pause", "off"];
const DEFAULT_MUSIC_AGENT_CUE: MusicAgentCue = "lower-volume";

const EMPTY_PREFERENCES: MusicPlaylistPreferences = { pinned: [], hidden: [] };
const selectMusicAgentCue = (settings: ServerSettings | null) => settings?.musicAgentCue ?? null;
const selectPlaylistPreferences = (settings: ServerSettings | null) =>
  settings?.musicPlaylists ?? EMPTY_PREFERENCES;

export function MusicSettingsPanel() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const environmentId = useMusicHostEnvironmentId();
  const playerEnabled = useMusicPlayerEnabled();
  const unavailable =
    environmentId === null ? gt("Music needs a T3 Code server running on a Mac.") : undefined;

  return (
    <SettingsPageContainer>
      <SettingsSection id="music" title={gt("Music")}>
        <SettingsUnavailableGroup message={unavailable}>
          <SettingsRow
            {...searchableSetting("music-player")}
            devicePreference
            description={gt("Show what Music is playing at the bottom of the sidebar.")}
            resetAction={
              playerEnabled !== DEFAULT_UNIFIED_SETTINGS.musicPlayerEnabled ? (
                <SettingResetButton
                  ariaLabel={gt("Reset music player to default")}
                  onClick={() =>
                    void updateClientSettings({
                      musicPlayerEnabled: DEFAULT_UNIFIED_SETTINGS.musicPlayerEnabled,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={playerEnabled}
                disabled={environmentId === null}
                onCheckedChange={(checked) =>
                  void updateClientSettings({ musicPlayerEnabled: Boolean(checked) })
                }
                aria-label={gt("Show music player")}
              />
            }
          />
          {environmentId === null ? (
            <AgentCueRowView cue={DEFAULT_MUSIC_AGENT_CUE} disabled onChange={() => {}} />
          ) : (
            <AgentCueRow environmentId={environmentId} />
          )}
        </SettingsUnavailableGroup>
      </SettingsSection>
      {environmentId === null ? null : (
        <>
          <HiddenPlaylistsSection environmentId={environmentId} />
          <SettingsSection id="music-listening" title={gt("Listening stats")}>
            <div className="px-3 py-3 sm:px-4">
              <ListeningStats environmentId={environmentId} />
            </div>
          </SettingsSection>
        </>
      )}
    </SettingsPageContainer>
  );
}

function AgentCueRow({ environmentId }: { environmentId: EnvironmentId }) {
  const saved = useAtomValue(serverEnvironment.settingsValueAtom(environmentId), (settings) =>
    selectMusicAgentCue(settings ?? null),
  );
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  return (
    <AgentCueRowView
      cue={saved ?? DEFAULT_MUSIC_AGENT_CUE}
      disabled={saved === null || !canWrite}
      onChange={(musicAgentCue) => updateSettings({ musicAgentCue })}
    />
  );
}

function AgentCueRowView({
  cue,
  disabled,
  onChange,
}: {
  cue: MusicAgentCue;
  disabled: boolean;
  onChange: (cue: MusicAgentCue) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const searchableSetting = useSearchableSetting();
  return (
    <SettingsRow
      {...searchableSetting("music-agent-cue")}
      description={gt(
        "What Music does while an agent waits for your approval or answer. It comes back once you reply.",
      )}
      resetAction={
        !disabled && cue !== DEFAULT_MUSIC_AGENT_CUE ? (
          <SettingResetButton
            ariaLabel={gt("Reset music agent cue to default")}
            onClick={() => onChange(DEFAULT_MUSIC_AGENT_CUE)}
          />
        ) : null
      }
      control={
        <div className="w-full sm:w-40">
          <Select
            value={cue}
            disabled={disabled}
            onValueChange={(value) => {
              if (value !== null && MUSIC_AGENT_CUES.includes(value)) onChange(value);
            }}
          >
            <SelectTrigger
              size="sm"
              className="w-full min-w-0"
              aria-label={gt("When an agent needs you")}
            >
              <SelectValue>{m(MUSIC_AGENT_CUE_LABELS[cue])}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {MUSIC_AGENT_CUES.map((value) => (
                <SelectItem key={value} value={value}>
                  {m(MUSIC_AGENT_CUE_LABELS[value])}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}

/** Listing playlists asks Music, which launches it, so the list loads only when opened. */
function HiddenPlaylistsSection({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const preferences = useAtomValue(serverEnvironment.settingsValueAtom(environmentId), (settings) =>
    selectPlaylistPreferences(settings ?? null),
  );
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const [open, setOpen] = useState(false);
  const count = preferences.hidden.length;
  return (
    <SettingsSection id="music-hidden-playlists" title={gt("Hidden playlists")}>
      {count === 0 ? (
        <p className="px-3 py-3 text-sm text-muted-foreground sm:px-4">
          {gt("Playlists you remove from the sidebar list appear here.")}
        </p>
      ) : open ? (
        <HiddenPlaylistList
          environmentId={environmentId}
          hiddenIds={preferences.hidden}
          canWrite={canWrite}
        />
      ) : (
        <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
          <span className="text-sm">
            {gt("{count, plural, =1 {1 hidden playlist} other {{count} hidden playlists}}", {
              count,
            })}
          </span>
          <Button variant="outline" size="xs" onClick={() => setOpen(true)}>
            {gt("Show", { $context: "reveal a list" })}
          </Button>
        </div>
      )}
    </SettingsSection>
  );
}

export function HiddenPlaylistList({
  environmentId,
  hiddenIds,
  canWrite,
}: {
  environmentId: EnvironmentId;
  hiddenIds: ReadonlyArray<string>;
  canWrite: boolean;
}) {
  const gt = useGT();
  const query = useEnvironmentQuery(musicEnvironment.playlists({ environmentId, input: {} }));
  // setMusicPlaylists is a patch-only key, which useUpdateEnvironmentSettings treats as a
  // client setting and drops, so it goes straight to the server.
  const saveSettings = useAtomCommand(serverEnvironment.updateSettings);
  const place = (changes: ReadonlyArray<MusicPlaylistChange>) =>
    void saveSettings({ environmentId, input: { patch: { setMusicPlaylists: changes } } });
  if (query.data === null) {
    return query.error ? (
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs text-muted-foreground sm:px-4">
        <span>{query.error}</span>
        <Button variant="outline" size="xs" onClick={query.refresh}>
          {gt("Retry")}
        </Button>
      </div>
    ) : (
      <div className="flex justify-center py-3">
        <Spinner />
      </div>
    );
  }
  const hidden = new Set(hiddenIds);
  const playlists = query.data.playlists.filter((playlist) => hidden.has(playlist.id));
  const libraryIds = new Set(query.data.playlists.map((playlist) => playlist.id));
  const missing = hiddenIds.filter((id) => !libraryIds.has(id));
  return (
    <ul className="flex flex-col py-1" aria-label={gt("Hidden playlists")}>
      {playlists.map((playlist) => (
        <li key={playlist.id} className="flex items-center gap-2 px-3 py-1.5 text-sm sm:px-4">
          <span className="min-w-0 flex-1 truncate">{playlist.name}</span>
          <Button
            variant="ghost"
            size="xs"
            disabled={!canWrite}
            aria-label={gt("Restore {name}", { name: playlist.name })}
            onClick={() => place([{ id: playlist.id, placement: "listed" }])}
          >
            {gt("Restore")}
          </Button>
        </li>
      ))}
      {missing.length > 0 ? (
        <li className="flex items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground sm:px-4">
          <span className="min-w-0 flex-1">
            {gt(
              "{count, plural, =1 {1 hidden playlist is no longer in your library.} other {{count} hidden playlists are no longer in your library.}}",
              { count: missing.length },
            )}
          </span>
          <Button
            variant="ghost"
            size="xs"
            disabled={!canWrite}
            onClick={() => place(missing.map((id) => ({ id, placement: "listed" as const })))}
          >
            {gt("Clear", { $context: "forget removed playlists" })}
          </Button>
        </li>
      ) : null}
    </ul>
  );
}
