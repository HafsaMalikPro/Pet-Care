import type { Metadata } from 'next';
import { serverGet } from '@/lib/server-api';

type Props = { params: Promise<{ doctorId: string }>; children: React.ReactNode };

/** Title and description from the public veterinarian profile. The page itself stays a client component. */
export async function generateMetadata({ params }: Omit<Props, 'children'>): Promise<Metadata> {
  const { doctorId } = await params;
  try {
    const res = await serverGet<{ displayName: string; bio: string | null; clinic: { name: string } }>(`/doctors/${encodeURIComponent(doctorId)}`);
    if (!res) return { title: 'Veterinarian not found', robots: { index: false } };
    return {
      title: `${res.data.displayName}, ${res.data.clinic.name}`,
      description: res.data.bio?.slice(0, 160) ?? `${res.data.displayName} at ${res.data.clinic.name} on PetCare.`,
      alternates: { canonical: `/doctors/${doctorId}` },
    };
  } catch {
    return { title: 'Veterinarian' };
  }
}

export default function DoctorProfileLayout({ children }: Props) {
  return children;
}
