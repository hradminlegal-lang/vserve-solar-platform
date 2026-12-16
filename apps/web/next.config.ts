import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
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
    if (process.env.SITE_NOINDEX !== '1') return [];
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }];
  },
};

export default nextConfig;
