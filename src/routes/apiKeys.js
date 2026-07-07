import { Router } from 'express';
import { randomBytes } from 'crypto';
import { getDB } from '../db.js';

const router = Router();

async function getNextId(db) {
  const last = await db.collection('api_keys')
    .find({ id: { $type: 'int' } })
    .sort({ id: -1 })
    .limit(1)
    .toArray();
  return last.length > 0 ? last[0].id + 1 : 1;
}

// POST /api/api-keys  — genera una nueva key
router.post('/', async (req, res) => {
  try {
    const { nombre, descripcion } = req.body;
    if (!nombre) return res.status(422).json({ error: 'El campo nombre es requerido' });

    const db = getDB();
    const nextId = await getNextId(db);
    const key = `gstx_${randomBytes(24).toString('hex')}`;

    const doc = {
      id: nextId,
      key,
      nombre,
      descripcion: descripcion ?? null,
      activa: true,
      created_at: new Date(),
      last_used_at: null,
    };

    await db.collection('api_keys').insertOne(doc);

    return res.status(201).json({
      data: { id: nextId, key, nombre, descripcion: doc.descripcion, activa: true, created_at: doc.created_at },
      message: 'API Key generada. Guárdala en un lugar seguro, no se mostrará de nuevo.',
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// GET /api/api-keys  — lista keys (sin mostrar el valor completo)
router.get('/', async (_req, res) => {
  try {
    const db = getDB();
    const docs = await db.collection('api_keys').find().sort({ created_at: -1 }).toArray();

    return res.json({
      data: docs.map((d) => ({
        id: d.id,
        nombre: d.nombre,
        descripcion: d.descripcion ?? null,
        key_preview: `${d.key.slice(0, 10)}...`,
        activa: d.activa,
        created_at: d.created_at,
        last_used_at: d.last_used_at ?? null,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/api-keys/:id  — revoca una key
router.delete('/:id', async (req, res) => {
  try {
    const db = getDB();
    const id = parseInt(req.params.id);
    const doc = await db.collection('api_keys').findOne({ id });
    if (!doc) return res.status(404).json({ error: 'API Key no encontrada' });

    await db.collection('api_keys').updateOne({ _id: doc._id }, { $set: { activa: false } });
    return res.json({ message: 'API Key revocada exitosamente' });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

export default router;
