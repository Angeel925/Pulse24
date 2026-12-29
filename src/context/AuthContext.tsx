import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  Timestamp,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
} from '../lib/firebase';
import { extractFriendlyFirestoreError } from '../lib/firebaseErrors';
import { isBootstrapAdminEmail } from '../config/admin';
import { UserRole } from '../types';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  hasUsedFreeAd: boolean;
  lastAdSubmittedAt: number | null;
  defaultAdvertiserName: string;
  defaultWhatsapp: string;
  role: UserRole;
  suspended: boolean;
}

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfile | null;
  loadingProfile: boolean;
  profileError: string | null;
  retryLoadProfile: () => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshVerificationState: () => Promise<boolean>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Deduplicates concurrent profile creation calls (e.g., signInWithPopup + onAuthStateChanged)
const inFlightProfileEnsures = new Map<string, Promise<void>>();

function mapUserDoc(uid: string, data: Record<string, unknown>): UserProfile {
  const lastTs = data.lastAdSubmittedAt;
  const lastMs =
    lastTs instanceof Timestamp
      ? lastTs.toMillis()
      : typeof lastTs === 'number'
        ? lastTs
        : null;

  const roleRaw = String(data.role ?? 'user');
  const role: UserRole = roleRaw === 'admin' ? 'admin' : 'user';

  return {
    uid,
    email: typeof data.email === 'string' ? data.email : '',
    displayName: typeof data.displayName === 'string' ? data.displayName : '',
    hasUsedFreeAd: Boolean(data.hasUsedFreeAd),
    lastAdSubmittedAt: lastMs,
    defaultAdvertiserName:
      typeof data.defaultAdvertiserName === 'string' ? data.defaultAdvertiserName : '',
    defaultWhatsapp: typeof data.defaultWhatsapp === 'string' ? data.defaultWhatsapp : '',
    role,
    suspended: Boolean(data.suspended),
  };
}

/**
 * Atomically ensures `/users/{uid}` exists in Firestore with initial
 * `hasUsedFreeAd: false` and `lastAdSubmittedAt: null`.
 * Uses `runTransaction` + in-flight deduplication so concurrent login/effect calls
 * never race `setDoc` or trigger permission-denied errors on existing accounts.
 */
async function ensureUserProfileDocument(firebaseUser: User, explicitName?: string) {
  const uid = firebaseUser.uid;
  const existingPromise = inFlightProfileEnsures.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const ref = doc(db, 'users', uid);
  const promise = runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) return;

    const displayName = (
      explicitName?.trim() ||
      firebaseUser.displayName?.trim() ||
      firebaseUser.email?.split('@')[0] ||
      'Anunciante'
    ).slice(0, 80);

    const isBootstrap = isBootstrapAdminEmail(firebaseUser.email) && firebaseUser.emailVerified;

    tx.set(ref, {
      uid,
      email: (firebaseUser.email || '').slice(0, 200),
      displayName,
      hasUsedFreeAd: false,
      lastAdSubmittedAt: null,
      defaultAdvertiserName: displayName.slice(0, 40),
      defaultWhatsapp: '',
      role: isBootstrap ? 'admin' : 'user',
      suspended: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }).finally(() => {
    inFlightProfileEnsures.delete(uid);
  });

  inFlightProfileEnsures.set(uid, promise);
  return promise;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileReloadNonce, setProfileReloadNonce] = useState(0);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setLoadingProfile(false);
        setProfileError(null);
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!authReady || !uid || !user) return;

    let cancelled = false;
    setLoadingProfile(true);
    setProfileError(null);
    const ref = doc(db, 'users', uid);

    void ensureUserProfileDocument(user).catch((err) => {
      if (cancelled) return;
      console.error('Failed ensuring user profile:', err);
      setProfileError(extractFriendlyFirestoreError(err));
      setLoadingProfile(false);
    });

    const unsubscribe = onSnapshot(
      ref,
      (snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          setProfile(mapUserDoc(uid, snap.data() as Record<string, unknown>));
          setProfileError(null);
          setLoadingProfile(false);
        }
      },
      (error) => {
        if (cancelled) return;
        console.error('Error listening to user profile:', error);
        setProfileError(extractFriendlyFirestoreError(error));
        setLoadingProfile(false);
      },
    );

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [authReady, uid, profileReloadNonce]);

  const retryLoadProfile = useCallback(() => {
    setProfileReloadNonce((n) => n + 1);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    await ensureUserProfileDocument(cred.user);
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    await ensureUserProfileDocument(cred.user);
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const trimmedName = displayName.trim().slice(0, 80);
      if (trimmedName) {
        await updateProfile(cred.user, { displayName: trimmedName });
      }
      await ensureUserProfileDocument(cred.user, trimmedName);
      try {
        await sendEmailVerification(cred.user);
      } catch {
        // Non-blocking: user can resend verification later
      }
    },
    [],
  );

  const resendVerificationEmail = useCallback(async () => {
    if (!auth.currentUser) return;
    await sendEmailVerification(auth.currentUser);
  }, []);

  const refreshVerificationState = useCallback(async () => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    setUser(auth.currentUser);
    return Boolean(auth.currentUser.emailVerified);
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        profile,
        loadingProfile,
        profileError,
        retryLoadProfile,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resendVerificationEmail,
        refreshVerificationState,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de AuthProvider.');
  }
  return ctx;
}
