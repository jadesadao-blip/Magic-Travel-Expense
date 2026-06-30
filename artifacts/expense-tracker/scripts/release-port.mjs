#!/usr/bin/env node
/**
 * release-port.mjs — kills any process listening on $PORT (or argv[2]).
 * Used by the `dev` script so Vite never hits "port already in use" when
 * a previous instance (e.g. a Playwright e2e run's webServer) survived a
 * workflow restart. Works on NixOS where fuser/lsof/ss may be absent.
 */
import { readFileSync, readdirSync, readlinkSync } from "fs";

const port = Number(process.env.PORT ?? process.argv[2] ?? 3000);
if (!port) process.exit(0);

const hexPort = port.toString(16).toUpperCase().padStart(4, "0");

function findInodes(file) {
  try {
    return readFileSync(file, "utf8")
      .split("\n")
      .slice(1)
      .flatMap((line) => {
        const parts = line.trim().split(/\s+/);
        if (!parts[1]) return [];
        const [, lp] = parts[1].split(":");
        if (!lp || lp.toUpperCase() !== hexPort) return [];
        return [parts[9]]; // inode
      });
  } catch {
    return [];
  }
}

const inodes = new Set([
  ...findInodes("/proc/net/tcp"),
  ...findInodes("/proc/net/tcp6"),
]);

if (inodes.size === 0) process.exit(0);

let killed = 0;
for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
  const fdDir = `/proc/${pid}/fd`;
  try {
    for (const fd of readdirSync(fdDir)) {
      try {
        const link = readlinkSync(`${fdDir}/${fd}`);
        for (const inode of inodes) {
          if (link === `socket:[${inode}]`) {
            try {
              process.kill(Number(pid), 9);
              killed++;
            } catch {
              // already gone
            }
          }
        }
      } catch {
        // unreadable symlink
      }
    }
  } catch {
    // no fd dir
  }
}

if (killed) {
  // Brief pause so the OS reclaims the socket before Vite tries to bind.
  await new Promise((r) => setTimeout(r, 800));
}
