import {
  isAtomCommandInterrupted,
  settlePromise,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  AuthSettingsWriteScope,
  CUSTOM_MEDIA_IMAGE_MIME_TYPES,
  CUSTOM_MEDIA_MAX_IMAGE_BYTES,
  type CustomMediaId,
  type CustomMediaItem,
  type EnvironmentId,
} from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { ImageIcon, RotateCcwIcon, Trash2Icon, UploadIcon } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { cn } from "~/lib/utils";
import {
  customMediaDeleteCommand,
  customMediaListQuery,
  customMediaUploadCommand,
  evictCustomMediaBlobUrl,
  getCachedCustomMediaBlobUrl,
  loadCustomMediaBlobUrl,
  readFileAsBase64,
  refreshCustomMediaList,
} from "../../state/customMedia";
import { useEnvironmentQuery } from "../../state/query";
import { useEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  DEFAULT_THREAD_BACKGROUND,
  useThreadAestheticsStore,
  type ThreadBackgroundConfig,
  type ThreadBackgroundFit,
  type ThreadBackgroundPosition,
} from "../../threadAestheticsStore";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Switch } from "../ui/switch";
import { toastManager } from "../ui/toast";
import { useMatchedBackgroundTheme } from "./ThreadBackgroundBackdrop";

const ACCEPTED_IMAGE_TYPES = CUSTOM_MEDIA_IMAGE_MIME_TYPES.join(",");

function MediaGalleryThumbnail(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CustomMediaItem;
  readonly selected: boolean;
  readonly canDelete: boolean;
  readonly onSelect: () => void;
  readonly onDelete: () => void;
}) {
  const gt = useGT();
  const cached = getCachedCustomMediaBlobUrl(props.environmentId, props.item.id);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const resolvedUrl = cached ?? loadedUrl;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads signed image asset into a cached blob URL for thumbnail preview
  useEffect(() => {
    if (cached !== null) return;
    let cancelled = false;
    void loadCustomMediaBlobUrl(props.environmentId, props.item.id).then((url) => {
      if (!cancelled && url !== null) setLoadedUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [cached, props.environmentId, props.item.id]);

  return (
    <div
      className={cn(
        "group relative aspect-video overflow-hidden rounded-md border bg-secondary transition-colors",
        props.selected ? "border-primary ring-1 ring-primary" : "border-border hover:border-ring",
      )}
    >
      <button
        type="button"
        onClick={props.onSelect}
        aria-label={gt`Use background ${{ name: props.item.name }}`}
        className="size-full cursor-pointer"
      >
        {resolvedUrl ? (
          <img src={resolvedUrl} alt={props.item.name} className="size-full object-cover" />
        ) : (
          <div className="flex size-full items-center justify-center">
            <ImageIcon className="size-4 text-muted-foreground" />
          </div>
        )}
      </button>
      {props.canDelete ? (
        <div className="absolute top-1 right-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
          <Button
            variant="media-close"
            size="icon-micro"
            aria-label={gt`Delete image ${{ name: props.item.name }}`}
            onClick={props.onDelete}
          >
            <Trash2Icon />
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function ThreadBackgroundEditor(props: {
  readonly environmentId: EnvironmentId | null;
  readonly value: ThreadBackgroundConfig | null;
  readonly inheritedLabel?: string | null | undefined;
  readonly onChange: (next: ThreadBackgroundConfig | null) => void;
}) {
  const gt = useGT();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [urlDraft, setUrlDraft] = useState(props.value?.imageUrl ?? "");
  const [uploading, setUploading] = useState(false);

  const canManageMedia = useEnvironmentScope(props.environmentId, AuthSettingsWriteScope);
  const mediaList = useEnvironmentQuery(
    props.environmentId
      ? customMediaListQuery({ environmentId: props.environmentId, input: { kind: "image" } })
      : null,
  );
  const uploadMedia = useAtomCommand(customMediaUploadCommand, { reportFailure: false });
  const deleteMedia = useAtomCommand(customMediaDeleteCommand, { reportFailure: false });
  const clearMediaReferences = useThreadAestheticsStore((state) => state.clearMediaReferences);

  const active = props.value;
  const items = mediaList.data?.items ?? [];
  const { seed: matchedSeed } = useMatchedBackgroundTheme(props.environmentId, active);

  const updateCurrent = (patch: Partial<ThreadBackgroundConfig>) => {
    const base = active ?? DEFAULT_THREAD_BACKGROUND;
    props.onChange({
      ...base,
      ...patch,
    });
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !props.environmentId) return;
    if (file.size > CUSTOM_MEDIA_MAX_IMAGE_BYTES) {
      toastManager.add({
        type: "warning",
        title: gt`Image is too large`,
        description: gt`Choose an image under 12 MB.`,
      });
      return;
    }
    const envId = props.environmentId;
    setUploading(true);
    void settlePromise(() => readFileAsBase64(file)).then(async (encoded) => {
      if (encoded._tag === "Failure") {
        setUploading(false);
        toastManager.add({ type: "error", title: gt`Could not read image file` });
        return;
      }
      const uploaded = await uploadMedia({
        environmentId: envId,
        input: {
          kind: "image",
          name: file.name,
          mimeType: file.type || "image/png",
          dataBase64: encoded.value,
        },
      });
      setUploading(false);
      if (uploaded._tag === "Failure") {
        if (!isAtomCommandInterrupted(uploaded)) {
          const error = squashAtomCommandFailure(uploaded);
          toastManager.add({
            type: "error",
            title: gt`Upload failed`,
            description: error instanceof Error ? error.message : gt`Could not save image.`,
          });
        }
        return;
      }
      refreshCustomMediaList(envId);
      const base = active ?? DEFAULT_THREAD_BACKGROUND;
      props.onChange({
        ...base,
        mediaId: uploaded.value.id,
        imageUrl: undefined,
      });
      setUrlDraft("");
      toastManager.add({
        type: "success",
        title: gt`Background uploaded`,
      });
    });
  };

  const handleDeleteMedia = (mediaId: CustomMediaId) => {
    if (!props.environmentId) return;
    const envId = props.environmentId;
    void deleteMedia({
      environmentId: envId,
      input: { id: mediaId },
    }).then((result) => {
      if (result._tag === "Failure") {
        if (!isAtomCommandInterrupted(result)) {
          toastManager.add({ type: "error", title: gt`Could not delete image` });
        }
        return;
      }
      evictCustomMediaBlobUrl(envId, mediaId);
      clearMediaReferences(mediaId);
      refreshCustomMediaList(envId);
    });
  };

  const handleApplyUrl = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = urlDraft.trim();
    if (!trimmed) return;
    const base = active ?? DEFAULT_THREAD_BACKGROUND;
    props.onChange({
      ...base,
      imageUrl: trimmed,
      mediaId: undefined,
    });
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES}
            className="hidden"
            onChange={handleFileChange}
          />
          <Button
            size="xs"
            variant="secondary"
            disabled={!props.environmentId || !canManageMedia || uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon />
            <span>{uploading ? gt`Uploading...` : gt`Upload image`}</span>
          </Button>
          {active ? (
            <Button size="xs" variant="ghost-muted" onClick={() => props.onChange(null)}>
              <RotateCcwIcon />
              <span>
                <T>Clear</T>
              </span>
            </Button>
          ) : null}
        </div>
        {props.inheritedLabel ? (
          <span className="text-2xs text-muted-foreground">{props.inheritedLabel}</span>
        ) : null}
      </div>

      <form onSubmit={handleApplyUrl} className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
          <Input
            size="compact"
            placeholder={gt`Or paste image URL...`}
            value={urlDraft}
            onChange={(event) => setUrlDraft(event.target.value)}
          />
        </div>
        <Button type="submit" size="compact" variant="outline" disabled={!urlDraft.trim()}>
          <T>Apply</T>
        </Button>
      </form>

      {props.environmentId && items.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">
            <T>Saved gallery</T>
          </span>
          <div className="grid max-h-36 grid-cols-3 gap-1.5 overflow-y-auto">
            {items.map((item) => (
              <MediaGalleryThumbnail
                key={item.id}
                environmentId={props.environmentId!}
                item={item}
                selected={active?.mediaId === item.id}
                canDelete={canManageMedia}
                onSelect={() => {
                  const base = active ?? DEFAULT_THREAD_BACKGROUND;
                  props.onChange({ ...base, mediaId: item.id, imageUrl: undefined });
                  setUrlDraft("");
                }}
                onDelete={() => handleDeleteMedia(item.id)}
              />
            ))}
          </div>
        </div>
      ) : null}

      {active ? (
        <div className="flex flex-col gap-2.5 border-t border-border/60 pt-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                <T>Match theme to image</T>
              </span>
              {active.matchTheme !== false && matchedSeed ? (
                <span className="inline-flex items-center gap-1" aria-hidden="true">
                  <span
                    className="size-3 rounded-full border border-border/80"
                    style={{ backgroundColor: matchedSeed.backgroundHex }}
                  />
                  <span
                    className="size-3 rounded-full border border-border/80"
                    style={{ backgroundColor: matchedSeed.accentHex }}
                  />
                </span>
              ) : null}
            </div>
            <Switch
              size="sm"
              checked={active.matchTheme !== false}
              onCheckedChange={(checked) => updateCurrent({ matchTheme: checked })}
              aria-label={gt`Match theme to image`}
            />
          </div>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                <T>Image opacity</T>
              </span>
              <span className="font-mono text-2xs tabular-nums">
                {Math.round(active.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              value={Math.round(active.opacity * 100)}
              onChange={(event) => updateCurrent({ opacity: Number(event.target.value) / 100 })}
              className="h-1.5 w-full cursor-pointer accent-primary"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                <T>Blur</T>
              </span>
              <span className="font-mono text-2xs tabular-nums">
                <T>
                  <Var>{active.blurPx}</Var>px
                </T>
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={24}
              value={active.blurPx}
              onChange={(event) => updateCurrent({ blurPx: Number(event.target.value) })}
              className="h-1.5 w-full cursor-pointer accent-primary"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                <T>Readability dim</T>
              </span>
              <span className="font-mono text-2xs tabular-nums">
                {Math.round(active.dimOpacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={90}
              value={Math.round(active.dimOpacity * 100)}
              onChange={(event) => updateCurrent({ dimOpacity: Number(event.target.value) / 100 })}
              className="h-1.5 w-full cursor-pointer accent-primary"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-1">
              {(["cover", "contain"] as ReadonlyArray<ThreadBackgroundFit>).map((fit) => (
                <Button
                  key={fit}
                  size="micro"
                  variant={active.fit === fit ? "secondary" : "ghost-muted"}
                  onClick={() => updateCurrent({ fit })}
                >
                  {fit === "cover" ? gt`Cover` : gt`Contain`}
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {(["top", "center", "bottom"] as ReadonlyArray<ThreadBackgroundPosition>).map(
                (position) => (
                  <Button
                    key={position}
                    size="micro"
                    variant={active.position === position ? "secondary" : "ghost-muted"}
                    onClick={() => updateCurrent({ position })}
                  >
                    {position === "top" ? gt`Top` : position === "center" ? gt`Center` : gt`Bottom`}
                  </Button>
                ),
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ThreadBackgroundPopover(props: {
  readonly environmentId: EnvironmentId;
  readonly threadKey: string;
  readonly compact?: boolean | undefined;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const threadBackground = useThreadAestheticsStore(
    (state) => state.threadBackgrounds[props.threadKey] ?? null,
  );
  const setThreadBackground = useThreadAestheticsStore((state) => state.setThreadBackground);

  const label = gt`Thread background`;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        render={
          <span className="inline-flex shrink-0 [-webkit-app-region:no-drag]">
            <PopoverTrigger
              render={
                <Button
                  variant={threadBackground ? "secondary" : "ghost-muted"}
                  size={props.compact ? "icon-micro" : "icon-xs"}
                  aria-label={label}
                >
                  <ImageIcon />
                </Button>
              }
            />
          </span>
        }
        label={label}
        side="bottom"
      />
      <PopoverPopup width="md" padding="compact" align="end">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-foreground">
            <T>Thread Background</T>
          </span>
          <ThreadBackgroundEditor
            environmentId={props.environmentId}
            value={threadBackground}
            inheritedLabel={
              threadBackground ? gt`Thread override` : gt`Inherits project or global default`
            }
            onChange={(next) => setThreadBackground(props.threadKey, next)}
          />
        </div>
      </PopoverPopup>
    </Popover>
  );
}
