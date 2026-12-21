import { Schema, model, Document, Types } from 'mongoose';

export interface IWasteRequest extends Document {
  customer: Types.ObjectId;
  wasteCategory: Types.ObjectId;
  serviceArea: Types.ObjectId;
  scheduledDate: Date;
  status: 'pending' | 'accepted' | 'in_progress' | 'completed' | 'cancelled';
  quantity: number;
  notes: string;
  isPaid: boolean;
  paymentStatus: 'pending' | 'completed' | 'failed';
  createdAt: Date;
  updatedAt: Date;
}

const wasteRequestSchema = new Schema<IWasteRequest>(
  {
    customer: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Customer is required'],
    },
    wasteCategory: {
      type: Schema.Types.ObjectId,
      ref: 'WasteCategory',
      required: [true, 'Waste category is required'],
    },
    serviceArea: {
      type: Schema.Types.ObjectId,
      ref: 'ServiceArea',
      required: [true, 'Service area is required'],
    },
    scheduledDate: {
      type: Date,
      required: [true, 'Scheduled date is required'],
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'in_progress', 'completed', 'cancelled'],
      default: 'pending',
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required'],
      min: [1, 'Quantity must be at least 1'],
    },
    notes: {
      type: String,
      trim: true,
    },
    isPaid: {
      type: Boolean,
      default: false,
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'completed', 'failed'],
      default: 'pending',
    },
  },
  {
    timestamps: true,
  }
);

export const WasteRequest = model<IWasteRequest>('WasteRequest', wasteRequestSchema);