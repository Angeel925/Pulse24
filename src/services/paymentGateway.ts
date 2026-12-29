import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { CurrencyCode } from '../types';

export type PaymentGatewayMode = 'simulation' | 'live';

export interface GatewayChargeRequest {
  paymentId: string;
  reference: string;
  amount: number;
  currency: Extract<CurrencyCode, 'USD'>;
  adTitle: string;
  ownerId: string;
}

export interface GatewayChargeResult {
  paymentId: string;
  reference: string;
  provider: string;
  mode: PaymentGatewayMode;
  status: 'paid';
}

/**
 * Pluggable payment gateway adapter interface.
 * To connect Stripe Checkout or MercadoPago in production:
 * 1. Implement this interface calling your server endpoint (which creates the Checkout Session).
 * 2. Mark `/payments/{paymentId}` as `'paid'` from the verified webhook handler.
 * 3. Export the live adapter as `activePaymentGateway`.
 */
export interface PaymentGatewayAdapter {
  readonly mode: PaymentGatewayMode;
  readonly providerName: string;
  readonly displayLabel: string;
  processPayment: (request: GatewayChargeRequest) => Promise<GatewayChargeResult>;
}

/**
 * Simulation/test adapter used while no live PSP webhook is configured.
 * Transitions `/payments/{paymentId}` from `'pending'` -> `'paid'` with serverTimestamp(),
 * which is validated by `firestore.rules`.
 */
export const simulatedPaymentGateway: PaymentGatewayAdapter = {
  mode: 'simulation',
  providerName: 'pulso24_simulator',
  displayLabel: 'Modo simulación (listo para Stripe / MercadoPago)',

  async processPayment(request: GatewayChargeRequest): Promise<GatewayChargeResult> {
    const path = `payments/${request.paymentId}`;
    const paymentRef = doc(db, 'payments', request.paymentId);

    try {
      const snap = await getDoc(paymentRef);
      if (!snap.exists()) {
        throw new Error('Orden de pago no encontrada.');
      }

      const data = snap.data() as Record<string, unknown>;
      if (data.ownerId !== request.ownerId) {
        throw new Error('No tienes permiso para procesar esta orden de pago.');
      }

      if (data.status === 'pending') {
        await updateDoc(paymentRef, {
          status: 'paid',
          paidAt: serverTimestamp(),
        });
      } else if (data.status === 'consumed') {
        throw new Error('Esta orden de pago ya fue utilizada.');
      }

      return {
        paymentId: request.paymentId,
        reference: request.reference,
        provider: this.providerName,
        mode: this.mode,
        status: 'paid',
      };
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('Orden de pago') ||
          error.message.includes('No tienes permiso') ||
          error.message.includes('ya fue utilizada'))
      ) {
        throw error;
      }
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  },
};

export const activePaymentGateway: PaymentGatewayAdapter = simulatedPaymentGateway;
