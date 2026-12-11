import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: "10mb",
    },
  },
  images: {
    localPatterns: [
      { pathname: "/brand/**", search: "" },
      { pathname: "/brand/**" },
      { pathname: "/whatsapp/**", search: "" },
      { pathname: "/whatsapp/**" },
    ],
  },
};

export default nextConfig;
