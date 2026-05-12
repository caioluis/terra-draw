/**
 * @jest-environment jsdom
 */
import {
	type LabelPosition,
	TerraDraw,
	type TerraDrawAdapterStyling,
	TerraDrawPointMode,
	TerraDrawPolygonMode,
	TerraDrawSelectMode,
} from "./terra-draw";
import { TerraDrawTestAdapter } from "./terra-draw.extensions.spec";
import { MockCursorEvent } from "./test/mock-cursor-event";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Typed handle to the global so we avoid (global as any) in every test. */
type RAFGlobal = typeof globalThis & {
	requestAnimationFrame: (cb: FrameRequestCallback) => number;
	cancelAnimationFrame: (id: number) => void;
	__flushRAF: () => void;
};
const g = globalThis as RAFGlobal;

function createDraw(
	modes: ConstructorParameters<typeof TerraDraw>[0]["modes"],
	mapViewChangeCallbacks: (() => void)[] = [],
) {
	const adapter = new TerraDrawTestAdapter({
		lib: {},
		coordinatePrecision: 9,
	});

	// Override onMapViewChange to allow us to trigger view changes in tests
	Object.assign(adapter, {
		onMapViewChange: (callback: () => void) => {
			mapViewChangeCallbacks.push(callback);
			return () => {
				const idx = mapViewChangeCallbacks.indexOf(callback);
				if (idx !== -1) {
					mapViewChangeCallbacks.splice(idx, 1);
				}
			};
		},
	});

	const draw = new TerraDraw({ adapter, modes });
	return { draw, adapter };
}

/** Returns a full TerraDrawAdapterStyling with an optional label value. */
function styleWithLabel(
	label?: TerraDrawAdapterStyling["label"],
): TerraDrawAdapterStyling {
	return {
		pointColor: "#ffffff",
		pointWidth: 5,
		pointOutlineColor: "#000000",
		pointOutlineWidth: 1,
		polygonFillColor: "#ffffff",
		polygonFillOpacity: 1,
		polygonOutlineColor: "#000000",
		polygonOutlineWidth: 1,
		lineStringWidth: 1,
		lineStringColor: "#000000",
		zIndex: 0,
		label,
	};
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TerraDraw label-positions event", () => {
	beforeEach(() => {
		// Use fake timers to control requestAnimationFrame
		jest.useFakeTimers();
		// Provide a fake requestAnimationFrame that executes synchronously on flush
		let rafId = 0;
		const pendingCallbacks = new Map<number, FrameRequestCallback>();
		g.requestAnimationFrame = (cb: FrameRequestCallback) => {
			const id = ++rafId;
			pendingCallbacks.set(id, cb);
			return id;
		};
		g.cancelAnimationFrame = (id: number) => {
			pendingCallbacks.delete(id);
		};
		// Expose flush helper on global for tests to use
		g.__flushRAF = () => {
			const callbacks = [...pendingCallbacks.values()];
			pendingCallbacks.clear();
			callbacks.forEach((cb) => {
				cb(0);
			});
		};
	});

	afterEach(() => {
		jest.useRealTimers();
	});

	const flushRAF = () => g.__flushRAF();

	it("does NOT fire when no listener is registered", () => {
		const { draw } = createDraw([new TerraDrawPointMode()]);
		draw.start();
		flushRAF();
		// No assertion needed — just ensure no error is thrown
		draw.stop();
	});

	it("fires after start() for any pre-loaded features whose mode opts in", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		flushRAF();

		// No features yet → empty array
		expect(listener).toHaveBeenCalledWith([]);
	});

	it("fires with correct label positions after a feature is created", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const labelPositions: LabelPosition[][] = [];
		draw.on("label-positions", (labels) => labelPositions.push(labels));

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));

		flushRAF();

		const lastPositions = labelPositions[labelPositions.length - 1];
		expect(lastPositions.length).toBe(1);
		expect(lastPositions[0].mode).toBe("point");
		expect(lastPositions[0].anchor).toBe("feature");
		expect(lastPositions[0].lng).toBeCloseTo(10);
		expect(lastPositions[0].lat).toBeCloseTo(20);
		// The test adapter projects (lng, lat) → {x: lng, y: lat}
		expect(lastPositions[0].x).toBeCloseTo(10);
		expect(lastPositions[0].y).toBeCloseTo(20);

		draw.stop();
	});

	it("does NOT include features whose label style is falsy", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(false);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));

		flushRAF();

		const lastCall = listener.mock.calls[listener.mock.calls.length - 1];
		expect(lastCall[0]).toEqual([]);

		draw.stop();
	});

	it("fires on map view change (simulated pan/zoom)", () => {
		const pointMode = new TerraDrawPointMode();
		const mapViewCallbacks: (() => void)[] = [];
		const { draw } = createDraw([pointMode], mapViewCallbacks);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 5, lat: 5 }));
		flushRAF();

		const callsBeforeViewChange = listener.mock.calls.length;

		// Simulate a map view change
		mapViewCallbacks.forEach((cb) => {
			cb();
		});
		flushRAF();

		expect(listener.mock.calls.length).toBeGreaterThan(callsBeforeViewChange);

		draw.stop();
	});

	it("unsubscribes from map view changes after stop()", () => {
		const pointMode = new TerraDrawPointMode();
		const mapViewCallbacks: (() => void)[] = [];
		const { draw } = createDraw([pointMode], mapViewCallbacks);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.stop();

		// After stop, map view change callbacks should have been removed
		expect(mapViewCallbacks.length).toBe(0);
	});

	it("coalesces multiple rapid changes into a single RAF callback", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		flushRAF(); // flush the start() scheduled recompute

		const callsAfterStart = listener.mock.calls.length;
		draw.setMode("point");

		// Create 3 features without flushing RAF in between
		pointMode.onClick(MockCursorEvent({ lng: 1, lat: 1 }));
		pointMode.onClick(MockCursorEvent({ lng: 2, lat: 2 }));
		pointMode.onClick(MockCursorEvent({ lng: 3, lat: 3 }));

		// Before flushing, listener should not have been called again
		expect(listener.mock.calls.length).toBe(callsAfterStart);

		// Flush once — all 3 scheduled RAF callbacks coalesce into 1
		flushRAF();

		// Exactly one new invocation
		expect(listener.mock.calls.length).toBe(callsAfterStart + 1);

		// That invocation should contain all 3 features
		const lastPositions = listener.mock.calls[
			listener.mock.calls.length - 1
		][0] as LabelPosition[];
		expect(lastPositions.length).toBe(3);

		draw.stop();
	});

	it("uses centroid anchor for polygon features by default", () => {
		const polygonMode = new TerraDrawPolygonMode();
		const { draw } = createDraw([polygonMode]);

		const labelPositions: LabelPosition[][] = [];
		draw.on("label-positions", (labels) => labelPositions.push(labels));

		polygonMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("polygon");

		// Click 4 corners of a square, then double-click to close
		polygonMode.onClick(MockCursorEvent({ lng: 0, lat: 0 }));
		polygonMode.onClick(MockCursorEvent({ lng: 10, lat: 0 }));
		polygonMode.onClick(MockCursorEvent({ lng: 10, lat: 10 }));
		polygonMode.onClick(MockCursorEvent({ lng: 0, lat: 10 }));
		polygonMode.onClick(MockCursorEvent({ lng: 0, lat: 10 }));

		flushRAF();

		// Find the polygon label (exclude non-polygon guidance points)
		const lastPositions = labelPositions[labelPositions.length - 1];
		const polygonLabel = lastPositions.find(
			(p) => p.feature.geometry.type === "Polygon",
		);

		expect(polygonLabel).toBeDefined();
		if (polygonLabel !== undefined) {
			expect(polygonLabel.anchor).toBe("centroid");
		}

		draw.stop();
	});

	it("fires after a feature is updated", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));
		flushRAF();

		const callsAfterCreate = listener.mock.calls.length;

		// Update the feature geometry
		const features = draw.getSnapshot();
		const pointFeature = features.find((f) => f.geometry.type === "Point");
		expect(pointFeature).toBeDefined();
		if (pointFeature !== undefined) {
			draw.updateFeatureGeometry(pointFeature.id as string, {
				type: "Point",
				coordinates: [30, 40],
			});
			flushRAF();

			expect(listener.mock.calls.length).toBeGreaterThan(callsAfterCreate);
			const lastPositions = listener.mock.calls[
				listener.mock.calls.length - 1
			][0] as LabelPosition[];
			expect(lastPositions[0].lng).toBeCloseTo(30);
			expect(lastPositions[0].lat).toBeCloseTo(40);
		}

		draw.stop();
	});

	it("fires with empty array after a feature is deleted", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));
		flushRAF();

		const features = draw.getSnapshot();
		const pointFeature = features.find((f) => f.geometry.type === "Point");
		expect(pointFeature).toBeDefined();
		if (pointFeature !== undefined) {
			draw.removeFeatures([pointFeature.id as string]);
			flushRAF();

			const lastCall = listener.mock.calls[listener.mock.calls.length - 1][0];
			expect(lastCall).toEqual([]);
		}

		draw.stop();
	});

	it("fires with empty array after clear()", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));
		flushRAF();

		draw.clear();
		flushRAF();

		const lastCall = listener.mock.calls[listener.mock.calls.length - 1][0];
		expect(lastCall).toEqual([]);

		draw.stop();
	});

	it("does NOT fire after off() removes the listener", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		flushRAF();

		const callsBeforeOff = listener.mock.calls.length;

		draw.off("label-positions", listener);

		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));
		flushRAF();

		// Call count should not increase after off()
		expect(listener.mock.calls.length).toBe(callsBeforeOff);

		draw.stop();
	});

	it("uses an explicit non-default anchor when configured", () => {
		const pointMode = new TerraDrawPointMode();
		const { draw } = createDraw([pointMode]);

		const labelPositions: LabelPosition[][] = [];
		draw.on("label-positions", (labels) => labelPositions.push(labels));

		pointMode.styleFeature = () => styleWithLabel("first-vertex");

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 7, lat: 13 }));
		flushRAF();

		const lastPositions = labelPositions[labelPositions.length - 1];
		expect(lastPositions.length).toBe(1);
		expect(lastPositions[0].anchor).toBe("first-vertex");
		expect(lastPositions[0].lng).toBeCloseTo(7);
		expect(lastPositions[0].lat).toBeCloseTo(13);

		draw.stop();
	});

	it("only includes features from modes that opt into labels", () => {
		const pointMode = new TerraDrawPointMode();
		const polygonMode = new TerraDrawPolygonMode();
		const { draw } = createDraw([pointMode, polygonMode]);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		// Point mode opts in; polygon mode does not
		pointMode.styleFeature = () => styleWithLabel(true);
		polygonMode.styleFeature = () => styleWithLabel(false);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 1, lat: 2 }));
		flushRAF();

		const lastPositions = listener.mock.calls[
			listener.mock.calls.length - 1
		][0] as LabelPosition[];

		// Only the point feature should appear
		expect(lastPositions.every((p) => p.mode === "point")).toBe(true);
		expect(lastPositions.some((p) => p.mode === "polygon")).toBe(false);

		draw.stop();
	});

	it("re-emits label positions for a selected feature on map view change (zoom/pan regression)", () => {
		// Regression: when a feature is selected in select mode, _recomputeLabels
		// previously used getModeStyles() which substituted the select mode's
		// styleFeature (no `label` property) for selected features, causing them to
		// be silently dropped from every label-positions emission triggered by
		// onMapViewChange (pan/zoom).
		const pointMode = new TerraDrawPointMode();
		const selectMode = new TerraDrawSelectMode({
			flags: { point: { feature: { draggable: true } } },
		});
		const mapViewCallbacks: (() => void)[] = [];
		const { draw } = createDraw([pointMode, selectMode], mapViewCallbacks);

		const listener = jest.fn();
		draw.on("label-positions", listener);

		pointMode.styleFeature = () => styleWithLabel(true);

		draw.start();
		draw.setMode("point");
		pointMode.onClick(MockCursorEvent({ lng: 10, lat: 20 }));
		flushRAF();

		// Grab the created feature id
		const features = draw.getSnapshot();
		expect(features.length).toBeGreaterThan(0);
		const featureId = features[0].id as string;

		// Switch to select mode and select the feature programmatically
		draw.setMode("select");
		draw.selectFeature(featureId);
		flushRAF();

		// Simulate a map view change (pan/zoom)
		const callsBeforeViewChange = listener.mock.calls.length;
		mapViewCallbacks.forEach((cb) => cb());
		flushRAF();

		expect(listener.mock.calls.length).toBeGreaterThan(callsBeforeViewChange);

		// The selected feature must still appear in label-positions
		const lastPositions = listener.mock.calls[
			listener.mock.calls.length - 1
		][0] as LabelPosition[];
		const emittedIds = lastPositions.map((p) => String(p.id));
		expect(emittedIds).toContain(featureId);

		draw.stop();
	});
});
