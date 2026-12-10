import React from 'react';
import { MessageCircle } from 'lucide-react';

export const KHAEFLOW_SUPPORT_EMAIL = 'khaeflow.off@gmail.com';
export const KHAEFLOW_WHATSAPP_DISPLAY = '0813-8334-1572';
export const KHAEFLOW_WHATSAPP_URL =
  'https://wa.me/6281383341572?text=Halo%20Tim%20Khaeflow%2C%20saya%20ingin%20bertanya%20mengenai%20layanan%20Khaeflow%20POS.';

interface WhatsAppFloatingButtonProps {
  hidden?: boolean;
}

export const WhatsAppFloatingButton: React.FC<WhatsAppFloatingButtonProps> = ({
  hidden = false
}) => {
  if (hidden) return null;

  return (
    <a
      href={KHAEFLOW_WHATSAPP_URL}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Hubungi Customer Service Khaeflow via WhatsApp"
      title="Chat CS Khaeflow via WhatsApp (0813-8334-1572)"
      className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 inline-flex items-center gap-2.5 px-3.5 py-2.5 sm:px-4 sm:py-3 min-h-[44px] rounded-2xl bg-[#1F7A4C] hover:bg-[#18633D] text-white font-extrabold text-xs shadow-lg border border-white/20 transition-all duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
    >
      <MessageCircle className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
      <span className="hidden sm:inline">Tanya CS WhatsApp</span>
      <span className="sm:hidden">CS WA</span>
    </a>
  );
};
