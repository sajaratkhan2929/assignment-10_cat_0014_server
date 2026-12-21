import { Schema, model, Document } from 'mongoose';

export interface IWasteCategory extends Document {
  name: string;
  description: string;
  imageUrl: string;
  examples: string[];
  pricePerKg: number;
  isActive: boolean;
}

const wasteCategorySchema = new Schema<IWasteCategory>(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      unique: true,
      trim: true,
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
    },
    imageUrl: {
      type: String,
      required: [true, 'Image URL is required'],
    },
    examples: {
      type: [String],
      required: [true, 'Examples are required'],
    },
    pricePerKg: {
      type: Number,
      required: [true, 'Price per kg is required'],
      min: [0, 'Price cannot be negative'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

export const WasteCategory = model<IWasteCategory>('WasteCategory', wasteCategorySchema);
