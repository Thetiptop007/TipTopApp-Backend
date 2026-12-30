const request = require('supertest');
const express = require('express');

const mockOrderCreate = jest.fn(async (payload) => ({
  _id: '64f0c2e19a1b2c3d4e5f9999',
  orderNumber: 'ORD-261230-001',
  customer: payload.customer,
  items: payload.items,
  pricing: payload.pricing,
  paymentMethod: payload.paymentMethod,
  paymentStatus: payload.paymentStatus,
  populate: jest.fn().mockResolvedValue(true),
}));

jest.mock('../src/models/MenuItem', () => ({
  find: jest.fn().mockResolvedValue([
    {
      _id: { toString: () => '64f0c2e19a1b2c3d4e5f1111' },
      name: 'Butter Chicken',
      image: '/images/product/butter-chicken.jpg',
      description: 'Rich gravy',
      isAvailable: true,
      isActive: true,
      priceVariants: [
        { quantity: 'Half', price: 220 },
        { quantity: 'Full', price: 380 },
      ],
    },
  ]),
  findByIdAndUpdate: jest.fn().mockResolvedValue({}),
}));

jest.mock('../src/models/Settings', () => ({
  getSettings: jest.fn().mockResolvedValue({
    minimumOrderAmount: 0,
    deliveryCharge: 20,
    taxRate: 5,
    platformFee: 0,
    packagingFee: 0,
  }),
}));

jest.mock('../src/models/Order', () => ({
  findOne: jest.fn(() => ({ sort: jest.fn().mockResolvedValue(null) })),
  create: (...args) => mockOrderCreate(...args),
}));

jest.mock('../src/models/User', () => ({
  findOne: jest.fn().mockResolvedValue(null),
  find: jest.fn().mockResolvedValue([]),
}));

jest.mock('../src/utils/socket', () => ({
  emitOrderUpdate: jest.fn(),
  emitUserNotification: jest.fn(),
  emitNewOrder: jest.fn(),
}));

jest.mock('../src/services/notification.service', () => ({
  sendOrderNotification: jest.fn(),
  sendCustomNotification: jest.fn(),
}));

const orderController = require('../src/controllers/order.controller');
const { errorHandler } = require('../src/middlewares/errorHandler.middleware');

describe('Server-side order pricing enforcement', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('ignores client-supplied tampered prices in createOrder and resolves variant price from DB', async () => {
    const app = express();
    app.use(express.json());
    app.post(
      '/orders',
      (req, _res, next) => {
        req.user = {
          _id: '64f0c2e19a1b2c3d4e5f0001',
          name: { first: 'Test', last: 'User' },
          phone: { number: '9876543210' },
          email: { address: 'test@example.com', isVerified: true },
          customerData: { totalOrders: 0, totalSpent: 0 },
          getActiveDeviceTokens: () => [],
          save: jest.fn().mockResolvedValue(true),
        };
        next();
      },
      orderController.createOrder
    );
    app.use(errorHandler);

    const res = await request(app)
      .post('/orders')
      .send({
        items: [
          {
            menuItem: '64f0c2e19a1b2c3d4e5f1111',
            portion: 'Full',
            quantity: 2,
            price: 1, // tampered client price
            customizations: [{ name: 'Spice', option: 'Extra', price: -100 }],
          },
        ],
        deliveryAddress: { area: 'Law Gate', addressLine: 'Room 12' },
        paymentMethod: 'COD',
      });

    expect(res.status).toBe(201);
    expect(mockOrderCreate).toHaveBeenCalledTimes(1);
    const createdPayload = mockOrderCreate.mock.calls[0][0];
    expect(createdPayload.items[0].price).toBe(380);
    expect(createdPayload.items[0].subtotal).toBe(760);
    expect(createdPayload.pricing.itemsTotal).toBe(760);
  });

  it('ignores client-supplied tampered prices in createGuestOrder and resolves variant price from DB', async () => {
    const app = express();
    app.use(express.json());
    app.post('/guest', orderController.createGuestOrder);
    app.use(errorHandler);

    const res = await request(app)
      .post('/guest')
      .send({
        customer: { name: 'Guest User', phone: '9876543210' },
        items: [
          {
            menuItem: '64f0c2e19a1b2c3d4e5f1111',
            portion: 'Half',
            quantity: 1,
            price: 1, // tampered client price
          },
        ],
        orderType: 'DELIVERY',
        deliveryAddress: { area: 'Law Gate', addressLine: 'B12' },
        paymentMethod: 'COD',
      });

    expect(res.status).toBe(201);
    expect(mockOrderCreate).toHaveBeenCalledTimes(1);
    const createdPayload = mockOrderCreate.mock.calls[0][0];
    expect(createdPayload.items[0].price).toBe(220);
    expect(createdPayload.items[0].subtotal).toBe(220);
    expect(createdPayload.pricing.itemsTotal).toBe(220);
  });
});
