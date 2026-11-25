import { ClinicAdminTable } from '@/components/admin/clinic-admin';
import { PageHeader } from '@/components/ui/page-header';
export default function AdminVerification() {
  return <><PageHeader title="Clinic verification" description="Only verified clinics appear in search and can accept bookings. Check registration documents and the responsible veterinarian before approving." /><ClinicAdminTable statuses={['PENDING', 'UNDER_REVIEW', 'SUSPENDED', 'REJECTED']} /></>;
}
