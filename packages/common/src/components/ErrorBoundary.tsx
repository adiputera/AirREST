import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw, ChevronDown, ChevronUp } from 'lucide-react';
import { t } from '../i18n';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  description?: string;
  appName?: string;
  reloadLabel?: string;
  variant?: 'studio' | 'hub';
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
    errorInfo: null,
    showDetails: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    this.setState({ errorInfo });
    console.error('[AirREST ErrorBoundary caught error]:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false,
    });
    this.props.onReset?.();
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  private toggleDetails = () => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }));
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      const isHub = this.props.variant === 'hub';
      const title = this.props.fallbackTitle || t('common.errorBoundary.defaultTitle');
      const appName =
        this.props.appName ||
        (isHub ? t('common.errorBoundary.appHub') : t('common.errorBoundary.appStudio'));
      const reloadLabel =
        this.props.reloadLabel || t('common.errorBoundary.reloadApp', { appName });
      const description =
        this.props.description ||
        t('common.errorBoundary.defaultDescription', { appName });
      const errorMessage =
        this.state.error?.message || t('common.errorBoundary.fallbackError');

      const outerCls = isHub
        ? 'flex flex-1 min-h-screen w-full items-center justify-center p-6 bg-slate-950 text-slate-200 select-none'
        : 'flex flex-1 h-full w-full items-center justify-center p-6 bg-app text-tx-primary select-none';
      const cardCls = isHub
        ? 'w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl backdrop-blur-md'
        : 'w-full max-w-lg rounded-2xl border border-line-strong bg-card p-6 shadow-2xl backdrop-blur-md';
      const titleCls = isHub ? 'text-base font-semibold text-slate-100' : 'text-base font-semibold text-tx-primary';
      const mutedCls = isHub ? 'text-slate-400' : 'text-tx-muted';
      const secondaryCls = isHub ? 'text-slate-300' : 'text-tx-secondary';
      const footerBorderCls = isHub ? 'border-slate-800' : 'border-line';
      const tryAgainCls = isHub
        ? 'flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 transition shadow-sm'
        : 'flex items-center gap-1.5 rounded-xl border border-line bg-element px-3 py-1.5 text-xs font-medium text-tx-secondary hover:bg-hover hover:text-tx-primary transition shadow-sm';
      const reloadCls = isHub
        ? 'flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 transition shadow-lg shadow-indigo-500/20'
        : 'flex items-center gap-1.5 rounded-xl bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-400 transition shadow-lg shadow-sky-500/20';
      const detailsCls = isHub
        ? 'mt-4 max-h-48 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-[10px] font-mono text-slate-400 space-y-2'
        : 'mt-4 max-h-48 overflow-y-auto rounded-lg border border-line bg-element/60 p-3 text-[10px] font-mono text-tx-muted space-y-2';

      return (
        <div className={outerCls}>
          <div className={cardCls}>
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/20 bg-rose-500/10 text-rose-400">
                <AlertTriangle className="h-6 w-6" />
              </div>

              <div className="flex-1 min-w-0">
                <h3 className={titleCls}>{title}</h3>
                <p className={`mt-1 text-xs leading-relaxed ${mutedCls}`}>{description}</p>

                <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 font-mono text-[11px] text-rose-400 break-words">
                  {errorMessage}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className={`mt-5 flex items-center justify-between border-t pt-4 ${footerBorderCls}`}>
              <button
                type="button"
                onClick={this.toggleDetails}
                className={`flex items-center gap-1.5 text-xs transition ${mutedCls} ${isHub ? 'hover:text-slate-100' : 'hover:text-tx-primary'}`}
              >
                <span>{t('common.errorBoundary.technicalDetails')}</span>
                {this.state.showDetails ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={this.handleReset}
                  className={tryAgainCls}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t('common.actions.tryAgain')}</span>
                </button>
                <button
                  type="button"
                  onClick={this.handleReload}
                  className={reloadCls}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{reloadLabel}</span>
                </button>
              </div>
            </div>

            {/* Collapsible Technical Details */}
            {this.state.showDetails && (
              <div className={detailsCls}>
                {this.state.error?.stack && (
                  <div>
                    <div className={`font-semibold mb-1 ${secondaryCls}`}>
                      {t('common.errorBoundary.stackTrace')}
                    </div>
                    <pre className="whitespace-pre-wrap">{this.state.error.stack}</pre>
                  </div>
                )}
                {this.state.errorInfo?.componentStack && (
                  <div>
                    <div className={`font-semibold mb-1 ${secondaryCls}`}>
                      {t('common.errorBoundary.componentStack')}
                    </div>
                    <pre className="whitespace-pre-wrap">{this.state.errorInfo.componentStack}</pre>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
