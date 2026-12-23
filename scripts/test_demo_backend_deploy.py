"""Execute the deploy shell with fake external services in a disposable tools image."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
IMAGE=os.getenv('PBL6_DEPLOY_SCRIPT_TEST_IMAGE')
# On Linux the bind mount keeps container ownership; root-owned backups could not be cleaned up.
CONTAINER_USER=f'{os.getuid()}:{os.getgid()}' if hasattr(os,'getuid') else 'root'
COHORT={'m1','m2','m3','delivery','worker-m1','worker-m2','worker-m3','worker-refund'}

@unittest.skipUnless(IMAGE,'Set PBL6_DEPLOY_SCRIPT_TEST_IMAGE to a built Node tools image')
class BackendDeployment(unittest.TestCase):
    def run_deploy(self,failure=''):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);runtime=root/'pbl6-demo';runtime.mkdir();(root/'bin').mkdir()
            archive=runtime/'backend-update.tar.gz'
            with tarfile.open(archive,'w:gz') as out:
                data=b'FROM node:22\n';entry=tarfile.TarInfo('backend/Dockerfile');entry.size=len(data);out.addfile(entry,io.BytesIO(data))
            revision=hashlib.sha256(archive.read_bytes()).hexdigest()
            archive.rename(runtime/('backend-update-'+revision+'.tar.gz'))
            docker='''#!/usr/bin/env -S node --
const fs=require('fs'),a=process.argv.slice(2);fs.appendFileSync('/task/commands.jsonl',JSON.stringify(a)+'\\n');
if(a[0]==='image'&&a[1]==='inspect')console.log(a.join(' ').includes('org.opencontainers')?process.env.REVISION:'sha256:candidate');
else if(a[0]==='inspect')console.log(a.includes('{{.Image}}')?(process.env.FAIL==='version'&&a.at(-1)==='container-worker-m2'?'sha256:old':'sha256:candidate'):a.includes('{{.State.Running}}')?'true':'0');
else if(a.includes('ps'))console.log('container-'+a.at(-1));
else if(a.includes('logs'))console.log('worker-ready RECONCILIATION_READY');
if(process.env.FAIL==='migration'&&a.includes('dist/shared/src/migrate.js'))process.exit(9);
'''
            python='''#!/usr/bin/env -S node --
const fs=require('fs'),[file,image,...services]=process.argv.slice(3);fs.writeFileSync(file,JSON.stringify({services:Object.fromEntries(services.concat('tools').map(s=>[s,{image}]))}));
'''
            for name,code in [('docker',docker),('python3',python),('curl','#!/bin/sh\nexit 0\n')]:
                (root/'bin'/name).write_text(code,encoding='utf-8',newline='\n')
            command=['docker','run','--rm','--user',CONTAINER_USER,'-v',str(root)+':/task','-v',str(ROOT/'scripts/deploy-demo-backend.sh')+':/source.sh:ro','-e','HOME=/task','-e','REVISION='+revision,'-e','FAIL='+failure,IMAGE,'bash','-c','chmod +x /task/bin/*; export PATH=/task/bin:$PATH; bash /source.sh "$REVISION"']
            result=subprocess.run(command,capture_output=True,text=True)
            calls=[json.loads(line) for line in (root/'commands.jsonl').read_text().splitlines()]
            overlay=json.loads((runtime/'.backend-current.json').read_text())
            return result,calls,overlay,revision

    def test_all_related_processes_share_the_verified_image_before_ingress_opens(self):
        result,calls,overlay,revision=self.run_deploy();self.assertEqual(result.returncode,0,result.stderr+json.dumps(calls))
        self.assertEqual(set(overlay['services']),COHORT|{'tools'})
        self.assertEqual({s['image'] for s in overlay['services'].values()},{'pbl6-demo-node:'+revision})
        stopped=next(i for i,c in enumerate(calls) if 'stop' in c)
        migrated=next(i for i,c in enumerate(calls) if 'dist/shared/src/migrate.js' in c)
        started=next(i for i,c in enumerate(calls) if '--force-recreate' in c)
        self.assertLess(stopped,migrated);self.assertLess(migrated,started)
        self.assertTrue(COHORT.issubset(calls[stopped]));self.assertTrue(COHORT.issubset(calls[started]))
        self.assertEqual({c[-1].removeprefix('container-') for c in calls if c[:3]==['inspect','--format','{{.Image}}']},COHORT)
        self.assertTrue(any('delivery' in c and '3110/health' in c[-1] for c in calls))
        self.assertTrue(any('delivery-postgres' in c and 'pg_dump' in c for c in calls))
        self.assertEqual(calls[-1][-2:],['start','gateway']);self.assertIn('BACKEND_DEPLOY_OK',result.stdout)

    def test_migration_failure_never_starts_the_new_cohort_or_ingress(self):
        result,calls,_,_=self.run_deploy('migration');self.assertNotEqual(result.returncode,0)
        self.assertFalse(any('up' in c or 'start' in c for c in calls));self.assertNotIn('BACKEND_DEPLOY_OK',result.stdout)

    def test_a_worker_version_mismatch_keeps_ingress_closed(self):
        result,calls,_,_=self.run_deploy('version');self.assertNotEqual(result.returncode,0)
        self.assertFalse(any(c[-1]=='gateway' and ('start' in c or 'up' in c) for c in calls))
        self.assertTrue(any(c[:3]==['inspect','--format','{{.Image}}'] and c[-1]=='container-worker-m2' for c in calls))

if __name__=='__main__':unittest.main()
