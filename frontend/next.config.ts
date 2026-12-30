import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  // Server actions receive private data (age, pay, expenses): `next dev` must not print their arguments
  logging: { serverFunctions: false },
  allowedDevOrigins: ["127.0.0.1"], // dev server is opened by IP when another app holds localhost:3000
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default createNextIntlPlugin()(nextConfig);
