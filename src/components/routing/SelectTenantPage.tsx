import React from 'react';
import { useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import { Building2, Store, ArrowRight, LogOut } from 'lucide-react';

export const SelectTenantPage: React.FC = () => {
  const navigate = useNavigate();
  const currentUser = repo.getCurrentUser();
  const tenants = repo.getAllTenants();

  if (!currentUser) {
    navigate('/login');
    return null;
  }

  // Filter accessible tenants:
  // Super admin can choose any; Owner/Admin/Karyawan can ONLY access their own tenantId
  const accessibleTenants = currentUser.role === 'SUPER_ADMIN'
    ? tenants
    : tenants.filter((t) => t.id === currentUser.tenantId);

  const handleSelectTenant = (tenantId: string) => {
    repo.switchTenant(tenantId);
    if (currentUser.role === 'OWNER') {
      navigate('/app/owner/dashboard');
    } else if (currentUser.role === 'ADMIN') {
      navigate('/app/admin/dashboard');
    } else {
      navigate('/app/employee/shift');
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col justify-between p-4 sm:p-6 select-none overflow-y-auto">
      <header className="flex items-center justify-between max-w-4xl w-full mx-auto">
        <div className="flex items-center gap-2.5">
          <img
            src="/khaeflow-mark.png"
            alt="Logo Resmi KHAEFLOW"
            className="w-11 h-11 object-contain shrink-0"
          />
          <span className="font-black text-xl tracking-tight text-[#0F355D]">Khaeflow SaaS</span>
        </div>

        <button
          onClick={() => {
            repo.logout();
            navigate('/login');
          }}
          className="text-xs font-bold text-muted hover:text-red-600 flex items-center gap-1"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Keluar</span>
        </button>
      </header>

      <main className="max-w-lg w-full mx-auto my-auto py-8">
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-3xl bg-accent/20 text-brand flex items-center justify-center mx-auto mb-3">
            <Building2 className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-black text-ink">Pilih Entitas Bisnis</h1>
          <p className="text-xs text-muted mt-1">
            Akun {currentUser.name} memiliki akses ke beberapa entitas bisnis. Pilih untuk melanjutkan:
          </p>
        </div>

        <div className="space-y-3">
          {accessibleTenants.map((t) => (
            <div
              key={t.id}
              onClick={() => handleSelectTenant(t.id)}
              className="p-4 sm:p-5 rounded-2xl bg-surface border border-line hover:border-accent hover:shadow-md transition cursor-pointer flex items-center justify-between gap-3 active:scale-98 min-w-0"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div className="w-10 h-10 rounded-xl bg-canvas text-brand flex items-center justify-center font-black shrink-0">
                  ☕
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-black text-sm text-ink truncate">{t.name}</h3>
                  <div className="text-[11px] text-muted truncate">
                    Paket: {t.subscription.tier} ({t.subscription.status})
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-xs font-bold text-brand shrink-0">
                <span>Buka</span>
                <ArrowRight className="w-4 h-4 text-accent-ink" />
              </div>
            </div>
          ))}
        </div>
      </main>

      <footer className="text-center text-[10px] text-muted">
        Isolasi Multi-Tenant Ditegakkan Secara Penuh • KHAEFLOW SaaS
      </footer>
    </div>
  );
};
