import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Search, Sparkles, Store, X } from 'lucide-react';
import type { ProductItem, VendorPublicSummary } from '../../shared/types';
import { useRouter } from '../../context/RouterContext';
import { AiSearchPanel } from './AiSearchPanel';

type SearchMode = 'products' | 'vendors';

const fetchSuggestions = async (
  mode: SearchMode,
  q: string,
  signal: AbortSignal
): Promise<{ products: ProductItem[]; vendors: VendorPublicSummary[] }> => {
  if (mode === 'products') {
    const r = await fetch(`/api/products?q=${encodeURIComponent(q)}&limit=5`, { signal });
    const d = await r.json();
    return { products: d.items || [], vendors: [] };
  }
  const r = await fetch(`/api/vendors?q=${encodeURIComponent(q)}`, { signal });
  const d = await r.json();
  return { products: [], vendors: (d.vendors || []).slice(0, 5) };
};

interface HeaderSearchProps {
  /** En mobile : ouvre un overlay plein écran au lieu d'une dropdown inline. */
  variant?: 'inline' | 'overlay';
  onDone?: () => void;
}

/**
 * Recherche persistante du header avec bascule Produits | Boutiques.
 * Suggestions live après 2 caractères (debounce 200 ms, requêtes abortables),
 * navigation Entrée vers le catalogue (produits) ou l'annuaire (boutiques).
 */
export const HeaderSearch: React.FC<HeaderSearchProps> = ({ variant = 'inline', onDone }) => {
  const { navigate } = useRouter();
  const [mode, setMode] = useState<SearchMode>('products');
  const [q, setQ] = useState('');
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [vendors, setVendors] = useState<VendorPublicSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (variant === 'overlay') inputRef.current?.focus();
  }, [variant]);

  // Fermeture au clic extérieur (dropdown inline uniquement)
  useEffect(() => {
    if (variant !== 'inline') return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [variant]);

  // Suggestions live debouncées, abortables
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setProducts([]);
      setVendors([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(() => {
      fetchSuggestions(mode, query, controller.signal)
        .then((res) => {
          setProducts(res.products);
          setVendors(res.vendors);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, mode]);

  const go = (href: string) => {
    setOpen(false);
    setQ('');
    setProducts([]);
    setVendors([]);
    onDone?.();
    navigate(href);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = q.trim();
    if (!query) return;
    go(mode === 'products' ? `/catalogue?q=${encodeURIComponent(query)}` : `/catalogue?view=vendors&q=${encodeURIComponent(query)}`);
  };

  const hasResults = products.length > 0 || vendors.length > 0;

  const toggle = (
    <div className="inline-flex rounded-[var(--radius-s)] border border-[var(--color-line)] overflow-hidden shrink-0" role="tablist" aria-label="Type de recherche">
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'products'}
        onClick={() => setMode('products')}
        className={`px-2.5 py-1.5 text-xs font-medium transition-colors ${
          mode === 'products'
            ? 'bg-[var(--color-ink)] text-[var(--color-surface)]'
            : 'bg-[var(--color-surface)] text-[var(--color-wood)] hover:text-[var(--color-ink)]'
        }`}
      >
        Produits
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'vendors'}
        onClick={() => setMode('vendors')}
        className={`px-2.5 py-1.5 text-xs font-medium transition-colors inline-flex items-center gap-1 ${
          mode === 'vendors'
            ? 'bg-[var(--color-ink)] text-[var(--color-surface)]'
            : 'bg-[var(--color-surface)] text-[var(--color-wood)] hover:text-[var(--color-ink)]'
        }`}
      >
        <Store className="w-3 h-3" strokeWidth={1.5} />
        Boutiques
      </button>
    </div>
  );

  const resultsDropdown = open && hasResults && (
    <div className="absolute left-0 right-0 top-full mt-2 bg-[var(--color-surface)] border border-[var(--color-line)] rounded-[var(--radius-m)] shadow-[var(--shadow-modal)] z-50 overflow-hidden max-h-[70vh] overflow-y-auto">
      {mode === 'products' && products.length > 0 && (
        <div>
          <p className="px-4 py-1.5 bg-[var(--color-cream)] text-[11px] font-semibold text-[var(--color-wood)] border-b border-[var(--color-line)]">
            Outils & fournitures
          </p>
          {products.map((s) => (
            <button
              key={s.id}
              type="button"
              onMouseDown={() => go(`/produit/${s.slug}`)}
              className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-[var(--color-cream)] transition-colors border-b border-[var(--color-line)]/50"
            >
              <img
                src={s.media[0]?.url}
                alt={s.name}
                className="w-10 h-10 rounded object-cover shrink-0 bg-[var(--color-cream)]"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-[var(--color-ink)] truncate">{s.name}</p>
                <p className="text-xs text-[var(--color-wood)] truncate">
                  {s.categoryName} · {s.vendor.shopName}
                </p>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--color-wood)] shrink-0" strokeWidth={1.5} />
            </button>
          ))}
        </div>
      )}
      {mode === 'vendors' && vendors.length > 0 && (
        <div>
          <p className="px-4 py-1.5 bg-[var(--color-cream)] text-[11px] font-semibold text-[var(--color-wood)] border-b border-[var(--color-line)]">
            Boutiques & comptoirs
          </p>
          {vendors.map((v) => (
            <button
              key={v.userId}
              type="button"
              onMouseDown={() => go(`/artisan/${v.slug}`)}
              className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[var(--color-cream)] transition-colors border-b last:border-b-0 border-[var(--color-line)]/50"
            >
              <div className="flex items-center gap-3 min-w-0">
                {v.logoUrl && (
                  <img src={v.logoUrl} alt={v.shopName} className="w-9 h-9 rounded object-cover shrink-0 bg-[var(--color-cream)]" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--color-ink)] truncate">{v.shopName}</p>
                  <p className="text-xs text-[var(--color-wood)] truncate">
                    {v.location} · {v.publishedProductsCount} référence{v.publishedProductsCount > 1 ? 's' : ''}
                  </p>
                </div>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-[var(--color-wood)] shrink-0" strokeWidth={1.5} />
            </button>
          ))}
        </div>
      )}
    </div>
  );

  if (variant === 'overlay') {
    return (
      <div className="fixed inset-0 z-50 bg-[var(--color-surface)] flex flex-col" role="dialog" aria-modal="true" aria-label="Recherche">
        <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--color-line)]">
          {toggle}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onDone?.();
            }}
            aria-label="Fermer la recherche"
            className="ml-auto p-2.5 text-[var(--color-wood)] hover:text-[var(--color-ink)] min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            <X className="w-5 h-5" strokeWidth={1.5} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-4 border-b border-[var(--color-line)] relative">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--color-wood)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
              <input
                ref={inputRef}
                type="search"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setOpen(true);
                }}
                placeholder={mode === 'products' ? 'Perceuse, vis, colle...' : 'Nom de la boutique, commune...'}
                className="w-full pl-10 pr-4 py-3 rounded-[var(--radius-s)] border border-[var(--color-line)] bg-[var(--color-cream)] text-base text-[var(--color-ink)] placeholder:text-[var(--color-wood)]/70 min-h-[48px]"
              />
            </div>
            <button
              type="button"
              onClick={() => setAiOpen(true)}
              aria-label="Recherche assistée par IA"
              title="Recherche assistée & comparateur de prix"
              className="inline-flex items-center justify-center px-3 rounded-[var(--radius-s)] border border-[var(--color-gold)]/50 bg-[var(--color-gold)]/10 text-[var(--color-gold-deep)] hover:bg-[var(--color-gold)]/25 transition-colors min-h-[48px] shrink-0"
            >
              <Sparkles className="w-4.5 h-4.5" strokeWidth={1.5} />
            </button>
          </div>
        </form>
        <div className="flex-1 overflow-y-auto relative">
          {loading && <p className="px-4 py-3 text-xs text-[var(--color-wood)]">Recherche…</p>}
          {resultsDropdown}
        </div>
        <AiSearchPanel
          open={aiOpen}
          onClose={() => {
            setAiOpen(false);
            onDone?.();
          }}
        />
      </div>
    );
  }

  return (
    <div ref={rootRef} className="relative hidden lg:flex items-center gap-2 shrink-0">
      {toggle}
      <form onSubmit={handleSubmit} className="relative w-52 xl:w-64">
        <Search className="w-4 h-4 text-[var(--color-wood)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
        <input
          type="search"
          value={q}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          placeholder={mode === 'products' ? 'Rechercher un outil, une vis...' : 'Rechercher une boutique...'}
          aria-label="Recherche produits ou boutiques"
          className="w-full pl-9 pr-9 py-2 rounded-[var(--radius-s)] border border-[var(--color-line)] bg-[var(--color-cream)] text-sm text-[var(--color-ink)] placeholder:text-[var(--color-wood)]/70 min-h-[40px] focus:outline-none focus:border-[var(--color-gold-deep)]"
        />
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          aria-label="Recherche assistée par IA"
          title="Recherche assistée & comparateur de prix"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-[var(--radius-s)] text-[var(--color-gold-deep)] hover:bg-[var(--color-gold)]/15 transition-colors"
        >
          <Sparkles className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </form>
      {resultsDropdown}
      <AiSearchPanel open={aiOpen} onClose={() => setAiOpen(false)} />
    </div>
  );
};
