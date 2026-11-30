import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import {
  fetchProductsFromSupabase,
  fetchCategoriesFromSupabase,
  syncCartToSupabase,
  fetchCartFromSupabase,
  syncWishlistToSupabase,
  upsertProductToSupabase,
  deleteProductFromSupabase,
  upsertCategoryToSupabase,
  deleteCategoryFromSupabase,
  fetchStoreSettingsFromSupabase,
  saveStoreSettingToSupabase,
} from '../lib/supabaseServices';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { generateOrderId, generateOrderNumber } from '../utils/orderId';
import { sanitizeAnnouncement } from '../utils/sanitizeAnnouncement';
import { resolveTrackingUrl } from '../utils/tracking';
import { getBackendUrl } from '../utils/backendUrl';
import {
  Product,
  Category,
  CartItem,
  Order,
  OrderStatus,
  ProductCategory,
  BudgetTier,
  HeroSlide,
  OrderTrackingUpdate,
  UserAccount,
  HomeSectionConfig,
  CollectionFilterConfig,
  BudgetTileConfig,
  TrustFeatureConfig,
  Testimonial,
  InstagramPost,
  OrderItemSummary,
} from '../types';
import {
  INITIAL_PRODUCTS,
  INITIAL_CATEGORIES,
  INITIAL_HOME_SECTIONS,
  INITIAL_COLLECTION_FILTERS,
  INITIAL_BUDGET_TILES,
  INITIAL_TRUST_FEATURES,
  INITIAL_TESTIMONIALS,
  INITIAL_INSTAGRAM_POSTS,
  STORE_INFO,
} from '../data/mockData';

/** Non-destructively merge cart lines by productId + size + color (sum quantities). */
function mergeCartItems(base: CartItem[], incoming: CartItem[]): CartItem[] {
  const merged = [...base];
  incoming.forEach((savedItem) => {
    const existingIdx = merged.findIndex(
      (i) =>
        i.productId === savedItem.productId &&
        i.size === savedItem.size &&
        (i.color || '') === (savedItem.color || '')
    );
    if (existingIdx >= 0) {
      merged[existingIdx] = {
        ...merged[existingIdx],
        quantity: merged[existingIdx].quantity + savedItem.quantity,
      };
    } else {
      merged.push(savedItem);
    }
  });
  return merged;
}

interface CheckoutFormData {
  name: string;
  phone: string;
  email?: string;
  address: string;
  pincode: string;
  city: string;
  state: string;
  notes?: string;
}

interface StoreContextType {
  // Navigation (legacy shim — prefer useNavigate() in components)
  view: 'home' | 'plp' | 'pdp' | 'cart' | 'wishlist' | 'admin' | 'order-history' | 'contact' | 'policy-returns' | 'policy-shipping' | 'policy-terms' | 'policy-privacy';
  currentView: 'home' | 'plp' | 'pdp' | 'cart' | 'wishlist' | 'admin' | 'order-history' | 'contact' | 'policy-returns' | 'policy-shipping' | 'policy-terms' | 'policy-privacy';
  /** @deprecated Use useNavigate() directly in components. This is a no-op shim kept for backward compatibility. */
  setView: (view: string) => void;
  /** Inject react-router navigate function so StoreContext can perform programmatic routing */
  setRouterNavigate: (fn: NavigateFunction) => void;
  selectedCategory: ProductCategory | 'All';
  setSelectedCategory: (category: ProductCategory | 'All') => void;
  selectedBudgetTier: BudgetTier | 'all';
  setSelectedBudgetTier: (tier: BudgetTier | 'all') => void;
  selectedProductId: string | null;
  setSelectedProductId: (id: string | null) => void;
  adminActiveTab: 'dashboard' | 'orders' | 'products' | 'categories' | 'homepage' | 'sections' | 'filters';
  setAdminActiveTab: (tab: 'dashboard' | 'orders' | 'products' | 'categories' | 'homepage' | 'sections' | 'filters') => void;

  // Catalog
  products: Product[];
  categories: Category[];
  heroSlides: HeroSlide[];
  updateHeroSlide: (id: string, updates: Partial<HeroSlide>) => void;
  addHeroSlide: (slide: Omit<HeroSlide, 'id'>) => void;
  deleteHeroSlide: (id: string) => void;
  reorderHeroSlides: (id: string, directionOrTargetId: 'up' | 'down' | string) => void;
  resetHeroSlides: () => void;

  announcementText: string;
  setAnnouncementText: (text: string) => void;

  budgetTiles: BudgetTileConfig[];
  updateBudgetTile: (tier: BudgetTier, updates: Partial<BudgetTileConfig>) => void;
  resetBudgetTiles: () => void;

  trustFeatures: TrustFeatureConfig[];
  updateTrustFeature: (id: string, updates: Partial<TrustFeatureConfig>) => void;
  resetTrustFeatures: () => void;

  testimonials: Testimonial[];
  updateTestimonial: (id: string, updates: Partial<Testimonial>) => void;
  addTestimonial: (testimonial: Omit<Testimonial, 'id' | 'date'>) => void;
  deleteTestimonial: (id: string) => void;
  resetTestimonials: () => void;

  instagramPosts: InstagramPost[];
  updateInstagramPost: (id: string, updates: Partial<InstagramPost>) => void;
  addInstagramPost: (post: Omit<InstagramPost, 'id'>) => void;
  deleteInstagramPost: (id: string) => void;
  reorderInstagramPosts: (id: string, direction: 'up' | 'down') => void;
  resetInstagramPosts: () => void;
  instagramHandle: string;
  setInstagramHandle: (handle: string) => void;

  // Dynamic Homepage Sections & Photos
  homeSections: HomeSectionConfig[];
  updateHomeSection: (id: string, updates: Partial<HomeSectionConfig>) => void;
  addHomeSection: (section: Omit<HomeSectionConfig, 'id' | 'order'>) => void;
  deleteHomeSection: (id: string) => void;
  reorderHomeSections: (id: string, direction: 'up' | 'down') => void;
  resetHomeSections: () => void;

  // Collection Filters Management
  collectionFilters: CollectionFilterConfig;
  updateCollectionFilters: (updates: Partial<CollectionFilterConfig>) => void;
  resetCollectionFilters: () => void;

  // Modals & Drawers
  currentUser: UserAccount | null;
  adminToken: string | null;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authModalMode: 'customer' | 'admin';
  setAuthModalMode: (mode: 'customer' | 'admin') => void;
  authModalMessage: string;
  loginWithGoogle: (userInfo?: Partial<UserAccount>) => void;
  loginAsAdmin: (email: string, pass: string) => Promise<boolean>;
  logout: () => void;
  openAuthModal: (mode?: 'customer' | 'admin', message?: string) => void;

  isCartDrawerOpen: boolean;
  setIsCartDrawerOpen: (open: boolean) => void;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  isSearchOpen: boolean;
  setIsSearchOpen: (open: boolean) => void;
  searchQuery: string;
  setSearchQuery: (q: string) => void;
  quickViewProduct: Product | null;
  setQuickViewProduct: (product: Product | null) => void;
  isSizeChartOpen: boolean;
  setIsSizeChartOpen: (open: boolean) => void;
  isCheckoutModalOpen: boolean;
  setIsCheckoutModalOpen: (open: boolean) => void;
  lastPlacedOrder: Order | null;
  setLastPlacedOrder: (order: Order | null) => void;

  // Cart
  cart: CartItem[];
  addToCart: (product: Product, size: string, color: string, quantity?: number) => void;
  removeFromCart: (cartItemId: string) => void;
  updateQuantity: (cartItemId: string, delta: number) => void;
  clearCart: () => void;
  cartCount: number;
  cartSubtotal: number;

  // Wishlist
  wishlist: string[]; // product IDs
  toggleWishlist: (productId: string) => void;
  isInWishlist: (productId: string) => boolean;

  // Orders & Admin
  orders: Order[];
  addOrder: (order: Order) => void;
  fetchUserOrders: () => Promise<void>;
  updateOrderStatus: (orderId: string, status: OrderStatus) => void;
  updateOrderTracking: (orderId: string, tracking: OrderTrackingUpdate) => void;
  deleteOrder: (id: string) => void;
  submitWhatsAppOrder: (formData: CheckoutFormData) => { order: Order; waUrl: string };

  // Admin Catalog Management
  addProduct: (product: Omit<Product, 'id'>) => void;
  updateProduct: (id: string, updates: Partial<Product>) => void;
  deleteProduct: (id: string) => void;
  toggleStockStatus: (productId: string) => void;

  // Category Management
  addCategory: (category: Omit<Category, 'id'>) => void;
  updateCategory: (id: string, updates: Partial<Category>) => void;
  deleteCategory: (id: string) => void;
  reorderCategories: (newCategories: Category[]) => void;

  // Helper navigation actions
  navigateToCategory: (category: ProductCategory) => void;
  navigateToBudget: (tier: BudgetTier) => void;
  navigateToProduct: (productId: string) => void;
}

const StoreContext = createContext<StoreContextType | undefined>(undefined);

export const StoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Router navigate ref — injected by RouterNavigationBridge in App.tsx
  const routerNavigateRef = useRef<NavigateFunction | null>(null);
  const setRouterNavigate = useCallback((fn: NavigateFunction) => {
    routerNavigateRef.current = fn;
  }, []);

  // Internal helper that tries router first, falls back silently
  const routerNavigate = useCallback((path: string) => {
    if (routerNavigateRef.current) {
      routerNavigateRef.current(path);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Legacy view shim — kept so components that still call setView() don't crash
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const setView = useCallback((_view: string) => {
    // no-op: routing is now handled via react-router-dom
  }, []);

  // Navigation & Filter State (URL is the single source of truth)
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'All'>('All');
  const [selectedBudgetTier, setSelectedBudgetTier] = useState<BudgetTier | 'all'>('all');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [adminActiveTab, setAdminActiveTab] = useState<'dashboard' | 'orders' | 'products' | 'categories' | 'homepage' | 'sections' | 'filters'>(
    () => (localStorage.getItem('tws_admin_active_tab') as any) || 'dashboard'
  );
  // Clear legacy navigation keys on startup to prevent session leaks
  useEffect(() => {
    try {
      localStorage.removeItem('tws_selected_category');
      localStorage.removeItem('tws_selected_budget_tier');
      localStorage.removeItem('tws_selected_product_id');
      localStorage.removeItem('tws_view');
    } catch {}
  }, []);

  useEffect(() => {
    localStorage.setItem('tws_admin_active_tab', adminActiveTab);
  }, [adminActiveTab]);

  // Products
  const [products, setProducts] = useState<Product[]>(() => {
    const saved = localStorage.getItem('tws_products_v4');
    const deletedIds = new Set<string>(JSON.parse(localStorage.getItem('tws_deleted_product_ids') || '[]'));
    if (saved !== null) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((p) => p && !deletedIds.has(p.id));
        }
      } catch {}
    }
    return INITIAL_PRODUCTS.filter((p) => p && !deletedIds.has(p.id));
  });

  // Categories
  const [categories, setCategories] = useState<Category[]>(() => {
    const saved = localStorage.getItem('tws_categories_v4');
    const deletedIds = new Set<string>(JSON.parse(localStorage.getItem('tws_deleted_category_ids') || '[]'));
    if (saved !== null) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((c) => c && !deletedIds.has(c.id));
        }
      } catch {}
    }
    return INITIAL_CATEGORIES.filter((c) => c && !deletedIds.has(c.id));
  });
  // heroSlides always starts empty — Supabase is the single source of truth.
  const [heroSlides, setHeroSlides] = useState<HeroSlide[]>([]);
  // Tombstone set: IDs that were explicitly deleted locally. Used to guard
  // against stale realtime events or re-fetches restoring a deleted slide.
  const deletedSlideIds = useRef<Set<string>>(new Set());

  const [announcementText, setAnnouncementText] = useState<string>(() => {
    return sanitizeAnnouncement(localStorage.getItem('tws_announcement') || STORE_INFO.announcement);
  });

  const [budgetTiles, setBudgetTiles] = useState<BudgetTileConfig[]>(() => {
    const saved = localStorage.getItem('tws_budget_tiles');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return INITIAL_BUDGET_TILES;
  });

  const [trustFeatures, setTrustFeatures] = useState<TrustFeatureConfig[]>(() => {
    const saved = localStorage.getItem('tws_trust_features');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return INITIAL_TRUST_FEATURES;
  });

  const [testimonials, setTestimonials] = useState<Testimonial[]>(() => {
    const saved = localStorage.getItem('tws_customer_reviews');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return INITIAL_TESTIMONIALS;
  });

  const [instagramPosts, setInstagramPosts] = useState<InstagramPost[]>(() => {
    const saved = localStorage.getItem('tws_instagram_posts');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {}
    }
    return INITIAL_INSTAGRAM_POSTS;
  });

  const [instagramHandle, setInstagramHandle] = useState<string>(() => {
    return localStorage.getItem('tws_instagram_handle') || STORE_INFO.instagram;
  });

  // Home Sections State
  const [homeSections, setHomeSections] = useState<HomeSectionConfig[]>(() => {
    const saved = localStorage.getItem('tws_home_sections');
    if (saved) {
      try {
        const parsed: HomeSectionConfig[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const hasTestimonials = parsed.some((s) => s.type === 'testimonials' || s.id === 'sec-testimonials');
          if (!hasTestimonials) {
            const testimonialsSec: HomeSectionConfig = {
              id: 'sec-testimonials',
              title: 'Customer Stories & Reviews',
              type: 'testimonials',
              tagline: 'Voices of Kurukshetra',
              subtitle: 'Honest reflections and style stories from over 10,000 discerning patrons across Haryana and worldwide.',
              enabled: true,
              order: 6,
              images: [],
            };
            return [...parsed, testimonialsSec].sort((a, b) => a.order - b.order);
          }
          return parsed;
        }
      } catch {
        return INITIAL_HOME_SECTIONS;
      }
    }
    return INITIAL_HOME_SECTIONS;
  });

  // Collection Filters State
  const [collectionFilters, setCollectionFilters] = useState<CollectionFilterConfig>(() => {
    const saved = localStorage.getItem('tws_collection_filters');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          fabrics: parsed.fabrics || INITIAL_COLLECTION_FILTERS.fabrics,
          occasions: parsed.occasions || INITIAL_COLLECTION_FILTERS.occasions,
          sizes: parsed.sizes || INITIAL_COLLECTION_FILTERS.sizes,
          colors: parsed.colors || INITIAL_COLLECTION_FILTERS.colors,
          budgetTiers: parsed.budgetTiers || INITIAL_COLLECTION_FILTERS.budgetTiers,
          sortOptions: parsed.sortOptions || INITIAL_COLLECTION_FILTERS.sortOptions,
        };
      } catch {
        return INITIAL_COLLECTION_FILTERS;
      }
    }
    return INITIAL_COLLECTION_FILTERS;
  });

  // Only true once the first Supabase settings fetch has resolved. Guards
  // every save-effect below so we never write a placeholder default back to
  // Supabase before we've actually loaded what's really saved there.
  const isInitialSettingsSyncDone = useRef(false);

  // Helper to verify admin privileges before attempting any settings auto-saves
  const isAdminUser = () => {
    if (typeof window === 'undefined') return false;
    if (sessionStorage.getItem('tws_admin_token')) return true;
    try {
      const saved = localStorage.getItem('tws_active_user');
      if (saved) {
        const u = JSON.parse(saved);
        if (u?.isAdmin) return true;
      }
    } catch {}
    return false;
  };

  useEffect(() => {
    if (!isAdminUser() || !isInitialSettingsSyncDone.current || !isSupabaseConfigured()) return;
    const timer = setTimeout(() => {
      saveStoreSettingToSupabase('hero_slides', heroSlides).catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [heroSlides]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('announcement_text', announcementText).catch(() => {});
    }
  }, [announcementText]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('budget_tiles', budgetTiles).catch(() => {});
    }
  }, [budgetTiles]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('trust_features', trustFeatures).catch(() => {});
    }
  }, [trustFeatures]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('testimonials', testimonials).catch(() => {});
    }
  }, [testimonials]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('instagram_posts', instagramPosts).catch(() => {});
    }
  }, [instagramPosts]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('instagram_handle', instagramHandle).catch(() => {});
    }
  }, [instagramHandle]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('home_sections', homeSections).catch(() => {});
    }
  }, [homeSections]);

  useEffect(() => {
    if (isAdminUser() && isInitialSettingsSyncDone.current && isSupabaseConfigured()) {
      saveStoreSettingToSupabase('collection_filters', collectionFilters).catch(() => {});
    }
  }, [collectionFilters]);

  const updateHomeSection = (id: string, updates: Partial<HomeSectionConfig>) => {
    setHomeSections((prev) => {
      const updated = prev.map((sec) => (sec.id === id ? { ...sec, ...updates } : sec));
      try {
        localStorage.setItem('tws_home_sections', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('home_sections', updated).catch(() => {});
      }
      return updated;
    });
  };

  const addHomeSection = (section: Omit<HomeSectionConfig, 'id' | 'order'>) => {
    const newId = `sec_${Date.now()}`;
    const newOrder = homeSections.length + 1;
    const newSec: HomeSectionConfig = {
      ...section,
      id: newId,
      order: newOrder,
    };
    setHomeSections((prev) => {
      const updated = [...prev, newSec];
      try {
        localStorage.setItem('tws_home_sections', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('home_sections', updated).catch(() => {});
      }
      return updated;
    });
  };

  const deleteHomeSection = (id: string) => {
    setHomeSections((prev) => {
      const updated = prev.filter((sec) => sec.id !== id);
      try {
        localStorage.setItem('tws_home_sections', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('home_sections', updated).catch(() => {});
      }
      return updated;
    });
  };

  const reorderHomeSections = (id: string, direction: 'up' | 'down') => {
    setHomeSections((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx === -1) return prev;
      if (direction === 'up' && idx === 0) return prev;
      if (direction === 'down' && idx === prev.length - 1) return prev;

      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[targetIdx];
      copy[targetIdx] = temp;
      const ordered = copy.map((sec, i) => ({ ...sec, order: i + 1 }));
      try {
        localStorage.setItem('tws_home_sections', JSON.stringify(ordered));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('home_sections', ordered).catch(() => {});
      }
      return ordered;
    });
  };

  const resetHomeSections = () => {
    setHomeSections(INITIAL_HOME_SECTIONS);
    try {
      localStorage.setItem('tws_home_sections', JSON.stringify(INITIAL_HOME_SECTIONS));
    } catch {}
    if (isSupabaseConfigured()) {
      saveStoreSettingToSupabase('home_sections', INITIAL_HOME_SECTIONS).catch(() => {});
    }
  };

  const updateCollectionFilters = (updates: Partial<CollectionFilterConfig>) => {
    setCollectionFilters((prev) => ({ ...prev, ...updates }));
  };

  const resetCollectionFilters = () => {
    setCollectionFilters(INITIAL_COLLECTION_FILTERS);
  };

  const updateHeroSlide = (id: string, updates: Partial<HeroSlide>) => {
    setHeroSlides((prev) => prev.map((slide) => (slide.id === id ? { ...slide, ...updates } : slide)));
  };

  const addHeroSlide = (slide: Omit<HeroSlide, 'id'>) => {
    const newSlide: HeroSlide = { ...slide, id: `slide_${Date.now()}` };
    setHeroSlides((prev) => [...prev, newSlide]);
  };

  const deleteHeroSlide = (id: string) => {
    // Mark as deleted so stale realtime / re-fetch events can't restore it.
    deletedSlideIds.current.add(id);
    // Auto-clear the tombstone after 15 s — enough time for all in-flight saves
    // to resolve and their realtime events to arrive.
    setTimeout(() => deletedSlideIds.current.delete(id), 15_000);

    const updated = heroSlides.filter((slide) => slide.id !== id);
    setHeroSlides(updated);
    // Save unconditionally — without the isInitialSettingsSyncDone guard — so
    // a delete made shortly after mount is never silently dropped.
    saveStoreSettingToSupabase('hero_slides', updated).catch(() => {});
  };

  const reorderHeroSlides = (id: string, directionOrTargetId: 'up' | 'down' | string) => {
    setHeroSlides((prev) => {
      const idx = prev.findIndex((s) => s.id === id);
      if (idx === -1) return prev;

      let targetIdx = -1;
      if (directionOrTargetId === 'up') {
        if (idx === 0) return prev;
        targetIdx = idx - 1;
      } else if (directionOrTargetId === 'down') {
        if (idx === prev.length - 1) return prev;
        targetIdx = idx + 1;
      } else {
        targetIdx = prev.findIndex((s) => s.id === directionOrTargetId);
        if (targetIdx === -1 || targetIdx === idx) return prev;
      }

      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[targetIdx];
      copy[targetIdx] = temp;
      return copy;
    });
  };

  const resetHeroSlides = () => {
    setHeroSlides([]);
    if (isSupabaseConfigured()) {
      saveStoreSettingToSupabase('hero_slides', []).catch(() => {});
    }
  };

  const updateBudgetTile = (tier: BudgetTier, updates: Partial<BudgetTileConfig>) => {
    setBudgetTiles((prev) => {
      const updated = prev.map((bt) => (bt.tier === tier ? { ...bt, ...updates } : bt));
      try {
        localStorage.setItem('tws_budget_tiles', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('budget_tiles', updated).catch(() => {});
      }
      return updated;
    });
  };

  const resetBudgetTiles = () => {
    setBudgetTiles(INITIAL_BUDGET_TILES);
    try {
      localStorage.setItem('tws_budget_tiles', JSON.stringify(INITIAL_BUDGET_TILES));
    } catch {}
    if (isSupabaseConfigured()) {
      saveStoreSettingToSupabase('budget_tiles', INITIAL_BUDGET_TILES).catch(() => {});
    }
  };

  const updateTrustFeature = (id: string, updates: Partial<TrustFeatureConfig>) => {
    setTrustFeatures((prev) => {
      const updated = prev.map((tf) => (tf.id === id ? { ...tf, ...updates } : tf));
      try {
        localStorage.setItem('tws_trust_features', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('trust_features', updated).catch(() => {});
      }
      return updated;
    });
  };

  const resetTrustFeatures = () => {
    setTrustFeatures(INITIAL_TRUST_FEATURES);
    try {
      localStorage.setItem('tws_trust_features', JSON.stringify(INITIAL_TRUST_FEATURES));
    } catch {}
    if (isSupabaseConfigured()) {
      saveStoreSettingToSupabase('trust_features', INITIAL_TRUST_FEATURES).catch(() => {});
    }
  };

  const updateTestimonial = (id: string, updates: Partial<Testimonial>) => {
    setTestimonials((prev) => {
      const updated = prev.map((t) => (t.id === id ? { ...t, ...updates } : t));
      try {
        localStorage.setItem('tws_customer_reviews', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('testimonials', updated).catch(() => {});
      }
      return updated;
    });
  };

  const addTestimonial = (t: Omit<Testimonial, 'id' | 'date'>) => {
    const newReview: Testimonial = {
      ...t,
      id: `rev_${Date.now()}`,
      date: new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
    };
    setTestimonials((prev) => {
      const updated = [newReview, ...prev];
      try {
        localStorage.setItem('tws_customer_reviews', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('testimonials', updated).catch(() => {});
      }
      return updated;
    });
  };

  const deleteTestimonial = (id: string) => {
    setTestimonials((prev) => {
      const updated = prev.filter((t) => t.id !== id);
      try {
        localStorage.setItem('tws_customer_reviews', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('testimonials', updated).catch(() => {});
      }
      return updated;
    });
  };

  const resetTestimonials = () => {
    setTestimonials(INITIAL_TESTIMONIALS);
    try {
      localStorage.setItem('tws_customer_reviews', JSON.stringify(INITIAL_TESTIMONIALS));
    } catch {}
    if (isSupabaseConfigured()) {
      saveStoreSettingToSupabase('testimonials', INITIAL_TESTIMONIALS).catch(() => {});
    }
  };

  const updateInstagramPost = (id: string, updates: Partial<InstagramPost>) => {
    setInstagramPosts((prev) => {
      const updated = prev.map((p) => (p.id === id ? { ...p, ...updates } : p));
      try {
        localStorage.setItem('tws_instagram_posts', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('instagram_posts', updated).catch(() => {});
      }
      return updated;
    });
  };

  const addInstagramPost = (post: Omit<InstagramPost, 'id'>) => {
    const newPost: InstagramPost = { ...post, id: `ig_${Date.now()}` };
    setInstagramPosts((prev) => {
      const updated = [...prev, newPost];
      try {
        localStorage.setItem('tws_instagram_posts', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('instagram_posts', updated).catch(() => {});
      }
      return updated;
    });
  };

  const deleteInstagramPost = (id: string) => {
    setInstagramPosts((prev) => {
      const updated = prev.filter((p) => p.id !== id);
      try {
        localStorage.setItem('tws_instagram_posts', JSON.stringify(updated));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('instagram_posts', updated).catch(() => {});
      }
      return updated;
    });
  };

  const reorderInstagramPosts = (id: string, direction: 'up' | 'down') => {
    setInstagramPosts((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      if (idx === -1) return prev;
      if (direction === 'up' && idx === 0) return prev;
      if (direction === 'down' && idx === prev.length - 1) return prev;

      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      const copy = [...prev];
      const temp = copy[idx];
      copy[idx] = copy[targetIdx];
      copy[targetIdx] = temp;
      try {
        localStorage.setItem('tws_instagram_posts', JSON.stringify(copy));
      } catch {}
      if (isSupabaseConfigured()) {
        saveStoreSettingToSupabase('instagram_posts', copy).catch(() => {});
      }
      return copy;
    });
  };

  const resetInstagramPosts = () => {
    setInstagramPosts(INITIAL_INSTAGRAM_POSTS);
    try {
      localStorage.setItem('tws_instagram_posts', JSON.stringify(INITIAL_INSTAGRAM_POSTS));
    } catch {}
    if (isSupabaseConfigured()) {
      saveStoreSettingToSupabase('instagram_posts', INITIAL_INSTAGRAM_POSTS).catch(() => {});
    }
  };

  // Orders (Starts completely empty for live production use)
  const [orders, setOrders] = useState<Order[]>(() => {
    const saved = localStorage.getItem('tws_orders');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.filter((o: Order) => o && o.id && o.orderNumber && !['order-1001', 'order-1002'].includes(o.id));
        }
      } catch {
        return [];
      }
    }
    return [];
  });

  // Active User & Auth State
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    const saved = localStorage.getItem('tws_active_user');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return null;
      }
    }
    return null;
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'customer' | 'admin'>('customer');
  const [authModalMessage, setAuthModalMessage] = useState('');
  /** Prevents guest→account cart merge from running twice for the same user session */
  const cartMergedForUserRef = useRef<string | null>(null);

  // Cart
  const [cart, setCart] = useState<CartItem[]>(() => {
    const savedUserStr = localStorage.getItem('tws_active_user');
    if (savedUserStr) {
      try {
        const u = JSON.parse(savedUserStr);
        const userCart = localStorage.getItem(`tws_cart_${u.id}`);
        if (userCart) return JSON.parse(userCart);
      } catch {
        // fallback
      }
    }
    const saved = localStorage.getItem('tws_cart');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });

  // Wishlist (Starts completely empty until user adds items)
  const [wishlist, setWishlist] = useState<string[]>(() => {
    const saved = localStorage.getItem('tws_wishlist');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });

  // Modals
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [isSizeChartOpen, setIsSizeChartOpen] = useState(false);
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState(false);
  const [lastPlacedOrder, setLastPlacedOrder] = useState<Order | null>(null);

  // Admin JWT Auth Token
  const [adminToken, setAdminToken] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return sessionStorage.getItem('tws_admin_token');
    }
    return null;
  });

  const fetchAdminOrders = useCallback(async () => {
    const token = adminToken || (typeof window !== 'undefined' ? sessionStorage.getItem('tws_admin_token') : null);
    if (!token) return;

    const backendUrl = getBackendUrl();
    try {
      const res = await fetch(`${backendUrl}/api/admin/orders`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const mapped: Order[] = data.map((row: any) => ({
            id: row.id,
            orderNumber: row.order_number || row.orderNumber || row.id,
            createdAt: row.created_at || row.createdAt || new Date().toISOString(),
            customerName: row.customer_name || row.customerName || 'Customer',
            phone: row.customer_phone || row.phone || '',
            email: row.customer_email || row.email || undefined,
            address: row.shipping_address?.address || row.address || '',
            pincode: row.shipping_address?.pincode || row.pincode || '',
            city: row.shipping_address?.city || row.city || '',
            state: row.shipping_address?.state || row.state || '',
            notes: row.notes || row.shipping_address?.notes || undefined,
            items: Array.isArray(row.items) ? row.items : [],
            subtotal: Number(row.total_amount ?? row.subtotal ?? row.total ?? 0),
            shippingFee: 0,
            total: Number(row.total_amount ?? row.total ?? row.subtotal ?? 0),
            status: (row.status as OrderStatus) || 'Pending WhatsApp',
            courierName: row.courier_name || row.courierName || undefined,
            trackingNumber: row.tracking_number || row.trackingNumber || undefined,
            trackingLink: resolveTrackingUrl(
              row.courier_name || row.courierName,
              row.tracking_number || row.trackingNumber,
              row.tracking_link || row.trackingLink
            ) || undefined,
            userId: row.user_id || row.userId || undefined,
          }));
          setOrders(mapped);
          try {
            localStorage.setItem('tws_orders', JSON.stringify(mapped));
          } catch {}
        }
      }
    } catch (err) {
      console.warn('[Admin Orders Sync Notice]', err);
    }
  }, [adminToken]);

  // Customer Orders Fetch & Tracking Sync
  const fetchUserOrders = useCallback(async () => {
    const backendUrl = getBackendUrl();

    // 1. Refresh tracking for any orders currently stored in client memory/localStorage
    setOrders((currentOrders) => {
      if (Array.isArray(currentOrders) && currentOrders.length > 0) {
        currentOrders.forEach((o) => {
          const target = (o.orderNumber || o.id || '').replace(/^#/, '').trim();
          if (!target) return;
          fetch(`${backendUrl}/api/orders/lookup/${encodeURIComponent(target)}`)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
              if (data?.success && data.order) {
                const row = data.order;
                setOrders((latest) => {
                  const updated = latest.map((item) => {
                    if (item.id === o.id || item.orderNumber === o.orderNumber) {
                      const resolvedLink =
                        resolveTrackingUrl(row.courier_name, row.tracking_number, row.tracking_link) ||
                        row.tracking_link ||
                        item.trackingLink;
                      return {
                        ...item,
                        status: (row.status as OrderStatus) || item.status,
                        courierName: row.courier_name || item.courierName,
                        trackingNumber: row.tracking_number || item.trackingNumber,
                        trackingLink: resolvedLink || item.trackingLink,
                      };
                    }
                    return item;
                  });
                  try {
                    localStorage.setItem('tws_orders', JSON.stringify(updated));
                  } catch {}
                  return updated;
                });
              }
            })
            .catch(() => {});
        });
      }
      return currentOrders;
    });

    // 2. If user is logged in, query Supabase / Account endpoint
    if (!currentUser || !currentUser.id || !isSupabaseConfigured() || !supabase) return;
    try {
      const isIdUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentUser.id);
      const filters: string[] = [];
      if (isIdUuid) filters.push(`user_id.eq.${currentUser.id}`);
      if (currentUser.email) {
        filters.push(`customer_email.ilike.${currentUser.email.trim()}`);
      }
      if (filters.length === 0) return;

      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .or(filters.join(','))
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        const mapped: Order[] = data.map((row: any) => ({
          id: row.id || row.order_number,
          orderNumber: row.order_number || row.id,
          date: row.created_at || new Date().toISOString(),
          createdAt: row.created_at || new Date().toISOString(),
          customerName: row.customer_name || 'Customer',
          phone: row.customer_phone || '',
          email: row.customer_email || undefined,
          address: row.shipping_address?.address || row.address || '',
          pincode: row.shipping_address?.pincode || row.pincode || '',
          city: row.shipping_address?.city || row.city || '',
          state: row.shipping_address?.state || row.state || '',
          notes: row.notes || row.shipping_address?.notes || undefined,
          items: Array.isArray(row.items) ? row.items : [],
          subtotal: Number(row.total_amount ?? row.subtotal ?? row.total ?? 0),
          shippingFee: 0,
          total: Number(row.total_amount ?? row.total ?? row.subtotal ?? 0),
          status: (row.status as OrderStatus) || 'Pending WhatsApp',
          courierName: row.courier_name || undefined,
          trackingNumber: row.tracking_number || undefined,
          trackingLink: resolveTrackingUrl(
            row.courier_name,
            row.tracking_number,
            row.tracking_link
          ) || undefined,
          userId: row.user_id || undefined,
        }));

        setOrders((prev) => {
          const remoteIds = new Set(mapped.map((o) => o.id));
          const remoteNumbers = new Set(mapped.map((o) => o.orderNumber));
          const uniqueLocal = prev.filter((o) => !remoteIds.has(o.id) && !remoteNumbers.has(o.orderNumber));
          const merged = [...mapped, ...uniqueLocal];
          try {
            localStorage.setItem('tws_orders', JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }
    } catch (err) {
      console.warn('[Customer Orders Sync Notice]', err);
    }
  }, [currentUser]);

  // Sync customer orders on mount & when user state updates
  useEffect(() => {
    fetchUserOrders();
  }, [currentUser?.id, currentUser?.isAdmin, fetchUserOrders]);

  // 25-Second Polling for Admin Orders when logged in
  useEffect(() => {
    if (!adminToken) return;
    fetchAdminOrders();
    const interval = setInterval(fetchAdminOrders, 25000);
    return () => clearInterval(interval);
  }, [adminToken, fetchAdminOrders]);

  // Initial Fetch from Supabase (Catalog & Categories)
  useEffect(() => {
    if (!isSupabaseConfigured()) return;

    fetchProductsFromSupabase().then((remoteProducts) => {
      if (remoteProducts !== null) {
        const deletedIds = new Set<string>(JSON.parse(localStorage.getItem('tws_deleted_product_ids') || '[]'));
        setProducts(remoteProducts.filter((p) => p && !deletedIds.has(p.id)));
      }
    });

    fetchCategoriesFromSupabase().then((remoteCategories) => {
      if (remoteCategories !== null) {
        const deletedIds = new Set<string>(JSON.parse(localStorage.getItem('tws_deleted_category_ids') || '[]'));
        setCategories(remoteCategories.filter((c) => c && !deletedIds.has(c.id)));
      }
    });

    // Initial load of admin orders if token is already present
    if (adminToken || (typeof window !== 'undefined' && sessionStorage.getItem('tws_admin_token'))) {
      fetchAdminOrders();
    }

    try {
      localStorage.removeItem('tws_hero_slides');
    } catch {}

    fetchStoreSettingsFromSupabase().then((settings) => {
      if (settings && typeof settings === 'object') {
        if (settings.hero_slides && Array.isArray(settings.hero_slides)) {
          const filtered = (settings.hero_slides as HeroSlide[]).filter(
            (s) => !deletedSlideIds.current.has(s.id)
          );
          setHeroSlides(filtered);
        }
        if (settings.instagram_posts && Array.isArray(settings.instagram_posts) && settings.instagram_posts.length > 0) {
          setInstagramPosts(settings.instagram_posts);
        }
        if (settings.testimonials && Array.isArray(settings.testimonials) && settings.testimonials.length > 0) {
          setTestimonials(settings.testimonials);
        }
        if (settings.home_sections && Array.isArray(settings.home_sections) && settings.home_sections.length > 0) {
          const secs = settings.home_sections as HomeSectionConfig[];
          const hasTestimonials = secs.some((s) => s.type === 'testimonials' || s.id === 'sec-testimonials');
          if (!hasTestimonials) {
            const testimonialsSec: HomeSectionConfig = {
              id: 'sec-testimonials',
              title: 'Customer Stories & Reviews',
              type: 'testimonials',
              tagline: 'Voices of Kurukshetra',
              subtitle: 'Honest reflections and style stories from over 10,000 discerning patrons across Haryana and worldwide.',
              enabled: true,
              order: 6,
              images: [],
            };
            setHomeSections([...secs, testimonialsSec].sort((a, b) => a.order - b.order));
          } else {
            setHomeSections(secs);
          }
        }
        if (settings.budget_tiles && Array.isArray(settings.budget_tiles) && settings.budget_tiles.length > 0) {
          setBudgetTiles(settings.budget_tiles);
        }
        if (settings.trust_features && Array.isArray(settings.trust_features) && settings.trust_features.length > 0) {
          setTrustFeatures(settings.trust_features);
        }
        if (settings.announcement_text !== undefined && typeof settings.announcement_text === 'string') {
          setAnnouncementText(sanitizeAnnouncement(settings.announcement_text));
        }
        if (settings.instagram_handle && typeof settings.instagram_handle === 'string') {
          setInstagramHandle(settings.instagram_handle);
        }
        if (settings.collection_filters && typeof settings.collection_filters === 'object') {
          setCollectionFilters(settings.collection_filters);
        }
      }
      isInitialSettingsSyncDone.current = true;
    }).catch(() => {
      isInitialSettingsSyncDone.current = true;
    });

    if (supabase) {
      const settingsChannel = supabase
        .channel('public-settings-changes')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'store_settings' },
          (payload: any) => {
            const key = payload.new?.key;
            const val = payload.new?.value;
            if (!key || val === undefined) return;

            if (key === 'instagram_posts' && Array.isArray(val)) {
              setInstagramPosts((prev) => JSON.stringify(prev) === JSON.stringify(val) ? prev : val);
            } else if (key === 'hero_slides' && Array.isArray(val)) {
              const filtered = (val as HeroSlide[]).filter(
                (s) => !deletedSlideIds.current.has(s.id)
              );
              setHeroSlides((prev) => JSON.stringify(prev) === JSON.stringify(filtered) ? prev : filtered);
            } else if (key === 'testimonials' && Array.isArray(val)) {
              setTestimonials((prev) => JSON.stringify(prev) === JSON.stringify(val) ? prev : val);
            } else if (key === 'home_sections' && Array.isArray(val)) {
              setHomeSections((prev) => JSON.stringify(prev) === JSON.stringify(val) ? prev : val);
            } else if (key === 'budget_tiles' && Array.isArray(val)) {
              setBudgetTiles((prev) => JSON.stringify(prev) === JSON.stringify(val) ? prev : val);
            } else if (key === 'trust_features' && Array.isArray(val)) {
              setTrustFeatures((prev) => JSON.stringify(prev) === JSON.stringify(val) ? prev : val);
            } else if (key === 'announcement_text' && typeof val === 'string') {
              const cleaned = sanitizeAnnouncement(val);
              setAnnouncementText((prev) => (prev === cleaned ? prev : cleaned));
            } else if (key === 'instagram_handle' && typeof val === 'string') {
              setInstagramHandle((prev) => prev === val ? prev : val);
            } else if (key === 'collection_filters' && typeof val === 'object') {
              setCollectionFilters((prev) => JSON.stringify(prev) === JSON.stringify(val) ? prev : val);
            }
          }
        )
        .subscribe();

      return () => {
        supabase.removeChannel(settingsChannel);
      };
    }
  }, [adminToken, fetchAdminOrders]);

  // Sync state to localStorage & Supabase
  useEffect(() => {
    localStorage.setItem('tws_products_v4', JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem('tws_categories_v4', JSON.stringify(categories));
  }, [categories]);

  useEffect(() => {
    localStorage.setItem('tws_orders', JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    localStorage.setItem('tws_cart', JSON.stringify(cart));
    if (currentUser) {
      localStorage.setItem(`tws_cart_${currentUser.id}`, JSON.stringify(cart));
      syncCartToSupabase(currentUser.id, cart).catch(() => {});
    }
  }, [cart, currentUser]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('tws_active_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('tws_active_user');
    }
  }, [currentUser]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_budget_tiles', JSON.stringify(budgetTiles));
    } catch {}
  }, [budgetTiles]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_home_sections', JSON.stringify(homeSections));
    } catch {}
  }, [homeSections]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_trust_features', JSON.stringify(trustFeatures));
    } catch {}
  }, [trustFeatures]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_customer_reviews', JSON.stringify(testimonials));
    } catch {}
  }, [testimonials]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_instagram_posts', JSON.stringify(instagramPosts));
    } catch {}
  }, [instagramPosts]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_instagram_handle', instagramHandle);
    } catch {}
  }, [instagramHandle]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_announcement', announcementText);
    } catch {}
  }, [announcementText]);

  useEffect(() => {
    try {
      localStorage.setItem('tws_collection_filters', JSON.stringify(collectionFilters));
    } catch {}
  }, [collectionFilters]);

  // Restore admin user object when JWT exists but currentUser isn't admin
  // (e.g. refresh, or customer session had overwritten the UI state)
  useEffect(() => {
    if (!adminToken) return;
    setCurrentUser((prev) => {
      if (prev?.isAdmin) return prev;
      return {
        id: 'admin_tws_1',
        name: 'Admin',
        email: 'admin@thewesternstore.com',
        authProvider: 'admin',
        isAdmin: true,
      };
    });
  }, [adminToken]);

  // ── Single Supabase auth listener (hydrate only — cart merge is loginWithGoogle) ──
  useEffect(() => {
    if (!isSupabaseConfigured() || !supabase) return;

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') && session?.user) {
        const user = session.user;
        const meta = user.user_metadata || {};
        const isOAuthProvider = user.app_metadata?.provider && user.app_metadata.provider !== 'email';

        setCurrentUser((prev) => {
          // Never let a customer Supabase session overwrite an active admin session
          if (prev?.isAdmin) return prev;
          if (typeof window !== 'undefined' && sessionStorage.getItem('tws_admin_token')) return prev;

          if (prev?.id === user.id) return prev;
          // Email/password flows set the user themselves — don't clobber
          if (!isOAuthProvider && prev !== null) return prev;

          return {
            id: user.id,
            name: meta.full_name || meta.name || user.email?.split('@')[0] || 'Customer',
            email: user.email || '',
            avatar:
              meta.avatar_url ||
              meta.picture ||
              `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(meta.full_name || 'Customer')}`,
            authProvider: (user.app_metadata?.provider as UserAccount['authProvider']) || 'google',
            isAdmin: false,
          };
        });
      } else if (event === 'SIGNED_OUT') {
        cartMergedForUserRef.current = null;
        setCurrentUser((prev) => {
          if (prev && !prev.isAdmin) return null;
          return prev;
        });
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  // Auth Methods
  const openAuthModal = (mode: 'customer' | 'admin' = 'customer', message = '') => {
    if (mode === 'admin' && currentUser?.isAdmin) {
      routerNavigate('/admin');
      setAdminActiveTab('dashboard');
      setIsAuthModalOpen(false);
      return;
    }
    setAuthModalMode(mode);
    setAuthModalMessage(message);
    setIsAuthModalOpen(true);
  };

  /**
   * Finalize Google (or other OAuth) login: set the customer and merge any
   * guest cart with the account cart (local + Supabase). Safe to call twice —
   * merge runs at most once per user id until logout.
   */
  const loginWithGoogle = useCallback((userInfo?: Partial<UserAccount>) => {
    if (!userInfo?.email) return;

    // Customer login replaces any admin session (mutually exclusive)
    setAdminToken(null);
    sessionStorage.removeItem('tws_admin_token');
    sessionStorage.removeItem('tws_admin_secret');

    const newUser: UserAccount = {
      id: userInfo.id || `usr_${Date.now()}`,
      name: userInfo.name || userInfo.email.split('@')[0],
      email: userInfo.email,
      avatar:
        userInfo.avatar ||
        `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(userInfo.name || 'Customer')}`,
      authProvider: 'google',
      isAdmin: false,
    };

    setCurrentUser(newUser);
    setIsAuthModalOpen(false);

    // Already merged for this user in this browser session — keep cart as-is
    if (cartMergedForUserRef.current === newUser.id) return;
    cartMergedForUserRef.current = newUser.id;

    setCart((currentGuestCart) => {
      const guestSnapshot = [...currentGuestCart];

      let localAccountCart: CartItem[] = [];
      const savedAccountCart = localStorage.getItem(`tws_cart_${newUser.id}`);
      if (savedAccountCart) {
        try {
          const parsed = JSON.parse(savedAccountCart);
          if (Array.isArray(parsed)) localAccountCart = parsed;
        } catch {
          /* ignore corrupt storage */
        }
      }

      // Immediate merge so redirect sees guest + local account cart
      const quickMerged = mergeCartItems(guestSnapshot, localAccountCart);
      localStorage.setItem(`tws_cart_${newUser.id}`, JSON.stringify(quickMerged));
      localStorage.setItem('tws_cart', JSON.stringify(quickMerged));

      // If Supabase has an account cart, re-merge guest + remote (not remote onto
      // quickMerged) so local+remote copies of the same lines are not double-counted.
      fetchCartFromSupabase(newUser.id)
        .then((remote) => {
          if (!remote || remote.length === 0) return;
          const withRemote = mergeCartItems(guestSnapshot, remote);
          setCart(withRemote);
          localStorage.setItem(`tws_cart_${newUser.id}`, JSON.stringify(withRemote));
          localStorage.setItem('tws_cart', JSON.stringify(withRemote));
        })
        .catch(() => {});

      return quickMerged;
    });
  }, []);

  const loginAsAdmin = async (email: string, pass: string): Promise<boolean> => {
    const backendUrl = getBackendUrl();
    try {
      const res = await fetch(`${backendUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password: pass }),
      });

      let data: any = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (!res.ok) {
        const msg = data?.error || `Admin login failed (${res.status}).`;
        throw new Error(msg);
      }

      // Prefer JWT token (current backend). Fall back to legacy adminSecret if Render
      // has not redeployed yet — store it as the session token so the panel can open.
      const sessionToken: string | undefined = data?.token || data?.adminSecret;
      if (data?.success && data?.user && sessionToken) {
        // Drop any customer Supabase session so it cannot overwrite admin state
        if (isSupabaseConfigured() && supabase) {
          await supabase.auth.signOut().catch(() => {});
        }

        const adminUser: UserAccount = {
          id: data.user.id || 'admin_tws_1',
          name: data.user.name || 'Admin',
          email: data.user.email || email.trim(),
          authProvider: 'admin',
          isAdmin: true,
        };

        setAdminToken(sessionToken);
        sessionStorage.setItem('tws_admin_token', sessionToken);
        if (data.adminSecret) {
          sessionStorage.setItem('tws_admin_secret', data.adminSecret);
        } else {
          sessionStorage.removeItem('tws_admin_secret');
        }
        setCurrentUser(adminUser);
        setIsAuthModalOpen(false);
        setAdminActiveTab('dashboard');
        routerNavigate('/admin');
        return true;
      }

      throw new Error(
        'Login succeeded but the server did not return an auth token. Redeploy the backend with the latest code and ensure JWT_SECRET is set on Render.'
      );
    } catch (err) {
      console.warn('[Admin Auth] Backend server request failed:', err);
      throw err;
    }
  };

  const logout = () => {
    if (currentUser) {
      localStorage.setItem(`tws_cart_${currentUser.id}`, JSON.stringify(cart));
    }
    if (isSupabaseConfigured() && supabase) {
      supabase.auth.signOut().catch(() => {});
    }
    cartMergedForUserRef.current = null;
    setAdminToken(null);
    sessionStorage.removeItem('tws_admin_token');
    sessionStorage.removeItem('tws_admin_secret');
    setCurrentUser(null);
    setCart([]);
  };

  useEffect(() => {
    localStorage.setItem('tws_wishlist', JSON.stringify(wishlist));
    if (currentUser) {
      syncWishlistToSupabase(currentUser.id, wishlist).catch(() => {});
    }
  }, [wishlist, currentUser]);

  useEffect(() => {
    localStorage.setItem('tws_categories_v4', JSON.stringify(categories));
  }, [categories]);

  // Cart Helpers
  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);
  const cartSubtotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const addToCart = (product: Product, size: string, color: string, quantity = 1) => {
    setCart((prev) => {
      const itemKey = `${product.id}-${size}-${color}`;
      const existing = prev.find((item) => item.id === itemKey);
      if (existing) {
        return prev.map((item) =>
          item.id === itemKey ? { ...item, quantity: item.quantity + quantity } : item
        );
      }
      return [
        ...prev,
        {
          id: itemKey,
          productId: product.id,
          product,
          size,
          color,
          quantity,
          price: product.price,
        },
      ];
    });
    setIsCartDrawerOpen(true);
  };

  const removeFromCart = (cartItemId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== cartItemId));
  };

  const updateQuantity = (cartItemId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.id === cartItemId) {
            const newQty = item.quantity + delta;
            return newQty > 0 ? { ...item, quantity: newQty } : null;
          }
          return item;
        })
        .filter(Boolean) as CartItem[]
    );
  };

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  // Wishlist Helpers
  const toggleWishlist = (productId: string) => {
    setWishlist((prev) =>
      prev.includes(productId) ? prev.filter((id) => id !== productId) : [...prev, productId]
    );
  };

  const isInWishlist = (productId: string) => wishlist.includes(productId);

  // Navigation helpers — now use React Router
  const navigateToCategory = useCallback((category: ProductCategory) => {
    setSelectedCategory(category);
    setSelectedBudgetTier('all');
    routerNavigate(`/category/${encodeURIComponent(category)}`);
  }, [routerNavigate]);

  const navigateToBudget = useCallback((tier: BudgetTier) => {
    setSelectedBudgetTier(tier);
    setSelectedCategory('All');
    routerNavigate(`/shop?budget=${encodeURIComponent(tier)}`);
  }, [routerNavigate]);

  const navigateToProduct = useCallback((productId: string) => {
    setSelectedProductId(productId);
    const prod = products.find((p) => p.id === productId || p.slug === productId);
    const target = prod?.slug || productId;
    routerNavigate(`/product/${encodeURIComponent(target)}`);
  }, [products, routerNavigate]);

  // Orders & Admin Stock Management
  const isConfirmedState = (s: OrderStatus) => ['Confirmed', 'Shipped', 'Paid', 'Delivered'].includes(s);
  const isPendingState = (s: OrderStatus) => ['Pending WhatsApp', 'Contacted'].includes(s);

  const updateOrderStatus = (orderId: string, status: OrderStatus) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (targetOrder) {
      const oldStatus = targetOrder.status;

      // Deduct stock if Admin confirms/ships an order from pending state
      if (isPendingState(oldStatus) && isConfirmedState(status)) {
        setProducts((prevProducts) =>
          prevProducts.map((p) => {
            const item = targetOrder.items.find((i) => i.productId === p.id);
            if (!item) return p;
            const currentCount = p.inStockCount !== undefined ? p.inStockCount : 15;
            const newCount = Math.max(0, currentCount - item.quantity);
            return { ...p, inStockCount: newCount, isSoldOut: newCount === 0 };
          })
        );
      }
      // Restore stock if Admin cancels a confirmed order
      else if (isConfirmedState(oldStatus) && status === 'Cancelled') {
        setProducts((prevProducts) =>
          prevProducts.map((p) => {
            const item = targetOrder.items.find((i) => i.productId === p.id);
            if (!item) return p;
            const currentCount = p.inStockCount !== undefined ? p.inStockCount : 0;
            const newCount = currentCount + item.quantity;
            return { ...p, inStockCount: newCount, isSoldOut: false };
          })
        );
      }
    }

    setOrders((prev) => {
      const updatedList = prev.map((order) => {
        if (order.id !== orderId) return order;
        return { ...order, status };
      });
      try {
        localStorage.setItem('tws_orders', JSON.stringify(updatedList));
      } catch {}
      return updatedList;
    });

    const token = adminToken || (typeof window !== 'undefined' ? sessionStorage.getItem('tws_admin_token') : null);
    const backendUrl = getBackendUrl();
    if (token) {
      fetch(`${backendUrl}/api/admin/orders/${orderId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      }).catch(() => {});
    }
  };

  const addOrder = useCallback((newOrder: Order) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === newOrder.id || o.orderNumber === newOrder.orderNumber);
      const updated = exists
        ? prev.map((o) => (o.id === newOrder.id || o.orderNumber === newOrder.orderNumber ? { ...o, ...newOrder } : o))
        : [newOrder, ...prev];
      try {
        localStorage.setItem('tws_orders', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  const updateOrderTracking = (
    orderId: string,
    tracking: OrderTrackingUpdate
  ) => {
    const resolvedLink = resolveTrackingUrl(
      tracking.courierName,
      tracking.trackingNumber,
      tracking.trackingLink
    ) || tracking.trackingLink || '';

    const fullTracking = {
      ...tracking,
      trackingLink: resolvedLink,
    };

    const cleanOrderId = (orderId || '').replace(/^#/, '').trim();

    setOrders((prev) => {
      const updatedList = prev.map((order) => {
        const matches =
          order.id === orderId ||
          order.orderNumber === orderId ||
          (order.orderNumber && order.orderNumber.replace(/^#/, '') === cleanOrderId) ||
          (order.id && order.id.replace(/^#/, '') === cleanOrderId);
        if (!matches) return order;
        const updated: Order = {
          ...order,
          ...fullTracking,
          ...(fullTracking.status ? { status: fullTracking.status } : {}),
        };
        return updated;
      });
      try {
        localStorage.setItem('tws_orders', JSON.stringify(updatedList));
      } catch {}
      return updatedList;
    });

    const token = adminToken || (typeof window !== 'undefined' ? sessionStorage.getItem('tws_admin_token') : null);
    const backendUrl = getBackendUrl();
    if (token) {
      fetch(`${backendUrl}/api/admin/orders/${encodeURIComponent(cleanOrderId)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          courier_name: fullTracking.courierName,
          tracking_number: fullTracking.trackingNumber,
          tracking_link: fullTracking.trackingLink,
          status: fullTracking.status,
          notes: fullTracking.trackingNotes,
        }),
      }).catch((err) => console.error('[Update Tracking API Error]', err));
    }
  };

  const deleteOrder = (id: string) => {
    setOrders((prev) => {
      const updated = prev.filter((o) => o.id !== id);
      try {
        localStorage.setItem('tws_orders', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    const token = adminToken || (typeof window !== 'undefined' ? sessionStorage.getItem('tws_admin_token') : null);
    const backendUrl = getBackendUrl();
    if (token) {
      fetch(`${backendUrl}/api/admin/orders/${id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      }).catch(() => {});
    }
  };

  const submitWhatsAppOrder = async (formData: CheckoutFormData) => {
    const backendUrl = getBackendUrl();
    let orderNumber = generateOrderNumber();
    let finalTotal = cartSubtotal;

    const validatedItems: OrderItemSummary[] = cart.map((item) => ({
      productId: item.productId,
      title: item.product.title,
      image: item.product.images?.[0] || '',
      size: item.size || item.product?.sizes?.[0] || 'Free Size',
      color: item.color && item.color !== 'Standard' ? item.color : '',
      quantity: item.quantity,
      price: item.price,
    }));

    const newOrder: Order = {
      id: generateOrderId(),
      orderNumber,
      userId: currentUser?.id,
      userEmail: currentUser?.email || formData.email,
      customerName: formData.name,
      phone: formData.phone,
      email: formData.email,
      address: formData.address,
      pincode: formData.pincode,
      city: formData.city,
      state: formData.state,
      notes: formData.notes,
      items: validatedItems,
      subtotal: cartSubtotal,
      shippingFee: 0,
      total: finalTotal,
      status: 'Pending WhatsApp' as OrderStatus,
      createdAt: new Date().toISOString(),
    };

    // 1. Immediately store order in local store state & localStorage
    setOrders((prev) => {
      const updated = [newOrder, ...prev.filter((o) => o.id !== newOrder.id)];
      try {
        localStorage.setItem('tws_orders', JSON.stringify(updated));
      } catch {}
      return updated;
    });
    setLastPlacedOrder(newOrder);

    // 2. Send to backend API
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const response = await fetch(`${backendUrl}/api/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          orderId: newOrder.id,
          orderNumber: newOrder.orderNumber,
          userId: currentUser?.id,
          formData,
          items: validatedItems,
        }),
      });
      clearTimeout(timeoutId);

      if (response.ok) {
        const resData = await response.json();
        if (resData.orderNumber) orderNumber = resData.orderNumber;
        if (resData.total !== undefined && resData.total > 0) finalTotal = resData.total;
      }
    } catch (err) {
      console.warn('[Backend Order Notice] Running in direct frontend mode:', err);
    }

    // 3. Clear cart
    clearCart();

    // 4. Build formatted message for WhatsApp
    let message = `*NEW ORDER - THE WESTERN STORE, KURUKSHETRA*\n\n`;
    message += `*Order ID:* ${orderNumber}\n`;
    message += `*Date:* ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}\n\n`;
    message += `👤 *Customer Details:*\n`;
    message += `• Name: ${formData.name}\n`;
    message += `• Phone: ${formData.phone}\n`;
    message += `• Address: ${formData.address}, ${formData.city}, ${formData.state} - ${formData.pincode}\n`;
    if (formData.notes) {
      message += `• Note: ${formData.notes}\n`;
    }
    message += `\n👗 *Items Ordered:*\n`;
    validatedItems.forEach((item, index) => {
      message += `${index + 1}. *${item.title}*\n`;
      message += `   Size: ${item.size}${item.color ? ` | Color: ${item.color}` : ''}\n`;
      message += `   Qty: ${item.quantity} × ₹${item.price.toLocaleString('en-IN')} = ₹${(item.quantity * item.price).toLocaleString('en-IN')}\n`;
    });
    message += `\n─────────────────────\n`;
    message += `*Total Amount:* ₹${finalTotal.toLocaleString('en-IN')}\n`;
    message += `*Shipping:* Free / Pan-India Delivery\n`;
    message += `*Status:* Pending WhatsApp Confirmation\n`;
    message += `─────────────────────\n\n`;
    message += `Hi The Western Store team! I have submitted this order on your website. Kindly confirm availability and share payment/QR details for dispatch from your Kurukshetra store. Thank you!`;

    const encodedMessage = encodeURIComponent(message);
    const waUrl = `https://wa.me/${STORE_INFO.whatsappNumber}?text=${encodedMessage}`;

    return { order: newOrder, orderNumber, waUrl };
  };

  // Admin Catalog & Supabase DB Sync
  const addProduct = (productData: Omit<Product, 'id'>) => {
    const newProduct: Product = {
      ...productData,
      id: `prod-${Date.now()}`,
    };
    try {
      const deleted: string[] = JSON.parse(localStorage.getItem('tws_deleted_product_ids') || '[]');
      if (deleted.includes(newProduct.id)) {
        localStorage.setItem('tws_deleted_product_ids', JSON.stringify(deleted.filter((id) => id !== newProduct.id)));
      }
    } catch {}

    setProducts((prev) => [newProduct, ...prev]);
    upsertProductToSupabase(newProduct).catch((err) => console.warn('[Supabase] Product sync notice:', err));
  };

  const updateProduct = (id: string, updates: Partial<Product>) => {
    let updatedProduct: Product | undefined;
    setProducts((prev) => {
      const updatedProducts = prev.map((prod) => {
        if (prod.id === id) {
          updatedProduct = { ...prod, ...updates };
          return updatedProduct;
        }
        return prod;
      });
      localStorage.setItem('tws_products_v4', JSON.stringify(updatedProducts));
      return updatedProducts;
    });
    if (updatedProduct) {
      upsertProductToSupabase(updatedProduct).catch((err) => console.warn('[Supabase] Product sync notice:', err));
    }
  };

  const deleteProduct = (id: string) => {
    try {
      const deleted: string[] = JSON.parse(localStorage.getItem('tws_deleted_product_ids') || '[]');
      if (!deleted.includes(id)) {
        deleted.push(id);
        localStorage.setItem('tws_deleted_product_ids', JSON.stringify(deleted));
      }
    } catch {}

    setProducts((prev) => {
      const updatedProducts = prev.filter((prod) => prod.id !== id);
      localStorage.setItem('tws_products_v4', JSON.stringify(updatedProducts));
      return updatedProducts;
    });
    deleteProductFromSupabase(id).catch((err) => console.warn('[Supabase] Delete product notice:', err));
  };

  const toggleStockStatus = (productId: string) => {
    let updatedProduct: Product | undefined;
    setProducts((prev) => {
      const updatedProducts = prev.map((prod) => {
        if (prod.id === productId) {
          updatedProduct = {
            ...prod,
            isSoldOut: !prod.isSoldOut,
            inStockCount: !prod.isSoldOut ? 0 : 15,
          };
          return updatedProduct;
        }
        return prod;
      });
      localStorage.setItem('tws_products_v4', JSON.stringify(updatedProducts));
      return updatedProducts;
    });
    if (updatedProduct) {
      upsertProductToSupabase(updatedProduct).catch((err) => console.warn('[Supabase] Stock status sync notice:', err));
    }
  };

  // Category Management & Supabase DB Sync
  const addCategory = (categoryData: Omit<Category, 'id'>) => {
    const slug =
      categoryData.slug ||
      categoryData.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '');
    const newCategory: Category = {
      ...categoryData,
      id: `cat-${Date.now()}`,
      slug,
      itemCount: categoryData.itemCount || 0,
    };
    try {
      const deleted: string[] = JSON.parse(localStorage.getItem('tws_deleted_category_ids') || '[]');
      if (deleted.includes(newCategory.id)) {
        localStorage.setItem('tws_deleted_category_ids', JSON.stringify(deleted.filter((id) => id !== newCategory.id)));
      }
    } catch {}

    setCategories((prev) => [...prev, newCategory]);
    upsertCategoryToSupabase(newCategory).catch((err) => console.warn('[Supabase] Category add notice:', err));
  };

  const updateCategory = (id: string, updates: Partial<Category>) => {
    const existingCat = categories.find((c) => c.id === id);
    if (!existingCat) return;

    const oldName = existingCat.name;
    const newName = updates.name ? updates.name.trim() : oldName;

    setCategories((prev) =>
      prev.map((cat) => {
        if (cat.id === id) {
          const updated = { ...cat, ...updates };
          if (updates.name && !updates.slug) {
            updated.slug = updates.name
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/(^-|-$)+/g, '');
          }
          upsertCategoryToSupabase(updated).catch((err) => console.warn('[Supabase] Category update notice:', err));
          return updated;
        }
        return cat;
      })
    );
    // If category name was changed, sync products associated with old category name
    if (updates.name && updates.name !== oldName) {
      setProducts((prev) =>
        prev.map((prod) =>
          prod.category === oldName ? { ...prod, category: newName } : prod
        )
      );
      if (selectedCategory === oldName) {
        setSelectedCategory(newName);
      }
    }
  };

  const deleteCategory = (id: string) => {
    try {
      const deleted: string[] = JSON.parse(localStorage.getItem('tws_deleted_category_ids') || '[]');
      if (!deleted.includes(id)) {
        deleted.push(id);
        localStorage.setItem('tws_deleted_category_ids', JSON.stringify(deleted));
      }
    } catch {}

    const target = categories.find((c) => c.id === id);
    if (target && selectedCategory === target.name) {
      setSelectedCategory('All');
    }
    setCategories((prev) => {
      const updated = prev.filter((cat) => cat.id !== id);
      localStorage.setItem('tws_categories_v4', JSON.stringify(updated));
      return updated;
    });
    deleteCategoryFromSupabase(id).catch((err) => console.warn('[Supabase] Delete category notice:', err));
  };

  const reorderCategories = (newCategories: Category[]) => {
    setCategories(newCategories);
  };

  return (
    <StoreContext.Provider
      value={{
        view: 'home',
        currentView: 'home',
        setView,
        setRouterNavigate,
        selectedCategory,
        setSelectedCategory,
        selectedBudgetTier,
        setSelectedBudgetTier,
        selectedProductId,
        setSelectedProductId,
        adminActiveTab,
        setAdminActiveTab,
        products,
        categories,
        heroSlides,
        updateHeroSlide,
        addHeroSlide,
        deleteHeroSlide,
        reorderHeroSlides,
        resetHeroSlides,
        announcementText,
        setAnnouncementText,
        budgetTiles,
        updateBudgetTile,
        resetBudgetTiles,
        trustFeatures,
        updateTrustFeature,
        resetTrustFeatures,
        testimonials,
        updateTestimonial,
        addTestimonial,
        deleteTestimonial,
        resetTestimonials,
        instagramPosts,
        updateInstagramPost,
        addInstagramPost,
        deleteInstagramPost,
        reorderInstagramPosts,
        resetInstagramPosts,
        instagramHandle,
        setInstagramHandle,
        homeSections,
        updateHomeSection,
        addHomeSection,
        deleteHomeSection,
        reorderHomeSections,
        resetHomeSections,
        collectionFilters,
        updateCollectionFilters,
        resetCollectionFilters,
        currentUser,
        adminToken,
        isAuthModalOpen,
        setIsAuthModalOpen,
        authModalMode,
        setAuthModalMode,
        authModalMessage,
        loginWithGoogle,
        loginAsAdmin,
        logout,
        openAuthModal,
        isCartDrawerOpen,
        setIsCartDrawerOpen,
        isCartOpen: isCartDrawerOpen,
        setIsCartOpen: setIsCartDrawerOpen,
        isSearchOpen,
        setIsSearchOpen,
        searchQuery,
        setSearchQuery,
        quickViewProduct,
        setQuickViewProduct,
        isSizeChartOpen,
        setIsSizeChartOpen,
        isCheckoutModalOpen,
        setIsCheckoutModalOpen,
        lastPlacedOrder,
        setLastPlacedOrder,
        cart,
        addToCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        cartCount,
        cartSubtotal,
        wishlist,
        toggleWishlist,
        isInWishlist,
        orders,
        addOrder,
        fetchUserOrders,
        updateOrderStatus,
        updateOrderTracking,
        deleteOrder,
        submitWhatsAppOrder,
        addProduct,
        updateProduct,
        deleteProduct,
        toggleStockStatus,
        addCategory,
        updateCategory,
        deleteCategory,
        reorderCategories,
        navigateToCategory,
        navigateToBudget,
        navigateToProduct,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
};

export const useStore = () => {
  const context = useContext(StoreContext);
  if (!context) {
    throw new Error('useStore must be used within a StoreProvider');
  }
  return context;
};
