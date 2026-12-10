package app.groundwork.field;

import android.content.Context;
import android.graphics.*;
import android.view.*;
import org.json.*;
import java.io.File;
import java.util.*;
import java.util.concurrent.*;
import static app.groundwork.field.FieldData.*;

final class FieldMapView extends View {
    interface TapListener { void onMapTap(double lon, double lat); }

    private FieldData data;
    private JSONObject visit;
    private JSONObject pack;
    private JSONObject fix;
    private String selectedZoneId;
    private JSONArray draftPoints;
    private boolean draftPolygon;
    private JSONArray checkpointPoint;
    private boolean online;
    private boolean useEsri;
    private boolean darkMode;
    private TapListener tapListener;

    // Camera viewport in geographic coordinates (center lon/lat + pixels per meter)
    private double centerLon = -77.64, centerLat = 43.13;
    private double pxPerMeter = 5.0;
    private boolean cameraInitialized = false;

    // Cached tile bitmaps
    private final Map<String, Bitmap> nysBitmaps = new ConcurrentHashMap<>();
    private final Map<String, Bitmap> esriBitmaps = new ConcurrentHashMap<>();
    private final Set<String> loadingEsri = Collections.newSetFromMap(new ConcurrentHashMap<>());
    private final ExecutorService tileExecutor = Executors.newFixedThreadPool(4);

    // Gestures
    private final ScaleGestureDetector scaleDetector;
    private float downX, downY, lastX, lastY;
    private boolean dragging = false;
    private final float touchSlop;

    // Paints
    private final Paint gridPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint parcelFill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint parcelStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint buildingFill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint buildingStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint zoneFill = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint zoneStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint draftStroke = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint labelPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint gpsAccuracyPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint gpsDotPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint checkpointPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint hudBgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint hudTextPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint aerialPaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);

    FieldMapView(Context context) {
        super(context);
        touchSlop = ViewConfiguration.get(context).getScaledTouchSlop();
        float d = getResources().getDisplayMetrics().density;

        gridPaint.setStrokeWidth(d);
        parcelFill.setStyle(Paint.Style.FILL);
        parcelStroke.setStyle(Paint.Style.STROKE);
        parcelStroke.setStrokeWidth(2.4f * d);
        parcelStroke.setPathEffect(new DashPathEffect(new float[]{10 * d, 5 * d}, 0));

        buildingFill.setStyle(Paint.Style.FILL);
        buildingStroke.setStyle(Paint.Style.STROKE);
        buildingStroke.setStrokeWidth(1.5f * d);

        zoneFill.setStyle(Paint.Style.FILL);
        zoneStroke.setStyle(Paint.Style.STROKE);
        zoneStroke.setStrokeWidth(2.4f * d);

        draftStroke.setStyle(Paint.Style.STROKE);
        draftStroke.setStrokeWidth(3.0f * d);
        draftStroke.setColor(0xFFD6EDAA);

        labelPaint.setTextSize(12f * d);
        labelPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
        labelPaint.setTextAlign(Paint.Align.CENTER);

        gpsAccuracyPaint.setStyle(Paint.Style.FILL);
        gpsAccuracyPaint.setColor(0x334EA8FF);
        gpsDotPaint.setStyle(Paint.Style.FILL);
        gpsDotPaint.setColor(0xFF4EA8FF);

        checkpointPaint.setStyle(Paint.Style.FILL);
        checkpointPaint.setColor(0xFFF5B642);

        hudBgPaint.setStyle(Paint.Style.FILL);
        hudTextPaint.setTextSize(11f * d);
        hudTextPaint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));

        scaleDetector = new ScaleGestureDetector(context, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override
            public boolean onScale(ScaleGestureDetector detector) {
                pxPerMeter = Math.max(0.5, Math.min(60.0, pxPerMeter * detector.getScaleFactor()));
                invalidate();
                return true;
            }
        });
    }

    void setTapListener(TapListener listener) { this.tapListener = listener; }

    void setState(FieldData data, JSONObject visit, JSONObject pack, JSONObject fix,
                  String selectedZoneId, JSONArray draftPoints, boolean draftPolygon,
                  JSONArray checkpointPoint, boolean online, boolean useEsri, boolean darkMode) {
        boolean visitChanged = this.visit == null || visit == null
                || !visit.optString("id").equals(this.visit.optString("id"));
        this.data = data;
        this.visit = visit;
        this.pack = pack;
        this.fix = fix;
        this.selectedZoneId = selectedZoneId;
        this.draftPoints = draftPoints;
        this.draftPolygon = draftPolygon;
        this.checkpointPoint = checkpointPoint;
        this.online = online;
        this.useEsri = useEsri;
        this.darkMode = darkMode;

        if (darkMode) {
            ColorMatrix cm = new ColorMatrix();
            cm.setSaturation(0.85f);
            float b = 0.80f;
            cm.postConcat(new ColorMatrix(new float[]{b, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0}));
            aerialPaint.setColorFilter(new ColorMatrixColorFilter(cm));
        } else {
            aerialPaint.setColorFilter(null);
        }

        if (visitChanged) {
            cameraInitialized = false;
            nysBitmaps.clear();
        }
        loadNysBitmaps();
        if (useEsri && online && visit != null && !visit.optBoolean("practice", false)) {
            prefetchEsriTiles();
        }
        invalidate();
    }

    void fitToVisit() {
        cameraInitialized = false;
        invalidate();
    }

    void centerOnFix() {
        if (fix != null && valid(fix.optJSONArray("point"))) {
            JSONArray pt = fix.optJSONArray("point");
            centerLon = lon(pt);
            centerLat = lat(pt);
            invalidate();
        }
    }

    private void initCameraIfNeeded() {
        if (cameraInitialized || visit == null || getWidth() <= 0 || getHeight() <= 0) return;
        JSONArray b = bounds(visit);
        double w = b.optDouble(0), s = b.optDouble(1), e = b.optDouble(2), n = b.optDouble(3);
        centerLon = (w + e) / 2.0;
        centerLat = (s + n) / 2.0;
        JSONArray span = local(point(w, s), point(e, n));
        double metersW = Math.max(15.0, lon(span));
        double metersH = Math.max(15.0, lat(span));
        pxPerMeter = Math.min(getWidth() / metersW, getHeight() / metersH) * 0.92;
        cameraInitialized = true;
    }

    private void loadNysBitmaps() {
        if (data == null || visit == null || pack == null) return;
        String visitId = visit.optString("id");
        JSONArray tiles = items(pack, "tiles");
        for (int i = 0; i < tiles.length(); i++) {
            JSONObject t = tiles.optJSONObject(i);
            if (t == null) continue;
            String id = t.optString("id");
            String rel = t.optString("file", "");
            if (rel.isEmpty() || nysBitmaps.containsKey(id)) continue;
            tileExecutor.execute(() -> {
                try {
                    File f = data.media(visitId, rel);
                    if (f.isFile()) {
                        Bitmap bmp = BitmapFactory.decodeFile(f.getAbsolutePath());
                        if (bmp != null) {
                            nysBitmaps.put(id, bmp);
                            postInvalidate();
                        }
                    }
                } catch (Exception ignored) {}
            });
        }
    }

    private void prefetchEsriTiles() {
        if (visit == null) return;
        JSONArray b = bounds(visit);
        List<FieldGis.EsriTile> tiles = FieldGis.esriTiles(b.optDouble(0), b.optDouble(1), b.optDouble(2), b.optDouble(3));
        for (FieldGis.EsriTile t : tiles) {
            if (esriBitmaps.containsKey(t.id) || !loadingEsri.add(t.id)) continue;
            tileExecutor.execute(() -> {
                try {
                    byte[] bytes = FieldGis.httpBytes(t.url, 12_000);
                    Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    if (bmp != null) {
                        esriBitmaps.put(t.id, bmp);
                        postInvalidate();
                    }
                } catch (Exception ignored) {
                } finally {
                    loadingEsri.remove(t.id);
                }
            });
        }
    }

    private float toScreenX(double lon) {
        double dx = (lon - centerLon) * lonScale(centerLat);
        return (float) (getWidth() / 2.0 + dx * pxPerMeter);
    }

    private float toScreenY(double lat) {
        double dy = (lat - centerLat) * METERS;
        return (float) (getHeight() / 2.0 - dy * pxPerMeter);
    }

    private double[] screenToGeo(float sx, float sy) {
        double dx = (sx - getWidth() / 2.0) / pxPerMeter;
        double dy = (getHeight() / 2.0 - sy) / pxPerMeter;
        return new double[]{centerLon + dx / lonScale(centerLat), centerLat + dy / METERS};
    }

    @Override
    protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        initCameraIfNeeded();
        float d = getResources().getDisplayMetrics().density;

        // Background
        canvas.drawColor(darkMode ? 0xFF15221B : 0xFFE8EFE7);

        // Subtle coordinate grid
        gridPaint.setColor(darkMode ? 0x22A2C4A7 : 0x22244538);
        float step = (float) Math.max(24 * d, 10.0 * pxPerMeter);
        for (float x = (getWidth() / 2f) % step; x < getWidth(); x += step) {
            canvas.drawLine(x, 0, x, getHeight(), gridPaint);
        }
        for (float y = (getHeight() / 2f) % step; y < getHeight(); y += step) {
            canvas.drawLine(0, y, getWidth(), y, gridPaint);
        }

        if (visit == null) return;

        // Aerial imagery tiles
        if (useEsri && online && !visit.optBoolean("practice", false)) {
            JSONArray b = bounds(visit);
            for (FieldGis.EsriTile t : FieldGis.esriTiles(b.optDouble(0), b.optDouble(1), b.optDouble(2), b.optDouble(3))) {
                Bitmap bmp = esriBitmaps.get(t.id);
                if (bmp != null) {
                    RectF dst = new RectF(toScreenX(t.west), toScreenY(t.north), toScreenX(t.east), toScreenY(t.south));
                    canvas.drawBitmap(bmp, null, dst, aerialPaint);
                }
            }
        } else if (pack != null) {
            JSONArray tiles = items(pack, "tiles");
            for (int i = 0; i < tiles.length(); i++) {
                JSONObject t = tiles.optJSONObject(i);
                if (t == null) continue;
                Bitmap bmp = nysBitmaps.get(t.optString("id"));
                JSONArray tb = t.optJSONArray("bounds");
                if (bmp != null && tb != null && tb.length() == 4) {
                    RectF dst = new RectF(
                            toScreenX(tb.optDouble(0)), toScreenY(tb.optDouble(3)),
                            toScreenX(tb.optDouble(2)), toScreenY(tb.optDouble(1)));
                    canvas.drawBitmap(bmp, null, dst, aerialPaint);
                }
            }
        }

        // Parcel rings
        JSONObject parcel = visit.optJSONObject("parcel");
        if (parcel != null) {
            parcelFill.setColor(darkMode ? 0x1FD6EDAA : 0x1A1E4635);
            parcelStroke.setColor(darkMode ? 0xFFD6EDAA : 0xFF1E4635);
            JSONArray rings = items(parcel, "rings");
            for (int i = 0; i < rings.length(); i++) {
                Path path = ringToPath(rings.optJSONArray(i), true);
                if (path != null) {
                    canvas.drawPath(path, parcelFill);
                    canvas.drawPath(path, parcelStroke);
                }
            }
        }

        // Building outlines
        if (pack != null) {
            buildingFill.setColor(darkMode ? 0x66495E52 : 0x66697B72);
            buildingStroke.setColor(darkMode ? 0xFFC5DAC9 : 0xFF2E3F37);
            JSONArray buildings = items(pack, "buildings");
            for (int i = 0; i < buildings.length(); i++) {
                JSONObject b = buildings.optJSONObject(i);
                JSONArray ol = b == null ? null : b.optJSONArray("outline");
                if (ol == null || ol.length() < 3) continue;
                Path path = new Path();
                for (int k = 0; k < ol.length(); k++) {
                    JSONArray ll = ol.optJSONArray(k);
                    float sx = toScreenX(ll.optDouble(1)), sy = toScreenY(ll.optDouble(0));
                    if (k == 0) path.moveTo(sx, sy); else path.lineTo(sx, sy);
                }
                path.close();
                canvas.drawPath(path, buildingFill);
                canvas.drawPath(path, buildingStroke);
            }
        }

        // Saved zones & pins
        JSONArray zones = items(visit, "zones");
        for (int i = 0; i < zones.length(); i++) {
            JSONObject z = zones.optJSONObject(i);
            if (z == null) continue;
            String kind = z.optString("kind", "bed");
            int sh = shape(kind);
            int color = kindColor(kind);
            boolean isSel = z.optString("id").equals(selectedZoneId);
            JSONArray pts = items(z, "points");
            if (pts.length() == 0) continue;

            if (sh == 2) {
                Path path = ringToPath(pts, true);
                if (path != null) {
                    zoneFill.setColor((color & 0x00FFFFFF) | (isSel ? 0x77000000 : 0x44000000));
                    zoneStroke.setColor(isSel ? 0xFFFFFFFF : color);
                    zoneStroke.setStrokeWidth((isSel ? 3.2f : 2.2f) * d);
                    canvas.drawPath(path, zoneFill);
                    canvas.drawPath(path, zoneStroke);
                    float[] c = centroidScreen(pts);
                    drawLabel(canvas, z.optString("name", ""), c[0], c[1], d);
                }
            } else if (sh == 1) {
                Path path = ringToPath(pts, false);
                if (path != null) {
                    zoneStroke.setColor(isSel ? 0xFFFFFFFF : color);
                    zoneStroke.setStrokeWidth((isSel ? 4.0f : 2.8f) * d);
                    canvas.drawPath(path, zoneStroke);
                    float[] c = centroidScreen(pts);
                    drawLabel(canvas, z.optString("name", ""), c[0], c[1] - 8 * d, d);
                }
            } else {
                JSONArray p0 = pts.optJSONArray(0);
                float sx = toScreenX(lon(p0)), sy = toScreenY(lat(p0));
                zoneFill.setColor(color);
                canvas.drawCircle(sx, sy, (isSel ? 9f : 7f) * d, zoneFill);
                zoneStroke.setColor(isSel ? 0xFFFFFFFF : 0xFF16241D);
                zoneStroke.setStrokeWidth(2f * d);
                canvas.drawCircle(sx, sy, (isSel ? 9f : 7f) * d, zoneStroke);
                drawLabel(canvas, z.optString("name", ""), sx, sy - 12 * d, d);
            }
        }

        // Active draft
        if (draftPoints != null && draftPoints.length() > 0) {
            Path dp = ringToPath(draftPoints, draftPolygon && draftPoints.length() >= 3);
            if (dp != null) {
                if (draftPolygon && draftPoints.length() >= 3) {
                    zoneFill.setColor(0x44D6EDAA);
                    canvas.drawPath(dp, zoneFill);
                }
                canvas.drawPath(dp, draftStroke);
            }
            for (int i = 0; i < draftPoints.length(); i++) {
                JSONArray p = draftPoints.optJSONArray(i);
                float sx = toScreenX(lon(p)), sy = toScreenY(lat(p));
                gpsDotPaint.setColor(0xFFD6EDAA);
                canvas.drawCircle(sx, sy, 5.5f * d, gpsDotPaint);
            }
            gpsDotPaint.setColor(0xFF4EA8FF);
        }

        // Active perimeter checkpoint
        if (checkpointPoint != null && valid(checkpointPoint)) {
            float sx = toScreenX(lon(checkpointPoint)), sy = toScreenY(lat(checkpointPoint));
            checkpointPaint.setColor(0x44F5B642);
            canvas.drawCircle(sx, sy, 16 * d, checkpointPaint);
            checkpointPaint.setColor(0xFFF5B642);
            canvas.drawCircle(sx, sy, 8 * d, checkpointPaint);
        }

        // GPS blue dot
        if (fix != null && valid(fix.optJSONArray("point"))) {
            JSONArray pt = fix.optJSONArray("point");
            float sx = toScreenX(lon(pt)), sy = toScreenY(lat(pt));
            float accPx = (float) Math.max(8 * d, fix.optDouble("accuracy", 5) * pxPerMeter);
            canvas.drawCircle(sx, sy, accPx, gpsAccuracyPaint);
            gpsDotPaint.setColor(0xFFFFFFFF);
            canvas.drawCircle(sx, sy, 7.5f * d, gpsDotPaint);
            gpsDotPaint.setColor(0xFF3898FF);
            canvas.drawCircle(sx, sy, 5.5f * d, gpsDotPaint);
        }

        // HUD: North indicator & Scale bar & Imagery credit
        hudBgPaint.setColor(darkMode ? 0xCC101B16 : 0xCCFFFFFF);
        hudTextPaint.setColor(darkMode ? 0xFFEDF5E9 : 0xFF16241D);

        // North badge
        RectF northRect = new RectF(getWidth() - 38 * d, 10 * d, getWidth() - 10 * d, 38 * d);
        canvas.drawRoundRect(northRect, 8 * d, 8 * d, hudBgPaint);
        hudTextPaint.setTextAlign(Paint.Align.CENTER);
        canvas.drawText("N", northRect.centerX(), northRect.centerY() + 4 * d, hudTextPaint);

        // Scale bar
        double rawFt = (72.0 * d / pxPerMeter) * FEET;
        double scaleFt = niceScaleFeet(rawFt);
        float barPx = (float) ((scaleFt / FEET) * pxPerMeter);
        RectF scaleRect = new RectF(10 * d, getHeight() - 34 * d, 22 * d + barPx, getHeight() - 10 * d);
        canvas.drawRoundRect(scaleRect, 6 * d, 6 * d, hudBgPaint);
        hudTextPaint.setTextAlign(Paint.Align.LEFT);
        canvas.drawText((int) scaleFt + " ft", 16 * d, getHeight() - 18 * d, hudTextPaint);

        // Imagery credit pill
        String credit = visit.optBoolean("practice", false)
                ? "Practice plan"
                : (useEsri && online ? "Esri World Imagery" : (pack != null && items(pack, "tiles").length() > 0 ? "NYS 2023 ortho (offline)" : "Vector parcel view"));
        float cw = hudTextPaint.measureText(credit) + 16 * d;
        RectF creditRect = new RectF(getWidth() - cw - 10 * d, getHeight() - 34 * d, getWidth() - 10 * d, getHeight() - 10 * d);
        canvas.drawRoundRect(creditRect, 6 * d, 6 * d, hudBgPaint);
        canvas.drawText(credit, creditRect.left + 8 * d, getHeight() - 18 * d, hudTextPaint);
    }

    private void drawLabel(Canvas canvas, String text, float x, float y, float d) {
        if (text == null || text.isEmpty()) return;
        float w = labelPaint.measureText(text) + 12 * d;
        hudBgPaint.setColor(darkMode ? 0xCC111A16 : 0xDDF4F7F2);
        canvas.drawRoundRect(new RectF(x - w / 2, y - 13 * d, x + w / 2, y + 4 * d), 5 * d, 5 * d, hudBgPaint);
        labelPaint.setColor(darkMode ? 0xFFEDF5E9 : 0xFF16241D);
        canvas.drawText(text, x, y, labelPaint);
    }

    private Path ringToPath(JSONArray pts, boolean close) {
        if (pts == null || pts.length() == 0) return null;
        Path path = new Path();
        for (int i = 0; i < pts.length(); i++) {
            JSONArray p = pts.optJSONArray(i);
            if (p == null) continue;
            float sx = toScreenX(lon(p)), sy = toScreenY(lat(p));
            if (i == 0) path.moveTo(sx, sy); else path.lineTo(sx, sy);
        }
        if (close && pts.length() >= 3) path.close();
        return path;
    }

    private float[] centroidScreen(JSONArray pts) {
        float sx = 0, sy = 0;
        int n = pts.length();
        for (int i = 0; i < n; i++) {
            JSONArray p = pts.optJSONArray(i);
            sx += toScreenX(lon(p));
            sy += toScreenY(lat(p));
        }
        return new float[]{sx / Math.max(1, n), sy / Math.max(1, n)};
    }

    private static double niceScaleFeet(double ft) {
        double[] steps = {5, 10, 20, 25, 50, 100, 200, 500, 1000};
        for (double s : steps) if (ft <= s * 1.4) return s;
        return 1000;
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        scaleDetector.onTouchEvent(event);
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                getParent().requestDisallowInterceptTouchEvent(true);
                downX = lastX = event.getX();
                downY = lastY = event.getY();
                dragging = false;
                return true;
            case MotionEvent.ACTION_MOVE:
                if (!scaleDetector.isInProgress() && event.getPointerCount() == 1) {
                    float dx = event.getX() - lastX;
                    float dy = event.getY() - lastY;
                    if (Math.hypot(event.getX() - downX, event.getY() - downY) > touchSlop) dragging = true;
                    if (dragging) {
                        centerLon -= dx / (pxPerMeter * lonScale(centerLat));
                        centerLat += dy / (pxPerMeter * METERS);
                        invalidate();
                    }
                    lastX = event.getX();
                    lastY = event.getY();
                }
                return true;
            case MotionEvent.ACTION_UP:
                getParent().requestDisallowInterceptTouchEvent(false);
                if (!dragging && !scaleDetector.isInProgress() && tapListener != null) {
                    double[] geo = screenToGeo(event.getX(), event.getY());
                    tapListener.onMapTap(geo[0], geo[1]);
                }
                return true;
            case MotionEvent.ACTION_CANCEL:
                getParent().requestDisallowInterceptTouchEvent(false);
                return true;
            default:
                return super.onTouchEvent(event);
        }
    }
}
