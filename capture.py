from contextlib import closing
"""Capture a local source collection by digest. No source files are modified."""
import argparse, hashlib, shutil, sqlite3, tempfile
from pathlib import Path

def digest(p):
    with p.open('rb') as f:
        return hashlib.file_digest(f,'sha256').hexdigest()

def blob(root, key):
    return root/'objects'/key[:2]/key

def put(src, dest, key):
    if not dest.exists():
        dest.parent.mkdir(parents=True,exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=dest.parent,delete=False) as f:
            temp=Path(f.name)
            with src.open('rb') as s:
                shutil.copyfileobj(s,f,1024*1024)
        if digest(temp)!=key:
            raise ValueError(f'Changed source: {src}')
        temp.replace(dest)
    elif digest(dest)!=key:
        raise ValueError(f'Damaged copy: {dest}')

def capture(src,store,folders):
    src,store=src.resolve(),store.resolve()
    if store.is_relative_to(src):
        raise ValueError('Use a destination outside the source')
    store.mkdir(parents=True,exist_ok=True)
    with closing(sqlite3.connect(store/'inventory.sqlite')) as con:
        con.execute('CREATE TABLE IF NOT EXISTS files(path TEXT PRIMARY KEY,sha256 TEXT NOT NULL,bytes INTEGER,mtime INTEGER,access TEXT)')
        checked=set()
        for name in folders:
            folder=(src/name).resolve()
            if not folder.is_relative_to(src) or not folder.exists():
                raise ValueError(name)
            count=size=0
            for p in sorted(folder.rglob('*')) if folder.is_dir() else [folder]:
                if p.is_symlink() or not p.resolve().is_relative_to(src):
                    raise ValueError(p)
                if not p.is_file() or '__pycache__' in p.parts: continue
                rel=p.relative_to(src).as_posix()
                st=p.stat()
                if con.execute('select 1 from files where path=? and mtime=? and bytes=?',(rel,st.st_mtime_ns,st.st_size)).fetchone(): continue
                key=digest(p)
                old=con.execute('select sha256 from files where path=?',(rel,)).fetchone()
                if old and old[0]!=key: raise ValueError('Create a new capture for changed file: '+rel)
                if key not in checked:
                    put(p,blob(store,key),key)
                    checked.add(key)
                con.execute('insert or ignore into files values(?,?,?,?,?)',(rel,key,st.st_size,st.st_mtime_ns,'local-only'))
                size+=st.st_size
                count+=1
                if count%100==0: con.commit()
            con.commit()
            print(name,count,size,flush=True)
        print(con.execute('select count(*),count(distinct sha256),sum(bytes) from files').fetchone())
if __name__=='__main__':
    a=argparse.ArgumentParser()
    for n in ('source','store'): a.add_argument(n,type=Path)
    a.add_argument('folders',nargs='+')
    x=a.parse_args()
    capture(x.source.resolve(),x.store.resolve(),x.folders)
