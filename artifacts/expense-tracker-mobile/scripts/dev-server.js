/**
 * dev-server.js
 * Opens $PORT immediately (satisfies the Replit health-check), starts Expo
 * Metro on a secondary port WITHOUT --localhost so Metro registers its LAN IP
 * with the Replit expo infrastructure. The expo dev domain then routes to Metro
 * and the platform health check (via expo domain) passes.
 */

const http = require("http");
const { spawn } = require("child_process");
const path = require("path");
const os = require("os");

const PORT = parseInt(process.env.PORT || "8099", 10);
const METRO_PORT = PORT === 8082 ? 9099 : 8082;
const PROJECT_ROOT = path.resolve(__dirname, "..");

function getLanIp() {
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "127.0.0.1";
}

let metroHost = "127.0.0.1";
let metroReady = false;
let metroProcess = null;

/* ── Proxy helper ─────────────────────────────────────────────────────────── */
function proxy(req, res) {
  const options = {
    hostname: metroHost,
    port: METRO_PORT,
    path: req.url,
    method: req.method,
    headers: { ...req.headers, host: `${metroHost}:${METRO_PORT}` },
  };

  const upstream = http.request(options, (ur) => {
    res.writeHead(ur.statusCode, ur.headers);
    ur.pipe(res, { end: true });
  });

  upstream.on("error", () => {
    if (!res.headersSent) {
      res.writeHead(502);
      res.end("Metro not ready yet — please wait a moment and refresh.");
    }
  });

  req.pipe(upstream, { end: true });
}

/* ── Loading page ─────────────────────────────────────────────────────────── */
const LOADING_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="3">
<title>Starting Metro…</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#000;color:#fff;font-family:system-ui,sans-serif;
       display:flex;align-items:center;justify-content:center;height:100vh}
  .card{text-align:center;padding:40px}
  .dot{display:inline-block;width:8px;height:8px;border-radius:50%;
       background:#E8FF00;margin:0 3px;animation:b 1s ease-in-out infinite}
  .dot:nth-child(2){animation-delay:.2s}
  .dot:nth-child(3){animation-delay:.4s}
  @keyframes b{0%,80%,100%{opacity:.2}40%{opacity:1}}
  h2{font-size:20px;margin-bottom:20px;letter-spacing:0.05em}
  p{color:#666;font-size:13px;margin-top:16px}
</style>
</head>
<body>
<div class="card">
  <h2>Magic Travel Expense Manager</h2>
  <span class="dot"></span><span class="dot"></span><span class="dot"></span>
  <p>Metro bundler is starting… this page refreshes automatically.</p>
</div>
</body>
</html>`;

/* ── HTTP server ──────────────────────────────────────────────────────────── */
const server = http.createServer((req, res) => {
  /* Health check required by artifact.toml → ensurePreviewReachable */
  if (req.url === "/status" || req.url === "/mobile/status" || req.url?.endsWith("/status")) {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok", metroReady }));
    return;
  }

  if (metroReady) {
    proxy(req, res);
  } else {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(LOADING_HTML);
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[dev-server] Listening on port ${PORT}`);
  startMetro();
});

/* ── Metro ────────────────────────────────────────────────────────────────── */
function startMetro() {
  const lanIp = getLanIp();
  console.log(`[dev-server] LAN IP: ${lanIp}`);
  console.log(`[dev-server] Starting Metro on port ${METRO_PORT} (no --localhost so LAN IP registers with expo infra)`);

  const env = {
    ...process.env,
    PORT: String(METRO_PORT),
    EXPO_PACKAGER_PROXY_URL: `https://${process.env.REPLIT_EXPO_DEV_DOMAIN || process.env.REPLIT_DEV_DOMAIN}`,
    EXPO_PUBLIC_DOMAIN: process.env.REPLIT_DEV_DOMAIN,
    EXPO_PUBLIC_REPL_ID: process.env.REPL_ID,
    REACT_NATIVE_PACKAGER_HOSTNAME: process.env.REPLIT_DEV_DOMAIN,
    EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.CLERK_PUBLISHABLE_KEY,
    EXPO_DEVTOOLS_LISTEN_ADDRESS: "0.0.0.0",
  };

  // No --localhost: Metro registers its LAN IP with the Replit expo infra so
  // REPLIT_EXPO_DEV_DOMAIN routes to this Metro instance.
  metroProcess = spawn(
    "pnpm",
    ["exec", "expo", "start", "--port", String(METRO_PORT)],
    { stdio: ["ignore", "pipe", "pipe"], cwd: PROJECT_ROOT, env },
  );

  metroProcess.stdout.on("data", (d) => {
    const line = d.toString().trim();
    if (line) console.log(`[Metro] ${line}`);
    if (!metroReady && (line.includes("Metro waiting") || line.includes("Web is waiting"))) {
      pollMetroReady(lanIp);
    }
  });
  metroProcess.stderr.on("data", (d) => {
    const line = d.toString().trim();
    if (line) console.error(`[Metro ERR] ${line}`);
  });
  metroProcess.on("exit", (code) => {
    console.error(`[dev-server] Metro exited with code ${code}`);
    process.exit(code ?? 1);
  });
}

/* ── Poll until Metro is actually serving HTTP ────────────────────────────── */
function pollMetroReady(lanIp, attempts = 0) {
  if (attempts > 120) {
    console.error("[dev-server] Metro never became healthy — giving up");
    process.exit(1);
  }
  // Alternate between LAN IP and loopback — Metro may bind to either
  const host = attempts % 2 === 0 ? lanIp : "127.0.0.1";
  http
    .get({ hostname: host, port: METRO_PORT, path: "/status" }, (r) => {
      if (r.statusCode < 500) {
        metroHost = host;
        metroReady = true;
        console.log(`[dev-server] Metro is ready on ${host}:${METRO_PORT} — proxying traffic`);
      } else {
        setTimeout(() => pollMetroReady(lanIp, attempts + 1), 1000);
      }
    })
    .on("error", () => {
      setTimeout(() => pollMetroReady(lanIp, attempts + 1), 1000);
    });
}

/* ── Graceful shutdown ─────────────────────────────────────────────────────── */
const cleanup = () => {
  if (metroProcess) metroProcess.kill();
  process.exit(0);
};
process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
