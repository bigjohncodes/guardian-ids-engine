import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ['@guardianids/react-sdk'],
  turbopack: {},
  webpack: (config) => {
    config.resolve.symlinks = false;
    return config;
  },
};

export default nextConfig;
