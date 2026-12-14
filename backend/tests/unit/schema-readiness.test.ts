import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
jest.mock('../../shared/src/database',()=>({database:{query:jest.fn()}}));
import {database} from '../../shared/src/database';
import {HealthController,requiredSchema} from '../../shared/src/bootstrap';

test('each Node build requires the latest bundled schema',()=>{
  for(const [id,folder] of [['M1','catalog-service'],['M2','commerce-service'],['M3','identity-store-service']] as const){
    const files=readdirSync(resolve(__dirname,'../../'+folder+'/migrations')).filter(f=>f.endsWith('.sql')).sort();
    expect(requiredSchema[id]).toBe(files.at(-1));
  }
});
test('a database with only the initial migration cannot report ready',async()=>{
  const previous=process.env.SERVICE_ID;process.env.SERVICE_ID='M2';
  try{
    const query=database.query as jest.Mock;query.mockResolvedValueOnce([]);
    await expect(new HealthController().ready()).rejects.toMatchObject({status:503});
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('version=$1'),[requiredSchema.M2]);
    query.mockResolvedValueOnce([{version:requiredSchema.M2}]);await expect(new HealthController().ready()).resolves.toMatchObject({status:'ready'});
  }finally{if(previous===undefined)delete process.env.SERVICE_ID;else process.env.SERVICE_ID=previous;}
});
