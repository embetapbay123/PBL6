process.env.SERVICE_ID = process.env.SERVICE_ID ?? 'M2';
import { runWorker } from '../../shared/src/outbox-relay';
import { database } from '../../shared/src/database';
import { entities } from './entities';
import { OrderService } from './order/order.service';
import { DeliverySync } from './shipping/delivery-sync';
import { ShippingRunner } from './shipping/shipping.runner';
import { GhnAdapter, shippingConfig } from './shipping/ghn.adapter';

// Config is read up front so a misconfigured worker fails at startup, as before.
const orders = new OrderService();
const shippingSettings = shippingConfig();
let shipping: { runner: ShippingRunner; delivery: DeliverySync } | undefined;

runWorker({
  serviceId: 'M2',
  entities,
  // Order recovery keeps running right after each outbox pass, in the same single-flight loop.
  afterOutboxTick: () => orders.recoverOrders(),
  tasks: [
    {
      name: 'SHIPPING_WORKER',
      intervalMs: 5000,
      run: async () => {
        // `database` is initialised by the relay before any task runs; build the runners once.
        shipping ??= {
          runner: new ShippingRunner(database, shippingSettings, new GhnAdapter(shippingSettings)),
          delivery: new DeliverySync(database),
        };
        await shipping.runner.tick();
        await shipping.delivery.tick();
      },
    },
  ],
});
