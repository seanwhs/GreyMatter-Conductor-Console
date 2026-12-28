import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Publications live outside src/ and are not part of the build graph.
  outputFileTracingExcludes: {
    "*": ["./publications/**", "./docs/**"],
  },
  // Load DB drivers natively instead of bundling: PGlite's wasm/URL handling
  // breaks under webpack; postgres must stay external too.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
};

export default nextConfig;
