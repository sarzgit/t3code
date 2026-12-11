import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthSettingsWriteScope,
  CUSTOM_MEDIA_AUDIO_MIME_TYPES,
  CUSTOM_MEDIA_MAX_AUDIO_BYTES,
  type EnvironmentId,
  type ProjectId,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { MusicIcon, RotateCcwIcon, Trash2Icon, UploadIcon, Volume2Icon } from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";

import { cn } from "~/lib/utils";
import {
  customMediaDeleteCommand,
  customMediaListQuery,
  customMediaUploadCommand,
  evictCustomMediaBlobUrl,
  readFileAsBase64,
  refreshCustomMediaList,
} from "../../state/customMedia";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  PROJECT_ACCENT_SWATCHES,
  scopedProjectAestheticKey,
  useThreadAestheticsStore,
} from "../../threadAestheticsStore";
import { ThreadBackgroundEditor } from "../chat/ThreadBackgroundEditor";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toastManager } from "../ui/toast";
import { SettingsRow, SettingsSection } from "./settingsLayout";

const ACCEPTED_AUDIO_TYPES = CUSTOM_MEDIA_AUDIO_MIME_TYPES.join(",");

export function ProjectAestheticsSettings(props: {
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
}) {
  const gt = useGT();
  const projectKey = scopedProjectAestheticKey(props.environmentId, props.projectId);
  const preset = useThreadAestheticsStore((state) => state.projectAesthetics[projectKey] ?? null);
  const patchProjectAesthetic = useThreadAestheticsStore((state) => state.patchProjectAesthetic);
  const clearMediaReferences = useThreadAestheticsStore((state) => state.clearMediaReferences);

  const [hexDraft, setHexDraft] = useState(preset?.accentColor ?? "");
  const [spotifyDraft, setSpotifyDraft] = useState(preset?.spotifyPlaylistUri ?? "");
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const canManageMedia = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const audioList = useEnvironmentQuery(
    customMediaListQuery({ environmentId: props.environmentId, input: { kind: "audio" } }),
  );
  const uploadMedia = useAtomCommand(customMediaUploadCommand, { reportFailure: false });
  const deleteMedia = useAtomCommand(customMediaDeleteCommand, { reportFailure: false });

  const audioItems = audioList.data?.items ?? [];

  const applyAccent = (hex: string | undefined) => {
    patchProjectAesthetic(projectKey, { accentColor: hex });
    setHexDraft(hex ?? "");
  };

  const handleAudioUpload = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > CUSTOM_MEDIA_MAX_AUDIO_BYTES) {
      toastManager.add({
        type: "warning",
        title: gt`Audio file is too large`,
        description: gt`Choose an audio file under 5 MB.`,
      });
      return;
    }
    setUploadingAudio(true);
    void settlePromise(() => readFileAsBase64(file)).then(async (encoded) => {
      if (encoded._tag === "Failure") {
        setUploadingAudio(false);
        toastManager.add({ type: "error", title: gt`Could not read audio file` });
        return;
      }
      const uploaded = await uploadMedia({
        environmentId: props.environmentId,
        input: {
          kind: "audio",
          name: file.name,
          mimeType: file.type || "audio/mpeg",
          dataBase64: encoded.value,
        },
      });
      setUploadingAudio(false);
      if (uploaded._tag === "Failure") {
        if (!isAtomCommandInterrupted(uploaded)) {
          const error = squashAtomCommandFailure(uploaded);
          toastManager.add({
            type: "error",
            title: gt`Upload failed`,
            description: error instanceof Error ? error.message : gt`Could not save audio file.`,
          });
        }
        return;
      }
      refreshCustomMediaList(props.environmentId);
      patchProjectAesthetic(projectKey, { notificationSoundMediaId: uploaded.value.id });
      toastManager.add({ type: "success", title: gt`Custom sound uploaded` });
    });
  };

  return (
    <SettingsSection title={gt`Project Aesthetics & Vibe`}>
      <SettingsRow
        title={gt`Project accent color`}
        description={gt`Tints this project's active columns, send button, and focus indicators.`}
        control={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex items-center gap-1.5">
              {PROJECT_ACCENT_SWATCHES.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  aria-label={gt`Set accent color ${{ color: swatch.hex }}`}
                  onClick={() => applyAccent(swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={cn(
                    "size-5 cursor-pointer rounded-full border-2 transition-transform hover:scale-110",
                    preset?.accentColor?.toLowerCase() === swatch.hex
                      ? "border-foreground ring-2 ring-ring/50"
                      : "border-transparent",
                  )}
                />
              ))}
            </div>
            <div className="w-24">
              <Input
                size="compact"
                font="mono"
                placeholder="#ef4444"
                value={hexDraft}
                onChange={(event) => {
                  const next = event.target.value;
                  setHexDraft(next);
                  if (/^#[0-9a-fA-F]{6}$/.test(next.trim())) {
                    patchProjectAesthetic(projectKey, { accentColor: next.trim() });
                  }
                }}
              />
            </div>
            {preset?.accentColor ? (
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Reset project accent color`}
                onClick={() => applyAccent(undefined)}
              >
                <RotateCcwIcon />
              </Button>
            ) : null}
          </div>
        }
      />

      <SettingsRow
        title={gt`Default thread background`}
        description={gt`Applied to all threads in this project unless a thread sets its own background.`}
      >
        <div className="pt-2">
          <ThreadBackgroundEditor
            environmentId={props.environmentId}
            value={preset?.background ?? null}
            inheritedLabel={
              preset?.background ? gt`Project preset` : gt`Inherits global thread background`
            }
            onChange={(next) =>
              patchProjectAesthetic(projectKey, { background: next ?? undefined })
            }
          />
        </div>
      </SettingsRow>

      <SettingsRow
        title={gt`Spotify vibe playlist`}
        description={gt`Optional Spotify playlist URI or link associated with this project.`}
        control={
          <div className="flex w-full max-w-xs items-center gap-1.5">
            <MusicIcon className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <Input
                size="compact"
                placeholder="spotify:playlist:..."
                value={spotifyDraft}
                onChange={(event) => setSpotifyDraft(event.target.value)}
                onBlur={() =>
                  patchProjectAesthetic(projectKey, {
                    spotifyPlaylistUri: spotifyDraft.trim() || undefined,
                  })
                }
              />
            </div>
          </div>
        }
      />

      <SettingsRow
        title={gt`Custom turn-complete sound`}
        description={gt`Upload or select a custom audio chime for this project's completed turns.`}
      >
        <div className="flex flex-col gap-2 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={audioInputRef}
              type="file"
              accept={ACCEPTED_AUDIO_TYPES}
              className="hidden"
              onChange={handleAudioUpload}
            />
            <Button
              size="xs"
              variant="secondary"
              disabled={!canManageMedia || uploadingAudio}
              onClick={() => audioInputRef.current?.click()}
            >
              <UploadIcon />
              <span>{uploadingAudio ? gt`Uploading...` : gt`Upload audio`}</span>
            </Button>
            {preset?.notificationSoundMediaId ? (
              <Button
                size="xs"
                variant="ghost-muted"
                onClick={() =>
                  patchProjectAesthetic(projectKey, { notificationSoundMediaId: undefined })
                }
              >
                <RotateCcwIcon />
                <span>
                  <T>Use default chime</T>
                </span>
              </Button>
            ) : null}
          </div>
          {audioItems.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {audioItems.map((item) => {
                const selected = preset?.notificationSoundMediaId === item.id;
                return (
                  <div
                    key={item.id}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs",
                      selected
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-secondary/40 text-muted-foreground",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        patchProjectAesthetic(projectKey, { notificationSoundMediaId: item.id })
                      }
                      className="inline-flex cursor-pointer items-center gap-1.5"
                    >
                      <Volume2Icon className="size-3.5" />
                      <span className="max-w-36 truncate">{item.name}</span>
                    </button>
                    {canManageMedia ? (
                      <Button
                        size="icon-micro"
                        variant="ghost-destructive"
                        aria-label={gt`Delete audio ${{ name: item.name }}`}
                        onClick={() => {
                          void deleteMedia({
                            environmentId: props.environmentId,
                            input: { id: item.id },
                          }).then((res) => {
                            if (res._tag === "Success") {
                              evictCustomMediaBlobUrl(props.environmentId, item.id);
                              clearMediaReferences(item.id);
                              refreshCustomMediaList(props.environmentId);
                            }
                          });
                        }}
                      >
                        <Trash2Icon />
                      </Button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </SettingsRow>
    </SettingsSection>
  );
}
