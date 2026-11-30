import ERPHero from '@/components/landing/ERPHero';
import Features from '@/components/landing/Feature';
import HowItWorks from '@/components/landing/HowItWorks';
import FAQ from '@/components/landing/FAQ';
import CTA from '@/components/landing/CTA';
import Footer from '@/components/layout/Footer';
import Navbar from '@/components/landing/Navbar';
import { publicMetadata } from '@/lib/public-discovery';

export const metadata = publicMetadata('/', 'Smart Attendance | QR lecture attendance', 'Smart Attendance helps teachers run QR lecture attendance and review rosters and reports. Students scan, review history and explore attendance forecasts.', process.env.SITE_ORIGIN);

export default function Home() {
  return <><Navbar /><ERPHero /><Features /><HowItWorks /><FAQ /><CTA /><Footer /></>;
}
