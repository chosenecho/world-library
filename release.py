"""Publish the domain data produced during this build, never a prior website."""
from pathlib import Path
import json,sqlite3,shutil,sys
from capture import digest

def make(root,out):
    root=Path(root)
    assets=root/'atlas'
    files={line[66:]:line[:64] for line in (assets/'SHA256SUMS.txt').read_text().splitlines()}
    out.mkdir(parents=True)
    (out/'assets').mkdir()
    for n,h in files.items():
        if Path(n).name!=n: raise ValueError(n)
        dest=out/'assets'/n
        shutil.copyfile(assets/n,dest)
        if digest(dest)!=h: raise ValueError(n)
    def data(name):
        return json.loads((assets/name).read_text('utf8').split('=',1)[1].strip().rstrip(';'))
    db=sqlite3.connect(out/'catalog.sqlite')
    db.executescript("""
    create table definition(id text primary key, metadata text);
    create table reading(entity text,metric text references definition,year integer,value real,note text,source text,kind text,evidence text,primary key(entity,metric,year,source)) without rowid;
    create table objects(collection text,id text,host text,payload text,occurrence integer, primary key(collection,id,occurrence));
    create table legacy(path text primary key,sha256 text);
    """)
    db.execute("attach database ? as old",(str(out/'assets/atlas.sqlite'),))
    for table in ['entity','source','metric','feature']:
        db.execute(f'create table {table} as select * from old.{table}')
    db.executemany('insert into legacy values(?,?)',files.items())
    def dump(v):return json.dumps(v,ensure_ascii=False,separators=(',',':'))
    supplements=json.loads((root/'data/curated/indicator-supplements.json').read_bytes())['observations']
    lookup={(r['entity'],r['metric_id'],r['year']):r for r in supplements}
    def add(e,m,y,v,note):
        r=lookup.pop((e,m,int(y)),{})
        if r and r['value']!=v: raise ValueError((e,m,y))
        db.execute('insert into reading values(?,?,?,?,?,?,?,?)',(e,m,int(y),v,note,r.get('source',defs[m]['source']),r.get('observation_kind','legacy'),r.get('evidence_path')))
    w=data('nations.js')
    extras=data('strength-data.js')['extra']
    defs=w['metrics']|{m['id']:m for m in extras}
    for k,m in defs.items():
        db.execute('insert into definition values(?,?)',(k,dump({a:b for a,b in m.items() if a!='values'})))
    for e,row in w['obs'].items():
        for m,series in row.items():
            for y,v in series.items(): add(e,m,y,v,w['flags'].get(e,{}).get(m,{}).get(y,''))
    for m in extras:
        for e,y,v,n in m['values']:add(e,m['id'],y,v,n)
    if lookup:raise ValueError(len(lookup))
    if db.execute('select count(*) from (select * from old.observation except select entity,metric,year,value from reading)').fetchone()[0]: raise ValueError('observation mismatch')
    def objects(kind,rows):
        db.executemany('insert into objects values(?,?,?,?,?)',((kind,r.get('id',str(i)),r.get('country') or r.get('host'),dump(r),i) for i,r in enumerate(rows)))
    objects('directory',data('directory-data.js')['records'])
    remote=data('remote-sensing-data.js')
    for k in ['records','estimates']:objects('remote-'+k,remote[k])
    index=data('map-platform-index.js')
    objects('relations',index['relations'])
    for c in index['chunks']:
        raw=(assets/c['file']).read_text('utf8')
        objects('map',json.loads(raw.split(']=',1)[1].strip().rstrip(';')))
    if db.execute('pragma foreign_key_check').fetchone():raise ValueError('dangling metric')
    print(db.execute('select collection,count(*) from objects group by collection').fetchall())
    print(db.execute('select count(*) from reading').fetchone())
    db.commit()
    db.close()
    (out/'changes.jsonl').write_text('{"action":"initial","scope":"full"}\n')
    (out/'README.md').write_text('本地迁移专用。禁止整包公开分发。reading 按实体、指标、年份、来源区分。legacy 仅表示沿用历史值，不能推定为直接观测。许可见 assets 下原声明与来源。',encoding='utf8')
    hashes={p.relative_to(out).as_posix():digest(p) for p in sorted(out.rglob('*')) if p.is_file()}
    (out/'manifest.json').write_text(json.dumps(dict(format=2,web_files=json.loads((root/"web_files.json").read_bytes()),version=out.name,scope='private-jingweizhi',files=hashes),indent=2),encoding='utf8')

    print('Published',out,digest(out/'manifest.json'))
