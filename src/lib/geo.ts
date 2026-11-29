// Localisation approximative avec consentement. La position exacte ne quitte JAMAIS l'appareil :
// elle est transformée ici en « département + commune la plus proche », puis oubliée. Seuls ces deux noms sont gardés.
export type Zone = { departement: string; commune: string };
type Point = Zone & { lat: number; lng: number };

// Communes proposées par Vendza (voir HAITIAN_ZONES) avec leur position approximative.
export const POINTS: Point[] = [
  { departement: 'Ouest', commune: 'Port-au-Prince', lat: 18.5944, lng: -72.3074 },
  { departement: 'Ouest', commune: 'Pétion-Ville', lat: 18.5125, lng: -72.2853 },
  { departement: 'Ouest', commune: 'Delmas', lat: 18.545, lng: -72.303 },
  { departement: 'Ouest', commune: 'Croix-des-Bouquets', lat: 18.5762, lng: -72.2259 },
  { departement: 'Ouest', commune: 'Léogâne', lat: 18.5106, lng: -72.6342 },
  { departement: 'Ouest', commune: 'Carrefour', lat: 18.5411, lng: -72.3994 },
  { departement: 'Nord', commune: 'Cap-Haïtien', lat: 19.7578, lng: -72.2042 },
  { departement: 'Nord', commune: 'Limbé', lat: 19.6957, lng: -72.4134 },
  { departement: 'Nord', commune: 'Plaisance', lat: 19.6, lng: -72.47 },
  { departement: 'Nord', commune: 'Grande-Rivière du Nord', lat: 19.602, lng: -72.175 },
  { departement: 'Sud', commune: 'Les Cayes', lat: 18.1944, lng: -73.75 },
  { departement: 'Sud', commune: 'Aquin', lat: 18.28, lng: -73.41 },
  { departement: 'Sud', commune: 'Saint-Louis du Sud', lat: 18.263, lng: -73.543 },
  { departement: 'Artibonite', commune: 'Gonaïves', lat: 19.45, lng: -72.6833 },
  { departement: 'Artibonite', commune: 'Saint-Marc', lat: 19.1086, lng: -72.6933 },
  { departement: 'Artibonite', commune: 'Gros-Morne', lat: 19.67, lng: -72.68 },
  { departement: 'Centre', commune: 'Hinche', lat: 19.15, lng: -72.0167 },
  { departement: 'Centre', commune: 'Mirebalais', lat: 18.8333, lng: -72.1 },
  { departement: 'Nord-Est', commune: 'Fort-Liberté', lat: 19.6667, lng: -71.8333 },
  { departement: 'Nord-Est', commune: 'Ouanaminthe', lat: 19.55, lng: -71.73 },
  { departement: 'Nord-Ouest', commune: 'Port-de-Paix', lat: 19.94, lng: -72.83 },
  { departement: 'Nord-Ouest', commune: 'Saint-Louis du Nord', lat: 19.933, lng: -72.717 },
  { departement: 'Nippes', commune: 'Miragoâne', lat: 18.4439, lng: -73.0883 },
  { departement: 'Nippes', commune: 'Petit-Goâve', lat: 18.43, lng: -72.865 },
  { departement: 'Sud-Est', commune: 'Jacmel', lat: 18.2342, lng: -72.5347 },
  { departement: 'Sud-Est', commune: 'Bainet', lat: 18.17, lng: -72.72 },
  { departement: "Grand'Anse", commune: 'Jérémie', lat: 18.65, lng: -74.1167 },
  { departement: "Grand'Anse", commune: 'Moron', lat: 18.58, lng: -74.25 },
];

/** Au-delà de cette distance d'une commune connue, on considère que la personne n'est pas en Haïti : aucune région. */
export const MAX_KM = 90;

const rad = (d: number) => (d * Math.PI) / 180;
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** Commune connue la plus proche, ou null (position invalide ou hors d'Haïti). */
export function nearestZone(lat: unknown, lng: unknown): Zone | null {
  const la = Number(lat), ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) return null;
  let best: Point | null = null, bestKm = Infinity;
  for (const p of POINTS) { const km = distanceKm(la, ln, p.lat, p.lng); if (km < bestKm) { best = p; bestKm = km; } }
  return best && bestKm <= MAX_KM ? { departement: best.departement, commune: best.commune } : null;
}

// ---------- Choix mémorisé sur l'appareil ----------
export const GEO_KEY = 'vendza_geo';
export const GRANTED_DAYS = 90;   // on redemande après 90 jours
export const DECLINED_DAYS = 30;  // après un « non », on ne redemande pas avant 30 jours
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type GeoChoice = { state: 'granted'; departement: string; commune: string; at: number } | { state: 'declined'; at: number };
const DAY = 86400000;

export function readGeo(store: Store, now = Date.now()): GeoChoice | null {
  try {
    const j = JSON.parse(store.getItem(GEO_KEY) || 'null');
    if (!j || typeof j.at !== 'number') return null;
    if (j.state === 'granted' && j.departement && now - j.at <= GRANTED_DAYS * DAY) return j;
    if (j.state === 'declined' && now - j.at <= DECLINED_DAYS * DAY) return j;
    store.removeItem(GEO_KEY); return null;
  } catch { return null; }
}
export const saveGranted = (store: Store, z: Zone, now = Date.now()) => store.setItem(GEO_KEY, JSON.stringify({ state: 'granted', departement: z.departement, commune: z.commune, at: now }));
export const saveDeclined = (store: Store, now = Date.now()) => store.setItem(GEO_KEY, JSON.stringify({ state: 'declined', at: now }));
export const clearGeo = (store: Store) => store.removeItem(GEO_KEY);

export type Viewer = { departement: string; commune: string; source: 'profil' | 'position' } | null;
/** Région du visiteur : celle de son profil s'il est inscrit et l'a renseignée, sinon la position acceptée. Jamais sans accord. */
export function viewerRegion(profile: { departement?: string; commune?: string } | null | undefined, geo: GeoChoice | null): Viewer {
  const d = String(profile?.departement || '').trim();
  if (d) return { departement: d, commune: String(profile?.commune || '').trim(), source: 'profil' };
  if (geo && geo.state === 'granted') return { departement: geo.departement, commune: geo.commune, source: 'position' };
  return null;
}
/** Faut-il proposer la localisation ? Seulement si on ne connaît pas déjà la région et qu'aucun choix récent n'a été fait. */
export const shouldAskGeo = (profile: { departement?: string } | null | undefined, geo: GeoChoice | null): boolean => !String(profile?.departement || '').trim() && geo === null;

/** 2 = même commune, 1 = même département, 0 = ailleurs. */
export function regionRank(p: { departement?: string; commune?: string }, v: Viewer): number {
  if (!v) return 0;
  const norm = (s?: string) => String(s || '').toLowerCase().trim();
  if (norm(p.departement) !== norm(v.departement) || !norm(v.departement)) return 0;
  return v.commune && norm(p.commune) === norm(v.commune) ? 2 : 1;
}

export type PositionResult = { ok: true; zone: Zone } | { ok: false; reason: 'refuse' | 'indisponible' | 'hors_haiti' };
/** Demande la position au navigateur (fenêtre d'autorisation du système), puis garde seulement la région. */
export function detectZone(geoApi: Pick<Geolocation, 'getCurrentPosition'> | undefined = typeof navigator !== 'undefined' ? navigator.geolocation : undefined): Promise<PositionResult> {
  return new Promise(resolve => {
    if (!geoApi) return resolve({ ok: false, reason: 'indisponible' });
    geoApi.getCurrentPosition(
      pos => { const z = nearestZone(pos.coords.latitude, pos.coords.longitude); resolve(z ? { ok: true, zone: z } : { ok: false, reason: 'hors_haiti' }); },
      err => resolve({ ok: false, reason: err && err.code === 1 ? 'refuse' : 'indisponible' }),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 3600000 },
    );
  });
}

/** Comme regionRank, mais un vendeur Pro National (livre partout) ou dont l'abonnement couvre le département du visiteur compte aussi comme « de la région ». */
export function productRegionRank(p: { departement?: string; commune?: string; vendeurPlan?: string; vendeurPremiumDepts?: string[] }, v: Viewer): number {
  const base = regionRank(p, v);
  if (!v || base > 0) return base;
  const plan = String(p.vendeurPlan || '').toLowerCase().replace(/_/g, ' ').trim();
  const dept = v.departement.toLowerCase().trim();
  const covers = plan === 'pro national' || (p.vendeurPremiumDepts || []).some(d => String(d).toLowerCase().trim() === dept);
  return covers ? 1 : 0;
}

// ---------- Affichage du lieu d'un produit ----------
type Placed = { departement?: string; commune?: string; caracteristiques?: Record<string, string> };

/** Lieu réel du produit : « Delmas · Ouest ». Jamais « Haïti » par défaut : sans lieu connu, on n'affiche rien. */
export function placeLabel(p: Placed): string {
  const c = String(p.commune || '').trim(), d = String(p.departement || '').trim();
  if (c && d) return `${c} · ${d}`;
  if (d) return d;
  if (c) return c;
  const o = String(p.caracteristiques?.['Origine'] || '').trim();
  return /^ha[iï]ti$/i.test(o) ? '' : o;
}

const norm = (s?: string) => String(s || '').toLowerCase().trim();
/** Position approximative d'un lieu : la commune si elle est connue, sinon le centre de son département. */
function centre(departement?: string, commune?: string): { lat: number; lng: number } | null {
  const c = POINTS.find(p => norm(p.commune) === norm(commune) && (!departement || norm(p.departement) === norm(departement)));
  if (c) return c;
  const inDep = POINTS.filter(p => norm(p.departement) === norm(departement));
  if (!inDep.length) return null;
  return { lat: inDep.reduce((s, p) => s + p.lat, 0) / inDep.length, lng: inDep.reduce((s, p) => s + p.lng, 0) / inDep.length };
}

/** Distance approximative (km, arrondie à 5 km) entre le visiteur et le produit ; null si l'un des deux lieux est inconnu. */
export function distanceToProductKm(p: Placed, v: Viewer): number | null {
  if (!v) return null;
  if (norm(p.commune) && norm(p.commune) === norm(v.commune) && norm(p.departement) === norm(v.departement)) return 0;
  const a = centre(v.departement, v.commune), b = centre(p.departement, p.commune);
  if (!a || !b) return null;
  return Math.round(distanceKm(a.lat, a.lng, b.lat, b.lng) / 5) * 5;
}
export function distanceLabel(km: number | null): string {
  if (km === null) return '';
  return km === 0 ? 'Dans votre commune' : `≈ ${Math.max(5, km)} km de vous`;
}

/** Région du visiteur lue sur l'appareil, sans jamais lever d'erreur (navigation privée, stockage bloqué). */
export function currentViewer(profile: { departement?: string; commune?: string } | null | undefined): Viewer {
  try { return viewerRegion(profile, readGeo(localStorage)); } catch { return viewerRegion(profile, null); }
}
