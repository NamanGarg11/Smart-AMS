import { publicRobots } from '@/lib/public-discovery';

export default function robots() { return publicRobots(process.env.SITE_ORIGIN); }
