import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Find a vet clinic',
  description: 'Search verified veterinary clinics by location, service, species and opening hours, and book an appointment online.',
};

export default function ClinicsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
