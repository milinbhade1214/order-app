#!/usr/bin/env node
/**
 * Firestore helper using a local Firebase Admin service-account key.
 *
 * Setup (once):
 * 1. Open Firebase Console → Project settings → Service accounts
 * 2. Generate new private key → save as serviceAccount.json in the project root
 * 3. npm run fs -- collections
 *
 * Usage:
 *   npm run fs -- collections
 *   npm run fs -- list orders 20
 *   npm run fs -- list leads 20
 *   npm run fs -- get orders/<id>
 *   npm run fs -- count orders
 */
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { initializeApp, getApps, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const keyPath = resolve(root, 'serviceAccount.json');

if (!existsSync(keyPath)) {
  console.error('Missing serviceAccount.json in project root.');
  console.error('Create it from:');
  console.error('https://console.firebase.google.com/project/order-app-7dba7/settings/serviceaccounts/adminsdk');
  console.error('Click "Generate new private key" and save the file as serviceAccount.json here.');
  process.exit(1);
}

const sa = JSON.parse(readFileSync(keyPath, 'utf8'));
if (!getApps().length) {
  initializeApp({
    credential: cert(sa),
    projectId: sa.project_id || 'order-app-7dba7'
  });
}

const db = getFirestore();
const [cmd, ...args] = process.argv.slice(2);

function encodeValue(v) {
  if (v === null || v === undefined) return null;
  if (typeof v.toDate === 'function') return v.toDate().toISOString();
  if (Array.isArray(v)) return v.map(encodeValue);
  if (typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = encodeValue(val);
    return out;
  }
  return v;
}

async function listCollections() {
  const cols = await db.listCollections();
  console.log(cols.map((c) => c.id).join('\n') || '(no collections)');
}

async function listDocs(collectionId, limit = 20) {
  if (!collectionId) {
    console.error('Usage: npm run fs -- list <collection> [limit]');
    process.exit(1);
  }
  const snap = await db.collection(collectionId).limit(Number(limit) || 20).get();
  const rows = snap.docs.map((d) => ({ id: d.id, ...encodeValue(d.data()) }));
  console.log(JSON.stringify(rows, null, 2));
  console.log(`\n# ${rows.length} document(s) from ${collectionId}`);
}

async function getDoc(path) {
  const parts = String(path || '').split('/').filter(Boolean);
  if (parts.length !== 2) {
    console.error('Usage: npm run fs -- get <collection>/<id>');
    process.exit(1);
  }
  const snap = await db.collection(parts[0]).doc(parts[1]).get();
  if (!snap.exists) {
    console.error('Not found:', path);
    process.exit(1);
  }
  console.log(JSON.stringify({ id: snap.id, ...encodeValue(snap.data()) }, null, 2));
}

async function countDocs(collectionId) {
  if (!collectionId) {
    console.error('Usage: npm run fs -- count <collection>');
    process.exit(1);
  }
  const snap = await db.collection(collectionId).count().get();
  console.log(`${collectionId}: ${snap.data().count}`);
}

async function main() {
  switch (cmd) {
    case 'collections':
      await listCollections();
      break;
    case 'list':
      await listDocs(args[0], args[1]);
      break;
    case 'get':
      await getDoc(args[0]);
      break;
    case 'count':
      await countDocs(args[0]);
      break;
    default:
      console.log(`Usage:
  npm run fs -- collections
  npm run fs -- list <collection> [limit]
  npm run fs -- get <collection>/<id>
  npm run fs -- count <collection>`);
      process.exit(cmd ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
