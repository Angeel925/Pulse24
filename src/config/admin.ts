import { User } from 'firebase/auth';
import { UserRole } from '../types';

/**
 * Bootstrap owner email for initial admin provisioning.
 * Real authorization checks `role == "admin"` stored in `/users/{uid}`
 * (plus the verified bootstrap owner) inside `firestore.rules`.
 */
export const ADMIN_EMAIL = 'guariqueangel@gmail.com';

export function isBootstrapAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

export function isAdminUser(
  user: User | null | undefined,
  profileRole?: UserRole | null,
): boolean {
  if (!user || !user.emailVerified) return false;
  if (profileRole === 'admin') return true;
  return isBootstrapAdminEmail(user.email);
}
