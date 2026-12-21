import { Request, Response, NextFunction } from 'express';
import { User } from '../models/user.model.js';
import { WasteRequest } from '../models/wasteRequest.model.js';

// Middleware to check if the authenticated user owns the resource or is an admin
export const requireOwnershipOrAdmin = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const user = req.user!;
    const { id } = req.params;

    // Check if the user is an admin
    if (user.role === 'ADMIN') {
      return next();
    }

    // For waste requests, check ownership
    if (req.baseUrl.includes('/requests')) {
      const request = await WasteRequest.findById(id).select('customer');
      if (!request) {
        return res.status(404).json({
          success: false,
          message: 'Request not found',
        });
      }

      const isOwner = (request.customer as any)._id.toString() === user.id;
      if (isOwner) {
        return next();
      }
    } else {
      // For other resources, check if the user's ID matches the resource ID
      // This is a generic check - subclasses should override for specific resources
      if (user.id === id) {
        return next();
      }
    }

    return res.status(403).json({
      success: false,
      message: 'Access denied - you do not own this resource or are not an admin',
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export default requireOwnershipOrAdmin;