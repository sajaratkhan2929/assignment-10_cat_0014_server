import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { initAuth } from '../lib/auth.js';

const seedAdmin = async () => {
  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is missing in .env');
  }
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set in .env');
  }
  if (env.ADMIN_PASSWORD.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters long.');
  }

  const adminEmail = env.ADMIN_EMAIL.trim().toLowerCase();
  const adminName = env.ADMIN_NAME.trim() || 'GreenLoop Admin';
  const adminPhone = env.ADMIN_PHONE.trim();

  await connectDB();

  try {
    const auth = initAuth();
    const db = mongoose.connection.getClient().db();
    const usersCollection = db.collection('user');

    const existing = await usersCollection.findOne({ email: adminEmail });

    if (existing) {
      await usersCollection.updateOne(
        { email: adminEmail },
        {
          $set: {
            role: 'ADMIN',
            isActive: true,
            emailVerified: true,
            name: adminName,
            ...(adminPhone ? { phone: adminPhone } : {}),
            updatedAt: new Date(),
          },
        },
      );
      console.log(`[SEED] Admin account already exists (${adminEmail}). Ensured ADMIN role.`);
      return;
    }

    await auth.api.signUpEmail({
      body: {
        name: adminName,
        email: adminEmail,
        password: env.ADMIN_PASSWORD,
        ...(adminPhone ? { phone: adminPhone } : {}),
      },
    });

    await usersCollection.updateOne(
      { email: adminEmail },
      {
        $set: {
          role: 'ADMIN',
          isActive: true,
          emailVerified: true,
          updatedAt: new Date(),
        },
      },
    );

    console.log(`[SEED] Initial Admin account created successfully (${adminEmail}) with role ADMIN.`);
  } finally {
    await mongoose.disconnect();
    console.log('[DB] MongoDB disconnected.');
  }
};

seedAdmin().catch((err) => {
  console.error('[SEED] Failed to seed Admin account:', err instanceof Error ? err.message : err);
  process.exit(1);
});
