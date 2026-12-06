/**
 * FAHEEM AI — Safe Read-Only Firestore Local Backup Script (v2)
 * ES Modules Compatible (.mjs)
 * 
 * Project ID: cogent-epoch-4drm3
 * Database ID: ai-studio-faheemai-ecbbeec8-2fc0-4d6b-8b5c-bce3a050a510
 * 
 * STRICTLY READ-ONLY. Zero writes, zero deletions, no rules changes.
 */

import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, getDoc, doc, getDocFromServer, getDocsFromServer } from 'firebase/firestore';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load configuration from firebase-applet-config.json safely
let config = {};
try {
  const rawConfig = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf-8');
  config = JSON.parse(rawConfig);
} catch (err) {
  console.error('[Backup Error] Could not read firebase-applet-config.json:', err.message);
  process.exit(1);
}

const DATABASE_ID = config.firestoreDatabaseId || 'ai-studio-faheemai-ecbbeec8-2fc0-4d6b-8b5c-bce3a050a510';
const COLLECTIONS = [
  'admins',
  'assignments',
  'attempts',
  'enrollments',
  'students',
  'texts_easy',
  'texts_medium',
  'texts_hard'
];

/**
 * Recursively serialize Firestore native types (Timestamp, GeoPoint, DocumentReference, Bytes)
 */
function serializeValue(val) {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return val.toISOString();
  // Firestore Timestamp object check
  if (typeof val.toDate === 'function') {
    return val.toDate().toISOString();
  }
  // Firestore GeoPoint check
  if (typeof val.latitude === 'number' && typeof val.longitude === 'number') {
    return { _type: 'GeoPoint', latitude: val.latitude, longitude: val.longitude };
  }
  // Firestore DocumentReference check
  if (val.path && typeof val.path === 'string' && val.firestore) {
    return { _type: 'DocumentReference', path: val.path };
  }
  // Uint8Array / Bytes check
  if (val instanceof Uint8Array || (val.buffer && val.byteLength !== undefined)) {
    return { _type: 'Bytes', base64: Buffer.from(val).toString('base64') };
  }
  if (Array.isArray(val)) {
    return val.map(serializeValue);
  }
  if (typeof val === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = serializeValue(v);
    }
    return out;
  }
  return val;
}

function computeSha256(filePath) {
  const fileBuffer = fs.readFileSync(filePath);
  const hashSum = crypto.createHash('sha256');
  hashSum.update(fileBuffer);
  return hashSum.digest('hex');
}

async function runBackup() {
  console.log('==================================================');
  console.log('   FAHEEM AI — SAFE READ-ONLY FIRESTORE BACKUP');
  console.log('==================================================');
  console.log(`Project ID: ${config.projectId}`);
  console.log(`Database ID: ${DATABASE_ID}`);

  const app = initializeApp({
    apiKey: config.apiKey,
    authDomain: config.authDomain,
    projectId: config.projectId,
    storageBucket: config.storageBucket,
    messagingSenderId: config.messagingSenderId,
    appId: config.appId
  });

  const db = getFirestore(app, DATABASE_ID);

  // Save backup in an independent directory outside the repository workspace
  const parentDir = path.resolve(__dirname, '..');
  const backupFolderName = `faheem_backup_${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const backupDir = path.join(parentDir, backupFolderName);

  try {
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
  } catch (err) {
    console.error('[Backup Error] Failed to create backup directory outside workspace:', err.message);
    process.exit(1);
  }

  const summary = {
    timestamp: new Date().toISOString(),
    projectId: config.projectId,
    databaseId: DATABASE_ID,
    collections: {},
    totalDocuments: 0,
    successCount: 0,
    failureCount: 0,
    status: 'PENDING'
  };

  let hasFailure = false;

  for (const colName of COLLECTIONS) {
    try {
      console.log(`\n[Reading Server] Collection: "${colName}"...`);
      const colRef = collection(db, colName);
      
      // Read directly from server as requested
      const snapshot = await getDocsFromServer(colRef);
      
      const docs = [];
      snapshot.forEach(docSnap => {
        docs.push({
          id: docSnap.id,
          path: docSnap.ref.path,
          data: serializeValue(docSnap.data())
        });
      });

      const filePath = path.join(backupDir, `${colName}.json`);
      const fileContent = JSON.stringify(docs, null, 2);
      fs.writeFileSync(filePath, fileContent, 'utf-8');

      const checksum = computeSha256(filePath);
      
      summary.collections[colName] = {
        count: docs.length,
        status: 'SUCCESS',
        sha256: checksum,
        filePath: `${colName}.json`
      };
      summary.totalDocuments += docs.length;
      summary.successCount += 1;
      console.log(`-> SUCCESS: Exported ${docs.length} documents. SHA-256: ${checksum.slice(0, 16)}...`);
    } catch (err) {
      hasFailure = true;
      summary.collections[colName] = {
        count: 0,
        status: 'FAILED',
        error: err.message
      };
      summary.failureCount += 1;
      console.error(`-> FAILED to read collection "${colName}":`, err.message);
      console.log('   (Note: If due to AI Studio Starter Tier permissions or unauthenticated session, export of this collection is restricted by Firestore rules without attempting to bypass).');
    }
  }

  summary.status = hasFailure ? 'FAILED' : 'SUCCESS';

  const summaryPath = path.join(backupDir, '_backup_summary.json');
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');

  console.log('\n==================================================');
  console.log('   BACKUP EXECUTION SUMMARY');
  console.log('==================================================');
  console.log(`Total Successful Collections: ${summary.successCount}`);
  console.log(`Total Failed Collections: ${summary.failureCount}`);
  console.log(`Total Exported Documents: ${summary.totalDocuments}`);
  console.log(`Backup Directory: ${backupDir}`);
  console.log(`Overall Status: ${summary.status}`);
  console.log('==================================================');

  // Terminate Firebase app cleanly
  try {
    const { deleteApp } = await import('firebase/app');
    await deleteApp(app);
    console.log('[Firebase] Connection closed successfully.');
  } catch {
    /* ignore cleanup warnings */
  }

  if (hasFailure) {
    console.error('\n[WARNING] Backup completed with failures. Status is NOT success.');
    process.exit(1);
  }
}

runBackup().catch((err) => {
  console.error('[Fatal Error]', err);
  process.exit(1);
});
