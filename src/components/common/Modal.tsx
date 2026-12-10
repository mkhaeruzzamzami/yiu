import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  kicker?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  showCloseButton?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  kicker,
  icon,
  children,
  footer,
  maxWidth = 'md',
  showCloseButton = true
}) => {
  // Listen for Escape key & lock background scroll when modal is open
  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const maxWidthStyles = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '3xl': 'max-w-3xl'
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-panel-2/65 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
      {/* Backdrop click dismiss */}
      <div
        className="fixed inset-0 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Modal Dialog Card (Bottom Sheet on Mobile, Centered Card on Tablet/Desktop) */}
      <div
        className={`relative w-full ${
          maxWidthStyles[maxWidth]
        } bg-surface rounded-t-3xl sm:rounded-3xl shadow-2xl border-t sm:border border-accent/30 text-ink z-10 sm:my-auto flex flex-col max-h-[92dvh] sm:max-h-[90dvh] overflow-hidden animate-in slide-up sm:zoom-in-95 duration-150`}
        role="dialog"
        aria-modal="true"
      >
        {/* Top Brand Accent Bar */}
        <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary shrink-0" />

        {/* Mobile Grab Handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 bg-surface shrink-0" aria-hidden="true">
          <div className="w-10 h-1 rounded-full bg-gray-300" />
        </div>

        {/* Sticky Header */}
        {(title || showCloseButton) && (
          <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-line bg-surface shrink-0">
            <div className="flex items-start gap-3 min-w-0">
              {icon && (
                <div className="w-10 h-10 rounded-2xl bg-canvas border border-line text-ink flex items-center justify-center shrink-0 mt-0.5">
                  {icon}
                </div>
              )}
              <div className="min-w-0">
                {kicker && (
                  <div className="text-[10px] font-black uppercase tracking-wider text-accent-ink mb-0.5">
                    {kicker}
                  </div>
                )}
                {title && (
                  <h3 className="font-black text-base sm:text-lg text-ink tracking-tight leading-snug">
                    {title}
                  </h3>
                )}
                {subtitle && (
                  <p className="text-xs text-muted mt-0.5 leading-relaxed">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            {showCloseButton && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="hidden sm:inline-block px-1.5 py-0.5 rounded-md bg-subtle text-[10px] font-mono font-bold text-muted">
                  ESC
                </span>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] -mr-1.5 rounded-xl text-muted hover:text-ink hover:bg-canvas transition cursor-pointer flex items-center justify-center shrink-0"
                  aria-label="Tutup dialog"
                  title="Tutup (Esc)"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Scrollable Content Body */}
        <div className={`flex-1 overflow-y-auto px-4 sm:px-6 py-4 sm:py-5 text-sm ${!footer ? 'pb-safe sm:pb-5' : ''}`}>
          {children}
        </div>

        {/* Optional Sticky Action Footer */}
        {footer && (
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 pb-safe sm:pb-4 border-t border-line bg-canvas/60 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

