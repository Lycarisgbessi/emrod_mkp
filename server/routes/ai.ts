import { Router } from 'express';
import { getCommercialRestrictions, getAllCategories, queryPublicProducts } from '../queries';
import { HttpError, logSearchQuery, parseBody, wrap } from './_helpers';
import { aiQuerySchema } from '../../src/shared/schemas';
import { normalizeSearchText } from '../../src/shared/domain';
import type { ProductItem } from '../../src/shared/types';

export const aiRouter = Router();

/* ─────────────────────────────────────────────────────────────────────────
 * Anti-abus : limite en mémoire par IP (par instance serverless).
 * ──────────────────────────────────────────────────────────────────────── */
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const rateBuckets = new Map<string, number[]>();

function assertRateLimited(ip: string): void {
  const nowMs = Date.now();
  const hits = (rateBuckets.get(ip) ?? []).filter((t) => nowMs - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) {
    throw new HttpError(429, 'Trop de recherches assistées — réessayez dans quelques minutes.');
  }
  hits.push(nowMs);
  rateBuckets.set(ip, hits);
}

const GROK_TIMEOUT_MS = 15000;

interface GrokIntent {
  reformulation: string;
  keywords: string[];
  categorySlug: string | null;
  advice: string;
}

const buildSystemPrompt = (categories: Array<{ slug: string; name: string }>): string => `Tu es l'assistant de recherche d'EMROD, marketplace guinéenne de quincaillerie et d'outillage pour les métiers du bois (menuisiers, ébénistes, artisans).

Ton rôle : interpréter une demande en français (parfois familière ou vague) pour orienter une recherche catalogue. Tu n'inventes JAMAIS de produit, de prix ou de boutique : tout ce que tu renvoies vient du catalogue réel fourni ci-dessous.

Réponds STRICTEMENT en JSON valide, sans markdown ni commentaire :
{
  "reformulation": "la demande reformulée en une phrase claire",
  "keywords": ["3 à 6 mots-clés de recherche pertinents, en minuscules"],
  "categorySlug": "un slug parmi la liste ci-dessous, ou null si aucune catégorie ne correspond",
  "advice": "1 à 2 phrases de conseil pratique pour ce type de recherche (matériel, usage, budget indicatif en GNF)"
}

Catégories disponibles (slug — nom) :
${categories.map((c) => `- ${c.slug} — ${c.name}`).join('\n')}`;

/* ─────────────────────────────────────────────────────────────────────────
 * POST /api/ai/assistant — recherche assistée + comparateur de prix.
 * Le LLM (Grok / xAI, API OpenAI-compatible) ne produit que l'intention
 * (reformulation, mots-clés, catégorie) ; les produits et les prix viennent
 * TOUJOURS du moteur interne queryPublicProducts — aucune hallucination possible.
 * ──────────────────────────────────────────────────────────────────────── */
aiRouter.post(
  '/ai/assistant',
  wrap(async (req, res) => {
    const restrictions = await getCommercialRestrictions();
    if (!restrictions.aiSearchEnabled) {
      res.status(503).json({ aiAvailable: false, reason: 'disabled' });
      return;
    }
    const apiKey = process.env.GROK_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({ aiAvailable: false, reason: 'no_api_key' });
      return;
    }

    const body = parseBody(aiQuerySchema, req);
    const query = body.query.trim();
    const ip = String(req.headers['x-forwarded-for'] ?? req.socket.remoteAddress ?? '').split(',')[0]!.trim();
    assertRateLimited(ip);

    const categories = await getAllCategories(true);

    // 1. Interprétation par Grok (avec repli gracieux sur la requête brute)
    let intent: GrokIntent = {
      reformulation: query,
      keywords: query.toLowerCase().split(/\s+/).filter((w) => w.length >= 3).slice(0, 6),
      categorySlug: null,
      advice: '',
    };
    try {
      const baseUrl = process.env.GROK_BASE_URL?.trim() || 'https://api.x.ai/v1';
      if (!baseUrl.startsWith('https://')) throw new Error('GROK_BASE_URL doit être en https');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), GROK_TIMEOUT_MS);
      const grokRes = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: process.env.GROK_MODEL?.trim() || 'grok-4-fast',
          messages: [
            { role: 'system', content: buildSystemPrompt(categories.map((c) => ({ slug: c.slug, name: c.name }))) },
            { role: 'user', content: query },
          ],
          temperature: 0.2,
          max_tokens: 400,
        }),
      });
      clearTimeout(timer);
      if (grokRes.ok) {
        const data = (await grokRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const content = data.choices?.[0]?.message?.content ?? '';
        const jsonText = content.replace(/```json|```/g, '').trim();
        const parsed = JSON.parse(jsonText) as Partial<GrokIntent>;
        intent = {
          reformulation: String(parsed.reformulation || query).slice(0, 300),
          keywords:
            Array.isArray(parsed.keywords) && parsed.keywords.length > 0
              ? parsed.keywords.map((k) => String(k).toLowerCase().trim()).filter(Boolean).slice(0, 6)
              : intent.keywords,
          categorySlug:
            typeof parsed.categorySlug === 'string' && categories.some((c) => c.slug === parsed.categorySlug)
              ? parsed.categorySlug
              : null,
          advice: String(parsed.advice || '').slice(0, 400),
        };
      }
    } catch {
      // Grok indisponible/timeout/JSON invalide → on garde le repli sur les mots-clés bruts
    }

    // 2. Recherche interne : scoring des produits publiés sur les mots-clés
    const pool = (await queryPublicProducts({ sort: 'featured' })).slice(0, 60);
    const terms = [
      ...intent.keywords,
      ...(intent.categorySlug ? [intent.categorySlug] : []),
    ].map(normalizeSearchText);
    const scored = pool
      .map((p) => {
        const haystack = normalizeSearchText(
          `${p.name} ${p.description} ${p.materials} ${p.keywords.join(' ')} ${p.categoryName} ${p.vendor.shopName}`
        );
        let score = 0;
        for (const t of terms) {
          if (t && haystack.includes(t)) score += 2;
          else if (t.length >= 4 && haystack.includes(t.slice(0, 4))) score += 1;
        }
        if (intent.categorySlug && p.categorySlug === intent.categorySlug) score += 3;
        return { p, score };
      })
      .filter((s) => s.score > 0)
      .sort((a, b) => b.score - a.score || a.p.priceGnf - b.p.priceGnf)
      .slice(0, 8)
      .map((s) => s.p);

    // 3. Fallback si le scoring ne trouve rien : recherche classique du moteur
    const results: ProductItem[] =
      scored.length > 0 ? scored : (await queryPublicProducts({ q: query })).slice(0, 8);

    logSearchQuery(query, results.length);

    // 4. Comparatif honnête : les prix viennent du catalogue, jamais du LLM
    const prices = results.filter((r) => r.mode === 'direct').map((r) => r.priceGnf);
    const priceSpread = prices.length >= 2 ? { minGnf: Math.min(...prices), maxGnf: Math.max(...prices) } : null;

    res.json({
      aiAvailable: true,
      intent: {
        reformulation: intent.reformulation,
        keywords: intent.keywords,
        categorySlug: intent.categorySlug,
        advice: intent.advice,
      },
      results,
      priceSpread,
    });
  })
);
