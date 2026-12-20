import json,sqlite3,duckdb,hashlib
from pathlib import Path
base=Path('evidence/sources/grokbot-domain-20261216/quality-v2')
c=sqlite3.connect(base/'catalog.sqlite');c.row_factory=sqlite3.Row
d=duckdb.connect(str(base/'corrected.duckdb'))
merges=[]
for group,file,key in [('wb','docs/data-audit/wb-parse-corrections.json','corrections'),('wid','docs/data-audit/wid-parse-corrections.json','tables')]:
 report=json.load(open(file,encoding='utf-8'))
 path=Path('work/'+group+'-corrected.duckdb').resolve().as_posix()
 d.execute("ATTACH '"+path+"' AS incoming (READ_ONLY)")
 for r in report[key]:
  table=r['table_name'];count=r.get('row_count',r.get('corrected_row_count'))
  d.execute(f'CREATE TABLE "{table}" AS SELECT * FROM incoming."{table}"')
  assert d.execute(f'SELECT count(*) FROM "{table}"').fetchone()[0]==count
  assert d.execute(f'SELECT * FROM "{table}"').fetchall()==d.execute(f'SELECT * FROM incoming."{table}"').fetchall()
  cols=[dict(name=x[0],type=x[1]) for x in d.execute(f'DESCRIBE "{table}"').fetchall()]
  c.execute('UPDATE item SET table_name=?,row_count=?,columns_json=?,detail=? WHERE id=?',(table,count,json.dumps(cols),'Corrected in quality-v2/corrected.duckdb; original preserved. See '+file,r['item_id']))
  merges.append(dict(item_id=r['item_id'],table=table,rows=count,verification='all_cells_match',group=group))
 if group=='wb': d.execute('CREATE TABLE wb_preamble AS SELECT * FROM incoming.wb_preamble')
 d.execute('DETACH incoming')
for r in c.execute('SELECT * FROM parse_correction').fetchall():
 cols=[dict(name=x[0],type=x[1]) for x in d.execute('DESCRIBE '+r['corrected_table']).fetchall()]
 c.execute('UPDATE item SET table_name=?,row_count=?,columns_json=?,detail=? WHERE id=?',(r['corrected_table'],r['rows'],json.dumps(cols),'Corrected comma delimiter. See parse_correction and quality-v2/corrected.duckdb',r['item_id']))
 c.execute('INSERT INTO issue VALUES(?,?,?)',(r['item_id'],'parse_corrected','Original delimiter misidentified. Corrected table in quality-v2/corrected.duckdb.'))
# An explicit location map prevents accidentally querying corrected tables in the old DB.
c.execute('CREATE TABLE table_location(item_id TEXT PRIMARY KEY, database_path TEXT, table_name TEXT)')
new_tables={r['table'] for r in merges}|{r['corrected_table'] for r in c.execute('SELECT * FROM parse_correction')}
for row in c.execute('SELECT id,table_name FROM item WHERE table_name IS NOT NULL').fetchall():
 location='quality-v2/corrected.duckdb' if row['table_name'] in new_tables else 'data.duckdb'
 c.execute('INSERT INTO table_location VALUES(?,?,?)',(row['id'],location,row['table_name']))
assert c.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
c.commit();c.close();d.close()
(base/'merge-report.json').write_text(json.dumps(dict(tables=len(merges)+3,additional=merges,validation='All copied cells compared; SQLite integrity ok'),indent=2),encoding='utf-8')
print(len(merges)+3,'tables merged')

