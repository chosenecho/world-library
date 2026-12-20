"""Full local integrity audit and explicit CSV corrections. Originals retained."""
import csv, hashlib, io, json, sqlite3, zipfile
from collections import Counter
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
BASE=ROOT/'evidence/sources/grokbot-domain-20261216'
OUT=BASE/'quality-v2'
def run():
 import duckdb
 OUT.mkdir(exist_ok=True)
 old=sqlite3.connect('file:'+str(BASE/'quality-v1/catalog.sqlite')+'?mode=ro',uri=True)
 target=OUT/'catalog.sqlite'
 if target.exists(): raise FileExistsError(target)
 c=sqlite3.connect(target);old.backup(c);c.row_factory=sqlite3.Row
 c.execute('CREATE TABLE asset_audit(asset_id TEXT PRIMARY KEY, actual_size INTEGER, actual_sha256 TEXT, integrity TEXT, review_status TEXT)')
 rows=[]
 for a in c.execute('SELECT * FROM asset ORDER BY id').fetchall():
  p=ROOT/a['path'];size=None;digest=None
  if p.is_file():
   size=p.stat().st_size
   with p.open('rb') as f: digest=hashlib.file_digest(f,'sha256').hexdigest()
  status='match' if digest==a['sha256'] and size==a['size'] else 'mismatch_or_missing'
  c.execute('INSERT INTO asset_audit VALUES(?,?,?,?,?)',(a['id'],size,digest,status,'local_integrity_only'))
  rows.append(dict(asset_id=a['id'],domain=a['domain'],path=a['path'],size=size,sha256=digest,integrity=status,review_status='local_integrity_only',license_status=a['license_status']))
 with (OUT/'assets.jsonl').open('w',encoding='utf-8') as f:
  for r in rows: f.write(json.dumps(r,ensure_ascii=False)+chr(10))
 d=duckdb.connect(str(OUT/'corrected.duckdb'))
 c.execute('CREATE TABLE parse_correction(item_id TEXT PRIMARY KEY, corrected_table TEXT, rows INTEGER, columns INTEGER, original_columns INTEGER, member_sha256 TEXT)')
 corrections=[]
 for item in c.execute('SELECT * FROM item WHERE table_name IS NOT NULL').fetchall():
  cols=json.loads(item['columns_json'])
  if not any(',' in x['name'] and ('Code' in x['name'] or 'Year' in x['name']) for x in cols): continue
  asset=c.execute('SELECT path FROM asset WHERE id=?',(item['asset_id'],)).fetchone()[0]
  with zipfile.ZipFile(ROOT/asset) as z: raw=z.read(item['member'].split('!/',1)[1])
  reader=csv.reader(io.StringIO(raw.decode('utf-8-sig'),newline=''));header=next(reader);data=list(reader)
  if len(header)!=len(set(header)) or any(len(r)!=len(header) for r in data): raise ValueError(item['member'])
  table='corrected_'+item['id']
  names=','.join('"'+h.replace('"','""')+'" VARCHAR' for h in header)
  d.execute(f'CREATE TABLE {table} ({names})')
  slots=','.join('?' for _ in header)
  d.executemany(f'INSERT INTO {table} VALUES ({slots})',data)
  assert d.execute(f'SELECT * FROM {table}').fetchall()==[tuple(r) for r in data]
  record=(item['id'],table,len(data),len(header),len(cols),hashlib.sha256(raw).hexdigest())
  c.execute('INSERT INTO parse_correction VALUES(?,?,?,?,?,?)',record)
  corrections.append(dict(zip(['item_id','table','rows','columns','original_columns','member_sha256'],record)))
 for filename,asset in [('pilot-unctad-trade.json','science/innovation-trade/UNCTAD_US_IctGoods.csv.7z'),('pilot-wpp-togo.json','population/WPP2024_CSV_files_update.zip')]:
  m=json.loads((ROOT/'data/curated'/filename).read_text(encoding='utf-8'))['source']
  c.execute('UPDATE dataset_profile SET license=?,license_evidence=?,verification=? WHERE asset_id=?',(m['license'],m.get('terms_url',m.get('release_note',m['license_url'])),'Verified curated scope only. See '+filename,asset))
 report=dict(assets=len(rows),domains=dict(Counter(r['domain'] for r in rows)),integrity=dict(Counter(r['integrity'] for r in rows)),corrected_tables=corrections,original_item_status=dict(c.execute('SELECT status,count(*) FROM item GROUP BY status').fetchall()),license_scope='Asset audit means local integrity only. Dataset reviews remain separate. No batch permission inferred.')
 (OUT/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+chr(10),encoding='utf-8')
 c.commit();assert c.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
 d.close();c.close();old.close();print(json.dumps(report,ensure_ascii=False))
if __name__=='__main__': run()

