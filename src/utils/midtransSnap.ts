declare global {
  interface Window {
    snap?: {
      pay: (
        token: string,
        callbacks?: {
          onSuccess?: (result: any) => void;
          onPending?: (result: any) => void;
          onError?: (result: any) => void;
          onClose?: () => void;
        }
      ) => void;
    };
  }
}

export async function loadMidtransSnapScript(scriptUrl: string, clientKey: string): Promise<void> {
  if (typeof document === 'undefined') {
    throw new Error('Browser DOM tidak tersedia.');
  }
  const existing = document.querySelector<HTMLScriptElement>('script[data-midtrans-snap="true"]');
  if (existing) {
    const sameUrl = existing.src === scriptUrl;
    const sameKey = existing.getAttribute('data-client-key') === clientKey;
    if (sameUrl && sameKey && window.snap) {
      return;
    }
    if (!sameUrl || !sameKey) {
      existing.remove();
      delete window.snap;
    } else if (window.snap) {
      return;
    }
  }

  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = scriptUrl;
    script.async = true;
    script.setAttribute('data-client-key', clientKey);
    script.setAttribute('data-midtrans-snap', 'true');
    script.onload = () => {
      if (window.snap) {
        resolve();
      } else {
        reject(new Error('Midtrans Snap script gagal menginisialisasi window.snap.'));
      }
    };
    script.onerror = () => reject(new Error('Gagal memuat script Midtrans Snap (snap.js).'));
    document.head.appendChild(script);
  });
}
