import React, { useEffect, useRef, useState } from 'react';
import { MailCheck, KeyRound, ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { supabase } from '../lib/supabaseClient';
import { cleanCode, isValidCode, secondsLeft, friendlyAuthError, CODE_LENGTH } from '../lib/emailCode';

type Mode = 'confirm' | 'forgot';

interface Props {
  mode: Mode;
  initialEmail?: string;
  // true : un code vient d'être envoyé (inscription) ; sinon on demande l'e-mail d'abord (ou on renvoie au besoin).
  alreadySent?: boolean;
  onBack: () => void;
  // Terminé : retour à la connexion avec l'e-mail prérempli et un message.
  onDone: (email: string, message: string) => void;
}

const inputCls = 'w-full py-2.5 px-3 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-blue-600 text-slate-700';
const labelCls = 'text-[10px] font-black text-slate-500 uppercase tracking-widest block';
const btnCls = 'w-full py-3 bg-[#0c1445] hover:bg-[#151c4f] text-white text-xs font-black tracking-widest uppercase rounded-xl transition cursor-pointer shadow-md disabled:opacity-60';

export const EmailCodeFlow: React.FC<Props> = ({ mode, initialEmail = '', alreadySent = false, onBack, onDone }) => {
  const [step, setStep] = useState<'ask' | 'code'>(mode === 'forgot' && !alreadySent ? 'ask' : 'code');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [sentAt, setSentAt] = useState<number>(alreadySent ? Date.now() : 0);
  const [now, setNow] = useState(Date.now());
  const autoSent = useRef(false);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const wait = secondsLeft(sentAt, now);

  const send = async (): Promise<boolean> => {
    if (!supabase || !email) return false;
    setError(''); setInfo('');
    const res = mode === 'confirm'
      ? await supabase.auth.resend({ type: 'signup', email })
      : await supabase.auth.resetPasswordForEmail(email);
    if (res.error) { setError(friendlyAuthError(res.error)); return false; }
    setSentAt(Date.now());
    setInfo(`Un code à ${CODE_LENGTH} chiffres a été envoyé à ${email}. Pensez à regarder dans les spams.`);
    return true;
  };

  // Compte non confirmé qui tente de se connecter : on envoie un code frais une seule fois.
  useEffect(() => {
    if (mode === 'confirm' && !alreadySent && !autoSent.current && email) {
      autoSent.current = true;
      void send();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const askCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setBusy(true);
    try { if (await send()) setStep('code'); } finally { setBusy(false); }
  };

  const resend = async () => {
    if (wait > 0 || busy) return;
    setBusy(true);
    try { await send(); } finally { setBusy(false); }
  };

  const submitCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !isValidCode(code)) { setError(`Saisissez les ${CODE_LENGTH} chiffres du code.`); return; }
    if (mode === 'forgot' && password.length < 6) { setError('Le nouveau mot de passe doit contenir au moins 6 caractères.'); return; }
    setBusy(true); setError('');
    try {
      const { error: vErr } = await supabase.auth.verifyOtp({
        email, token: cleanCode(code), type: mode === 'confirm' ? 'signup' : 'recovery',
      });
      if (vErr) { setError(friendlyAuthError(vErr)); return; }
      if (mode === 'forgot') {
        const { error: uErr } = await supabase.auth.updateUser({ password });
        if (uErr) { setError(friendlyAuthError(uErr)); return; }
      }
      // Session temporaire fermée : la personne se connecte normalement (le profil se crée à la connexion).
      try { await supabase.auth.signOut(); } catch { /* ignore */ }
      onDone(email, mode === 'confirm'
        ? 'Adresse e-mail confirmée. Vous pouvez maintenant vous connecter.'
        : 'Mot de passe modifié. Connectez-vous avec votre nouveau mot de passe.');
    } finally { setBusy(false); }
  };

  return (
    <div className="max-w-md mx-auto bg-white border p-5 rounded-2xl shadow-xs space-y-4">
      <button type="button" onClick={onBack} className="flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer">
        <ArrowLeft size={13} /> Retour à la connexion
      </button>

      <h3 className="font-serif text-sm font-bold text-slate-800 pb-1.5 border-b flex items-center gap-2">
        {mode === 'confirm' ? <MailCheck size={16} className="text-blue-600" /> : <KeyRound size={16} className="text-blue-600" />}
        {mode === 'confirm' ? 'Confirmez votre adresse e-mail' : 'Mot de passe oublié'}
      </h3>

      {error && <p role="alert" className="p-3 rounded-xl border bg-rose-50 border-rose-200 text-rose-800 text-xs font-medium">{error}</p>}
      {info && !error && <p className="p-3 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-800 text-xs font-medium">{info}</p>}

      {step === 'ask' ? (
        <form onSubmit={askCode} className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">Entrez l'e-mail de votre compte. Nous vous envoyons un code à {CODE_LENGTH} chiffres pour choisir un nouveau mot de passe.</p>
          <div className="space-y-1">
            <label className={labelCls}>Email</label>
            <input type="email" required className={inputCls} placeholder="votre.nom@exemple.com" value={email} onChange={e => setEmail(e.target.value)} />
          </div>
          <button type="submit" disabled={busy || !email} className={btnCls}>{busy ? 'Envoi...' : 'Recevoir le code'}</button>
        </form>
      ) : (
        <form onSubmit={submitCode} className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            {mode === 'confirm' ? 'Saisissez le code reçu par e-mail pour activer votre compte.' : 'Saisissez le code reçu par e-mail, puis choisissez votre nouveau mot de passe.'}
            {email ? <> Adresse : <b>{email}</b>.</> : null}
          </p>
          {!email && (
            <div className="space-y-1">
              <label className={labelCls}>Email</label>
              <input type="email" required className={inputCls} value={email} onChange={e => setEmail(e.target.value)} />
            </div>
          )}
          <div className="space-y-1">
            <label className={labelCls}>Code à {CODE_LENGTH} chiffres</label>
            <input
              inputMode="numeric" autoComplete="one-time-code" maxLength={CODE_LENGTH + 4} aria-label="Code à 6 chiffres"
              className={`${inputCls} text-center text-xl font-mono tracking-[0.5em] py-3`} placeholder="••••••"
              value={code} onChange={e => setCode(cleanCode(e.target.value))}
            />
          </div>
          {mode === 'forgot' && (
            <div className="space-y-1">
              <label className={labelCls}>Nouveau mot de passe</label>
              <div className="relative">
                <input type={showPwd ? 'text' : 'password'} autoComplete="new-password" className={`${inputCls} pr-10 font-mono`} placeholder="Au moins 6 caractères" value={password} onChange={e => setPassword(e.target.value)} />
                <button type="button" onClick={() => setShowPwd(!showPwd)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-label="Afficher le mot de passe">
                  {showPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          )}
          <button type="submit" disabled={busy || !isValidCode(code)} className={btnCls}>
            {busy ? 'Vérification...' : mode === 'confirm' ? 'Confirmer mon adresse' : 'Changer mon mot de passe'}
          </button>
          <div className="text-center text-[11px] text-slate-500">
            {wait > 0
              ? <>Vous pourrez demander un nouveau code dans <b>{wait} s</b>.</>
              : <button type="button" onClick={resend} disabled={busy} className="font-bold text-blue-600 hover:underline cursor-pointer">Renvoyer le code</button>}
          </div>
        </form>
      )}
    </div>
  );
};
