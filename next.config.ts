import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  productionBrowserSourceMaps: false,
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: true },
  experimental: {
    cpus: 1,
    webpackMemoryOptimizations: process.env.NODE_ENV === "production",
    serverActions: { bodySizeLimit: "4mb" },
    staleTimes: {
      dynamic: 15,
      static: 120,
    },
  },
};

export default nextConfig;
