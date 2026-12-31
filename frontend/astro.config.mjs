import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwind from "@astrojs/tailwind";
import sitemap from "@astrojs/sitemap";
import robotsTxt from "astro-robots-txt";

const validation = process.env.CAP_VALIDATION !== "false";
export default defineConfig({
  integrations: [
    react(),
    tailwind({ applyBaseStyles: false }),
    ...validation ? [] : [sitemap(), robotsTxt()],
  ],
  site: process.env.PUBLIC_BASE_URL || "https://cap.fede.fpms.ac.be",
  output: "static",
  // The legacy public/uploads directory belongs on the private data volume.
  publicDir: "./static",
  server: { host: "127.0.0.1", port: 3000 },
});
