import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { SPRITES } from './spriteAtlas';
import { createDefaultCustomStage, sanitizeStageData, STAGE_COLS } from './stagePresets';
import {
  CustomEnemySpawn,
  CustomGroundPlacement,
  CustomStageData,
  SpriteOverridesMap,
} from './types';

export const CUSTOM_STAGE_DOC_ID = 'custom_main';

const DATA_URL_PNG_REGEX = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;

export async function ensureUserAccount(user: User): Promise<void> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        displayName: (user.displayName || 'Player').slice(0, 100),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudSprites(uid: string): Promise<SpriteOverridesMap> {
  const path = `users/${uid}/sprites`;
  try {
    const q = query(collection(db, 'users', uid, 'sprites'), where('ownerId', '==', uid));
    let snap;
    try {
      snap = await getDocsFromServer(q);
    } catch (serverErr) {
      const msg = serverErr instanceof Error ? serverErr.message : String(serverErr);
      if (msg.includes('offline') || msg.includes('unavailable')) {
        snap = await getDocs(q);
      } else {
        throw serverErr;
      }
    }
    const result: SpriteOverridesMap = {};
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      const tileId = Number(data.tileId);
      if (
        Number.isInteger(tileId) &&
        tileId >= 0 &&
        tileId < 255 &&
        typeof data.dataUrl === 'string' &&
        DATA_URL_PNG_REGEX.test(data.dataUrl)
      ) {
        result[tileId] = data.dataUrl;
      }
    });
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudSprite(
  uid: string,
  tileId: number,
  dataUrl: string
): Promise<void> {
  if (!Number.isInteger(tileId) || tileId < 0 || tileId >= 255) {
    throw new Error('Invalid sprite tileId');
  }
  if (!DATA_URL_PNG_REGEX.test(dataUrl) || dataUrl.length < 24 || dataUrl.length > 16384) {
    throw new Error('Sprite PNG data exceeds allowed constraints');
  }

  const spriteId = String(tileId);
  const path = `users/${uid}/sprites/${spriteId}`;
  const ref = doc(db, 'users', uid, 'sprites', spriteId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        dataUrl,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        tileId,
        dataUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudSprite(uid: string, tileId: number): Promise<void> {
  const spriteId = String(tileId);
  const path = `users/${uid}/sprites/${spriteId}`;
  const ref = doc(db, 'users', uid, 'sprites', spriteId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await deleteDoc(ref);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllCloudSprites(uid: string): Promise<void> {
  const path = `users/${uid}/sprites`;
  try {
    const q = query(collection(db, 'users', uid, 'sprites'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      const slice = docs.slice(i, i + 400);
      for (const d of slice) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadCloudStage(uid: string): Promise<CustomStageData | null> {
  const path = `users/${uid}/stages/${CUSTOM_STAGE_DOC_ID}`;
  const ref = doc(db, 'users', uid, 'stages', CUSTOM_STAGE_DOC_ID);
  try {
    let snap;
    try {
      snap = await getDocFromServer(ref);
    } catch (serverErr) {
      const msg = serverErr instanceof Error ? serverErr.message : String(serverErr);
      if (msg.includes('offline') || msg.includes('unavailable')) {
        snap = await getDoc(ref);
      } else {
        throw serverErr;
      }
    }
    if (!snap.exists()) return null;
    const data = snap.data();
    const totalRows = Number(data.totalRows) || 108;
    const flatTiles = Array.isArray(data.tiles) ? data.tiles : [];
    const rows: number[][] = [];
    for (let r = 0; r < totalRows; r++) {
      const row: number[] = [];
      for (let c = 0; c < STAGE_COLS; c++) {
        const val = Number(flatTiles[r * STAGE_COLS + c]);
        row.push(Number.isInteger(val) && val >= 0 ? val : SPRITES.TILE_VOID);
      }
      rows.push(row);
    }
    return sanitizeStageData({
      version: Number(data.version) || 1,
      enabled: Boolean(data.enabled),
      totalRows,
      rows,
      groundTargets: Array.isArray(data.groundTargets) ? data.groundTargets : [],
      enemySpawns: Array.isArray(data.enemySpawns) ? data.enemySpawns : [],
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudStage(uid: string, stage: CustomStageData): Promise<void> {
  const safe = sanitizeStageData(stage) ?? createDefaultCustomStage(Boolean(stage?.enabled));
  const clampedRows = Math.min(200, Math.max(16, safe.totalRows));
  const tiles: number[] = [];
  for (let r = 0; r < clampedRows; r++) {
    const row = safe.rows[r] || [];
    for (let c = 0; c < STAGE_COLS; c++) {
      const val = Number(row[c]);
      tiles.push(Number.isInteger(val) && val >= 0 ? val : SPRITES.TILE_VOID);
    }
  }

  const groundTargets = safe.groundTargets
    .filter((gt: CustomGroundPlacement) => gt.row >= 0 && gt.row < clampedRows)
    .slice(0, 400)
    .map((gt: CustomGroundPlacement) => ({
      row: gt.row,
      col: gt.col,
      kind: gt.kind,
    }));

  const enemySpawns = safe.enemySpawns
    .filter((sp: CustomEnemySpawn) => sp.row >= 0 && sp.row < clampedRows)
    .slice(0, 400)
    .map((sp: CustomEnemySpawn) => ({
      id: sp.id,
      row: sp.row,
      col: sp.col,
      kind: sp.kind,
      formation: sp.formation,
    }));

  const path = `users/${uid}/stages/${CUSTOM_STAGE_DOC_ID}`;
  const ref = doc(db, 'users', uid, 'stages', CUSTOM_STAGE_DOC_ID);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        version: safe.version,
        enabled: safe.enabled,
        totalRows: clampedRows,
        tiles,
        groundTargets,
        enemySpawns,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        version: safe.version,
        enabled: safe.enabled,
        totalRows: clampedRows,
        tiles,
        groundTargets,
        enemySpawns,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
