import { Schema, model, Document, Types } from 'mongoose';

export interface IRecyclingCenter extends Document {
  name: string;
  city: string;
  address: string;
  acceptedCategories: Types.ObjectId[];
  isActive: boolean;
}

const recyclingCenterSchema = new Schema<IRecyclingCenter>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      unique: true,
      trim: true,
    },
    city: {
      type: String,
      required: [true, 'City is required'],
    },
    address: {
      type: String,
      required: [true, 'Address is required'],
    },
    acceptedCategories: [
      {
        type: Schema.Types.ObjectId,
        ref: 'WasteCategory',
        required: true,
      },
    ],
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

export const RecyclingCenter = model<IRecyclingCenter>('RecyclingCenter', recyclingCenterSchema);
