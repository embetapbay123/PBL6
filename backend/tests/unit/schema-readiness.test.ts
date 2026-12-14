import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
jest.mock('../../shared/src/database',()=>({database:{query:jest.fn()}}));
import {database} from '../../shared/src/database';
import {healthController} from '../../shared/src/bootstrap';
import {REQUIRED_SCHEMA as M1} from '../../catalog-service/src/schema';
import {REQUIRED_SCHEMA as M2} from '../../commerce-service/src/schema';
import {REQUIRED_SCHEMA as M3} from '../../identity-store-service/src/schema';

test('each Node build requires the latest bundled schema',()=>{
  for(const [required,folder] of [[M1,'catalog-service'],[M2,'commerce-service'],[M3,'identity-store-service']] as const){
    const files=readdirSync(resolve(__dirname,'../../'+folder+'/migrations')).filter(f=>f.endsWith('.sql')).sort();
    expect(required).toBe(files.at(-1));
  }
});
test('a database with only the initial migration cannot report ready',async()=>{
  const Health=healthController(M2);
  const query=database.query as jest.Mock;query.mockResolvedValueOnce([]);
  await expect(new Health().ready()).rejects.toMatchObject({status:503});
  expect(query).toHaveBeenLastCalledWith(expect.stringContaining('version=$1'),[M2]);
  query.mockResolvedValueOnce([{version:M2}]);await expect(new Health().ready()).resolves.toMatchObject({status:'ready'});
});
