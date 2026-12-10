import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'subtle' | 'highlight' | 'interactive';
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'default',
  className = '',
  ...props
}) => {
  const variantStyles = {
    default: 'bg-surface border border-line/80 shadow-xs',
    subtle: 'bg-canvas border border-line',
    highlight: 'bg-surface border border-accent/40 shadow-xs',
    interactive:
      'bg-surface border border-line/80 shadow-xs hover:border-accent/60 hover:shadow-sm active:scale-[0.99] transition cursor-pointer'
  };

  return (
    <div
      className={`min-w-0 rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 text-ink ${variantStyles[variant]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};
