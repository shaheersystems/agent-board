import type { NextConfig } from "next";

const isStaticExport = process.env.NEXT_STATIC_EXPORT === "1";

const nextConfig: NextConfig = isStaticExport
  ? {
      output: "export",
      images: { unoptimized: true },
    }
  : {
      async rewrites() {
        const daemonUrl = process.env.AGENT_BOARD_URL ?? "http://127.0.0.1:4848";
        return [
          { source: "/api/:path*", destination: `${daemonUrl}/api/:path*` },
          { source: "/mcp", destination: `${daemonUrl}/mcp` },
        ];
      },
    };

export default nextConfig;
