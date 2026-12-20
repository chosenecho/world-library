"""Explicit snapshot integration with preflight checks and atomic fresh output."""
import hashlib
import json
import shutil
import sqlite3
import tempfile
from pathlib import Path
from ..common.paths import ROOT

CURRENT_INPUTS = ROOT/'config/releases/gapfill2-20261219.json'


def validate_inputs(manifest):
    manifest = json.loads(Path(manifest).read_bytes())
    required = {p.relative_to(ROOT).as_posix() for p in [*(ROOT/'data/curated').glob('*.json'),*(ROOT/'config').glob('*.json')]}
    if set(manifest.get('files', {})) != required:
        raise ValueError('Input manifest must cover exactly the formal data and configuration files')
    for name, expected in manifest['files'].items():
        path = (ROOT / name).resolve()
        if not path.is_relative_to(ROOT) or not path.is_file():
            raise ValueError(f'Missing or invalid input {name}')
        with path.open('rb') as stream:
            actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        if actual != expected:
            raise ValueError(f'Input hash mismatch {name}')
    return manifest


def sync_supplements_to_database(snapshot):
    """Mirror base-metric supplements into SQLite and its international export."""
    from ..common.output import table
    data = json.loads((ROOT/'data/curated/indicator-supplements.json').read_bytes())
    db = sqlite3.connect(snapshot/'atlas.sqlite')
    try:
        base_metrics = {row[0] for row in db.execute('select id from metric')}
        inserted = 0
        for row in data['observations']:
            metric = row['metric_id']
            if metric not in base_metrics:
                continue
            entity, year, value, note = row['entity'], row['year'], row['value'], row['flag_note']
            current = db.execute('select value from observation where entity=? and metric=? and year=?',
                                 (entity, metric, year)).fetchone()
            if current is not None:
                if current[0] != value:
                    raise ValueError(f'supplement conflicts with SQLite observation {entity}/{metric}/{year}')
                continue
            db.execute('insert into observation(entity,metric,year,value) values (?,?,?,?)',
                       (entity, metric, year, value))
            if note:
                db.execute('insert into observation_status(entity,metric,year,flag) values (?,?,?,?)',
                           (entity, metric, year, note))
            inserted += 1
        db.commit()
        if db.execute('pragma integrity_check').fetchone()[0] != 'ok':
            raise ValueError('SQLite integrity check failed after supplements')
        if db.execute('pragma foreign_key_check').fetchall():
            raise ValueError('SQLite foreign key check failed after supplements')
        if inserted:
            table(snapshot, db, 'select * from observation_detail order by entity,metric,year', 'international')
            info = json.loads((snapshot/'snapshot.json').read_bytes())
            info['sha256'] = hashlib.sha256((snapshot/'atlas.sqlite').read_bytes()).hexdigest()
            tables = {name: db.execute('select count(*) from "'+name+'"').fetchone()[0]
                      for name, in db.execute("select name from sqlite_master where type in ('table','view') and name not like 'sqlite_%'")}
            info['tables'] = tables
            info['global_by_year'] = dict(db.execute('select year,count(*) from observation group by year order by year'))
            info['statistical_units'] = db.execute('select count(distinct entity) from observation').fetchone()[0]
            (snapshot/'snapshot.json').write_text(json.dumps(info, ensure_ascii=False, indent=2)+'\n', encoding='utf8')
        return inserted
    finally:
        db.close()



def generate(snapshot):
    from ..indicators.build import build as indicators
    from ..directory.build import build as directory
    from ..remote_sensing.build import build as remote
    from ..geography.map_platform import build as map_platform
    from . import library
    from ..common.paths import ROOT
    validate_inputs(CURRENT_INPUTS)
    a, d, r = indicators(snapshot), directory(snapshot), remote(snapshot)
    sync_supplements_to_database(snapshot)
    from ..geography.map_military import build_military
    from ..common.paths import ROOT
    enrolled_entities = set((ROOT/'countries.txt').read_text(encoding='utf-8-sig').split())
    military_data = json.loads((ROOT / 'data/curated/map-military.json').read_text(encoding='utf8'))
    military = build_military(enrolled_entities, military_data)
    spatial = map_platform(snapshot, military=military)
    from ..sources.pilot_release import build as build_pilot
    build_pilot(snapshot)
    from ..sources.unctad_trade_release import build as build_unctad_trade
    build_unctad_trade(snapshot)
    from ..sources.wpp_population_release import build as build_wpp_population
    build_wpp_population(snapshot)
    from ..sources.wdi_release import build as build_wdi
    from ..sources.cropland_release import build as build_cropland
    from ..sources.ember_yearly_release import build as build_ember_yearly
    build_wdi(snapshot)
    build_cropland(snapshot)
    build_ember_yearly(snapshot)
    from ..geography.map_raster_tiles import build_raster_tiles
    build_raster_tiles(snapshot)
    library.make(snapshot)
