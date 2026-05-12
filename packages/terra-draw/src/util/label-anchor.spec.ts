import type { GeoJSONStoreFeatures } from "../store/store";
import { resolveLabelAnchor } from "./label-anchor";

function makePoint(lng: number, lat: number): GeoJSONStoreFeatures {
	return {
		type: "Feature",
		id: "test-point",
		geometry: { type: "Point", coordinates: [lng, lat] },
		properties: { mode: "test" },
	} as unknown as GeoJSONStoreFeatures;
}

function makeLineString(coords: [number, number][]): GeoJSONStoreFeatures {
	return {
		type: "Feature",
		id: "test-line",
		geometry: { type: "LineString", coordinates: coords },
		properties: { mode: "test" },
	} as unknown as GeoJSONStoreFeatures;
}

function makePolygon(ring: [number, number][]): GeoJSONStoreFeatures {
	// Close the ring
	const closed = [...ring, ring[0]];
	return {
		type: "Feature",
		id: "test-polygon",
		geometry: { type: "Polygon", coordinates: [closed] },
		properties: { mode: "test" },
	} as unknown as GeoJSONStoreFeatures;
}

describe("resolveLabelAnchor", () => {
	describe("true resolves to geometry-type default", () => {
		it("Point → feature", () => {
			const feature = makePoint(10, 20);
			const result = resolveLabelAnchor(feature, true);
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.anchor).toBe("feature");
				expect(result.lng).toBe(10);
				expect(result.lat).toBe(20);
			}
		});

		it("LineString → midpoint", () => {
			const feature = makeLineString([
				[0, 0],
				[10, 0],
			]);
			const result = resolveLabelAnchor(feature, true);
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.anchor).toBe("midpoint");
			}
		});

		it("Polygon → centroid", () => {
			const feature = makePolygon([
				[0, 0],
				[10, 0],
				[10, 10],
				[0, 10],
			]);
			const result = resolveLabelAnchor(feature, true);
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.anchor).toBe("centroid");
			}
		});
	});

	describe("anchor: feature", () => {
		it("returns point coordinates", () => {
			const feature = makePoint(-73.9857, 40.7484);
			const result = resolveLabelAnchor(feature, "feature");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBeCloseTo(-73.9857);
				expect(result.lat).toBeCloseTo(40.7484);
				expect(result.anchor).toBe("feature");
			}
		});

		it("returns null for non-Point geometries", () => {
			const feature = makeLineString([
				[0, 0],
				[1, 1],
			]);
			expect(resolveLabelAnchor(feature, "feature")).toBeNull();
		});
	});

	describe("anchor: centroid", () => {
		it("returns centroid for a square polygon", () => {
			// Unit square centred around (5, 5)
			const feature = makePolygon([
				[0, 0],
				[10, 0],
				[10, 10],
				[0, 10],
			]);
			const result = resolveLabelAnchor(feature, "centroid");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBeCloseTo(5);
				expect(result.lat).toBeCloseTo(5);
				expect(result.anchor).toBe("centroid");
			}
		});

		it("handles a degenerate (collinear) polygon by falling back to vertex average", () => {
			// All points on y=0 → shoelace area = 0
			const feature = makePolygon([
				[0, 0],
				[1, 0],
				[2, 0],
				[3, 0],
			]);
			const result = resolveLabelAnchor(feature, "centroid");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(Number.isNaN(result.lng)).toBe(false);
				expect(Number.isNaN(result.lat)).toBe(false);
				expect(result.anchor).toBe("centroid");
			}
		});

		it("returns average for a linestring (fallback)", () => {
			const feature = makeLineString([
				[0, 0],
				[4, 0],
				[4, 4],
			]);
			const result = resolveLabelAnchor(feature, "centroid");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBeCloseTo(8 / 3);
				expect(result.lat).toBeCloseTo(4 / 3);
			}
		});
	});

	describe("anchor: midpoint", () => {
		it("returns midpoint of the longest segment in a linestring", () => {
			// Second segment is 10 units, first is 1 unit
			const feature = makeLineString([
				[0, 0],
				[1, 0],
				[11, 0],
			]);
			const result = resolveLabelAnchor(feature, "midpoint");
			// Midpoint of [1,0]->[11,0] = [6, 0]
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBeCloseTo(6);
				expect(result.lat).toBeCloseTo(0);
				expect(result.anchor).toBe("midpoint");
			}
		});

		it("handles a single-vertex line (degenerate)", () => {
			const feature = makeLineString([[5, 5]]);
			const result = resolveLabelAnchor(feature, "midpoint");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(5);
				expect(result.lat).toBe(5);
			}
		});

		it("works for a polygon outer ring", () => {
			const feature = makePolygon([
				[0, 0],
				[10, 0],
				[10, 10],
				[0, 10],
			]);
			const result = resolveLabelAnchor(feature, "midpoint");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.anchor).toBe("midpoint");
			}
		});
	});

	describe("anchor: first-vertex", () => {
		it("returns first coordinate of a linestring", () => {
			const feature = makeLineString([
				[1, 2],
				[3, 4],
			]);
			const result = resolveLabelAnchor(feature, "first-vertex");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(1);
				expect(result.lat).toBe(2);
				expect(result.anchor).toBe("first-vertex");
			}
		});

		it("returns the point coordinate for a point", () => {
			const feature = makePoint(7, 8);
			const result = resolveLabelAnchor(feature, "first-vertex");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(7);
				expect(result.lat).toBe(8);
			}
		});

		it("returns first ring first coordinate for a polygon", () => {
			const feature = makePolygon([
				[5, 6],
				[7, 6],
				[7, 8],
				[5, 8],
			]);
			const result = resolveLabelAnchor(feature, "first-vertex");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(5);
				expect(result.lat).toBe(6);
			}
		});
	});

	describe("anchor: last-vertex", () => {
		it("returns last coordinate of a linestring", () => {
			const feature = makeLineString([
				[1, 2],
				[3, 4],
				[5, 6],
			]);
			const result = resolveLabelAnchor(feature, "last-vertex");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(5);
				expect(result.lat).toBe(6);
				expect(result.anchor).toBe("last-vertex");
			}
		});

		it("returns the point coordinate for a point", () => {
			const feature = makePoint(9, 10);
			const result = resolveLabelAnchor(feature, "last-vertex");
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(9);
				expect(result.lat).toBe(10);
			}
		});

		it("returns second-to-last ring vertex for a polygon (skips closing vertex)", () => {
			const feature = makePolygon([
				[0, 0],
				[10, 0],
				[10, 10],
				[0, 10],
			]);
			const result = resolveLabelAnchor(feature, "last-vertex");
			// ring = [[0,0],[10,0],[10,10],[0,10],[0,0]] — last is [0,0] (close), second-to-last is [0,10]
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(0);
				expect(result.lat).toBe(10);
			}
		});
	});

	describe("anchor: explicit {lng, lat}", () => {
		it("passes through the provided coordinate", () => {
			const feature = makePoint(0, 0);
			const result = resolveLabelAnchor(feature, { lng: 42, lat: -13 });
			expect(result).not.toBeNull();
			if (result !== null) {
				expect(result.lng).toBe(42);
				expect(result.lat).toBe(-13);
				expect(result.anchor).toEqual({ lng: 42, lat: -13 });
			}
		});
	});
});
