import tailwindcss from "@tailwindcss/vite";
import { execFileSync } from "child_process";
import path from "path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

function git(...args: string[]): string | null {
  try {
    return execFileSync("git", args, { cwd: __dirname, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

// The source of a build: GitHub Actions sets GITHUB_SHA, a local build asks git. `tree` identifies
// the file contents, which survive a squash or rebase merge when the commit does not.
const commit = process.env.GITHUB_SHA || git("rev-parse", "HEAD") || "dev";
const tree = git("rev-parse", `${commit}^{tree}`) ?? "";
const dirty = git("status", "--porcelain") !== "";

/** Publishes `version.json` beside the web app so a deploy can verify which revision is live. */
function versionFile(): Plugin {
  return {
    name: "tripcast-version-file",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ frontendCommit: commit }) });
    },
  };
}

export default defineConfig(({ mode, command }) => ({
  // Native builds run `vite build --mode capacitor`, which also loads
  // `.env.capacitor.local` (where the prod VITE_CONVEX_URL lives) and serves
  // assets from the app-bundle root. Web deploy keeps the GitHub Pages subpath.
  base: mode === "capacitor" ? "./" : "/tripcast-web/",
  plugins: [tailwindcss(), react(), mode === "capacitor" ? null : versionFile()],
  // The dev server stays "dev": its code changes after the stamp.
  define: {
    __APP_COMMIT__: JSON.stringify(command === "build" ? commit : "dev"),
    __APP_TREE__: JSON.stringify(tree),
    __APP_DIRTY__: JSON.stringify(dirty),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    chunkSizeWarningLimit: 1100,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("/node_modules/")) return;
          // Match on path boundaries, specific-before-generic. React itself is
          // left in the catch-all `vendor` chunk on purpose: manually isolating
          // it buys little (it is small next to MapLibre) and risks chunk
          // init-order failures.
          if (id.includes("/node_modules/maplibre-gl/")) return "vendor-map";
          if (id.includes("/node_modules/framer-motion/")) return "vendor-framer";
          if (id.includes("/node_modules/convex/")) return "vendor-convex";
          if (id.includes("/node_modules/lucide-react/") || id.includes("/node_modules/@base-ui/")) return "vendor-ui";
          return "vendor";
        },
      },
    },
  },
}));
