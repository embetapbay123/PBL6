process.env.SERVICE_ID = process.env.SERVICE_ID ?? 'M3';
import Redis from 'ioredis';
import { runWorker } from '../../shared/src/outbox-relay';
import { database } from '../../shared/src/database';
import { required } from '../../shared/src/config';
import { entities } from './entities';
import { drainAuthInvalidations } from './auth/auth-invalidation';

const redis = new Redis(required('REDIS_URL'), { maxRetriesPerRequest: 1, enableOfflineQueue: false });
redis.on('error', () => {});

runWorker({
  serviceId: 'M3',
  entities,
  tasks: [
    {
      name: 'AUTH_INVALIDATION',
      intervalMs: 500,
      run: async () => {
        await drainAuthInvalidations(database, redis);
      },
    },
  ],
});
