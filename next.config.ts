import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // tools/scale-bridge is a separate Windows program (own package.json, ~80 MB .exe);
  // keep it out of the server bundle even when file tracing over-reaches.
  outputFileTracingExcludes: {
    "/*": ["tools/**/*"],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "avatar.iran.liara.run",
      },
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
    ],
  },
};

export default nextConfig;
