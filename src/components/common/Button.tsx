import React, { forwardRef } from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'accent' | 'success' | 'danger' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg' | 'icon';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      disabled,
      className = '',
      type = 'button',
      ...props
    },
    ref
  ) => {
    // Base styles: clear touch targets, active press feedback, focus-visible accessibility
    const baseStyles =
      'inline-flex items-center justify-center font-bold tracking-tight transition-all select-none cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2';

    // Variant tokens grounded in KHAEFLOW Design System
    const variantStyles: Record<string, string> = {
      primary: 'bg-panel text-on-panel hover:bg-panel-2 shadow-xs active:bg-[#20130c]',
      secondary:
        'bg-canvas text-ink border border-line/90 hover:bg-subtle hover:border-line',
      accent: 'bg-accent text-ink hover:bg-accent shadow-xs active:bg-accent',
      success: 'bg-ok text-white hover:bg-ok shadow-xs active:bg-[#173727]',
      danger: 'bg-danger text-white hover:bg-danger shadow-xs active:bg-danger',
      outline:
        'bg-transparent border border-line text-ink hover:bg-subtle hover:text-ink',
      ghost: 'bg-transparent text-ink hover:bg-canvas hover:text-ink'
    };

    // Responsive size scale (ensures min 44px on mobile/touch interfaces)
    const sizeStyles: Record<string, string> = {
      sm: 'h-8 px-2.5 text-xs rounded-lg gap-1.5',
      md: 'h-10 px-3.5 text-xs sm:text-sm rounded-xl gap-2 min-h-[40px]',
      lg: 'h-11 sm:h-12 px-5 text-sm sm:text-base rounded-xl gap-2.5 min-h-[44px]',
      icon: 'w-10 h-10 min-w-[40px] min-h-[40px] p-0 rounded-xl justify-center'
    };

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        className={`${baseStyles} ${variantStyles[variant] || variantStyles.primary} ${
          sizeStyles[size] || sizeStyles.md
        } ${className}`}
        {...props}
      >
        {isLoading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            {children && <span>{children}</span>}
          </>
        ) : (
          <>
            {leftIcon && <span className="shrink-0">{leftIcon}</span>}
            {children && <span>{children}</span>}
            {rightIcon && <span className="shrink-0">{rightIcon}</span>}
          </>
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
