/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
  output: "standalone",

  // ✅ PERFORMANCE: Compress responses
  compress: true,

  // ✅ PERFORMANCE: Static optimization
  staticPageGenerationTimeout: 60,


  experimental: {
    // The route accepts 50 MiB documents, plus multipart overhead.
    // This is the Next proxy body clone/buffer limit; route validation
    // independently rejects requests over 52 MiB and file-specific limits.
    proxyClientMaxBodySize: "52mb",
    // ✅ PERFORMANCE: Enable optimizations for Turbopack
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-slot",
      "@radix-ui/react-dialog",
    ],
  },
};

export default nextConfig;
