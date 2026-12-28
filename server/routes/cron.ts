import { Router } from 'express';
import { db } from '../db';
import { getCommercialRestrictions } from '../queries';
import { dispatchPushNotification, genId, now, wrap } from './_helpers';

export const cronRouter = Router();

const CART_REMINDER_AFTER_HOURS = 24;
const CART_SNAPSHOT_RETENTION_DAYS = 30;

const isAuthorizedCron = (req: { headers: Record<string, unknown>; query: Record<string, unknown> }): boolean => {
  // Vercel Cron envoie toujours x-vercel-cron ; en local, on passe ?secret=CRON_SECRET.
  if (req.headers['x-vercel-cron']) return true;
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const provided = String(req.query.secret ?? req.headers['x-cron-secret'] ?? '');
  return provided.length > 0 && provided === secret;
};

/**
 * GET /api/cron/daily — tâches quotidiennes (Vercel Cron 0 8 * * * *) :
 * 1. relance push « panier abandonné » (> 24 h, jamais relancé, abonnement lié) ;
 * 2. purge des instantanés de panier expirés.
 */
cronRouter.get(
  '/cron/daily',
  wrap(async (req, res) => {
    if (!isAuthorizedCron(req)) {
      res.status(403).json({ error: 'Accès cron non autorisé.' });
      return;
    }

    const summary: Record<string, number> = { cartRemindersSent: 0, cartSnapshotsPurged: 0 };

    if ((await getCommercialRestrictions()).marketingPushEnabled) {
      const cutoff = new Date(Date.now() - CART_REMINDER_AFTER_HOURS * 60 * 60 * 1000).toISOString();
      const stale = await db
        .prepare(
          `SELECT cs.cart_id
           FROM cart_snapshots cs
           WHERE cs.items_count > 0
             AND cs.updated_at <= ?
             AND cs.reminded_at IS NULL
             AND EXISTS (
               SELECT 1 FROM push_subscriptions ps
               WHERE ps.cart_id = cs.cart_id AND ps.frequency != 'disabled' AND ps.endpoint != ''
             )
           LIMIT 200`
        )
        .all(cutoff) as Array<{ cart_id: string }>;

      for (const row of stale) {
        const result = await dispatchPushNotification({
          title: 'Votre panier vous attend',
          body: 'Vos outils et fournitures sélectionnés sont toujours disponibles — finalisez votre commande.',
          targetCategory: 'all',
          targetRegion: 'all',
          targetUrl: '/commander',
          cartId: row.cart_id,
        });
        if (result.sentCount > 0) {
          const id = genId('ntf');
          await db.prepare(
            `INSERT INTO notifications (id, title, body, target_category, target_region, target_url, sent_count, delivered_count, opened_count, unsubscribed_count, scheduled_for, created_at)
             VALUES (?, ?, ?, 'all', 'all', '/commander', ?, ?, 0, 0, NULL, ?)`
          ).run(id, 'Votre panier vous attend', 'Relance automatique — panier abandonné depuis plus de 24 h.', result.sentCount, result.deliveredCount, now());
        }
        await db.prepare(`UPDATE cart_snapshots SET reminded_at = ? WHERE cart_id = ?`).run(now(), row.cart_id);
        summary.cartRemindersSent += result.sentCount > 0 ? 1 : 0;
      }
    }

    const retentionCutoff = new Date(Date.now() - CART_SNAPSHOT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    const purge = await db.prepare(`DELETE FROM cart_snapshots WHERE updated_at < ?`).run(retentionCutoff);
    summary.cartSnapshotsPurged = purge.changes ?? 0;

    res.json({ ok: true, at: now(), ...summary });
  })
);
