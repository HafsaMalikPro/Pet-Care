'use client';
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Toaster, toast } from 'sonner';
import { StepUpDialog } from '@/components/auth/step-up-dialog';
import { ApiError, errorMessage } from '@/lib/api';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status < 500) && n < 2 },
          mutations: { retry: false },
        },
        // Mutations surface errors by default so no save fails silently (Part 3.2).
        mutationCache: new MutationCache({
          onError: (e, _v, _c, m) => {
            if (m.meta?.silent) return;
            toast.error(errorMessage(e));
          },
        }),
      }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <StepUpDialog />
      <Toaster position="top-right" richColors closeButton toastOptions={{ duration: 4500 }} />
    </QueryClientProvider>
  );
}
