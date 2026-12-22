import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { ServiceArea } from '../models/serviceArea.model.js';
import { WasteCategory } from '../models/wasteCategory.model.js';

// Sample data. Images are placeholders until we add Cloudinary uploads.
const categories = [
  ['Plastic', 'Clean bottles and containers', ['Water bottles', 'Food tubs'], 12],
  ['Paper', 'Dry paper and cardboard', ['Newspapers', 'Cartons'], 8],
  ['Glass', 'Empty jars and bottles', ['Jam jars', 'Drink bottles'], 6],
  ['Metal', 'Cans and small metal items', ['Drink cans', 'Food tins'], 20],
] as const;

const areas = ['Merul Badda', 'Gulshan', 'Dhanmondi'];

const seedData = async () => {
  if (!(await connectDB())) throw new Error('MONGODB_URI is missing in .env');

  try {
    // $setOnInsert adds missing records only, so running this twice is safe
    for (const [name, description, examples, pricePerKg] of categories) {
      await WasteCategory.updateOne(
        { name },
        {
          $setOnInsert: {
            description,
            examples: [...examples],
            pricePerKg,
            imageUrl: `/categories/${name.toLowerCase()}.svg`,
            isActive: true,
          },
        },
        { upsert: true },
      );
    }

    for (const name of areas) {
      await ServiceArea.updateOne(
        { name },
        {
          $setOnInsert: {
            city: 'Dhaka',
            district: 'Dhaka',
            description: `Pickup service in ${name}`,
            isActive: true,
          },
        },
        { upsert: true },
      );
    }

    console.log('[SEED] Sample categories and areas are ready.');
  } finally {
    await mongoose.disconnect();
  }
};

seedData().catch((err) => {
  console.error('[SEED] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
