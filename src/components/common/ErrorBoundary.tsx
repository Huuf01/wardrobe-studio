import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Wardrobe Studio boundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="max-w-md mx-auto my-12 bg-white rounded-3xl border border-[#E3DBD0] p-8 text-center space-y-4 studio-card-shadow"
        >
          <div className="w-12 h-12 rounded-2xl bg-[#FCF2EE] border border-[#E9C9BE] text-[#9A422B] mx-auto flex items-center justify-center">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="font-editorial text-2xl font-semibold text-[#25231E]">
              Something went wrong
            </h2>
            <p className="text-xs text-[#5E584F] leading-relaxed">{this.state.message}</p>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="btn-sage inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Reload
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
