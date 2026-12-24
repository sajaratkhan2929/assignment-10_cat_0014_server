import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { Payment } from '../models/payment.model.js';
import { Notification } from '../models/notification.model.js';
import { WasteRequest } from '../models/wasteRequest.model.js';
import { ApiError } from '../utils/ApiError.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();
const customerOnly = [requireAuth, requireRole('CUSTOMER')];

const baseUrl = () =>
  env.SSLCOMMERZ_IS_LIVE === 'true'
    ? 'https://securepay.sslcommerz.com'
    : 'https://sandbox.sslcommerz.com';

const credentials = () => {
  if (!env.SSLCOMMERZ_STORE_ID || !env.SSLCOMMERZ_STORE_PASSWORD) {
    throw new ApiError(500, 'SSLCommerz store ID or password is missing in .env');
  }
  return { store_id: env.SSLCOMMERZ_STORE_ID, store_passwd: env.SSLCOMMERZ_STORE_PASSWORD };
};

// Trust only SSLCommerz's validation API, never the posted callback data
const confirmPayment = async (body: Record<string, string>) => {
  const { tran_id: tranId, val_id: valId } = z
    .object({ tran_id: z.string(), val_id: z.string() })
    .parse(body);
  const payment = await Payment.findOne({ sessionId: tranId });
  if (!payment) throw new ApiError(404, 'Payment not found');

  const query = new URLSearchParams({ val_id: valId, format: 'json', ...credentials() });
  const response = await fetch(`${baseUrl()}/validator/api/validationserverAPI.php?${query}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new ApiError(502, 'SSLCommerz validation service is unavailable');

  const result = (await response.json()) as Record<string, string>;
  if (
    !['VALID', 'VALIDATED'].includes(result.status) ||
    result.tran_id !== tranId ||
    result.currency_type !== 'BDT' ||
    !Number.isFinite(Number(result.currency_amount)) ||
    Math.abs(Number(result.currency_amount) - payment.amount) > 0.01
  ) {
    throw new ApiError(400, 'Payment could not be validated');
  }

  // Update the payment and its request in one transaction. This prevents
  // two different SSLCommerz sessions from both being recorded as PAID
  // for the same collection request.
  const session = await Payment.startSession();
  try {
    await session.withTransaction(async () => {
      const currentPayment = await Payment.findById(payment._id).session(session);
      if (!currentPayment) throw new ApiError(404, 'Payment not found');

      // Repeated success/IPN callbacks for the same transaction are idempotent.
      if (currentPayment.status === 'PAID') return;
      if (currentPayment.status !== 'PENDING') {
        throw new ApiError(409, 'Payment is no longer pending');
      }

      // Claim the request first. Only one payment transaction can move it
      // from AWAITING_PAYMENT to PAID.
      const updatedRequest = await WasteRequest.updateOne(
        {
          _id: currentPayment.request,
          status: 'AWAITING_PAYMENT',
          paymentStatus: { $ne: 'PAID' },
        },
        { $set: { status: 'PAID', paymentStatus: 'PAID' } },
        { session },
      );

      if (updatedRequest.modifiedCount !== 1) {
        throw new ApiError(409, 'This collection request has already been paid or is no longer awaiting payment');
      }

      currentPayment.status = 'PAID';
      currentPayment.transactionId = result.bank_tran_id || tranId;
      currentPayment.paidAt = new Date();
      await currentPayment.save({ session });
      await Notification.create(
        [{
          user: currentPayment.customer,
          message: `Payment received: ৳${currentPayment.amount} for ${currentPayment.requestNumber}. Thank you!`,
        }],
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
};

const backToClient = (res: Response, result: string, tranId: unknown) => {
  const query = new URLSearchParams({ result, tran_id: String(tranId ?? '') });
  res.redirect(303, `${env.CLIENT_URL}/dashboard/payment?${query}`);
};

// SSLCommerz posts to these four routes, so they have no login check
router.post(
  '/success',
  catchAsync(async (req, res) => {
    try {
      await confirmPayment(req.body);
      backToClient(res, 'success', req.body.tran_id);
    } catch (error) {
      console.error('Payment validation failed:', error);
      backToClient(res, 'unconfirmed', req.body.tran_id);
    }
  }),
);

const verifyIpnSignature = (body: Record<string, unknown>) => {
  const verifyKey = typeof body.verify_key === 'string' ? body.verify_key : '';
  const verifySign = typeof body.verify_sign === 'string' ? body.verify_sign : '';
  const verifySignSha2 = typeof body.verify_sign_sha2 === 'string' ? body.verify_sign_sha2 : '';
  if (!verifyKey || (!verifySign && !verifySignSha2)) return false;

  const keys = verifyKey.split(',').map((key) => key.trim()).filter(Boolean);
  if (
    new Set(keys).size !== keys.length ||
    !['status', 'tran_id', 'amount', 'currency_type', 'currency_amount', 'store_id'].every((key) =>
      keys.includes(key),
    )
  ) return false;

  const values: Record<string, string> = {};
  for (const key of keys) {
    if (typeof body[key] !== 'string') return false;
    values[key] = body[key] as string;
  }
  values.store_passwd = createHash('md5')
    .update(env.SSLCOMMERZ_STORE_PASSWORD || '')
    .digest('hex');

  const signedPayload = Object.keys(values)
    .sort()
    .map((key) => `${key}=${values[key]}`)
    .join('&');

  const matches = (provided: string, algorithm: 'md5' | 'sha256') => {
    if (!/^[a-f\\d]+$/i.test(provided)) return false;
    const expected = createHash(algorithm).update(signedPayload).digest();
    const received = Buffer.from(provided, 'hex');
    return received.length === expected.length && timingSafeEqual(received, expected);
  };

  return (
    (verifySign ? matches(verifySign, 'md5') : false) ||
    (verifySignSha2 ? matches(verifySignSha2, 'sha256') : false)
  );
};

const markUnsuccessfulIpn = async (body: Record<string, unknown>) => {
  const tranId = typeof body.tran_id === 'string' ? body.tran_id : '';
  const status = typeof body.status === 'string' ? body.status.toUpperCase() : '';
  if (!tranId || !['FAILED', 'CANCELLED', 'EXPIRED', 'UNATTEMPTED'].includes(status)) {
    throw new ApiError(400, 'Unsupported SSLCommerz IPN status');
  }
  if (
    !verifyIpnSignature(body) ||
    body.store_id !== env.SSLCOMMERZ_STORE_ID ||
    body.currency_type !== 'BDT' ||
    !Number.isFinite(Number(body.currency_amount))
  ) {
    throw new ApiError(400, 'SSLCommerz IPN signature or payment details are invalid');
  }

  const payment = await Payment.findOne({ sessionId: tranId });
  if (!payment || Math.abs(Number(body.currency_amount) - payment.amount) > 0.01) {
    throw new ApiError(400, 'SSLCommerz IPN does not match a pending payment');
  }

  const session = await Payment.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await Payment.findById(payment._id).session(session);
      if (!current || current.status !== 'PENDING') return;

      current.status = 'FAILED';
      await current.save({ session });
      await WasteRequest.updateOne(
        { _id: current.request, status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' },
        { $set: { paymentStatus: 'FAILED' } },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
};

router.post(
  '/ipn',
  catchAsync(async (req, res) => {
    const body = req.body as Record<string, unknown>;
    const status = typeof body?.status === 'string' ? body.status.toUpperCase() : '';

    if (status === 'VALID') {
      if (typeof body.val_id !== 'string' || typeof body.tran_id !== 'string') {
        throw new ApiError(400, 'Missing SSLCommerz transaction validation details');
      }
      await confirmPayment(body as Record<string, string>);
    } else {
      await markUnsuccessfulIpn(body);
    }

    res.json({ success: true });
  }),
);

// Fail/cancel callbacks are not trusted on their own. Confirm the transaction
// against SSLCommerz's merchant transaction query API before releasing a
// pending session for retry.
const confirmFailedTransaction = async (tranId: string) => {
  const payment = await Payment.findOne({ sessionId: tranId, status: 'PENDING' });
  if (!payment) return;

  const query = new URLSearchParams({
    tran_id: tranId,
    ...credentials(),
    v: '1',
    format: 'json',
  });
  const response = await fetch(
    `${baseUrl()}/validator/api/merchantTransIDvalidationAPI.php?${query}`,
    { signal: AbortSignal.timeout(15000) },
  );
  if (!response.ok) throw new ApiError(502, 'SSLCommerz transaction query is unavailable');

  const result = (await response.json()) as {
    APIConnect?: string;
    no_of_trans_found?: number | string;
    element?: Array<Record<string, unknown>>;
  };
  const transaction = result.element?.find(
    (item) => item.tran_id === tranId,
  );
  const transactionAmount = Number(transaction?.amount);
  const transactionStatus = String(transaction?.status ?? '').toUpperCase();
  const transactionCurrency = String(
    transaction?.currency_type ?? transaction?.currency ?? '',
  ).toUpperCase();

  if (
    result.APIConnect !== 'DONE' ||
    Number(result.no_of_trans_found) < 1 ||
    !transaction ||
    transaction.tran_id !== tranId ||
    transactionStatus !== 'FAILED' ||
    !Number.isFinite(transactionAmount) ||
    Math.abs(transactionAmount - payment.amount) > 0.01 ||
    transactionCurrency !== 'BDT'
  ) return;

  const session = await Payment.startSession();
  try {
    await session.withTransaction(async () => {
      const current = await Payment.findById(payment._id).session(session);
      if (!current || current.status !== 'PENDING') return;
      current.status = 'FAILED';
      await current.save({ session });
      await WasteRequest.updateOne(
        { _id: current.request, status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' },
        { $set: { paymentStatus: 'FAILED' } },
        { session },
      );
    });
  } finally {
    await session.endSession();
  }
};

const redirectFromUnverifiedCallback = (result: 'failed' | 'cancelled') =>
  catchAsync(async (req, res) => {
    const tranId = z.string().min(1).parse(req.body?.tran_id);
    try {
      await confirmFailedTransaction(tranId);
    } catch (error) {
      // Keep the payment pending if the authoritative status cannot be checked.
      console.error('Could not verify failed payment callback:', error);
    }
    backToClient(res, result, tranId);
  });

router.post('/fail', redirectFromUnverifiedCallback('failed'));
router.post('/cancel', redirectFromUnverifiedCallback('cancelled'));

router.post(
  '/checkout/:requestId',
  ...customerOnly,
  catchAsync(async (req, res) => {
    const requestId = z.string().regex(/^[a-f\d]{24}$/i).parse(req.params.requestId);
    const request = await WasteRequest.findOne({ _id: requestId, customer: req.user!.id });
    if (!request || request.status !== 'AWAITING_PAYMENT' || !request.finalFee) {
      throw new ApiError(400, 'This request is not ready for payment');
    }

    // Reuse an active payment page instead of opening a second one.
    const recent = await Payment.findOne({
      request: request._id,
      status: 'PENDING',
      gatewayUrl: { $exists: true },
      createdAt: { $gt: new Date(Date.now() - 30 * 60 * 1000) },
    });
    if (recent) return res.json({ success: true, url: recent.gatewayUrl });

    // Expire old pending sessions before allowing a new checkout attempt.
    const staleBefore = new Date(Date.now() - 30 * 60 * 1000);
    const expired = await Payment.updateMany(
      { request: request._id, status: 'PENDING', createdAt: { $lte: staleBefore } },
      { $set: { status: 'FAILED' } },
    );
    if (expired.modifiedCount > 0) {
      await WasteRequest.updateOne(
        { _id: request._id, status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' },
        { $set: { paymentStatus: 'FAILED' } },
      );
    }

    // Atomically reserve this request for one checkout initializer. This
    // closes the race where two parallel requests both pass the recent lookup.
    const claimedRequest = await WasteRequest.findOneAndUpdate(
      {
        _id: request._id,
        customer: req.user!.id,
        status: 'AWAITING_PAYMENT',
        paymentStatus: { $in: ['UNPAID', 'FAILED'] },
      },
      { $set: { paymentStatus: 'PENDING' } },
      { new: true },
    );
    if (!claimedRequest) {
      throw new ApiError(409, 'A payment session is already being prepared or pending for this request. Please refresh and try again.');
    }

    const tranId = `GL${Date.now()}${randomBytes(4).toString('hex')}`;
    const callback = `${env.SERVER_URL.replace(/\/$/, '')}/api/payments`;

    try {
      const response = await fetch(`${baseUrl()}/gwprocess/v4/api.php`, {
        method: 'POST',
        body: new URLSearchParams({
          ...credentials(),
          total_amount: claimedRequest.finalFee!.toFixed(2),
          currency: 'BDT',
          tran_id: tranId,
          success_url: `${callback}/success`,
          fail_url: `${callback}/fail`,
          cancel_url: `${callback}/cancel`,
          ipn_url: `${callback}/ipn`,
          cus_name: claimedRequest.customerName,
          cus_email: claimedRequest.customerEmail,
          cus_phone: claimedRequest.customerPhone || '01700000000',
          cus_add1: claimedRequest.pickupAddress,
          cus_city: 'Dhaka',
          cus_country: 'Bangladesh',
          shipping_method: 'NO',
          product_name: `Waste collection ${claimedRequest.requestNumber}`,
          product_category: 'Service',
          product_profile: 'non-physical-goods',
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new ApiError(502, 'SSLCommerz payment service is unavailable');

      const gatewaySession = (await response.json()) as Record<string, string>;
      if (gatewaySession.status !== 'SUCCESS' || !gatewaySession.GatewayPageURL) {
        throw new ApiError(502, gatewaySession.failedreason || 'SSLCommerz did not start the payment');
      }

      await Payment.create({
        request: claimedRequest._id,
        requestNumber: claimedRequest.requestNumber,
        customer: req.user!.id,
        sessionId: tranId,
        gatewayUrl: gatewaySession.GatewayPageURL,
        amount: claimedRequest.finalFee,
      });

      return res.json({ success: true, url: gatewaySession.GatewayPageURL });
    } catch (error) {
      // Release the reservation only if this checkout attempt still owns it.
      await WasteRequest.updateOne(
        { _id: claimedRequest._id, status: 'AWAITING_PAYMENT', paymentStatus: 'PENDING' },
        { $set: { paymentStatus: 'FAILED' } },
      );
      throw error;
    }
  }),
);

router.get(
  '/me',
  ...customerOnly,
  catchAsync(async (req, res) => {
    const payments = await Payment.find({ customer: req.user!.id }).sort({ createdAt: -1 });
    res.json({ success: true, data: payments });
  }),
);

export default router;
