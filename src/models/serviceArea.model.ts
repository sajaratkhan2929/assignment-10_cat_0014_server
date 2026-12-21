import { Schema, model, Document } from 'mongoose';

export interface IServiceArea extends Document {
  name: string;
  city: string;
  district: string;
  description: string;
  isActive: boolean;
}

const serviceAreaSchema = new Schema<IServiceArea>(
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
    district: {
      type: String,
      required: [true, 'District is required'],
    },
    description: {
      type: String,
      required: [true, 'Description is required'],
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

export const ServiceArea = model<IServiceArea>('ServiceArea', serviceAreaSchema);
