package app.groundwork.field;

import android.content.Context;
import android.util.AtomicFile;
import org.json.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

final class FieldData {
    static final Object NULL = JSONObject.NULL;
    static final double METERS = 111319.4908, FEET = 1 / 0.3048;
    static final String[] KINDS = {"bed", "lawn", "hardscape", "edge", "tree", "spigot", "utility", "slope"};
    static final String[] NAMES = {"Planting bed", "Lawn", "Hardscape", "Measured edge", "Tree", "Spigot", "Utility", "Slope"};
    static final String[] TAGS = {"Drainage issue", "Remove tree", "Client wants patio", "Sun/shade"};
    final File root;
    final AtomicFile index;
    final JSONArray visits;
    String selected;

    FieldData(Context context) throws IOException, JSONException {
        root = new File(context.getFilesDir(), "native-field");
        if (!root.isDirectory() && !root.mkdirs()) throw new IOException("Could not open the visit folder.");
        index = new AtomicFile(new File(root, "visits.json"));
        JSONObject document;
        try { document = new JSONObject(new String(index.readFully(), StandardCharsets.UTF_8)); }
        catch (FileNotFoundException missing) { document = obj(); }
        visits = items(document, "visits");
        selected = document.optString("selected");
    }

    JSONObject current() { return find(visits, selected); }
    void save() throws IOException {
        FileOutputStream output = index.startWrite();
        try {
            output.write(obj("selected", selected, "visits", visits).toString().getBytes(StandardCharsets.UTF_8));
            index.finishWrite(output);
        } catch (IOException error) {
            index.failWrite(output);
            throw error;
        }
    }
    void edit(JSONObject visit) throws IOException {
        set(visit, "revision", visit.optInt("revision") + 1);
        set(visit, "updated", System.currentTimeMillis());
        save();
    }
    File media(String visit, String relative) throws IOException {
        if (!visit.matches("[a-f0-9-]{36}") || !relative.matches("(photos|memos|maps)/[a-zA-Z0-9_.-]+$") || relative.contains("..")) {
            throw new IOException("Invalid visit file.");
        }
        File file = new File(new File(root, visit), relative);
        File parent = file.getParentFile();
        if (!parent.isDirectory() && !parent.mkdirs()) throw new IOException("Could not open the media folder.");
        return file;
    }

    static String uuid() { return UUID.randomUUID().toString(); }
    static JSONObject visit(String title, JSONArray at, JSONObject parcel) {
        long now = System.currentTimeMillis();
        return obj("id", uuid(), "title", title, "target", at, "parcel", parcel,
                "revision", 1, "created", now, "updated", now,
                "zones", arr(), "photos", arr(), "notes", arr(), "tasks", arr());
    }
    static JSONObject obj(Object... parts) {
        JSONObject object = new JSONObject();
        for (int i = 0; i < parts.length; i += 2) set(object, (String) parts[i], parts[i + 1]);
        return object;
    }
    static void set(JSONObject object, String key, Object value) {
        try { object.put(key, value == null ? NULL : value); }
        catch (JSONException e) { throw new IllegalArgumentException(e); }
    }
    static JSONArray arr(Object... entries) {
        JSONArray array = new JSONArray();
        for (Object entry : entries) array.put(entry == null ? NULL : entry);
        return array;
    }
    static JSONArray items(JSONObject object, String key) {
        JSONArray value = object == null ? null : object.optJSONArray(key);
        return value == null ? arr() : value;
    }
    static JSONObject find(JSONArray list, String id) {
        if (id == null) return null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject item = list.optJSONObject(i);
            if (item != null && id.equals(item.optString("id"))) return item;
        }
        return null;
    }
    static String id(JSONObject data) { return data == null ? null : data.optString("id"); }
    static JSONArray point(double lon, double lat) { return arr(lon, lat); }
    static double lon(JSONArray p) { return p.optDouble(0); }
    static double lat(JSONArray p) { return p.optDouble(1); }
    static boolean valid(JSONArray p) {
        return p != null && p.length() == 2 && Math.abs(lon(p)) <= 180 && Math.abs(lat(p)) < 85;
    }
    static double lonScale(double lat) { return METERS * Math.cos(Math.toRadians(lat)); }
    static double distance(JSONArray a, JSONArray b) {
        return Math.hypot((lon(a) - lon(b)) * lonScale((lat(a) + lat(b)) / 2), (lat(a) - lat(b)) * METERS);
    }
    static JSONArray local(JSONArray origin, JSONArray p) {
        return point((lon(p) - lon(origin)) * lonScale(lat(origin)), (lat(p) - lat(origin)) * METERS);
    }
    static JSONArray open(JSONArray p) {
        if (p.length() < 2 || distance(p.optJSONArray(0), p.optJSONArray(p.length() - 1)) > 0.001) return p;
        JSONArray result = arr();
        for (int i = 0; i < p.length() - 1; i++) result.put(p.opt(i));
        return result;
    }
    static double[] measure(JSONArray points, boolean closed) {
        if (points.length() == 0) return new double[2];
        JSONArray origin = points.optJSONArray(0), a = origin;
        double length = 0, area = 0;
        for (int i = 1; i < points.length() + (closed ? 1 : 0); i++) {
            JSONArray b = points.optJSONArray(i % points.length());
            JSONArray u = local(origin, a), v = local(origin, b);
            length += distance(a, b);
            area += lon(u) * lat(v) - lon(v) * lat(u);
            a = b;
        }
        return new double[]{length * FEET, Math.abs(area) * FEET * FEET / 2};
    }
    static boolean contains(JSONArray ring, JSONArray p) {
        boolean inside = false;
        for (int i = 0, j = ring.length() - 1; i < ring.length(); j = i++) {
            JSONArray a = ring.optJSONArray(i), b = ring.optJSONArray(j);
            if ((lat(a) > lat(p)) != (lat(b) > lat(p)) &&
                    lon(p) < (lon(b) - lon(a)) * (lat(p) - lat(a)) / (lat(b) - lat(a)) + lon(a)) inside = !inside;
        }
        return inside;
    }
    static boolean inParcel(JSONObject parcel, JSONArray p) {
        JSONArray rings = items(parcel, "rings");
        boolean inside = false;
        for (int i = 0; i < rings.length(); i++) if (contains(rings.optJSONArray(i), p)) inside = !inside;
        return inside;
    }
    static JSONObject zoneAt(JSONObject visit, JSONArray p, double radius) {
        JSONArray zones = items(visit, "zones");
        for (int i = zones.length() - 1; i >= 0; i--) {
            JSONObject zone = zones.optJSONObject(i);
            JSONArray points = items(zone, "points");
            int shape = shape(zone.optString("kind"));
            if (shape == 2 && contains(points, p)) return zone;
            if (shape == 0 && distance(points.optJSONArray(0), p) <= radius) return zone;
            if (shape == 1) {
                for (int j = 1; j < points.length(); j++) {
                    JSONArray a = local(p, points.optJSONArray(j - 1)), b = local(p, points.optJSONArray(j));
                    double x = lon(b) - lon(a), y = lat(b) - lat(a);
                    double t = Math.max(0, Math.min(1, -(lon(a) * x + lat(a) * y) / Math.max(1e-9, x*x+y*y)));
                    if (Math.hypot(lon(a) + t*x, lat(a) + t*y) <= radius) return zone;
                }
            }
        }
        return null;
    }
    static int kindIndex(String kind) { return Math.max(0, Arrays.asList(KINDS).indexOf(kind)); }
    static int shape(String kind) { return Math.max(0, 2 - Math.max(0, kindIndex(kind) - 2)); }
    static String name(String kind) { return NAMES[kindIndex(kind)]; }
    static JSONArray bounds(JSONObject visit) {
        JSONArray target = items(visit, "target");
        double x = lon(target), y = lat(target), dx = 1 / lonScale(y), dy = 1 / METERS;
        double west = x - 32*dx, south = y - 32*dy, east = x + 32*dx, north = y + 32*dy;
        JSONArray rings = items(visit.optJSONObject("parcel"), "rings");
        for (int i = 0; i < rings.length(); i++) {
            JSONArray ring = rings.optJSONArray(i);
            for (int j = 0; j < ring.length(); j++) {
                JSONArray p = ring.optJSONArray(j);
                west = Math.min(west, lon(p)-12*dx); south = Math.min(south, lat(p)-12*dy);
                east = Math.max(east, lon(p)+12*dx); north = Math.max(north, lat(p)+12*dy);
            }
        }
        return arr(west, south, east, north);
    }
    static String contextLine(String value) { return value.replaceAll("[\\r\\n]+", " ").trim(); }
    static String fmt(double number) { return String.format(Locale.US, "%,.1f", number); }
    static void copy(InputStream input, OutputStream output) throws IOException {
        byte[] bytes = new byte[32768];
        int length;
        while ((length = input.read(bytes)) != -1) output.write(bytes, 0, length);
    }
}
