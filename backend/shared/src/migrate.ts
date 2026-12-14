import { Client } from 'pg';
import { resolve } from 'node:path';
import { required } from './config';
import { applyMigrations } from './migrations';
const services: Record<string,string>={M1:'catalog-service',M2:'commerce-service',M3:'identity-store-service',M4:'ai-service'};
async function main() {
  const all=['M3','M1','M2','M4'];
  const selected=(process.env.MIGRATE_SERVICES ?? all.join(',')).split(',').map(value=>value.trim()).filter(Boolean);
  if(!selected.length || selected.some(id=>!all.includes(id)) || new Set(selected).size!==selected.length) {
    throw new Error('MIGRATE_SERVICES must be a comma-separated list of unique service IDs: M3,M1,M2,M4');
  }
  for(const id of selected) {
    const urlName=id==='M3' && process.env.MIGRATE_M3_TEST_DATABASE==='1' ? 'M3_TEST_DATABASE_URL' : `${id}_DATABASE_URL`;
    const client=new Client({connectionString:required(urlName)}); await client.connect();
    try {await applyMigrations(client,resolve(process.cwd(),services[id],'migrations'),id);}
    finally {await client.end();}
  }
}
main().catch(error=>{console.error('Migration failed:',error instanceof Error ? error.message : 'unknown');process.exit(1);});
