import React from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

interface ErrorBoundaryLabels {
  title: string;
  message: string;
  reload: string;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
  fallback?: React.ReactNode;
  labels: ErrorBoundaryLabels;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundaryInner extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[ErrorBoundary] render error:", error, info.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    if (this.props.fallback != null) return this.props.fallback;

    const { labels } = this.props;
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center px-6">
        <div className="w-16 h-16 rounded-full bg-destructive/15 flex items-center justify-center mb-4">
          <AlertTriangle className="w-8 h-8 text-destructive" />
        </div>
        <h2 className="text-base font-bold mb-1">{labels.title}</h2>
        <p className="text-sm text-muted-foreground mb-6 max-w-xs">
          {labels.message}
        </p>
        <Button variant="outline" onClick={this.handleReload}>
          <RefreshCw className="w-4 h-4 mr-1.5" />
          {labels.reload}
        </Button>
        {this.state.error?.message && (
          <p className="mt-6 text-[10px] text-muted-foreground/60 font-mono break-all max-w-xs">
            {this.state.error.message}
          </p>
        )}
      </div>
    );
  }
}

type ErrorBoundaryPublicProps = Omit<ErrorBoundaryProps, "labels">;

export default function ErrorBoundary(props: ErrorBoundaryPublicProps) {
  const { t } = useI18n();
  return (
    <ErrorBoundaryInner
      {...props}
      labels={{
        title: t.common.errorBoundaryTitle,
        message: t.common.errorBoundaryMessage,
        reload: t.common.errorBoundaryReload,
      }}
    />
  );
}
