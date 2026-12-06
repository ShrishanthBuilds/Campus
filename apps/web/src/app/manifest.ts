import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SmartCampus AI",
    short_name: "SmartCampus",
    description:
      "AI-powered college notes, live timetable, campus events, and WhatsApp academic assistant.",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f766e",
    orientation: "any",
    categories: ["education", "productivity"],
    icons: [
      {
        src: "/images/logo-mark.png",
        sizes: "512x512",
        type: "image/png",
      },
    ],
  };
}
