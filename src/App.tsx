import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute, AutoRoleRedirect } from './components/routing/RoleGuards';
import { OfflineBanner } from './components/common/OfflineBanner';

const LandingPage = lazy(() =>
  import('./components/landing/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const CustomerFacingDisplay = lazy(() =>
  import('./components/cfd/CustomerFacingDisplay').then((m) => ({
    default: m.CustomerFacingDisplay
  }))
);
const CFDPairingPage = lazy(() =>
  import('./components/cfd/CFDPairingPage').then((m) => ({ default: m.CFDPairingPage }))
);
const SelectTenantPage = lazy(() =>
  import('./components/routing/SelectTenantPage').then((m) => ({ default: m.SelectTenantPage }))
);
const SelectOutletPage = lazy(() =>
  import('./components/routing/SelectOutletPage').then((m) => ({ default: m.SelectOutletPage }))
);
const UnauthorizedPage = lazy(() =>
  import('./components/routing/UnauthorizedPage').then((m) => ({ default: m.UnauthorizedPage }))
);
const SuperAdminPlatformDashboard = lazy(() =>
  import('./components/routing/SuperAdminPlatformDashboard').then((m) => ({
    default: m.SuperAdminPlatformDashboard
  }))
);
const CoffeeShopAppShell = lazy(() =>
  import('./components/layout/CoffeeShopAppShell').then((m) => ({
    default: m.CoffeeShopAppShell
  }))
);

function RouteLoadingFallback() {
  return (
    <div className="min-h-[100dvh] bg-canvas text-ink flex flex-col items-center justify-center gap-4 p-6">
      <img
        src="/khaeflow-logo-full.png"
        alt="Logo Resmi KHAEFLOW"
        className="h-20 sm:h-24 w-auto object-contain animate-pulse"
      />
      <div className="text-xs font-bold text-brand">Memuat KHAEFLOW...</div>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <OfflineBanner />
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          {/* Public & Landing Routes */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LandingPage initialModal="login" />} />
          <Route path="/register" element={<LandingPage initialModal="register" />} />

          {/* Customer Facing Display (CFD) - Independent read-only screen for 2nd monitor or tablet */}
          <Route path="/display/customer/:displayToken" element={<CustomerFacingDisplay />} />
          <Route path="/display/pair" element={<CFDPairingPage />} />

          {/* Context Selectors */}
          <Route path="/select-tenant" element={<SelectTenantPage />} />
          <Route path="/select-outlet" element={<SelectOutletPage />} />
          <Route path="/unauthorized" element={<UnauthorizedPage />} />

          {/* Super Admin Platform */}
          <Route
            path="/platform/dashboard"
            element={
              <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                <SuperAdminPlatformDashboard />
              </ProtectedRoute>
            }
          />

          {/* Owner Dashboard */}
          <Route
            path="/app/owner/dashboard"
            element={
              <ProtectedRoute allowedRoles={['OWNER']}>
                <CoffeeShopAppShell forcedRole="OWNER" defaultTab="monitoring" />
              </ProtectedRoute>
            }
          />

          {/* Admin Dashboard */}
          <Route
            path="/app/admin/dashboard"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'OWNER']}>
                <CoffeeShopAppShell forcedRole="ADMIN" defaultTab="ingredients" />
              </ProtectedRoute>
            }
          />

          {/* Employee / Barista Cashier & Shift Dashboard */}
          <Route
            path="/app/employee/shift"
            element={
              <ProtectedRoute allowedRoles={['KARYAWAN', 'ADMIN', 'OWNER']}>
                <CoffeeShopAppShell forcedRole="KARYAWAN" defaultTab="pos" />
              </ProtectedRoute>
            }
          />

          {/* Fallback & Auto Role Route */}
          <Route path="/app" element={<AutoRoleRedirect />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
