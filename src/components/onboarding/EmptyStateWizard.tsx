import React, { useState } from 'react';
import { repo } from '../../services/store';
import { CheckCircle2, Store, Users, Coffee, PlusCircle, ArrowRight } from 'lucide-react';

interface EmptyStateWizardProps {
  onOpenAddProduct: () => void;
  onOpenAddIngredient: () => void;
  onOpenAddEmployee: () => void;
  onOpenShift: () => void;
}

export const EmptyStateWizard: React.FC<EmptyStateWizardProps> = ({
  onOpenAddProduct,
  onOpenAddIngredient,
  onOpenAddEmployee,
  onOpenShift
}) => {
  const currentOutlet = repo.getCurrentOutlet();
  const products = repo.getProducts();
  const ingredients = repo.getIngredients();
  const employees = repo.getUsers().filter((u) => u.role !== 'OWNER');
  const activeShift = repo.getActiveShift();

  const [loadingTemplate, setLoadingTemplate] = useState(false);

  const steps = [
    {
      id: 1,
      title: 'Outlet Bisnis Aktif',
      desc: currentOutlet ? `${currentOutlet.name} (${currentOutlet.code})` : 'Buat outlet pertama',
      completed: !!currentOutlet,
      icon: Store,
      action: null
    },
    {
      id: 2,
      title: 'Bahan Baku & Stok Awal',
      desc: ingredients.length > 0 ? `${ingredients.length} bahan baku tercatat` : 'Input bahan baku, stok produk, & kemasan',
      completed: ingredients.length > 0,
      icon: PlusCircle,
      action: onOpenAddIngredient,
      actionLabel: '+ Tambah Bahan'
    },
    {
      id: 3,
      title: 'Katalog Produk & Resep HPP',
      desc: products.length > 0 ? `${products.length} produk siap dijual` : 'Tambahkan produk/menu & atur HPP',
      completed: products.length > 0,
      icon: Coffee,
      action: onOpenAddProduct,
      actionLabel: '+ Buat Produk'
    },
    {
      id: 4,
      title: 'Akun Kasir & Karyawan',
      desc: employees.length > 0 ? `${employees.length} staf terdaftar` : 'Beri akses akun pribadi untuk kasir & staf',
      completed: employees.length > 0,
      icon: Users,
      action: onOpenAddEmployee,
      actionLabel: '+ Tambah Staf'
    },
    {
      id: 5,
      title: 'Buka Shift Kasir & Modal Awal',
      desc: activeShift ? 'Shift kasir sedang aktif' : 'Wajib buka shift untuk mulai jualan',
      completed: !!activeShift,
      icon: CheckCircle2,
      action: onOpenShift,
      actionLabel: 'Buka Shift'
    }
  ];

  const completedCount = steps.filter((s) => s.completed).length;

  return (
    <div className="max-w-4xl mx-auto my-4 sm:my-6 p-4 sm:p-6 md:p-8 rounded-2xl sm:rounded-3xl bg-surface shadow-xl border border-accent/30 text-ink">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 sm:pb-6 border-b border-line">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-accent/20 text-brand text-xs font-bold mb-2">
            <span>Panduan Memulai Bisnis Anda</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-ink leading-snug">Selamat Datang di KHAEFLOW SaaS!</h2>
          <p className="text-xs text-muted mt-1 max-w-xl">
            Sesuai standar operasional, database bisnis Anda mulai dalam kondisi bersih (empty state). Selesaikan 5 langkah di bawah untuk mulai berjualan.
          </p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="my-5 sm:my-6">
        <div className="flex justify-between items-center gap-2 text-xs font-bold text-muted mb-2">
          <span>Progres Setup Bisnis</span>
          <span className="text-brand shrink-0 tabular-nums">{completedCount} dari {steps.length} Langkah Selesai</span>
        </div>
        <div className="w-full h-2.5 rounded-full bg-subtle overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-accent to-primary transition-all duration-500 rounded-full"
            style={{ width: `${(completedCount / steps.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Step Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5 mt-5 sm:mt-6">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.id}
              className={`p-4 rounded-2xl border transition-all flex flex-col justify-between min-w-0 ${
                step.completed
                  ? 'bg-ok/5 border-ok-ink/30'
                  : 'bg-canvas border-line hover:border-accent'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div
                    className={`p-2.5 rounded-xl shrink-0 ${
                      step.completed ? 'bg-ok text-white' : 'bg-panel text-accent-ink'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  {step.completed ? (
                    <span className="flex items-center gap-1 text-[11px] font-bold text-ok-ink shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Selesai</span>
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted shrink-0">
                      Langkah {step.id}
                    </span>
                  )}
                </div>

                <h4 className="text-sm font-bold text-ink break-words">{step.title}</h4>
                <p className="text-xs text-muted mt-1 mb-4 leading-relaxed break-words">{step.desc}</p>
              </div>

              {!step.completed && step.action && (
                <button
                  onClick={step.action}
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-[38px] rounded-xl bg-panel text-on-panel font-bold text-xs hover:bg-panel-2 active:scale-95 transition cursor-pointer"
                >
                  <span>{step.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-accent-ink" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
