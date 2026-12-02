import { initializeApp } from 'firebase/app';
import {
    getAuth,
    GoogleAuthProvider,
    signInWithPopup,
    signOut,
    onAuthStateChanged,
    User,
} from 'firebase/auth';
import {
    getFirestore,
    doc,
    getDocFromServer,
    collection,
    query,
    where,
    orderBy,
    getDocs,
    setDoc,
    deleteDoc,
    serverTimestamp,
    Timestamp,
} from 'firebase/firestore';
import {
    NetworkNode,
    NetworkLink,
    ProtocolType,
    QueueAlgorithm,
    RoutingAlgorithm,
} from '../sim/types';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export enum OperationType {
    CREATE = 'create',
    UPDATE = 'update',
    DELETE = 'delete',
    LIST = 'list',
    GET = 'get',
    WRITE = 'write',
}

export interface FirestoreErrorInfo {
    error: string;
    operationType: OperationType;
    path: string | null;
    authInfo: {
        userId?: string | null;
        email?: string | null;
        emailVerified?: boolean | null;
        isAnonymous?: boolean | null;
        tenantId?: string | null;
        providerInfo?: {
            providerId?: string | null;
            email?: string | null;
        }[];
    };
}

export function handleFirestoreError(
    error: unknown,
    operationType: OperationType,
    path: string | null,
): never {
    const errInfo: FirestoreErrorInfo = {
        error: error instanceof Error ? error.message : String(error),
        authInfo: {
            userId: auth.currentUser?.uid ?? null,
            email: auth.currentUser?.email ?? null,
            emailVerified: auth.currentUser?.emailVerified ?? null,
            isAnonymous: auth.currentUser?.isAnonymous ?? null,
            tenantId: auth.currentUser?.tenantId ?? null,
            providerInfo:
                auth.currentUser?.providerData?.map((provider) => ({
                    providerId: provider.providerId,
                    email: provider.email,
                })) || [],
        },
        operationType,
        path,
    };
    console.error('Firestore Error:', JSON.stringify(errInfo));
    throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
    try {
        await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
        if (
            error instanceof Error &&
            error.message.includes('the client is offline')
        ) {
            console.error('Please check your Firebase configuration.');
        }
    }
}
void testConnection();

export interface SavedTopologyRecord {
    id: string;
    ownerUid: string;
    name: string;
    description: string;
    globalNoise: number;
    routingAlgorithm: RoutingAlgorithm;
    queueAlgorithm: QueueAlgorithm;
    protocol: ProtocolType;
    nodes: NetworkNode[];
    links: NetworkLink[];
    createdAt?: Timestamp | null;
    updatedAt?: Timestamp | null;
}

export async function signInWithGoogle(): Promise<User> {
    const cred = await signInWithPopup(auth, googleAuthProvider);
    return cred.user;
}

export async function signOutUser(): Promise<void> {
    await signOut(auth);
}

export function subscribeAuth(cb: (user: User | null) => void): () => void {
    return onAuthStateChanged(auth, cb);
}

export async function listUserTopologies(
    uid: string,
): Promise<SavedTopologyRecord[]> {
    const path = 'topologies';
    try {
        const q = query(
            collection(db, path),
            where('ownerUid', '==', uid),
            orderBy('updatedAt', 'desc'),
        );
        const snap = await getDocs(q);
        return snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SavedTopologyRecord, 'id'>),
        }));
    } catch (error) {
        handleFirestoreError(error, OperationType.LIST, path);
    }
}

export async function saveUserTopology(payload: {
    id?: string;
    name: string;
    description: string;
    globalNoise: number;
    routingAlgorithm: RoutingAlgorithm;
    queueAlgorithm: QueueAlgorithm;
    protocol: ProtocolType;
    nodes: NetworkNode[];
    links: NetworkLink[];
}): Promise<string> {
    const user = auth.currentUser;
    if (!user) {
        throw new Error('Authentication required to save topologies.');
    }

    const sanitizedId =
        payload.id && /^[a-zA-Z0-9_-]{1,128}$/.test(payload.id)
            ? payload.id
            : `topo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const docPath = `topologies/${sanitizedId}`;
    const docRef = doc(db, 'topologies', sanitizedId);

    const safeNodes = payload.nodes.slice(0, 50).map((n) => ({ ...n }));
    const safeLinks = payload.links.slice(0, 120).map((l) => ({ ...l }));

    try {
        const isUpdate = Boolean(payload.id);
        if (isUpdate) {
            await setDoc(
                docRef,
                {
                    ownerUid: user.uid,
                    name:
                        payload.name.trim().slice(0, 80) || 'Untitled Topology',
                    description: payload.description.trim().slice(0, 240),
                    globalNoise: Math.max(
                        0,
                        Math.min(100, Number(payload.globalNoise)),
                    ),
                    routingAlgorithm: payload.routingAlgorithm,
                    queueAlgorithm: payload.queueAlgorithm,
                    protocol: payload.protocol,
                    nodes: safeNodes,
                    links: safeLinks,
                    updatedAt: serverTimestamp(),
                },
                { merge: true },
            );
        } else {
            await setDoc(docRef, {
                ownerUid: user.uid,
                name: payload.name.trim().slice(0, 80) || 'Untitled Topology',
                description: payload.description.trim().slice(0, 240),
                globalNoise: Math.max(
                    0,
                    Math.min(100, Number(payload.globalNoise)),
                ),
                routingAlgorithm: payload.routingAlgorithm,
                queueAlgorithm: payload.queueAlgorithm,
                protocol: payload.protocol,
                nodes: safeNodes,
                links: safeLinks,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        }
        return sanitizedId;
    } catch (error) {
        handleFirestoreError(
            error,
            payload.id ? OperationType.UPDATE : OperationType.CREATE,
            docPath,
        );
    }
}

export async function deleteUserTopology(id: string): Promise<void> {
    const docPath = `topologies/${id}`;
    try {
        await deleteDoc(doc(db, 'topologies', id));
    } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, docPath);
    }
}
