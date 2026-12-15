import { toOrderDto } from '../../commerce-service/src/order/order-dto';

const row = (refunded_vnd?: string) => ({
  id: 'o1', purchase_group_id: 'g1', customer_user_id: 'c1', store_id: 's1', address_snapshot: {},
  shipping_mode: 'PLATFORM', status: 'COMPLETED', payment_method: 'COD', payment_expires_at: null,
  goods_vnd: '927000', store_discount_vnd: '80000', platform_discount_vnd: '0', shipping_vnd: '20000',
  payable_vnd: '867000', version: 3, created_at: new Date('2026-12-15T06:28:24Z'),
  payment_status: 'REFUNDED', refund_status: 'SUCCEEDED', refunded_vnd, items: [],
}) as any;

describe('order refunded amount', () => {
  it('states a partial refund so clients do not show the order as fully refunded', () => {
    const dto = toOrderDto(row('291470')) as any;
    expect(dto.refunded_vnd).toBe(291470);
    expect(dto.amounts.payable_vnd).toBe(867000);
  });

  it('leaves the field out when nothing was refunded', () => {
    expect(toOrderDto(row('0'))).not.toHaveProperty('refunded_vnd');
    expect(toOrderDto(row())).not.toHaveProperty('refunded_vnd');
  });
});
