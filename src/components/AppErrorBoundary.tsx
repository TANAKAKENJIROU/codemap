import React from 'react';

type Props = { children: React.ReactNode };
type State = { error: Error | null };

/** Keeps the native window from going fully blank if a renderer panel throws. */
export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="h-screen w-screen flex flex-col items-center justify-center gap-3 bg-gray-950 text-gray-200 p-6">
        <p className="text-sm font-semibold">CodeMap hit a display error</p>
        <p className="text-xs text-gray-400 max-w-md text-center break-all">{this.state.error.message}</p>
        <button
          type="button"
          className="px-3 py-1.5 rounded bg-blue-700 hover:bg-blue-600 text-xs"
          onClick={() => {
            this.setState({ error: null });
            window.location.reload();
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}

export default AppErrorBoundary;
