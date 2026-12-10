import { ThemeToggle } from '../common/ThemeToggle';
import React, { useState, useEffect, useRef } from 'react';
import { repo } from '../../services/store';
import {
  authApi,
  normalizeClientEmail,
  validateClientIndonesianPhone
} from '../../services/authApi';
import { PWAInstallButton } from '../common/PWAInstallButton';
import { loadMidtransSnapScript } from '../../utils/midtransSnap';
import {
  Coffee,
  Store,
  Layers,
  ShieldCheck,
  Smartphone,
  WifiOff,
  TrendingUp,
  ArrowRight,
  CheckCircle2,
  Lock,
  Crown,
  Users,
  LogIn,
  KeyRound,
  Shield,
  AlertCircle,
  Eye,
  EyeOff,
  X,
  CreditCard,
  RefreshCw,
  ExternalLink
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import heroCoffeeBg from '../../assets/images/hero_coffeeshop_bg_clean_1794719032312.jpg';
import {
  LandingLegalFooterLinks,
  LegalModals,
  type LegalModalTab
} from './LegalModals';
import { WhatsAppFloatingButton } from './WhatsAppFloatingButton';

interface LandingPageProps {
  onLoginSuccess?: () => void;
  initialModal?: 'login' | 'register';
}

export const LandingPage: React.FC<LandingPageProps> = ({ onLoginSuccess, initialModal }) => {
  const navigate = useNavigate();
  const [showRegisterModal, setShowRegisterModal] = useState(initialModal === 'register');
  const [showLoginModal, setShowLoginModal] = useState(initialModal === 'login');
  const [legalModalTab, setLegalModalTab] = useState<LegalModalTab | null>(null);

  // Register state
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showRegisterPassword, setShowRegisterPassword] = useState(false);
  const [businessName, setBusinessName] = useState('');
  const [outletName, setOutletName] = useState('Outlet Pusat');
  const [outletAddress, setOutletAddress] = useState('Jl. Senopati Raya No. 45, Jakarta Selatan');
  const [selectedTier, setSelectedTier] = useState<'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE'>('FREE_TRIAL');
  const [billingMode, setBillingMode] = useState<'TRIAL' | 'PAID'>('TRIAL');
  const [landingBillingCycle, setLandingBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('ANNUAL');
  const [billingMonths, setBillingMonths] = useState<1 | 6 | 12>(12);
  const [paymentMethod, setPaymentMethod] = useState<'QRIS' | 'BCA_VA' | 'MANDIRI_VA' | 'GOPAY'>('QRIS');
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [isRegistering, setIsRegistering] = useState(false);
  const [emailCheckStatus, setEmailCheckStatus] = useState<'IDLE' | 'CHECKING' | 'VALID' | 'INVALID'>('IDLE');
  const [emailCheckMsg, setEmailCheckMsg] = useState<string | null>(null);
  const emailVerifyReqIdRef = useRef(0);
  const lastVerifiedEmailRef = useRef<string>('');
  const [registerPaymentSession, setRegisterPaymentSession] = useState<{
    userRole: string;
    businessName: string;
    tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
    billingMonths: number;
    paymentMethod: string;
    orderId?: string;
    snapToken?: string;
    redirectUrl?: string;
    clientKey?: string;
    snapScriptUrl?: string;
    isProduction?: boolean;
    simulationAllowed?: boolean;
    statusText: string;
    errorText?: string;
    isPaid?: boolean;
  } | null>(null);
  const [isCheckingRegPayment, setIsCheckingRegPayment] = useState(false);

  const getRegisterPlanPrice = (tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE', months: number) => {
    if (tier === 'FREE_TRIAL') return { base: 0, discount: 0, tax: 0, total: 0 };
    const monthly = tier === 'STARTER' ? 129000 : tier === 'BUSINESS' ? 249000 : 479000;
    const annualMonthly = tier === 'STARTER' ? 99000 : tier === 'BUSINESS' ? 199000 : 399000;
    const base = monthly * months;
    const discount =
      months === 12
        ? Math.max(0, base - annualMonthly * 12)
        : months === 6
        ? Math.round(base * 0.1)
        : 0;
    const taxable = base - discount;
    const tax = Math.round(taxable * 0.11);
    return { base, discount, tax, total: taxable + tax };
  };

  // Login state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Super Admin Bootstrap procedure state
  const [showBootstrapModal, setShowBootstrapModal] = useState(false);
  const [bootstrapName, setBootstrapName] = useState('');
  const [bootstrapEmail, setBootstrapEmail] = useState('');
  const [bootstrapPassword, setBootstrapPassword] = useState('');
  const [showBootstrapPassword, setShowBootstrapPassword] = useState(false);
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [showBootstrapSecret, setShowBootstrapSecret] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapSuccess, setBootstrapSuccess] = useState<string | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(false);
  const [isSuperAdminBootstrapped, setIsSuperAdminBootstrapped] = useState<boolean | null>(null);
  const [heroBgFailed, setHeroBgFailed] = useState(false);

  useEffect(() => {
    authApi.getSuperAdminStatus().then((res) => {
      setIsSuperAdminBootstrapped(res.isBootstrapped);
    });
  }, []);

  useEffect(() => {
    if (!showRegisterModal) {
      setRegisterPaymentSession(null);
      setIsCheckingRegPayment(false);
    }
  }, [showRegisterModal]);

  useEffect(() => {
    const anyModalOpen = showRegisterModal || showLoginModal || showBootstrapModal;
    if (!anyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowRegisterModal(false);
        setShowLoginModal(false);
        setShowBootstrapModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showRegisterModal, showLoginModal, showBootstrapModal]);

  const routeByRole = (role: string) => {
    switch (role) {
      case 'OWNER':
        navigate('/app/owner/dashboard');
        break;
      case 'ADMIN':
        navigate('/app/admin/dashboard');
        break;
      case 'KARYAWAN':
        navigate('/app/employee/shift');
        break;
      case 'SUPER_ADMIN':
        navigate('/platform/dashboard');
        break;
      default:
        navigate('/unauthorized');
    }
  };

  const handleVerifyGmail = async (rawEmail: string) => {
    const trimmed = normalizeClientEmail(rawEmail);
    if (!trimmed) {
      emailVerifyReqIdRef.current += 1;
      lastVerifiedEmailRef.current = '';
      setEmailCheckStatus('IDLE');
      setEmailCheckMsg(null);
      return false;
    }

    if (lastVerifiedEmailRef.current === trimmed && emailCheckStatus === 'VALID') {
      return true;
    }

    const reqId = ++emailVerifyReqIdRef.current;
    setEmailCheckStatus('CHECKING');
    setEmailCheckMsg('Memverifikasi alamat email secara otomatis...');
    try {
      const res = await authApi.verifyGoogleEmail(trimmed);
      if (reqId !== emailVerifyReqIdRef.current) {
        return false;
      }
      if (res.valid) {
        lastVerifiedEmailRef.current = trimmed;
        setEmailCheckStatus('VALID');
        setEmailCheckMsg(res.message || 'Alamat email terverifikasi dan siap digunakan.');
        return true;
      } else {
        lastVerifiedEmailRef.current = '';
        setEmailCheckStatus('INVALID');
        setEmailCheckMsg(
          res.error || res.message || 'Format alamat email tidak valid atau sudah terdaftar.'
        );
        return false;
      }
    } catch (err: any) {
      if (reqId !== emailVerifyReqIdRef.current) {
        return false;
      }
      lastVerifiedEmailRef.current = '';
      setEmailCheckStatus('INVALID');
      setEmailCheckMsg(err.message || 'Gagal memverifikasi alamat email.');
      return false;
    }
  };

  useEffect(() => {
    if (!showRegisterModal) return;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed) {
      emailVerifyReqIdRef.current += 1;
      lastVerifiedEmailRef.current = '';
      setEmailCheckStatus('IDLE');
      setEmailCheckMsg(null);
      return;
    }
    if (lastVerifiedEmailRef.current === trimmed && emailCheckStatus === 'VALID') {
      return;
    }
    // Auto-verify automatically shortly after user finishes typing an email address (contains '@' and domain)
    const atIdx = trimmed.indexOf('@');
    const hasDomainDot = atIdx > 0 && trimmed.slice(atIdx + 1).includes('.');
    if (!hasDomainDot) return;

    const timer = window.setTimeout(() => {
      handleVerifyGmail(trimmed);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [email, showRegisterModal]);

  const handleCheckRegistrationMidtransStatus = async (orderId: string, userRole: string) => {
    try {
      setIsCheckingRegPayment(true);
      setRegisterPaymentSession((prev) =>
        prev ? { ...prev, errorText: undefined } : prev
      );
      const statusRes = await repo.checkMidtransSubscriptionStatus(orderId);
      if (statusRes.paid) {
        setRegisterPaymentSession((prev) =>
          prev
            ? {
                ...prev,
                isPaid: true,
                statusText:
                  statusRes.message ||
                  `Pembayaran terkonfirmasi! Paket ${prev.tier} Anda sudah aktif.`,
                errorText: undefined
              }
            : prev
        );
        setTimeout(() => {
          setShowRegisterModal(false);
          setRegisterPaymentSession(null);
          if (onLoginSuccess) onLoginSuccess();
          routeByRole(userRole);
        }, 900);
        return;
      }

      setRegisterPaymentSession((prev) =>
        prev
          ? {
              ...prev,
              statusText:
                statusRes.message ||
                'Pembayaran masih berstatus PENDING di Midtrans. Selesaikan pembayaran terlebih dahulu lalu cek ulang.'
            }
          : prev
      );
    } catch (err: any) {
      setRegisterPaymentSession((prev) =>
        prev
          ? {
              ...prev,
              errorText: err.message || 'Gagal mengecek status pembayaran Midtrans.'
            }
          : prev
      );
    } finally {
      setIsCheckingRegPayment(false);
    }
  };

  const openRegistrationMidtransPopup = async (session: {
    userRole: string;
    orderId: string;
    snapToken: string;
    clientKey: string;
    snapScriptUrl: string;
  }) => {
    try {
      await loadMidtransSnapScript(session.snapScriptUrl, session.clientKey);
      if (!window.snap) {
        throw new Error('Midtrans Snap gagal dimuat di browser.');
      }
      window.snap.pay(session.snapToken, {
        onSuccess: async () => {
          await handleCheckRegistrationMidtransStatus(session.orderId, session.userRole);
        },
        onPending: () => {
          setRegisterPaymentSession((prev) =>
            prev
              ? {
                  ...prev,
                  statusText:
                    'Transaksi Midtrans berhasil dibuat! Selesaikan pembayaran sesuai metode yang dipilih, lalu klik "Cek Status Pembayaran".',
                  errorText: undefined
                }
              : prev
          );
        },
        onError: () => {
          setRegisterPaymentSession((prev) =>
            prev
              ? {
                  ...prev,
                  errorText:
                    'Popup Midtrans mengalami kendala atau dibatalkan. Silakan buka ulang popup atau gunakan tombol Halaman Bayar Midtrans.'
                }
              : prev
          );
        },
        onClose: () => {
          setRegisterPaymentSession((prev) =>
            prev
              ? {
                  ...prev,
                  statusText:
                    'Popup Midtrans ditutup. Jika sudah melakukan pembayaran, klik "Cek Status Pembayaran" atau buka ulang popup.'
                }
              : prev
          );
        }
      });
    } catch (err: any) {
      setRegisterPaymentSession((prev) =>
        prev
          ? {
              ...prev,
              errorText:
                err.message ||
                'Gagal memuat popup Midtrans Snap. Periksa Client Key Midtrans di server.'
            }
          : prev
      );
    }
  };

  const handleSimulateRegistrationCheckout = async () => {
    if (!registerPaymentSession) return;
    try {
      setIsCheckingRegPayment(true);
      setRegisterPaymentSession((prev) => (prev ? { ...prev, errorText: undefined } : prev));
      const tenant = repo.getCurrentTenant();
      const idempotencyKey = `reg_sim_${tenant?.id || 'tnt'}_${registerPaymentSession.tier}_${registerPaymentSession.billingMonths}_${Date.now()}`;
      const res = await repo.checkoutSubscription({
        tier: registerPaymentSession.tier,
        billingMonths: registerPaymentSession.billingMonths,
        billingCycle: registerPaymentSession.billingMonths === 12 ? 'ANNUAL' : 'MONTHLY',
        paymentMethod: 'SNAP_ALL',
        idempotencyKey
      });
      setRegisterPaymentSession((prev) =>
        prev
          ? {
              ...prev,
              isPaid: true,
              statusText:
                res.message ||
                `Paket ${prev.tier} (${prev.billingMonths} Bulan) berhasil diaktifkan via Simulasi Lokal (Dev)!`,
              errorText: undefined
            }
          : prev
      );
      const role = registerPaymentSession.userRole;
      setTimeout(() => {
        setShowRegisterModal(false);
        setRegisterPaymentSession(null);
        if (onLoginSuccess) onLoginSuccess();
        routeByRole(role);
      }, 800);
    } catch (err: any) {
      setRegisterPaymentSession((prev) =>
        prev
          ? {
              ...prev,
              errorText: err.message || 'Gagal mengaktifkan paket via simulasi lokal.'
            }
          : prev
      );
    } finally {
      setIsCheckingRegPayment(false);
    }
  };

  const startRegistrationMidtransCheckout = async (params: {
    userRole: string;
    businessName: string;
    tier: 'FREE_TRIAL' | 'STARTER' | 'BUSINESS' | 'ENTERPRISE';
    billingMonths: number;
    paymentMethod: string;
  }) => {
    const midCfg = await authApi.getMidtransConfig();
    if (!midCfg.configured || midCfg.keyModeMismatch) {
      setRegisterPaymentSession({
        userRole: params.userRole,
        businessName: params.businessName,
        tier: params.tier,
        billingMonths: params.billingMonths,
        paymentMethod: params.paymentMethod,
        isProduction: Boolean(midCfg.isProduction),
        simulationAllowed: Boolean(midCfg.simulationAllowed),
        statusText: midCfg.simulationAllowed
          ? 'Akun bisnis & outlet dasar sudah dibuat. Karena kredensial Midtrans belum diatur di server preview ini, Anda dapat langsung mengaktifkan paket via tombol "Simulasi Lokal (Dev)" di bawah atau masuk ke dashboard terlebih dahulu.'
          : 'Akun bisnis & outlet dasar sudah dibuat (Paket Free sementara), namun layanan pembayaran online Midtrans belum diaktifkan di server.',
        errorText: midCfg.keyModeMismatch ? midCfg.keyModeMismatchReason || undefined : undefined
      });
      return;
    }

    const snapRes = await authApi.createMidtransSnapTransaction({
      tier: params.tier,
      billingMonths: params.billingMonths,
      billingCycle: params.billingMonths === 12 ? 'ANNUAL' : 'MONTHLY',
      paymentMethod: params.paymentMethod
    });

    if (!snapRes.success || !snapRes.snapToken || !snapRes.orderId || !snapRes.clientKey) {
      setRegisterPaymentSession({
        userRole: params.userRole,
        businessName: params.businessName,
        tier: params.tier,
        billingMonths: params.billingMonths,
        paymentMethod: params.paymentMethod,
        simulationAllowed: Boolean(midCfg.simulationAllowed),
        statusText:
          'Akun bisnis & outlet dasar sudah dibuat (Paket Free sementara), namun sesi pembayaran Midtrans belum berhasil dimulai.',
        errorText:
          snapRes.error ||
          'Midtrans belum siap atau kredensial Midtrans belum valid di server.'
      });
      return;
    }

    const sessionPayload = {
      userRole: params.userRole,
      businessName: params.businessName,
      tier: params.tier,
      billingMonths: params.billingMonths,
      paymentMethod: params.paymentMethod,
      orderId: snapRes.orderId,
      snapToken: snapRes.snapToken,
      redirectUrl: snapRes.redirectUrl,
      clientKey: snapRes.clientKey,
      snapScriptUrl: snapRes.snapScriptUrl || 'https://app.sandbox.midtrans.com/snap/snap.js',
      isProduction: Boolean(snapRes.isProduction),
      simulationAllowed: Boolean(midCfg.simulationAllowed),
      statusText: 'Memuat popup pembayaran resmi Midtrans Snap...'
    };
    setRegisterPaymentSession(sessionPayload);
    await openRegistrationMidtransPopup({
      userRole: params.userRole,
      orderId: snapRes.orderId,
      snapToken: snapRes.snapToken,
      clientKey: snapRes.clientKey,
      snapScriptUrl: sessionPayload.snapScriptUrl
    });
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegisterError(null);
    setIsRegistering(true);

    try {
      const isEmailValid = await handleVerifyGmail(email);
      if (!isEmailValid) {
        setRegisterError(
          emailCheckMsg ||
            'Pendaftaran memerlukan alamat email aktif yang valid (contoh: owner@kopisenja.id atau namabisnis@gmail.com).'
        );
        setIsRegistering(false);
        return;
      }

      const phoneCheck = validateClientIndonesianPhone(phone);
      if (!phoneCheck.valid) {
        setRegisterError(
          phoneCheck.error ||
            'Nomor HP/WhatsApp tidak valid. Gunakan format 08..., 628..., atau +628... (10–15 digit angka).'
        );
        setIsRegistering(false);
        return;
      }

      const effectiveBillingMode = selectedTier === 'FREE_TRIAL' ? 'TRIAL' : billingMode;
      const regRes = await repo.registerBusiness({
        ownerName,
        email: normalizeClientEmail(email),
        phone: phoneCheck.normalizedPhone,
        password,
        businessName,
        outletName,
        outletAddress,
        tier: selectedTier,
        billingMode: effectiveBillingMode,
        billingMonths,
        paymentMethod
      });

      if (regRes.requiresMidtransPayment && regRes.pendingUpgrade) {
        await startRegistrationMidtransCheckout({
          userRole: regRes.user.role,
          businessName: regRes.tenant.name,
          tier: regRes.pendingUpgrade.tier,
          billingMonths: regRes.pendingUpgrade.billingMonths,
          paymentMethod: regRes.pendingUpgrade.paymentMethod
        });
        return;
      }

      setShowRegisterModal(false);
      if (onLoginSuccess) onLoginSuccess();
      routeByRole(regRes.user.role);
    } catch (err: any) {
      setRegisterError(err.message || 'Pendaftaran gagal.');
    } finally {
      setIsRegistering(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setIsLoggingIn(true);

    try {
      const trimmedId = loginIdentifier.trim();
      let cleanIdentifier = trimmedId.toLowerCase();

      if (trimmedId.includes('@')) {
        const emailParts = cleanIdentifier.split('@');
        if (emailParts.length !== 2 || !emailParts[0] || !emailParts[1]?.includes('.')) {
          setLoginError(
            'Format alamat email tidak valid (contoh: owner@kopisenja.id atau namabisnis@gmail.com).'
          );
          setIsLoggingIn(false);
          return;
        }
      } else {
        const phoneCheck = validateClientIndonesianPhone(trimmedId);
        if (!phoneCheck.valid) {
          setLoginError(
            phoneCheck.error ||
              'Nomor telepon tidak valid. Gunakan format 08..., 628..., atau +628... (10–15 digit angka).'
          );
          setIsLoggingIn(false);
          return;
        }
        cleanIdentifier = phoneCheck.normalizedPhone;
      }

      const res = await repo.login(cleanIdentifier, loginPassword);
      if (res.success && res.user) {
        setShowLoginModal(false);
        if (onLoginSuccess) onLoginSuccess();
        routeByRole(res.user.role);
      } else {
        setLoginError(res.message);
      }
    } catch (err: any) {
      setLoginError(err.message || 'Gagal memproses login.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleBootstrapSuperAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBootstrapError(null);
    setBootstrapSuccess(null);
    setIsBootstrapping(true);

    try {
      const res = await authApi.bootstrapSuperAdmin({
        name: bootstrapName,
        email: bootstrapEmail,
        password: bootstrapPassword,
        bootstrapSecret
      });

      if (res.success && res.user) {
        setBootstrapSuccess(res.message || 'Akun Super Admin berhasil diinisialisasi.');
        setIsSuperAdminBootstrapped(true);
        setTimeout(() => {
          setShowBootstrapModal(false);
          if (onLoginSuccess) onLoginSuccess();
          navigate('/platform/dashboard');
        }, 1200);
      } else {
        setBootstrapError(res.error || 'Gagal inisialisasi Super Admin.');
      }
    } catch (err: any) {
      setBootstrapError(err.message || 'Terjadi kesalahan server.');
    } finally {
      setIsBootstrapping(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-canvas text-ink flex flex-col justify-between selection:bg-accent/30">
      {/* Top Navbar */}
      <header className="px-3 sm:px-6 lg:px-8 py-2.5 sm:py-3 border-b border-line/80 bg-surface/95 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-2 sm:gap-6 min-w-0">
          <a
            href="#top"
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 shrink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded-xl py-0.5"
          >
            <img
              src="/khaeflow-mark.png"
              alt="Logo Resmi KHAEFLOW"
              className="w-9 h-9 sm:w-11 sm:h-11 object-contain shrink-0"
            />
            <span className="font-black text-base sm:text-xl tracking-tight text-ink leading-none whitespace-nowrap truncate">
              Khaeflow
            </span>
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-7 text-xs font-bold text-muted"
          >
            <a
              href="#fitur"
              className="hover:text-ink hover:underline decoration-accent decoration-2 underline-offset-8 transition-colors whitespace-nowrap shrink-0 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Fitur Unggulan
            </a>
            <a
              href="#harga"
              className="hover:text-ink hover:underline decoration-accent decoration-2 underline-offset-8 transition-colors whitespace-nowrap shrink-0 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            >
              Paket & Harga
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => {
                setLoginError(null);
                setShowLoginModal(true);
              }}
              className="px-3 sm:px-4 py-2 min-h-[40px] rounded-xl border border-line bg-surface hover:bg-subtle hover:border-gray-400 active:scale-[0.98] font-bold text-xs text-ink transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => {
                setRegisterError(null);
                setShowRegisterModal(true);
              }}
              className="px-3 sm:px-4 py-2 min-h-[40px] rounded-xl bg-panel text-on-panel font-extrabold text-xs hover:bg-panel-2 active:scale-[0.98] transition-all duration-150 shadow-xs cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            >
              <span className="sm:hidden">Daftar</span>
              <span className="hidden sm:inline">Daftar Bisnis</span>
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section with Warm Business Interior Background */}
      <section id="top" className="relative w-full overflow-hidden border-b border-accent/25 bg-panel-2">
        {/* Background Photo with Resilient Fallback */}
        {!heroBgFailed && (
          <img
            src={heroCoffeeBg}
            alt="Interior Bisnis & Outlet KHAEFLOW"
            referrerPolicy="no-referrer"
            onError={() => setHeroBgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01] select-none pointer-events-none"
          />
        )}

        {/* Balanced Dark Espresso & Warm Ambient Overlay for High Text Contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#2A2140]/80 via-[#1A2040]/70 to-[#2A2140]/90"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(26,32,64,0.6)_0%,rgba(26,32,64,0.22)_65%,rgba(26,32,64,0.68)_100%)]"
        />

        <div className="hero-copy relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-26 text-center">
          <p className="text-[11px] sm:text-xs font-bold tracking-[0.14em] uppercase text-accent-ink/90 mb-4 drop-shadow">
            POS Multi-Tenant · Offline-First · Siap Android
          </p>

          <h1 className="text-3xl sm:text-5xl lg:text-6xl font-black text-on-panel tracking-tight max-w-4xl mx-auto leading-[1.12] text-balance drop-shadow-[0_4px_16px_rgba(0,0,0,0.65)]">
            Solusi POS & Operasional Pintar untuk{' '}
            <span className="whitespace-nowrap">
              Berbagai Bisnis
            </span>
          </h1>

          <p className="mt-5 sm:mt-6 text-sm sm:text-base text-on-panel/90 max-w-xl mx-auto leading-relaxed font-medium drop-shadow-[0_2px_10px_rgba(0,0,0,0.75)]">
            Kasir POS, resep HPP otomatis, kontrol shift, payroll, dan pantau seluruh outlet dari mana saja.
          </p>

          <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 sm:gap-4 max-w-md sm:max-w-none mx-auto">
            <button
              type="button"
              onClick={() => {
                setRegisterError(null);
                setSelectedTier('STARTER');
                setBillingMode('TRIAL');
                setShowRegisterModal(true);
              }}
              className="group px-6 sm:px-8 py-3.5 min-h-[46px] rounded-2xl bg-accent hover:bg-accent text-ink font-black text-sm active:scale-[0.98] transition-all duration-150 shadow-xl shadow-black/40 flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line focus-visible:ring-offset-2 focus-visible:ring-offset-panel-2"
            >
              <span className="sm:hidden">Mulai Gratis (Trial 7 Hari / Free)</span>
              <span className="hidden sm:inline">Coba Starter Gratis 1 Minggu / Paket Free Rp 0</span>
              <ArrowRight className="w-4 h-4 text-ink transition-transform duration-150 group-hover:translate-x-0.5 shrink-0" />
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginError(null);
                setShowLoginModal(true);
              }}
              className="px-6 sm:px-8 py-3.5 min-h-[46px] rounded-2xl bg-[#1C120C]/80 hover:bg-panel active:scale-[0.98] backdrop-blur-md border border-line/35 hover:border-accent/70 text-on-panel font-bold text-sm transition-all duration-150 shadow-lg shadow-black/30 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-panel-2"
            >
              Masuk Kasir / Staf
            </button>
          </div>
        </div>
      </section>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
        {/* Feature Grid Section */}
        <section id="fitur" className="scroll-mt-20">
          <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12">
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-brand">
              Ekosistem Operasional Berbagai Bisnis
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-ink mt-2 tracking-tight text-balance">
              Semua Kendali Outlet, Resep, dan Kas dalam Satu Sistem
            </h2>
            <p className="text-xs sm:text-sm text-muted mt-2 leading-relaxed">
              Cepat di meja kasir, akurat di laporan bahan baku dan kas.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 text-left">
            {[
              {
                num: '01',
                icon: Layers,
                title: 'Resep Takaran & HPP Otomatis',
                desc: 'Stok bahan baku terpotong otomatis per transaksi, lengkap dengan hitung HPP & margin.'
              },
              {
                num: '02',
                icon: Lock,
                title: 'Kontrol Shift & Rekonsiliasi Kas',
                desc: 'Modal awal, hitung fisik laci, dan selisih kas tercatat otomatis dalam audit trail.'
              },
              {
                num: '03',
                icon: TrendingUp,
                title: 'Remote Monitoring Owner',
                desc: 'Pantau omzet, margin laba, dan menu terlaris semua cabang secara real-time.'
              },
              {
                num: '04',
                icon: WifiOff,
                title: 'Kasir Offline-First',
                desc: 'Tetap transaksi dan cetak struk saat offline; sinkron otomatis begitu internet kembali.'
              },
              {
                num: '05',
                icon: ShieldCheck,
                title: 'Payroll & Manajemen Insiden',
                desc: 'Verifikasi transparan barang rusak atau susut sebelum memengaruhi slip gaji.'
              },
              {
                num: '06',
                icon: Smartphone,
                title: 'Tablet, Web & Android',
                desc: 'Pasang sebagai PWA atau aplikasi Android dengan dukungan printer thermal.'
              }
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.num}
                  className="group p-4 sm:p-6 rounded-2xl sm:rounded-3xl bg-surface border border-line/80 shadow-xs hover:shadow-md hover:border-accent/50 hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between min-w-0"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3 mb-4">
                      <div className="w-11 h-11 rounded-2xl bg-canvas border border-line flex items-center justify-center text-brand group-hover:bg-panel group-hover:text-accent-ink transition-colors duration-200">
                        <Icon className="w-5 h-5" />
                      </div>
                      <span className="font-mono text-xs font-bold text-muted tabular-nums">
                        {feat.num}
                      </span>
                    </div>
                    <h3 className="font-black text-base text-ink tracking-tight">
                      {feat.title}
                    </h3>
                    <p className="text-xs sm:text-[13px] text-muted mt-2 leading-relaxed">
                      {feat.desc}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* SaaS Pricing Section on Landing Page */}
        <section id="harga" className="mt-16 sm:mt-24 text-left scroll-mt-20">
          <div className="text-center max-w-2xl mx-auto mb-8 sm:mb-10">
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-emerald-700">
              Paket Free Rp 0 · Starter Gratis Uji Coba 7 Hari
            </p>
            <h2 className="text-2xl sm:text-3xl font-black text-ink mt-2 tracking-tight text-balance">
              Pilih Paket Langganan SaaS Sesuai Skala Bisnis Anda
            </h2>
            <p className="text-xs sm:text-sm text-muted mt-2.5 leading-relaxed">
              Mulai dengan <strong className="text-ink">Paket Free (Rp 0)</strong> atau{' '}
              <strong className="text-ink">Starter Bisnis (Gratis Uji Coba 7 Hari — otomatis kembali ke Paket Free jika tidak diperpanjang)</strong>.
            </p>

            {/* Billing Cycle Toggle: Bulanan vs Tahunan (Default: Tahunan) */}
            <div className="mt-6 inline-flex items-center p-1.5 rounded-2xl bg-surface border border-accent/40 shadow-xs">
              <button
                type="button"
                onClick={() => {
                  setLandingBillingCycle('MONTHLY');
                  setBillingMonths(1);
                }}
                className={`px-4 py-2 min-h-[38px] rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  landingBillingCycle === 'MONTHLY'
                    ? 'bg-panel text-on-panel shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                Bulanan
              </button>
              <button
                type="button"
                onClick={() => {
                  setLandingBillingCycle('ANNUAL');
                  setBillingMonths(12);
                }}
                className={`px-4 py-2 min-h-[38px] rounded-xl text-xs font-extrabold transition flex items-center gap-1.5 cursor-pointer ${
                  landingBillingCycle === 'ANNUAL'
                    ? 'bg-panel text-on-panel shadow-xs'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <span>Tahunan</span>
                <span className="px-2 py-0.5 rounded-md bg-accent text-ink text-[10px] font-black">
                  Hemat ~20%
                </span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5 xl:gap-6 items-stretch">
            {[
              {
                id: 'FREE_TRIAL' as const,
                name: 'Free',
                monthlyPrice: 0,
                annualMonthlyPrice: 0,
                annualTotalText: 'Rp 0 / Selamanya',
                period: 'Selamanya',
                badge: 'Gratis Rp 0',
                quotas: '1 Outlet · 1 Akun Kasir',
                subtitle: 'Cocok untuk bisnis rintisan baru yang membutuhkan aplikasi kasir POS dasar tanpa biaya langganan.',
                highlightText: null,
                trialNote: null,
                ctaLabel: 'Mulai Paket Free (Rp 0)',
                features: [
                  '1 Outlet Aktif, 1 Akun Owner + 1 Akun Kasir',
                  'Kasir POS multi-pembayaran (Tunai, QRIS, Transfer/Debit)',
                  'Mode Offline-First: Tetap bisa transaksi & cetak struk saat internet mati (Aplikasi Web & Android)',
                  'Cetak struk thermal Bluetooth/USB standar (Logo Default KHAEFLOW)',
                  'Layar Pelanggan (CFD) Dasar dengan branding KHAEFLOW',
                  'Kontrol Buka/Tutup Shift Kasir & rekonsiliasi kas fisik',
                  'Katalog hingga 50 menu aktif, kategori, dan varian ukuran/harga',
                  'Ringkasan laporan penjualan di layar (View-Only, riwayat 30 hari terakhir)'
                ]
              },
              {
                id: 'STARTER' as const,
                name: 'Starter Bisnis',
                monthlyPrice: 129000,
                annualMonthlyPrice: 99000,
                annualTotalText: 'Rp 1.188.000 / tahun',
                period: '/ bln',
                badge: 'Gratis Uji Coba 7 Hari',
                quotas: '1 Outlet · 3 Akun Staf',
                subtitle: 'Cocok untuk bisnis satu cabang yang ingin menampilkan identitas brand pada struk serta mengelola stok bahan baku.',
                highlightText: null,
                trialNote: 'Gratis Uji Coba 7 Hari (Otomatis kembali ke Paket Free jika tidak diperpanjang, tanpa kehilangan data).',
                ctaLabel: 'Coba Gratis 7 Hari',
                features: [
                  '1 Outlet Aktif, hingga 3 Akun Staf (Kasir / Admin Outlet)',
                  'Katalog menu & riwayat transaksi tanpa batas (Unlimited)',
                  'Custom Struk Thermal (58mm/80mm) & Struk Digital: Ganti Logo di Struk, Nama Usaha, Tagline, Alamat, Info Wi-Fi, Sosmed, & Footer (Logo Header POS & CFD masih default KHAEFLOW)',
                  'Manajemen stok bahan baku, Purchase Order (PO), utang supplier, Stock Opname & Waste',
                  'Modul Inventaris Aset & Perlengkapan Operasional',
                  'Absensi kehadiran mandiri staf (Clock-In / Clock-Out)',
                  'Export laporan ke Dokumen PDF (.pdf) dan CSV (.csv)'
                ]
              },
              {
                id: 'BUSINESS' as const,
                name: 'Business Multi-Outlet',
                monthlyPrice: 249000,
                annualMonthlyPrice: 199000,
                annualTotalText: 'Rp 2.388.000 / tahun',
                period: '/ bln',
                badge: 'Paling Diminati',
                recommended: true,
                quotas: '2 Outlet · 7 Akun Staf',
                subtitle: 'Solusi lengkap untuk bisnis bertumbuh yang memiliki cabang dan membutuhkan perhitungan HPP otomatis, penggajian, serta branding penuh per outlet.',
                highlightText: 'Sudah termasuk 2 cabang — bukan bayar per outlet',
                trialNote: null,
                ctaLabel: 'Pilih Business Multi-Outlet',
                features: [
                  'Hingga 2 Cabang Outlet & hingga 7 Akun Staf (Hak Akses Bertingkat: Owner, Admin Outlet, Kasir dengan PIN 4 digit)',
                  'Full Custom Branding per Cabang: Custom Logo Aplikasi di Header POS, Pilih Outlet, Layar Pelanggan (CFD), Dashboard Owner, serta Custom Struk independen per cabang',
                  'Resep Takaran & Kalkulator HPP Otomatis (auto-deduct stok bahan baku & hitung margin real-time)',
                  'HR & Payroll Otomatis (Payroll Run, uang makan/transport, lembur, & Slip Gaji Digital Resmi)',
                  'Modul Berita Acara Insiden & Kerusakan dengan alur persetujuan Owner',
                  'Pantau Cabang Jarak Jauh (Real-Time) untuk omzet, arus kas, dan shift aktif',
                  'Export laporan lengkap ke PDF (.pdf), Microsoft Excel (.xlsx), dan CSV (.csv)'
                ]
              },
              {
                id: 'ENTERPRISE' as const,
                name: 'Enterprise Franchise',
                monthlyPrice: 479000,
                annualMonthlyPrice: 399000,
                annualTotalText: 'Rp 4.788.000 / tahun',
                period: '/ bln',
                badge: 'Skala Waralaba',
                quotas: '5 Cabang Outlet · 30 Akun Staf',
                subtitle: 'Solusi skala penuh untuk jaringan waralaba (franchise), grup F&B/ritel multi-cabang, dan tata kelola audit tingkat korporasi.',
                highlightText: null,
                trialNote: null,
                ctaLabel: 'Pilih Enterprise Franchise',
                features: [
                  'Termasuk hingga 5 Cabang Outlet (Ekspansi cabang tambahan +Rp 65.000 / cabang / bulan)',
                  'Hingga 30 Akun Staf (Dapat disesuaikan untuk skala jaringan besar)',
                  'Seluruh fitur Business Multi-Outlet (Full Custom Branding, HPP Otomatis, Payroll Kolektif, Monitoring Lintas Wilayah)',
                  'Export Lengkap: PDF (.pdf), Excel (.xlsx), CSV (.csv), plus Data Backup & Audit (.json)',
                  'Audit Trail Terpusat (rekam jejak aktivitas pengguna untuk cegah fraud)',
                  'Dukungan Multi-Kasir Paralel Tinggi & konsolidasi laba-rugi seluruh jaringan',
                  'Manajemen Multi-Gudang (Multi-Warehouse) & Prioritas Layanan SLA 99.9%'
                ]
              }
            ].map((plan) => {
              const isFree = plan.id === 'FREE_TRIAL';
              const isAnnual = landingBillingCycle === 'ANNUAL';
              const displayedMonthlyPrice = isFree
                ? 0
                : isAnnual
                ? plan.annualMonthlyPrice
                : plan.monthlyPrice;

              return (
                <div
                  key={plan.id}
                  className={`min-w-0 p-5 sm:p-6 rounded-2xl sm:rounded-3xl border flex flex-col justify-between transition-all duration-200 relative ${
                    plan.recommended
                      ? 'bg-gradient-to-b from-white to-canvas border-accent ring-2 ring-accent shadow-lg'
                      : 'bg-surface border-line/90 shadow-xs hover:shadow-md hover:border-accent/50'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3 min-h-[22px]">
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-extrabold tracking-wide uppercase ${
                          plan.id === 'FREE_TRIAL' || plan.id === 'STARTER'
                            ? 'text-emerald-700'
                            : plan.recommended
                            ? 'text-accent-ink'
                            : 'text-brand'
                        }`}
                      >
                        {plan.recommended && <Crown className="w-3.5 h-3.5 text-accent-ink shrink-0" />}
                        <span>{plan.badge}</span>
                      </span>
                    </div>

                    <h3 className="font-black text-lg text-ink tracking-tight leading-snug">
                      {plan.name}
                    </h3>

                    <p className="text-[11px] text-muted font-medium mt-1.5 leading-relaxed">
                      {plan.subtitle}
                    </p>

                    <div className="mt-3.5 mb-2 tabular-nums">
                      <div className="flex items-baseline gap-1">
                        <span className="text-2xl sm:text-[26px] font-black text-ink tracking-tight">
                          {isFree ? 'Rp 0' : `Rp ${displayedMonthlyPrice.toLocaleString('id-ID')}`}
                        </span>
                        <span className="text-xs text-muted font-semibold">
                          {isFree ? '/ Selamanya' : plan.period}
                        </span>
                      </div>

                      {!isFree && isAnnual ? (
                        <div className="text-[11px] text-emerald-700 font-bold mt-0.5">
                          <span className="line-through text-muted mr-1.5">
                            Rp {plan.monthlyPrice.toLocaleString('id-ID')}/bln
                          </span>
                          <span>({plan.annualTotalText})</span>
                        </div>
                      ) : !isFree ? (
                        <div className="text-[11px] text-muted font-medium mt-0.5">
                          Ditagih bulanan · Hemat ~20% dengan paket Tahunan
                        </div>
                      ) : (
                        <div className="text-[11px] text-emerald-700 font-bold mt-0.5">
                          Gratis selamanya tanpa biaya langganan
                        </div>
                      )}
                    </div>

                    <div className="text-xs font-extrabold text-brand mb-2 tabular-nums">
                      {plan.quotas}
                    </div>

                    {plan.highlightText && (
                      <div className="mb-3 px-2.5 py-1.5 rounded-xl bg-accent/15 border border-accent/40 text-[11px] font-extrabold text-ink leading-snug">
                        ✓ {plan.highlightText}
                      </div>
                    )}

                    {plan.trialNote && (
                      <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200/80 rounded-xl px-2.5 py-1.5 font-semibold mb-3 leading-relaxed">
                        {plan.trialNote}
                      </p>
                    )}

                    <div className="space-y-2.5 pt-3.5 border-t border-line text-xs text-muted">
                      {plan.features.map((f, i) => (
                        <div key={i} className="flex items-start gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          <span className="leading-snug">{f}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTier(plan.id);
                      setBillingMode(plan.id === 'FREE_TRIAL' || plan.id === 'STARTER' ? 'TRIAL' : 'PAID');
                      setBillingMonths(landingBillingCycle === 'ANNUAL' ? 12 : 1);
                      setRegisterError(null);
                      setShowRegisterModal(true);
                    }}
                    className={`mt-6 w-full py-2.5 px-4 min-h-[44px] rounded-xl font-extrabold text-xs transition-all duration-150 active:scale-[0.98] cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 ${
                      plan.id === 'FREE_TRIAL' || plan.id === 'STARTER'
                        ? 'bg-emerald-700 text-white hover:bg-emerald-800 shadow-xs'
                        : 'bg-panel text-on-panel hover:bg-panel-2 shadow-xs'
                    }`}
                  >
                    {plan.ctaLabel}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Catatan Bawah (Footer Pricing) */}
          <div className="mt-6 p-4 rounded-2xl bg-surface border border-line/80 text-center space-y-1 text-xs text-muted shadow-2xs">
            <p className="font-semibold text-ink">
              • Seluruh paket berbayar ditagih sesuai siklus pilihan dan dapat dibatalkan kapan saja tanpa penalti.
            </p>
            <p className="text-muted">
              • Upgrade paket berlaku instan dengan penyesuaian sisa masa aktif secara proporsional (prorata).
            </p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="pt-8 pb-24 sm:pb-24 px-4 sm:px-6 lg:px-8 border-t border-line/80 bg-canvas/60 w-full">
        <div className="max-w-6xl mx-auto">
          <LandingLegalFooterLinks onOpenLegalTab={(tab) => setLegalModalTab(tab)} />

          <div className="pt-4 mt-4 border-t border-line/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted">
            <p className="text-center sm:text-left font-medium text-muted">
              © 2026 KHAEFLOW · Platform POS Multi-Tenant untuk Berbagai Bisnis
            </p>

            <div className="flex items-center gap-3 shrink-0">
              {isSuperAdminBootstrapped ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50/90 border border-emerald-200/80 text-emerald-700 font-bold text-[11px]">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span>Super Admin: Aktif</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setBootstrapError(null);
                    setBootstrapSuccess(null);
                    setShowBootstrapModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-xl border border-line hover:border-gray-400 text-ink font-bold transition hover:bg-subtle active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <KeyRound className="w-3.5 h-3.5 text-accent-ink shrink-0" />
                  <span>Inisialisasi Super Admin</span>
                </button>
              )}
            </div>
          </div>
        </div>
      </footer>

      {/* Modal: Register Bisnis */}
      {showRegisterModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-panel-2/65 backdrop-blur-xs p-0 sm:p-4 overflow-y-auto animate-in fade-in duration-150">
          {/* Backdrop click dismiss */}
          <div
            className="fixed inset-0"
            onClick={() => setShowRegisterModal(false)}
            aria-hidden="true"
          />

          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="register-modal-title"
            className="relative w-full max-w-xl rounded-t-3xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/30 text-ink z-10 max-h-[92dvh] flex flex-col overflow-hidden animate-in slide-up sm:zoom-in-95 duration-150"
          >
            {/* Top Brand Accent Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary shrink-0" />

            {/* Sticky Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/khaeflow-mark.png"
                  alt="Logo Resmi KHAEFLOW"
                  className="w-10 h-10 sm:w-11 sm:h-11 object-contain shrink-0"
                />
                <div className="min-w-0">
                  <div className="text-[10px] font-black uppercase tracking-wider text-accent-ink">
                    Registrasi Tenant Baru
                  </div>
                  <h3 id="register-modal-title" className="text-lg sm:text-xl font-black text-ink truncate">
                    Daftar Bisnis Baru
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Tutup form pendaftaran"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-5 sm:p-6 pb-safe overflow-y-auto flex-1">
              {registerError && (
                <div className="mb-4 p-3 rounded-xl bg-red-50 text-red-700 text-xs border border-red-200 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{registerError}</span>
                </div>
              )}

              {registerPaymentSession ? (
                <div className="space-y-4 text-xs">
                  <div
                    className={`p-4 rounded-2xl border space-y-1.5 ${
                      registerPaymentSession.isPaid
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-black text-sm flex items-center gap-2">
                        {registerPaymentSession.isPaid ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : (
                          <CreditCard className="w-4 h-4 text-brand shrink-0" />
                        )}
                        <span>
                          {registerPaymentSession.isPaid
                            ? 'Pembayaran Berhasil Dikonfirmasi!'
                            : 'Menunggu Pembayaran Midtrans'}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-surface border border-amber-300 text-[10px] font-black uppercase">
                        {registerPaymentSession.isProduction ? 'Production' : 'Sandbox Simulasi'}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      Akun bisnis <strong>{registerPaymentSession.businessName}</strong> sudah terdaftar pada paket dasar{' '}
                      <strong>Free (Rp 0)</strong>. Selesaikan pembayaran Midtrans untuk langsung mengaktifkan paket{' '}
                      <strong>
                        {registerPaymentSession.tier} ({registerPaymentSession.billingMonths} Bulan)
                      </strong>
                      .
                    </p>
                  </div>

                  {registerPaymentSession.errorText && (
                    <div className="p-3 rounded-xl bg-red-50 text-red-700 text-[11px] border border-red-200 font-medium flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{registerPaymentSession.errorText}</span>
                    </div>
                  )}

                  <div className="p-4 rounded-2xl bg-canvas border border-line space-y-2">
                    {registerPaymentSession.orderId && (
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted font-semibold">Order ID Midtrans:</span>
                        <code className="font-black text-ink">{registerPaymentSession.orderId}</code>
                      </div>
                    )}
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted font-semibold">Total Tagihan (PPN 11%):</span>
                      <span className="font-black text-ink">
                        Rp{' '}
                        {getRegisterPlanPrice(
                          registerPaymentSession.tier,
                          registerPaymentSession.billingMonths
                        ).total.toLocaleString('id-ID')}
                      </span>
                    </div>
                    <div className="pt-1 border-t border-accent/20 text-[11px] text-ink">
                      {registerPaymentSession.statusText}
                    </div>
                  </div>

                  {!registerPaymentSession.isProduction && (
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-[11px] text-blue-900 leading-relaxed">
                      <strong>Panduan Tes Sandbox:</strong> Pilih metode bayar (mis. BCA VA / QRIS) di popup Midtrans, lalu bayar melalui{' '}
                      <a
                        href="https://simulator.sandbox.midtrans.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline font-bold"
                      >
                        simulator.sandbox.midtrans.com
                      </a>{' '}
                      dan klik <strong>Cek Status Pembayaran</strong>.
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    {registerPaymentSession.snapToken && registerPaymentSession.clientKey && registerPaymentSession.orderId ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            openRegistrationMidtransPopup({
                              userRole: registerPaymentSession.userRole,
                              orderId: registerPaymentSession.orderId!,
                              snapToken: registerPaymentSession.snapToken!,
                              clientKey: registerPaymentSession.clientKey!,
                              snapScriptUrl:
                                registerPaymentSession.snapScriptUrl ||
                                'https://app.sandbox.midtrans.com/snap/snap.js'
                            })
                          }
                          disabled={isCheckingRegPayment}
                          className="py-2.5 px-4 rounded-xl bg-panel hover:bg-panel-2 text-on-panel font-black flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                        >
                          <CreditCard className="w-4 h-4 text-accent-ink" />
                          <span>Buka Popup Midtrans Snap</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            handleCheckRegistrationMidtransStatus(
                              registerPaymentSession.orderId!,
                              registerPaymentSession.userRole
                            )
                          }
                          disabled={isCheckingRegPayment}
                          className="py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                        >
                          <RefreshCw className={`w-4 h-4 ${isCheckingRegPayment ? 'animate-spin' : ''}`} />
                          <span>{isCheckingRegPayment ? 'Memeriksa...' : 'Cek Status Pembayaran'}</span>
                        </button>
                      </>
                    ) : (
                      <>
                        {registerPaymentSession.simulationAllowed && (
                          <button
                            type="button"
                            disabled={isCheckingRegPayment}
                            onClick={handleSimulateRegistrationCheckout}
                            className="sm:col-span-2 py-2.5 px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>
                              {isCheckingRegPayment
                                ? 'Mengaktifkan Paket...'
                                : `Aktifkan Paket ${registerPaymentSession.tier} via Simulasi Lokal (Dev)`}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isCheckingRegPayment}
                          onClick={() =>
                            startRegistrationMidtransCheckout({
                              userRole: registerPaymentSession.userRole,
                              businessName: registerPaymentSession.businessName,
                              tier: registerPaymentSession.tier,
                              billingMonths: registerPaymentSession.billingMonths,
                              paymentMethod: registerPaymentSession.paymentMethod
                            })
                          }
                          className="sm:col-span-2 py-2.5 px-4 rounded-xl bg-panel hover:bg-panel-2 text-on-panel font-black flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-50"
                        >
                          <RefreshCw className="w-4 h-4 text-accent-ink" />
                          <span>Coba Buat Transaksi Midtrans Lagi</span>
                        </button>
                      </>
                    )}
                  </div>

                  {registerPaymentSession.redirectUrl && (
                    <a
                      href={registerPaymentSession.redirectUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-2.5 px-4 rounded-xl border border-accent bg-surface hover:bg-canvas text-ink font-bold flex items-center justify-center gap-2 transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-brand" />
                      <span>Buka Halaman Pembayaran Midtrans (Tab Baru)</span>
                    </a>
                  )}

                  <div className="pt-2 border-t border-line flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const role = registerPaymentSession.userRole;
                        setShowRegisterModal(false);
                        setRegisterPaymentSession(null);
                        if (onLoginSuccess) onLoginSuccess();
                        routeByRole(role);
                      }}
                      className="py-2 px-3 rounded-xl text-muted hover:text-ink hover:bg-subtle font-bold text-[11px] cursor-pointer transition"
                    >
                      Masuk Dashboard Dulu (Paket Free Sementara) →
                    </button>
                  </div>
                </div>
              ) : (
              <form onSubmit={handleRegister} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-bold text-ink mb-1">Nama Pemilik (Owner)</label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Budi Santoso"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-ink mb-1">Nama Brand / Bisnis</label>
                    <input
                      type="text"
                      required
                      placeholder="Contoh: Nusantara Rasa Mandiri"
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-bold text-ink mb-1">Email</label>
                    <div className="relative">
                      <input
                        type="email"
                        required
                        placeholder="owner@kopisenja.id atau namabisnis@gmail.com"
                        value={email}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setEmail(nextVal);
                          if (lastVerifiedEmailRef.current !== nextVal.trim().toLowerCase()) {
                            lastVerifiedEmailRef.current = '';
                          }
                          if (emailCheckStatus !== 'IDLE') {
                            setEmailCheckStatus('IDLE');
                            setEmailCheckMsg(null);
                          }
                        }}
                        onBlur={(e) => {
                          const trimmed = e.target.value.trim().toLowerCase();
                          if (
                            trimmed &&
                            !(lastVerifiedEmailRef.current === trimmed && emailCheckStatus === 'VALID') &&
                            emailCheckStatus !== 'CHECKING'
                          ) {
                            handleVerifyGmail(trimmed);
                          }
                        }}
                        className={`w-full px-3.5 py-2.5 pr-9 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border font-medium focus:outline-none focus:ring-2 transition-colors ${
                          emailCheckStatus === 'VALID'
                            ? 'border-emerald-400 bg-emerald-50/30 focus:ring-emerald-500'
                            : emailCheckStatus === 'INVALID'
                            ? 'border-red-400 bg-red-50/30 focus:ring-red-500'
                            : 'border-line focus:ring-accent'
                        }`}
                      />
                      {emailCheckStatus === 'CHECKING' && (
                        <RefreshCw
                          aria-label="Sedang memverifikasi email"
                          className="w-4 h-4 text-amber-600 animate-spin absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        />
                      )}
                      {emailCheckStatus === 'VALID' && (
                        <CheckCircle2
                          aria-label="Email terverifikasi"
                          className="w-4 h-4 text-emerald-600 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        />
                      )}
                      {emailCheckStatus === 'INVALID' && (
                        <AlertCircle
                          aria-label="Email tidak valid"
                          className="w-4 h-4 text-red-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        />
                      )}
                    </div>
                    {emailCheckMsg && (
                      <p
                        className={`text-[11px] font-bold mt-1.5 leading-snug ${
                          emailCheckStatus === 'VALID'
                            ? 'text-emerald-700'
                            : emailCheckStatus === 'INVALID'
                            ? 'text-red-600'
                            : 'text-amber-700'
                        }`}
                      >
                        {emailCheckStatus === 'VALID' ? '✓ ' : emailCheckStatus === 'INVALID' ? '✕ ' : '• '}
                        {emailCheckMsg}
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="block font-bold text-ink mb-1">No. WhatsApp</label>
                    <input
                      type="tel"
                      required
                      placeholder="081234567890 atau +6281234567890"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-bold text-ink mb-1">Nama Outlet Pertama</label>
                    <input
                      type="text"
                      required
                      placeholder="Outlet Pusat"
                      value={outletName}
                      onChange={(e) => setOutletName(e.target.value)}
                      className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-ink mb-1">Password Akun (Min 10 Karakter)</label>
                    <div className="relative flex items-center">
                      <input
                        type={showRegisterPassword ? 'text' : 'password'}
                        minLength={10}
                        required
                        placeholder="Minimal 10 karakter unik"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full px-3.5 py-2.5 pr-11 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegisterPassword(!showRegisterPassword)}
                        className="absolute right-1.5 min-h-[40px] min-w-[40px] flex items-center justify-center text-muted hover:text-brand cursor-pointer"
                        tabIndex={-1}
                        title={showRegisterPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                      >
                        {showRegisterPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-ink mb-1">Alamat Outlet</label>
                  <input
                    type="text"
                    required
                    placeholder="Jl. Senopati No. 45, Jakarta"
                    value={outletAddress}
                    onChange={(e) => setOutletAddress(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>

                <div>
                  <label className="block font-bold text-ink mb-1.5">Pilih Paket Langganan SaaS:</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'FREE_TRIAL', label: 'Free', price: 'Rp 0', quota: '1 Outlet • 1 Kasir', popular: false },
                      { id: 'STARTER', label: 'Starter Bisnis', price: 'Mulai Rp 99rb/bln', quota: '1 Outlet • 3 Staf', popular: false },
                      { id: 'BUSINESS', label: 'Business', price: 'Mulai Rp 199rb/bln', quota: '2 Outlet • 7 Staf', popular: true },
                      { id: 'ENTERPRISE', label: 'Enterprise', price: 'Mulai Rp 399rb/bln', quota: '5 Outlet • 30 Staf', popular: false }
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setSelectedTier(p.id as any);
                          if (p.id === 'FREE_TRIAL' || p.id === 'STARTER') {
                            setBillingMode('TRIAL');
                          } else {
                            setBillingMode('PAID');
                          }
                        }}
                        className={`p-3 rounded-2xl border text-center transition cursor-pointer flex flex-col justify-between relative ${
                          selectedTier === p.id
                            ? p.id === 'FREE_TRIAL'
                              ? 'border-emerald-700 bg-emerald-700 text-white font-black shadow-sm'
                              : 'border-strong bg-panel text-on-panel font-black shadow-sm'
                            : 'border-line bg-canvas text-ink font-semibold hover:border-accent'
                        }`}
                      >
                        <div>
                          {p.popular && (
                            <div className="inline-flex items-center justify-center gap-1 px-1.5 py-0.5 rounded-full bg-accent/25 text-accent-ink text-[9px] font-black uppercase tracking-wider mb-1">
                              <Crown className="w-2.5 h-2.5 text-accent-ink" />
                              <span>Diminati</span>
                            </div>
                          )}
                          <div className="text-xs flex items-center justify-center gap-1">
                            {p.popular && <Crown className="w-3 h-3 text-accent-ink shrink-0" />}
                            <span>{p.label}</span>
                          </div>
                          <div className="text-[10px] opacity-90 mt-0.5">{p.price}</div>
                        </div>
                        <div className="text-[9px] opacity-75 mt-1 pt-1 border-t border-current/15">{p.quota}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {selectedTier === 'FREE_TRIAL' ? (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-extrabold">Paket Free (Rp 0 • 1 Outlet • 1 Akun Staf)</div>
                      <div className="text-emerald-700 mt-0.5">
                        Langsung aktif gratis selamanya (Rp 0) untuk 1 Outlet dan 1 Akun Staf. Anda dapat mencoba Free Trial 1 Minggu di paket Starter Bisnis atau upgrade kapan saja dari dashboard Owner.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-canvas border border-accent/40 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-ink">Mode Aktivasi Paket {selectedTier === 'STARTER' ? 'Starter Bisnis' : selectedTier}:</span>
                    </div>
                    {selectedTier === 'STARTER' ? (
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setBillingMode('TRIAL')}
                          className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                            billingMode === 'TRIAL'
                              ? 'bg-emerald-700 text-white border-emerald-700 font-bold'
                              : 'bg-surface text-ink border-line'
                          }`}
                        >
                          <div className="text-xs font-extrabold">Free Trial 1 Minggu (Rp 0)</div>
                          <div className="text-[10px] opacity-85">Habis trial 7 hari otomatis ganti ke paket Free</div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBillingMode('PAID')}
                          className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                            billingMode === 'PAID'
                              ? 'bg-panel text-on-panel border-strong font-bold'
                              : 'bg-surface text-ink border-line'
                          }`}
                        >
                          <div className="text-xs font-extrabold">Bayar Langsung Rp 129.000/bln</div>
                          <div className="text-[10px] opacity-85">Status langsung ACTIVE + Struk Invoice</div>
                        </button>
                      </div>
                    ) : (
                      <div className="p-2.5 rounded-xl bg-surface border border-line text-[11px] text-ink font-medium">
                        Paket <strong>{selectedTier === 'BUSINESS' ? 'Business Multi-Outlet (Sudah termasuk 2 cabang • 7 Staf)' : 'Enterprise Franchise (Termasuk hingga 5 cabang • 30 Staf)'}</strong> diaktifkan langsung dengan metode pembayaran di bawah.
                      </div>
                    )}

                    {(billingMode === 'PAID' || selectedTier === 'BUSINESS' || selectedTier === 'ENTERPRISE') && (
                      <div className="pt-2 border-t border-line/80 space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block font-bold text-ink mb-1">Durasi Berlangganan</label>
                            <select
                              value={billingMonths}
                              onChange={(e) => setBillingMonths(Number(e.target.value) as 1 | 6 | 12)}
                              className="w-full px-3 py-2 rounded-xl border border-line bg-surface font-bold text-xs"
                            >
                              <option value={1}>1 Bulan (Normal)</option>
                              <option value={6}>6 Bulan (Hemat 10%)</option>
                              <option value={12}>12 Bulan / Tahunan (Hemat 20%)</option>
                            </select>
                          </div>
                          <div>
                            <label className="block font-bold text-ink mb-1">Metode Pembayaran</label>
                            <select
                              value={paymentMethod}
                              onChange={(e) => setPaymentMethod(e.target.value as any)}
                              className="w-full px-3 py-2 rounded-xl border border-line bg-surface font-bold text-xs"
                            >
                              <option value="QRIS">QRIS Instan (Semua Bank/E-Wallet)</option>
                              <option value="BCA_VA">BCA Virtual Account</option>
                              <option value="MANDIRI_VA">Mandiri Virtual Account</option>
                              <option value="GOPAY">GoPay / OVO</option>
                            </select>
                          </div>
                        </div>

                        {(() => {
                          const calc = getRegisterPlanPrice(selectedTier, billingMonths);
                          return (
                            <div className="p-3 rounded-xl bg-surface border border-line flex items-center justify-between tabular-nums">
                              <div>
                                <div className="text-[11px] font-bold text-ink">
                                  Total Pembayaran ({billingMonths} Bulan • Termasuk PPN 11%)
                                </div>
                                <div className="text-[10px] text-muted">
                                  Metode: {paymentMethod.replace('_', ' ')} • Popup Pembayaran Midtrans Snap
                                </div>
                              </div>
                              <div className="text-sm font-black text-ink">
                                Rp {calc.total.toLocaleString('id-ID')}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}

                <div className="p-3.5 rounded-2xl bg-canvas border border-line text-[11px] text-muted">
                  Data bisnis dan outlet Anda terisolasi penuh secara aman dan siap langsung digunakan.
                </div>

                <div className="pt-2 flex gap-3">
                  <button
                    type="button"
                    onClick={() => setShowRegisterModal(false)}
                    className="flex-1 py-3 rounded-2xl border border-line font-bold cursor-pointer hover:bg-subtle transition"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isRegistering}
                    className="flex-1 py-3 rounded-2xl bg-panel text-on-panel font-black hover:bg-panel-2 disabled:opacity-50 cursor-pointer transition"
                  >
                    {isRegistering
                      ? 'Memproses...'
                      : selectedTier === 'FREE_TRIAL'
                      ? 'Daftar Paket Free (Rp 0)'
                      : selectedTier === 'STARTER' && billingMode === 'TRIAL'
                      ? 'Mulai Free Trial 1 Minggu (Rp 0)'
                      : 'Buat Akun & Bayar Midtrans'}
                  </button>
                </div>
              </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Login */}
      {showLoginModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-panel-2/65 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-150">
          {/* Backdrop click dismiss */}
          <div
            className="fixed inset-0"
            onClick={() => setShowLoginModal(false)}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-surface shadow-2xl border border-accent/30 text-ink z-10 overflow-hidden animate-in slide-up sm:zoom-in-95 duration-150">
            {/* Top Brand Accent Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-panel via-accent to-primary" />

            <div className="px-5 sm:px-6 py-4 border-b border-line flex items-center justify-between bg-surface">
              <div className="flex items-center gap-3">
                <img
                  src="/khaeflow-mark.png"
                  alt="Logo Resmi KHAEFLOW"
                  className="w-11 h-11 object-contain shrink-0"
                />
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider text-accent-ink">
                    Autentikasi Akun
                  </div>
                  <h3 className="text-base font-black text-ink">Masuk ke KHAEFLOW</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowLoginModal(false)}
                className="w-11 h-11 sm:w-9 sm:h-9 rounded-xl text-muted hover:text-ink hover:bg-canvas flex items-center justify-center cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                aria-label="Tutup form masuk"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 pb-safe">
              {loginError && (
                <div className="mb-3 p-3 rounded-xl bg-red-50 text-red-700 text-xs border border-red-200 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{loginError}</span>
                </div>
              )}

              <form onSubmit={handleLogin} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-ink mb-1">Email atau No. Telepon</label>
                  <input
                    type="text"
                    required
                    placeholder="owner@kopisenja.id atau 081234567890"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                  />
                </div>

                <div>
                  <label className="block font-bold text-ink mb-1">Password</label>
                  <div className="relative flex items-center">
                    <input
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      placeholder="Password akun Anda"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-11 min-h-[44px] sm:min-h-[40px] text-base sm:text-xs rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword(!showLoginPassword)}
                      className="absolute right-1.5 min-h-[40px] min-w-[40px] flex items-center justify-center text-muted hover:text-brand cursor-pointer"
                      tabIndex={-1}
                      title={showLoginPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isLoggingIn}
                    className="w-full py-3 min-h-[44px] rounded-2xl bg-panel text-on-panel font-black hover:bg-panel-2 transition disabled:opacity-50 cursor-pointer"
                  >
                    {isLoggingIn ? 'Memverifikasi...' : 'Masuk Sekarang'}
                  </button>
                </div>

                <div className="text-center pt-2">
                  <span className="text-muted text-[11px]">Belum punya akun? </span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowLoginModal(false);
                      setShowRegisterModal(true);
                    }}
                    className="font-bold text-brand underline text-[11px] cursor-pointer"
                  >
                    Daftar Bisnis Baru
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Bootstrap Super Admin */}
      {showBootstrapModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-panel-2/65 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          {/* Backdrop click dismiss */}
          <div
            className="fixed inset-0"
            onClick={() => setShowBootstrapModal(false)}
            aria-hidden="true"
          />

          <div className="relative w-full max-w-md rounded-3xl bg-surface shadow-2xl border border-purple-300 text-ink z-10 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="h-1.5 w-full bg-gradient-to-r from-purple-900 via-purple-600 to-panel" />

            <div className="px-6 py-4 border-b border-line flex items-center justify-between bg-surface">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-200 flex items-center justify-center text-purple-700">
                  <Shield className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider text-purple-700">
                    Otorisasi Master Platform
                  </div>
                  <h3 className="text-base font-black text-ink">Inisialisasi Super Admin</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowBootstrapModal(false)}
                className="w-9 h-9 rounded-xl text-muted hover:text-ink hover:bg-subtle flex items-center justify-center cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                aria-label="Tutup form Super Admin"
                title="Tutup (Esc)"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6">
              <div className="p-3 mb-4 rounded-xl bg-purple-50 border border-purple-200 text-purple-900 text-[11px] leading-relaxed">
                <strong>Prosedur Terlindungi Server:</strong> Akun Super Admin hanya dapat diinisialisasi SATU KALI. Kunci rahasia bootstrap (server secret) wajib dicocokkan sebelum pembuatan akun diizinkan.
              </div>

              {bootstrapError && (
                <div className="mb-3 p-3 rounded-xl bg-red-50 text-red-700 text-xs border border-red-200 font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{bootstrapError}</span>
                </div>
              )}

              {bootstrapSuccess && (
                <div className="mb-3 p-3 rounded-xl bg-emerald-50 text-emerald-800 text-xs border border-emerald-200 font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>{bootstrapSuccess}</span>
                </div>
              )}

              <form onSubmit={handleBootstrapSuperAdmin} className="space-y-3.5 text-xs">
                <div>
                  <label className="block font-bold text-ink mb-1">Nama Administrator Platform</label>
                  <input
                    type="text"
                    required
                    placeholder="Platform Super Admin"
                    value={bootstrapName}
                    onChange={(e) => setBootstrapName(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-ink mb-1">Email Super Admin</label>
                  <input
                    type="email"
                    required
                    placeholder="master@khaeflow.com"
                    value={bootstrapEmail}
                    onChange={(e) => setBootstrapEmail(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div>
                  <label className="block font-bold text-ink mb-1">Password Super Admin (Min 10 Karakter)</label>
                  <div className="relative flex items-center">
                    <input
                      type={showBootstrapPassword ? 'text' : 'password'}
                      minLength={10}
                      required
                      placeholder="Minimal 10 karakter kuat"
                      value={bootstrapPassword}
                      onChange={(e) => setBootstrapPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-line font-medium focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowBootstrapPassword(!showBootstrapPassword)}
                      className="absolute right-3 p-1 text-muted hover:text-purple-600 cursor-pointer"
                      tabIndex={-1}
                      title={showBootstrapPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    >
                      {showBootstrapPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-ink mb-1">Kunci Rahasia Bootstrap (Server Secret)</label>
                  <div className="relative flex items-center">
                    <input
                      type={showBootstrapSecret ? 'text' : 'password'}
                      required
                      placeholder="Kunci master platform dari server environment"
                      value={bootstrapSecret}
                      onChange={(e) => setBootstrapSecret(e.target.value)}
                      className="w-full px-3.5 py-2.5 pr-10 rounded-xl border border-line font-mono font-medium focus:outline-none focus:ring-2 focus:ring-purple-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowBootstrapSecret(!showBootstrapSecret)}
                      className="absolute right-3 p-1 text-muted hover:text-purple-600 cursor-pointer"
                      tabIndex={-1}
                      title={showBootstrapSecret ? 'Sembunyikan kunci' : 'Lihat kunci'}
                    >
                      {showBootstrapSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="pt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowBootstrapModal(false)}
                    className="flex-1 py-2.5 rounded-xl border border-line font-bold hover:bg-subtle cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isBootstrapping}
                    className="flex-1 py-2.5 rounded-xl bg-purple-800 text-white font-extrabold hover:bg-purple-900 transition disabled:opacity-50 cursor-pointer"
                  >
                    {isBootstrapping ? 'Menginisialisasi...' : 'Inisialisasi Super Admin'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Legal & Tentang Kami (Syarat & Ketentuan, Privasi, Refund, About) */}
      <LegalModals
        activeTab={legalModalTab}
        onSelectTab={(tab) => setLegalModalTab(tab)}
        onClose={() => setLegalModalTab(null)}
      />

      {/* Floating CS WhatsApp Button (auto-hides when a modal is open on mobile/desktop) */}
      <WhatsAppFloatingButton
        hidden={Boolean(
          showRegisterModal || showLoginModal || showBootstrapModal || legalModalTab
        )}
      />
    </div>
  );
};
