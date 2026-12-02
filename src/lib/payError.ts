// Erreur de paiement dont le message vient du serveur et peut être montré tel quel au client.
export class PayError extends Error {
  constructor(message: string) { super(message); this.name = 'PayError'; }
}
export const payAlertMessage = (err: unknown, fallback: string): string => (err instanceof PayError && err.message ? err.message : fallback);
