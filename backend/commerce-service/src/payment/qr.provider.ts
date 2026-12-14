import { ApiError } from '../../../shared/src/errors';
import {sepayConfiguration} from './sepay.config';
// Bank-transfer QR instructions only. No debit, network call or success inference.
export function sepayTestQr(reference:string,amount:number):string {
  const {account,bank}=sepayConfiguration();
  if(!Number.isSafeInteger(amount) || amount<=0)throw new ApiError(409,'PAYMENT_AMOUNT_INVALID','Số tiền thanh toán không hợp lệ.');
  const url=new URL('https://vietqr.app/img');
  url.search=new URLSearchParams({acc:account,bank,amount:String(amount),des:reference,template:'compact'}).toString();
  return url.toString();
}
