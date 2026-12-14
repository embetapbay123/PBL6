import {describe,test,expect,afterEach} from '@jest/globals';
import {checkProvinceWard,normalizePhone,sameProvince} from '../../shared/src/vietnam-address';
import {deliveryFeeVnd} from '../../commerce-service/src/order/shipping-fee';
import {NotificationService} from '../../commerce-service/src/notification/notification.service';

describe('BR-51 34-province address and phone',()=>{
  test('accepts names without accents or prefixes and returns the official names',()=>{
    expect(checkProvinceWard('ha noi','ba dinh')).toEqual({city:'Thành phố Hà Nội',ward:'Phường Ba Đình'});
  });
  test('rejects an unknown province or a ward from another province',()=>{
    expect(()=>checkProvinceWard('Atlantis','Ba Đình')).toThrow('không có trong danh sách');
    expect(()=>checkProvinceWard('Hà Nội','Phường Không Có')).toThrow('không thuộc');
  });
  test('normalizes phone numbers and rejects bad ones in Vietnamese',()=>{
    expect(normalizePhone('+84 912 345 678')).toBe('0912345678');
    expect(normalizePhone('0912.345.678')).toBe('0912345678');
    expect(()=>normalizePhone('12345')).toThrow('10 chữ số');
  });
});

describe('BR-50 delivery fee zone',()=>{
  const saved=process.env.SHIPPING_INTERPROVINCE_SURCHARGE_VND;
  afterEach(()=>{if(saved===undefined)delete process.env.SHIPPING_INTERPROVINCE_SURCHARGE_VND;else process.env.SHIPPING_INTERPROVINCE_SURCHARGE_VND=saved;});
  test('same province keeps the Store fee, another province adds the surcharge',()=>{
    delete process.env.SHIPPING_INTERPROVINCE_SURCHARGE_VND;
    expect(sameProvince('Thành phố Hà Nội','ha noi')).toBe(true);
    expect(deliveryFeeVnd(20000,'Thành phố Hà Nội','Hà Nội')).toBe(20000n);
    expect(deliveryFeeVnd(20000,'Thành phố Hà Nội','Thành phố Đà Nẵng')).toBe(35000n);
  });
  test('an unknown store province counts as another zone; the surcharge is configurable',()=>{
    process.env.SHIPPING_INTERPROVINCE_SURCHARGE_VND='5000';
    expect(deliveryFeeVnd('20000',undefined,'Hà Nội')).toBe(25000n);
  });
});

describe('D-14 notifications skip the customer own actions',()=>{
  test('status history rows written by the customer are filtered out',async()=>{
    const calls:string[]=[];
    const source:any={manager:{query:async(sql:string)=>{calls.push(sql);return [{total:0,unread:0}];}}};
    const service=new NotificationService(source);
    await service.list('33333333-3333-4333-8333-333333333333').catch(()=>undefined);
    const sql=calls.join('\n');
    expect(sql.match(/actor_user_id IS DISTINCT FROM \$1/g)?.length).toBeGreaterThanOrEqual(2);
  });
});
