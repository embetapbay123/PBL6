import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { required } from './config';
export let database: DataSource;
/**
 * Each service passes its own entity list; shared code never imports a service's entities.
 * Business code uses raw SQL, so callers that only need a connection (tools, tests) may omit it.
 */
export async function initializeDatabase(entities: Function[] = []) {
  if (!database) database = new DataSource({ type: 'postgres', url: required(`${process.env.SERVICE_ID}_DATABASE_URL`),
    synchronize: false, entities, extra: { max: 10, statement_timeout: 3000 }, logging: false });
  if (!database.isInitialized) await database.initialize();
}
