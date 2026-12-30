/**
 * =====================================================
 * ORDER ROUTES
 * Domain-based routes for all order-related operations
 * =====================================================
 */

const express = require('express');
const rateLimit = require('express-rate-limit');
const orderController = require('../controllers/order.controller');
const authMiddleware = require('../middlewares/auth');
const orderValidator = require('../validators/order.validator');
const { checkIdempotency } = require('../middlewares/idempotency.middleware');
const { deduplicateRequest } = require('../middlewares/deduplication.middleware');
const { checkShopOpen } = require('../middlewares/shopStatus.middleware');
const {
  guestOrderLimiter,
  guestOrderCooldown,
  checkGuestHoneypot,
} = require('../middlewares/guestOrderProtection.middleware');

const router = express.Router();

const bulkStatusUpdateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.BULK_STATUS_RATE_LIMIT_MAX || 60),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    status: 'fail',
    message: 'Too many bulk status update requests. Please retry shortly.',
  },
});

/* =====================================================
   PUBLIC ORDER ROUTES
===================================================== */
// Guest order checkout
router.post(
  '/guest/create',
  checkShopOpen,
  guestOrderLimiter,
  guestOrderCooldown,
  checkGuestHoneypot,
  orderValidator.validate(orderValidator.createGuestOrderSchema),
  orderController.createGuestOrder
);

/* =====================================================
   THERMAL PRINTER SERVICE ROUTES (No Auth Required)
===================================================== */

// Middleware to check printer service header
const checkPrinterService = (req, res, next) => {
  if (req.headers['x-printer-service'] === 'true') {
    return next();
  }
  return res.status(403).json({
    success: false,
    message: 'Access denied. This endpoint is only accessible to the printer service.',
  });
};

// Get pending orders for printing
router.get('/pending-print', checkPrinterService, orderController.getPendingPrintOrders);

// Mark order as printed
router.post('/:orderId/printed', checkPrinterService, orderController.markOrderAsPrinted);

/* =====================================================
   CUSTOMER ORDER ROUTES
===================================================== */

// All routes below require authentication
router.use(authMiddleware.protect());

// Create new order (customer) - Check if shop is open
router.post(
  '/',
  authMiddleware.restrictTo('customer'),
  checkShopOpen,
  checkIdempotency(86400), // 24 hours
  deduplicateRequest(5), // 5 second window
  orderValidator.validate(orderValidator.createOrderSchema),
  orderController.createOrder
);

// Alias for create order (/orders/create)
router.post(
  '/create',
  authMiddleware.restrictTo('customer'),
  checkShopOpen,
  checkIdempotency(86400),
  deduplicateRequest(5),
  orderValidator.validate(orderValidator.createOrderSchema),
  orderController.createOrder
);

// Get my orders (customer) — MUST be before /:id so "my-orders" is not captured as an order ID
router.get(
  '/my-orders',
  authMiddleware.restrictTo('customer'),
  orderValidator.validateQuery(orderValidator.orderQuerySchema),
  orderController.getMyOrders
);

// Get single order details (customer or admin)
router.get(
  '/:id',
  authMiddleware.restrictTo('customer', 'admin'),
  orderController.getOrderDetails
);

// Rate order (customer)
router.patch(
  '/:id/rate',
  authMiddleware.restrictTo('customer'),
  orderValidator.validate(orderValidator.rateOrderSchema),
  orderController.rateOrder
);

// Cancel order (customer)
router.patch(
  '/:id/cancel',
  authMiddleware.restrictTo('customer'),
  orderController.customerCancelOrder
);

/* =====================================================
   ADMIN ORDER WORKFLOW ROUTES (Before Admin Middleware)
   These routes need to be accessible by admin but are at root level for compatibility
===================================================== */

// Admin accept order (PENDING → ACCEPTED)
router.patch('/:id/accept', authMiddleware.restrictTo('admin'), deduplicateRequest(3), orderController.acceptOrder);

// Admin bulk status update (single DB call, admin only)
router.patch(
  '/bulk-update-status',
  authMiddleware.restrictTo('admin'),
  bulkStatusUpdateLimiter,
  orderValidator.validate(orderValidator.bulkUpdateOrderStatusSchema),
  orderController.bulkUpdateOrderStatus
);

// Admin bulk assign delivery partner (admin only)
router.post(
  '/assign-delivery',
  authMiddleware.restrictTo('admin'),
  orderController.bulkAssignDeliveryPartner
);

// Admin mark order as preparing (ACCEPTED → PREPARING)
router.patch('/:id/preparing', authMiddleware.restrictTo('admin'), deduplicateRequest(3), orderController.markOrderPreparing);

// Admin mark order as ready (ACCEPTED → READY or READY_FOR_PICKUP)
router.patch('/:id/ready', authMiddleware.restrictTo('admin'), deduplicateRequest(3), orderController.markOrderReady);

// Admin complete takeaway order (READY_FOR_PICKUP → DELIVERED)
router.patch('/:id/complete-takeaway', authMiddleware.restrictTo('admin'), deduplicateRequest(3), orderController.completeTakeawayOrder);

/* =====================================================
   DELIVERY PARTNER ORDER ROUTES
===================================================== */

// Get assigned orders (delivery partner)
router.get(
  '/delivery/assigned',
  authMiddleware.restrictTo('delivery'),
  orderController.getAssignedOrders
);

// Mark order picked up (delivery partner or admin)
router.patch(
  '/delivery/:id/pickup',
  authMiddleware.restrictTo('delivery', 'admin'),
  orderController.markOrderPickedUp
);

// Mark order delivered (delivery partner or admin)
router.patch(
  '/delivery/:id/deliver',
  authMiddleware.restrictTo('delivery', 'admin'),
  orderController.markOrderDelivered
);

/* =====================================================
   ADMIN ORDER ROUTES
===================================================== */

// All admin routes require admin role
router.use(authMiddleware.restrictTo('admin'));

// POS - Get minimal menu items for order creation (fast & light)
router.get('/admin/pos-menu', orderController.getPOSMenuItems);

// Create order from admin panel - Check if shop is open
router.post('/admin', checkShopOpen, checkIdempotency(86400), deduplicateRequest(5), orderController.createAdminOrder);

// Get today's orders grouped by status
router.get('/admin/today', orderController.getTodayOrders);

// Get all orders with pagination
router.get('/admin/all', orderController.getAllOrders);

// Get single order details
router.get('/admin/:id/details', orderController.getOrderDetails);

// Update order status
router.patch('/admin/:id/status', orderController.updateOrderStatus);

// Assign delivery partner
router.patch('/admin/:id/assign-delivery', orderController.assignDeliveryPartner);

// Admin cancel order (uses the same cancelOrder function from admin section)
router.patch('/admin/:id/cancel', orderController.cancelOrder);

// Mark order for thermal printing (admin)
router.post('/admin/:orderId/mark-for-print', orderController.markOrderForPrint);

// Create order for customer (admin)
router.post('/admin/for-customer', orderController.createOrderForCustomer);

module.exports = router;
