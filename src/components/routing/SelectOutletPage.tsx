import React from 'react';
import { useNavigate } from 'react-router-dom';
import { repo } from '../../services/store';
import { getBrandingEntitlements } from '../../shared/brandingEntitlements';
import { getOutletLogoUrl } from '../../utils/receiptLogo';
import { Store, MapPin, ArrowRight, LogOut } from 'lucide-react';

export const SelectOutletPage: React.FC = () => {
  const navigate = useNavigate();
  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const outlets = repo.getOutlets();

  if (!currentUser) {
    navigate('/login');
    return null;
  }

  const brandingEntitlements = getBrandingEntitlements(
    currentTenant?.subscription.tier,
    currentTenant?.subscription.status,
    currentUser.role
  );

  // Filter outlets accessible to this employee
  const accessibleOutlets = currentUser.role === 'OWNER'
    ? outlets
    : outlets.filter((o) => currentUser.assignedOutletIds.includes(o.id));

  const handleSelectOutlet = (outletId: string) => {
    repo.setCurrentOutlet(outletId);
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
            <Store className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-black text-ink">Pilih Outlet Penugasan Shift</h1>
          <p className="text-xs text-muted mt-1">
            Halo {currentUser.name}, Anda ditugaskan pada beberapa outlet cabang. Silakan pilih lokasi tugas shift Anda hari ini:
          </p>
        </div>

        <div className="space-y-3">
          {accessibleOutlets.length === 0 ? (
            <div className="p-6 rounded-2xl bg-surface text-center text-xs text-muted">
              Belum ada outlet yang ditugaskan kepada Anda. Hubungi Owner untuk penempatan cabang.
            </div>
          ) : (
            accessibleOutlets.map((o) => {
              const outletLogo = brandingEntitlements.canCustomOutletLogo
                ? getOutletLogoUrl(o)
                : null;
              return (
                <div
                  key={o.id}
                  onClick={() => handleSelectOutlet(o.id)}
                  className="p-4 sm:p-5 rounded-2xl bg-surface border border-line hover:border-accent hover:shadow-md transition cursor-pointer flex items-center justify-between gap-3 active:scale-98 min-w-0"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-11 h-11 rounded-xl bg-surface border border-line text-brand flex items-center justify-center font-black shrink-0 mt-0.5 overflow-hidden p-1 shadow-2xs">
                      {outletLogo ? (
                        <img
                          src={outletLogo}
                          alt={`Logo ${o.name}`}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <Store className="w-5 h-5" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-black text-sm text-ink break-words">{o.name}</h3>
                      <div className="text-[11px] text-muted font-mono truncate">{o.code}</div>
                      <div className="text-[11px] text-muted mt-1 flex items-start gap-1">
                        <MapPin className="w-3 h-3 text-accent-ink shrink-0 mt-0.5" />
                        <span className="break-words">{o.address}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5 text-xs font-bold text-brand shrink-0">
                    <span className="hidden xs:inline sm:inline">Mulai Shift</span>
                    <ArrowRight className="w-4 h-4 text-accent-ink" />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>

      <footer className="text-center text-[10px] text-muted">
        Shift Kasir & Transaksi Akan Terhubung ke Outlet Terpilih
      </footer>
    </div>
  );
};
