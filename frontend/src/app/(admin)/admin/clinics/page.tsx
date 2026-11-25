import { ClinicAdminTable } from '@/components/admin/clinic-admin';
import { PageHeader } from '@/components/ui/page-header';
export default function AdminClinics() {
  return <><PageHeader title="Clinics" description="All clinic listings on PetCare." /><ClinicAdminTable statuses={['', 'VERIFIED', 'PENDING', 'UNDER_REVIEW', 'SUSPENDED', 'REJECTED']} /></>;
}
