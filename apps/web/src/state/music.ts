import { createEnvironmentRpcCommand, runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  type EnvironmentId,
  type MusicControlInput,
  type MusicPlaybackState,
  type MusicRecordListeningInput,
  type MusicStatsQueryInput,
  type MusicStatsSummary,
  WS_METHODS,
} from "@t3tools/contracts";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";

const musicGetStateCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "music:getState",
  tag: WS_METHODS.musicGetState,
});

const musicControlCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "music:control",
  tag: WS_METHODS.musicControl,
});

const musicRecordListeningCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "music:recordListening",
  tag: WS_METHODS.musicRecordListening,
});

const musicGetStatsCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "music:getStats",
  tag: WS_METHODS.musicGetStats,
});

const musicClearStatsCommand = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "music:clearStats",
  tag: WS_METHODS.musicClearStats,
});

export async function fetchMusicPlaybackState(
  environmentId: EnvironmentId,
): Promise<MusicPlaybackState | null> {
  const result = await runAtomCommand(
    appAtomRegistry,
    musicGetStateCommand,
    { environmentId, input: undefined },
    { label: "music playback state", reportFailure: false },
  );
  return result._tag === "Success" ? result.value : null;
}

export async function runMusicControl(
  environmentId: EnvironmentId,
  input: MusicControlInput,
): Promise<MusicPlaybackState | null> {
  const result = await runAtomCommand(
    appAtomRegistry,
    musicControlCommand,
    { environmentId, input },
    { label: "music control", reportFailure: false },
  );
  return result._tag === "Success" ? result.value : null;
}

export async function recordMusicListening(
  environmentId: EnvironmentId,
  input: MusicRecordListeningInput,
): Promise<void> {
  await runAtomCommand(
    appAtomRegistry,
    musicRecordListeningCommand,
    { environmentId, input },
    { label: "music listening record", reportFailure: false },
  );
}

export async function fetchMusicStats(
  environmentId: EnvironmentId,
  input: MusicStatsQueryInput,
): Promise<MusicStatsSummary | null> {
  const result = await runAtomCommand(
    appAtomRegistry,
    musicGetStatsCommand,
    { environmentId, input },
    { label: "music stats", reportFailure: false },
  );
  return result._tag === "Success" ? result.value : null;
}

export async function clearMusicStats(environmentId: EnvironmentId): Promise<boolean> {
  const result = await runAtomCommand(
    appAtomRegistry,
    musicClearStatsCommand,
    { environmentId, input: undefined },
    { label: "clear music stats", reportFailure: false },
  );
  return result._tag === "Success";
}
