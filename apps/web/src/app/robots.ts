import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/seo';

/** Crawling stays allowed even on the demo, so crawlers can read its noindex. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/dev/', '/w/'] }],
    host: siteUrl(),
  };
}
