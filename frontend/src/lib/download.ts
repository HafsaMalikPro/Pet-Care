import { API_BASE } from './config';
import { toast } from 'sonner';

/** Download an authenticated binary (PDF) from the API as a file. */
export async function downloadFile(path: string, name: string, clinicId?: string) {
  const res = await fetch(`${API_BASE}${path}`, { credentials: 'include', headers: clinicId ? { 'X-Clinic-Id': clinicId } : {} });
  if (!res.ok) {
    toast.error((await res.json().catch(() => null))?.error?.message ?? 'Download failed');
    return;
  }
  const url = URL.createObjectURL(await res.blob());
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
