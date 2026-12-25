import { Router } from 'express';
import mongoose from 'mongoose';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { Payment } from '../models/payment.model.js';
import { WasteRequest } from '../models/wasteRequest.model.js';
import { catchAsync } from '../utils/catchAsync.js';

const router = Router();

const month = (field: string) => ({ $dateToString: { format: '%Y-%m', date: field, timezone: 'Asia/Dhaka' } });

router.get(
  '/admin',
  requireAuth,
  requireRole('ADMIN'),
  catchAsync(async (_req, res) => {
    const users = mongoose.connection.getClient().db().collection('user');
    const [customers, operators, requests, revenue, recent] = await Promise.all([
      users.countDocuments({ role: 'CUSTOMER' }),
      users.countDocuments({ role: 'OPERATOR' }),
      WasteRequest.aggregate([
        {
          $facet: {
            statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
            monthly: [{ $group: { _id: month('$createdAt'), count: { $sum: 1 } } }, { $sort: { _id: 1 } }],
            monthlyCollected: [
              { $match: { collectedAt: { $exists: true, $ne: null } } },
              {
                $group: {
                  _id: month('$collectedAt'),
                  weight: { $sum: { $sum: '$items.actualWeight' } },
                },
              },
              { $sort: { _id: 1 } },
            ],
            categories: [
              { $unwind: '$items' },
              { $group: { _id: '$items.categoryName', weight: { $sum: { $ifNull: ['$items.actualWeight', 0] } } } },
              { $sort: { weight: -1 } },
            ],
            recycling: [
              { $match: { status: 'COMPLETED' } },
              {
                $group: {
                  _id: null,
                  collected: { $sum: { $sum: '$items.actualWeight' } },
                  recycled: { $sum: { $ifNull: ['$recycling.recycledWeight', 0] } },
                },
              },
            ],
            areas: [
              {
                $lookup: {
                  from: 'serviceareas',
                  localField: 'serviceArea',
                  foreignField: '_id',
                  as: 'area',
                },
              },
              { $unwind: { path: '$area', preserveNullAndEmptyArrays: true } },
              { $unwind: { path: '$items', preserveNullAndEmptyArrays: true } },
              {
                $group: {
                  _id: { $ifNull: ['$area.name', 'Unknown area'] },
                  requestIds: { $addToSet: '$_id' },
                  completedRequestIds: {
                    $addToSet: {
                      $cond: [{ $eq: ['$status', 'COMPLETED'] }, '$_id', null],
                    },
                  },
                  collectedWeight: {
                    $sum: {
                      $cond: [
                        { $in: ['$status', ['COLLECTED', 'AWAITING_PAYMENT', 'PAID', 'COMPLETED']] },
                        { $ifNull: ['$items.actualWeight', 0] },
                        0,
                      ],
                    },
                  },
                },
              },
              {
                $project: {
                  _id: 1,
                  requests: { $size: '$requestIds' },
                  completed: {
                    $size: {
                      $filter: {
                        input: '$completedRequestIds',
                        as: 'requestId',
                        cond: { $ne: ['$requestId', null] },
                      },
                    },
                  },
                  collectedWeight: 1,
                },
              },
              { $sort: { requests: -1, _id: 1 } },
            ],
            centers: [
              { $unwind: '$items' },
              {
                $match: {
                  $or: [
                    { 'items.centerId': { $exists: true, $ne: null } },
                    { 'items.centerName': { $exists: true, $ne: '' } },
                  ],
                },
              },
              {
                $group: {
                  // Use the stable center ID so renaming a center does not split its history.
                  _id: { $ifNull: ['$items.centerId', '$items.centerName'] },
                  centerName: { $last: '$items.centerName' },
                  requestIds: { $addToSet: '$_id' },
                  categoriesProcessed: { $sum: 1 },
                  collectedWeight: { $sum: { $ifNull: ['$items.actualWeight', 0] } },
                  recycledWeight: { $sum: { $ifNull: ['$items.recyclableWeight', 0] } },
                  nonRecyclableWeight: { $sum: { $ifNull: ['$items.nonRecyclableWeight', 0] } },
                },
              },
              {
                $lookup: {
                  from: 'recyclingcenters',
                  localField: '_id',
                  foreignField: '_id',
                  as: 'center',
                },
              },
              {
                $addFields: {
                  centerName: {
                    $ifNull: [{ $arrayElemAt: ['$center.name', 0] }, '$centerName'],
                  },
                },
              },
              {
                $project: {
                  _id: '$centerName',
                  requests: { $size: '$requestIds' },
                  categoriesProcessed: 1,
                  collectedWeight: 1,
                  recycledWeight: 1,
                  nonRecyclableWeight: 1,
                },
              },
              { $sort: { recycledWeight: -1, _id: 1 } },
            ],
          },
        },
      ]),
      Payment.aggregate([
        { $match: { status: 'PAID' } },
        { $group: { _id: month('$paidAt'), amount: { $sum: '$amount' } } },
        { $sort: { _id: 1 } },
      ]),
      WasteRequest.find().sort({ createdAt: -1 }).limit(5)
        .select('requestNumber customerName status estimatedFee finalFee'),
    ]);
    res.json({ success: true, data: { customers, operators, ...requests[0], revenue, recent } });
  }),
);


router.get(
  '/operator',
  requireAuth,
  requireRole('OPERATOR'),
  catchAsync(async (req, res) => {
    const match = { assignedOperator: new mongoose.Types.ObjectId(req.user!.id) };
    const [stats] = await WasteRequest.aggregate([
      { $match: match },
      {
        $facet: {
          statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
          categories: [
            { $unwind: '$items' },
            { $group: { _id: '$items.categoryName', weight: { $sum: { $ifNull: ['$items.actualWeight', 0] } } } },
            { $sort: { weight: -1 } },
          ],
          totals: [
            { $unwind: '$items' },
            {
              $group: {
                _id: null,
                totalCollectedWeight: { $sum: { $ifNull: ['$items.actualWeight', 0] } },
              },
            },
          ],
          requestCount: [{ $count: 'total' }],
        },
      },
    ]);
    const statuses = stats?.statuses ?? [];
    const count = (status: string) => statuses.find((item: { _id: string; count: number }) => item._id === status)?.count ?? 0;
    res.json({
      success: true,
      data: {
        totalAssigned: stats?.requestCount?.[0]?.total ?? 0,
        newAssigned: count('APPROVED'),
        scheduled: count('SCHEDULED'),
        collected: count('COLLECTED') + count('AWAITING_PAYMENT') + count('PAID') + count('COMPLETED'),
        completed: count('COMPLETED'),
        categories: stats?.categories ?? [],
        totalCollectedWeight: stats?.totals?.[0]?.totalCollectedWeight ?? 0,
        statuses,
      },
    });
  }),
);

export default router;
