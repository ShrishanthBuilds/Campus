import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CampusArc",
    short_name: "CampusArc",
    description:
      "AI-powered college collaboration workspace — notes, live schedule, campus events, assignments, and class hubs.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0714",
    theme_color: "#0b0714",
    orientation: "any",
    categories: ["education", "productivity"],
    icons: [
      {
        src: "/images/campus-crest.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
