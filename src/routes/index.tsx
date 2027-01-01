import { createFileRoute } from "@tanstack/react-router";
import { worldSearchSchema } from "@/lib/world-search-state";
import PrismApp from "@/components/prism/PrismApp";

export const Route = createFileRoute("/")({
  ssr: false,
  validateSearch: worldSearchSchema,
  head: () => ({ meta: [
    { title: "PRISM — Verified Crypto Tokens on a Live 3D Chip Board" },
    { name: "description", content: "Screened, trust-scored crypto tokens as microchips, grouped into meme, stable and alt sectors, with a spider swarm collecting live data and public blockchain nodes." },
    { property: "og:title", content: "PRISM — Verified Crypto Tokens on a Live 3D Chip Board" },
    { property: "og:description", content: "Every verified token is a chip. A spider swarm walks the board collecting live quotes." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: PrismApp,
});
