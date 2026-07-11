import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Docker imajı için minimal çalışma zamanı (deploy/Dockerfile.frontend)
  output: "standalone",
};

export default nextConfig;
