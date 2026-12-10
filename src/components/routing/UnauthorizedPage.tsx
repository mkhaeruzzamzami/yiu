import React from 'react';
import { useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import { Button } from '../common';
import { ShieldX, Home, LogOut } from 'lucide-react';

export const UnauthorizedPage: React.FC = () => {
  const navigate = useNavigate();
  const currentUser = repo.getCurrentUser();

  const handleBackToDashboard = () => {
    if (!currentUser) {
      navigate('/login');
      return;
    }
    if (currentUser.role === 'OWNER') {
      navigate('/app/owner/dashboard');
    } else if (currentUser.role === 'ADMIN') {
      navigate('/app/admin/dashboard');
    } else if (currentUser.role === 'KARYAWAN') {
      navigate('/app/employee/shift');
    } else if (currentUser.role === 'SUPER_ADMIN') {
      navigate('/platform/dashboard');
    } else {
      navigate('/');
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center p-6 text-center select-none">
      <div className="w-16 h-16 rounded-3xl bg-danger/10 border border-danger-ink/25 text-danger-ink flex items-center justify-center mb-4">
        <ShieldX className="w-8 h-8" />
      </div>

      <h1 className="text-2xl font-black text-ink">Akses Ditolak (Unauthorized)</h1>
      <p className="text-xs sm:text-sm text-muted max-w-sm mt-2 leading-relaxed">
        Akun Anda dengan peran <strong>{currentUser?.role || 'Guest'}</strong> tidak memiliki izin untuk mengakses halaman ini. Akses dibatasi secara ketat oleh sistem keamanan KHAEFLOW SaaS.
      </p>

      <div className="mt-6 flex flex-wrap gap-3 justify-center">
        <Button
          onClick={handleBackToDashboard}
          variant="primary"
          leftIcon={<Home className="w-4 h-4 text-accent-ink" />}
        >
          Kembali ke Dashboard Saya
        </Button>

        <Button
          onClick={() => {
            repo.logout();
            navigate('/login');
          }}
          variant="secondary"
          leftIcon={<LogOut className="w-4 h-4" />}
        >
          Ganti Akun
        </Button>
      </div>
    </div>
  );
};
