import { getDB } from '../db.js';

export async function apiKeyMiddleware(req, res, next) {
  const key = req.headers['x-api-key'];
  if (!key) {
    return res.status(401).json({ error: 'Se requiere X-API-Key en el header' });
  }

  try {
    const db = getDB();
    const doc = await db.collection('api_keys').findOne({ key, activa: true });
    if (!doc) {
      return res.status(403).json({ error: 'API Key inválida o revocada' });
    }

    db.collection('api_keys').updateOne({ _id: doc._id }, { $set: { last_used_at: new Date() } });

    req.apiKey = doc;
    next();
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
