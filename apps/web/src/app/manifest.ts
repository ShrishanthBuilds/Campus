import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Campus",
    short_name: "Campus",
    description:
      "AI-Powered Collaboration — college notes, live timetable, campus events, and WhatsApp academic assistant.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0714",
    theme_color: "#0b0714",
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
