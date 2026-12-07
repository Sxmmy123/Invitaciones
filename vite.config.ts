import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      includeAssets: [
        "favicon.svg",
        "icon-192.png",
        "icon-512.png",
        "icon-maskable.png",
      ],
      manifest: {
        name: "Invita Studio · Pedidos de invitaciones",
        short_name: "Invita",
        description: "Tu próximo gran momento empieza con una invitación.",
        theme_color: "#39332e",
        background_color: "#f6f5f2",
        display: "standalone",
        lang: "es",
        start_url: "/",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icon-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,woff2}"],
        navigateFallbackDenylist: [/^\/__/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules")) {
            if (id.includes("@firebase") || id.includes("/firebase/"))
              return "firebase";
            if (id.includes("motion")) return "motion";
            if (
              id.includes("react-hook-form") ||
              id.includes("zod") ||
              id.includes("@hookform")
            )
              return "form";
          }
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
});
