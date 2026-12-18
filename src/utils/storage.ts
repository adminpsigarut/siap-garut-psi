import {
  ExportOptions,
  ExtractedRecord,
  OrganizationItem,
  PengurusItem,
  UploadedDocument,
} from '../types';

const DB_NAME = 'dokumensheet_persistent_db';
const DB_VERSION = 1;
const STORE_RECORDS = 'records';
const STORE_DOCUMENTS = 'documents';
const STORE_META = 'meta';

interface StoredDocumentRow {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: UploadedDocument['kind'];
  pageCount: number;
  status: UploadedDocument['status'];
  errorMessage?: string;
  documentSummary?: string;
  uploadedAt: number;
  textPreview?: string;
  remoteUrl?: string;
  isSample?: boolean;
  blob?: Blob;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_RECORDS)) {
        db.createObjectStore(STORE_RECORDS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DOCUMENTS)) {
        db.createObjectStore(STORE_DOCUMENTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Gagal membuka IndexedDB.'));
  });
}

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaksi IndexedDB dibatalkan.'));
  });
}

export interface PersistedWorkspaceState {
  hasInitialized: boolean;
  records: ExtractedRecord[];
  documents: UploadedDocument[];
  options: Partial<ExportOptions> | null;
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
}

export async function loadPersistedWorkspace(): Promise<PersistedWorkspaceState> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_RECORDS, STORE_DOCUMENTS, STORE_META], 'readonly');

    const [rawRecords, rawDocs, initRow, optRow, orgRow, pengurusRow] = await Promise.all([
      requestToPromise<ExtractedRecord[]>(tx.objectStore(STORE_RECORDS).getAll()),
      requestToPromise<StoredDocumentRow[]>(tx.objectStore(STORE_DOCUMENTS).getAll()),
      requestToPromise<{ key: string; value: boolean } | undefined>(
        tx.objectStore(STORE_META).get('hasInitialized')
      ),
      requestToPromise<{ key: string; value: Partial<ExportOptions> } | undefined>(
        tx.objectStore(STORE_META).get('exportOptions')
      ),
      requestToPromise<{ key: string; value: OrganizationItem[] } | undefined>(
        tx.objectStore(STORE_META).get('organizations')
      ),
      requestToPromise<{ key: string; value: PengurusItem[] } | undefined>(
        tx.objectStore(STORE_META).get('pengurus')
      ),
    ]);

    const restoredDocs: UploadedDocument[] = (rawDocs || [])
      .sort((a, b) => a.uploadedAt - b.uploadedAt)
      .map((row) => {
        const fileObj = row.blob
          ? new File([row.blob], row.name, {
              type: row.mimeType || row.blob.type || 'application/octet-stream',
            })
          : undefined;
        const objectUrl =
          row.kind === 'image' && fileObj ? URL.createObjectURL(fileObj) : undefined;
        // If page reloaded mid-processing, keep as queued so extraction resumes automatically
        const restoredStatus =
          row.status === 'processing' || row.status === 'queued' ? 'queued' : row.status;
        return {
          id: row.id,
          name: row.name,
          mimeType: row.mimeType,
          size: row.size,
          kind: row.kind,
          pageCount: row.pageCount,
          status: restoredStatus,
          errorMessage:
            row.status === 'processing' || row.status === 'queued'
              ? undefined
              : row.errorMessage,
          documentSummary: row.documentSummary,
          uploadedAt: row.uploadedAt,
          sourceFile: fileObj,
          objectUrl: objectUrl || (row.kind === 'image' ? row.remoteUrl : undefined),
          textPreview: row.textPreview,
          remoteUrl: row.remoteUrl,
          isSample: row.isSample,
        };
      });

    db.close();
    return {
      hasInitialized:
        Boolean(initRow?.value) ||
        restoredDocs.length > 0 ||
        (rawRecords || []).length > 0 ||
        (orgRow?.value || []).length > 0,
      records: rawRecords || [],
      documents: restoredDocs,
      options: optRow?.value ?? null,
      organizations: Array.isArray(orgRow?.value) ? orgRow.value : [],
      pengurus: Array.isArray(pengurusRow?.value) ? pengurusRow.value : [],
    };
  } catch {
    return {
      hasInitialized: false,
      records: [],
      documents: [],
      options: null,
      organizations: [],
      pengurus: [],
    };
  }
}

export async function savePersistedRecords(records: ExtractedRecord[]): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_RECORDS, STORE_META], 'readwrite');
    const store = tx.objectStore(STORE_RECORDS);
    store.clear();
    for (const rec of records) {
      store.put(rec);
    }
    tx.objectStore(STORE_META).put({ key: 'hasInitialized', value: true });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function savePersistedDocument(doc: UploadedDocument): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_DOCUMENTS, STORE_META], 'readwrite');
    const blob: Blob | undefined =
      doc.sourceFile instanceof Blob
        ? doc.sourceFile
        : doc.arrayBuffer
          ? new Blob([doc.arrayBuffer], { type: doc.mimeType })
          : undefined;

    const row: StoredDocumentRow = {
      id: doc.id,
      name: doc.name,
      mimeType: doc.mimeType,
      size: doc.size,
      kind: doc.kind,
      pageCount: doc.pageCount,
      status: doc.status,
      errorMessage: doc.errorMessage,
      documentSummary: doc.documentSummary,
      uploadedAt: doc.uploadedAt,
      textPreview: doc.textPreview,
      remoteUrl: doc.remoteUrl,
      isSample: doc.isSample,
      blob,
    };
    tx.objectStore(STORE_DOCUMENTS).put(row);
    tx.objectStore(STORE_META).put({ key: 'hasInitialized', value: true });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore storage errors gracefully
  }
}

export async function savePersistedDocumentsBatch(docs: UploadedDocument[]): Promise<void> {
  if (docs.length === 0) return;
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_DOCUMENTS, STORE_META], 'readwrite');
    const store = tx.objectStore(STORE_DOCUMENTS);
    for (const doc of docs) {
      const blob: Blob | undefined =
        doc.sourceFile instanceof Blob
          ? doc.sourceFile
          : doc.arrayBuffer
            ? new Blob([doc.arrayBuffer], { type: doc.mimeType })
            : undefined;
      const row: StoredDocumentRow = {
        id: doc.id,
        name: doc.name,
        mimeType: doc.mimeType,
        size: doc.size,
        kind: doc.kind,
        pageCount: doc.pageCount,
        status: doc.status,
        errorMessage: doc.errorMessage,
        documentSummary: doc.documentSummary,
        uploadedAt: doc.uploadedAt,
        textPreview: doc.textPreview,
        remoteUrl: doc.remoteUrl,
        isSample: doc.isSample,
        blob,
      };
      store.put(row);
    }
    tx.objectStore(STORE_META).put({ key: 'hasInitialized', value: true });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function deletePersistedDocument(docId: string): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_DOCUMENTS], 'readwrite');
    tx.objectStore(STORE_DOCUMENTS).delete(docId);
    await txDone(tx);
    db.close();
  } catch {
    // Ignore
  }
}

export async function savePersistedOptions(options: ExportOptions): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_META], 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'exportOptions', value: options });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore
  }
}

export async function savePersistedOrganizations(
  organizations: OrganizationItem[]
): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_META], 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'organizations', value: organizations });
    tx.objectStore(STORE_META).put({ key: 'hasInitialized', value: true });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore
  }
}

export async function savePersistedPengurus(pengurus: PengurusItem[]): Promise<void> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_META], 'readwrite');
    tx.objectStore(STORE_META).put({ key: 'pengurus', value: pengurus });
    tx.objectStore(STORE_META).put({ key: 'hasInitialized', value: true });
    await txDone(tx);
    db.close();
  } catch {
    // Ignore
  }
}

export async function exportStoredDocumentRows(): Promise<StoredDocumentRow[]> {
  try {
    const db = await openDatabase();
    const tx = db.transaction([STORE_DOCUMENTS], 'readonly');
    const rows = await requestToPromise<StoredDocumentRow[]>(
      tx.objectStore(STORE_DOCUMENTS).getAll()
    );
    db.close();
    return (rows || []).sort((a, b) => a.uploadedAt - b.uploadedAt);
  } catch {
    return [];
  }
}

export async function clearPersistedWorkspace(defaultOptions: ExportOptions): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_RECORDS, STORE_DOCUMENTS, STORE_META], 'readwrite');
  tx.objectStore(STORE_RECORDS).clear();
  tx.objectStore(STORE_DOCUMENTS).clear();
  const metaStore = tx.objectStore(STORE_META);
  metaStore.put({ key: 'organizations', value: [] });
  metaStore.put({ key: 'pengurus', value: [] });
  metaStore.put({ key: 'exportOptions', value: defaultOptions });
  // Keep hasInitialized = true so sample PDF is NOT re-seeded after an intentional full reset
  metaStore.put({ key: 'hasInitialized', value: true });
  await txDone(tx);
  db.close();
}

export async function restorePersistedWorkspace(payload: {
  records: ExtractedRecord[];
  documents: UploadedDocument[];
  organizations: OrganizationItem[];
  pengurus: PengurusItem[];
  options: ExportOptions;
}): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction([STORE_RECORDS, STORE_DOCUMENTS, STORE_META], 'readwrite');

  const recStore = tx.objectStore(STORE_RECORDS);
  recStore.clear();
  for (const rec of payload.records) {
    recStore.put(rec);
  }

  const docStore = tx.objectStore(STORE_DOCUMENTS);
  docStore.clear();
  for (const doc of payload.documents) {
    const blob: Blob | undefined =
      doc.sourceFile instanceof Blob
        ? doc.sourceFile
        : doc.arrayBuffer
          ? new Blob([doc.arrayBuffer], { type: doc.mimeType })
          : undefined;
    const row: StoredDocumentRow = {
      id: doc.id,
      name: doc.name,
      mimeType: doc.mimeType,
      size: doc.size,
      kind: doc.kind,
      pageCount: doc.pageCount,
      status: doc.status,
      errorMessage: doc.errorMessage,
      documentSummary: doc.documentSummary,
      uploadedAt: doc.uploadedAt,
      textPreview: doc.textPreview,
      remoteUrl: doc.remoteUrl,
      isSample: doc.isSample,
      blob,
    };
    docStore.put(row);
  }

  const metaStore = tx.objectStore(STORE_META);
  metaStore.put({ key: 'organizations', value: payload.organizations });
  metaStore.put({ key: 'pengurus', value: payload.pengurus });
  metaStore.put({ key: 'exportOptions', value: payload.options });
  metaStore.put({ key: 'hasInitialized', value: true });

  await txDone(tx);
  db.close();
}

