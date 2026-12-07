import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/demo/harbourlight/pdf": ["./public/demo/harbourlight-revision-2/*.webp"],
  },
};

export default nextConfig;
