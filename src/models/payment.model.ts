import { Schema, model } from 'mongoose';

const paymentSchema = new Schema(
  {
    request: { type: Schema.Types.ObjectId, ref: 'WasteRequest', required: true, index: true },
    requestNumber: { type: String, required: true },
    customer: { type: Schema.Types.ObjectId, required: true, index: true },
    sessionId: { type: String, required: true, unique: true }, // our transaction ID sent to SSLCommerz
    gatewayUrl: String,
    transactionId: String,
    amount: { type: Number, required: true },
    method: { type: String, default: 'SSLCommerz' },
    status: { type: String, enum: ['PENDING', 'PAID', 'FAILED'], default: 'PENDING' },
    paidAt: Date,
  },
  { timestamps: true },
);

export const Payment = model('Payment', paymentSchema);
