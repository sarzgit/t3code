import { CustomMediaId, EnvironmentId, ProjectId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_THREAD_BACKGROUND,
  resolveEffectiveThreadAesthetics,
  scopedProjectAestheticKey,
  useThreadAestheticsStore,
} from "./threadAestheticsStore";

const ENV = EnvironmentId.make("env-1");
const PROJ = ProjectId.make("proj-1");
const PROJECT_KEY = scopedProjectAestheticKey(ENV, PROJ);
const THREAD_KEY = "env-1:thread-1";

describe("threadAestheticsStore", () => {
  beforeEach(() => {
    useThreadAestheticsStore.setState({
      globalBackground: null,
      projectAesthetics: {},
      threadBackgrounds: {},
    });
  });

  it("cascades backgrounds as thread override > project preset > global default", () => {
    useThreadAestheticsStore.getState().setGlobalBackground({
      ...DEFAULT_THREAD_BACKGROUND,
      imageUrl: "https://example.com/global.png",
    });

    const fromGlobal = resolveEffectiveThreadAesthetics({
      state: useThreadAestheticsStore.getState(),
      threadKey: THREAD_KEY,
      projectKey: PROJECT_KEY,
    });
    expect(fromGlobal.backgroundSource).toBe("global");
    expect(fromGlobal.background?.imageUrl).toBe("https://example.com/global.png");

    useThreadAestheticsStore.getState().patchProjectAesthetic(PROJECT_KEY, {
      accentColor: "#ef4444",
      background: {
        ...DEFAULT_THREAD_BACKGROUND,
        imageUrl: "https://example.com/project.png",
      },
    });
    const fromProject = resolveEffectiveThreadAesthetics({
      state: useThreadAestheticsStore.getState(),
      threadKey: THREAD_KEY,
      projectKey: PROJECT_KEY,
    });
    expect(fromProject.backgroundSource).toBe("project");
    expect(fromProject.accentColor).toBe("#ef4444");

    useThreadAestheticsStore.getState().setThreadBackground(THREAD_KEY, {
      ...DEFAULT_THREAD_BACKGROUND,
      imageUrl: "https://example.com/thread.png",
      opacity: 0.7,
    });
    const fromThread = resolveEffectiveThreadAesthetics({
      state: useThreadAestheticsStore.getState(),
      threadKey: THREAD_KEY,
      projectKey: PROJECT_KEY,
    });
    expect(fromThread.backgroundSource).toBe("thread");
    expect(fromThread.background?.imageUrl).toBe("https://example.com/thread.png");
    expect(fromThread.accentColor).toBe("#ef4444");
  });

  it("clears all references when a custom media asset is deleted", () => {
    const mediaId = CustomMediaId.make("image-abc123");
    useThreadAestheticsStore.getState().setGlobalBackground({
      ...DEFAULT_THREAD_BACKGROUND,
      mediaId,
    });
    useThreadAestheticsStore.getState().setThreadBackground(THREAD_KEY, {
      ...DEFAULT_THREAD_BACKGROUND,
      mediaId,
    });
    useThreadAestheticsStore.getState().patchProjectAesthetic(PROJECT_KEY, {
      accentColor: "#10b981",
      background: { ...DEFAULT_THREAD_BACKGROUND, mediaId },
    });

    useThreadAestheticsStore.getState().clearMediaReferences(mediaId);
    const state = useThreadAestheticsStore.getState();
    expect(state.globalBackground).toBeNull();
    expect(state.threadBackgrounds[THREAD_KEY]).toBeUndefined();
    expect(state.projectAesthetics[PROJECT_KEY]?.background).toBeUndefined();
    expect(state.projectAesthetics[PROJECT_KEY]?.accentColor).toBe("#10b981");
  });
});
