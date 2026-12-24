import amqp from 'amqplib';
import { randomUUID } from 'node:crypto';
import { initializeDatabase, database } from './database';
import { required } from './config';
import { applyEvent, validSampleEnvelope } from './events';
import { claimOutbox, markFailed, markPublished, OUTBOX_ALERT_ATTEMPTS, pruneProcessedEvents } from './outbox';

/** Extra periodic work a service runs next to its outbox relay (recovery, shipping sync...). */
export type WorkerTask = { name: string; intervalMs: number; run: () => Promise<void> };

export type OutboxRelayOptions = {
  serviceId: 'M1' | 'M2' | 'M3';
  entities?: Function[];
  /** Runs after every outbox tick, in the same single-flight loop (kept for M2 order recovery). */
  afterOutboxTick?: () => Promise<void>;
  tasks?: WorkerTask[];
};

const log = (level: 'warn' | 'error', service: string, code: string, extra: Record<string, unknown> = {}) =>
  process.stdout.write(JSON.stringify({ level, service, code, ...extra }) + '\n');

/**
 * Generic worker shell shared by M1–M3: publishes the local outbox to RabbitMQ and consumes the
 * bootstrap sample queue. Service-specific jobs are passed in by each service's own worker.ts,
 * so this module never imports service code.
 */
export async function startOutboxRelay(options: OutboxRelayOptions) {
  const id = options.serviceId;
  if (required('SERVICE_ID') !== id) throw new Error('SERVICE_ID does not match the worker');
  await initializeDatabase(options.entities);
  const connection = await amqp.connect(required('RABBITMQ_URL'));
  // amqplib does not reconnect. Exit so the container restart policy brings back a worker with a live
  // channel; unpublished outbox rows stay in the database and are sent then.
  let closing = false;
  connection.on('error', () => log('error', id, 'BROKER_CONNECTION_ERROR'));
  connection.on('close', () => {
    if (closing) return;
    log('error', id, 'BROKER_CONNECTION_CLOSED');
    process.exit(1);
  });
  const channel = await connection.createConfirmChannel();
  // The broker can close a channel while the connection stays up; the worker could then publish nothing.
  channel.on('error', () => log('error', id, 'BROKER_CHANNEL_ERROR'));
  channel.on('close', () => {
    if (closing) return;
    log('error', id, 'BROKER_CHANNEL_CLOSED');
    process.exit(1);
  });
  await channel.assertExchange('pbl6.events', 'topic', { durable: true });
  const queue = `pbl6.${id.toLowerCase()}.bootstrap.v1`;
  await channel.assertExchange('pbl6.dead', 'direct', { durable: true });
  await channel.assertQueue(queue + '.dead', { durable: true });
  await channel.bindQueue(queue + '.dead', 'pbl6.dead', queue);
  await channel.assertQueue(queue, {
    durable: true,
    arguments: { 'x-dead-letter-exchange': 'pbl6.dead', 'x-dead-letter-routing-key': queue },
  });
  await channel.bindQueue(queue, 'pbl6.events', 'bootstrap.example.v1');
  await channel.prefetch(1);

  const returned = new Set<string>();
  channel.on('return', message => {
    if (message.properties.messageId) returned.add(message.properties.messageId);
  });

  await channel.consume(
    queue,
    async message => {
      if (!message) return;
      try {
        let event: any;
        try {
          event = JSON.parse(message.content.toString());
        } catch {
          channel.nack(message, false, false);
          return;
        }
        if (!validSampleEnvelope(event)) {
          channel.nack(message, false, false);
          return;
        }
        await database.transaction(m =>
          applyEvent(m, event.producer, event.event_id, async () => {
            await m.query('INSERT INTO bootstrap_effect(event_id) VALUES($1) ON CONFLICT DO NOTHING', [event.event_id]);
          }),
        );
        channel.ack(message);
      } catch {
        await new Promise(r => setTimeout(r, 1000));
        channel.nack(message, false, true);
      }
    },
    { noAck: false },
  );

  // Claim with a lease in one short statement, publish without holding locks, then mark each row.
  const publishOutbox = async () => {
    const rows = await claimOutbox(database);
    for (const row of rows) {
      let published = false;
      try {
        const event = {
          event_id: row.id,
          event_type: row.event_type,
          schema_version: '1.0',
          producer: id,
          occurred_at: row.created_at,
          correlation_id: row.correlation_id,
          payload: row.payload,
        };
        returned.delete(row.id);
        channel.publish('pbl6.events', row.event_type, Buffer.from(JSON.stringify(event)), {
          persistent: true,
          mandatory: true,
          messageId: row.id,
        });
        await channel.waitForConfirms();
        if (returned.has(row.id)) throw new Error('No consumer route');
        published = true;
      } catch {
        const attempts = await markFailed(database, row);
        log(
          attempts >= OUTBOX_ALERT_ATTEMPTS ? 'error' : 'warn',
          id,
          attempts >= OUTBOX_ALERT_ATTEMPTS ? 'OUTBOX_PARKED' : 'OUTBOX_RETRY',
          { correlation_id: row.correlation_id, event_type: row.event_type, attempts },
        );
      }
      // A failed mark after a confirmed publish leaves the lease to expire and the row is sent again;
      // consumers deduplicate by event_id (inbox), so at-least-once delivery stays safe.
      if (published) await markPublished(database, row.id);
    }
  };

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await publishOutbox();
      if (options.afterOutboxTick) await options.afterOutboxTick();
    } catch {
      console.error(JSON.stringify({ service: id, code: 'WORKER_DEPENDENCY_UNAVAILABLE' }));
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, 1000);
  await tick();

  const busy = new Set<string>();
  const tasks: WorkerTask[] = [
    { name: 'OUTBOX_PRUNE', intervalMs: 10 * 60 * 1000, run: () => pruneProcessedEvents(database) },
    ...(options.tasks ?? []),
  ];
  const timers = tasks.map(task => {
    const run = async () => {
      if (busy.has(task.name)) return;
      busy.add(task.name);
      try {
        await task.run();
      } catch {
        console.error(JSON.stringify({ service: id, code: task.name + '_RETRY' }));
      } finally {
        busy.delete(task.name);
      }
    };
    void run();
    return setInterval(run, task.intervalMs);
  });

  const close = async () => {
    closing = true;
    clearInterval(timer);
    timers.forEach(clearInterval);
    while (running || busy.size) await new Promise(r => setTimeout(r, 20));
    await channel.close();
    await connection.close();
    await database.destroy();
    process.exit(0);
  };
  process.on('SIGTERM', close);
  process.on('SIGINT', close);
  console.log(JSON.stringify({ service: id, status: 'worker-ready', run_id: randomUUID() }));
}

export function runWorker(options: OutboxRelayOptions) {
  startOutboxRelay(options).catch(() => {
    console.error('Worker startup failed: check configuration/dependencies');
    process.exit(1);
  });
}
