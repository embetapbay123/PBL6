import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import database_backup
import restore_drill


class DatabaseBackup(unittest.TestCase):
    def test_delivery_and_its_isolated_restores_use_the_delivery_server(self):
        self.assertEqual(restore_drill.connection('delivery'), ('delivery-postgres', 'delivery'))
        self.assertEqual(restore_drill.connection('restore_drill_delivery_20261202'), ('delivery-postgres', 'delivery'))
        self.assertEqual(restore_drill.connection('restore_drill_m2_20261202'), ('postgres', 'postgres'))

    def test_default_backup_manifest_includes_delivery(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            manifest=root/'manifest.json'
            def dump(command,**kwargs):
                kwargs['stdout'].write(b'disposable test dump')
            with patch.object(database_backup,'ROOT',root), patch.object(database_backup.subprocess,'run',side_effect=dump) as run, patch.object(restore_drill,'snapshot',return_value={'counts':{}}), patch('sys.argv',['backup','backup','--manifest-file',str(manifest)]):
                database_backup.main()
            self.assertEqual(set(json.loads(manifest.read_text())['services']),set(restore_drill.SERVICES))
            command=run.call_args_list[-1].args[0]
            self.assertIn('delivery-postgres',command)
            self.assertEqual(command[command.index('-U')+1],'delivery')

    def test_delivery_drill_creates_a_new_database_on_the_same_server(self):
        with tempfile.TemporaryDirectory() as folder:
            dump=Path(folder)/'delivery.dump';dump.write_bytes(b'test dump')
            with patch.object(database_backup.subprocess,'run') as run, patch('sys.argv',['backup','restore-drill','--file',str(dump),'--target','restore_drill_delivery_test']):
                database_backup.main()
            self.assertEqual(run.call_count,2)
            for call in run.call_args_list:
                command=call.args[0]
                self.assertIn('delivery-postgres',command)
                self.assertEqual(command[command.index('-U')+1],'delivery')
                self.assertNotIn('--clean',command)


if __name__=='__main__':unittest.main()
