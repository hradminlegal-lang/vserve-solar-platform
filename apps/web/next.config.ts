import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Put <title> and meta description in <head> for every visitor, not only known crawlers
  // (answer engines and Lighthouse read the head). Pages here render fast, so nothing is lost.
  htmlLimitedBots: /.*/,
  transpilePackages: ['@vserve/calc', '@vserve/ui'],
  // Verification documents are up to 10 MB (docs/trust.md uploads).
  experimental: { serverActions: { bodySizeLimit: '11mb' } },
  // Demo and staging deployments set SITE_NOINDEX=1 so search engines skip every response.
  async headers() {
    if (process.env.SITE_NOINDEX !== '1') return [];
    return [{ source: '/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }] }];
  },
};

export default nextConfig;
