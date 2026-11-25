import type { Metadata } from 'next';
import { OperatorNotice, Prose } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'Terms of service · PetCare', description: 'The rules for using PetCare.' };
export default function TermsPage() {
  return (
    <Prose>
      <h1 className="text-3xl font-semibold tracking-tight">Terms of service</h1>
      <OperatorNotice />
      <h2>The service</h2>
      <p>PetCare helps pet owners organise pet health and care information, book appointments with veterinary clinics and share records; and helps clinics manage their practice. PetCare is not a veterinary provider.</p>
      <h2>Not veterinary advice</h2>
      <p>Information in PetCare, including the pet care library and the optional AI assistant, is general and does not replace examination or advice by a licensed veterinarian. In an emergency, contact a veterinarian immediately. Diagnoses, prescriptions and treatment decisions are made by the clinics that provide care, which are responsible for them.</p>
      <h2>Your account</h2>
      <ul><li>Keep your sign-in details secure and don’t share your account. Invite others to your household instead.</li><li>Information you enter must be accurate to the best of your knowledge. Owner-entered records are shown as unverified.</li><li>We may suspend accounts that abuse the service, other users or clinics.</li></ul>
      <h2>Clinics</h2>
      <ul><li>Clinics must complete verification before accepting bookings and must keep their listing, staff and credentials accurate.</li><li>Clinics are responsible for the medical records they create, which are signed and versioned; corrections are made by amendment.</li><li>Clinics may respond to reviews but cannot remove them. Reviews are moderated against published guidelines.</li></ul>
      <h2>Appointments</h2>
      <p>Each clinic sets its own cancellation policy, which is shown before you book.</p>
      <h2>Fees and payments</h2>
      <ul><li>PetCare does not charge for its service and does not process payments.</li><li>Invoices shown in PetCare are issued by clinics. You settle them directly with the clinic, which handles any refunds.</li><li>Account limits (for example the number of pets) exist to prevent abuse. Your pets’ medical records and exports are never restricted.</li></ul>
      <h2>Your content</h2>
      <p>You keep ownership of what you upload. You allow us to store and process it to provide the service, including sharing it with people and clinics you choose.</p>
      <h2>Changes and termination</h2>
      <p>You can stop using PetCare and delete your account at any time. We’ll give notice in the app before material changes to these terms.</p>
    </Prose>
  );
}
