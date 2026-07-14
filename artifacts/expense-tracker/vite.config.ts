import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import http from "http";
import net from "net";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

// The Replit Expo dev domain (used by Expo Go on real phones) forwards to THIS
// Vite server, not to Metro. Without this shim, Expo Go's manifest/bundle
// requests hit Vite, get HTML/404 back, and the phone shows the blue
// "Something went wrong" screen. Forward everything Metro-specific to the
// Expo dev server (Metro) running on EXPO_METRO_PORT.
const METRO_PORT = Number(process.env.EXPO_METRO_PORT ?? 8099);
if (Number.isNaN(METRO_PORT) || METRO_PORT <= 0) {
  throw new Error(`Invalid EXPO_METRO_PORT value: "${process.env.EXPO_METRO_PORT}"`);
}

function isMetroRequest(req: http.IncomingMessage): boolean {
  const url = req.url ?? "";
  const accept = String(req.headers["accept"] ?? "");
  if (req.headers["expo-platform"] || req.headers["expo-runtime-version"]) return true;
  if (accept.includes("application/expo+json") || accept.includes("multipart/mixed")) return true;
  if (/[?&]platform=(android|ios)\b/.test(url)) return true;
  if (/^\/(\.expo\/|symbolicate|inspector|logs$|status$)/.test(url)) return true;
  return false;
}

function expoGoMetroProxy(): Plugin {
  return {
    name: "expo-go-metro-proxy",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isMetroRequest(req)) return next();
        const proxied = http.request(
          {
            host: "127.0.0.1",
            port: METRO_PORT,
            method: req.method,
            path: req.url,
            headers: { ...req.headers, host: `127.0.0.1:${METRO_PORT}` },
          },
          (upstream) => {
            res.writeHead(upstream.statusCode ?? 502, upstream.headers);
            upstream.pipe(res);
          },
        );
        proxied.on("error", () => {
          if (!res.headersSent) res.writeHead(502);
          res.end("Metro (Expo dev server) is not reachable");
        });
        req.pipe(proxied);
      });

      // Metro websockets (fast refresh / dev menu): tunnel the raw upgrade.
      server.httpServer?.on("upgrade", (req, socket, head) => {
        const url = req.url ?? "";
        if (!/^\/(hot|message)\b/.test(url)) return;
        const upstream = net.connect(METRO_PORT, "127.0.0.1", () => {
          let rawHeaders = `${req.method} ${url} HTTP/1.1\r\n`;
          for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const name = req.rawHeaders[i];
            const value = name.toLowerCase() === "host"
              ? `127.0.0.1:${METRO_PORT}`
              : req.rawHeaders[i + 1];
            rawHeaders += `${name}: ${value}\r\n`;
          }
          rawHeaders += "\r\n";
          upstream.write(rawHeaders);
          if (head?.length) upstream.write(head);
          upstream.pipe(socket);
          socket.pipe(upstream);
        });
        upstream.on("error", () => socket.destroy());
        socket.on("error", () => upstream.destroy());
      });
    },
  };
}

const rawPort = process.env.PORT;
// PORT is only needed for the dev server; vite build doesn't use it
const port = rawPort ? Number(rawPort) : 3000;

if (rawPort && (Number.isNaN(port) || port <= 0)) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// BASE_PATH defaults to "/" for production static builds
const basePath = process.env.BASE_PATH ?? "/";

export default defineConfig({
  base: basePath,
  plugins: [
    expoGoMetroProxy(),
    react(),
    tailwindcss(),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@dev": path.resolve(import.meta.dirname, "src/dev"),
      "@assets": path.resolve(import.meta.dirname, "..", "..", "attached_assets"),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
      },
    },
  },
  server: {
    port,
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    fs: {
      strict: true,
    },
    proxy: {
      "/api": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8080",
        changeOrigin: true,
      },
      "/storage": {
        target: process.env.VITE_API_PROXY_TARGET ?? "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
  preview: {
    port,
    host: "0.0.0.0",
    allowedHosts: true,
  },
});
