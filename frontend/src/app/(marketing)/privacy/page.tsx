import type { Metadata } from 'next';
import { OperatorNotice, Prose } from '@/components/marketing/page-bits';

export const metadata: Metadata = { title: 'Privacy policy · PetCare', description: 'What data PetCare stores, why, who can see it and the choices you have.' };
export default function PrivacyPage() {
  return (
    <Prose>
      <h1 className="text-3xl font-semibold tracking-tight">Privacy policy</h1>
      <OperatorNotice />
      <h2>What we store</h2>
      <ul><li><strong>Account:</strong> name, email, optional phone, timezone and preferences, and a hashed password (or your Google account link).</li><li><strong>Pets:</strong> profiles, health information, care logs, documents and images you upload.</li><li><strong>Clinic records:</strong> consultations, prescriptions, lab results and invoices created by clinics you visit.</li><li><strong>Activity & security:</strong> sign-in history (time, IP address, device), and an audit log of sensitive actions.</li></ul>
      <h2>Why we use it</h2>
      <p>To provide the service you asked for: keeping your pet’s records, sending the reminders you’ve set up, booking appointments, sharing information with the clinics and people you choose, billing, preventing fraud and abuse, and meeting legal obligations.</p>
      <h2>Who can see your information</h2>
      <ul><li><strong>Clinics:</strong> a clinic you book with sees your pet’s basic safety profile (allergies, conditions, vaccinations) and the records it creates. It sees your pet’s full history only if you grant it, and you can revoke that at any time.</li><li><strong>Household members and caregivers:</strong> only the pets and permissions you grant, for as long as you allow.</li><li><strong>Service providers:</strong> hosting, file storage and email delivery, under contract and only to run the service.</li><li><strong>Optional AI assistant:</strong> when you use it, your question and the selected pet’s records are sent to our AI provider to generate an answer. Conversations are saved only if you choose to save them, for 7, 30 or 90 days.</li></ul>
      <p>We do not sell personal data and we do not show third-party advertising.</p>
      <h2>Cookies</h2>
      <p>We use only essential cookies: a short-lived sign-in token, a refresh token restricted to authentication requests, a security token that protects forms against cross-site requests, and a non-secret indicator that you’re signed in. No tracking or advertising cookies.</p>
      <h2>Your choices</h2>
      <ul><li>Download your pet’s medical passport or a full export of your account data from <strong>Reports & passport</strong>.</li><li>Change notification channels, quiet hours and reminder preferences in <strong>Settings</strong>.</li><li>Revoke clinic or caregiver access at any time.</li><li>Delete your account in <strong>Settings</strong>. Your personal data is removed and your pets are archived. Clinics keep the medical records they created where the law requires them to.</li></ul>
      <h2>Security</h2>
      <p>Connections use HTTPS. Documents are stored privately and served only through short-lived signed links after a permission check. Uploaded files are checked for type, size and integrity, and scanned for malware where a scanner is configured. Access within clinics is limited by role.</p>
      <h2>Changes</h2>
      <p>We’ll tell you in the app before material changes to this policy take effect.</p>
    </Prose>
  );
}
