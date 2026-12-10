import React, { forwardRef } from 'react';
import { ChevronDown } from 'lucide-react';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, helperText, error, children, className = '', id, disabled, ...props }, ref) => {
    const selectId = id || (label ? `select-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);

    return (
      <div className="w-full text-left">
        {label && (
          <label htmlFor={selectId} className="block text-xs font-bold text-ink mb-1.5">
            {label}
            {props.required && <span className="text-danger-ink ml-0.5">*</span>}
          </label>
        )}

        <div className="relative flex items-center">
          <select
            ref={ref}
            id={selectId}
            disabled={disabled}
            className={`w-full bg-canvas text-ink text-base sm:text-sm font-semibold rounded-xl border transition-colors min-h-[44px] px-3.5 py-2.5 pr-10 appearance-none cursor-pointer focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent disabled:opacity-50 disabled:bg-subtle disabled:cursor-not-allowed ${
              error
                ? 'border-danger-ink text-danger-ink focus:ring-danger-ink'
                : 'border-line/90 hover:border-line'
            } ${className}`}
            {...props}
          >
            {children}
          </select>

          <ChevronDown className="w-4 h-4 text-muted pointer-events-none absolute right-3.5" />
        </div>

        {error ? (
          <p className="mt-1 text-xs font-semibold text-danger-ink">{error}</p>
        ) : helperText ? (
          <p className="mt-1 text-[11px] text-muted">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Select.displayName = 'Select';
