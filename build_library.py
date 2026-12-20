"""Build the private offline selection from primary records in a clean workspace."""
import argparse,json,os,shutil,subprocess,sys
from pathlib import Path

HERE=Path(__file__).resolve().parent

def run(root,*args):
    env=dict(os.environ,PYTHONPATH=str(HERE/'.deps'),JING_OFFLINE='1',PYTHONUTF8='1',
             PYTHONDONTWRITEBYTECODE='1',OPENBLAS_NUM_THREADS='1')
    print('Running',*args,flush=True)
    subprocess.run([sys.executable,'-B','-X','utf8','-u',*args],cwd=root,env=env,check=True)

def prepare(store,root):
    from raw_build import restore
    shutil.copytree(HERE/'engine',root,ignore=shutil.ignore_patterns('__pycache__'))
    restore(store,root)

def generate(root):
    for step in json.loads((root/'steps.json').read_bytes()):
        run(root,step+'.py')
    run(root,'-c',"from pathlib import Path;from src.jingweizhi.pipeline.integrate import generate;generate(Path('atlas'))")
    run(root,'verify.py','atlas','--raw','--staging')
    run(root,'verify_japan.py','--raw')
    run(root,'verify_evaluation.py','atlas')

def main():
    a=argparse.ArgumentParser(description=__doc__)
    for k in ('store','work','output'):a.add_argument('--'+k,type=Path,required=True)
    args=a.parse_args()
    if args.output.exists():raise FileExistsError(args.output)
    root=args.work.resolve()
    prepare(args.store.resolve(),root)
    generate(root)
    from release import make
    make(root,args.output.resolve())

if __name__=='__main__':main()
