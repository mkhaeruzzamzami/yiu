import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary';
  size?: 'sm' | 'md';
  dot?: boolean;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  size = 'md',
  dot = false,
  className = '',
  ...props
}) => {
  // Balanced subtle badge styling: clean rounded-md/rounded-lg borders, no neon candy pills
  const variantStyles: Record<
    NonNullable<BadgeProps['variant']>,
    { bg: string; text: string; border: string; dotColor: string }
  > = {
    neutral: {
      bg: 'bg-canvas',
      text: 'text-brand',
      border: 'border-line/90',
      dotColor: 'bg-primary'
    },
    success: {
      bg: 'bg-ok/10',
      text: 'text-ok-ink',
      border: 'border-ok-ink/25',
      dotColor: 'bg-ok'
    },
    warning: {
      bg: 'bg-amber-500/10',
      text: 'text-amber-900',
      border: 'border-amber-500/25',
      dotColor: 'bg-amber-600'
    },
    danger: {
      bg: 'bg-danger/10',
      text: 'text-danger-ink',
      border: 'border-danger-ink/25',
      dotColor: 'bg-danger'
    },
    info: {
      bg: 'bg-panel/5',
      text: 'text-ink',
      border: 'border-strong/15',
      dotColor: 'bg-panel'
    },
    primary: {
      bg: 'bg-panel',
      text: 'text-on-panel',
      border: 'border-transparent',
      dotColor: 'bg-accent'
    }
  };

  const current = variantStyles[variant];

  const sizeStyles = {
    sm: 'text-[11px] px-1.5 py-0.5 rounded-md gap-1',
    md: 'text-xs px-2 py-0.5 rounded-lg gap-1.5'
  };

  return (
    <span
      className={`inline-flex items-center font-bold border tracking-tight shrink-0 select-none ${current.bg} ${current.text} ${current.border} ${sizeStyles[size]} ${className}`}
      {...props}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full ${current.dotColor} shrink-0`} />}
      <span>{children}</span>
    </span>
  );
};
