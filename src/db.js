import { MongoClient } from 'mongodb';

let client;
let db;

export async function connectDB() {
  client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  db = client.db(process.env.DB_DATABASE);
  console.log(`[DB] Conectado a MongoDB: ${process.env.DB_DATABASE}`);
  return db;
}

export function getDB() {
  if (!db) throw new Error('DB no inicializada. Llama connectDB() primero.');
  return db;
}
