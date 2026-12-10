import React, { forwardRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      label,
      helperText,
      error,
      leftIcon,
      rightIcon,
      className = '',
      id,
      disabled,
      type,
      ...props
    },
    ref
  ) => {
    const [showPassword, setShowPassword] = useState(false);
    const isPassword = type === 'password';
    const effectiveType = isPassword ? (showPassword ? 'text' : 'password') : type;
    const inputId = id || (label ? `input-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);

    const effectiveRightIcon = rightIcon || (isPassword ? (
      <button
        type="button"
        onClick={() => setShowPassword(!showPassword)}
        className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center text-muted hover:text-brand focus:outline-none transition cursor-pointer"
        tabIndex={-1}
        title={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
        aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
      >
        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    ) : undefined);

    return (
      <div className="w-full text-left">
        {label && (
          <label
            htmlFor={inputId}
            className="block text-xs font-bold text-ink mb-1.5"
          >
            {label}
            {props.required && <span className="text-danger-ink ml-0.5">*</span>}
          </label>
        )}

        <div className="relative flex items-center">
          {leftIcon && (
            <div className="absolute left-3.5 flex items-center pointer-events-none text-muted">
              {leftIcon}
            </div>
          )}

          <input
            ref={ref}
            id={inputId}
            type={effectiveType}
            disabled={disabled}
            className={`w-full bg-canvas text-ink text-base sm:text-sm font-medium rounded-xl border transition-colors min-h-[44px] px-3.5 py-2.5 placeholder:text-muted focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent disabled:opacity-50 disabled:bg-subtle disabled:cursor-not-allowed ${
              leftIcon ? 'pl-10' : ''
            } ${effectiveRightIcon ? 'pr-11' : ''} ${
              error
                ? 'border-danger-ink text-danger-ink focus:ring-danger-ink'
                : 'border-line/90 hover:border-line'
            } ${className}`}
            {...props}
          />

          {effectiveRightIcon && (
            <div className="absolute right-3 flex items-center">
              {effectiveRightIcon}
            </div>
          )}
        </div>

        {error ? (
          <p className="mt-1 text-xs font-semibold text-danger-ink flex items-center gap-1">
            {error}
          </p>
        ) : helperText ? (
          <p className="mt-1 text-[11px] text-muted">{helperText}</p>
        ) : null}
      </div>
    );
  }
);

Input.displayName = 'Input';
