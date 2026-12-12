package app.groundwork.field;

import org.json.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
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

    /** Writes the visit package ZIP. Its text files (metadata.json, context.md, zones.geojson, the design and
     *  elevation.json) come from the shared writer the web app uses (FieldPackageWriter); this adds the photos,
     *  memos and 3D views it lists. Call it off the main thread. */
    static File exportVisitZip(android.content.Context context, FieldData data, JSONObject visit, JSONObject pack, File outZip)
            throws IOException, JSONException {
        String visitId = visit.optString("id");
        JSONObject pkg = FieldPackageWriter.write(context, visit, pack);
        String folder = pkg.getString("folder") + "/";
        JSONObject files = pkg.getJSONObject("files");
        JSONArray media = pkg.optJSONArray("media");
        List<String> names = new ArrayList<>();
        for (Iterator<String> it = files.keys(); it.hasNext(); ) names.add(it.next());
        Collections.sort(names);
        if (outZip.getParentFile() != null) outZip.getParentFile().mkdirs();
        try (ZipOutputStream zos = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(outZip)))) {
            zos.setLevel(Deflater.DEFAULT_COMPRESSION);
            for (String name : names) writeZipText(zos, folder + name, files.getString(name));
            // Media stored uncompressed (already JPEG/M4A)
            for (int i = 0; media != null && i < media.length(); i++) {
                String rel = media.optString(i, "");
                if (rel.isEmpty()) continue;
                File f = data.media(visitId, rel);
                if (f.isFile()) writeZipFileStored(zos, folder + rel, f);
            }
        }
        if (outZip.length() > ARCHIVE_LIMIT) {
            outZip.delete();
            throw new IOException("This visit exceeds the 120 MB handoff limit.");
        }
        return outZip;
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
        if (input == null || input.trim().isEmpty()) throw new IOException("Enter the Landscape Logics server URL.");
        URI uri;
        try { uri = new URI(input.trim()); }
        catch (URISyntaxException e) { throw new IOException("Enter a valid HTTPS Landscape Logics server URL."); }
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                || uri.getUserInfo() != null
                || (uri.getPath() != null && !uri.getPath().isEmpty() && !"/".equals(uri.getPath()))
                || uri.getQuery() != null || uri.getFragment() != null) {
            throw new IOException("Enter the HTTPS address of the Landscape Logics server, with no path.");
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
        return new IOException("Landscape Logics responded with HTTP " + code + ".");
    }
}
