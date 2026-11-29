import React, { useEffect, useMemo, useState } from 'react';
import { Package, ShoppingBag, Wallet, Star, Users, TrendingUp, TrendingDown, MapPin, ShoppingCart, Info, Eye, Percent } from 'lucide-react';
import { apiFetchAuthed } from '../lib/api';
import { last7Days, monthCompare, productStats, regionStats, preferenceStats, paidOrdersSince, conversionRate, type StatOrder, type StatProduct, type NetFn } from '../lib/dashboardStats';

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const fr = (n: number) => Math.round(n).toLocaleString('fr-FR');
const pct = (r: number) => `${Math.round(r * 100)} %`;
const PALETTE = ['#0c1445', '#2563eb', '#14b8a6', '#f59e0b', '#94a3b8'];
const card = 'rounded-3xl border border-slate-100 bg-white p-4 sm:p-5 shadow-xs';

type Props = {
  orders: StatOrder[]; products: StatProduct[]; vendorId: string; netOf: NetFn; feePercent: number;
  activeProducts: number; ordersCount: number; toDeliver: number; totalNet: number;
  rating: { count: number; average: number | null }; followers: number;
};

export const VendorInsights: React.FC<Props> = ({ orders, products, vendorId, netOf, feePercent, activeProducts, ordersCount, toDeliver, totalNet, rating, followers }) => {
  const [interest, setInterest] = useState<{ in_carts: number } | null>(null);
  useEffect(() => {
    let live = true;
    apiFetchAuthed('/api/vendor/interest').then(async r => { if (r.ok) { const j = await r.json(); if (live) setInterest(j); } }).catch(() => {});
    return () => { live = false; };
  }, [vendorId]);

  type Views = { total: number; by_product: Array<{ product_id: string; views: number }>; by_departement: Array<{ departement: string; views: number }>; unavailable?: boolean };
  const [views, setViews] = useState<Views | null>(null);
  useEffect(() => {
    let live = true;
    apiFetchAuthed('/api/vendor/views?days=30').then(async r => { if (r.ok) { const j = await r.json(); if (live && !j.unavailable) setViews(j); } }).catch(() => {});
    return () => { live = false; };
  }, [vendorId]);

  const now = useMemo(() => new Date(), []);
  const week = useMemo(() => last7Days(orders, netOf, now), [orders, netOf, now]);
  const month = useMemo(() => monthCompare(orders, netOf, now), [orders, netOf, now]);
  const prod = useMemo(() => productStats(orders, products, vendorId), [orders, products, vendorId]);
  const regions = useMemo(() => regionStats(orders), [orders]);
  const prefs = useMemo(() => preferenceStats(orders, vendorId), [orders, vendorId]);

  const trend = month.diffPercent;
  const paid30 = useMemo(() => paidOrdersSince(orders, 30, now), [orders, now]);
  const conv = views ? conversionRate(paid30, views.total) : null;
  const viewsByProduct = useMemo(() => new Map((views?.by_product || []).map(v => [v.product_id, v.views])), [views]);
  return (
    <div className="mb-6 grid gap-4 lg:grid-cols-3" data-testid="vendor-insights">
      <div className="space-y-4 lg:col-span-2">
        {/* Chiffres clés : 2 colonnes sur téléphone, 3 sur ordinateur */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <div className="col-span-2 rounded-3xl bg-gradient-to-br from-[#0c1445] to-blue-700 p-4 text-white shadow-md shadow-indigo-950/10 sm:p-5">
            <div className="flex items-center justify-between"><Wallet size={18} className="text-blue-200" />
              {trend !== null && <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${trend >= 0 ? 'bg-emerald-400/20 text-emerald-200' : 'bg-rose-400/20 text-rose-200'}`}>{trend >= 0 ? '+' : ''}{trend} % vs {MONTHS[month.prevMonthIndex]}</span>}
            </div>
            <p className="mt-3 text-[11px] font-bold uppercase tracking-widest text-blue-200">Revenus nets</p>
            <p className="mt-1 font-mono text-2xl font-black leading-none" data-testid="kpi-net">{fr(totalNet)} <span className="text-xs text-blue-200">HTG</span></p>
            <p className="mt-2 text-[10px] text-blue-200">Après commission de {feePercent} %</p>
          </div>
          <Kpi icon={<ShoppingBag size={16} />} tone="text-blue-600 bg-blue-50" label="Commandes reçues" value={String(ordersCount)} sub={toDeliver > 0 ? `${toDeliver} à livrer` : 'Rien en attente'} />
          <Kpi icon={<Package size={16} />} tone="text-teal-600 bg-teal-50" label="Produits actifs" value={String(activeProducts)} />
          <Kpi icon={<Star size={16} />} tone="text-amber-600 bg-amber-50" label="Note moyenne" value={rating.average === null ? '—' : String(rating.average).replace('.', ',')} sub={rating.count ? `${rating.count} avis` : 'Aucun avis'} />
          <Kpi icon={<Users size={16} />} tone="text-indigo-600 bg-indigo-50" label={followers === 1 ? 'Abonné' : 'Abonnés'} value={String(followers)} />
          <Kpi icon={<ShoppingCart size={16} />} tone="text-rose-600 bg-rose-50" label="Dans des paniers" value={interest ? String(interest.in_carts) : '—'} sub={interest ? (interest.in_carts === 1 ? 'client intéressé' : 'clients intéressés') : undefined} />
          <Kpi icon={<Eye size={16} />} tone="text-sky-600 bg-sky-50" label="Visites (30 jours)" value={views ? String(views.total) : '—'} sub={views ? 'Vues de vos produits' : 'Suivi en cours d’activation'} />
          <Kpi wide icon={<Percent size={16} />} tone="text-violet-600 bg-violet-50" label="Visites → commandes" value={conv === null ? '—' : `${String(conv).replace('.', ',')} %`} sub={views && conv !== null ? `${paid30} commande${paid30 > 1 ? 's' : ''} pour ${views.total} visites` : 'Apparaît avec les premières visites'} />
        </div>

        <SalesChart week={week} month={month} feePercent={feePercent} />
      </div>

      <div className="space-y-4">
        <ProductStats prod={prod} viewsByProduct={viewsByProduct} />
        <Regions regions={regions} visitors={views?.by_departement || []} />
      </div>

      <Preferences prefs={prefs} className="lg:col-span-3" />
    </div>
  );
};

const Kpi = ({ icon, tone, label, value, sub, wide }: { icon: React.ReactNode; tone: string; label: string; value: string; sub?: string; wide?: boolean }) => (
  <div className={`${card} ${wide ? 'col-span-2 lg:col-span-1' : ''}`}>
    <span className={`flex h-8 w-8 items-center justify-center rounded-xl ${tone}`}>{icon}</span>
    <p className="mt-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">{label}</p>
    <p className="mt-0.5 font-mono text-xl font-black leading-none text-[#0c1445]">{value}</p>
    {sub && <p className="mt-1.5 text-[10px] text-slate-500">{sub}</p>}
  </div>
);

// ---------- Graphique pleine largeur ----------
function niceMax(v: number) { const m = Math.max(v, 1000); const p = Math.pow(10, Math.floor(Math.log10(m))); return Math.ceil(m / p) * p; }

const SalesChart: React.FC<{ week: ReturnType<typeof last7Days>; month: ReturnType<typeof monthCompare>; feePercent: number }> = ({ week, month, feePercent }) => {
  const [mode, setMode] = useState<'week' | 'month'>('week');
  const [sel, setSel] = useState<string | null>(null);
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 640);
  useEffect(() => { const on = () => setNarrow(window.innerWidth < 640); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  const groups = mode === 'week'
    ? week.days.map(d => ({ label: d.label, a: d.net, b: 0 }))
    : month.thisWeeks.map((v, i) => ({ label: `Sem. ${i + 1}`, a: v, b: month.lastWeeks[i] }));
  const max = niceMax(Math.max(...groups.flatMap(g => [g.a, g.b])));
  const W = narrow ? 340 : 600, H = narrow ? 210 : 220, L = 40, B = 26, T = 12, cw = W - L - 8, ch = H - B - T;
  const slot = cw / groups.length, two = mode === 'month', bw = two ? slot * 0.3 : slot * 0.5;
  const y = (v: number) => T + ch - (v / max) * ch;
  const has = groups.some(g => g.a > 0 || g.b > 0);
  const selected = sel ? groups.find(g => g.label === sel) : null;
  return (
    <div className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm font-black text-[#0c1445]">{mode === 'week' ? '7 derniers jours' : `${MONTHS[new Date().getMonth()][0].toUpperCase()}${MONTHS[new Date().getMonth()].slice(1)} contre ${MONTHS[month.prevMonthIndex]}`}</p>
          <p className="text-[11px] text-slate-500">Gains nets après commission de {feePercent} %, sur les commandes livrées</p>
        </div>
        <div className="flex rounded-full bg-slate-100 p-0.5 text-[11px] font-bold" role="tablist">
          {(['week', 'month'] as const).map(m => <button key={m} role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setSel(null); }} className={`rounded-full px-3 py-1.5 cursor-pointer transition ${mode === m ? 'bg-[#0c1445] text-white' : 'text-slate-500'}`}>{m === 'week' ? '7 jours' : 'Mois'}</button>)}
        </div>
      </div>
      <p className="mt-2 min-h-[1.25rem] text-xs font-semibold text-slate-700" aria-live="polite">
        {selected ? `${selected.label} : ${fr(selected.a)} HTG${two ? ` (mois dernier : ${fr(selected.b)} HTG)` : ''}` : mode === 'week' ? `Total : ${fr(week.total)} HTG` : `Ce mois : ${fr(month.current)} HTG · mois dernier : ${fr(month.last)} HTG`}
      </p>
      <div className="relative mt-1 -mx-1">
        {!has && <p className="absolute inset-x-0 top-1/3 z-10 text-center text-[11px] font-semibold text-slate-400">Aucune vente livrée sur cette période</p>}
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full select-none" role="img" aria-label="Gains nets">
          {[0, 0.5, 1].map(r => (<g key={r}><line x1={L} x2={W - 8} y1={y(max * r)} y2={y(max * r)} stroke="#e2e8f0" strokeDasharray={r === 0 ? '' : '3 4'} /><text x={L - 6} y={y(max * r) + 3} textAnchor="end" fontSize="11" fill="#94a3b8">{max * r >= 1000 ? `${Math.round(max * r / 1000)} k` : Math.round(max * r)}</text></g>))}
          {groups.map((g, i) => {
            const cx = L + slot * i + slot / 2;
            const active = sel === g.label;
            return (
              <g key={g.label} onClick={() => setSel(active ? null : g.label)} className="cursor-pointer">
                <rect x={L + slot * i} y={T} width={slot} height={ch + B} fill="transparent" />
                {two && <rect x={cx - bw - 1} y={y(g.b)} width={bw} height={Math.max(0, T + ch - y(g.b))} rx="4" fill="#cbd5e1" />}
                <rect x={two ? cx + 1 : cx - bw / 2} y={y(g.a)} width={bw} height={Math.max(0, T + ch - y(g.a))} rx="4" fill={active ? '#0c1445' : '#2563eb'} />
                <text x={cx} y={H - 8} textAnchor="middle" fontSize="11" fill={active ? '#0c1445' : '#64748b'} fontWeight={active ? 700 : 500}>{g.label}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {mode === 'month' && (
        <div className="mt-1 flex items-center gap-4 text-[10px] font-semibold text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-600" /> Ce mois</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-300" /> Mois dernier</span>
        </div>
      )}
      {mode === 'month' && (
        <div className={`mt-3 flex items-start gap-2 rounded-2xl border p-2.5 text-[11px] leading-snug text-slate-600 ${month.diffPercent === null ? 'border-slate-200 bg-slate-50' : month.diffPercent >= 0 ? 'border-emerald-100 bg-emerald-50/70' : 'border-rose-100 bg-rose-50/70'}`}>
          {month.diffPercent === null ? <Info size={14} className="mt-0.5 shrink-0" /> : month.diffPercent >= 0 ? <TrendingUp size={14} className="mt-0.5 shrink-0 text-emerald-600" /> : <TrendingDown size={14} className="mt-0.5 shrink-0 text-rose-600" />}
          <p>{month.diffPercent === null
            ? (month.current > 0 ? `Premiers gains enregistrés ce mois-ci : pas encore de mois précédent à comparer.` : `Pas encore assez de ventes pour comparer deux mois.`)
            : month.diffPercent === 0 ? `Vos profits mensuels sont stables par rapport à ${MONTHS[month.prevMonthIndex]}.`
            : month.diffPercent > 0 ? <>Vos gains ont progressé de <b className="text-emerald-700">+{month.diffPercent} %</b> ce mois-ci par rapport à {MONTHS[month.prevMonthIndex]}. Continuez !</>
            : <>Vos gains mensuels ont baissé de <b className="text-rose-700">{month.diffPercent} %</b>. Publiez de nouveaux articles pour relancer votre boutique.</>}</p>
        </div>
      )}
      <p className="mt-3 flex items-start gap-1.5 text-[10px] text-slate-400"><Info size={12} className="mt-px shrink-0" /> Les données de vente sont mises à jour en direct lors des livraisons physiques.</p>
    </div>
  );
};

// ---------- Statistique produits ----------
const ProductStats: React.FC<{ prod: ReturnType<typeof productStats>; viewsByProduct: Map<string, number> }> = ({ prod, viewsByProduct }) => {
  const cats = prod.categories.slice(0, 4);
  const rest = prod.categories.slice(4).reduce((s, c) => s + c.share, 0);
  const slices = [...cats.map(c => ({ label: c.category, share: c.share, units: c.units })), ...(rest > 0 ? [{ label: 'Autres', share: rest, units: prod.categories.slice(4).reduce((s, c) => s + c.units, 0) }] : [])];
  const R = 52, C = 2 * Math.PI * R; let acc = 0;
  return (
    <div className={card} data-testid="product-stats">
      <p className="text-sm font-black text-[#0c1445]">Statistique produits</p>
      <p className="text-[11px] text-slate-500">Ce que vos clients achètent, sur les commandes payées</p>
      {prod.totalUnits === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">Pas encore de vente : vos produits les plus vendus apparaîtront ici.</p> : (<>
        <div className="mt-3 flex items-center gap-4">
          <svg viewBox="0 0 140 140" className="h-32 w-32 shrink-0 -rotate-90" role="img" aria-label="Ventes par catégorie">
            <circle cx="70" cy="70" r={R} fill="none" stroke="#f1f5f9" strokeWidth="16" />
            {slices.map((s, i) => { const len = s.share * C; const el = <circle key={s.label} cx="70" cy="70" r={R} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="16" strokeDasharray={`${Math.max(0, len - 1.5)} ${C}`} strokeDashoffset={-acc} />; acc += len; return el; })}
            <g className="rotate-90 origin-center"><text x="70" y="68" textAnchor="middle" fontSize="22" fontWeight="800" fill="#0c1445">{prod.totalUnits}</text><text x="70" y="84" textAnchor="middle" fontSize="9" fill="#64748b">articles vendus</text></g>
          </svg>
          <ul className="min-w-0 flex-1 space-y-1.5 text-xs">
            {slices.map((s, i) => <li key={s.label} className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-1.5"><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length] }} /><span className="truncate text-slate-600">{s.label}</span></span><b className="shrink-0 text-slate-800">{pct(s.share)}</b></li>)}
          </ul>
        </div>
        <p className="mt-4 text-[10px] font-bold uppercase tracking-widest text-slate-400">Les plus vendus</p>
        <ul className="mt-1 divide-y divide-slate-100">
          {prod.products.slice(0, 5).map(p => <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-xs"><span className="min-w-0 truncate font-semibold text-slate-700">{p.name}</span><span className="shrink-0 text-right text-slate-500"><b className="text-slate-800">{p.units}</b> · {fr(p.revenue)} HTG{viewsByProduct.has(p.id) ? ` · ${viewsByProduct.get(p.id)} vue${(viewsByProduct.get(p.id) || 0) > 1 ? 's' : ''}` : ''}</span></li>)}
        </ul>
      </>)}
    </div>
  );
};

// ---------- Où sont les clients ----------
const Regions: React.FC<{ regions: ReturnType<typeof regionStats>; visitors: Array<{ departement: string; views: number }> }> = ({ regions, visitors }) => (
  <div className={card} data-testid="regions">
    <p className="flex items-center gap-1.5 text-sm font-black text-[#0c1445]"><MapPin size={14} className="text-teal-600" /> Où sont vos clients</p>
    <p className="text-[11px] text-slate-500">Lieu de livraison indiqué à la commande</p>
    {regions.total === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">Les régions de vos clients apparaîtront avec vos premières commandes.</p> : (<>
      <ul className="mt-3 space-y-2.5">
        {regions.departements.slice(0, 6).map(d => (
          <li key={d.departement} className="text-xs">
            <div className="flex items-center justify-between"><span className="font-semibold text-slate-700">{d.departement}</span><span className="text-slate-500"><b className="text-slate-800">{d.orders}</b> commande{d.orders > 1 ? 's' : ''} · {pct(d.share)}</span></div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.max(4, d.share * 100)}%` }} /></div>
          </li>
        ))}
      </ul>
      {regions.communes.length > 0 && <p className="mt-3 text-[11px] text-slate-500">Communes les plus actives : {regions.communes.slice(0, 3).map(c => `${c.commune} (${c.orders})`).join(', ')}</p>}
    </>)}
    {visitors.length > 0 && (
      <div className="mt-4 border-t border-slate-100 pt-3" data-testid="visitors">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">D’où viennent vos visiteurs (30 jours)</p>
        <ul className="mt-1.5 space-y-1 text-xs">
          {visitors.slice(0, 5).map(v => <li key={v.departement || 'inconnu'} className="flex items-center justify-between"><span className="text-slate-600">{v.departement || 'Région non communiquée'}</span><b className="text-slate-800">{v.views}</b></li>)}
        </ul>
      </div>
    )}
  </div>
);

// ---------- Préférences des clients ----------
const Preferences: React.FC<{ prefs: ReturnType<typeof preferenceStats>; className?: string }> = ({ prefs, className = '' }) => (
  <div className={`${card} ${className}`} data-testid="preferences">
    <p className="text-sm font-black text-[#0c1445]">Ce que vos clients préfèrent</p>
    <p className="text-[11px] text-slate-500">{prefs.orders ? `Calculé sur ${prefs.orders} commande${prefs.orders > 1 ? 's' : ''} payée${prefs.orders > 1 ? 's' : ''}` : 'Ces informations apparaîtront avec vos premières commandes payées.'}</p>
    {prefs.orders > 0 && (
      <div className="mt-3 grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">Paiement</p>
          <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">{prefs.payment.map((p, i) => <div key={p.label} style={{ width: `${p.share * 100}%`, background: PALETTE[i + 1] }} />)}</div>
          <ul className="mt-1.5 space-y-0.5 text-slate-600">{prefs.payment.map((p, i) => <li key={p.label} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: PALETTE[i + 1] }} />{p.label} <b className="text-slate-800">{pct(p.share)}</b></li>)}</ul>
        </div>
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">Couleurs et tailles</p>
          {prefs.colors.length + prefs.sizes.length === 0 ? <p className="text-slate-400">Pas de couleur ni de taille choisies.</p> : (
            <div className="flex flex-wrap gap-1.5">{[...prefs.colors, ...prefs.sizes].map(c => <span key={c.label} className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-700">{c.label} · {c.count}</span>)}</div>)}
        </div>
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">Quand ils achètent</p>
          <p className="text-slate-700">{prefs.bestWeekday ? <>Surtout le <b>{prefs.bestWeekday}</b></> : '—'}{prefs.bestMoment ? <>, <b>{prefs.bestMoment}</b></> : ''}</p>
        </div>
        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">Fidélité et panier</p>
          <p className="text-slate-700"><b>{prefs.repeatClients}</b> client{prefs.repeatClients > 1 ? 's' : ''} sur {prefs.clients} {prefs.repeatClients > 1 ? 'ont' : 'a'} recommandé</p>
          <p className="text-slate-700">Panier moyen : <b>{fr(prefs.averageBasket)} HTG</b></p>
        </div>
      </div>
    )}
  </div>
);
