import { createFileRoute } from "@tanstack/react-router";

import { MusicSettingsPanel } from "../components/music/MusicSettingsPanel";

export const Route = createFileRoute("/_chat/settings/music")({
  component: MusicSettingsPanel,
});
