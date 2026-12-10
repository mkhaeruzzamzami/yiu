import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { saveTheme, type Theme } from '../../utils/theme';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  );
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = next === 'dark' ? 'Pakai mode gelap' : 'Pakai mode terang';

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        saveTheme(next);
        setTheme(next);
      }}
      className={`flex items-center justify-center shrink-0 min-h-[40px] min-w-[40px] rounded-xl border border-current/25 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${className}`}
    >
      {next === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
    </button>
  );
}
