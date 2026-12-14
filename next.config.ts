import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  experimental: {
    serverActions: { bodySizeLimit: "4mb" },
    staleTimes: {
      dynamic: 15,
      static: 120,
    },
  },
};

export default nextConfig;
