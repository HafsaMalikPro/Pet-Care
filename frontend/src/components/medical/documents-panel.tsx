'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Eye, FilePlus2, FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { DocumentUpload, openDocument } from '@/components/forms/file-upload';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input, Select } from '@/components/ui/input';
import { CardSkeleton } from '@/components/ui/skeleton';
import { EmptyState, ErrorState } from '@/components/ui/states';
import { petKeys } from '@/features/pets/hooks';
import { api, errorMessage } from '@/lib/api';
import { bytes, fmtDate } from '@/lib/format';
import { titleCase } from '@/lib/utils';
import type { MedicalDocument } from '@/types/domain';

const CATEGORIES = ['LAB_REPORT', 'PRESCRIPTION', 'VACCINATION_CERTIFICATE', 'IMAGING', 'MEDICAL_RECORD', 'INSURANCE', 'INVOICE', 'OTHER'];

export function DocumentsPanel({ petId, canUpload }: { petId: string; canUpload: boolean }) {
  const qc = useQueryClient();
  const key = petKeys.sub(petId, 'documents');
  const docs = useQuery({ queryKey: key, queryFn: () => api.get<MedicalDocument[]>(`/pets/${petId}/documents`) });
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('LAB_REPORT');
  const [toDelete, setToDelete] = useState<MedicalDocument | null>(null);
  const [newVersion, setNewVersion] = useState<MedicalDocument | null>(null);
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/documents/${id}`), onSuccess: () => { qc.invalidateQueries({ queryKey: key }); setToDelete(null); toast.success('Document removed'); } });
  const download = async (id: string) => {
    try { const { url } = await api.get<{ url: string }>(`/documents/${id}/download`, { query: { disposition: 'attachment' } }); window.location.href = url; } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="space-y-4">
      {canUpload && (
        <Card>
          <CardHeader><CardTitle>Upload a document</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title" htmlFor="doc-title" hint="e.g. “Blood panel, March 2026”"><Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
              <Field label="Category" htmlFor="doc-cat"><Select id="doc-cat" value={category} onChange={(e) => setCategory(e.target.value)}>{CATEGORIES.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
            </div>
            {title.trim() ? <DocumentUpload initPath={`/pets/${petId}/documents`} meta={{ title: title.trim(), category }} invalidate={[[...key], [...petKeys.sub(petId, 'timeline')]]} onUploaded={() => setTitle('')} /> : <p className="text-sm text-muted-foreground">Enter a title to choose a file.</p>}
          </CardContent>
        </Card>
      )}
      {docs.isLoading ? <CardSkeleton /> : docs.isError ? <ErrorState error={docs.error} onRetry={() => docs.refetch()} /> : !docs.data?.length ? (
        <EmptyState icon={FileText} title="No documents yet" description="Lab reports, X-rays, certificates and prescriptions you upload are stored privately and stay with your pet." />
      ) : (
        <Card>
          <ul className="divide-y">
            {docs.data.map((d) => {
              const v = d.versions[0];
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <FileText className="h-5 w-5 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{d.title}</p>
                    <p className="text-xs text-muted-foreground">{titleCase(d.category)} · {v ? `${v.fileName} · ${bytes(v.sizeBytes)}` : 'Processing…'} · {fmtDate(d.createdAt)}{d.currentVersion > 1 ? ` · version ${d.currentVersion}` : ''}{d.clinic ? ` · ${d.clinic.name}` : ''}</p>
                  </div>
                  <Badge tone={d.source === 'CLINIC' ? 'primary' : 'neutral'}>{d.source === 'CLINIC' ? 'Clinic-verified' : 'Owner-uploaded'}</Badge>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" aria-label={`View ${d.title}`} onClick={() => openDocument(d.id)} disabled={!v}><Eye /></Button>
                    <Button size="icon" variant="ghost" aria-label={`Download ${d.title}`} onClick={() => download(d.id)} disabled={!v}><Download /></Button>
                    {canUpload && d.source !== 'CLINIC' && <Button size="icon" variant="ghost" aria-label={`Upload a new version of ${d.title}`} onClick={() => setNewVersion(d)}><FilePlus2 /></Button>}
                    {canUpload && d.source !== 'CLINIC' && <Button size="icon" variant="ghost" aria-label={`Delete ${d.title}`} onClick={() => setToDelete(d)}><Trash2 /></Button>}
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      {newVersion && (
        <Dialog open onOpenChange={(o) => !o && setNewVersion(null)}>
          <DialogContent title={`New version: ${newVersion.title}`} description="The previous file is kept in the document’s version history.">
            <DocumentUpload initPath={`/documents/${newVersion.id}/versions`} meta={{}} label="Choose the new file" invalidate={[[...key], [...petKeys.sub(petId, 'timeline')]]} onUploaded={() => { setNewVersion(null); toast.success('New version uploaded'); }} />
          </DialogContent>
        </Dialog>
      )}
      <ConfirmDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)} title="Remove document?" description={`“${toDelete?.title}” will be removed from this pet’s records.`} confirmLabel="Remove" tone="danger" loading={del.isPending} onConfirm={() => toDelete && del.mutate(toDelete.id)} />
    </div>
  );
}
