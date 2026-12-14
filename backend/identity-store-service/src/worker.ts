process.env.SERVICE_ID = process.env.SERVICE_ID ?? 'M3';
import { runWorker } from '../../shared/src/outbox-relay';
import { entities } from './entities';

runWorker({ serviceId: 'M3', entities });
