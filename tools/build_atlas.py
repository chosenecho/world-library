"""Rebuild the reader's optional offline cartographic artwork from Natural Earth 1:10m.

Usage: python tools/build_atlas.py <folder-with-the-inputs>
Needs numpy, Pillow, rasterio, pyshp 2.3 and shapely 2, only at authoring time.
Inputs (public domain): HYP_LR_SR_W.tif with its world file, ne_10m_admin_0_map_units.zip, ne_10m_admin_1_states_provinces_lines.zip, ne_10m_land.zip, ne_10m_lakes.zip,
ne_10m_rivers_lake_centerlines.zip and ne_10m_populated_places.zip.
https://www.naturalearthdata.com/about/terms-of-use/
The artwork contains no library records. The interface joins outlines by geographic unit.
"""

import gzip
import json
from pathlib import Path
import sys

import numpy as np
from PIL import Image
import rasterio
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_bounds
import shapefile
from shapely.geometry import shape

TARGET = Path(__file__).resolve().parent.parent / "reader" / "atlas"


def terrain(src, width, filename):
    # Apply the atlas colour scale to hypsometric tints and hillshade samples
    # in geographic coordinates. Blue shaded water is separated from land.
    height = width // 2
    result = np.empty((height, width, 3), np.uint8)

    def coast():
        for layer, fill in [("land", 0), ("lakes", 1)]:
            with shapefile.Reader(str(src / ("ne_10m_" + layer + ".zip"))) as data:
                for item in data.iterShapes():
                    yield item.__geo_interface__, fill

    mask = rasterize(
        coast(),
        (height, width),
        transform=from_bounds(-180, -90, 180, 90, width, height),
        fill=1,
        dtype="uint8",
    )
    with rasterio.open(src / "HYP_LR_SR_W.tif") as dataset:
        for row in range(0, height, 128):
            rows = min(128, height - row)
            window = rasterio.windows.Window(
                0,
                row * dataset.height / height,
                dataset.width,
                rows * dataset.height / height,
            )
            r, g, b = dataset.read(
                window=window,
                out_shape=(3, rows, width),
                resampling=Resampling.bilinear,
            ).astype(np.float32)
            sea = mask[row : row + rows]
            luminance = r * 0.36 + g * 0.54 + b * 0.10 - 181
            shade = np.clip(luminance, -105, 52) * 0.72
            green = np.clip((g - r) * 0.93, -9, 33)
            water = np.clip((b - 202) * 0.80, -14, 22)
            land_rgb = (
                227 + shade - green * 1.18,
                224 + shade + green * 0.09,
                196 + shade + green * 0.37,
            )
            water_rgb = (165 + water * 1.6, 202 + water, 211 + water * 0.84)
            for i, (land, ocean) in enumerate(zip(land_rgb, water_rgb)):
                result[row : row + rows, :, i] = np.clip(
                    land * (1 - sea) + ocean * sea, 0, 255
                )
    Image.fromarray(result).save(TARGET / filename, quality=87, method=5)


def delta(line):
    coords = []
    x = y = 0
    for lon, lat in line.coords:
        u, v = round(lon * 10000), round(lat * 10000)
        coords.extend([u - x, v - y])
        x, y = u, v
    return coords


def outlines(src):
    units = {}
    with shapefile.Reader(str(src / "ne_10m_admin_0_map_units.zip")) as data:
        for record in data.iterShapeRecords(fields=["GEOUNIT"]):
            country = shape(record.shape.__geo_interface__).simplify(0.001)
            units[record.record.GEOUNIT] = [
                [delta(p.exterior), *[delta(r) for r in p.interiors]]
                for p in getattr(country, "geoms", [country])
                if not p.is_empty
            ]
    return units


def lines(src, name):
    output = []
    with shapefile.Reader(str(src / ("ne_10m_" + name + ".zip"))) as data:
        field = "SCALERANK" if name.startswith("admin") else "scalerank"
        for record in data.iterShapeRecords(fields=[field]):
            if not record.shape.shapeType:
                continue
            rank = record.record[field] or 1
            feature = shape(record.shape.__geo_interface__).simplify(
                0.004 if name.startswith("admin") else 0.009
            )
            for part in getattr(feature, "geoms", [feature]):
                if part.is_empty:
                    continue
                line = part.exterior if part.geom_type == "Polygon" else part
                if line.length < 0.18:
                    continue
                output.append([rank, delta(line)])
    return output


def places(src):
    cities = []
    with shapefile.Reader(str(src / "ne_10m_populated_places.zip")) as data:
        for p in data.iterRecords(
            fields=[
                "NAME_ZH",
                "NAME",
                "NAMEASCII",
                "LONGITUDE",
                "LATITUDE",
                "ADM0CAP",
                "MIN_ZOOM",
                "POP_MAX",
            ]
        ):
            if not (p.NAME_ZH or p.NAME):
                continue
            title = p.NAME_ZH or p.NAME
            aliases = list(
                dict.fromkeys(n for n in (p.NAME, p.NAMEASCII) if n and n != title)
            )
            cities.append(
                [
                    round(p.LONGITUDE, 4),
                    round(p.LATITUDE, 4),
                    title,
                    p.MIN_ZOOM,
                    int(p.ADM0CAP or 0),
                    aliases,
                    p.POP_MAX,
                ]
            )
    return [p[:-1] for p in sorted(cities, key=lambda row: (-row[4], -row[-1]))]


def pack(name, data):
    raw = json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    (TARGET / (name + ".json.gz")).write_bytes(
        gzip.compress(raw, compresslevel=9, mtime=0)
    )


if __name__ == "__main__":
    src = Path(sys.argv[1])
    TARGET.mkdir(parents=True, exist_ok=True)
    terrain(src, 2048, "overview.webp")
    pack("cities", places(src))
    pack("outlines", outlines(src))
    pack("districts", lines(src, "admin_1_states_provinces_lines"))
    pack(
        "water",
        dict(lakes=lines(src, "lakes"), rivers=lines(src, "rivers_lake_centerlines")),
    )
    terrain(src, 8192, "relief.webp")
