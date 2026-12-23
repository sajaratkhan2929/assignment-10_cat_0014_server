import { Schema, model } from 'mongoose';

export const REQUEST_STATUSES = [
  'REQUESTED', 'APPROVED', 'REJECTED', 'SCHEDULED', 'COLLECTED',
  'AWAITING_PAYMENT', 'PAID', 'COMPLETED', 'CANCELLED',
] as const;
export const PAYMENT_STATUSES = ['UNPAID', 'PENDING', 'PAID', 'FAILED'] as const;

// One selected waste category. Name and price are copied, so later price changes
// by the Admin do not change old requests.
const itemSchema = new Schema(
  {
    category: { type: Schema.Types.ObjectId, ref: 'WasteCategory', required: true },
    categoryName: { type: String, required: true },
    unitPrice: { type: Number, required: true, min: 0 },
    estimatedWeight: { type: Number, required: true, min: 0.1 },
    actualWeight: { type: Number, min: 0 },
    recyclableWeight: { type: Number, min: 0 },
    nonRecyclableWeight: { type: Number, min: 0 },
    centerName: String,
    centerId: { type: Schema.Types.ObjectId, ref: "RecyclingCenter" },
    processingNotes: String,
    processingStatus: { type: String, enum: ['PENDING', 'PROCESSED'], default: 'PENDING' },
    description: String,
    imageUrl: String,
  },
  { _id: false },
);

const wasteRequestSchema = new Schema(
  {
    requestNumber: { type: String, required: true, unique: true },
    customer: { type: Schema.Types.ObjectId, required: true, index: true },
    customerName: { type: String, required: true },
    customerEmail: { type: String, required: true },
    customerPhone: String,
    items: { type: [itemSchema], required: true },
    pickupAddress: { type: String, required: true, trim: true },
    serviceArea: { type: Schema.Types.ObjectId, ref: 'ServiceArea', required: true },
    preferredDate: { type: Date, required: true },
    timeSlot: { type: String, required: true },
    instructions: String,
    estimatedFee: { type: Number, required: true, min: 0 },
    finalFee: { type: Number, min: 0 },
    status: { type: String, enum: REQUEST_STATUSES, default: 'REQUESTED' },
    paymentStatus: { type: String, enum: PAYMENT_STATUSES, default: 'UNPAID' },
    assignedOperator: { type: Schema.Types.ObjectId },
    rejectionReason: String,
    confirmedDate: Date,
    confirmedTimeSlot: String,
    collectedAt: Date,
    collectionNotes: String,
    proofImageUrl: String,
    recycling: {
      centerName: String,
      recycledWeight: { type: Number, min: 0 },
      notes: String,
    },
    completedAt: Date,
  },
  { timestamps: true },
);

export const WasteRequest = model('WasteRequest', wasteRequestSchema);
