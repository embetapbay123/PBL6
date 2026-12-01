import type {OrderTimelineRow} from './order.repository';

export const ORDER_SYSTEM_ACTOR='00000000-0000-0000-0000-000000000000';

export function orderTimelineActor(event:OrderTimelineRow,customerId:string):'SYSTEM'|'CUSTOMER'|'STORE'{
  if(event.actor_user_id===ORDER_SYSTEM_ACTOR)return 'SYSTEM';
  if(event.to_status==='CANCELLED'&&event.cancellation_actor_kind)return event.cancellation_actor_kind;
  // Old inventory workers wrote the Customer ID. These transitions are exclusively
  // worker-owned (Store commands cannot target them). Keep raw history unchanged;
  // do not infer actor from free-text cancellation reasons supplied by a user.
  if(event.from_status&&['PENDING','RECOVERING','EXPIRED'].includes(event.to_status))return 'SYSTEM';
  return event.actor_user_id===customerId?'CUSTOMER':'STORE';
}

export function orderTimelineEvent(event: OrderTimelineRow, customerId: string) {
  const reason = ['CANCELLED', 'EXPIRED'].includes(event.to_status) ? event.reason?.trim() : undefined;
  return {
    status: event.to_status,
    ...(event.from_status ? { from_status: event.from_status } : {}),
    occurred_at: new Date(event.created_at).toISOString(),
    actor_kind: orderTimelineActor(event, customerId),
    ...(reason ? { reason: reason.slice(0, 200) } : {}),
  };
}
