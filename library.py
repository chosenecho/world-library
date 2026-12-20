from contextlib import closing
"""Local read-only catalog and evidence lookup."""
import argparse,json,sqlite3
from pathlib import Path
from capture import blob,digest

def lookup(store,name):
    for root in (store,store/'supplement'):
        with closing(sqlite3.connect((root/'inventory.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
            row=db.execute('select sha256 from files where path=?',(name,)).fetchone()
        if row:
            p=blob(root,row[0])
            if digest(p)!=row[0]:raise ValueError(name)
            return str(p)
    raise KeyError(name)

def main():
    a=argparse.ArgumentParser()
    a.add_argument('--store',type=Path,default=Path(__file__).resolve().parent.parent/'world-library-data')
    a.add_argument('--release',default='independent-v2')
    sub=a.add_subparsers(dest='action',required=True)
    p=sub.add_parser('read')
    p.add_argument('entity')
    p.add_argument('metric')
    p.add_argument('year',type=int)
    p=sub.add_parser('file')
    p.add_argument('path')
    p=sub.add_parser('objects')
    p.add_argument('collection')
    p.add_argument('host')
    q=a.parse_args()
    store=q.store.resolve()
    if q.action=='file':
        print(lookup(store,q.path))
        return
    cat=store/'releases'/q.release/'catalog.sqlite'
    with closing(sqlite3.connect(cat.as_uri()+'?mode=ro',uri=True)) as db:
        db.row_factory=sqlite3.Row
        if q.action=='read':
            rows=db.execute('select r.*,metadata from reading r join definition d on r.metric=d.id where entity=? and metric=? and year=?',(q.entity,q.metric,q.year))
        else:
            rows=db.execute('select payload from objects where collection=? and host=? limit 50',(q.collection,q.host))
        for r in rows:
            item=dict(r)
            for k in ['metadata','payload']:
                if k in item:item[k]=json.loads(item[k])
            print(json.dumps(item,ensure_ascii=False))
if __name__=='__main__':main()
