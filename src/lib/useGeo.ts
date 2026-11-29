import { useCallback, useEffect, useState } from 'react';
import { GeoChoice, readGeo, saveGranted, saveDeclined, clearGeo, detectZone } from './geo';

const EVT = 'vendza-geo-changed';
const safeRead = (): GeoChoice | null => { try { return readGeo(localStorage); } catch { return null; } };

/** Choix de localisation partagé entre l'accueil et les paramètres. Rien n'est demandé au navigateur sans un clic de la personne. */
export function useGeo() {
  const [geo, setGeo] = useState<GeoChoice | null>(safeRead);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const on = () => setGeo(safeRead()); window.addEventListener(EVT, on); return () => window.removeEventListener(EVT, on); }, []);
  const changed = () => { setGeo(safeRead()); try { window.dispatchEvent(new Event(EVT)); } catch { /* ignoré */ } };

  const allow = useCallback(async () => {
    setBusy(true); setError('');
    const r = await detectZone();
    setBusy(false);
    try {
      if (r.ok) saveGranted(localStorage, r.zone);
      else if (r.ok === false && r.reason === 'refuse') saveDeclined(localStorage);
      else if (r.ok === false) setError(r.reason === 'hors_haiti' ? 'Votre position ne correspond à aucune commune d’Haïti desservie par Vendza.' : 'Position indisponible pour le moment.');
    } catch { /* stockage indisponible */ }
    changed();
  }, []);
  const decline = useCallback(() => { try { saveDeclined(localStorage); } catch { /* ignoré */ } changed(); }, []);
  const clear = useCallback(() => { try { clearGeo(localStorage); } catch { /* ignoré */ } setError(''); changed(); }, []);
  return { geo, busy, error, allow, decline, clear };
}
