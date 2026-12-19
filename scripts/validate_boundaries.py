#!/usr/bin/env python3
"""Validate an Assembly constituency boundary pack before release."""

import argparse
import hashlib
import json
from pathlib import Path

import geopandas as gpd
from shapely.geometry.base import BaseGeometry


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def geometry_json(value):
    if value is None:
        return None
    if isinstance(value, BaseGeometry):
        return value.__geo_interface__
    return str(value)


def normalize_ac(value):
    try:
        number = int(value)
    except (TypeError, ValueError):
        return None
    return number if str(number) == str(value).strip() or isinstance(value, (int, float)) else None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path, help="Shapefile or GeoJSON boundary pack")
    parser.add_argument("--ac-column", default="AC_NO")
    parser.add_argument("--reserved-column")
    parser.add_argument("--name-column")
    parser.add_argument("--baseline", type=Path)
    parser.add_argument("--state-boundary", type=Path)
    parser.add_argument("--output", type=Path, default=Path("boundary_validation_report.json"))
    parser.add_argument("--sliver-area", type=float, default=0.000001)
    args = parser.parse_args()

    if not args.input.exists():
        raise SystemExit(f"Input not found: {args.input}")

    gdf = gpd.read_file(args.input)
    report = {
        "input": str(args.input),
        "input_sha256": sha256(args.input),
        "record_count": len(gdf),
        "crs": str(gdf.crs) if gdf.crs else None,
        "checks": {},
    }

    if args.ac_column not in gdf.columns:
        raise SystemExit(f"AC column not found: {args.ac_column}")

    ac_values = gdf[args.ac_column].map(normalize_ac)
    report["checks"]["seat_count"] = {
        "passed": len(gdf) == 175,
        "actual": len(gdf),
        "expected": 175,
    }
    report["checks"]["seat_key_integrity"] = {
        "passed": ac_values.notna().all()
        and ac_values.nunique() == 175
        and set(ac_values.dropna()) == set(range(1, 176)),
        "null_count": int(ac_values.isna().sum()),
        "duplicate_count": int(ac_values.duplicated().sum()),
        "missing": sorted(set(range(1, 176)) - set(ac_values.dropna())),
        "unexpected": sorted(set(ac_values.dropna()) - set(range(1, 176))),
    }
    report["checks"]["null_geometry"] = {
        "passed": gdf.geometry.notna().all(),
        "count": int(gdf.geometry.isna().sum()),
    }

    projected = gdf
    if gdf.crs and gdf.crs.is_geographic:
        projected = gdf.to_crs(epsg=7755)
    elif not gdf.crs:
        report["checks"]["crs"] = {"passed": False, "message": "CRS is missing"}

    valid = gdf.geometry.notna() & gdf.geometry.is_valid
    report["checks"]["geometry_valid"] = {
        "passed": bool(valid.all()),
        "invalid_count": int((~valid).sum()),
    }

    geometry = projected.geometry.dropna()
    pair_overlaps = []
    for i in range(len(geometry)):
        for j in range(i + 1, len(geometry)):
            left = geometry.iloc[i]
            right = geometry.iloc[j]
            if left is not None and right is not None and left.intersects(right):
                overlap = left.intersection(right)
                if not overlap.is_empty and overlap.area > args.sliver_area:
                    pair_overlaps.append({"first": i, "second": j, "area": overlap.area})
    report["checks"]["constituency_overlaps"] = {
        "passed": not pair_overlaps,
        "overlaps": pair_overlaps,
    }

    if args.state_boundary:
        state = gpd.read_file(args.state_boundary)
        if gdf.crs and state.crs and gdf.crs != state.crs:
            state = state.to_crs(gdf.crs)
        state_union = state.geometry.union_all()
        constituency_union = gdf.geometry.union_all()
        gaps = state_union.difference(constituency_union)
        report["checks"]["state_gaps"] = {
            "passed": gaps.is_empty,
            "gap_geometry": geometry_json(gaps),
        }

    if args.reserved_column:
        if args.reserved_column not in gdf.columns:
            report["checks"]["reserved_status"] = {
                "passed": False,
                "message": f"Reserved column not found: {args.reserved_column}",
            }
        else:
            values = gdf[args.reserved_column].fillna("").astype(str).str.upper()
            allowed = {"GEN", "SC", "ST"}
            unexpected = sorted(set(values) - allowed - {""})
            report["checks"]["reserved_status"] = {
                "passed": not unexpected,
                "unexpected": unexpected,
                "counts": {key: int((values == key).sum()) for key in sorted(set(values))},
            }

    if args.name_column:
        report["checks"]["name_integrity"] = {
            "passed": args.name_column in gdf.columns
            and gdf[args.name_column].notna().all()
            and gdf[args.name_column].astype(str).str.strip().ne("").all(),
            "column": args.name_column,
        }

    if args.baseline:
        baseline = gpd.read_file(args.baseline)
        if gdf.crs and baseline.crs and gdf.crs != baseline.crs:
            baseline = baseline.to_crs(gdf.crs)
        baseline_union = baseline.geometry.union_all()
        current_union = gdf.geometry.union_all()
        symmetric_diff = baseline_union.symmetric_difference(current_union)
        report["checks"]["baseline_delta"] = {
            "symmetric_difference_geometry": geometry_json(symmetric_diff),
        }

    required = [
        "seat_count",
        "seat_key_integrity",
        "null_geometry",
        "geometry_valid",
        "constituency_overlaps",
    ]
    report["passed"] = all(report["checks"].get(key, {}).get("passed", False) for key in required)

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"passed": report["passed"], "output": str(args.output)}, indent=2))
    return 0 if report["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
