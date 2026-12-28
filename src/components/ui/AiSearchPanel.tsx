import React, { useEffect, useRef, useState } from 'react';
import { Search, Sparkles, X } from 'lucide-react';
import type { ProductItem } from '../../shared/types';
import { useRouter } from '../../context/RouterContext';
import { useCart } from '../../context/CartContext';
import { formatGNF } from '../../shared/domain';

interface AiAssistantResponse {
  aiAvailable: boolean;
  reason?: 'disabled' | 'no_api_key';
  intent?: {
    reformulation: string;
    keywords: string[];
    categorySlug: string | null;
    advice: string;
  };
  results?: ProductItem[];
  priceSpread?: { minGnf: number; maxGnf: number } | null;
}

const SUGGESTED_QUERIES = [
  'De quoi ai-je besoin pour assembler deux planches ?',
  'Un outil pour faire des coupes d\u2019onglet propres',
  'Protéger un meuble de bois pour l\u2019extérieur',
];

export const AiSearchPanel: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
  const { navigate } = useRouter();
  const { addToCart } = useCart();
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [data, setData] = useState<AiAssistantResponse | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      inputRef.current?.focus();
      setError(null);
      setUnavailable(false);
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (open) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const run = async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 2) return;
    setLoading(true);
    setError(null);
    setUnavailable(false);
    setData(null);
    try {
      const res = await fetch('/api/ai/assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: trimmed }),
      });
      if (res.status === 503) {
        setUnavailable(true);
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as AiAssistantResponse);
    } catch {
      setError('La recherche assistée est momentanément indisponible. Utilisez la recherche classique ou réessayez dans un instant.');
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 sm:p-8" role="dialog" aria-modal="true" aria-label="Recherche assistée">
      <div className="absolute inset-0 bg-[#1A1A1A]/55" onClick={onClose} />
      <div className="relative w-full max-w-2xl bg-[var(--color-surface)] border border-[var(--color-line)] rounded-[var(--radius-m)] shadow-[var(--shadow-modal)] max-h-[88vh] overflow-y-auto">
        {/* En-tête */}
        <div className="sticky top-0 bg-[var(--color-surface)] flex items-center gap-2 px-5 py-4 border-b border-[var(--color-line)]">
          <Sparkles className="w-4 h-4 text-[var(--color-gold-deep)]" strokeWidth={1.5} />
          <h2 className="font-display text-lg font-semibold text-[var(--color-ink)] flex-1">
            Recherche assistée & comparateur
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la recherche assistée"
            className="p-2 text-[var(--color-wood)] hover:text-[var(--color-ink)] min-w-[40px] min-h-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Saisie */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(query);
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--color-wood)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" strokeWidth={1.5} />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Décrivez votre besoin : « vis pour fixer une charnière »..."
                className="w-full pl-10 pr-4 py-3 rounded-[var(--radius-s)] border border-[var(--color-line)] bg-[var(--color-cream)] text-sm text-[var(--color-ink)] placeholder:text-[var(--color-wood)]/70 min-h-[48px]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || query.trim().length < 2}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-[var(--radius-s)] bg-[var(--color-ink)] text-[var(--color-surface)] hover:bg-[var(--color-wood)] text-sm font-semibold transition-colors disabled:opacity-40 min-h-[48px] whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4 text-[var(--color-gold)]" strokeWidth={1.5} />
              <span>{loading ? 'Analyse…' : 'Chercher'}</span>
            </button>
          </form>

          {/* Suggestions de départ */}
          {!data && !loading && !error && !unavailable && (
            <div className="flex flex-wrap gap-2 pt-1">
              {SUGGESTED_QUERIES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setQuery(s);
                    void run(s);
                  }}
                  className="px-3 py-1.5 rounded-full border border-[var(--color-line)] text-xs text-[var(--color-wood)] hover:border-[var(--color-gold-deep)] hover:text-[var(--color-ink)] transition-colors text-left"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          {loading && (
            <div className="space-y-2 pt-2" aria-live="polite">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-16 rounded-[var(--radius-s)] bg-[var(--color-cream)] animate-pulse" />
              ))}
            </div>
          )}

          {unavailable && (
            <div className="p-4 rounded-[var(--radius-s)] bg-[var(--color-cream)] border border-[var(--color-line)] text-sm text-[var(--color-body)]">
              La recherche assistée n’est pas encore activée sur cette boutique. Utilisez la
              recherche classique du catalogue — ou revenez bientôt, elle arrive !
            </div>
          )}

          {error && (
            <p className="p-4 rounded-[var(--radius-s)] bg-[var(--color-cream)] border border-[var(--color-line)] text-sm text-[var(--color-danger)]">
              {error}
            </p>
          )}

          {/* Réponse IA */}
          {data?.intent && (
            <div className="p-4 rounded-[var(--radius-s)] bg-[var(--color-cream)] border border-[var(--color-line)] space-y-2">
              <p className="text-sm text-[var(--color-ink)]">
                <span className="font-semibold">Votre besoin : </span>
                {data.intent.reformulation}
              </p>
              {data.intent.advice && (
                <p className="text-xs text-[var(--color-wood)] leading-relaxed">{data.intent.advice}</p>
              )}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.intent.keywords.map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/catalogue?q=${encodeURIComponent(k)}`);
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--color-surface)] border border-[var(--color-line)] text-[11px] font-medium text-[var(--color-wood)] hover:text-[var(--color-ink)] hover:border-[var(--color-gold-deep)] transition-colors"
                  >
                    {k}
                  </button>
                ))}
                {data.intent.categorySlug && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      navigate(`/catalogue?category=${encodeURIComponent(data.intent!.categorySlug!)}`);
                    }}
                    className="px-2.5 py-1 rounded-full bg-[var(--color-gold)]/15 border border-[var(--color-gold)]/40 text-[11px] font-semibold text-[var(--color-gold-deep)] hover:border-[var(--color-gold-deep)] transition-colors"
                  >
                    Voir la catégorie
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Comparatif / résultats */}
          {data?.results && data.results.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-wood)]">
                  Comparatif du catalogue ({data.results.length})
                </h3>
                {data.priceSpread && (
                  <span className="text-[11px] font-mono-num text-[var(--color-wood)]">
                    {formatGNF(data.priceSpread.minGnf)} — {formatGNF(data.priceSpread.maxGnf)}
                  </span>
                )}
              </div>
              {data.results.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center gap-3 p-3 rounded-[var(--radius-s)] border border-[var(--color-line)] bg-[var(--color-surface)] hover:border-[var(--color-gold-deep)] transition-colors"
                >
                  <img
                    src={p.media[0]?.url}
                    alt={p.name}
                    className="w-12 h-12 rounded object-cover shrink-0 bg-[var(--color-cream)]"
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(`/produit/${p.slug}`);
                      }}
                      className="block text-sm font-medium text-[var(--color-ink)] hover:text-[var(--color-gold-deep)] truncate text-left"
                    >
                      {p.name}
                    </button>
                    <p className="text-xs text-[var(--color-wood)] truncate">
                      {p.categoryName} · {p.vendor.shopName}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {p.mode === 'direct' ? (
                      <p className="font-mono-num text-sm font-semibold text-[var(--color-ink)]">
                        {formatGNF(p.priceGnf)}
                      </p>
                    ) : (
                      <p className="text-xs font-semibold text-[var(--color-wood)]">Sur devis</p>
                    )}
                    {p.mode === 'direct' && p.compareAtPriceGnf && p.compareAtPriceGnf > p.priceGnf && (
                      <p className="font-mono-num text-[11px] text-[var(--color-wood)] line-through">
                        {formatGNF(p.compareAtPriceGnf)}
                      </p>
                    )}
                  </div>
                  {p.mode === 'direct' && p.stockQty > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        addToCart(p, 1);
                        onClose();
                      }}
                      className="px-3 py-2 rounded-[var(--radius-s)] bg-[var(--color-gold)] text-[var(--color-ink)] hover:bg-[var(--color-gold-deep)] text-xs font-semibold transition-colors min-h-[38px] shrink-0"
                    >
                      Ajouter
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {data && (!data.results || data.results.length === 0) && (
            <p className="text-sm text-[var(--color-body)]">
              Aucune référence correspondante dans le catalogue pour l’instant. Essayez des
              mots-clés plus généraux (ex. « vis », « colle », « scie »).
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
