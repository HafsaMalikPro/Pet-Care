import type { Metadata } from 'next';
import { serverGet } from '@/lib/server-api';

type Props = { params: Promise<{ slug: string }>; children: React.ReactNode };

/** Title and description from the public clinic profile. The page itself stays a client component. */
export async function generateMetadata({ params }: Omit<Props, 'children'>): Promise<Metadata> {
  const { slug } = await params;
  try {
    const res = await serverGet<{ name: string; description: string | null; branches: { city: string }[] }>(`/clinics/${encodeURIComponent(slug)}`);
    if (!res) return { title: 'Clinic not found', robots: { index: false } };
    const city = res.data.branches[0]?.city;
    return {
      title: city ? `${res.data.name}, ${city}` : res.data.name,
      description: res.data.description?.slice(0, 160) ?? `Book an appointment at ${res.data.name} on PetCare.`,
      alternates: { canonical: `/clinics/${slug}` },
    };
  } catch {
    return { title: 'Vet clinic' };
  }
}

export default function ClinicProfileLayout({ children }: Props) {
  return children;
}
