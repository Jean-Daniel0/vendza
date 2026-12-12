export interface Product {
  id: string;
  nom: string;
  cat: string;
  desc: string;
  prix: number;
  oldPrice?: number;
  /** Prix barré déclaré par le vendeur (peut être refusé par la plateforme : voir promoStatus). */
  oldPriceDeclared?: number;
  promoStatus?: 'verifiee' | 'transition' | 'refusee' | 'expiree' | null;
  promoExpiresAt?: string;
  stock: number;
  image_url: string;
  vendeur: string;
  vendeurId: string;
  rating: number;
  tags: string[];
  couleurs: string[];
  /** Photo du produit dans chaque couleur (clé : code couleur) : produits Dprinting. */
  colorImages?: Record<string, string>;
  tailles?: string[];
  capacites?: string[];
  gallery?: string[];
  caracteristiques: Record<string, string>;
  statut: 'actif' | 'brouillon';
  dateCreation: string;
  vendeurPlan?: string;
  vendeurVerifie?: boolean;
  vendeurPremiumDepts?: string[];
  departement?: string;
  commune?: string;
  delaiLivraison?: string;
  scoreReferencement?: number;
  seoWarning?: string;
  autoShare?: boolean;
  auto_share?: boolean;
}

export interface CartItem {
  product: Product;
  quantity: number;
  selectedColor?: string;
  selectedSize?: string;
}

export type OrderStatus = 'attente' | 'payee' | 'livree' | 'annulee';

export interface Order {
  promoCode?: string;
  id: string;
  clientId: string;
  clientNom: string;
  clientTel: string;
  items: {
    productId: string;
    productNom: string;
    prix: number;
    qte: number;
    couleur?: string;
    taille?: string;
    vendeurId: string;
  }[];
  fraisLivraison: number;
  discount: number;
  total: number;
  status: OrderStatus;
  date: string;
  heure: string;
  departement: string;
  commune: string;
  paymentMethod?: string;
  // Devise réellement payée (carte = USD) ; taux et montant en dollars figés au paiement
  paymentCurrency?: 'USD' | 'HTG';
  usdRate?: number;
  amountUsd?: number;
  stripeSessionId?: string;
  checkout_group_id?: string;
  vendor_id?: string;
  vendor_name?: string;
}

export interface Review {
  id: string;
  productId: string;
  clientNom: string;
  note: number;
  commentaire: string;
  date: string;
}

export interface Message {
  id: string;
  senderId: string;
  senderNom: string;
  recipientId: string;
  text: string;
  image?: string;
  time: string;
  productId?: string;
  orderId?: string;
  createdAt?: string;
  isRead?: boolean;
}

export interface UserProfile {
  id: string;
  nom: string;
  prenom: string;
  email: string;
  tel: string;
  departement: string;
  commune: string;
  shopName?: string;
  shopDesc?: string;
  avatar?: string;
  banner?: string;
  userType: 'client' | 'vendeur';
  plan: 'Gratuit' | 'Pro Local' | 'Pro National';
  planDate?: string;
  premiumDepts?: string[];
  categories?: string[];
  moncash?: string;
  moncashNom?: string;
  banque?: string;
  compteBanque?: string;
  idType?: string;
  idNumber?: string;
  idFile?: string;
  statutVerification?: 'non_verifie' | 'en_verification' | 'verifie';
  revenusBloques?: number;
}
