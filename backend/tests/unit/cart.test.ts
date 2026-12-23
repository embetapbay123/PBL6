import { describe, test, expect, jest, beforeEach } from '@jest/globals';
import { validateOperation } from '../../shared/src/request-contract';

const mockQuery = jest.fn<any>();

jest.mock('../../shared/src/database', () => {
  return {
    database: {
      get manager() {
        return { query: mockQuery };
      },
      transaction: jest.fn(async (cb: (manager: any) => Promise<any>) => {
        return cb({ query: mockQuery });
      }),
    },
  };
});

import { CartService } from '../../commerce-service/src/cart/cart.service';

describe('Cart Contract and DTO Validation', () => {
  test('D-292: the delete query passes a numeric expectation to the controller', () => {
    const result = validateOperation('removeCartItem', {
      query: { expected_quantity: '2' as any },
      path: { id: '10000000-0000-4000-8000-000000000072' },
      headers: {},
    });
    expect(result.query.expected_quantity).toBe(2);
  });

  test('listCartItems accepts valid query and supplies defaults', () => {
    const validated = validateOperation('listCartItems', {
      query: {},
      path: {},
      headers: {},
    });
    expect(validated.query).toEqual({ page: 1, size: 20 });
  });

  test('listCartItems respects custom pagination limits', () => {
    const validated = validateOperation('listCartItems', {
      query: { page: '3' as any, size: '50' as any },
      path: {},
      headers: {},
    });
    expect(validated.query).toEqual({ page: 3, size: 50 });

    // size > 100 should throw
    expect(() =>
      validateOperation('listCartItems', {
        query: { size: 101 },
        path: {},
        headers: {},
      })
    ).toThrow();
  });

  test('addCartItem validates required variant_id and quantity >= 1', () => {
    const validPayload = {
      body: {
        product_id: '10000000-0000-4000-8000-000000000080', variant_id: '11111111-1111-4111-8111-111111111111',
        quantity: 2,
      },
      path: {},
      query: {},
      headers: {},
    };
    expect(() => validateOperation('addCartItem', validPayload)).not.toThrow();

    // missing variant_id
    expect(() =>
      validateOperation('addCartItem', {
        ...validPayload,
        body: { quantity: 2 } as any,
      })
    ).toThrow();

    // quantity <= 0
    expect(() =>
      validateOperation('addCartItem', {
        ...validPayload,
        body: { ...validPayload.body, quantity: 0 },
      })
    ).toThrow();
  });

  test('updateCartItem validates quantity >= 1 and rejects <= 0 or invalid formats', () => {
    const validPayload = {
      path: { id: '11111111-1111-4111-8111-111111111111' },
      body: { quantity: 5 },
      query: {},
      headers: {},
    };
    expect(() => validateOperation('updateCartItem', validPayload)).not.toThrow();

    for (const invalidQuantity of [0, -1, '5', null, 1.5]) {
      expect(() =>
        validateOperation('updateCartItem', {
          ...validPayload,
          body: { quantity: invalidQuantity as any },
        })
      ).toThrow();
    }
  });

  test('removeCartItem validates UUID in path', () => {
    expect(() =>
      validateOperation('removeCartItem', {
        path: { id: '11111111-1111-4111-8111-111111111111' },
        query: {},
        headers: {},
      })
    ).not.toThrow();

    expect(() =>
      validateOperation('removeCartItem', {
        path: { id: 'not-a-uuid' },
        query: {},
        headers: {},
      })
    ).toThrow();
  });
});

describe('CartService Business Logic & Ownership Isolation (BR-05)', () => {
  const customerA = { user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', roles: ['CUSTOMER'] };
  const customerB = { user_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', roles: ['CUSTOMER'] };
  const correlation = 'test-correlation-id';

  beforeEach(() => {
    mockQuery.mockReset();
  });

  // --- listCartItems Tests ---
  test('list rejects unauthenticated requests', async () => {
    const service = new CartService();
    await expect(service.list({}, null, correlation)).rejects.toMatchObject({
      status: 401,
      response: { code: 'UNAUTHENTICATED' },
    });
  });

  test('list returns paginated items for customer', async () => {
    const service = new CartService();
    const cartId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

    // 1. getOrCreateCart query -> existing cart
    mockQuery.mockResolvedValueOnce([{ id: cartId, customer_user_id: customerA.user_id, updated_at: new Date() }]);
    // 2. count total query
    mockQuery.mockResolvedValueOnce([{ total: 1 }]);
    // 3. page items query
    mockQuery.mockResolvedValueOnce([
      {
        id: 'item-1111-1111-4111-8111-111111111111',
        cart_id: cartId,
        product_id: '10000000-0000-4000-8000-000000000080', variant_id: 'variant-1111-1111-4111-8111-111111111111',
        store_id: 'store-1111-1111-4111-8111-111111111111',
        quantity: 2,
        added_at: new Date(),
      },
    ]);

    const result = await service.list({ page: 1, size: 20 }, customerA, correlation);
    expect(result.total).toBe(1);
    expect(result.page).toBe(1);
    expect(result.size).toBe(20);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toEqual({
      id: 'item-1111-1111-4111-8111-111111111111',
      product_id: '10000000-0000-4000-8000-000000000080', variant_id: 'variant-1111-1111-4111-8111-111111111111',
      store_id: 'store-1111-1111-4111-8111-111111111111',
      quantity: 2,
    });
  });

  // --- addCartItem Tests ---
  test('add rejects unauthenticated caller', async () => {
    const service = new CartService();
    await expect(
      service.add({ product_id: '10000000-0000-4000-8000-000000000080', variant_id: 'var-1', quantity: 1 }, null, correlation)
    ).rejects.toMatchObject({
      status: 401,
      response: { code: 'UNAUTHENTICATED' },
    });
  });







  // --- updateCartItem Tests ---
  test('update rejects invalid quantity', async () => {
    const service = new CartService();
    await expect(service.update('item-id', { quantity: 0 }, customerA, correlation)).rejects.toMatchObject({
      status: 422,
      response: { code: 'VALIDATION_FAILED' },
    });
  });

  test('update rejects when item belongs to another customer (Customer B cannot update Customer A item)', async () => {
    const service = new CartService();
    mockQuery.mockResolvedValueOnce([]);

    await expect(
      service.update('item-a-id', { quantity: 3 }, customerB, correlation)
    ).rejects.toMatchObject({
      status: 404,
      response: { code: 'NOT_FOUND' },
    });
  });



  test.each([1, 3, 4])('D-292 stale quantity 2 cannot overwrite a locked quantity of 5 with %i', async quantity => {
    const line = { id: 'line', variant_id: 'v', store_id: 's', cart_id: 'cart', quantity: 2 };
    const service = new CartService();
    jest.spyOn(service, 'quoteItems').mockResolvedValue([{ ...line, available_quantity: 5 }] as any);
    mockQuery.mockResolvedValueOnce([line])
      .mockResolvedValueOnce([{ id: line.cart_id }])
      .mockResolvedValueOnce([{ ...line, quantity: 5 }]);
    await expect(service.update(line.id, { quantity, expected_quantity: 2 }, customerA, correlation))
      .rejects.toMatchObject({ status: 409, response: { code: 'CART_ITEM_CHANGED' } });
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  test.each(['increment', 'switch', 'delete'])('D-406 D-456 reject %s on a replaced variant', async action => {
    const line = { id: 'line', variant_id: 'blue', store_id: 's', cart_id: 'cart', quantity: 1 };
    const service = new CartService();
    jest.spyOn(service, 'quoteItems').mockResolvedValue([{ ...line, available_quantity: 10 }] as any);
    mockQuery.mockResolvedValueOnce([line]).mockResolvedValueOnce([{ id: 'cart' }]).mockResolvedValueOnce([line]);
    const operation = action === 'delete'
      ? service.remove(line.id, customerA, correlation, 1, 'red')
      : service.update(line.id, { quantity: 2, expected_quantity: 1, expected_variant_id: 'red',
          ...(action === 'switch' ? {variant_id: 'blue'} : {}) }, customerA, correlation);
    await expect(operation).rejects.toMatchObject({ status: 409, response: { code: 'CART_ITEM_CHANGED' } });
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  // --- removeCartItem Tests ---
  test('remove rejects when item does not exist or belongs to another customer', async () => {
    const service = new CartService();
    mockQuery.mockResolvedValueOnce([]);

    await expect(service.remove('item-other-id', customerA, correlation)).rejects.toMatchObject({
      status: 404,
      response: { code: 'NOT_FOUND' },
    });
  });

  test('D-292: stale deletion checks the row again after the cart lock', async () => {
    const service = new CartService();
    const item = { id: 'line', cart_id: 'cart', quantity: 2 };
    mockQuery.mockResolvedValueOnce([item]);
    mockQuery.mockResolvedValueOnce([{ id: item.cart_id }]);
    mockQuery.mockResolvedValueOnce([{ ...item, quantity: 5 }]);
    await expect(service.remove(item.id, customerA, correlation, 2)).rejects.toMatchObject({
      status: 409,
      response: { code: 'CART_ITEM_CHANGED' },
    });
    expect(mockQuery).toHaveBeenCalledTimes(3);
  });

  test('remove successfully deletes item and returns OperationResult', async () => {
    const service = new CartService();
    const itemId = 'item-to-remove';
    const cartId = 'cart-a-id';

    // 1. findItemWithOwnership returns row
    mockQuery.mockResolvedValueOnce([
      {
        id: itemId,
        cart_id: cartId,
        product_id: '10000000-0000-4000-8000-000000000080', variant_id: 'var-1',
        store_id: 'store-1',
        quantity: 1,
        added_at: new Date(),
      },
    ]);
    mockQuery.mockResolvedValueOnce([{ id: cartId }]); // lock cart
    mockQuery.mockResolvedValueOnce([{ id: itemId, cart_id: cartId, quantity: 1 }]); // re-read under lock
    // delete query
    mockQuery.mockResolvedValueOnce([]);
    // update cart query
    mockQuery.mockResolvedValueOnce([]);

    const result = await service.remove(itemId, customerA, correlation, 1);
    expect(result).toEqual({
      status: 'SUCCESS',
      message: 'Đã xóa sản phẩm khỏi giỏ hàng.',
      correlation_id: correlation,
    });
  });
});
