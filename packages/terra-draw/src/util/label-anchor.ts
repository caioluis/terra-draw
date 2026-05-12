import { GeoJSONStoreFeatures } from "../store/store";
import { LabelAnchor } from "../common";
import { haversineDistanceKilometers } from "../geometry/measure/haversine-distance";

/**
 * Resolves a label anchor to a concrete lng/lat coordinate for a given feature.
 * - `true` resolves to the geometry-type default: Point→"feature", Polygon→"centroid", LineString→"midpoint"
 * - Each named anchor is computed from the feature geometry
 * - A `{lng, lat}` object is returned as-is
 */
export function resolveLabelAnchor(
	feature: GeoJSONStoreFeatures,
	anchor: LabelAnchor | true,
): { lng: number; lat: number; anchor: LabelAnchor } | null {
	const geomType = feature.geometry.type;

	// Resolve `true` to the default for the geometry type
	let resolvedAnchor: LabelAnchor;
	if (anchor === true) {
		if (geomType === "Point") {
			resolvedAnchor = "feature";
		} else if (geomType === "Polygon") {
			resolvedAnchor = "centroid";
		} else {
			// LineString
			resolvedAnchor = "midpoint";
		}
	} else {
		resolvedAnchor = anchor;
	}

	// Explicit coordinate object — pass through
	if (typeof resolvedAnchor === "object") {
		return {
			lng: resolvedAnchor.lng,
			lat: resolvedAnchor.lat,
			anchor: resolvedAnchor,
		};
	}

	switch (resolvedAnchor) {
		case "feature": {
			if (geomType !== "Point") {
				return null;
			}
			const [lng, lat] = feature.geometry.coordinates as [number, number];
			return { lng, lat, anchor: resolvedAnchor };
		}

		case "centroid": {
			// Area-weighted centroid for Polygon (outer ring only for v1)
			const geom = feature.geometry;
			const coords: [number, number][] =
				geom.type === "Polygon"
					? (geom.coordinates[0] as [number, number][])
					: geom.type === "LineString"
						? (geom.coordinates as [number, number][])
						: [geom.coordinates as [number, number]];

			if (geomType === "Polygon") {
				// Shoelace centroid
				const ring: [number, number][] = coords;
				let area = 0;
				let cx = 0;
				let cy = 0;
				const n = ring.length;
				for (let i = 0; i < n - 1; i++) {
					const x0 = ring[i][0];
					const y0 = ring[i][1];
					const x1 = ring[i + 1][0];
					const y1 = ring[i + 1][1];
					const cross = x0 * y1 - x1 * y0;
					area += cross;
					cx += (x0 + x1) * cross;
					cy += (y0 + y1) * cross;
				}
				area /= 2;
				if (area === 0) {
					// Degenerate polygon (collinear / zero-area): fall back to average of unique vertices
					const open = ring.slice(0, -1);
					let sumLng = 0,
						sumLat = 0;
					for (const [lng, lat] of open) {
						sumLng += lng;
						sumLat += lat;
					}
					return {
						lng: open.length > 0 ? sumLng / open.length : 0,
						lat: open.length > 0 ? sumLat / open.length : 0,
						anchor: resolvedAnchor,
					};
				}
				cx /= 6 * area;
				cy /= 6 * area;
				return { lng: cx, lat: cy, anchor: resolvedAnchor };
			}

			// Fallback for non-polygon: simple average
			let sumLng = 0;
			let sumLat = 0;
			for (const [lng, lat] of coords) {
				sumLng += lng;
				sumLat += lat;
			}
			return {
				lng: sumLng / coords.length,
				lat: sumLat / coords.length,
				anchor: resolvedAnchor,
			};
		}

		case "midpoint": {
			// Midpoint of the longest segment by haversine length for LineString / Polygon ring
			const geom = feature.geometry;
			const coords: [number, number][] =
				geom.type === "LineString"
					? (geom.coordinates as [number, number][])
					: geom.type === "Polygon"
						? (geom.coordinates[0] as [number, number][])
						: [geom.coordinates as [number, number]];

			if (coords.length === 1) {
				return { lng: coords[0][0], lat: coords[0][1], anchor: resolvedAnchor };
			}

			let longestLen = -1;
			let longestMidLng = 0;
			let longestMidLat = 0;

			for (let i = 0; i < coords.length - 1; i++) {
				const [lng0, lat0] = coords[i];
				const [lng1, lat1] = coords[i + 1];
				const len = haversineDistanceKilometers([lng0, lat0], [lng1, lat1]);
				if (len > longestLen) {
					longestLen = len;
					longestMidLng = (lng0 + lng1) / 2;
					longestMidLat = (lat0 + lat1) / 2;
				}
			}

			return { lng: longestMidLng, lat: longestMidLat, anchor: resolvedAnchor };
		}

		case "first-vertex": {
			const coords = getFirstCoords(feature);
			return { lng: coords[0], lat: coords[1], anchor: resolvedAnchor };
		}

		case "last-vertex": {
			const coords = getLastCoords(feature);
			return { lng: coords[0], lat: coords[1], anchor: resolvedAnchor };
		}

		default: {
			const _exhaustive: never = resolvedAnchor;
			throw new Error(`Unknown LabelAnchor: ${_exhaustive}`);
		}
	}
}

function getFirstCoords(feature: GeoJSONStoreFeatures): [number, number] {
	const geom = feature.geometry;
	if (geom.type === "Point") {
		return geom.coordinates as [number, number];
	} else if (geom.type === "LineString") {
		return geom.coordinates[0] as [number, number];
	} else {
		return geom.coordinates[0][0] as [number, number];
	}
}

function getLastCoords(feature: GeoJSONStoreFeatures): [number, number] {
	const geom = feature.geometry;
	if (geom.type === "Point") {
		return geom.coordinates as [number, number];
	} else if (geom.type === "LineString") {
		return geom.coordinates[geom.coordinates.length - 1] as [number, number];
	} else {
		// For Polygon outer ring, skip the closing vertex (same as first)
		const ring = geom.coordinates[0];
		const lastIdx = ring.length >= 2 ? ring.length - 2 : 0;
		return ring[lastIdx] as [number, number];
	}
}
