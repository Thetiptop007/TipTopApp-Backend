const express = require('express');
const request = require('supertest');

jest.mock('../src/middlewares/auth', () => ({
  protect: () => (req, _res, next) => {
    req.user = { _id: '64f0c2e19a1b2c3d4e5f0001', role: 'customer' };
    next();
  },
  restrictTo: () => (_req, _res, next) => next(),
}));

jest.mock('../src/middlewares/shopStatus.middleware', () => ({
  checkShopOpen: (_req, _res, next) => next(),
}));

jest.mock('../src/middlewares/idempotency.middleware', () => ({
  checkIdempotency: () => (_req, _res, next) => next(),
  deduplicateRequest: () => (_req, _res, next) => next(),
}));

jest.mock('../src/middlewares/guestOrderProtection.middleware', () => ({
  guestOrderLimiter: (_req, _res, next) => next(),
  guestOrderCooldown: (_req, _res, next) => next(),
  checkGuestHoneypot: (_req, _res, next) => next(),
}));

jest.mock('../src/middlewares/security/ipRateLimit', () => ({
  bulkStatusUpdateLimiter: (_req, _res, next) => next(),
}));

const mockGetMyOrders = jest.fn((_req, res) =>
  res.status(200).json({ status: 'success', data: { orders: [] } })
);
const mockGetOrderDetails = jest.fn((req, res) =>
  res.status(200).json({ status: 'success', id: req.params.id })
);

jest.mock('../src/controllers/order.controller', () =>
  new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'getMyOrders') return mockGetMyOrders;
        if (prop === 'getOrderDetails') return mockGetOrderDetails;
        return (_req, res) => res.status(200).json({ ok: true });
      },
    }
  )
);

const orderRoutes = require('../src/routes/order.routes');

describe('Order route precedence', () => {
  const app = express();
  app.use('/api/v1/orders', orderRoutes);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('routes GET /my-orders to getMyOrders rather than /:id', async () => {
    const res = await request(app).get('/api/v1/orders/my-orders?sort=-createdAt&limit=50');

    expect(res.status).toBe(200);
    expect(mockGetMyOrders).toHaveBeenCalledTimes(1);
    expect(mockGetOrderDetails).not.toHaveBeenCalled();
  });

  it('routes GET /:id to getOrderDetails for an order ID', async () => {
    const orderId = '64f0c2e19a1b2c3d4e5f6789';
    const res = await request(app).get(`/api/v1/orders/${orderId}`);

    expect(res.status).toBe(200);
    expect(mockGetOrderDetails).toHaveBeenCalledTimes(1);
    expect(mockGetMyOrders).not.toHaveBeenCalled();
  });
});
