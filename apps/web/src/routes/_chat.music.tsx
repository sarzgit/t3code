import { createFileRoute } from "@tanstack/react-router";

import { MusicPage } from "../components/music/MusicPage";

export const Route = createFileRoute("/_chat/music")({
  component: MusicPage,
});
