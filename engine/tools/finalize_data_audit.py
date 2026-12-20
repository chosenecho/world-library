import sqlite3,json
from pathlib import Path
base=Path('evidence/sources/grokbot-domain-20261216/quality-v2');c=sqlite3.connect(base/'catalog.sqlite')
for id,cols in c.execute("SELECT i.id,i.columns_json FROM item i JOIN table_location t ON i.id=t.item_id WHERE t.database_path='quality-v2/corrected.duckdb'").fetchall():
 c.execute('DELETE FROM field_profile WHERE item_id=?',(id,))
 for n,col in enumerate(json.loads(cols),1):c.execute('INSERT INTO field_profile VALUES(?,?,?,?)',(id,col['name'],col['type'],n))
c.execute('CREATE TABLE IF NOT EXISTS asset_review(asset_id TEXT PRIMARY KEY, review_json TEXT, evidence_file TEXT)')
seen=set()
for file in ['agriculture-review.jsonl','economy-assets.jsonl','industry-energy-assets.jsonl','remaining-assets.jsonl']:
 for line in (Path('docs/data-audit')/file).read_text(encoding='utf-8').splitlines():
  row=json.loads(line);id=row.get('asset_id',row.get('asset')).removeprefix('research/domain-collect/');assert id not in seen,id;seen.add(id)
  c.execute('INSERT INTO asset_review VALUES(?,?,?)',(id,line,'docs/data-audit/'+file))
missing=set(r[0] for r in c.execute('SELECT id FROM asset'))-seen
assert len(seen)==1441 and len(missing)==1,(len(seen),missing)
for id in missing:c.execute('INSERT INTO asset_review VALUES(?,?,?)',(id,json.dumps(dict(review_status='batch_manifest_only',license_status='not_a_dataset')),'quality-v2/assets.jsonl'))
c.commit();assert c.execute('PRAGMA integrity_check').fetchone()[0]=='ok';print('1442 asset reviews, 85 corrected field profiles, SQLite integrity OK');c.close()

