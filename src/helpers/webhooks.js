import { getDB } from '../db.js';

export async function dispararWebhooks(evento, payload) {
  try {
    const db = getDB();
    const webhooks = await db.collection('webhooks').find({
      activo: true,
      eventos: evento,
    }).toArray();

    if (!webhooks.length) return;

    const body = JSON.stringify({
      evento,
      timestamp: new Date().toISOString(),
      data: payload,
    });

    for (const wh of webhooks) {
      fetch(wh.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(10000),
      }).catch((err) => {
        console.warn(`[Webhook] Error disparando a ${wh.url}:`, err.message);
      });
    }
  } catch (err) {
    console.warn('[Webhooks] Error consultando webhooks:', err.message);
  }
}
