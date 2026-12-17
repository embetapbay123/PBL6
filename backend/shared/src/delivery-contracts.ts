// Public HTTP contract of the delivery service, shared by the service and its M2 client.
export interface ParcelAddress {
  name:string;
  phone:string;
  address:string;
}
export interface CreateParcel {
  client_reference:string;
  pickup:ParcelAddress;
  destination:ParcelAddress;
  cod_amount:number;
  contents:string;
  weight:number;
  handling_note?:string;
}
export interface DeliverySnapshot extends CreateParcel {
  tracking_code:string;
  status:string;
  version:number;
  courier_name:string|null;
  note:string|null;
  collected_vnd:number;
  collected_at?:string;
  remitted_at:string|null;
  updated_at:string;
}
