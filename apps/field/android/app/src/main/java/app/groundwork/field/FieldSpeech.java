package app.groundwork.field;

import android.content.Context;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.zip.GZIPInputStream;

final class FieldSpeech {
    private static final String MODEL_ASSET = "en-us.model";
    private static Model sharedModel;

    static synchronized Model ensureModel(Context context) throws IOException {
        if (sharedModel != null) return sharedModel;
        File dir = new File(context.getFilesDir(), "vosk-en-us");
        File marker = new File(dir, ".ready");
        File modelRoot = findModelDir(dir);
        if (!marker.isFile() || modelRoot == null) {
            deleteRecursive(dir);
            if (!dir.mkdirs()) throw new IOException("Could not create speech model folder.");
            try (InputStream raw = context.getAssets().open(MODEL_ASSET);
                 GZIPInputStream gz = new GZIPInputStream(new BufferedInputStream(raw))) {
                extractTar(gz, dir);
            }
            modelRoot = findModelDir(dir);
            if (modelRoot == null) throw new IOException("Bundled English speech model could not be unpacked.");
            try (FileOutputStream fos = new FileOutputStream(marker)) {
                fos.write("ok".getBytes(StandardCharsets.UTF_8));
            }
        }
        sharedModel = new Model(modelRoot.getAbsolutePath());
        return sharedModel;
    }

    static String transcribeFile(Context context, File audioFile) throws IOException {
        Model model = ensureModel(context);
        short[] pcm16k = audioFile.getName().toLowerCase().endsWith(".wav")
                ? decodeWavTo16kMono(audioFile)
                : decodeMediaTo16kMono(audioFile);
        if (pcm16k.length == 0) return "";
        try (Recognizer rec = new Recognizer(model, 16000.0f)) {
            byte[] buf = new byte[4096];
            int idx = 0;
            StringBuilder transcript = new StringBuilder();
            while (idx < pcm16k.length) {
                int samples = Math.min(buf.length / 2, pcm16k.length - idx);
                for (int i = 0; i < samples; i++) {
                    short s = pcm16k[idx + i];
                    buf[i * 2] = (byte) (s & 0xFF);
                    buf[i * 2 + 1] = (byte) ((s >> 8) & 0xFF);
                }
                if (rec.acceptWaveForm(buf, samples * 2)) {
                    appendText(transcript, rec.getResult());
                }
                idx += samples;
            }
            appendText(transcript, rec.getFinalResult());
            return transcript.toString().trim();
        }
    }

    private static void appendText(StringBuilder sb, String json) {
        try {
            String t = new JSONObject(json).optString("text", "").trim();
            if (!t.isEmpty()) {
                if (sb.length() > 0) sb.append(' ');
                sb.append(t);
            }
        } catch (Exception ignored) {}
    }

    private static short[] decodeWavTo16kMono(File wavFile) throws IOException {
        byte[] bytes = FieldData.readBytes(wavFile);
        if (bytes.length < 44) throw new IOException("Invalid WAV recording.");
        ByteBuffer bb = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        int channels = 1, sampleRate = 16000, bitsPerSample = 16;
        int pos = 12, dataOffset = -1, dataLen = 0;
        while (pos + 8 <= bytes.length) {
            String id = new String(bytes, pos, 4, StandardCharsets.US_ASCII);
            int size = bb.getInt(pos + 4);
            if ("fmt ".equals(id) && pos + 24 <= bytes.length) {
                channels = bb.getShort(pos + 10) & 0xFFFF;
                sampleRate = bb.getInt(pos + 12);
                bitsPerSample = bb.getShort(pos + 22) & 0xFFFF;
            } else if ("data".equals(id)) {
                dataOffset = pos + 8;
                dataLen = Math.min(size, bytes.length - dataOffset);
                break;
            }
            pos += 8 + size + (size % 2);
        }
        if (dataOffset < 0 || bitsPerSample != 16) throw new IOException("Unsupported WAV format.");
        int frames = dataLen / (2 * channels);
        short[] mono = new short[frames];
        for (int i = 0; i < frames; i++) {
            int sum = 0;
            for (int c = 0; c < channels; c++) {
                sum += bb.getShort(dataOffset + (i * channels + c) * 2);
            }
            mono[i] = (short) (sum / channels);
        }
        return resample(mono, sampleRate, 16000);
    }

    private static short[] decodeMediaTo16kMono(File file) throws IOException {
        MediaExtractor extractor = new MediaExtractor();
        MediaCodec codec = null;
        try {
            extractor.setDataSource(file.getAbsolutePath());
            int track = -1;
            MediaFormat format = null;
            for (int i = 0; i < extractor.getTrackCount(); i++) {
                MediaFormat f = extractor.getTrackFormat(i);
                String mime = f.getString(MediaFormat.KEY_MIME);
                if (mime != null && mime.startsWith("audio/")) {
                    track = i;
                    format = f;
                    break;
                }
            }
            if (track < 0 || format == null) throw new IOException("No audio track found in memo.");
            extractor.selectTrack(track);
            int sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE);
            int channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
            String mime = format.getString(MediaFormat.KEY_MIME);
            codec = MediaCodec.createDecoderByType(mime);
            codec.configure(format, null, null, 0);
            codec.start();

            ByteArrayOutputStream pcmOut = new ByteArrayOutputStream();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            boolean sawInputEos = false, sawOutputEos = false;
            while (!sawOutputEos) {
                if (!sawInputEos) {
                    int inIdx = codec.dequeueInputBuffer(10_000);
                    if (inIdx >= 0) {
                        ByteBuffer inBuf = codec.getInputBuffer(inIdx);
                        int read = extractor.readSampleData(inBuf, 0);
                        if (read < 0) {
                            codec.queueInputBuffer(inIdx, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            sawInputEos = true;
                        } else {
                            codec.queueInputBuffer(inIdx, 0, read, extractor.getSampleTime(), 0);
                            extractor.advance();
                        }
                    }
                }
                int outIdx = codec.dequeueOutputBuffer(info, 10_000);
                if (outIdx >= 0) {
                    ByteBuffer outBuf = codec.getOutputBuffer(outIdx);
                    if (outBuf != null && info.size > 0) {
                        byte[] chunk = new byte[info.size];
                        outBuf.position(info.offset);
                        outBuf.get(chunk);
                        pcmOut.write(chunk);
                    }
                    codec.releaseOutputBuffer(outIdx, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) sawOutputEos = true;
                } else if (outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    MediaFormat outFmt = codec.getOutputFormat();
                    if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE);
                    if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                }
            }
            byte[] raw = pcmOut.toByteArray();
            ByteBuffer bb = ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN);
            int frames = raw.length / (2 * Math.max(1, channels));
            short[] mono = new short[frames];
            for (int i = 0; i < frames; i++) {
                int sum = 0;
                for (int c = 0; c < channels; c++) {
                    sum += bb.getShort((i * channels + c) * 2);
                }
                mono[i] = (short) (sum / channels);
            }
            return resample(mono, sampleRate, 16000);
        } finally {
            if (codec != null) {
                try { codec.stop(); } catch (Exception ignored) {}
                try { codec.release(); } catch (Exception ignored) {}
            }
            extractor.release();
        }
    }

    private static short[] resample(short[] input, int srcRate, int dstRate) {
        if (srcRate == dstRate || input.length == 0) return input;
        double ratio = (double) srcRate / dstRate;
        int outLen = Math.max(1, (int) Math.floor(input.length / ratio));
        short[] out = new short[outLen];
        for (int i = 0; i < outLen; i++) {
            double srcPos = i * ratio;
            int idx = (int) srcPos;
            double frac = srcPos - idx;
            short s0 = input[Math.min(idx, input.length - 1)];
            short s1 = input[Math.min(idx + 1, input.length - 1)];
            out[i] = (short) Math.round(s0 + frac * (s1 - s0));
        }
        return out;
    }

    private static void extractTar(InputStream tarStream, File destDir) throws IOException {
        byte[] header = new byte[512];
        byte[] buf = new byte[16384];
        String canonicalDest = destDir.getCanonicalPath() + File.separator;
        while (readFully(tarStream, header, 512) == 512) {
            boolean empty = true;
            for (byte b : header) { if (b != 0) { empty = false; break; } }
            if (empty) break;
            String name = readTarString(header, 0, 100);
            String prefix = readTarString(header, 345, 155);
            if (!prefix.isEmpty()) name = prefix + "/" + name;
            long size = parseOctal(header, 124, 12);
            byte type = header[156];
            File out = new File(destDir, name);
            if (!out.getCanonicalPath().startsWith(canonicalDest)) {
                throw new IOException("Invalid tar entry.");
            }
            if (type == '5' || name.endsWith("/")) {
                out.mkdirs();
            } else if (type == 0 || type == '0') {
                if (out.getParentFile() != null) out.getParentFile().mkdirs();
                try (FileOutputStream fos = new FileOutputStream(out)) {
                    long remaining = size;
                    while (remaining > 0) {
                        int n = tarStream.read(buf, 0, (int) Math.min(buf.length, remaining));
                        if (n < 0) throw new EOFException("Unexpected end of speech model archive.");
                        fos.write(buf, 0, n);
                        remaining -= n;
                    }
                }
            } else {
                skipFully(tarStream, size);
            }
            long pad = (512 - (size % 512)) % 512;
            if (pad > 0) skipFully(tarStream, pad);
        }
    }

    private static int readFully(InputStream in, byte[] buf, int len) throws IOException {
        int off = 0;
        while (off < len) {
            int n = in.read(buf, off, len - off);
            if (n < 0) return off;
            off += n;
        }
        return off;
    }

    private static void skipFully(InputStream in, long bytes) throws IOException {
        long rem = bytes;
        byte[] trash = new byte[4096];
        while (rem > 0) {
            int n = in.read(trash, 0, (int) Math.min(trash.length, rem));
            if (n < 0) break;
            rem -= n;
        }
    }

    private static String readTarString(byte[] h, int off, int len) {
        int end = off;
        while (end < off + len && h[end] != 0) end++;
        return new String(h, off, end - off, StandardCharsets.UTF_8).trim();
    }

    private static long parseOctal(byte[] h, int off, int len) {
        String s = readTarString(h, off, len);
        return s.isEmpty() ? 0 : Long.parseLong(s, 8);
    }

    private static File findModelDir(File dir) {
        if (!dir.isDirectory()) return null;
        if (new File(dir, "am").isDirectory() && new File(dir, "conf").isDirectory()) return dir;
        File[] children = dir.listFiles();
        if (children != null) {
            for (File c : children) {
                if (c.isDirectory() && new File(c, "am").isDirectory()) return c;
            }
        }
        return null;
    }

    private static void deleteRecursive(File f) {
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        f.delete();
    }
}
