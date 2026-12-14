import reference from './data/vietnam-addresses.json';
import {ApiError} from './errors';

/** Accent- and prefix-insensitive key, so "ha noi" and "Thành phố Hà Nội" match. */
export function addressKey(value:string):string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[đĐ]/g,'d').toLowerCase()
    .replace(/^(tinh|thanh pho|tp\.?|phuong|xa|dac khu)\s+/,'').replace(/\s+/g,' ').trim();
}

/** Vietnamese mobile or landline number: 10 digits starting with 0, or +84 followed by 9 digits. */
export function normalizePhone(value:string):string {
  const compact=value.replace(/[\s.()-]/g,'');
  const local=compact.startsWith('+84')?'0'+compact.slice(3):compact.startsWith('84')&&compact.length===11?'0'+compact.slice(2):compact;
  if(!/^0\d{9}$/.test(local))throw new ApiError(422,'PHONE_INVALID','Số điện thoại cần 10 chữ số, bắt đầu bằng 0 (ví dụ 0912345678).');
  return local;
}

/**
 * D-02: the province and ward must be in the 34-province list (provinces.open-api.vn v2). Returns the
 * official names. District is no longer part of the address model.
 */
export function checkProvinceWard(city:string,ward:string):{city:string;ward:string} {
  const province=reference.provinces.find(item=>addressKey(item.name)===addressKey(city));
  if(!province)throw new ApiError(422,'PROVINCE_INVALID','Tỉnh/thành phố không có trong danh sách. Chọn từ gợi ý.');
  const match=province.wards.find(item=>addressKey(item)===addressKey(ward));
  if(!match)throw new ApiError(422,'WARD_INVALID','Phường/xã không thuộc '+province.name+'. Chọn từ gợi ý.');
  return {city:province.name,ward:match};
}

/** Same province, by official name; used for the delivery fee zone. */
export function sameProvince(a?:string|null,b?:string|null):boolean {
  return !!a&&!!b&&addressKey(a)===addressKey(b);
}
