import React from 'react';
import { isChunkLoadError, reloadForNewBuild } from '../../lib/chunkReload.js';

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (isChunkLoadError(error)) reloadForNewBuild();
    else console.error(error);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const isArabic = document.documentElement.lang === 'ar';
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-6 text-center text-foreground">
        <h1 className="text-xl font-semibold">
          {isArabic ? 'حصلت مشكلة في تحميل الصفحة' : 'This page failed to load'}
        </h1>
        <p className="max-w-sm text-sm text-muted">
          {isArabic
            ? 'غالبًا فيه تحديث جديد للموقع. أعد تحميل الصفحة.'
            : 'NightBot was probably just updated. Reload the page to get the latest version.'}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full bg-accent px-5 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          {isArabic ? 'إعادة التحميل' : 'Reload'}
        </button>
      </div>
    );
  }
}
