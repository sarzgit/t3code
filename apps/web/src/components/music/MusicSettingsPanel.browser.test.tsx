import { EnvironmentId } from "@t3tools/contracts";
import { page, userEvent } from "vite-plus/test/browser";
import { describe, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

const runCommand = vi.hoisted(() => vi.fn(async () => ({ _tag: "Success", value: undefined })));

vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => runCommand) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
}));
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: (() => ({
    data: {
      playlists: [
        { id: "AAAAAAAAAAAAAAAA", name: "Focus", durationSec: 600 },
        { id: "BBBBBBBBBBBBBBBB", name: "Running", durationSec: 900 },
      ],
    },
    error: null,
    refresh: () => {},
  })) as never,
}));

import { HiddenPlaylistList } from "./MusicSettingsPanel";

describe("HiddenPlaylistList", () => {
  it("restores a hidden playlist by sending the playlist change to the server", async () => {
    runCommand.mockClear();
    await using _screen = await render(
      <HiddenPlaylistList
        environmentId={EnvironmentId.make("local")}
        hiddenIds={["AAAAAAAAAAAAAAAA"]}
        canWrite
      />,
    );

    await userEvent.click(page.getByRole("button", { name: "Restore Focus" }));

    expect(runCommand).toHaveBeenCalledWith(
      expect.objectContaining({
        environmentId: "local",
        input: {
          patch: { setMusicPlaylists: [{ id: "AAAAAAAAAAAAAAAA", placement: "listed" }] },
        },
      }),
    );
  });
});
