import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Ultron",
    short_name: "Ultron",
    start_url: "/",
    display: "standalone",
    background_color: "#0a0507",
    theme_color: "#0a0507",
  };
}
