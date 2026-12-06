import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Find a veterinarian',
  description: 'Browse veterinarians at verified clinics: qualifications, languages, consultation types and availability.',
};

export default function DoctorsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
