import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeRenderer } from './QRCodeRenderer';
import { apiFetchAuthed } from '../lib/api';

interface DeliveryCodeQRProps {
  orderId: string;
  size?: number;
  delivered?: boolean;
}

// Plein écran : on touche le QR pour l'agrandir (plus facile à scanner), on touche n'importe où ou Échap pour fermer.
const QRFullscreen: React.FC<{ value: string; caption?: string; onClose: () => void }> = ({ value, caption, onClose }) => {
  const [size, setSize] = useState(() => Math.min(420, Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.82)));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    const onResize = () => setSize(Math.min(420, Math.floor(Math.min(window.innerWidth, window.innerHeight) * 0.82)));
    window.addEventListener('keydown', onKey); window.addEventListener('resize', onResize);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); document.body.style.overflow = prev; };
  }, [onClose]);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="QR code en plein écran" onClick={onClose}
      className="fixed inset-0 z-[300] flex flex-col items-center justify-center gap-4 bg-white p-4">
      <QRCodeRenderer value={value} size={size} />
      {caption && <span className="font-mono text-2xl font-black tracking-[0.25em] text-slate-800">{caption}</span>}
      <span className="text-xs font-bold text-slate-400">Touchez pour fermer</span>
    </div>,
    document.body
  );
};

// QR que le VENDEUR présente à l'acheteur : lien vendza.store + code secret généré par le serveur.
export const DeliveryCodeQR: React.FC<DeliveryCodeQRProps> = ({ orderId, size = 105, delivered = false }) => {
  const [code, setCode] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setCode(''); setError('');
    if (delivered) return;
    (async () => {
      try {
        const res = await apiFetchAuthed(`/api/orders/${orderId}/delivery-code`);
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.code) setCode(data.code);
        else setError(data.error || 'Code indisponible');
      } catch {
        if (!cancelled) setError('Code indisponible (réseau)');
      }
    })();
    return () => { cancelled = true; };
  }, [orderId, delivered]);

  if (delivered) {
    const v = `https://www.vendza.store/?order=${orderId}`;
    return (
      <>
        <button type="button" onClick={() => setZoom(true)} aria-label="Agrandir le QR code" className="cursor-zoom-in"><QRCodeRenderer value={v} size={size} /></button>
        {zoom && <QRFullscreen value={v} onClose={() => setZoom(false)} />}
      </>
    );
  }
  if (!code) {
    return (
      <div style={{ width: size, minHeight: size }} className="flex items-center justify-center text-center text-[9px] font-bold text-slate-400 px-1">
        {error || 'Génération du code…'}
      </div>
    );
  }
  const link = `https://www.vendza.store/?confirm=${orderId}&code=${code}`;
  const label = `${code.slice(0, 4)}-${code.slice(4)}`;
  return (
    <div className="flex flex-col items-center gap-1">
      <button type="button" onClick={() => setZoom(true)} aria-label="Agrandir le QR code" className="cursor-zoom-in"><QRCodeRenderer value={link} size={size} /></button>
      <span className="font-mono text-[11px] font-black tracking-[0.2em] text-slate-700">{label}</span>
      <span className="text-[9px] font-semibold text-slate-400">Touchez le QR pour l'agrandir</span>
      {zoom && <QRFullscreen value={link} caption={label} onClose={() => setZoom(false)} />}
    </div>
  );
};
