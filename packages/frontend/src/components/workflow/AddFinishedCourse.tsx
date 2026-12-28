'use client';

import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { toast } from '@/stores/toastStore';

/**
 * Puts a course finished on another copy of the generator into one account, where only that
 * account can see it (backend: POST /api/v3/workflow/import-finished).
 */
export default function AddFinishedCourse({ onAdded }: { onAdded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    try {
      const body = new FormData();
      body.append('ownerEmail', email.trim());
      body.append('file', file);
      const res = await api.post('/api/v3/workflow/import-finished', body, {
        timeout: 5 * 60 * 1000,
        headers: { 'Content-Type': 'multipart/form-data' },
        // The shared error handler keeps only a status code; the server's own sentence is wanted.
        validateStatus: () => true,
      });
      if (res.status === 401) throw new Error('Sign in again, then add the course.');
      if (!res.data?.success) {
        const refused = res.data?.error?.message || res.data?.error;
        throw new Error(refused || 'The course could not be added.');
      }
      const { projectName, ownerEmail, replaced } = res.data.data;
      toast.success(
        replaced ? 'Course replaced' : 'Course added',
        `${projectName} is on the account ${ownerEmail}. Nobody else can see it.`
      );
      onAdded();
    } catch (err) {
      toast.error('Course not added', err instanceof Error ? err.message : 'Please try again');
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="mt-5 border-t border-border/40 pt-4 text-sm">
      <summary className="cursor-pointer font-medium text-foreground">
        Add a finished course
      </summary>
      <form onSubmit={add} className="mt-3 space-y-3">
        <p className="text-foreground-muted">
          Only the account you name will see it: not you, and not administrators. Adding the same
          course again replaces it, including any changes made there.
        </p>
        <label className="block">
          <span className="mb-1.5 block font-medium text-foreground">Course file (.json)</span>
          <input
            type="file"
            accept=".json,application/json"
            required
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full"
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block font-medium text-foreground">Email of the account</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !file || !email.trim()}
          className="btn-secondary w-full rounded-lg py-2.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? 'Adding…' : 'Add to this account'}
        </button>
      </form>
    </details>
  );
}
