import React, { useMemo, useState } from 'react';
import { apiFetchAuthed } from '../lib/api';

// Écran « Autoriser Dprinting ». Les paramètres viennent de l'adresse ; le serveur revérifie tout (application, adresse de retour, PKCE, éligibilité).
export function readPartnerRequest(search: string) {
  const q = new URLSearchParams(search);
  const client_id = q.get('oauth_client');
  if (!client_id) return null;
  return {
    client_id,
    redirect_uri: q.get('redirect_uri') || '',
    state: q.get('state') || '',
    code_challenge: q.get('code_challenge') || '',
    code_challenge_method: q.get('code_challenge_method') || '',
  };
}

const NAMES: Record<string, string> = { dprinting: 'Dprinting' };

export default function ConnectPartner({ request }: { request: NonNullable<ReturnType<typeof readPartnerRequest>> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const name = useMemo(() => NAMES[request.client_id.toLowerCase()] || 'Cette application', [request.client_id]);

  const allow = async () => {
    setBusy(true); setError(''); setCode('');
    try {
      const r = await apiFetchAuthed('/api/sellerex/oauth/authorize', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.redirect) { setError(j.error || 'Connexion impossible. Réessayez.'); setCode(j.code || ''); setBusy(false); return; }
      window.location.assign(j.redirect);
    } catch { setError('Connexion impossible. Vérifiez votre réseau et réessayez.'); setBusy(false); }
  };

  return (
    <div className="mx-auto mt-6 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="text-lg font-bold text-slate-900">Connecter {name} à votre compte Vendza</h1>
      <p className="mt-2 text-sm text-slate-600">
        {name} saura que vous êtes vendeur sur Vendza, le nom de votre boutique et votre forfait. {name} ne verra ni votre mot de passe ni vos paiements.
      </p>
      <p className="mt-2 text-sm text-slate-500">Conditions : identité vérifiée et forfait Pro local ou Pro national.</p>
      {error && (
        <div role="alert" className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>{error}</p>
          {(code === 'plan_required' || code === 'plan_expired') && (
            <a className="mt-1 inline-block font-semibold underline" href="https://www.vendza.store">Voir les forfaits sur Vendza</a>
          )}
        </div>
      )}
      <div className="mt-5 flex gap-3">
        <button onClick={allow} disabled={busy} className="flex-1 rounded-xl bg-teal-700 py-2.5 text-sm font-bold text-white disabled:opacity-60">
          {busy ? 'Connexion…' : `Autoriser ${name}`}
        </button>
        <a href="/" className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-700">Annuler</a>
      </div>
    </div>
  );
}
