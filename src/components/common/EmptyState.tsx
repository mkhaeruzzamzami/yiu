import React from 'react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = ''
}) => {
  return (
    <div
      className={`text-center py-10 sm:py-14 px-4 flex flex-col items-center justify-center ${className}`}
    >
      {icon && (
        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-canvas border border-line flex items-center justify-center text-brand mb-3">
          {icon}
        </div>
      )}
      <h4 className="text-sm sm:text-base font-extrabold text-ink">{title}</h4>
      {description && (
        <p className="text-xs text-muted max-w-sm mx-auto mt-1 leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
