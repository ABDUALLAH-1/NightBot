import React from 'react';
import { isChunkLoadError, reloadForNewBuild } from '../../lib/chunkReload.js';
import { tx } from '../../i18n/tx.js';

interface State {
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  componentDidCatch(error: Error) {
    if (isChunkLoadError(error) && reloadForNewBuild()) return;
    console.error(error);
    this.setState({ error });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-5 text-center text-foreground">
        <h1 className="text-xl font-semibold">{tx('This page failed to load')}</h1>
        <p className="max-w-sm text-sm text-muted">
          {tx('NightBot was probably just updated. Reload the page to get the latest version.')}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-full bg-white px-5 py-2 text-sm font-medium text-black hover:bg-zinc-200"
        >
          {tx('Reload')}
        </button>
      </div>
    );
  }
}
