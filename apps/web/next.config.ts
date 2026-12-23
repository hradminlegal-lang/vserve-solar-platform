import type { NextConfig } from 'next';

const supabaseHost = process.env.NEXT_PUBLIC_SUPABASE_URL
  ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname
  : null;

const nextConfig: NextConfig = {
  // Company photos (landing pages) are resized by next/image from public Storage only.
  images: supabaseHost
    ? {
        remotePatterns: [
          { protocol: 'https', hostname: supabaseHost, pathname: '/storage/v1/object/public/**' },
        ],
      }
    : undefined,
  reactStrictMode: true,
  poweredByHeader: false,
  // Put <title> and meta description in <head> for every visitor, not only known crawlers
  // (answer engines and Lighthouse read the head). Pages here render fast, so nothing is lost.
  htmlLimitedBots: /.*/,
  transpilePackages: ['@vserve/calc', '@vserve/integrations', '@vserve/ui'],
  experimental: {
    // Lead files are up to 20 MB (company-files bucket); verification documents up to 10 MB.
    serverActions: { bodySizeLimit: '21mb' },
    // The bill checker lives with its Edge Function (supabase/functions/read-bill/bill.ts) and is
    // shared with the app through the @fn/* path, so the two never drift apart.
    externalDir: true,
  },
  // Demo and staging deployments set SITE_NOINDEX=1 so search engines skip every response.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Proposal and onboarding links carry their key in the address, so never send it elsewhere.
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(self), microphone=()' },
          ...(process.env.SITE_NOINDEX === '1'
            ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }]
            : []),
        ],
      },
      // Other sites may show only the calculator widget in a frame (its own list of allowed sites applies).
      {
        source: '/((?!embed/).*)',
        headers: [{ key: 'Content-Security-Policy', value: "frame-ancestors 'self'" }],
      },
    ];
  },
};

export default nextConfig;
