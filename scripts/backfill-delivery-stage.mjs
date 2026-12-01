#!/usr/bin/env node
/** One-time: set deliveryStage on legacy orders that are missing it. */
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
  console.error('Missing serviceAccount.json');
  process.exit(1);
}

const sa = JSON.parse(readFileSync(keyPath, 'utf8'));
if (!getApps().length) initializeApp({ credential: cert(sa), projectId: sa.project_id });
const db = getFirestore();

const snap = await db.collection('orders').get();
let updated = 0;
for (const d of snap.docs) {
  const data = d.data();
  if (data.deliveryStage) continue;
  const stage = data.deliveryStatus === 'Delivered' ? 'Delivery' : 'Order';
  await d.ref.update({ deliveryStage: stage, updatedAt: Date.now() });
  updated += 1;
  console.log(d.id, data.customerName || '', '->', stage);
}
console.log('Updated', updated, 'order(s)');
