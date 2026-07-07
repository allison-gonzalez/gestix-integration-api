import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { connectDB } from './db.js';

import integrationRoutes from './routes/integration.js';
import apiKeyRoutes from './routes/apiKeys.js';

const app = express();

app.use(cors());
app.use(express.json());

app.get('/api/test', (_req, res) => {
  res.json({
    success: true,
    message: 'Gestix Integration API funcionando',
    version: '1.0.0',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api', integrationRoutes);
app.use('/api/api-keys', apiKeyRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

const PORT = process.env.PORT || 9000;

connectDB().then(() => {
  app.listen(PORT, () => {
    console.log(`Gestix Integration API corriendo en http://localhost:${PORT}`);
    console.log('');
    console.log('Endpoints:');
    console.log(`  GET  /api/test                          (público)`);
    console.log(`  GET  /api/v1/tickets/:id/status         (público)`);
    console.log(`  POST /api/integrations/tickets          (X-API-Key)`);
    console.log(`  GET  /api/analytics/summary             (X-API-Key)`);
    console.log(`  GET  /api/analytics/by-department       (X-API-Key)`);
    console.log(`  GET  /api/analytics/by-agent            (X-API-Key)`);
    console.log(`  POST /api/webhooks                      (X-API-Key)`);
    console.log(`  GET  /api/webhooks                      (X-API-Key)`);
    console.log(`  DEL  /api/webhooks/:id                  (X-API-Key)`);
    console.log(`  POST /api/api-keys                      (sin auth)`);
    console.log(`  GET  /api/api-keys                      (sin auth)`);
    console.log(`  DEL  /api/api-keys/:id                  (sin auth)`);
  });
}).catch((err) => {
  console.error('Error conectando a MongoDB:', err);
  process.exit(1);
});
