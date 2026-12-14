import {describe,test,expect} from '@jest/globals';
import {creditRefundToWallet,returnRefundAmount,walletRefundsEnabled} from '../../commerce-service/src/payment/wallet-credit';
import {reverseClosedVoucherUses} from '../../commerce-service/src/voucher/voucher-reversal';

type Call={sql:string;args:unknown[]};
function fakeManager(answer:(sql:string,args:unknown[])=>unknown=()=>[]) {
  const calls:Call[]=[];
  const manager:any={
    queryRunner:{isTransactionActive:true},
    async query(sql:string,args:unknown[]=[]) {calls.push({sql,args});return answer(sql,args);},
  };
  return {manager,calls};
}
const order={id:'11111111-1111-4111-8111-11111111aaaa',store_id:'22222222-2222-4222-8222-222222222222',customer_user_id:'33333333-3333-4333-8333-333333333333',payable_vnd:'354100',shipping_vnd:'20000'};
const payment={id:'44444444-4444-4444-8444-444444444444',status:'SUCCEEDED',collected_vnd:'354100',refunded_vnd:'0'};

describe('BR-46 refund amount and destination',()=>{
  test('a change-of-mind return keeps the original delivery fee',()=>{
    expect(returnRefundAmount(order,'CUSTOMER')).toBe(334100n);
    expect(returnRefundAmount(order,'STORE')).toBe(354100n);
    expect(returnRefundAmount({payable_vnd:'15000',shipping_vnd:'20000'},'CUSTOMER')).toBe(15000n);
  });
  test('refunds go to the wallet unless REFUND_DESTINATION=provider',()=>{
    expect(walletRefundsEnabled({})).toBe(true);
    expect(walletRefundsEnabled({REFUND_DESTINATION:'provider'})).toBe(false);
  });
  test('a wallet credit settles refund, payment and journal together',async()=>{
    const {manager,calls}=fakeManager(sql=>{
      if(sql.includes('INSERT INTO customer_wallet'))return [{balance_vnd:'334100'}];
      if(sql.includes('INSERT INTO wallet_transaction'))return [{id:'55555555-5555-4555-8555-555555555555'}];
      return [];
    });
    const refund={id:'66666666-6666-4666-8666-666666666666',amount_vnd:'334100',status:'REQUESTED'};
    const result=await creditRefundToWallet(manager,{order,payment,refund,trace:'t',label:'Hoàn tiền đơn #1111AAAA'});
    expect(result.status).toBe('SUCCEEDED');
    const text=calls.map(call=>call.sql).join('\n');
    expect(text).toContain("UPDATE refund SET status='SUCCEEDED'");
    expect(calls.find(call=>call.sql.includes("UPDATE payment SET status='REFUNDED'"))?.args).toEqual([payment.id,'334100']);
    expect(calls.find(call=>call.sql.includes('INSERT INTO money_movement'))?.args).toContain('WALLET_CREDIT');
  });
  test('a wallet credit never exceeds the collected amount or repeats',async()=>{
    const {manager}=fakeManager();
    const refund={id:'r',amount_vnd:'400000',status:'REQUESTED'};
    await expect(creditRefundToWallet(manager,{order,payment,refund,trace:'t',label:'x'})).rejects.toThrow();
    await expect(creditRefundToWallet(manager,{order,payment:{...payment,refunded_vnd:'354100'},refund:{...refund,amount_vnd:'1000'},trace:'t',label:'x'})).rejects.toThrow();
  });
});

describe('BR-30 voucher use comes back when the purchase closes before delivery',()=>{
  test('nothing moves while another order of the group still uses the voucher',async()=>{
    const {manager,calls}=fakeManager(()=>[]);
    expect(await reverseClosedVoucherUses(manager,'g','CANCELLED')).toEqual([]);
    expect(calls.some(call=>call.sql.includes('DELETE FROM voucher_redemption'))).toBe(false);
  });
  test('closed uses move to the reversal table and their reservations are released',async()=>{
    const {manager,calls}=fakeManager(sql=>sql.includes('SELECT DISTINCT r.voucher_id')?[{voucher_id:'v1'},{voucher_id:'v2'}]:[]);
    expect(await reverseClosedVoucherUses(manager,'g','CONFIRM_TIMEOUT')).toEqual(['v1','v2']);
    expect(calls.find(call=>call.sql.includes('DELETE FROM voucher_redemption'))?.args).toEqual(['g',['v1','v2'],'CONFIRM_TIMEOUT']);
    expect(calls.some(call=>call.sql.includes("SET status='RELEASED'"))).toBe(true);
  });
});

describe('D-85 partial returns',()=>{
  const {partialReturnBase}=require('../../commerce-service/src/payment/wallet-credit');
  const {decodeEvidence}=require('../../commerce-service/src/returns/returns.service');
  const order={payable_vnd:'190000',shipping_vnd:'20000',goods_vnd:'200000'};
  test('a whole-order return keeps payable and shipping',()=>{
    expect(partialReturnBase(order,false,[])).toEqual({payable_vnd:190000n,shipping_vnd:20000n});
    expect(partialReturnBase(order,true,[{quantity:2,unit_price_vnd:100000}])).toEqual({payable_vnd:190000n,shipping_vnd:20000n});
  });
  test('some lines refund their share of the discounted goods, never shipping',()=>{
    // goods 200k, discount 30k, shipping 20k: goods paid 170k; one of two units is half.
    expect(partialReturnBase(order,true,[{quantity:1,unit_price_vnd:100000}])).toEqual({payable_vnd:85000n,shipping_vnd:0n});
  });
  test('evidence must really be an image of the declared type',()=>{
    const jpeg=Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(20)]).toString('base64');
    expect(decodeEvidence({content_type:'image/jpeg',data_base64:jpeg}).data.length).toBe(24);
    expect(()=>decodeEvidence({content_type:'image/png',data_base64:jpeg})).toThrow('JPG, PNG hoặc WebP');
  });
});
