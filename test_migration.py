import sqlite3,unittest,tempfile
from contextlib import closing
from pathlib import Path
from capture import blob,capture

class Capture(unittest.TestCase):
    def test_digest_store_and_changed_path(self):
        with tempfile.TemporaryDirectory() as t:
            root=Path(t)
            src=root/'src'
            src.mkdir()
            for f in ['a','b']:(src/f).write_bytes(b'abc')
            capture(src,root/'data',['a','b'])
            with closing(sqlite3.connect(root/'data/inventory.sqlite')) as db:
                self.assertEqual(db.execute('select count(*),count(distinct sha256) from files').fetchone(),(2,1))
                key,=db.execute("select sha256 from files where path='a'").fetchone()
            self.assertEqual(blob(root/'data',key).read_bytes(),b'abc')
            (src/'a').write_bytes(b'new revision')
            with self.assertRaises(ValueError):capture(src,root/'data',['a'])
    def test_catalog(self):
        root=Path(__file__).resolve().parent.parent/'world-library-data/releases/independent-v2'
        if not root.is_dir():self.skipTest('private data unavailable')
        with closing(sqlite3.connect((root/'catalog.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
            self.assertEqual(db.execute('select count(*) from reading').fetchone()[0],185718)
            self.assertEqual(db.execute('select count(*) from reading where evidence is not null').fetchone()[0],21224)
            self.assertEqual(db.execute('select count(*) from objects where collection="remote-records"').fetchone()[0],134)
            self.assertEqual(db.execute("select round(value,2) from reading where entity='KOR' and metric='NV.IND.MANF.ZS' and year=2021").fetchone()[0],26.25)
if __name__=='__main__':unittest.main()
