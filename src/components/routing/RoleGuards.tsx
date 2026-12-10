import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { repo } from '../../services/store';
import { authApi } from '../../services/authApi';
import type { UserRole } from '../../types';
import { setMonitoringUserContext } from '../../utils/monitoring';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles, children }) => {
  const location = useLocation();
  const [, setStoreTick] = useState(0);

  useEffect(() => {
    return repo.subscribe(() => setStoreTick((t) => t + 1));
  }, []);

  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const currentOutlet = repo.getCurrentOutlet();

  const needsTokenHydration = Boolean(
    currentUser && !authApi.getToken() && (typeof navigator === 'undefined' || navigator.onLine !== false)
  );
  const [isHydratingSession, setIsHydratingSession] = useState(needsTokenHydration);

  useEffect(() => {
    let cancelled = false;
    if (!currentUser) {
      setIsHydratingSession(false);
      return;
    }
    if (authApi.getToken()) {
      setIsHydratingSession(false);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      // Allow offline POS continuity when browser has no network
      setIsHydratingSession(false);
      return;
    }

    setIsHydratingSession(true);
    authApi
      .ensureAccessToken()
      .then((token) => {
        if (cancelled) return;
        if (!token && typeof navigator !== 'undefined' && navigator.onLine !== false) {
          repo.clearExpiredSession();
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsHydratingSession(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentUser?.id]);

  useEffect(() => {
    if (currentUser) {
      setMonitoringUserContext({
        userId: currentUser.id,
        userName: currentUser.name,
        userRole: currentUser.role,
        tenantId: currentTenant?.id || currentUser.tenantId,
        outletId: currentOutlet?.id || currentUser.assignedOutletIds?.[0],
        outletName: currentOutlet?.name
      });
    } else {
      setMonitoringUserContext(null);
    }
  }, [currentUser?.id, currentUser?.role, currentTenant?.id, currentOutlet?.id]);

  // 1. Authentication Check
  if (!currentUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // 1b. Wait for single-flight access token hydration on page reload so API calls never fire without a token
  if (isHydratingSession) {
    return (
      <div className="min-h-[100dvh] bg-canvas text-ink flex flex-col items-center justify-center gap-4 p-6">
        <img
          src="/khaeflow-logo-full.png"
          alt="Logo Resmi KHAEFLOW"
          className="h-20 sm:h-24 w-auto object-contain animate-pulse"
        />
        <div className="text-xs font-bold text-brand">Memverifikasi sesi...</div>
      </div>
    );
  }

  // 2. Tenant Context Check
  if (!currentTenant) {
    return <Navigate to="/select-tenant" replace />;
  }

  // 3. Multi-Outlet check for Employees (must choose outlet explicitly if assigned to multiple)
  if (
    currentUser.role === 'KARYAWAN' &&
    currentUser.assignedOutletIds.length > 1 &&
    !currentOutlet
  ) {
    return <Navigate to="/select-outlet" replace />;
  }

  // 4. Role Authorization Check
  if (!allowedRoles.includes(currentUser.role)) {
    return <Navigate to="/unauthorized" replace />;
  }

  return <>{children}</>;
};

export const AutoRoleRedirect: React.FC = () => {
  const currentUser = repo.getCurrentUser();

  if (!currentUser) {
    return <Navigate to="/" replace />;
  }

  switch (currentUser.role) {
    case 'OWNER':
      return <Navigate to="/app/owner/dashboard" replace />;
    case 'ADMIN':
      return <Navigate to="/app/admin/dashboard" replace />;
    case 'KARYAWAN':
      return <Navigate to="/app/employee/shift" replace />;
    case 'SUPER_ADMIN':
      return <Navigate to="/platform/dashboard" replace />;
    default:
      return <Navigate to="/unauthorized" replace />;
  }
};
