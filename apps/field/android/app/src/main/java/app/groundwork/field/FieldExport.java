package app.groundwork.field;

import android.util.Base64;
import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.zip.*;
import static app.groundwork.field.FieldData.*;

final class FieldExport {
    static final long ARCHIVE_LIMIT = 120L * 1024L * 1024L;
    private static final String SYNC_ENDPOINT = "/api/field-visits";

    static String captureFolderName(String title) {
        String safe = (title == null ? "property" : title)
                .replaceAll("[^a-zA-Z0-9._ -]+", " ")
                .trim()
                .replaceAll("\\s+", " ");
        if (safe.isEmpty()) safe = "property";
        if (safe.length() > 64) safe = safe.substring(0, 64).trim();
        return safe;
    }

    static String designFileName(String title) {
        return captureFolderName(title) + ".gwnative";
    }

    static String isoTime(long epochMs) {
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        return fmt.format(new Date(epochMs));
    }

    /** Where the package's local meters are measured from: the house's center, or the visit's target.
     *  The 3D views use the same origin for their camera positions. */
    static JSONArray exportOrigin(JSONObject visit, JSONObject pack) {
        List<JSONObject> buildings = buildingsOnSite(visit, pack);
        JSONArray pts = buildings.isEmpty() ? null : buildings.get(0).optJSONArray("points");
        if (pts == null || pts.length() == 0) return items(visit, "target");
        double sx = 0, sy = 0;
        for (int i = 0; i < pts.length(); i++) {
            sx += lon(pts.optJSONArray(i));
            sy += lat(pts.optJSONArray(i));
        }
        return point(sx / pts.length(), sy / pts.length());
    }

    static File exportVisitZip(FieldData data, JSONObject visit, JSONObject pack, File outZip) throws IOException, JSONException {
        String visitId = visit.optString("id");
        String title = visit.optString("title", "Field visit");
        String folder = captureFolderName(title) + ".groundwork/";
        String designName = designFileName(title);

        List<JSONObject> buildings = buildingsOnSite(visit, pack);
        JSONObject main = buildings.isEmpty() ? null : buildings.get(0);
        JSONArray mainPoints = main == null ? null : main.optJSONArray("points");
        JSONArray origin = exportOrigin(visit, pack);

        JSONObject terrain = pack == null ? null : pack.optJSONObject("terrain");
        Double ground = terrain != null ? terrainAt(terrain, origin) : null;

        JSONArray zones = items(visit, "zones");
        JSONArray photos = items(visit, "photos");
        JSONArray notes = items(visit, "notes");
        JSONArray tasks = items(visit, "tasks");
        JSONObject parcel = visit.optJSONObject("parcel");
        JSONObject parcelRecord = parcel == null ? null : parcel.optJSONObject("record");

        // Images for PropertyReport + fieldVisit.photos
        JSONArray reportImages = arr();
        JSONArray metaPhotos = arr();
        for (int i = 0; i < photos.length(); i++) {
            JSONObject ph = photos.optJSONObject(i);
            if (ph == null) continue;
            String file = ph.optString("file", "photos/" + ph.optString("id") + ".jpg");
            String zoneName = zoneName(zones, ph.optString("zoneId", ""));
            String cp = ph.optString("checkpointId", "");
            String desc = (zoneName.isEmpty() ? "Site photo" : zoneName) + (cp.isEmpty() ? "" : " · Perimeter " + cp);
            JSONObject img = obj(
                    "file", file,
                    "source", "Groundwork Field",
                    "kind", "street",
                    "date", isoTime(ph.optLong("created", System.currentTimeMillis())),
                    "key", true,
                    "description", desc
            );
            if (!ph.isNull("heading")) set(img, "headingDeg", ph.optDouble("heading"));
            if (!ph.isNull("lookDown")) set(img, "lookDownDeg", ph.optDouble("lookDown"));
            if (!ph.isNull("fovDeg")) set(img, "fovDeg", ph.optDouble("fovDeg"));
            JSONObject fix = ph.optJSONObject("fix");
            if (fix != null && valid(fix.optJSONArray("point"))) {
                JSONArray loc = local(origin, fix.optJSONArray("point"));
                Double h = terrain != null ? terrainAt(terrain, fix.optJSONArray("point")) : null;
                double z = (h != null && ground != null) ? (h - ground + 1.6) : 1.6;
                set(img, "camera", arr(lon(loc), lat(loc), z));
            }
            reportImages.put(img);

            JSONObject mp = new JSONObject(ph.toString());
            set(mp, "file", file);
            metaPhotos.put(mp);
        }

        // 3D views, after the photos (readers match images to photos by position), landscape first.
        JSONArray sets3D = items(visit, "views3d");
        List<JSONObject> views3D = Field3DViews.orderedViews(sets3D);
        for (JSONObject v : views3D) {
            JSONObject img = obj(
                    "file", v.optString("file"),
                    "source", v.optString("source"),
                    "kind", "orbit",
                    "description", v.optString("description"),
                    "headingDeg", v.optDouble("headingDeg", 0),
                    "lookDownDeg", v.optDouble("lookDownDeg", 0),
                    "distanceM", v.optDouble("distanceM", 0),
                    "key", v.optBoolean("key")
            );
            JSONArray cam = v.optJSONArray("camera");
            if (cam != null && cam.length() == 3) set(img, "camera", cam);
            if (!v.isNull("fovDeg")) set(img, "fovDeg", v.optDouble("fovDeg"));
            if (!v.optString("attribution", "").isEmpty()) set(img, "attribution", v.optString("attribution"));
            reportImages.put(img);
        }

        // Metadata notes
        JSONArray reportNotes = arr();
        JSONArray metaNotes = arr();
        for (int i = 0; i < notes.length(); i++) {
            JSONObject n = notes.optJSONObject(i);
            if (n == null) continue;
            String text = n.optString("text", "");
            if (!text.isEmpty()) reportNotes.put(text);
            JSONObject mn = new JSONObject(n.toString());
            metaNotes.put(mn);
        }

        // Parcel outline in local meters
        JSONArray parcelOutlineLocal = null;
        if (parcel != null) {
            JSONArray rings = items(parcel, "rings");
            if (rings.length() > 0) {
                JSONArray outer = open(rings.optJSONArray(0));
                parcelOutlineLocal = arr();
                for (int i = 0; i < outer.length(); i++) {
                    JSONArray xy = local(origin, outer.optJSONArray(i));
                    parcelOutlineLocal.put(arr(lon(xy), lat(xy)));
                }
            }
        }

        // Building footprint & neighbors
        JSONArray footprintLocal = null;
        if (mainPoints != null) {
            footprintLocal = arr();
            for (int i = 0; i < mainPoints.length(); i++) {
                JSONArray xy = local(origin, mainPoints.optJSONArray(i));
                footprintLocal.put(arr(lon(xy), lat(xy)));
            }
        }
        JSONArray neighbors = arr();
        for (int i = 1; i < buildings.size(); i++) {
            JSONObject nb = buildings.get(i);
            JSONObject rec = nb.optJSONObject("record");
            JSONArray pts = nb.optJSONArray("points");
            JSONArray ol = arr();
            for (int k = 0; k < pts.length(); k++) {
                JSONArray xy = local(origin, pts.optJSONArray(k));
                ol.put(arr(lon(xy), lat(xy)));
            }
            JSONArray cxy = local(origin, point(rec.optDouble("lon"), rec.optDouble("lat")));
            JSONObject no = obj("center", arr(lon(cxy), lat(cxy)), "outline", ol);
            if (!rec.isNull("address")) set(no, "address", rec.optString("address"));
            if (!rec.isNull("areaM2")) set(no, "areaM2", rec.optDouble("areaM2"));
            if (!rec.isNull("heightM")) set(no, "heightM", rec.optDouble("heightM"));
            neighbors.put(no);
        }

        // Sources
        LinkedHashSet<String> sources = new LinkedHashSet<>();
        if (parcelRecord != null && !parcelRecord.optString("source", "").isEmpty()) {
            sources.add(parcelRecord.optString("source"));
        }
        if (pack != null && items(pack, "tiles").length() > 0 && !pack.optString("imagery", "").isEmpty()) {
            sources.add(pack.optString("imagery"));
        }
        if (terrain != null) sources.add("USGS 3DEP bare-earth DEM");
        for (JSONObject b : buildings) {
            String src = b.optJSONObject("record").optString("source", "");
            if (!src.isEmpty()) sources.add(src);
        }
        for (int i = 0; i < sets3D.length(); i++) {
            JSONObject set = sets3D.optJSONObject(i);
            JSONArray list = items(set, "sources");
            for (int k = 0; k < list.length(); k++) sources.add(list.optString(k));
            JSONArray more = items(set, "notes");
            for (int k = 0; k < more.length(); k++) reportNotes.put(more.optString(k));
        }
        JSONArray sourcesArr = arr();
        for (String s : sources) sourcesArr.put(s);

        JSONObject report = obj(
                "address", title,
                "resolvedAddress", parcelRecord != null && !parcelRecord.optString("address", "").isEmpty()
                        ? parcelRecord.optString("address") : title,
                "lat", lat(origin),
                "lon", lon(origin),
                "geocodedLat", lat(items(visit, "target")),
                "geocodedLon", lon(items(visit, "target")),
                "buildingTags", obj(),
                "createdAt", isoTime(visit.optLong("created", System.currentTimeMillis())),
                "targetMethod", main != null ? main.optJSONObject("record").optString("source", "Field visit location") : "Field visit location",
                "nearbyBuildings", Math.max(0, buildings.size() - 1),
                "neighbors", neighbors,
                "features", arr(),
                "images", reportImages,
                "notes", reportNotes,
                "sources", sourcesArr,
                "designFile", designName
        );
        if (footprintLocal != null) set(report, "footprint", footprintLocal);
        if (main != null) set(report, "buildingRecord", main.optJSONObject("record"));
        if (parcelRecord != null) set(report, "parcel", parcelRecord);
        if (parcelOutlineLocal != null) set(report, "parcelOutline", parcelOutlineLocal);
        if (terrain != null) set(report, "terrainSource", "USGS 3DEP bare-earth DEM");

        JSONObject fieldVisit = obj(
                "version", 1,
                "id", visitId,
                "revision", visit.optInt("revision", 1),
                "updated", visit.optLong("updated", System.currentTimeMillis()),
                "created", visit.optLong("created", System.currentTimeMillis()),
                "title", title,
                "target", items(visit, "target"),
                "origin", origin,
                "photos", metaPhotos,
                "notes", metaNotes,
                "tasks", tasks
        );
        if (parcel != null) set(fieldVisit, "parcel", parcel);
        if (!visit.isNull("projectId")) set(fieldVisit, "projectId", visit.optString("projectId"));
        if (!visit.isNull("projectName")) set(fieldVisit, "projectName", visit.optString("projectName"));
        if (sets3D.length() > 0) set(fieldVisit, "views3d", sets3D);

        JSONObject metadata = new JSONObject(report.toString());
        set(metadata, "fieldVisit", fieldVisit);

        // zones.geojson
        JSONArray geoFeatures = arr();
        for (int i = 0; i < zones.length(); i++) {
            JSONObject z = zones.optJSONObject(i);
            if (z == null) continue;
            String kind = z.optString("kind", "bed");
            int sh = shape(kind);
            JSONArray pts = items(z, "points");
            double[] m = measure(pts, sh == 2);
            JSONArray outPts = sh == 2 ? closedRing(pts) : pts;
            JSONObject geometry;
            if (sh == 2) geometry = obj("type", "Polygon", "coordinates", arr(outPts));
            else if (sh == 1) geometry = obj("type", "LineString", "coordinates", outPts);
            else geometry = obj("type", "Point", "coordinates", outPts.optJSONArray(0));

            JSONArray localMeters = arr();
            for (int k = 0; k < outPts.length(); k++) {
                JSONArray xy = local(origin, outPts.optJSONArray(k));
                localMeters.put(arr(lon(xy), lat(xy)));
            }
            JSONObject props = obj(
                    "name", z.optString("name", name(kind)),
                    "kind", kind,
                    "method", z.optString("method", "map"),
                    "mapFeet", m[0],
                    "mapSqFt", m[1],
                    "localMeters", localMeters
            );
            if (!z.isNull("tapeFeet")) set(props, "tapeFeet", z.optDouble("tapeFeet"));
            if (!z.isNull("tapeSqFt")) set(props, "tapeSqFt", z.optDouble("tapeSqFt"));
            if (!z.isNull("traceAccuracyM")) set(props, "traceAccuracyM", z.optDouble("traceAccuracyM"));
            geoFeatures.put(obj("type", "Feature", "id", z.optString("id"), "geometry", geometry, "properties", props));
        }
        JSONObject zonesGeoJson = obj("type", "FeatureCollection", "features", geoFeatures);

        // context.md
        String summary = buildFieldSummary(visit, reportImages);
        String contextMd = buildContextMarkdown(title, origin, parcelRecord, sources, summary);

        // .gwnative design file
        JSONObject design = buildGwNativeDesign(visit, pack, origin, reportImages, summary);

        // Write ZIP
        if (outZip.getParentFile() != null) outZip.getParentFile().mkdirs();
        try (ZipOutputStream zos = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(outZip)))) {
            zos.setLevel(Deflater.DEFAULT_COMPRESSION);
            writeZipText(zos, folder + "metadata.json", metadata.toString(2));
            writeZipText(zos, folder + "context.md", contextMd);
            writeZipText(zos, folder + "zones.geojson", zonesGeoJson.toString(2));
            writeZipText(zos, folder + designName, design.toString());
            if (terrain != null) {
                writeZipText(zos, folder + "elevation.json", terrain.toString());
            }
            // Media stored uncompressed (already JPEG/M4A)
            for (int i = 0; i < metaPhotos.length(); i++) {
                String rel = metaPhotos.optJSONObject(i).optString("file", "");
                if (!rel.isEmpty()) {
                    File f = data.media(visitId, rel);
                    if (f.isFile()) writeZipFileStored(zos, folder + rel, f);
                }
            }
            for (JSONObject v : views3D) {
                File f = data.media(visitId, v.optString("file"));
                if (f.isFile()) writeZipFileStored(zos, folder + v.optString("file"), f);
            }
            for (int i = 0; i < metaNotes.length(); i++) {
                String rel = metaNotes.optJSONObject(i).optString("file", "");
                if (!rel.isEmpty()) {
                    File f = data.media(visitId, rel);
                    if (f.isFile()) writeZipFileStored(zos, folder + rel, f);
                }
            }
        }
        if (outZip.length() > ARCHIVE_LIMIT) {
            outZip.delete();
            throw new IOException("This visit exceeds the 120 MB handoff limit.");
        }
        return outZip;
    }

    private static String zoneName(JSONArray zones, String id) {
        if (id == null || id.isEmpty()) return "";
        JSONObject z = find(zones, id);
        return z == null ? "" : z.optString("name", "");
    }

    private static String buildFieldSummary(JSONObject visit, JSONArray reportImages) {
        JSONArray zones = items(visit, "zones");
        JSONArray tasks = items(visit, "tasks");
        JSONArray notes = items(visit, "notes");
        JSONArray photos = items(visit, "photos");
        StringBuilder sb = new StringBuilder();
        sb.append("## Field visit\n\n");
        sb.append("Use `zones.geojson` for feature geometry. Its coordinates are WGS84 and each feature also carries `localMeters` in this report’s east/north frame.\n");
        sb.append("Use the field photos below to verify site conditions. Compass references are recorded individually. Camera heights are estimates.\n\n");

        sb.append("### Proposal checklist\n\n");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            String zName = zoneName(zones, t.optString("zoneId", ""));
            sb.append("- [").append(t.optBoolean("done") ? "x" : " ").append("] ")
                    .append(zName.isEmpty() ? "Whole property" : zName)
                    .append(" · ").append(t.optString("tag")).append("\n");
        }

        sb.append("\n### Zone measurements\n\n");
        for (int i = 0; i < zones.length(); i++) {
            JSONObject z = zones.optJSONObject(i);
            String kind = z.optString("kind", "bed");
            int sh = shape(kind);
            double[] m = measure(items(z, "points"), sh == 2);
            sb.append("- ").append(contextLine(z.optString("name", name(kind)))).append(" · ").append(name(kind));
            if (sh != 0) {
                sb.append(String.format(Locale.US, " · map %.1f ft", m[0]));
                if (sh == 2) sb.append(String.format(Locale.US, " · %.1f sq ft", m[1]));
            }
            if (!z.isNull("tapeFeet")) sb.append(" · tape ").append(z.optDouble("tapeFeet")).append(" ft");
            if (!z.isNull("tapeSqFt")) sb.append(" · tape ").append(z.optDouble("tapeSqFt")).append(" sq ft");
            sb.append("\n");
        }

        sb.append("\n### Notes and voice memos\n\n");
        for (int i = 0; i < notes.length(); i++) {
            JSONObject n = notes.optJSONObject(i);
            String zName = zoneName(zones, n.optString("zoneId", ""));
            String text = contextLine(n.optString("text", ""));
            String file = n.optString("file", "");
            sb.append("- ").append(contextLine(zName.isEmpty() ? "Whole property" : zName))
                    .append(" · ").append(text.isEmpty() ? "Audio memo" : text);
            if (!file.isEmpty()) sb.append(" · [Recording](").append(file).append(")");
            sb.append("\n");
        }

        sb.append("\n### Field photos\n\n");
        for (int i = 0; i < photos.length(); i++) {
            JSONObject p = photos.optJSONObject(i);
            JSONObject img = reportImages.optJSONObject(i);
            JSONObject fix = p.optJSONObject("fix");
            String geo = (fix != null && valid(fix.optJSONArray("point")))
                    ? String.format(Locale.US, "%.6f, %.6f (±%.1f m)",
                    lat(fix.optJSONArray("point")), lon(fix.optJSONArray("point")), fix.optDouble("accuracy", 0))
                    : "GPS unavailable";
            String heading = p.isNull("heading")
                    ? "heading unavailable"
                    : String.format(Locale.US, "%.1f° %s", p.optDouble("heading"), p.optString("reference", "")).trim();
            String tilt = p.isNull("lookDown")
                    ? "tilt unavailable"
                    : String.format(Locale.US, "%.1f° look-down", p.optDouble("lookDown"));
            sb.append("- [").append(contextLine(img.optString("description"))).append("](").append(img.optString("file"))
                    .append(") · ").append(geo).append(" · ").append(heading).append(" · ").append(tilt).append("\n");
        }

        JSONArray sets3D = items(visit, "views3d");
        if (sets3D.length() > 0) {
            sb.append("\n### 3D views (landscape, yard, then house)\n\n");
            for (int i = 0; i < sets3D.length(); i++) {
                JSONArray more = items(sets3D.optJSONObject(i), "notes");
                for (int k = 0; k < more.length(); k++) sb.append("- ").append(contextLine(more.optString(k))).append("\n");
            }
            for (JSONObject v : Field3DViews.orderedViews(sets3D)) {
                JSONArray cam = items(v, "camera");
                StringBuilder c = new StringBuilder();
                for (int k = 0; k < cam.length(); k++) c.append(k == 0 ? "" : ", ").append(String.format(Locale.US, "%.1f", cam.optDouble(k)));
                sb.append("- [").append(contextLine(v.optString("description"))).append("](").append(v.optString("file"))
                        .append(") · ").append(v.optString("source")).append(" · camera ").append(c).append(" m\n");
            }
        }

        sb.append("\n### Groundwork field visit instructions\n\n");
        sb.append("Paste these into Claude as two messages, with this file and the photos attached:\n\n");
        sb.append("> Message 1, survey: don't change the design yet. From the field photos, zones, tape measurements and notes, list each tree and shrub with its species and a confidence, each bed, lawn and hardscape area, and the house's windows, doors and materials. Field photos and tape measurements outrank every map source. Mark what is existing and what is proposed work.\n\n");
        sb.append("> Message 2, build: after I check the survey, build it in the open Groundwork design with the Groundwork tools, landscape first, then the yard, then the house. The field zones and trees are already placed at their recorded points: keep them, correct their species and outlines, and save_project.\n");
        return sb.toString();
    }

    private static String buildContextMarkdown(String title, JSONArray origin, JSONObject parcelRecord,
                                               Set<String> sources, String summary) {
        StringBuilder sb = new StringBuilder();
        sb.append("# ").append(contextLine(title)).append("\n\n");
        sb.append("Captured from site observations and public map sources.\n\n");
        sb.append(String.format(Locale.US, "- **Origin (WGS84)**: %.6f, %.6f\n", lat(origin), lon(origin)));
        if (parcelRecord != null && !parcelRecord.optString("parcelID", "").isEmpty()) {
            sb.append("- **Parcel ID**: ").append(parcelRecord.optString("parcelID")).append("\n");
        }
        if (!sources.isEmpty()) {
            sb.append("- **Sources**: ").append(String.join("; ", sources)).append("\n");
        }
        sb.append("\n").append(summary);
        return sb.toString();
    }

    private static JSONObject buildGwNativeDesign(JSONObject visit, JSONObject pack, JSONArray origin,
                                                  JSONArray reportImages, String summary) {
        double maxExtent = 20.0;
        JSONObject parcel = visit.optJSONObject("parcel");
        JSONArray rings = parcel == null ? arr() : items(parcel, "rings");
        JSONArray zones = items(visit, "zones");
        for (int i = 0; i < rings.length(); i++) {
            JSONArray r = rings.optJSONArray(i);
            for (int k = 0; k < r.length(); k++) {
                JSONArray xy = local(origin, r.optJSONArray(k));
                maxExtent = Math.max(maxExtent, Math.max(Math.abs(lon(xy)), Math.abs(lat(xy))));
            }
        }
        for (int i = 0; i < zones.length(); i++) {
            JSONArray pts = items(zones.optJSONObject(i), "points");
            for (int k = 0; k < pts.length(); k++) {
                JSONArray xy = local(origin, pts.optJSONArray(k));
                maxExtent = Math.max(maxExtent, Math.max(Math.abs(lon(xy)), Math.abs(lat(xy))));
            }
        }
        double span = Math.max(40.0, maxExtent * 2.0 + 12.0);
        JSONObject site = obj(
                "width", span, "depth", span, "x", -span / 2.0, "y", -span / 2.0,
                "lat", lat(origin), "lon", lon(origin), "units", "imperial"
        );
        JSONArray objects = arr();
        String visitId = visit.optString("id");
        // Parcel boundary property lines
        for (int i = 0; i < rings.length(); i++) {
            JSONArray ring = open(rings.optJSONArray(i));
            JSONArray pts = arr();
            for (int k = 0; k < ring.length(); k++) {
                JSONArray xy = local(origin, ring.optJSONArray(k));
                pts.put(obj("x", lon(xy), "y", lat(xy)));
            }
            objects.put(obj("id", "parcel-" + i, "type", "propertyLine", "name", "Monroe County parcel boundary",
                    "points", pts, "closed", true));
        }
        // Zones -> Groundwork objects
        for (int i = 0; i < zones.length(); i++) {
            JSONObject z = zones.optJSONObject(i);
            String kind = z.optString("kind", "bed");
            int sh = shape(kind);
            String id = "field-" + visitId + "-" + z.optString("id");
            String zName = z.optString("name", name(kind));
            JSONArray pts = items(z, "points");
            if (sh == 2) {
                JSONArray path = arr();
                for (int k = 0; k < pts.length(); k++) {
                    JSONArray xy = local(origin, pts.optJSONArray(k));
                    path.put(obj("x", lon(xy), "y", lat(xy)));
                }
                objects.put(obj("id", id, "type", "hardscape", "kind", "hardscape".equals(kind) ? "other" : kind,
                        "name", zName, "points", path, "followTerrain", true));
            } else if (sh == 1) {
                for (int k = 0; k < pts.length() - 1; k++) {
                    JSONArray a = local(origin, pts.optJSONArray(k));
                    JSONArray b = local(origin, pts.optJSONArray(k + 1));
                    objects.put(obj("id", id + "-" + k, "type", "guide", "name", zName,
                            "a", obj("x", lon(a), "y", lat(a)), "b", obj("x", lon(b), "y", lat(b))));
                }
            } else if (pts.length() > 0) {
                JSONArray p0 = local(origin, pts.optJSONArray(0));
                if ("tree".equals(kind)) {
                    objects.put(obj("id", id, "type", "plant", "species", "red-maple", "name", zName,
                            "x", lon(p0), "y", lat(p0), "estimatedExisting", true));
                } else {
                    objects.put(obj("id", id, "type", "label", "name", zName, "text", zName,
                            "x", lon(p0), "y", lat(p0), "show3d", true));
                }
            }
        }
        // Terrain GIS grid
        JSONObject terrainObj = obj();
        JSONObject terrain = pack == null ? null : pack.optJSONObject("terrain");
        if (terrain != null) {
            int n = Math.min(161, terrain.optInt("size", 0));
            if (n > 1) {
                double unitLat = lat(local(origin, point(lon(origin), lat(origin) + 0.001))) * 1000.0;
                double unitLon = lon(local(origin, point(lon(origin) + 0.001, lat(origin)))) * 1000.0;
                Double g0 = terrainAt(terrain, origin);
                double ground = g0 == null ? 0.0 : g0;
                JSONArray tb = terrain.optJSONArray("bounds");
                double tw = tb.optDouble(0), ts = tb.optDouble(1), te = tb.optDouble(2), tn = tb.optDouble(3);
                ByteBuffer bb = ByteBuffer.allocate(n * n * 4).order(ByteOrder.LITTLE_ENDIAN);
                for (int row = 0; row < n; row++) {
                    for (int col = 0; col < n; col++) {
                        double lo = lon(origin) + (-span / 2.0 + span * col / (n - 1)) / unitLon;
                        double la = lat(origin) + (-span / 2.0 + span * row / (n - 1)) / unitLat;
                        Double h = terrainAt(terrain, point(Math.max(tw, Math.min(te, lo)), Math.max(ts, Math.min(tn, la))));
                        bb.putFloat((float) ((h == null ? ground : h) - ground));
                    }
                }
                set(terrainObj, "gis", obj("nx", n, "ny", n, "data", Base64.encodeToString(bb.array(), Base64.NO_WRAP)));
            }
        }
        // Field cameras
        JSONArray cameras = arr();
        JSONArray photos = items(visit, "photos");
        for (int i = 0; i < photos.length(); i++) {
            JSONObject p = photos.optJSONObject(i);
            JSONObject img = reportImages.optJSONObject(i);
            if (img == null || img.optJSONArray("camera") == null || p.isNull("heading") || p.isNull("lookDown")) continue;
            JSONArray cam = img.optJSONArray("camera");
            double x = cam.optDouble(0), y = cam.optDouble(1), z = cam.optDouble(2);
            double az = Math.toRadians(p.optDouble("heading"));
            double tilt = Math.toRadians(-p.optDouble("lookDown"));
            double d = 15.0;
            cameras.put(obj(
                    "id", "field-" + visitId + "-" + p.optString("id"),
                    "name", "Field photo · " + img.optString("description") + ("magnetic".equals(p.optString("reference")) ? " (magnetic)" : ""),
                    "position", arr(x, z, -y),
                    "target", arr(x + d * Math.sin(az) * Math.cos(tilt), z + d * Math.sin(tilt), -y - d * Math.cos(az) * Math.cos(tilt)),
                    "fov", p.optDouble("fovDeg", 55.0)
            ));
        }
        // Proposal checklist
        JSONArray checklist = arr();
        JSONArray tasks = items(visit, "tasks");
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject t = tasks.optJSONObject(i);
            String zid = t.optString("zoneId", "");
            String zn = zoneName(zones, zid);
            checklist.put(obj(
                    "visitId", visitId,
                    "id", (zid.isEmpty() ? "site" : zid) + "-" + t.optString("tag"),
                    "zone", zn.isEmpty() ? "Whole property" : zn,
                    "text", t.optString("tag"),
                    "done", t.optBoolean("done")
            ));
        }
        return obj(
                "version", 1,
                "id", visitId,
                "info", obj("name", visit.optString("title"), "notes", summary),
                "site", site,
                "terrain", terrainObj,
                "objects", objects,
                "cameras", cameras,
                "crm", obj("fieldChecklist", checklist)
        );
    }

    private static void writeZipText(ZipOutputStream zos, String name, String text) throws IOException {
        ZipEntry entry = new ZipEntry(name);
        zos.putNextEntry(entry);
        zos.write(text.getBytes(StandardCharsets.UTF_8));
        zos.closeEntry();
    }

    private static void writeZipFileStored(ZipOutputStream zos, String name, File file) throws IOException {
        byte[] bytes = readBytes(file);
        CRC32 crc = new CRC32();
        crc.update(bytes);
        ZipEntry entry = new ZipEntry(name);
        entry.setMethod(ZipEntry.STORED);
        entry.setSize(bytes.length);
        entry.setCompressedSize(bytes.length);
        entry.setCrc(crc.getValue());
        zos.putNextEntry(entry);
        zos.write(bytes);
        zos.closeEntry();
    }

    // ---- Team Server Sync ----

    static String validateServer(String input) throws IOException {
        if (input == null || input.trim().isEmpty()) throw new IOException("Enter the Groundwork server URL.");
        URI uri;
        try { uri = new URI(input.trim()); }
        catch (URISyntaxException e) { throw new IOException("Enter a valid HTTPS Groundwork server URL."); }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null
                || (uri.getPath() != null && !uri.getPath().isEmpty() && !"/".equals(uri.getPath()))
                || uri.getQuery() != null || uri.getFragment() != null) {
            throw new IOException("Enter the HTTPS address of the Groundwork server, with no path.");
        }
        return "https://" + uri.getHost() + (uri.getPort() > 0 ? ":" + uri.getPort() : "");
    }

    static JSONArray readInbox(String server, String key) throws IOException, JSONException {
        HttpURLConnection conn = openSyncConnection(server + SYNC_ENDPOINT, key, "GET");
        int code = conn.getResponseCode();
        if (code != 200) throw syncError(conn, code);
        try (InputStream in = conn.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            copy(in, out);
            return new JSONArray(out.toString("UTF-8"));
        } finally { conn.disconnect(); }
    }

    static int uploadVisitZip(String server, String key, String visitId, int revision, File zipFile) throws IOException, JSONException {
        HttpURLConnection conn = openSyncConnection(server + SYNC_ENDPOINT + "/" + visitId + "/" + revision, key, "PUT");
        conn.setDoOutput(true);
        conn.setRequestProperty("Content-Type", "application/zip");
        conn.setFixedLengthStreamingMode(zipFile.length());
        try (InputStream in = new FileInputStream(zipFile); OutputStream out = conn.getOutputStream()) {
            copy(in, out);
        }
        int code = conn.getResponseCode();
        if (code != 200) throw syncError(conn, code);
        try (InputStream in = conn.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            copy(in, out);
            JSONObject res = new JSONObject(out.toString("UTF-8"));
            return res.optInt("revision", 0);
        } finally { conn.disconnect(); }
    }

    static void downloadInboxZip(String server, String key, String visitId, int revision, File dest) throws IOException {
        HttpURLConnection conn = openSyncConnection(server + SYNC_ENDPOINT + "/" + visitId + "/" + revision, key, "GET");
        int code = conn.getResponseCode();
        if (code != 200) throw syncError(conn, code);
        if (dest.getParentFile() != null) dest.getParentFile().mkdirs();
        try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(dest)) {
            copy(in, out);
        } finally { conn.disconnect(); }
    }

    private static HttpURLConnection openSyncConnection(String urlStr, String key, String method) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod(method);
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(20_000);
        conn.setReadTimeout(90_000);
        conn.setRequestProperty("Authorization", "Bearer " + key);
        conn.setRequestProperty("Cache-Control", "no-store");
        return conn;
    }

    private static IOException syncError(HttpURLConnection conn, int code) {
        try (InputStream err = conn.getErrorStream()) {
            if (err != null) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                copy(err, out);
                String msg = new JSONObject(out.toString("UTF-8")).optString("error", "");
                if (!msg.isEmpty()) return new IOException(msg);
            }
        } catch (Exception ignored) {}
        return new IOException("Groundwork responded with HTTP " + code + ".");
    }
}
