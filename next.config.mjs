/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: false,
  },
  // ✅ PERFORMANCE: Enable image optimization for LCP improvement
  images: {
    // Use default remote pattern handling
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
    ],
    // Optimize images automatically
    formats: ["image/avif", "image/webp"],
  },
  output: "standalone",

  // ✅ PERFORMANCE: Compress responses
  compress: true,

  // ✅ PERFORMANCE: Static optimization
  staticPageGenerationTimeout: 60,

  // ✅ Handle dynamically uploaded files via API route
  async rewrites() {
    return [
      {
        source: '/uploads/:path*',
        destination: '/api/uploads/:path*',
      },
    ];
  },

  experimental: {
    // ✅ PERFORMANCE: Enable optimizations for Turbopack
    optimizePackageImports: [
      "lucide-react",
      "@radix-ui/react-slot",
      "@radix-ui/react-dialog",
      "@supabase/supabase-js",
    ],
  },
};

export default nextConfig;
