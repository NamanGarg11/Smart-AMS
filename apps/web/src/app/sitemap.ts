import { publicSitemap } from '@/lib/public-discovery';

export default function sitemap() { return publicSitemap(process.env.SITE_ORIGIN); }
