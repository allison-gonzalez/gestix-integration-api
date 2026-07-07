import { Router } from 'express';
import { getDB } from '../db.js';
import { apiKeyMiddleware } from '../middleware/apiKey.js';
import { dispararWebhooks } from '../helpers/webhooks.js';

const router = Router();

const EVENTOS_VALIDOS = ['ticket_creado', 'ticket_asignado', 'ticket_resuelto', 'ticket_cerrado'];

function estadoFromTicket(t) {
  if (t.fecha_resolucion) return 'resuelto';
  if (t.fecha_asignacion) return 'en_progreso';
  return 'abierto';
}

async function getNextId(collection) {
  const db = getDB();
  const last = await db.collection(collection)
    .find({ id: { $type: 'int' } })
    .sort({ id: -1 })
    .limit(1)
    .toArray();
  return last.length > 0 ? last[0].id + 1 : 1;
}

// ─── PÚBLICO ─────────────────────────────────────────────────────────────────

// GET /api/v1/tickets/:id/status
router.get('/v1/tickets/:id/status', async (req, res) => {
  try {
    const db = getDB();
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'ID inválido' });

    const ticket = await db.collection('tickets').findOne({
      $or: [{ id }, { id: String(id) }],
    });
    if (!ticket) return res.status(404).json({ error: 'Ticket no encontrado' });

    return res.json({
      data: {
        id: ticket.id,
        titulo: ticket.titulo,
        estado: estadoFromTicket(ticket),
        prioridad: ticket.prioridad,
        fecha_creacion: ticket.fecha_creacion,
        fecha_asignacion: ticket.fecha_asignacion ?? null,
        fecha_resolucion: ticket.fecha_resolucion ?? null,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── INTEGRACIÓN (API Key) ────────────────────────────────────────────────────

// POST /api/integrations/tickets
router.post('/integrations/tickets', apiKeyMiddleware, async (req, res) => {
  try {
    const { titulo, descripcion, prioridad = 'media', departamento_id, categoria_id, nombre_solicitante, contacto } = req.body;

    if (!titulo || !descripcion || !departamento_id || !categoria_id) {
      return res.status(422).json({ error: 'Campos requeridos: titulo, descripcion, departamento_id, categoria_id' });
    }

    const prioridades = ['baja', 'media', 'alta', 'critica'];
    if (!prioridades.includes(prioridad)) {
      return res.status(422).json({ error: 'Prioridad inválida. Valores: baja, media, alta, critica' });
    }

    const db = getDB();
    const nextId = await getNextId('tickets');

    const doc = {
      id: nextId,
      titulo,
      descripcion,
      prioridad,
      estado: 'abierto',
      categoria_id: parseInt(categoria_id),
      departamento_id: parseInt(departamento_id),
      usuario_autor_id: null,
      asignado_a_id: null,
      nombre_solicitante: nombre_solicitante ?? null,
      contacto: contacto ?? null,
      fuente: 'integracion_externa',
      api_key_nombre: req.apiKey.nombre,
      fecha_creacion: new Date(),
      fecha_asignacion: null,
      fecha_resolucion: null,
      comentarios: [],
    };

    await db.collection('tickets').insertOne(doc);

    dispararWebhooks('ticket_creado', {
      id: nextId, titulo, prioridad,
      departamento_id: doc.departamento_id,
      categoria_id: doc.categoria_id,
      fuente: 'integracion_externa',
    });

    return res.status(201).json({
      data: { id: nextId, titulo, estado: 'abierto', prioridad, fecha_creacion: doc.fecha_creacion },
      message: `Ticket #${nextId} creado exitosamente`,
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// ─── ANALYTICS (API Key) ──────────────────────────────────────────────────────

// GET /api/analytics/summary
router.get('/analytics/summary', apiKeyMiddleware, async (_req, res) => {
  try {
    const db = getDB();
    const tickets = await db.collection('tickets').find().toArray();

    const summary = {
      total: tickets.length,
      por_estado: { abierto: 0, en_progreso: 0, resuelto: 0, cerrado: 0 },
      por_prioridad: { baja: 0, media: 0, alta: 0, critica: 0 },
      tiempo_promedio_resolucion_horas: null,
    };

    let tiempoTotal = 0, resueltos = 0;

    for (const t of tickets) {
      const estado = estadoFromTicket(t);
      if (summary.por_estado[estado] !== undefined) summary.por_estado[estado]++;
      if (t.prioridad && summary.por_prioridad[t.prioridad] !== undefined) summary.por_prioridad[t.prioridad]++;
      if (t.fecha_resolucion && t.fecha_creacion) {
        tiempoTotal += new Date(t.fecha_resolucion) - new Date(t.fecha_creacion);
        resueltos++;
      }
    }

    if (resueltos > 0) {
      summary.tiempo_promedio_resolucion_horas = Math.round((tiempoTotal / resueltos) / 3600000 * 10) / 10;
    }

    return res.json({ data: summary });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/analytics/by-department
router.get('/analytics/by-department', apiKeyMiddleware, async (_req, res) => {
  try {
    const db = getDB();
    const [tickets, departamentos] = await Promise.all([
      db.collection('tickets').find().toArray(),
      db.collection('departamentos').find().toArray(),
    ]);

    const map = {};
    for (const d of departamentos) {
      map[d.id] = { id: d.id, nombre: d.nombre, total: 0, abiertos: 0, en_progreso: 0, resueltos: 0 };
    }
    for (const t of tickets) {
      const dId = parseInt(t.departamento_id);
      if (!map[dId]) continue;
      map[dId].total++;
      const estado = estadoFromTicket(t);
      if (estado === 'abierto') map[dId].abiertos++;
      else if (estado === 'en_progreso') map[dId].en_progreso++;
      else if (estado === 'resuelto') map[dId].resueltos++;
    }

    return res.json({ data: Object.values(map) });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/analytics/by-agent
router.get('/analytics/by-agent', apiKeyMiddleware, async (_req, res) => {
  try {
    const db = getDB();
    const [tickets, usuarios] = await Promise.all([
      db.collection('tickets').find({ asignado_a_id: { $ne: null } }).toArray(),
      db.collection('usuarios').find().toArray(),
    ]);

    const map = {};
    for (const u of usuarios) {
      map[u.id] = { id: u.id, nombre: u.nombre, total_asignados: 0, activos: 0, resueltos: 0 };
    }
    for (const t of tickets) {
      const aId = parseInt(t.asignado_a_id);
      if (!map[aId]) continue;
      map[aId].total_asignados++;
      estadoFromTicket(t) === 'resuelto' ? map[aId].resueltos++ : map[aId].activos++;
    }

    return res.json({
      data: Object.values(map)
        .filter((a) => a.total_asignados > 0)
        .sort((a, b) => b.activos - a.activos),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ─── WEBHOOKS (API Key) ───────────────────────────────────────────────────────

// POST /api/webhooks
router.post('/webhooks', apiKeyMiddleware, async (req, res) => {
  try {
    const { url, eventos, nombre } = req.body;

    if (!url || !Array.isArray(eventos) || !eventos.length) {
      return res.status(422).json({ error: 'Se requiere url y eventos (array)' });
    }

    const invalidos = eventos.filter((e) => !EVENTOS_VALIDOS.includes(e));
    if (invalidos.length) {
      return res.status(422).json({
        error: `Eventos inválidos: ${invalidos.join(', ')}. Válidos: ${EVENTOS_VALIDOS.join(', ')}`,
      });
    }

    try { new URL(url); } catch { return res.status(422).json({ error: 'URL inválida' }); }

    const db = getDB();
    const nextId = await getNextId('webhooks');

    const doc = {
      id: nextId,
      url,
      nombre: nombre ?? url,
      eventos,
      api_key_id: req.apiKey.id,
      api_key_nombre: req.apiKey.nombre,
      activo: true,
      created_at: new Date(),
    };

    await db.collection('webhooks').insertOne(doc);

    return res.status(201).json({
      data: { id: nextId, url, nombre: doc.nombre, eventos },
      message: 'Webhook registrado exitosamente',
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// GET /api/webhooks
router.get('/webhooks', apiKeyMiddleware, async (req, res) => {
  try {
    const db = getDB();
    const docs = await db.collection('webhooks')
      .find({ api_key_id: req.apiKey.id })
      .sort({ created_at: -1 })
      .toArray();

    return res.json({
      data: docs.map((d) => ({
        id: d.id, url: d.url, nombre: d.nombre,
        eventos: d.eventos, activo: d.activo, created_at: d.created_at,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/webhooks/:id
router.delete('/webhooks/:id', apiKeyMiddleware, async (req, res) => {
  try {
    const db = getDB();
    const id = parseInt(req.params.id);
    const doc = await db.collection('webhooks').findOne({ id, api_key_id: req.apiKey.id });
    if (!doc) return res.status(404).json({ error: 'Webhook no encontrado' });

    await db.collection('webhooks').deleteOne({ _id: doc._id });
    return res.json({ message: 'Webhook eliminado' });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

export default router;
