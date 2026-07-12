import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  experimental: {
    optimizePackageImports: [
      'lucide-react',
      'recharts',
      'date-fns',
      'react-big-calendar',
      '@radix-ui/react-alert-dialog',
      '@radix-ui/react-visually-hidden',
    ],
  },
};

export default nextConfig;
