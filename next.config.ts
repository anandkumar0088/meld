import os from "os";
import type { NextConfig } from "next";

function getLocalNetworkOrigins(): string[] {
  const origins = new Set<string>(["localhost", "127.0.0.1"]);

  const host = os.hostname();
  if (host) {
    origins.add(host);
    origins.add(`${host}.local`);
  }

  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === "IPv4" && entry.address) {
        origins.add(entry.address);
      }
    }
  }

  const extra = process.env.ALLOWED_DEV_ORIGINS;
  if (extra) {
    for (const item of extra.split(",")) {
      const clean = item.trim();
      if (clean) origins.add(clean);
    }
  }

  return Array.from(origins);
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  allowedDevOrigins: getLocalNetworkOrigins(),
  outputFileTracingExcludes: {
    "/*": [
      "./data/**/*",
      "./temp_downloads/**/*",
      "./backend/**/*",
      "./api/**/*",
      "./.git/**/*",
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
