import React, { useState, useEffect } from 'react';
import { repo } from '../../services/store';
import { validateClientIndonesianPhone } from '../../services/authApi';
import { formatDate } from '../../utils/formatters';
import { Modal } from './Modal';
import { Button } from './Button';
import { Input } from './Input';
import { Badge } from './Badge';
import {
  User as UserIcon,
  Mail,
  Phone,
  Shield,
  Building2,
  Store,
  Calendar,
  KeyRound,
  Lock,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

interface AccountProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AccountProfileModal: React.FC<AccountProfileModalProps> = ({ isOpen, onClose }) => {
  const currentUser = repo.getCurrentUser();
  const currentTenant = repo.getCurrentTenant();
  const allOutlets = repo.getOutlets();

  const [activeSection, setActiveSection] = useState<'BIODATA' | 'SECURITY'>('BIODATA');

  // Biodata edit state
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // PIN edit state (for OWNER, ADMIN, KARYAWAN)
  const [newOperationalPin, setNewOperationalPin] = useState('');
  const [isSavingPin, setIsSavingPin] = useState(false);
  const [pinNotice, setPinNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [passwordNotice, setPasswordNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen && currentUser) {
      setName(currentUser.name || '');
      setPhone(currentUser.phone || '');
      setNewOperationalPin('');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setProfileNotice(null);
      setPinNotice(null);
      setPasswordNotice(null);
      setActiveSection('BIODATA');
    }
  }, [isOpen, currentUser?.id]);

  if (!currentUser) return null;

  const isSuperAdmin = currentUser.role === 'SUPER_ADMIN';
  const isOwner = currentUser.role === 'OWNER';

  const roleLabel =
    currentUser.role === 'SUPER_ADMIN'
      ? 'Super Admin Platform'
      : currentUser.role === 'OWNER'
      ? 'Owner (Pemilik Bisnis)'
      : currentUser.role === 'ADMIN'
      ? 'Admin Outlet'
      : 'Karyawan / Kasir';

  const assignedOutlets = isOwner
    ? allOutlets
    : allOutlets.filter((o) => (currentUser.assignedOutletIds || []).includes(o.id));

  const initials = (currentUser.name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const handleSaveBiodata = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileNotice(null);

    if (name.trim().length < 2) {
      setProfileNotice({
        type: 'error',
        text: 'Nama lengkap minimal terdiri dari 2 karakter.'
      });
      return;
    }

    let cleanPhone = phone.trim();
    if (cleanPhone.length > 0 || !isSuperAdmin) {
      const phoneCheck = validateClientIndonesianPhone(cleanPhone);
      if (!phoneCheck.valid) {
        setProfileNotice({
          type: 'error',
          text:
            phoneCheck.error ||
            'Nomor WhatsApp tidak valid. Gunakan format 08..., 628..., atau +628... (10–15 digit).'
        });
        return;
      }
      cleanPhone = phoneCheck.normalizedPhone;
    }

    setIsSavingProfile(true);
    try {
      const res = await repo.updateOwnProfile({
        name: name.trim(),
        phone: cleanPhone
      });
      setPhone(res.user.phone || cleanPhone);
      setProfileNotice({
        type: 'success',
        text: res.message || 'Biodata profil akun berhasil diperbarui.'
      });
    } catch (err: any) {
      setProfileNotice({
        type: 'error',
        text: err.message || 'Gagal memperbarui biodata profil.'
      });
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleSaveOperationalPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinNotice(null);

    const cleanPin = newOperationalPin.trim();
    if (!/^\d{4}$/.test(cleanPin)) {
      setPinNotice({
        type: 'error',
        text: 'PIN layar kasir harus terdiri dari 4 digit angka.'
      });
      return;
    }

    setIsSavingPin(true);
    try {
      await repo.updateOwnProfile({
        operationalPin: cleanPin
      });
      setNewOperationalPin('');
      setPinNotice({
        type: 'success',
        text: 'PIN layar kasir 4-digit berhasil diperbarui dan disinkronkan ke perangkat ini.'
      });
    } catch (err: any) {
      setPinNotice({
        type: 'error',
        text: err.message || 'Gagal memperbarui PIN layar kasir.'
      });
    } finally {
      setIsSavingPin(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordNotice(null);

    if (!currentPassword) {
      setPasswordNotice({
        type: 'error',
        text: 'Masukkan password saat ini.'
      });
      return;
    }

    if (newPassword.length < 10) {
      setPasswordNotice({
        type: 'error',
        text: 'Password baru minimal harus terdiri dari 10 karakter.'
      });
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setPasswordNotice({
        type: 'error',
        text: 'Konfirmasi password baru tidak cocok.'
      });
      return;
    }

    setIsSavingPassword(true);
    try {
      const res = await repo.changeOwnPassword({
        currentPassword,
        newPassword
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordNotice({
        type: 'success',
        text: res.message || 'Password akun berhasil diperbarui.'
      });
    } catch (err: any) {
      setPasswordNotice({
        type: 'error',
        text: err.message || 'Gagal mengubah password akun.'
      });
    } finally {
      setIsSavingPassword(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Profil & Biodata Akun Saya"
      kicker={`Identitas Akun • ${roleLabel}`}
      subtitle="Lihat biodata resmi akun, informasi penugasan bisnis/cabang, serta pengaturan keamanan akun Anda"
      maxWidth="lg"
    >
      <div className="space-y-5 text-xs">
        {/* Top Identity Summary Banner */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-panel via-panel-2 to-panel text-on-panel border border-accent/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 rounded-2xl bg-accent/20 border border-accent text-accent-ink font-black text-lg flex items-center justify-center shrink-0 shadow-sm">
              {initials || <UserIcon className="w-6 h-6" />}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-base font-black text-on-panel truncate">
                  {currentUser.name}
                </h4>
                <Badge variant="primary" size="sm">
                  {currentUser.role}
                </Badge>
              </div>
              <div className="text-[11px] text-on-panel/80 truncate mt-0.5">
                {currentUser.email} {currentUser.phone ? `• ${currentUser.phone}` : ''}
              </div>
              <div className="text-[10px] text-accent-ink font-semibold mt-1">
                ID Akun: <code className="font-mono">{currentUser.id}</code>
              </div>
            </div>
          </div>

          <div className="flex sm:flex-col items-start sm:items-end justify-between gap-1 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-accent/20">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[10px] font-extrabold uppercase">
              {currentUser.isActive !== false ? 'AKUN AKTIF' : 'NONAKTIF'}
            </span>
            {currentUser.createdAt && (
              <span className="text-[10px] text-on-panel/70">
                Terdaftar: {formatDate(currentUser.createdAt)}
              </span>
            )}
          </div>
        </div>

        {/* Section Switcher Tabs */}
        <div className="flex p-1 rounded-2xl bg-canvas border border-line font-bold text-xs">
          <button
            type="button"
            onClick={() => setActiveSection('BIODATA')}
            className={`flex-1 py-2 px-3 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeSection === 'BIODATA'
                ? 'bg-panel text-on-panel shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            <UserIcon className="w-3.5 h-3.5 text-accent-ink" />
            <span>Biodata Profil Akun</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('SECURITY')}
            className={`flex-1 py-2 px-3 rounded-xl transition cursor-pointer flex items-center justify-center gap-1.5 ${
              activeSection === 'SECURITY'
                ? 'bg-panel text-on-panel shadow-xs'
                : 'text-muted hover:text-ink'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5 text-accent-ink" />
            <span>Keamanan & Password</span>
          </button>
        </div>

        {activeSection === 'BIODATA' ? (
          <div className="space-y-4">
            {/* Read-only Biodata Summary Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-canvas border border-line/80">
              <div className="flex items-start gap-2.5">
                <UserIcon className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-muted uppercase">Nama Lengkap</div>
                  <div className="font-black text-ink truncate">{currentUser.name}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Shield className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-muted uppercase">Peran / Jabatan</div>
                  <div className="font-black text-ink">{roleLabel}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Mail className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-muted uppercase">Email Resmi Login</div>
                  <div className="font-bold text-ink break-all">{currentUser.email || '-'}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Phone className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-muted uppercase">No. WhatsApp / Telepon</div>
                  <div className="font-bold text-ink">{currentUser.phone || '-'}</div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Building2 className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-muted uppercase">
                    {isSuperAdmin ? 'Organisasi Platform' : 'Nama Brand / Bisnis'}
                  </div>
                  <div className="font-bold text-ink truncate">
                    {isSuperAdmin
                      ? 'KHAEFLOW Platform Control Plane'
                      : currentTenant?.name || '-'}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-[10px] font-bold text-muted uppercase">Tanggal Terdaftar</div>
                  <div className="font-bold text-ink">
                    {currentUser.createdAt ? formatDate(currentUser.createdAt) : '-'}
                  </div>
                </div>
              </div>

              {!isSuperAdmin && (
                <div className="sm:col-span-2 flex items-start gap-2.5 pt-2 border-t border-line/70">
                  <Store className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold text-muted uppercase">
                      {isOwner ? 'Akses Seluruh Cabang Outlet Bisnis' : 'Cabang Outlet Penugasan'}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-1">
                      {assignedOutlets.length === 0 ? (
                        <span className="text-muted">-</span>
                      ) : (
                        assignedOutlets.map((o) => (
                          <span
                            key={o.id}
                            className="px-2.5 py-1 rounded-lg bg-surface border border-line font-bold text-ink text-[11px]"
                          >
                            {o.name} {o.code ? `(${o.code})` : ''}
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Edit Biodata Form */}
            <form
              onSubmit={handleSaveBiodata}
              className="p-4 rounded-2xl bg-surface border border-line space-y-3.5"
            >
              <div className="font-black text-ink text-xs">
                Perbarui Biodata Profil Saya
              </div>

              {profileNotice && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                    profileNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-danger-ink'
                  }`}
                >
                  {profileNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-danger-ink shrink-0" />
                  )}
                  <span>{profileNotice.text}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Nama Lengkap"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama lengkap Anda"
                />
                <Input
                  label="No. WhatsApp / Telepon"
                  type="tel"
                  required={!isSuperAdmin}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="081234567890 atau +6281234567890"
                />
              </div>

              <Input
                label="Email Login (Terverifikasi & Tetap)"
                type="email"
                value={currentUser.email || '-'}
                disabled
              />

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Tutup
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isSavingProfile}
                  disabled={isSavingProfile}
                >
                  Simpan Biodata Profil
                </Button>
              </div>
            </form>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Operational PIN Section (Store Roles Only) */}
            {!isSuperAdmin && (
              <form
                onSubmit={handleSaveOperationalPin}
                className="p-4 rounded-2xl bg-surface border border-line space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-black text-ink flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-accent-ink" />
                      <span>PIN Layar Kasir Operasional (4 Digit)</span>
                    </div>
                    <p className="text-[11px] text-muted mt-0.5">
                      Digunakan untuk membuka kunci layar POS dengan cepat saat shift berjalan (termasuk saat offline).
                    </p>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-canvas border border-line text-[10px] font-bold text-brand shrink-0">
                    {currentUser.hasOperationalPin !== false ? 'PIN Terpasang' : 'Belum Diatur'}
                  </span>
                </div>

                {pinNotice && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                      pinNotice.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : 'bg-red-50 border-red-200 text-danger-ink'
                    }`}
                  >
                    {pinNotice.type === 'success' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-danger-ink shrink-0" />
                    )}
                    <span>{pinNotice.text}</span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <Input
                      label="PIN 4-Digit Baru"
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      placeholder="Masukkan 4 digit angka (mis. 1234)"
                      value={newOperationalPin}
                      onChange={(e) => setNewOperationalPin(e.target.value.replace(/\D/g, ''))}
                      className="font-mono tracking-widest font-bold"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="secondary"
                    size="sm"
                    isLoading={isSavingPin}
                    disabled={isSavingPin || newOperationalPin.length !== 4}
                    className="min-h-[40px]"
                  >
                    Simpan PIN Kasir
                  </Button>
                </div>
              </form>
            )}

            {/* Change Password Section */}
            <form
              onSubmit={handleChangePassword}
              className="p-4 rounded-2xl bg-surface border border-line space-y-3"
            >
              <div>
                <div className="font-black text-ink flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-accent-ink" />
                  <span>Ubah Password Login Akun</span>
                </div>
                <p className="text-[11px] text-muted mt-0.5">
                  Mengubah password akan mencabut seluruh sesi login lama di perangkat lain demi keamanan akun Anda.
                </p>
              </div>

              {passwordNotice && (
                <div
                  className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
                    passwordNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-danger-ink'
                  }`}
                >
                  {passwordNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-danger-ink shrink-0" />
                  )}
                  <span>{passwordNotice.text}</span>
                </div>
              )}

              <Input
                label="Password Saat Ini"
                type="password"
                required
                placeholder="Masukkan password akun saat ini"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label="Password Baru (Min. 10 Karakter)"
                  type="password"
                  minLength={10}
                  required
                  placeholder="Minimal 10 karakter unik"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <Input
                  label="Konfirmasi Password Baru"
                  type="password"
                  minLength={10}
                  required
                  placeholder="Ulangi password baru"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Tutup
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isSavingPassword}
                  disabled={isSavingPassword}
                >
                  Perbarui Password
                </Button>
              </div>
            </form>
          </div>
        )}
      </div>
    </Modal>
  );
};
