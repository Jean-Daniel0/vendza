// Code à 6 chiffres reçu par e-mail (confirmation d'adresse, mot de passe oublié).
export const CODE_LENGTH = 6;
export const RESEND_DELAY_S = 60;

// Ne garde que les chiffres (le client colle parfois « 123 456 » ou « 123-456 ») et coupe à 6.
export function cleanCode(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, CODE_LENGTH);
}

export function isValidCode(raw: string): boolean {
  return cleanCode(raw).length === CODE_LENGTH;
}

// Secondes restantes avant de pouvoir redemander un code.
export function secondsLeft(sentAt: number, now: number, delay = RESEND_DELAY_S): number {
  if (!sentAt) return 0;
  return Math.max(0, Math.ceil(delay - (now - sentAt) / 1000));
}

// Messages d'erreur de Supabase traduits en français simple.
export function friendlyAuthError(err: any): string {
  const msg = String(err?.message || '').toLowerCase();
  const status = Number(err?.status || 0);
  if (status === 429 || msg.includes('rate limit') || msg.includes('too many') || msg.includes('seconds')) {
    return "Trop de demandes. Attendez une minute puis réessayez.";
  }
  if (msg.includes('expired') || msg.includes('invalid')) return "Code incorrect ou expiré. Vérifiez le code ou demandez-en un nouveau.";
  if (msg.includes('same password') || msg.includes('different from the old')) return "Choisissez un mot de passe différent de l'ancien.";
  if (msg.includes('weak') || msg.includes('at least')) return "Mot de passe trop court. Il doit contenir au moins 6 caractères.";
  return "Une erreur est survenue. Réessayez dans un instant.";
}

export function isEmailNotConfirmed(err: any): boolean {
  const code = String(err?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  return code === 'email_not_confirmed' || msg.includes('email not confirmed');
}
