process.env.SERVICE_ID = process.env.SERVICE_ID ?? 'M1';
import { runWorker } from '../../shared/src/outbox-relay';
import { entities } from './entities';

runWorker({ serviceId: 'M1', entities });
