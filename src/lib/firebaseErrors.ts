export function mapAuthErrorToSpanish(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-email':
      return 'El correo electrónico no tiene un formato válido.';
    case 'auth/user-disabled':
      return 'Esta cuenta ha sido deshabilitada.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Correo o contraseña incorrectos.';
    case 'auth/email-already-in-use':
      return 'Ya existe una cuenta registrada con ese correo.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de acceso con Google antes de completar el inicio.';
    case 'auth/cancelled-popup-request':
      return 'Se canceló la solicitud de acceso. Inténtalo de nuevo.';
    case 'auth/popup-blocked':
      return 'Tu navegador bloqueó la ventana emergente de Google. Permite ventanas emergentes e intenta de nuevo.';
    case 'auth/operation-not-allowed':
      return 'El acceso con correo/contraseña aún no está activado en Firebase Console. Actívalo en Authentication → Sign-in method o usa Google.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos seguidos. Espera unos minutos antes de reintentar.';
    case 'auth/network-request-failed':
      return 'Error de conexión con Firebase. Verifica tu red.';
    default:
      return error instanceof Error ? error.message : 'No se pudo iniciar sesión.';
  }
}

export function extractFriendlyFirestoreError(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Ocurrió un error inesperado al guardar en Firestore.';
  }

  // Try parsing structured FirestoreErrorInfo thrown by handleFirestoreError
  try {
    const parsed = JSON.parse(error.message) as { error?: string };
    const inner = parsed.error ?? error.message;
    if (inner.includes('permission-denied') || inner.includes('Missing or insufficient permissions')) {
      return 'La operación fue rechazada por las reglas de seguridad (verifica que tu correo esté verificado, el enfriamiento de 72h y el pago).';
    }
    if (inner.includes('Quota exceeded')) {
      return 'Se alcanzó la cuota diaria gratuita de Firestore. Se restablece a medianoche (hora del Pacífico).';
    }
    return inner;
  } catch {
    if (error.message.includes('permission-denied') || error.message.includes('Missing or insufficient permissions')) {
      return 'La operación fue rechazada por las reglas de seguridad de Firestore.';
    }
    return error.message;
  }
}
